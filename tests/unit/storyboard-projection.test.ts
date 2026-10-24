import { describe, expect, it } from "vitest";
import { createEmptyStoryboardShot, resolveStoryboardCamera } from "@/domain/storyboard-shot";
import { projectShotStateToStage } from "@/features/rendering/stage-projection";
import { createShotStateFromTemplate } from "@/domain/shot-state";
import { migrateLegacyShot } from "@/domain/shot-migration";
import { loadRealTemplatePairs } from "../helpers/content-test-utils";

describe("v2 stage projection", () => {
  it.each([0, 1, 2, 3])("projects %i independent cast placements", (count) => {
    const state = createEmptyStoryboardShot({
      id: "test",
      aspectRatio: "16:9",
      sceneDescription: "room",
    });
    state.cast = Array.from({ length: count }, (_, index) => ({
      rosterId: `role-${index}`,
      displayName: `Name ${index}`,
      heightClass: "adult",
      position: [index - 1, 0, 0],
      facing: { mode: "free", yawDeg: 90 },
      staged: false,
    }));
    const projection = projectShotStateToStage(state);
    expect(projection.characters).toHaveLength(count);
    state.cast.forEach((role) => {
      role.position[0] = 90;
    });
    expect(projection.characters.every((role) => role.position[0] < 90)).toBe(true);
  });
  it("derives child POV at eye height, keeps pitch, hides only viewer from camera", () => {
    const state = createEmptyStoryboardShot({
      id: "pov",
      aspectRatio: "9:16",
      sceneDescription: "",
    });
    state.cast = [
      {
        rosterId: "child",
        displayName: "Child",
        heightClass: "child",
        position: [-1, 0, 0],
        facing: { mode: "lookAt", rosterId: "adult" },
        staged: false,
      },
      {
        rosterId: "adult",
        displayName: "Adult",
        heightClass: "adult",
        position: [1, 0, 0],
        facing: { mode: "free", yawDeg: -90 },
        staged: false,
      },
    ];
    state.camera.viewpointRosterId = "child";
    const saved = structuredClone(state);
    const camera = resolveStoryboardCamera(state);
    expect(camera.position).toEqual([-1, 1.56 * 0.72, 0]);
    expect(camera.target[0]).toBeGreaterThan(camera.position[0]);
    expect(camera.target[1]).toBeLessThan(camera.position[1]);
    const projection = projectShotStateToStage(state);
    expect(projection.characters.map((member) => member.hiddenInCamera)).toEqual([true, false]);
    expect(projection.characters.map((member) => member.scale)).toEqual([0.72, 1]);
    expect(state).toEqual(saved);
  });
  it("preserves original camera and adult geometry after migration for all templates", async () => {
    for (const { legacy: template, content } of await loadRealTemplatePairs()) {
      const old = createShotStateFromTemplate(template);
      const before = projectShotStateToStage(old);
      const after = projectShotStateToStage(migrateLegacyShot(old, content).state);
      expect(after.shotCamera).toEqual(before.shotCamera);
      expect(
        after.characters.map(({ position, rotationYDeg }) => ({ position, rotationYDeg })),
      ).toEqual(
        before.characters.map(({ position, rotationYDeg }) => ({ position, rotationYDeg })),
      );
      expect(after.characters.every((member) => member.scale === 1)).toBe(true);
    }
  });
});
