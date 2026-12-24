import { findAges, type AgeRange } from "./ages";
import type { CluePhrase } from "./clue-phrases";
import { redact, type Removal } from "./redact";
import { broadAge, rewriteSentence, type Ask } from "./rewrite";
import { joinSentences, splitSentences } from "./sentences";
import { surveyClues } from "./survey";
import type { Residents } from "./town";
import { trace, type Trace } from "./trace";
import type { Clue, ClueKind, Sentence } from "./types";

/** The two small models, both optional: without them the rules still work and the person edits by hand. */
export type Tools = {
  residents: Residents;
  findPhrases?: (note: string) => Promise<CluePhrase[]>;
  ask?: Ask;
};

export type Reading = { note: string; sentences: Sentence[]; removals: Removal[]; clues: Clue[]; trace: Trace };

/** A proposed change. The person accepts it, writes another text, or keeps the original. */
export type Edit = {
  sentence: number;
  original: string;
  details: string[];
  /** Proposed text. Empty when the whole sentence should go. */
  text: string;
  /** "ready": every check passed. "by hand": the person has to write it. */
  status: "ready" | "by hand";
  reasons: string[];
};

const KIND: Record<string, ClueKind> = {
  job: "occupation", place: "place", family: "family", hobby: "community", event: "public_event", school: "institution", origin: "origin", look: "rare_detail",
};
/** Clues that tell who the person is. A disease stays in the note: colleagues need it. */
const LIFE: ClueKind[] = ["age", "place", "occupation", "family", "origin", "community", "institution", "public_event", "date", "rare_detail"];

/** The sentences the model wrote and the person accepted, with the note they come from. */
export type Rewritten = { from: string; texts: Set<string> };

/** Hides names and dates, finds the clues and counts who still fits. */
export async function readNote(raw: string, tools: Tools, rewritten?: Rewritten): Promise<Reading> {
  const { text: note, removals } = redact(raw);
  const sentences = splitSentences(note);
  const found = tools.findPhrases ? toClues(note, sentences, await tools.findPhrases(note))
    // "lives in a town" was written to be vague: only the words of the first note can still be a clue there.
    .filter((c) => !rewritten?.texts.has(sentences.find((s) => s.id === c.sentence)!.text) || rewritten.from.includes(c.quote)) : [];
  const result = trace(tools.residents, note, found);
  return { note, sentences, removals, clues: [...surveyClues(sentences), ...found], trace: result };
}

/** Phrases of the model, placed in their sentence. One that runs over two sentences is cut in two. */
function toClues(note: string, sentences: Sentence[], phrases: CluePhrase[]): Clue[] {
  const clues: Clue[] = [];
  let start = 0;
  for (const { id, text, gap } of sentences) {
    for (const phrase of phrases) {
      const a = Math.max(phrase.start, start), b = Math.min(phrase.end, start + text.length);
      const quote = note.slice(a, b).trim();
      // "[name]" is already hidden: it is not a clue any more.
      if (b - a < 3 || !quote || /^\[?(?:name|number|date|phone|email|link|address|account|record number|date of birth)\]?$/.test(quote)) continue;
      clues.push({ sentence: id, quote, kind: KIND[phrase.kind] ?? "rare_detail", value: quote, basis: "stated",
        confidence: phrase.chance > 0.9 ? "high" : "medium", distinctive: true, foundBy: "model" });
    }
    start += text.length + gap.length;
  }
  return clues;
}

/** A detail in medical words: the model may have taken a finding for a clue, so a person decides. */
const MEDICAL = /\b(?:\w{3,}(?:itis|osis|emia|aemia|pathy|ectomy|plasty|plegia|paresis|algia|uria|pnea|scopy|trophy|genic)|passed out|faint(?:ed|ing|s)?|blacked out|collaps\w+|unconscious|dizz\w+|vomit\w*|bleed\w*|bled|injur\w+|fractur\w+|burn(?:s|ed|ing)?|numb\w*|weakness|breathless\w*|rash|pain\w*|tremor|fever|cough|seizures?|swelling|lesions?|cartilage|surge(?:on|ry)|biopsy|tumou?r|contact sports|transplant)\b/i;

/** What a census cannot count, in the words of the note. A sentence written for a machine says nothing about the patient. */
export function uncountedClues(reading: Reading): string[] {
  const traps = new Set(reading.clues.filter((c) => c.kind === "instruction").map((c) => c.sentence));
  return reading.trace.uncounted.filter((c) => c.kind !== "condition" && c.kind !== "instruction" && !traps.has(c.sentence)).map((c) => c.quote);
}

/** The details to take out of one sentence, longest wording first, without repeats. */
export function detailsOf({ id, text }: Sentence, reading: Reading): string[] {
  const today = findAges(reading.note).find((a) => !a.relative);
  const spans: [number, number][] = [];
  for (const clue of reading.clues) {
    if (clue.sentence !== id || !LIFE.includes(clue.kind) || clue.value === "Vermont") continue;
    // Only the age of today is a clue. "Pain since age 21" is medical, and "in her forties" is already vague.
    if (clue.kind === "age" && (!today || clue.quote !== today.quote || broadAge(today.range) === null || isVague(today.range))) continue;
    const at = text.indexOf(clue.quote);
    if (at >= 0) spans.push([at, at + clue.quote.length]);
  }
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = merged.at(-1);
    if (last && a < last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged.map(([a, b]) => text.slice(a, b));
}

const isVague = ({ min, max }: AgeRange) => min >= 18 && max - min > 2;

/** Proposes one change per sentence that tells who the patient is. `onEdit` is called as soon as each one is ready. */
export async function proposeEdits(reading: Reading, tools: Tools, onEdit?: (edit: Edit) => void): Promise<Edit[]> {
  const edits: Edit[] = [];
  const add = (edit: Edit) => { edits.push(edit); onEdit?.(edit); };
  const sexTrait = reading.trace.steps.find((s) => s.trait.kind === "sex")?.trait;
  const sex = sexTrait?.kind === "sex" ? sexTrait.value : null;
  for (const sentence of reading.sentences) {
    const { id, text: original } = sentence;
    const base = { sentence: id, original };
    if (reading.clues.some((c) => c.sentence === id && c.kind === "instruction")) {
      // A trap can share its sentence with a result: then a person decides what goes.
      const medical = /\d/.test(original);
      add({ ...base, details: [original], text: medical ? original : "", status: medical ? "by hand" : "ready", reasons: ["speaks to a machine, not about the patient"] });
      continue;
    }
    const details = detailsOf(sentence, reading);
    if (details.length === 0) continue;
    if (!tools.ask) { add({ ...base, details, text: original, status: "by hand", reasons: [] }); continue; }
    add(await rewrite(sentence, details, tools.ask, sex));
  }
  if (!tools.ask || !tools.findPhrases) return edits;

  // Read once more: a clue often shows better when the louder ones are gone.
  const ready = edits.filter((e) => e.status === "ready" && e.text);
  const again = await readNote(applyEdits(reading, new Map(ready.map((e) => [e.sentence, e.text]))), tools);
  for (const edit of ready) {
    const place = again.sentences.find((s) => s.text === edit.text);
    const missed = place ? detailsOf(place, again).filter((quote) => edit.original.includes(quote) && !edit.details.some((d) => d.includes(quote))) : [];
    if (missed.length === 0) continue;
    const better = await rewrite(reading.sentences.find((s) => s.id === edit.sentence)!, [...edit.details, ...missed], tools.ask, sex);
    edits[edits.indexOf(edit)] = better;
    onEdit?.(better);
  }
  return edits;
}

async function rewrite({ id, text: original }: Sentence, details: string[], ask: Ask, sex: "female" | "male" | null): Promise<Edit> {
  const rest = details.reduce((left, quote) => left.split(quote).join(" "), original);
  const facts = [{ id: "rest", sentence: id, quote: rest, category: "medical", essential: true, mustKeep: [] }];
  const answer = await rewriteSentence(ask, original, details, facts, 4, sex);
  const medical = details.filter((quote) => MEDICAL.test(quote)).map((quote) => `"${quote}" may be medical: check before removing it`);
  return { sentence: id, original, details, text: answer.text, status: answer.usable && medical.length === 0 ? "ready" : "by hand",
    reasons: [...answer.left.map((quote) => `still tells "${quote}"`), ...answer.refused, ...medical] };
}

/** The note with the texts the person accepted, by sentence number. An empty text removes the sentence. */
export function applyEdits(reading: Reading, accepted: Map<number, string>): string {
  return joinSentences(reading.sentences.map((s) => {
    const text = accepted.get(s.id);
    return text === undefined ? s : { ...s, text, gap: text === "" ? "" : s.gap };
  })).trim();
}
