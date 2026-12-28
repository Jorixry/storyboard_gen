/**
 * P9C4 / G2: every content template renders a camera-view white-model image
 * and a top view. With WRITE_EVIDENCE=1 the PNG/SVG pairs and an index are
 * written to a new review folder without changing the previous submission.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { aimCameraAt } from "../../src/domain/storyboard-commands";
import { storyboardShotSchema } from "../../src/domain/storyboard-shot";
import { decodePng, type DecodedPng } from "../helpers/png-decode";

const OUT = path.resolve(__dirname, "../../docs/reviews/2026-12-28-g2");
const PREVIOUS = "../2026-12-15-g2";
const MEDIUM = "dialogue_medium_two_shot";

// Only for these two-person white-model frames: the wall is neutral gray,
// the mannequins are tinted and the face markers are dark. Measure visible
// pixels separately from the horizontal span, which includes the gap.
function silhouette({ width, height, channels, pixels }: DecodedPng) {
  let count = 0;
  let left = width;
  let right = -1;
  let top = height;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2];
      if (Math.abs(r - b) < 10 && Math.max(r, g, b) >= 65) continue;
      count++;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
    }
  }
  return { count, span: right - left + 1, top };
}

test("renders every template for the G2 director review package", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/dev/template-preview");
  await expect(page.getByTestId("preview-status")).toHaveAttribute("data-done", "true", {
    timeout: 150_000,
  });
  const results = await page.evaluate(() => window.__PREVIEW_RESULTS__!);
  const ids = Object.keys(results).sort();
  expect(ids).toEqual(
    [
      "centered_symmetry",
      "dialogue_medium_two_shot",
      "dialogue_ots_a_to_b",
      "dialogue_ots_b_to_a",
      "negative_space",
      "pov_shot",
      "reaction_close_up",
      "three_shot_triangle",
    ].sort(),
  );
  const write = process.env.WRITE_EVIDENCE === "1";
  if (write) await mkdir(OUT, { recursive: true });
  const rows: string[] = [];
  for (const id of ids) {
    const { png: base64, state } = results[id];
    expect(storyboardShotSchema.parse(state).templateRef?.id).toBe(id);
    const png = Buffer.from(base64, "base64");
    const image = decodePng(png);
    expect([image.width, image.height]).toEqual([1280, 720]);
    const heading = await page.getByTestId(`preview-${id}`).locator("h2").innerText();
    const svg = await page
      .getByTestId(`preview-topview-${id}`)
      .locator("svg")
      .evaluate((node) => {
        const clone = node.cloneNode(true) as SVGSVGElement;
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        // Inline the computed presentation so the file renders without the app stylesheet.
        const source = node.querySelectorAll("*");
        clone.querySelectorAll("*").forEach((element, index) => {
          const style = getComputedStyle(source[index]);
          (element as SVGElement).setAttribute(
            "style",
            `fill:${style.fill};stroke:${style.stroke};stroke-width:${style.strokeWidth};stroke-dasharray:${style.strokeDasharray};font-size:${style.fontSize};text-anchor:${style.textAnchor};opacity:${style.opacity}`,
          );
        });
        return clone.outerHTML;
      });
    if (id === MEDIUM) {
      const v4 = decodePng(await readFile(path.join(OUT, PREVIOUS, `${id}-camera.png`)));
      const old = silhouette(v4);
      const current = silhouette(image);
      expect(current.count).toBeGreaterThan(0);
      expect(current.count).toBeLessThan(old.count);
      expect(current.span).toBeLessThan(old.span);
      expect(current.top).toBeLessThan(old.top);
      console.log("Medium two-shot silhouettes", { v4: old, v5: current });
    }
    if (write) {
      await writeFile(path.join(OUT, `${id}-camera.png`), png);
      await writeFile(path.join(OUT, `${id}-top.svg`), svg, "utf8");
    }
    rows.push(`| ${heading} | ![](${id}-camera.png) | ![](${id}-top.svg) |`);
  }
  if (write) {
    // Same height, distance and cast. The horizontal control is an edit of
    // the v5 shot and must never enter the template catalogue.
    const state = results[MEDIUM].state;
    const level = aimCameraAt(state, [0, state.camera.position[1], 0]).state;
    await page.addInitScript((shot) => {
      window.__CAPTURE_CASES__ = [{ key: "level", state: shot }];
    }, level);
    await page.goto("/dev/migration-evidence");
    await expect(page.getByTestId("capture-status")).toHaveAttribute("data-done", "true");
    const control = Buffer.from(
      await page.evaluate(() => window.__CAPTURE_RESULTS__!.level),
      "base64",
    );
    console.log("Horizontal control", silhouette(decodePng(control)));
    await writeFile(path.join(OUT, "level-camera.png"), control);
    const states = Object.fromEntries(ids.map((id) => [id, results[id].state]));
    await writeFile(
      path.join(OUT, "states.json"),
      JSON.stringify({ ...states, level }, null, 2) + "\n",
    );
    await writeFile(
      path.join(OUT, "index.md"),
      [
        "# G2 模板 3D 评审材料（程序生成，勿手改）",
        "",
        "由 `tests/e2e/template-preview.spec.ts` 在 `WRITE_EVIDENCE=1` 下生成。每个槽位放入一名成人假人，按导出规格渲染（1280×720，无名字标签）。[完整镜头状态](states.json)包含八个模板和[水平对照图](level-camera.png)（level）。",
        "",
        "| 模板 | 相机画面 | 俯视图 |",
        "| --- | --- | --- |",
        ...rows,
        "",
      ].join("\n"),
      "utf8",
    );
  }
});
