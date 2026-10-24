import { describe, expect, it } from "vitest";
import { COMPILED_ADAPTER_CONFIGS } from "@/content/compiled-content";
import { GenericVideoPromptAdapter } from "@/adapters/video-prompts/generic";
import { SeedanceVideoPromptAdapter } from "@/adapters/video-prompts/seedance";
import {
  assertStoryboardPromptSource,
  normalizeStoryboardShot,
  SEEDANCE_QUALIFICATION_NOTE,
} from "@/adapters/video-prompts/storyboard";
import { createEmptyStoryboardShot, type StoryboardShotState } from "@/domain/storyboard-shot";
import { applySlotPreset, legacyTemplateToSlotPreset } from "@/domain/slot-preset";
import { compileStoryboardVideoPrompt } from "@/features/prompt-compiler/compile";
import { loadRealTemplates } from "../helpers/content-test-utils";

const seedance = new SeedanceVideoPromptAdapter(
  COMPILED_ADAPTER_CONFIGS.find((config) => config.id === "seedance_video")!,
);
const generic = new GenericVideoPromptAdapter(
  COMPILED_ADAPTER_CONFIGS.find((config) => config.id === "generic_video")!,
);
function stateWith(count: number): StoryboardShotState {
  const state = createEmptyStoryboardShot({
    id: "s",
    aspectRatio: "16:9",
    sceneDescription: "午后的房间",
  });
  state.cast = Array.from({ length: count }, (_, index) => ({
    rosterId: `r${index}`,
    displayName: ["林风", "小雨", "阿文"][index],
    heightClass: index === 2 ? "child" : "adult",
    position: [index - 1, 0, 0],
    facing: { mode: "free", yawDeg: 0 },
    staged: false,
  }));
  return state;
}
describe("storyboard adapter path", () => {
  it.each([0, 1, 3])("pins reviewed prompt text for %i roles", async (count) => {
    const state = stateWith(count);
    state.actionText = count === 0 ? "空房间，窗帘轻轻摆动。" : "角色静静等待。";
    state.styleTokens = ["自然光"];
    for (const adapter of [generic, seedance]) {
      const output = await adapter.compileStoryboard(state);
      expect({ prompt: output.prompt, warnings: output.warnings }).toMatchSnapshot(
        `${adapter.id}-${count}`,
      );
    }
  });
  it.each([0, 1, 2, 3])(
    "compiles %i roles without a fake template or fixed dialogue claim",
    async (count) => {
      const state = stateWith(count);
      state.actionText = "停顿后转头。";
      state.styleTokens = ["冷色", "克制"];
      const saved = structuredClone(state);
      for (const adapter of [generic, seedance]) {
        const result = await compileStoryboardVideoPrompt(state, adapter);
        expect(result.source.templateId).toBeUndefined();
        expect(result.prompt).not.toContain("双人对话场景");
        expect(result.prompt).toContain("动作：停顿后转头。");
        expect(result.prompt).toContain("风格：冷色；克制");
        if (count === 0) expect(result.prompt).toContain("空镜，无出场角色");
        else state.cast.forEach((role) => expect(result.prompt).toContain(role.displayName));
        expect(await adapter.compileStoryboard(state)).toEqual(result);
        expect(() => assertStoryboardPromptSource(state, result)).not.toThrow();
      }
      expect(state).toEqual(saved);
    },
  );
  it("uses the same derived child POV camera as rendering", async () => {
    const state = stateWith(3);
    state.camera.viewpointRosterId = "r2";
    const spec = normalizeStoryboardShot(state);
    expect(spec.camera.position).toEqual([1, 1.1232, 0]);
    const general = await generic.compileStoryboard(state);
    expect(general.prompt).toContain("position=[1,1.1232,0]");
    const targeted = await seedance.compileStoryboard(state);
    expect(targeted.prompt).toContain("阿文的眼睛位置");
    expect(targeted.prompt).not.toContain("focal=");
    // Paste-ready text: the D026 qualification travels in the export notes instead.
    expect(targeted.prompt).not.toContain("不代表官方 Seedance 支持");
    expect(targeted.prompt).not.toContain("source:");
    expect(SEEDANCE_QUALIFICATION_NOTE).toContain("不代表官方 Seedance 支持");
  });
  it("detects same-ID edits to name/action/camera and slot binding", async () => {
    const state = stateWith(2);
    const result = await seedance.compileStoryboard(state);
    for (const mutate of [
      (next: StoryboardShotState) => {
        next.cast[0].displayName = "改名";
      },
      (next: StoryboardShotState) => {
        next.actionText = "新动作";
      },
      (next: StoryboardShotState) => {
        next.camera.focalLengthMm = 75;
      },
    ]) {
      const next = structuredClone(state);
      mutate(next);
      expect(() => assertStoryboardPromptSource(next, result)).toThrow(/frozen shot/);
    }
  });
  it("resolves legacy subject slots through explicit bindings and keeps optics checks count-gated", async () => {
    const preset = legacyTemplateToSlotPreset((await loadRealTemplates())[0]);
    preset.semantics.subjects = ["slot_1_primary"];
    preset.semantics.optics = ["focal_75mm"];
    const exact = applySlotPreset(stateWith(2), preset).state;
    exact.camera.focalLengthMm = 24;
    const output = await seedance.compileStoryboard(exact);
    expect(output.prompt).toContain("林风为主要主体");
    expect(output.prompt).not.toContain("focal_75mm");
    expect(output.prompt).not.toContain("character_a");
    expect(output.warnings.some((warning) => warning.includes("conflicts with camera"))).toBe(true);
    const extra = applySlotPreset(stateWith(3), preset).state;
    extra.camera.focalLengthMm = 24;
    const surplus = await seedance.compileStoryboard(extra);
    expect(
      surplus.warnings.some((warning) => warning.includes("acceptance is not guaranteed")),
    ).toBe(true);
    expect(surplus.warnings.some((warning) => warning.includes("conflicts with camera"))).toBe(
      false,
    );
    const missing = await seedance.compileStoryboard(applySlotPreset(stateWith(0), preset).state);
    expect(missing.warnings.some((warning) => warning.includes("no cast binding"))).toBe(true);
  });
  it("rejects invalid geometry before generating any prompt", async () => {
    const state = stateWith(1);
    state.camera.focalLengthMm = NaN;
    await expect(seedance.compileStoryboard(state)).rejects.toThrow();
  });
});
