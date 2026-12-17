import pg from "pg";
import { photoNames } from "./photos.js";
import { newProducts } from "./new-products.js";
import { readFile } from "node:fs/promises";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const query = async (sql, params) =>
  (await pool.query(sql, params)).rows;
export async function tx(job) {
  const client = await pool.connect();
  const q = async (sql, params) => (await client.query(sql, params)).rows;
  try {
    await q("begin");
    const result = await job(q);
    await q("commit");
    return result;
  } catch (e) {
    await q("rollback");
    throw e;
  } finally {
    client.release();
  }
}
export function check(value, message, status = 400, field) {
  if (!value)
    throw Object.assign(new Error(message), { statusCode: status, field });
}
export const token = () => randomBytes(32).toString("hex");
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export async function password(s, salt = token()) {
  return salt + ":" + (await promisify(scrypt)(s, salt, 64)).toString("hex");
}
export async function matches(s, h) {
  return timingSafeEqual(
    Buffer.from(await password(s, h.split(":")[0])),
    Buffer.from(h),
  );
}
const sample = [
  [
    "R01",
    "Кольцо «Аврора»",
    "Кольца",
    "Золото",
    "Фианит",
    5000,
    { 17: 2, 18: 0 },
    "Тонкая шинка из жёлтого золота и овальная вставка в четырёх крапанах.",
  ],
  [
    "S01",
    "Серьги «Капля»",
    "Серьги",
    "Серебро",
    "Без вставки",
    4200,
    { Единый: 6 },
    "Объёмные серьги с гладкой зеркальной поверхностью.",
  ],
  [
    "P01",
    "Подвеска «Луна»",
    "Подвески",
    "Золото",
    "Бриллиант",
    10400,
    { Единый: 4 },
    "Полумесяц с дорожкой из круглых бриллиантов. Цепочка показана для примера.",
  ],
  [
    "B01",
    "Браслет «Волна»",
    "Браслеты",
    "Золото",
    "Без вставки",
    29600,
    { 16: 2, 17: 3, 18: 1 },
    "Разомкнутый браслет с плавным изгибом и полированными краями.",
  ],
  [
    "R02",
    "Кольцо «Север»",
    "Кольца",
    "Серебро",
    "Фианит",
    8900,
    { 16: 3, 17: 2, 18: 0 },
    "Квадратный фианит на лаконичном ободке из серебра.",
  ],
  [
    "S02",
    "Серьги «Линия»",
    "Серьги",
    "Золото",
    "Жемчуг",
    12600,
    { Единый: 5 },
    "Небольшие золотые кольца с подвесками из белого жемчуга.",
  ],
  [
    "P02",
    "Подвеска «Роса»",
    "Подвески",
    "Серебро",
    "Жемчуг",
    3700,
    { Единый: 3 },
    "Одна жемчужина в серебряном креплении. Цепочка в комплект не входит.",
  ],
  [
    "R03",
    "Кольцо «Тайга»",
    "Кольца",
    "Золото",
    "Изумруд",
    32900,
    { 16: 1, 17: 2, 18: 1 },
    "Глубокий зелёный оттенок изумруда подчёркивает тонкая золотая оправа.",
  ],
  [
    "B02",
    "Браслет «Иней»",
    "Браслеты",
    "Серебро",
    "Фианит",
    9400,
    { 17: 5, 18: 1 },
    "Подвижные звенья с фианитами образуют непрерывную линию.",
  ],
];
export async function saveProduct(q, id, p, actor) {
  const [{ id: category }] = await q(
    "insert into categories(name) values($1) on conflict(name) do update set name=excluded.name returning id",
    [p.category],
  );
  const args = [
    p.code,
    p.name,
    category,
    p.metal,
    p.fineness,
    p.description,
    p.active,
  ];
  if (id) {
    check(
      (
        await q(
          "update products set code=$1,name=$2,category_id=$3,metal=$4,fineness=$5,description=$6,active=$7 where id=$8 returning id",
          [...args, id],
        )
      ).length,
      "Изделие не найдено",
      404,
    );
  } else
    id = (
      await q(
        "insert into products(code,name,category_id,metal,fineness,description,active) values($1,$2,$3,$4,$5,$6,$7) returning id",
        args,
      )
    )[0].id;
  await q(
    "insert into product_images values($1,$2) on conflict(product_id) do update set tile=excluded.tile",
    [id, p.tile],
  );
  await q("delete from product_gemstones where product_id=$1", [id]);
  if (p.gem !== "Без вставки") {
    const [g] = await q(
      "insert into gemstones(name) values($1) on conflict(name) do update set name=excluded.name returning id",
      [p.gem],
    );
    await q("insert into product_gemstones values($1,$2)", [id, g.id]);
  }
  const existing = await q(
    "select s.variant_id from stock s join variants v on v.id=s.variant_id where v.product_id=$1 order by s.variant_id for update of s",
    [id],
  );
  check(
    existing.every((e) => p.variants.some((v) => v.id === e.variant_id)),
    "Список вариантов изменился. Обновите страницу.",
    409,
  );
  for (const [index, v] of p.variants.entries()) {
    let vid = v.id;
    if (vid) {
      const [row] = await q(
        "select * from inventory where id=$1 and product_id=$2",
        [vid, id],
      );
      check(
        row && v.on_hand >= row.reserved,
        "Остаток не может быть меньше резерва",
        409,
        `variants.${index}.on_hand`,
      );
      await q(
        "update variants set size=$1,price=$2,active=$3,sku=$5 where id=$4",
        [v.size, v.price, v.active, vid, p.code + "-" + v.size],
      );
    } else
      vid = (
        await q(
          "insert into variants(product_id,sku,size,price,active) values($1,$2,$3,$4,$5) returning id",
          [id, p.code + "-" + v.size, v.size, v.price, v.active],
        )
      )[0].id;
    await q(
      "insert into stock values($1,$2) on conflict(variant_id) do update set on_hand=excluded.on_hand",
      [vid, v.on_hand],
    );
  }
  if (actor)
    await q("insert into audit_log(actor,action) values($1,$2)", [
      actor,
      "Каталог · " +
        p.code +
        " · " +
        p.name +
        " · " +
        p.variants
          .map(
            (v) =>
              v.size + " / " + v.price / 100 + " ₽ / " + v.on_hand + " шт.",
          )
          .join(", "),
    ]);
  return { id };
}
export async function migrate() {
  await tx(async (q) => {
    await q("select pg_advisory_xact_lock(672501)");
    const fresh = !(await q("select to_regclass('public.users') present"))[0]
      .present;
    if (fresh) await initialize(q);
    if (process.env.DEMO === "1") {
      for (const [email, name, role] of [
        ["teacher@example.test", "Преподаватель", "buyer"],
        ["teacher.admin@example.test", "Преподаватель", "admin"],
      ]) {
        if ((await q("select 1 from users where email=$1", [email])).length)
          continue;
        await q(
          "insert into users(email,name,password_hash,role) values($1,$2,$3,$4) on conflict(email) do nothing",
          [email, name, await password("Teacher-2026!"), role],
        );
      }
    }
    await q(
      "alter table orders add column if not exists courier_comment varchar(300) not null default ''",
    );
    await q(
      "alter table order_items add column if not exists engraving varchar(30) not null default ''",
    );
    await q(
      "alter table notifications add column if not exists queued_at timestamptz",
    );
    await q(
      "alter table notifications alter column queued_at set default clock_timestamp()",
    );
    // Migrate the original nine-photo schema just once. Never reseed edited stock.
    const legacy = await q(
      "select 1 from pg_constraint where conrelid='product_images'::regclass and conname='product_images_tile_check'",
    );
    if (legacy.length) {
      await q(
        "alter table product_images drop constraint product_images_tile_check, add constraint product_images_gallery_check check(tile between 0 and 26)",
      );
    }
    if (fresh || legacy.length) await addCollections(q);
    for (const migration of [
      "favorites.sql",
      "addresses.sql",
      "buyer-carts.sql",
    ])
      await q(await readFile(new URL(migration, import.meta.url), "utf8"));
  });
}
async function initialize(q) {
  await q(await readFile(new URL("schema.sql", import.meta.url), "utf8"));
  for (const [tile, product] of sample.entries())
    await insertModel(q, tile, product);
  if (process.env.DEMO === "1") {
    for (const [login, name] of [
      ["buyer1", "Анна"],
      ["buyer2", "Иван"],
      ["admin", "Администратор"],
    ]) {
      await q(
        "insert into users(email,name,password_hash,role) values($1,$2,$3,$4)",
        [
          login + "@example.test",
          name,
          await password("Test-Uvelirka-2026!"),
          login === "admin" ? "admin" : "buyer",
        ],
      );
    }
  }
}

async function insertModel(
  q,
  tile,
  [code, name, category, metal, gem, rub, sizes, description],
) {
  await saveProduct(q, null, {
    code,
    name,
    category,
    metal,
    gem,
    description,
    tile,
    fineness: metal === "Золото" ? "585" : "925",
    active: true,
    variants: Object.entries(sizes).map(([size, on_hand]) => ({
      size,
      on_hand,
      price: rub * 100,
      active: true,
    })),
  });
}

async function addCollections(q) {
  const categories = { R: "Кольца", S: "Серьги", P: "Подвески", B: "Браслеты" };
  const used = new Set(
    (await q("select code from products")).map((row) => row.code),
  );
  // Newest-first sorting will display the new sheets in reading order.
  for (let i = newProducts.length - 1; i >= 0; i--) {
    const [base, ...details] = newProducts[i];
    let code = base;
    for (let n = 1; used.has(code); n++) code = base + "-UV" + n;
    const tile = sample.length + i;
    await insertModel(q, tile, [
      code,
      photoNames[tile],
      categories[base[0]],
      ...details,
    ]);
    used.add(code);
  }
}
