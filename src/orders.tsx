import { useEffect, useMemo, useState } from "react";
import { Clock3, Minus, Plus, Trash2 } from "lucide-react";
import {
  api,
  go,
  useShop,
  useLoad,
  Message,
  Title,
  Photo,
  Loading,
  money,
  date,
  Empty,
  type Order,
  type Cart,
  type Line,
} from "./shared";
import {
  checkout as checkoutForm,
  statusForm,
  addressKeys,
} from "../server/validation.js";
import { Field, PhoneField, Hint, described, useForm } from "./forms";
import { DeliveryAddress, addressDraft } from "./addresses";
function Item({
  line: i,
  change,
  error,
}: {
  line: Line;
  change?: (qty: number) => void;
  error?: string;
}) {
  return (
    <div className="item">
      <Photo item={i} />
      <div>
        <b>
          {change ? (
            <a href={"#/product/" + i.product_id + "/" + i.size}>{i.name}</a>
          ) : (
            i.name
          )}
        </b>
        <p>
          Размер {i.size}
          {!change ? " · " + i.qty + " шт." : ""}
        </p>
        {i.engraving && (
          <p className="inscription">Гравировка «{i.engraving}»</p>
        )}
        {change && (
          <>
            <div className="counter">
              <button
                type="button"
                aria-label="Уменьшить"
                disabled={i.qty === 1}
                onClick={() => change(i.qty - 1)}
              >
                <Minus size={16} />
              </button>
              <input
                key={i.qty}
                name={"qty" + i.id}
                {...described("qty" + i.id, error)}
                aria-label="Количество"
                type="number"
                min={1}
                max={999}
                defaultValue={i.qty}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                onBlur={(e) => {
                  const n = Number(e.target.value);
                  if (n !== i.qty || error) change(n > 0 ? n : -1);
                }}
              />
              <button
                type="button"
                aria-label="Увеличить"
                disabled={i.qty >= Math.min(999, i.available)}
                onClick={() => change(i.qty + 1)}
              >
                <Plus size={16} />
              </button>
              <button
                type="button"
                aria-label="Удалить"
                onClick={() => change(0)}
              >
                <Trash2 size={17} />
              </button>
            </div>
            <Hint id={"qty" + i.id} error={error} />
            {!error && (!i.active || i.qty > i.available || i.qty > 999) && (
              <Message
                error={
                  "Доступно " +
                  (i.active ? Math.min(i.available, 999) : 0) +
                  " шт."
                }
              />
            )}
          </>
        )}
      </div>
      <strong>{money(i.price * i.qty)}</strong>
    </div>
  );
}
export function Basket({ checkout }: { checkout: boolean }) {
  const { user, refresh, addressBook, setCount, nextExpiry } = useShop();
  const { data: cart, error, set } = useLoad<Cart>("cart", nextExpiry || ""),
    a = useForm();
  const [address, setAddress] = useState(() => addressDraft(addressBook[0]));
  const [texts, setTexts] = useState<Record<number, string>>({});
  const [qtyErrors, report] = useState<Record<number, string>>({});
  const qtyError = Object.values(qtyErrors).some(Boolean);
  const [comment, setComment] = useState("");
  const [delivery, setDelivery] = useState(false),
    [method, choose] = useState("online");
  const [key] = useState(() => crypto.randomUUID());
  if (!cart) return <Loading error={error} />;
  const fee = delivery ? 40000 : 0;
  const title = checkout ? "Оформление заказа" : "Корзина";
  if (!cart.items.length) return <Empty>Корзина пуста</Empty>;
  const change = (line: Line, qty: number) =>
    a.run(async () => {
      const id = line.id;
      const warn = (message: string) =>
        report((prev) => ({ ...prev, [id]: message }));
      const max = Math.min(999, line.available);
      if (qty && (!Number.isInteger(qty) || qty < 1 || qty > max)) {
        warn(
          qty > max || max === 0
            ? "Доступно " + max + " шт."
            : "Введите целое число от 1 до " + max,
        );
        return;
      }
      warn("");
      if (qty === line.qty) return;
      const updated = await api<Cart>("cart", { id, qty }).catch((e) => {
        warn(e.message);
        return null;
      });
      if (!updated) return;
      set(updated);
      setCount(updated.items.reduce((sum, item) => sum + item.qty, 0));
    });
  const disabled = cart.items.some(
    (i) => i.qty > i.available || i.qty > 999 || !i.active,
  );
  return (
    <>
      <Title
        back={checkout ? "cart" : "catalog"}
        label={checkout ? "Корзина" : "Каталог"}
      >
        {title}
      </Title>
      <form
        className="split"
        {...(checkout
          ? a.form(
              checkoutForm,
              async (data) => {
                const o = await api<Order>("orders", data);
                await refresh();
                go((method === "online" ? "pay/" : "order/") + o.id);
              },
              (form) => ({
                key,
                name: form.get("name"),
                phone: form.get("phone"),
                delivery,
                courier_comment: delivery ? comment : "",
                method,
                address: delivery
                  ? Object.fromEntries(
                      addressKeys.map((key) => [key, form.get(key)]),
                    )
                  : "",
                items: cart.items.map(({ id, qty, price }) => ({
                  id,
                  qty,
                  price,
                  engraving: texts[id] || "",
                })),
              }),
            )
          : {
              noValidate: true,
              onSubmit(e: React.FormEvent<HTMLFormElement>) {
                e.preventDefault();
                if (!qtyError) go(user ? "checkout" : "login/checkout");
              },
            })}
      >
        <div className="panel">
          {checkout ? (
            <div className="fields">
              <h2>Получатель</h2>
              <Field
                label="Имя получателя"
                {...a.field("name")}
                autoComplete="name"
                required
                defaultValue={user?.name}
              />
              <PhoneField
                {...a.field("phone")}
                required
                initial={user?.phone}
              />
              <h2>Способ получения</h2>
              <div className="actions">
                {["Самовывоз · бесплатно", "Доставка · 400 ₽"].map((m, k) => (
                  <button
                    type="button"
                    className={delivery === !!k ? "selected" : ""}
                    key={m}
                    onClick={() => {
                      if (!k) a.clear(addressKeys);
                      setDelivery(!!k);
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {delivery && (
                <>
                  <DeliveryAddress
                    a={a}
                    value={address}
                    setValue={setAddress}
                  />
                  <div>
                    <label>
                      Комментарий для курьера
                      <textarea
                        name="courier_comment"
                        rows={3}
                        maxLength={300}
                        value={comment}
                        onChange={(e) => {
                          setComment(e.target.value);
                          a.clear(["courier_comment"]);
                        }}
                        placeholder="Необязательно. Например, вход со двора"
                        {...described(
                          "courier_comment",
                          a.errors.courier_comment,
                        )}
                      />
                    </label>
                    <small className="comment-count">
                      {comment.length} / 300
                    </small>
                    <Hint
                      id="courier_comment"
                      error={a.errors.courier_comment}
                    />
                  </div>
                </>
              )}
              <h2>Способ оплаты</h2>
              <div className="actions">
                {["online", "receipt"].map((m) => (
                  <button
                    type="button"
                    className={method === m ? "selected" : ""}
                    key={m}
                    onClick={() => choose(m)}
                  >
                    {m === "online" ? "Онлайн-оплата" : "При получении"}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            cart.items.map((i) => (
              <Item
                key={i.id}
                line={i}
                change={(qty) => change(i, qty)}
                error={qtyErrors[i.id]}
              />
            ))
          )}
        </div>
        <aside className="panel fields">
          <h2>Ваш заказ</h2>
          {cart.items.map((i) => (
            <div key={i.id} className="row">
              <span>
                {i.name} · {i.qty} шт.
              </span>
              <span>{money(i.price * i.qty)}</span>
            </div>
          ))}
          {checkout && (
            <details className="personal">
              <summary>Добавить гравировку</summary>
              <small>
                Без доплаты. Одна надпись для всех экземпляров позиции.
              </small>
              {cart.items.map((i) => (
                <label key={i.id}>
                  {i.name} · {i.size}
                  <input
                    value={texts[i.id] || ""}
                    maxLength={30}
                    placeholder="До 30 символов"
                    onChange={(e) =>
                      setTexts({ ...texts, [i.id]: e.target.value })
                    }
                  />
                  {texts[i.id] && (
                    <span className="inscription">{texts[i.id]}</span>
                  )}
                </label>
              ))}
            </details>
          )}
          {checkout && (
            <div className="row">
              <span>{delivery ? "Доставка" : "Самовывоз"}</span>
              <span>{money(fee)}</span>
            </div>
          )}
          <hr />
          <div className="row total">
            Итого <strong>{money(cart.total + fee)}</strong>
          </div>
          <Message error={a.error} />
          <button className="btn" disabled={a.busy || disabled || !!qtyError}>
            {checkout ? "Создать заказ" : "Перейти к оформлению"}
          </button>
          {checkout && <a href="#/cart">Проверить корзину</a>}
        </aside>
      </form>
    </>
  );
}
function usePaymentTime(order: Order | undefined, reload: () => void) {
  const end = useMemo(
    () =>
      order?.expires_at
        ? Date.now() + Date.parse(order.expires_at) - order.serverTime
        : 0,
    [order],
  );
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!end) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [end]);
  const remaining = Math.max(0, Math.ceil((end - now) / 1000));
  const expired = !!end && remaining === 0;
  useEffect(() => {
    if (!expired) return;
    reload();
    const timer = setInterval(reload, 2500);
    return () => clearInterval(timer);
  }, [expired]);
  return end ? remaining : null;
}

function Countdown({ seconds }: { seconds: number }) {
  const time = [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return (
    <div className={"payment-time" + (seconds <= 60 ? " urgent" : "")}>
      <Clock3 size={18} aria-hidden />
      {seconds ? (
        <>
          На оплату осталось <strong role="timer">{time}</strong>
        </>
      ) : (
        "Время вышло. Проверяем статус…"
      )}
    </div>
  );
}

function HistoryLine({ o, reload }: { o: Order; reload: () => void }) {
  const remaining = usePaymentTime(o, reload);
  return (
    <a className="panel row history" href={"#/order/" + o.id}>
      <div>
        <b>Заказ № {o.id}</b>
        <p>{date(o.created_at)}</p>
        {remaining !== null && <Countdown seconds={remaining} />}
      </div>
      <span className="tag">{o.status}</span>
      <span>{o.payment}</span>
      <strong>{money(o.total)}</strong>Открыть →
    </a>
  );
}

export function History() {
  const { admin } = useShop();
  const { data, error, reload } = useLoad<Order[]>("orders");
  if (!data) return <Loading error={error} />;
  return (
    <>
      <Title back="profile" label="Профиль">
        {admin ? "Все заказы" : "Мои заказы"}
      </Title>
      {data.length === 0 && <Empty>Заказов пока нет</Empty>}
      {data.map((o) => (
        <HistoryLine key={o.id} o={o} reload={reload} />
      ))}
    </>
  );
}
export function Single({ id, pay }: { id: string; pay: boolean }) {
  const { admin, refresh } = useShop();
  const path = "orders/" + id;
  const { data: o, error, reload } = useLoad<Order>(path),
    a = useForm();
  const [confirming, confirmCancel] = useState(false);
  const [failed, mark] = useState(false);
  const [key, renew] = useState(() => crypto.randomUUID());
  const remaining = usePaymentTime(o, reload);
  useEffect(() => {
    if (o?.payment_expired && !admin) refresh().catch(() => {});
  }, [o?.payment_expired, admin]);
  if (!o) return <Loading error={error} />;
  const timer = remaining !== null && (
    <>
      <Countdown seconds={remaining} />
      {!admin && remaining > 0 && (
        <p>
          Если время закончится, заказ отменится, а товары вернутся в корзину.
        </p>
      )}
      {error && <Message error={error} />}
    </>
  );
  const allowed =
    !admin &&
    remaining !== 0 &&
    o.method === "online" &&
    o.payment !== "Оплачено" &&
    o.status !== "Отменён";
  const payment = (success: boolean) =>
    a.run(async () => {
      const { result } = await api<{ result: string }>(path + "/pay", {
        success,
        key,
      });
      if (result === "Оплачено") go("order/" + id);
      else {
        mark(true);
        renew(crypto.randomUUID());
        reload();
      }
    });
  if (pay && allowed)
    return (
      <>
        <Title label={"Заказ № " + id} back={"order/" + id}>
          {failed ? "Оплата не прошла" : "Онлайн-оплата"}
        </Title>
        <div className="panel fields narrow">
          <h2>К оплате {money(o.total)}</h2>
          {timer}
          {failed ? (
            <>
              <Message error="Платёж отклонён. Заказ сохранён." />
              <button className="btn" onClick={() => mark(false)}>
                Повторить оплату
              </button>
            </>
          ) : (
            <>
              <p>
                Тестовая оплата без списания денег. Выберите результат платежа.
              </p>
              <div className="actions">
                <button
                  disabled={a.busy}
                  className="btn"
                  onClick={() => payment(true)}
                >
                  Успех
                </button>
                <button disabled={a.busy} onClick={() => payment(false)}>
                  Отказ
                </button>
              </div>
            </>
          )}
          <Message error={a.error} />
          <a href={"#/order/" + id}>Вернуться к заказу</a>
        </div>
      </>
    );
  return (
    <>
      <Title back="orders" label="Заказы">
        Заказ № {id}
      </Title>
      <div className="split">
        <div className="panel">
          <div className="actions">
            <span className="tag">{o.status}</span>
            <span>Оплата · {o.payment}</span>
          </div>
          {timer}
          {o.payment_expired && !admin && (
            <div className="expired-order" role="status">
              <p>
                Время оплаты истекло. Заказ отменён, товары возвращены в
                корзину.
              </p>
              <a className="btn" href="#/cart">
                Перейти в корзину
              </a>
            </div>
          )}
          {o.items.map((i) => (
            <Item line={i} key={i.id} />
          ))}
          <p>
            {o.name} · {o.phone}
          </p>
          <p>
            {o.address} {o.delivery ? " · " + money(o.delivery) : ""}
          </p>
          {o.courier_comment && (
            <div>
              <b>Комментарий для курьера</b>
              <p className="courier-note">{o.courier_comment}</p>
            </div>
          )}
          <h2>Итого {money(o.total)}</h2>
          {allowed && (
            <a className="btn" href={"#/pay/" + id}>
              {o.payment === "Отказ" ? "Повторить оплату" : "Оплатить"}
            </a>
          )}
        </div>
        <aside className="panel fields">
          {!admin && o.canCancel && remaining !== 0 && (
            <div>
              {confirming ? (
                <>
                  <b>Отменить заказ № {id}?</b>
                  <p>
                    Резерв будет снят. Чтобы купить эти изделия, понадобится
                    новый заказ.
                  </p>
                  <div className="actions">
                    <button
                      disabled={a.busy}
                      onClick={() => confirmCancel(false)}
                    >
                      Оставить заказ
                    </button>
                    <button
                      className="danger"
                      disabled={a.busy}
                      onClick={() =>
                        a.run(async () => {
                          await api(path + "/cancel", {});
                          confirmCancel(false);
                          reload();
                          await refresh();
                        })
                      }
                    >
                      Да, отменить
                    </button>
                  </div>
                </>
              ) : (
                <button className="danger" onClick={() => confirmCancel(true)}>
                  Отменить заказ
                </button>
              )}
              <Message error={a.error} />
            </div>
          )}
          {admin && o.next.length > 0 && (
            <form
              key={o.status}
              className="fields"
              {...a.form(statusForm, async (data) => {
                await api(path + "/status", data);
                reload();
              })}
            >
              <div>
                <label>
                  Следующий статус
                  <select
                    name="status"
                    required
                    defaultValue=""
                    {...described("status", a.errors.status)}
                  >
                    <option value="" disabled>
                      Выберите статус
                    </option>
                    {o.next.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <Hint id="status" error={a.errors.status} />
              </div>
              <button disabled={a.busy} className="btn">
                Сохранить статус
              </button>
              <Message error={a.error} />
            </form>
          )}
          <h2>История заказа</h2>
          {o.history.map((h, k) => (
            <div key={k}>
              <small>{date(h.created_at)}</small>
              <div>{h.event}</div>
            </div>
          ))}
        </aside>
      </div>
    </>
  );
}
