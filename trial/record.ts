// Adds the phrases of the finder to the answers recorded from the extension.
// Usage: npx tsx trial/record.ts <folder of the finder> <answers.json>
import { readFileSync, writeFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { clueFinder } from "../src/engine/clue-model";
import { readNote } from "../src/engine/protect";
import { buildResidents } from "../src/engine/town";

const [dir, answers] = process.argv.slice(2) as [string, string];
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(`${dir}/clues.onnx`)), { executionProviders: ["wasm"] });
const row = (values: number[]) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
const finder = clueFinder(async (ids) => (await session.run({ input_ids: row(ids), attention_mask: row(ids.map(() => 1)) })).chances!.data as Float32Array, json(`${dir}/tokenizer.json`), json(`${dir}/tokenizer_config.json`), json(`${dir}/labels.json`));
const residents = buildResidents(), notes: Record<string, unknown> = {};
for (const [id, { note, edits, end, left }] of Object.entries(json(answers)) as [string, any][]) {
  let phrases: unknown[] = [];
  const reading = await readNote(note, { residents, findPhrases: async (text) => (phrases = await finder.find(text)) as any });
  if (reading.trace.left !== left) throw new Error(`${id}: ${reading.trace.left} residents here, ${left} in the extension.`);
  notes[id] = { note, phrases, edits, end };
}
writeFileSync(new URL("recorded.json", import.meta.url), JSON.stringify({ about: "Answers of the extension 1.0.2 on an RTX 3060, with their real delays in milliseconds. Fictional patients.", notes }, null, 1) + "\n");
process.exit(0);
