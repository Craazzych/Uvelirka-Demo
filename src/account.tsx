import { Dashboard } from "./Dashboard";
import { useEffect, useState } from "react";
import { Package, ChevronRight, Eye, EyeOff } from "lucide-react";
import {
  api,
  go,
  useShop,
  useLoad,
  Message,
  Title,
  Photo,
  Loading,
  date,
  type Product,
} from "./shared";
import { photoNames } from "../server/photos.js";
import { auth, profile, product } from "../server/validation.js";
import {
  Field,
  PhoneField,
  EmailField,
  useForm,
  Hint,
  described,
} from "./forms";
import { AddressBook } from "./addresses";
const modes: Record<string, string> = {
  login: "Вход в аккаунт",
  register: "Регистрация",
  forgot: "Восстановление пароля",
  reset: "Новый пароль",
};
function PasswordField({ login, error }: { login: boolean; error?: string }) {
  const [visible, setVisible] = useState(false);
  const hide = () => setVisible(false);
  useEffect(() => {
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  return (
    <div className="password-field">
      <label htmlFor="account-password">Пароль</label>
      <div className="password-control">
        <input
          {...described("account-password", error)}
          id="account-password"
          name="password"
          autoComplete={login ? "current-password" : "new-password"}
          type={visible ? "text" : "password"}
          minLength={8}
          required
          placeholder="Не менее 8 символов"
        />
        <button
          type="button"
          aria-label="Показать пароль"
          aria-pressed={visible}
          title="Удерживайте, чтобы показать пароль"
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            setVisible(true);
          }}
          onPointerUp={hide}
          onPointerCancel={hide}
          onLostPointerCapture={hide}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "Escape") hide();
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              if (!e.repeat) setVisible(true);
            }
          }}
          onKeyUp={(e) => {
            if (e.key === " " || e.key === "Enter") hide();
          }}
          onBlur={hide}
        >
          {visible ? <EyeOff size={20} /> : <Eye size={20} />}
        </button>
      </div>
      <Hint id="account-password" error={error} />
    </div>
  );
}

export function Auth({ mode, extra }: { mode: string; extra: string }) {
  const { refresh } = useShop(),
    a = useForm();
  const [done, finish] = useState(false);
  const checkout = extra === "checkout";
  const link = ["checkout", "favorites", "orders"].includes(extra)
    ? "/" + extra
    : "";
  return (
    <section className="narrow">
      <Title>{modes[mode]}</Title>
      {done ? (
        <div className="panel fields">
          <p>
            {mode === "forgot"
              ? "Если почта зарегистрирована, ссылка придёт на неё в течение нескольких минут."
              : "Пароль изменён."}
          </p>
          <a href="#/login">Войти</a>
        </div>
      ) : (
        <form
          className="panel fields"
          {...a.form(auth[mode as keyof typeof auth], async (p) => {
            await api(mode, { ...p, token: extra });
            if (mode === "forgot" || mode === "reset") {
              finish(true);
              return;
            }
            const { user } = await refresh();
            go(user?.role === "admin" ? "admin" : link ? extra : "profile");
          })}
        >
          {checkout && <p>Войдите, чтобы оформить заказ. Корзина сохранена.</p>}
          {extra === "favorites" && <p>Войдите, чтобы посмотреть избранное.</p>}
          {mode === "register" && (
            <>
              <Field
                label="Имя"
                {...a.field("name")}
                autoComplete="name"
                required
              />
              <PhoneField {...a.field("phone")} required />
            </>
          )}
          {mode !== "reset" && <EmailField {...a.field("email")} />}
          {mode !== "forgot" && (
            <PasswordField login={mode === "login"} error={a.errors.password} />
          )}
          <Message error={a.error} />
          <button className="btn" disabled={a.busy}>
            {
              {
                login: checkout ? "Войти и продолжить" : "Войти",
                register: "Зарегистрироваться",
                forgot: "Отправить ссылку",
                reset: "Изменить пароль",
              }[mode]
            }
          </button>
          {mode === "login" ? (
            <div className="row">
              <a href={"#/register" + link}>Создать аккаунт</a>
              <a href="#/forgot">Забыли пароль?</a>
            </div>
          ) : (
            <a href={"#/login" + link}>Уже есть аккаунт? Войти</a>
          )}
        </form>
      )}
    </section>
  );
}
export function Profile() {
  const { user, refresh, admin, logout } = useShop(),
    a = useForm();
  const [saved, mark] = useState(false);
  return (
    <section className="narrow">
      <Title>Профиль</Title>
      <a className="account-orders panel" href="#/orders">
        <Package size={22} />
        {admin ? "Все заказы" : "Мои заказы"}
        <ChevronRight size={19} />
      </a>
      <form
        className="panel fields"
        onInput={() => mark(false)}
        {...a.form(profile, async (data) => {
          await api("profile", data);
          await refresh();
          mark(true);
        })}
      >
        <b>{user?.email}</b>
        <Field
          label="Имя"
          {...a.field("name")}
          required
          autoComplete="name"
          defaultValue={user?.name}
        />
        <PhoneField {...a.field("phone")} initial={user?.phone} />
        {saved && <b role="status">Изменения сохранены</b>}
        <Message error={a.error} />
        <button className="btn" disabled={a.busy}>
          Сохранить
        </button>
      </form>
      <AddressBook />
      <button type="button" onClick={() => a.run(logout)}>
        Выйти из аккаунта
      </button>
    </section>
  );
}
function Availability() {
  const { data, error, reload } = useLoad<{
    last?: { time: number; ms: number; ok: boolean };
    stale: boolean;
    checks: number;
    failed: number;
    first?: number;
  }>("admin/availability");
  useEffect(() => {
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
  }, []);
  if (!data) return <Message error={error} />;
  return (
    <details className="personal">
      <summary>
        Доступность сайта ·{" "}
        {error || data.stale
          ? "Нет свежих данных"
          : data.last?.ok
            ? "Работает"
            : "Сбой"}
      </summary>
      {data.last && (
        <>
          <p>
            Последняя проверка · {date(new Date(data.last.time).toISOString())}{" "}
            · {data.last.ms} мс
          </p>
          <p>
            Успешно {data.checks - data.failed} из {data.checks} проверок (
            {((100 * (data.checks - data.failed)) / data.checks).toFixed(2)} %).
            Сбоев · {data.failed}.
          </p>
        </>
      )}
      <small>
        Проверяем сайт и базу каждую минуту. Учтены выполненные проверки за
        последние 30 дней. Пропуски не входят в расчёт.
      </small>
    </details>
  );
}
export function Admin() {
  const { data, error } = useLoad<Product[]>("admin/products");
  return (
    <>
      <Title>Управление магазином</Title>
      <Dashboard />
      <h2>Управление каталогом</h2>
      <Availability />
      <div className="actions">
        <a className="btn" href="#/edit/0">
          Добавить изделие
        </a>
        <a href="#/orders">Заказы →</a>
        <a href="#/audit">Журнал действий →</a>
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        data.map((p) => (
          <a href={"#/edit/" + p.id} key={p.id} className="panel row history">
            <Photo item={p} />
            <b>
              {p.code} · {p.name}
            </b>
            <span>{p.active ? "В каталоге" : "Скрыто"}</span>Изменить →
          </a>
        ))
      )}
    </>
  );
}
export function Audit() {
  const { data, error } =
    useLoad<{ created_at: string; email: string; action: string }[]>(
      "admin/audit",
    );
  return (
    <>
      <Title back="admin" label="Управление">
        Журнал действий
      </Title>
      {!data ? (
        <Loading error={error} />
      ) : data.length ? (
        data.map((v, i) => (
          <div className="panel" key={i}>
            <small>
              {date(v.created_at)} · {v.email}
            </small>
            <p>{v.action}</p>
          </div>
        ))
      ) : (
        <p>Журнал пока пуст.</p>
      )}
    </>
  );
}
const fields = {
  code: "Код",
  name: "Название",
  category: "Категория",
  metal: "Металл",
  fineness: "Проба",
  gem: "Вставка",
  description: "Описание",
};
const blank = { size: "", price: 0, active: true, on_hand: 0, reserved: 0 };
export function Edit({ id }: { id: string }) {
  const { data, error } = useLoad<Product>("admin/products/" + id);
  const [picked, pick] = useState<number>();
  const [count, set] = useState(0),
    a = useForm();
  if (!data && id !== "0") return <Loading error={error} />;
  const p = id === "0" ? undefined : data;
  const tile = picked ?? p?.tile ?? 0;
  const variants = [...(p?.variants || [blank]), ...Array(count).fill(blank)];
  return (
    <>
      <Title back="admin" label="Управление">
        {p?.name || "Новое изделие"}
      </Title>
      <form
        className="panel fields"
        {...a.form(
          product,
          async (data) => {
            await api("admin/products/" + id, data);
            go("admin");
          },
          (f) => ({
            ...Object.fromEntries(f),
            tile: Number(f.get("tile")),
            active: f.has("active"),
            variants: variants.map((v, i) => {
              const key = "variants." + i + ".";
              const price = f.get(key + "price"),
                stock = f.get(key + "on_hand");
              return {
                id: v.id,
                size: f.get(key + "size"),
                price: price ? Number((Number(price) * 100).toFixed(6)) : NaN,
                on_hand: stock ? Number(stock) : NaN,
                active: f.has("visible" + i),
              };
            }),
          }),
        )}
      >
        <div className="gridForm">
          {Object.entries(fields).map(([k, label]) => (
            <Field
              label={label}
              key={k}
              required={k !== "description"}
              {...a.field(k)}
              defaultValue={p?.[k as keyof typeof fields]}
            />
          ))}
          <div className="photo-picker">
            <label>
              Фото
              <select
                name="tile"
                value={tile}
                onChange={(e) => pick(Number(e.target.value))}
              >
                {photoNames.map((name, i) => (
                  <option value={i} key={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Photo item={{ tile, name: photoNames[tile] }} />
          </div>
        </div>
        <label>
          <input
            name="active"
            type="checkbox"
            defaultChecked={p?.active ?? true}
          />{" "}
          Публиковать изделие
        </label>
        <h2>Варианты</h2>
        {variants.map((v, i) => (
          <div className="variant" key={i}>
            <Field
              label="Размер"
              required
              {...a.field(`variants.${i}.size`)}
              defaultValue={v.size}
            />
            <Field
              label="Цена, ₽"
              type="number"
              step="0.01"
              min="0.01"
              required
              {...a.field(`variants.${i}.price`)}
              defaultValue={v.price / 100}
            />
            <Field
              label="Остаток"
              type="number"
              min={v.reserved}
              required
              {...a.field(`variants.${i}.on_hand`)}
              defaultValue={v.on_hand}
            />
            <span>Резерв {v.reserved} шт.</span>
            <label>
              <input
                type="checkbox"
                name={"visible" + i}
                defaultChecked={v.active}
              />{" "}
              В продаже
            </label>
          </div>
        ))}
        <div className="actions">
          <button
            type="button"
            disabled={variants.length >= 50}
            onClick={() => set(count + 1)}
          >
            + Размер
          </button>
          {count > 0 && (
            <button
              type="button"
              onClick={() => {
                a.clear();
                set(count - 1);
              }}
            >
              Убрать новый размер
            </button>
          )}
        </div>
        <Message error={a.error} />
        <button className="btn" disabled={a.busy}>
          Сохранить изделие
        </button>
      </form>
    </>
  );
}
