/**
 * P11E creator main path (D036–D047): home -> new storyboard (3 fields) ->
 * empty room -> roles -> template preset -> render version -> save to board
 * -> more than nine shots / reorder / replace / delete -> reload restore ->
 * creator export ZIP -> .sbproj save and reopen in a clean browser profile.
 * Rendering uses the real readiness-gated WebGL capture; no provider calls.
 */
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { readStoreZip } from "../helpers/zip-reader";
import { decodePng } from "../helpers/png-decode";
import { buildSbproj, openSbproj } from "../../src/features/storyboard-file/sbproj";
import { SESSION_STORAGE_KEY } from "../../src/domain/session-codec";

test("home imports a saved studio shot on demand and keeps the original", async ({ page }) => {
  await page.goto("/dev/studio");
  await page.getByTestId("select-template-dialogue_ots_a_to_b").click();
  await expect(page.getByTestId("footer-persisted")).toContainText("已保存到此浏览器");
  const readSession = () => page.evaluate((key) => localStorage.getItem(key), SESSION_STORAGE_KEY);
  const original = await readSession();
  expect(original).toContain("dialogue_ots_a_to_b");

  await page.goto("/");
  await page.getByRole("button", { name: "导入旧版镜头" }).click();
  await expect(page.getByTestId("board-title")).toContainText("旧版镜头");
  await expect(page.getByTestId("cell-S01")).toBeVisible();
  expect(await readSession()).toBe(original);
});

test("home leaves a damaged legacy session available after import fails", async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, "{broken"), SESSION_STORAGE_KEY);
  await page.goto("/");
  const button = page.getByRole("button", { name: "导入旧版镜头" });
  await button.click();
  await expect(page.getByTestId("home-status")).toContainText("旧数据已损坏");
  await expect(button).toBeEnabled();
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_STORAGE_KEY)).toBe(
    "{broken",
  );
});

async function createBoard(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("分镜板名称").fill(name);
  await page.getByLabel("场景描述").fill("雨夜的客厅，两人对峙");
  await page.getByTestId("create-board").click();
  await expect(page.getByTestId("shot-editor")).toBeVisible();
}

async function addRole(page: Page, name: string, child = false) {
  await page.getByLabel("新角色名字").fill(name);
  if (child) await page.getByRole("checkbox", { name: "儿童" }).check();
  await page.getByRole("button", { name: "新建并加入" }).click();
  await expect(page.getByTestId(`topview-role-${name}`)).toBeVisible();
}

async function render(page: Page, expectedCount: number) {
  await page.getByTestId("render-version").click();
  await expect(page.getByTestId(`version-${expectedCount}`)).toBeVisible({ timeout: 45_000 });
}

test("G2 releases reaction v2 while medium v5 is available only for review", async ({ page }) => {
  await createBoard(page, "模板审核");
  const select = page.getByTestId("template-select");
  await expect(select.locator('option[value="dialogue_medium_two_shot"]')).toHaveCount(0);
  await addRole(page, "林风");
  await select.selectOption("reaction_close_up");
  await expect(page.getByTestId("template-badge")).toContainText("reaction_close_up@v2");
  await expect(page.getByTestId("template-badge")).toContainText("已批准");
  await page.goto(`${page.url()}&dev=1`);
  await select.selectOption("dialogue_medium_two_shot");
  await expect(page.getByTestId("template-badge")).toContainText("dialogue_medium_two_shot@v5");
  await expect(page.getByTestId("template-badge")).toContainText("未经导演批准");
});

test("replacement composite survives a failed save and stays adjacent after retry", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createBoard(page, "保存重试验收");
  await page.getByTestId("save-shot").click();
  await page.getByTestId("new-shot").click();
  await page.getByTestId("scene-tag").fill("原末镜");
  await page.getByTestId("save-shot").click();
  await page.getByTestId("cell-S01").getByRole("button", { name: "替换", exact: true }).click();
  await expect(page.getByTestId("shot-editor")).toBeVisible();
  await page.goto(`${page.url()}&dev=1`);
  await page.getByTestId("template-select").selectOption("shot_reverse_pair");
  await render(page, 1);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      IDBObjectStore.prototype.put = put;
      throw new DOMException("Injected quota failure", "QuotaExceededError");
    };
  });
  await page.getByTestId("save-shot").click();
  await expect(page.getByTestId("editor-messages")).toContainText("存储失败");
  await expect(page.getByTestId("version-1")).toBeVisible();
  await page.getByTestId("save-shot").click();
  await expect(page.getByTestId("board-shot-count")).toHaveText("3 个镜头 / 1 组");
  await expect(page.getByTestId("cell-S03")).toContainText("原末镜");
  await expect(page.getByTestId("cell-S01").locator("img")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("cell-S03")).toContainText("原末镜");
  await expect(page.getByTestId("cell-S01").locator("img")).toBeVisible();
});

test("creator path: create, cast, template, render, board, export, restore", async ({ page }) => {
  test.setTimeout(240_000);
  await createBoard(page, "雨夜试拍");
  // Empty room, static-only movement, no enhanced-frame entry point (D037/D038).
  await expect(page.getByText("角色（0/3）")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "运镜" })).toBeDisabled();
  await expect(page.getByText(/增强首帧|enhanced/i)).toHaveCount(0);

  await addRole(page, "林风");
  await addRole(page, "小雨");
  await page.getByTestId("template-select").selectOption("dialogue_ots_a_to_b");
  await expect(page.getByTestId("template-badge")).toContainText("dialogue_ots_a_to_b@v4");
  await expect(page.getByTestId("template-badge")).toContainText("已批准");
  await expect(page.getByTestId("modified-badge")).toHaveCount(0);

  // A slider edit marks the shot modified; reset restores the template baseline.
  await page.getByTestId("camera-focal").fill("50");
  await expect(page.getByTestId("modified-badge")).toBeVisible();
  await expect(page.getByTestId("template-deviations")).toContainText(
    "camera.focalLengthMm: 75 -> 50",
  );
  await page.getByTestId("reset-template").click();
  await expect(page.getByTestId("modified-badge")).toHaveCount(0);

  await page.getByTestId("action-text").fill("林风慢慢转身");
  await page.getByRole("checkbox", { name: "夜景" }).check();
  await render(page, 1);
  await expect(page.getByTestId("selected-prompt")).toContainText("动作：林风慢慢转身");
  await expect(page.getByTestId("selected-prompt")).toContainText("风格：夜景");
  await expect(page.getByTestId("selected-prompt")).not.toContainText("source:");

  // Editing after a render keeps the old version selectable but flagged.
  await page.getByTestId("camera-focal").fill("60");
  await expect(page.getByTestId("version-1")).toContainText("与当前编辑不同");
  await render(page, 2);
  await page.getByTestId("version-1").click();
  await expect(page.getByTestId("version-1")).toContainText("入格");

  await page.getByTestId("save-shot").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveText("已保存到此浏览器");
  await expect(page.getByTestId("cell-S01").locator("img")).toBeVisible();

  // Ten more empty shots -> two derived groups; button reorder; delete.
  for (let index = 0; index < 9; index += 1) {
    await page.getByTestId("new-shot").click();
    await expect(page.getByTestId("shot-editor")).toBeVisible();
    await page.getByTestId("scene-tag").fill(`T${index + 2}`);
    await page.getByTestId("save-shot").click();
    await expect(page.getByTestId("board")).toBeVisible();
  }
  await expect(page.getByTestId("board-shot-count")).toHaveText("10 个镜头 / 2 组");
  await expect(page.getByTestId("group-2")).toBeVisible();
  const firstId = await page.getByTestId("cell-S01").getAttribute("data-shot-id");
  await page.getByRole("button", { name: "后移 S01" }).click();
  await expect(page.getByTestId("cell-S02")).toHaveAttribute("data-shot-id", firstId!);
  await page.getByRole("button", { name: "前移 S02" }).click();
  await expect(page.getByTestId("cell-S01")).toHaveAttribute("data-shot-id", firstId!);

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "删除 S10" }).click();
  await expect(page.getByTestId("board-shot-count")).toHaveText("9 个镜头 / 1 组");

  // Replace starts from an empty room and cancel keeps the original (D047).
  await page.getByTestId("cell-S02").getByRole("button", { name: "替换" }).click();
  await expect(page.getByText("角色（0/3）")).toBeVisible();
  await page.getByTestId("scene-tag").fill("替换稿");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "取消" }).click();
  await expect(page.getByTestId("cell-S02")).toContainText("T2");

  // IndexedDB restore including the rendered image.
  await page.reload();
  await expect(page.getByTestId("board-shot-count")).toHaveText("9 个镜头 / 1 组");
  await expect(page.getByTestId("cell-S01").locator("img")).toBeVisible();

  // Export: unrendered shots are refused explicitly; selected export works.
  await page.getByTestId("export-zip").click();
  await expect(page.getByTestId("export-status")).toContainText("还没有渲染版本");
  await page.getByRole("checkbox", { name: "选择 S01" }).check();
  await page.getByRole("radio", { name: /选中/ }).check();
  for (const option of ["labels", "stateJson", "diff", "montage"])
    await page.getByTestId(`export-option-${option}`).check();
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-zip").click();
  const download = await downloadPromise;
  const zip = readStoreZip(await readFile((await download.path())!));
  const names = zip.map((entry) => entry.name).sort();
  expect(names).toEqual(
    [
      "S01.diff.txt",
      "S01.labeled.png",
      "S01.png",
      "S01.seedance.txt",
      "S01.shot.json",
      "group-01.png",
      "说明.txt",
    ].sort(),
  );
  const file = (name: string) => zip.find((entry) => entry.name === name)!.data;
  const plain = decodePng(file("S01.png"));
  const labeled = decodePng(file("S01.labeled.png"));
  expect([plain.width, plain.height]).toEqual([1280, 720]);
  expect(labeled.pixels.equals(plain.pixels)).toBe(false);
  const shotJson = JSON.parse(file("S01.shot.json").toString("utf8"));
  // The selected (first) version was rendered at the template's 75mm, not the later 60mm edit.
  expect(shotJson.state.camera.focalLengthMm).toBe(75);
  expect(shotJson.prompt.source.stateFingerprint).toBeTruthy();
  expect(file("S01.seedance.txt").toString("utf8")).toContain("主体：林风（成人）、小雨（成人）");
  expect(file("说明.txt").toString("utf8")).toContain("不代表官方 Seedance 支持");
  expect(file("S01.diff.txt").toString("utf8")).toContain("与模板默认值无差异");
});

test(".sbproj save-as reopens identically in a clean browser profile", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await createBoard(page, "工程文件测试");
  await addRole(page, "阿文", true);
  await render(page, 1);
  await page.getByTestId("save-shot").click();
  await expect(page.getByTestId("board")).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("save-sbproj").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("工程文件测试.sbproj");
  const bytes = await readFile((await download.path())!);

  // A different project reusing these asset IDs must not steal their ownership.
  const cloned = await openSbproj(bytes);
  cloned.project.id = "conflicting-project";
  cloned.project.name = "冲突副本";
  const conflictingBytes = await buildSbproj(cloned.project, cloned.assets, new Date());
  await page.goto("/");
  await page.getByTestId("open-sbproj").setInputFiles({
    name: "conflict.sbproj",
    mimeType: "application/zip",
    buffer: Buffer.from(conflictingBytes),
  });
  await expect(page.getByTestId("home-status")).toContainText("与其他分镜板冲突");
  await page.reload();
  await expect(page.getByTestId("project-list").locator("li")).toHaveCount(1);
  await page.getByTestId("project-list").getByRole("button").first().click();
  await expect(page.getByTestId("cell-S01").locator("img")).toBeVisible();

  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  await other.goto("/");
  await expect(other.getByText("此浏览器中还没有分镜板。")).toBeVisible();
  await other.getByTestId("open-sbproj").setInputFiles({
    name: "工程文件测试.sbproj",
    mimeType: "application/zip",
    buffer: bytes,
  });
  await expect(other.getByTestId("board")).toBeVisible();
  await expect(other.getByTestId("board-title")).toHaveText("工程文件测试");
  await expect(other.getByTestId("cell-S01").locator("img")).toBeVisible();
  await expect(other.getByTestId("cell-S01")).toContainText("阿文");

  // A corrupted copy is refused and nothing is written.
  await other.goto("/");
  const corrupted = Buffer.from(bytes);
  corrupted[Math.floor(corrupted.length / 2)] ^= 0xff;
  await other.getByTestId("open-sbproj").setInputFiles({
    name: "broken.sbproj",
    mimeType: "application/zip",
    buffer: corrupted,
  });
  await expect(other.getByTestId("home-status")).toContainText("无法打开");
  await expect(other.getByTestId("project-list").locator("li")).toHaveCount(1);
  await fresh.close();
});

test("top view drags stop at constraints and the axis warning is non-blocking", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createBoard(page, "俯视测试");
  await addRole(page, "甲");
  await addRole(page, "乙");
  await page.getByTestId("template-select").selectOption("dialogue_ots_a_to_b");
  const body = page.getByTestId("topview-body-乙");
  const before = await body.boundingBox();
  // Drag 乙 far past the right wall: it stops inside the room.
  await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height / 2);
  await page.mouse.down();
  await page.mouse.move(before!.x + 600, before!.y + before!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("modified-badge")).toBeVisible();
  const room = await page.getByTestId("topview").boundingBox();
  const after = await body.boundingBox();
  expect(after!.x + after!.width).toBeLessThan(room!.x + room!.width);

  // Drag the camera across the 甲—乙 axis: red warning, editing still possible.
  const camera = await page.getByTestId("topview-camera").boundingBox();
  await page.mouse.move(camera!.x + camera!.width / 2, camera!.y + camera!.height / 2);
  await page.mouse.down();
  await page.mouse.move(camera!.x + camera!.width / 2, room!.y + 40, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByTestId("axis-warning")).toBeVisible();
  await expect(page.getByTestId("topview-axis")).toHaveAttribute("data-crossed", "true");
  await expect(page.getByTestId("save-shot")).toBeEnabled();
});

test("three roles with name labels keep the live stage interactive (P10C performance check)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createBoard(page, "性能检查");
  await addRole(page, "甲");
  await addRole(page, "乙");
  await addRole(page, "丙", true);
  await expect(page.locator(".editor-stage .director-stage")).toHaveAttribute(
    "data-stage-ready",
    "true",
  );
  const fps = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let frames = 0;
        const start = performance.now();
        const tick = () => {
          frames += 1;
          if (performance.now() - start < 2000) requestAnimationFrame(tick);
          else resolve((frames * 1000) / (performance.now() - start));
        };
        requestAnimationFrame(tick);
      }),
  );
  test.info().annotations.push({ type: "fps", description: fps.toFixed(1) });
  console.log(`[P10C] 3 roles + labels, headless software WebGL: ${fps.toFixed(1)} fps`);
  // Headless software rendering is the slow bound; the editor must stay usable there.
  expect(fps).toBeGreaterThan(10);
});
