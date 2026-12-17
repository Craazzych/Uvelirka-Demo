import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localDB } from "../server/local.js";
const dir = mkdtempSync(join(tmpdir(), "uv-test-"));
const stop = localDB(dir);
const { build } = await import("../server/main.js");
const { query, pool } = await import("../server/db.js");
const { expire } = await import("../server/orders.js");
const app = await build();
test.after(async () => {
  await app.close();
  await pool.end();
  stop();
  rmSync(dir, { recursive: true });
});
function client() {
  let cookie = "";
  return async (path, payload, status = 200) => {
    const res = await app.inject({
      method: payload ? "POST" : "GET",
      url: "/api/" + path,
      headers: { cookie, "x-uvelirka": "1" },
      payload,
    });
    if (res.cookies.length) cookie = "uv=" + res.cookies[0].value;
    assert.equal(res.statusCode, status, path + " " + res.body.slice(0, 200));
    return res.json();
  };
}
const login = (name) => ({
  email: name + "@example.test",
  password: "Test-Uvelirka-2026!",
});
const testPhone = "+7 (900) 000-00-01";
const a = client(),
  b = client(),
  admin = client();
const draft = (items) => ({
  items,
  key: randomUUID(),
  name: "Анна",
  phone: "+7 900 000-00-01",
  delivery: false,
  address: "",
  method: "online",
});
test("И01 · Регистрация, дубликат, профиль и одноразовое восстановление", async () => {
  const c = client(),
    p = login("test");
  const registration = { ...p, name: "Мария" };
  for (const payload of [
    registration,
    ...["", "   ", "+7 900", "+7 (900) 000-00-0а"].map((phone) => ({
      ...registration,
      phone,
    })),
  ]) {
    const rejected = await c("register", payload, 400);
    assert.deepEqual(Object.keys(rejected.fields), ["phone"]);
  }
  await c("register", { ...registration, phone: testPhone });
  assert.equal((await c("me")).user.phone, testPhone);
  await c("profile", {
    name: "Анна Петрова",
    phone: "",
    addresses: ["Москва, ул. Тестовая, д. 10"],
  });
  await c("logout", {});
  await c("register", { ...p, name: "Иван", phone: testPhone }, 409);
  await c("login", p);
  assert.equal((await c("me")).addresses.length, 1);
  assert.equal((await c("me")).user.name, "Анна Петрова");
  await c("forgot", p);
  const token = (
    await query("select body from notifications where body like '%/reset/%'")
  )[0].body
    .split("/")
    .pop();
  const reset = { password: "New-secret!", token };
  await c("reset", reset);
  await c("reset", reset, 410);
  await c("login", { ...p, password: reset.password });
});
test("И02–И04 · Поиск, остатки, гостевая корзина, оформление", async () => {
  await admin("login", login("admin"));
  const filter =
    "catalog?q=R01&category=Кольца&metal=Золото&low=4000&high=6000&size=";
  assert.equal((await a(encodeURI(filter + "17"))).total, 1);
  assert.equal((await a(encodeURI(filter + "18"))).total, 0);
  const p = await admin("admin/products/1");
  const v = p.variants[0];
  v.price = 550000;
  v.on_hand = 3;
  await admin("admin/products/1", p);
  assert.equal((await a("products/1")).variants[0].price, 550000);
  v.price = 500000;
  v.on_hand = 2;
  await admin("admin/products/1", p);
  await a("cart", { id: 2, qty: 1 }, 409);
  await a("cart", { id: 1, qty: 1 });
  assert.equal((await a("cart", { id: 1, qty: 2 })).total, 1000000);
  await a("cart", { id: 1, qty: 3 }, 409);
  await a("login", login("buyer1"));
  const d = draft((await a("cart")).items);
  assert.equal(d.items[0].qty, 2);
  await a("orders", { ...d, delivery: true }, 400);
  const o = await a("orders", d);
  assert.equal((await a("orders", d)).id, o.id);
  assert.equal((await a("orders/" + o.id)).total, 1000000);
  assert.equal((await a("products/1")).variants[0].available, 0);
});
test("И06, И08–И10 · Отказ, повтор платежа, права, статусы и отмена", async () => {
  const path = "orders/1042";
  await b("login", login("buyer2"));
  await b(path, null, 404);
  await b("admin/products", null, 403);
  await a(path + "/pay", { success: false, key: randomUUID() });
  assert.equal((await a(path)).payment, "Отказ");
  const pay = { success: true, key: randomUUID() };
  await Promise.all([a(path + "/pay", pay), a(path + "/pay", pay)]);
  assert.equal((await query("select * from payments")).length, 2);
  await admin(path + "/status", { status: "Подтверждён" });
  assert.equal((await a(path)).status, "Подтверждён");
  assert.ok(
    (
      await query(
        "select * from notifications where body like '%1042%Подтверждён%'",
      )
    ).length,
  );
  await admin(path + "/status", { status: "Отменён" });
  await admin(path + "/status", { status: "Отменён" });
  assert.equal((await a("products/1")).variants[0].available, 2);
});
test("И05, И07 · Гонка за последнее кольцо, оплата при получении и списание", async () => {
  const p = await admin("admin/products/1");
  p.variants[0].on_hand = 1;
  await admin("admin/products/1", p);
  const jobs = await Promise.all(
    [a, b].map(async (c) => {
      const items = (await c("cart", { id: 1, qty: 1 })).items;
      return {
        ...draft(items),
        method: "receipt",
        delivery: true,
        address: { city: "Москва", street: "ул. Тестовая", house: "10" },
      };
    }),
  );
  const results = await Promise.allSettled([
    a("orders", jobs[0]),
    b("orders", jobs[1]),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.match(
    results.find((x) => x.status === "rejected").reason.message,
    /недостаточно/,
  );
  // The unsuccessful buyer keeps the item in their account cart.
  await [a, b][results.findIndex((x) => x.status === "rejected")]("cart", {
    id: 1,
    qty: 0,
  });
  const path =
    "orders/" + results.find((x) => x.status === "fulfilled").value.id;
  const o = await admin(path);
  assert.equal(o.payment, "При получении");
  assert.equal(o.total, 540000);
  assert.equal(o.address, "Москва, ул. Тестовая, д. 10");
  for (const status of ["Подтверждён", "Передан в доставку", "Завершён"])
    await admin(path + "/status", { status });
  assert.equal((await admin("admin/products/1")).variants[0].on_hand, 0);
});
test("Изменение цены и истечение резерва", async () => {
  const c = client();
  await c("login", login("buyer1"));
  const d = draft((await c("cart", { id: 3, qty: 1 })).items);
  await c("orders", { ...d, items: [{ ...d.items[0], price: 1 }] }, 409);
  const o = await c("orders", d);
  const path = "orders/" + o.id;
  const before = await c(path);
  assert.equal(
    Date.parse(before.expires_at) - Date.parse(before.created_at),
    900000,
  );
  await c(path + "/pay", { success: false, key: randomUUID() });
  assert.equal((await c(path)).expires_at, before.expires_at);
  await c("cart", { id: 3, qty: 1 });
  await c("logout", {});
  await query("update orders set expires_at=now() where id=$1", [o.id]);
  await Promise.all([expire(), expire()]);
  assert.equal((await c("cart")).items.length, 0);
  await c("login", login("buyer1"));
  const ended = await c(path);
  assert.equal(ended.status, "Отменён");
  assert.equal(ended.payment_expired, true);
  await c(path + "/pay", { success: true, key: randomUUID() }, 409);
  assert.equal((await c("cart")).items.find((i) => i.id === 3).qty, 2);
  assert.equal((await c("me")).count, 2);
  assert.equal((await admin("admin/products/2")).variants[0].reserved, 0);
  await c("cart", { id: 3, qty: 0 });
});
test("Очередь уведомлений доставляет письмо в локальный ящик", async () => {
  const { readFileSync } = await import("node:fs");
  const cwd = process.cwd();
  delete process.env.SMTP_URL;
  const { dispatch } = await import("../server/worker.js");
  process.chdir(dir);
  try {
    assert.equal(await dispatch(), true);
    assert.match(readFileSync(".data/mail/1.txt", "utf8"), /Регистрация/);
    assert.equal(await dispatch(), true);
    assert.match(readFileSync(".data/mail/2.txt", "utf8"), /reset\//);
    assert.equal(await dispatch(), true);
    assert.match(readFileSync(".data/mail/3.txt", "utf8"), /Заказ № 1042/);
  } finally {
    process.chdir(cwd);
  }
});
test("Восстановление копии в отдельную базу и контроль записей", async () => {
  const { backup, pgTool } = await import("../server/backup.js");
  const { default: pg } = await import("pg");
  const cwd = process.cwd();
  process.chdir(dir);
  const restored = new pg.Client({ database: "uv_restore" });
  try {
    const file = await backup();
    await query("create database uv_restore");
    await pgTool("pg_restore", ["--exit-on-error", "-d", "uv_restore", file]);
    await restored.connect();
    for (const sql of [
      "select id,total,status from orders order by id",
      "select * from inventory order by id",
      "select * from reservations order by order_item_id",
      "select * from catalog order by id",
    ]) {
      assert.deepEqual((await restored.query(sql)).rows, await query(sql));
    }
  } finally {
    process.chdir(cwd);
    await restored.end();
  }
});
test("Избранное доступно только владельцу и сохраняется после выхода", async () => {
  const c = client(),
    other = client(),
    staff = client();
  const path = "catalog?favorites=1";
  const like = { id: 1, liked: true };
  await c("favorites", like, 401);
  await c(path, undefined, 401);
  await staff("login", login("admin"));
  await staff("favorites", like, 403);
  await staff(path, undefined, 403);
  await c("login", login("buyer1"));
  await c("favorites", like);
  await c("favorites", like);
  await c("favorites", { ...like, user_id: 2 }, 400);
  assert.deepEqual((await c("me")).likes, [1]);
  assert.deepEqual(
    (await c(path)).items.map((p) => p.id),
    [1],
  );
  await other("login", login("buyer2"));
  assert.equal((await other(path)).total, 0);
  await other("favorites", { id: 1, liked: false });
  await c("logout", {});
  assert.deepEqual((await c("me")).likes, []);
  await c("login", login("buyer1"));
  assert.deepEqual((await c("me")).likes, [1]);
  await c("favorites", { id: 1, liked: false });
  assert.equal((await c(path)).total, 0);
});

test("Подсказки по полям и личные адреса доставки", async () => {
  const c = client(),
    other = client();
  await c("addresses", { address: "Москва, улица Тестовая, 1" }, 401);
  const errors = await c(
    "register",
    { name: " ", email: "abc", password: "123" },
    400,
  );
  assert.deepEqual(Object.keys(errors.fields).sort(), [
    "email",
    "name",
    "password",
    "phone",
  ]);
  await c("register", {
    phone: testPhone,
    ...login("addresses"),
    name: "Анна",
  });
  await other("register", {
    phone: testPhone,
    ...login("otheraddresses"),
    name: "Иван",
  });
  const badOrder = await c(
    "orders",
    {
      ...draft([]),
      delivery: true,
      name: " ",
      phone: "+7 (900) 123-45-6а",
      address: "123",
    },
    400,
  );
  assert.deepEqual(Object.keys(badOrder.fields).sort(), [
    "address",
    "name",
    "phone",
  ]);
  const short = await c("addresses", { address: "д. 1" }, 400);
  assert.ok(short.fields.address);
  const first = "Москва, Арбат, 1",
    second = "Москва, Арбат, 2";
  await c("addresses", { address: first });
  await c("addresses", { address: first.toUpperCase() }, 409);
  await other("addresses", { remove: first }, 409);
  assert.deepEqual((await other("me")).addresses, []);
  await c("profile", { name: "Анна", phone: "+7 (999) 123-45-67" });
  assert.deepEqual((await c("me")).addresses, [first]);
  await c("addresses", { previous: first, address: second });
  assert.deepEqual((await c("me")).addresses, [second]);
  await c("addresses", { remove: second });
  assert.deepEqual((await c("me")).addresses, []);
  assert.equal((await c("me")).user.phone, "+7 (999) 123-45-67");
  for (let i = 0; i < 15; i++)
    await c("addresses", { address: "Тестовый адрес " + i });
  assert.match(
    (await c("addresses", { address: first }, 409)).fields.address,
    /15/,
  );
});

test("Адреса по полям, основной адрес и совместимость со старыми записями", async () => {
  const c = client(),
    other = client();
  await c("register", { phone: testPhone, ...login("primary"), name: "Анна" });
  await other("register", {
    phone: testPhone,
    ...login("notowner"),
    name: "Иван",
  });
  const bad = { city: " ", street: "", house: "" };
  const result = await c("addresses", bad, 400);
  const order = await c(
    "orders",
    { ...draft([]), delivery: true, address: bad },
    400,
  );
  for (const res of [result, order])
    assert.deepEqual(Object.keys(res.fields).sort(), [
      "city",
      "house",
      "street",
    ]);
  const first = { city: "Москва", street: "Арбат", house: "2А" };
  const second = {
    city: "Казань",
    street: "Лесная",
    house: "1, корп. 2",
    entrance: "2А",
    floor: "7",
    intercom: "00*4#",
    apartment: "8",
  };
  await c("addresses", first);
  await c("addresses", { ...second, primary: true });
  const [main, next] = (await c("me")).addressBook;
  assert.equal(main.primary, true);
  assert.deepEqual(main.parts, second);
  assert.equal(next.primary, false);
  assert.equal(next.parts.apartment, "");
  await other("addresses", { makePrimary: next.id }, 409);
  await other("addresses", { ...first, id: main.id }, 409);
  await other("addresses", { remove: main.id }, 409);
  await c("addresses", { makePrimary: next.id });
  await c("addresses", { ...first, id: next.id, house: "10" });
  assert.equal((await c("me")).addressBook[0].parts.house, "10");
  await c("addresses", { remove: next.id });
  assert.equal((await c("me")).addressBook[0].primary, true);
  await c("addresses", { address: "Москва, Садовая, д. 10, кв. 3" });
  await c("addresses", { address: "старый адрес без разделителей" });
  const { migrate } = await import("../server/db.js");
  await migrate();
  const book = (await c("me")).addressBook;
  assert.equal(book.filter((v) => v.primary).length, 1);
  assert.deepEqual(book[1].parts, {
    city: "Москва",
    street: "Садовая",
    house: "10",
    entrance: "",
    floor: "",
    intercom: "",
    apartment: "3",
  });
  assert.equal(book[2].parts, null);
  assert.equal(book[2].address, "старый адрес без разделителей");
});

test("КЛАДР · реальные подсказки по префиксу, городу и улице", async () => {
  const customer = client();
  const url = "address-suggestions";
  const request = { field: "city", query: "мО" };
  await customer(url, request, 401);
  await customer("login", login("buyer1"));
  const places = await customer(url, request);
  assert.equal(places[0].value, "Москва");
  assert.ok(places.some((row) => row.value === "Можайск"));
  assert.ok(places.every((row) => /^мо/i.test(row.label)));
  assert.ok(places.length <= 12);
  const city = "Москва",
    street = "ул. Тверская";
  const streets = await customer(url, { field: "street", query: "Твер", city });
  assert.ok(streets.some((v) => v.value === street));
  assert.ok(streets.some((v) => v.value === "пл. Тверская"));
  const byName = await customer(url, { field: "street", query: "Пр", city });
  assert.ok(byName.length && byName.every((item) => /^пр/i.test(item.label)));
  const input = { field: "house", query: "13", city, street };
  const items = await customer(url, input);
  assert.ok(items.some((v) => v.value === "13"));
  assert.ok(items.every((v) => v.value.startsWith("13")));
  assert.deepEqual(
    await customer(url, { ...input, street: "пл. Тверская" }),
    [],
  );
  assert.deepEqual(await customer(url, { ...input, city: "Можайск" }), []);
  assert.deepEqual(await customer(url, { ...input, query: "999999999" }), []);
  assert.deepEqual(await customer(url, { ...request, query: "%_" }), []);
  await customer(url, { ...request, apartment: "123" }, 400);
});

test("Каталог · 27 моделей, три страницы, фильтры, повторный запуск и заказ", async () => {
  const customer = client();
  const { migrate } = await import("../server/db.js");
  const { photoNames, photoSheets } = await import("../server/photos.js");
  const before = await query("select * from inventory order by id");
  await migrate();
  assert.deepEqual(await query("select * from inventory order by id"), before);
  const items = [];
  for (let page = 1; page <= 3; page++) {
    const data = await customer("catalog?page=" + page);
    assert.equal(data.total, 27);
    assert.equal(data.items.length, 9);
    items.push(...data.items);
  }
  assert.equal(new Set(items.map((item) => item.tile)).size, 27);
  assert.equal(new Set(items.map((item) => item.code)).size, 27);
  for (const item of items) {
    assert.equal(item.name, photoNames[item.tile]);
    if (item.tile >= 9) assert.ok(item.price > 0 && item.available > 0);
  }
  for (const file of photoSheets) {
    const res = await app.inject({ url: "/images/" + file });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["content-type"], "image/jpeg");
  }
  const rings = await customer(
    encodeURI("catalog?gem=Сапфир&category=Кольца&size=18"),
  );
  assert.equal(rings.total, 1);
  assert.equal(rings.items[0].code, "R04");
  const piece = (await customer("catalog?q=S07")).items[0];
  const details = await customer("products/" + piece.id);
  const cart = await customer("cart", { id: details.variants[0].id, qty: 1 });
  assert.equal(cart.items[0].tile, 26);
  await customer("login", login("buyer2"));
  const order = await customer("orders", draft(cart.items));
  const result = await customer("orders/" + order.id);
  assert.equal(result.items[0].tile, 26);
  assert.equal(result.items[0].name, "Серьги «Ива»");
});
test("Комплект, гравировка и отмена покупателем", async () => {
  const c = client(),
    other = client();
  await c("register", { ...login("kit"), phone: testPhone, name: "Анна" });
  await other("login", login("buyer2"));
  const piece = await c("products/27");
  const id = piece.variants.find((x) => x.available).id;
  const extra = piece.matches[0].options[0].id;
  await c("cart", { id, qty: 1, add: true, extras: [999999] }, 409);
  assert.equal((await c("cart")).items.length, 0);
  const cart = await c("cart", { id, qty: 1, add: true, extras: [extra] });
  assert.equal(cart.items.length, 2);
  const req = { ...draft(cart.items), method: "receipt" };
  req.items[0].engraving = "А + М";
  const path = "orders/" + (await c("orders", req)).id;
  assert.equal((await admin(path)).items[0].engraving, "А + М");
  await other(path + "/cancel", {}, 404);
  await c(path + "/cancel", {});
  await c(path + "/cancel", {});
  assert.equal((await c(path)).status, "Отменён");
  assert.equal(
    (await c("admin/availability", null, 403)).message,
    "Доступ только для администратора",
  );
  const next = await c("orders", {
    ...draft((await c("cart", { id, qty: 1 })).items),
    method: "receipt",
  });
  for (const status of ["Подтверждён", "Готов к выдаче"])
    await admin("orders/" + next.id + "/status", { status });
  await c("orders/" + next.id + "/cancel", {}, 409);
});

test("Учебные аккаунты преподавателя сохраняют роли и пароли после миграции", async () => {
  const { migrate } = await import("../server/db.js");
  const accounts = () =>
    query(
      "select email, role, password_hash from users where email in ('teacher@example.test','teacher.admin@example.test') order by email",
    );
  const before = await accounts();
  assert.equal(before.length, 2);
  await migrate();
  assert.deepEqual(await accounts(), before);
  for (const [email, status] of [
    ["teacher@example.test", 403],
    ["teacher.admin@example.test", 200],
  ]) {
    const user = client();
    await user("login", { email, password: "Teacher-2026!" });
    await user("admin/summary", null, status);
  }
});
