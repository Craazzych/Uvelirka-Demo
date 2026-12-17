import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
export function pgTool(name, args) {
  const bin =
    process.env.PG_BIN ||
    (existsSync("/Library/PostgreSQL/17/bin/postgres")
      ? "/Library/PostgreSQL/17/bin"
      : "");
  return new Promise((resolve, reject) => {
    const child = spawn(join(bin, name), args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(Error(name + " завершился с кодом " + code)),
    );
  });
}
export async function backup() {
  const dir = ".data/backups";
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, new Date().toISOString().slice(0, 10) + ".dump");
  if (!existsSync(file)) {
    const tmp = file + "." + process.pid;
    await pgTool("pg_dump", ["-Fc", "-f", tmp]);
    await rename(tmp, file);
  }
  return file;
}
