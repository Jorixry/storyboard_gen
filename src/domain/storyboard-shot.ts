/** ITER-01 canonical v2 contract. Legacy UI consumers migrate in subsequent packets. */
import { z } from "zod";

import {
  aspectRatioSchema,
  cameraStateSchema,
  FOCAL_LENGTH_MIN_MM,
  FOCAL_LENGTH_MAX_MM,
  promptSemanticsSchema,
  sceneStateSchema,
  vec3Schema,
} from "./schemas";
import { reviewStatusSchema, templateIdSchema } from "./shot-template";

export const MAX_CAST = 3;
export const STORYBOARD_SHOT_VERSION = 2;
/** Engineering preview proportions; child scale awaits director visual review. */
export const CAST_HEIGHT_SCALE = { adult: 1, child: 0.72 } as const;
export const ADULT_EYE_HEIGHT_M = 1.56;
export const roleIdSchema = z
  .string()
  .min(1)
  .refine((id) => id === id.trim(), "role ID must not contain surrounding whitespace");
export const heightClassSchema = z.enum(["adult", "child"]);
export const rosterEntrySchema = z.strictObject({
  id: roleIdSchema,
  displayName: z.string().trim().min(1),
  heightClass: heightClassSchema,
});
export type RosterEntry = z.infer<typeof rosterEntrySchema>;

export const facingSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("free"), yawDeg: z.number().finite().min(-360).max(360) }),
  z.strictObject({ mode: z.literal("lookAt"), rosterId: roleIdSchema }),
]);

export const castMemberSchema = z.strictObject({
  rosterId: roleIdSchema,
  // Resolved role data is frozen with each state, not looked up during historical export.
  displayName: z.string().trim().min(1),
  heightClass: heightClassSchema,
  position: vec3Schema.refine((position) => position[1] === 0, "cast must stand on the floor"),
  facing: facingSchema,
  staged: z.boolean(),
});
export type CastMember = z.infer<typeof castMemberSchema>;

export const castSchema = z
  .array(castMemberSchema)
  .max(MAX_CAST)
  .superRefine((cast, ctx) => {
    const ids = new Set<string>();
    cast.forEach((member, index) => {
      if (ids.has(member.rosterId)) {
        ctx.addIssue({ code: "custom", path: [index, "rosterId"], message: "duplicate cast role" });
      }
      ids.add(member.rosterId);
      if (member.facing.mode !== "lookAt") return;
      const targetId = member.facing.rosterId;
      const target = cast.find((candidate) => candidate.rosterId === targetId);
      if (!target || targetId === member.rosterId) {
        ctx.addIssue({
          code: "custom",
          path: [index, "facing"],
          message: "lookAt needs another cast role",
        });
      } else if (
        target.position[0] === member.position[0] &&
        target.position[2] === member.position[2]
      ) {
        ctx.addIssue({
          code: "custom",
          path: [index, "facing"],
          message: "lookAt direction is undefined at coincident positions",
        });
      }
    });
  });

const cameraSchema = cameraStateSchema.extend({ viewpointRosterId: roleIdSchema.optional() });

// This baseline has no nested template reference, so snapshots cannot recursively grow.
const geometrySnapshotSchema = z.strictObject({
  aspectRatio: aspectRatioSchema,
  camera: cameraSchema,
  cast: castSchema,
  semantics: promptSemanticsSchema,
});

export const templateReferenceSchema = z
  .strictObject({
    id: templateIdSchema,
    version: z.number().int().positive(),
    reviewStatus: reviewStatusSchema,
    expectedCastCount: z.number().int().nonnegative(),
    templateAspectRatio: aspectRatioSchema,
    slotBindings: z.array(z.strictObject({ slotId: z.string().min(1), rosterId: roleIdSchema })),
    appliedSnapshot: geometrySnapshotSchema,
  })
  .superRefine((reference, ctx) => {
    const slots = new Set<string>();
    const roles = new Set<string>();
    reference.slotBindings.forEach((binding, index) => {
      if (slots.has(binding.slotId) || roles.has(binding.rosterId)) {
        ctx.addIssue({
          code: "custom",
          path: ["slotBindings", index],
          message: "slot bindings must be one-to-one",
        });
      }
      if (!reference.appliedSnapshot.cast.some((member) => member.rosterId === binding.rosterId)) {
        ctx.addIssue({
          code: "custom",
          path: ["slotBindings", index],
          message: "slot binding absent from applied snapshot",
        });
      }
      slots.add(binding.slotId);
      roles.add(binding.rosterId);
    });
  });

export const storyboardShotSchema = z
  .strictObject({
    id: z.string().min(1),
    schemaVersion: z.literal(STORYBOARD_SHOT_VERSION),
    aspectRatio: aspectRatioSchema,
    scene: sceneStateSchema,
    sceneDescription: z.string(),
    sceneTag: z.string(),
    camera: cameraSchema,
    cast: castSchema,
    movement: z.literal("static"),
    actionText: z.string(),
    styleTokens: z
      .array(z.string().min(1))
      .refine((tokens) => new Set(tokens).size === tokens.length, "duplicate style token"),
    semantics: promptSemanticsSchema,
    templateRef: templateReferenceSchema.optional(),
    axisRoleIds: z.tuple([roleIdSchema, roleIdSchema]).optional(),
  })
  .superRefine((state, ctx) => {
    if (state.camera.position.every((value, index) => value === state.camera.target[index])) {
      ctx.addIssue({
        code: "custom",
        path: ["camera", "target"],
        message: "camera target must differ from position",
      });
    }
    const hasRole = (id: string) => state.cast.some((member) => member.rosterId === id);
    if (state.camera.viewpointRosterId && !hasRole(state.camera.viewpointRosterId)) {
      ctx.addIssue({
        code: "custom",
        path: ["camera", "viewpointRosterId"],
        message: "POV role is absent",
      });
    }
    if (
      state.axisRoleIds &&
      (state.axisRoleIds[0] === state.axisRoleIds[1] || !state.axisRoleIds.every(hasRole))
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["axisRoleIds"],
        message: "axis needs two different cast roles",
      });
    }
  });
export type StoryboardShotState = z.infer<typeof storyboardShotSchema>;

/** Resolves mutual look-at without recursion: only target positions affect yaw. */
export function resolveCastYaw(member: CastMember, cast: readonly CastMember[]): number {
  if (member.facing.mode === "free") return member.facing.yawDeg;
  const targetId = member.facing.rosterId;
  const target = cast.find((candidate) => candidate.rosterId === targetId);
  if (!target || targetId === member.rosterId) throw new Error("Invalid look-at target");
  const dx = target.position[0] - member.position[0];
  const dz = target.position[2] - member.position[2];
  if (dx === 0 && dz === 0) throw new Error("Undefined look-at direction");
  return (Math.atan2(dx, dz) * 180) / Math.PI;
}

/** Shared by renderer and prompt compilation: POV is derived, never a second stored camera. */
export function resolveStoryboardCamera(state: StoryboardShotState): StoryboardShotState["camera"] {
  const camera = structuredClone(state.camera);
  if (!camera.viewpointRosterId) return camera;
  const viewer = state.cast.find((member) => member.rosterId === camera.viewpointRosterId);
  if (!viewer) throw new Error("POV role is absent");
  const yaw = (resolveCastYaw(viewer, state.cast) * Math.PI) / 180;
  const horizontal = Math.hypot(
    camera.target[0] - camera.position[0],
    camera.target[2] - camera.position[2],
  );
  const pitch = Math.atan2(camera.target[1] - camera.position[1], horizontal);
  camera.position = [
    viewer.position[0],
    viewer.position[1] + ADULT_EYE_HEIGHT_M * CAST_HEIGHT_SCALE[viewer.heightClass],
    viewer.position[2],
  ];
  camera.target = [
    camera.position[0] + Math.sin(yaw) * Math.cos(pitch),
    camera.position[1] + Math.sin(pitch),
    camera.position[2] + Math.cos(yaw) * Math.cos(pitch),
  ];
  return camera;
}

/** Empty-room state has no invented template or professional approval. */
export function createEmptyStoryboardShot(input: {
  id: string;
  aspectRatio: "16:9" | "9:16";
  sceneDescription: string;
}): StoryboardShotState {
  return storyboardShotSchema.parse({
    ...input,
    schemaVersion: STORYBOARD_SHOT_VERSION,
    scene: { presetId: "dialogue_room" },
    sceneTag: "",
    camera: {
      position: [0, 1.6, 3],
      target: [0, 1.4, 0],
      focalLengthMm: 35,
      shotSize: "wide",
      safeRanges: { focalLengthMm: [FOCAL_LENGTH_MIN_MM, FOCAL_LENGTH_MAX_MM] },
    },
    cast: [],
    movement: "static",
    actionText: "",
    styleTokens: [],
    semantics: { subjects: [], composition: [], optics: [], motion: [], continuity: [] },
  });
}
