import { t, fmtNum } from "./i18n";

export interface PricingCtx {
  esc: (s: unknown) => string;
  render: () => void;
}

export interface PricingProfile {
  name: string;
  account?: string;
  isDefault?: boolean;
  credits?: number | null;
}

export interface PricingState {
  defaultProfile?: string;
  profiles?: PricingProfile[];
}

interface ModelPricing {
  id: string;
  label: string;
  unit: "per_gen" | "per_sec";
  ultraCost: number;
  proCost: number;
  bestUseCase: string;
  tip: string;
  badge?: string;
}

const MODEL_PRICING: ModelPricing[] = [
  {
    id: "veo_lite_lp",
    label: "veo_lite_lp",
    unit: "per_gen",
    ultraCost: 5,
    proCost: 10,
    bestUseCase: "Drafting, prompt testing, rapid B-roll & 8s i2v/t2v clips",
    tip: "Default workhorse. Test framing & motion here before spending on Quality or Omni.",
    badge: "Best Value",
  },
  {
    id: "veo-3.1-fast",
    label: "veo-3.1-fast",
    unit: "per_gen",
    ultraCost: 10,
    proCost: 20,
    bestUseCase: "Fast social clips, clean lip/motion consistency at 8s",
    tip: "Use when veo_lite_lp needs slightly sharper motion fidelity.",
  },
  {
    id: "veo-3.1-quality",
    label: "veo-3.1-quality",
    unit: "per_gen",
    ultraCost: 100,
    proCost: 100,
    bestUseCase: "Hero shots, final cinematic scenes, complex lighting",
    tip: "10–20× cost of Lite/Fast. Lock your prompt & keyframe first before running.",
    badge: "Hero",
  },
  {
    id: "omni-1.2-flash",
    label: "omni-1.2-flash",
    unit: "per_sec",
    ultraCost: 5,
    proCost: 10,
    bestUseCase: "Multi-reference character/product continuity (3s–20s)",
    tip: "Keep duration tight (4–6s per beat) to cut per-clip spend by 40–60%.",
  },
  {
    id: "omni-1.2-pro",
    label: "omni-1.2-pro",
    unit: "per_sec",
    ultraCost: 15,
    proCost: 25,
    bestUseCase: "High-precision Omni scenes with strict subject/camera control",
    tip: "Prototype with omni-1.2-flash or veo_lite_lp, then promote only winning shots.",
    badge: "Premium",
  },
  {
    id: "nano-banana",
    label: "nano-banana / t2i",
    unit: "per_gen",
    ultraCost: 0,
    proCost: 0,
    bestUseCase: "Free keyframes, character sheets, style frames & thumbnails",
    tip: "0 credits! Generate multiple keyframe candidates before animating with i2v.",
    badge: "Free",
  },
];

let ctx: PricingCtx | null = null;
export function setPricingCtx(c: PricingCtx) {
  ctx = c;
}

let estModelId = "veo_lite_lp";
let estTier: "ultra" | "pro" = "ultra";
let estDuration = 8;
let estQty = 5;

function tr(key: string, fallback: string, vars?: Record<string, string | number>): string {
  const res = t(key, vars);
  if (res && res !== key) return res;
  if (!vars) return fallback;
  return fallback.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function renderPricingTab(state: PricingState): string {
  const esc = ctx?.esc ?? ((s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
  const selected = MODEL_PRICING.find((m) => m.id === estModelId) || MODEL_PRICING[0];
  const unitCost = estTier === "ultra" ? selected.ultraCost : selected.proCost;
  const isPerSec = selected.unit === "per_sec";
  const perClipCost = isPerSec ? unitCost * estDuration : unitCost;
  const totalNeeded = perClipCost * estQty;

  const profiles = Array.isArray(state?.profiles) ? state.profiles : [];
  const sortedProfiles = profiles
    .slice()
    .sort((a, b) => {
      const aDef = a.isDefault || a.name === state?.defaultProfile ? 1 : 0;
      const bDef = b.isDefault || b.name === state?.defaultProfile ? 1 : 0;
      if (aDef !== bDef) return bDef - aDef;
      return (b.credits ?? -1) - (a.credits ?? -1);
    });

  return `
    <div class="pt-card" style="margin-bottom:14px">
      <div class="pt-toolbar-head" style="margin-bottom:12px">
        <div>
          <div class="pt-card-subhead" style="margin:0">${esc(tr("pricing.estimatorTitle", "Interactive Cost Estimator"))}</div>
          <div class="pt-muted" style="font-size:12px;margin-top:2px">
            ${esc(tr("pricing.estimatorSub", "Plan batch runs and check how many clips each account in your pool can afford."))}
          </div>
        </div>
        <div class="pt-pill-group">
          <button class="pt-pill-tab ${estTier === "ultra" ? "active" : ""}" data-price-tier="ultra">Ultra</button>
          <button class="pt-pill-tab ${estTier === "pro" ? "active" : ""}" data-price-tier="pro">Pro</button>
        </div>
      </div>

      <div class="pt-form-row" style="margin-bottom:14px">
        <div class="pt-field">
          <label>${esc(tr("pricing.modelLabel", "Model"))}</label>
          <select data-price-model>
            ${MODEL_PRICING.map(
              (m) => `<option value="${esc(m.id)}" ${m.id === estModelId ? "selected" : ""}>${esc(m.label)} (${m.unit === "per_sec" ? `${estTier === "ultra" ? m.ultraCost : m.proCost} cr/s` : `${estTier === "ultra" ? m.ultraCost : m.proCost} cr/gen`})</option>`
            ).join("")}
          </select>
        </div>

        <div class="pt-field">
          <label>${esc(tr("pricing.durationLabel", "Duration (Omni: 3s–20s)"))}</label>
          ${
            isPerSec
              ? `<div style="display:flex;align-items:center;gap:8px">
                  <input type="range" min="3" max="20" step="1" value="${estDuration}" data-price-dur-range style="flex:1;padding:0" />
                  <input type="number" min="3" max="20" value="${estDuration}" data-price-dur-num style="width:68px" />
                </div>`
              : `<input type="text" value="${esc(tr("pricing.fixedDuration", "Fixed per-gen (8s standard)"))}" disabled style="opacity:0.6" />`
          }
        </div>

        <div class="pt-field">
          <label>${esc(tr("pricing.quantityLabel", "Quantity (1–50 clips)"))}</label>
          <div style="display:flex;align-items:center;gap:8px">
            <input type="range" min="1" max="50" step="1" value="${estQty}" data-price-qty-range style="flex:1;padding:0" />
            <input type="number" min="1" max="50" value="${estQty}" data-price-qty-num style="width:68px" />
          </div>
        </div>
      </div>

      <div class="pt-two-col" style="align-items:stretch">
        <div style="background:var(--color-background-primary,#111111);border:1px solid rgba(245,158,11,0.3);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;justify-content:center">
          <div class="pt-kpi-label">${esc(tr("pricing.totalNeeded", "Total Credits Needed"))}</div>
          <div class="pt-kpi-val gold-txt" style="margin:6px 0 4px">
            ${esc(fmtNum(totalNeeded))} <span style="font-size:14px;font-weight:600">cr</span>
          </div>
          <div class="pt-muted" style="font-size:12px">
            ${esc(fmtNum(perClipCost))} cr / clip × ${esc(fmtNum(estQty))} ${estQty === 1 ? "clip" : "clips"}
            (${estTier.toUpperCase()}${isPerSec ? `, ${estDuration}s` : ""})
          </div>
        </div>

        <div style="background:var(--color-background-primary,#111111);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:12px 14px">
          <div class="pt-kpi-label" style="margin-bottom:8px">${esc(tr("pricing.accountAffordability", "Pool Account Capacity"))}</div>
          ${
            sortedProfiles.length === 0
              ? `<div class="pt-empty-sm">${esc(tr("pricing.noProfiles", "No Flow profiles loaded."))}</div>`
              : `<div style="display:flex;flex-direction:column;gap:7px;max-height:150px;overflow-y:auto">
                  ${sortedProfiles
                    .map((p) => {
                      const bal = typeof p.credits === "number" ? p.credits : null;
                      const isActive = p.isDefault || p.name === state?.defaultProfile;
                      let affordText = "—";
                      let statusCls = "pt-muted";
                      if (bal !== null) {
                        if (perClipCost === 0) {
                          affordText = tr("pricing.unlimitedFree", "Unlimited (0 cr)");
                          statusCls = "ok-txt";
                        } else {
                          const clips = Math.floor(bal / perClipCost);
                          affordText = `${fmtNum(clips)} ${clips === 1 ? "clip" : "clips"}`;
                          statusCls = clips >= estQty ? "ok-txt" : clips > 0 ? "warn-txt" : "err-txt";
                        }
                      }
                      return `
                        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;gap:8px">
                          <div style="display:flex;align-items:center;gap:6px;min-width:0">
                            <span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span>
                            ${isActive ? `<span class="pt-tag pt-tag-gold">Active</span>` : ""}
                          </div>
                          <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
                            <span class="pt-muted">${bal !== null ? `${esc(fmtNum(bal))} cr` : "—"}</span>
                            <span class="${statusCls}" style="font-weight:700;min-width:74px;text-align:right">${esc(affordText)}</span>
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>`
          }
        </div>
      </div>
    </div>

    <div class="pt-card" style="padding:0;overflow:hidden">
      <div style="padding:14px 18px 10px;font-weight:600;font-size:13.5px">${esc(tr("pricing.referenceTableTitle", "Google Flow Model Pricing Reference"))}</div>
      <div style="overflow-x:auto">
        <table class="pt-table">
          <thead>
            <tr>
              <th>${esc(tr("pricing.colModel", "Model"))}</th>
              <th>${esc(tr("pricing.colUnit", "Billing Unit"))}</th>
              <th>${esc(tr("pricing.colUltra", "Ultra Cost"))}</th>
              <th>${esc(tr("pricing.colPro", "Pro Cost"))}</th>
              <th>${esc(tr("pricing.colUseCase", "Best Use-Case"))}</th>
              <th>${esc(tr("pricing.colTip", "Optimization Tip"))}</th>
            </tr>
          </thead>
          <tbody>
            ${MODEL_PRICING.map((m) => {
              const unitLabel = m.unit === "per_sec" ? tr("pricing.perSec", "Per Second") : tr("pricing.perGen", "Per Generation");
              const suffix = m.unit === "per_sec" ? "cr/s" : "cr/gen";
              const ultraStr = m.ultraCost === 0 ? "Free (0 cr)" : `${fmtNum(m.ultraCost)} ${suffix}`;
              const proStr = m.proCost === 0 ? "Free (0 cr)" : `${fmtNum(m.proCost)} ${suffix}`;
              return `
                <tr class="${m.id === estModelId ? "pt-row-active" : ""}">
                  <td style="white-space:nowrap">
                    <span style="font-weight:700">${esc(m.label)}</span>
                    ${m.badge ? `<span class="pt-tag ${m.badge === "Free" ? "pt-tag-green" : "pt-tag-gold"}" style="margin-left:6px">${esc(m.badge)}</span>` : ""}
                  </td>
                  <td class="pt-muted" style="white-space:nowrap;font-size:12px">${esc(unitLabel)}</td>
                  <td class="gold-txt" style="font-weight:700;white-space:nowrap">${esc(ultraStr)}</td>
                  <td style="font-weight:600;white-space:nowrap">${esc(proStr)}</td>
                  <td style="font-size:12px;min-width:190px">${esc(m.bestUseCase)}</td>
                  <td class="pt-muted" style="font-size:12px;min-width:200px">${esc(m.tip)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function bindPricingTab(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>("[data-price-tier]").forEach((btn) => {
    btn.onclick = () => {
      estTier = btn.dataset.priceTier === "pro" ? "pro" : "ultra";
      ctx?.render();
    };
  });

  const modelEl = root.querySelector<HTMLSelectElement>("[data-price-model]");
  if (modelEl) {
    modelEl.onchange = () => {
      estModelId = modelEl.value;
      ctx?.render();
    };
  }

  const durRange = root.querySelector<HTMLInputElement>("[data-price-dur-range]");
  if (durRange) {
    durRange.oninput = () => {
      estDuration = clamp(Number(durRange.value) || 8, 3, 20);
      ctx?.render();
    };
  }

  const durNum = root.querySelector<HTMLInputElement>("[data-price-dur-num]");
  if (durNum) {
    durNum.onchange = () => {
      estDuration = clamp(Number(durNum.value) || 8, 3, 20);
      ctx?.render();
    };
  }

  const qtyRange = root.querySelector<HTMLInputElement>("[data-price-qty-range]");
  if (qtyRange) {
    qtyRange.oninput = () => {
      estQty = clamp(Number(qtyRange.value) || 1, 1, 50);
      ctx?.render();
    };
  }

  const qtyNum = root.querySelector<HTMLInputElement>("[data-price-qty-num]");
  if (qtyNum) {
    qtyNum.onchange = () => {
      estQty = clamp(Number(qtyNum.value) || 1, 1, 50);
      ctx?.render();
    };
  }
}
