import { expect, test } from "@playwright/test";

test.describe("Project create, persist & rename lifecycle", () => {
  test("creates a project, confirms DB persistence on reload, and renames it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("登录账号").fill("admin");
    await dialog.getByLabel("登录密码").fill("e2e-admin-pass");
    await dialog.getByRole("button", { name: "登录", exact: true }).click();

    await expect(page.getByRole("form", { name: "统一创作舱" })).toBeVisible();

    // Open setup panel, name project, create without sending a turn
    await page.getByRole("button", { name: /创作设定/ }).click();
    await page.getByLabel("创作项目名").fill("陶瓷保温杯上新");
    await page.getByRole("button", { name: "仅创建并进入工作台" }).click();

    await expect(page).toHaveURL(/\/projects\/project_/);
    await expect(page.getByRole("button", { name: "重命名项目：陶瓷保温杯上新" })).toBeVisible();

    // Reload to verify persistence from real backend database
    await page.reload();
    await expect(page.getByRole("button", { name: "重命名项目：陶瓷保温杯上新" })).toBeVisible();

    // Rename project inline
    await page.getByRole("button", { name: "重命名项目：陶瓷保温杯上新" }).click();
    const titleInput = page.getByLabel("项目名称");
    await titleInput.fill("极简陶瓷杯主图");
    await titleInput.press("Enter");

    await expect(page.getByRole("status")).toContainText("已保存");
    await page.reload();
    await expect(page.getByRole("button", { name: "重命名项目：极简陶瓷杯主图" })).toBeVisible();

    // Verify updated title appears in the project switcher drawer
    await page.getByRole("button", { name: "项目", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "项目" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link", { name: /极简陶瓷杯主图/ })).toBeVisible();
  });
});
