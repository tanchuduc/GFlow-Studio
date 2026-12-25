import { t, fmtNum, fmtDateTime } from "./i18n";

export interface RequestsCtx {
  esc: (s: unknown) => string;
  render: () => void;
  call?: (name: string, args: Record<string, unknown>) => Promise<any>;
  onTabChange?: (tab: string) => void;
}

export interface RequestHistoryEntry {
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

export interface RequestMediaItem {
  kind?: "video" | "image";
  media_id?: string;
  profile?: string;
  prompt?: string;
  model?: string;
  duration?: number | null;
  created_at?: string;
  status?: string;
}

export interface RequestsState {
  profiles?: Array<{ name: string; account?: string }>;
  creditHistory?: RequestHistoryEntry[];
  videos?: RequestMediaItem[];
  images?: RequestMediaItem[];
}

export interface RequestsUsageData {
  ledger?: Array<{ t: string; profile: string; used: number | null; action: string; model: string; note: string }>;
  accounts?: string[];
}

interface UnifiedRequestRow {
  id: string;
  timestamp: string;
  profile: string;
  email: string;
  model: string;
  action: string;
  creditsBefore: number | null;
  creditsAfter: number | null;
  creditsUsed: number | null;
  note: string;
  mediaStatus?: string;
  source: "history" | "ledger" | "media";
}

let ctx: RequestsCtx | null = null;
export function setRequestsCtx(c: RequestsCtx) {
  ctx = c;
}

let searchText = "";
let accountFilter = "all";
let modelFilter = "all";
let actionFilter = "all";
let statusFilter: "all" | "paid" | "free" = "all";
let visibleLimit = 50;
const MAX_ENTRIES = 500;
const PAGE_STEP = 50;

function tr(key: string, fallback: string, vars?: Record<string, string | number>): string {
  const res = t(key, vars);
  if (res && res !== key) return res;
  if (!vars) return fallback;
  return fallback.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

function normalizeAction(raw: string | undefined, kind?: string): string {
  const s = (raw || "").trim().toLowerCase();
  if (!s) return kind === "image" ? "t2i" : "gen";
  if (s.includes("t2v")) return "t2v";
  if (s.includes("i2v")) return "i2v";
  if (s.includes("t2i")) return "t2i";
  if (s.includes("extend")) return "extend";
  if (s.includes("upscale")) return "upscale";
  if (s.includes("edit")) return "edit";
  return raw!.trim();
}

function buildUnifiedRows(state: RequestsState, usageData?: RequestsUsageData | null): UnifiedRequestRow[] {
  const rows: UnifiedRequestRow[] = [];
  const dedupe = new Set<string>();
  const profileEmail = new Map<string, string>();
  for (const p of state?.profiles || []) {
    if (p.name && p.account) profileEmail.set(p.name, p.account);
  }

  for (const h of state?.creditHistory || []) {
    const key = `${h.timestamp}|${h.profile}|${h.model || ""}|${h.creditsUsed ?? ""}`;
    dedupe.add(key);
    rows.push({
      id: h.id || key,
      timestamp: h.timestamp || "",
      profile: h.profile || "default",
      email: h.email || profileEmail.get(h.profile) || "",
      model: (h.model || "").trim() || "—",
      action: normalizeAction(h.action),
      creditsBefore: typeof h.creditsBefore === "number" ? h.creditsBefore : null,
      creditsAfter: typeof h.creditsAfter === "number" ? h.creditsAfter : null,
      creditsUsed: typeof h.creditsUsed === "number" ? h.creditsUsed : null,
      note: h.note || "",
      source: "history",
    });
  }

  for (const l of usageData?.ledger || []) {
    const key = `${l.t}|${l.profile}|${l.model || ""}|${l.used ?? ""}`;
    if (dedupe.has(key)) continue;
    dedupe.add(key);
    rows.push({
      id: `ledger-${key}`,
      timestamp: l.t || "",
      profile: l.profile || "default",
      email: profileEmail.get(l.profile) || "",
      model: (l.model || "").trim() || "—",
      action: normalizeAction(l.action),
      creditsBefore: null,
      creditsAfter: null,
      creditsUsed: typeof l.used === "number" ? l.used : null,
      note: l.note || "",
      source: "ledger",
    });
  }

  // Merge failed/succeeded media items not already closely represented in creditHistory
  const allMedia = [...(state?.videos || []), ...(state?.images || [])];
  for (const m of allMedia) {
    if (!m.created_at) continue;
    const ms = +new Date(m.created_at);
    const prof = m.profile || "default";
    const mod = (m.model || "").trim();
    const hasMatch = rows.some((r) => {
      if (r.profile !== prof) return false;
      if (mod && r.model !== "—" && r.model.toLowerCase() !== mod.toLowerCase()) return false;
      const rms = +new Date(r.timestamp);
      return !Number.isNaN(ms) && !Number.isNaN(rms) && Math.abs(ms - rms) < 120_000;
    });
    if (hasMatch) continue;

    rows.push({
      id: m.media_id || `media-${m.created_at}-${prof}`,
      timestamp: m.created_at,
      profile: prof,
      email: profileEmail.get(prof) || "",
      model: mod || "—",
      action: normalizeAction(undefined, m.kind),
      creditsBefore: null,
      creditsAfter: null,
      creditsUsed: null,
      note: m.prompt ? m.prompt.slice(0, 80) : "",
      mediaStatus: m.status || "recorded",
      source: "media",
    });
  }

  rows.sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || ""));
  return rows.slice(0, MAX_ENTRIES);
}

export function renderRequestsTab(state: RequestsState, usageData?: RequestsUsageData | null): string {
  const esc = ctx?.esc ?? ((s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
  const allRows = buildUnifiedRows(state, usageData);

  const accountOptions = [...new Set(allRows.map((r) => r.profile).filter(Boolean))].sort();
  const modelOptions = [...new Set(allRows.map((r) => r.model).filter((m) => m && m !== "—"))].sort();
  const actionOptions = ["t2v", "i2v", "t2i", "extend", "upscale", "edit"];

  const q = searchText.trim().toLowerCase();
  const filtered = allRows.filter((r) => {
    if (accountFilter !== "all" && r.profile !== accountFilter && r.email !== accountFilter) return false;
    if (modelFilter !== "all" && r.model !== modelFilter) return false;
    if (actionFilter !== "all" && !r.action.toLowerCase().includes(actionFilter)) return false;
    if (statusFilter === "paid" && !(typeof r.creditsUsed === "number" && r.creditsUsed > 0)) return false;
    if (statusFilter === "free" && !(r.creditsUsed === 0 || r.creditsUsed === null)) return false;
    if (q) {
      const hay = `${r.profile} ${r.email} ${r.model} ${r.action} ${r.note} ${r.mediaStatus || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const shown = filtered.slice(0, visibleLimit);
  const hasMore = filtered.length > shown.length;
  const totalUsedShown = filtered.reduce((s, r) => s + (typeof r.creditsUsed === "number" && r.creditsUsed > 0 ? r.creditsUsed : 0), 0);

  return `
    <div class="pt-toolbar-head">
      <div>
        <div class="pt-section-title">${esc(tr("requests.title", "Requests & Credit Log"))}</div>
        <div class="pt-muted" style="font-size:12px">
          ${esc(tr("requests.summary", `${fmtNum(filtered.length)} matching entries · ${fmtNum(totalUsedShown)} cr total`, { count: fmtNum(filtered.length), credits: fmtNum(totalUsedShown) }))}
        </div>
      </div>
      ${
        searchText || accountFilter !== "all" || modelFilter !== "all" || actionFilter !== "all" || statusFilter !== "all"
          ? `<button class="pt-btn" data-req-reset>${esc(tr("requests.resetFilters", "Reset Filters"))}</button>`
          : ""
      }
    </div>

    <div class="pt-filter-bar">
      <input
        type="text"
        class="pt-search"
        data-req-search
        value="${esc(searchText)}"
        placeholder="${esc(tr("requests.searchPlaceholder", "Search note, profile, model, action..."))}"
      />

      <select class="pt-select-sm" data-req-account>
        <option value="all" ${accountFilter === "all" ? "selected" : ""}>${esc(tr("requests.allAccounts", "All Accounts"))}</option>
        ${accountOptions
          .map((a) => `<option value="${esc(a)}" ${accountFilter === a ? "selected" : ""}>${esc(a)}</option>`)
          .join("")}
      </select>

      <select class="pt-select-sm" data-req-model>
        <option value="all" ${modelFilter === "all" ? "selected" : ""}>${esc(tr("requests.allModels", "All Models"))}</option>
        ${modelOptions
          .map((m) => `<option value="${esc(m)}" ${modelFilter === m ? "selected" : ""}>${esc(m)}</option>`)
          .join("")}
      </select>

      <select class="pt-select-sm" data-req-action>
        <option value="all" ${actionFilter === "all" ? "selected" : ""}>${esc(tr("requests.allActions", "All Actions"))}</option>
        ${actionOptions
          .map((act) => `<option value="${esc(act)}" ${actionFilter === act ? "selected" : ""}>${esc(act)}</option>`)
          .join("")}
      </select>

      <select class="pt-select-sm" data-req-status>
        <option value="all" ${statusFilter === "all" ? "selected" : ""}>${esc(tr("requests.statusAll", "Status: All"))}</option>
        <option value="paid" ${statusFilter === "paid" ? "selected" : ""}>${esc(tr("requests.statusPaid", "Credits > 0"))}</option>
        <option value="free" ${statusFilter === "free" ? "selected" : ""}>${esc(tr("requests.statusFree", "0 cr / Free"))}</option>
      </select>
    </div>

    <div class="pt-table-wrap">
      <table class="pt-table">
        <thead>
          <tr>
            <th>${esc(tr("requests.colTime", "Time"))}</th>
            <th>${esc(tr("requests.colProfile", "Profile / Account"))}</th>
            <th>${esc(tr("requests.colModel", "Model"))}</th>
            <th>${esc(tr("requests.colAction", "Action"))}</th>
            <th>${esc(tr("requests.colDelta", "Before → After"))}</th>
            <th>${esc(tr("requests.colUsed", "Credits Used"))}</th>
            <th>${esc(tr("requests.colNote", "Note"))}</th>
          </tr>
        </thead>
        <tbody>
          ${
            shown.length === 0
              ? `<tr><td colspan="7" class="pt-empty-cell">${esc(tr("requests.empty", "No matching requests found."))}</td></tr>`
              : shown
                  .map((r) => {
                    const deltaStr =
                      r.creditsBefore !== null && r.creditsAfter !== null
                        ? `${fmtNum(r.creditsBefore)} → ${fmtNum(r.creditsAfter)}`
                        : r.creditsAfter !== null
                          ? `→ ${fmtNum(r.creditsAfter)}`
                          : "—";
                    const usedHtml =
                      typeof r.creditsUsed === "number" && r.creditsUsed > 0
                        ? `<span class="gold-txt" style="font-weight:700">-${esc(fmtNum(r.creditsUsed))} cr</span>`
                        : r.creditsUsed === 0
                          ? `<span class="ok-txt" style="font-weight:600">0 cr</span>`
                          : `<span class="pt-muted">—</span>`;
                    const statusBadge = r.mediaStatus
                      ? `<span class="pt-tag ${r.mediaStatus.toLowerCase().includes("fail") ? "err-txt" : "pt-tag-green"}" style="margin-right:6px">${esc(r.mediaStatus)}</span>`
                      : "";
                    return `
                      <tr>
                        <td class="pt-muted" style="white-space:nowrap;font-size:11.5px">${esc(fmtDateTime(r.timestamp))}</td>
                        <td>
                          <div style="font-weight:600;font-size:12.5px">${esc(r.profile)}</div>
                          ${r.email ? `<div class="pt-acc-email">${esc(r.email)}</div>` : ""}
                        </td>
                        <td style="font-size:12px">${esc(r.model)}</td>
                        <td><span class="pt-tag pt-tag-blue">${esc(r.action)}</span></td>
                        <td class="pt-muted" style="white-space:nowrap;font-size:12px">${esc(deltaStr)}</td>
                        <td style="white-space:nowrap">${usedHtml}</td>
                        <td style="max-width:260px;font-size:12px">
                          ${statusBadge}<span title="${esc(r.note)}" style="display:inline-block;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle">${esc(r.note || "—")}</span>
                        </td>
                      </tr>
                    `;
                  })
                  .join("")
          }
        </tbody>
      </table>
    </div>

    ${
      hasMore
        ? `<div style="display:flex;justify-content:center;margin-top:12px">
            <button class="pt-btn" data-req-more>
              ${esc(tr("requests.showMore", `Show more (${fmtNum(filtered.length - shown.length)} remaining)`, { remaining: fmtNum(filtered.length - shown.length) }))}
            </button>
          </div>`
        : ""
    }
  `;
}

export function bindRequestsTab(root: HTMLElement) {
  const searchEl = root.querySelector<HTMLInputElement>("[data-req-search]");
  if (searchEl) {
    searchEl.oninput = () => {
      const pos = searchEl.selectionStart ?? searchEl.value.length;
      searchText = searchEl.value;
      visibleLimit = PAGE_STEP;
      ctx?.render();
      requestAnimationFrame(() => {
        const next = root.querySelector<HTMLInputElement>("[data-req-search]");
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      });
    };
  }

  const acctEl = root.querySelector<HTMLSelectElement>("[data-req-account]");
  if (acctEl) {
    acctEl.onchange = () => {
      accountFilter = acctEl.value;
      visibleLimit = PAGE_STEP;
      ctx?.render();
    };
  }

  const modelEl = root.querySelector<HTMLSelectElement>("[data-req-model]");
  if (modelEl) {
    modelEl.onchange = () => {
      modelFilter = modelEl.value;
      visibleLimit = PAGE_STEP;
      ctx?.render();
    };
  }

  const actionEl = root.querySelector<HTMLSelectElement>("[data-req-action]");
  if (actionEl) {
    actionEl.onchange = () => {
      actionFilter = actionEl.value;
      visibleLimit = PAGE_STEP;
      ctx?.render();
    };
  }

  const statusEl = root.querySelector<HTMLSelectElement>("[data-req-status]");
  if (statusEl) {
    statusEl.onchange = () => {
      statusFilter = (statusEl.value as "all" | "paid" | "free") || "all";
      visibleLimit = PAGE_STEP;
      ctx?.render();
    };
  }

  const resetBtn = root.querySelector<HTMLButtonElement>("[data-req-reset]");
  if (resetBtn) {
    resetBtn.onclick = () => {
      searchText = "";
      accountFilter = "all";
      modelFilter = "all";
      actionFilter = "all";
      statusFilter = "all";
      visibleLimit = PAGE_STEP;
      ctx?.render();
    };
  }

  const moreBtn = root.querySelector<HTMLButtonElement>("[data-req-more]");
  if (moreBtn) {
    moreBtn.onclick = () => {
      visibleLimit = Math.min(MAX_ENTRIES, visibleLimit + PAGE_STEP);
      ctx?.render();
    };
  }
}
