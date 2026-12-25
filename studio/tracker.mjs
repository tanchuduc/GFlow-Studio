// Balance tracker: records Google Flow credit balances over time (no browser, spends no credits).
// Used in two ways:
//   1) imported by server.mjs, which snapshots every GFLOW_TRACK_MINUTES (default 10) while the plugin runs;
//   2) run standalone, e.g. from Task Scheduler / cron, so tracking continues when the app is closed:
//        node tracker.mjs --data_dir=<dir> --once
//        node tracker.mjs --data_dir=<dir> --install [--minutes=15]     (Windows Task Scheduler)
//        node tracker.mjs --data_dir=<dir> --uninstall
// Cross-platform: needs only Node and the `gflow` CLI on PATH. Stores nothing outside <data_dir>/balance-log.ndjson.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const TASK_NAME = "GFlowStudioBalanceTracker";
const HEARTBEAT_MS = 6 * 3600 * 1000; // write an unchanged balance at least this often

export const logPath = (dataDir) => path.join(dataDir, "balance-log.ndjson");

async function readLines(dataDir) {
  try {
    const raw = await fs.readFile(logPath(dataDir), "utf8");
    const rows = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.startsWith("{")) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        /* skip corrupt line */
      }
    }
    return rows;
  } catch {
    return [];
  }
}

export async function readSnapshots(dataDir) {
  return readLines(dataDir); // [{t, p, e, c}]
}

export async function takeSnapshot(dataDir) {
  let stdout = "";
  try {
    ({ stdout } = await execFileAsync("gflow", ["credits", "list", "--json"], {
      timeout: 120000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    }));
  } catch (err) {
    return { ok: false, written: 0, error: String(err?.stderr || err?.message || err).slice(0, 300) };
  }
  let parsed;
  try {
    const i = stdout.indexOf("{");
    parsed = JSON.parse(stdout.slice(i));
  } catch {
    return { ok: false, written: 0, error: "Could not parse gflow credits output" };
  }
  const profiles = Array.isArray(parsed?.profiles) ? parsed.profiles : [];
  const last = new Map();
  for (const r of await readLines(dataDir)) last.set(r.p, r);
  const now = new Date();
  const out = [];
  for (const p of profiles) {
    if (p.status !== "ok" || typeof p.credits !== "number" || !p.profile) continue;
    const prev = last.get(p.profile);
    const changed = !prev || prev.c !== p.credits;
    const stale = prev && now - new Date(prev.t) > HEARTBEAT_MS;
    if (changed || stale) out.push({ t: now.toISOString(), p: p.profile, e: p.email || "", c: p.credits });
  }
  if (out.length) {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.appendFile(logPath(dataDir), out.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  }
  return { ok: true, written: out.length, profiles: profiles.length, at: now.toISOString() };
}

const selfPath = fileURLToPath(import.meta.url);

export async function installTask(dataDir, minutes = 15) {
  if (process.platform !== "win32") {
    return {
      ok: false,
      message: `Add this cron line (crontab -e):\n*/${minutes} * * * * "${process.execPath}" "${selfPath}" --data_dir="${dataDir}" --once`,
    };
  }
  const tr = `conhost.exe --headless "${process.execPath}" "${selfPath}" --data_dir="${dataDir}" --once`;
  try {
    await execFileAsync("schtasks", ["/Create", "/TN", TASK_NAME, "/SC", "MINUTE", "/MO", String(minutes), "/TR", tr, "/F"], { windowsHide: true, timeout: 30000 });
    return { ok: true, message: `Scheduled task "${TASK_NAME}" runs every ${minutes} min (also while the app is closed).` };
  } catch (err) {
    return { ok: false, message: String(err?.stderr || err?.message || err).slice(0, 300) };
  }
}

export async function uninstallTask() {
  if (process.platform !== "win32") return { ok: true, message: "Remove the cron line manually." };
  try {
    await execFileAsync("schtasks", ["/Delete", "/TN", TASK_NAME, "/F"], { windowsHide: true, timeout: 30000 });
    return { ok: true, message: "Scheduled task removed." };
  } catch (err) {
    return { ok: false, message: String(err?.stderr || err?.message || err).slice(0, 300) };
  }
}

export async function taskInstalled() {
  if (process.platform !== "win32") return false;
  try {
    await execFileAsync("schtasks", ["/Query", "/TN", TASK_NAME], { windowsHide: true, timeout: 15000 });
    return true;
  } catch {
    return false;
  }
}

// ---- CLI ----
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name) => {
    const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
  };
  const flag = (name) => process.argv.slice(2).includes(`--${name}`);
  const dataDir = arg("data_dir");
  if (!dataDir && !flag("uninstall")) {
    console.error("Usage: node tracker.mjs --data_dir=<dir> [--once | --install [--minutes=15] | --uninstall]");
    process.exit(2);
  }
  if (flag("install")) console.log(JSON.stringify(await installTask(dataDir, Number(arg("minutes")) || 15)));
  else if (flag("uninstall")) console.log(JSON.stringify(await uninstallTask()));
  else console.log(JSON.stringify(await takeSnapshot(dataDir)));
}
