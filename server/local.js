import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

export function localDB(data = resolve(".data/postgres")) {
  const bin =
    process.env.PG_BIN ||
    (existsSync("/Library/PostgreSQL/17/bin/postgres")
      ? "/Library/PostgreSQL/17/bin"
      : "");
  const run = (cmd, args) =>
    execFileSync(join(bin, cmd), args, { stdio: "inherit" });
  function connect(socket, port = "5432") {
    Object.assign(process.env, {
      PGHOST: socket,
      PGPORT: port,
      PGUSER: "uvelirka",
      PGDATABASE: "postgres",
      DEMO: "1",
      AUTO_BACKUP: "1",
    });
    delete process.env.DATABASE_URL;
  }
  // PostgreSQL may have survived an interrupted terminal session.
  const pidFile = join(data, "postmaster.pid");
  if (
    existsSync(pidFile) &&
    spawnSync(join(bin, "pg_ctl"), ["-D", data, "status"]).status === 0
  ) {
    const [, directory, , port, socket] = readFileSync(pidFile, "utf8").split(
      "\n",
    );
    if (
      !socket?.startsWith("/") ||
      realpathSync(directory) !== realpathSync(data)
    ) {
      throw new Error(
        "Не удалось подтвердить каталог локальной базы Uvelirka.",
      );
    }
    run("pg_isready", [
      "-h",
      socket,
      "-p",
      port,
      "-U",
      "uvelirka",
      "-d",
      "postgres",
    ]);
    connect(socket, port);
    console.log("Подключились к работающей базе Uvelirka.");
    // This process did not start the cluster, so it must not stop it.
    return () => {};
  }
  if (!existsSync(join(data, "PG_VERSION"))) {
    mkdirSync(data, { recursive: true, mode: 0o700 });
    run("initdb", [
      "-D",
      data,
      "-U",
      "uvelirka",
      "-A",
      "trust",
      "--locale=C",
      "-E",
      "UTF8",
      "--no-instructions",
    ]);
  }
  // Socket directory is private to the current OS user. TCP is disabled.
  const socket = mkdtempSync(join(tmpdir(), "uv-"));
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    join(data, "server.log"),
    "-o",
    "-c listen_addresses='' -p 5432 -k " + socket,
    "-w",
    "start",
  ]);
  connect(socket);
  return () => {
    run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmdirSync(socket);
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const inbox = resolve(".data/mailpit");
  const binary = process.env.MAILPIT_BIN || join(inbox, "mailpit");
  const useMailpit =
    !process.env.SMTP_URL &&
    !process.env.DATABASE_URL &&
    (process.env.MAILPIT_BIN || existsSync(binary));
  if (useMailpit) execFileSync("sh", ["scripts/mailpit-cert.sh", inbox]);
  const stop = process.env.DATABASE_URL ? () => {} : localDB();
  const children = [];
  let closing = false;
  function close(code) {
    if (closing) return;
    closing = true;
    for (const child of children) child.kill();
    stop();
    process.exit(code);
  }
  process.on("SIGINT", () => close(0));
  process.on("SIGTERM", () => close(0));
  process.on("SIGHUP", () => close(0));
  function launch(program, args, extra = {}) {
    const child = spawn(program, args, {
      stdio: "inherit",
      env: { ...process.env, ...extra },
    });
    children.push(child);
    child.on("error", (e) => {
      console.error(e.message);
      close(1);
    });
    child.on("exit", (code) => close(code ?? 1));
  }
  const mailEnv =
    !process.env.SMTP_URL && !process.env.DATABASE_URL
      ? { UV_LOCAL_MAIL: "1" }
      : {};
  if (useMailpit) {
    const cert = join(inbox, "smtp.crt");
    launch(binary, [
      "--listen",
      "127.0.0.1:8025",
      "--smtp",
      "127.0.0.1:1025",
      "--smtp-tls-cert",
      cert,
      "--smtp-tls-key",
      join(inbox, "smtp.key"),
      "--smtp-require-starttls",
      "--disable-version-check",
      "--database",
      join(inbox, "inbox.db"),
    ]);
    mailEnv.SMTP_URL = "smtp://127.0.0.1:1025";
    mailEnv.NODE_EXTRA_CA_CERTS = cert;
    console.log("Почта Uvelirka · http://127.0.0.1:8025/");
  }
  launch(process.execPath, ["server/main.js"]);
  if (!process.env.DATABASE_URL)
    launch(process.execPath, ["server/monitor.js"], {
      MONITOR_URL: "http://127.0.0.1:" + (process.env.PORT || 4173),
    });
  launch(process.execPath, ["server/worker.js"], mailEnv);
}
