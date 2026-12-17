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
  await pool.query(`insert into orders (buyer_id, request_key,created_at,name,phone,address,delivery,total,status,method,payment)
 select u.id,gen_random_uuid(),now()-age*interval '1 day','Тест','1','-',0,100000,state,'online',pay from users u cross join (values (0,'Завершён','Оплачено'),(1,'Отменён','Оплачено'),(2,'Новый','Не оплачено'),(15,'Новый','Оплачено')) t(age,state,pay) where email='buyer1@example.test'`);
  for (const width of [360, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(4000);
    const login = async (email) =>
      page.request.post(url + "/api/login", {
        headers: { "X-Uvelirka": "1" },
        data: { email, password: "Test-Uvelirka-2026!" },
      });
    await login("buyer1@example.test");
    expect((await page.request.get(url + "/api/admin/summary")).status()).toBe(
      403,
    );
    await page.context().clearCookies();
    await login("admin@example.test");
    await page.goto(url + "/#/admin");
    const total = page.locator(".dash strong").first();
    await expect(total).toHaveText("1 000 ₽");
    await expect(page.locator(".dash strong").last()).toHaveText("3");
    await page.locator(".dash").getByText("30 дней", { exact: true }).click();
    await expect(total).toHaveText("2 000 ₽");
    await page.locator(".dash").getByText("Заказы", { exact: true }).click();
    await expect(total).toHaveText("4");
    await page.getByLabel("Тёмная тема").click();
    await page.locator(".dash summary").click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.locator(".dash details a").first().click();
    await expect(page).toHaveURL(/#\/edit\/\d+/);
    console.log("OK", width);
    await page.close();
  }
} finally {
  await browser?.close();
  await app.close();
  await pool.end();
  stop();
  rmSync(dir, { recursive: true });
}
