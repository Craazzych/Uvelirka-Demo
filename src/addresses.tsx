import { useState } from "react";
import { Check, MapPin, Plus, Star } from "lucide-react";
import { addressForm, addressKeys } from "../server/validation.js";
import { AddressSuggest } from "./AddressSuggest";
import { Field, useForm } from "./forms";
import {
  useShop,
  api,
  Message,
  type AddressParts,
  type SavedAddress,
} from "./shared";

type Form = ReturnType<typeof useForm>;
export function addressDraft(saved?: SavedAddress) {
  return {
    parts: saved?.parts ?? {
      city: "",
      street: "",
      house: "",
      entrance: "",
      floor: "",
      intercom: "",
      apartment: "",
    },
    original: saved && !saved.parts ? saved : undefined,
  };
}
type Draft = ReturnType<typeof addressDraft>;

function AddressFields({
  a,
  value,
  setValue,
  autoFocus = false,
}: {
  a: Form;
  value: Draft;
  setValue: (draft: Draft) => void;
  autoFocus?: boolean;
}) {
  function suggest(key: "city" | "street" | "house") {
    return {
      name: key,
      parts: value.parts,
      error: a.errors[key],
      onValue: (text: string, selected: boolean) => {
        const parts = { ...value.parts, [key]: text };
        const reset: string[] = [];
        if (text !== value.parts[key]) {
          if (key === "city") {
            parts.street = "";
            reset.push("street");
          }
          if (key !== "house") {
            parts.house = "";
            reset.push("house");
          }
          parts.entrance = "";
          parts.floor = "";
          parts.intercom = "";
          parts.apartment = "";
          reset.push("entrance", "apartment", "floor", "intercom");
        }
        if (selected) reset.push(key);
        if (reset.length) a.clear(reset);
        setValue({ ...value, parts });
      },
    };
  }
  return (
    <>
      {value.original && (
        <p className="old-address">
          Уточните данные сохранённого адреса
          <br />
          <b>{value.original.address}</b>
        </p>
      )}
      <div className="address-fields">
        <AddressSuggest
          label="Город"
          {...suggest("city")}
          autoFocus={autoFocus}
          placeholder="Москва"
        />
        <AddressSuggest
          label="Улица"
          {...suggest("street")}
          placeholder="Садовая"
        />
        <AddressSuggest
          label="Дом"
          {...suggest("house")}
          placeholder="12А, корп. 2"
        />
        {(
          [
            ["entrance", "Подъезд", 15],
            ["apartment", "Квартира", 25],
            ["floor", "Этаж", 10],
            ["intercom", "Код домофона", 30],
          ] as const
        ).map(([key, label, limit]) => (
          <Field
            key={key}
            label={label}
            {...a.field(key)}
            value={value.parts[key]}
            onChange={(e) =>
              setValue({
                ...value,
                parts: { ...value.parts, [key]: e.target.value },
              })
            }
            placeholder="Необязательно"
            autoComplete="off"
            maxLength={limit}
          />
        ))}
      </div>
    </>
  );
}

export function AddressBook() {
  const { addressBook, refresh } = useShop();
  const a = useForm();
  const [editing, edit] = useState<SavedAddress | "new" | null>(null);
  const [draft, setDraft] = useState(() => addressDraft());
  const [primary, setPrimary] = useState(false);
  const [removing, remove] = useState<number>();
  const [notice, notify] = useState("");
  function start(value: SavedAddress | "new" | null) {
    a.clear();
    edit(value);
    setDraft(addressDraft(value && value !== "new" ? value : undefined));
    setPrimary(false);
    remove(undefined);
    notify("");
  }
  async function save(data: object, message: string) {
    await api("addresses", data);
    await refresh();
    start(null);
    notify(message);
  }
  return (
    <section className="panel fields address-book">
      <h2>Адреса доставки</h2>
      {!addressBook.length && editing === null && (
        <p>Сохраните адрес, чтобы выбрать его при оформлении заказа.</p>
      )}
      {addressBook.map((entry) => (
        <div className="saved-address" key={entry.id}>
          <MapPin size={19} />
          <div>
            {entry.primary && (
              <span className="primary-address">
                <Star size={13} fill="currentColor" />
                Основной
              </span>
            )}
            <p>{entry.address}</p>
            {editing === null &&
              (removing === entry.id ? (
                <div className="actions">
                  <b>Удалить адрес?</b>
                  <button
                    type="button"
                    disabled={a.busy}
                    onClick={() =>
                      a.run(() => save({ remove: entry.id }, "Адрес удалён"))
                    }
                  >
                    Да, удалить
                  </button>
                  <button
                    type="button"
                    disabled={a.busy}
                    onClick={() => start(null)}
                  >
                    Отмена
                  </button>
                </div>
              ) : (
                <div className="actions">
                  {!entry.primary && (
                    <button
                      type="button"
                      disabled={a.busy}
                      onClick={() =>
                        a.run(() =>
                          save(
                            { makePrimary: entry.id },
                            "Основной адрес изменён",
                          ),
                        )
                      }
                    >
                      Сделать основным
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={a.busy}
                    onClick={() => start(entry)}
                  >
                    Изменить
                  </button>
                  <button
                    type="button"
                    disabled={a.busy}
                    onClick={() => {
                      start(null);
                      remove(entry.id);
                    }}
                  >
                    Удалить
                  </button>
                </div>
              ))}
          </div>
        </div>
      ))}
      {editing === null ? (
        addressBook.length < 15 && (
          <button type="button" disabled={a.busy} onClick={() => start("new")}>
            <Plus size={18} />
            Добавить адрес
          </button>
        )
      ) : (
        <form
          className="fields"
          {...a.form(addressForm, (data) =>
            save(
              {
                ...data,
                id: editing === "new" ? undefined : editing.id,
                primary,
              },
              "Адрес сохранён",
            ),
          )}
        >
          <AddressFields a={a} value={draft} setValue={setDraft} autoFocus />
          {addressBook.length > 0 &&
            (editing === "new" || !editing.primary) && (
              <label className="primary-choice">
                <input
                  type="checkbox"
                  checked={primary}
                  onChange={(e) => setPrimary(e.target.checked)}
                />
                Сделать основным
              </label>
            )}
          <div className="actions">
            <button className="btn" disabled={a.busy}>
              Сохранить адрес
            </button>
            <button type="button" disabled={a.busy} onClick={() => start(null)}>
              Отмена
            </button>
          </div>
        </form>
      )}
      <Message error={a.error} />
      {notice && (
        <span className="saved" role="status">
          <Check size={18} />
          {notice}
        </span>
      )}
    </section>
  );
}

export function DeliveryAddress({
  a,
  value,
  setValue,
}: {
  a: Form;
  value: Draft;
  setValue: (value: Draft) => void;
}) {
  const { addressBook, refresh } = useShop();
  const saved = addressBook.find(
    ({ parts }) =>
      parts &&
      (Object.keys(value.parts) as (keyof AddressParts)[]).every(
        (k) => parts[k] === value.parts[k].trim(),
      ),
  );
  return (
    <div className="fields delivery-address">
      {addressBook.length > 0 && (
        <label>
          Сохранённые адреса
          <select
            value={saved?.id ?? value.original?.id ?? ""}
            onChange={(e) => {
              setValue(
                addressDraft(
                  addressBook.find((v) => v.id === Number(e.target.value)),
                ),
              );
              a.clear(addressKeys);
              if (!e.target.value)
                e.target.form
                  ?.querySelector<HTMLInputElement>('[name="city"]')
                  ?.focus();
            }}
          >
            {addressBook.map((v) => (
              <option value={v.id} key={v.id}>
                {v.primary ? "Основной · " : ""}
                {v.address}
              </option>
            ))}
            <option value="">Новый адрес</option>
          </select>
        </label>
      )}
      <AddressFields a={a} value={value} setValue={setValue} />
      {saved ? (
        <span role="status" className="saved">
          <Check size={18} />
          Адрес сохранён в профиле
        </span>
      ) : (
        <button
          type="button"
          disabled={a.busy}
          onClick={(e) =>
            a.submit(
              e.currentTarget.form!,
              addressForm,
              async (parts) => {
                await api("addresses", { ...parts, id: value.original?.id });
                await refresh();
                setValue({ parts, original: undefined });
              },
              undefined,
              addressKeys,
            )
          }
        >
          <MapPin size={18} />
          Сохранить адрес
        </button>
      )}
    </div>
  );
}
