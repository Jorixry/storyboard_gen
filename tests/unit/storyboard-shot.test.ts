import { describe, expect, it } from "vitest";
import {
  createEmptyStoryboardShot,
  storyboardShotSchema,
  resolveCastYaw,
  type CastMember,
} from "@/domain/storyboard-shot";
import { createShotStateFromTemplate } from "@/domain/shot-state";
import {
  migrateLegacyShot,
  parseMigratedShot,
  serializeMigratedShot,
} from "@/domain/shot-migration";
import { loadRealTemplatePairs } from "../helpers/content-test-utils";

function empty() {
  return createEmptyStoryboardShot({ id: "shot", aspectRatio: "16:9", sceneDescription: "房间" });
}
function member(index: number): CastMember {
  return {
    rosterId: `role-${index}`,
    displayName: `演员 ${index}`,
    heightClass: "adult",
    position: [index - 1, 0, 0],
    facing: { mode: "free", yawDeg: 0 },
    staged: false,
  };
}

describe("v2 canonical shot", () => {
  it.each([0, 1, 2, 3])("accepts %i cast without inventing an approved template", (count) => {
    const state = empty();
    state.cast = Array.from({ length: count }, (_, index) => member(index));
    expect(storyboardShotSchema.parse(state).cast).toHaveLength(count);
    expect(state.templateRef).toBeUndefined();
  });
  it("rejects excess cast and duplicate identities independently of names", () => {
    const state = empty();
    state.cast = [member(0), member(1), member(2), member(3)];
    expect(storyboardShotSchema.safeParse(state).success).toBe(false);
    state.cast = [member(0), member(0)];
    expect(storyboardShotSchema.safeParse(state).success).toBe(false);
    state.cast = [member(0), { ...member(1), displayName: member(0).displayName }];
    expect(storyboardShotSchema.safeParse(state).success).toBe(true);
  });
  it("resolves mutual gaze by positions and follows moved targets", () => {
    const state = empty();
    state.cast = [member(0), member(1)];
    state.cast[0].facing = { mode: "lookAt", rosterId: "role-1" };
    state.cast[1].facing = { mode: "lookAt", rosterId: "role-0" };
    expect(storyboardShotSchema.safeParse(state).success).toBe(true);
    expect(resolveCastYaw(state.cast[0], state.cast)).toBe(90);
    expect(resolveCastYaw(state.cast[1], state.cast)).toBe(-90);
    state.cast[1].position = [-1, 0, 1];
    expect(resolveCastYaw(state.cast[0], state.cast)).toBe(0);
  });
  it.each(["role-0", "missing"])("rejects invalid gaze reference %s", (id) => {
    const state = empty();
    state.cast = [member(0)];
    state.cast[0].facing = { mode: "lookAt", rosterId: id };
    expect(storyboardShotSchema.safeParse(state).success).toBe(false);
  });
  it("rejects coincident gaze, dangling POV and invalid axes", () => {
    const state = empty();
    state.cast = [member(0), member(1)];
    state.cast[0].facing = { mode: "lookAt", rosterId: "role-1" };
    state.cast[1].position = [...state.cast[0].position];
    expect(storyboardShotSchema.safeParse(state).success).toBe(false);
    state.cast = [];
    state.camera.viewpointRosterId = "absent";
    expect(storyboardShotSchema.safeParse(state).success).toBe(false);
    delete state.camera.viewpointRosterId;
    state.cast = [member(0), member(1)];
    state.axisRoleIds = ["role-0", "role-0"];
    expect(storyboardShotSchema.safeParse(state).success).toBe(false);
    state.axisRoleIds = ["role-0", "role-1"];
    expect(storyboardShotSchema.safeParse(state).success).toBe(true);
  });
  it("rejects nonfinite geometry, future versions and unknown fields", () => {
    expect(storyboardShotSchema.safeParse({ ...empty(), schemaVersion: 3 }).success).toBe(false);
    expect(storyboardShotSchema.safeParse({ ...empty(), prompt: "canonical?" }).success).toBe(
      false,
    );
    const state = empty();
    state.camera.position[0] = Infinity;
    expect(storyboardShotSchema.safeParse(state).success).toBe(false);
  });
});

describe("legacy migration evidence", () => {
  it("does not upgrade an older session's approval or depend on character array order", async () => {
    const { legacy: template, content } = (await loadRealTemplatePairs()).find(
      (candidate) => candidate.legacy.reviewStatus === "approved",
    )!;
    const old = createShotStateFromTemplate(template, { generateId: () => "old-session" });
    old.template.reviewStatus = "engineering_ready";
    const result = migrateLegacyShot(old, content);
    old.characters.reverse();
    expect(migrateLegacyShot(old, content).state).toEqual(result.state);
    expect(result.state.templateRef?.reviewStatus).toBe("engineering_ready");
    expect(result.legacySource.template.reviewStatus).toBe("engineering_ready");
  });
  it("preserves all three templates' geometry/status and complete original movement", async () => {
    for (const { legacy: template, content } of await loadRealTemplatePairs()) {
      const old = createShotStateFromTemplate(template, { generateId: () => "old" });
      const result = migrateLegacyShot(old, content);
      expect(result.legacySource).toEqual(old);
      expect(result.state.camera).toEqual(old.camera);
      expect(result.state.cast.map((role) => role.position)).toEqual(
        old.characters.map((role) => role.position),
      );
      expect(result.state.cast.map((role) => role.facing)).toEqual(
        old.characters.map((role) => ({ mode: "free", yawDeg: role.rotationYDeg })),
      );
      expect(result.state.templateRef?.reviewStatus).toBe(template.reviewStatus);
      expect(result.state.movement).toBe("static");
      expect(result.state.semantics.motion).toEqual([]);
      expect(parseMigratedShot(serializeMigratedShot(result))).toEqual(result);
      expect(serializeMigratedShot(result)).toBe(
        serializeMigratedShot(migrateLegacyShot(old, content)),
      );
    }
  });
  it("keeps edited state distinct from reset baseline and shares no mutable references", async () => {
    const { legacy: template, content } = (await loadRealTemplatePairs())[0];
    const old = createShotStateFromTemplate(template, { generateId: () => "edited" });
    old.camera.position[0] += 0.1;
    const result = migrateLegacyShot(old, content);
    expect(result.state.camera.position).toEqual(old.camera.position);
    expect(result.state.templateRef?.appliedSnapshot.camera.position).toEqual(
      template.camera.position,
    );
    result.state.cast[0].position[0] = 99;
    expect(result.legacySource).toEqual(old);
    expect(result.state.templateRef?.appliedSnapshot.cast[0].position[0]).not.toBe(99);
  });
  it("rejects an unavailable template version instead of using new defaults", async () => {
    const { legacy: template, content } = (await loadRealTemplatePairs())[0];
    const old = createShotStateFromTemplate(template, { generateId: () => "old" });
    const unchained = { ...content };
    delete unchained.formatMigration;
    expect(() => migrateLegacyShot(old, { ...unchained, version: content.version + 1 })).toThrow(
      /template version/,
    );
    expect(() => migrateLegacyShot({ ...old, schemaVersion: 99 }, content)).toThrow();
  });
  it("accepts a session saved against the pre-migration version (D035 format chain)", async () => {
    for (const { legacy, content } of await loadRealTemplatePairs(true)) {
      if (!content.formatMigration) continue;
      const fromVersion = content.formatMigration.fromVersion;
      const old = createShotStateFromTemplate(
        { ...legacy, version: fromVersion },
        { generateId: () => "pre-migration" },
      );
      const result = migrateLegacyShot(old, content);
      expect(result.legacySource.template.version).toBe(fromVersion);
      expect(result.state.templateRef?.version).toBe(content.version);
      expect(result.state.templateRef?.reviewStatus).toBe(legacy.reviewStatus);
      // Older than the declared chain is still refused.
      expect(() =>
        migrateLegacyShot(
          { ...old, template: { ...old.template, version: fromVersion - 1 } },
          content,
        ),
      ).toThrow();
    }
    expect(() => parseMigratedShot('{"state":{}}')).toThrow();
  });
});
