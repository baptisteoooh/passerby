import { findAges, type AgeRange } from "./ages";

/** What the small rewriting model is asked, in training and in the browser. Both must stay word for word the same. */
export const REWRITE_PROMPT = `Rewrite one sentence of a medical note so the patient cannot be recognized. Replace each listed detail with a broader, true wording, or drop it. If an Age line is given, write that age instead of the exact one ("forties" gives "a woman in her forties", "6 to 11 years old" gives "a boy 6 to 11 years old", "teenager" gives "a teenager"). If there is none, write no age. Copy all medical content exactly: symptoms, numbers, doses, drugs, sides, negations, and who has the disease. Add nothing. Answer with the rewritten sentence only.`;

const DECADES = ["twenties", "thirties", "forties", "fifties", "sixties", "seventies", "eighties", "nineties"];

/** A broader way to say an age, worked out by code so that no model has to. It never crosses an age limit that changes care. */
export function broadAge({ min, max }: AgeRange): string | null {
  const day = 1 / 365;
  const steps: [from: number, to: number, words: string][] = [
    [0, 28 * day, "newborn"], [28 * day, 56 * day, "4 to 7 weeks old"], [2 / 12, 1, "2 to 11 months old"], [1, 2, "12 to 23 months old"],
    [2, 6, "2 to 5 years old"], [6, 12, "6 to 11 years old"], [12, 18, "teenager"], [18, 20, "18 to 19 years old"],
    ...DECADES.map((words, i): [number, number, string] => [20 + i * 10, 30 + i * 10, words]),
  ];
  return steps.find(([from, to]) => min >= from - 1e-6 && max <= to + 1e-6)?.[2] ?? null;
}

export function rewriteInput(sentence: string, details: string[]): string {
  const own = findAges(sentence).find((age) => !age.relative);
  const age = own ? broadAge(own.range) : null;
  return `Sentence: ${sentence}\nDetails: ${details.join("; ")}${age ? `\nAge: ${age}` : ""}`;
}

const PLAIN = new Set(("year years old month months week weeks woman man female male girl boy patient person people works working worked lives living resident member "
  + "from with that this their they them after before during since last still about some where when while which there have been").split(" "));
const stems = (text: string) => [...new Set((text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter((word) => !PLAIN.has(word)).map((word) => word.slice(0, 5)))];

/** True when a personal detail is still told, word for word or with half of its telling words. */
export function stillTold(detail: string, text: string): boolean {
  if (text.toLowerCase().includes(detail.toLowerCase())) return true;
  const telling = stems(detail);
  const present = new Set(stems(text));
  return telling.length > 0 && telling.filter((word) => present.has(word)).length / telling.length >= 0.5;
}
