import Fastify from "fastify";
import cookie from "@fastify/cookie";
import assets from "@fastify/static";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fieldErrors } from "./validation.js";
import { ZodError } from "zod";
import { availability } from "./monitor.js";
import { migrate, query } from "./db.js";
import { directory } from "./directory.js";
import { accounts } from "./account.js";
import { catalog, admin } from "./catalog.js";
import { orders } from "./orders.js";
export async function build() {
  await migrate();
  const app = Fastify({ bodyLimit: 65536 });
  app.register(cookie);
  app.setErrorHandler((e, req, reply) => {
    if (e instanceof ZodError) {
      const fields = fieldErrors(e);
      return reply.code(400).send({
        fields,
        message:
          Object.values(fields)[0] || "Некорректный запрос. Обновите страницу.",
      });
    }
    if (e.code === "23505" && e.constraint === "products_code_key")
      return reply.code(409).send({
        message: "Этот код уже занят",
        fields: { code: "Этот код уже занят" },
      });
    if (e.field)
      return reply
        .code(e.statusCode)
        .send({ message: e.message, fields: { [e.field]: e.message } });
    if (e.code === "23505")
      return reply
        .code(409)
        .send({ message: "Такой код или размер уже существует" });
    if (!e.statusCode || e.statusCode >= 500) console.error(e);
    reply.code(e.statusCode || 500).send({
      message:
        e.statusCode && e.statusCode < 500
          ? e.message
          : "Ошибка сервера. Повторите попытку.",
    });
  });
  app.addHook("onRequest", async (req, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    );
  });
  accounts(app);
  app.get("/health", async () => {
    await query("select 1 from products limit 1");
    return { ok: true };
  });
  app.get("/api/admin/availability", async (r) => {
    admin(r);
    return availability();
  });
  app.get("/api/admin/summary", async (r) => {
    admin(r);
    const days = await query(`
      with dates as (
        select (now() at time zone 'Europe/Moscow')::date - n as day
        from generate_series(0,29) as n
      )
      select to_char(day,'DD.MM') as label, count(o.id)::int as orders,
        count(*) filter(where status='Отменён')::int as cancelled,
        count(*) filter(where status='Завершён')::int as completed,
        coalesce(sum(total) filter(where status <> 'Отменён' and
          payment in ('Оплачено','Оплачено при получении')),0)::float8 as sales
      from dates left join orders o
        on o.created_at >= (day::timestamp at time zone 'Europe/Moscow')
        and o.created_at < ((day+1)::timestamp at time zone 'Europe/Moscow')
      group by day order by day`);
    const stock = await query(`
      select i.product_id, p.name, i.sku, i.size, i.available, i.reserved
      from inventory i join products p on p.id=i.product_id
      where p.active and i.active order by i.available,p.name,i.size`);
    return { days, stock };
  });
  await directory(app);
  catalog(app);
  orders(app);
  app.register(assets, {
    root: fileURLToPath(new URL("../public/", import.meta.url)),
  });
  return app;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const app = await build();
  console.log(
    "Uvelirka · " +
      (await app.listen({
        host: process.env.HOST || "127.0.0.1",
        port: Number(process.env.PORT || 4173),
      })),
  );
}
