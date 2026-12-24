/**
 * The brain of the trial page. Hiding names and counting people are the code of the extension, live.
 * For the three sample notes, the answers of the two models are replayed as the extension gave them (recorded.json).
 * On any other note, the finder is downloaded and runs here; the writer is 1.3 GB, so rewriting needs the extension.
 */
import * as ort from "onnxruntime-web/wasm";
import type { FromBrain, ToBrain } from "../extension/brain";
import { loadFinder } from "../extension/finder";
import type { CluePhrase } from "../src/engine/clue-phrases";
import { applyEdits, detailsOf, readNote, uncountedClues, type Edit, type Reading } from "../src/engine/protect";
import { buildResidents } from "../src/engine/town";
import recorded from "./recorded.json";

declare const MODELS: string;
type Sample = { note: string; phrases: CluePhrase[]; edits: { at: number; edit: Edit }[]; end: number };
const samples = Object.values(recorded.notes) as unknown as Sample[];
const FINDER_BYTES = 167_461_055;
const send = (message: FromBrain) => postMessage(message);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const residents = buildResidents();

let finder: Promise<(note: string) => Promise<CluePhrase[]>> | undefined, current: Reading | null = null, sample: Sample | undefined;
function liveFinder() {
  let loaded = 0;
  finder ??= loadFinder(ort, MODELS, "./", (bytes) => { loaded += bytes; send({ type: "loading", loaded, total: FINDER_BYTES }); });
  finder.then(() => send({ type: "loading", loaded: FINDER_BYTES, total: FINDER_BYTES }), () => { finder = undefined; });
  return finder;
}
/** For a sample, the phrases the finder marked, wherever they still stand in the text. */
const known = async (note: string): Promise<CluePhrase[]> => sample!.phrases.flatMap((p) => { const start = note.indexOf(p.quote); return start < 0 ? [] : [{ ...p, start, end: start + p.quote.length }]; });
const tools = async () => ({ residents, findPhrases: sample ? known : await liveFinder() });

async function answer(message: ToBrain) {
  if (message.type === "start") { send({ type: "ready", part: "finder" }); send({ type: "ready", part: "writer" }); }
  else if (message.type === "read") {
    sample = samples.find((s) => s.note.trim() === message.note.trim());
    const reading = current = await readNote(message.note, await tools());
    send({ type: "told", told: { note: reading.note, sentences: reading.sentences.map((s) => ({ ...s, details: detailsOf(s, reading) })), hidden: reading.removals.map((r) => r.kind),
      steps: reading.trace.steps, left: reading.trace.left, total: residents.size, uncounted: uncountedClues(reading), noWriter: !sample } });
  } else if (message.type === "rewrite" && current && sample) {
    const from = performance.now();
    for (const { at, edit } of sample.edits) { await wait(at - (performance.now() - from)); send({ type: "edit", edit }); }
    await wait(sample.end - (performance.now() - from));
    send({ type: "finished" });
  } else if (message.type === "recount" && current) {
    const after = await readNote(applyEdits(current, new Map(message.texts)), await tools(), { from: current.note, texts: new Set(message.texts.map(([, text]) => text)) });
    send({ type: "recount", left: after.trace.left, steps: after.trace.steps, uncounted: uncountedClues(after) });
  }
}
let queue: Promise<unknown> = Promise.resolve();
onmessage = ({ data }: MessageEvent<ToBrain>) => { queue = queue.then(() => answer(data)).catch((error) => { console.error(error); send({ type: "failed", message: String(error?.message ?? error) }); }); };
