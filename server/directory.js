import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, stat, unlink } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { member } from "./account.js";

const filename = "kladr-20261002.sqlite";
const source = new URL(filename + ".gz", import.meta.url);
const destination = new URL("../.data/" + filename, import.meta.url);
const limit = 12;
const clean = (value) =>
  value.trim().toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ");
const alphabet = new Intl.Collator("ru", {
  numeric: true,
  sensitivity: "base",
});
const kinds = {
  ул: "улица",
  пер: "переулок",
  "пр-кт": "проспект",
  пл: "площадь",
  ш: "шоссе",
  "б-р": "бульвар",
  наб: "набережная",
  мкр: "микрорайон",
  тер: "территория",
};
const typeLabel = (kind) =>
  ["ул", "пер", "пл", "ш", "наб", "мкр", "тер"].includes(kind)
    ? kind + "."
    : kind;
const request = z
  .object({
    field: z.enum(["city", "street", "house"]),
    query: z.string().max(120),
    city: z.string().max(100).default(""),
    street: z.string().max(120).default(""),
  })
  .strict();

// Install the packaged, read-only snapshot atomically on first launch.
async function openDirectory() {
  const { DatabaseSync } = await import("node:sqlite");
  await mkdir(new URL("../.data/", import.meta.url), { recursive: true });
  if (!(await stat(destination).catch(() => null))) {
    const temp = new URL(filename + "." + process.pid + ".tmp", destination);
    try {
      await pipeline(
        createReadStream(source),
        createGunzip(),
        createWriteStream(temp),
      );
      await rename(temp, destination);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }
  return new DatabaseSync(fileURLToPath(destination), { readOnly: true });
}

function searcher(db) {
  const prefix = db.prepare(`select id,name,kind,area,rank,search from place
    where search>=? and search<? order by rank, length(search), search, area limit ?`);
  const exact = db.prepare(
    "select id,name,kind,area,rank from place where search=? order by rank",
  );
  const streets = db.prepare(
    "select id,name,kind from street where id between ? and ?",
  );
  const houses = db.prepare("select numbers from buildings where id=?");

  function cityValue(row, matches) {
    const sameName = matches.filter((v) => v.rank <= 1);
    if (row.rank <= 1 && sameName.length === 1) return row.name;
    return [row.name, row.rank > 1 ? row.kind : "", row.area]
      .filter(Boolean)
      .join(", ");
  }
  function citySuggestions(q) {
    if (!q) return [];
    return prefix
      .all(q, q + "\u{10ffff}", limit)
      .map((row) => ({
        value: cityValue(row, exact.all(row.search)),
        label: row.name,
        detail: [row.kind === "г" ? "город" : row.kind, row.area]
          .filter(Boolean)
          .join(" · "),
      }))
      .filter((item) => item.value.length <= 100);
  }
  function resolveCity(text) {
    const rows = exact.all(text.split(",")[0].trim());
    return (
      rows.find((row) => clean(cityValue(row, rows)) === text) ??
      (rows.length === 1 && clean(rows[0].name) === text ? rows[0] : undefined)
    );
  }

  // Street ids begin with the 11 digits of the locality, followed by 4 street digits.
  const cache = new Map();
  function streetList(city) {
    if (!cache.has(city.id)) {
      const start = city.id * 10000;
      const list = streets
        .all(start + 1, start + 9999)
        .map(({ id, name, kind }) => ({
          id,
          name,
          kind,
          key: clean(name),
          value: typeLabel(kind) + " " + name,
        }));
      if (cache.size >= 6) cache.delete(cache.keys().next().value);
      cache.set(city.id, list);
    }
    return cache.get(city.id);
  }
  function matchStreet(row, q, exactMatch) {
    const test = (key) => (exactMatch ? key === q : key.startsWith(q));
    return (
      test(row.key) ||
      (/[. ]/.test(q) &&
        (test(clean(row.value)) ||
          test(clean(row.kind + " " + row.name)) ||
          test(clean((kinds[row.kind] || row.kind) + " " + row.name))))
    );
  }
  function resolveStreet(list, text) {
    const matches = list.filter((row) => matchStreet(row, text, true));
    if (matches.length === 1) return matches[0];
    return matches.find((row) => row.kind === "ул" && row.key === text);
  }
  return ({ field, query, city, street }) => {
    const q = clean(query);
    if (field === "city")
      return citySuggestions(q.replace(/^(?:г\.|г\s|город\s)\s*/, ""));
    const place = resolveCity(
      clean(city).replace(/^(?:г\.|г\s|город\s)\s*/, ""),
    );
    if (!place) return [];
    const list = streetList(place);
    if (field === "street") {
      return list
        .filter((row) => matchStreet(row, q, false))
        .sort(
          (a, b) =>
            Number(b.key === q) - Number(a.key === q) ||
            Number(b.kind === "ул") - Number(a.kind === "ул") ||
            alphabet.compare(a.name, b.name),
        )
        .slice(0, limit)
        .map((row) => ({
          value: row.value,
          label: row.name,
          detail: kinds[row.kind] || row.kind,
        }));
    }
    const selected = resolveStreet(list, clean(street));
    if (!selected) return [];
    const buildings = houses.get(selected.id)?.numbers;
    if (!buildings) return [];
    const number = q.replace(/^(?:д\.|дом\s)\s*/, "").replace(/\s/g, "");
    return buildings
      .split(",")
      .filter(
        (value) =>
          value.length <= 40 &&
          clean(value).replace(/\s/g, "").startsWith(number),
      )
      .sort((a, b) => alphabet.compare(a, b))
      .slice(0, limit)
      .map((value) => ({ value, label: value, detail: selected.value }));
  };
}

export async function directory(app) {
  let db, search;
  try {
    db = await openDirectory();
    search = searcher(db);
    app.addHook("onClose", async () => db.close());
  } catch (error) {
    db?.close();
    console.warn(
      "Адресный справочник недоступен. Сохранён ручной ввод.",
      error.message,
    );
  }
  app.post("/api/address-suggestions", async (r, reply) => {
    member(r);
    if (!search)
      return reply
        .code(503)
        .send({ message: "Справочник временно недоступен" });
    return search(request.parse(r.body));
  });
}
