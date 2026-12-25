// "Usage" tab: Google Flow credit spend per day/week/month.
// Account-wide numbers come from an imported Google One activity log; "this machine" numbers come from the local ledger.
import exportScript from "../google-one-export.snippet";

export interface UsageCtx {
  esc: (s: unknown) => string;
  render: () => void;
  call: (name: string, args: Record<string, unknown>) => Promise<any>;
  toast: (msg: string, kind?: "info" | "ok" | "err") => void;
}

interface GEntry { a: string; t: string; k: string; n: number }
interface LEntry { t: string; profile: string; used: number | null; action: string; model: string; note: string }
interface UsageData { google: GEntry[]; accounts: string[]; ledger: LEntry[] }

let ctx: UsageCtx | null = null;
export function setUsageCtx(c: UsageCtx) { ctx = c; }

let data: UsageData | null = null;
let loading = false;
let gran: "day" | "week" | "month" = "day";
let acct = "all";
let importAcct = "";
let importCsv = "";
let showScript = false;

function pad(n: number) { return String(n).padStart(2, "0"); }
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
  return gran === "week" ? `Week of ${key}` : key;
}
const fmt = (n: number) => n.toLocaleString("en-US");

export async function loadUsage() {
  if (!ctx || loading) return;
  loading = true;
  try {
    const sc = await ctx.call("app_usage_get", {});
    if (sc) data = sc as UsageData;
  } catch (e: any) {
    ctx.toast(`Load failed: ${e?.message || e}`, "err");
  }
  loading = false;
  ctx.render();
}
export function usageLoaded() { return data !== null || loading; }

function compute() {
  const g = (data?.google || []).filter((e) => acct === "all" || e.a === acct);
  const spent = new Map<string, number>();
  const granted = new Map<string, number>();
  for (const e of g) {
    const k = bucketKey(e.t);
    if (e.n < 0) spent.set(k, (spent.get(k) || 0) - e.n);
    else if (e.n > 0) granted.set(k, (granted.get(k) || 0) + e.n);
  }
  const local = new Map<string, number>();
  for (const l of data?.ledger || []) {
    if (typeof l.used === "number" && l.used > 0) local.set(bucketKey(l.t), (local.get(bucketKey(l.t)) || 0) + l.used);
  }
  const keys = [...new Set([...spent.keys(), ...local.keys()])].sort().reverse();
  return { g, spent, granted, local, keys };
}

export function renderUsageTab(): string {
  const { esc } = ctx!;
  if (!data) return `<div class="pt-card"><div class="pt-loading"><span class="pt-spin"></span> Loading usage...</div></div>`;
  const { g, spent, local, keys } = compute();
  const total = [...spent.values()].reduce((a, b) => a + b, 0);
  const days = new Set(g.map((e) => bucketKey(e.t).slice(0, 10))).size;
  const times = g.map((e) => e.t).sort();
  const range = times.length ? `${times[0].slice(0, 10)} to ${times[times.length - 1].slice(0, 10)}` : "no data imported";
  const shown = keys.slice(0, 30);
  const max = Math.max(1, ...shown.map((k) => spent.get(k) || 0));
  const chartKeys = [...shown].reverse();

  const bars = chartKeys
    .map((k) => {
      const v = spent.get(k) || 0;
      return `<div title="${esc(label(k))}: ${v} cr" style="flex:1;min-width:6px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:3px">
        <div style="font-size:9px;color:var(--color-text-secondary,#8e8e93)">${v ? fmt(v) : ""}</div>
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
      return `<tr><td>${esc(label(k))}</td><td style="text-align:right"><b>${s ? fmt(s) : "—"}</b></td><td style="text-align:right" class="pt-muted">${l ? fmt(l) : "—"}</td></tr>`;
    })
    .join("");

  return `
    <div class="pt-card pt-form" style="margin-bottom:12px">
      <div class="pt-form-row">
        <div class="pt-field"><label>Group by</label>
          <select id="us-gran"><option value="day" ${gran === "day" ? "selected" : ""}>Day</option><option value="week" ${gran === "week" ? "selected" : ""}>Week</option><option value="month" ${gran === "month" ? "selected" : ""}>Month</option></select></div>
        <div class="pt-field"><label>Account (Google activity log)</label>
          <select id="us-acct"><option value="all">All imported accounts</option>${data.accounts.map((a) => `<option value="${esc(a)}" ${acct === a ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></div>
        <div class="pt-field"><label>&nbsp;</label><button class="pt-btn" id="us-reload">Reload</button></div>
      </div>
      <div class="pt-hero" style="margin:8px 0 0">
        <div><b>${fmt(total)} credits spent</b> <span class="pt-muted">across ${days} day(s) · ${esc(range)}</span>
          <div class="pt-muted">Source: Google One activity log = whole account, every machine. Column "This machine" = only what the agent tracked here.</div></div>
      </div>
    </div>

    ${keys.length ? `
    <div class="pt-card" style="margin-bottom:12px">
      <div class="pt-card-subhead">Credits spent per ${gran}${keys.length > 30 ? " (latest 30)" : ""}</div>
      <div style="display:flex;align-items:flex-end;gap:4px;height:150px;overflow-x:auto">${bars}</div>
    </div>
    <div class="pt-card" style="margin-bottom:12px">
      <table style="width:100%;border-collapse:collapse;font-size:12.5px">
        <thead><tr class="pt-muted"><th style="text-align:left;padding:4px 0">Period</th><th style="text-align:right">Account-wide (Google)</th><th style="text-align:right">This machine</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>` : `<div class="pt-card" style="margin-bottom:12px"><div class="pt-muted">No usage yet. Import your Google One activity log below.</div></div>`}

    <div class="pt-card pt-form">
      <div class="pt-card-subhead">Import Google One activity (one account at a time)</div>
      <ol class="pt-muted" style="margin:0 0 10px 18px;padding:0">
        <li>Open <code>one.google.com/u/N/ai/activity</code> for the account you want and scroll to the table footer.</li>
        <li>Open the browser console (F12), paste the exporter script, press Enter. It pages through the whole log and downloads <code>gflow-activity.csv</code> (also copied to clipboard).</li>
        <li>Paste or choose the CSV here, name the account, and import. Re-importing the same range replaces it, so it is safe to repeat.</li>
      </ol>
      <div class="pt-form-actions" style="margin-bottom:8px"><button class="pt-btn" id="us-toggle-script">${showScript ? "Hide" : "Show"} exporter script</button>
        ${showScript ? `<button class="pt-btn" id="us-copy-script">Copy script</button>` : ""}</div>
      ${showScript ? `<textarea id="us-script" rows="6" readonly style="font-family:monospace;font-size:11px;margin-bottom:8px">${esc(exportScript)}</textarea>` : ""}
      <div class="pt-form-row">
        <div class="pt-field"><label>Account label (e.g. email)</label><input id="us-acct-name" type="text" value="${esc(importAcct)}" placeholder="you@gmail.com" /></div>
        <div class="pt-field"><label>CSV file</label><input id="us-file" type="file" accept=".csv,text/csv" /></div>
      </div>
      <div class="pt-field"><label>or paste CSV</label><textarea id="us-csv" rows="4" placeholder="iso_timestamp,type,amount">${esc(importCsv)}</textarea></div>
      <div class="pt-form-actions"><button class="pt-btn pt-btn-accent" id="us-import">Import</button>
        ${acct !== "all" ? `<button class="pt-btn" id="us-clear">Delete imported data for ${esc(acct)}</button>` : ""}</div>
    </div>`;
}

export function bindUsageTab(root: HTMLElement) {
  const c = ctx!;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
  $("us-gran")?.addEventListener("change", (e) => { gran = (e.target as HTMLSelectElement).value as any; c.render(); });
  $("us-acct")?.addEventListener("change", (e) => { acct = (e.target as HTMLSelectElement).value; c.render(); });
  $("us-reload")?.addEventListener("click", () => { data = null; c.render(); loadUsage(); });
  $("us-toggle-script")?.addEventListener("click", () => { showScript = !showScript; c.render(); });
  $("us-copy-script")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(exportScript); c.toast("Script copied", "ok"); }
    catch { ($("us-script") as HTMLTextAreaElement | null)?.select(); c.toast("Clipboard blocked: script selected, press Ctrl+C", "info"); }
  });
  $("us-acct-name")?.addEventListener("input", (e) => (importAcct = (e.target as HTMLInputElement).value));
  $("us-csv")?.addEventListener("input", (e) => (importCsv = (e.target as HTMLTextAreaElement).value));
  $("us-file")?.addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    importCsv = await f.text();
    c.render();
  });
  $("us-import")?.addEventListener("click", async () => {
    if (!importAcct.trim()) return c.toast("Enter an account label first.", "err");
    if (!importCsv.trim()) return c.toast("Choose or paste the CSV first.", "err");
    try {
      const sc = await c.call("app_usage_import", { account: importAcct.trim(), csv: importCsv });
      if (sc) data = sc as UsageData;
      if (sc?.ok) { importCsv = ""; acct = importAcct.trim(); }
      c.toast(sc?.message || "Done", sc?.ok ? "ok" : "err");
    } catch (e: any) { c.toast(`Import failed: ${e?.message || e}`, "err"); }
  });
  $("us-clear")?.addEventListener("click", async () => {
    try {
      const sc = await c.call("app_usage_clear", { account: acct });
      if (sc) data = sc as UsageData;
      acct = "all";
      c.toast(sc?.message || "Cleared", "ok");
    } catch (e: any) { c.toast(`Clear failed: ${e?.message || e}`, "err"); }
  });
}
