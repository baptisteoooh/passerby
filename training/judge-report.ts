// Asks Gemma for a second opinion on the rewrites that evaluate.ts calls usable: a model that may try
// several times also finds the holes of the code checks, so their score alone is too kind.
// Usage: npx tsx training/judge-report.ts <report.json>
import { readFileSync } from "node:fs";
import { isBarePerson, JUDGE, judgeInput } from "./judge";

const report = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { id: string; sentence: string; details: string[]; text: string; usable: boolean }[];
const queue = report.filter((a) => a.usable);
const wrong: typeof report = [];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let item; (item = queue.shift()); ) {
    if (isBarePerson(item.text)) continue;
    const response = await fetch(`${process.env.OLLAMA_URL ?? "http://127.0.0.1:11434"}/api/chat`, { method: "POST", body: JSON.stringify({
      model: "gemma4:12b", stream: false, think: false, options: { temperature: 0, num_ctx: 4096, num_predict: 10 },
      messages: [{ role: "system", content: JUDGE }, { role: "user", content: judgeInput(item.sentence, item.details, item.text) }] }) });
    const body = (await response.json()) as { message?: { content: string }; error?: string };
    if (!body.message) throw new Error(body.error ?? "no answer");
    if (!/^yes/i.test(body.message.content.trim())) wrong.push(item);
  }
}));
const usable = report.filter((a) => a.usable).length;
for (const { id, sentence, text } of wrong) console.log(`${id} refused by the judge\n  ${sentence}\n  ${text}`);
console.log(`code: ${usable}/${report.length}, code and judge: ${usable - wrong.length}/${report.length}`);
