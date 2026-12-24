// Scores this tool, Microsoft Presidio and three cloud models on the same 40 `final` notes.
// Usage: npx tsx training/cloud/score.ts
// Only the rewritten note counts. Claude Haiku also listed what it had changed, quoting the original words:
// that list is kept apart, in `comment`.
import { readFileSync } from "node:fs";
import { stillTold } from "../../src/engine/rewrite";
import { buildResidents } from "../../src/engine/town";
import { trace } from "../../src/engine/trace";

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const cases = read("../eval/clues-final.json") as { id: string; note: string; clues: { quote: string }[] }[];
const answers = read("answers.json") as Record<string, Record<string, { note: string }>>;
const passerby = read("passerby.json") as Record<string, string>;
const presidio = read("presidio.json") as Record<string, string>;
const residents = buildResidents();
const values = (text: string) => [...new Set(text.match(/\d+(?:[.,]\d+)*(?:\s?(?:mg|mcg|g|mL|mmol|%|IU|U|kg|mm|cm|L|ng|bpm|msec|ms|s)\b)/g) ?? [])];
const middle = (list: number[]) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

const texts: Record<string, (id: string, note: string) => string> = { original: (_, note) => note, presidio: (id) => presidio[id]!, passerby: (id) => passerby[id]! };
for (const model of Object.keys(answers)) texts[model] = (id) => answers[model]![id]!.note;

for (const [name, textOf] of Object.entries(texts)) {
  const told: string[] = [], fits: number[] = [];
  let clues = 0, lost = 0, all = 0;
  for (const { id, note, clues: labels } of cases) {
    const text = textOf(id, note);
    clues += labels.length;
    told.push(...labels.filter((c) => stillTold(c.quote, text)).map((c) => `${id}: ${c.quote}`));
    all += values(note).length;
    lost += values(note).filter((v) => !text.includes(v)).length;
    fits.push(trace(residents, text).left);
  }
  console.log(`${name}: ${told.length} of ${clues} clues left, median ${middle(fits)} residents, ${fits.filter((n) => n < 100).length} notes under 100, ${lost} of ${all} values lost`);
  if (name !== "original") for (const line of told) console.log(`   ${line}`);
}
