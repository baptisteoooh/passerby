import { findAges, type AgeRange } from "./ages";
import { checkEdit } from "./guard";
import type { Fact } from "./types";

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

/** The chat format of Qwen 3.5 with thinking turned off. */
export const chatText = (system: string, user: string) =>
  `<|im_start|>system\n${system}<|im_end|>\n<|im_start|>user\n${user}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n`;

const PLAIN = new Set(("year years old month months week weeks woman man female male girl boy patient person people works working worked lives living resident member "
  + "gentleman lady both each together where helping home house same "
  + "from with that this their they them after before during since last still about some where when while which there have been").split(" "));
const stems = (text: string) => [...new Set((text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter((word) => !PLAIN.has(word)).map((word) => word.slice(0, 5)))];

/** "Her parents own a business" still speaks of the parents, but no longer tells which ones. */
const KIN = new Set("mother father parents parent brother sister daughter wife husband spouse partner children child sibling uncle aunt cousin family couple".split(" ").map((word) => word.slice(0, 5)));

/** True when a personal detail is still told, word for word or with half of its telling words. */
export function stillTold(detail: string, text: string): boolean {
  if (text.toLowerCase().includes(detail.toLowerCase())) return true;
  const telling = stems(detail).filter((word) => !KIN.has(word));
  const present = new Set(stems(text));
  return telling.length > 0 && telling.filter((word) => present.has(word)).length / telling.length >= 0.5;
}

/** Share of the words outside the personal details that the rewrite still holds. */
export function wordsKept(sentence: string, details: string[], text: string): number {
  // "[name]" is already hidden: a sentence without it loses nothing.
  const rest = details.reduce((left, quote) => left.split(quote).join(" "), sentence).replace(/\[[a-z ]+\]/g, " ");
  const words = (rest.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((word) => !PLAIN.has(word));
  const lower = text.toLowerCase();
  return words.length === 0 ? 1 : words.filter((word) => lower.includes(word.slice(0, 5))).length / words.length;
}
const MIN_WORDS_KEPT = 0.75;

/** Everything the code holds against a rewrite: details still told, and damage to the rest. */
export function reviewRewrite(sentence: string, details: string[], text: string, facts: Fact[], sex: "female" | "male" | null = null): { left: string[]; refused: string[]; usable: boolean } {
  const left = details.filter((quote) => stillTold(quote, text));
  const refused = checkEdit(sentence, text, facts, details, sex);
  if (wordsKept(sentence, details, text) < MIN_WORDS_KEPT) refused.push("loses part of the sentence that is not personal");
  return { left, refused, usable: left.length === 0 && refused.length === 0 };
}

/** Runs the small model on one prompt. Temperature 0 always gives the same answer. */
export type Ask = (system: string, user: string, temperature: number) => Promise<string>;
export type Rewrite = {
  text: string;
  /** Details the text still tells. */
  left: string[];
  /** Reasons why the code refuses the text. */
  refused: string[];
  usable: boolean;
  /** How many times the model was called. */
  calls: number;
};

/**
 * The model proposes, plain code decides. A detail left behind is sent back once; a damaged sentence
 * is tried again with some variety. When nothing passes, the best attempt is returned with
 * `usable: false` and the person edits the sentence.
 */
export async function rewriteSentence(ask: Ask, sentence: string, details: string[], facts: Fact[], tries = 4, sex: "female" | "male" | null = null): Promise<Rewrite> {
  let calls = 0;
  let best: Rewrite | null = null;
  const attempt = async (from: string, wanted: string[], temperature: number): Promise<Rewrite> => {
    calls++;
    const text = (await ask(REWRITE_PROMPT, rewriteInput(from, wanted), temperature)).trim();
    const result = { text, ...reviewRewrite(sentence, details, text, facts, sex), calls };
    if (!best || Number(result.refused.length > 0) - Number(best.refused.length > 0) < 0
      || (result.refused.length > 0 === best.refused.length > 0 && result.left.length < best.left.length)) best = result;
    return result;
  };
  for (let i = 0; i < tries; i++) {
    const temperature = i === 0 ? 0 : 0.8;
    const first = await attempt(sentence, details, temperature);
    if (first.usable) return first;
    if (first.refused.length === 0) {
      const second = await attempt(first.text, first.left, temperature);
      if (second.usable) return second;
    }
  }
  return { ...best!, calls };
}
