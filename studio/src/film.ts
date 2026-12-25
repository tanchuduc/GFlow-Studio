// "Film" tab: plan a multi-scene short, estimate credits, lint prompts, and hand each stage to the agent.
// Rules and technique phrases adapted from GTAI-1/flow-mcp (ISC License). Full workflow: skill `gflow-filmmaking`.

export interface FilmCtx {
  esc: (s: unknown) => string;
  render: () => void;
  send: (text: string) => Promise<void>;
  toast: (msg: string, kind?: "info" | "ok" | "err") => void;
  profile: () => string;
}

interface Scene {
  prompt: string;
  duration: number;
  technique: string;
  chain: boolean;
}

const TECHNIQUES: { id: string; name: string; phrase: string }[] = [
  { id: "", name: "(none)", phrase: "" },
  { id: "static", name: "Locked-off static", phrase: "Locked-off static camera on a tripod, no camera movement, no cuts, a single framing for the whole shot." },
  { id: "handheld", name: "Handheld documentary", phrase: "Handheld documentary camera with subtle natural shake and small reframing, observational feel." },
  { id: "pull-back-reveal", name: "Pull-back reveal", phrase: "The camera pulls straight back from a close-up to a very wide shot, revealing the true scale of the surroundings." },
  { id: "crane-up", name: "Crane up", phrase: "The camera cranes smoothly upward from eye level to a high angle, opening the scene from above." },
  { id: "lateral-track", name: "Lateral tracking", phrase: "The camera tracks sideways parallel to the subject at a steady pace, foreground elements sliding past for parallax." },
  { id: "orbit-360", name: "Orbit 360", phrase: "The camera orbits a full 360 degrees around the subject at constant height while the subject stays frozen in place, bullet-time style." },
  { id: "crash-zoom", name: "Crash zoom", phrase: "Aggressive crash zoom toward the subject that stops abruptly with a slight impact shake." },
  { id: "snap-zoom-eyes", name: "Snap zoom to eyes", phrase: "Sudden snap zoom from a medium shot straight into an extreme close-up of the eyes, ending perfectly sharp." },
  { id: "fpv-flythrough", name: "FPV fly-through", phrase: "FPV drone shot flying fast and low, weaving between obstacles in a single continuous take." },
  { id: "speed-ramp", name: "Speed ramp", phrase: "One continuous shot with a speed ramp: slow motion, a burst of fast motion, then slow motion again, no cuts." },
  { id: "top-down", name: "Top-down", phrase: "Strict top-down overhead shot, camera pointing straight down, perfectly perpendicular to the surface." },
  { id: "dolly-zoom", name: "Dolly zoom", phrase: "Dolly zoom: the camera tracks backward while zooming in, the subject stays the same size in frame while the background stretches away behind them." },
];

const LINT: { re: RegExp; msg: string }[] = [
  { re: /\b(confetti|sparks?|splash(es)?|debris|smash(es|ing)?)\b/i, msg: "many small moving pieces break video models" },
  { re: /\b(turns? (left|right|into)|take the (left|right))\b/i, msg: "turns while the camera travels render as sliding sideways" },
  { re: /\b(upside down|end over end|flips?)\b/i, msg: "flipped products lose which end is which" },
  { re: /\b(crowd|audience)\b/i, msg: "crowd reactions render poorly" },
  { re: /\b(throws?|thrown|catch(es)?|caught)\b/i, msg: "thrown/caught objects render poorly" },
  { re: /\bnever (holding|has|shows?)\b|\bwithout (a|the) \w+\b/i, msg: "never name an object you do not want in frame" },
  { re: /\b(wandering|working on|fidget)/i, msg: "continuous activity makes aimless fidgeting; give ONE action with a start and end" },
];

let ctxRef: FilmCtx | null = null;
export function setFilmCtx(c: FilmCtx) {
  ctxRef = c;
}

let title = "";
let idea = "";
let character = "";
let aspect = "9:16";
let model = "omni-1.2-flash";
let res720 = true;
let narration = true;
let captions = true;
const scenes: Scene[] = [{ prompt: "", duration: 8, technique: "", chain: true }];

export function sceneCredits(s: Scene): number {
  if (model === "omni-1.2-flash") {
    const d = Math.max(3, Math.min(15, s.duration));
    const c = d <= 10 ? 3 * d : 30 + 6 * (d - 10);
    return res720 ? c : Math.round(c / 3);
  }
  return 10; // Veo 3.1 Lite 8 s quote on Pro; Flow's own quote is what counts
}

function total(): number {
  return scenes.reduce((a, s) => a + sceneCredits(s), 0);
}

function warnings(s: Scene): string[] {
  const out: string[] = [];
  for (const l of LINT) if (l.re.test(s.prompt)) out.push(l.msg);
  if (model === "omni-1.2-flash" && s.duration > 10) out.push("past 10 s every second costs double");
  return out;
}

function scenePrompt(s: Scene): string {
  const t = TECHNIQUES.find((x) => x.id === s.technique);
  return [s.prompt.trim(), t?.phrase || ""].filter(Boolean).join(" ");
}

function header(): string[] {
  return [
    `Use the gflow-filmmaking skill (Google Flow). Follow its workflow and gflow-studio rules (credit reports, never retry blindly).`,
    `Film: ${title || "(untitled)"}`,
    `Idea: ${idea || "(none: pitch me 3 ideas in different genres first)"}`,
    `Character (drawn from description): ${character || "(none yet)"}`,
    `Aspect ratio: ${aspect} | Video model: ${model}${model === "omni-1.2-flash" ? (res720 ? " 720p" : " 360p draft") : ""} | Profile: auto`,
  ];
}

function sceneList(): string[] {
  return scenes.map((s, i) => `Scene ${i + 1} (${s.duration}s, ${s.chain && i > 0 ? "chain from previous last frame" : "new setup"}, ~${sceneCredits(s)} cr): ${scenePrompt(s) || "(to be written)"}`);
}

const STAGES: Record<string, () => string> = {
  pitch: () => [...header(), "", "STAGE 1: Pitch 3 story ideas in different genres (logline, opening image, three beats, ending, why it hooks). Generate nothing until I pick one."].join("\n"),
  character: () => [...header(), "", "STAGE 2: Create the character from the description above with gflow_character_create (free). Show me the portrait before continuing."].join("\n"),
  keyframes: () => [...header(), "", ...sceneList(), "", `STAGE 3: Draw one keyframe still per scene with Nano Banana (0 credits) in ${aspect}, matching each to the previous. Show them and wait for my approval. Do NOT generate video yet.`].join("\n"),
  shoot: () => [...header(), "", ...sceneList(), "", `STAGE 4: Estimated total ${total()} credits. Snapshot credits before, set max_credits=${Math.ceil(total() * 1.2)}, then shoot scene by scene (one at a time on this profile) starting from the approved keyframes. Check every moment of motion for morphs and report credits after.`].join("\n"),
  finish: () => [...header(), "", `STAGE 5: Assemble all clips in order${narration ? ", write and record narration" : ""}${captions ? ", then gflow_video_transcribe the film, show me the words, wait for my corrections, and add captions ONCE (bold style for short-form)" : ""}. Report the final file path and total credits spent.`].join("\n"),
};

export function renderFilmTab(): string {
  const { esc } = ctxRef!;
  const sceneRows = scenes
    .map((s, i) => {
      const w = warnings(s);
      return `
      <div class="pt-card" style="margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <b>Scene ${i + 1}</b>
          <span class="pt-muted">~${sceneCredits(s)} cr</span>
        </div>
        <div class="pt-field"><textarea data-fs-prompt="${i}" rows="3" placeholder="ONE action with a start and end, face in frame. Subject, shot size, camera, location, style, lighting, sound.">${esc(s.prompt)}</textarea></div>
        <div class="pt-form-row">
          <div class="pt-field"><label>Seconds</label><input type="number" min="3" max="15" data-fs-dur="${i}" value="${s.duration}" /></div>
          <div class="pt-field"><label>Camera technique (one per scene)</label>
            <select data-fs-tech="${i}">${TECHNIQUES.map((t) => `<option value="${t.id}" ${s.technique === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>
          <div class="pt-field"><label>Join</label>
            <select data-fs-chain="${i}"><option value="1" ${s.chain ? "selected" : ""}>Continue previous last frame</option><option value="0" ${!s.chain ? "selected" : ""}>New setup (jump cut)</option></select></div>
          <div class="pt-field"><label>&nbsp;</label>${scenes.length > 1 ? `<button class="pt-btn" data-fs-del="${i}">Remove</button>` : ""}</div>
        </div>
        ${w.length ? `<div class="pt-banner pt-banner-info" style="margin:6px 0 0">${w.map((x) => "⚠ " + esc(x)).join("<br/>")}</div>` : ""}
      </div>`;
    })
    .join("");

  return `
    <div class="pt-card pt-form" style="margin-bottom:12px">
      <div class="pt-form-row">
        <div class="pt-field"><label>Title</label><input id="fl-title" type="text" value="${esc(title)}" /></div>
        <div class="pt-field"><label>Aspect (video is 16:9 or 9:16)</label>
          <select id="fl-aspect"><option value="9:16" ${aspect === "9:16" ? "selected" : ""}>9:16</option><option value="16:9" ${aspect === "16:9" ? "selected" : ""}>16:9</option></select></div>
        <div class="pt-field"><label>Video model</label>
          <select id="fl-model"><option value="omni-1.2-flash" ${model === "omni-1.2-flash" ? "selected" : ""}>Omni 1.2 Flash</option><option value="veo_lite_lp" ${model === "veo_lite_lp" ? "selected" : ""}>Veo 3.1 Lite LP</option></select></div>
        ${model === "omni-1.2-flash" ? `<div class="pt-field"><label>Quality</label><select id="fl-res"><option value="1" ${res720 ? "selected" : ""}>720p</option><option value="0" ${!res720 ? "selected" : ""}>360p draft (1/3 cost)</option></select></div>` : ""}
      </div>
      <div class="pt-field"><label>Idea (empty = agent pitches 3)</label><textarea id="fl-idea" rows="2">${esc(idea)}</textarea></div>
      <div class="pt-field"><label>Character description (drawn, not from a photo)</label><textarea id="fl-char" rows="2" placeholder="e.g. Pip, a small lamplighter in a flat cartoon style, red scarf">${esc(character)}</textarea></div>
      <label class="pt-check"><input id="fl-narr" type="checkbox" ${narration ? "checked" : ""} /><span>Narration</span></label>
      <label class="pt-check"><input id="fl-cap" type="checkbox" ${captions ? "checked" : ""} /><span>Captions (transcribe, confirm words, then caption)</span></label>
    </div>
    ${sceneRows}
    <div class="pt-form-actions" style="margin-bottom:12px"><button class="pt-btn" id="fl-add">+ Add scene</button></div>
    <div class="pt-hero"><div><b>Estimated video cost: ${total().toLocaleString("en-US")} credits</b><div class="pt-muted">Stills and characters are free. Flow's own quote at shoot time is what counts.</div></div></div>
    <div class="pt-card pt-form">
      <div class="pt-card-subhead">Run stage with the agent</div>
      <div class="pt-form-actions" style="flex-wrap:wrap;gap:8px">
        <button class="pt-btn" data-fs-stage="pitch">1. Pitch ideas</button>
        <button class="pt-btn" data-fs-stage="character">2. Character (free)</button>
        <button class="pt-btn" data-fs-stage="keyframes">3. Keyframes (free)</button>
        <button class="pt-btn pt-btn-accent" data-fs-stage="shoot">4. Shoot (${total()} cr)</button>
        <button class="pt-btn" data-fs-stage="finish">5. Assemble, narrate, caption</button>
      </div>
    </div>`;
}

export function bindFilmTab(root: HTMLElement) {
  const ctx = ctxRef!;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
  $("fl-title")?.addEventListener("input", (e) => (title = (e.target as HTMLInputElement).value));
  $("fl-idea")?.addEventListener("input", (e) => (idea = (e.target as HTMLTextAreaElement).value));
  $("fl-char")?.addEventListener("input", (e) => (character = (e.target as HTMLTextAreaElement).value));
  $("fl-aspect")?.addEventListener("change", (e) => { aspect = (e.target as HTMLSelectElement).value; ctx.render(); });
  $("fl-model")?.addEventListener("change", (e) => { model = (e.target as HTMLSelectElement).value; ctx.render(); });
  $("fl-res")?.addEventListener("change", (e) => { res720 = (e.target as HTMLSelectElement).value === "1"; ctx.render(); });
  $("fl-narr")?.addEventListener("change", (e) => (narration = (e.target as HTMLInputElement).checked));
  $("fl-cap")?.addEventListener("change", (e) => (captions = (e.target as HTMLInputElement).checked));
  $("fl-add")?.addEventListener("click", () => { scenes.push({ prompt: "", duration: 8, technique: "", chain: true }); ctx.render(); });

  root.querySelectorAll<HTMLTextAreaElement>("[data-fs-prompt]").forEach((el) =>
    el.addEventListener("change", () => { scenes[Number(el.dataset.fsPrompt)].prompt = el.value; ctx.render(); }));
  root.querySelectorAll<HTMLInputElement>("[data-fs-dur]").forEach((el) =>
    el.addEventListener("change", () => { scenes[Number(el.dataset.fsDur)].duration = Math.max(3, Math.min(15, Number(el.value) || 8)); ctx.render(); }));
  root.querySelectorAll<HTMLSelectElement>("[data-fs-tech]").forEach((el) =>
    el.addEventListener("change", () => { scenes[Number(el.dataset.fsTech)].technique = el.value; ctx.render(); }));
  root.querySelectorAll<HTMLSelectElement>("[data-fs-chain]").forEach((el) =>
    el.addEventListener("change", () => { scenes[Number(el.dataset.fsChain)].chain = el.value === "1"; ctx.render(); }));
  root.querySelectorAll<HTMLButtonElement>("[data-fs-del]").forEach((el) =>
    el.addEventListener("click", () => { scenes.splice(Number(el.dataset.fsDel), 1); ctx.render(); }));
  root.querySelectorAll<HTMLButtonElement>("[data-fs-stage]").forEach((el) =>
    el.addEventListener("click", () => {
      const stage = el.dataset.fsStage!;
      if ((stage === "keyframes" || stage === "shoot") && !scenes.some((s) => s.prompt.trim())) {
        return ctx.toast("Write at least one scene prompt first.", "err");
      }
      if (stage === "character" && !character.trim()) return ctx.toast("Describe the character first.", "err");
      ctx.send(STAGES[stage]());
    }));
}
