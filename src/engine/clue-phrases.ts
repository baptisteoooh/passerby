import { findAges } from "./ages";

/** One token of the note, as the small model scored it: position, chance of being part of a clue, likeliest kind. */
export type TokenChance = [start: number, end: number, chance: number, kind: string];
export type CluePhrase = { start: number; end: number; quote: string; kind: string; chance: number };

/** A word belongs to a phrase from this chance on; the phrase counts if its best word reaches SURE. */
const MAYBE = 0.2;
const SURE = 0.5;
/** Words that say nothing alone. */
const EMPTY = /^(?:an?|the|and|or|of|in|on|at|to|for|with|by|from|his|her|their|has|had|have|is|was|were|who|that|which|as|about|also|then)$/i;
/** "in her sixties", "an elderly man": already vague, and ages are read by code. */
const VAGUE_AGE = /^(?:(?:an?|in|his|her|their|the|early|mid|late|adult|elderly|older|young|middle-aged|school-age|teenage|man|woman|patient|child|person|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)[\s-]*)+$/i;

/** Turns token chances into whole phrases of the note. Never cuts a word in two. */
export function cluePhrases(note: string, tokens: TokenChance[], maybe = MAYBE, sure = SURE): CluePhrase[] {
  const words = [...note.matchAll(/\S+/g)].map((m) => {
    const start = m.index, end = start + m[0].length;
    const inside = tokens.filter(([a, b]) => a < end && b > start && note.slice(Math.max(a, start), Math.min(b, end)).match(/[\p{L}\p{N}]/u));
    const chance = inside.length ? inside.reduce((sum, t) => sum + t[2], 0) / inside.length : 0;
    return { start, end, chance, kind: inside.sort((a, b) => b[2] - a[2])[0]?.[3] ?? "" };
  });
  const phrases: CluePhrase[] = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i]!.chance < maybe) continue;
    let j = i;
    // One weak word inside a phrase does not break it, a full stop does.
    while (j + 1 < words.length && !/[.?!;]$/.test(note.slice(words[j]!.start, words[j]!.end))
      && (words[j + 1]!.chance >= maybe || (words[j + 2]?.chance ?? 0) >= maybe)) j++;
    while (words[j]!.chance < maybe) j--;
    const part = words.slice(i, j + 1);
    const best = part.reduce((a, b) => (b.chance > a.chance ? b : a));
    const raw = note.slice(part[0]!.start, part.at(-1)!.end);
    const quote = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const start = part[0]!.start + raw.indexOf(quote);
    i = j;
    const telling = quote.split(/\s+/).filter((w) => !EMPTY.test(w));
    if (best.chance < sure || telling.length === 0 || VAGUE_AGE.test(quote) || findAges(quote).some((a) => a.quote === quote)) continue;
    phrases.push({ start, end: start + quote.length, quote, kind: best.kind, chance: best.chance });
  }
  return phrases;
}
