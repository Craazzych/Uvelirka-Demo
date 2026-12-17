import { z } from "zod";
import { check, query, tx } from "./db.js";
import { address, addressForm, formatAddress, number } from "./validation.js";

// Only split familiar comma-separated legacy entries. Keep the original string intact.
function legacyParts(text) {
  const parts = text.split(",").map((part) => part.trim());
  if (parts.length < 3 || parts.length > 4) return null;
  const [city, street, building, flat = ""] = parts;
  const house = building.replace(/^(?:д\.|дом\s)\s*/i, "");
  if (!/^\d/.test(house) || (flat && !/^(?:кв\.|квартира\s|\d)/i.test(flat)))
    return null;
  const apartment = flat.replace(/^(?:кв\.|квартира\s)\s*/i, "");
  const parsed = addressForm.safeParse({ city, street, house, apartment });
  return parsed.success ? parsed.data : null;
}
export async function listAddresses(uid) {
  const rows = await query(
    "select id,address,city,street,house,entrance,floor,intercom,apartment,is_primary from addresses where user_id=$1 order by is_primary desc,id",
    [uid],
  );
  return rows.map(
    ({
      id,
      address,
      city,
      street,
      house,
      entrance,
      floor,
      intercom,
      apartment,
      is_primary,
    }) => ({
      id,
      address,
      primary: is_primary,
      parts:
        city === null
          ? legacyParts(address)
          : { city, street, house, entrance, floor, intercom, apartment },
    }),
  );
}

const edit = addressForm
  .extend({ id: number.optional(), primary: z.boolean().optional() })
  .strict();
const legacy = z.object({ address, previous: address.optional() }).strict();
const remove = z.object({ remove: z.union([number, address]) }).strict();
const choose = z.object({ makePrimary: number }).strict();
const normalize = (value) => value.toLowerCase().replace(/\s+/g, " ");

export async function changeAddress(uid, body) {
  const p =
    body?.remove !== undefined
      ? remove.parse(body)
      : body?.makePrimary !== undefined
        ? choose.parse(body)
        : body?.address !== undefined
          ? legacy.parse(body)
          : edit.parse(body);
  return tx(async (q) => {
    // A user row lock keeps primary selection and the 15-address limit consistent across tabs.
    await q("select id from users where id=$1 for update", [uid]);
    const rows = await q(
      "select id,address,is_primary from addresses where user_id=$1 order by id",
      [uid],
    );
    const target = p.makePrimary ?? p.remove ?? p.id ?? p.previous;
    const row = rows.find((v) => v.id === target || v.address === target);
    if (target !== undefined)
      check(row, "Адрес уже изменён. Обновите страницу.", 409);
    async function setPrimary(id) {
      await q(
        "update addresses set is_primary=false where user_id=$1 and is_primary",
        [uid],
      );
      await q(
        "update addresses set is_primary=true where user_id=$1 and id=$2",
        [uid, id],
      );
    }
    if (p.makePrimary) {
      await setPrimary(row.id);
    } else if (p.remove) {
      await q("delete from addresses where id=$1 and user_id=$2", [
        row.id,
        uid,
      ]);
      if (row.is_primary && rows.length > 1)
        await setPrimary(rows.find((v) => v !== row).id);
    } else {
      const text = p.address ?? formatAddress(p);
      const field = p.address ? "address" : "street";
      check(
        !rows.some(
          (v) => v !== row && normalize(v.address) === normalize(text),
        ),
        "Этот адрес уже сохранён",
        409,
        field,
      );
      const values = [
        uid,
        text,
        p.city,
        p.street,
        p.house,
        p.apartment,
        p.entrance ?? "",
        p.floor ?? "",
        p.intercom ?? "",
      ];
      let id = row?.id;
      if (row) {
        await q(
          "update addresses set address=$2,city=$3,street=$4,house=$5,apartment=$6,entrance=$7,floor=$8,intercom=$9 where user_id=$1 and id=$10",
          [...values, id],
        );
      } else {
        check(
          rows.length < 15,
          "Уже сохранено 15 адресов. Удалите один из них в профиле.",
          409,
          field,
        );
        const [created] = await q(
          "insert into addresses(user_id,address,city,street,house,apartment,entrance,floor,intercom) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
          values,
        );
        id = created.id;
      }
      if (p.primary || !rows.length) await setPrimary(id);
    }
    return { ok: true };
  });
}
