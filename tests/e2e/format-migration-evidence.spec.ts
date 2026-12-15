/**
 * P9B3 / D035 format-migration evidence. For each legacy template:
 *
 * - BEFORE: the archived pre-migration YAML (tests/fixtures/legacy-templates,
 *   byte copies of the last format-1 commit) -> legacy v1 ShotState;
 * - AFTER (a): the migrated format-2 YAML applied as a slot preset to an
 *   empty storyboard shot with two adult roles (the creator path);
 * - AFTER (b): the BEFORE state migrated through migrateLegacyShot.
 *
 * All three render through the same readiness-gated export capture and must
 * decode to byte-identical RGBA pixels (zero differing pixels, no tolerance).
 * With WRITE_EVIDENCE=1 the PNGs and a program-generated comparison table are
 * written to docs/approvals/evidence/2026-10-25-format-migration/.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";
import { parse as parseYaml } from "yaml";

import { contentTemplateSchema, toLegacyShotTemplate } from "../../src/domain/content-template";
import { createShotStateFromTemplate } from "../../src/domain/shot-state";
import { shotTemplateSchema } from "../../src/domain/shot-template";
import { migrateLegacyShot } from "../../src/domain/shot-migration";
import { applySlotPreset, contentTemplateToSlotPreset } from "../../src/domain/slot-preset";
import { createEmptyStoryboardShot } from "../../src/domain/storyboard-shot";
import { decodePng } from "../helpers/png-decode";

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "docs/approvals/evidence/2026-10-25-format-migration");
const CASES = [
  { id: "dialogue_medium_two_shot", from: 2 },
  { id: "dialogue_ots_a_to_b", from: 3 },
  { id: "dialogue_ots_b_to_a", from: 3 },
] as const;

async function yamlFile(relative: string): Promise<unknown> {
  return parseYaml(await readFile(path.join(ROOT, relative), "utf8"));
}

function fmt(value: unknown): string {
  return JSON.stringify(value);
}

test("format-only migration renders pixel-identical white-model images (D035)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const captureCases: { key: string; state: unknown }[] = [];
  const rows: string[] = [];
  for (const { id, from } of CASES) {
    const before = shotTemplateSchema.parse(
      await yamlFile(`tests/fixtures/legacy-templates/${id}.v${from}.yaml`),
    );
    const content = contentTemplateSchema.parse(
      await yamlFile(
        id === "dialogue_medium_two_shot"
          ? `content/legacy-import/${id}.v3.yaml`
          : `content/templates/dialogue/${id}.yaml`,
      ),
    );
    expect(content.formatMigration).toEqual(expect.objectContaining({ fromVersion: from }));
    const legacyView = toLegacyShotTemplate(content)!;

    // Numeric comparison: every geometry/optics/aspect/movement value must be equal.
    const fields: [string, unknown, unknown][] = [
      ["scene.aspectRatio", before.scene.aspectRatio, content.scene.aspectRatio],
      ["camera.position", before.camera.position, content.camera.position],
      ["camera.target", before.camera.target, content.camera.target],
      ["camera.focalLengthMm", before.camera.focalLengthMm, content.camera.focalLengthMm],
      ["camera.shotSize", before.camera.shotSize, content.camera.shotSize],
      ["movement", before.movement, content.movement],
      ...before.characters.map(
        (character, index) =>
          [
            `${character.id} -> ${content.slots[index].id} position/rotationYDeg`,
            [character.position, character.rotationYDeg],
            [content.slots[index].position, content.slots[index].rotationYDeg],
          ] as [string, unknown, unknown],
      ),
      ["promptSemantics (legacy view)", before.promptSemantics, legacyView.promptSemantics],
      ["acceptance", before.acceptance, content.acceptance],
      ["reviewStatus", before.reviewStatus, content.reviewStatus],
    ];
    for (const [field, a, b] of fields) {
      expect(b, `${id} ${field}`).toEqual(a);
      rows.push(`| ${id} | ${field} | \`${fmt(a)}\` | \`${fmt(b)}\` | 相同 |`);
    }
    expect(content.slots.every((slot) => slot.lookAtSlot === undefined)).toBe(true);

    const legacyState = createShotStateFromTemplate(before, { generateId: () => `before-${id}` });
    const empty = createEmptyStoryboardShot({
      id: `after-${id}`,
      aspectRatio: before.scene.aspectRatio,
      sceneDescription: "",
    });
    empty.cast = ["A", "B"].map((name, index) => ({
      rosterId: `role-${name}`,
      displayName: `角色 ${name}`,
      heightClass: "adult" as const,
      position: [index * 2 - 1, 0, 3] as [number, number, number],
      facing: { mode: "free" as const, yawDeg: 0 },
      staged: false,
    }));
    const applied = applySlotPreset(empty, contentTemplateToSlotPreset(content));
    expect(applied.warnings).toEqual([]);
    captureCases.push(
      { key: `${id}-before-v${from}`, state: legacyState },
      { key: `${id}-after-v${content.version}-applied`, state: applied.state },
      {
        key: `${id}-after-v${content.version}-migrated`,
        state: migrateLegacyShot(legacyState, content).state,
      },
    );
  }

  await page.addInitScript((cases) => {
    (window as unknown as { __CAPTURE_CASES__: unknown }).__CAPTURE_CASES__ = cases;
  }, captureCases);
  await page.goto("/dev/migration-evidence");
  await expect(page.getByTestId("capture-status")).toHaveAttribute("data-done", "true", {
    timeout: 150_000,
  });
  const results = await page.evaluate(
    () =>
      (window as unknown as { __CAPTURE_RESULTS__: Record<string, string> }).__CAPTURE_RESULTS__,
  );
  if (process.env.WRITE_EVIDENCE === "1") await mkdir(OUT, { recursive: true });

  const pixelRows: string[] = [];
  for (const { id, from } of CASES) {
    const keys = Object.keys(results).filter((key) => key.startsWith(`${id}-`));
    expect(keys).toHaveLength(3);
    const beforeKey = `${id}-before-v${from}`;
    const beforePng = Buffer.from(results[beforeKey], "base64");
    const beforeImage = decodePng(beforePng);
    for (const key of keys.filter((candidate) => candidate !== beforeKey)) {
      const afterPng = Buffer.from(results[key], "base64");
      const afterImage = decodePng(afterPng);
      expect(afterImage.width).toBe(beforeImage.width);
      expect(afterImage.height).toBe(beforeImage.height);
      let differing = 0;
      const pixelCount = beforeImage.width * beforeImage.height;
      for (let pixel = 0; pixel < pixelCount; pixel += 1) {
        for (let channel = 0; channel < beforeImage.channels; channel += 1) {
          const offset = pixel * beforeImage.channels + channel;
          if (beforeImage.pixels[offset] !== afterImage.pixels[offset]) {
            differing += 1;
            break;
          }
        }
      }
      expect(differing, `${key} vs ${beforeKey}`).toBe(0);
      pixelRows.push(
        `| ${beforeKey}.png | ${key}.png | ${beforeImage.width}×${beforeImage.height} | ${differing} |`,
      );
      if (process.env.WRITE_EVIDENCE === "1")
        await writeFile(path.join(OUT, `${key}.png`), afterPng);
    }
    if (process.env.WRITE_EVIDENCE === "1")
      await writeFile(path.join(OUT, `${beforeKey}.png`), beforePng);
  }

  if (process.env.WRITE_EVIDENCE === "1") {
    const report = [
      "# 格式迁移证据（程序生成，勿手改）",
      "",
      "由 `tests/e2e/format-migration-evidence.spec.ts` 在 `WRITE_EVIDENCE=1` 下生成。",
      "迁移前数据：`tests/fixtures/legacy-templates/`（最后一个 format-1 提交的逐字节副本）；迁移后数据：`content/templates/dialogue/`。",
      "",
      "## 数值对照",
      "",
      "| 模板 | 字段 | 迁移前 | 迁移后 | 结果 |",
      "| --- | --- | --- | --- | --- |",
      ...rows,
      "",
      "## 白模图逐像素比对（解码后 RGBA，零容差）",
      "",
      "| 迁移前 | 迁移后 | 尺寸 | 不同像素数 |",
      "| --- | --- | --- | --- |",
      ...pixelRows,
      "",
    ].join("\n");
    await writeFile(path.join(OUT, "comparison.md"), report, "utf8");
  }
});
