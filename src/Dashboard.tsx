import { useState } from "react";
import { useLoad, Loading, money } from "./shared";
import "./dashboard.css";

type Day = {
  label: string;
  orders: number;
  cancelled: number;
  completed: number;
  sales: number;
};
type Item = {
  product_id: number;
  name: string;
  sku: string;
  size: string;
  available: number;
  reserved: number;
};

export function Dashboard() {
  const { data, error } = useLoad<{ days: Day[]; stock: Item[] }>(
    "admin/summary",
  );
  const [period, periodTo] = useState(7);
  const [metric, plot] = useState<"sales" | "orders">("sales");
  const [index, inspect] = useState(-1);
  if (!data) return <Loading error={error} />;
  const days = data.days.slice(-period);
  const sum = (key: Exclude<keyof Day, "label">) =>
    days.reduce((a, d) => a + d[key], 0);
  const peak = Math.max(1, ...days.map((d) => d[metric]));
  const selected = days.at(index) || days[days.length - 1];
  const low = data.stock.filter((i) => i.available <= 2);
  const amount = (day: Day) =>
    metric === "sales" ? money(day.sales) : String(day.orders);
  return (
    <section className="dash" aria-label="Сводка магазина">
      <div className="dash-head">
        <h2>Обзор</h2>
        <div>
          {[7, 30].map((n) => (
            <button
              key={n}
              aria-pressed={period === n}
              onClick={() => {
                periodTo(n);
                inspect(-1);
              }}
            >
              {n} дней
            </button>
          ))}
        </div>
      </div>
      <div className="dash-grid">
        <div className="dash-card">
          <div className="dash-head">
            <div>
              {(["sales", "orders"] as const).map((k) => (
                <button
                  key={k}
                  aria-pressed={metric === k}
                  onClick={() => plot(k)}
                >
                  {k === "sales" ? "Продажи" : "Заказы"}
                </button>
              ))}
            </div>
            <small>
              {days[0].label} – {days[period - 1].label} МСК
            </small>
          </div>
          <strong>
            {metric === "sales" ? money(sum("sales")) : sum("orders")}
          </strong>
          <output>
            {selected.label} · {metric === "sales" ? "Выручка" : "Заказов"} —{" "}
            {amount(selected)}
          </output>
          <div className="dash-bars">
            {days.map((d, i) => (
              <button
                key={d.label}
                aria-label={d.label + " · " + amount(d)}
                aria-pressed={selected === d}
                onMouseEnter={() => inspect(i)}
                onClick={() => inspect(i)}
                onFocus={() => inspect(i)}
              >
                <span style={{ height: (100 * d[metric]) / peak + "%" }} />
              </button>
            ))}
          </div>
          <div className="dash-axis">
            {days.map((d, i) => (
              <span key={d.label}>
                {period === 7 || i % 5 === 2 ? d.label.slice(0, 2) : ""}
              </span>
            ))}
          </div>
          <small>
            По дате оформления. Продажи включают оплаченные заказы с доставкой,
            кроме отменённых.
          </small>
        </div>
        <div className="dash-card">
          <h3>Заказы за {period} дней</h3>
          <strong>{sum("orders")}</strong>
          {(
            [
              ["В работе", sum("orders") - sum("completed") - sum("cancelled")],
              ["Завершено", sum("completed")],
              ["Отменено", sum("cancelled")],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="dash-status">
              {label}
              <b>{n}</b>
              <progress value={n} max={sum("orders") || 1} />
            </div>
          ))}
          <a href="#/orders">Все заказы →</a>
        </div>
      </div>
      <details className="dash-card">
        <summary>
          Остатки каталога · {data.stock.reduce((a, i) => a + i.available, 0)}{" "}
          доступно · {data.stock.reduce((a, i) => a + i.reserved, 0)} в резерве
          <br />
          <small>Осталось 2 шт. или меньше · {low.length} вариантов</small>
        </summary>
        {low.length === 0 && <p>Нет вариантов с низким остатком.</p>}
        {low.map((i) => (
          <a key={i.sku} href={"#/edit/" + i.product_id}>
            <span>
              {i.name} · {i.size} <small>{i.sku}</small>
            </span>
            <b>{i.available} шт. →</b>
          </a>
        ))}
      </details>
    </section>
  );
}
