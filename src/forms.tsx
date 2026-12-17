import {
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type FormEvent,
  type SyntheticEvent,
} from "react";
import type { ZodTypeAny } from "zod";
import { fieldErrors } from "../server/validation.js";
import { useAction } from "./shared";

type Errors = Record<string, string>;
type Read = (form: FormData) => unknown;
const values: Read = (form) => Object.fromEntries(form);
function without(errors: Errors, names?: string[]) {
  if (!names) return {};
  const next = { ...errors };
  for (const name of names) delete next[name];
  return next;
}
export function useForm() {
  const action = useAction();
  const [errors, set] = useState<Errors>({});
  function clear(names?: string[]) {
    action.clearError();
    set((prev) => without(prev, names));
  }
  function submit<T extends ZodTypeAny>(
    form: HTMLFormElement,
    schema: T,
    save: (payload: T["_output"]) => Promise<void>,
    read: Read = values,
    only?: string[],
  ) {
    const show = (fields: Errors) => {
      set((prev) => ({ ...without(prev, only), ...fields }));
      const invalid = Array.from(form.elements).find(
        (el) => fields[(el as HTMLInputElement).name],
      );
      if (invalid instanceof HTMLElement) {
        invalid.focus();
        invalid.scrollIntoView({ block: "center", behavior: "instant" });
      }
    };
    action.run(async () => {
      const result = schema.safeParse(read(new FormData(form)));
      if (!result.success) {
        show(fieldErrors(result.error));
        return;
      }
      clear(only);
      try {
        await save(result.data);
      } catch (error) {
        const { fields } = error as { fields?: Errors };
        if (
          !fields ||
          !Object.keys(fields).some((k) => form.elements.namedItem(k))
        )
          throw error;
        show(fields);
      }
    });
  }
  function form<T extends ZodTypeAny>(
    schema: T,
    save: (payload: T["_output"]) => Promise<void>,
    read: Read = values,
  ) {
    return {
      noValidate: true,
      onSubmit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        submit(e.currentTarget, schema, save, read);
      },
      onChange(e: SyntheticEvent<HTMLFormElement>) {
        action.clearError();
        const key = (e.target as HTMLInputElement).name;
        if (!Object.values(errors).some(Boolean)) return;
        const result = schema.safeParse(read(new FormData(e.currentTarget)));
        const current: Errors = result.success ? {} : fieldErrors(result.error);
        set((prev) => {
          const next = { ...prev, [key]: current[key] || "" };
          if (key === "email" && prev.password)
            next.password = current.password || "";
          if (key.endsWith(".size")) {
            for (const k of Object.keys(prev))
              if (k.endsWith(".size")) next[k] = current[k] || "";
          }
          return next;
        });
      },
    };
  }
  const field = (name: string) => ({ name, error: errors[name] });
  return { ...action, form, submit, field, clear, errors };
}
export function described(id: string, error?: string) {
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? id + "-error" : undefined,
  };
}
export function Hint({ id, error }: { id: string; error?: string }) {
  return error ? (
    <span id={id + "-error"} role="alert" className="hint">
      {error}
    </span>
  ) : null;
}
type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
};
export function Field({ label, error, ...props }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input {...props} id={id} {...described(id, error)} />
      <Hint id={id} error={error} />
    </div>
  );
}

function formatPhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (!digits) return "";
  if (/^[78]/.test(digits)) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  return (
    "+7" +
    (digits ? " (" + digits.slice(0, 3) : "") +
    (digits.length > 3 ? ") " + digits.slice(3, 6) : "") +
    (digits.length > 6 ? "-" + digits.slice(6, 8) : "") +
    (digits.length > 8 ? "-" + digits.slice(8) : "")
  );
}
export function PhoneField({
  initial,
  ...props
}: {
  initial?: string;
  name: string;
  error?: string;
  required?: boolean;
}) {
  return (
    <Field
      label="Телефон"
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      defaultValue={formatPhone(initial || "")}
      placeholder="+7 (900) 123-45-67"
      {...props}
      onInput={(e) => {
        const input = e.currentTarget;
        const raw = input.value;
        const caret = input.selectionStart ?? raw.length;
        const right = raw.slice(caret).replace(/\D/g, "").length;
        const masked = formatPhone(raw);
        if (masked === raw) return;
        input.value = masked;
        let pos = masked.length;
        for (let n = right; n > 0 && pos;) if (/\d/.test(masked[--pos])) n--;
        input.setSelectionRange(pos, pos);
      }}
      onKeyDown={(e) => {
        const el = e.currentTarget;
        const pos = el.selectionStart || 0;
        if (e.key === "Backspace" && pos === el.selectionEnd && pos > 0) {
          let start = pos - 1;
          while (start > 0 && /\D/.test(el.value[start])) start--;
          el.setSelectionRange(start, pos);
        }
      }}
    />
  );
}
export function EmailField(props: { name: string; error?: string }) {
  const [warning, warn] = useState("");
  const draft = useRef("");
  const invalid = /[^a-zA-Z0-9._%+@'-]/;
  const alphabet = "Используйте латинские буквы и цифры без пробелов";
  return (
    <Field
      {...props}
      label="Электронная почта"
      type="email"
      autoComplete="email"
      inputMode="email"
      required
      placeholder="name@example.ru"
      autoCapitalize="none"
      spellCheck={false}
      error={warning || props.error}
      onBeforeInput={(e) => {
        if (e.data && invalid.test(e.data)) {
          e.preventDefault();
          warn(alphabet);
        }
      }}
      onInput={(e) => {
        const el = e.currentTarget;
        const raw = el.value;
        if (invalid.test(raw) || raw.indexOf("@") !== raw.lastIndexOf("@")) {
          // Reject the whole edit. Removing characters from a pasted address could change the recipient.
          el.value = draft.current;
          warn(
            invalid.test(raw)
              ? alphabet
              : "В адресе может быть только один знак @",
          );
          return;
        }
        draft.current = raw;
        warn("");
      }}
      onBlur={() => warn("")}
    />
  );
}
