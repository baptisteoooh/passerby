import type { Sentence } from "./types";

/** "J. Smith" goes on, "a fever of 39.4 C." ends. */
const ABBREVIATION = /(?:\b(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Jr|Sr|vs|approx|No|Fig|e\.g|i\.e)|(?<!\d ?°? ?)\b[A-Z])\.$/;

export function splitSentences(text: string): Sentence[] {
  const sentences: Sentence[] = [];
  let start = 0;
  const push = (end: number, next: number) => {
    sentences.push({ id: sentences.length + 1, text: text.slice(start, end), gap: text.slice(end, next) });
    start = next;
  };
  for (const match of text.matchAll(/[.!?]["')\]]*(\s+)|(\s*\n\s*)/g)) {
    const next = match.index + match[0].length;
    const end = next - (match[1] ?? match[2] ?? "").length;
    if (end <= start) continue;
    const before = text.slice(start, end);
    const isLineBreak = match[0].includes("\n");
    if (!isLineBreak && (ABBREVIATION.test(before) || !/^(?:["'([]*[A-Z0-9]|\[[a-z ]+\])/.test(text.slice(next)))) continue;
    push(end, next);
  }
  if (start < text.length) push(text.length, text.length);
  return sentences;
}

/** Rebuilds the note. A sentence edited to nothing disappears with its gap. */
export function joinSentences(sentences: Sentence[]): string {
  return sentences.filter((s) => s.text !== "").map((s) => s.text + s.gap).join("").trim();
}
