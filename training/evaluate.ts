// Scores a rewriting model on fictional sentences it never saw in training.
// With Ollama:       npx tsx training/evaluate.ts <dev|final> <report.json> <model>
//                    add a number of tries (4 in the product) to let the code send bad answers back
// With answer.py:    npx tsx training/evaluate.ts <dev|final> <prompts.json> prompts
//                    python training/answer.py <model folder> <prompts.json> <answers.json>
//                    npx tsx training/evaluate.ts <dev|final> <report.json> file:<answers.json>
import { readFileSync, writeFileSync } from "node:fs";
import { chatText, REWRITE_PROMPT, rewriteInput, reviewRewrite, rewriteSentence, type Ask } from "../src/engine/rewrite";
import type { Fact } from "../src/engine/types";

const [set, out, model, triesText] = process.argv.slice(2);
if (!set || !out || !model) throw new Error("usage: evaluate <dev|final> <answers.json> <model>");
const items = JSON.parse(readFileSync(new URL(`./eval/${set}.json`, import.meta.url), "utf8")) as { id: string; sentence: string; details: string[] }[];
if (model === "prompts") {
  writeFileSync(out, JSON.stringify(items.map(({ id, sentence, details }) => ({ id, system: REWRITE_PROMPT, user: rewriteInput(sentence, details) })), null, 1));
  process.exit(0);
}
const stored = model.startsWith("file:") ? (JSON.parse(readFileSync(model.slice(5), "utf8")) as Record<string, string>) : null;
const url = `${process.env.OLLAMA_URL ?? "http://127.0.0.1:11434"}/api/`;

/** The trained model gets the exact text it was trained on; other models use their own chat format. */
const ask: Ask = async (system, user, temperature) => {
  const trained = model.startsWith("rewriter");
  const response = await fetch(`${url}${trained ? "generate" : "chat"}`, { method: "POST", body: JSON.stringify({
    model, stream: false, options: { temperature, num_ctx: 2048, num_predict: 300, stop: ["<|im_end|>"] },
    ...(trained ? { raw: true, prompt: chatText(system, user) } : { think: false, messages: [{ role: "system", content: system }, { role: "user", content: user }] }) }) });
  const body = (await response.json()) as { response?: string; message?: { content: string }; error?: string };
  const text = body.response ?? body.message?.content;
  if (text === undefined) throw new Error(body.error);
  return text;
};

const answers: { id: string; sentence: string; details: string[]; text: string; left: string[]; refused: string[]; usable: boolean; calls: number }[] = [];
const started = Date.now();
const queue = [...items];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let item; (item = queue.shift()); ) {
    const { id, sentence, details } = item;
    const medical = details.reduce((rest, quote) => rest.split(quote).join(" "), sentence);
    const facts: Fact[] = [{ id: "m", sentence: 1, quote: medical, category: "symptom", essential: true, mustKeep: [] }];
    if (triesText) {
      answers.push({ id, sentence, details, ...(await rewriteSentence(ask, sentence, details, facts, Number(triesText))) });
      continue;
    }
    const text = stored ? stored[id]! : (await ask(REWRITE_PROMPT, rewriteInput(sentence, details), 0)).trim();
    answers.push({ id, sentence, details, text, ...reviewRewrite(sentence, details, text, facts), calls: 1 });
  }
}));
answers.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(out, JSON.stringify(answers, null, 1));
const share = (test: (a: (typeof answers)[number]) => boolean) => `${answers.filter(test).length}/${answers.length}`;
console.log(`${model} on ${set}: usable ${share((a) => a.usable)}, detail left ${share((a) => a.left.length > 0)}, refused by the checks ${share((a) => a.refused.length > 0)}, ${(answers.reduce((n, a) => n + a.calls, 0) / answers.length).toFixed(1)} calls each, ${((Date.now() - started) / 1000).toFixed(0)} s`);
