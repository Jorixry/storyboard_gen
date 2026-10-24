/**
 * Legacy single-shot session import (P11A, D039/D040). The v1 studio kept one
 * ShotState in localStorage; the storyboard home offers to turn it into a
 * one-shot storyboard. The caller deletes nothing: the original localStorage
 * value stays untouched whether this succeeds or fails.
 */
import { acceptsLegacyVersion, type ContentTemplate } from "./content-template";
import { parseSession } from "./session-codec";
import { migrateLegacyShot } from "./shot-migration";
import {
  createStoryboardProject,
  storyboardProjectSchema,
  type StoryboardProject,
} from "./storyboard-project";

export type LegacyImportResult =
  { ok: true; project: StoryboardProject } | { ok: false; reason: string };

export function importLegacySession(
  raw: string | null | undefined,
  templates: readonly ContentTemplate[],
  ids: { projectId: string; roleIds: [string, string] },
): LegacyImportResult {
  const legacy = parseSession(raw);
  if (legacy === null)
    return { ok: false, reason: "没有可导入的旧版镜头，或旧数据已损坏（原数据未改动）" };
  const template = templates.find(
    (candidate) =>
      candidate.id === legacy.template.id &&
      acceptsLegacyVersion(candidate, legacy.template.version),
  );
  if (!template)
    return {
      ok: false,
      reason: `旧镜头使用的模板 ${legacy.template.id}@v${legacy.template.version} 已不可用（原数据未改动）`,
    };
  const roster = [
    { id: ids.roleIds[0], displayName: "角色 A", heightClass: "adult" as const },
    { id: ids.roleIds[1], displayName: "角色 B", heightClass: "adult" as const },
  ];
  try {
    const migrated = migrateLegacyShot(legacy, template, [
      { rosterId: roster[0].id, displayName: roster[0].displayName },
      { rosterId: roster[1].id, displayName: roster[1].displayName },
    ]);
    const sceneDescription = "旧版单镜头导入（请补充场景描述）";
    const base = createStoryboardProject({
      id: ids.projectId,
      firstShotId: `${legacy.id}-placeholder`,
      name: `旧版镜头 ${template.display.nameZh}`,
      aspectRatio: legacy.aspectRatio,
      sceneDescription,
    });
    const project = storyboardProjectSchema.parse({
      ...base,
      roster,
      shots: [
        {
          state: { ...migrated.state, sceneDescription },
          versions: [],
          legacySource: migrated.legacySource,
        },
      ],
    });
    return { ok: true, project };
  } catch (error) {
    return {
      ok: false,
      reason: `旧镜头迁移失败：${error instanceof Error ? error.message : String(error)}（原数据未改动）`,
    };
  }
}
