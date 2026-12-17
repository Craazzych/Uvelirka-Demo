import { chromium, expect } from "@playwright/test";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { localDB } from "../server/local.js";
const dir = mkdtempSync(join(tmpdir(), "uv-ui-"));
const stop = localDB(dir);
const { build } = await import("../server/main.js");
const { pool } = await import("../server/db.js");
const app = await build();
let browser;
try {
  const url = await app.listen({ host: "127.0.0.1", port: 0 });
  browser = await chromium.launch({
    channel: existsSync("/Applications/Google Chrome.app")
      ? "chrome"
      : undefined,
  });
  for (const width of [360, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(4500);
    const click = (s) => page.getByText(s, { exact: true }).click();
    const check = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    await page.request.post(url + "/api/login", {
      headers: { "X-Uvelirka": "1" },
      data: { email: "buyer1@example.test", password: "Test-Uvelirka-2026!" },
    });
    await page.goto(url + "/#/product/27/16");
    await page.getByLabel("Тёмная тема").click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await click("Таблица размеров колец");
    await expect(page.locator(".current-size")).toBeVisible();
    await click("Таблица размеров колец");
    await click("Собрать комплект");
    const sizeButton = page.locator(".match .drop-trigger").first();
    await sizeButton.click();
    const choice = page.locator(".match .choices button").nth(1);
    const label = await choice.innerText();
    await choice.click();
    await expect(sizeButton).toHaveText(label);
    const box = sizeButton
      .locator("xpath=ancestor::div[contains(@class,'match')]")
      .locator("input");
    await expect(box).not.toBeChecked();
    const row = page
      .locator(".match")
      .filter({ has: page.locator(".drop-trigger") })
      .first();
    await row.locator(".kit-photo").hover();
    await page.mouse.down();
    await expect(page.locator(".kit-preview")).toBeVisible();
    await page.mouse.up();
    await expect(page.locator(".kit-preview")).toHaveCount(0);
    await expect(box).not.toBeChecked();
    await box.check();
    await box.uncheck();
    await expect(sizeButton).toHaveText(label);
    await box.check();
    await page.getByLabel("Тёмная тема").click();
    await sizeButton.click();
    await check();
    await page.keyboard.press("Escape");
    await expect(sizeButton).toBeFocused();
    await page.getByLabel("Тёмная тема").click();
    await check();
    await page.screenshot({
      path: join(tmpdir(), "uv-kit-" + width + ".png"),
      fullPage: true,
    });
    await page.getByText(/Комплект в корзину/).click();
    await page.getByText(/В корзине · Перейти/).click();
    await expect(page.locator(".counter")).toHaveCount(2);
    await click("Перейти к оформлению");
    await click("Добавить гравировку");
    await page.getByPlaceholder("До 30 символов").first().fill("Навсегда");
    await page.getByLabel("Телефон", { exact: true }).fill("+79000000001");
    await click("При получении");
    await check();
    await click("Создать заказ");
    await expect(page.getByText("Гравировка «Навсегда»")).toBeVisible();
    await click("Отменить заказ");
    await click("Да, отменить");
    await expect(page.locator(".tag")).toHaveText("Отменён");
    await check();
    console.log("Комплект, размеры, тема, гравировка и отмена", width);
    await page.goto(url + "/#/product/27/16");
    await click("Собрать комплект");
    const link = row.locator(".kit-title a");
    const name = await link.innerText();
    await link.click();
    await expect(page.locator("h1")).toHaveText(name);
    await page.close();
  }
} finally {
  await browser?.close();
  await app.close();
  await pool.end();
  stop();
  rmSync(dir, { recursive: true });
}
