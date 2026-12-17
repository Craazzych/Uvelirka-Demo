import { z } from "zod";
import { check, query, tx } from "./db.js";
import { admin } from "./catalog.js";
import { member, buyer } from "./account.js";
import {
  checkout,
  number,
  statusForm,
  addressForm,
  formatAddress,
} from "./validation.js";
const key = z.string().uuid();
const lockCart = (q, r) =>
  q("select id from carts where id=$1 for update", [r.cart]);
async function cart(q, r) {
  const items = await q(
    `select i.qty,v.id,v.product_id,v.size,v.price,v.available,p.name,p.metal,p.fineness,p.tile,p.active and v.active active
 from cart_items i join inventory v on v.id=i.variant_id join catalog p on p.id=v.product_id where cart_id=$1 order by i.variant_id`,
    [r.cart],
  );
  return { items, total: items.reduce((s, i) => s + i.price * i.qty, 0) };
}
async function event(q, id, actor, text) {
  await q(
    "insert into order_status_history(order_id,actor,event) values($1,$2,$3)",
    [id, actor, text],
  );
  await q(
    "insert into notifications(recipient,subject,body) select email,$2,$3 from users u join orders o on o.buyer_id=u.id where o.id=$1",
    [id, "Uvelirka · Заказ № " + id, "Заказ № " + id + " · " + text],
  );
}
async function create(q, r, p) {
  await lockCart(q, r);
  const [prior] = await q(
    "select id from orders where buyer_id=$1 and request_key=$2",
    [r.user.id, p.key],
  );
  if (prior) return prior;
  // Re-read inventory in a fresh statement after all competing reservations have committed.
  await q(
    "select s.variant_id from stock s join cart_items c using(variant_id) where c.cart_id=$1 order by s.variant_id for update of s",
    [r.cart],
  );
  const { items, total } = await cart(q, r);
  check(items.length > 0, "Корзина пуста", 409);
  check(
    items.length === p.items.length &&
      items.every(
        (i, k) =>
          i.id === p.items[k].id &&
          i.price === p.items[k].price &&
          i.qty === p.items[k].qty,
      ),
    "Состав или цены изменились. Проверьте корзину.",
    409,
  );
  for (const i of items)
    check(
      i.active && i.available >= i.qty,
      i.name + " — недостаточно товара. Проверьте корзину.",
      409,
    );
  const fee = p.delivery ? 40000 : 0;
  const [order] = await q(
    `insert into orders(buyer_id,request_key,name,phone,address,delivery,total,method,payment,expires_at,courier_comment)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,case when $8='online' then now()+interval '15 minutes' end,$10) returning id`,
    [
      r.user.id,
      p.key,
      p.name,
      p.phone,
      p.delivery ? p.address : "Самовывоз",
      fee,
      total + fee,
      p.method,
      p.method === "online" ? "Не оплачено" : "При получении",
      p.delivery ? p.courier_comment : "",
    ],
  );
  for (const [index, i] of items.entries()) {
    await q(
      "with item as (insert into order_items(order_id,variant_id,name,size,tile,qty,price,engraving) values($1,$2,$3,$4,$5,$6,$7,$8) returning id) insert into reservations(order_item_id) select id from item",
      [
        order.id,
        i.id,
        i.name,
        i.size,
        i.tile,
        i.qty,
        i.price,
        p.items[index].engraving || "",
      ],
    );
  }
  await event(q, order.id, r.user.id, "Заказ создан · Новый");
  await q("delete from cart_items where cart_id=$1", [r.cart]);
  return order;
}
function cancellable(o) {
  return (
    ["Новый", "Подтверждён"].includes(o.status) &&
    (!o.expires_at || o.expires_at > Date.now())
  );
}
function transitions(o) {
  if (["Отменён", "Завершён"].includes(o.status)) return [];
  if (o.method === "online" && o.payment !== "Оплачено") return ["Отменён"];
  const route = [
    "Новый",
    "Подтверждён",
    o.delivery ? "Передан в доставку" : "Готов к выдаче",
    "Завершён",
  ];
  return [route[route.indexOf(o.status) + 1], "Отменён"];
}
async function change(q, o, status, actor) {
  if (o.status === status) return { ok: true };
  check(
    transitions(o).includes(status),
    "Этот статус недоступен. Обновите страницу.",
    409,
    "status",
  );
  if (["Отменён", "Завершён"].includes(status)) {
    await q(
      "select s.variant_id from stock s join order_items i using(variant_id) where i.order_id=$1 order by s.variant_id for update of s",
      [o.id],
    );
    const released = await q(
      "update reservations r set active=false from order_items i where i.id=r.order_item_id and i.order_id=$1 and r.active returning i.variant_id,i.qty",
      [o.id],
    );
    if (status === "Завершён")
      for (const i of released)
        await q("update stock set on_hand=on_hand-$2 where variant_id=$1", [
          i.variant_id,
          i.qty,
        ]);
  }
  if (!actor && status === "Отменён") {
    await q(
      `insert into cart_items(cart_id,variant_id,qty)
      select c.id,i.variant_id,i.qty from order_items i join carts c on c.buyer_id=$2
      where i.order_id=$1
      on conflict(cart_id,variant_id) do update set qty=cart_items.qty+excluded.qty`,
      [o.id, o.buyer_id],
    );
  }
  await q(
    "update orders set payment_expired=$3,status=$2,expires_at=null,payment=case when method='receipt' and $2='Завершён' then 'Оплачено при получении' else payment end where id=$1",
    [o.id, status, actor == null],
  );
  await event(
    q,
    o.id,
    actor,
    status + (actor ? "" : " · срок оплаты истёк, товары возвращены в корзину"),
  );
  if (actor)
    await q("insert into audit_log(actor,action) values($1,$2)", [
      actor,
      "Заказ № " + o.id + " · " + status,
    ]);
  return { ok: true };
}
export async function expire(buyerId = null) {
  return tx(async (q) => {
    const list = await q(
      `select * from orders where expires_at<=now() and method='online' and status='Новый'
        and payment<>'Оплачено' and ($1::int is null or buyer_id=$1)
        order by buyer_id,id limit 10 for update skip locked`,
      [buyerId],
    );
    for (const o of list) {
      await q("select id from carts where buyer_id=$1 for update", [
        o.buyer_id,
      ]);
      await change(q, o, "Отменён", null);
    }
  });
}
async function order(q, r, lock = false) {
  member(r);
  const id = z.coerce.number().int().positive().parse(r.params.id);
  const [o] = await q(
    "select *,total::float8 total from orders where id=$1 and (buyer_id=$2 or $3)" +
      (lock ? " for update" : ""),
    [id, r.user.id, r.user.role === "admin"],
  );
  check(o, "Заказ недоступен", 404);
  return o;
}
export function orders(app) {
  app.get("/api/cart", async (r) => {
    check(r.user?.role !== "admin", "Корзина доступна покупателям", 403);
    if (r.user) await expire(r.user.id);
    return cart(query, r);
  });
  app.post("/api/cart", async (r) => {
    check(r.user?.role !== "admin", "Корзина доступна покупателям", 403);
    const { id, qty, add, extras } = z
      .object({
        id: number,
        qty: z.number().int().min(0).max(999),
        add: z.boolean().optional(),
        extras: z.array(number).max(3).default([]),
      })
      .parse(r.body);
    return tx(async (q) => {
      await lockCart(q, r);
      const ids = [id, ...extras];
      check(
        !extras.length ||
          (add && qty === 1 && new Set(ids).size === ids.length),
        "Проверьте состав комплекта",
      );
      for (const variant of ids) {
        const id = variant;
        if (qty === 0)
          await q("delete from cart_items where cart_id=$1 and variant_id=$2", [
            r.cart,
            id,
          ]);
        else {
          const [v] = await q(
            "select v.available,i.qty from inventory v join products p on p.id=v.product_id left join cart_items i on i.variant_id=v.id and i.cart_id=$2 where v.id=$1 and v.active and p.active",
            [id, r.cart],
          );
          const n = qty + (add ? v?.qty || 0 : 0);
          check(
            v && n <= v.available && n <= 999,
            "Доступно " + Math.min(v?.available || 0, 999) + " шт.",
            409,
          );
          await q(
            "insert into cart_items values($1,$2,$3) on conflict(cart_id,variant_id) do update set qty=excluded.qty",
            [r.cart, id, n],
          );
        }
      }
      return cart(q, r);
    });
  });
  app.post("/api/orders", async (r) => {
    buyer(r);
    const p = checkout.parse(r.body);
    if (p.delivery && typeof p.address !== "string")
      p.address = formatAddress(addressForm.parse(p.address));
    return tx((q) => create(q, r, p));
  });
  app.get("/api/orders", async (r) => {
    member(r);
    const rows = await query(
      "select id,name,status,created_at,payment,expires_at,total::float8 total from orders where buyer_id=$1 or $2 order by id desc",
      [r.user.id, r.user.role === "admin"],
    );
    return rows.map((o) => ({ ...o, serverTime: Date.now() }));
  });
  app.get("/api/orders/:id", async (r) => {
    let o = await order(query, r);
    if (o.expires_at && o.expires_at <= Date.now()) {
      await expire(o.buyer_id);
      o = await order(query, r);
    }
    const items = await query(
      "select * from order_items where order_id=$1 order by id",
      [o.id],
    );
    const history = await query(
      "select * from order_status_history where order_id=$1 order by id",
      [o.id],
    );
    return {
      ...o,
      serverTime: Date.now(),
      items,
      history,
      canCancel: cancellable(o),
      next: transitions(o),
    };
  });
  app.post("/api/orders/:id/pay", async (r) => {
    buyer(r);
    const p = z.object({ key, success: z.boolean() }).parse(r.body);
    return tx(async (q) => {
      const o = await order(q, r, true);
      check(o.method === "online", "Выбрана оплата при получении");
      if (o.payment === "Оплачено") return { result: o.payment };
      check(
        o.status === "Новый" && o.expires_at > Date.now(),
        "Срок оплаты истёк или заказ отменён",
        409,
      );
      const [prev] = await q(
        "select result from payments where order_id=$1 and request_key=$2",
        [o.id, p.key],
      );
      if (prev) return prev;
      const result = p.success ? "Оплачено" : "Отказ";
      await q(
        "insert into payments(order_id,request_key,result) values($1,$2,$3)",
        [o.id, p.key, result],
      );
      await q(
        "update orders set payment=$2,expires_at=case when $3 then null else expires_at end where id=$1",
        [o.id, result, p.success],
      );
      await event(
        q,
        o.id,
        r.user.id,
        p.success ? "Оплата подтверждена" : "Платёж отклонён",
      );
      return { result };
    });
  });
  app.post("/api/orders/:id/cancel", async (r) => {
    buyer(r);
    return tx(async (q) => {
      const o = await order(q, r, true);
      if (o.status === "Отменён") return { ok: true };
      check(cancellable(o), "Статус изменился. Обновите заказ.", 409);
      return change(q, o, "Отменён", r.user.id);
    });
  });
  app.post("/api/orders/:id/status", async (r) => {
    admin(r);
    return tx(async (q) =>
      change(
        q,
        await order(q, r, true),
        statusForm.parse(r.body).status,
        r.user.id,
      ),
    );
  });
}
