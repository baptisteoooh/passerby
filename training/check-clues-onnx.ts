// Runs the exported clue finder with the same code as the browser (WebAssembly) over a labelled set.
// Usage: npx tsx training/check-clues-onnx.ts <model dir>/browser <dev|final> <out.json> [part] [parts]
import { readFileSync, writeFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { clueFinder } from "../src/engine/clue-model";

const [dir, set, out, part = "0", parts = "1"] = process.argv.slice(2) as string[] as [string, string, string, string?, string?];
const json = (name: string) => JSON.parse(readFileSync(`${dir}/${name}`, "utf8"));
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(`${dir}/clues.onnx`)), { executionProviders: ["wasm"] });
const tensor = (values: number[]) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
const finder = clueFinder(async (ids) => (await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) })).chances!.data as Float32Array,
  json("tokenizer.json"), json("tokenizer_config.json"), json("labels.json"));
const result: Record<string, unknown> = {};
const started = Date.now();
const notes = (JSON.parse(readFileSync(`training/eval/clues-${set}.json`, "utf8")) as { id: string; note: string }[]).filter((_, i) => i % Number(parts) === Number(part));
for (const { id, note } of notes) result[id] = await finder.chances(note);
console.log(`${notes.length} notes, ${Math.round((Date.now() - started) / notes.length)} ms each`);
writeFileSync(out, JSON.stringify(result));
process.exit(0);
