// Runs the converted clue finder (GGUF + clue-head.json) over a labelled set through a local llama-server,
// and writes predictions in the same format as train-clues.py, so both can be compared.
// Usage: npx tsx training/check-clues-gguf.ts <model dir> <server url> <dev|final> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { clueHead, placeTokens, type ClueHead } from "../src/engine/clue-head";

const [dir, url, set, out] = process.argv.slice(2) as [string, string, string, string];
const decide = clueHead(JSON.parse(readFileSync(`${dir}/clue-head.json`, "utf8")) as ClueHead);
const post = async (path: string, body: unknown) => (await fetch(url + path, { method: "POST", body: JSON.stringify(body) })).json();
const result: Record<string, unknown> = {};
for (const { id, note } of JSON.parse(readFileSync(`training/eval/clues-${set}.json`, "utf8")) as { id: string; note: string }[]) {
  const { tokens } = (await post("/tokenize", { content: note, add_special: true, with_pieces: true })) as { tokens: { id: number; piece: string | number[] }[] };
  const [{ embedding }] = (await post("/embeddings", { content: note, embd_normalize: -1 })) as [{ embedding: number[][] }];
  if (embedding.length !== tokens.length) throw new Error(`${id}: ${tokens.length} tokens, ${embedding.length} vectors`);
  const pieces = tokens.map((t) => (typeof t.piece === "string" ? t.piece : ""));
  result[id] = placeTokens(note, pieces.map((p) => (/^\[(CLS|SEP)\]$/.test(p) ? "" : p)), embedding.map(decide));
}
writeFileSync(out, JSON.stringify(result));
