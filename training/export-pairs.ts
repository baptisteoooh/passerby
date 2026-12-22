// Turns accepted examples into chat pairs with the exact prompt of the browser.
// Usage: npx tsx training/export-pairs.ts <pairs.jsonl> <examples.jsonl> [more.jsonl...]
import { readFileSync, writeFileSync } from "node:fs";
import { REWRITE_PROMPT, rewriteInput } from "../src/engine/rewrite";

const [out, ...files] = process.argv.slice(2);
if (!out || files.length === 0) throw new Error("usage: export-pairs <pairs.jsonl> <examples.jsonl>...");
const seen = new Set<string>();
const lines = files.flatMap((file) => readFileSync(file, "utf8").split("\n").filter(Boolean)).flatMap((line) => {
  const { sentence, details, text } = JSON.parse(line) as { sentence: string; details: string[]; text: string };
  if (seen.has(sentence)) return [];
  seen.add(sentence);
  return [JSON.stringify({ system: REWRITE_PROMPT, user: rewriteInput(sentence, details), assistant: text })];
});
writeFileSync(out, `${lines.join("\n")}\n`);
console.log(lines.length, "pairs");
