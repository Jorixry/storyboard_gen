/**
 * Creator export (D036, P9A/P11D). For each chosen shot the package carries
 * the SELECTED frozen version's white-model PNG and its Seedance prompt;
 * options add a name-labeled image, the complete source state JSON, the
 * template-deviation summary and 3×3 montages. Everything derives from the
 * frozen version — never from the live editing state or the current roster.
 *
 * Browser-only work (labeled re-capture, montage drawing) happens in the UI
 * layer; this module only validates and assembles bytes, so it is pure and
 * unit-testable.
 */
import { SEEDANCE_QUALIFICATION_NOTE } from "@/adapters/video-prompts/storyboard";
import { sha256Hex } from "@/domain/artifacts";
import { templateDeviations } from "@/domain/storyboard-commands";
import {
  selectedVersion,
  shotLabel,
  storyboardProjectSchema,
  type RenderVersion,
  type StoryboardProject,
} from "@/domain/storyboard-project";
import { buildStoreZip, type ZipEntry } from "@/features/export-package/zip-store";

export const CREATOR_EXPORT_FORMAT_VERSION = 1;

export interface CreatorExportOptions {
  /** Add `Sxx.labeled.png` (names drawn into the image). Default image never has labels. */
  labels: boolean;
  /** Add `Sxx.shot.json` (complete frozen state + prompt provenance). */
  stateJson: boolean;
  /** Add `Sxx.diff.txt` (deviations from the applied template). */
  diff: boolean;
  /** Add `group-NN.png` 3×3 montages. */
  montage: boolean;
}

export const DEFAULT_CREATOR_EXPORT_OPTIONS: CreatorExportOptions = {
  labels: false,
  stateJson: false,
  diff: false,
  montage: false,
};

export interface CreatorExportInput {
  project: StoryboardProject;
  /** Shots to export, in board order (callers pass a selection, a group or all). */
  shotIds: readonly string[];
  assets: ReadonlyMap<string, Uint8Array>;
  options: CreatorExportOptions;
  /** Labeled images keyed by version id (required when options.labels). */
  labeledImages?: ReadonlyMap<string, Uint8Array>;
  /** Montage PNGs keyed by 1-based group number (required when options.montage). */
  montages?: ReadonlyMap<number, Uint8Array>;
  timestamp: Date;
}

export interface ExportedShot {
  label: string;
  shotId: string;
  version: RenderVersion;
}

export class CreatorExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CreatorExportError";
  }
}

/** Resolves the chosen shots to their selected frozen versions, refusing unrendered shots. */
export function resolveExportShots(
  input: StoryboardProject,
  shotIds: readonly string[],
): ExportedShot[] {
  const project = storyboardProjectSchema.parse(input);
  if (shotIds.length === 0) throw new CreatorExportError("没有选择要导出的镜头");
  const wanted = new Set(shotIds);
  const result: ExportedShot[] = [];
  const missing: string[] = [];
  project.shots.forEach((shot, index) => {
    if (!wanted.has(shot.state.id)) return;
    const version = selectedVersion(shot);
    if (!version) missing.push(shotLabel(index));
    else result.push({ label: shotLabel(index), shotId: shot.state.id, version });
  });
  if (result.length + missing.length !== wanted.size)
    throw new CreatorExportError("选择中包含不存在的镜头");
  if (missing.length)
    throw new CreatorExportError(`${missing.join("、")} 还没有渲染版本，请先渲染并选择版本`);
  return result;
}

/** Board groups (1-based) touched by the exported shots — the montage scope. */
export function exportGroups(project: StoryboardProject, shotIds: readonly string[]): number[] {
  const wanted = new Set(shotIds);
  const groups = new Set<number>();
  project.shots.forEach((shot, index) => {
    if (wanted.has(shot.state.id)) groups.add(Math.floor(index / 9) + 1);
  });
  return [...groups].sort((a, b) => a - b);
}

export async function buildCreatorExport(input: CreatorExportInput): Promise<Uint8Array> {
  const shots = resolveExportShots(input.project, input.shotIds);
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [];
  const notes: string[] = [
    `分镜板：${input.project.name}（${input.project.aspectRatio}）`,
    `场景描述：${input.project.sceneDescription}`,
    "",
    SEEDANCE_QUALIFICATION_NOTE,
    "每个镜头的图片与 prompt 均取自该镜头选中的渲染版本（冻结状态），与当前编辑内容无关。",
    "",
  ];
  for (const shot of shots) {
    const { version, label } = shot;
    const png = input.assets.get(version.image.assetId);
    if (!png) throw new CreatorExportError(`${label} 的白模图缺失`);
    if ((await sha256Hex(png)) !== version.image.sha256)
      throw new CreatorExportError(`${label} 的白模图与版本记录不一致`);
    if (version.prompt.adapterId !== "seedance_video")
      throw new CreatorExportError(`${label} 的 prompt 不是 Seedance 适配器输出`);
    entries.push({ name: `${label}.png`, data: png });
    entries.push({
      name: `${label}.seedance.txt`,
      data: encoder.encode(`${version.prompt.prompt}\n`),
    });
    if (input.options.labels) {
      const labeled = input.labeledImages?.get(version.id);
      if (!labeled) throw new CreatorExportError(`${label} 缺少带名字标签的图片`);
      entries.push({ name: `${label}.labeled.png`, data: labeled });
    }
    if (input.options.stateJson) {
      const payload = {
        exportFormatVersion: CREATOR_EXPORT_FORMAT_VERSION,
        shotLabel: label,
        versionId: version.id,
        createdAt: version.createdAt,
        image: version.image,
        prompt: {
          adapterId: version.prompt.adapterId,
          adapterVersion: version.prompt.adapterVersion,
          adapterConfigVersion: version.prompt.adapterConfigVersion,
          source: version.prompt.source,
          warnings: version.prompt.warnings,
        },
        state: version.state,
      };
      entries.push({
        name: `${label}.shot.json`,
        data: encoder.encode(`${JSON.stringify(payload, null, 2)}\n`),
      });
    }
    if (input.options.diff) {
      const lines = version.state.templateRef
        ? templateDeviations(version.state)
        : ["自由摆镜：未套用模板，无模板基线。"];
      const header = version.state.templateRef
        ? `模板 ${version.state.templateRef.id}@v${version.state.templateRef.version}（${version.state.templateRef.reviewStatus}）`
        : "未套用模板";
      entries.push({
        name: `${label}.diff.txt`,
        data: encoder.encode(
          `${header}\n${lines.length ? lines.join("\n") : "与模板默认值无差异。"}\n`,
        ),
      });
    }
    const status = version.state.templateRef
      ? `${version.state.templateRef.id}@v${version.state.templateRef.version} ${version.state.templateRef.reviewStatus}`
      : "自由摆镜（未经专业验证）";
    notes.push(
      `${label}：${status}${version.prompt.warnings.length ? `；提示 ${version.prompt.warnings.length} 条` : ""}`,
    );
    for (const warning of version.prompt.warnings) notes.push(`  - ${warning}`);
  }
  if (input.options.montage) {
    for (const group of exportGroups(input.project, input.shotIds)) {
      const montage = input.montages?.get(group);
      if (!montage) throw new CreatorExportError(`第 ${group} 组拼图缺失`);
      entries.push({ name: `group-${String(group).padStart(2, "0")}.png`, data: montage });
    }
  }
  entries.push({ name: "说明.txt", data: encoder.encode(`${notes.join("\n")}\n`) });
  return buildStoreZip(entries, input.timestamp);
}

export function creatorExportFileName(project: StoryboardProject, scope: string): string {
  const safe = project.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() || "storyboard";
  return `${safe}-${scope}.zip`;
}
