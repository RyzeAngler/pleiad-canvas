import { expect, test } from "@playwright/test";

// Minimal valid 1x1 RGB PNG binary
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

test.describe("Upload & project setup persistence", () => {
  test("uploads reference image with setup defaults and verifies persistence after reload", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("登录账号").fill("admin");
    await dialog.getByLabel("登录密码").fill("e2e-admin-pass");
    await dialog.getByRole("button", { name: "登录", exact: true }).click();

    await expect(page.getByRole("form", { name: "统一创作舱" })).toBeVisible();

    await page.getByLabel("首页选择参考图片").setInputFiles({
      name: "sample-product.png",
      mimeType: "image/png",
      buffer: Buffer.from(TINY_PNG_BASE64, "base64"),
    });

    await expect(page.getByRole("img", { name: "sample-product.png" })).toBeVisible();

    await page.getByRole("button", { name: /创作设定/ }).click();
    await page.getByLabel("创作项目名").fill("实拍参考与设定项目");
    await page.getByLabel("默认视觉提示词").fill("极简棚拍光影，预留主标题留白");
    await page.getByLabel("已核实商品信息").fill("500ml 哑光陶瓷内胆");
    await page.getByLabel("品牌合规与禁忌").fill("禁止修改瓶身文字");

    await page.getByRole("button", { name: "仅创建并进入工作台" }).click();
    await expect(page).toHaveURL(/\/projects\/project_/);

    await page.reload();
    await expect(page.getByRole("button", { name: "重命名项目：实拍参考与设定项目" })).toBeVisible();
    await expect(page.getByRole("main", { name: "项目主会话" })).toBeVisible();
    await expect(page.getByRole("img").first()).toBeVisible();
  });
});
