import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import nodemailer from "nodemailer";
import { pathToFileURL } from "node:url";

const docker = process.env.UV_DOCKER_MAIL === "1";
const config = docker ? "/run/mail-config/yandex.json" : ".data/yandex.json";
const service = "Uvelirka Yandex SMTP";
const valid = (user) =>
  /^[a-z0-9._-]+@(yandex\.ru|ya\.ru|yandex\.com)$/i.test(user);
function transport(user) {
  if (!valid(user)) throw Error("Проверьте адрес Яндекс Почты");
  const pass = docker
    ? readFileSync("/run/uv-mail/password", "utf8").trim()
    : execFileSync(
        "/usr/bin/security",
        ["find-generic-password", "-a", user, "-s", service, "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
  return nodemailer.createTransport({
    host: "smtp.yandex.ru",
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 15000,
    socketTimeout: 30000,
  });
}

export function yandexFor(recipient, queuedAt) {
  if (
    (!docker && process.env.UV_LOCAL_MAIL !== "1") ||
    /\.(test|invalid|example|localhost)$/i.test(recipient)
  )
    return null;
  let settings;
  try {
    settings = JSON.parse(readFileSync(config, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  if (!queuedAt || Date.parse(queuedAt) < settings.enabledAt) return null;
  return {
    from: { name: "Uvelirka", address: settings.user },
    mail: transport(settings.user),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const user = process.argv[2]?.trim().toLowerCase();
  if (!valid(user)) {
    console.error("Проверьте адрес Яндекс Почты.");
    process.exit(1);
  }
  console.log(
    "Введите пароль приложения Яндекса. Символы не отображаются. При повторном запросе введите его ещё раз.",
  );
  try {
    execFileSync(
      "/usr/bin/security",
      ["add-generic-password", "-U", "-a", user, "-s", service, "-w"],
      { stdio: "inherit" },
    );
    await transport(user).verify();
    writeFileSync(
      config + ".tmp",
      JSON.stringify({ user, enabledAt: Date.now() }),
      { mode: 0o600 },
    );
    renameSync(config + ".tmp", config);
    console.log(
      "Яндекс подтвердил вход. Отправитель Uvelirka — " +
        user +
        ". Тестовое письмо не отправлялось.",
    );
  } catch (e) {
    console.error(
      "Настройка не завершена.",
      e.code || "Проверьте пароль приложения и доступ к почтовым программам.",
    );
    process.exitCode = 1;
  }
}
