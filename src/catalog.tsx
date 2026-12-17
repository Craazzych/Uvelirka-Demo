import { useState, useEffect } from "react";
import {
  Search,
  Heart,
  SlidersHorizontal,
  ShoppingBag,
  Check,
  ArrowUpRight,
  X,
} from "lucide-react";
import {
  useShop,
  api,
  useLoad,
  useAction,
  money,
  Photo,
  Title,
  Message,
  Loading,
  type Product,
} from "./shared";
import { CatalogDropdown } from "./CatalogDropdown";
import { Field } from "./forms";
type Result = {
  items: Product[];
  total: number;
  filters: Record<string, string[]>;
};
const sorts: [string, string][] = [
  ["", "По умолчанию"],
  ["asc", "Сначала дешевле"],
  ["desc", "Сначала дороже"],
];
const filters = {
  metal: "Металл",
  fineness: "Проба",
  gem: "Вставка",
  size: "Размер",
};
function Like({ id }: { id: number }) {
  const { likes, toggle, user } = useShop();
  const action = useAction();
  if (user?.role !== "buyer") return null;
  const liked = likes.includes(id);
  return (
    <>
      <button
        className="like"
        aria-label={liked ? "Убрать из избранного" : "В избранное"}
        aria-pressed={liked}
        disabled={action.busy}
        onClick={() => action.run(() => toggle(id))}
      >
        <Heart size={20} fill={liked ? "currentColor" : "none"} />
      </button>
      <Message error={action.error} />
    </>
  );
}
export function Catalog({ favorites = false }: { favorites?: boolean }) {
  const { likes } = useShop();
  const [state, change] = useState<Record<string, string>>(() =>
    favorites ? {} : JSON.parse(sessionStorage.getItem("filters") || "{}"),
  );
  const [open, show] = useState(false),
    [menu, setMenu] = useState("");
  const dropdown = (key: string) => ({
    open: menu === key,
    toggle: (visible: boolean) => setMenu(visible ? key : ""),
  });
  const [q, setQ] = useState(state.q || "");
  const update = (key: string, value: string) =>
    change((s) => ({ ...s, page: "1", [key]: value }));
  useEffect(() => {
    if (!favorites) sessionStorage.setItem("filters", JSON.stringify(state));
  }, [state, favorites]);
  useEffect(() => {
    if (q !== (state.q || "")) {
      const id = setTimeout(() => update("q", q), 220);
      return () => clearTimeout(id);
    }
  }, [q, state.q]);
  const params = new URLSearchParams(state);
  if (favorites) params.set("favorites", "1");
  const { data, error } = useLoad<Result>(
    "catalog?" + params,
    favorites ? likes.join(",") : "",
  );
  const reset = () => {
    setQ("");
    change({});
    setMenu("");
  };
  const active = Object.entries(state).some(
    ([k, v]) => v && !["page", "sort"].includes(k),
  );
  const page = Number(state.page || 1);
  const pages = Math.ceil((data?.total || 0) / 9);
  const goToPage = (target: number) => {
    update("page", String(target));
    window.scrollTo(0, 0);
  };
  const categories = [
    "Кольца",
    "Серьги",
    "Подвески",
    "Браслеты",
    ...(data?.filters.category || []),
  ];
  return (
    <>
      <div className="catalogTitle">
        <h1>{favorites ? "Избранное" : "Каталог украшений"}</h1>
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            update("q", q);
          }}
        >
          <Search size={20} />
          <input
            aria-label="Поиск"
            type="search"
            value={q}
            placeholder="Поиск по названию или артикулу"
            onChange={(e) => setQ(e.target.value)}
          />
        </form>
      </div>
      <div className="categories">
        {["", ...new Set(categories)].map((c) => (
          <button
            key={c}
            className={(state.category || "") === c ? "selected" : ""}
            aria-pressed={(state.category || "") === c}
            onClick={() => update("category", c)}
          >
            {c || "Все изделия"}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <button
          className="toggle"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          <SlidersHorizontal size={17} />
          Фильтры
        </button>
        <div className={"filters " + (open ? "open" : "")}>
          {Object.entries(filters).map(([k, label]) => (
            <CatalogDropdown
              key={k}
              {...dropdown(k)}
              label={label}
              caption={state[k] || label}
              active={!!state[k]}
              value={state[k] || ""}
              choices={[
                ["", "Все варианты"],
                ...(data?.filters[k] || []).map((v): [string, string] => [
                  v,
                  v,
                ]),
              ]}
              select={(v) => update(k, v)}
            />
          ))}
          <CatalogDropdown
            {...dropdown("price")}
            label="Цена"
            caption="Цена"
            active={!!(state.low || state.high)}
          >
            <PriceRange
              low={state.low || ""}
              high={state.high || ""}
              apply={(low, high) =>
                change((s) => ({ ...s, low, high, page: "1" }))
              }
              close={() => setMenu("")}
            />
          </CatalogDropdown>
        </div>
        {active && (
          <button type="button" className="reset" onClick={reset}>
            Сбросить фильтры <X size={15} aria-hidden="true" />
          </button>
        )}
        <CatalogDropdown
          {...dropdown("sort")}
          sorting
          active={!!state.sort}
          label="Сортировка"
          caption={
            sorts.find(([key]) => key === state.sort)?.[1] || sorts[0][1]
          }
          choices={sorts}
          value={state.sort || ""}
          select={(v) => update("sort", v)}
        />
      </div>
      <Message error={error} />
      <section className="products" aria-label="Украшения">
        {data?.items.map((p) => (
          <article key={p.id}>
            <a href={"#/product/" + p.id + "/" + encodeURIComponent(p.size)}>
              <Photo item={p} />
              <div className="cardbody">
                <h2>{p.name}</h2>
                <p>
                  {p.metal} {p.fineness} · {p.gem.toLowerCase()}
                </p>
                <strong>
                  {p.available ? money(p.price) : "Нет в наличии"}
                </strong>
                <ArrowUpRight className="arrow" size={21} />
              </div>
            </a>
            <Like id={p.id} />
          </article>
        ))}
      </section>
      {!data && !error && <p>Загрузка каталога…</p>}
      {data && !data.items.length && (
        <div className="empty">
          <h2>
            {favorites && !likes.length
              ? "В избранном пока пусто"
              : "Ничего не найдено"}
          </h2>
          {favorites && !likes.length ? (
            <a className="btn" href="#/catalog">
              Выбрать украшения
            </a>
          ) : (
            <button className="btn" onClick={reset}>
              Показать все изделия
            </button>
          )}
        </div>
      )}
      {pages > 1 && (
        <div
          className="actions paging"
          role="navigation"
          aria-label="Страницы каталога"
        >
          <button disabled={page === 1} onClick={() => goToPage(page - 1)}>
            Назад
          </button>
          {pages <= 5 ? (
            Array.from({ length: pages }, (_, i) => (
              <button
                type="button"
                key={i}
                onClick={() => goToPage(i + 1)}
                aria-label={"Страница " + (i + 1)}
                aria-current={page === i + 1 ? "page" : undefined}
                className={page === i + 1 ? "selected" : ""}
              >
                {i + 1}
              </button>
            ))
          ) : (
            <span>
              {page} / {pages}
            </span>
          )}
          <button disabled={page >= pages} onClick={() => goToPage(page + 1)}>
            Далее
          </button>
        </div>
      )}
    </>
  );
}
export function Details({ id, size }: { id: string; size: string }) {
  const { data: p, error } = useLoad<Product>("products/" + id);
  const { admin, refresh } = useShop(),
    action = useAction();
  const [preview, showPreview] = useState<number | null>(null);
  const [sizes, setSizes] = useState<Record<number, number>>({});
  const [sizeMenu, setSizeMenu] = useState<number | null>(null);
  const [kit, setKit] = useState<Record<number, number>>({});
  const [selected, choose] = useState<number>(),
    [added, mark] = useState(false);
  if (!p) return <Loading error={error} />;
  const v =
    p.variants.find((v) => v.id === selected) ||
    p.variants.find((v) => v.size === size && v.available) ||
    p.variants.find((v) => v.available) ||
    p.variants[0];
  const extras = (p.matches || []).flatMap((m) =>
    m.options.filter((x) => x.id === kit[m.id]),
  );
  const total = extras.reduce((sum, x) => sum + x.price, v?.price || 0);
  return (
    <>
      <a className="crumb" href="#/catalog">
        ← Вернуться в каталог
      </a>
      <section className="detail">
        <div className="picture">
          <Photo item={p} />
          <Like id={p.id} />
        </div>
        <div>
          <small>Артикул {p.code}</small>
          <h1>{p.name}</h1>
          <p>
            {p.metal} {p.fineness} · {p.gem.toLowerCase()}
          </p>
          <h2>{v && money(v.price)}</h2>
          <p>{p.description}</p>
          <hr />
          <b>Размер</b>
          <div className="actions">
            {p.variants.map((x) => (
              <button
                key={x.id}
                className={v.id === x.id ? "selected" : ""}
                disabled={!x.available}
                onClick={() => {
                  choose(x.id);
                  mark(false);
                }}
              >
                {x.size}
                {!x.available ? " · нет в наличии" : ""}
              </button>
            ))}
          </div>
          <p>
            {v?.available
              ? "В наличии · " + v.available + " шт."
              : "Нет в наличии"}
          </p>
          {!admin && p.category === "Кольца" && (
            <details className="personal">
              <summary>Таблица размеров колец</summary>
              <p>
                Измерьте внутренний диаметр подходящего кольца в миллиметрах.
                Это ваш размер. Если измеряете обхват пальца, используйте вторую
                колонку.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Размер · Ø, мм</th>
                    <th>Обхват, мм</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 17 }, (_, i) => 14 + i / 2).map((d) => (
                    <tr
                      key={d}
                      className={Number(v?.size) === d ? "current-size" : ""}
                    >
                      <td>{d.toLocaleString("ru-RU")}</td>
                      <td>{(d * Math.PI).toFixed(1).replace(".", ",")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          {!admin && !!p.matches?.length && (
            <details className="personal">
              <summary>
                Собрать комплект{extras.length ? " · " + money(total) : ""}
              </summary>
              <small>
                Подобрали изделия из того же металла. Отметьте, что добавить к
                выбранному украшению. Удерживайте фото, чтобы увеличить.
              </small>
              {p.matches.map((m) => {
                const option =
                  m.options.find((x) => x.id === sizes[m.id]) || m.options[0];
                const update = (id: number) => {
                  setKit({ ...kit, [m.id]: id });
                  mark(false);
                };
                return (
                  <div key={m.id} className="match">
                    <button
                      type="button"
                      className="kit-photo"
                      aria-label={
                        "Удерживайте, чтобы увеличить фото · " + m.name
                      }
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !e.isPrimary) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        showPreview(m.id);
                      }}
                      onLostPointerCapture={() => showPreview(null)}
                      onContextMenu={(e) => e.preventDefault()}
                      onKeyDown={(e) => {
                        if (e.key === " " || e.key === "Enter") {
                          e.preventDefault();
                          showPreview(m.id);
                        }
                      }}
                      onKeyUp={() => showPreview(null)}
                      onBlur={() => showPreview(null)}
                    >
                      <Photo item={m} />
                      {preview === m.id && (
                        <span className="kit-preview" aria-hidden="true">
                          <Photo item={m} />
                        </span>
                      )}
                    </button>
                    <div>
                      <div className="kit-title">
                        <span className="kit-check">
                          <input
                            type="checkbox"
                            aria-label={"Добавить в комплект · " + m.name}
                            checked={!!kit[m.id]}
                            onChange={(e) =>
                              update(e.target.checked ? option.id : 0)
                            }
                          />
                          <Check aria-hidden size={15} strokeWidth={3} />
                        </span>
                        <a
                          href={
                            "#/product/" +
                            m.id +
                            "/" +
                            encodeURIComponent(option.size)
                          }
                        >
                          {m.name}
                        </a>
                      </div>
                      {m.options.length > 1 ? (
                        <CatalogDropdown
                          label={"Размер · " + m.name}
                          caption={"Размер " + option.size}
                          value={String(option.id)}
                          active={!!kit[m.id]}
                          choices={m.options.map((x) => [
                            String(x.id),
                            "Размер " + x.size,
                          ])}
                          open={sizeMenu === m.id}
                          toggle={(open) => setSizeMenu(open ? m.id : null)}
                          select={(key) => {
                            setSizes({ ...sizes, [m.id]: Number(key) });
                            if (kit[m.id]) update(Number(key));
                          }}
                        />
                      ) : (
                        <small>Размер {option.size}</small>
                      )}
                    </div>
                    <b>{money(option.price)}</b>
                  </div>
                );
              })}
            </details>
          )}
          {admin ? (
            <a className="btn" href={"#/edit/" + p.id}>
              Редактировать
            </a>
          ) : added ? (
            <a className="btn" href="#/cart">
              <Check />В корзине · Перейти
            </a>
          ) : (
            <button
              className="btn"
              disabled={!v?.available || action.busy}
              onClick={() =>
                action.run(async () => {
                  await api("cart", {
                    id: v.id,
                    qty: 1,
                    add: true,
                    extras: extras.map((x) => x.id),
                  });
                  await refresh();
                  mark(true);
                })
              }
            >
              <ShoppingBag size={18} />
              {extras.length
                ? "Комплект в корзину · " + money(total)
                : "В корзину"}
            </button>
          )}
          <Message error={action.error} />
        </div>
      </section>
    </>
  );
}

function PriceRange({
  low,
  high,
  apply,
  close,
}: {
  low: string;
  high: string;
  apply: (low: string, high: string) => void;
  close: () => void;
}) {
  const [errors, set] = useState<Record<string, string>>({});
  function validate(form: HTMLFormElement) {
    const from = form.elements.namedItem("low") as HTMLInputElement;
    const to = form.elements.namedItem("high") as HTMLInputElement;
    const next: Record<string, string> = {};
    for (const input of [from, to]) {
      if (input.validity.badInput) next[input.name] = "Введите число";
      else if (input.validity.rangeUnderflow) next[input.name] = "Цена от 0 ₽";
      else if (input.validity.rangeOverflow)
        next[input.name] = "До 20 000 000 ₽";
      else if (input.validity.stepMismatch)
        next[input.name] = "Не более двух знаков после запятой";
    }
    if (!Object.keys(next).length && from.valueAsNumber > to.valueAsNumber)
      next.high = "Укажите цену не ниже начальной";
    set(next);
    if (Object.keys(next).length) return false;
    apply(from.value, to.value);
    return true;
  }
  return (
    <form
      noValidate
      onInput={(e) => validate(e.currentTarget)}
      onSubmit={(e) => {
        e.preventDefault();
        if (validate(e.currentTarget)) close();
        else
          e.currentTarget
            .querySelector<HTMLInputElement>('[aria-invalid="true"]')
            ?.focus();
      }}
    >
      <Field
        name="low"
        label="От, ₽"
        min={0}
        max={20000000}
        step="0.01"
        type="number"
        defaultValue={low}
        error={errors.low}
      />
      <Field
        name="high"
        label="До, ₽"
        min={0}
        max={20000000}
        step="0.01"
        type="number"
        defaultValue={high}
        error={errors.high}
      />
      <button className="btn">Готово</button>
    </form>
  );
}
