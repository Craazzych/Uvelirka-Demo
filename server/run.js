import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
const bundled = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node",
);
const node =
  Number(process.versions.node.split(".")[0]) >= 22
    ? process.execPath
    : bundled;
if (!existsSync(node))
  throw new Error("Для запуска нужен Node.js 22.13+ или 24");
const child = spawn(node, process.argv.slice(2), { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
