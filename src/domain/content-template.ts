/**
 * Content template format 2 (P9B1/P9B3, D041/D042/D035): the YAML source of
 * truth under content/templates/ describes blocking SLOTS instead of the fixed
 * character_a/character_b pair. It mirrors
 * content/schema/shot-template.schema.json; the content pipeline runs both.
 *
 * Legacy consumers (the advanced v1 studio/export at /dev) receive a derived
 * `ShotTemplate` view through `toLegacyShotTemplate`. That conversion is the
 * only place where slot_1/slot_2 become character_a/character_b again.
 *
 * Framework-independent by contract: no React/Next/Three.js/provider imports.
 */
import { z } from "zod";

import {
  aspectRatioSchema,
  focalLengthSchema,
  movementStateSchema,
  promptSemanticsSchema,
  scenePresetIdSchema,
  shotSizeSchema,
  vec3Schema,
  type PromptSemantics,
} from "./schemas";
import {
  directorRuleIdsSchema,
  reviewStatusSchema,
  shotTemplateSchema,
  templateDisplaySchema,
  templateIdSchema,
  type ShotTemplate,
} from "./shot-template";

export const CONTENT_TEMPLATE_FORMAT_VERSION = 2;
/** Product cast limit (D041). Duplicated in storyboard-shot.ts MAX_CAST by test. */
export const CONTENT_MAX_SLOTS = 3;

export const slotIdSchema = z.string().regex(/^slot_[1-9]$/, "slot ids are slot_1..slot_9");

export const contentSlotSchema = z.strictObject({
  id: slotIdSchema,
  position: vec3Schema,
  rotationYDeg: z.number().finite().min(-360).max(360),
  /** Facing follows this slot's occupant when both are present (D043 look-at). */
  lookAtSlot: slotIdSchema.optional(),
  /** `viewer`: the camera is this role's eyes and the role is hidden in camera view. */
  role: z.enum(["subject", "viewer"]).optional(),
});
export type ContentSlot = z.infer<typeof contentSlotSchema>;

export const formatMigrationSchema = z.strictObject({
  /** The approved/reviewed version whose geometry this version carries unchanged. */
  fromVersion: z.number().int().min(1),
  kind: z.literal("format_only"),
  /** Repository-relative path to the evidence/approval record. */
  evidence: z.string().min(1),
});

export const contentTemplateSchema = z
  .strictObject({
    formatVersion: z.literal(CONTENT_TEMPLATE_FORMAT_VERSION),
    id: templateIdSchema,
    version: z.number().finite().int().min(1),
    reviewStatus: reviewStatusSchema,
    display: templateDisplaySchema,
    scene: z.strictObject({ presetId: scenePresetIdSchema, aspectRatio: aspectRatioSchema }),
    slots: z.array(contentSlotSchema).max(CONTENT_MAX_SLOTS),
    camera: z.strictObject({
      position: vec3Schema,
      target: vec3Schema,
      focalLengthMm: focalLengthSchema,
      shotSize: shotSizeSchema,
    }),
    /** Legacy advanced-export data only; the creator MVP is static (D037). */
    movement: movementStateSchema.optional(),
    directorRuleIds: directorRuleIdsSchema,
    promptSemantics: promptSemanticsSchema,
    acceptance: z.array(z.string().min(1)).min(1),
    directorNotes: z.string().optional(),
    formatMigration: formatMigrationSchema.optional(),
  })
  .superRefine((template, ctx) => {
    template.slots.forEach((slot, index) => {
      if (slot.id !== `slot_${index + 1}`) {
        ctx.addIssue({
          code: "custom",
          path: ["slots", index, "id"],
          message: `slots must be numbered in order; expected "slot_${index + 1}"`,
        });
      }
      if (slot.position[1] !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["slots", index, "position", 1],
          message: "slots stand on the floor (y must be 0)",
        });
      }
      if (
        slot.lookAtSlot !== undefined &&
        (slot.lookAtSlot === slot.id || !template.slots.some((s) => s.id === slot.lookAtSlot))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["slots", index, "lookAtSlot"],
          message: "lookAtSlot must name another slot of this template",
        });
      }
    });
    if (template.slots.filter((slot) => slot.role === "viewer").length > 1) {
      ctx.addIssue({ code: "custom", path: ["slots"], message: "at most one viewer slot" });
    }
    for (const [category, tokens] of Object.entries(template.promptSemantics)) {
      tokens.forEach((token, index) => {
        for (const match of token.matchAll(/slot_(\d+)/g)) {
          if (Number(match[1]) > template.slots.length) {
            ctx.addIssue({
              code: "custom",
              path: ["promptSemantics", category, index],
              message: `semantic token references ${match[0]}, which this template does not define`,
            });
          }
        }
        if (/character_[ab](?=_|$)/.test(token)) {
          ctx.addIssue({
            code: "custom",
            path: ["promptSemantics", category, index],
            message: "format 2 templates reference slots (slot_1...), not character_a/character_b",
          });
        }
      });
    }
  });
export type ContentTemplate = z.infer<typeof contentTemplateSchema>;

/** Composite presets (D046): saving creates one ordered shot per component. */
export const compositeTemplateSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    id: templateIdSchema,
    version: z.number().int().min(1),
    reviewStatus: reviewStatusSchema,
    display: templateDisplaySchema
      .pick({
        nameZh: true,
        plainDescriptionZh: true,
        narrativePurposeZh: true,
        emotionalEffectsZh: true,
        whenToUseZh: true,
      })
      .partial({ narrativePurposeZh: true, emotionalEffectsZh: true, whenToUseZh: true }),
    components: z.array(templateIdSchema).min(2),
    acceptance: z.array(z.string().min(1)).min(1),
    directorNotes: z.string().optional(),
  })
  .superRefine((composite, ctx) => {
    if (new Set(composite.components).size !== composite.components.length) {
      ctx.addIssue({ code: "custom", path: ["components"], message: "duplicate component" });
    }
  });
export type CompositeTemplate = z.infer<typeof compositeTemplateSchema>;

const LEGACY_IDS = ["character_a", "character_b"] as const;

function mapSemantics(semantics: PromptSemantics, map: (token: string) => string): PromptSemantics {
  return {
    subjects: semantics.subjects.map(map),
    composition: semantics.composition.map(map),
    optics: semantics.optics.map(map),
    motion: semantics.motion.map(map),
    continuity: semantics.continuity.map(map),
  };
}

/** slot_1 -> character_a, slot_2 -> character_b (legacy boundary only). */
export function slotTokenToLegacy(token: string): string {
  return token.replace(/slot_1(?=_|$)/g, "character_a").replace(/slot_2(?=_|$)/g, "character_b");
}

/** character_a -> slot_1, character_b -> slot_2 (legacy boundary only). */
export function legacyTokenToSlot(token: string): string {
  return token.replace(/character_a(?=_|$)/g, "slot_1").replace(/character_b(?=_|$)/g, "slot_2");
}

export function legacySemanticsToSlots(semantics: PromptSemantics): PromptSemantics {
  return mapSemantics(semantics, legacyTokenToSlot);
}

/**
 * Whether the legacy v1 studio/export can represent this template: exactly two
 * free-facing subject slots, and legacy movement data.
 */
export function isLegacyCompatible(template: ContentTemplate): boolean {
  return toLegacyShotTemplate(template) !== null;
}

/** Derived legacy view for the v1 advanced path; null when not representable. */
export function toLegacyShotTemplate(input: ContentTemplate): ShotTemplate | null {
  const template = contentTemplateSchema.parse(input);
  if (
    template.slots.length !== 2 ||
    template.slots.some((slot) => slot.role === "viewer" || slot.lookAtSlot !== undefined) ||
    template.movement === undefined
  ) {
    return null;
  }
  const result = shotTemplateSchema.safeParse({
    id: template.id,
    version: template.version,
    reviewStatus: template.reviewStatus,
    display: template.display,
    scene: template.scene,
    characters: template.slots.map((slot, index) => ({
      id: LEGACY_IDS[index],
      position: slot.position,
      rotationYDeg: slot.rotationYDeg,
    })),
    camera: template.camera,
    movement: template.movement,
    directorRuleIds: template.directorRuleIds,
    promptSemantics: mapSemantics(template.promptSemantics, slotTokenToLegacy),
    acceptance: template.acceptance,
    ...(template.directorNotes === undefined ? {} : { directorNotes: template.directorNotes }),
  });
  return result.success ? result.data : null;
}

/**
 * True when `template` may stand in for the legacy `version` under D035: the
 * same version, or a declared format-only migration from exactly that version.
 */
export function acceptsLegacyVersion(template: ContentTemplate, version: number): boolean {
  return template.version === version || template.formatMigration?.fromVersion === version;
}
