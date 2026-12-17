import { appendFile, mkdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const dir = ".data/monitor",
  file = dir + "/checks.jsonl";
export async function availability() {
  const rows = (
    await readFile(file, "utf8").catch((e) => {
      if (e.code === "ENOENT") return "";
      throw e;
    })
  )
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    })
    .filter((r) => r.time >= Date.now() - 30 * 86400000);
  const last = rows.at(-1),
    failed = rows.filter((r) => !r.ok).length;
  return {
    last,
    stale: !last || Date.now() - last.time > 100000,
    checks: rows.length,
    failed,
    first: rows[0]?.time,
  };
}
async function probe() {
  const time = Date.now(),
    base = process.env.MONITOR_URL || "http://127.0.0.1:4173";
  let ok = false;
  try {
    const options = { signal: AbortSignal.timeout(8000), redirect: "error" };
    const [home, health] = await Promise.all([
      fetch(base + "/", options),
      fetch(base + "/health", options),
    ]);
    ok =
      home.ok &&
      health.ok &&
      (await home.text()).includes("/app.js") &&
      (await health.json()).ok === true;
  } catch (e) {
    console.error("Проверка сайта", e.cause?.code || e.name);
  }
  await appendFile(
    file,
    JSON.stringify({ time, ok, ms: Date.now() - time }) + "\n",
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await mkdir(dir, { recursive: true });
  const check = () => probe().catch((e) => console.error(e.message));
  setTimeout(() => {
    check();
    setInterval(check, 60000);
  }, 5000);
}
