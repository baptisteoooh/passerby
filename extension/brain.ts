/** Everything heavy, away from the panel so that it stays smooth: the two small models and the fictional residents. */
import * as ort from "onnxruntime-web/webgpu";
import { Wllama } from "@wllama/wllama";
import type { ClueFinder } from "../src/engine/clue-model";
import { applyEdits, detailsOf, proposeEdits, readNote, uncountedClues, type Edit, type Reading } from "../src/engine/protect";
import { chatText, type Ask } from "../src/engine/rewrite";
import { buildResidents, type Trait } from "../src/engine/town";
import { FINDER, loadFinder } from "./finder";

/** Where the models are downloaded from, once. Set by the build. */
declare const MODELS: string;
export type Step = { trait: Trait; quote: string; left: number };
export type Told = { note: string; sentences: { id: number; text: string; gap: string; details: string[] }[]; hidden: string[]; steps: Step[]; left: number; total: number; uncounted: string[]; noWriter?: boolean };
export type FromBrain =
  | { type: "missing"; bytes: number } | { type: "loading"; loaded: number; total: number } | { type: "ready"; part: "finder" | "writer" }
  | { type: "told"; told: Told } | { type: "edit"; edit: Edit } | { type: "finished" } | { type: "recount"; left: number; steps: Step[]; uncounted: string[] }
  | { type: "failed"; message: string };
export type ToBrain =
  | { type: "start"; download: boolean } | { type: "read"; note: string } | { type: "rewrite" } | { type: "recount"; texts: [number, string][] };

const SIZES = { finder: 167_461_055, writer: 1_285_207_680 };
const send = (message: FromBrain) => postMessage(message);
const residents = buildResidents();
const loaded = { finder: 0, writer: 0 };
const progress = () => send({ type: "loading", loaded: loaded.finder + loaded.writer, total: SIZES.finder + SIZES.writer });

let findPhrases: ClueFinder["find"] | undefined, ask: Ask | undefined;
let current: Reading | null = null;

async function startFinder() {
  findPhrases = await loadFinder(ort, MODELS, "/", (bytes) => { loaded.finder += bytes; progress(); });
  loaded.finder = SIZES.finder;
  send({ type: "ready", part: "finder" });
}

const writer = new Wllama({ default: "/wllama.wasm" }, { allowOffline: true, suppressNativeLog: true });
async function startWriter() {
  await writer.loadModelFromUrl(`${MODELS}/model.gguf`, { n_ctx: 1024, progressCallback: (p: { loaded: number }) => { loaded.writer = p.loaded; progress(); } });
  ask = async (system, user, temperature) => {
    const answer = await writer.createCompletion({ prompt: chatText(system, user), max_tokens: 200, temperature, stop: ["<|im_end|>"] });
    return answer.choices[0]!.text;
  };
  // The first sentence is slow because the graphics card gets ready: pay for it now.
  await ask("Answer with one word.", "Hello", 0);
  send({ type: "ready", part: "writer" });
}

async function isHere(): Promise<boolean> {
  const cache = await caches.open("models");
  const finder = await Promise.all(FINDER.map((name) => cache.match(`${MODELS}/${name}`)));
  return finder.every(Boolean) && (await writer.modelManager.getModels()).some((m) => m.url === `${MODELS}/model.gguf`);
}

const tools = () => ({ residents, findPhrases, ask });

async function answer(message: ToBrain) {
  if (message.type === "start") {
    if (!message.download && !(await isHere())) return send({ type: "missing", bytes: SIZES.finder + SIZES.writer });
    await Promise.all([startFinder(), startWriter()]);
  } else if (message.type === "read") {
    const reading = current = await readNote(message.note, tools());
    send({ type: "told", told: { note: reading.note, sentences: reading.sentences.map((s) => ({ ...s, details: detailsOf(s, reading) })), hidden: reading.removals.map((r) => r.kind),
      steps: reading.trace.steps, left: reading.trace.left, total: residents.size, uncounted: uncountedClues(reading) } });
  } else if (message.type === "rewrite" && current) {
    const reading = current;
    await proposeEdits(reading, tools(), (edit) => { if (current === reading) send({ type: "edit", edit }); });
    if (current === reading) send({ type: "finished" });
  } else if (message.type === "recount" && current) {
    const after = await readNote(applyEdits(current, new Map(message.texts)), tools(), { from: current.note, texts: new Set(message.texts.map(([, text]) => text)) });
    send({ type: "recount", left: after.trace.left, steps: after.trace.steps, uncounted: uncountedClues(after) });
  }
}

// One thing at a time, except the start: the finder can read while the writer is still loading.
let queue: Promise<unknown> = Promise.resolve();
onmessage = ({ data }: MessageEvent<ToBrain>) => {
  const run = () => answer(data).catch((error) => { console.error(error); send({ type: "failed", message: String(error?.message ?? error) }); });
  if (data.type === "start") void run();
  else queue = queue.then(run);
};
