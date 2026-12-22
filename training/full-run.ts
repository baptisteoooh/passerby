// Runs the whole tool on a labelled set, like the page does: read, count, rewrite, read again, count again.
// Every change marked "ready" is accepted; sentences left "by hand" stay unchanged, which is the worst case.
// Usage: npx tsx training/full-run.ts <clue model dir>/browser <rewriter in Ollama> <dev|final> <out.json> [part] [parts]
import { readFileSync, writeFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { clueFinder } from "../src/engine/clue-model";
import { applyEdits, proposeEdits, readNote, type Tools } from "../src/engine/protect";
import { chatText } from "../src/engine/rewrite";
import { buildResidents } from "../src/engine/town";

const [dir, rewriter, set, out, part = "0", parts = "1"] = process.argv.slice(2) as [string, string, string, string, string?, string?];
const json = (name: string) => JSON.parse(readFileSync(`${dir}/${name}`, "utf8"));
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(`${dir}/clues.onnx`)), { executionProviders: ["wasm"] });
const tensor = (values: number[]) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
const finder = clueFinder(async (ids) => (await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) })).chances!.data as Float32Array,
  json("tokenizer.json"), json("tokenizer_config.json"), json("labels.json"));
const tools: Tools = {
  residents: buildResidents(), findPhrases: finder.find,
  ask: async (system, user, temperature) => {
    const response = await fetch(`${process.env.OLLAMA_URL ?? "http://127.0.0.1:11500"}/api/generate`, { method: "POST", body: JSON.stringify({
      model: rewriter, prompt: chatText(system, user), raw: true, stream: false, options: { temperature, num_ctx: 1024, num_predict: 200, seed: 1, stop: ["<|im_end|>"] } }) });
    const body = (await response.json()) as { response?: string; error?: string };
    if (body.response === undefined) throw new Error(body.error ?? "no answer");
    return body.response;
  },
};
const cases = JSON.parse(readFileSync(`training/eval/clues-${set}.json`, "utf8")) as { id: string; note: string; clues: { quote: string }[] }[];
const rows = [];
for (const { id, note, clues } of cases.filter((_, i) => i % Number(parts) === Number(part))) {
  const before = await readNote(note, tools);
  const edits = await proposeEdits(before, tools);
  const text = applyEdits(before, new Map(edits.filter((e) => e.status === "ready").map((e) => [e.sentence, e.text])));
  const after = await readNote(text, tools, { from: note, texts: new Set(edits.filter((e) => e.status === "ready").map((e) => e.text)) });
  rows.push({ id, before: before.trace.left, after: after.trace.left, uncounted: after.trace.uncounted.filter((c) => c.kind !== "condition").map((c) => c.quote),
    stillThere: clues.filter((c) => text.includes(c.quote)).map((c) => c.quote), byHand: edits.filter((e) => e.status === "by hand").map((e) => ({ sentence: e.original, details: e.details, tried: e.text, reasons: e.reasons })), note, text });
}
writeFileSync(out, JSON.stringify(rows, null, 1));
process.exit(0);
