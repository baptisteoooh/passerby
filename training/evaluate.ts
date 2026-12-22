// Scores a rewriting model on fictional sentences it never saw in training.
// With Ollama:       npx tsx training/evaluate.ts <dev|final> <report.json> <model>
// With answer.py:    npx tsx training/evaluate.ts <dev|final> <prompts.json> prompts
//                    python training/answer.py <model folder> <prompts.json> <answers.json>
//                    npx tsx training/evaluate.ts <dev|final> <report.json> file:<answers.json>
import { readFileSync, writeFileSync } from "node:fs";
import { checkEdit } from "../src/engine/guard";
import { REWRITE_PROMPT, rewriteInput } from "../src/engine/rewrite";
import type { Fact } from "../src/engine/types";

const [set, out, model] = process.argv.slice(2);
if (!set || !out || !model) throw new Error("usage: evaluate <dev|final> <answers.json> <model>");
const items = JSON.parse(readFileSync(new URL(`./eval/${set}.json`, import.meta.url), "utf8")) as { id: string; sentence: string; details: string[] }[];
if (model === "prompts") {
  writeFileSync(out, JSON.stringify(items.map(({ id, sentence, details }) => ({ id, system: REWRITE_PROMPT, user: rewriteInput(sentence, details) })), null, 1));
  process.exit(0);
}
const stored = model.startsWith("file:") ? (JSON.parse(readFileSync(model.slice(5), "utf8")) as Record<string, string>) : null;
const url = `${process.env.OLLAMA_URL ?? "http://127.0.0.1:11434"}/api/chat`;

async function ask(user: string): Promise<string> {
  const response = await fetch(url, { method: "POST", body: JSON.stringify({
    model, stream: false, think: false, options: { temperature: 0, num_ctx: 2048, num_predict: 300 },
    messages: [{ role: "system", content: REWRITE_PROMPT }, { role: "user", content: user }] }) });
  const body = (await response.json()) as { message?: { content: string }; error?: string };
  if (!body.message) throw new Error(body.error);
  return body.message.content.trim();
}

const answers: { id: string; sentence: string; details: string[]; text: string; left: string[]; refused: string[]; usable: boolean }[] = [];
const started = Date.now();
const queue = [...items];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let item; (item = queue.shift()); ) {
    const { id, sentence, details } = item;
    const text = stored ? stored[id]! : await ask(rewriteInput(sentence, details));
    const medical = details.reduce((rest, quote) => rest.split(quote).join(" "), sentence);
    const facts: Fact[] = [{ id: "m", sentence: 1, quote: medical, category: "symptom", essential: true, mustKeep: [] }];
    const left = details.filter((quote) => text.toLowerCase().includes(quote.toLowerCase()));
    const refused = checkEdit(sentence, text, facts, details);
    answers.push({ id, sentence, details, text, left, refused, usable: left.length === 0 && refused.length === 0 });
  }
}));
answers.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(out, JSON.stringify(answers, null, 1));
const share = (test: (a: (typeof answers)[number]) => boolean) => `${answers.filter(test).length}/${answers.length}`;
console.log(`${model} on ${set}: usable ${share((a) => a.usable)}, detail left ${share((a) => a.left.length > 0)}, refused by the checks ${share((a) => a.refused.length > 0)}, ${((Date.now() - started) / 1000).toFixed(0)} s`);
