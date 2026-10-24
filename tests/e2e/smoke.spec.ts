import { expect, test } from "@playwright/test";

/**
 * Home smoke checks for the creator storyboard flow (D039). The legacy studio
 * moved to /dev/studio and keeps its own development labeling.
 */
test("home page offers the three-field storyboard creation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "分镜导演 · Storyboard Director" })).toBeVisible();
  await expect(page.getByLabel("分镜板名称")).toBeVisible();
  await expect(page.getByLabel("画幅")).toBeVisible();
  await expect(page.getByLabel("场景描述")).toBeVisible();
  await expect(page.getByText(/增强首帧/)).toHaveCount(0);
});

test("legacy studio keeps its development gallery at /dev/studio", async ({ page }) => {
  await page.goto("/dev/studio");
  await expect(
    page.getByRole("heading", { name: "Storyboard Director MVP — 导演工作台（旧版高级模式）" }),
  ).toBeVisible();
  await expect(page.getByTestId("gallery-development-note")).toContainText("DEVELOPMENT GALLERY");
  await expect(page.getByTestId("template-card")).toHaveCount(3);
  // D038: the enhanced-frame panel needs the explicit developer switch.
  await expect(page.getByTestId("enhanced-frame")).toHaveCount(0);
});

test("home page makes no external network requests", async ({ page }) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      externalRequests.push(request.url());
    }
  });
  await page.goto("/");
  await expect(page.getByTestId("home")).toBeVisible();
  expect(externalRequests).toEqual([]);
});
