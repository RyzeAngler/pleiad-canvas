import { expect, test, type Page } from "@playwright/test";

async function loginThroughModal(page: Page, username: string, password: string) {
  await page.getByRole("button", { name: "登录", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("登录账号").fill(username);
  await dialog.getByLabel("登录密码").fill(password);
  await dialog.getByRole("button", { name: "登录", exact: true }).click();
}

test.describe("Auth & RBAC flow", () => {
  test("rejects bad password, persists admin session, and enforces guest read-only model settings", async ({
    page,
  }) => {
    await page.goto("/");

    // Wrong password returns 401 and displays explicit error alert inside login modal
    const [failedLogin] = await Promise.all([
      page.waitForResponse(
        (response) => response.url().includes("/api/v1/auth/login") && response.request().method() === "POST",
      ),
      loginThroughModal(page, "admin", "wrong-pass"),
    ]);
    expect(failedLogin.status()).toBe(401);
    await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();

    // Admin login succeeds and persists across page reload
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("登录密码").fill("e2e-admin-pass");
    await dialog.getByRole("button", { name: "登录", exact: true }).click();

    await expect(page.getByRole("form", { name: "统一创作舱" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("form", { name: "统一创作舱" })).toBeVisible();

    // Logout via account menu
    await page.getByRole("button", { name: "当前账号菜单" }).click();
    await page.getByRole("menuitem", { name: "退出登录" }).click();
    await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();

    // Guest login sees read-only model settings banner
    await loginThroughModal(page, "guest", "e2e-guest-pass");
    await expect(page.getByRole("form", { name: "统一创作舱" })).toBeVisible();

    await page.getByRole("link", { name: "模型设置" }).click();
    await expect(page.getByRole("heading", { name: "模型设置" })).toBeVisible();
    await expect(page.getByRole("status")).toContainText("只读权限");
  });
});
