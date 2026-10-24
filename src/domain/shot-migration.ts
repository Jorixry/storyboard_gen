/** Deterministic v1 boundary. Preserve the complete original for legacy advanced export. */
import { z } from "zod";
import {
  acceptsLegacyVersion,
  contentTemplateSchema,
  legacySemanticsToSlots,
  toLegacyShotTemplate,
} from "./content-template";
import { createShotStateFromTemplate, shotStateSchema, type ShotState } from "./shot-state";
import { storyboardShotSchema } from "./storyboard-shot";

export const migratedShotSchema = z.strictObject({
  state: storyboardShotSchema,
  legacySource: shotStateSchema,
});
export type MigratedShot = z.infer<typeof migratedShotSchema>;

export interface LegacyRoleBinding {
  rosterId: string;
  displayName: string;
}

/**
 * Migrates a v1 ShotState. `templateInput` is the format-2 content template
 * with the same id whose version equals the state's version or declares a
 * D035 format-only migration from it. `roles` maps character_a/character_b to
 * project roster entries (legacy import shares one roster across shots);
 * without it, per-shot roles are minted deterministically.
 */
export function migrateLegacyShot(
  input: unknown,
  templateInput: unknown,
  roles?: readonly [LegacyRoleBinding, LegacyRoleBinding],
): MigratedShot {
  const legacy = shotStateSchema.parse(input);
  const template = contentTemplateSchema.parse(templateInput);
  if (
    template.id !== legacy.template.id ||
    !acceptsLegacyVersion(template, legacy.template.version)
  ) {
    throw new Error("Migration requires the original template version or its format migration");
  }
  const legacyView = toLegacyShotTemplate(template);
  if (legacyView === null) throw new Error("Template has no legacy two-character form");
  const baseline = createShotStateFromTemplate(legacyView, { generateId: () => legacy.id });
  // Stable ids and explicit order are confined to this compatibility boundary.
  const legacyIds = ["character_a", "character_b"] as const;
  const bindings =
    roles ??
    ([
      { rosterId: `${legacy.id}:role:1`, displayName: "角色 A" },
      { rosterId: `${legacy.id}:role:2`, displayName: "角色 B" },
    ] as const);
  const mapCast = (source: ShotState) =>
    legacyIds.map((id, index) => {
      const character = source.characters.find((candidate) => candidate.id === id)!;
      return {
        rosterId: bindings[index].rosterId,
        displayName: bindings[index].displayName,
        heightClass: "adult" as const,
        position: [...character.position],
        facing: { mode: "free" as const, yawDeg: character.rotationYDeg },
        staged: false,
      };
    });
  const cast = mapCast(legacy);
  // Preserve semantic facts; movement is explicitly static in the new creator
  // state. Original movement semantics remain in legacySource, not silently lost.
  const semantics = legacySemanticsToSlots(legacy.semantics);
  semantics.motion = [];
  const snapshot = {
    aspectRatio: baseline.aspectRatio,
    camera: structuredClone(baseline.camera),
    cast: mapCast(baseline),
    semantics: { ...legacySemanticsToSlots(baseline.semantics), motion: [] },
  };
  return migratedShotSchema.parse({
    state: {
      aspectRatio: legacy.aspectRatio,
      camera: legacy.camera,
      cast,
      semantics,
      id: legacy.id,
      schemaVersion: 2,
      scene: legacy.scene,
      sceneDescription: "",
      sceneTag: "",
      movement: "static",
      actionText: "",
      styleTokens: [],
      axisRoleIds: cast.map((member) => member.rosterId),
      // The reference points at the current (format-equivalent) template so that
      // reset/diff work; legacySource keeps the original id@version.
      templateRef: {
        id: template.id,
        version: template.version,
        // Never upgrade the session's own approval level through migration.
        reviewStatus: legacy.template.reviewStatus,
        expectedCastCount: template.slots.length,
        templateAspectRatio: template.scene.aspectRatio,
        slotBindings: cast.map((member, index) => ({
          slotId: `slot_${index + 1}`,
          rosterId: member.rosterId,
        })),
        appliedSnapshot: snapshot,
      },
    },
    legacySource: legacy,
  });
}

/** Validated serialization retains both new state and the full legacy evidence. */
export function serializeMigratedShot(migration: MigratedShot): string {
  return JSON.stringify(migratedShotSchema.parse(migration));
}

export function parseMigratedShot(raw: string): MigratedShot {
  return migratedShotSchema.parse(JSON.parse(raw));
}
