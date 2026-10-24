import { z } from "zod";
import { aspectRatioSchema } from "./schemas";
import { canonicalJson, shotStateSchema } from "./shot-state";
import { reviewStatusSchema } from "./shot-template";
import {
  createEmptyStoryboardShot,
  rosterEntrySchema,
  storyboardShotSchema,
  type RosterEntry,
  type StoryboardShotState,
} from "./storyboard-shot";
import { removeCastMember, syncRosterFacts } from "./storyboard-commands";

export const MAX_RENDER_VERSIONS = 5;
export const storyboardPromptSchema = z.strictObject({
  adapterId: z.enum(["generic_video", "seedance_video"]),
  adapterVersion: z.string().min(1),
  adapterConfigVersion: z.number().int().positive(),
  prompt: z.string().min(1),
  warnings: z.array(z.string()),
  source: z.strictObject({
    shotStateId: z.string().min(1),
    shotStateSchemaVersion: z.literal(2),
    stateFingerprint: z.string().min(1),
    templateId: z.string().min(1).optional(),
    templateVersion: z.number().int().positive().optional(),
    templateReviewStatus: reviewStatusSchema.optional(),
  }),
});

export const renderVersionSchema = z
  .strictObject({
    id: z.string().min(1),
    createdAt: z.string().datetime(),
    state: storyboardShotSchema,
    image: z.strictObject({
      assetId: z.string().regex(/^[a-zA-Z0-9_-]+$/),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
    prompt: storyboardPromptSchema,
  })
  .superRefine((version, ctx) => {
    const source = version.prompt.source;
    const template = version.state.templateRef;
    if (
      source.stateFingerprint !== canonicalJson(version.state) ||
      source.shotStateId !== version.state.id ||
      source.templateId !== template?.id ||
      source.templateVersion !== template?.version ||
      source.templateReviewStatus !== template?.reviewStatus
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["prompt", "source"],
        message: "prompt must come from the frozen version state",
      });
    }
    const ratio = version.state.aspectRatio === "16:9" ? 16 / 9 : 9 / 16;
    // Integer raster rounding permits at most one pixel in the long dimension.
    if (Math.abs(version.image.width - version.image.height * ratio) > 1)
      ctx.addIssue({
        code: "custom",
        path: ["image"],
        message: "image aspect does not match the frozen state",
      });
  });
export type RenderVersion = z.infer<typeof renderVersionSchema>;

export const storyboardEntrySchema = z
  .strictObject({
    state: storyboardShotSchema,
    versions: z.array(renderVersionSchema).max(MAX_RENDER_VERSIONS),
    selectedVersionId: z.string().min(1).optional(),
    legacySource: shotStateSchema.optional(),
  })
  .superRefine((shot, ctx) => {
    const ids = shot.versions.map((version) => version.id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: "custom", path: ["versions"], message: "duplicate version ID" });
    if (shot.versions.some((version) => version.state.id !== shot.state.id))
      ctx.addIssue({
        code: "custom",
        path: ["versions"],
        message: "version belongs to another shot",
      });
    if (shot.selectedVersionId !== undefined && !ids.includes(shot.selectedVersionId))
      ctx.addIssue({
        code: "custom",
        path: ["selectedVersionId"],
        message: "selected version is absent",
      });
    if (ids.length > 0 && shot.selectedVersionId === undefined)
      ctx.addIssue({
        code: "custom",
        path: ["selectedVersionId"],
        message: "rendered shot needs a selected version",
      });
    if (shot.legacySource && shot.legacySource.id !== shot.state.id)
      ctx.addIssue({
        code: "custom",
        path: ["legacySource"],
        message: "legacy source belongs to another shot",
      });
  });

export const storyboardProjectSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    name: z.string().trim().min(1),
    aspectRatio: aspectRatioSchema,
    sceneDescription: z.string().trim().min(1),
    roster: z.array(rosterEntrySchema),
    shots: z.array(storyboardEntrySchema),
  })
  .superRefine((project, ctx) => {
    const roleIds = project.roster.map((role) => role.id);
    const shotIds = project.shots.map((shot) => shot.state.id);
    if (new Set(roleIds).size !== roleIds.length)
      ctx.addIssue({ code: "custom", path: ["roster"], message: "duplicate roster ID" });
    if (new Set(shotIds).size !== shotIds.length)
      ctx.addIssue({ code: "custom", path: ["shots"], message: "duplicate shot ID" });
    project.shots.forEach((shot, index) => {
      if (shot.state.aspectRatio !== project.aspectRatio)
        ctx.addIssue({
          code: "custom",
          path: ["shots", index],
          message: "shot aspect must match storyboard",
        });
      if (shot.state.cast.some((role) => !roleIds.includes(role.rosterId)))
        ctx.addIssue({
          code: "custom",
          path: ["shots", index, "state", "cast"],
          message: "current cast must reference the project roster",
        });
      // Current (editable) states mirror the roster; only frozen versions keep old facts.
      shot.state.cast.forEach((role, castIndex) => {
        const entry = project.roster.find((candidate) => candidate.id === role.rosterId);
        if (
          entry &&
          (entry.displayName !== role.displayName || entry.heightClass !== role.heightClass)
        )
          ctx.addIssue({
            code: "custom",
            path: ["shots", index, "state", "cast", castIndex],
            message: "current cast name/height must match the roster entry",
          });
      });
      // Historical versions carry complete role snapshots; they may refer to a removed roster entry.
    });
  });
export type StoryboardProject = z.infer<typeof storyboardProjectSchema>;
export type StoryboardEntry = StoryboardProject["shots"][number];

export function createStoryboardProject(input: {
  id: string;
  firstShotId: string;
  name: string;
  aspectRatio: "16:9" | "9:16";
  sceneDescription: string;
}): StoryboardProject {
  const { firstShotId, ...metadata } = input;
  return storyboardProjectSchema.parse({
    ...metadata,
    schemaVersion: 1,
    roster: [],
    shots: [
      {
        state: createEmptyStoryboardShot({
          id: firstShotId,
          aspectRatio: input.aspectRatio,
          sceneDescription: input.sceneDescription.trim(),
        }),
        versions: [],
      },
    ],
  });
}

function editShot(
  input: StoryboardProject,
  shotId: string,
  edit: (shot: StoryboardProject["shots"][number]) => void,
): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  const shot = project.shots.find((candidate) => candidate.state.id === shotId);
  if (!shot) throw new Error("Shot not found");
  edit(shot);
  return storyboardProjectSchema.parse(project);
}

export function updateStoryboardShot(
  project: StoryboardProject,
  state: StoryboardShotState,
): StoryboardProject {
  return editShot(project, state.id, (shot) => {
    shot.state = storyboardShotSchema.parse(state);
  });
}

export function appendStoryboardShot(input: StoryboardProject, shotId: string): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  project.shots.push({
    state: createEmptyStoryboardShot({
      id: shotId,
      aspectRatio: project.aspectRatio,
      sceneDescription: project.sceneDescription,
    }),
    versions: [],
  });
  return storyboardProjectSchema.parse(project);
}

function pushVersion(shot: StoryboardEntry, input: RenderVersion): void {
  const version = renderVersionSchema.parse(input);
  if (canonicalJson(shot.state) !== canonicalJson(version.state))
    throw new Error("Render completed for an outdated editing state");
  if (shot.versions.some((item) => item.id === version.id))
    throw new Error("Duplicate render version ID");
  shot.versions = [...shot.versions, version].slice(-MAX_RENDER_VERSIONS);
  // New render is selected; selectedVersionId can never refer to an evicted version.
  shot.selectedVersionId = version.id;
}

export function addRenderVersion(
  project: StoryboardProject,
  shotId: string,
  input: RenderVersion,
): StoryboardProject {
  return editShot(project, shotId, (shot) => pushVersion(shot, input));
}

/** Draft-entry form used by the editor before the shot is saved to the board. */
export function addVersionToEntry(input: StoryboardEntry, version: RenderVersion): StoryboardEntry {
  const entry = storyboardEntrySchema.parse(input);
  pushVersion(entry, version);
  return storyboardEntrySchema.parse(entry);
}

export function selectVersionInEntry(input: StoryboardEntry, versionId: string): StoryboardEntry {
  return storyboardEntrySchema.parse({ ...input, selectedVersionId: versionId });
}

export function selectRenderVersion(
  project: StoryboardProject,
  shotId: string,
  versionId: string,
): StoryboardProject {
  return editShot(project, shotId, (shot) => {
    shot.selectedVersionId = versionId;
  });
}

export function reorderStoryboardShots(input: StoryboardProject, ids: string[]): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  const byId = new Map(project.shots.map((shot) => [shot.state.id, shot]));
  if (
    ids.length !== byId.size ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !byId.has(id))
  )
    throw new Error("Order must contain every shot exactly once");
  project.shots = ids.map((id) => byId.get(id)!);
  return project;
}

export function deleteStoryboardShot(input: StoryboardProject, shotId: string): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  if (!project.shots.some((shot) => shot.state.id === shotId)) throw new Error("Shot not found");
  project.shots = project.shots.filter((shot) => shot.state.id !== shotId);
  return project;
}

export function storyboardGroups(project: StoryboardProject): StoryboardProject["shots"][] {
  const shots = storyboardProjectSchema.parse(project).shots;
  return Array.from({ length: Math.ceil(shots.length / 9) }, (_, index) =>
    shots.slice(index * 9, index * 9 + 9),
  );
}

// ---------------------------------------------------------------------------
// Roster (D039/D044): names are display data, ids are the references.
// ---------------------------------------------------------------------------

export function addRosterEntry(input: StoryboardProject, entry: RosterEntry): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  const role = rosterEntrySchema.parse(entry);
  if (project.roster.some((existing) => existing.id === role.id)) throw new Error("角色 ID 已存在");
  if (project.roster.some((existing) => existing.displayName === role.displayName))
    throw new Error(`已有名为「${role.displayName}」的角色`);
  project.roster.push(role);
  return storyboardProjectSchema.parse(project);
}

/** Renames / changes height; every CURRENT shot state follows, frozen versions do not. */
export function updateRosterEntry(input: StoryboardProject, entry: RosterEntry): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  const role = rosterEntrySchema.parse(entry);
  const index = project.roster.findIndex((existing) => existing.id === role.id);
  if (index < 0) throw new Error("角色不存在");
  if (
    project.roster.some(
      (existing) => existing.id !== role.id && existing.displayName === role.displayName,
    )
  )
    throw new Error(`已有名为「${role.displayName}」的角色`);
  project.roster[index] = role;
  project.shots = project.shots.map((shot) => ({
    ...shot,
    state: syncRosterFacts(shot.state, role).state,
  }));
  return storyboardProjectSchema.parse(project);
}

/** Removes a role from the roster and from every current shot state. */
export function removeRosterEntry(input: StoryboardProject, roleId: string): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  if (!project.roster.some((existing) => existing.id === roleId)) throw new Error("角色不存在");
  project.roster = project.roster.filter((existing) => existing.id !== roleId);
  project.shots = project.shots.map((shot) =>
    shot.state.cast.some((role) => role.rosterId === roleId)
      ? { ...shot, state: removeCastMember(shot.state, roleId).state }
      : shot,
  );
  return storyboardProjectSchema.parse(project);
}

// ---------------------------------------------------------------------------
// Shots on the board (D039/D047)
// ---------------------------------------------------------------------------

/**
 * Writes an edited draft entry onto the board. `replaceShotId` overwrites that
 * board slot (the replace flow only commits on save, D047); otherwise the
 * entry is inserted after `insertAfterShotId`, or appended.
 */
export function saveStoryboardEntry(
  input: StoryboardProject,
  entryInput: StoryboardEntry,
  options: { replaceShotId?: string; insertAfterShotId?: string } = {},
): StoryboardProject {
  const project = storyboardProjectSchema.parse(input);
  const entry = storyboardEntrySchema.parse(entryInput);
  const existingIndex = project.shots.findIndex((shot) => shot.state.id === entry.state.id);
  if (options.replaceShotId !== undefined) {
    const index = project.shots.findIndex((shot) => shot.state.id === options.replaceShotId);
    if (index < 0) throw new Error("要替换的镜头不存在");
    if (existingIndex >= 0 && existingIndex !== index) throw new Error("镜头 ID 冲突");
    project.shots[index] = entry;
  } else if (existingIndex >= 0) {
    project.shots[existingIndex] = entry;
  } else if (options.insertAfterShotId !== undefined) {
    const index = project.shots.findIndex((shot) => shot.state.id === options.insertAfterShotId);
    if (index < 0) throw new Error("插入位置不存在");
    project.shots.splice(index + 1, 0, entry);
  } else {
    project.shots.push(entry);
  }
  return storyboardProjectSchema.parse(project);
}

/** Saves several entries in order (composite presets, D046). */
export function appendStoryboardEntries(
  input: StoryboardProject,
  entries: readonly StoryboardEntry[],
): StoryboardProject {
  return entries.reduce((project, entry) => saveStoryboardEntry(project, entry), input);
}

export function selectedVersion(entry: StoryboardEntry): RenderVersion | undefined {
  return entry.versions.find((version) => version.id === entry.selectedVersionId);
}

/** True when a frozen version no longer matches the editable state (shown, not hidden). */
export function versionDiffersFromCurrent(entry: StoryboardEntry, version: RenderVersion): boolean {
  return canonicalJson(version.state) !== canonicalJson(entry.state);
}

/** Every image asset the project references (selected or not). */
export function referencedAssetIds(project: StoryboardProject): Set<string> {
  return new Set(
    project.shots.flatMap((shot) => shot.versions.map((version) => version.image.assetId)),
  );
}

/** Shot labels S01, S02… derive from order; never stored. */
export function shotLabel(index: number): string {
  return `S${String(index + 1).padStart(2, "0")}`;
}
