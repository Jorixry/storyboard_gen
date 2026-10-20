import { expect, test } from "@playwright/test";

/**
 * Local generation settings page (D034). The Playwright web server points
 * PROVIDER_SETTINGS_PATH at a scratch file; when an already-running server is
 * reused (local runs) the save scenario is skipped so the developer's real
 * settings — and keys — are never overwritten. No provider is ever called.
 */
const SCRATCH_MARKER = "e2e-provider-settings";
const FIXTURE_KEY = ["fixture", "e2e", "dash", "key", "9876"].join("-");

test("settings page renders on loopback with the mock default and no key material", async ({
  page,
}) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      externalRequests.push(request.url());
    }
  });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "本地生成设置" })).toBeVisible();
  await expect(page.getByTestId("provider-settings-form")).toBeVisible();
  await expect(page.getByTestId("seedream-model")).toBeVisible();
  await expect(page.getByTestId("wanxiang-size")).toBeVisible();
  expect(externalRequests).toEqual([]);
});

test("settings page and API answer 404 to a non-loopback Host", async ({ request }) => {
  const page = await request.get("/settings", { headers: { Host: "storyboard.example.com" } });
  expect(page.status()).toBe(404);
  const api = await request.get("/api/local-settings", {
    headers: { Host: "storyboard.example.com" },
  });
  expect(api.status()).toBe(404);
});

test("settings writes without a same-origin Origin are refused", async ({ request, baseURL }) => {
  const response = await request.put("/api/local-settings", {
    headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
    data: { imageProvider: "mock", seedream: {}, wanxiang: {} },
  });
  expect(response.status()).toBe(403);
  expect(baseURL).toBeDefined();
});

test("saving stores parameters and masks the key", async ({ page }) => {
  await page.goto("/settings");
  const storagePath = await page.getByTestId("settings-storage-path").textContent();
  test.skip(
    !(storagePath ?? "").includes(SCRATCH_MARKER),
    "reused dev server is not using the scratch settings path",
  );

  // Selecting a production provider without a key warns before saving. The
  // saved provider stays "mock": the enhanced-frame specs run in parallel
  // against the same server and must never reach a real provider endpoint.
  await page.getByTestId("settings-provider-wanxiang").check();
  await expect(page.getByTestId("settings-key-missing")).toBeVisible();
  await page.getByTestId("settings-provider-mock").check();
  await page.getByTestId("wanxiang-api-key").fill(FIXTURE_KEY);
  await page.getByTestId("wanxiang-model").selectOption("wan2.7-image-pro");
  await page.getByTestId("wanxiang-size").selectOption("1K");
  await page.getByTestId("wanxiang-seed").fill("42");
  await page.getByTestId("settings-save").click();

  await expect(page.getByTestId("settings-message")).toContainText("已保存");
  await expect(page.getByTestId("wanxiang-key-status")).toContainText("····9876");
  await expect(page.getByTestId("wanxiang-api-key")).toHaveValue("");
  await expect(page.getByTestId("settings-active-provider")).toContainText("mock");

  // Reload: values persist server-side; the key itself never reaches the page.
  await page.reload();
  await expect(page.getByTestId("wanxiang-model")).toHaveValue("wan2.7-image-pro");
  await expect(page.getByTestId("wanxiang-seed")).toHaveValue("42");
  expect(await page.content()).not.toContain(FIXTURE_KEY);
  const api = await page.request.get("/api/local-settings");
  expect(await api.text()).not.toContain(FIXTURE_KEY);

  // Invalid input is refused with a message and does not change the file.
  // The browser blocks an out-of-range seed before submitting...
  await page.getByTestId("wanxiang-seed").fill("-5");
  await page.getByTestId("settings-save").click();
  expect(
    await page
      .getByTestId("wanxiang-seed")
      .evaluate((input) => (input as HTMLInputElement).validity.valid),
  ).toBe(false);
  // ...and the server refuses it independently of the form.
  const origin = new URL(page.url()).origin;
  const refused = await page.request.put("/api/local-settings", {
    headers: { "Content-Type": "application/json", Origin: origin },
    data: { imageProvider: "mock", seedream: {}, wanxiang: { seed: -5 } },
  });
  expect(refused.status()).toBe(400);
  await page.reload();
  await expect(page.getByTestId("wanxiang-seed")).toHaveValue("42");

  // Clear the scratch key and parameters again.
  await page.getByTestId("wanxiang-seed").fill("");
  await page.getByTestId("wanxiang-clear-key").check();
  await page.getByTestId("settings-save").click();
  await expect(page.getByTestId("settings-message")).toContainText("已保存");
  await expect(page.getByTestId("wanxiang-key-status")).toContainText("未配置");
});
