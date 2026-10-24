import { expect, test } from "@playwright/test";

test("IndexedDB restores ordered project and reports corrupt data without discarding edits", async ({
  page,
}) => {
  await page.goto("/dev/projects");
  await page.getByLabel("名称", { exact: true }).fill("持久化测试");
  await page.getByLabel("场景描述").fill("两人在房间中");
  await page.getByRole("button", { name: "新建", exact: true }).click();
  for (let index = 0; index < 9; index++)
    await page.getByRole("button", { name: "添加空镜头" }).click();
  await expect(page.getByTestId("shot-count")).toHaveText("10 个镜头 / 2 组");
  await page.getByRole("button", { name: "保存项目" }).click();
  await expect(page.getByRole("status")).toHaveText("已保存到此浏览器");
  await page.reload();
  await page.getByRole("button", { name: "读取项目列表" }).click();
  await page.getByRole("button", { name: "持久化测试", exact: true }).click();
  await expect(page.getByTestId("shot-count")).toHaveText("10 个镜头 / 2 组");
  await page.getByRole("button", { name: "添加空镜头" }).click();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException("Injected quota failure", "QuotaExceededError");
    };
  });
  await page.getByRole("button", { name: "保存项目" }).click();
  await expect(page.getByRole("status")).toContainText("存储失败，当前编辑保留");
  await expect(page.getByTestId("shot-count")).toHaveText("11 个镜头 / 2 组");
  // Reload also removes the injected failure. Last committed database state survives.
  await page.reload();
  await page.getByRole("button", { name: "读取项目列表" }).click();
  await page.getByRole("button", { name: "持久化测试", exact: true }).click();
  await expect(page.getByTestId("shot-count")).toHaveText("10 个镜头 / 2 组");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("storyboard-director-projects");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const tx = database.transaction("projects", "readwrite");
          tx.objectStore("projects").put({ id: "broken", schemaVersion: 99 });
          tx.oncomplete = () => {
            database.close();
            resolve();
          };
          tx.onabort = () => {
            database.close();
            reject(tx.error);
          };
        };
      }),
  );
  await page.getByRole("button", { name: "读取项目列表" }).click();
  await expect(page.getByRole("status")).toContainText("存储失败，当前编辑保留");
  await expect(page.getByTestId("project-name")).toHaveText("持久化测试");
  await expect(page.getByTestId("shot-count")).toHaveText("10 个镜头 / 2 组");
});
