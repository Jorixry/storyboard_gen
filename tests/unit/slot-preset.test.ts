import { describe, expect, it } from "vitest";
import {
  applySlotPreset,
  contentTemplateToSlotPreset,
  legacyTemplateToSlotPreset,
  slotPresetSchema,
} from "@/domain/slot-preset";
import { createEmptyStoryboardShot, type StoryboardShotState } from "@/domain/storyboard-shot";
import { loadRealContent, loadRealTemplates } from "../helpers/content-test-utils";

function stateWith(count: number): StoryboardShotState {
  const state = createEmptyStoryboardShot({
    id: "shot",
    aspectRatio: "16:9",
    sceneDescription: "scene",
  });
  state.cast = Array.from({ length: count }, (_, index) => ({
    rosterId: `id-${index}`,
    displayName: `Role ${index}`,
    heightClass: "adult",
    position: [index, 0, 1],
    facing: { mode: "free", yawDeg: 0 },
    staged: false,
  }));
  return state;
}
describe("slot application", () => {
  it.each([0, 1, 2, 3])("keeps exactly %i existing cast and stages surplus", async (count) => {
    const template = (await loadRealTemplates())[0];
    const preset = legacyTemplateToSlotPreset(template);
    const input = stateWith(count);
    const saved = structuredClone(input);
    const { state, warnings } = applySlotPreset(input, preset);
    expect(state.cast.map((role) => role.rosterId)).toEqual(
      input.cast.map((role) => role.rosterId),
    );
    expect(state.cast.filter((role) => role.staged)).toHaveLength(Math.max(0, count - 2));
    // Count mismatch, plus a staging reminder when someone waits at the rear wall (D047).
    expect(warnings).toHaveLength((count === 2 ? 0 : 1) + (count > 2 ? 1 : 0));
    expect(state.templateRef?.slotBindings).toHaveLength(Math.min(2, count));
    expect(input).toEqual(saved);
    expect(state.cast.slice(0, 2).map((role) => role.position)).toEqual(
      preset.slots.slice(0, count).map((slot) => slot.position),
    );
  });
  it("keeps storyboard aspect and warns instead of silently replacing it", async () => {
    const preset = legacyTemplateToSlotPreset((await loadRealTemplates())[0]);
    const input = stateWith(2);
    input.aspectRatio = "9:16";
    const result = applySlotPreset(input, preset);
    expect(result.state.aspectRatio).toBe("9:16");
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("画幅");
  });
  it("maps stable slot targets to actual roles and supports missing viewer", async () => {
    const preset = legacyTemplateToSlotPreset((await loadRealTemplates())[0]);
    preset.slots[0].lookAtSlotId = preset.slots[1].id;
    preset.slots[1].role = "viewer";
    const full = applySlotPreset(stateWith(2), preset).state;
    expect(full.cast[0].facing).toEqual({ mode: "lookAt", rosterId: "id-1" });
    expect(full.camera.viewpointRosterId).toBe("id-1");
    const partial = applySlotPreset(stateWith(1), preset).state;
    expect(partial.cast[0].facing.mode).toBe("free");
    expect(partial.camera.viewpointRosterId).toBeUndefined();
  });
  it("rejects duplicate/dangling slots and multiple viewpoints", async () => {
    const preset = legacyTemplateToSlotPreset((await loadRealTemplates())[0]);
    preset.slots[0].lookAtSlotId = "missing";
    expect(slotPresetSchema.safeParse(preset).success).toBe(false);
    delete preset.slots[0].lookAtSlotId;
    preset.slots[1].id = preset.slots[0].id;
    expect(slotPresetSchema.safeParse(preset).success).toBe(false);
    preset.slots[1].id = "another";
    preset.slots.forEach((slot) => {
      slot.role = "viewer";
    });
    expect(slotPresetSchema.safeParse(preset).success).toBe(false);
  });
  it("derives identical presets from a legacy view and its format-2 source", async () => {
    const { contentTemplates, templates } = await loadRealContent();
    for (const legacy of templates) {
      const content = contentTemplates.find((candidate) => candidate.id === legacy.id)!;
      expect(contentTemplateToSlotPreset(content)).toEqual(legacyTemplateToSlotPreset(legacy));
    }
  });
  it("applies POV viewer and look-at slots from the first-batch draft template", async () => {
    const pov = (await loadRealContent()).contentTemplates.find((t) => t.id === "pov_shot")!;
    const { state, warnings } = applySlotPreset(stateWith(2), contentTemplateToSlotPreset(pov));
    expect(warnings).toEqual([]);
    expect(state.camera.viewpointRosterId).toBe("id-0");
    expect(state.cast[1].facing).toEqual({ mode: "lookAt", rosterId: "id-0" });
    expect(state.axisRoleIds).toBeUndefined();
    expect(state.templateRef?.reviewStatus).toBe("engineering_ready");
  });
  it("applies a three-slot template and sets the default axis to the first two roles", async () => {
    const tri = (await loadRealContent()).contentTemplates.find(
      (t) => t.id === "three_shot_triangle",
    )!;
    const { state, warnings } = applySlotPreset(stateWith(3), contentTemplateToSlotPreset(tri));
    expect(warnings).toEqual([]);
    expect(state.cast.every((role) => !role.staged)).toBe(true);
    expect(state.axisRoleIds).toEqual(["id-0", "id-1"]);
  });
});
