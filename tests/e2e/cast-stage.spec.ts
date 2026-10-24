import { expect, test } from "@playwright/test";

test("v2 live stage renders empty/three cast and hides only the POV viewer", async ({ page }) => {
  await page.goto("/dev/cast");
  const snapshot = () =>
    page
      .getByTestId("stage-snapshot")
      .textContent()
      .then((text) => (text ? JSON.parse(text) : null));
  await expect.poll(async () => (await snapshot())?.mannequins).toEqual([]);
  await page.getByRole("button", { name: "应用模板" }).click();
  await expect(page.getByRole("status")).toContainText("出场人数与模板不同");
  await expect.poll(async () => (await snapshot())?.mannequins).toEqual([]);
  await page.getByLabel("出场人数").selectOption("3");
  await expect
    .poll(async () => (await snapshot())?.mannequins)
    .toEqual(["role-1", "role-2", "role-3"]);
  await page.getByLabel("动作描述").fill("三人安静等待。");
  await page.getByRole("button", { name: "编译 Seedance prompt" }).click();
  await expect(page.getByTestId("storyboard-prompt")).toContainText("动作：三人安静等待。");
  await page.getByLabel("动作描述").fill("新的动作");
  await expect(page.locator("summary")).toContainText("已过期");
  await page.getByLabel("主观视角").selectOption("role-3");
  await expect.poll(async () => (await snapshot())?.mannequins).toEqual(["role-1", "role-2"]);
  await expect.poll(async () => (await snapshot())?.activeCamera.position).toEqual([1, 1.1232, 0]);
  await page.getByLabel("视图").selectOption("director");
  await expect
    .poll(async () => (await snapshot())?.mannequins)
    .toEqual(["role-1", "role-2", "role-3"]);
  await page.getByLabel("出场人数").selectOption("0");
  await expect.poll(async () => (await snapshot())?.mannequins).toEqual([]);
});
