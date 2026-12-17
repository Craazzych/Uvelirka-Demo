import { z } from "zod";
import { query, tx, check, saveProduct } from "./db.js";
import { product } from "./validation.js";
export function admin(r) {
  check(r.user?.role === "admin", "Доступ только для администратора", 403);
}
export function catalog(app) {
  app.get("/api/catalog", async (r) => {
    const {
      q = "",
      category = "",
      metal = "",
      gem = "",
      fineness = "",
      size = "",
      low = "",
      high = "",
      sort = "",
      page = 1,
      ids = "",
      favorites = "",
    } = r.query;
    if (favorites) {
      check(r.user, "Войдите в аккаунт", 401);
      check(r.user.role === "buyer", "Нужен аккаунт покупателя", 403);
    }
    const range = z.coerce.number().min(0).max(20000000);
    const offset =
      (z.coerce.number().int().min(1).max(100000).parse(page) - 1) * 9;
    const args = [
      "%" + q.trim().toLowerCase() + "%",
      category,
      metal,
      gem,
      fineness,
      size,
      Math.round(range.parse(low) * 100),
      Math.round(range.parse(high || 20000000) * 100),
      ids
        ? z.array(z.coerce.number().int()).max(1000).parse(ids.split(","))
        : null,
    ];
    const order =
      sort === "asc"
        ? "price,id"
        : sort === "desc"
          ? "price desc,id"
          : "id desc";
    const items = await query(
      `with hits as (
 select distinct on (p.id) p.*,v.price,v.size,v.available
 from catalog p join inventory v on v.product_id=p.id
 where p.active and v.active and ($1='%%' or translate(lower(concat_ws(' ',p.code,p.name,p.category,p.metal,p.gem,v.sku)),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ','абвгдеёжзийклмнопрстуфхцчшщъыьэюя') like $1)
 and ($2='' or category=$2) and ($3='' or metal=$3) and ($4='' or gem=$4) and ($5='' or fineness=$5)
 and ($6='' or (size=$6 and available>0)) and price between $7 and $8 and ($9::int[] is null or p.id=any($9))
 and ($11::int is null or exists (select 1 from favorites f where f.user_id=$11 and f.product_id=p.id))
 order by p.id,(available>0) desc,price,v.id)
 select *, count(*) over()::int as total from hits order by ${order} limit 9 offset $10`,
      [...args, offset, favorites ? r.user.id : null],
    );
    const [filters] = await query(
      "select array_agg(distinct category) category,array_agg(distinct metal) metal,array_agg(distinct fineness) fineness,array_agg(distinct gem) gem,array_agg(distinct size) size from catalog join variants on product_id=catalog.id where catalog.active and variants.active",
    );
    return { items, total: items[0]?.total || 0, filters };
  });
  async function detail(r, editing) {
    if (editing) admin(r);
    const id = z.coerce.number().int().positive().parse(r.params.id);
    const [p] = await query(
      "select * from catalog where id=$1 and (active or $2)",
      [id, editing],
    );
    check(p, "Изделие не найдено", 404);
    const fields = editing ? "*" : "id,size,sku,price,available";
    p.variants = await query(
      "select " +
        fields +
        " from inventory where product_id=$1 and (active or $2) order by size",
      [id, editing],
    );
    if (!editing)
      p.matches = await query(
        `select distinct on (c.category) c.id,c.name,c.tile,c.category,v.id as variant,v.size,v.price,
     (select json_agg(json_build_object('id',x.id,'size',x.size,'price',x.price) order by x.size) from inventory x where x.product_id=c.id and x.active and x.available>0) options
     from catalog c join inventory v on v.product_id=c.id
     where c.active and v.active and v.available>0 and c.category<>$1 and c.metal=$2
     order by c.category,(c.gem=$3) desc,(c.fineness=$4) desc,v.price,c.id,v.id limit 3`,
        [p.category, p.metal, p.gem, p.fineness],
      );
    return p;
  }
  app.get("/api/products/:id", (r) => detail(r, false));
  app.get("/api/admin/products/:id", (r) => {
    admin(r);
    return r.params.id === "0" ? {} : detail(r, true);
  });
  app.get("/api/admin/products", async (r) => {
    admin(r);
    return query("select * from catalog order by id desc");
  });
  app.post("/api/admin/products/:id", async (r) => {
    admin(r);
    return tx((q) =>
      saveProduct(
        q,
        z.coerce.number().int().nonnegative().parse(r.params.id),
        product.parse(r.body),
        r.user.id,
      ),
    );
  });
  app.get("/api/admin/audit", async (r) => {
    admin(r);
    return query(
      "select a.*,u.email from audit_log a join users u on actor=u.id order by a.id desc limit 200",
    );
  });
}
