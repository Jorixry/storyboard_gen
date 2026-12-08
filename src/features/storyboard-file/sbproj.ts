/**
 * Portable `.sbproj` project file (P11B, D040).
 *
 * Layout (STORE-only ZIP, deterministic for one timestamp):
 *   manifest.json   format id/version, project id, per-file size + SHA-256
 *   project.json    the complete StoryboardProject (every retained version,
 *                   its frozen state, prompt and adapter metadata)
 *   assets/<id>.png every referenced white-model image
 *
 * Opening validates EVERYTHING (zip structure, manifest, versions, schema,
 * foreign keys, asset presence/size/hash/PNG signature) before returning; a
 * damaged or future file throws and never partially replaces the current
 * project. No keys, provider settings or enhanced frames are ever written.
 *
 * Pure TypeScript; WebCrypto (globalThis.crypto) for hashes.
 */
import { z } from "zod";

import { sha256Hex } from "@/domain/artifacts";
import {
  referencedAssetIds,
  storyboardProjectSchema,
  type StoryboardProject,
} from "@/domain/storyboard-project";
import { readStoreZipEntries, ZipReadError } from "@/features/export-package/zip-read";
import { buildStoreZip, type ZipEntry } from "@/features/export-package/zip-store";

export const SBPROJ_FORMAT = "storyboard-director-project";
export const SBPROJ_FORMAT_VERSION = 1;
export const SBPROJ_EXTENSION = ".sbproj";

const fileRecordSchema = z.strictObject({
  path: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const sbprojManifestSchema = z.strictObject({
  format: z.literal(SBPROJ_FORMAT),
  formatVersion: z.number().int().positive(),
  projectId: z.string().min(1),
  projectSchemaVersion: z.number().int().positive(),
  files: z.array(fileRecordSchema),
});
export type SbprojManifest = z.infer<typeof sbprojManifestSchema>;

export class SbprojError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SbprojError";
  }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (bytes: Uint8Array) => PNG_SIGNATURE.every((value, index) => bytes[index] === value);
const assetPath = (assetId: string) => `assets/${assetId}.png`;

export async function buildSbproj(
  input: StoryboardProject,
  assets: ReadonlyMap<string, Uint8Array>,
  timestamp: Date,
): Promise<Uint8Array> {
  const project = storyboardProjectSchema.parse(input);
  const encoder = new TextEncoder();
  const projectBytes = encoder.encode(`${JSON.stringify(project, null, 2)}\n`);
  const entries: ZipEntry[] = [{ name: "project.json", data: projectBytes }];
  const ids = [...referencedAssetIds(project)].sort();
  for (const id of ids) {
    const bytes = assets.get(id);
    if (!bytes) throw new SbprojError(`缺少图片资产 ${id}，无法另存为完整工程`);
    entries.push({ name: assetPath(id), data: bytes });
  }
  const files = await Promise.all(
    entries.map(async (entry) => ({
      path: entry.name,
      bytes: entry.data.byteLength,
      sha256: await sha256Hex(entry.data),
    })),
  );
  const hashes = new Map(files.map((file) => [file.path, file.sha256]));
  for (const version of project.shots.flatMap((shot) => shot.versions)) {
    const id = version.image.assetId;
    if (!isPng(assets.get(id)!)) throw new SbprojError(`图片不是 PNG：${id}`);
    if (hashes.get(assetPath(id)) !== version.image.sha256)
      throw new SbprojError(`图片与版本记录不一致：${id}`);
  }
  const manifest: SbprojManifest = {
    format: SBPROJ_FORMAT,
    formatVersion: SBPROJ_FORMAT_VERSION,
    projectId: project.id,
    projectSchemaVersion: project.schemaVersion,
    files,
  };
  return buildStoreZip(
    [
      { name: "manifest.json", data: encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`) },
      ...entries,
    ],
    timestamp,
  );
}

export interface OpenedSbproj {
  project: StoryboardProject;
  assets: Map<string, Uint8Array>;
}

function parseJson(bytes: Uint8Array, what: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new SbprojError(`${what} 不是有效 JSON`);
  }
}

export async function openSbproj(bytes: Uint8Array): Promise<OpenedSbproj> {
  let entries: Map<string, Uint8Array>;
  try {
    entries = readStoreZipEntries(bytes);
  } catch (error) {
    throw new SbprojError(
      error instanceof ZipReadError ? `工程文件损坏：${error.message}` : "无法读取工程文件",
    );
  }
  const manifestBytes = entries.get("manifest.json");
  if (!manifestBytes) throw new SbprojError("工程文件缺少 manifest.json");
  const rawManifest = parseJson(manifestBytes, "manifest.json") as {
    format?: unknown;
    formatVersion?: unknown;
  };
  if (rawManifest?.format !== SBPROJ_FORMAT) throw new SbprojError("这不是分镜工程文件");
  if (
    typeof rawManifest.formatVersion === "number" &&
    rawManifest.formatVersion > SBPROJ_FORMAT_VERSION
  )
    throw new SbprojError(
      `工程文件版本 ${rawManifest.formatVersion} 比当前程序（${SBPROJ_FORMAT_VERSION}）新，请升级后再打开`,
    );
  const manifestResult = sbprojManifestSchema.safeParse(rawManifest);
  if (!manifestResult.success || manifestResult.data.formatVersion !== SBPROJ_FORMAT_VERSION)
    throw new SbprojError("manifest.json 结构无效");
  const manifest = manifestResult.data;

  const listed = new Set(manifest.files.map((file) => file.path));
  if (listed.size !== manifest.files.length) throw new SbprojError("manifest 中有重复文件");
  for (const name of entries.keys()) {
    if (name !== "manifest.json" && !listed.has(name))
      throw new SbprojError(`工程文件含未登记的条目：${name}`);
  }
  for (const file of manifest.files) {
    const data = entries.get(file.path);
    if (!data) throw new SbprojError(`工程文件缺少：${file.path}`);
    if (data.byteLength !== file.bytes || (await sha256Hex(data)) !== file.sha256)
      throw new SbprojError(`文件校验失败：${file.path}`);
  }

  const projectBytes = entries.get("project.json");
  if (!projectBytes || !listed.has("project.json"))
    throw new SbprojError("工程文件缺少 project.json");
  const projectResult = storyboardProjectSchema.safeParse(parseJson(projectBytes, "project.json"));
  if (!projectResult.success)
    throw new SbprojError(
      `project.json 无效：${projectResult.error.issues[0]?.path.join(".") ?? ""} ${projectResult.error.issues[0]?.message ?? ""}`.trim(),
    );
  const project = projectResult.data;
  if (project.id !== manifest.projectId || project.schemaVersion !== manifest.projectSchemaVersion)
    throw new SbprojError("manifest 与 project.json 不一致");

  const assets = new Map<string, Uint8Array>();
  const referenced = referencedAssetIds(project);
  for (const version of project.shots.flatMap((shot) => shot.versions)) {
    const data = entries.get(assetPath(version.image.assetId));
    if (!data) throw new SbprojError(`缺少图片：${version.image.assetId}`);
    if (!isPng(data)) throw new SbprojError(`图片不是 PNG：${version.image.assetId}`);
    if ((await sha256Hex(data)) !== version.image.sha256)
      throw new SbprojError(`图片与版本记录不一致：${version.image.assetId}`);
    assets.set(version.image.assetId, data);
  }
  for (const name of entries.keys()) {
    const match = /^assets\/(.+)\.png$/.exec(name);
    if (match && !referenced.has(match[1])) throw new SbprojError(`多余的图片：${name}`);
    if (!match && name !== "manifest.json" && name !== "project.json")
      throw new SbprojError(`未知条目：${name}`);
  }
  return { project, assets };
}

export function sbprojFileName(project: StoryboardProject): string {
  const safe = project.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() || "storyboard";
  return `${safe}${SBPROJ_EXTENSION}`;
}
