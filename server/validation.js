import { z } from "zod";
import { photoNames } from "./photos.js";

// Both the browser and the API validate the submitted values with these rules.
export const label = z
  .string()
  .trim()
  .min(1, "Заполните поле")
  .max(100, "Введите не больше 100 символов");
export const number = z.number().int().positive();
const name = z
  .string()
  .trim()
  .min(1, "Введите имя")
  .max(100, "Сократите имя до 100 символов");
const email = z
  .string()
  .trim()
  .min(1, "Введите электронную почту")
  .max(200, "Введите не больше 200 символов")
  .refine(
    (v) => v.includes("@"),
    "Добавьте @ и домен, например name@example.ru",
  )
  .refine((v) => !v.startsWith("@"), "Введите имя перед @")
  .refine((v) => !v.endsWith("@"), "Укажите домен после @, например example.ru")
  .pipe(
    z.string().email("Проверьте адрес. Пример — name@example.ru").toLowerCase(),
  );
const password = z
  .string()
  .min(1, "Введите пароль")
  .min(8, "Введите не менее 8 символов")
  .max(128, "Пароль не должен превышать 128 символов");
const phone = z
  .string({ required_error: "Введите номер телефона" })
  .trim()
  .min(1, "Введите номер телефона")
  .max(30, "Номер слишком длинный")
  .superRefine((v, ctx) => {
    if (!v) return;
    const count = v.replace(/\D/g, "").length - 1;
    if (!/^(?:\+?7|8)[\d ()-]*$/.test(v) || count > 10)
      ctx.addIssue({
        code: "custom",
        message: "Укажите номер в формате +7 (900) 123-45-67",
      });
    else if (count < 10)
      ctx.addIssue({
        code: "custom",
        message: `После +7 нужно 10 цифр. Введено ${count} из 10.`,
      });
  });
export const auth = {
  login: z.object({ email, password }),
  register: z.object({ name, phone, email, password }),
  forgot: z.object({ email }),
  reset: z.object({ password }),
};
export const address = z
  .string()
  .trim()
  .min(1, "Укажите город, улицу и дом")
  .min(5, "Слишком короткий адрес. Укажите город, улицу и дом.")
  .max(300, "Сократите адрес до 300 символов");
const requiredPart = (message, max) =>
  z
    .string({ required_error: message })
    .trim()
    .min(1, message)
    .max(max, `Введите не больше ${max} символов`);
export const addressForm = z.object({
  city: requiredPart("Укажите город", 100),
  street: requiredPart("Укажите улицу", 120),
  house: requiredPart("Укажите номер дома", 40),
  entrance: z
    .string()
    .trim()
    .max(15, "Введите не больше 15 символов")
    .default(""),
  floor: z.string().trim().max(10, "Введите не больше 10 символов").default(""),
  intercom: z
    .string()
    .trim()
    .max(30, "Введите не больше 30 символов")
    .default(""),
  apartment: z
    .string()
    .trim()
    .max(25, "Введите не больше 25 символов")
    .default(""),
});
export const addressKeys = Object.keys(addressForm.shape);
export function formatAddress({
  city,
  street,
  house,
  entrance,
  floor,
  intercom,
  apartment,
}) {
  const building = /^(?:д\.|дом\s)/i.test(house) ? house : "д. " + house;
  const flat = /^(?:кв\.|квартира\s)/i.test(apartment)
    ? apartment
    : "кв. " + apartment;
  return [
    city,
    street,
    building,
    entrance &&
      (/^подъезд\s/i.test(entrance) ? entrance : "подъезд " + entrance),
    apartment && flat,
    floor && "этаж " + floor,
    intercom && "код домофона " + intercom,
  ]
    .filter(Boolean)
    .join(", ");
}
export const profile = z.object({
  name,
  phone: z.union([z.literal(""), phone]),
  addresses: z
    .array(address)
    .max(15, "Можно сохранить до 15 адресов")
    .optional(),
});
export const checkout = z
  .object({
    key: z.string().uuid(),
    name: z
      .string()
      .trim()
      .min(1, "Введите имя получателя")
      .max(100, "Сократите имя до 100 символов"),
    phone,
    method: z.enum(["online", "receipt"]),
    delivery: z.boolean(),
    courier_comment: z.string().trim().max(300, "До 300 символов").default(""),
    address: z.unknown(),
    items: z.array(
      z.object({
        id: number,
        qty: number,
        price: number,
        engraving: z.string().trim().max(30, "До 30 символов").optional(),
      }),
    ),
  })
  .superRefine((data, ctx) => {
    if (!data.delivery) return;
    if (typeof data.address === "string") {
      const result = address.safeParse(data.address);
      if (!result.success)
        ctx.addIssue({
          code: "custom",
          path: ["address"],
          message: result.error.issues[0].message,
        });
      return;
    }
    const result = addressForm.safeParse(data.address ?? {});
    if (!result.success)
      for (const issue of result.error.issues) ctx.addIssue(issue);
  });
export const product = z.object({
  code: label.regex(
    /^[A-Za-z0-9-]+$/,
    "Используйте латинские буквы, цифры и дефис",
  ),
  name: label,
  category: label,
  metal: label,
  fineness: label,
  description: z.string().max(800, "Сократите описание до 800 символов"),
  tile: z
    .number()
    .int()
    .min(0)
    .max(photoNames.length - 1),
  gem: label,
  active: z.boolean(),
  variants: z
    .array(
      z.object({
        id: number.optional(),
        size: label,
        price: z
          .number({ invalid_type_error: "Введите цену" })
          .int("Укажите цену с точностью до копейки")
          .min(1, "Цена должна быть от 0,01 ₽")
          .max(2000000000, "Цена не выше 20 000 000 ₽"),
        on_hand: z
          .number({ invalid_type_error: "Укажите остаток" })
          .int("Укажите целое число")
          .min(0, "Остаток не может быть отрицательным")
          .max(100000, "Не больше 100 000 шт."),
        active: z.boolean(),
      }),
    )
    .min(1)
    .max(50, "Можно добавить до 50 размеров")
    .superRefine((variants, ctx) => {
      const seen = new Set();
      variants.forEach(({ size }, i) => {
        if (seen.has(size))
          ctx.addIssue({
            code: "custom",
            path: [i, "size"],
            message: "Этот размер уже указан",
          });
        seen.add(size);
      });
    }),
});
export const statusForm = z.object({
  status: z.string().trim().min(1, "Выберите следующий статус").max(100),
});
export function fieldErrors(error) {
  /** @type {Record<string, string>} */
  const fields = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!key || Object.hasOwn(fields, key)) continue;
    fields[key] = /[а-яё]/i.test(issue.message)
      ? issue.message
      : "Укажите корректное значение";
  }
  return fields;
}
