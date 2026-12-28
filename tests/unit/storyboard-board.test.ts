import { describe, expect, it } from "vitest";

import { SeedanceVideoPromptAdapter } from "@/adapters/video-prompts/seedance";
import { COMPILED_ADAPTER_CONFIGS } from "@/content/compiled-content";
import { sha256Hex } from "@/domain/artifacts";
import { importLegacySession } from "@/domain/legacy-import";
import { serializeSession } from "@/domain/session-codec";
import { createShotStateFromTemplate } from "@/domain/shot-state";
import { addCastMember } from "@/domain/storyboard-commands";
import {
  addRenderVersion,
  addRosterEntry,
  appendStoryboardEntries,
  createStoryboardProject,
  referencedAssetIds,
  removeRosterEntry,
  renderVersionSchema,
  saveStoryboardEntry,
  shotLabel,
  storyboardProjectSchema,
  updateRosterEntry,
  updateStoryboardShot,
  versionDiffersFromCurrent,
  type StoryboardProject,
} from "@/domain/storyboard-project";
import { createEmptyStoryboardShot } from "@/domain/storyboard-shot";
import { readStoreZipEntries, isSafeEntryName } from "@/features/export-package/zip-read";
import { buildStoreZip } from "@/features/export-package/zip-store";
import { buildSbproj, openSbproj, sbprojFileName } from "@/features/storyboard-file/sbproj";
import { loadRealContent, loadRealTemplatePairs } from "../helpers/content-test-utils";

const adapter = new SeedanceVideoPromptAdapter(
  COMPILED_ADAPTER_CONFIGS.find((config) => config.id === "seedance_video")!,
);
const PNG = (seed: number) =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed, seed + 1, seed + 2]);

function base(): StoryboardProject {
  let project = createStoryboardProject({
    id: "p",
    firstShotId: "s1",
    name: "雨夜",
    aspectRatio: "16:9",
    sceneDescription: "雨夜的客厅",
  });
  project = addRosterEntry(project, { id: "lin", displayName: "林风", heightClass: "adult" });
  project = addRosterEntry(project, { id: "yu", displayName: "小雨", heightClass: "adult" });
  let state = project.shots[0].state;
  state = addCastMember(state, project.roster[0]).state;
  state = addCastMember(state, project.roster[1]).state;
  return updateStoryboardShot(project, state);
}

async function rendered(project: StoryboardProject, id: string, seed: number) {
  const state = project.shots[0].state;
  const png = PNG(seed);
  const version = renderVersionSchema.parse({
    id,
    createdAt: "2026-10-25T00:00:00Z",
    state,
    image: { assetId: `asset-${id}`, sha256: await sha256Hex(png), width: 1280, height: 720 },
    prompt: await adapter.compileStoryboard(state),
  });
  return { project: addRenderVersion(project, "s1", version), png, version };
}

describe("roster and board commands", () => {
  it("renames/changes height in every current state but never in frozen versions", async () => {
    const { project } = await rendered(base(), "v1", 1);
    const renamed = updateRosterEntry(project, {
      id: "lin",
      displayName: "林风（少年）",
      heightClass: "child",
    });
    expect(renamed.shots[0].state.cast[0]).toMatchObject({
      displayName: "林风（少年）",
      heightClass: "child",
    });
    expect(renamed.shots[0].versions[0].state.cast[0].displayName).toBe("林风");
    expect(versionDiffersFromCurrent(renamed.shots[0], renamed.shots[0].versions[0])).toBe(true);
  });
  it("rejects a current state whose role facts drift from the roster", () => {
    const project = base();
    const drifted = structuredClone(project);
    drifted.shots[0].state.cast[0].displayName = "别名";
    expect(() => storyboardProjectSchema.parse(drifted)).toThrow(/match the roster/);
  });
  it("refuses duplicate role names and removes a role from all current shots", () => {
    expect(() =>
      addRosterEntry(base(), { id: "x", displayName: "林风", heightClass: "adult" }),
    ).toThrow(/已有名为/);
    const removed = removeRosterEntry(base(), "yu");
    expect(removed.roster.map((role) => role.id)).toEqual(["lin"]);
    expect(removed.shots[0].state.cast.map((role) => role.rosterId)).toEqual(["lin"]);
  });
  it("saves new entries, inserts after a shot and replaces a slot only on save", () => {
    let project = base();
    const draft = (id: string) => ({
      state: createEmptyStoryboardShot({ id, aspectRatio: "16:9", sceneDescription: "雨夜的客厅" }),
      versions: [],
    });
    project = saveStoryboardEntry(project, draft("s2"));
    project = saveStoryboardEntry(project, draft("s1b"), { insertAfterShotId: "s1" });
    expect(project.shots.map((shot) => shot.state.id)).toEqual(["s1", "s1b", "s2"]);
    project = saveStoryboardEntry(project, draft("s3"), { replaceShotId: "s1b" });
    expect(project.shots.map((shot) => shot.state.id)).toEqual(["s1", "s3", "s2"]);
    project = appendStoryboardEntries(project, [draft("c1"), draft("c2")]);
    expect(project.shots.map((_, index) => shotLabel(index))).toEqual([
      "S01",
      "S02",
      "S03",
      "S04",
      "S05",
    ]);
    expect(() => saveStoryboardEntry(project, draft("z"), { replaceShotId: "nope" })).toThrow();
  });
});

describe("legacy localStorage import", () => {
  it("imports a v1 session (including a pre-format-migration version) as a one-shot board", async () => {
    const { contentTemplates, importOnly } = await loadRealContent();
    expect(importOnly.map((t) => [t.id, t.version, t.camera.position[1]])).toEqual([
      ["dialogue_medium_two_shot", 3, 1.62],
      ["dialogue_medium_two_shot", 4, 1.42],
    ]);
    for (const { legacy, content } of await loadRealTemplatePairs(true)) {
      for (const fromVersion of [
        content.version,
        ...(content.formatMigration ? [content.formatMigration.fromVersion] : []),
      ]) {
        const state = createShotStateFromTemplate(
          { ...legacy, version: fromVersion },
          { generateId: () => "legacy-shot" },
        );
        const result = importLegacySession(
          serializeSession(state),
          [...contentTemplates, ...importOnly],
          {
            projectId: "imported",
            roleIds: ["role-a", "role-b"],
          },
        );
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.project.roster.map((role) => role.displayName)).toEqual(["角色 A", "角色 B"]);
        expect(result.project.shots).toHaveLength(1);
        expect(result.project.shots[0].legacySource).toEqual(state);
        expect(result.project.shots[0].state.camera.position).toEqual(state.camera.position);
        expect(result.project.shots[0].state.templateRef?.version).toBe(content.version);
      }
    }
  });
  it("reports instead of throwing for missing, corrupt or unknown-version sessions", async () => {
    const { contentTemplates, templates } = await loadRealContent();
    const ids = { projectId: "x", roleIds: ["a", "b"] as [string, string] };
    expect(importLegacySession(null, contentTemplates, ids).ok).toBe(false);
    expect(importLegacySession("{broken", contentTemplates, ids).ok).toBe(false);
    const old = createShotStateFromTemplate({ ...templates[0], version: 1 });
    const result = importLegacySession(serializeSession(old), contentTemplates, ids);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("原数据未改动");
  });
});

describe("hardened ZIP reader", () => {
  const stamp = new Date("2026-10-25T00:00:00Z");
  it("rejects inconsistent local metadata, unsupported flags and trailing bytes", () => {
    const good = buildStoreZip([{ name: "a.txt", data: new Uint8Array([1, 2, 3]) }], stamp);
    for (const offset of [6, 8, 14, 18, 22]) {
      const damaged = good.slice();
      damaged[offset] ^= 1;
      expect(() => readStoreZipEntries(damaged), `local offset ${offset}`).toThrow(/不一致/);
    }
    const eocd = good.length - 22;
    const central = new DataView(good.buffer).getUint32(eocd + 16, true);
    for (const offset of [central + 8, central + 34, eocd + 20]) {
      const damaged = good.slice();
      damaged[offset] ^= 8;
      expect(() => readStoreZipEntries(damaged), `archive offset ${offset}`).toThrow();
    }
    const trailing = new Uint8Array(good.length + 1);
    trailing.set(good);
    expect(() => readStoreZipEntries(trailing)).toThrow(/结尾/);
  });
  it("round-trips the store writer and rejects tampering", () => {
    const zip = buildStoreZip(
      [
        { name: "a.txt", data: new TextEncoder().encode("hello") },
        { name: "dir/b.bin", data: new Uint8Array([1, 2, 3]) },
      ],
      stamp,
    );
    const entries = readStoreZipEntries(zip);
    expect([...entries.keys()]).toEqual(["a.txt", "dir/b.bin"]);
    const flipped = zip.slice();
    flipped[flipped.indexOf(0x68)] ^= 0xff; // corrupt "h" of hello
    expect(() => readStoreZipEntries(flipped)).toThrow(/校验失败/);
    expect(() => readStoreZipEntries(zip.slice(0, zip.length - 5))).toThrow();
    expect(() =>
      readStoreZipEntries(zip, { maxEntries: 1, maxEntryBytes: 99, maxTotalBytes: 99 }),
    ).toThrow(/条目过多/);
  });
  it("refuses traversal, absolute, backslash and duplicate names", () => {
    for (const name of ["../x", "/abs", "a\\b", "C:/x", "a//b", "./a"])
      expect(isSafeEntryName(name), name).toBe(false);
    expect(() =>
      readStoreZipEntries(buildStoreZip([{ name: "../evil", data: new Uint8Array([1]) }], stamp)),
    ).toThrow(/不安全/);
  });
});

describe(".sbproj portable project file", () => {
  const stamp = new Date("2026-10-25T00:00:00Z");
  async function full() {
    const initial = await rendered(base(), "v1", 1);
    let project = initial.project;
    const first = initial.png;
    const second = await rendered(project, "v2", 7);
    project = second.project;
    const assets = new Map([
      ["asset-v1", first],
      ["asset-v2", second.png],
    ]);
    return { project, assets };
  }
  it("round-trips every version, the selection, order and asset bytes deterministically", async () => {
    const { project, assets } = await full();
    const bytes = await buildSbproj(project, assets, stamp);
    expect(await buildSbproj(project, assets, stamp)).toEqual(bytes);
    const opened = await openSbproj(bytes);
    expect(opened.project).toEqual(project);
    expect(opened.assets).toEqual(assets);
    expect([...referencedAssetIds(opened.project)].sort()).toEqual(["asset-v1", "asset-v2"]);
    expect(sbprojFileName({ ...project, name: 'a/b:"c"' })).toBe("a_b__c_.sbproj");
  });
  it("refuses to save without every referenced asset", async () => {
    const { project, assets } = await full();
    assets.delete("asset-v2");
    await expect(buildSbproj(project, assets, stamp)).rejects.toThrow(/缺少图片资产/);
  });
  it("refuses to save bytes that disagree with a frozen version", async () => {
    const { project, assets } = await full();
    assets.set("asset-v1", PNG(99));
    await expect(buildSbproj(project, assets, stamp)).rejects.toThrow(/版本记录不一致/);
    const nonPng = new Uint8Array([1, 2, 3]);
    assets.set("asset-v1", nonPng);
    project.shots[0].versions[0].image.sha256 = await sha256Hex(nonPng);
    await expect(buildSbproj(project, assets, stamp)).rejects.toThrow(/不是 PNG/);
  });
  it("rejects corrupt, foreign, future-version and inconsistent files explicitly", async () => {
    const { project, assets } = await full();
    const good = await buildSbproj(project, assets, stamp);
    const entries = readStoreZipEntries(good);
    const rebuild = (mutate: (map: Map<string, Uint8Array>) => void) => {
      const copy = new Map(entries);
      mutate(copy);
      return buildStoreZip(
        [...copy].map(([name, data]) => ({ name, data })),
        stamp,
      );
    };
    const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    const manifest = JSON.parse(new TextDecoder().decode(entries.get("manifest.json")));

    await expect(openSbproj(new Uint8Array([1, 2, 3]))).rejects.toThrow(/损坏/);
    await expect(
      openSbproj(rebuild((map) => map.set("manifest.json", json({ ...manifest, format: "x" })))),
    ).rejects.toThrow(/不是分镜工程/);
    await expect(
      openSbproj(
        rebuild((map) => map.set("manifest.json", json({ ...manifest, formatVersion: 9 }))),
      ),
    ).rejects.toThrow(/升级/);
    await expect(
      openSbproj(rebuild((map) => map.set("assets/asset-v1.png", PNG(99)))),
    ).rejects.toThrow(/校验失败/);
    await expect(
      openSbproj(rebuild((map) => map.set("extra.txt", new Uint8Array([1])))),
    ).rejects.toThrow(/未登记/);
    const badProject = structuredClone(project);
    badProject.shots[0].selectedVersionId = "missing";
    const badBytes = json(badProject);
    await expect(
      openSbproj(
        rebuild((map) => {
          map.set("project.json", badBytes);
          map.set(
            "manifest.json",
            json({
              ...manifest,
              files: manifest.files.map((file: { path: string }) =>
                file.path === "project.json"
                  ? { path: file.path, bytes: badBytes.byteLength, sha256: "0".repeat(64) }
                  : file,
              ),
            }),
          );
        }),
      ),
    ).rejects.toThrow();
  });
});

describe("creator export package (D036)", () => {
  const stamp = new Date("2026-10-25T00:00:00Z");
  it("exports the selected frozen version with notes and optional files", async () => {
    const { buildCreatorExport, resolveExportShots, exportGroups } =
      await import("@/features/creator-export/creator-export");
    const first = await rendered(base(), "v1", 1);
    // Later edits must not leak into the export: rename the role after rendering.
    const project = updateRosterEntry(first.project, {
      id: "lin",
      displayName: "林风（改名）",
      heightClass: "adult",
    });
    const assets = new Map([["asset-v1", first.png]]);
    const zip = await buildCreatorExport({
      project,
      shotIds: ["s1"],
      assets,
      options: { labels: true, stateJson: true, diff: true, montage: true },
      labeledImages: new Map([["v1", PNG(50)]]),
      montages: new Map([[1, PNG(60)]]),
      timestamp: stamp,
    });
    const entries = readStoreZipEntries(zip);
    expect([...entries.keys()].sort()).toEqual(
      [
        "S01.diff.txt",
        "S01.labeled.png",
        "S01.png",
        "S01.seedance.txt",
        "S01.shot.json",
        "group-01.png",
        "说明.txt",
      ].sort(),
    );
    const text = (name: string) => new TextDecoder().decode(entries.get(name));
    expect(text("S01.seedance.txt")).toContain("林风（成人）");
    expect(text("S01.seedance.txt")).not.toContain("改名");
    expect(JSON.parse(text("S01.shot.json")).state.cast[0].displayName).toBe("林风");
    expect(text("S01.diff.txt")).toContain("未套用模板");
    expect(text("说明.txt")).toContain("不代表官方 Seedance 支持");
    expect(exportGroups(project, ["s1"])).toEqual([1]);
    expect(resolveExportShots(project, ["s1"])[0].label).toBe("S01");
  });
  it("refuses unrendered shots, missing or tampered images and missing options", async () => {
    const { buildCreatorExport, resolveExportShots } =
      await import("@/features/creator-export/creator-export");
    expect(() => resolveExportShots(base(), ["s1"])).toThrow(/还没有渲染版本/);
    expect(() => resolveExportShots(base(), [])).toThrow(/没有选择/);
    const { project, png } = await rendered(base(), "v1", 1);
    const options = { labels: false, stateJson: false, diff: false, montage: false };
    await expect(
      buildCreatorExport({
        project,
        shotIds: ["s1"],
        assets: new Map(),
        options,
        timestamp: stamp,
      }),
    ).rejects.toThrow(/缺失/);
    await expect(
      buildCreatorExport({
        project,
        shotIds: ["s1"],
        assets: new Map([["asset-v1", PNG(9)]]),
        options,
        timestamp: stamp,
      }),
    ).rejects.toThrow(/不一致/);
    await expect(
      buildCreatorExport({
        project,
        shotIds: ["s1"],
        assets: new Map([["asset-v1", png]]),
        options: { ...options, labels: true },
        timestamp: stamp,
      }),
    ).rejects.toThrow(/名字标签/);
  });
});
