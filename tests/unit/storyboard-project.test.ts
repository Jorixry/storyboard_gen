import { describe, expect, it } from "vitest";
import { COMPILED_ADAPTER_CONFIGS } from "@/content/compiled-content";
import { SeedanceVideoPromptAdapter } from "@/adapters/video-prompts/seedance";
import {
  addRenderVersion,
  appendStoryboardShot,
  createStoryboardProject,
  deleteStoryboardShot,
  renderVersionSchema,
  reorderStoryboardShots,
  selectRenderVersion,
  storyboardGroups,
  storyboardProjectSchema,
  updateRosterEntry,
  updateStoryboardShot,
  type StoryboardProject,
} from "@/domain/storyboard-project";

const adapter = new SeedanceVideoPromptAdapter(
  COMPILED_ADAPTER_CONFIGS.find((config) => config.id === "seedance_video")!,
);
const create = () =>
  createStoryboardProject({
    id: "project",
    firstShotId: "shot-1",
    name: "试拍",
    aspectRatio: "16:9",
    sceneDescription: "房间里的对话",
  });
async function version(project: StoryboardProject, id: string) {
  const state = project.shots[0].state;
  return renderVersionSchema.parse({
    id,
    createdAt: "2026-10-24T00:00:00Z",
    state,
    image: { assetId: `asset-${id}`, sha256: "a".repeat(64), width: 1280, height: 720 },
    prompt: await adapter.compileStoryboard(state),
  });
}

describe("storyboard project", () => {
  it("creates an empty first shot with inherited aspect/scene and rejects blank metadata", () => {
    const project = create();
    expect(project.shots[0].state.cast).toEqual([]);
    expect(project.shots[0].state.sceneDescription).toBe(project.sceneDescription);
    expect(project.shots[0].state.aspectRatio).toBe(project.aspectRatio);
    expect(() => storyboardProjectSchema.parse({ ...project, name: " " })).toThrow();
    expect(() => storyboardProjectSchema.parse({ ...project, schemaVersion: 99 })).toThrow();
  });
  it("derives nine-cell groups after reorder and delete without storing duplicate order", () => {
    let project = create();
    for (let index = 2; index <= 11; index++)
      project = appendStoryboardShot(project, `shot-${index}`);
    expect(storyboardGroups(project).map((group) => group.length)).toEqual([9, 2]);
    const old = structuredClone(project);
    project = reorderStoryboardShots(project, project.shots.map((shot) => shot.state.id).reverse());
    expect(project.shots[0].state.id).toBe("shot-11");
    expect(old.shots[0].state.id).toBe("shot-1");
    project = deleteStoryboardShot(project, "shot-11");
    expect(storyboardGroups(project).map((group) => group.length)).toEqual([9, 1]);
    expect(() => reorderStoryboardShots(project, ["shot-1", "shot-1"])).toThrow();
    expect(() => appendStoryboardShot(project, "shot-1")).toThrow();
  });
  it("retains five versions and repairs selection when the oldest is evicted", async () => {
    let project = create();
    for (let index = 1; index <= 5; index++)
      project = addRenderVersion(project, "shot-1", await version(project, `v${index}`));
    project = selectRenderVersion(project, "shot-1", "v1");
    const saved = structuredClone(project);
    project = addRenderVersion(project, "shot-1", await version(project, "v6"));
    expect(project.shots[0].versions.map((item) => item.id)).toEqual([
      "v2",
      "v3",
      "v4",
      "v5",
      "v6",
    ]);
    expect(project.shots[0].selectedVersionId).toBe("v6");
    expect(saved.shots[0].selectedVersionId).toBe("v1");
    expect(() => selectRenderVersion(project, "shot-1", "v1")).toThrow();
    expect(() => addRenderVersion(project, "shot-1", project.shots[0].versions[0])).toThrow(
      /Duplicate/,
    );
  });
  it("freezes historical names while the active role changes", async () => {
    let project = create();
    project.roster = [{ id: "role", displayName: "原名", heightClass: "adult" }];
    project.shots[0].state.cast = [
      {
        rosterId: "role",
        displayName: "原名",
        heightClass: "adult",
        position: [0, 0, 0],
        facing: { mode: "free", yawDeg: 0 },
        staged: false,
      },
    ];
    project = addRenderVersion(project, "shot-1", await version(project, "v1"));
    project = updateRosterEntry(project, { id: "role", displayName: "新名", heightClass: "adult" });
    expect(project.shots[0].versions[0].state.cast[0].displayName).toBe("原名");
    expect(project.shots[0].versions[0].prompt.prompt).toContain("原名");
    expect(project.shots[0].state.cast[0].displayName).toBe("新名");
    expect(storyboardProjectSchema.parse(JSON.parse(JSON.stringify(project)))).toEqual(project);
  });
  it("rejects stale render completions and mismatched prompt/image metadata", async () => {
    const project = create();
    const rendered = await version(project, "v1");
    const changed = structuredClone(project.shots[0].state);
    changed.actionText = "新动作";
    const updated = updateStoryboardShot(project, changed);
    expect(() => addRenderVersion(updated, "shot-1", rendered)).toThrow(/outdated/);
    expect(() => renderVersionSchema.parse({ ...rendered, state: changed })).toThrow(/frozen/);
    expect(() =>
      renderVersionSchema.parse({ ...rendered, image: { ...rendered.image, height: 1280 } }),
    ).toThrow(/aspect/);
    expect(() =>
      renderVersionSchema.parse({
        ...rendered,
        image: { ...rendered.image, assetId: "../outside" },
      }),
    ).toThrow();
  });
  it("rejects dangling roster references, duplicate role IDs and missing selection", async () => {
    const project = create();
    project.shots[0].state.cast = [
      {
        rosterId: "missing",
        displayName: "Unknown",
        heightClass: "adult",
        position: [0, 0, 0],
        facing: { mode: "free", yawDeg: 0 },
        staged: false,
      },
    ];
    expect(storyboardProjectSchema.safeParse(project).success).toBe(false);
    project.roster = [{ id: "missing", displayName: "Unknown", heightClass: "adult" }];
    expect(storyboardProjectSchema.safeParse(project).success).toBe(true);
    project.roster.push({ ...project.roster[0] });
    expect(storyboardProjectSchema.safeParse(project).success).toBe(false);
    const clean = create();
    clean.shots[0].versions = [await version(clean, "v1")];
    expect(storyboardProjectSchema.safeParse(clean).success).toBe(false);
  });
});
