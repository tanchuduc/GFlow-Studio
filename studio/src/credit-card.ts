import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

interface CreditHistoryEntry {
  id: string;
  timestamp: string;
  profile: string;
  action: string;
  model: string;
  note: string;
  creditsBefore: number | null;
  creditsAfter: number | null;
  creditsUsed: number | null;
}

interface CreditCardData {
  ok: boolean;
  phase: "check" | "before" | "after";
  profile: string;
  email: string;
  action?: string;
  model?: string;
  note?: string;
  creditsBefore?: number | null;
  creditsRemaining: number | null;
  creditsUsed?: number | null;
  totalRecentUsed?: number;
  recentHistory?: CreditHistoryEntry[];
  error?: string | null;
  updatedAt?: string;
}

const app = new App({ name: "GFlow Credit Report", version: "1.1.0" }, {});
let data: CreditCardData | null = null;
let refreshing = false;

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtNum(n: number | null | undefined): string {
  if (typeof n !== "number" || Number.isNaN(n)) return "—";
  return n.toLocaleString("en-US");
}

async function onRefresh() {
  if (!data || refreshing) return;
  refreshing = true;
  render();
  try {
    const res = await app.callServerTool({
      name: "app_refresh_credit_card",
      arguments: { profile: data.profile },
    });
    const sc = res?.structuredContent as any;
    if (sc && typeof sc === "object") {
      data = {
        ...data,
        ok: sc.ok,
        creditsRemaining: sc.creditsRemaining,
        email: sc.email || data.email,
        recentHistory: sc.recentHistory || data.recentHistory,
        error: sc.error,
        updatedAt: sc.updatedAt,
      };
    }
  } finally {
    refreshing = false;
    render();
  }
}

function render() {
  const root = document.getElementById("root");
  if (!root) return;

  if (!data) {
    root.innerHTML = `<div class="cc-wrap"><div class="cc-loading">Reading Google Flow credits...</div></div>`;
    return;
  }

  const phaseLabel =
    data.phase === "after"
      ? "Generation Complete"
      : data.phase === "before"
        ? "Pre-Run Snapshot"
        : "Account Balance";

  const hasDelta = data.phase === "after" && typeof data.creditsUsed === "number";
  const usedDisplay = hasDelta
    ? data.creditsUsed! > 0
      ? `-${fmtNum(data.creditsUsed)} cr`
      : `0 cr`
    : data.phase === "before"
      ? "Snapshot"
      : "—";

  const history = Array.isArray(data.recentHistory) ? data.recentHistory.slice(0, 3) : [];

  root.innerHTML = `
    <div class="cc-wrap">
      <div class="cc-header">
        <div class="cc-title-row">
          <span class="cc-dot"></span>
          <span class="cc-title">Google Flow Credits</span>
          <span class="cc-pill">${esc(phaseLabel)}</span>
        </div>
        <button class="cc-btn" id="btn-cc-refresh" ${refreshing ? "disabled" : ""}>${refreshing ? "..." : "Refresh"}</button>
      </div>

      <div class="cc-meta">
        <span><strong>${esc(data.email || data.profile)}</strong> (${esc(data.profile)})</span>
        ${data.action || data.model ? `<span class="cc-sep">·</span><span>${esc([data.action, data.model].filter(Boolean).join(" / "))}</span>` : ""}
        ${data.note ? `<span class="cc-sep">·</span><span class="cc-note">${esc(data.note)}</span>` : ""}
      </div>

      <div class="cc-metrics">
        <div class="cc-box">
          <div class="cc-label">Tiêu thụ (Used)</div>
          <div class="cc-value ${hasDelta && (data.creditsUsed || 0) > 0 ? "cc-spent" : ""}">${esc(usedDisplay)}</div>
          ${typeof data.creditsBefore === "number" && hasDelta ? `<div class="cc-sub">Trước: ${fmtNum(data.creditsBefore)} cr</div>` : ""}
        </div>
        <div class="cc-box cc-box-main">
          <div class="cc-label">Còn lại (Remaining)</div>
          <div class="cc-value cc-rem">${typeof data.creditsRemaining === "number" ? `${fmtNum(data.creditsRemaining)} cr` : "Unavailable"}</div>
          ${data.error ? `<div class="cc-sub cc-err">${esc(data.error)}</div>` : `<div class="cc-sub">Live balance</div>`}
        </div>
      </div>

      ${
        history.length > 0
          ? `<div class="cc-hist">
              <div class="cc-hist-title">Lịch sử tiêu thụ gần nhất</div>
              ${history
                .map(
                  (h) => `
                  <div class="cc-hist-row">
                    <span class="cc-hist-task">${esc([h.action, h.model].filter(Boolean).join(" · ") || "generation")}</span>
                    <span class="cc-hist-delta">${typeof h.creditsUsed === "number" ? `-${fmtNum(h.creditsUsed)} cr` : "—"}</span>
                    <span class="cc-hist-rem">còn ${fmtNum(h.creditsAfter)} cr</span>
                  </div>
                `
                )
                .join("")}
            </div>`
          : ""
      }
    </div>
  `;

  document.getElementById("btn-cc-refresh")?.addEventListener("click", onRefresh);
}

app.ontoolinput = () => render();
app.ontoolresult = (result: any) => {
  if (result?.structuredContent) {
    data = result.structuredContent as CreditCardData;
    render();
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
}

boot();
