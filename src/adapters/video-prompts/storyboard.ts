/** Shared v2 normalization/rendering for the existing generic and Seedance adapters. */
import { canonicalJson } from "@/domain/shot-state";
import {
  resolveCastYaw,
  resolveStoryboardCamera,
  storyboardShotSchema,
  type StoryboardShotState,
} from "@/domain/storyboard-shot";
import type { VideoPromptAdapterConfig } from "@/domain/video-adapter-config";
import type { CompiledPrompt } from "./types";

export type StoryboardCompiledPrompt = Omit<CompiledPrompt, "source"> & {
  source: {
    shotStateId: string;
    shotStateSchemaVersion: 2;
    stateFingerprint: string;
    templateId?: string;
    templateVersion?: number;
    templateReviewStatus?: string;
  };
};
export interface StoryboardVideoPromptAdapter {
  compileStoryboard(input: StoryboardShotState): Promise<StoryboardCompiledPrompt>;
}

export function normalizeStoryboardShot(input: StoryboardShotState) {
  const state = storyboardShotSchema.parse(input);
  return {
    state,
    stateFingerprint: canonicalJson(state),
    camera: resolveStoryboardCamera(state),
    cast: state.cast.map((member) => ({ ...member, yawDeg: resolveCastYaw(member, state.cast) })),
  };
}

/**
 * D026/D036 qualification. It travels with every creator export (notes file)
 * instead of inside the paste-ready Seedance text.
 */
export const SEEDANCE_QUALIFICATION_NOTE =
  "Seedance prompt 为工程推导草案（D026 暂定），不代表官方 Seedance 支持；构图以同源白模参考图为准。";

/** Unknown directing tokens remain visible and flagged (once, collectively), never guessed. */
function resolveSemanticToken(
  token: string,
  state: StoryboardShotState,
  warnings: string[],
  uninterpreted: string[],
  category: string,
  seedance: boolean,
): string {
  const primary = /^(slot_\d+)_primary$/.exec(token);
  if (category === "subjects" && primary) {
    const binding = state.templateRef?.slotBindings.find((item) => item.slotId === primary[1]);
    const role = state.cast.find((member) => member.rosterId === binding?.rosterId);
    if (role) return `${role.displayName}为主要主体`;
  }
  if (category === "optics" && /^focal_\d+(?:\.\d+)?mm$/.test(token)) {
    return seedance ? "焦段观感遵循同源白模参考图" : token;
  }
  const expanded = token.replace(/\bslot_\d+(?=_|\b)/g, (slotId) => {
    const binding = state.templateRef?.slotBindings.find((item) => item.slotId === slotId);
    const role = state.cast.find((member) => member.rosterId === binding?.rosterId);
    if (!role) {
      warnings.push(`semantic: ${slotId} has no cast binding`);
      return `未出场槽位(${slotId})`;
    }
    return role.displayName;
  });
  uninterpreted.push(token);
  return expanded;
}

export function compileStoryboardAdapter(
  input: StoryboardShotState,
  config: VideoPromptAdapterConfig,
  adapterId: string,
): StoryboardCompiledPrompt {
  const { state, stateFingerprint, camera, cast } = normalizeStoryboardShot(input);
  const seedance = adapterId === "seedance_video";
  const warnings: string[] = [];
  if (!config.constraints.preserveStructuredFacts)
    throw new Error("Adapter must preserve structured facts");
  if (config.constraints.allowLlmPolish)
    warnings.push("polish: requested but not implemented; deterministic output only");
  const reference = state.templateRef;
  if (!reference) warnings.push("template: free composition; not professionally verified");
  else if (reference.reviewStatus !== "approved")
    warnings.push(`template: ${reference.reviewStatus}; not professionally verified`);
  // Count is measured against the full template slot list, not only occupied bindings.
  const expectedCount = reference?.expectedCastCount;
  const countMatches = expectedCount !== undefined && expectedCount === cast.length;
  if (reference && !countMatches)
    warnings.push(
      "template: cast count differs or is unavailable; template acceptance is not guaranteed",
    );
  if (cast.some((role) => role.staged))
    warnings.push("cast: staged roles remain in scene and may appear in the image");
  if (reference && state.aspectRatio !== reference.templateAspectRatio)
    warnings.push("template: aspect changed; composition needs review");
  if (reference && countMatches) {
    for (const token of state.semantics.optics) {
      const match = /^focal_(\d+(?:\.\d+)?)mm$/.exec(token);
      if (match && Number(match[1]) !== camera.focalLengthMm)
        warnings.push(`optics: ${token} conflicts with camera focal ${camera.focalLengthMm}mm`);
    }
    for (const token of state.semantics.subjects) {
      const primary = /^(slot_\d+)_primary$/.exec(token);
      const binding = reference.slotBindings.find((item) => item.slotId === primary?.[1]);
      const role = cast.find((member) => member.rosterId === binding?.rosterId);
      if (!role) continue;
      const distance = (member: typeof role) =>
        Math.hypot(member.position[0] - camera.target[0], member.position[2] - camera.target[2]);
      if (cast.some((candidate) => distance(candidate) < distance(role)))
        warnings.push(
          `subjects: ${token} conflicts with camera-target prominence (engineering check)`,
        );
    }
  }
  if (state.semantics.motion.some((token) => token !== "static" && token !== "static_camera"))
    warnings.push(
      "motion: creator state is static; legacy or incompatible motion tokens were not rendered",
    );
  const uninterpreted: string[] = [];
  const semanticLines = config.ordering.flatMap((category) => {
    if (category === "motion") return ["motion: static"];
    const tokens = state.semantics[category].map((token) =>
      resolveSemanticToken(token, state, warnings, uninterpreted, category, seedance),
    );
    return tokens.length ? [`${category}: ${tokens.join("; ")}`] : [];
  });
  if (uninterpreted.length)
    warnings.push(
      `semantic: ${uninterpreted.length} directing token(s) kept verbatim (no approved wording yet): ${uninterpreted.join(", ")}`,
    );
  const source: StoryboardCompiledPrompt["source"] = {
    shotStateId: state.id,
    shotStateSchemaVersion: 2,
    stateFingerprint,
    ...(reference
      ? {
          templateId: reference.id,
          templateVersion: reference.version,
          templateReviewStatus: reference.reviewStatus,
        }
      : {}),
  };
  const viewer = cast.find((role) => role.rosterId === camera.viewpointRosterId);
  const visibleCast = cast.filter((role) => role.rosterId !== camera.viewpointRosterId);
  const onStage = visibleCast.filter((role) => !role.staged);
  const staged = visibleCast.filter((role) => role.staged);
  const describe = (role: (typeof cast)[number]) =>
    `${role.displayName}（${role.heightClass === "child" ? "儿童" : "成人"}）`;
  // The Seedance text is paste-ready: provenance lives in `source` and the export notes.
  const lines = [
    ...(seedance
      ? []
      : [
          "通用镜头描述：由结构化镜头状态确定性编译。",
          `source: shot-state=${state.id} state-schema=v2 adapter=${adapterId}@2.0.0`,
        ]),
    `画面：单镜头，画幅 ${state.aspectRatio}。`,
    ...(state.sceneDescription.trim() ? [`场景：${state.sceneDescription.trim()}`] : []),
    ...(state.sceneTag.trim() ? [`场景标签：${state.sceneTag.trim()}`] : []),
    "运镜：固定机位，画面保持稳定。",
    onStage.length
      ? `主体：${onStage.map(describe).join("、")}。`
      : cast.length === 0
        ? "主体：空镜，无出场角色。"
        : viewer && visibleCast.length === 0
          ? "主体：主观视角，无其他出场角色。"
          : "主体：无主要出场角色。",
    ...(staged.length ? [`背景：${staged.map(describe).join("、")}在后方候场。`] : []),
    ...(viewer ? [`视角：${viewer.displayName}的眼睛位置；视点角色不显示在相机画面中。`] : []),
    ...visibleCast.map((role) => {
      const facing = role.facing;
      const target =
        facing.mode === "lookAt"
          ? cast.find((candidate) => candidate.rosterId === facing.rosterId)?.displayName
          : undefined;
      return target
        ? `朝向：${role.displayName}看向${target}。`
        : seedance
          ? `朝向：${role.displayName}保持参考白模中的朝向。`
          : `朝向：${role.displayName} yaw=${role.yawDeg}°。`;
    }),
    ...(seedance
      ? ["构图与人物站位遵循同源白模参考图。"]
      : [
          `相机：position=${JSON.stringify(camera.position)} target=${JSON.stringify(camera.target)} focal=${camera.focalLengthMm}mm`,
          ...cast.map((role) => `站位：${role.displayName} ${JSON.stringify(role.position)}`),
        ]),
    ...(state.actionText.trim() ? ["", `动作：${state.actionText.trim()}`] : []),
    ...(state.styleTokens.length ? ["", `风格：${state.styleTokens.join("；")}`] : []),
    "",
    ...semanticLines,
  ];
  return {
    adapterId,
    adapterVersion: "2.0.0",
    adapterConfigVersion: config.version,
    prompt: lines.join("\n"),
    warnings,
    source,
  };
}

export function assertStoryboardPromptSource(
  state: StoryboardShotState,
  prompt: StoryboardCompiledPrompt,
): void {
  const normalized = normalizeStoryboardShot(state);
  if (
    prompt.source.shotStateId !== normalized.state.id ||
    prompt.source.shotStateSchemaVersion !== 2 ||
    prompt.source.stateFingerprint !== normalized.stateFingerprint ||
    prompt.source.templateId !== state.templateRef?.id ||
    prompt.source.templateVersion !== state.templateRef?.version ||
    prompt.source.templateReviewStatus !== state.templateRef?.reviewStatus
  )
    throw new Error("Prompt does not match the complete frozen shot state");
}
