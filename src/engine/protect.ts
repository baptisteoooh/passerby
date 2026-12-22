import { findAges } from "./ages";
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

/** Hides names and dates, finds the clues and counts who still fits. */
export async function readNote(raw: string, tools: Tools): Promise<Reading> {
  const { text: note, removals } = redact(raw);
  const sentences = splitSentences(note);
  const found = tools.findPhrases ? toClues(note, sentences, await tools.findPhrases(note)) : [];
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
      if (b - a < 3 || !quote) continue;
      clues.push({ sentence: id, quote, kind: KIND[phrase.kind] ?? "rare_detail", value: quote, basis: "stated",
        confidence: phrase.chance > 0.9 ? "high" : "medium", distinctive: true, foundBy: "model" });
    }
    start += text.length + gap.length;
  }
  return clues;
}

/** The details to take out of one sentence, longest wording first, without repeats. */
export function detailsOf({ id, text }: Sentence, reading: Reading): string[] {
  const today = findAges(reading.note).find((a) => !a.relative);
  const spans: [number, number][] = [];
  for (const clue of reading.clues) {
    if (clue.sentence !== id || !LIFE.includes(clue.kind) || clue.value === "Vermont") continue;
    // Only the age of today is a clue. "Pain since age 21" is medical, and "in her forties" is already vague.
    if (clue.kind === "age" && (!today || clue.quote !== today.quote || broadAge(today.range) === null)) continue;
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
    const rest = details.reduce((left, quote) => left.split(quote).join(" "), original);
    const facts = [{ id: "rest", sentence: id, quote: rest, category: "medical", essential: true, mustKeep: [] }];
    const answer = await rewriteSentence(tools.ask, original, details, facts, 4, sex);
    add({ ...base, details, text: answer.text, status: answer.usable ? "ready" : "by hand",
      reasons: [...answer.left.map((quote) => `still tells "${quote}"`), ...answer.refused] });
  }
  return edits;
}

/** The note with the texts the person accepted, by sentence number. An empty text removes the sentence. */
export function applyEdits(reading: Reading, accepted: Map<number, string>): string {
  return joinSentences(reading.sentences.map((s) => {
    const text = accepted.get(s.id);
    return text === undefined ? s : { ...s, text, gap: text === "" ? "" : s.gap };
  })).trim();
}
