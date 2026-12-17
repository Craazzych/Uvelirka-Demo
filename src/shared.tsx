import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { photoSheets } from "../server/photos.js";
import { ChevronRight } from "lucide-react";
export type Variant = {
  id: number;
  size: string;
  available: number;
  price: number;
  active: boolean;
  on_hand: number;
  reserved: number;
};
export type Product = {
  id: number;
  code: string;
  name: string;
  metal: string;
  fineness: string;
  category: string;
  description: string;
  gem: string;
  tile: number;
  active: boolean;
  matches?: (Pick<Product, "id" | "name" | "tile" | "price" | "size"> & {
    variant: number;
    options: Pick<Variant, "id" | "size" | "price">[];
  })[];
  variants: Variant[];
  price: number;
  size: string;
  available: number;
};
export type Line = {
  engraving?: string;
  id: number;
  name: string;
  tile: number;
  size: string;
  qty: number;
  price: number;
  available: number;
  active: boolean;
  product_id: number;
};
export type Cart = { items: Line[]; total: number };
export type Order = Cart & {
  id: number;
  name: string;
  phone: string;
  address: string;
  courier_comment: string;
  payment: string;
  method: string;
  delivery: number;
  status: string;
  next: string[];
  history: { event: string; created_at: string }[];
  created_at: string;
  expires_at: string | null;
  serverTime: number;
  canCancel: boolean;
  payment_expired: boolean;
};
export type AddressParts = {
  city: string;
  street: string;
  house: string;
  entrance: string;
  floor: string;
  intercom: string;
  apartment: string;
};
export type SavedAddress = {
  id: number;
  address: string;
  primary: boolean;
  parts: AddressParts | null;
};
export type Session = {
  nextExpiry?: string | null;
  serverTime?: number;
  user: null | {
    id: number;
    role: string;
    name: string;
    email: string;
    phone: string;
  };
  likes: number[];
  count: number;
  addressBook: SavedAddress[];
};
export type Store = Session & {
  refresh: () => Promise<Session>;
  setCount: (count: number) => void;
  admin: boolean;
  toggle: (id: number) => Promise<void>;
  logout: () => Promise<void>;
};
export const Context = createContext<Store>(null!);
export const useShop = () => useContext(Context);
export const money = (n: number) => (n / 100).toLocaleString("ru-RU") + " ₽";
export const date = (v: string) =>
  new Date(v).toLocaleString("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
  });
export const go = (url: string) => (location.hash = "/" + url);
export async function api<T = unknown>(
  url: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(
    "/api/" + url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Uvelirka": "1" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(data.message), { fields: data.fields });
  return data;
}
export function useLoad<T>(path: string, version = "") {
  const [data, set] = useState<T>();
  const [error, fail] = useState("");
  const [seq, update] = useState(0);
  useEffect(() => {
    let stale = false;
    fail("");
    api<T>(path)
      .then((d) => {
        if (!stale) set(d);
      })
      .catch((e) => {
        if (!stale) fail(e.message);
      });
    return () => {
      stale = true;
    };
  }, [path, seq, version]);
  return { data, set, error, reload: () => update((i) => i + 1) };
}
export function useAction() {
  const [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      await task();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return { run, busy, error, clearError: () => fail("") };
}
export function Photo({ item }: { item: { tile: number; name: string } }) {
  return (
    <div
      className="photo"
      role="img"
      aria-label={item.name}
      style={{
        backgroundImage: `url("/images/${photoSheets[Math.floor(item.tile / 9)]}")`,
        backgroundPosition:
          (item.tile % 3) * 50 +
          "% " +
          Math.floor((item.tile % 9) / 3) * 50 +
          "%",
      }}
    />
  );
}
export function Message({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
export function Loading({ error }: { error: string }) {
  return error ? <Message error={error} /> : <p>Загрузка…</p>;
}
export function Title({
  children,
  back = "catalog",
  label = "Каталог",
}: {
  children: ReactNode;
  back?: string;
  label?: string;
}) {
  return (
    <>
      <a className="crumb" href={"#/" + back}>
        {label} <ChevronRight size={14} />
      </a>
      <h1>{children}</h1>
    </>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <h2>{children}</h2>
      <a href="#/catalog" className="btn">
        Перейти в каталог
      </a>
    </div>
  );
}
