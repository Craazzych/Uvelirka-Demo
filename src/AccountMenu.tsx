import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, Package, UserRound } from "lucide-react";
import { Message, useAction, useShop } from "./shared";

export function AccountMenu({ route }: { route: string }) {
  const { user, admin, logout } = useShop();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const action = useAction();

  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  if (!user)
    return (
      <a href="#/login" aria-label="Войти">
        <UserRound />
        <span>Войти</span>
      </a>
    );

  return (
    <div className="account-menu" ref={root}>
      <button
        className="account-name"
        ref={trigger}
        type="button"
        aria-label={"Меню аккаунта — " + user.name}
        aria-expanded={open}
        aria-controls={open ? "account-links" : undefined}
        onClick={() => setOpen(!open)}
      >
        <b aria-hidden="true">{Array.from(user.name)[0]?.toUpperCase()}</b>
        <span>{user.name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div id="account-links" className="account-links">
          <a
            href="#/profile"
            aria-current={route === "profile" ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            <UserRound size={19} />
            Профиль
          </a>
          <a
            href="#/orders"
            aria-current={route === "orders" ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            <Package size={19} />
            {admin ? "Все заказы" : "Мои заказы"}
          </a>
          <button
            type="button"
            disabled={action.busy}
            onClick={() => action.run(logout)}
          >
            <LogOut size={19} />
            Выйти из аккаунта
          </button>
          <Message error={action.error} />
        </div>
      )}
    </div>
  );
}
