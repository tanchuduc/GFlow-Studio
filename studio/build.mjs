import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "dist");
await fs.mkdir(outDir, { recursive: true });

const built = await esbuild.build({
  entryPoints: [path.join(__dirname, "src", "client.ts")],
  loader: { ".snippet": "text" },
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
});

const css = `
* { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0;
  background: var(--color-background-primary, #111111);
  color: var(--color-text-primary, #ececec);
  font-family: var(--font-sans, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif);
  font-size: 13px;
  line-height: 1.45;
}
.pt-shell { max-width: 1020px; margin: 0 auto; padding: 18px 20px 36px; }
.pt-header {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  flex-wrap: wrap; padding-bottom: 18px;
}
.pt-brand { display: flex; align-items: center; gap: 9px; }
.pt-brand-icon {
  width: 28px; height: 28px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.35);
  color: #f5b942; font-size: 14px; font-weight: 700;
}
.pt-brand-name { font-weight: 700; font-size: 16px; letter-spacing: -0.01em; }
.pt-ver { font-size: 11px; color: var(--color-text-secondary, #8e8e93); }
.pt-ver-btn {
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.1));
  background: var(--color-background-secondary, #1a1a1a);
  color: var(--color-text-secondary, #a1a1aa);
  border-radius: 999px; padding: 2px 9px; font-size: 11px; cursor: pointer;
}
.pt-ver-btn:hover { color: var(--color-text-primary, #fff); border-color: rgba(245,158,11,0.4); }
.pt-ver-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.pt-update-banner { justify-content: space-between; flex-wrap: wrap; }
.pt-update-copy { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pt-update-actions { display: flex; align-items: center; gap: 6px; }
.pt-btn-sm {
  border: 1px solid rgba(255,255,255,0.16);
  background: rgba(255,255,255,0.06);
  color: inherit; border-radius: 7px; padding: 4px 10px;
  font-size: 12px; font-weight: 600; cursor: pointer; text-decoration: none;
}
.pt-btn-primary {
  background: #f59e0b; border-color: #f59e0b; color: #111111;
}
.pt-btn-primary:hover { background: #fbbf24; }
.pt-dismiss-btn { padding: 4px 7px; opacity: 0.75; }
.pt-dismiss-btn:hover { opacity: 1; }
.pt-nav {
  display: flex; align-items: center; gap: 4px;
  background: var(--color-background-secondary, #1a1a1a);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.09));
  border-radius: 999px; padding: 4px;
}
.pt-nav-btn {
  border: none; background: transparent;
  color: var(--color-text-secondary, #a1a1aa);
  padding: 6px 14px; border-radius: 999px;
  font-size: 12.5px; font-weight: 500; cursor: pointer;
}
.pt-nav-btn.active {
  background: var(--color-background-tertiary, #2c2c2e);
  color: var(--color-text-primary, #ffffff);
  font-weight: 600;
}
.pt-refresh-btn {
  width: 32px; height: 32px; border-radius: 999px;
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.12));
  background: var(--color-background-secondary, #1a1a1a);
  color: var(--color-text-primary, #e4e4e7);
  cursor: pointer; font-size: 15px; display: flex; align-items: center; justify-content: center;
}
.pt-refresh-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.pt-banner {
  display: flex; align-items: center; gap: 8px;
  padding: 9px 14px; border-radius: 10px; margin-bottom: 14px; font-size: 12.5px;
}
.pt-banner-ok { background: rgba(34,197,94,0.12); color: #4ade80; border: 1px solid rgba(34,197,94,0.25); }
.pt-banner-err { background: rgba(239,68,68,0.12); color: #f87171; border: 1px solid rgba(239,68,68,0.25); }
.pt-banner-info { background: rgba(245,158,11,0.12); color: #fbbf24; border: 1px solid rgba(245,158,11,0.25); }
.pt-section-label { font-size: 13.5px; font-weight: 600; margin-bottom: 10px; }
.pt-hero {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.09));
  border-radius: 14px; padding: 14px 18px; margin-bottom: 12px;
}
.pt-hero-left { display: flex; align-items: center; gap: 12px; }
.pt-avatar {
  width: 36px; height: 36px; border-radius: 999px;
  display: flex; align-items: center; justify-content: center;
  color: #fff; font-weight: 700; font-size: 14px; flex-shrink: 0;
}
.pt-avatar-sm { width: 30px; height: 30px; font-size: 12px; }
.pt-hero-name { font-weight: 700; font-size: 14px; }
.pt-hero-email { font-size: 12px; color: var(--color-text-secondary, #9ca3af); }
.pt-gold-pill {
  padding: 6px 14px; border-radius: 999px; font-weight: 700; font-size: 13px;
  color: #f5d08a; background: rgba(245,158,11,0.08);
  border: 1px solid rgba(245,158,11,0.45);
}
.pt-card {
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.09));
  border-radius: 14px; padding: 16px 18px;
}
.pt-quota-card { margin-bottom: 20px; }
.pt-card-subhead { font-weight: 600; font-size: 13.5px; margin-bottom: 12px; }
.pt-quota-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
@media (max-width: 620px) { .pt-quota-grid { grid-template-columns: 1fr; } }
.pt-quota-row { display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 8px; }
.pt-bar { height: 6px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.pt-bar-fill { height: 100%; border-radius: 999px; }
.pt-bar-gold { background: linear-gradient(90deg, #d97706, #fbbf24); }
.pt-bar-green { background: linear-gradient(90deg, #16a34a, #4ade80); }
.pt-quota-foot { font-size: 11.5px; color: var(--color-text-secondary, #8e8e93); margin-top: 6px; }
.pt-toolbar-head {
  display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;
}
.pt-section-title { font-size: 14px; font-weight: 700; }
.pt-btn {
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.14));
  background: var(--color-background-secondary, #202022);
  color: var(--color-text-primary, #f4f4f5);
  border-radius: 999px; padding: 6px 14px; font-size: 12.5px; font-weight: 600; cursor: pointer;
}
.pt-btn-accent {
  background: rgba(245,158,11,0.15); border-color: rgba(245,158,11,0.45); color: #fcd34d;
}
.pt-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.pt-filter-bar { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
.pt-search {
  flex: 1; min-width: 180px;
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.1));
  color: var(--color-text-primary, #ececec);
  border-radius: 999px; padding: 7px 14px; font-size: 12.5px;
}
.pt-select-sm {
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.1));
  color: var(--color-text-primary, #ececec);
  border-radius: 999px; padding: 6px 12px; font-size: 12px;
}
.pt-pill-group {
  display: flex; gap: 3px;
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.1));
  border-radius: 999px; padding: 3px;
}
.pt-pill-tab {
  border: none; background: transparent; color: var(--color-text-secondary, #9ca3af);
  padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; cursor: pointer;
}
.pt-pill-tab.active { background: #2c2c2e; color: #fff; font-weight: 600; }
.pt-table-wrap {
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.09));
  border-radius: 14px; overflow-x: auto;
}
.pt-table { width: 100%; border-collapse: collapse; }
.pt-table th {
  text-align: left; font-size: 11.5px; font-weight: 600;
  color: var(--color-text-secondary, #8e8e93);
  padding: 11px 14px; border-bottom: 1px solid rgba(255,255,255,0.08);
}
.pt-table td {
  padding: 12px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); vertical-align: middle;
}
.pt-table tr:last-child td { border-bottom: none; }
.pt-row-active { background: rgba(245,158,11,0.04); }
.pt-acc-cell { display: flex; align-items: center; gap: 10px; }
.pt-acc-name { font-weight: 600; font-size: 13px; display: flex; align-items: center; gap: 6px; }
.pt-acc-email { font-size: 11.5px; color: var(--color-text-secondary, #9ca3af); }
.pt-probe { font-size: 11px; margin-top: 3px; font-weight: 600; }
.pt-tag {
  display: inline-block; font-size: 10.5px; font-weight: 600;
  padding: 1px 7px; border-radius: 999px;
}
.pt-tag-gold { background: rgba(245,158,11,0.18); color: #fcd34d; }
.pt-tag-blue { background: rgba(59,130,246,0.18); color: #93c5fd; margin-right: 5px; }
.pt-tag-green { background: rgba(34,197,94,0.18); color: #86efac; margin-right: 5px; }
.pt-cred-cell { min-width: 150px; }
.pt-cred-pill {
  display: flex; justify-content: space-between; align-items: center;
  background: rgba(255,255,255,0.05); border-radius: 7px; padding: 4px 9px; font-size: 12px;
}
.pt-cred-label { color: var(--color-text-secondary, #9ca3af); font-size: 11px; }
.pt-cred-val { font-weight: 700; color: #f5d08a; }
.pt-mini-bar { height: 3px; background: rgba(255,255,255,0.07); border-radius: 999px; margin-top: 5px; overflow: hidden; }
.pt-mini-fill { height: 100%; background: #d97706; border-radius: 999px; }
.pt-icon-btn {
  border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04);
  color: var(--color-text-primary, #e4e4e7); border-radius: 7px;
  padding: 4px 9px; font-size: 11.5px; font-weight: 600; cursor: pointer; margin-left: 4px;
}
.pt-icon-switch { border-color: rgba(245,158,11,0.4); color: #fcd34d; background: rgba(245,158,11,0.1); }
.pt-icon-danger:hover { border-color: rgba(239,68,68,0.5); color: #f87171; }
.pt-icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.pt-kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
@media (max-width: 640px) { .pt-kpi-grid { grid-template-columns: 1fr; } }
.pt-kpi-top { display: flex; justify-content: space-between; align-items: center; }
.pt-kpi-label { font-size: 12px; color: var(--color-text-secondary, #9ca3af); }
.pt-kpi-badge {
  width: 24px; height: 24px; border-radius: 7px; display: flex; align-items: center; justify-content: center;
  background: rgba(245,158,11,0.12); color: #f5b942; font-size: 12px;
}
.pt-kpi-val { font-size: 26px; font-weight: 700; margin: 8px 0 6px; letter-spacing: -0.02em; }
.pt-kpi-sub { font-size: 12px; display: flex; gap: 10px; flex-wrap: wrap; }
.pt-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 680px) { .pt-two-col { grid-template-columns: 1fr; } }
.pt-donut-wrap { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.pt-legend { flex: 1; display: flex; flex-direction: column; gap: 7px; min-width: 150px; }
.pt-legend-row { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.pt-legend-dot { width: 8px; height: 8px; border-radius: 999px; flex-shrink: 0; }
.pt-legend-name { flex: 1; color: var(--color-text-primary, #e4e4e7); }
.pt-legend-val { font-weight: 700; }
.pt-legend-pct { color: var(--color-text-secondary, #8e8e93); width: 42px; text-align: right; }
.pt-hist-list { display: flex; flex-direction: column; gap: 8px; }
.pt-hist-item {
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.06);
}
.pt-hist-item:last-child { border-bottom: none; padding-bottom: 0; }
.pt-hist-title { font-weight: 600; font-size: 12.5px; }
.pt-prompt-clamp {
  font-size: 12px; color: var(--color-text-secondary, #a1a1aa); margin-top: 3px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.pt-form { display: flex; flex-direction: column; gap: 12px; }
.pt-form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
.pt-field { display: flex; flex-direction: column; gap: 5px; }
.pt-field label { font-size: 11.5px; font-weight: 600; color: var(--color-text-secondary, #9ca3af); }
.pt-field select, .pt-field input, .pt-field textarea {
  width: 100%; background: var(--color-background-primary, #111111);
  color: var(--color-text-primary, #f4f4f5);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.12));
  border-radius: 9px; padding: 8px 10px; font-family: inherit; font-size: 12.5px;
}
.pt-check { display: flex; align-items: center; gap: 8px; font-size: 12px; cursor: pointer; }
.pt-cli-box {
  background: var(--color-background-primary, #0c0c0d);
  border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 10px 12px;
}
.pt-cli-label { font-size: 10.5px; text-transform: uppercase; color: var(--color-text-secondary, #8e8e93); margin-bottom: 4px; }
.pt-cli-box pre { margin: 0; white-space: pre-wrap; word-break: break-all; font-size: 11.5px; font-family: ui-monospace, Consolas, monospace; color: #d4d4d8; }
.pt-form-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.pt-modal-backdrop {
  position: fixed; inset: 0; background: rgba(0,0,0,0.68);
  display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 50;
}
.pt-modal {
  width: 100%; max-width: 440px;
  background: var(--color-background-secondary, #1c1c1e);
  border: 1px solid rgba(255,255,255,0.14); border-radius: 16px; padding: 18px;
}
.pt-modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.pt-modal-title { font-weight: 700; font-size: 15px; }
.pt-modal-body { display: flex; flex-direction: column; gap: 12px; }
.pt-modal-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.ok-txt { color: #4ade80; }
.err-txt { color: #f87171; }
.warn-txt { color: #fbbf24; }
.gold-txt { color: #f5d08a; }
.pt-muted { color: var(--color-text-secondary, #8e8e93); }
.pt-empty-cell { text-align: center; padding: 24px !important; color: var(--color-text-secondary, #8e8e93); }
.pt-empty-sm { color: var(--color-text-secondary, #8e8e93); font-size: 12px; padding: 12px 0; }
.pt-loading { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 48px; color: var(--color-text-secondary, #9ca3af); }
.pt-spin { display: inline-block; width: 14px; height: 14px; border: 2px solid rgba(255,255,255,0.2); border-top-color: #f5b942; border-radius: 50%; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Nav wrap & compact mode */
.pt-nav { flex-wrap: wrap; max-width: 100%; }
.pt-nav-btn { padding: 5px 11px; font-size: 12px; white-space: nowrap; }
.pt-shell.pt-compact { font-size: 12.5px; padding: 12px 16px 24px; }
.pt-shell.pt-compact .pt-card { padding: 11px 13px; }
.pt-shell.pt-compact .pt-setting-row { padding: 9px 12px; }
.pt-shell.pt-compact .pt-table td, .pt-shell.pt-compact .pt-table th { padding: 6px 8px; }

/* Semantic tags */
.pt-tag-blue { background: rgba(96,165,250,0.14); color: #60a5fa; border: 1px solid rgba(96,165,250,0.3); }
.pt-tag-green { background: rgba(74,222,128,0.14); color: #4ade80; border: 1px solid rgba(74,222,128,0.3); }
.pt-tag-danger { background: rgba(248,113,113,0.14); color: #f87171; border: 1px solid rgba(248,113,113,0.3); }
.pt-tag-muted { background: rgba(255,255,255,0.06); color: #a1a1aa; border: 1px solid rgba(255,255,255,0.1); }

/* Compact inputs & selects */
.pt-select-sm, .pt-input-num {
  background: var(--color-background-primary, #111111);
  color: var(--color-text-primary, #f4f4f5);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.14));
  border-radius: 8px; padding: 5px 10px; font-family: inherit; font-size: 12px;
}
.pt-input-num { width: 96px; text-align: right; }

/* Toggle Switch (Powertools style) */
.pt-switch { position: relative; display: inline-block; width: 38px; height: 22px; flex-shrink: 0; cursor: pointer; }
.pt-switch input { opacity: 0; width: 0; height: 0; }
.pt-switch-slider {
  position: absolute; inset: 0; border-radius: 999px;
  background: rgba(255,255,255,0.14); border: 1px solid rgba(255,255,255,0.12);
  transition: background 0.18s ease, border-color 0.18s ease;
}
.pt-switch-slider::before {
  content: ""; position: absolute; left: 2px; top: 2px; width: 16px; height: 16px;
  border-radius: 50%; background: #e4e4e7; transition: transform 0.18s ease;
}
.pt-switch input:checked + .pt-switch-slider {
  background: #f59e0b; border-color: #f59e0b;
}
.pt-switch input:checked + .pt-switch-slider::before {
  transform: translateX(16px); background: #111111;
}
.pt-switch input:disabled + .pt-switch-slider { opacity: 0.45; cursor: not-allowed; }

/* Settings tab */
.pt-settings-wrap { display: flex; flex-direction: column; gap: 12px; }
.pt-settings-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.pt-settings-search { max-width: 240px; }
.pt-settings-list {
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.09));
  border-radius: 14px; overflow: hidden;
}
.pt-setting-row {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 13px 16px; border-bottom: 1px solid rgba(255,255,255,0.06);
}
.pt-setting-row:last-child { border-bottom: none; }
.pt-setting-info { flex: 1; min-width: 0; }
.pt-setting-title { font-weight: 600; font-size: 13px; color: var(--color-text-primary, #f4f4f5); }
.pt-setting-desc { font-size: 11.5px; color: var(--color-text-secondary, #8e8e93); margin-top: 2px; }
.pt-setting-ctrl { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.pt-setting-num-wrap, .pt-setting-task-wrap { display: flex; align-items: center; gap: 8px; }

/* About & Updates card */
.pt-about-card { padding: 16px; }
.pt-about-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.pt-about-name { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pt-about-meta { font-size: 12px; color: var(--color-text-secondary, #8e8e93); margin-top: 4px; }
.pt-about-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pt-about-error { margin-top: 10px; font-size: 12px; color: #f87171; }
.pt-release-notes-wrap { margin-top: 12px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 10px; }
.pt-release-notes-head {
  background: transparent; border: none; color: var(--color-text-primary, #e4e4e7);
  font-size: 12.5px; font-weight: 600; cursor: pointer; padding: 0; display: flex; align-items: center; gap: 6px;
}
.pt-release-notes-body { margin-top: 8px; }
.pt-release-pre {
  margin: 0; white-space: pre-wrap; word-break: break-word; font-size: 11.5px;
  background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.08);
  border-radius: 10px; padding: 10px 12px; max-height: 220px; overflow: auto;
  color: #d4d4d8; font-family: ui-monospace, Consolas, monospace;
}
`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GFlow Studio</title>
  <style>${css}</style>
</head>
<body>
  <div id="root"></div>
  <script type="module">${built.outputFiles[0].text}</script>
</body>
</html>
`;

await fs.writeFile(path.join(outDir, "app.html"), html, "utf8");
console.log(`Built ${path.join(outDir, "app.html")} (${Buffer.byteLength(html, "utf8")} bytes)`);

const ccBuilt = await esbuild.build({
  entryPoints: [path.join(__dirname, "src", "credit-card.ts")],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
});

const ccCss = `
* { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0;
  background: transparent;
  color: var(--color-text-primary, #ececec);
  font-family: var(--font-sans, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif);
  font-size: 12.5px; line-height: 1.4;
}
.cc-wrap {
  background: var(--color-background-secondary, #191919);
  border: 1px solid var(--color-border-primary, rgba(255,255,255,0.1));
  border-radius: 14px;
  padding: 13px 16px;
}
.cc-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cc-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cc-dot { width: 10px; height: 10px; border-radius: 999px; background: linear-gradient(135deg, #f59e0b, #fbbf24); }
.cc-title { font-weight: 700; font-size: 13.5px; }
.cc-pill {
  font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px;
  background: rgba(245,158,11,0.14); color: #fcd34d;
}
.cc-btn {
  border: 1px solid rgba(255,255,255,0.14);
  background: rgba(255,255,255,0.05);
  color: var(--color-text-primary, #f1f5f9);
  border-radius: 999px; padding: 3px 10px; font-size: 11px; font-weight: 600; cursor: pointer;
}
.cc-meta {
  margin-top: 6px; font-size: 11.5px; color: var(--color-text-secondary, #9ca3af);
  display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
}
.cc-sep { opacity: 0.5; }
.cc-note { font-style: italic; }
.cc-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
.cc-box {
  background: var(--color-background-primary, #121212);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 10px; padding: 10px 12px;
}
.cc-box-main { border-color: rgba(245,158,11,0.35); }
.cc-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--color-text-secondary, #8e8e93); }
.cc-value { font-size: 19px; font-weight: 800; margin-top: 2px; }
.cc-spent { color: #fbbf24; }
.cc-rem { color: #4ade80; }
.cc-sub { font-size: 11px; color: var(--color-text-secondary, #8e8e93); margin-top: 2px; }
.cc-err { color: #f87171; }
.cc-hist {
  margin-top: 10px; padding-top: 8px;
  border-top: 1px solid rgba(255,255,255,0.08);
}
.cc-hist-title { font-size: 10.5px; text-transform: uppercase; color: var(--color-text-secondary, #8e8e93); margin-bottom: 4px; }
.cc-hist-row {
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  font-size: 11.5px; padding: 2px 0;
}
.cc-hist-task { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cc-hist-delta { font-weight: 700; color: #fbbf24; }
.cc-hist-rem { color: var(--color-text-secondary, #8e8e93); font-size: 11px; }
.cc-loading { padding: 12px; color: var(--color-text-secondary, #9ca3af); }
`;

const ccHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GFlow Credit Report</title>
  <style>${ccCss}</style>
</head>
<body>
  <div id="root"></div>
  <script type="module">${ccBuilt.outputFiles[0].text}</script>
</body>
</html>
`;

await fs.writeFile(path.join(outDir, "credit-card.html"), ccHtml, "utf8");
console.log(`Built ${path.join(outDir, "credit-card.html")} (${Buffer.byteLength(ccHtml, "utf8")} bytes)`);
