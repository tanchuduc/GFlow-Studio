import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import { Lang, setLang, t } from "./i18n";
import { bindAccountsTab, renderAccountsTab, setAccountsCtx } from "./accounts-tab";
import { bindAnalyticsOverview, renderAnalyticsOverview, setAnalyticsCtx } from "./analytics";
import { bindFilmTab, renderFilmTab, setFilmCtx } from "./film";
import { bindPricingTab, renderPricingTab, setPricingCtx } from "./pricing-tab";
import { bindRequestsTab, renderRequestsTab, setRequestsCtx } from "./requests-tab";
import {
  bindSettingsTab,
  renderSettingsTab,
  setSettingsCtx,
  SettingsTrackerStatus,
  StudioSettings,
} from "./settings-tab";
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
  initialTab?:
    | "overview"
    | "requests"
    | "accounts"
    | "generations"
    | "generate"
    | "film"
    | "usage"
    | "pricing"
    | "settings";
  pluginVersion?: string;
  version: string;
  defaultProfile: string;
  defaultCredits?: number | null;
  totalPoolCredits?: number;
  totalSpentTracked?: number;
  profiles: ProfileItem[];
  creditHistory?: CreditHistoryEntry[];
  settings?: StudioSettings;
  stats: any;
  videos: MediaItem[];
  images: MediaItem[];
  updatedAt: string;
  stale?: boolean;
}

interface UpdateInfo {
  status: "available" | "current" | "no-release" | "unconfigured" | "error" | "updated" | "checking";
  currentVersion?: string;
  latestVersion?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  error?: string;
  message?: string;
}

const DEFAULT_SETTINGS: StudioSettings = {
  language: "vi",
  defaultTab: "overview",
  compactLayout: false,
  autoCheckUpdate: true,
  updateChannel: "stable",
  updateCheckIntervalHours: 12,
  lowCreditThreshold: 500,
  trackerMinutes: 10,
};

const app = new App({ name: "GFlow Studio", version: "1.4.0" }, {});

let sharedUsageData: any = null;
let sharedTrackerStatus: SettingsTrackerStatus | null = null;
let loadingSharedUsage = false;

async function ensureUsageData() {
  if (sharedUsageData || loadingSharedUsage) return;
  loadingSharedUsage = true;
  try {
    const res = await app.callServerTool({ name: "app_usage_get", arguments: {} });
    if (res?.structuredContent) {
      sharedUsageData = res.structuredContent;
      if ((res.structuredContent as any).trackerStatus) {
        sharedTrackerStatus = (res.structuredContent as any).trackerStatus;
      }
      render();
    }
  } catch {
    // ignore background usage fetch errors
  } finally {
    loadingSharedUsage = false;
  }
}

function getActiveSettings(): StudioSettings {
  return { ...DEFAULT_SETTINGS, ...(state?.settings || {}) };
}

async function saveSettingsPatch(patch: Partial<StudioSettings>) {
  const prev = getActiveSettings();
  const next = { ...prev, ...patch };
  if (state) state.settings = next;
  if (patch.language) setLang(patch.language);
  render();
  try {
    const res = await app.callServerTool({
      name: "app_save_settings",
      arguments: { settings: patch },
    });
    const sc = res?.structuredContent as any;
    if (sc?.settings && state) {
      state.settings = sc.settings;
      setLang(sc.settings.language);
    }
    if (patch.updateChannel) {
      void checkPluginUpdate(true);
    }
    setToast(t("settings.saved"), "ok");
  } catch (e: any) {
    if (state) state.settings = prev;
    if (patch.language) setLang(prev.language);
    setToast(e?.message || "Failed to save settings", "err");
  } finally {
    render();
  }
}

setUsageCtx({
  esc,
  render: () => render(),
  call: async (name, args) => {
    const res = await app.callServerTool({ name, arguments: args });
    if (res?.structuredContent && (name === "app_usage_get" || name === "app_tracker_status")) {
      sharedUsageData = res.structuredContent;
      if ((res.structuredContent as any).trackerStatus) {
        sharedTrackerStatus = (res.structuredContent as any).trackerStatus;
      }
    }
    return res?.structuredContent;
  },
  toast: (m, k) => setToast(m, k),
});

setFilmCtx({
  esc,
  render: () => render(),
  send: (tMsg) => sendMessageToChat(tMsg),
  toast: (m, k) => setToast(m, k),
  profile: () => formProfile || state?.defaultProfile || "default",
});

setAccountsCtx({
  esc,
  render: () => render(),
  busyAction: () => busyAction,
  authProbeResults: () => authProbeResults,
  onOpenAdd: () => {
    showAddModal = true;
    render();
  },
  onSwitch: (p) => void switchProfile(p),
  onVerify: (p) => void verifyProfile(p),
  onRemove: (p) => void removeProfile(p),
  onViewUsage: () => {
    activeTab = "usage";
    render();
  },
});

setAnalyticsCtx({
  esc,
  render: () => render(),
  call: async (name, args) => {
    const res = await app.callServerTool({ name, arguments: args });
    return res?.structuredContent;
  },
  onTabChange: (tab) => {
    activeTab = tab as any;
    render();
  },
});

setRequestsCtx({
  esc,
  render: () => render(),
  call: async (name, args) => {
    const res = await app.callServerTool({ name, arguments: args });
    return res?.structuredContent;
  },
  onTabChange: (tab) => {
    activeTab = tab as any;
    render();
  },
});

setPricingCtx({
  esc,
  render: () => render(),
});

setSettingsCtx({
  esc,
  render: () => render(),
  toast: (m, k) => setToast(m, k),
  onSaveSettings: (patch) => saveSettingsPatch(patch),
  onCheckUpdate: () => checkPluginUpdate(true),
  onApplyUpdate: () => applyPluginUpdate(),
  onToggleScheduledTask: async (enable) => {
    const res = await app.callServerTool({
      name: "app_tracker_status",
      arguments: { action: enable ? "install" : "uninstall", minutes: getActiveSettings().trackerMinutes || 15 },
    });
    const sc = res?.structuredContent as any;
    if (sc?.trackerStatus) sharedTrackerStatus = sc.trackerStatus;
    if (sc?.message) setToast(sc.message, sc.ok ? "ok" : "err");
    render();
  },
  onLanguageChange: (lang: Lang) => {
    setLang(lang);
    render();
  },
});

let state: DashboardState | null = null;
let activeTab:
  | "overview"
  | "requests"
  | "accounts"
  | "generations"
  | "generate"
  | "film"
  | "usage"
  | "pricing"
  | "settings" = "overview";
let initialTabApplied = false;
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
      arguments: { force, channel: getActiveSettings().updateChannel },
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
      if (state.settings?.language) setLang(state.settings.language);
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

function _legacyRemoved() { return ""; }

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
    root.innerHTML = `<div class="pt-shell"><div class="pt-loading"><span class="pt-spin"></span> ${esc(t("common.loading"))}</div></div>`;
    return;
  }

  const settings = getActiveSettings();
  const shellClass = settings.compactLayout ? "pt-shell pt-compact" : "pt-shell";

  root.innerHTML = `
    <div class="${shellClass}">
      <header class="pt-header">
        <div class="pt-brand">
          <div class="pt-brand-icon">✦</div>
          <span class="pt-brand-name">GFlow Studio</span>
          <button class="pt-ver-btn" id="btn-check-update" title="${esc(t("update.checkTitle"))}" ${checkingUpdate || applyingUpdate ? "disabled" : ""}>
            v${esc(state.pluginVersion || "1.3.0")} · cli ${esc(state.version)}
          </button>
        </div>

        <nav class="pt-nav">
          <button class="pt-nav-btn ${activeTab === "overview" ? "active" : ""}" data-tab="overview">${esc(t("nav.overview"))}</button>
          <button class="pt-nav-btn ${activeTab === "requests" ? "active" : ""}" data-tab="requests">${esc(t("nav.requests"))}</button>
          <button class="pt-nav-btn ${activeTab === "accounts" ? "active" : ""}" data-tab="accounts">${esc(t("nav.accounts"))}</button>
          <button class="pt-nav-btn ${activeTab === "generations" ? "active" : ""}" data-tab="generations">${esc(t("nav.generations"))}</button>
          <button class="pt-nav-btn ${activeTab === "generate" ? "active" : ""}" data-tab="generate">${esc(t("nav.generate"))}</button>
          <button class="pt-nav-btn ${activeTab === "film" ? "active" : ""}" data-tab="film">${esc(t("nav.film"))}</button>
          <button class="pt-nav-btn ${activeTab === "usage" ? "active" : ""}" data-tab="usage">${esc(t("nav.usage"))}</button>
          <button class="pt-nav-btn ${activeTab === "pricing" ? "active" : ""}" data-tab="pricing">${esc(t("nav.pricing"))}</button>
          <button class="pt-nav-btn ${activeTab === "settings" ? "active" : ""}" data-tab="settings">${esc(t("nav.settings"))}</button>
        </nav>

        <button class="pt-refresh-btn" id="btn-refresh" title="${esc(t("common.refresh"))}" ${busyAction ? "disabled" : ""}>↻</button>
      </header>

      ${busyAction ? `<div class="pt-banner pt-banner-info"><span class="pt-spin"></span> ${esc(busyAction)}</div>` : ""}
      ${toastMsg && !busyAction ? `<div class="pt-banner pt-banner-${toastKind}">${esc(toastMsg)}</div>` : ""}
      ${
        updateInfo?.status === "available" && !updateDismissed && !applyingUpdate
          ? `<div class="pt-banner pt-banner-info pt-update-banner">
              <div class="pt-update-copy">
                <strong>${esc(t("update.available", { version: updateInfo.latestVersion || "" }))}</strong>
                <span>(${esc(t("update.current", { version: updateInfo.currentVersion || "" }))})</span>
              </div>
              <div class="pt-update-actions">
                <button class="pt-btn-sm pt-btn-primary" id="btn-apply-update">${esc(t("update.updateNow"))}</button>
                ${
                  updateInfo.releaseUrl
                    ? `<a class="pt-btn-sm pt-link-btn" href="${esc(updateInfo.releaseUrl)}" target="_blank" rel="noreferrer">${esc(t("update.releaseNotes"))}</a>`
                    : ""
                }
                <button class="pt-btn-sm pt-dismiss-btn" id="btn-dismiss-update" title="${esc(t("common.close"))}">✕</button>
              </div>
            </div>`
          : ""
      }
      ${
        updateInfo?.status === "updated" && !applyingUpdate
          ? `<div class="pt-banner pt-banner-ok pt-update-banner">
              <div class="pt-update-copy">
                <strong>✓ ${esc(t("update.updated", { version: updateInfo.latestVersion || "" }))}</strong>
                <span>${esc(t("update.restartHint"))}</span>
              </div>
            </div>`
          : ""
      }

      <main class="pt-main">
        ${activeTab === "overview" ? renderAnalyticsOverview(state as any, sharedUsageData) : ""}
        ${activeTab === "requests" ? renderRequestsTab(state as any, sharedUsageData) : ""}
        ${activeTab === "accounts" ? renderAccountsTab(state as any, settings) : ""}
        ${activeTab === "generations" ? renderGenerationsTab(state, canMessage) : ""}
        ${activeTab === "generate" ? renderGenerateTab(state, canMessage, canAttach) : ""}
        ${activeTab === "film" ? renderFilmTab() : ""}
        ${activeTab === "usage" ? renderUsageTab() : ""}
        ${activeTab === "pricing" ? renderPricingTab(state as any) : ""}
        ${
          activeTab === "settings"
            ? renderSettingsTab(settings, updateInfo as any, sharedTrackerStatus, {
                name: "GFlow Studio",
                pluginVersion: state.pluginVersion,
                version: state.version,
              })
            : ""
        }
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

  if (activeTab === "overview") {
    bindAnalyticsOverview(root);
    void ensureUsageData();
  }
  if (activeTab === "requests") {
    bindRequestsTab(root);
    void ensureUsageData();
  }
  if (activeTab === "accounts") {
    bindAccountsTab(root);
  }
  if (activeTab === "pricing") {
    bindPricingTab(root);
  }
  if (activeTab === "settings") {
    bindSettingsTab(root);
    void ensureUsageData();
  }
  if (activeTab === "film") bindFilmTab(root);
  if (activeTab === "usage") {
    bindUsageTab(root);
    if (!usageLoaded()) loadUsage();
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
    if (state.settings?.language) setLang(state.settings.language);
    if (sc.initialTab) {
      activeTab = sc.initialTab;
      initialTabApplied = true;
    } else if (!initialTabApplied && state.settings?.defaultTab) {
      activeTab = state.settings.defaultTab as any;
      initialTabApplied = true;
    }
    if (!formProfile && state.defaultProfile) formProfile = state.defaultProfile;
    render();
    if (activeTab === "overview" || activeTab === "requests") void ensureUsageData();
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
  if (getActiveSettings().autoCheckUpdate !== false) {
    void checkPluginUpdate(false);
  }
}

boot();
