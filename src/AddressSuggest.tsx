import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { Field } from "./forms";
import { api, type AddressParts } from "./shared";

type Level = "city" | "street" | "house";
type Suggestion = { value: string; label: string; detail: string };
type Props = {
  name: Level;
  label: string;
  placeholder: string;
  parts: AddressParts;
  error?: string;
  autoFocus?: boolean;
  onValue: (value: string, selected: boolean) => void;
};

export function AddressSuggest({
  name,
  label,
  placeholder,
  parts,
  error,
  autoFocus,
  onValue,
}: Props) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, show] = useState(false);
  const [active, highlight] = useState(-1);
  const [result, setResult] = useState<{
    key: string;
    items: Suggestion[];
    offline?: boolean;
  }>();
  const query = parts[name].trim();
  const city = name !== "city" ? parts.city.trim() : "";
  const street = name === "house" ? parts.street.trim() : "";
  const ready =
    name === "city"
      ? !!query
      : name === "street"
        ? !!city && !!query
        : !!city && !!street;
  const key = JSON.stringify([name, query, city, street]);
  const current = open && ready && result?.key === key ? result : undefined;
  const items = current?.items ?? [];
  const expanded = items.length > 0;
  useEffect(() => {
    highlight(-1);
    if (!open || !ready) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const items = await api<Suggestion[]>("address-suggestions", {
          field: name,
          query,
          city,
          street,
        });
        if (!stale) setResult({ key, items });
      } catch {
        if (!stale) setResult({ key, items: [], offline: true });
      }
    }, 130);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, open, ready, name, query, city, street]);
  useEffect(() => {
    if (active >= 0)
      list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  useLayoutEffect(() => {
    const panel = list.current;
    if (!panel || !expanded) return;
    const field = panel.parentElement!;
    const position = () => {
      const rect = field.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const below =
        top + (viewport?.height ?? window.innerHeight) - rect.bottom;
      const above = rect.top - top;
      const flip = below < 230 && above > below;
      panel.classList.toggle("above", flip);
      panel.style.maxHeight =
        Math.max(80, Math.min(265, (flip ? above : below) - 14)) + "px";
    };
    position();
    window.visualViewport?.addEventListener("resize", position);
    return () => window.visualViewport?.removeEventListener("resize", position);
  }, [expanded, key]);
  function close() {
    show(false);
    highlight(-1);
  }
  function select(item: Suggestion) {
    close();
    onValue(item.value, true);
  }
  return (
    <div className={"suggest-field suggest-" + name}>
      <Field
        name={name}
        label={label}
        error={error}
        placeholder={placeholder}
        value={parts[name]}
        autoFocus={autoFocus}
        required
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        aria-activedescendant={items[active] ? id + "-" + active : undefined}
        onChange={(e) => {
          onValue(e.target.value, false);
          show(true);
        }}
        onClick={() => show(true)}
        onBlur={close}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.preventDefault();
            close();
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show(true);
            if (expanded)
              highlight((index) =>
                e.key === "ArrowDown"
                  ? (index + 1) % items.length
                  : index <= 0
                    ? items.length - 1
                    : index - 1,
              );
          }
          if (e.key === "Enter" && expanded) {
            e.preventDefault();
            select(items[active] ?? items[0]);
          }
        }}
      />
      {expanded && (
        <ul
          className="suggest-list"
          role="listbox"
          aria-label={"Варианты для поля «" + label + "»"}
          id={id}
          ref={list}
        >
          {items.map((item, i) => (
            <li
              key={i}
              id={id + "-" + i}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(item)}
            >
              <MapPin size={16} aria-hidden="true" />
              <div>
                <b>{item.label}</b>
                <small>{item.detail}</small>
              </div>
            </li>
          ))}
        </ul>
      )}
      {current && !expanded && !error && (
        <small className="suggest-note" role="status">
          {current.offline
            ? "Справочник недоступен. Введите вручную."
            : "Нет совпадений. Можно ввести вручную."}
        </small>
      )}
    </div>
  );
}
