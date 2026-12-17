import { readFileSync } from "node:fs";
import { yandexFor } from "./yandex.js";
import { backup } from "./backup.js";
import nodemailer from "nodemailer";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { migrate, query } from "./db.js";
import { expire } from "./orders.js";
import { pathToFileURL } from "node:url";
const smtp = process.env.SMTP_URL ? new URL(process.env.SMTP_URL) : null;
if (smtp) {
  smtp.searchParams.set("requireTLS", "true");
  smtp.searchParams.set("connectionTimeout", "15000");
  smtp.searchParams.set("socketTimeout", "30000");
}
const mail = smtp ? nodemailer.createTransport(smtp.href) : null;
export async function dispatch() {
  const [n] =
    await query(`update notifications set next_attempt=now()+interval '3 minutes',attempts=attempts+1 where id=(
 select id from notifications where sent_at is null and next_attempt<=now() order by id limit 1 for update skip locked) returning *`);
  if (!n) return false;
  try {
    const external = yandexFor(n.recipient, n.queued_at);
    const sender = external?.mail || mail;
    if (sender) {
      const body = n.body
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replace(
          /https?:\/\/[^\s]+\/#\/reset\/[a-f0-9]{64}/g,
          (url) =>
            `<br><br><a style="color:white;background:#204d3d;padding:12px 18px;border-radius:8px;display:inline-block" href="${url}">Изменить пароль</a>`,
        );
      await sender.sendMail({
        from: external?.from || process.env.MAIL_FROM || "shop@example.test",
        html: `<div lang="ru" style="max-width:520px;margin:auto;padding:28px;background:#fcfbf8;color:#204d3d;font:16px/1.6 Arial"><img src="cid:logo@uvelirka" width="170" alt="Uvelirka"><p>${body}</p><small>Учебный магазин Uvelirka</small></div>`,
        attachments: [
          {
            filename: "uvelirka.png",
            content: readFileSync(
              new URL("../brand/uvelirka.png", import.meta.url),
            ),
            cid: "logo@uvelirka",
          },
        ],
        to: n.recipient,
        subject: n.subject,
        text: n.body,
      });
    } else {
      await mkdir(".data/mail", { recursive: true, mode: 0o700 });
      await writeFile(
        ".data/mail/" + n.id + ".txt",
        [n.recipient, n.subject, n.body].join("\n"),
        { mode: 0o600 },
      );
    }
    await query(
      "update notifications set sent_at=now(),body=case when subject like 'Восстановление%' then 'Ссылка отправлена' else body end where id=$1",
      [n.id],
    );
  } catch (e) {
    console.error("Не удалось отправить письмо", n.id, e.code);
  }
  return true;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await migrate();
  if (process.env.AUTO_BACKUP === "1") {
    const save = () =>
      backup().catch((e) =>
        console.error("Ошибка резервного копирования", e.message),
      );
    save();
    setInterval(save, 3600000);
  }
  for (;;) {
    try {
      await expire();
      if (await dispatch()) continue;
    } catch (e) {
      console.error(e.message);
    }
    await delay(2000);
  }
}
