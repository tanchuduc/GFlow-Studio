import { Lang, setLang, t } from "./i18n";

export interface StudioSettings {
  language: "en" | "vi";
  defaultTab: string;
  compactLayout: boolean;
  autoCheckUpdate: boolean;
  updateChannel: "stable" | "beta";
  updateCheckIntervalHours: number;
  lowCreditThreshold: number;
  trackerMinutes: number;
}

export interface SettingsUpdateInfo {
  status: "available" | "current" | "no-release" | "unconfigured" | "error" | "updated" | "checking";
  currentVersion?: string;
  latestVersion?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  error?: string;
  message?: string;
}

export interface SettingsTrackerStatus {
  running?: boolean;
  minutes?: number;
  lastAt?: string | null;
  lastOk?: boolean | null;
  lastError?: string | null;
  lastWritten?: number;
  scheduled?: boolean;
}

export interface SettingsPluginMeta {
  name?: string;
  version?: string;
  pluginVersion?: string;
  repoUrl?: string;
}

export interface SettingsCtx {
  esc: (s: unknown) => string;
  render: () => void;
  toast: (msg: string, kind?: "info" | "ok" | "err") => void;
  onSaveSettings: (patch: Partial<StudioSettings>) => Promise<void> | void;
  onCheckUpdate?: () => Promise<void> | void;
  onApplyUpdate?: () => Promise<void> | void;
  onToggleScheduledTask?: (enable: boolean) => Promise<void> | void;
  onLanguageChange?: (lang: Lang) => void;
}

type SubTab = "general" | "tracking" | "about";

interface SettingRowDef {
  id: string;
  tab: SubTab;
  titleKey: string;
  descKey: string;
  controlHtml: (s: StudioSettings, esc: (v: unknown) => string) => string;
}

let ctx: SettingsCtx | null = null;
let activeSubTab: SubTab = "general";
let searchQuery = "";
let releaseNotesExpanded = true;
let busyCheck = false;
let busyApply = false;
let busyTask = false;
let currentTrackerScheduled = false;

export function setSettingsCtx(c: SettingsCtx): void {
  ctx = c;
}

const DEFAULT_TAB_OPTIONS: { id: string; labelKey: string }[] = [
  { id: "overview", labelKey: "nav.overview" },
  { id: "requests", labelKey: "nav.requests" },
  { id: "accounts", labelKey: "nav.accounts" },
  { id: "generations", labelKey: "nav.generations" },
  { id: "generate", labelKey: "nav.generate" },
  { id: "film", labelKey: "nav.film" },
  { id: "usage", labelKey: "nav.usage" },
  { id: "pricing", labelKey: "nav.pricing" },
];

const SETTING_ROWS: SettingRowDef[] = [
  {
    id: "language",
    tab: "general",
    titleKey: "settings.language.title",
    descKey: "settings.language.desc",
    controlHtml: (s) => `
      <select id="st-lang" class="pt-select-sm" aria-label="${t("settings.language.title")}">
        <option value="en" ${s.language === "en" ? "selected" : ""}>${t("settings.language.en")}</option>
        <option value="vi" ${s.language === "vi" ? "selected" : ""}>${t("settings.language.vi")}</option>
      </select>
    `,
  },
  {
    id: "defaultTab",
    tab: "general",
    titleKey: "settings.defaultTab.title",
    descKey: "settings.defaultTab.desc",
    controlHtml: (s, esc) => `
      <select id="st-default-tab" class="pt-select-sm" aria-label="${t("settings.defaultTab.title")}">
        ${DEFAULT_TAB_OPTIONS.map(
          (opt) => `<option value="${esc(opt.id)}" ${s.defaultTab === opt.id ? "selected" : ""}>${esc(t(opt.labelKey))}</option>`
        ).join("")}
      </select>
    `,
  },
  {
    id: "compactLayout",
    tab: "general",
    titleKey: "settings.compactLayout.title",
    descKey: "settings.compactLayout.desc",
    controlHtml: (s) => `
      <label class="pt-switch" aria-label="${t("settings.compactLayout.title")}">
        <input id="st-compact" type="checkbox" ${s.compactLayout ? "checked" : ""} />
        <span class="pt-switch-slider"></span>
      </label>
    `,
  },
  {
    id: "lowCreditThreshold",
    tab: "tracking",
    titleKey: "settings.lowCredit.title",
    descKey: "settings.lowCredit.desc",
    controlHtml: (s, esc) => `
      <div class="pt-setting-num-wrap">
        <input id="st-low-credit" class="pt-input-num" type="number" min="0" step="50" value="${esc(s.lowCreditThreshold)}" aria-label="${t("settings.lowCredit.title")}" />
        <span class="pt-muted">${esc(t("common.credits"))}</span>
      </div>
    `,
  },
  {
    id: "trackerMinutes",
    tab: "tracking",
    titleKey: "settings.trackerInterval.title",
    descKey: "settings.trackerInterval.desc",
    controlHtml: (s) => {
      const choices = [5, 10, 15, 30];
      return `
        <select id="st-tracker-min" class="pt-select-sm" aria-label="${t("settings.trackerInterval.title")}">
          ${choices
            .map(
              (m) =>
                `<option value="${m}" ${s.trackerMinutes === m ? "selected" : ""}>${t(`settings.trackerInterval.${m}`)}</option>`
            )
            .join("")}
        </select>
      `;
    },
  },
  {
    id: "scheduledTask",
    tab: "tracking",
    titleKey: "settings.scheduledTask.title",
    descKey: "settings.scheduledTask.desc",
    controlHtml: (_s, esc) => {
      const on = currentTrackerScheduled;
      const label = on ? t("common.disable") : t("common.enable");
      const statusTxt = on ? t("settings.scheduledTask.statusOn") : t("settings.scheduledTask.statusOff");
      return `
        <div class="pt-setting-task-wrap">
          <span class="pt-tag ${on ? "pt-tag-green" : "pt-tag-muted"}">${esc(statusTxt)}</span>
          <button id="st-toggle-task" type="button" class="pt-btn ${on ? "" : "pt-btn-accent"}" ${busyTask ? "disabled" : ""}>
            ${esc(label)}
          </button>
        </div>
      `;
    },
  },
  {
    id: "updateChannel",
    tab: "about",
    titleKey: "settings.updateChannel.title",
    descKey: "settings.updateChannel.desc",
    controlHtml: (s) => `
      <select id="st-update-channel" class="pt-select-sm" aria-label="${t("settings.updateChannel.title")}">
        <option value="stable" ${s.updateChannel === "stable" ? "selected" : ""}>${t("settings.updateChannel.stable")}</option>
        <option value="beta" ${s.updateChannel === "beta" ? "selected" : ""}>${t("settings.updateChannel.beta")}</option>
      </select>
    `,
  },
  {
    id: "autoCheckUpdate",
    tab: "about",
    titleKey: "settings.autoCheck.title",
    descKey: "settings.autoCheck.desc",
    controlHtml: (s) => `
      <label class="pt-switch" aria-label="${t("settings.autoCheck.title")}">
        <input id="st-auto-check" type="checkbox" ${s.autoCheckUpdate ? "checked" : ""} />
        <span class="pt-switch-slider"></span>
      </label>
    `,
  },
  {
    id: "updateCheckIntervalHours",
    tab: "about",
    titleKey: "settings.checkInterval.title",
    descKey: "settings.checkInterval.desc",
    controlHtml: (s) => {
      const hours = [6, 12, 24];
      return `
        <select id="st-check-hours" class="pt-select-sm" aria-label="${t("settings.checkInterval.title")}" ${!s.autoCheckUpdate ? "disabled" : ""}>
          ${hours
            .map(
              (h) =>
                `<option value="${h}" ${s.updateCheckIntervalHours === h ? "selected" : ""}>${t(`settings.checkInterval.${h}`)}</option>`
            )
            .join("")}
        </select>
      `;
    },
  },
];

function renderRow(row: SettingRowDef, settings: StudioSettings, esc: (v: unknown) => string, showTabTag = false): string {
  const tabLabelKey =
    row.tab === "general"
      ? "settings.tab.general"
      : row.tab === "tracking"
        ? "settings.tab.tracking"
        : "settings.tab.about";

  return `
    <div class="pt-setting-row" data-setting-id="${esc(row.id)}">
      <div class="pt-setting-info">
        <div class="pt-setting-title">
          ${esc(t(row.titleKey))}
          ${showTabTag ? `<span class="pt-tag pt-tag-blue">${esc(t(tabLabelKey))}</span>` : ""}
        </div>
        <div class="pt-setting-desc pt-muted">${esc(t(row.descKey))}</div>
      </div>
      <div class="pt-setting-ctrl">
        ${row.controlHtml(settings, esc)}
      </div>
    </div>
  `;
}

function renderAboutCard(
  updateInfo: SettingsUpdateInfo | null | undefined,
  pluginMeta: SettingsPluginMeta | null | undefined,
  esc: (v: unknown) => string
): string {
  const name = pluginMeta?.name || t("app.name");
  const rawVer = updateInfo?.currentVersion || pluginMeta?.pluginVersion || pluginMeta?.version || "1.3.0";
  const currentVer = rawVer.replace(/^v/i, "");
  const latestVer = (updateInfo?.latestVersion || "").replace(/^v/i, "");
  const status = busyCheck ? "checking" : updateInfo?.status || "current";

  let badgeClass = "pt-tag-green";
  let badgeText = t("settings.about.upToDate");

  if (status === "checking") {
    badgeClass = "pt-tag-blue";
    badgeText = t("settings.about.checking");
  } else if (status === "available" && latestVer) {
    badgeClass = "pt-tag-gold";
    badgeText = t("settings.about.updateAvailable", { version: latestVer });
  } else if (status === "updated" && latestVer) {
    badgeClass = "pt-tag-green";
    badgeText = t("settings.about.updated", { version: latestVer });
  } else if (status === "error") {
    badgeClass = "pt-tag-danger";
    badgeText = t("settings.about.checkError");
  }

  const notes = updateInfo?.releaseNotes?.trim() || "";

  return `
    <div class="pt-card pt-about-card">
      <div class="pt-about-head">
        <div class="pt-about-meta">
          <span class="pt-about-name">${esc(name)}</span>
          <span class="pt-ver-btn">v${esc(currentVer)}</span>
          <span class="pt-tag ${badgeClass}">${esc(badgeText)}</span>
        </div>
        <div class="pt-about-actions">
          <button id="st-check-update" type="button" class="pt-btn" ${busyCheck || busyApply ? "disabled" : ""}>
            ${esc(busyCheck ? t("settings.about.checking") : t("settings.about.checkBtn"))}
          </button>
          ${
            status === "available" && latestVer
              ? `<button id="st-apply-update" type="button" class="pt-btn pt-btn-primary" ${busyApply || busyCheck ? "disabled" : ""}>
                  ${esc(busyApply ? t("banner.updating") : t("settings.about.updateBtn", { version: latestVer }))}
                </button>`
              : ""
          }
        </div>
      </div>
      ${
        updateInfo?.error
          ? `<div class="pt-about-error err-txt">${esc(updateInfo.error)}</div>`
          : ""
      }
      <div class="pt-release-notes-wrap">
        <div class="pt-release-notes-head">
          <span class="pt-section-label">${esc(t("settings.about.releaseNotes"))}</span>
          <button id="st-toggle-notes" type="button" class="pt-icon-btn">
            ${esc(releaseNotesExpanded ? t("common.hide") : t("common.show"))}
          </button>
        </div>
        ${
          releaseNotesExpanded
            ? `<div class="pt-release-notes-body">${
                notes
                  ? `<pre class="pt-release-pre">${esc(notes)}</pre>`
                  : `<span class="pt-muted">${esc(t("settings.about.noReleaseNotes"))}</span>`
              }</div>`
            : ""
        }
      </div>
    </div>
  `;
}

export function renderSettingsTab(
  settings: StudioSettings,
  updateInfo?: SettingsUpdateInfo | null,
  trackerStatus?: SettingsTrackerStatus | null,
  pluginMeta?: SettingsPluginMeta | null
): string {
  const esc = ctx?.esc ?? ((s: unknown) => String(s ?? ""));
  currentTrackerScheduled = Boolean(trackerStatus?.scheduled);

  const q = searchQuery.trim().toLowerCase();
  const isSearching = q.length > 0;

  let bodyHtml = "";
  if (isSearching) {
    const matched = SETTING_ROWS.filter((row) => {
      const title = t(row.titleKey).toLowerCase();
      const desc = t(row.descKey).toLowerCase();
      return title.includes(q) || desc.includes(q) || row.id.toLowerCase().includes(q);
    });
    if (matched.length === 0) {
      bodyHtml = `<div class="pt-card pt-empty-sm">${esc(t("settings.noMatch", { query: searchQuery.trim() }))}</div>`;
    } else {
      bodyHtml = `<div class="pt-card pt-settings-list">${matched.map((r) => renderRow(r, settings, esc, true)).join("")}</div>`;
    }
  } else {
    const tabRows = SETTING_ROWS.filter((r) => r.tab === activeSubTab);
    const listHtml = `<div class="pt-card pt-settings-list">${tabRows.map((r) => renderRow(r, settings, esc, false)).join("")}</div>`;
    bodyHtml =
      activeSubTab === "about"
        ? `${renderAboutCard(updateInfo, pluginMeta, esc)}${listHtml}`
        : listHtml;
  }

  return `
    <div class="pt-settings-wrap">
      <div class="pt-settings-top">
        <div class="pt-pill-group" role="tablist">
          <button type="button" class="pt-pill-tab ${!isSearching && activeSubTab === "general" ? "active" : ""}" data-st-tab="general">
            ${esc(t("settings.tab.general"))}
          </button>
          <button type="button" class="pt-pill-tab ${!isSearching && activeSubTab === "tracking" ? "active" : ""}" data-st-tab="tracking">
            ${esc(t("settings.tab.tracking"))}
          </button>
          <button type="button" class="pt-pill-tab ${!isSearching && activeSubTab === "about" ? "active" : ""}" data-st-tab="about">
            ${esc(t("settings.tab.about"))}
          </button>
        </div>
        <input
          id="st-search"
          type="search"
          class="pt-search pt-settings-search"
          placeholder="${esc(t("settings.searchPlaceholder"))}"
          value="${esc(searchQuery)}"
          aria-label="${esc(t("settings.searchPlaceholder"))}"
        />
      </div>
      ${bodyHtml}
    </div>
  `;
}

async function savePatch(patch: Partial<StudioSettings>): Promise<void> {
  if (!ctx) return;
  try {
    await ctx.onSaveSettings(patch);
    ctx.toast(t("settings.saved"), "ok");
  } catch (err: any) {
    ctx.toast(t("settings.saveFailed", { error: err?.message || String(err) }), "err");
  }
}

export function bindSettingsTab(root: HTMLElement): void {
  const c = ctx;
  if (!c) return;

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`);

  root.querySelectorAll<HTMLElement>("[data-st-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.stTab as SubTab | undefined;
      if (!tab) return;
      activeSubTab = tab;
      searchQuery = "";
      c.render();
    });
  });

  const searchEl = $<HTMLInputElement>("st-search");
  searchEl?.addEventListener("input", () => {
    const pos = searchEl.selectionStart ?? searchEl.value.length;
    searchQuery = searchEl.value;
    c.render();
    const nextSearch = document.getElementById("st-search") as HTMLInputElement | null;
    if (nextSearch) {
      nextSearch.focus();
      try {
        nextSearch.setSelectionRange(pos, pos);
      } catch {
        // Ignore selection errors on unsupported input types
      }
    }
  });

  $<HTMLSelectElement>("st-lang")?.addEventListener("change", async (e) => {
    const lang = (e.target as HTMLSelectElement).value as Lang;
    setLang(lang);
    c.onLanguageChange?.(lang);
    await savePatch({ language: lang });
    c.render();
  });

  $<HTMLSelectElement>("st-default-tab")?.addEventListener("change", async (e) => {
    const defaultTab = (e.target as HTMLSelectElement).value;
    await savePatch({ defaultTab });
    c.render();
  });

  $<HTMLInputElement>("st-compact")?.addEventListener("change", async (e) => {
    const compactLayout = (e.target as HTMLInputElement).checked;
    await savePatch({ compactLayout });
    c.render();
  });

  $<HTMLInputElement>("st-low-credit")?.addEventListener("change", async (e) => {
    const raw = Number((e.target as HTMLInputElement).value);
    const lowCreditThreshold = Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : 0;
    await savePatch({ lowCreditThreshold });
    c.render();
  });

  $<HTMLSelectElement>("st-tracker-min")?.addEventListener("change", async (e) => {
    const trackerMinutes = Number((e.target as HTMLSelectElement).value) || 15;
    await savePatch({ trackerMinutes });
    c.render();
  });

  $<HTMLButtonElement>("st-toggle-task")?.addEventListener("click", async () => {
    if (!c.onToggleScheduledTask || busyTask) return;
    busyTask = true;
    c.render();
    try {
      await c.onToggleScheduledTask(!currentTrackerScheduled);
    } finally {
      busyTask = false;
      c.render();
    }
  });

  $<HTMLSelectElement>("st-update-channel")?.addEventListener("change", async (e) => {
    const updateChannel = (e.target as HTMLSelectElement).value as "stable" | "beta";
    await savePatch({ updateChannel });
    c.render();
  });

  $<HTMLInputElement>("st-auto-check")?.addEventListener("change", async (e) => {
    const autoCheckUpdate = (e.target as HTMLInputElement).checked;
    await savePatch({ autoCheckUpdate });
    c.render();
  });

  $<HTMLSelectElement>("st-check-hours")?.addEventListener("change", async (e) => {
    const updateCheckIntervalHours = Number((e.target as HTMLSelectElement).value) || 12;
    await savePatch({ updateCheckIntervalHours });
    c.render();
  });

  $<HTMLButtonElement>("st-check-update")?.addEventListener("click", async () => {
    if (!c.onCheckUpdate || busyCheck) return;
    busyCheck = true;
    c.render();
    try {
      await c.onCheckUpdate();
    } finally {
      busyCheck = false;
      c.render();
    }
  });

  $<HTMLButtonElement>("st-apply-update")?.addEventListener("click", async () => {
    if (!c.onApplyUpdate || busyApply) return;
    busyApply = true;
    c.render();
    try {
      await c.onApplyUpdate();
    } finally {
      busyApply = false;
      c.render();
    }
  });

  $<HTMLButtonElement>("st-toggle-notes")?.addEventListener("click", () => {
    releaseNotesExpanded = !releaseNotesExpanded;
    c.render();
  });
}
