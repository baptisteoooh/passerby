// Scores a clue finder on hand-labelled notes. Rules fixed before any training:
// a clue is found when at least half of its letters are covered; a false alarm is a predicted phrase that touches
// neither a clue nor a phrase labelled optional. Ages, sex and diseases are found by code and are not scored here.
// Usage: npx tsx training/evaluate-clues.ts <dev|final> <rules | file:predictions.json | both:predictions.json> [show] [maybe] [sure]
//   predictions.json, written by train-clues.py: { "<note id>": [[start, end, chance, kind], ...] }, one line per token
import { readFileSync } from "node:fs";
import { cluePhrases, type TokenChance } from "../src/engine/clue-phrases";
import { splitSentences } from "../src/engine/sentences";
import { surveyClues } from "../src/engine/survey";

const [set, source, show, maybe, sure] = process.argv.slice(2);
if (!set || !source) throw new Error("usage: evaluate-clues <dev|final> <rules|file:x|both:x> [show]");
type Note = { id: string; note: string; clues: { kind: string; quote: string }[]; optional: string[] };
const notes = JSON.parse(readFileSync(`training/eval/clues-${set}.json`, "utf8")) as Note[];
const SCORED = ["occupation", "place", "family", "community", "origin", "institution", "public_event", "date", "rare_detail"];

const predicted: Record<string, [number, number][]> = {};
if (source !== "rules") {
  const chances = JSON.parse(readFileSync(source.slice(5), "utf8")) as Record<string, TokenChance[]>;
  for (const { id, note } of notes) predicted[id] = cluePhrases(note, chances[id]!, maybe ? Number(maybe) : undefined, sure ? Number(sure) : undefined).map(({ start, end }) => [start, end]);
}
if (!source.startsWith("file:")) for (const { id, note } of notes) {
  let from = 0;
  const starts = new Map<number, number>();
  const sentences = splitSentences(note);
  for (const s of sentences) { const at = note.indexOf(s.text, from); starts.set(s.id, at); from = at + s.text.length; }
  const ruled = surveyClues(sentences).filter((c) => SCORED.includes(c.kind)).map((c) => {
    const at = note.indexOf(c.quote, starts.get(c.sentence)!);
    return [at, at + c.quote.length] as [number, number];
  });
  predicted[id] = [...(predicted[id] ?? []), ...ruled.filter(([a, b]) => !(predicted[id] ?? []).some(([s, e]) => a < e && b > s))];
}

const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "").length;
let found = 0, total = 0, alarms = 0, clean = 0, empty = 0, whole = 0;
const kinds: Record<string, [number, number]> = {};
for (const { id, note, clues, optional } of notes) {
  const spans = predicted[id] ?? [];
  const at = (quote: string): [number, number] => { const a = note.indexOf(quote); return [a, a + quote.length]; };
  let missed = 0;
  for (const { kind, quote } of clues) {
    const [a, b] = at(quote);
    let covered = "";
    for (let i = a; i < b; i++) if (spans.some(([s, e]) => i >= s && i < e)) covered += note[i];
    const ok = letters(covered) >= letters(quote) / 2;
    kinds[kind] ??= [0, 0]; kinds[kind][1]++; total++;
    if (ok) { found++; kinds[kind][0]++; } else { missed++; if (show === "show") console.log(id, "MISSED", kind, "|", quote); }
  }
  const known = [...clues.map((c) => at(c.quote)), ...optional.map(at)];
  const wrong = spans.filter(([s, e]) => !known.some(([a, b]) => s < b && e > a));
  if (show === "show") for (const [s, e] of wrong) console.log(id, "FALSE ALARM |", note.slice(s, e));
  alarms += wrong.length;
  if (missed === 0) whole++;
  if (clues.length === 0) { empty++; if (wrong.length === 0) clean++; }
}
console.log(`${source} on ${set}: found ${found}/${total} (${Math.round((100 * found) / total)} %), false alarms ${alarms} in ${notes.length} notes, no clue missed in ${whole}/${notes.length} notes, quiet on ${clean}/${empty} notes without clues`);
console.log(Object.entries(kinds).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(", "));
