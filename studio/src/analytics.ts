import { t, fmtNum, fmtDateTime } from "./i18n";

export interface AnalyticsCtx {
  esc: (s: unknown) => string;
  render: () => void;
  call: (name: string, args: Record<string, unknown>) => Promise<any>;
  onTabChange?: (tab: string) => void;
}

export interface AnalyticsProfile {
  name: string;
  account: string;
  isDefault?: boolean;
  credits?: number | null;
}

export interface AnalyticsHistoryEntry {
  id?: string;
  timestamp: string;
  profile: string;
  email?: string;
  action?: string;
  model?: string;
  note?: string;
  creditsBefore?: number | null;
  creditsAfter?: number | null;
  creditsUsed?: number | null;
}

export interface AnalyticsMediaItem {
  kind?: "video" | "image";
  media_id?: string;
  profile?: string;
  model?: string;
  duration?: number | null;
  created_at?: string;
  status?: string;
}

export interface AnalyticsState {
  defaultProfile?: string;
  defaultCredits?: number | null;
  totalPoolCredits?: number;
  totalSpentTracked?: number;
  profiles?: AnalyticsProfile[];
  creditHistory?: AnalyticsHistoryEntry[];
  stats?: any;
  videos?: AnalyticsMediaItem[];
  images?: AnalyticsMediaItem[];
  settings?: {
    lowCreditThreshold?: number;
  };
}

export interface AnalyticsUsageData {
  google?: Array<{ a: string; t: string; k: string; n: number }>;
  ledger?: Array<{ t: string; profile: string; used: number | null; action: string; model: string; note: string }>;
  tracker?: Array<{ t: string; p: string; e: string; c: number }>;
  accounts?: string[];
  labels?: Record<string, string>;
}

type PeriodPreset = "today" | "7d" | "30d" | "thismonth" | "all" | "custom";
type DataSource = "combined" | "ledger" | "tracker" | "google";
type HeatmapMode = "credits" | "requests";

let ctx: AnalyticsCtx | null = null;
export function setAnalyticsCtx(c: AnalyticsCtx) {
  ctx = c;
}

let period: PeriodPreset = "30d";
let fromDate = "";
let toDate = "";
let accountFilter = "all";
let dataSource: DataSource = "combined";
let heatmapMode: HeatmapMode = "credits";

function tr(key: string, fallback: string, vars?: Record<string, string | number>): string {
  const res = t(key, vars);
  if (res && res !== key) return res;
  if (!vars) return fallback;
  return fallback.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseYmd(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function getBounds(): [number, number] | null {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const addD = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  switch (period) {
    case "today":
      return [+today, +addD(today, 1)];
    case "7d":
      return [+addD(today, -6), +addD(today, 1)];
    case "30d":
      return [+addD(today, -29), +addD(today, 1)];
    case "thismonth":
      return [+new Date(now.getFullYear(), now.getMonth(), 1), +new Date(now.getFullYear(), now.getMonth() + 1, 1)];
    case "custom": {
      const a = fromDate ? +parseYmd(fromDate) : -Infinity;
      const b = toDate ? +addD(parseYmd(toDate), 1) : Infinity;
      return [a, b];
    }
    case "all":
    default:
      return null;
  }
}

function inRange(iso: string | undefined, bounds: [number, number] | null): boolean {
  if (!iso) return false;
  if (!bounds) return true;
  const ms = +new Date(iso);
  if (Number.isNaN(ms)) return false;
  return ms >= bounds[0] && ms < bounds[1];
}

function matchesAccount(acct: string, profileName?: string, email?: string): boolean {
  if (acct === "all") return true;
  const target = acct.toLowerCase();
  return (
    (profileName && profileName.toLowerCase() === target) ||
    (email && email.toLowerCase() === target)
  ) ? true : false;
}

function normalizeModel(m: string | undefined): string {
  const s = (m || "").trim();
  return s || "unknown";
}

function isFailedStatus(status: string | undefined): boolean {
  const s = (status || "").toLowerCase();
  return s.includes("fail") || s.includes("error") || s.includes("cancel");
}

function isSucceededStatus(status: string | undefined): boolean {
  const s = (status || "").toLowerCase();
  return s === "succeeded" || s === "complete" || s === "completed" || s === "done" || s === "ok";
}

function extractFallbackOutcomes(stats: any): { succeeded: number; failed: number; models: Record<string, number> } {
  const empty = { succeeded: 0, failed: 0, models: {} as Record<string, number> };
  if (!stats || typeof stats !== "object") return empty;
  const stack = [stats];
  let succeeded = 0;
  let failed = 0;
  const models: Record<string, number> = {};
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || typeof cur !== "object") continue;
    if (typeof cur.succeeded === "number") succeeded += cur.succeeded;
    if (typeof cur.failed === "number") failed += cur.failed;
    if (cur.models && typeof cur.models === "object" && !Array.isArray(cur.models)) {
      for (const [k, v] of Object.entries(cur.models)) {
        if (typeof v === "number") models[k] = (models[k] || 0) + v;
      }
    }
    for (const v of Object.values(cur)) {
      if (v && typeof v === "object") stack.push(v);
    }
  }
  return { succeeded, failed, models };
}

function buildSparklineSvg(values: number[], strokeColor: string, fillColor: string): string {
  const pts = values.length >= 2 ? values : [0, values[0] ?? 0];
  const w = 104;
  const h = 32;
  const padY = 4;
  const max = Math.max(...pts, 1);
  const stepX = w / Math.max(pts.length - 1, 1);
  const coords = pts.map((v, i) => {
    const x = i * stepX;
    const y = h - padY - (v / max) * (h - padY * 2);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });
  const linePts = coords.map(([x, y]) => `${x},${y}`).join(" ");
  const areaPts = `0,${h} ${linePts} ${w},${h}`;
  return `
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;overflow:visible;flex-shrink:0">
      <polygon points="${areaPts}" fill="${fillColor}" />
      <polyline points="${linePts}" fill="none" stroke="${strokeColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `;
}

function renderDonutChart(
  entries: Array<[string, number]>,
  centerLabel: string,
  emptyText: string,
  esc: (s: unknown) => string,
  isCredits = false
): string {
  const clean = entries.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = clean.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) {
    return `<div class="pt-empty-sm">${esc(emptyText)}</div>`;
  }
  const colors = ["#f59e0b", "#60a5fa", "#34d399", "#a78bfa", "#f472b6", "#fb7185", "#38bdf8"];
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = clean
    .map(([, val], idx) => {
      const frac = val / total;
      const dash = frac * c;
      const svg = `<circle cx="56" cy="56" r="${r}" fill="none" stroke="${colors[idx % colors.length]}" stroke-width="11" stroke-dasharray="${dash} ${c - dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 56 56)"/>`;
      offset += dash;
      return svg;
    })
    .join("");

  const legend = clean
    .slice(0, 7)
    .map(([name, val], idx) => {
      const pct = ((val / total) * 100).toFixed(1);
      const valStr = isCredits ? `${fmtNum(Math.round(val))} cr` : fmtNum(val);
      return `
        <div class="pt-legend-row">
          <span class="pt-legend-dot" style="background:${colors[idx % colors.length]}"></span>
          <span class="pt-legend-name" title="${esc(name)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(name)}</span>
          <span class="pt-legend-val">${esc(valStr)}</span>
          <span class="pt-legend-pct">${pct}%</span>
        </div>
      `;
    })
    .join("");

  return `
    <div class="pt-donut-wrap">
      <svg width="112" height="112" viewBox="0 0 112 112" style="flex-shrink:0">
        <circle cx="56" cy="56" r="${r}" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="11"/>
        ${arcs}
        <text x="56" y="54" text-anchor="middle" fill="currentColor" font-size="14" font-weight="700">${esc(fmtNum(Math.round(total)))}</text>
        <text x="56" y="69" text-anchor="middle" fill="#9ca3af" font-size="9.5">${esc(centerLabel)}</text>
      </svg>
      <div class="pt-legend">${legend}</div>
    </div>
  `;
}

interface ModelStat {
  model: string;
  requests: number;
  succeeded: number;
  failed: number;
  credits: number;
  wasted: number;
}

export function renderAnalyticsOverview(state: AnalyticsState, usageData?: AnalyticsUsageData | null): string {
  const esc = ctx?.esc ?? ((s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
  const bounds = getBounds();

  const profiles = Array.isArray(state?.profiles) ? state.profiles : [];
  const lowThreshold = typeof state?.settings?.lowCreditThreshold === "number" ? state.settings.lowCreditThreshold : 500;

  // Build account options
  const accountSet = new Set<string>();
  for (const p of profiles) {
    if (p.name) accountSet.add(p.name);
  }
  for (const a of usageData?.accounts || []) {
    if (a) accountSet.add(a);
  }
  for (const h of state?.creditHistory || []) {
    if (h.profile) accountSet.add(h.profile);
  }
  const accountOptions = [...accountSet].sort();

  // Gather media runs (videos + images)
  const allMedia = [...(state?.videos || []), ...(state?.images || [])].filter((m) => {
    if (!inRange(m.created_at, bounds)) return false;
    return matchesAccount(accountFilter, m.profile);
  });

  // Gather credit history + ledger entries
  const historyEntries: AnalyticsHistoryEntry[] = [];
  const seenKeys = new Set<string>();
  for (const h of state?.creditHistory || []) {
    if (!inRange(h.timestamp, bounds)) continue;
    if (!matchesAccount(accountFilter, h.profile, h.email)) continue;
    const key = `${h.timestamp}|${h.profile}|${h.model || ""}|${h.creditsUsed ?? ""}`;
    seenKeys.add(key);
    historyEntries.push(h);
  }
  for (const l of usageData?.ledger || []) {
    if (!inRange(l.t, bounds)) continue;
    if (!matchesAccount(accountFilter, l.profile)) continue;
    const key = `${l.t}|${l.profile}|${l.model || ""}|${l.used ?? ""}`;
    if (seenKeys.has(key)) continue;
    historyEntries.push({
      timestamp: l.t,
      profile: l.profile,
      action: l.action,
      model: l.model,
      note: l.note,
      creditsUsed: l.used,
    });
  }

  // Tracker spend events
  const trackerEvents: Array<{ timestamp: string; profile: string; spent: number }> = [];
  const byTrackerProfile = new Map<string, Array<{ t: string; p: string; e: string; c: number }>>();
  for (const row of usageData?.tracker || []) {
    if (!matchesAccount(accountFilter, row.p, row.e)) continue;
    if (!byTrackerProfile.has(row.p)) byTrackerProfile.set(row.p, []);
    byTrackerProfile.get(row.p)!.push(row);
  }
  for (const rows of byTrackerProfile.values()) {
    rows.sort((a, b) => a.t.localeCompare(b.t));
    for (let i = 1; i < rows.length; i++) {
      const delta = rows[i].c - rows[i - 1].c;
      if (delta < 0 && inRange(rows[i].t, bounds)) {
        trackerEvents.push({ timestamp: rows[i].t, profile: rows[i].p, spent: -delta });
      }
    }
  }

  // Google One activity log spend events
  const googleEvents: Array<{ timestamp: string; account: string; spent: number; kind: string }> = [];
  for (const g of usageData?.google || []) {
    if (!inRange(g.t, bounds)) continue;
    if (!matchesAccount(accountFilter, g.a, g.a)) continue;
    if (g.n < 0) {
      googleEvents.push({ timestamp: g.t, account: g.a, spent: -g.n, kind: g.k });
    }
  }

  // Compute runs & model stats
  const modelMap = new Map<string, ModelStat>();
  const ensureModel = (name: string): ModelStat => {
    const m = normalizeModel(name);
    if (!modelMap.has(m)) {
      modelMap.set(m, { model: m, requests: 0, succeeded: 0, failed: 0, credits: 0, wasted: 0 });
    }
    return modelMap.get(m)!;
  };

  let totalRuns = 0;
  let succeededRuns = 0;
  let failedRuns = 0;

  if (allMedia.length > 0) {
    for (const m of allMedia) {
      const st = ensureModel(m.model);
      st.requests += 1;
      totalRuns += 1;
      if (isFailedStatus(m.status)) {
        st.failed += 1;
        failedRuns += 1;
      } else if (isSucceededStatus(m.status) || !m.status) {
        st.succeeded += 1;
        succeededRuns += 1;
      } else {
        st.succeeded += 1;
        succeededRuns += 1;
      }
    }
  } else if (period === "all" && accountFilter === "all") {
    const fallback = extractFallbackOutcomes(state?.stats);
    succeededRuns = fallback.succeeded;
    failedRuns = fallback.failed;
    totalRuns = succeededRuns + failedRuns;
    for (const [m, count] of Object.entries(fallback.models)) {
      const st = ensureModel(m);
      st.requests += count;
      st.succeeded += count;
    }
  }

  // Add credit spend per model from ledger/history
  let ledgerSpent = 0;
  for (const h of historyEntries) {
    const used = typeof h.creditsUsed === "number" && h.creditsUsed > 0 ? h.creditsUsed : 0;
    const isFailNote = (h.note || "").toLowerCase().includes("fail") || (h.action || "").toLowerCase().includes("fail");
    const st = ensureModel(h.model);
    if (allMedia.length === 0 && (period !== "all" || accountFilter !== "all")) {
      st.requests += 1;
      totalRuns += 1;
      if (isFailNote) {
        st.failed += 1;
        failedRuns += 1;
      } else {
        st.succeeded += 1;
        succeededRuns += 1;
      }
    }
    if (used > 0) {
      st.credits += used;
      ledgerSpent += used;
      if (isFailNote) st.wasted += used;
    }
  }

  // Estimate wasted credits for failed media runs if ledger didn't explicitly tag fail
  for (const st of modelMap.values()) {
    if (st.failed > 0 && st.wasted === 0 && st.credits > 0 && st.requests > 0) {
      st.wasted = Math.round((st.credits / st.requests) * st.failed);
    }
  }

  const trackerSpent = trackerEvents.reduce((s, e) => s + e.spent, 0);
  const googleSpent = googleEvents.reduce((s, e) => s + e.spent, 0);

  let periodSpent = 0;
  if (dataSource === "ledger") {
    periodSpent = ledgerSpent;
  } else if (dataSource === "tracker") {
    periodSpent = trackerSpent;
  } else if (dataSource === "google") {
    periodSpent = googleSpent;
  } else {
    // combined: prefer ledger if present, else max of tracker/google
    periodSpent = ledgerSpent > 0 ? ledgerSpent : Math.max(trackerSpent, googleSpent);
  }

  const avgCrPerGen = totalRuns > 0 ? periodSpent / totalRuns : 0;

  // Build 10-day sparkline buckets (or last N days up to 14)
  const sparkDaysCount = period === "today" ? 7 : period === "7d" ? 7 : 14;
  const now = new Date();
  const sparkKeys: string[] = [];
  for (let i = sparkDaysCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    sparkKeys.push(localDayKey(d));
  }
  const runsByDay = new Map<string, number>();
  const spendByDay = new Map<string, number>();
  for (const k of sparkKeys) {
    runsByDay.set(k, 0);
    spendByDay.set(k, 0);
  }

  for (const m of allMedia) {
    if (!m.created_at) continue;
    const k = localDayKey(new Date(m.created_at));
    if (runsByDay.has(k)) runsByDay.set(k, (runsByDay.get(k) || 0) + 1);
  }
  if (allMedia.length === 0) {
    for (const h of historyEntries) {
      const k = localDayKey(new Date(h.timestamp));
      if (runsByDay.has(k)) runsByDay.set(k, (runsByDay.get(k) || 0) + 1);
    }
  }

  const spendSourceList =
    dataSource === "google"
      ? googleEvents.map((e) => ({ ts: e.timestamp, cr: e.spent }))
      : dataSource === "tracker"
        ? trackerEvents.map((e) => ({ ts: e.timestamp, cr: e.spent }))
        : dataSource === "ledger" || ledgerSpent > 0
          ? historyEntries
              .filter((h) => typeof h.creditsUsed === "number" && h.creditsUsed > 0)
              .map((h) => ({ ts: h.timestamp, cr: h.creditsUsed as number }))
          : (trackerSpent >= googleSpent
              ? trackerEvents.map((e) => ({ ts: e.timestamp, cr: e.spent }))
              : googleEvents.map((e) => ({ ts: e.timestamp, cr: e.spent })));

  for (const ev of spendSourceList) {
    const k = localDayKey(new Date(ev.ts));
    if (spendByDay.has(k)) spendByDay.set(k, (spendByDay.get(k) || 0) + ev.cr);
  }

  const runsSpark = buildSparklineSvg(
    sparkKeys.map((k) => runsByDay.get(k) || 0),
    "#60a5fa",
    "rgba(96,165,250,0.14)"
  );
  const spendSpark = buildSparklineSvg(
    sparkKeys.map((k) => spendByDay.get(k) || 0),
    "#f59e0b",
    "rgba(245,158,11,0.16)"
  );

  // Credits Remaining KPI
  const activeProfileObj = profiles.find((p) => p.isDefault || p.name === state?.defaultProfile);
  const activeCredits =
    accountFilter !== "all"
      ? (profiles.find((p) => p.name === accountFilter || p.account === accountFilter)?.credits ?? state?.defaultCredits ?? null)
      : (activeProfileObj?.credits ?? state?.defaultCredits ?? null);
  const totalPool =
    typeof state?.totalPoolCredits === "number"
      ? state.totalPoolCredits
      : profiles.reduce((s, p) => s + (typeof p.credits === "number" ? p.credits : 0), 0);
  const isLowCredit = typeof activeCredits === "number" && activeCredits < lowThreshold;

  // Heatmap: last 7 days × 6 four-hour blocks
  const heatDays: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    heatDays.push(localDayKey(d));
  }
  const blocks = [
    { label: "00–04", start: 0, end: 4 },
    { label: "04–08", start: 4, end: 8 },
    { label: "08–12", start: 8, end: 12 },
    { label: "12–16", start: 12, end: 16 },
    { label: "16–20", start: 16, end: 20 },
    { label: "20–24", start: 20, end: 24 },
  ];
  const heatGrid = new Map<string, number>();
  if (heatmapMode === "credits") {
    for (const ev of spendSourceList) {
      const d = new Date(ev.ts);
      const dk = localDayKey(d);
      const bk = Math.floor(d.getHours() / 4);
      const cellKey = `${dk}|${bk}`;
      heatGrid.set(cellKey, (heatGrid.get(cellKey) || 0) + ev.cr);
    }
  } else {
    const reqSource = allMedia.length > 0 ? allMedia.map((m) => m.created_at || "") : historyEntries.map((h) => h.timestamp);
    for (const ts of reqSource) {
      if (!ts) continue;
      const d = new Date(ts);
      const dk = localDayKey(d);
      const bk = Math.floor(d.getHours() / 4);
      const cellKey = `${dk}|${bk}`;
      heatGrid.set(cellKey, (heatGrid.get(cellKey) || 0) + 1);
    }
  }
  const maxHeat = Math.max(...heatGrid.values(), 1);

  // Donuts & Model table
  const modelStats = [...modelMap.values()].sort((a, b) => b.credits - a.credits || b.requests - a.requests);
  const totalModelCredits = modelStats.reduce((s, m) => s + m.credits, 0);
  const runEntries: Array<[string, number]> = modelStats.map((m) => [m.model, m.requests]);
  const costEntries: Array<[string, number]> = modelStats.map((m) => [m.model, m.credits]);

  // Smart Cost Optimization Insights
  const insights: Array<{ level: "info" | "warn" | "tip"; text: string; ctaTab?: string; ctaLabel?: string }> = [];
  const topCostModel = modelStats.slice().sort((a, b) => b.credits - a.credits)[0];
  if (topCostModel && topCostModel.credits > 0 && totalModelCredits > 0) {
    const pct = ((topCostModel.credits / totalModelCredits) * 100).toFixed(1);
    insights.push({
      level: "info",
      text: tr(
        "analytics.insightTopModel",
        `Top cost driver: ${topCostModel.model} accounts for ${pct}% of tracked spend (${fmtNum(topCostModel.credits)} cr across ${fmtNum(topCostModel.requests)} runs).`,
        { model: topCostModel.model, pct, credits: fmtNum(topCostModel.credits), runs: fmtNum(topCostModel.requests) }
      ),
    });
  }

  const omniSpend = modelStats
    .filter((m) => m.model.toLowerCase().includes("omni"))
    .reduce((s, m) => s + m.credits, 0);
  if (totalModelCredits > 0 && omniSpend / totalModelCredits > 0.4) {
    const omniPct = ((omniSpend / totalModelCredits) * 100).toFixed(0);
    insights.push({
      level: "tip",
      text: tr(
        "analytics.insightOmniTip",
        `Omni models represent ${omniPct}% of your spend. Test framing & motion prompts with veo_lite_lp (5 cr Ultra / 10 cr Pro) before committing to final Omni renders.`
      ),
    });
  }

  const totalWasted = modelStats.reduce((s, m) => s + m.wasted, 0);
  const highFailModels = modelStats.filter((m) => m.requests > 0 && m.failed / m.requests > 0.15);
  if (highFailModels.length > 0 || totalWasted > 0) {
    const names = highFailModels.map((m) => `${m.model} (${((m.failed / m.requests) * 100).toFixed(0)}% fail)`).join(", ");
    insights.push({
      level: "warn",
      text: tr(
        "analytics.insightWasted",
        `${totalWasted > 0 ? `${fmtNum(totalWasted)} wasted cr on failed runs` : "High failure rate detected"}${names ? ` — ${names}` : ""}. Check Generations or run \`gflow data list\` to recover outputs before retrying.`
      ),
      ctaTab: "generations",
      ctaLabel: tr("analytics.openGenerations", "Check Generations"),
    });
  }

  const lowAccounts = profiles.filter((p) => typeof p.credits === "number" && p.credits < lowThreshold);
  const highAccounts = profiles
    .filter((p) => typeof p.credits === "number" && p.credits >= lowThreshold)
    .sort((a, b) => (b.credits || 0) - (a.credits || 0));
  if (lowAccounts.length > 0) {
    const lowNames = lowAccounts.map((p) => `${p.name} (${fmtNum(p.credits)} cr)`).join(", ");
    const highHint = highAccounts[0]
      ? ` Consider switching to ${highAccounts[0].name} (${fmtNum(highAccounts[0].credits)} cr remaining).`
      : "";
    insights.push({
      level: "warn",
      text: tr("analytics.insightLowAccounts", `Low-credit accounts (<${fmtNum(lowThreshold)} cr): ${lowNames}.${highHint}`),
      ctaTab: "accounts",
      ctaLabel: tr("analytics.manageAccounts", "Switch Account"),
    });
  }

  if (insights.length === 0) {
    insights.push({
      level: "info",
      text: tr("analytics.insightHealthy", "Spend distribution and success rates look healthy. Use the Pricing & Estimator tab to plan multi-clip batches."),
      ctaTab: "pricing",
      ctaLabel: tr("analytics.openPricing", "Open Estimator"),
    });
  }

  return `
    <div class="pt-filter-bar" style="background:var(--color-background-secondary,#191919);border:1px solid var(--color-border-primary,rgba(255,255,255,0.09));border-radius:14px;padding:10px 14px;margin-bottom:14px">
      <div class="pt-pill-group" role="group" aria-label="Period">
        ${(["today", "7d", "30d", "thismonth", "all", "custom"] as PeriodPreset[])
          .map((p) => {
            const labels: Record<PeriodPreset, string> = {
              today: tr("analytics.today", "Today"),
              "7d": "7D",
              "30d": "30D",
              thismonth: tr("analytics.thisMonth", "This Month"),
              all: tr("analytics.all", "All"),
              custom: tr("analytics.custom", "Custom"),
            };
            return `<button class="pt-pill-tab ${period === p ? "active" : ""}" data-ana-period="${p}">${esc(labels[p])}</button>`;
          })
          .join("")}
      </div>

      ${
        period === "custom"
          ? `<div style="display:flex;align-items:center;gap:6px">
              <input type="date" class="pt-select-sm" data-ana-from value="${esc(fromDate)}" />
              <span class="pt-muted">→</span>
              <input type="date" class="pt-select-sm" data-ana-to value="${esc(toDate)}" />
            </div>`
          : ""
      }

      <select class="pt-select-sm" data-ana-account style="margin-left:auto">
        <option value="all" ${accountFilter === "all" ? "selected" : ""}>${esc(tr("analytics.allAccounts", "All Accounts"))}</option>
        ${accountOptions
          .map((a) => `<option value="${esc(a)}" ${accountFilter === a ? "selected" : ""}>${esc(a)}</option>`)
          .join("")}
      </select>

      <select class="pt-select-sm" data-ana-source>
        <option value="combined" ${dataSource === "combined" ? "selected" : ""}>${esc(tr("analytics.srcCombined", "Source: Combined"))}</option>
        <option value="ledger" ${dataSource === "ledger" ? "selected" : ""}>${esc(tr("analytics.srcLedger", "Source: Local Ledger"))}</option>
        <option value="tracker" ${dataSource === "tracker" ? "selected" : ""}>${esc(tr("analytics.srcTracker", "Source: Auto-Tracker"))}</option>
        <option value="google" ${dataSource === "google" ? "selected" : ""}>${esc(tr("analytics.srcGoogle", "Source: Google Log"))}</option>
      </select>
    </div>

    <div class="pt-kpi-grid">
      <div class="pt-card pt-kpi-card">
        <div class="pt-kpi-top">
          <span class="pt-kpi-label">${esc(tr("analytics.generations", "Generations"))}</span>
          <span class="pt-kpi-badge">⇄</span>
        </div>
        <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:8px">
          <div class="pt-kpi-val">${esc(fmtNum(totalRuns))}</div>
          ${runsSpark}
        </div>
        <div class="pt-kpi-sub">
          <span class="ok-txt">● ${esc(fmtNum(succeededRuns))} ${esc(tr("analytics.success", "Success"))}</span>
          <span class="err-txt">● ${esc(fmtNum(failedRuns))} ${esc(tr("analytics.failed", "Failed"))}</span>
        </div>
      </div>

      <div class="pt-card pt-kpi-card">
        <div class="pt-kpi-top">
          <span class="pt-kpi-label">${esc(tr("analytics.creditsRemaining", "Credits Remaining"))}</span>
          <span class="pt-kpi-badge">✦</span>
        </div>
        <div class="pt-kpi-val ${isLowCredit ? "err-txt" : "gold-txt"}">${esc(fmtNum(activeCredits))}</div>
        <div class="pt-kpi-sub">
          <span class="pt-muted">${esc(tr("analytics.poolSummary", `Pool: ${fmtNum(totalPool)} cr across ${profiles.length} accounts`, { pool: fmtNum(totalPool), count: profiles.length }))}</span>
          ${isLowCredit ? `<span class="warn-txt" style="font-weight:600">⚠ ${esc(tr("analytics.lowCreditWarn", `Below ${fmtNum(lowThreshold)} cr`))}</span>` : ""}
        </div>
      </div>

      <div class="pt-card pt-kpi-card">
        <div class="pt-kpi-top">
          <span class="pt-kpi-label">${esc(tr("analytics.periodSpent", "Period Credits Spent"))}</span>
          <span class="pt-kpi-badge">▤</span>
        </div>
        <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:8px">
          <div class="pt-kpi-val">${periodSpent > 0 ? `-${esc(fmtNum(Math.round(periodSpent)))}` : "0"} <span style="font-size:13px;font-weight:500">cr</span></div>
          ${spendSpark}
        </div>
        <div class="pt-kpi-sub pt-muted">
          Avg ${esc(avgCrPerGen > 0 ? avgCrPerGen.toFixed(1) : "0")} cr / gen
        </div>
      </div>
    </div>

    <div class="pt-card" style="margin-bottom:14px">
      <div class="pt-toolbar-head" style="margin-bottom:12px">
        <div class="pt-card-subhead" style="margin:0">${esc(tr("analytics.heatmapTitle", "Activity Heatmap (Last 7 Days × 4h Blocks)"))}</div>
        <div class="pt-pill-group">
          <button class="pt-pill-tab ${heatmapMode === "credits" ? "active" : ""}" data-ana-heat="credits">${esc(tr("analytics.credits", "Credits"))}</button>
          <button class="pt-pill-tab ${heatmapMode === "requests" ? "active" : ""}" data-ana-heat="requests">${esc(tr("analytics.requests", "Requests"))}</button>
        </div>
      </div>
      <div style="overflow-x:auto">
        <div style="display:grid;grid-template-columns:56px repeat(7, minmax(38px, 1fr));gap:5px;align-items:center;font-size:11px">
          <div></div>
          ${heatDays
            .map((dk) => `<div class="pt-muted" style="text-align:center;font-weight:600">${esc(dk.slice(5))}</div>`)
            .join("")}
          ${blocks
            .map((blk, bIdx) => {
              const cells = heatDays
                .map((dk) => {
                  const val = heatGrid.get(`${dk}|${bIdx}`) || 0;
                  const ratio = val > 0 ? val / maxHeat : 0;
                  const bg =
                    val === 0
                      ? "rgba(255,255,255,0.04)"
                      : ratio < 0.25
                        ? "rgba(245,158,11,0.22)"
                        : ratio < 0.55
                          ? "rgba(245,158,11,0.45)"
                          : ratio < 0.8
                            ? "rgba(245,158,11,0.7)"
                            : "rgba(245,158,11,0.95)";
                  const unit = heatmapMode === "credits" ? "cr" : "reqs";
                  const tip = `${dk} (${blk.label}): ${fmtNum(Math.round(val))} ${unit}`;
                  return `<div title="${esc(tip)}" style="height:22px;border-radius:5px;background:${bg};border:1px solid rgba(255,255,255,0.05);display:flex;align-items:center;justify-content:center;font-size:10px;color:${ratio > 0.6 ? "#111" : "#d4d4d8"};font-weight:600">${val > 0 ? esc(fmtNum(Math.round(val))) : ""}</div>`;
                })
                .join("");
              return `<div class="pt-muted" style="font-size:10.5px">${esc(blk.label)}</div>${cells}`;
            })
            .join("")}
        </div>
      </div>
    </div>

    <div class="pt-two-col" style="margin-bottom:14px">
      <div class="pt-card">
        <div class="pt-card-subhead">${esc(tr("analytics.modelDistRuns", "Model Distribution (Runs)"))}</div>
        ${renderDonutChart(runEntries, tr("analytics.runs", "Runs"), tr("analytics.noRuns", "No model generations recorded in this period."), esc, false)}
      </div>

      <div class="pt-card">
        <div class="pt-card-subhead">${esc(tr("analytics.costDistCredits", "Cost Distribution (Credits)"))}</div>
        ${renderDonutChart(costEntries, tr("analytics.credits", "Credits"), tr("analytics.noCost", "No credit spend recorded in this period."), esc, true)}
      </div>
    </div>

    <div class="pt-card" style="margin-bottom:14px;padding:0;overflow:hidden">
      <div style="padding:14px 18px 10px;font-weight:600;font-size:13.5px">${esc(tr("analytics.modelStatsTitle", "Model Statistics & Optimization"))}</div>
      <div style="overflow-x:auto">
        <table class="pt-table">
          <thead>
            <tr>
              <th>${esc(tr("analytics.colModel", "Model"))}</th>
              <th>${esc(tr("analytics.colRequests", "Requests"))}</th>
              <th>${esc(tr("analytics.colSuccessRate", "Success Rate"))}</th>
              <th>${esc(tr("analytics.colTotalCredits", "Total Credits"))}</th>
              <th>${esc(tr("analytics.colPctCost", "% Cost"))}</th>
              <th>${esc(tr("analytics.colAvgCr", "Avg cr / req"))}</th>
              <th>${esc(tr("analytics.colWasted", "Wasted (Failed)"))}</th>
            </tr>
          </thead>
          <tbody>
            ${
              modelStats.length === 0
                ? `<tr><td colspan="7" class="pt-empty-cell">${esc(tr("analytics.noModelData", "No model activity for the selected filters."))}</td></tr>`
                : modelStats
                    .map((m) => {
                      const rate = m.requests > 0 ? ((m.succeeded / m.requests) * 100).toFixed(1) : "—";
                      const pctCost = totalModelCredits > 0 ? ((m.credits / totalModelCredits) * 100).toFixed(1) : "0.0";
                      const avgCr = m.requests > 0 ? (m.credits / m.requests).toFixed(1) : "0.0";
                      const rateNum = m.requests > 0 ? (m.succeeded / m.requests) * 100 : 100;
                      return `
                        <tr>
                          <td style="font-weight:600">${esc(m.model)}</td>
                          <td>${esc(fmtNum(m.requests))}</td>
                          <td><span class="${rateNum < 85 ? "err-txt" : "ok-txt"}" style="font-weight:600">${rate === "—" ? "—" : `${rate}%`}</span></td>
                          <td class="gold-txt" style="font-weight:700">${esc(fmtNum(Math.round(m.credits)))} cr</td>
                          <td>${pctCost}%</td>
                          <td class="pt-muted">${avgCr} cr</td>
                          <td>${m.wasted > 0 || m.failed > 0 ? `<span class="err-txt" style="font-weight:600">${esc(fmtNum(m.wasted))} cr (${m.failed})</span>` : `<span class="pt-muted">0</span>`}</td>
                        </tr>
                      `;
                    })
                    .join("")
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="pt-card">
      <div class="pt-card-subhead" style="display:flex;align-items:center;gap:8px">
        <span>✦</span>
        <span>${esc(tr("analytics.insightsTitle", "Smart Cost Optimization Insights"))}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${insights
          .map((ins) => {
            const cls = ins.level === "warn" ? "pt-banner-err" : ins.level === "tip" ? "pt-banner-info" : "pt-banner-ok";
            return `
              <div class="pt-banner ${cls}" style="margin-bottom:0;justify-content:space-between;flex-wrap:wrap">
                <span>${esc(ins.text)}</span>
                ${
                  ins.ctaTab && ins.ctaLabel
                    ? `<button class="pt-icon-btn" data-ana-goto="${esc(ins.ctaTab)}">${esc(ins.ctaLabel)}</button>`
                    : ""
                }
              </div>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

export function bindAnalyticsOverview(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>("[data-ana-period]").forEach((btn) => {
    btn.onclick = () => {
      period = (btn.dataset.anaPeriod as PeriodPreset) || "30d";
      ctx?.render();
    };
  });

  const fromEl = root.querySelector<HTMLInputElement>("[data-ana-from]");
  if (fromEl) {
    fromEl.onchange = () => {
      fromDate = fromEl.value;
      ctx?.render();
    };
  }

  const toEl = root.querySelector<HTMLInputElement>("[data-ana-to]");
  if (toEl) {
    toEl.onchange = () => {
      toDate = toEl.value;
      ctx?.render();
    };
  }

  const acctEl = root.querySelector<HTMLSelectElement>("[data-ana-account]");
  if (acctEl) {
    acctEl.onchange = () => {
      accountFilter = acctEl.value;
      ctx?.render();
    };
  }

  const srcEl = root.querySelector<HTMLSelectElement>("[data-ana-source]");
  if (srcEl) {
    srcEl.onchange = () => {
      dataSource = (srcEl.value as DataSource) || "combined";
      ctx?.render();
    };
  }

  root.querySelectorAll<HTMLButtonElement>("[data-ana-heat]").forEach((btn) => {
    btn.onclick = () => {
      heatmapMode = (btn.dataset.anaHeat as HeatmapMode) || "credits";
      ctx?.render();
    };
  });

  root.querySelectorAll<HTMLButtonElement>("[data-ana-goto]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.anaGoto;
      if (target) ctx?.onTabChange?.(target);
    };
  });
}
