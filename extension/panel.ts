import type { Edit } from "../src/engine/protect";
import type { Trait } from "../src/engine/town";
import type { Picked } from "./background";
import type { FromBrain, Step, Told, ToBrain } from "./brain";

declare const chrome: any;
/** Address of the website. Set by the build. */
declare const SITE: string;
/** True on the trial page of the website, where only the finder can be downloaded. Set by the build. */
declare const WEB: boolean;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise((done) => setTimeout(done, still ? 0 : ms));
const count = (n: number) => n.toLocaleString("en-US");

const brain = new Worker("brain.js", { type: "module" });
const tell = (message: ToBrain) => brain.postMessage(message);
const ready = { finder: false, writer: false };
let downloading = false, broken = false;
const canWrite = () => ready.writer && !told?.noWriter;
const page = { sheet: $(".sheet"), setup: $(".setup"), load: $("#load"), own: $<HTMLTextAreaElement>("#own"), main: $("main"), title: $("#title"), trail: $("#trail"), go: $<HTMLButtonElement>("#go"), copy: $<HTMLButtonElement>("#copy"), note: $("#note"), fits: $("#fits"), more: $("#more"), number: $("#number") };

type Stage = "reading" | "found" | "rewriting" | "done";
let picked: Picked | null = null, told: Told | null = null, stage: Stage = "reading", turn = 0;
/** What each sentence says now, when it is not the original. */
let texts = new Map<number, string>();
let edits = new Map<number, Edit>();
/** Green is only for a note where nothing telling is left. */
let safe = false;

/* ---------- The crowd: up to 60 people, one dot each. Above that a dot stands for several, or it is only noise ---------- */
const near = $<HTMLCanvasElement>("#near"), layers = [...document.querySelectorAll<HTMLCanvasElement>(".far canvas")];
const pens = new Map([near, ...layers].map((c) => [c, c.getContext("2d")!]));
const TOTAL = 647106, SPOTS = 420, FULL = 60, spots = new Float32Array(SPOTS * 2);
let seed = 11, shown = TOTAL, goal = shown, from = shown, begun = -1e9, running = false;
const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
// Evenly spread, whatever the number of dots.
for (let i = 0; i < SPOTS; i++) { spots[i * 2] = (0.5 + i * 0.7548776662 + random() * 0.03) % 1; spots[i * 2 + 1] = (0.5 + i * 0.569840291 + random() * 0.03) % 1; }
const dotsFor = (n: number) => Math.round(n <= FULL ? n : FULL + ((SPOTS - FULL) * Math.log(n / FULL)) / Math.log(TOTAL / FULL));
// The last ones stand around the number, apart from each other: each one is somebody.
for (let i = 0; i < 40; i++) {
  let best = -1, x = 0, y = 0;
  for (let k = 0; k < 40; k++) {
    const a = 0.05 + random() * 0.9, b = random() * 0.68;
    let gap = Math.abs(a - 0.5) < 0.33 && b > 0.14 ? 0 : 9;
    for (let n = 0; n < i; n++) gap = Math.min(gap, Math.hypot(a - spots[n * 2]!, (b - spots[n * 2 + 1]!) / 2));
    if (gap > best) { best = gap; x = a; y = b; }
  }
  spots[i * 2] = x; spots[i * 2 + 1] = y;
}
function draw(now = performance.now()) {
  const scale = devicePixelRatio, dots = dotsFor(shown), color = shown < 100 ? "#ffe14d" : safe ? "#8fe0ba" : "#aab5af";
  const r = Math.max(1.3, Math.min(5.5, 13 / Math.max(1, dots) ** 0.36)) * scale, few = dots <= FULL, sway = few && !still ? 5 * scale : 0;
  const block = $(".crowd").getBoundingClientRect();
  $(".far").classList.toggle("empty", few);
  for (const [canvas, pen] of pens) {
    if (few && canvas !== near) continue;
    const W = Math.round(canvas.clientWidth * scale), H = Math.round(canvas.clientHeight * scale), layer = layers.indexOf(canvas);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; } else pen.clearRect(0, 0, W, H);
    // A small group is drawn dot by dot on the front layer, a big one is shared between the moving layers.
    if (few !== (layer < 0)) continue;
    pen.fillStyle = color;
    pen.beginPath();
    for (let i = Math.max(0, layer); i < dots; i += few ? 1 : 3) {
      const x = spots[i * 2]! * W + Math.sin(now / 1700 + i * 2.4) * sway;
      const y = (few && i < 40 ? (block.top + spots[i * 2 + 1]! * block.height) * scale : spots[i * 2 + 1]! * H) + Math.cos(now / 2100 + i * 1.7) * sway;
      const size = few ? r : r * (0.6 + ((i * 7) % 10) / 12);
      pen.moveTo(x + size, y); pen.arc(x, y, size, 0, 7);
    }
    pen.fill();
  }
  page.number.textContent = count(shown);
  page.number.className = `number ${shown < 100 ? "few" : safe ? "many" : ""}`;
}
function tick(now: number) {
  const k = still ? 1 : 1 - (1 - Math.min(1, Math.max(0, now - begun) / 900)) ** 4;
  shown = k === 1 ? goal : Math.round(Math.exp(Math.log(from + 1) + (Math.log(goal + 1) - Math.log(from + 1)) * k)) - 1;
  draw(now);
  // A small group floats dot by dot. The big one moves by its layers, in the style sheet.
  running = k < 1 || (shown <= FULL && !still);
  if (running) requestAnimationFrame(tick);
}
function moveTo(n: number) { from = shown; goal = n; begun = performance.now(); if (!running) { running = true; requestAnimationFrame(tick); } }
new ResizeObserver(() => draw()).observe(near);
// When the note gets longer or shorter, everything slides to its new middle instead of jumping.
const middle = $(".middle");
let top = 0;
new ResizeObserver(() => {
  const before = top; top = middle.offsetTop;
  if (before && before !== top && !still) middle.animate([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
}).observe(middle);

/* ---------- The note ---------- */
function show(view: "setup" | "paste" | "main") {
  document.body.dataset.view = view;
  page.sheet.hidden = false;
  page.setup.hidden = view !== "setup"; page.own.hidden = view !== "paste";
  page.main.hidden = page.number.hidden = view !== "main";
  page.title.textContent = view === "setup" ? "Two small models, once." : view === "paste" ? "Paste a case note." : "";
  if (view !== "main") { page.trail.replaceChildren(); page.fits.textContent = view !== "paste" ? "" : WEB ? "It stays in this browser." : "Or select one on any page and right-click."; page.copy.hidden = true; page.go.disabled = false; page.go.textContent = view === "setup" ? "Download" : "Check it"; }
}
function sentence(id: number) { return page.note.querySelector<HTMLElement>(`[data-s="${id}"]`)!; }

/** Cuts a long phrase into its clues, so that each one lights up alone: "nurse | in Ludlow | one of twins". */
function clues(detail: string): string[] {
  let parts = [detail];
  for (const { quote } of told?.steps ?? []) {
    const word = quote.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    parts = parts.flatMap((part) => part.split(new RegExp(`((?:\\b(?:in|at|from|near|of) )?(?<![\\p{L}\\d])${word}(?![\\p{L}\\d]))`, "u")));
  }
  return parts.flatMap((part) => part.split(/,\s+/)).map((part) => part.trim().replace(/^(?:and|the|,)\s+|[\s,]+(?:and|the)?$/g, "")).filter((part) => /[\p{L}\d]{2}/u.test(part) && !/^(?:and|the|in|at|of|a|an)$/.test(part));
}

const tells = (clue: string, { quote, trait }: Step) => clue === quote || clue.endsWith(` ${quote}`) || (trait.kind === "sex" && /^\d+ ?[MF]$/.test(clue));

/** The original sentence, its clues ready to be highlighted. Built from text nodes: a note is never read as HTML. */
function original(el: HTMLElement, text: string, details: string[], lit: boolean) {
  el.replaceChildren();
  let rest = text;
  for (const quote of details.flatMap(clues)) {
    const at = rest.indexOf(quote);
    if (at < 0) continue;
    const mark = document.createElement("mark");
    mark.textContent = quote; mark.className = lit ? "on" : "";
    el.append(rest.slice(0, at), mark);
    rest = rest.slice(at + quote.length);
  }
  el.append(rest);
}

const SAYS: Record<Trait["kind"], (quote: string, trait: any) => string> = {
  sex: (_, t) => (t.value === "male" ? "are men." : "are women."),
  age: (quote, t) => (t.range.max - t.range.min <= 1.01 && t.range.min >= 1 ? `are ${Math.floor(t.range.min)} years old.` : `are the right age (“${quote}”).`),
  town: (_, t) => `live in ${t.names.join(" or ")}.`,
  job: (quote) => `work as “${quote}”.`,
  twins: () => "have twins.",
  disease: (_, t) => `have ${t.name}.`,
  "common disease": (_, t) => `have ${t.name}.`,
};
/** The traits that led to the number, one small label each. */
const LABEL: Record<Trait["kind"], (quote: string, trait: any) => string> = {
  sex: (_, t) => (t.value === "male" ? "Men" : "Women"),
  age: (quote, t) => (t.range.max - t.range.min <= 1.01 && t.range.min >= 1 ? `Age ${Math.floor(t.range.min)}` : quote),
  town: (_, t) => t.names.join(" or "), job: (quote) => quote, twins: () => "Twins", disease: (_, t) => t.name, "common disease": (_, t) => t.name,
};
function label({ trait, quote, left }: Step) {
  const li = document.createElement("li"), n = document.createElement("b");
  n.textContent = count(left);
  const words = LABEL[trait.kind](quote, trait);
  li.append(words[0]!.toUpperCase() + words.slice(1), n);
  return li;
}
const people = (n: number) => (n === 1 ? "person fits" : "people fit");
/** Quotes in one line, without those whose words are all in the longer ones. */
function list(quotes: string[]): string {
  const kept: string[] = [];
  const words = (text: string) => text.toLowerCase().match(/\p{L}{4,}/gu) ?? [];
  for (const quote of [...quotes].sort((a, b) => b.length - a.length)) {
    const told = new Set(kept.flatMap(words));
    if (kept.length === 0 || words(quote).some((w) => w !== "year" && ![...told].some((t) => t.startsWith(w)))) kept.push(quote);
  }
  return quotes.filter((q, i) => kept.includes(q) && quotes.indexOf(q) === i).map((q) => `“${q}”`).join(", ");
}

async function reveal(mine: number) {
  const { steps, sentences, total, uncounted, left } = told!;
  page.note.replaceChildren(...sentences.flatMap((s) => {
    const el = document.createElement("span");
    el.className = "s"; el.dataset.s = String(s.id);
    original(el, s.text, s.details, false);
    return [el, s.gap];
  }));
  const marks = [...page.note.querySelectorAll("mark")];
  shown = goal = total; page.trail.replaceChildren(); draw();
  page.fits.textContent = "people live in our fictional Vermont.";
  await wait(1100);
  for (const step of steps) {
    if (mine !== turn) return;
    marks.filter((m) => tells(m.textContent!, step)).forEach((m) => m.classList.add("on"));
    moveTo(step.left);
    page.trail.append(label(step));
    page.fits.textContent = SAYS[step.trait.kind](step.quote, step.trait);
    await wait(1250);
  }
  if (mine !== turn) return;
  page.fits.textContent = `${people(left)} this note.`;
  // Then the clues a census cannot count, one after the other.
  for (const mark of marks.filter((m) => !m.classList.contains("on"))) {
    if (mine !== turn) return;
    mark.classList.add("on");
    await wait(380);
  }
  if (uncounted.length) { page.more.textContent = `The real group is even smaller: a census does not count ${list(uncounted)}.`; page.more.hidden = false; }
  stage = "found"; buttons();
}

function buttons() {
  document.body.dataset.busy = String(stage === "rewriting"); document.body.dataset.stage = stage === "done" && open.length ? "asking" : stage;
  if (document.body.dataset.view !== "main") return;
  const { go, copy } = page, clues = told?.sentences.some((s) => s.details.length) ?? false;
  copy.hidden = stage !== "done" || open.length > 0 || !picked?.canReplace;
  go.disabled = stage === "reading" || stage === "rewriting" || (stage === "found" && clues && !canWrite() && !WEB);
  go.textContent = stage === "reading" ? "Reading…" : stage === "rewriting" ? "Rewriting…"
    : stage === "done" && open.length ? (open.length === 1 ? "One sentence left to choose" : `${open.length} sentences left to choose`)
    : stage === "done" ? (picked?.canReplace ? "Put it back in the page" : "Copy the new note")
    : !clues ? "Nothing to rewrite" : canWrite() ? "Rewrite it" : WEB ? "Get the extension to rewrite it" : "Getting the writer ready…";
  if (stage === "found" && !clues) go.disabled = true;
}

async function put(id: number, edit: Edit) {
  const el = sentence(id);
  el.classList.remove("working"); el.classList.add("away");
  await wait(220);
  paint(id, edit);
  el.classList.remove("away");
}
function paint(id: number, edit: Edit) {
  const el = sentence(id), now = texts.get(id), source = told!.sentences.find((s) => s.id === id)!;
  el.className = "s"; el.onclick = el.onkeydown = null; el.removeAttribute("role"); el.removeAttribute("tabindex");
  if (now === undefined) original(el, source.text, source.details, true);
  else el.textContent = now || "[sentence removed]";
  if (edit.status === "by hand" && now === undefined) { el.classList.add("ask"); return; }
  el.classList.add("new"); el.classList.toggle("old", now === undefined); el.classList.toggle("gone", now === "");
  el.role = "button"; el.tabIndex = 0;
  el.title = now === undefined ? "Click to use the new sentence" : "Click to bring back the original";
  const flip = () => { if (now === undefined) texts.set(id, edit.text); else texts.delete(id); paint(id, edit); recount(); };
  el.onclick = flip;
  el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); sentence(id).focus(); } };
}

/* ---------- Sentences the code does not trust to the model: the person chooses, one at a time ---------- */
let open: Edit[] = [], asked = 0;

/** Says in plain words why Passerby stopped, and whether its own sentence can be offered. */
function explain({ reasons, details, text, original }: Edit) {
  const said = (pattern: RegExp) => reasons.flatMap((r) => r.match(pattern)?.[1] ?? []);
  const still = said(/^still tells "(.*)"$/), medical = said(/^"(.*)" may be medical/);
  const wrong = reasons.filter((r) => !/^still tells |may be medical/.test(r)).map((r) => r.replace(/"([^"]*)"/g, "“$1”"));
  if (wrong[0]?.startsWith("speaks to a machine")) return { why: "This sentence talks to an AI, not about your patient. It may be a trap.", offer: false };
  if (wrong.length) return { why: `Passerby tried, but its sentence ${wrong[0]}. It was not used, so that the medicine stays right.`, offer: false };
  const offer = text !== "" && text !== original;
  if (medical.length) return { why: `${list(medical)} could point to your patient, but your colleagues may need it.`, offer };
  if (still.length) return { why: `The new sentence may still be too close to ${list(still)}.`, offer };
  return { why: `It tells ${list(details)}.`, offer };
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, look: string, ...inside: (Node | string)[]) {
  const el = document.createElement(tag); el.className = look; el.append(...inside);
  return el;
}

function askNext() {
  buttons();
  const edit = open[0];
  if (!edit) return;
  const { why, offer } = explain(edit), words = [...new Set(edit.details.flatMap(clues))];
  const inner = make("div", "inner"), box = make("section", "todo", inner), step = asked > 1 ? `Your turn, ${asked - open.length + 1} of ${asked}` : "Your turn";
  const settle = async (text: string | null) => {
    box.classList.add("closing"); box.inert = true;
    open.shift();
    if (text === null) paint(edit.sentence, { ...edit, status: "by hand" });
    else { texts.set(edit.sentence, text); void put(edit.sentence, { ...edit, text, status: "ready" }); }
    recount();
    await wait(300); box.remove(); askNext();
  };
  const link = (label: string, act: () => void) => { const b = make("button", "link", label); b.onclick = act; return b; };
  const keep = () => link("Keep mine", () => void settle(null)), remove = () => link("Remove the sentence", () => void settle(""));

  /** Two sentences, one click. */
  const choose = () => {
    const card = (title: string, look: string, text: Node | string, act: () => void) => { const b = make("button", `pick ${look}`, make("small", "", title), make("span", "", text)); b.onclick = act; return b; };
    const mine = document.createElement("span"); original(mine, edit.original, edit.details, true);
    inner.replaceChildren(make("small", "", step), make("h2", "", "Which sentence do you want to post?"), make("p", "", why),
      card("The new one", "new-one", edit.text, () => void settle(edit.text)), card("Yours", "", mine, () => void settle(null)),
      make("div", "links", link("Write another", write), remove()));
  };
  /** The clues to take out are listed, and each one is ticked off as soon as it is gone. */
  const write = () => {
    const field = document.createElement("textarea"), chips = make("ul", "chips", ...words.map((w) => make("li", "", w))), use = make("button", "main", "Use this sentence");
    field.value = offer ? edit.text : edit.original; field.setAttribute("aria-label", "Your sentence");
    const check = () => { [...chips.children].forEach((li, i) => li.classList.toggle("done", !field.value.includes(words[i]!))); use.disabled = !field.value.trim(); };
    field.oninput = check; use.onclick = () => { const text = field.value.trim(); void settle(text === edit.original ? null : text); };
    inner.replaceChildren(make("small", "", step), make("h2", "", "Take these out, or say them more broadly."), ...(offer ? [] : [make("p", "", why)]), chips, field, use,
      make("div", "links", offer ? link("Back", choose) : keep(), remove()));
    check(); if (offer) field.focus();
  };
  /** A sentence written for a machine has no place in the note. */
  const trap = () => {
    const out = make("button", "main", "Remove it"); out.onclick = () => void settle("");
    inner.replaceChildren(make("small", "", step), make("h2", "", "Remove this sentence?"), make("p", "", why), out, make("div", "links", keep(), link("Change it", write)));
  };
  if (edit.reasons.includes("speaks to a machine, not about the patient")) trap(); else if (offer) choose(); else write();
  // After the space that follows the sentence, so the next one starts at the edge.
  const el = sentence(edit.sentence), gap = el.nextSibling;
  (gap instanceof Text ? gap : el).after(box);
  void wait(240).then(() => box.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" }));
}

const recount = () => { if (stage === "done") tell({ type: "recount", texts: [...texts] }); };
const result = () => told!.sentences.map((s) => { const t = texts.get(s.id); return (t ?? s.text) + (t === "" ? "" : s.gap); }).join("").trim();

/* ---------- Messages ---------- */
brain.onmessage = ({ data }: MessageEvent<FromBrain>) => {
  if (data.type === "missing") { $("#size").textContent = `${(data.bytes / 1e9).toFixed(1)} GB`; shown = goal = 0; show("setup"); draw(); }
  else if (data.type === "loading" && WEB) {
    page.load.hidden = data.loaded >= data.total; page.load.style.setProperty("--done", String(data.loaded / data.total));
    page.load.querySelector("span")!.textContent = `Downloading the finder, once: ${Math.round(data.loaded / 1e6)} of ${Math.round(data.total / 1e6)} MB`;
  }
  else if (data.type === "loading") {
    if (!downloading) return;
    const part = Math.min(1, data.loaded / data.total), percent = Math.floor(100 * part), gb = (bytes: number) => (bytes / 1e9).toFixed(1);
    page.load.hidden = ready.writer; page.load.style.setProperty("--done", String(part)); page.load.ariaValueNow = String(percent);
    page.load.querySelector("span")!.textContent = part === 1 ? "Downloaded. Starting the second model…" : `${ready.finder ? "Downloading the second model: " : ""}${gb(data.loaded)} of ${gb(data.total)} GB`;
    if (document.body.dataset.view !== "setup") return;
    // The town fills up while the models arrive.
    shown = goal = Math.round(TOTAL * part); draw();
    page.go.disabled = true; page.go.textContent = `Downloading, ${percent}%`;
  }
  else if (data.type === "ready") {
    ready[data.part] = true; buttons();
    if (data.part === "writer") { downloading = false; page.load.hidden = true; }
    if (data.part === "finder") begin();
  }
  else if (data.type === "told") { told = data.told; void reveal(turn); }
  else if (data.type === "edit") {
    edits.set(data.edit.sentence, data.edit);
    if (data.edit.status === "ready") texts.set(data.edit.sentence, data.edit.text);
    void put(data.edit.sentence, data.edit);
  }
  else if (data.type === "finished") {
    open = [...edits.values()].filter((e) => e.status === "by hand").sort((a, b) => a.sentence - b.sentence); asked = open.length;
    page.note.querySelectorAll(".working").forEach((el) => el.classList.remove("working"));
    stage = "done"; $("#hint").hidden = texts.size === 0; recount(); askNext();
  }
  else if (data.type === "recount") {
    const waiting = open.length;
    safe = data.uncounted.length === 0 && waiting === 0;
    moveTo(data.left);
    page.trail.replaceChildren(...data.steps.map(label));
    page.fits.textContent = waiting ? `${people(data.left)}. ${waiting === 1 ? "One sentence is" : `${waiting} sentences are`} up to you.`
      : safe ? `${data.left === 1 ? "person matches" : "people match"} now. It was ${count(told!.left)}.` : `${people(data.left)}, but some clues are still there.`;
    page.more.hidden = data.uncounted.length === 0 || waiting > 0;
    page.more.textContent = `Still worth a look: ${list(data.uncounted)}.`;
  }
  else if (data.type === "failed") { $("#error").textContent = downloading ? "The download stopped. Check your internet connection." : data.message; $("#error").hidden = false; page.sheet.hidden = false; if (stage === "rewriting") stage = "found"; buttons();
    // What was already downloaded is kept: starting again only fetches the rest.
    if (downloading) { downloading = false; broken = true; page.load.hidden = true; page.go.disabled = false; page.go.textContent = "Try again"; }
  }
};

/** Starts on the text the person chose, or offers to paste one. */
function begin() {
  if (!ready.finder) return;
  // A new turn stops the animation of the note before.
  if (!picked?.text.trim()) { turn++; return show("paste"); }
  turn++; told = null; texts = new Map(); edits = new Map(); stage = "reading"; safe = false;
  page.note.textContent = picked.text; open = []; asked = 0; page.more.hidden = $("#hint").hidden = $("#error").hidden = true;
  shown = goal = TOTAL; page.trail.replaceChildren(); page.fits.textContent = "Reading the note…";
  show("main"); buttons();
  tell({ type: "read", note: picked.text });
}

page.copy.onclick = async () => { await navigator.clipboard.writeText(result()); flash(page.copy, "Copied"); };
page.go.onclick = async () => {
  const { view } = document.body.dataset;
  if (broken) location.reload();
  else if (view === "setup") { page.go.disabled = true; page.go.textContent = "Downloading…"; downloading = true; tell({ type: "start", download: true }); }
  else if (view === "paste") { if (page.own.value.trim()) { picked = { text: page.own.value, tabId: 0, frameId: 0, canReplace: false, at: 0 }; begin(); } else page.own.focus(); }
  else if (WEB && stage === "found" && !canWrite()) window.top!.location.href = SITE + "#install";
  else if (stage === "found") {
    stage = "rewriting"; buttons();
    for (const s of told!.sentences) if (s.details.length) sentence(s.id).classList.add("working");
    tell({ type: "rewrite" });
  } else if (stage === "done" && open.length) $(".todo").scrollIntoView({ block: "center", behavior: "smooth" });
  else if (stage === "done" && picked?.canReplace) flash(page.go, (await putBack(result())) ? "Done. Read it once before you post." : "The page changed. Use Copy.");
  else if (stage === "done") { await navigator.clipboard.writeText(result()); flash(page.go, "Copied"); }
};
function flash(button: HTMLButtonElement, text: string) { button.textContent = text; setTimeout(() => { page.copy.textContent = "Copy"; buttons(); }, 2400); }

async function putBack(text: string): Promise<boolean> {
  try {
    const [answer] = await chrome.scripting.executeScript({ target: { tabId: picked!.tabId, frameIds: [picked!.frameId] }, args: [text], func: (value: string) => {
      const kept = (window as any).passerby;
      if (!kept?.el?.isConnected) return false;
      kept.el.focus();
      if (kept.range) {
        const selection = getSelection()!;
        selection.removeAllRanges(); selection.addRange(kept.range);
        return document.execCommand("insertText", false, value);
      }
      kept.el.setSelectionRange(kept.start, kept.end);
      // This way the page notices the change and the person can undo it.
      if (!document.execCommand("insertText", false, value)) { kept.el.setRangeText(value); kept.el.dispatchEvent(new Event("input", { bubbles: true })); }
      kept.end = kept.start + value.length;
      return true;
    } });
    return answer?.result === true;
  } catch { return false; }
}

async function take() {
  const { picked: next } = await chrome.storage.session.get("picked");
  if (!next) return;
  await chrome.storage.session.remove("picked");
  picked = next; begin();
}
chrome.storage.session.onChanged.addListener((changes: any) => { if (changes.picked?.newValue) void take(); });
$<HTMLAnchorElement>("#site").href = SITE;
void take();
tell({ type: "start", download: false });
