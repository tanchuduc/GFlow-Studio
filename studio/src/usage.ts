// "Usage" tab: Google Flow credit spend per day/week/month.
// Account-wide numbers come from an imported Google One activity log; "this machine" numbers come from the local ledger.
// Exporter script is served by the MCP server (app_usage_script), so it is never stale and is copied to the OS clipboard by the server.
import { fmtNum, t } from "./i18n";

export const USAGE_UI_VERSION = "1.6";

export interface UsageCtx {
  esc: (s: unknown) => string;
  render: () => void;
  call: (name: string, args: Record<string, unknown>) => Promise<any>;
  toast: (msg: string, kind?: "info" | "ok" | "err") => void;
}

interface GEntry { a: string; t: string; k: string; n: number }
interface LEntry { t: string; profile: string; used: number | null; action: string; model: string; note: string }
interface TEntry { t: string; p: string; e: string; c: number }
interface TrackerStatus { running: boolean; minutes: number; lastAt: string | null; lastOk: boolean | null; lastError: string | null; lastWritten: number; scheduled: boolean }
interface UsageData { tracker?: TEntry[]; labels?: Record<string, string>; google: GEntry[]; accounts: string[]; ledger: LEntry[]; meta?: Record<string, { expected: number | null; have: number; importedAt: string }> }

let ctx: UsageCtx | null = null;
export function setUsageCtx(c: UsageCtx) { ctx = c; }

let data: UsageData | null = null;
let loading = false;
let gran: "day" | "week" | "month" = "day";
let acct = "all";
let importAcct = "";
let importCsv = "";
let showScript = false;
let showImportModal = false;
let trackAcct = "all";
let chartSource: "google" | "tracker" = "google";
let trackerStatus: TrackerStatus | null = null;
let trackerMsg = "";
let labelDraft: Record<string, string> = {};
let scriptText = "";
let scriptStatus = "";
let cutoffChoice = "month";
let cutoffDate = "";
let extraCredits = "";
type Preset = "all" | "today" | "yesterday" | "7d" | "30d" | "thisweek" | "lastweek" | "thismonth" | "lastmonth" | "custom";
let preset: Preset = "all";
let fromStr = "";
let toStr = "";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

// [start, end) in local time; null = no limit
function bounds(): [number, number] | null {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const addD = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const monday = (d: Date) => addD(d, -((d.getDay() + 6) % 7));
  switch (preset) {
    case "today": return [+today, +addD(today, 1)];
    case "yesterday": return [+addD(today, -1), +today];
    case "7d": return [+addD(today, -6), +addD(today, 1)];
    case "30d": return [+addD(today, -29), +addD(today, 1)];
    case "thisweek": return [+monday(today), +addD(monday(today), 7)];
    case "lastweek": return [+addD(monday(today), -7), +monday(today)];
    case "thismonth": return [+new Date(now.getFullYear(), now.getMonth(), 1), +new Date(now.getFullYear(), now.getMonth() + 1, 1)];
    case "lastmonth": return [+new Date(now.getFullYear(), now.getMonth() - 1, 1), +new Date(now.getFullYear(), now.getMonth(), 1)];
    case "custom": {
      const a = fromStr ? +parseYmd(fromStr) : -Infinity;
      const b = toStr ? +addD(parseYmd(toStr), 1) : Infinity;
      return [a, b];
    }
    default: return null;
  }
}

const inRange = (iso: string) => { const b = bounds(); if (!b) return true; const t0 = +new Date(iso); return t0 >= b[0] && t0 < b[1]; };

// bucket key -> local date range [from,to] (inclusive, YYYY-MM-DD)
function bucketRange(key: string): [string, string] {
  if (gran === "month") { const [y, m] = key.split("-").map(Number); return [`${key}-01`, ymd(new Date(y, m, 0))]; }
  if (gran === "week") { const a = parseYmd(key); return [key, ymd(new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6))]; }
  return [key, key];
}

let allowance = "10000";
let balance = "";

function bucketKey(iso: string): string {
  const d = new Date(iso);
  if (gran === "month") return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (gran === "week") {
    const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
    return `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(m.getDate())}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function label(key: string): string {
  return gran === "week" ? t("Week of {date}", { date: key }) : key;
}

export async function loadUsage() {
  if (!ctx || loading) return;
  loading = true;
  try {
    const sc = await ctx.call("app_tracker_status", { action: "status" });
    if (sc) { data = sc as UsageData; trackerStatus = (sc as any).trackerStatus || trackerStatus; }
  } catch (e: any) {
    ctx.toast(t("Load failed: {err}", { err: e?.message || String(e) }), "err");
  }
  loading = false;
  ctx.render();
}

export function usageLoaded() { return data !== null || loading; }

function compute() {
  const g = (data?.google || []).filter((e) => (acct === "all" || e.a === acct) && inRange(e.t));
  const spent = new Map<string, number>();
  const granted = new Map<string, number>();
  for (const e of g) {
    const k = bucketKey(e.t);
    if (e.n < 0) spent.set(k, (spent.get(k) || 0) - e.n);
    else if (e.n > 0) granted.set(k, (granted.get(k) || 0) + e.n);
  }
  const local = new Map<string, number>();
  for (const l of data?.ledger || []) {
    if (!inRange(l.t)) continue;
    if (typeof l.used === "number" && l.used > 0) local.set(bucketKey(l.t), (local.get(bucketKey(l.t)) || 0) + l.used);
  }
  const trackedSpent = new Map<string, number>();
  const trackedGrant = new Map<string, number>();
  const byProfile = new Map<string, TEntry[]>();
  for (const r of data?.tracker || []) {
    if (trackAcct !== "all" && r.p !== trackAcct) continue;
    if (!byProfile.has(r.p)) byProfile.set(r.p, []);
    byProfile.get(r.p)!.push(r);
  }
  for (const rows of byProfile.values()) {
    rows.sort((a, b) => a.t.localeCompare(b.t));
    for (let i = 1; i < rows.length; i++) {
      const delta = rows[i].c - rows[i - 1].c;
      if (!delta || !inRange(rows[i].t)) continue;
      const k = bucketKey(rows[i].t);
      if (delta < 0) trackedSpent.set(k, (trackedSpent.get(k) || 0) - delta);
      else trackedGrant.set(k, (trackedGrant.get(k) || 0) + delta);
    }
  }
  const keys = [...new Set([...spent.keys(), ...local.keys(), ...trackedSpent.keys()])].sort().reverse();
  return { g, spent, granted, local, keys, trackedSpent, trackedGrant };
}

function renderImportModal(esc: (s: unknown) => string): string {
  if (!showImportModal) return "";
  return `
    <div class="pt-modal-backdrop" id="us-import-backdrop">
      <div class="pt-modal" style="max-width:620px;max-height:90vh;overflow-y:auto">
        <div class="pt-modal-head">
          <div class="pt-modal-title">${esc(t("Import Google One activity (one account at a time)"))}</div>
          <button class="pt-icon-btn" id="us-close-import" title="${esc(t("Close"))}">✕</button>
        </div>
        <div class="pt-modal-body pt-form">
          <ol class="pt-muted" style="margin:0 0 4px 18px;padding:0;line-height:1.5">
            <li>${esc(t("Open one.google.com/u/N/ai/activity for the account you want and scroll to the table footer."))}</li>
            <li>${esc(t("Open the browser console (F12), paste the exporter script, press Enter. It pages through the whole log and downloads gflow-activity.csv (also copied to clipboard)."))}</li>
            <li>${esc(t("Paste or choose the CSV here, name the account, and import. Re-importing the same range replaces it, so it is safe to repeat."))}</li>
          </ol>
          <div class="pt-form-row">
            <div class="pt-field">
              <label>${esc(t("How far back to read"))}</label>
              <select id="us-cutoff">
                ${([
                  ["month", t("This month (fastest)")],
                  ["30d", t("Last 30 days")],
                  ["90d", t("Last 90 days")],
                  ["all", t("Everything (slow)")],
                  ["date", t("From a date...")],
                ] as const)
                  .map(([v, lbl]) => `<option value="${v}" ${cutoffChoice === v ? "selected" : ""}>${esc(lbl)}</option>`)
                  .join("")}
              </select>
            </div>
            ${
              cutoffChoice === "date"
                ? `<div class="pt-field"><label>${esc(t("From date"))}</label><input id="us-cutoff-date" type="date" value="${esc(cutoffDate)}" /></div>`
                : ""
            }
            <div class="pt-field">
              <label>&nbsp;</label>
              <button class="pt-btn pt-btn-accent" id="us-copy-script">${esc(t("Copy script to clipboard"))}</button>
            </div>
          </div>
          ${scriptStatus ? `<div class="pt-banner pt-banner-${scriptStatus.startsWith("Copied") ? "ok" : "info"}">${esc(scriptStatus)}</div>` : ""}
          <div class="pt-form-actions">
            <button class="pt-btn" id="us-toggle-script">${esc(showScript ? t("Hide script text") : t("Show script text"))}</button>
            <span class="pt-muted">${esc(t("UI v{v}", { v: USAGE_UI_VERSION }))}</span>
          </div>
          ${
            showScript
              ? `<textarea id="us-script" rows="6" readonly style="font-family:monospace;font-size:11px;width:100%">${esc(scriptText || t("Press the Copy button first to load the script."))}</textarea>`
              : ""
          }
          <div class="pt-form-row">
            <div class="pt-field">
              <label>${esc(t("Account label (e.g. email)"))}</label>
              <input id="us-acct-name" type="text" value="${esc(importAcct)}" placeholder="you@gmail.com" />
            </div>
            <div class="pt-field">
              <label>${esc(t("CSV file"))}</label>
              <input id="us-file" type="file" accept=".csv,text/csv" />
            </div>
          </div>
          <div class="pt-field">
            <label>${esc(t("or paste CSV"))}</label>
            <textarea id="us-csv" rows="4" placeholder="iso_timestamp,type,amount">${esc(importCsv)}</textarea>
          </div>
        </div>
        <div class="pt-modal-foot" style="justify-content:space-between;flex-wrap:wrap">
          <div>
            ${acct !== "all" ? `<button class="pt-btn" id="us-clear">${esc(t("Delete imported data for {acct}", { acct }))}</button>` : ""}
          </div>
          <div style="display:flex;gap:8px">
            <button class="pt-btn" id="us-cancel-import">${esc(t("Cancel"))}</button>
            <button class="pt-btn pt-btn-accent" id="us-import">${esc(t("Import"))}</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderUsageTab(): string {
  const { esc } = ctx!;
  if (!data) {
    return `<div class="pt-card"><div class="pt-loading"><span class="pt-spin"></span> ${esc(t("Loading usage..."))}</div></div>`;
  }

  const { g, spent, local, keys, trackedSpent } = compute();
  const chartMap = chartSource === "tracker" ? trackedSpent : spent;
  const total = [...spent.values()].reduce((a, b) => a + b, 0);
  const days = new Set(g.map((e) => ymd(new Date(e.t)))).size;
  const times = g.map((e) => e.t).sort();
  const range = times.length
    ? t("{from} to {to}", { from: times[0].slice(0, 10), to: times[times.length - 1].slice(0, 10) })
    : t("no data in this period");
  const shown = keys.slice(0, 30);
  const max = Math.max(1, ...shown.map((k) => chartMap.get(k) || 0));
  const chartKeys = [...shown].reverse();

  const bars = chartKeys
    .map((k) => {
      const v = chartMap.get(k) || 0;
      return `<div title="${esc(label(k))}: ${esc(fmtNum(v))} cr" style="flex:1;min-width:6px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:3px">
        <div style="font-size:9px;color:var(--color-text-secondary,#8e8e93)">${v ? esc(fmtNum(v)) : ""}</div>
        <div style="width:100%;height:${Math.round((v / max) * 110)}px;min-height:${v ? 2 : 0}px;border-radius:4px 4px 0 0;background:linear-gradient(180deg,#fbbf24,#d97706)"></div>
        <div style="font-size:9px;color:var(--color-text-secondary,#8e8e93);white-space:nowrap">${esc(k.slice(gran === "month" ? 2 : 5))}</div>
      </div>`;
    })
    .join("");

  const rows = keys
    .slice(0, 60)
    .map((k) => {
      const s = spent.get(k) || 0;
      const l = local.get(k) || 0;
      const tr = trackedSpent.get(k) || 0;
      return `<tr data-pick="${esc(k)}" style="cursor:pointer" title="${esc(t("Click to open this period"))}"><td>${esc(label(k))}</td><td style="text-align:right"><b>${s ? esc(fmtNum(s)) : "—"}</b></td><td style="text-align:right">${tr ? esc(fmtNum(tr)) : "—"}</td><td style="text-align:right" class="pt-muted">${l ? esc(fmtNum(l)) : "—"}</td></tr>`;
    })
    .join("");

  const warn = Object.entries(data.meta || {})
    .filter(([a, m]) => (acct === "all" || a === acct) && (m.expected === null || m.have < m.expected))
    .map(([a, m]) =>
      m.expected === null
        ? t("{acct}: CSV has no expected row count (old exporter), completeness unknown", { acct: a })
        : t("{acct}: imported only {have} of {expected} log rows", { acct: a, have: fmtNum(m.have), expected: fmtNum(m.expected) })
    );
  const warnHtml = warn.length
    ? `<div class="pt-banner pt-banner-err" style="margin-bottom:12px">⚠ ${esc(t("Totals are INCOMPLETE."))} ${esc(warn.join("; "))}. ${esc(t("Run the exporter again (keep the tab in the foreground) and re-import."))}</div>`
    : "";

  const spanDays = (() => {
    const b = bounds();
    if (!b) return Infinity;
    if (!isFinite(b[0]) || !isFinite(b[1])) return Infinity;
    return (b[1] - b[0]) / 86400000;
  })();

  const detail =
    spanDays <= 2 && g.length
      ? `<div class="pt-card" style="margin-bottom:12px"><div class="pt-card-subhead">${esc(t("Transactions"))} (${g.filter((e) => e.n !== 0).length})</div>
        <div style="max-height:260px;overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:12px"><tbody>${[...g]
          .filter((e) => e.n !== 0)
          .sort((a, b) => b.t.localeCompare(a.t))
          .map((e) => `<tr><td>${esc(new Date(e.t).toLocaleString("en-GB"))}</td><td class="pt-muted">${esc(e.a)}</td><td style="text-align:right"><b>${esc(fmtNum(e.n))}</b></td></tr>`)
          .join("")}</tbody></table></div></div>`
      : "";

  const allow = Number(allowance) || 0;
  const bal = balance.trim() === "" ? null : Number(balance.replace(/[^\d]/g, ""));
  const extra = Number(extraCredits) || 0;
  const used = bal === null ? null : allow + extra - bal;
  const gap = used === null ? null : used - total;

  const recon = `<div class="pt-card pt-form" style="margin-bottom:12px">
      <div class="pt-card-subhead">${esc(t("Reconcile with your balance"))}</div>
      <div class="pt-form-row">
        <div class="pt-field"><label>${esc(t("Credits at cycle start"))}</label><input id="us-allow" type="number" value="${esc(allowance)}" /></div>
        <div class="pt-field"><label>${esc(t("Free credits received (50/day x days)"))}</label><input id="us-extra" type="number" value="${esc(extraCredits)}" placeholder="e.g. 200" /></div>
        <div class="pt-field"><label>${esc(t("Balance now (from Flow)"))}</label><input id="us-bal" type="number" value="${esc(balance)}" placeholder="e.g. 5336" /></div>
      </div>
      ${
        used === null
          ? `<div class="pt-muted">${esc(t("Enter your current balance to compare it with the log."))}</div>`
          : `<div class="pt-muted">${esc(t("Used per balance"))}: <b>${esc(fmtNum(used))}</b> · ${esc(t("logged"))}: <b>${esc(fmtNum(total))}</b> · <b style="color:${gap === 0 ? "#4ade80" : "#f87171"}">${gap === 0 ? esc(t("matches")) : esc(t("{gap} credits not in the log", { gap: fmtNum(gap!) }))}</b>${gap !== 0 ? ` ${esc(t("(log incomplete, usage after the import, or the cycle did not start at that amount)"))}` : ""}</div>`
      }
    </div>`;

  // ---- breakdown by charge amount -> model label ----
  const defaultLabel = (amt: number): string => {
    if (amt === 5) return "Veo 3.1 Lite 8s (Ultra price)";
    if (amt === 10) return "Veo 3.1 Lite 8s (Pro price)";
    if (amt >= 9 && amt <= 60 && amt % 3 === 0) return `Omni 1.2 Flash ${amt / 3}s`;
    return "Other / unknown";
  };
  const labelOf = (amt: number) => data?.labels?.[String(amt)] || defaultLabel(amt);
  const familyOf = (l: string) => (/^Omni/i.test(l) ? "Omni 1.2 Flash" : /^Veo/i.test(l) ? "Veo 3.1 Lite" : l);
  const byAmt = new Map<number, { n: number; cr: number }>();
  for (const e of g) {
    if (e.n < 0) {
      const a = -e.n;
      const cur = byAmt.get(a) || { n: 0, cr: 0 };
      cur.n++;
      cur.cr += a;
      byAmt.set(a, cur);
    }
  }
  const amtRows = [...byAmt.entries()].sort((a, b) => b[1].cr - a[1].cr);
  const famMap = new Map<string, { n: number; cr: number }>();
  for (const [a, v] of amtRows) {
    const f = familyOf(labelOf(a));
    const cur = famMap.get(f) || { n: 0, cr: 0 };
    cur.n += v.n;
    cur.cr += v.cr;
    famMap.set(f, cur);
  }
  const fams = [...famMap.entries()].sort((a, b) => b[1].cr - a[1].cr);
  const palette = ["#fbbf24", "#60a5fa", "#34d399", "#f472b6", "#a78bfa", "#94a3b8"];
  const stacked = fams
    .map(([f, v], i) => `<div title="${esc(f)}: ${esc(fmtNum(v.cr))} cr" style="width:${total ? (v.cr / total) * 100 : 0}%;background:${palette[i % palette.length]};height:100%"></div>`)
    .join("");

  const breakdown = amtRows.length
    ? `
    <div class="pt-card" style="margin-bottom:12px">
      <div class="pt-card-subhead">${esc(t("Where the credits went (by model, inferred from the price of each charge)"))}</div>
      <div style="display:flex;height:14px;border-radius:7px;overflow:hidden;margin-bottom:8px">${stacked}</div>
      <div style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:10px">${fams
        .map(
          ([f, v], i) =>
            `<span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${palette[i % palette.length]};margin-right:5px"></span><b>${esc(f)}</b> ${esc(fmtNum(v.cr))} cr (${total ? Math.round((v.cr / total) * 100) : 0}%) · ${esc(fmtNum(v.n))} ${esc(t("calls"))}</span>`
        )
        .join("")}</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr class="pt-muted"><th style="text-align:left;padding:3px 0">${esc(t("Charge"))}</th><th style="text-align:right">${esc(t("Calls"))}</th><th style="text-align:right">${esc(t("Credits"))}</th><th style="text-align:left;padding-left:12px">${esc(t("Model label (editable)"))}</th></tr></thead>
        <tbody>${amtRows
          .map(
            ([a, v]) =>
              `<tr><td>${a} cr</td><td style="text-align:right">${esc(fmtNum(v.n))}</td><td style="text-align:right"><b>${esc(fmtNum(v.cr))}</b></td><td style="padding-left:12px"><input data-label-amt="${a}" type="text" value="${esc(labelDraft[String(a)] ?? labelOf(a))}" style="width:100%;font-size:12px" /></td></tr>`
          )
          .join("")}</tbody>
      </table>
      <div class="pt-muted" style="margin-top:8px">${esc(t("Google's log has no model field. Labels are inferred from the usual prices (Omni 3 cr/s, Veo 3.1 Lite 8s = 5 on Ultra / 10 on Pro). Edit a label to correct it; labels starting with \"Omni\" or \"Veo\" are grouped."))}</div>
      <div class="pt-form-actions" style="margin-top:8px"><button class="pt-btn" id="us-save-labels">${esc(t("Save labels"))}</button></div>
    </div>`
    : "";

  // ---- auto tracker card ----
  const ts = trackerStatus;
  const trackProfiles = [...new Set((data.tracker || []).map((r) => r.p))].sort();
  const trackerCard = `
    <div class="pt-card pt-form" style="margin-bottom:12px">
      <div class="pt-card-subhead">${esc(t("Automatic tracking (no export needed)"))}</div>
      <div class="pt-muted" style="margin-bottom:8px">${esc(t("Reads your balance with gflow credits (no browser, spends nothing) and records every change. Spend = balance drop between two readings; daily free credits show up as increases."))}</div>
      <div class="pt-form-row">
        <div class="pt-field"><label>${esc(t("Tracked account"))}</label>
          <select id="us-track-acct"><option value="all">${esc(t("All profiles"))}</option>${trackProfiles.map((a) => `<option value="${esc(a)}" ${trackAcct === a ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></div>
        <div class="pt-field"><label>${esc(t("Status"))}</label><div class="pt-muted">${
          ts
            ? `${ts.running ? esc(t("running while this plugin is open (every {m} min)", { m: ts.minutes })) : esc(t("in-app polling off"))} · ${ts.scheduled ? esc(t("scheduled task ON (also when the app is closed)")) : esc(t("scheduled task off"))}${ts.lastAt ? ` · ${esc(t("last check"))} ${esc(new Date(ts.lastAt).toLocaleTimeString("en-GB"))} ${ts.lastOk ? esc(t("ok")) : esc(t("FAILED: ")) + esc(ts.lastError || "")}` : ""}`
            : esc(t("loading..."))
        }</div></div>
      </div>
      ${trackerMsg ? `<div class="pt-banner pt-banner-info" style="margin:6px 0">${esc(trackerMsg)}</div>` : ""}
      <div class="pt-form-actions" style="flex-wrap:wrap;gap:8px">
        <button class="pt-btn" id="us-track-now">${esc(t("Check balance now"))}</button>
        ${
          ts?.scheduled
            ? `<button class="pt-btn" id="us-track-off">${esc(t("Disable background task"))}</button>`
            : `<button class="pt-btn pt-btn-accent" id="us-track-on">${esc(t("Enable background tracking (every 15 min, even when the app is closed)"))}</button>`
        }
      </div>
      <div class="pt-muted" style="margin-top:6px">${esc(t("{n} balance readings stored. First readings start now; earlier history comes from the Google log import.", { n: fmtNum((data.tracker || []).length) }))}</div>
    </div>`;

  const granLabels: Record<typeof gran, string> = {
    day: t("Day"),
    week: t("Week"),
    month: t("Month"),
  };

  return `
    ${warnHtml}
    <div class="pt-card pt-form" style="margin-bottom:12px">
      <div class="pt-form-row">
        <div class="pt-field"><label>${esc(t("Group by"))}</label>
          <select id="us-gran">
            <option value="day" ${gran === "day" ? "selected" : ""}>${esc(t("Day"))}</option>
            <option value="week" ${gran === "week" ? "selected" : ""}>${esc(t("Week"))}</option>
            <option value="month" ${gran === "month" ? "selected" : ""}>${esc(t("Month"))}</option>
          </select>
        </div>
        <div class="pt-field"><label>${esc(t("Account (Google activity log)"))}</label>
          <select id="us-acct">
            <option value="all">${esc(t("All imported accounts"))}</option>
            ${data.accounts.map((a) => `<option value="${esc(a)}" ${acct === a ? "selected" : ""}>${esc(a)}</option>`).join("")}
          </select>
        </div>
        <div class="pt-field"><label>${esc(t("Period"))}</label>
          <select id="us-preset">
            ${([
              ["all", t("All time")],
              ["today", t("Today")],
              ["yesterday", t("Yesterday")],
              ["7d", t("Last 7 days")],
              ["30d", t("Last 30 days")],
              ["thisweek", t("This week")],
              ["lastweek", t("Last week")],
              ["thismonth", t("This month")],
              ["lastmonth", t("Last month")],
              ["custom", t("Custom range / pick a date")],
            ] as const)
              .map(([v, lbl]) => `<option value="${v}" ${preset === v ? "selected" : ""}>${esc(lbl)}</option>`)
              .join("")}
          </select>
        </div>
        <div class="pt-field">
          <label>&nbsp;</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="pt-btn" id="us-reload">${esc(t("Reload"))}</button>
            <button class="pt-btn pt-btn-accent" id="us-open-import">${esc(t("Import Google Log"))}</button>
          </div>
        </div>
      </div>
      ${
        preset === "custom"
          ? `<div class="pt-form-row" style="margin-top:8px">
        <div class="pt-field"><label>${esc(t("From"))}</label><input id="us-from" type="date" value="${esc(fromStr)}" /></div>
        <div class="pt-field"><label>${esc(t("To"))}</label><input id="us-to" type="date" value="${esc(toStr)}" /></div>
        <div class="pt-field"><label>&nbsp;</label><button class="pt-btn" id="us-prev">‹ ${esc(t("Previous"))} ${esc(granLabels[gran])}</button></div>
        <div class="pt-field"><label>&nbsp;</label><button class="pt-btn" id="us-next">${esc(t("Next"))} ${esc(granLabels[gran])} ›</button></div>
      </div>`
          : ""
      }
      <div class="pt-hero" style="margin:8px 0 0">
        <div><b>${esc(fmtNum(total))} ${esc(t("credits spent"))}</b> <span class="pt-muted">${esc(t("across {days} day(s)", { days: fmtNum(days) }))} · ${esc(range)}</span>
          <div class="pt-muted">${esc(t("Source: Google One activity log = whole account, every machine. Column \"This machine\" = only what the agent tracked here."))}</div></div>
      </div>
    </div>

    ${detail}
    ${trackerCard}
    ${recon}
    ${
      keys.length
        ? `
    <div class="pt-card" style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div class="pt-card-subhead">${esc(t("Credits spent per {gran}", { gran: granLabels[gran] }))}${keys.length > 30 ? ` (${esc(t("latest 30"))})` : ""}</div>
        <select id="us-source" class="pt-select-sm" style="max-width:240px">
          <option value="google" ${chartSource === "google" ? "selected" : ""}>${esc(t("Source: Google log (exact)"))}</option>
          <option value="tracker" ${chartSource === "tracker" ? "selected" : ""}>${esc(t("Source: auto tracker"))}</option>
        </select>
      </div>
      <div style="display:flex;align-items:flex-end;gap:4px;height:150px;overflow-x:auto">${bars}</div>
    </div>
    <div class="pt-card" style="margin-bottom:12px">
      <table style="width:100%;border-collapse:collapse;font-size:12.5px">
        <thead><tr class="pt-muted"><th style="text-align:left;padding:4px 0">${esc(t("Period"))}</th><th style="text-align:right">${esc(t("Google log (exact)"))}</th><th style="text-align:right">${esc(t("Auto tracker (balance)"))}</th><th style="text-align:right">${esc(t("Agent-tracked here"))}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
        : `<div class="pt-card" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <div class="pt-muted">${esc(t("No usage yet. Import your Google One activity log to view charts and breakdowns."))}</div>
            <button class="pt-btn pt-btn-accent" id="us-open-import-empty">${esc(t("Import Google Log"))}</button>
          </div>`
    }

    ${breakdown}
    ${renderImportModal(esc)}
  `;
}

export function bindUsageTab(root: HTMLElement) {
  const c = ctx!;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;

  $("us-gran")?.addEventListener("change", (e) => { gran = (e.target as HTMLSelectElement).value as any; c.render(); });
  $("us-acct")?.addEventListener("change", (e) => { acct = (e.target as HTMLSelectElement).value; c.render(); });
  $("us-source")?.addEventListener("change", (e) => { chartSource = (e.target as HTMLSelectElement).value as any; c.render(); });
  $("us-track-acct")?.addEventListener("change", (e) => { trackAcct = (e.target as HTMLSelectElement).value; c.render(); });

  const openImport = () => { showImportModal = true; c.render(); };
  const closeImport = () => { showImportModal = false; c.render(); };
  $("us-open-import")?.addEventListener("click", openImport);
  $("us-open-import-empty")?.addEventListener("click", openImport);
  $("us-close-import")?.addEventListener("click", closeImport);
  $("us-cancel-import")?.addEventListener("click", closeImport);
  $("us-import-backdrop")?.addEventListener("click", (e) => {
    if (e.target === $("us-import-backdrop")) closeImport();
  });

  const trackerAction = async (action: string) => {
    trackerMsg = t("Working...");
    c.render();
    try {
      const sc = await c.call("app_tracker_status", { action, minutes: 15 });
      if (sc) {
        data = sc as UsageData;
        trackerStatus = (sc as any).trackerStatus || trackerStatus;
        trackerMsg = (sc as any).message || "";
      }
    } catch (e: any) {
      trackerMsg = t("Failed: {err}", { err: e?.message || String(e) });
    }
    c.render();
  };
  $("us-track-now")?.addEventListener("click", () => trackerAction("now"));
  $("us-track-on")?.addEventListener("click", () => trackerAction("install"));
  $("us-track-off")?.addEventListener("click", () => trackerAction("uninstall"));

  root.querySelectorAll<HTMLInputElement>("[data-label-amt]").forEach((el) =>
    el.addEventListener("input", () => { labelDraft[el.dataset.labelAmt!] = el.value; })
  );
  $("us-save-labels")?.addEventListener("click", async () => {
    const merged: Record<string, string> = { ...(data?.labels || {}), ...labelDraft };
    try {
      const sc = await c.call("app_usage_settings_set", { labels: merged });
      if (sc) data = sc as UsageData;
      labelDraft = {};
      c.toast(t("Labels saved"), "ok");
    } catch (e: any) {
      c.toast(t("Save failed: {err}", { err: e?.message || String(e) }), "err");
    }
  });

  $("us-allow")?.addEventListener("change", (e) => { allowance = (e.target as HTMLInputElement).value; c.render(); });
  $("us-extra")?.addEventListener("change", (e) => { extraCredits = (e.target as HTMLInputElement).value; c.render(); });
  $("us-bal")?.addEventListener("change", (e) => { balance = (e.target as HTMLInputElement).value; c.render(); });
  $("us-preset")?.addEventListener("change", (e) => {
    preset = (e.target as HTMLSelectElement).value as Preset;
    if (preset === "custom" && !fromStr) { const today = ymd(new Date()); fromStr = today; toStr = today; }
    c.render();
  });
  $("us-from")?.addEventListener("change", (e) => { fromStr = (e.target as HTMLInputElement).value; c.render(); });
  $("us-to")?.addEventListener("change", (e) => { toStr = (e.target as HTMLInputElement).value; c.render(); });

  const shift = (dir: number) => {
    const a = parseYmd(fromStr || ymd(new Date()));
    const key = bucketKey(a.toISOString());
    let na: Date;
    if (gran === "month") na = new Date(a.getFullYear(), a.getMonth() + dir, 1);
    else if (gran === "week") {
      const [s0] = bucketRange(key);
      const b = parseYmd(s0);
      na = new Date(b.getFullYear(), b.getMonth(), b.getDate() + 7 * dir);
    } else {
      na = new Date(a.getFullYear(), a.getMonth(), a.getDate() + dir);
    }
    const k2 = bucketKey(na.toISOString());
    [fromStr, toStr] = bucketRange(k2);
    c.render();
  };
  $("us-prev")?.addEventListener("click", () => {
    if (!fromStr) return;
    const k = bucketKey(parseYmd(fromStr).toISOString());
    [fromStr, toStr] = bucketRange(k);
    shift(-1);
  });
  $("us-next")?.addEventListener("click", () => {
    if (!fromStr) return;
    const k = bucketKey(parseYmd(fromStr).toISOString());
    [fromStr, toStr] = bucketRange(k);
    shift(1);
  });

  root.querySelectorAll<HTMLElement>("[data-pick]").forEach((el) =>
    el.addEventListener("click", () => {
      [fromStr, toStr] = bucketRange(el.dataset.pick!);
      preset = "custom";
      if (gran !== "day") gran = "day";
      c.render();
    })
  );

  $("us-reload")?.addEventListener("click", () => { data = null; c.render(); loadUsage(); });
  $("us-toggle-script")?.addEventListener("click", () => { showScript = !showScript; c.render(); });
  $("us-cutoff")?.addEventListener("change", (e) => { cutoffChoice = (e.target as HTMLSelectElement).value; c.render(); });
  $("us-cutoff-date")?.addEventListener("change", (e) => { cutoffDate = (e.target as HTMLInputElement).value; });

  $("us-copy-script")?.addEventListener("click", async () => {
    const cut = cutoffChoice === "date" ? cutoffDate : cutoffChoice;
    if (cutoffChoice === "date" && !cutoffDate) {
      scriptStatus = t("Pick a date first.");
      return c.render();
    }
    scriptStatus = t("Preparing script...");
    c.render();
    try {
      const sc = await c.call("app_usage_script", { cutoff: cut });
      scriptText = sc?.text || "";
      scriptStatus = sc?.copied
        ? t("Copied to your clipboard ({len} characters). Now open the Console on the Google One tab, click the input line and press Ctrl+V, then Enter.", { len: sc.length })
        : t("Could not write to the clipboard. Click Show script text, select all and copy it manually.");
      if (!sc?.copied) showScript = true;
    } catch (e: any) {
      scriptStatus = t("Failed: {err}", { err: e?.message || String(e) });
    }
    c.render();
  });

  $("us-acct-name")?.addEventListener("input", (e) => { importAcct = (e.target as HTMLInputElement).value; });
  $("us-csv")?.addEventListener("input", (e) => { importCsv = (e.target as HTMLTextAreaElement).value; });
  $("us-file")?.addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    importCsv = await f.text();
    c.render();
  });

  $("us-import")?.addEventListener("click", async () => {
    if (!importAcct.trim()) return c.toast(t("Enter an account label first."), "err");
    if (!importCsv.trim()) return c.toast(t("Choose or paste the CSV first."), "err");
    try {
      const sc = await c.call("app_usage_import", { account: importAcct.trim(), csv: importCsv });
      if (sc) data = sc as UsageData;
      if (sc?.ok) {
        importCsv = "";
        acct = importAcct.trim();
        showImportModal = false;
      }
      c.toast(sc?.message || t("Done"), sc?.ok ? "ok" : "err");
      c.render();
    } catch (e: any) {
      c.toast(t("Import failed: {err}", { err: e?.message || String(e) }), "err");
    }
  });

  $("us-clear")?.addEventListener("click", async () => {
    try {
      const sc = await c.call("app_usage_clear", { account: acct });
      if (sc) data = sc as UsageData;
      acct = "all";
      showImportModal = false;
      c.toast(sc?.message || t("Cleared"), "ok");
      c.render();
    } catch (e: any) {
      c.toast(t("Clear failed: {err}", { err: e?.message || String(e) }), "err");
    }
  });
}
