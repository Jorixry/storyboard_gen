import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { loadCompositeSchema } from "../../scripts/lib/content-validation";
import { activeVerticalGateMm } from "../../src/domain/camera-math";
import { compositeTemplateSchema } from "../../src/domain/content-template";
import { ADULT_HEAD_TOP_M } from "../../src/domain/framing";
import { ADULT_EYE_HEIGHT_M, CAST_HEIGHT_SCALE } from "../../src/domain/storyboard-shot";
import { MANNEQUIN } from "../../src/features/rendering/stage-projection";
import {
  loadRealContent,
  loadRealTemplates,
  projectRoot,
  realContentDir,
  validateFixture,
} from "../helpers/content-test-utils";

/**
 * Content-pipeline validation tests: the three real YAML templates must stay
 * valid through the full schema.json (Ajv) + Zod + rule-reference pipeline,
 * and every negative fixture must be rejected with an actionable file +
 * field-path error. Fixtures live under tests/fixtures/content and never
 * touch the canonical content.
 */
describe("real repository content", () => {
  it("validates all three current YAML templates against schema.json, the Zod mirror and rule references", async () => {
    const templates = await loadRealTemplates();
    expect(templates.map((template) => template.id)).toEqual([
      "dialogue_medium_two_shot",
      "dialogue_ots_a_to_b",
      "dialogue_ots_b_to_a",
    ]);
  });

  it("keeps templates at their current versions and review statuses", async () => {
    const { contentTemplates } = await loadRealContent();
    const expectedVersions: Record<string, number> = {
      dialogue_medium_two_shot: 5,
      dialogue_ots_a_to_b: 4,
      dialogue_ots_b_to_a: 4,
      centered_symmetry: 1,
      negative_space: 1,
      pov_shot: 1,
      reaction_close_up: 2,
      three_shot_triangle: 1,
    };
    const approved = new Set([
      "dialogue_ots_a_to_b",
      "dialogue_ots_b_to_a",
      "centered_symmetry",
      "negative_space",
      "pov_shot",
      "reaction_close_up",
      "three_shot_triangle",
    ]);
    expect(contentTemplates.map((template) => template.id).sort()).toEqual(
      Object.keys(expectedVersions).sort(),
    );
    for (const template of contentTemplates) {
      expect(template.version).toBe(expectedVersions[template.id]);
      expect(template.reviewStatus).toBe(
        approved.has(template.id) ? "approved" : "engineering_ready",
      );
    }
  });

  it("records the D035 format migration on only the unchanged OTS templates", async () => {
    const { contentTemplates } = await loadRealContent();
    const migrated = contentTemplates.filter((template) => template.formatMigration);
    expect(
      migrated.map((template) => [template.id, template.formatMigration?.fromVersion]),
    ).toEqual([
      ["dialogue_ots_a_to_b", 3],
      ["dialogue_ots_b_to_a", 3],
    ]);
    // Pure format migration must not add new behavior (look-at following).
    for (const template of migrated) {
      expect(template.slots.every((slot) => slot.lookAtSlot === undefined)).toBe(true);
    }
  });

  it("keeps the G2 reaction gaze slightly off camera and the head near two thirds of frame height", async () => {
    const { contentTemplates } = await loadRealContent();
    const shot = contentTemplates.find((t) => t.id === "reaction_close_up")!;
    const [x, , z] = shot.camera.position;
    const fraction =
      (2 * MANNEQUIN.head.radius * shot.camera.focalLengthMm) /
      (Math.hypot(x, z) * activeVerticalGateMm(shot.scene.aspectRatio));
    expect(fraction).toBeCloseTo(2 / 3, 2);
    const offset = Math.abs((Math.atan2(x, z) * 180) / Math.PI - shot.slots[0].rotationYDeg);
    expect(offset).toBeGreaterThan(5);
    expect(offset).toBeLessThan(10);
  });

  it("aligns the adult stage dimensions with framing and POV without rescaling the mannequin", () => {
    expect(CAST_HEIGHT_SCALE.adult).toBe(1);
    const { baseDisc, head, torso, faceMarker } = MANNEQUIN;
    expect(baseDisc.centerY - baseDisc.heightY / 2).toBe(0);
    expect(head.centerY + head.radius).toBeCloseTo(ADULT_HEAD_TOP_M, 10);
    expect(head.centerY).toBe(ADULT_EYE_HEIGHT_M);
    expect(faceMarker.offset[1]).toBe(ADULT_EYE_HEIGHT_M);
    expect([ADULT_HEAD_TOP_M, ADULT_EYE_HEIGHT_M, head.radius * 2, torso.radius * 2]).toEqual([
      1.67, 1.56, 0.22, 0.34,
    ]);
  });

  it("widens the static medium from v4 without changing the cast, camera height or lens", async () => {
    const { contentTemplates, importOnly } = await loadRealContent();
    const shot = contentTemplates.find((t) => t.id === "dialogue_medium_two_shot")!;
    const v4 = importOnly.find((t) => t.id === shot.id && t.version === 4)!;
    expect(v4.camera.position).toEqual([0, 1.42, 1.5]);
    expect(v4.camera.target).toEqual([0, 1.68, 0]);
    expect(shot.slots).toEqual(v4.slots);
    expect(shot.scene).toEqual(v4.scene);
    expect(shot.movement?.type).toBe("static");
    for (const pose of [shot.camera, shot.movement?.start, shot.movement?.end]) {
      expect(pose?.position).toEqual([0, 1.42, 2.25]);
      expect(pose?.target).toEqual([0, ADULT_EYE_HEIGHT_M, 0]);
      expect(pose?.focalLengthMm).toBe(35);
    }
    expect(shot.promptSemantics.composition).toContain("waist_up_framing");
    expect(shot.promptSemantics.composition).not.toContain("side_eye_level_view");
    expect(shot.promptSemantics.optics).not.toContain("eye_level");
  });

  it("maps all eight signed L4 entries verbatim, including both OTS directions and the pair", async () => {
    const { contentTemplates, composites } = await loadRealContent();
    const reviews = path.join(projectRoot, "docs/reviews");
    const feedback = await readFile(path.join(reviews, "2026-12-28-g2/feedback.md"), "utf8");
    const prefill = await readFile(path.join(reviews, "2026-12-15-g2/L4.md"), "utf8");
    const entries = prefill.split(/^## /m).slice(1, 9);
    expect(entries).toHaveLength(8);
    const templates = [...contentTemplates, ...composites];
    const mapped = new Set<string>();
    for (const entry of entries) {
      const [, section, names] = entry.match(/^(4\.\d+) (.+)/)!;
      const purpose = entry.match(/^\*\*叙事目的\*\*　(.+)/m)![1];
      const use = entry.match(/^\*\*使用时机\*\*　(.+)/m)![1];
      const effect = feedback
        .split(/\r?\n/)
        .find((line) => line.startsWith(`- **${section} `))!
        .split("**：")[1];
      for (const id of names.split(" / ")) {
        const template = templates.find((t) => t.id === id)!;
        mapped.add(id);
        expect(template.display.narrativePurposeZh).toBe(purpose);
        expect(template.display.whenToUseZh).toBe(use);
        expect(template.display.emotionalEffectsZh).toEqual([effect]);
        if (entry.includes("该条未单列")) {
          expect(purpose + use).toContain(template.acceptance[0]);
          expect(template.acceptance.join("")).not.toMatch(/待导演|工程自检/);
        }
      }
    }
    expect(mapped).toEqual(new Set(templates.map((t) => t.id)));
  });

  it("accepts legacy composite display fields but rejects malformed L4 data in both schemas", async () => {
    const validate = await loadCompositeSchema(realContentDir);
    const {
      composites: [pair],
    } = await loadRealContent();
    const { nameZh, plainDescriptionZh } = pair.display;
    const old = { ...pair, display: { nameZh, plainDescriptionZh } };
    expect(validate(old)).toBe(true);
    expect(compositeTemplateSchema.safeParse(old).success).toBe(true);
    for (const invalid of [
      { emotionalEffectsZh: [] },
      { emotionalEffectsZh: [""] },
      { whenToUseZh: "" },
      { narrativePurposeZh: "" },
      { camera: {} },
    ]) {
      const bad = { ...pair, display: { ...pair.display, ...invalid } };
      expect(validate(bad)).toBe(false);
      expect(compositeTemplateSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("validates the shot/reverse composite against existing component templates", async () => {
    const { composites } = await loadRealContent();
    expect(composites.map((composite) => [composite.id, composite.components])).toEqual([
      ["shot_reverse_pair", ["dialogue_ots_a_to_b", "dialogue_ots_b_to_a"]],
    ]);
    expect(composites[0].reviewStatus).toBe("approved");
  });

  it("applies the D025-confirmed 75mm executable focal to both OTS templates", async () => {
    const templates = await loadRealTemplates();
    for (const id of ["dialogue_ots_a_to_b", "dialogue_ots_b_to_a"]) {
      const template = templates.find((candidate) => candidate.id === id);
      expect(template).toBeDefined();
      expect(template?.camera.focalLengthMm).toBe(75);
      expect(template?.movement.start.focalLengthMm).toBe(75);
      expect(template?.movement.end.focalLengthMm).toBe(75);
      expect(template?.promptSemantics.optics).toContain("focal_75mm");
      expect(template?.promptSemantics.optics).not.toContain("focal_50mm");
    }
  });
});

describe("negative fixtures are rejected with actionable errors", () => {
  it("valid_minimal passes the full pipeline", async () => {
    const issues = await validateFixture("valid_minimal.yaml");
    expect(issues).toEqual([]);
  });

  it("rejects a vec3 with the wrong length and points at /camera/position", async () => {
    const issues = await validateFixture("invalid_vec3_length.yaml");
    expect(issues.length).toBeGreaterThan(0);
    const issue = issues.find((candidate) => candidate.path.startsWith("/camera/position"));
    expect(issue).toBeDefined();
    expect(issue?.file).toBe("tests/fixtures/content/invalid_vec3_length.yaml");
    expect(issue?.message.length).toBeGreaterThan(0);
  });

  it("rejects a vec3 containing a string and points at the exact index", async () => {
    const issues = await validateFixture("invalid_vec3_string.yaml");
    const issue = issues.find((candidate) => candidate.path === "/camera/position/0");
    expect(issue).toBeDefined();
  });

  it("rejects a vec3 containing NaN (JSON Schema accepts it; the finite check must not)", async () => {
    const issues = await validateFixture("invalid_vec3_nan.yaml");
    expect(issues.length).toBeGreaterThan(0);
    const issue = issues.find((candidate) => candidate.path.startsWith("/camera/position"));
    expect(issue).toBeDefined();
  });

  it("rejects a vec3 containing Infinity", async () => {
    const issues = await validateFixture("invalid_vec3_infinity.yaml");
    expect(issues.length).toBeGreaterThan(0);
    const issue = issues.find((candidate) => candidate.path.startsWith("/camera/position"));
    expect(issue).toBeDefined();
  });

  it("rejects a focal length outside the Schema range", async () => {
    const issues = await validateFixture("invalid_focal_length.yaml");
    const issue = issues.find((candidate) => candidate.path === "/camera/focalLengthMm");
    expect(issue).toBeDefined();
  });

  it("rejects duplicate / out-of-order slot ids (slots are slot_1..slot_n)", async () => {
    const issues = await validateFixture("invalid_duplicate_characters.yaml");
    const issue = issues.find((candidate) => candidate.path === "/slots/1/id");
    expect(issue).toBeDefined();
    expect(issue?.message).toContain("slot_2");
  });

  it("rejects semantics that reference a slot the template does not define", async () => {
    const issues = await validateFixture("invalid_single_character.yaml");
    const issue = issues.find((candidate) => candidate.path === "/promptSemantics/subjects/0");
    expect(issue).toBeDefined();
    expect(issue?.message).toContain("slot_2");
  });

  it("rejects a legacy character id as a slot id", async () => {
    const issues = await validateFixture("invalid_unknown_character_id.yaml");
    const issue = issues.find((candidate) => candidate.path === "/slots/1/id");
    expect(issue).toBeDefined();
    expect(issue?.message).toContain("pattern");
  });

  it("rejects legacy character_a/character_b semantic tokens in format 2", async () => {
    const issues = await validateFixture("invalid_legacy_token.yaml");
    const issue = issues.find((candidate) => candidate.path === "/promptSemantics/subjects/0");
    expect(issue?.message).toContain("slot_1");
  });

  it("rejects more than three slots (MAX_CAST)", async () => {
    const issues = await validateFixture("invalid_four_slots.yaml");
    expect(issues.some((issue) => issue.path === "/slots")).toBe(true);
  });

  it("rejects a slot that looks at itself", async () => {
    const issues = await validateFixture("invalid_look_at_self.yaml");
    expect(issues.some((issue) => issue.path === "/slots/0/lookAtSlot")).toBe(true);
  });

  it("applies engineering constraints: room footprint and minimum separation", async () => {
    const outside = await validateFixture("invalid_slot_outside_room.yaml");
    expect(outside.some((issue) => issue.path === "/slots/1/position")).toBe(true);
    const close = await validateFixture("invalid_slot_too_close.yaml");
    expect(close.some((issue) => issue.message.includes("closer than 0.6"))).toBe(true);
  });

  it("rejects an unknown rule id that does not exist in content/rules/", async () => {
    const issues = await validateFixture("invalid_unknown_rule_id.yaml");
    const issue = issues.find((candidate) => candidate.path === "/directorRuleIds");
    expect(issue).toBeDefined();
    expect(issue?.message).toContain("nonexistent_rule");
    expect(issue?.message).toContain("content/rules/");
  });

  it("rejects duplicate rule ids", async () => {
    const issues = await validateFixture("invalid_duplicate_rule_id.yaml");
    const issue = issues.find((candidate) => candidate.path === "/directorRuleIds");
    expect(issue).toBeDefined();
    expect(issue?.message.toLowerCase()).toContain("duplicate");
  });

  it("rejects unknown top-level fields", async () => {
    const issues = await validateFixture("invalid_unknown_field.yaml");
    const issue = issues.find((candidate) => candidate.message.includes("unknownTopLevelField"));
    expect(issue).toBeDefined();
  });

  it("rejects the archive-style reviewStatus director_confirmed_execution", async () => {
    const issues = await validateFixture("invalid_review_status.yaml");
    const issue = issues.find((candidate) => candidate.path === "/reviewStatus");
    expect(issue).toBeDefined();
    expect(issue?.message).toContain("director_confirmed_execution");
  });

  it("rejects an unsupported aspect ratio", async () => {
    const issues = await validateFixture("invalid_aspect_ratio.yaml");
    const issue = issues.find((candidate) => candidate.path === "/scene/aspectRatio");
    expect(issue).toBeDefined();
    expect(issue?.message).toContain("4:3");
  });

  it("rejects version 0", async () => {
    const issues = await validateFixture("invalid_version.yaml");
    const issue = issues.find((candidate) => candidate.path === "/version");
    expect(issue).toBeDefined();
  });

  it("rejects broken YAML syntax with a file-level error", async () => {
    const issues = await validateFixture("invalid_yaml_syntax.yaml");
    expect(issues.length).toBeGreaterThan(0);
    const issue = issues[0];
    expect(issue.file).toBe("tests/fixtures/content/invalid_yaml_syntax.yaml");
    expect(issue.path).toBe("");
    expect(issue.message).toContain("YAML parse error");
  });

  it("reports every issue with a file, a field path and a non-empty reason", async () => {
    const allFixtures = [
      "invalid_vec3_length.yaml",
      "invalid_vec3_string.yaml",
      "invalid_vec3_nan.yaml",
      "invalid_vec3_infinity.yaml",
      "invalid_focal_length.yaml",
      "invalid_duplicate_characters.yaml",
      "invalid_single_character.yaml",
      "invalid_unknown_character_id.yaml",
      "invalid_legacy_token.yaml",
      "invalid_four_slots.yaml",
      "invalid_look_at_self.yaml",
      "invalid_slot_outside_room.yaml",
      "invalid_slot_too_close.yaml",
      "invalid_unknown_rule_id.yaml",
      "invalid_duplicate_rule_id.yaml",
      "invalid_unknown_field.yaml",
      "invalid_review_status.yaml",
      "invalid_aspect_ratio.yaml",
      "invalid_version.yaml",
    ];
    for (const fixture of allFixtures) {
      const issues = await validateFixture(fixture);
      expect(issues.length, fixture).toBeGreaterThan(0);
      for (const issue of issues) {
        expect(issue.file, fixture).toContain(fixture);
        expect(typeof issue.path, fixture).toBe("string");
        expect(issue.message.length, fixture).toBeGreaterThan(0);
      }
    }
  });
});

describe("content validation safety", () => {
  it("performs no network requests", async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalled = false;
    globalThis.fetch = (() => {
      fetchCalled = true;
      throw new Error("content validation must not perform network requests");
    }) as typeof fetch;
    try {
      await loadRealTemplates();
      expect(fetchCalled).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
