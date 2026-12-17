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
  for (const width of [1280, 360]) {
    const page = await browser.newPage({
      viewport: { width, height: 930 },
      hasTouch: width === 360,
      locale: "ru-RU",
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = async (label) => {
      await page.screenshot({
        animations: "disabled",
        path: join(tmpdir(), "uv-" + width + "-" + label + ".png"),
      });
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      console.log(label, width, w, errors);
      if (w > width || errors.length) throw Error("Вёрстка или JS");
    };
    const click = (s) => page.getByText(s, { exact: true }).first().click();
    const field = (s, v) => page.getByLabel(s, { exact: true }).fill(v);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 20,
      downloadThroughput: 1250000,
      uploadThroughput: 1250000,
    });
    let start = performance.now();
    function timing(name, max = 3000) {
      const ms = Math.round(performance.now() - start);
      console.log(name, ms, "ms");
      if (ms > max) throw Error(name + " слишком долго");
    }
    async function tabTo(target) {
      await target.first().waitFor();
      for (let n = 0; n < 45; n++) {
        if (
          await target.first().evaluate((el) => el === document.activeElement)
        ) {
          const focused = await target
            .first()
            .evaluate(
              (el) =>
                el.matches(":focus-visible") ||
                el.parentElement.matches(".search:focus-within"),
            );
          if (!focused) throw Error("Нет фокуса");
          return;
        }
        await page.keyboard.press("Tab");
      }
      throw Error("Нет перехода к " + target);
    }
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("article");
    timing("Каталог");
    await page.waitForLoadState("networkidle");
    await shot("catalog");
    async function checkGrid(filename) {
      const tiles = page.locator("article .photo");
      await expect(tiles).toHaveCount(9);
      await expect(tiles.first()).toHaveCSS(
        "background-image",
        new RegExp(filename),
      );
      const positions = await tiles.evaluateAll((nodes) =>
        nodes.map((el) => getComputedStyle(el).backgroundPosition),
      );
      expect(new Set(positions).size).toBe(9);
      await page.evaluate(async (file) => {
        const img = new Image();
        img.src = "/images/" + file;
        await img.decode();
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      }, filename);
    }
    await checkGrid("gemstones.jpg");
    expect(
      await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .filter((r) => /\.jpg$/.test(r.name))
          .map((r) => new URL(r.name).pathname),
      ),
    ).toEqual(["/images/gemstones.jpg"]);
    await click("Далее");
    await checkGrid("forms.jpg");
    await shot("collection");
    await page.getByLabel("Страница 3").click();
    await checkGrid("catalog.jpg");
    await expect(page.getByText("Далее", { exact: true })).toBeDisabled();
    await page.getByLabel("Страница 1").click();
    await expect(page.locator("article h2").first()).toHaveText(
      "Кольцо «Лазурь»",
    );
    await page.locator("article a").first().click();
    await expect(page.locator(".picture .photo")).toHaveCSS(
      "background-image",
      /gemstones.jpg/,
    );
    await click("18");
    await click("В корзину");
    await click("В корзине · Перейти");
    await expect(page.locator(".item .photo")).toHaveCSS(
      "background-image",
      /gemstones.jpg/,
    );
    await page.getByLabel("Удалить", { exact: true }).click();
    await click("Перейти в каталог");
    await page.waitForSelector("article");
    const favorites = page.getByRole("link", { name: "Избранное" });
    await expect(favorites).toHaveCount(0);
    await expect(page.locator(".like")).toHaveCount(0);
    await tabTo(page.locator(".search input"));
    await page.keyboard.type("R01");
    await expect(page.locator("article")).toHaveCount(1);
    if (width === 360) {
      await tabTo(page.locator(".toggle"));
      await page.keyboard.press("Enter");
    }
    const price = page.locator(".prices > button");
    await price.click();
    const panel = page.locator(".catalog-panel");
    for (const name of [
      "Проба",
      "Металл",
      "Вставка",
      "Размер",
      "Сортировка",
      "Цена",
    ]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(panel).toHaveCount(1);
      await expect(panel).toHaveAccessibleName(name);
      const box = await panel.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await page.keyboard.press("Escape");
    await expect(price).toBeFocused();
    await expect(panel).toHaveCount(0);
    await price.click();
    await page.locator("h1").click();
    await expect(panel).toHaveCount(0);
    await price.click();
    await field("От, ₽", "100");
    await field("До, ₽", "10");
    await click("Готово");
    await expect(page.getByLabel("До, ₽")).toBeFocused();
    await field("До, ₽", "");
    await field("От, ₽", "");
    await click("Готово");
    await page.locator(".search input").focus();
    await tabTo(page.getByLabel("Размер", { exact: true }));
    await page.keyboard.press("1");
    await page.keyboard.press("7");
    await expect(page.getByLabel("Размер", { exact: true })).toHaveText("17");
    await tabTo(page.locator("article a"));
    start = performance.now();
    await page.keyboard.press("Enter");
    await page.waitForSelector(".detail");
    await expect(page.locator(".like")).toHaveCount(0);
    timing("Карточка");
    await tabTo(page.getByText("17", { exact: true }));
    await page.keyboard.press("Enter");
    await shot("detail");
    await tabTo(page.locator(".detail .btn"));
    await page.keyboard.press("Enter");
    await page.getByText("В корзине · Перейти").waitFor();
    start = performance.now();
    await click("В корзине · Перейти");
    await page.waitForSelector(".counter");
    timing("Корзина");
    await tabTo(page.getByLabel("Количество"));
    if (width === 1280) await tabTo(page.getByLabel("Увеличить"));
    else await expect(page.getByLabel("Увеличить")).toBeDisabled();
    await shot("cart");
    if (width === 1280) {
      await page.getByLabel("Увеличить").press("Enter");
      await expect(page.locator(".total strong")).toHaveText(/10.000 ₽/);
      await page.getByLabel("Уменьшить").press("Enter");
      await expect(page.locator(".total strong")).toHaveText(/5.000 ₽/);
    }
    const qty = page.getByLabel("Количество");
    await qty.fill("0");
    await qty.press("Enter");
    await expect(page.locator(".item .hint")).toBeVisible();
    await qty.fill("1");
    await qty.press("Enter");
    await expect(page.locator(".item .hint")).toHaveCount(0);
    await click("Перейти к оформлению");
    const email = page.getByLabel("Электронная почта");
    await email.fill("a@@example.test");
    await expect(email).toHaveValue("");
    await email.fill("user name@example.test");
    await expect(email).toHaveValue("");
    await email.fill("buyer1+shop@example.test");
    await expect(email).toHaveValue("buyer1+shop@example.test");
    await field("Электронная почта", "buyer1");
    await field("Пароль", "123");
    await click("Войти и продолжить");
    await expect(page.locator(".hint")).toHaveCount(2);
    await expect(page.getByLabel("Электронная почта")).toBeFocused();
    await expect(page.locator(".field .hint")).toContainText("@");
    await field("Электронная почта", "buyer1@example.test");
    await field("Пароль", "Test-Uvelirka-2026!");
    const password = page.getByLabel("Пароль", { exact: true });
    const eye = page.getByRole("button", { name: "Показать пароль" });
    await expect(password).toHaveAttribute("type", "password");
    await shot("login");
    const rect = await eye.boundingBox();
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    if (width === 360) {
      for (const end of ["touchEnd", "touchCancel"]) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        });
        await expect(password).toHaveAttribute("type", "text");
        await cdp.send("Input.dispatchTouchEvent", {
          type: end,
          touchPoints: [],
        });
        await expect(password).toHaveAttribute("type", "password");
      }
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await expect(password).toHaveAttribute("type", "text");
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await expect(password).toHaveAttribute("type", "password");
    }
    await eye.focus();
    for (const key of ["Space", "Enter"]) {
      await page.keyboard.down(key);
      await expect(password).toHaveAttribute("type", "text");
      await page.keyboard.up(key);
      await expect(password).toHaveAttribute("type", "password");
    }
    await page.keyboard.down("Space");
    await page.keyboard.press("Tab");
    await expect(password).toHaveAttribute("type", "password");
    await page.keyboard.up("Space");
    await click("Войти и продолжить");
    const account = page.locator("header .account-name");
    const menu = page.locator("#account-links");
    await expect(account.locator("span")).toHaveText("Анна");
    await expect(account.locator("span")).toBeVisible();
    await expect(favorites).toBeVisible();
    const phone = page.getByLabel("Телефон", { exact: true });
    await phone.fill("");
    await phone.pressSequentially("abc8900xyz1234567");
    await expect(phone).toHaveValue("+7 (900) 123-45-67");
    await phone.press("Backspace");
    await expect(phone).toHaveValue("+7 (900) 123-45-6");
    await field("Телефон", "123");
    await click("Доставка · 400 ₽");
    const city = page.getByLabel("Город", { exact: true });
    const street = page.getByLabel("Улица", { exact: true });
    const house = page.getByLabel("Дом", { exact: true });
    const apartment = page.getByLabel("Квартира", { exact: true });
    const menuItems = page.locator(".suggest-list [role=option]");
    await city.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await city.fill("Мо");
    await expect(menuItems.first()).toContainText("Москва");
    await expect(menuItems.filter({ hasText: "Можайск" })).toBeVisible();
    await shot("cities");
    await city.press("ArrowDown");
    await city.press("Enter");
    await expect(city).toHaveValue("Москва");
    await street.fill("Твер");
    await expect(menuItems.first()).toContainText("Тверская");
    if (width === 360) await menuItems.first().tap();
    else await menuItems.first().click();
    await expect(street).toHaveValue("ул. Тверская");
    await click("Создать заказ");
    await expect(phone).toBeFocused();
    await expect(phone).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator(".hint")).toHaveCount(2);
    await expect(page.locator("aside [role=alert]")).toHaveCount(0);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations().map((anim) => anim.finished)),
    );
    await shot("validation");
    await click("Самовывоз · бесплатно");
    await expect(page.locator(".hint")).toHaveCount(1);
    await click("Доставка · 400 ₽");
    await expect(street).toHaveValue("ул. Тверская");
    await click("Сохранить адрес");
    await expect(house).toBeFocused();
    const address = "Москва, ул. Тверская, д. 13";
    await house.fill("13");
    await expect(menuItems.first().locator("b")).toHaveText("13");
    await house.press("Escape");
    await expect(menuItems).toHaveCount(0);
    await house.press("ArrowDown");
    await menuItems.first().click();
    await expect(house).toHaveValue("13");
    await click("Сохранить адрес");
    await expect(page.getByText("Адрес сохранён в профиле")).toBeVisible();
    const selection = page.locator(".delivery-address select");
    await expect(selection.locator("option:checked")).toHaveText(
      "Основной · " + address,
    );
    await selection.selectOption("");
    await expect(street).toHaveValue("");
    await selection.selectOption({ index: 0 });
    await expect(city).toHaveValue("Москва");
    await expect(house).toHaveValue("13");
    await expect(apartment).toHaveValue("");
    await account.click();
    await menu.getByText("Профиль").click();
    await click("Добавить адрес");
    await click("Сохранить адрес");
    await expect(page.locator(".hint")).toHaveCount(3);
    await expect(city).toBeFocused();
    await city.fill("Каза");
    await menuItems.filter({ hasText: "Казань" }).first().click();
    await expect(city).toHaveValue("Казань");
    await street.fill("Лесн");
    await menuItems.filter({ hasText: "Лесная" }).first().click();
    await expect(street).toHaveValue("ул. Лесная");
    await house.fill("2А");
    await menuItems.first().click();
    await field("Подъезд", "3");
    await field("Этаж", "7");
    await field("Код домофона", "00*4#");
    await apartment.fill("15");
    if (width === 360) await page.getByLabel("Сделать основным").check();
    await click("Сохранить адрес");
    await expect(page.locator(".saved-address")).toHaveCount(2);
    if (width === 1280) await click("Сделать основным");
    const primary = page
      .locator(".saved-address")
      .filter({ has: page.locator(".primary-address") });
    await expect(primary).toContainText("Казань");
    await page.reload();
    await expect(primary).toContainText("Казань");
    await shot("primary");
    await page.goto(url + "/#/checkout");
    await click("Доставка · 400 ₽");
    await expect(city).toHaveValue("Казань");
    await expect(street).toHaveValue("ул. Лесная");
    await expect(house).toHaveValue("2А");
    const note = page.getByLabel("Комментарий для курьера");
    await note.fill("Вход со двора");
    await expect(apartment).toHaveValue("15");
    await click("Самовывоз · бесплатно");
    await expect(note).toHaveCount(0);
    await click("Создать заказ");
    await page.locator("[role=alert]").waitFor();
    await expect(page.getByLabel("Имя получателя")).toHaveValue("Анна");
    await field("Телефон", "+7 900 000-00-01");
    await expect(phone).toHaveValue("+7 (900) 000-00-01");
    await expect(page.locator(".hint")).toHaveCount(0);
    await click("Доставка · 400 ₽");
    await expect(apartment).toHaveValue("15");
    await house.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await expect(note).toHaveValue("Вход со двора");
    await shot("checkout");
    await click("Создать заказ");
    await page.getByText("Отказ", { exact: true }).waitFor();
    start = performance.now();
    await click("Отказ");
    await page.getByText("Повторить оплату").waitFor();
    timing("Отказ", 2000);
    await click("Повторить оплату");
    start = performance.now();
    await click("Успех");
    await page.getByText("Оплата · Оплачено").waitFor();
    timing("Успех", 2000);
    await expect(
      page.getByText(
        /Казань, ул. Лесная, д. 2А, подъезд 3, кв. 15, этаж 7, код домофона 00\*4#/,
      ),
    ).toBeVisible();
    await expect(page.locator(".courier-note")).toHaveText("Вход со двора");
    await shot("order");
    await account.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(account).toBeFocused();
    await account.click();
    await page.locator("h1").click({ position: { x: 8, y: 8 } });
    await expect(menu).toBeHidden();
    await account.click();
    await menu.getByText("Профиль").click();
    await expect(menu).toBeHidden();
    await page.locator(".account-orders").waitFor();
    await expect(page.getByText(address, { exact: true })).toBeVisible();
    await page
      .locator(".saved-address")
      .filter({ hasText: "Москва" })
      .getByText("Изменить")
      .click();
    await expect(street).toHaveValue("ул. Тверская");
    await apartment.fill("5");
    await click("Сохранить адрес");
    await expect(
      page.getByText(address + ", кв. 5", { exact: true }),
    ).toBeVisible();
    await expect(primary).toContainText("Казань");
    await primary.getByText("Удалить").click();
    await click("Да, удалить");
    await expect(primary).toContainText("Москва");
    await expect(page.locator(".saved-address")).toHaveCount(1);
    await page.reload();
    await expect(
      page.getByText(address + ", кв. 5", { exact: true }),
    ).toBeVisible();
    await shot("profile");
    await click("Удалить");
    await click("Да, удалить");
    await expect(page.locator(".saved-address")).toHaveCount(0);
    await account.click();
    await menu.getByText("Мои заказы").click();
    await page.locator(".history").first().waitFor();
    await shot("orders");
    await page.locator(".logo").click();
    await page.locator(".like").first().click();
    await expect(favorites).toHaveText("1");
    await favorites.click();
    await expect(page.locator("article")).toHaveCount(1);
    await page.reload();
    await expect(page.locator("article")).toHaveCount(1);
    await page.getByRole("button", { name: "Убрать из избранного" }).click();
    await expect(page.getByText("В избранном пока пусто")).toBeVisible();
    await page.locator(".logo").click();
    await page.waitForSelector("article");
    await account.click();
    await shot("menu");
    await menu.getByText("Выйти из аккаунта").click();
    await page.waitForSelector(".catalogTitle");
    await expect(account).toHaveCount(0);
    await expect(favorites).toHaveCount(0);
    await expect(page.locator(".like")).toHaveCount(0);
    await page.goto(url + "/#/favorites");
    await expect(
      page.getByText("Войдите, чтобы посмотреть избранное."),
    ).toBeVisible();
    await field("Электронная почта", "buyer2@example.test");
    await field("Пароль", "Test-Uvelirka-2026!");
    await page.locator("form .btn").click();
    await expect(account.locator("span")).toHaveText("Иван");
    await expect(page.getByText("В избранном пока пусто")).toBeVisible();
    await account.click();
    await menu.getByText("Выйти из аккаунта").click();
    await page.waitForSelector(".catalogTitle");
    await page.getByLabel("Войти", { exact: true }).click();
    await click("Создать аккаунт");
    await click("Зарегистрироваться");
    await expect(page.locator(".hint")).toHaveCount(4);
    await field("Имя", "Тест");
    await field("Электронная почта", "buyer1@example.test");
    await field("Пароль", "Test-Uvelirka-2026!");
    await click("Зарегистрироваться");
    await expect(phone).toBeFocused();
    await expect(page.locator(".hint")).toHaveText("Введите номер телефона");
    await phone.fill("8900");
    await click("Зарегистрироваться");
    await expect(page.locator(".hint")).toContainText("3 из 10");
    await phone.pressSequentially("abc1234567");
    const savedPhone = "+7 (900) 123-45-67";
    await expect(phone).toHaveValue(savedPhone);
    await expect(page.locator(".hint")).toHaveCount(0);
    await click("Зарегистрироваться");
    await expect(page.locator(".hint")).toContainText("уже зарегистрирована");
    await expect(email).toBeFocused();
    await email.fill("new" + width + "@example.test");
    await shot("register");
    await click("Зарегистрироваться");
    await expect(page.locator("main h1")).toHaveText("Профиль");
    await page.reload();
    await expect(phone).toHaveValue(savedPhone);
    await page.goto(url + "/#/product/2");
    await click("В корзину");
    await click("В корзине · Перейти");
    await click("Перейти к оформлению");
    await expect(phone).toHaveValue(savedPhone);
    await account.click();
    await menu.getByText("Выйти из аккаунта").click();
    await expect(account).toHaveCount(0);
    await page.waitForSelector(".catalogTitle");
    await page.goto(url + "/#/forgot");
    await expect(page.locator("main h1")).toHaveText("Восстановление пароля");
    await field("Электронная почта", "buyer1@");
    await click("Отправить ссылку");
    await expect(page.locator(".hint")).toContainText("домен");
    await page.goto(url + "/#/reset/test");
    await field("Пароль", "123");
    await click("Изменить пароль");
    await expect(page.locator(".hint")).toContainText("8 символов");
    await page.getByLabel("Войти", { exact: true }).click();
    await expect(page.locator("main h1")).toHaveText("Вход в аккаунт");
    await field("Электронная почта", "admin@example.test");
    await field("Пароль", "Test-Uvelirka-2026!");
    await page.locator("form .btn").click();
    await page.waitForSelector(".history");
    await expect(account.locator("span")).toHaveText("Администратор");
    await shot("admin");
    await page.locator(".history").filter({ hasText: "S01" }).click();
    const chooser = page.locator("select[name=tile]");
    await expect(chooser.locator("option")).toHaveCount(27);
    await chooser.selectOption("26");
    await expect(page.locator(".photo-picker .photo")).toHaveCSS(
      "background-image",
      /forms.jpg/,
    );
    await chooser.selectOption("1");
    await page.getByLabel("Остаток").first().fill("-1");
    await click("Сохранить изделие");
    await expect(page.getByLabel("Остаток").first()).toBeFocused();
    await page.getByLabel("Остаток").first().fill("8");
    await shot("edit");
    await click("Сохранить изделие");
    await page.waitForSelector(".history");
    await account.click();
    await click("Все заказы");
    await page.locator(".history").first().click();
    await click("Сохранить статус");
    await expect(page.locator("select")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await page.locator("select").selectOption({ label: "Подтверждён" });
    await click("Сохранить статус");
    await expect(page.locator(".tag")).toHaveText("Подтверждён");
    await page.close();

    // Shorten only this order's database deadline after verifying the real duration.
    const demo = await browser.newPage({ viewport: { width, height: 930 } });
    const submit = async (path, data) => {
      const response = await demo.request.post(url + "/api/" + path, {
        data,
        headers: { "X-Uvelirka": "1" },
      });
      expect(response.status()).toBe(200);
      return response.json();
    };
    await submit("register", {
      name: "Анна",
      email: "timer" + width + "@example.test",
      phone: "+79000000001",
      password: "Test-Uvelirka-2026!",
    });
    const { items } = await submit("cart", { id: 3, qty: 2 });
    const created = await submit("orders", {
      items,
      key: crypto.randomUUID(),
      method: "online",
      name: "Анна",
      phone: "+79000000001",
      delivery: false,
      address: "",
    });
    await demo.goto(url + "/#/pay/" + created.id);
    const counter = demo.getByRole("timer");
    await expect(counter).toHaveText(/^(15:00|14:5\d)$/);
    await pool.query(
      "update orders set expires_at=now()+interval '4 seconds' where id=$1",
      [created.id],
    );
    await demo.reload();
    await expect(counter).toHaveText(/^00:0[1-4]$/);
    await expect(
      demo.getByText("Перейти в корзину", { exact: true }),
    ).toBeVisible({ timeout: 8000 });
    await expect(demo.getByText("Успех", { exact: true })).toHaveCount(0);
    await demo.getByText("Перейти в корзину", { exact: true }).click();
    await expect(demo.getByLabel("Количество")).toHaveValue("2");
    await demo.close();
    console.log("Таймер и возврат в корзину", width);
  }
} finally {
  await browser?.close();
  await app.close();
  await pool.end();
  stop();
  rmSync(dir, { recursive: true });
}
