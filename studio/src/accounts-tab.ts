import { fmtDate, fmtNum, t } from "./i18n";

export interface ProfileItem {
  name: string;
  account: string;
  isDefault: boolean;
  sessionPresent: boolean;
  lastUsed: string;
  dir: string;
  credits?: number | null;
  creditsError?: string | null;
  spentToday?: number;
  spent7d?: number;
  spent30d?: number;
  cycleTotal?: number;
}

export interface CreditHistoryEntry {
  id: string;
  timestamp: string;
  profile: string;
  email: string;
  action: string;
  model: string;
  note: string;
  creditsBefore: number | null;
  creditsAfter: number | null;
  creditsUsed: number | null;
}

export interface AccountsState {
  defaultProfile: string;
  defaultCredits?: number | null;
  totalPoolCredits?: number;
  totalSpentTracked?: number;
  profiles: ProfileItem[];
  creditHistory?: CreditHistoryEntry[];
}

export interface AccountsSettings {
  lowCreditThreshold?: number;
  cycleTotalCredits?: number;
}

export interface ProbeResult {
  ok: boolean;
  text: string;
}

export interface AccountsCtx {
  esc: (s: unknown) => string;
  render: () => void;
  busyAction: string | (() => string);
  authProbeResults: Record<string, ProbeResult> | (() => Record<string, ProbeResult>);
  onOpenAdd: () => void;
  onSwitch: (profileName: string) => void;
  onVerify: (profileName: string) => void;
  onRemove: (profileName: string) => void;
  onViewUsage: (profileName: string) => void;
}

let ctx: AccountsCtx | null = null;
let accountSearch = "";
let accountFilter: "all" | "active" | "has_credits" | "low" = "all";

export function setAccountsCtx(c: AccountsCtx) {
  ctx = c;
}

function getBusy(): string {
  if (!ctx) return "";
  return typeof ctx.busyAction === "function" ? ctx.busyAction() : ctx.busyAction;
}

function getProbes(): Record<string, ProbeResult> {
  if (!ctx) return {};
  return typeof ctx.authProbeResults === "function" ? ctx.authProbeResults() : ctx.authProbeResults;
}

function initials(name: string, email: string): string {
  const src = (email || name || "G").trim();
  return src.slice(0, 1).toUpperCase();
}

function avatarColor(name: string): string {
  const palette = ["#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#3b82f6", "#ef4444"];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

interface SpendStats {
  today: number;
  d7: number;
  d30: number;
  activeDays30: number;
}

function computeSpendByProfile(
  profiles: ProfileItem[],
  history: CreditHistoryEntry[] | undefined
): Map<string, SpendStats> {
  const map = new Map<string, SpendStats>();
  const earliest30 = new Map<string, number>();

  for (const p of profiles) {
    map.set(p.name, {
      today: p.spentToday ?? 0,
      d7: p.spent7d ?? 0,
      d30: p.spent30d ?? 0,
      activeDays30: 1,
    });
  }

  if (!Array.isArray(history) || history.length === 0) return map;

  const now = new Date();
  const nowMs = +now;
  const todayStart = +new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d7Start = nowMs - 7 * 86400000;
  const d30Start = nowMs - 30 * 86400000;

  const emailToProfile = new Map<string, string>();
  for (const p of profiles) {
    if (p.account) emailToProfile.set(p.account.toLowerCase(), p.name);
  }

  // Only accumulate from creditHistory for profiles that don't already have explicit server-side totals
  const hasExplicit = new Set(
    profiles
      .filter((p) => typeof p.spent30d === "number" || typeof p.spent7d === "number" || typeof p.spentToday === "number")
      .map((p) => p.name)
  );

  for (const h of history) {
    if (typeof h.creditsUsed !== "number" || h.creditsUsed <= 0) continue;
    const target = h.profile || (h.email ? emailToProfile.get(h.email.toLowerCase()) : "") || "";
    if (!target || hasExplicit.has(target)) continue;

    const ts = +new Date(h.timestamp);
    if (!Number.isFinite(ts)) continue;

    let cur = map.get(target);
    if (!cur) {
      cur = { today: 0, d7: 0, d30: 0, activeDays30: 1 };
      map.set(target, cur);
    }

    if (ts >= d30Start) {
      cur.d30 += h.creditsUsed;
      const prevMin = earliest30.get(target);
      if (prevMin === undefined || ts < prevMin) earliest30.set(target, ts);
    }
    if (ts >= d7Start) cur.d7 += h.creditsUsed;
    if (ts >= todayStart) cur.today += h.creditsUsed;
  }

  for (const [name, minTs] of earliest30.entries()) {
    const cur = map.get(name);
    if (cur) {
      cur.activeDays30 = Math.max(1, Math.min(30, Math.ceil((nowMs - minTs) / 86400000)));
    }
  }

  return map;
}

export function renderAccountsTab(state: AccountsState, settings?: AccountsSettings): string {
  const esc = ctx?.esc ?? ((s: unknown) => String(s ?? ""));
  const busy = getBusy();
  const probes = getProbes();
  const profiles = state.profiles || [];
  const lowThreshold = settings?.lowCreditThreshold ?? 500;
  const defaultCycle = settings?.cycleTotalCredits ?? 0;

  const activeAcc = profiles.find((p) => p.isDefault) || profiles[0] || null;
  const spendMap = computeSpendByProfile(profiles, state.creditHistory);

  const poolTotal =
    typeof state.totalPoolCredits === "number"
      ? state.totalPoolCredits
      : profiles.reduce((sum, p) => sum + (typeof p.credits === "number" ? p.credits : 0), 0);

  let totalSpent30d = 0;
  for (const p of profiles) {
    totalSpent30d += spendMap.get(p.name)?.d30 ?? 0;
  }
  if (totalSpent30d === 0 && typeof state.totalSpentTracked === "number") {
    totalSpent30d = state.totalSpentTracked;
  }

  const lowCount = profiles.filter((p) => typeof p.credits === "number" && p.credits < lowThreshold).length;
  const maxCreds = Math.max(1, ...profiles.map((p) => (typeof p.credits === "number" ? p.credits : 0)));

  // Active account quota & burn rate
  const activeRem = activeAcc && typeof activeAcc.credits === "number" ? activeAcc.credits : 0;
  const activeStats = activeAcc ? spendMap.get(activeAcc.name) : undefined;
  const activeSpent30d = activeStats?.d30 ?? 0;
  const activeCycleTotal = Math.max(1, activeAcc?.cycleTotal ?? defaultCycle, activeRem + activeSpent30d);
  const activeRemPct = activeAcc && typeof activeAcc.credits === "number"
    ? Math.min(100, Math.round((activeRem / activeCycleTotal) * 100))
    : 0;
  const activeSpentPct = Math.min(100 - activeRemPct, Math.round((activeSpent30d / activeCycleTotal) * 100));
  const avgDaily = activeSpent30d > 0 ? Math.round(activeSpent30d / (activeStats?.activeDays30 || 1)) : 0;
  const estDaysLeft = avgDaily > 0 && activeAcc && typeof activeAcc.credits === "number"
    ? Math.floor(activeRem / avgDaily)
    : null;

  const poolCycle = Math.max(1, poolTotal + totalSpent30d);
  const poolRemPct = Math.min(100, Math.round((poolTotal / poolCycle) * 100));
  const poolSpentPct = Math.min(100 - poolRemPct, Math.round((totalSpent30d / poolCycle) * 100));

  const isLowOrEmpty = (p: ProfileItem) =>
    typeof p.credits !== "number" || p.credits <= 0 || p.credits < lowThreshold;

  const filtered = profiles.filter((p) => {
    if (accountFilter === "active" && !p.isDefault) return false;
    if (accountFilter === "has_credits" && !(typeof p.credits === "number" && p.credits > 0)) return false;
    if (accountFilter === "low" && !isLowOrEmpty(p)) return false;
    if (accountSearch.trim()) {
      const q = accountSearch.toLowerCase();
      return p.name.toLowerCase().includes(q) || (p.account || "").toLowerCase().includes(q);
    }
    return true;
  });

  const lowBadgeCount = profiles.filter(isLowOrEmpty).length;

  return `
    ${
      activeAcc
        ? `
        <div class="pt-section-label">${esc(t("Current active Flow account"))}</div>
        <div class="pt-hero">
          <div class="pt-hero-left">
            <div class="pt-avatar" style="background:${avatarColor(activeAcc.name)}">${esc(initials(activeAcc.name, activeAcc.account))}</div>
            <div>
              <div class="pt-hero-name" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <span>${esc(activeAcc.name)}</span>
                <span class="pt-tag pt-tag-gold">${esc(t("Active"))}</span>
                <span class="pt-tag pt-tag-blue">${esc(t("Google Flow"))}</span>
              </div>
              <div class="pt-hero-email">${esc(activeAcc.account || t("Signed in via Chrome"))}</div>
            </div>
          </div>
          <div class="pt-gold-pill">✦ ${typeof activeAcc.credits === "number" ? esc(fmtNum(activeAcc.credits)) : "N/A"} ${esc(t("credits"))}</div>
        </div>

        <div class="pt-card pt-quota-card">
          <div class="pt-card-subhead">${esc(t("Credit Pool & Burn Rate"))}</div>
          <div class="pt-quota-grid">
            <div class="pt-quota-col">
              <div class="pt-quota-row">
                <span>${esc(t("Active account quota"))}</span>
                <strong>${esc(t("Remaining {rem} cr · Spent 30d {spent} cr", { rem: fmtNum(activeRem), spent: fmtNum(activeSpent30d) }))}</strong>
              </div>
              <div class="pt-bar" style="display:flex">
                <div class="pt-bar-fill pt-bar-gold" style="width:${activeRemPct}%"></div>
                <div class="pt-bar-fill" style="width:${activeSpentPct}%;background:rgba(248,113,113,0.55)"></div>
              </div>
              <div class="pt-quota-foot">
                ${
                  avgDaily > 0
                    ? esc(t("Avg {avg} cr/day · Est. {days} days left", {
                        avg: fmtNum(avgDaily),
                        days: estDaysLeft !== null ? fmtNum(estDaysLeft) : "—",
                      }))
                    : esc(t("Avg 0 cr/day · No recent spend"))
                }
              </div>
            </div>
            <div class="pt-quota-col">
              <div class="pt-quota-row">
                <span>${esc(t("Pool {pool} cr", { pool: fmtNum(poolTotal) }))} (${profiles.length} ${esc(t("accounts"))})</span>
                <strong>-${esc(fmtNum(totalSpent30d))} cr (30d)</strong>
              </div>
              <div class="pt-bar" style="display:flex">
                <div class="pt-bar-fill pt-bar-green" style="width:${poolRemPct}%"></div>
                <div class="pt-bar-fill" style="width:${poolSpentPct}%;background:rgba(248,113,113,0.55)"></div>
              </div>
              <div class="pt-quota-foot">
                ${esc(t("Low-credit accounts (< {n} cr):", { n: fmtNum(lowThreshold) }))}
                <strong class="${lowCount > 0 ? "warn-txt" : "ok-txt"}">${lowCount}</strong>
              </div>
            </div>
          </div>
        </div>
      `
        : ""
    }

    <div class="pt-toolbar-head">
      <div class="pt-section-title">${esc(t("Accounts"))} (${profiles.length})</div>
      <div class="pt-toolbar-right">
        <button class="pt-btn pt-btn-accent" id="btn-open-add" ${busy ? "disabled" : ""}>+ ${esc(t("Add account"))}</button>
      </div>
    </div>

    <div class="pt-filter-bar">
      <input id="acc-search" class="pt-search" type="search" placeholder="${esc(t("Search accounts..."))}" value="${esc(accountSearch)}" />
      <div class="pt-pill-group">
        <button class="pt-pill-tab ${accountFilter === "all" ? "active" : ""}" data-acc-filter="all">${esc(t("All"))} ${profiles.length}</button>
        <button class="pt-pill-tab ${accountFilter === "active" ? "active" : ""}" data-acc-filter="active">${esc(t("Active"))}</button>
        <button class="pt-pill-tab ${accountFilter === "has_credits" ? "active" : ""}" data-acc-filter="has_credits">${esc(t("Has Credits"))}</button>
        <button class="pt-pill-tab ${accountFilter === "low" ? "active" : ""}" data-acc-filter="low">${esc(t("Low / Empty"))} ${lowBadgeCount ? `(${lowBadgeCount})` : ""}</button>
      </div>
    </div>

    <div class="pt-table-wrap">
      <table class="pt-table">
        <thead>
          <tr>
            <th>${esc(t("Account"))}</th>
            <th>${esc(t("Total / Spent / Remaining"))}</th>
            <th>${esc(t("Session"))}</th>
            <th>${esc(t("Last used"))}</th>
            <th style="text-align:right">${esc(t("Actions"))}</th>
          </tr>
        </thead>
        <tbody>
          ${
            filtered.length === 0
              ? `<tr><td colspan="5" class="pt-empty-cell">${esc(t("No matching accounts. Click + Add account to sign in with Chrome."))}</td></tr>`
              : filtered
                  .map((p) => {
                    const rem = typeof p.credits === "number" ? p.credits : null;
                    const st = spendMap.get(p.name) || { today: 0, d7: 0, d30: 0, activeDays30: 1 };
                    const isLow = rem !== null && rem < lowThreshold;
                    const poolShare = rem !== null && poolTotal > 0 ? Math.round((rem / poolTotal) * 100) : 0;
                    const denom = Math.max(1, (rem ?? 0) + st.d30, p.cycleTotal ?? 0, maxCreds);
                    const remBarPct = rem !== null ? Math.min(100, Math.round((rem / denom) * 100)) : 0;
                    const spentBarPct = Math.min(100 - remBarPct, Math.round((st.d30 / denom) * 100));
                    const probe = probes[p.name];

                    return `
                      <tr class="${p.isDefault ? "pt-row-active" : ""}">
                        <td>
                          <div class="pt-acc-cell">
                            <div class="pt-avatar pt-avatar-sm" style="background:${avatarColor(p.name)}">${esc(initials(p.name, p.account))}</div>
                            <div>
                              <div class="pt-acc-name" style="flex-wrap:wrap">
                                <span>${esc(p.name)}</span>
                                ${p.isDefault ? `<span class="pt-tag pt-tag-gold">${esc(t("Active"))}</span>` : ""}
                                ${
                                  isLow
                                    ? `<span class="pt-tag" style="background:rgba(245,158,11,0.16);color:#fbbf24;border:1px solid rgba(245,158,11,0.35)">${rem === 0 ? esc(t("Empty")) : esc(t("Low credit"))}</span>`
                                    : ""
                                }
                              </div>
                              <div class="pt-acc-email">${esc(p.account || "—")}</div>
                              ${probe ? `<div class="pt-probe ${probe.ok ? "ok-txt" : "err-txt"}">${esc(probe.text)}</div>` : ""}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div class="pt-cred-cell" style="min-width:210px">
                            <div class="pt-cred-pill">
                              <span class="pt-cred-label">${esc(t("Remaining"))}</span>
                              <span class="pt-cred-val ${isLow ? "warn-txt" : ""}">${rem !== null ? `${esc(fmtNum(rem))} cr` : "N/A"}</span>
                            </div>
                            <div style="display:flex;justify-content:space-between;gap:8px;font-size:11px;margin-top:4px" class="pt-muted">
                              <span>${esc(t("Spent"))}: ${esc(fmtNum(st.today))} / ${esc(fmtNum(st.d7))} / ${esc(fmtNum(st.d30))}</span>
                              <span>${p.cycleTotal ? `${esc(t("Cycle"))} ${esc(fmtNum(p.cycleTotal))}` : `${esc(t("Pool"))} ${poolShare}%`}</span>
                            </div>
                            <div class="pt-mini-bar" style="display:flex">
                              <div class="pt-mini-fill" style="width:${remBarPct}%;background:${isLow ? "#f59e0b" : "#10b981"}"></div>
                              <div class="pt-mini-fill" style="width:${spentBarPct}%;background:rgba(248,113,113,0.6)"></div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span class="pt-dot-status ${p.sessionPresent ? "ok-txt" : "warn-txt"}">● ${p.sessionPresent ? esc(t("Ready")) : esc(t("Signed out"))}</span>
                        </td>
                        <td class="pt-muted">${p.isDefault ? esc(t("Active")) : esc(fmtDate(p.lastUsed))}</td>
                        <td style="text-align:right; white-space:nowrap;">
                          ${!p.isDefault ? `<button class="pt-icon-btn pt-icon-switch" data-switch-profile="${esc(p.name)}" title="${esc(t("Switch to this account"))}" ${busy ? "disabled" : ""}>${esc(t("Switch"))}</button>` : ""}
                          <button class="pt-icon-btn" data-verify-profile="${esc(p.name)}" title="${esc(t("Verify session"))}" ${busy ? "disabled" : ""}>${esc(t("Verify"))}</button>
                          <button class="pt-icon-btn" data-usage-profile="${esc(p.name)}" title="${esc(t("View usage"))}" ${busy ? "disabled" : ""}>${esc(t("Usage"))}</button>
                          <button class="pt-icon-btn pt-icon-danger" data-remove-profile="${esc(p.name)}" title="${esc(t("Logout & remove profile"))}" ${busy ? "disabled" : ""}>✕</button>
                        </td>
                      </tr>
                    `;
                  })
                  .join("")
          }
        </tbody>
      </table>
    </div>
  `;
}

export function bindAccountsTab(root: HTMLElement) {
  const c = ctx;
  if (!c) return;

  const searchEl = root.querySelector<HTMLInputElement>("#acc-search");
  searchEl?.addEventListener("input", (e) => {
    const target = e.target as HTMLInputElement;
    const pos = target.selectionStart ?? target.value.length;
    accountSearch = target.value;
    c.render();
    const nextSearch = document.getElementById("acc-search") as HTMLInputElement | null;
    if (nextSearch) {
      nextSearch.focus();
      nextSearch.setSelectionRange(pos, pos);
    }
  });

  root.querySelectorAll<HTMLElement>("[data-acc-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      accountFilter = (btn.dataset.accFilter as typeof accountFilter) || "all";
      c.render();
    });
  });

  root.querySelector<HTMLElement>("#btn-open-add")?.addEventListener("click", () => {
    c.onOpenAdd();
  });

  root.querySelectorAll<HTMLElement>("[data-switch-profile]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.switchProfile;
      if (name) c.onSwitch(name);
    });
  });

  root.querySelectorAll<HTMLElement>("[data-verify-profile]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.verifyProfile;
      if (name) c.onVerify(name);
    });
  });

  root.querySelectorAll<HTMLElement>("[data-usage-profile]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.usageProfile;
      if (name) c.onViewUsage(name);
    });
  });

  root.querySelectorAll<HTMLElement>("[data-remove-profile]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.removeProfile;
      if (name) c.onRemove(name);
    });
  });
}
