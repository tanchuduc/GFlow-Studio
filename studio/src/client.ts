import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import { bindFilmTab, renderFilmTab, setFilmCtx } from "./film";
import { bindUsageTab, loadUsage, renderUsageTab, setUsageCtx, usageLoaded } from "./usage";

interface ProfileItem {
  name: string;
  account: string;
  isDefault: boolean;
  sessionPresent: boolean;
  lastUsed: string;
  dir: string;
  credits?: number | null;
  creditsError?: string | null;
}

interface CreditHistoryEntry {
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

interface MediaItem {
  kind: "video" | "image";
  media_id: string;
  profile: string;
  project_id: string;
  prompt: string;
  aspect: string;
  model: string;
  duration: number | null;
  created_at: string;
  local_path: string | null;
  file_exists: boolean;
  status: string;
}

interface DashboardState {
  initialTab?: "overview" | "generations" | "accounts" | "generate" | "film" | "usage";
  pluginVersion?: string;
  version: string;
  defaultProfile: string;
  defaultCredits?: number | null;
  totalPoolCredits?: number;
  totalSpentTracked?: number;
  profiles: ProfileItem[];
  creditHistory?: CreditHistoryEntry[];
  stats: any;
  videos: MediaItem[];
  images: MediaItem[];
  updatedAt: string;
  stale?: boolean;
}

interface UpdateInfo {
  status: "available" | "current" | "no-release" | "unconfigured" | "error" | "updated";
  currentVersion?: string;
  latestVersion?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  error?: string;
  message?: string;
}

const app = new App({ name: "GFlow Studio", version: "1.3.0" }, {});

setUsageCtx({
  esc,
  render: () => render(),
  call: async (name, args) => {
    const res = await app.callServerTool({ name, arguments: args });
    return res?.structuredContent;
  },
  toast: (m, k) => setToast(m, k),
});

setFilmCtx({
  esc,
  render: () => render(),
  send: (t) => sendMessageToChat(t),
  toast: (m, k) => setToast(m, k),
  profile: () => formProfile || state?.defaultProfile || "default",
});

let state: DashboardState | null = null;
let activeTab: "overview" | "generations" | "accounts" | "generate" | "film" | "usage" = "accounts";
let accountSearch = "";
let accountFilter: "all" | "active" | "has_credits" = "all";
let genSearch = "";
let genProfileFilter = "all";
let genKindFilter: "all" | "video" | "image" = "all";
let showAddModal = false;
let addProfileInput = "";
let addEmailInput = "";
let addSetDefault = true;
let toastMsg = "";
let toastKind: "info" | "ok" | "err" = "info";
let busyAction = "";
let authProbeResults: Record<string, { ok: boolean; text: string }> = {};
let updateInfo: UpdateInfo | null = null;
let updateDismissed = false;
let checkingUpdate = false;
let applyingUpdate = false;
let backgroundSyncStarted = false;

// Quick Generate form state
let formMode: "video_t2v" | "video_i2v" | "image_t2i" = "video_i2v";
let formModel = "veo_lite_lp";
let formAspect = "9:16";
let formDuration = "8";
let formProfile = "";
let formRefPath = "";
let formPrompt = "";
let formNoText = true;

function esc(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtNum(n: number | null | undefined): string {
  if (typeof n !== "number" || Number.isNaN(n)) return "—";
  return n.toLocaleString("en-US");
}

function fmtDate(iso: string): string {
  if (!iso) return "—";
  return iso.slice(0, 16).replace("T", " ");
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

function setToast(msg: string, kind: "info" | "ok" | "err" = "info") {
  toastMsg = msg;
  toastKind = kind;
  render();
}

function toFileUri(winOrPosixPath: string): string {
  const normalized = winOrPosixPath.replace(/\\/g, "/");
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return "file:///" + encodeURI(normalized);
  }
  return "file://" + encodeURI(normalized);
}

function extractOutcomes(stats: any): { succeeded: number; failed: number; models: Record<string, number> } {
  const empty = { succeeded: 0, failed: 0, models: {} as Record<string, number> };
  if (!stats || typeof stats !== "object") return empty;
  const stack = [stats];
  let succeeded = 0;
  let failed = 0;
  const models: Record<string, number> = {};
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || typeof cur !== "object") continue;
    if (cur.outcomes && typeof cur.outcomes === "object") {
      succeeded += Number(cur.outcomes.succeeded || 0);
      failed += Number(cur.outcomes.failed || 0);
    }
    if (cur.models && typeof cur.models === "object") {
      for (const [k, v] of Object.entries(cur.models)) {
        if (typeof v === "number") models[k] = (models[k] || 0) + v;
      }
    }
    for (const val of Object.values(cur)) {
      if (val && typeof val === "object" && !Array.isArray(val)) stack.push(val);
    }
  }
  return { succeeded, failed, models };
}

function buildCliPreview(): string {
  const prof = formProfile || state?.defaultProfile || "default";
  const promptFull = formNoText
    ? `${formPrompt.trim()}${formPrompt.trim() ? ", " : ""}no text, no subtitles, no watermarks`
    : formPrompt.trim();
  const safePrompt = promptFull.replace(/"/g, '\\"');
  if (formMode === "video_i2v") {
    const refPart = formRefPath.trim() ? ` --initial-frame "${formRefPath.trim()}"` : " --initial-frame <path/to/image.jpg>";
    return `gflow video i2v --profile ${prof} --model ${formModel} --aspect ${formAspect} --duration ${formDuration}${refPart} "${safePrompt || "<your prompt>"}"`;
  }
  if (formMode === "video_t2v") {
    return `gflow video t2v --profile ${prof} --model ${formModel} --aspect ${formAspect} --duration ${formDuration} "${safePrompt || "<your prompt>"}"`;
  }
  return `gflow image t2i --profile ${prof} --model ${formModel} --aspect ${formAspect} "${safePrompt || "<your prompt>"}"`;
}

function buildAgentPrompt(): string {
  const prof = formProfile || state?.defaultProfile || "default";
  const promptFull = formNoText
    ? `${formPrompt.trim()}, no text, no subtitles, no watermarks`
    : formPrompt.trim();
  if (formMode === "video_i2v") {
    return [
      `Use Google Flow (gflow) to generate a video (I2V) and report credits used:`,
      `- Profile: ${prof}`,
      `- Model: ${formModel}`,
      `- Aspect: ${formAspect}`,
      `- Duration: ${formDuration}s`,
      `- Start frame: ${formRefPath.trim() || "(please ask or select start frame)"}`,
      `- Prompt: ${promptFull}`,
    ].join("\n");
  }
  if (formMode === "video_t2v") {
    return [
      `Use Google Flow (gflow) to generate a video (T2V) and report credits used:`,
      `- Profile: ${prof}`,
      `- Model: ${formModel}`,
      `- Aspect: ${formAspect}`,
      `- Duration: ${formDuration}s`,
      `- Prompt: ${promptFull}`,
    ].join("\n");
  }
  return [
    `Use Google Flow (gflow) to generate an image (T2I) and report credits used:`,
    `- Profile: ${prof}`,
    `- Model: ${formModel}`,
    `- Aspect: ${formAspect}`,
    `- Prompt: ${promptFull}`,
  ].join("\n");
}

async function checkPluginUpdate(force = false) {
  if (checkingUpdate || applyingUpdate) return;
  checkingUpdate = true;
  if (force) {
    busyAction = "Checking for GFlow Studio updates...";
    render();
  }
  try {
    const res = await app.callServerTool({
      name: "app_check_update",
      arguments: { force },
    });
    const sc = res?.structuredContent as UpdateInfo | undefined;
    if (sc) {
      updateInfo = sc;
      if (sc.status === "available") {
        updateDismissed = false;
        if (force) setToast(`Update v${sc.latestVersion} is available!`, "info");
      } else if (force) {
        if (sc.status === "current") {
          setToast(`GFlow Studio v${sc.currentVersion} is up to date.`, "ok");
        } else if (sc.status === "no-release") {
          setToast(`No GitHub releases published yet (current v${sc.currentVersion}).`, "info");
        } else if (sc.status === "error") {
          setToast(`Update check failed: ${sc.error || "Unknown error"}`, "err");
        }
      }
    }
  } catch (e: any) {
    if (force) setToast(`Update check failed: ${e?.message || e}`, "err");
  } finally {
    checkingUpdate = false;
    if (force) busyAction = "";
    render();
  }
}

async function applyPluginUpdate() {
  if (applyingUpdate || !updateInfo?.latestVersion) return;
  applyingUpdate = true;
  const targetVer = updateInfo.latestVersion;
  busyAction = `Downloading & installing GFlow Studio v${targetVer}...`;
  render();
  try {
    const res = await app.callServerTool({
      name: "app_apply_update",
      arguments: { expectedVersion: targetVer },
    });
    const sc = res?.structuredContent as any;
    if (sc?.ok) {
      updateInfo = {
        status: "updated",
        latestVersion: sc.version || targetVer,
        message: sc.message || `Updated to v${targetVer}. Reload or restart Antigravity to apply.`,
      };
      setToast(updateInfo.message!, "ok");
    } else {
      setToast(sc?.message || "Update failed", "err");
    }
  } catch (e: any) {
    setToast(`Update failed: ${e?.message || e}`, "err");
  } finally {
    applyingUpdate = false;
    busyAction = "";
    render();
  }
}

async function refreshDashboard(options: { silent?: boolean } = {}) {
  const { silent = false } = options;
  busyAction = silent ? "Syncing live..." : "Refreshing...";
  render();
  try {
    const res = await app.callServerTool({
      name: "app_refresh_dashboard",
      arguments: { limit: 40 },
    });
    if (res?.structuredContent) {
      state = res.structuredContent as unknown as DashboardState;
      if (!formProfile && state.defaultProfile) formProfile = state.defaultProfile;
      if (!silent) setToast("Synced live profiles & credits", "ok");
    }
  } catch (e: any) {
    if (!silent) setToast(`Refresh failed: ${e?.message || e}`, "err");
  } finally {
    busyAction = "";
    render();
  }
}

async function switchProfile(profileName: string) {
  busyAction = `Switching to ${profileName}...`;
  render();
  try {
    const res = await app.callServerTool({
      name: "app_switch_profile",
      arguments: { profile: profileName },
    });
    const sc = res?.structuredContent as any;
    if (sc) {
      state = sc as DashboardState;
      formProfile = profileName;
      setToast(sc.ok ? `Active account switched to ${profileName}` : sc.message || "Switch failed", sc.ok ? "ok" : "err");
    }
  } catch (e: any) {
    setToast(`Switch failed: ${e?.message || e}`, "err");
  } finally {
    busyAction = "";
    render();
  }
}

async function verifyProfile(profileName: string) {
  busyAction = `Verifying ${profileName}...`;
  render();
  try {
    const res = await app.callServerTool({
      name: "app_check_auth",
      arguments: { profile: profileName },
    });
    const sc = res?.structuredContent as any;
    if (sc) {
      authProbeResults[profileName] = {
        ok: Boolean(sc.ok),
        text: sc.verifiedEmail
          ? `Verified (${sc.verifiedEmail})${typeof sc.credits === "number" ? ` · ${fmtNum(sc.credits)} cr` : ""}`
          : sc.output || "Checked",
      };
      setToast(
        sc.ok ? `Session verified for ${profileName}` : `Session issue on ${profileName}`,
        sc.ok ? "ok" : "err"
      );
    }
  } catch (e: any) {
    setToast(`Verify error: ${e?.message || e}`, "err");
  } finally {
    busyAction = "";
    render();
  }
}

async function submitAddAccount() {
  const cleanName = addProfileInput.trim().replace(/[^a-zA-Z0-9._-]/g, "");
  if (!cleanName) {
    setToast("Enter a valid profile name (letters, numbers, -, _).", "err");
    return;
  }
  showAddModal = false;
  busyAction = `Opening Chrome for ${cleanName}... Sign in until Flow editor loads.`;
  render();
  try {
    const res = await app.callServerTool({
      name: "app_add_account",
      arguments: {
        profile: cleanName,
        account: addEmailInput.trim() || undefined,
        setDefault: addSetDefault,
      },
    });
    const sc = res?.structuredContent as any;
    if (sc) {
      state = sc as DashboardState;
      addProfileInput = "";
      addEmailInput = "";
      setToast(
        sc.ok ? `Account ${cleanName} added and verified!` : sc.message || "Chrome sign-in cancelled or failed",
        sc.ok ? "ok" : "err"
      );
    }
  } catch (e: any) {
    setToast(`Add account failed: ${e?.message || e}`, "err");
  } finally {
    busyAction = "";
    render();
  }
}

async function removeProfile(profileName: string) {
  busyAction = `Removing ${profileName}...`;
  render();
  try {
    const res = await app.callServerTool({
      name: "app_remove_account",
      arguments: { profile: profileName },
    });
    const sc = res?.structuredContent as any;
    if (sc) {
      state = sc as DashboardState;
      setToast(sc.ok ? `Removed profile ${profileName}` : sc.message || "Remove failed", sc.ok ? "ok" : "err");
    }
  } catch (e: any) {
    setToast(`Remove failed: ${e?.message || e}`, "err");
  } finally {
    busyAction = "";
    render();
  }
}

async function openLocalFile(filePath: string) {
  try {
    const uri = toFileUri(filePath);
    const result = await app.request(
      {
        method: "com.google.antigravity/toggle-aux-pane",
        params: { tabType: "fileView", uri },
      },
      z.object({ isError: z.boolean().optional() }).passthrough()
    );
    if ((result as any)?.isError) {
      setToast(`Path: ${filePath}`, "info");
    } else {
      setToast(`Opened ${filePath.split(/[\\/]/).pop()}`, "ok");
    }
  } catch {
    setToast(`Path: ${filePath}`, "info");
  }
}

async function sendMessageToChat(text: string) {
  const caps = app.getHostCapabilities() as any;
  if (!caps?.message) {
    setToast("Open GFlow Studio from a chat side pane (+) to send directly to the agent.", "info");
    return;
  }
  try {
    await app.sendMessage({
      role: "user",
      content: [{ type: "text", text }],
    });
    setToast("Sent request to active conversation", "ok");
  } catch (e: any) {
    setToast(`Send failed: ${e?.message || e}`, "err");
  }
}

async function attachPromptContext(text: string, label: string) {
  const caps = app.getHostCapabilities() as any;
  if (!caps?.updateModelContext) {
    setToast("Context attach is only available inside a conversation side pane.", "info");
    return;
  }
  try {
    await app.updateModelContext({
      content: [
        {
          type: "text",
          text,
          _meta: { "com.google.antigravity/ui": { label } },
        } as any,
      ],
    });
    setToast(`Attached "${label}" to next message`, "ok");
  } catch (e: any) {
    setToast(`Attach failed: ${e?.message || e}`, "err");
  }
}

function renderDonut(models: Record<string, number>): string {
  const entries = Object.entries(models).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total === 0) return `<div class="pt-empty-sm">No model generations recorded yet.</div>`;
  const colors = ["#60a5fa", "#f59e0b", "#34d399", "#a78bfa", "#f472b6"];
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = entries
    .map(([, val], idx) => {
      const frac = val / total;
      const dash = frac * c;
      const svg = `<circle cx="56" cy="56" r="${r}" fill="none" stroke="${colors[idx % colors.length]}" stroke-width="11" stroke-dasharray="${dash} ${c - dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 56 56)"/>`;
      offset += dash;
      return svg;
    })
    .join("");

  const legend = entries
    .map(([name, val], idx) => {
      const pct = ((val / total) * 100).toFixed(1);
      return `
        <div class="pt-legend-row">
          <span class="pt-legend-dot" style="background:${colors[idx % colors.length]}"></span>
          <span class="pt-legend-name">${esc(name)}</span>
          <span class="pt-legend-val">${val}</span>
          <span class="pt-legend-pct">${pct}%</span>
        </div>
      `;
    })
    .join("");

  return `
    <div class="pt-donut-wrap">
      <svg width="112" height="112" viewBox="0 0 112 112">
        <circle cx="56" cy="56" r="${r}" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="11"/>
        ${arcs}
        <text x="56" y="54" text-anchor="middle" fill="currentColor" font-size="16" font-weight="700">${total}</text>
        <text x="56" y="69" text-anchor="middle" fill="#9ca3af" font-size="10">Runs</text>
      </svg>
      <div class="pt-legend">${legend}</div>
    </div>
  `;
}

function renderAccountsTab(st: DashboardState): string {
  const activeAcc = st.profiles.find((p) => p.isDefault) || st.profiles[0] || null;
  const maxCreds = Math.max(
    1,
    ...st.profiles.map((p) => (typeof p.credits === "number" ? p.credits : 0))
  );
  const poolTotal = st.totalPoolCredits || 0;
  const activePct =
    activeAcc && typeof activeAcc.credits === "number" && poolTotal > 0
      ? Math.min(100, Math.round((activeAcc.credits / poolTotal) * 100))
      : 0;

  const filtered = st.profiles.filter((p) => {
    if (accountFilter === "active" && !p.isDefault) return false;
    if (accountFilter === "has_credits" && !(typeof p.credits === "number" && p.credits > 0)) return false;
    if (accountSearch.trim()) {
      const q = accountSearch.toLowerCase();
      return p.name.toLowerCase().includes(q) || (p.account || "").toLowerCase().includes(q);
    }
    return true;
  });

  return `
    ${
      activeAcc
        ? `
        <div class="pt-section-label">Current active Flow account</div>
        <div class="pt-hero">
          <div class="pt-hero-left">
            <div class="pt-avatar" style="background:${avatarColor(activeAcc.name)}">${esc(initials(activeAcc.name, activeAcc.account))}</div>
            <div>
              <div class="pt-hero-name">${esc(activeAcc.name)}</div>
              <div class="pt-hero-email">${esc(activeAcc.account || "Signed in via Chrome")}</div>
            </div>
          </div>
          <div class="pt-gold-pill">✦ ${fmtNum(activeAcc.credits)} credits</div>
        </div>

        <div class="pt-card pt-quota-card">
          <div class="pt-card-subhead">Google Flow Credit Pool</div>
          <div class="pt-quota-grid">
            <div class="pt-quota-col">
              <div class="pt-quota-row">
                <span>Active account share</span>
                <strong>${activePct}% · ${fmtNum(activeAcc.credits)} cr</strong>
              </div>
              <div class="pt-bar"><div class="pt-bar-fill pt-bar-gold" style="width:${activePct}%"></div></div>
              <div class="pt-quota-foot">Profile: ${esc(activeAcc.name)}</div>
            </div>
            <div class="pt-quota-col">
              <div class="pt-quota-row">
                <span>Total pool (${st.profiles.length} accounts)</span>
                <strong>${fmtNum(poolTotal)} cr</strong>
              </div>
              <div class="pt-bar"><div class="pt-bar-fill pt-bar-green" style="width:100%"></div></div>
              <div class="pt-quota-foot">Tracked spent: -${fmtNum(st.totalSpentTracked || 0)} cr</div>
            </div>
          </div>
        </div>
      `
        : ""
    }

    <div class="pt-toolbar-head">
      <div class="pt-section-title">Accounts (${st.profiles.length})</div>
      <div class="pt-toolbar-right">
        <button class="pt-btn pt-btn-accent" id="btn-open-add" ${busyAction ? "disabled" : ""}>+ Add account</button>
      </div>
    </div>

    <div class="pt-filter-bar">
      <input id="acc-search" class="pt-search" type="search" placeholder="Search accounts..." value="${esc(accountSearch)}" />
      <div class="pt-pill-group">
        <button class="pt-pill-tab ${accountFilter === "all" ? "active" : ""}" data-acc-filter="all">All ${st.profiles.length}</button>
        <button class="pt-pill-tab ${accountFilter === "active" ? "active" : ""}" data-acc-filter="active">Active</button>
        <button class="pt-pill-tab ${accountFilter === "has_credits" ? "active" : ""}" data-acc-filter="has_credits">Has Credits</button>
      </div>
    </div>

    <div class="pt-table-wrap">
      <table class="pt-table">
        <thead>
          <tr>
            <th>Account</th>
            <th>Credits Balance</th>
            <th>Session</th>
            <th>Last used</th>
            <th style="text-align:right">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${
            filtered.length === 0
              ? `<tr><td colspan="5" class="pt-empty-cell">No matching accounts. Click <strong>+ Add account</strong> to sign in with Chrome.</td></tr>`
              : filtered
                  .map((p) => {
                    const pct =
                      typeof p.credits === "number" ? Math.max(4, Math.round((p.credits / maxCreds) * 100)) : 0;
                    const probe = authProbeResults[p.name];
                    return `
                      <tr class="${p.isDefault ? "pt-row-active" : ""}">
                        <td>
                          <div class="pt-acc-cell">
                            <div class="pt-avatar pt-avatar-sm" style="background:${avatarColor(p.name)}">${esc(initials(p.name, p.account))}</div>
                            <div>
                              <div class="pt-acc-name">
                                ${esc(p.name)}
                                ${p.isDefault ? `<span class="pt-tag pt-tag-gold">Active</span>` : ""}
                              </div>
                              <div class="pt-acc-email">${esc(p.account || "—")}</div>
                              ${probe ? `<div class="pt-probe ${probe.ok ? "ok-txt" : "err-txt"}">${esc(probe.text)}</div>` : ""}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div class="pt-cred-cell">
                            <div class="pt-cred-pill">
                              <span class="pt-cred-label">Flow</span>
                              <span class="pt-cred-val">${typeof p.credits === "number" ? `${fmtNum(p.credits)} cr` : "N/A"}</span>
                            </div>
                            <div class="pt-mini-bar"><div class="pt-mini-fill" style="width:${pct}%"></div></div>
                          </div>
                        </td>
                        <td>
                          <span class="pt-dot-status ${p.sessionPresent ? "ok-txt" : "warn-txt"}">● ${p.sessionPresent ? "Ready" : "Signed out"}</span>
                        </td>
                        <td class="pt-muted">${p.isDefault ? "Active" : esc(fmtDate(p.lastUsed))}</td>
                        <td style="text-align:right; white-space:nowrap;">
                          ${!p.isDefault ? `<button class="pt-icon-btn pt-icon-switch" data-switch-profile="${esc(p.name)}" title="Switch to this account" ${busyAction ? "disabled" : ""}>Switch</button>` : ""}
                          <button class="pt-icon-btn" data-verify-profile="${esc(p.name)}" title="Verify session" ${busyAction ? "disabled" : ""}>Verify</button>
                          <button class="pt-icon-btn pt-icon-danger" data-remove-profile="${esc(p.name)}" title="Logout & remove profile" ${busyAction ? "disabled" : ""}>✕</button>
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

function renderOverviewTab(st: DashboardState): string {
  const outcomes = extractOutcomes(st.stats);
  const totalRuns = outcomes.succeeded + outcomes.failed;
  const history = Array.isArray(st.creditHistory) ? st.creditHistory.slice(0, 6) : [];

  return `
    <div class="pt-kpi-grid">
      <div class="pt-card pt-kpi-card">
        <div class="pt-kpi-top">
          <span class="pt-kpi-label">Generations</span>
          <span class="pt-kpi-badge">⇄</span>
        </div>
        <div class="pt-kpi-val">${fmtNum(totalRuns)}</div>
        <div class="pt-kpi-sub">
          <span class="ok-txt">● ${outcomes.succeeded} Success</span>
          <span class="err-txt">● ${outcomes.failed} Failed</span>
        </div>
      </div>

      <div class="pt-card pt-kpi-card">
        <div class="pt-kpi-top">
          <span class="pt-kpi-label">Active Credits</span>
          <span class="pt-kpi-badge">✦</span>
        </div>
        <div class="pt-kpi-val gold-txt">${fmtNum(st.defaultCredits)}</div>
        <div class="pt-kpi-sub pt-muted">
          Pool: ${fmtNum(st.totalPoolCredits || 0)} cr across ${st.profiles.length} accounts
        </div>
      </div>

      <div class="pt-card pt-kpi-card">
        <div class="pt-kpi-top">
          <span class="pt-kpi-label">Tracked Spent</span>
          <span class="pt-kpi-badge">▤</span>
        </div>
        <div class="pt-kpi-val">${st.totalSpentTracked ? `-${fmtNum(st.totalSpentTracked)}` : "0"} <span style="font-size:13px;font-weight:500">cr</span></div>
        <div class="pt-kpi-sub pt-muted">${history.length} logged operations</div>
      </div>
    </div>

    <div class="pt-two-col">
      <div class="pt-card">
        <div class="pt-card-subhead">Model distribution</div>
        ${renderDonut(outcomes.models)}
      </div>

      <div class="pt-card">
        <div class="pt-card-subhead">Recent credit consumption</div>
        ${
          history.length === 0
            ? `<div class="pt-empty-sm">Credit deltas will appear here automatically each time you generate or edit a video via Flow.</div>`
            : `<div class="pt-hist-list">
                ${history
                  .map(
                    (h) => `
                    <div class="pt-hist-item">
                      <div>
                        <div class="pt-hist-title">${esc([h.action, h.model].filter(Boolean).join(" · ") || "generation")}</div>
                        <div class="pt-muted" style="font-size:11px">${esc(h.profile)} · ${esc(fmtDate(h.timestamp))}${h.note ? ` · ${esc(h.note)}` : ""}</div>
                      </div>
                      <div style="text-align:right">
                        <div class="gold-txt" style="font-weight:700">${typeof h.creditsUsed === "number" ? `-${fmtNum(h.creditsUsed)} cr` : "—"}</div>
                        <div class="pt-muted" style="font-size:11px">left ${fmtNum(h.creditsAfter)}</div>
                      </div>
                    </div>
                  `
                  )
                  .join("")}
              </div>`
        }
      </div>
    </div>
  `;
}

function renderGenerationsTab(st: DashboardState, canMessage: boolean): string {
  const allMedia = [...st.videos, ...st.images].sort((a, b) =>
    (b.created_at || "").localeCompare(a.created_at || "")
  );
  const filtered = allMedia.filter((m) => {
    if (genKindFilter !== "all" && m.kind !== genKindFilter) return false;
    if (genProfileFilter !== "all" && m.profile !== genProfileFilter) return false;
    if (genSearch.trim()) {
      const q = genSearch.toLowerCase();
      return (
        m.prompt.toLowerCase().includes(q) ||
        m.model.toLowerCase().includes(q) ||
        m.media_id.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return `
    <div class="pt-filter-bar">
      <input id="gen-search" class="pt-search" type="search" placeholder="Search prompts, models, media IDs..." value="${esc(genSearch)}" />
      <select id="gen-profile" class="pt-select-sm">
        <option value="all" ${genProfileFilter === "all" ? "selected" : ""}>All accounts</option>
        ${st.profiles.map((p) => `<option value="${esc(p.name)}" ${genProfileFilter === p.name ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
      </select>
      <div class="pt-pill-group">
        <button class="pt-pill-tab ${genKindFilter === "all" ? "active" : ""}" data-gen-kind="all">All</button>
        <button class="pt-pill-tab ${genKindFilter === "video" ? "active" : ""}" data-gen-kind="video">Videos</button>
        <button class="pt-pill-tab ${genKindFilter === "image" ? "active" : ""}" data-gen-kind="image">Images</button>
      </div>
    </div>

    <div class="pt-table-wrap">
      <table class="pt-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Model & Prompt</th>
            <th>Account</th>
            <th>Result</th>
            <th style="text-align:right">File</th>
          </tr>
        </thead>
        <tbody>
          ${
            filtered.length === 0
              ? `<tr><td colspan="5" class="pt-empty-cell">No matching generations found.</td></tr>`
              : filtered
                  .map((m) => {
                    const okStatus = !m.status || m.status.includes("SUCCESS");
                    return `
                      <tr>
                        <td class="pt-muted" style="white-space:nowrap">${esc(fmtDate(m.created_at))}</td>
                        <td>
                          <div style="font-weight:600">
                            <span class="pt-tag ${m.kind === "video" ? "pt-tag-blue" : "pt-tag-green"}">${m.kind.toUpperCase()}</span>
                            ${esc(m.model || "unknown")}
                          </div>
                          <div class="pt-prompt-clamp">${esc(m.prompt || "(no prompt)")}</div>
                        </td>
                        <td class="pt-muted">${esc(m.profile)}</td>
                        <td style="white-space:nowrap">
                          <span class="${okStatus ? "ok-txt" : "err-txt"}">● ${okStatus ? "Success" : "Failed"}</span>
                        </td>
                        <td style="text-align:right; white-space:nowrap">
                          ${
                            m.file_exists && m.local_path
                              ? `<button class="pt-icon-btn" data-open-file="${esc(m.local_path)}">Open</button>`
                              : canMessage && m.media_id
                                ? `<button class="pt-icon-btn pt-icon-switch" data-recover-id="${esc(m.media_id)}" data-recover-project="${esc(m.project_id)}" data-recover-profile="${esc(m.profile)}">Recover</button>`
                                : `<span class="pt-muted">—</span>`
                          }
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

function renderGenerateTab(st: DashboardState, canMessage: boolean, canAttach: boolean): string {
  const isImage = formMode === "image_t2i";
  const models = isImage
    ? [
        { id: "nano2", label: "Nano Banana 2 (nano2)" },
        { id: "nano2-lite", label: "Nano Banana 2 Lite" },
        { id: "nano-pro", label: "Nano Banana Pro" },
      ]
    : [
        { id: "veo_lite_lp", label: "Veo 3.1 Lite LP (Recommended)" },
        { id: "veo-lite", label: "Veo 3.1 Lite" },
        { id: "omni-1.2-flash", label: "Omni 1.2 Flash" },
      ];

  return `
    <div class="pt-card pt-form">
      <div class="pt-form-row">
        <div class="pt-field">
          <label>Mode</label>
          <select id="f-mode">
            <option value="video_i2v" ${formMode === "video_i2v" ? "selected" : ""}>Video — Image to Video (I2V)</option>
            <option value="video_t2v" ${formMode === "video_t2v" ? "selected" : ""}>Video — Text to Video (T2V)</option>
            <option value="image_t2i" ${formMode === "image_t2i" ? "selected" : ""}>Image — Text to Image (T2I)</option>
          </select>
        </div>
        <div class="pt-field">
          <label>Account</label>
          <select id="f-profile">
            ${st.profiles
              .map(
                (p) =>
                  `<option value="${esc(p.name)}" ${(formProfile || st.defaultProfile) === p.name ? "selected" : ""}>${esc(p.name)} (${fmtNum(p.credits)} cr)${p.isDefault ? " ★" : ""}</option>`
              )
              .join("")}
          </select>
        </div>
      </div>

      <div class="pt-form-row">
        <div class="pt-field">
          <label>Model</label>
          <select id="f-model">
            ${models.map((m) => `<option value="${m.id}" ${formModel === m.id ? "selected" : ""}>${m.label}</option>`).join("")}
          </select>
        </div>
        <div class="pt-field">
          <label>Aspect Ratio</label>
          <select id="f-aspect">
            <option value="9:16" ${formAspect === "9:16" ? "selected" : ""}>9:16 (Vertical Reels)</option>
            <option value="16:9" ${formAspect === "16:9" ? "selected" : ""}>16:9 (Landscape)</option>
            <option value="1:1" ${formAspect === "1:1" ? "selected" : ""}>1:1 (Square)</option>
          </select>
        </div>
        ${
          !isImage
            ? `<div class="pt-field">
                <label>Duration</label>
                <select id="f-duration">
                  <option value="5" ${formDuration === "5" ? "selected" : ""}>5s</option>
                  <option value="8" ${formDuration === "8" ? "selected" : ""}>8s</option>
                </select>
              </div>`
            : ""
        }
      </div>

      ${
        formMode === "video_i2v"
          ? `<div class="pt-field">
              <label>Start Frame Image Path</label>
              <input id="f-ref" type="text" placeholder="e.g. jobs/.../source/images/scene_01.jpg" value="${esc(formRefPath)}" />
            </div>`
          : ""
      }

      <div class="pt-field">
        <label>Prompt</label>
        <textarea id="f-prompt" rows="3" placeholder="Describe camera motion, lighting, and subject...">${esc(formPrompt)}</textarea>
      </div>

      <label class="pt-check">
        <input id="f-notext" type="checkbox" ${formNoText ? "checked" : ""} />
        <span>Append "no text, no subtitles, no watermarks"</span>
      </label>

      <div class="pt-cli-box">
        <div class="pt-cli-label">CLI Preview</div>
        <pre id="cli-preview">${esc(buildCliPreview())}</pre>
      </div>

      <div class="pt-form-actions">
        ${canMessage ? `<button class="pt-btn pt-btn-accent" id="btn-send-chat">Generate via Agent</button>` : ""}
        ${canAttach ? `<button class="pt-btn" id="btn-attach-ctx">Attach as Context Pill</button>` : ""}
        ${!canMessage && !canAttach ? `<span class="pt-muted">Open GFlow Studio from a chat side pane (+) to send directly to the agent.</span>` : ""}
      </div>
    </div>
  `;
}

function renderAddModal(): string {
  if (!showAddModal) return "";
  return `
    <div class="pt-modal-backdrop" id="modal-backdrop">
      <div class="pt-modal">
        <div class="pt-modal-head">
          <div class="pt-modal-title">+ Add Google Flow Account</div>
          <button class="pt-icon-btn" id="btn-close-modal">✕</button>
        </div>
        <div class="pt-modal-body">
          <div class="pt-field">
            <label>Profile Name (short ID, no spaces)</label>
            <input id="m-profile" type="text" placeholder="e.g. mkt1, alphacards, team2" value="${esc(addProfileInput)}" />
          </div>
          <div class="pt-field">
            <label>Google Email (optional, verifies exact account)</label>
            <input id="m-email" type="text" placeholder="e.g. mkt1.alphabooks@gmail.com" value="${esc(addEmailInput)}" />
          </div>
          <label class="pt-check">
            <input id="m-default" type="checkbox" ${addSetDefault ? "checked" : ""} />
            <span>Set as active default profile after login</span>
          </label>
          <div class="pt-muted" style="font-size:11.5px">
            Clicking <strong>Sign in with Chrome</strong> launches Google Chrome so you can log in safely. Keep going until the Flow editor loads — GFlow will save the profile automatically.
          </div>
        </div>
        <div class="pt-modal-foot">
          <button class="pt-btn" id="btn-cancel-modal">Cancel</button>
          <button class="pt-btn pt-btn-accent" id="btn-submit-add">Sign in with Chrome</button>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById("root");
  if (!root) return;

  const caps = (app.getHostCapabilities() || {}) as any;
  const canMessage = Boolean(caps?.message);
  const canAttach = Boolean(caps?.updateModelContext);

  if (!state) {
    root.innerHTML = `<div class="pt-shell"><div class="pt-loading"><span class="pt-spin"></span> Loading GFlow Studio...</div></div>`;
    return;
  }

  root.innerHTML = `
    <div class="pt-shell">
      <header class="pt-header">
        <div class="pt-brand">
          <div class="pt-brand-icon">✦</div>
          <span class="pt-brand-name">GFlow Studio</span>
          <button class="pt-ver-btn" id="btn-check-update" title="Check for GFlow Studio updates" ${checkingUpdate || applyingUpdate ? "disabled" : ""}>
            v${esc(state.pluginVersion || "1.3.0")} · cli ${esc(state.version)}
          </button>
        </div>

        <nav class="pt-nav">
          <button class="pt-nav-btn ${activeTab === "overview" ? "active" : ""}" data-tab="overview">Overview</button>
          <button class="pt-nav-btn ${activeTab === "generations" ? "active" : ""}" data-tab="generations">Generations</button>
          <button class="pt-nav-btn ${activeTab === "accounts" ? "active" : ""}" data-tab="accounts">Accounts & Credits</button>
          <button class="pt-nav-btn ${activeTab === "generate" ? "active" : ""}" data-tab="generate">Quick Generate</button>
          <button class="pt-nav-btn ${activeTab === "film" ? "active" : ""}" data-tab="film">Film</button>
          <button class="pt-nav-btn ${activeTab === "usage" ? "active" : ""}" data-tab="usage">Usage</button>
        </nav>

        <button class="pt-refresh-btn" id="btn-refresh" title="Refresh live data" ${busyAction ? "disabled" : ""}>↻</button>
      </header>

      ${busyAction ? `<div class="pt-banner pt-banner-info"><span class="pt-spin"></span> ${esc(busyAction)}</div>` : ""}
      ${toastMsg && !busyAction ? `<div class="pt-banner pt-banner-${toastKind}">${esc(toastMsg)}</div>` : ""}
      ${
        updateInfo?.status === "available" && !updateDismissed && !applyingUpdate
          ? `<div class="pt-banner pt-banner-info pt-update-banner">
              <div class="pt-update-copy">
                <strong>Update available: v${esc(updateInfo.latestVersion)}</strong>
                <span>(current v${esc(updateInfo.currentVersion)})</span>
              </div>
              <div class="pt-update-actions">
                <button class="pt-btn-sm pt-btn-primary" id="btn-apply-update">Update now</button>
                ${
                  updateInfo.releaseUrl
                    ? `<a class="pt-btn-sm pt-link-btn" href="${esc(updateInfo.releaseUrl)}" target="_blank" rel="noreferrer">Release notes</a>`
                    : ""
                }
                <button class="pt-btn-sm pt-dismiss-btn" id="btn-dismiss-update" title="Dismiss">✕</button>
              </div>
            </div>`
          : ""
      }
      ${
        updateInfo?.status === "updated" && !applyingUpdate
          ? `<div class="pt-banner pt-banner-ok pt-update-banner">
              <div class="pt-update-copy">
                <strong>✓ Updated to v${esc(updateInfo.latestVersion)}!</strong>
                <span>Restart or reload Antigravity to load the new version.</span>
              </div>
            </div>`
          : ""
      }

      <main class="pt-main">
        ${activeTab === "overview" ? renderOverviewTab(state) : ""}
        ${activeTab === "generations" ? renderGenerationsTab(state, canMessage) : ""}
        ${activeTab === "accounts" ? renderAccountsTab(state) : ""}
        ${activeTab === "generate" ? renderGenerateTab(state, canMessage, canAttach) : ""}
        ${activeTab === "film" ? renderFilmTab() : ""}
        ${activeTab === "usage" ? renderUsageTab() : ""}
      </main>
      ${renderAddModal()}
    </div>
  `;

  // Bind top events
  document.getElementById("btn-refresh")?.addEventListener("click", () => void refreshDashboard());
  document.getElementById("btn-check-update")?.addEventListener("click", () => checkPluginUpdate(true));
  document.getElementById("btn-apply-update")?.addEventListener("click", applyPluginUpdate);
  document.getElementById("btn-dismiss-update")?.addEventListener("click", () => {
    updateDismissed = true;
    render();
  });
  root.querySelectorAll<HTMLButtonElement>(".pt-nav-btn").forEach((b) => {
    b.addEventListener("click", () => {
      activeTab = b.dataset.tab as any;
      render();
    });
  });

  if (activeTab === "film") bindFilmTab(root);
  if (activeTab === "usage") {
    bindUsageTab(root);
    if (!usageLoaded()) loadUsage();
  }

  // Accounts tab events
  if (activeTab === "accounts") {
    document.getElementById("btn-open-add")?.addEventListener("click", () => {
      showAddModal = true;
      render();
    });
    document.getElementById("acc-search")?.addEventListener("input", (e) => {
      accountSearch = (e.target as HTMLInputElement).value;
      render();
    });
    root.querySelectorAll<HTMLButtonElement>("[data-acc-filter]").forEach((b) => {
      b.addEventListener("click", () => {
        accountFilter = b.dataset.accFilter as any;
        render();
      });
    });
    root.querySelectorAll<HTMLButtonElement>("[data-switch-profile]").forEach((b) => {
      b.addEventListener("click", () => switchProfile(b.dataset.switchProfile!));
    });
    root.querySelectorAll<HTMLButtonElement>("[data-verify-profile]").forEach((b) => {
      b.addEventListener("click", () => verifyProfile(b.dataset.verifyProfile!));
    });
    root.querySelectorAll<HTMLButtonElement>("[data-remove-profile]").forEach((b) => {
      b.addEventListener("click", () => removeProfile(b.dataset.removeProfile!));
    });
  }

  // Modal events
  if (showAddModal) {
    document.getElementById("btn-close-modal")?.addEventListener("click", () => {
      showAddModal = false;
      render();
    });
    document.getElementById("btn-cancel-modal")?.addEventListener("click", () => {
      showAddModal = false;
      render();
    });
    document.getElementById("m-profile")?.addEventListener("input", (e) => {
      addProfileInput = (e.target as HTMLInputElement).value;
    });
    document.getElementById("m-email")?.addEventListener("input", (e) => {
      addEmailInput = (e.target as HTMLInputElement).value;
    });
    document.getElementById("m-default")?.addEventListener("change", (e) => {
      addSetDefault = (e.target as HTMLInputElement).checked;
    });
    document.getElementById("btn-submit-add")?.addEventListener("click", submitAddAccount);
  }

  // Generations tab events
  if (activeTab === "generations") {
    document.getElementById("gen-search")?.addEventListener("input", (e) => {
      genSearch = (e.target as HTMLInputElement).value;
      render();
    });
    document.getElementById("gen-profile")?.addEventListener("change", (e) => {
      genProfileFilter = (e.target as HTMLSelectElement).value;
      render();
    });
    root.querySelectorAll<HTMLButtonElement>("[data-gen-kind]").forEach((b) => {
      b.addEventListener("click", () => {
        genKindFilter = b.dataset.genKind as any;
        render();
      });
    });
    root.querySelectorAll<HTMLButtonElement>("[data-open-file]").forEach((b) => {
      b.addEventListener("click", () => openLocalFile(b.dataset.openFile!));
    });
    root.querySelectorAll<HTMLButtonElement>("[data-recover-id]").forEach((b) => {
      b.addEventListener("click", () => {
        sendMessageToChat(
          `Recover and download Google Flow media_id=${b.dataset.recoverId} (project_id=${b.dataset.recoverProject}, profile=${b.dataset.recoverProfile}) without regenerating.`
        );
      });
    });
  }

  // Generate tab events
  if (activeTab === "generate") {
    document.getElementById("f-mode")?.addEventListener("change", (e) => {
      formMode = (e.target as HTMLSelectElement).value as any;
      if (formMode === "image_t2i" && !formModel.startsWith("nano")) formModel = "nano2";
      if (formMode !== "image_t2i" && formModel.startsWith("nano")) formModel = "veo_lite_lp";
      render();
    });
    document.getElementById("f-model")?.addEventListener("change", (e) => {
      formModel = (e.target as HTMLSelectElement).value;
      render();
    });
    document.getElementById("f-aspect")?.addEventListener("change", (e) => {
      formAspect = (e.target as HTMLSelectElement).value;
      render();
    });
    document.getElementById("f-duration")?.addEventListener("change", (e) => {
      formDuration = (e.target as HTMLSelectElement).value;
      render();
    });
    document.getElementById("f-profile")?.addEventListener("change", (e) => {
      formProfile = (e.target as HTMLSelectElement).value;
      render();
    });
    document.getElementById("f-ref")?.addEventListener("input", (e) => {
      formRefPath = (e.target as HTMLInputElement).value;
      const pre = document.getElementById("cli-preview");
      if (pre) pre.textContent = buildCliPreview();
    });
    document.getElementById("f-prompt")?.addEventListener("input", (e) => {
      formPrompt = (e.target as HTMLTextAreaElement).value;
      const pre = document.getElementById("cli-preview");
      if (pre) pre.textContent = buildCliPreview();
    });
    document.getElementById("f-notext")?.addEventListener("change", (e) => {
      formNoText = (e.target as HTMLInputElement).checked;
      const pre = document.getElementById("cli-preview");
      if (pre) pre.textContent = buildCliPreview();
    });
    document.getElementById("btn-send-chat")?.addEventListener("click", () => {
      if (!formPrompt.trim()) return setToast("Please enter a prompt first.", "err");
      sendMessageToChat(buildAgentPrompt());
    });
    document.getElementById("btn-attach-ctx")?.addEventListener("click", () => {
      if (!formPrompt.trim()) return setToast("Please enter a prompt first.", "err");
      attachPromptContext(buildAgentPrompt(), `GFlow ${formMode} (${formModel})`);
    });
  }
}

app.ontoolinput = () => render();
app.ontoolresult = (result: any) => {
  const sc = result?.structuredContent;
  if (sc && typeof sc === "object") {
    state = sc as DashboardState;
    if (sc.initialTab) activeTab = sc.initialTab;
    if (!formProfile && state.defaultProfile) formProfile = state.defaultProfile;
    render();
    if (state.stale && !backgroundSyncStarted) {
      backgroundSyncStarted = true;
      void refreshDashboard({ silent: true });
    }
  }
};
app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function boot() {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (!state) await refreshDashboard();
  else if (state.stale && !backgroundSyncStarted) {
    backgroundSyncStarted = true;
    void refreshDashboard({ silent: true });
  }
  void checkPluginUpdate(false);
}

boot();
