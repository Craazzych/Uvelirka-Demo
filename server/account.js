import { z } from "zod";
import { check, query, tx, token, hash, password, matches } from "./db.js";
import { listAddresses, changeAddress } from "./addresses.js";
import { label, auth, profile } from "./validation.js";
export function member(r) {
  check(r.user, "Войдите в аккаунт", 401);
}
export function buyer(r) {
  member(r);
  check(r.user.role === "buyer", "Нужен аккаунт покупателя", 403);
}
function cookie(reply, value) {
  reply.setCookie("uv", value, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.HTTPS === "1",
    maxAge: 1209600,
  });
}
export function accounts(app) {
  app.addHook("preHandler", async (r, reply) => {
    if (!r.url.startsWith("/api/")) return;
    reply.header("Cache-Control", "no-store");
    if (r.method !== "GET") {
      check(r.headers["x-uvelirka"] === "1", "Обновите страницу", 403);
    }
    r.sid = hash(r.cookies.uv || "");
    const [s] = await query(
      "select s.user_id,coalesce(b.id,c.id) cart,u.email,u.name,u.phone,u.role from sessions s join carts c on c.session_hash=s.token_hash left join users u on u.id=s.user_id left join carts b on b.buyer_id=s.user_id where token_hash=$1 and expires_at>now()",
      [r.sid],
    );
    if (s) {
      r.cart = s.cart;
      if (s.user_id)
        r.user = {
          id: s.user_id,
          name: s.name,
          email: s.email,
          phone: s.phone,
          role: s.role,
        };
    } else {
      const t = token();
      r.sid = hash(t);
      const [row] = await query(
        "with s as (insert into sessions(token_hash) values($1) returning token_hash) insert into carts(session_hash) select token_hash from s returning id",
        [r.sid],
      );
      r.cart = row.id;
      cookie(reply, t);
    }
  });
  app.get("/api/me", async (r) => {
    const addressBook = r.user ? await listAddresses(r.user.id) : [];
    const [cart] = await query(
      "select coalesce(sum(qty),0)::int count from cart_items where cart_id=$1",
      [r.cart],
    );
    const saved =
      r.user?.role === "buyer"
        ? await query(
            `select f.product_id from favorites f join products p on p.id=f.product_id
           where f.user_id=$1 and p.active
           and exists (select 1 from variants v where v.product_id=p.id and v.active)
           order by f.product_id`,
            [r.user.id],
          )
        : [];
    return {
      user: r.user || null,
      likes: saved.map((row) => row.product_id),
      addresses: addressBook.map((a) => a.address),
      addressBook,
      count: cart.count,
      nextExpiry:
        r.user?.role === "buyer"
          ? (
              await query(
                "select min(expires_at) deadline from orders where buyer_id=$1 and expires_at is not null",
                [r.user.id],
              )
            )[0].deadline
          : null,
      serverTime: Date.now(),
    };
  });
  app.post("/api/favorites", async (r) => {
    buyer(r);
    const { id, liked } = z
      .object({
        id: z.number().int().positive().max(2147483647),
        liked: z.boolean(),
      })
      .strict()
      .parse(r.body);
    if (liked) {
      const [product] = await query(
        "select id from products where id=$1 and active and exists (select 1 from variants where product_id=$1 and active)",
        [id],
      );
      check(product, "Изделие недоступно", 404);
      await query(
        "insert into favorites(user_id, product_id) values ($1,$2) on conflict do nothing",
        [r.user.id, id],
      );
    } else {
      await query("delete from favorites where user_id=$1 and product_id=$2", [
        r.user.id,
        id,
      ]);
    }
    return { liked };
  });
  for (const mode of ["login", "register"]) {
    app.post("/api/" + mode, async (r, reply) => {
      check(!r.user, "Сначала выйдите из аккаунта");
      const {
        email: login,
        password: pwd,
        name,
        phone,
      } = auth[mode].parse(r.body);
      const [n] = await query(
        "select count(*) n from failed_login_attempts where email=$1 and occurred_at>now()-interval '10 minutes'",
        [login],
      );
      check(n.n < 8, "Слишком много попыток. Попробуйте через 10 минут.", 429);
      let id;
      if (mode === "login") {
        const [u] = await query("select * from users where email=$1", [login]);
        if (!u || !(await matches(pwd, u.password_hash))) {
          await query("insert into failed_login_attempts(email) values($1)", [
            login,
          ]);
          check(
            false,
            "Почта или пароль не совпадают. Проверьте оба поля.",
            401,
            "password",
          );
        }
        id = u.id;
      } else {
        const [u] = await query(
          "insert into users(email,name,phone,password_hash) values($1,$2,$3,$4) on conflict do nothing returning id",
          [login, name, phone, await password(pwd)],
        );
        check(u, "Эта почта уже зарегистрирована", 409, "email");
        id = u.id;
      }
      const t = token();
      await tx(async (q) => {
        await q("delete from failed_login_attempts where email=$1", [login]);
        check(
          (
            await q(
              "update sessions set token_hash=$1,user_id=$2,expires_at=now()+interval '14 days' where token_hash=$3 returning user_id",
              [hash(t), id, r.sid],
            )
          ).length,
          "Сеанс истёк",
          409,
        );
        if (mode === "register")
          await q(
            "insert into notifications(recipient,subject,body) values($1,$2,$3)",
            [
              login,
              "Регистрация в Uvelirka",
              "Ваш аккаунт создан. Теперь вы можете сохранять украшения в избранное и отслеживать заказы.",
            ],
          );
        const [owner] = await q(
          "insert into carts(buyer_id) select id from users where id=$1 and role='buyer' on conflict(buyer_id) do update set buyer_id=excluded.buyer_id returning id",
          [id],
        );
        if (owner && !r.user) {
          await q("select id from carts where id=$1 for update", [r.cart]);
          await q(
            `with guest as (delete from cart_items where cart_id=$1 returning variant_id,qty)
            insert into cart_items(cart_id,variant_id,qty) select $2,variant_id,qty from guest
            on conflict(cart_id,variant_id) do update set qty=cart_items.qty+excluded.qty`,
            [r.cart, owner.id],
          );
        }
      });
      cookie(reply, t);
      return { ok: true };
    });
  }
  app.post("/api/logout", async (r, reply) => {
    await query("delete from sessions where token_hash=$1", [r.sid]);
    reply.clearCookie("uv", { path: "/" });
    return { ok: true };
  });
  app.post("/api/profile", async (r) => {
    member(r);
    const p = profile.parse(r.body);
    return tx(async (q) => {
      await q("update users set name=$2,phone=$3 where id=$1", [
        r.user.id,
        p.name,
        p.phone,
      ]);
      if (!p.addresses) return { ok: true };
      await q("delete from addresses where user_id=$1", [r.user.id]);
      for (const [i, address] of p.addresses.entries())
        await q(
          "insert into addresses(user_id,address,is_primary) values($1,$2,$3)",
          [r.user.id, address, i === 0],
        );
      return { ok: true };
    });
  });
  app.post("/api/addresses", async (r) => {
    member(r);
    return changeAddress(r.user.id, r.body);
  });
  app.post("/api/forgot", async (r) => {
    const { email: login } = auth.forgot.parse(r.body);
    const [u] = await query("select id from users where email=$1", [login]);
    if (u)
      await tx(async (q) => {
        const raw = token();
        await q(
          "insert into password_reset_tokens(token_hash,user_id) values($1,$2)",
          [hash(raw), u.id],
        );
        const url =
          (process.env.BASE_URL || "http://127.0.0.1:4173") + "/#/reset/" + raw;
        await q(
          "insert into notifications(recipient,subject,body) values($1,$2,$3)",
          [
            login,
            "Восстановление пароля Uvelirka",
            "Ссылка действует 30 минут. " + url,
          ],
        );
      });
    return { ok: true };
  });
  app.post("/api/reset", async (r) => {
    const pwd = await password(auth.reset.parse(r.body).password);
    return tx(async (q) => {
      const [x] = await q(
        "delete from password_reset_tokens where token_hash=$1 and expires_at>now() returning user_id",
        [hash(label.parse(r.body.token))],
      );
      check(x, "Ссылка недействительна или уже использована", 410);
      await q("update users set password_hash=$2 where id=$1", [
        x.user_id,
        pwd,
      ]);
      await q("delete from password_reset_tokens where user_id=$1", [
        x.user_id,
      ]);
      await q("delete from sessions where user_id=$1", [x.user_id]);
      return { ok: true };
    });
  });
}
