/** Everything heavy, away from the panel so that it stays smooth: the two small models and the fictional residents. */
import * as ort from "onnxruntime-web/webgpu";
import { Wllama } from "@wllama/wllama";
import { clueFinder, type ClueFinder } from "../src/engine/clue-model";
import { applyEdits, detailsOf, proposeEdits, readNote, type Edit, type Reading } from "../src/engine/protect";
import { chatText, type Ask } from "../src/engine/rewrite";
import { buildResidents, type Trait } from "../src/engine/town";

/** Where the models are downloaded from, once. Set by the build. */
declare const MODELS: string;
export type Step = { trait: Trait; quote: string; left: number };
export type Told = { note: string; sentences: { id: number; text: string; gap: string; details: string[] }[]; hidden: string[]; steps: Step[]; left: number; total: number; uncounted: string[] };
export type FromBrain =
  | { type: "missing"; bytes: number } | { type: "loading"; loaded: number; total: number } | { type: "ready"; part: "finder" | "writer" }
  | { type: "told"; told: Told } | { type: "edit"; edit: Edit } | { type: "finished" } | { type: "recount"; left: number; steps: Step[]; uncounted: string[] }
  | { type: "failed"; message: string };
export type ToBrain =
  | { type: "start"; download: boolean } | { type: "read"; note: string } | { type: "rewrite" } | { type: "recount"; texts: [number, string][] };

const FINDER = ["clues.onnx", "tokenizer.json", "tokenizer_config.json", "labels.json"];
const SIZES = { finder: 169_300_000, writer: 1_285_207_680 };
const send = (message: FromBrain) => postMessage(message);
const residents = buildResidents();
const loaded = { finder: 0, writer: 0 };
const progress = () => send({ type: "loading", loaded: loaded.finder + loaded.writer, total: SIZES.finder + SIZES.writer });

let findPhrases: ClueFinder["find"] | undefined, ask: Ask | undefined;
let current: Reading | null = null;

/** One file of the clue finder, from this computer when it is already here. */
async function file(cache: Cache, name: string): Promise<Response> {
  const url = `${MODELS}/${name}`;
  const kept = await cache.match(url);
  if (kept) return kept;
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Could not download ${name}.`);
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, out) { loaded.finder += chunk.length; progress(); out.enqueue(chunk); } }));
  await cache.put(url, new Response(counted, { headers: { "content-type": "application/octet-stream" } }));
  return (await cache.match(url))!;
}

async function startFinder() {
  const cache = await caches.open("models");
  const [net, ...texts] = await Promise.all(FINDER.map((name) => file(cache, name)));
  loaded.finder = SIZES.finder;
  ort.env.wasm.wasmPaths = "/";
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(new Uint8Array(await net!.arrayBuffer()), { executionProviders: "gpu" in navigator ? ["webgpu", "wasm"] : ["wasm"] });
  const [tokenizer, config, labels] = await Promise.all(texts.map((t) => t.json()));
  const row = (values: number[]) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
  findPhrases = clueFinder(async (ids) => (await session.run({ input_ids: row(ids), attention_mask: row(ids.map(() => 1)) })).chances!.data as Float32Array, tokenizer, config, labels).find;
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
const alive = (reading: Reading) => reading.trace.uncounted.filter((c) => c.kind !== "condition").map((c) => c.quote);

async function answer(message: ToBrain) {
  if (message.type === "start") {
    if (!message.download && !(await isHere())) return send({ type: "missing", bytes: SIZES.finder + SIZES.writer });
    await Promise.all([startFinder(), startWriter()]);
  } else if (message.type === "read") {
    const reading = current = await readNote(message.note, tools());
    send({ type: "told", told: { note: reading.note, sentences: reading.sentences.map((s) => ({ ...s, details: detailsOf(s, reading) })), hidden: reading.removals.map((r) => r.kind),
      steps: reading.trace.steps, left: reading.trace.left, total: residents.size, uncounted: alive(reading) } });
  } else if (message.type === "rewrite" && current) {
    const reading = current;
    await proposeEdits(reading, tools(), (edit) => { if (current === reading) send({ type: "edit", edit }); });
    if (current === reading) send({ type: "finished" });
  } else if (message.type === "recount" && current) {
    const after = await readNote(applyEdits(current, new Map(message.texts)), tools(), { from: current.note, texts: new Set(message.texts.map(([, text]) => text)) });
    send({ type: "recount", left: after.trace.left, steps: after.trace.steps, uncounted: alive(after) });
  }
}

// One thing at a time, except the start: the finder can read while the writer is still loading.
let queue: Promise<unknown> = Promise.resolve();
onmessage = ({ data }: MessageEvent<ToBrain>) => {
  const run = () => answer(data).catch((error) => { console.error(error); send({ type: "failed", message: String(error?.message ?? error) }); });
  if (data.type === "start") void run();
  else queue = queue.then(run);
};
