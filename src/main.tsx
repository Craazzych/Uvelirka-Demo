import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Moon,
  Sun,
  Heart,
  ShoppingBag,
  Settings2,
  LayoutGrid,
} from "lucide-react";
import { Catalog, Details } from "./catalog";
import { Auth, Profile, Admin, Edit, Audit } from "./account";
import { Basket, History, Single } from "./orders";
import { AccountMenu } from "./AccountMenu";
import { Context, api, go, Loading, type Session } from "./shared";
import "./style.css";
function App() {
  const [dark, setDark] = useState(
    () => localStorage.getItem("theme") === "dark",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);
  const [path, setPath] = useState(location.hash),
    [session, set] = useState<Session>(),
    [error, fail] = useState("");
  const [route, extra = "", size = ""] = path
    .slice(2)
    .split("/")
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return "";
      }
    });
  const admin = session?.user?.role === "admin";
  function setCount(count: number) {
    set((current) => current && { ...current, count });
  }
  async function refresh() {
    const me = await api<Session>("me");
    set(me);
    return me;
  }
  useEffect(() => {
    refresh().catch((e) => fail(e.message));
    function navigate() {
      setPath(location.hash);
      window.scrollTo(0, 0);
    }

    function syncAccount() {
      refresh().catch((e) => fail(e.message));
    }
    window.addEventListener("focus", syncAccount);
    window.addEventListener("hashchange", navigate);
    return () => {
      window.removeEventListener("focus", syncAccount);
      window.removeEventListener("hashchange", navigate);
    };
  }, []);
  useEffect(() => {
    if (!session?.nextExpiry || !session.serverTime) return;
    const remaining = Date.parse(session.nextExpiry) - session.serverTime;
    const timer = setTimeout(
      () => refresh().catch((e) => fail(e.message)),
      Math.max(2000, remaining + 300),
    );
    return () => clearTimeout(timer);
  }, [session?.nextExpiry, session?.serverTime]);
  async function toggle(id: number) {
    const owner = session?.user;
    if (owner?.role !== "buyer" || !session) return;
    const liked = !session.likes.includes(id);
    try {
      await api("favorites", { id, liked });
    } catch (e) {
      await refresh();
      throw e;
    }
    set((current) => {
      if (current?.user?.id !== owner.id) return current;
      const rest = current.likes.filter((x) => x !== id);
      return { ...current, likes: liked ? [...rest, id] : rest };
    });
  }
  async function logout() {
    await api("logout", {});
    set({ user: null, count: 0, addressBook: [], likes: [] });
    go("catalog");
  }
  if (!session)
    return (
      <main>
        <Loading error={error} />
      </main>
    );
  const { user, count, likes } = session;
  function screen() {
    if (["admin", "audit", "edit"].includes(route) && !admin)
      return <p>Доступ только для администратора.</p>;
    if (
      ["profile", "orders", "checkout", "order", "pay", "favorites"].includes(
        route,
      ) &&
      !user
    )
      return <Auth mode="login" extra={route} />;
    switch (route) {
      case "product":
        return <Details id={extra} size={size} />;
      case "favorites":
        return admin ? (
          <p>Избранное доступно покупателям.</p>
        ) : (
          <Catalog favorites />
        );
      case "login":
      case "register":
      case "forgot":
      case "reset":
        return user ? <Profile /> : <Auth mode={route} extra={extra} />;
      case "profile":
        return <Profile />;
      case "cart":
      case "checkout":
        return <Basket checkout={route === "checkout"} />;
      case "orders":
        return <History />;
      case "order":
      case "pay":
        return <Single id={extra} pay={route === "pay"} />;
      case "admin":
        return <Admin />;
      case "edit":
        return <Edit id={extra} />;
      case "audit":
        return <Audit />;
      default:
        return <Catalog />;
    }
  }
  return (
    <Context.Provider
      value={{ ...session, admin, refresh, setCount, toggle, logout }}
    >
      <header>
        <nav>
          <a
            className="logo"
            href="#/catalog"
            onClick={() => {
              sessionStorage.removeItem("filters");
              if (route === "catalog") location.reload();
            }}
          >
            <img src="/uvelirka.svg" width="434" height="104" alt="Uvelirka" />
          </a>
          <a
            className={
              "navcatalog " +
              (!route || route === "catalog" || route === "product"
                ? "current"
                : "")
            }
            href="#/catalog"
          >
            <LayoutGrid />
            Каталог
          </a>
          <div className="spacer" />
          <button
            className="theme"
            aria-label="Тёмная тема"
            aria-pressed={dark}
            title={dark ? "Светлая тема" : "Тёмная тема"}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          {admin ? (
            <a href="#/admin" aria-label="Управление">
              <Settings2 />
              <span>Управление</span>
            </a>
          ) : (
            <>
              {user && (
                <a href="#/favorites" aria-label="Избранное" title="Избранное">
                  <Heart />
                  {likes.length > 0 && <i>{likes.length}</i>}
                </a>
              )}
              <a href="#/cart" aria-label="Корзина">
                <ShoppingBag />
                <span>Корзина</span>
                {count > 0 && <i>{count}</i>}
              </a>
            </>
          )}
          <AccountMenu key={path} route={route} />
        </nav>
      </header>
      <main key={JSON.stringify([path, user?.id])}>{screen()}</main>
      <footer>
        <img src="/uvelirka.svg" width="434" height="104" alt="Uvelirka" />
        Учебный магазин · Тестовая оплата
      </footer>
    </Context.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
