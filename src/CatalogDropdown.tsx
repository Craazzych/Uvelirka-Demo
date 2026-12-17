import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowUpDown, Check, ChevronDown } from "lucide-react";

type Props = {
  label: string;
  caption: string;
  open: boolean;
  toggle: (open: boolean) => void;
  sorting?: boolean;
  active?: boolean;
  choices?: [string, string][];
  value?: string;
  select?: (value: string) => void;
  children?: ReactNode;
};

export function CatalogDropdown({
  label,
  caption,
  open,
  toggle,
  sorting,
  active,
  choices,
  value,
  select,
  children,
}: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef({ text: "", time: 0 });
  function close() {
    toggle(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!open) return;
    const container = root.current!;
    const panel = container.querySelector<HTMLElement>(".catalog-panel")!;
    const toolbar = container.closest(".toolbar") ?? container;
    function align() {
      const { left, top } = container.getBoundingClientRect();
      // Keep every row of wrapped filter controls clickable.
      panel.style.top = toolbar.getBoundingClientRect().bottom - top + 7 + "px";
      const limit =
        document.documentElement.clientWidth - 12 - panel.offsetWidth;
      const preferred = sorting ? container.offsetWidth - panel.offsetWidth : 0;
      panel.style.left =
        Math.max(12 - left, Math.min(preferred, limit - left)) + "px";
    }
    function outside(e: Event) {
      if (!container.contains(e.target as Node)) toggle(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    align();
    const observer = new ResizeObserver(align);
    observer.observe(panel);
    observer.observe(toolbar);
    window.addEventListener("resize", align);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", align);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, sorting, toggle]);

  return (
    <div
      ref={root}
      className={
        "catalog-drop" +
        (sorting ? " sorting" : "") +
        (!choices ? " prices" : "")
      }
      onKeyDown={(e) => {
        if (!choices || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key.length === 1 && e.key !== " ") {
          const now = performance.now();
          const text =
            (now - search.current.time < 700 ? search.current.text : "") +
            e.key.toLowerCase();
          search.current = { text, time: now };
          const index = choices.findIndex(([, name]) =>
            name.toLowerCase().startsWith(text),
          );
          if (index >= 0) {
            e.preventDefault();
            if (open)
              root.current
                ?.querySelectorAll<HTMLButtonElement>(".catalog-panel button")
                [index]?.focus();
            else select?.(choices[index][0]);
          }
          return;
        }
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const buttons = Array.from(
          root.current!.querySelectorAll<HTMLButtonElement>(
            ".catalog-panel button",
          ),
        );
        const index = buttons.indexOf(e.target as HTMLButtonElement);
        const last = choices.length - 1;
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : e.key === "ArrowUp"
                ? index <= 0
                  ? last
                  : index - 1
                : (index + 1) % choices.length;
        toggle(true);
        requestAnimationFrame(() =>
          root.current
            ?.querySelectorAll<HTMLButtonElement>(".catalog-panel button")
            [next]?.focus(),
        );
      }}
    >
      <button
        ref={trigger}
        className={"drop-trigger" + (active ? " applied" : "")}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => toggle(!open)}
      >
        {sorting && <ArrowUpDown size={16} />}
        <span>{caption}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div
          id={id}
          role="group"
          aria-label={label}
          className={"catalog-panel" + (choices ? " choices" : "")}
        >
          {choices?.map(([key, name]) => (
            <button
              type="button"
              key={key}
              aria-pressed={key === value}
              onClick={() => {
                select?.(key);
                close();
              }}
            >
              {name}
              {key === value && <Check size={16} aria-hidden />}
            </button>
          ))}
          {children}
        </div>
      )}
    </div>
  );
}
