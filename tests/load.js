import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { localDB } from "../server/local.js";
const dir = mkdtempSync(join(tmpdir(), "uv-load-"));
const stop = localDB(dir);
const { build } = await import("../server/main.js");
const { query, pool } = await import("../server/db.js");
const app = await build();
try {
  const url = await app.listen({ host: "127.0.0.1", port: 0 });
  await query(`insert into products(code,name,category_id,metal,fineness,description)
 select 'LOAD-'||n,'Кольцо '||n,1,'Золото','585','' from generate_series(1,10000-(select count(*)::int from products)) n`);
  await query(
    "insert into product_images select id,0 from products where code like 'LOAD-%'",
  );
  await query(
    "insert into variants(product_id,sku,size,price) select id,code,'17',500000 from products where code like 'LOAD-%'",
  );
  await query(
    "insert into stock select id,10 from variants where sku like 'LOAD-%'",
  );
  await query("analyze products");
  await query("analyze variants");
  const cookies = await Promise.all(
    Array.from({ length: 100 }, async () => {
      const r = await fetch(url + "/api/me");
      await r.json();
      return r.headers.get("set-cookie").split(";")[0];
    }),
  );
  const times = [];
  for (let i = 0; i < 3; i++) {
    const batch = await Promise.all(
      cookies.map(async (cookie, j) => {
        const start = performance.now();
        const r = await fetch(url + "/api/catalog?page=" + (j + 1), {
          headers: { cookie },
        });
        const d = await r.json();
        if (!r.ok || d.total !== 10000 || d.items.length !== 9) return Infinity;
        return performance.now() - start;
      }),
    );
    times.push(...batch);
  }
  times.sort((a, b) => a - b);
  const pass = times.filter((t) => t <= 2000).length;
  console.log({
    requests: times.length,
    within2s: pass,
    errors: times.filter((t) => !Number.isFinite(t)).length,
    p95ms: Math.round(times[284]),
  });
  if (pass < 285) process.exitCode = 1;
} finally {
  await app.close();
  await pool.end();
  stop();
  rmSync(dir, { recursive: true });
}
