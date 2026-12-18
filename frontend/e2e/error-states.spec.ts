import { expect, test } from "@playwright/test";

test.describe("Critical error states", () => {
  test("surfaces explicit errors for missing project and unconfigured text model", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("登录账号").fill("admin");
    await dialog.getByLabel("登录密码").fill("e2e-admin-pass");
    await dialog.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByRole("form", { name: "统一创作舱" })).toBeVisible();

    // Missing project route renders explicit retry/error state rather than blank screen
    await page.goto("/projects/project_nonexistent_999");
    await expect(page.getByRole("button", { name: "重新读取" })).toBeVisible();

    // Submitting a creative prompt with no configured text model shows actionable alert
    await page.goto("/");
    await expect(page.getByRole("form", { name: "统一创作舱" })).toBeVisible();
    await page.getByLabel("首页创作需求").fill("生成一组极简风保温杯主图");
    await page.getByRole("button", { name: "开始创作" }).click();

    await expect(page.getByRole("alert")).toContainText("模型");
  });
});
