import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { installTask, readSnapshots, takeSnapshot, taskInstalled, uninstallTask } from "./tracker.mjs";
import { applyUpdate, checkForUpdates, readPluginMeta } from "./updater.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const APP_URI = "ui://gflow-studio/app.html";
const CREDIT_CARD_URI = "ui://gflow-studio/credit-card.html";

const APP_HTML_PATH = process.env.GFLOW_STUDIO_HTML || path.join(__dirname, "dist", "app.html");
const CREDIT_CARD_HTML_PATH =
  process.env.GFLOW_CREDIT_CARD_HTML || path.join(__dirname, "dist", "credit-card.html");

function parseDataDirArg() {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith("--data_dir=")) {
      return arg.slice("--data_dir=".length);
    }
  }
  return path.join(__dirname, "data");
}

const DATA_DIR = parseDataDirArg();
const LEDGER_PATH = path.join(DATA_DIR, "credit-ledger.json");
const STUDIO_CACHE_PATH = path.join(DATA_DIR, "studio-cache.json");

const DASHBOARD_CACHE_TTL_MS = 45_000;
const CREDIT_CACHE_TTL_MS = 45_000;

let cachedCliVersion = null;
let cachedPluginMeta = null;
let cachedDashboard = null;
let cachedDashboardAt = 0;
let inFlightDashboardRefresh = null;
const creditCache = new Map();

async function readLedger() {
  try {
    const raw = await fs.readFile(LEDGER_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      snapshots: parsed.snapshots && typeof parsed.snapshots === "object" ? parsed.snapshots : {},
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return { snapshots: {}, history: [] };
  }
}

async function writeLedger(ledger) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(LEDGER_PATH, JSON.stringify(ledger, null, 2), "utf8");
}

async function runGflow(args, timeoutMs = 20000) {
  try {
    const { stdout, stderr } = await execFileAsync("gflow", args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PYTHONIOENCODING: "utf-8", COLUMNS: "200" },
    });
    return { ok: true, stdout: stdout || "", stderr: stderr || "", code: 0 };
  } catch (err) {
    return {
      ok: false,
      stdout: err.stdout || "",
      stderr: err.stderr || err.message || "",
      code: typeof err.code === "number" ? err.code : 1,
    };
  }
}

function parseNdjson(text) {
  const rows = [];
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.startsWith("{")) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // ignore non-JSON lines
    }
  }
  return rows;
}

function parseJsonSafe(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const firstBrace = trimmed.indexOf("{");
    const firstBracket = trimmed.indexOf("[");
    const idx =
      firstBrace === -1
        ? firstBracket
        : firstBracket === -1
          ? firstBrace
          : Math.min(firstBrace, firstBracket);
    if (idx >= 0) {
      try {
        return JSON.parse(trimmed.slice(idx));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function getProfileRoot() {
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(localAppData, "ffroliva", "gflow-cli");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "ffroliva", "gflow-cli");
  }
  return path.join(os.homedir(), ".local", "share", "ffroliva", "gflow-cli");
}

async function fetchProfileCredits(profileName, { force = false } = {}) {
  const cacheKey = String(profileName || "__default__");
  if (!force) {
    const cached = creditCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < CREDIT_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const args = ["credits", "user", "--json"];
  if (profileName) args.push("--profile", profileName);
  const res = await runGflow(args, 15000);
  const parsed = parseJsonSafe(res.stdout);
  let result;
  if (res.ok && parsed && typeof parsed === "object") {
    result = {
      ok: parsed.status === "ok" || typeof parsed.credits === "number",
      profile: String(parsed.profile || profileName || ""),
      email: String(parsed.email || ""),
      authenticated: Boolean(parsed.authenticated),
      credits: typeof parsed.credits === "number" ? parsed.credits : null,
      subscriptionCredits:
        typeof parsed.subscription_credits === "number" ? parsed.subscription_credits : null,
      error: parsed.status && parsed.status !== "ok" ? String(parsed.error || parsed.status) : null,
    };
  } else {
    result = {
      ok: false,
      profile: String(profileName || ""),
      email: "",
      authenticated: false,
      credits: null,
      subscriptionCredits: null,
      error: (res.stderr || res.stdout || "Unable to read credits").trim(),
    };
  }

  if (result.ok) {
    creditCache.set(cacheKey, { data: result, cachedAt: Date.now() });
    if (result.profile && result.profile !== cacheKey) {
      creditCache.set(result.profile, { data: result, cachedAt: Date.now() });
    }
  }
  return result;
}

async function listProfiles(includeCredits = true, { forceCredits = false } = {}) {
  let profiles = [];
  const jsonRes = await runGflow(["auth", "list", "--json"], 10000);
  if (jsonRes.ok) {
    const parsed = parseJsonSafe(jsonRes.stdout);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.profiles)
        ? parsed.profiles
        : null;
    if (list) {
      profiles = list.map((p) => ({
        name: String(p.name || p.profile || ""),
        account: String(p.account || p.email || p.google_account || ""),
        isDefault: Boolean(p.is_default ?? p.default),
        sessionPresent: Boolean(p.session_present ?? p.cookies_present ?? p.session === "present"),
        lastUsed: String(p.last_used || p.last_used_at || ""),
        dir: String(p.profile_dir || p.dir || ""),
        credits: null,
        subscriptionCredits: null,
        creditsError: null,
      }));
    }
  }

  if (profiles.length === 0) {
    const root = getProfileRoot();
    const textRes = await runGflow(["auth", "list"], 10000);
    const rawTable = textRes.stdout || "";
    try {
      const entries = await fs.readdir(root, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory() || !ent.name.startsWith("profile_")) continue;
        const name = ent.name.slice("profile_".length);
        const dir = path.join(root, ent.name);
        let sessionPresent = false;
        try {
          await fs.access(path.join(dir, "Default", "Network", "Cookies"));
          sessionPresent = true;
        } catch {
          sessionPresent = false;
        }
        const isDefault =
          rawTable.includes("●") &&
          rawTable
            .split(/\r?\n/)
            .some((line) => line.includes("●") && line.includes(name.slice(0, 8)));
        profiles.push({
          name,
          account: "",
          isDefault,
          sessionPresent,
          lastUsed: "",
          dir,
          credits: null,
          subscriptionCredits: null,
          creditsError: null,
        });
      }
    } catch {
      // ignore
    }
  }

  if (includeCredits && profiles.length > 0) {
    const creditResults = await Promise.all(
      profiles.map((p) =>
        p.sessionPresent ? fetchProfileCredits(p.name, { force: forceCredits }) : Promise.resolve(null)
      )
    );
    profiles = profiles.map((p, i) => {
      const cr = creditResults[i];
      if (!cr) return p;
      return {
        ...p,
        account: p.account || cr.email || "",
        credits: cr.credits,
        subscriptionCredits: cr.subscriptionCredits ?? null,
        creditsError: cr.ok ? null : cr.error,
      };
    });
  }

  return profiles;
}

async function getCliVersion() {
  if (cachedCliVersion) return cachedCliVersion;
  const verRes = await runGflow(["--version"], 8000);
  const versionMatch = (verRes.stdout || "").match(/(\d+\.\d+\.\d+[^\s]*)/);
  const version = versionMatch ? versionMatch[1] : (verRes.stdout || "unknown").trim();
  if (version && version !== "unknown") cachedCliVersion = version;
  return version;
}

async function getCachedPluginMeta() {
  if (cachedPluginMeta) return cachedPluginMeta;
  cachedPluginMeta = await readPluginMeta();
  return cachedPluginMeta;
}

async function readDashboardDiskCache() {
  try {
    const raw = await fs.readFile(STUDIO_CACHE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.profiles)) {
      return parsed;
    }
  } catch {
    // ignore missing or corrupt cache
  }
  return null;
}

async function writeDashboardDiskCache(data) {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(STUDIO_CACHE_PATH, JSON.stringify(data), "utf8");
  } catch {
    // best-effort disk cache
  }
}

const ACTIVITY_PATH = path.join(DATA_DIR, "google-activity.json");
const SETTINGS_PATH = path.join(DATA_DIR, "usage-settings.json");
const DEFAULT_SETTINGS = {
  language: "vi",
  defaultTab: "overview",
  compactLayout: false,
  autoCheckUpdate: true,
  updateChannel: "stable",
  updateCheckIntervalHours: 12,
  lowCreditThreshold: 500,
  trackerMinutes: 10,
};

async function readStore() {
  try {
    const parsed = JSON.parse(await fs.readFile(ACTIVITY_PATH, "utf8"));
    return {
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      meta: parsed.meta && typeof parsed.meta === "object" ? parsed.meta : {},
    };
  } catch {
    return { entries: [], meta: {} };
  }
}

async function readActivity() {
  return (await readStore()).entries;
}

async function writeStore(entries, meta) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(ACTIVITY_PATH, JSON.stringify({ entries, meta }), "utf8");
}

// CSV columns: iso_timestamp,type,amount  (header optional). Type "flow" or "ai".
function parseActivityCsv(csv) {
  const rows = [];
  for (const line of String(csv || "").split(/\r?\n/)) {
    const m = line.trim().match(/^"?(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)"?\s*,\s*"?([^",]*)"?\s*,\s*"?(-?\d+)"?/);
    if (!m) continue;
    const t = new Date(m[1].endsWith("Z") || /[+-]\d\d:\d\d$/.test(m[1]) ? m[1] : m[1] + "Z");
    if (Number.isNaN(t.getTime())) continue;
    const kind = /flow/i.test(m[2]) ? "flow" : "ai";
    rows.push({ t: t.toISOString(), k: kind, n: Number(m[3]) });
  }
  return rows;
}

async function readSettings() {
  try {
    const parsed = JSON.parse(await fs.readFile(SETTINGS_PATH, "utf8"));
    const labels = parsed.labels && typeof parsed.labels === "object" ? parsed.labels : {};
    const rawSettings = parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {};
    return {
      labels,
      settings: { ...DEFAULT_SETTINGS, ...rawSettings },
    };
  } catch {
    return { labels: {}, settings: { ...DEFAULT_SETTINGS } };
  }
}

async function writeSettingsFile({ labels, settings }) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(SETTINGS_PATH, JSON.stringify({ labels, settings }, null, 2), "utf8");
}

function computeProfileSpendMetrics(profile, { googleEntries, trackerSnapshots, ledgerHistory, now }) {
  const emailLower = profile.account ? profile.account.toLowerCase() : "";
  const startOfTodayDate = new Date(now);
  startOfTodayDate.setHours(0, 0, 0, 0);
  const startOfToday = startOfTodayDate.getTime();
  const cutoff7d = now - 7 * 86_400_000;
  const cutoff30d = now - 30 * 86_400_000;

  const sumEvents = (events) => {
    let spentToday = 0;
    let spent7d = 0;
    let spent30d = 0;
    let spentTotal = 0;
    for (const ev of events) {
      if (!(ev.amount > 0)) continue;
      spentTotal += ev.amount;
      if (Number.isFinite(ev.ts)) {
        if (ev.ts >= startOfToday) spentToday += ev.amount;
        if (ev.ts >= cutoff7d) spent7d += ev.amount;
        if (ev.ts >= cutoff30d) spent30d += ev.amount;
      }
    }
    return { spentToday, spent7d, spent30d, spentTotal };
  };

  // 1. Prefer Google One activity store (matched by email or profile name)
  const gEvents = [];
  for (const e of googleEntries) {
    if (e.k !== "flow" || typeof e.n !== "number" || e.n >= 0) continue;
    const acc = String(e.a || "");
    if ((emailLower && acc.toLowerCase() === emailLower) || acc === profile.name) {
      gEvents.push({ ts: Date.parse(e.t || ""), amount: -e.n });
    }
  }

  let metrics;
  if (gEvents.length > 0) {
    metrics = sumEvents(gEvents);
  } else {
    // 2. Fallback to tracker balance drops
    const snaps = trackerSnapshots
      .filter((r) => {
        if (typeof r.c !== "number") return false;
        const rEmail = r.e ? String(r.e).toLowerCase() : "";
        return r.p === profile.name || (emailLower && rEmail === emailLower);
      })
      .map((r) => ({ ts: Date.parse(r.t || ""), c: r.c }))
      .filter((r) => Number.isFinite(r.ts))
      .sort((a, b) => a.ts - b.ts);

    const drops = [];
    for (let i = 1; i < snaps.length; i++) {
      const diff = snaps[i - 1].c - snaps[i].c;
      if (diff > 0) {
        drops.push({ ts: snaps[i].ts, amount: diff });
      }
    }

    if (drops.length > 0) {
      metrics = sumEvents(drops);
    } else {
      // 3. Fallback to local ledger history
      const lEvents = [];
      for (const h of ledgerHistory) {
        if (typeof h.creditsUsed !== "number" || h.creditsUsed <= 0) continue;
        const hEmail = h.email ? String(h.email).toLowerCase() : "";
        if (h.profile === profile.name || (emailLower && hEmail === emailLower)) {
          lEvents.push({ ts: Date.parse(h.timestamp || ""), amount: h.creditsUsed });
        }
      }
      metrics = sumEvents(lEvents);
    }
  }

  const avgDailySpent =
    metrics.spent7d > 0
      ? Math.round(metrics.spent7d / 7)
      : metrics.spent30d > 0
        ? Math.round(metrics.spent30d / 30)
        : 0;
  const estimatedDaysLeft =
    typeof profile.credits === "number" && avgDailySpent > 0
      ? Math.round((profile.credits / avgDailySpent) * 10) / 10
      : null;
  const cycleTotal =
    typeof profile.subscriptionCredits === "number" && profile.subscriptionCredits > 0
      ? profile.subscriptionCredits
      : typeof profile.credits === "number"
        ? profile.credits + metrics.spent30d
        : null;

  return {
    ...profile,
    spentToday: metrics.spentToday,
    spent7d: metrics.spent7d,
    spent30d: metrics.spent30d,
    spentTotal: metrics.spentTotal,
    avgDailySpent,
    estimatedDaysLeft,
    cycleTotal,
  };
}

async function getDashboardData(limit = 25, { forceCredits = false } = {}) {
  const [
    pluginMeta,
    version,
    rawProfiles,
    statsRes,
    videosRes,
    imagesRes,
    ledger,
    store,
    trackerSnapshots,
    settingsData,
  ] = await Promise.all([
    getCachedPluginMeta(),
    getCliVersion(),
    listProfiles(true, { forceCredits }),
    runGflow(["data", "stats", "--json"], 10000),
    runGflow(["data", "list", "videos", "--limit", String(limit), "--json"], 12000),
    runGflow(["data", "list", "images", "--limit", String(limit), "--json"], 12000),
    readLedger(),
    readStore(),
    readSnapshots(DATA_DIR),
    readSettings(),
  ]);

  const now = Date.now();
  const profiles = rawProfiles.map((p) =>
    computeProfileSpendMetrics(p, {
      googleEntries: store.entries,
      trackerSnapshots,
      ledgerHistory: ledger.history,
      now,
    })
  );

  const statsJson = statsRes.ok ? parseJsonSafe(statsRes.stdout) : null;
  const videos = parseNdjson(videosRes.stdout);
  const images = parseNdjson(imagesRes.stdout);
  const defaultObj = profiles.find((p) => p.isDefault) || profiles[0] || null;
  const defaultProfile = defaultObj?.name || "";
  const defaultCredits = defaultObj?.credits ?? null;
  const totalPoolCredits = profiles.reduce(
    (sum, p) => (typeof p.credits === "number" ? sum + p.credits : sum),
    0
  );
  const totalSpentTracked = ledger.history.reduce(
    (sum, h) => (typeof h.creditsUsed === "number" ? sum + h.creditsUsed : sum),
    0
  );

  const hydrateMedia = async (items, kind) =>
    Promise.all(
      items.map(async (item) => {
        let fileExists = false;
        if (item.local_path) {
          try {
            await fs.access(item.local_path);
            fileExists = true;
          } catch {
            fileExists = false;
          }
        }
        return {
          kind,
          media_id: item.media_id || "",
          profile: item.profile || "",
          project_id: item.project_id || "",
          prompt: item.prompt || "",
          aspect: item.aspect || "",
          model: item.model || "",
          duration: item.duration ?? null,
          created_at: item.created_at || "",
          local_path: item.local_path || null,
          file_exists: fileExists,
          status: item.status || "",
        };
      })
    );

  const [hydratedVideos, hydratedImages] = await Promise.all([
    hydrateMedia(videos, "video"),
    hydrateMedia(images, "image"),
  ]);

  const payload = {
    pluginVersion: pluginMeta.version,
    version,
    defaultProfile,
    defaultCredits,
    totalPoolCredits,
    totalSpentTracked,
    profiles,
    creditHistory: ledger.history.slice(0, 200),
    settings: settingsData.settings,
    stats: statsJson,
    videos: hydratedVideos,
    images: hydratedImages,
    updatedAt: new Date().toISOString(),
  };

  cachedDashboard = payload;
  cachedDashboardAt = Date.now();
  void writeDashboardDiskCache(payload);
  return payload;
}

function refreshDashboardInBackground(limit = 40, { forceCredits = false } = {}) {
  if (inFlightDashboardRefresh) return inFlightDashboardRefresh;
  inFlightDashboardRefresh = getDashboardData(limit, { forceCredits })
    .catch(() => null)
    .finally(() => {
      inFlightDashboardRefresh = null;
    });
  return inFlightDashboardRefresh;
}

async function getFastDashboardData() {
  if (cachedDashboard) {
    const stale = Date.now() - cachedDashboardAt > DASHBOARD_CACHE_TTL_MS;
    return { ...cachedDashboard, stale };
  }

  const [diskCache, settingsData] = await Promise.all([readDashboardDiskCache(), readSettings()]);
  if (diskCache) {
    const hydratedCache = {
      ...diskCache,
      creditHistory: Array.isArray(diskCache.creditHistory) ? diskCache.creditHistory.slice(0, 200) : [],
      settings: diskCache.settings ? { ...DEFAULT_SETTINGS, ...diskCache.settings } : settingsData.settings,
    };
    cachedDashboard = hydratedCache;
    const diskTs = Date.parse(hydratedCache.updatedAt || "");
    cachedDashboardAt = Number.isFinite(diskTs) ? diskTs : 0;
    return { ...hydratedCache, stale: true };
  }

  const [pluginMeta, ledger] = await Promise.all([getCachedPluginMeta(), readLedger()]);
  const totalSpentTracked = ledger.history.reduce(
    (sum, h) => (typeof h.creditsUsed === "number" ? sum + h.creditsUsed : sum),
    0
  );
  return {
    pluginVersion: pluginMeta.version,
    version: cachedCliVersion || "loading...",
    defaultProfile: "",
    defaultCredits: null,
    totalPoolCredits: 0,
    totalSpentTracked,
    profiles: [],
    creditHistory: ledger.history.slice(0, 200),
    settings: settingsData.settings,
    stats: null,
    videos: [],
    images: [],
    updatedAt: "",
    stale: true,
  };
}

const pluginMeta = await readPluginMeta();

const server = new McpServer(
  {
    name: "gflow-studio",
    version: pluginMeta.version,
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  }
);

server.registerResource(
  "gflow-studio-app",
  APP_URI,
  {
    title: "GFlow Studio",
    description:
      "Interactive Google Flow Studio dashboard for profiles, live credits, generation composer, and local catalog.",
    mimeType: "text/html;profile=mcp-app",
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = await fs.readFile(APP_HTML_PATH, "utf8");
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: "text/html;profile=mcp-app",
          text: html,
        },
      ],
    };
  }
);

server.registerResource(
  "gflow-credit-card",
  CREDIT_CARD_URI,
  {
    title: "GFlow Credit Report Card",
    description: "Compact inline chat card displaying Google Flow credit consumption and remaining balance.",
    mimeType: "text/html;profile=mcp-app",
    _meta: {
      ui: {
        prefersBorder: false,
      },
      "com.google.antigravity/ui": {
        scrollable: false,
      },
    },
  },
  async () => {
    const html = await fs.readFile(CREDIT_CARD_HTML_PATH, "utf8");
    return {
      contents: [
        {
          uri: CREDIT_CARD_URI,
          mimeType: "text/html;profile=mcp-app",
          text: html,
        },
      ],
    };
  }
);

server.registerTool(
  "open_gflow_studio",
  {
    title: "GFlow Studio",
    description:
      "Open the interactive GFlow Studio UI to inspect/switch/add Google Flow accounts, monitor live credits and consumption history, browse local media generations, and compose prompts.",
    inputSchema: {
      tab: z.enum(["overview", "requests", "accounts", "generations", "generate", "film", "usage", "pricing", "settings"]).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      "com.google.antigravity/ui": {
        entrypoints: [
          { type: "aux_pane", title: "GFlow Studio", hideFloatingComposer: true },
          { type: "global", title: "GFlow Studio" },
        ],
      },
    },
  },
  async ({ tab, limit } = {}) => {
    const data = await getFastDashboardData();
    if (data.stale) {
      void refreshDashboardInBackground(limit || 40);
    }
    const creditStr =
      typeof data.defaultCredits === "number"
        ? `${data.defaultCredits.toLocaleString("en-US")} credits`
        : "syncing credits";
    const summary = [
      `GFlow Studio ready (gflow v${data.version}).`,
      `Active profile: ${data.defaultProfile || "none"} (${creditStr}).`,
      `Accounts: ${data.profiles.length} (pool: ${data.totalPoolCredits.toLocaleString("en-US")} credits). Catalog: ${data.videos.length} videos, ${data.images.length} images.`,
    ].join(" ");
    return {
      content: [{ type: "text", text: summary }],
      structuredContent: {
        initialTab: tab || "accounts",
        ...data,
      },
    };
  }
);

server.registerTool(
  "gflow_credit_report",
  {
    title: "Google Flow Credit Report",
    description:
      "Check Google Flow remaining credits and report credits consumed by a video/image generation or edit right inside the chat UI. Call with phase='before' prior to generating/editing, and phase='after' right after completing the operation to calculate exact credits spent.",
    inputSchema: {
      profile: z.string().optional().describe("Profile name; defaults to active gflow profile."),
      phase: z
        .enum(["check", "before", "after"])
        .optional()
        .describe("'before' snapshots balance before generation; 'after' computes delta consumed since snapshot; 'check' reports current balance."),
      action: z
        .string()
        .optional()
        .describe("Short label of the operation, e.g. 'video i2v', 'video edit', 'video extend', 'image t2i'."),
      model: z.string().optional().describe("Model used, e.g. 'veo_lite_lp', 'omni-1.2-flash', 'nano2'."),
      note: z.string().optional().describe("Optional clip filename or job note."),
    },
    _meta: {
      ui: {
        resourceUri: CREDIT_CARD_URI,
      },
    },
  },
  async ({ profile, phase = "check", action = "", model = "", note = "" } = {}) => {
    const creditInfo = await fetchProfileCredits(profile);
    const ledger = await readLedger();
    const profKey = creditInfo.profile || profile || "default";
    const prevSnap = ledger.snapshots[profKey] || null;
    const nowIso = new Date().toISOString();

    let creditsBefore = prevSnap && typeof prevSnap.credits === "number" ? prevSnap.credits : null;
    let creditsUsed = null;

    if (phase === "before") {
      if (typeof creditInfo.credits === "number") {
        ledger.snapshots[profKey] = {
          credits: creditInfo.credits,
          email: creditInfo.email,
          action,
          model,
          timestamp: nowIso,
        };
        await writeLedger(ledger);
      }
      creditsBefore = creditInfo.credits;
      creditsUsed = 0;
    } else if (phase === "after") {
      if (typeof creditInfo.credits === "number" && typeof creditsBefore === "number") {
        creditsUsed = Math.max(0, creditsBefore - creditInfo.credits);
      }
      if (typeof creditInfo.credits === "number") {
        const entry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowIso,
          profile: profKey,
          email: creditInfo.email,
          action: action || "video/image generation",
          model: model || "",
          note: note || "",
          creditsBefore,
          creditsAfter: creditInfo.credits,
          creditsUsed,
        };
        ledger.history.unshift(entry);
        ledger.history = ledger.history.slice(0, 500);
        // Update snapshot to latest balance so consecutive calls stay accurate
        ledger.snapshots[profKey] = {
          credits: creditInfo.credits,
          email: creditInfo.email,
          action: "",
          model: "",
          timestamp: nowIso,
        };
        await writeLedger(ledger);
      }
    } else if (phase === "check") {
      if (typeof creditInfo.credits === "number" && !prevSnap) {
        ledger.snapshots[profKey] = {
          credits: creditInfo.credits,
          email: creditInfo.email,
          action: "",
          model: "",
          timestamp: nowIso,
        };
        await writeLedger(ledger);
      }
    }

    const totalRecentUsed = ledger.history
      .filter((h) => h.profile === profKey && typeof h.creditsUsed === "number")
      .slice(0, 20)
      .reduce((sum, h) => sum + h.creditsUsed, 0);

    const remainingText =
      typeof creditInfo.credits === "number"
        ? `${creditInfo.credits.toLocaleString("en-US")} credits`
        : `unavailable (${creditInfo.error || "check auth"})`;

    const usedText =
      phase === "after" && typeof creditsUsed === "number"
        ? `Used: -${creditsUsed.toLocaleString("en-US")} credits`
        : phase === "before"
          ? "Snapshot saved before generation"
          : "Balance check";

    const textSummary = [
      `[Google Flow Credits]`,
      `Account: ${creditInfo.email || profKey} (${profKey})`,
      action || model ? `Task: ${[action, model].filter(Boolean).join(" · ")}` : null,
      usedText,
      `Remaining: ${remainingText}`,
    ]
      .filter(Boolean)
      .join(" | ");

    return {
      content: [{ type: "text", text: textSummary }],
      structuredContent: {
        ok: creditInfo.ok,
        phase,
        profile: profKey,
        email: creditInfo.email,
        action,
        model,
        note,
        creditsBefore,
        creditsRemaining: creditInfo.credits,
        creditsUsed,
        totalRecentUsed,
        recentHistory: ledger.history.filter((h) => h.profile === profKey).slice(0, 5),
        error: creditInfo.error,
        updatedAt: nowIso,
      },
    };
  }
);

server.registerTool(
  "app_refresh_dashboard",
  {
    title: "Refresh GFlow Studio dashboard",
    description: "Reload profiles, live credits, stats, and catalog for GFlow Studio UI.",
    inputSchema: {
      limit: z.number().int().min(1).max(100).optional(),
    },
    _meta: {
      ui: {
        visibility: ["app"],
      },
    },
  },
  async ({ limit } = {}) => {
    const data = await getDashboardData(limit || 40, { forceCredits: true });
    return {
      content: [{ type: "text", text: `Refreshed at ${data.updatedAt}` }],
      structuredContent: { ...data, stale: false },
    };
  }
);

server.registerTool(
  "app_switch_profile",
  {
    title: "Switch default Google Flow profile",
    description: "Run gflow auth use <profile> and return updated dashboard.",
    inputSchema: {
      profile: z.string().min(1),
    },
    _meta: {
      ui: {
        visibility: ["app"],
      },
    },
  },
  async ({ profile }) => {
    const res = await runGflow(["auth", "use", profile], 10000);
    const data = await getDashboardData(25);
    return {
      content: [
        {
          type: "text",
          text: res.ok
            ? `Default profile switched to ${profile}.`
            : `Failed to switch profile: ${res.stderr || res.stdout}`,
        },
      ],
      structuredContent: {
        ok: res.ok,
        message: (res.stdout || res.stderr || "").trim(),
        ...data,
      },
    };
  }
);

server.registerTool(
  "app_check_auth",
  {
    title: "Verify Google Flow profile session",
    description: "Run gflow auth status --profile <profile> to verify active session.",
    inputSchema: {
      profile: z.string().min(1),
    },
    _meta: {
      ui: {
        visibility: ["app"],
      },
    },
  },
  async ({ profile }) => {
    const [res, cr] = await Promise.all([
      runGflow(["auth", "status", "--profile", profile], 60000),
      fetchProfileCredits(profile),
    ]);
    const output = `${res.stdout}\n${res.stderr}`.trim();
    const verifiedMatch = output.match(/verified as\s+([^\s.]+@[^\s.]+(?:\.[^\s.]+)+)/i);
    return {
      content: [{ type: "text", text: output || (res.ok ? "Session verified." : "Check failed.") }],
      structuredContent: {
        ok: res.ok,
        profile,
        verifiedEmail: verifiedMatch ? verifiedMatch[1] : cr.email || null,
        credits: cr.credits,
        output,
      },
    };
  }
);

server.registerTool(
  "app_refresh_credit_card",
  {
    title: "Refresh inline credit card",
    description: "Re-fetch live credits for the inline credit card UI.",
    inputSchema: {
      profile: z.string().optional(),
    },
    _meta: {
      ui: {
        visibility: ["app"],
      },
    },
  },
  async ({ profile } = {}) => {
    const creditInfo = await fetchProfileCredits(profile);
    const ledger = await readLedger();
    const profKey = creditInfo.profile || profile || "default";
    return {
      content: [
        {
          type: "text",
          text:
            typeof creditInfo.credits === "number"
              ? `${profKey}: ${creditInfo.credits} credits`
              : `Unable to fetch credits`,
        },
      ],
      structuredContent: {
        ok: creditInfo.ok,
        phase: "check",
        profile: profKey,
        email: creditInfo.email,
        creditsRemaining: creditInfo.credits,
        recentHistory: ledger.history.filter((h) => h.profile === profKey).slice(0, 5),
        error: creditInfo.error,
        updatedAt: new Date().toISOString(),
      },
    };
  }
);

server.registerTool(
  "app_add_account",
  {
    title: "Add Google Flow account via Chrome login",
    description:
      "Launch Chrome interactive sign-in for a new or existing Google Flow profile, then refresh dashboard.",
    inputSchema: {
      profile: z.string().min(1).regex(/^[a-zA-Z0-9._-]+$/, "Profile name must be letters, digits, ., _, or -"),
      account: z.string().optional(),
      setDefault: z.boolean().optional(),
    },
    _meta: {
      ui: {
        visibility: ["app"],
      },
    },
  },
  async ({ profile, account, setDefault }) => {
    const args = ["auth", "login", "--profile", profile, "--browser", "chrome"];
    if (account && account.trim()) {
      args.push("--account", account.trim());
    }
    const res = await runGflow(args, 300000);
    if (res.ok && setDefault) {
      await runGflow(["auth", "use", profile], 10000);
    }
    const data = await getDashboardData(40);
    return {
      content: [
        {
          type: "text",
          text: res.ok
            ? `Added & verified account for profile ${profile}.`
            : `Sign-in failed: ${(res.stderr || res.stdout || "").trim()}`,
        },
      ],
      structuredContent: {
        ok: res.ok,
        message: (res.stdout || res.stderr || "").trim(),
        ...data,
      },
    };
  }
);

server.registerTool(
  "app_remove_account",
  {
    title: "Remove Google Flow profile session",
    description: "Run gflow auth logout --profile <profile> --yes and refresh dashboard.",
    inputSchema: {
      profile: z.string().min(1),
    },
    _meta: {
      ui: {
        visibility: ["app"],
      },
    },
  },
  async ({ profile }) => {
    const res = await runGflow(["auth", "logout", "--profile", profile, "--yes"], 15000);
    const data = await getDashboardData(40);
    return {
      content: [
        {
          type: "text",
          text: res.ok
            ? `Removed profile ${profile}.`
            : `Failed to remove profile: ${(res.stderr || res.stdout || "").trim()}`,
        },
      ],
      structuredContent: {
        ok: res.ok,
        message: (res.stdout || res.stderr || "").trim(),
        ...data,
      },
    };
  }
);

// ---- background balance tracker (also runnable from Task Scheduler via tracker.mjs) ----
const initialSettingsData = await readSettings();
const TRACK_MINUTES = Number(process.env.GFLOW_TRACK_MINUTES ?? initialSettingsData.settings.trackerMinutes ?? 10);
let trackerState = { running: false, minutes: TRACK_MINUTES, lastAt: null, lastOk: null, lastError: null, lastWritten: 0 };
let trackerTimer = null;
async function runTrackerOnce() {
  const r = await takeSnapshot(DATA_DIR);
  trackerState = { ...trackerState, lastAt: new Date().toISOString(), lastOk: r.ok, lastError: r.ok ? null : r.error, lastWritten: r.written };
  return r;
}
function configureTracker(minutes, { runInitial = false } = {}) {
  if (trackerTimer) {
    clearInterval(trackerTimer);
    trackerTimer = null;
  }
  const m = Number.isFinite(Number(minutes)) ? Math.max(0, Math.round(Number(minutes))) : 0;
  trackerState = { ...trackerState, minutes: m, running: m > 0 };
  if (m > 0) {
    if (runInitial) {
      setTimeout(() => runTrackerOnce().catch(() => {}), 15000);
    }
    trackerTimer = setInterval(() => runTrackerOnce().catch(() => {}), m * 60000);
    trackerTimer.unref?.();
  }
}
configureTracker(TRACK_MINUTES, { runInitial: true });

async function usagePayload(extra = {}) {
  const [store, ledger, settingsData] = await Promise.all([readStore(), readLedger(), readSettings()]);
  const entries = store.entries;
  const accounts = [...new Set(entries.map((e) => e.a))].sort();
  return {
    google: entries.filter((e) => e.k === "flow"),
    accounts,
    meta: store.meta,
    tracker: (await readSnapshots(DATA_DIR)).map((r) => ({ t: r.t, p: r.p, e: r.e, c: r.c })),
    labels: settingsData.labels,
    ledger: (ledger.history || []).slice(0, 500).map((h) => ({
      t: h.timestamp,
      profile: h.profile,
      used: h.creditsUsed,
      action: h.action,
      model: h.model,
      note: h.note,
    })),
    ...extra,
  };
}

server.registerTool(
  "app_tracker_status",
  {
    title: "Balance tracker status",
    description: "Status of the background credit-balance tracker and the optional scheduled task.",
    inputSchema: { action: z.enum(["status", "now", "install", "uninstall"]).default("status"), minutes: z.number().int().min(5).max(240).optional() },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ action, minutes }) => {
    let message = "";
    if (action === "now") {
      const r = await runTrackerOnce();
      message = r.ok ? `Snapshot taken (${r.written} change(s) recorded).` : `Snapshot failed: ${r.error}`;
    } else if (action === "install") {
      message = (await installTask(DATA_DIR, minutes || 15)).message;
    } else if (action === "uninstall") {
      message = (await uninstallTask()).message;
    }
    const data = await usagePayload();
    return {
      content: [{ type: "text", text: message || "ok" }],
      structuredContent: { ...data, ok: true, message, trackerStatus: { ...trackerState, scheduled: await taskInstalled() } },
    };
  }
);

server.registerTool(
  "app_usage_settings_set",
  {
    title: "Save cost to model labels",
    description: "Save the credit-amount to model-label mapping used by the Usage breakdown.",
    inputSchema: { labels: z.record(z.string().max(80)) },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ labels }) => {
    const clean = {};
    for (const [k, v] of Object.entries(labels)) if (/^\d+$/.test(k) && String(v).trim()) clean[k] = String(v).trim();
    const existing = await readSettings();
    await writeSettingsFile({ labels: clean, settings: existing.settings });
    const data = await usagePayload();
    return { content: [{ type: "text", text: "Saved." }], structuredContent: { ...data, ok: true, message: "Labels saved." } };
  }
);

server.registerTool(
  "app_get_settings",
  {
    title: "Get GFlow Studio settings",
    description: "Return saved GFlow Studio preferences and defaults.",
    inputSchema: {},
    _meta: { ui: { visibility: ["app"] } },
  },
  async () => {
    const { settings } = await readSettings();
    return {
      content: [{ type: "text", text: "Settings loaded." }],
      structuredContent: { ok: true, settings },
    };
  }
);

server.registerTool(
  "app_save_settings",
  {
    title: "Save GFlow Studio settings",
    description: "Persist partial GFlow Studio settings while preserving existing settings and usage labels.",
    inputSchema: {
      settings: z.object({
        language: z.string().min(2).max(16).optional(),
        defaultTab: z.enum(["overview", "generations", "accounts", "generate", "film", "usage"]).optional(),
        compactLayout: z.boolean().optional(),
        autoCheckUpdate: z.boolean().optional(),
        updateChannel: z.enum(["stable", "beta"]).optional(),
        updateCheckIntervalHours: z.number().int().min(1).max(168).optional(),
        lowCreditThreshold: z.number().int().min(0).max(1_000_000).optional(),
        trackerMinutes: z.number().int().min(0).max(240).optional(),
      }),
    },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ settings }) => {
    const existing = await readSettings();
    const nextSettings = { ...existing.settings, ...settings };
    await writeSettingsFile({ labels: existing.labels, settings: nextSettings });
    if (
      settings.trackerMinutes !== undefined &&
      settings.trackerMinutes !== existing.settings.trackerMinutes &&
      !process.env.GFLOW_TRACK_MINUTES
    ) {
      configureTracker(nextSettings.trackerMinutes);
    }
    if (cachedDashboard) {
      cachedDashboard = { ...cachedDashboard, settings: nextSettings };
    }
    return {
      content: [{ type: "text", text: "Settings saved." }],
      structuredContent: { ok: true, settings: nextSettings },
    };
  }
);

server.registerTool(
  "app_usage_get",
  {
    title: "Load credit usage data",
    description: "Return imported Google One activity entries (account-wide) and the local credit ledger (this machine only).",
    inputSchema: {},
    _meta: { ui: { visibility: ["app"] } },
  },
  async () => {
    const data = await usagePayload();
    return { content: [{ type: "text", text: `${data.google.length} Flow entries, ${data.ledger.length} local ledger rows.` }], structuredContent: data };
  }
);

server.registerTool(
  "app_usage_import",
  {
    title: "Import Google One activity CSV",
    description: "Import CSV (iso_timestamp,type,amount) copied from one.google.com activity for one account label. Re-importing replaces that account's entries within the imported date range.",
    inputSchema: {
      account: z.string().min(1).max(120),
      csv: z.string().min(1).max(5_000_000),
    },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ account, csv }) => {
    const rows = parseActivityCsv(csv);
    if (rows.length === 0) {
      const data = await usagePayload({ ok: false });
      return { content: [{ type: "text", text: "No valid rows found. Expected lines like 2026-12-24T09:30:17+07:00,Google Flow credits,-9" }], structuredContent: { ...data, ok: false, message: "No valid rows found in the CSV." } };
    }
    const totalMatch = String(csv).match(/^#\s*total\s*=\s*(\d+)/m);
    const times = rows.map((r) => r.t).sort();
    const lo = times[0];
    const hi = times[times.length - 1];
    const store = await readStore();
    const kept = store.entries.filter((e) => !(e.a === account && e.t >= lo && e.t <= hi));
    const merged = kept.concat(rows.map((r) => ({ a: account, ...r })));
    const have = merged.filter((e) => e.a === account).length;
    store.meta[account] = { expected: totalMatch ? Number(totalMatch[1]) : null, have, importedAt: new Date().toISOString() };
    await writeStore(merged, store.meta);
    const flow = rows.filter((r) => r.k === "flow");
    const data = await usagePayload();
    return {
      content: [{ type: "text", text: `Imported ${rows.length} rows (${flow.length} Flow) for ${account}, ${lo.slice(0, 10)} to ${hi.slice(0, 10)}.` }],
      structuredContent: { ...data, ok: true, message: `Imported ${rows.length} rows (${flow.length} Flow) for ${account}: ${lo.slice(0, 10)} to ${hi.slice(0, 10)}.` },
    };
  }
);

server.registerTool(
  "app_usage_clear",
  {
    title: "Clear imported activity for an account",
    description: "Delete imported Google One activity entries for one account label.",
    inputSchema: { account: z.string().min(1) },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ account }) => {
    const store = await readStore();
    delete store.meta[account];
    await writeStore(store.entries.filter((e) => e.a !== account), store.meta);
    const data = await usagePayload();
    return { content: [{ type: "text", text: `Cleared ${account}.` }], structuredContent: { ...data, ok: true, message: `Cleared ${account}.` } };
  }
);

server.registerTool(
  "app_check_update",
  {
    title: "Check for GFlow Studio plugin updates",
    description: "Check GitHub Releases for a newer version of GFlow Studio.",
    inputSchema: {
      force: z.boolean().optional(),
      channel: z.enum(["stable", "beta"]).optional(),
    },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ force, channel } = {}) => {
    const { settings } = await readSettings();
    const info = await checkForUpdates({
      dataDir: DATA_DIR,
      force: Boolean(force),
      channel: channel || settings.updateChannel || "stable",
      intervalHours: settings.updateCheckIntervalHours ?? 12,
    });
    return {
      content: [{ type: "text", text: `Update status: ${info.status}` }],
      structuredContent: info,
    };
  }
);

server.registerTool(
  "app_apply_update",
  {
    title: "Install latest GFlow Studio update",
    description: "Download, verify, and install the latest GFlow Studio release from GitHub.",
    inputSchema: {
      expectedVersion: z.string().optional(),
    },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ expectedVersion } = {}) => {
    const { settings } = await readSettings();
    const res = await applyUpdate({
      dataDir: DATA_DIR,
      expectedVersion,
      channel: settings.updateChannel || "stable",
    });
    return {
      content: [{ type: "text", text: res.message || res.status }],
      structuredContent: res,
    };
  }
);

// ---- Exporter script served by the server (never stale) + copied to the OS clipboard from here ----
const SNIPPET_PATH = path.join(__dirname, "google-one-export.snippet");

function cutoffExpr(cutoff) {
  if (cutoff === "all") return "null";
  if (cutoff === "30d") return "new Date(Date.now() - 30 * 86400000)";
  if (cutoff === "90d") return "new Date(Date.now() - 90 * 86400000)";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(cutoff || ""));
  if (m) return `new Date(${Number(m[1])}, ${Number(m[2]) - 1}, ${Number(m[3])})`;
  return "new Date(new Date().getFullYear(), new Date().getMonth(), 1)"; // month
}

async function buildExporterScript(cutoff) {
  const src = (await fs.readFile(SNIPPET_PATH, "utf8")).replace(/^\uFEFF/, "");
  return src.replace(/const CUTOFF = .*; \/\/ @cutoff/, `const CUTOFF = ${cutoffExpr(cutoff)}; // @cutoff`);
}

async function copyToClipboard(text) {
  try {
    if (process.platform === "win32") {
      const tmp = path.join(os.tmpdir(), `gflow-exporter-${process.pid}.js`);
      await fs.writeFile(tmp, text, "utf8");
      await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", `Get-Content -Raw -Encoding UTF8 -LiteralPath '${tmp.replace(/'/g, "''")}' | Set-Clipboard`],
        { timeout: 15000, windowsHide: true }
      );
      await fs.rm(tmp, { force: true });
      return true;
    }
    if (process.platform === "darwin") {
      await new Promise((resolve, reject) => {
        const p = execFile("pbcopy", [], (e) => (e ? reject(e) : resolve()));
        p.stdin.end(text);
      });
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

server.registerTool(
  "app_usage_script",
  {
    title: "Get exporter script and copy it to the clipboard",
    description: "Return the Google One activity exporter script with the chosen cutoff (month | 30d | 90d | all | YYYY-MM-DD) and copy it to the computer clipboard.",
    inputSchema: { cutoff: z.string().default("month") },
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ cutoff }) => {
    const text = await buildExporterScript(cutoff);
    const copied = await copyToClipboard(text);
    return {
      content: [{ type: "text", text: copied ? "Script copied to clipboard." : "Script ready (clipboard copy failed)." }],
      structuredContent: { text, copied, length: text.length },
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
setTimeout(() => {
  void refreshDashboardInBackground(40);
}, 50).unref();
