/**
 * P9C4 / G2: every content template renders a camera-view white-model image
 * and a top view. With WRITE_EVIDENCE=1 the PNG/SVG pairs and an index are
 * written to docs/reviews/2026-10-25-g2-template-preview/ for the director.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { decodePng } from "../helpers/png-decode";

const OUT = path.resolve(__dirname, "../../docs/reviews/2026-10-25-g2-template-preview");

test("renders every template for the G2 director review package", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/dev/template-preview");
  await expect(page.getByTestId("preview-status")).toHaveAttribute("data-done", "true", {
    timeout: 150_000,
  });
  const results = await page.evaluate(
    () =>
      (window as unknown as { __PREVIEW_RESULTS__: Record<string, string> }).__PREVIEW_RESULTS__,
  );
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
    const png = Buffer.from(results[id], "base64");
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
    if (write) {
      await writeFile(path.join(OUT, `${id}-camera.png`), png);
      await writeFile(path.join(OUT, `${id}-top.svg`), svg, "utf8");
    }
    rows.push(`| ${heading} | ![](${id}-camera.png) | ![](${id}-top.svg) |`);
  }
  if (write) {
    await writeFile(
      path.join(OUT, "index.md"),
      [
        "# G2 模板 3D 评审材料（程序生成，勿手改）",
        "",
        "由 `tests/e2e/template-preview.spec.ts` 在 `WRITE_EVIDENCE=1` 下生成。每个模板按槽位放入成人假人；相机画面与导出相同（1280×720，无名字标签）。",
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
