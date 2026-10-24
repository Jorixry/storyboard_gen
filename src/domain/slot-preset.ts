/** Runtime slot-preset representation, derived from validated format-2 content templates. */
import { z } from "zod";
import {
  cameraStateSchema,
  promptSemanticsSchema,
  vec3Schema,
  aspectRatioSchema,
  FOCAL_LENGTH_MIN_MM,
  FOCAL_LENGTH_MAX_MM,
} from "./schemas";
import {
  contentTemplateSchema,
  legacySemanticsToSlots,
  type ContentTemplate,
} from "./content-template";
import { shotTemplateSchema, reviewStatusSchema, templateIdSchema } from "./shot-template";
import { storyboardShotSchema, type StoryboardShotState } from "./storyboard-shot";
import { MIN_CHARACTER_SEPARATION_M } from "./engineering-constraints";

/** Legacy boundary alias: character_a/character_b tokens become slot_1/slot_2. */
export const migrateLegacySemanticSlots = legacySemanticsToSlots;

/** Rear-wall staging line for surplus cast (D047); first free spot wins. */
export const STAGING_POSITIONS: readonly [number, number, number][] = [
  -2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4,
].map((x) => [x, 0, -2.1] as [number, number, number]);

const slotSchema = z.strictObject({
  id: z.string().min(1),
  position: vec3Schema.refine((position) => position[1] === 0, "slot must be on floor"),
  yawDeg: z.number().finite().min(-360).max(360),
  lookAtSlotId: z.string().min(1).optional(),
  role: z.enum(["subject", "viewer"]).default("subject"),
});
export const slotPresetSchema = z
  .strictObject({
    id: templateIdSchema,
    version: z.number().int().positive(),
    reviewStatus: reviewStatusSchema,
    aspectRatio: aspectRatioSchema,
    slots: z.array(slotSchema),
    camera: cameraStateSchema,
    semantics: promptSemanticsSchema,
  })
  .superRefine((preset, ctx) => {
    const ids = preset.slots.map((slot) => slot.id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: "custom", path: ["slots"], message: "duplicate slot ID" });
    if (preset.slots.filter((slot) => slot.role === "viewer").length > 1)
      ctx.addIssue({ code: "custom", path: ["slots"], message: "one POV viewer per shot" });
    preset.slots.forEach((slot, index) => {
      if (slot.lookAtSlotId && (slot.lookAtSlotId === slot.id || !ids.includes(slot.lookAtSlotId)))
        ctx.addIssue({ code: "custom", path: ["slots", index], message: "invalid look-at slot" });
    });
  });
export type SlotPreset = z.infer<typeof slotPresetSchema>;

/** Format-2 content template -> runtime preset. Never changes version or approval. */
export function contentTemplateToSlotPreset(input: ContentTemplate): SlotPreset {
  const template = contentTemplateSchema.parse(input);
  return slotPresetSchema.parse({
    id: template.id,
    version: template.version,
    reviewStatus: template.reviewStatus,
    aspectRatio: template.scene.aspectRatio,
    slots: template.slots.map((slot) => ({
      id: slot.id,
      position: slot.position,
      yawDeg: slot.rotationYDeg,
      ...(slot.lookAtSlot ? { lookAtSlotId: slot.lookAtSlot } : {}),
      role: slot.role ?? "subject",
    })),
    camera: {
      ...template.camera,
      safeRanges: { focalLengthMm: [FOCAL_LENGTH_MIN_MM, FOCAL_LENGTH_MAX_MM] },
    },
    // Creator state is static (D037); legacy motion tokens stay in the template only.
    semantics: { ...template.promptSemantics, motion: [] },
  });
}

/** Compatibility conversion of a legacy v1 template view, not a version bump or approval. */
export function legacyTemplateToSlotPreset(input: unknown): SlotPreset {
  const template = shotTemplateSchema.parse(input);
  const ids = ["character_a", "character_b"] as const;
  return slotPresetSchema.parse({
    id: template.id,
    version: template.version,
    reviewStatus: template.reviewStatus,
    aspectRatio: template.scene.aspectRatio,
    slots: ids.map((id, index) => {
      const character = template.characters.find((member) => member.id === id)!;
      return {
        id: `slot_${index + 1}`,
        position: character.position,
        yawDeg: character.rotationYDeg,
        role: "subject",
      };
    }),
    camera: {
      ...template.camera,
      safeRanges: { focalLengthMm: [FOCAL_LENGTH_MIN_MM, FOCAL_LENGTH_MAX_MM] },
    },
    semantics: { ...migrateLegacySemanticSlots(template.promptSemantics), motion: [] },
  });
}

export function applySlotPreset(
  input: StoryboardShotState,
  presetInput: SlotPreset,
): { state: StoryboardShotState; warnings: string[] } {
  const state = storyboardShotSchema.parse(input);
  const preset = slotPresetSchema.parse(presetInput);
  const warnings: string[] = [];
  if (state.cast.length !== preset.slots.length)
    warnings.push("出场人数与模板不同，模板验收规则不再保证。");
  if (state.aspectRatio !== preset.aspectRatio)
    warnings.push("保留分镜板画幅；与模板画幅不同，构图需要复核。");
  const occupied = preset.slots.slice(0, state.cast.length).map((slot) => slot.position);
  let staged = 0;
  const cast = state.cast.map((member, index) => {
    const slot = preset.slots[index];
    if (!slot) {
      // Rear-wall staging; select the first free location without moving existing slots.
      const candidate = STAGING_POSITIONS.find(
        (position) =>
          occupied.every(
            (other) =>
              Math.hypot(position[0] - other[0], position[2] - other[2]) >=
              MIN_CHARACTER_SEPARATION_M,
          ) &&
          Math.hypot(
            position[0] - preset.camera.position[0],
            position[2] - preset.camera.position[2],
          ) >= 0.3,
      );
      if (!candidate) throw new Error("没有可用候场位，未应用模板");
      occupied.push(candidate);
      staged += 1;
      return {
        ...member,
        position: [...candidate] as [number, number, number],
        facing: { mode: "free" as const, yawDeg: 0 },
        staged: true,
      };
    }
    const targetIndex = preset.slots.findIndex((candidate) => candidate.id === slot.lookAtSlotId);
    const target = state.cast[targetIndex];
    return {
      ...member,
      position: [...slot.position] as [number, number, number],
      facing: target
        ? { mode: "lookAt" as const, rosterId: target.rosterId }
        : { mode: "free" as const, yawDeg: slot.yawDeg },
      staged: false,
    };
  });
  if (staged > 0)
    warnings.push(`${staged} 名角色在后墙候场位，仍可能出现在画面中；保存前请确认或移出。`);
  const viewerIndex = preset.slots.findIndex((slot) => slot.role === "viewer");
  const viewerId = state.cast[viewerIndex]?.rosterId;
  const camera = {
    ...preset.camera,
    ...(viewerId === undefined ? {} : { viewpointRosterId: viewerId }),
  };
  const appliedSnapshot = {
    aspectRatio: state.aspectRatio,
    camera,
    cast,
    semantics: preset.semantics,
  };
  const subjects = cast.filter((member) => !member.staged && member.rosterId !== viewerId);
  const base: Partial<StoryboardShotState> = { ...state };
  delete base.axisRoleIds;
  return {
    state: storyboardShotSchema.parse({
      ...base,
      ...appliedSnapshot,
      // Default dialogue axis: the first two visible slot occupants (D043).
      ...(subjects.length >= 2 && viewerId === undefined
        ? { axisRoleIds: [subjects[0].rosterId, subjects[1].rosterId] }
        : {}),
      templateRef: {
        id: preset.id,
        version: preset.version,
        reviewStatus: preset.reviewStatus,
        expectedCastCount: preset.slots.length,
        templateAspectRatio: preset.aspectRatio,
        appliedSnapshot,
        slotBindings: preset.slots.flatMap((slot, index) =>
          state.cast[index] ? [{ slotId: slot.id, rosterId: state.cast[index].rosterId }] : [],
        ),
      },
    }),
    warnings,
  };
}
