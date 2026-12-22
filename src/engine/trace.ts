import { findAges } from "./ages";
import { commonConditions, findConditions, lookupCondition } from "./conditions";
import { matchOccupation } from "./occupations";
import { splitSentences } from "./sentences";
import { surveyClues, vermontTown } from "./survey";
import { matchResidents, type Residents, type Trait } from "./town";
import type { Clue } from "./types";

export type Trace = {
  steps: { trait: Trait; quote: string; left: number }[];
  /** Residents who fit everything that could be counted. */
  left: number;
  fits: Uint8Array;
  /** Clues the census cannot count. Each one makes the real group smaller than `left`. */
  uncounted: Clue[];
};

const NOT_THE_PATIENT = /\b(?:no|not|denies|denied|without|negative for|rule[ds]? out|excluded?|unlikely|versus|vs\.?|mother|father|brother|sister|son|daughter|aunt|uncle|grand\w+|cousin|husband|wife|family history|risks?|prevent\w*|avoid\w*|screen\w*|contraindicat\w*|if|ST|ST-segment|respiratory)\b[^.;]{0,60}$/i;
const ONLY_A_RISK = /^\W+(?:risks?|prevention|prophylaxis|screen\w*)\b/i;
const PAST_JOB = /\b(?:retired|former(?:ly)?|used to|ex-)\W+(?:\w+\W+){0,3}$/i;
const PASSING_THROUGH = /\b(?:transferred|referred|admitted|presented|seen|sent|flown|airlifted|evaluated|hospital\w*|clinic|visit\w*|travel\w*|trip|drove|driving)\W+(?:\w+\W+){0,4}$/i;
const PARENT_OF_TWINS = /\b(?:mother|father|parent|mom|dad) of (?:\w+ ){0,2}twins\b|\b(?:her|his|their) (?:[\w-]+ ){0,2}twins\b/i;

/** What a note says about the patient that a census can count, and what it cannot. `found` holds clues from the small model. */
export function traitsOf(note: string, found: Clue[] = []): { traits: { trait: Trait; quote: string }[]; uncounted: Clue[] } {
  const sentences = splitSentences(note);
  const clues = surveyClues(sentences);
  const textOf = (clue: Clue) => sentences.find((s) => s.id === clue.sentence)!.text;
  const before = (clue: Clue) => textOf(clue).slice(0, Math.max(0, textOf(clue).indexOf(clue.quote)));
  const traits: { trait: Trait; quote: string }[] = [];
  const counted = new Set<Clue>();

  const sex = clues.find((c) => c.kind === "sex");
  if (sex) {
    traits.push({ trait: { kind: "sex", value: sex.value === "male" ? "male" : "female" }, quote: sex.quote });
    counted.add(sex);
  }
  // Later ages are usually about the past ("Crohn disease since age 21"): only the first one is the patient today.
  const age = findAges(note).find((a) => !a.relative);
  if (age) traits.push({ trait: { kind: "age", range: age.range }, quote: age.quote });

  const homes = clues.filter((c) => c.kind === "place" && vermontTown(c.value) && !PASSING_THROUGH.test(before(c)));
  if (homes.length > 0) {
    // Several towns: living in one and working in another both fit.
    const names = [...new Set(homes.map((c) => vermontTown(c.value)!.name))];
    traits.push({ trait: { kind: "town", names }, quote: homes[0]!.quote });
    homes.forEach((c) => counted.add(c));
  }
  // The census only keeps recent jobs: a retired teacher is not listed as a teacher.
  const job = clues.find((c) => c.kind === "occupation" && matchOccupation(c.value) && !PAST_JOB.test(before(c)));
  if (job) {
    traits.push({ trait: { kind: "job", codes: matchOccupation(job.value)! }, quote: job.quote });
    counted.add(job);
  }
  const twins = PARENT_OF_TWINS.exec(note);
  if (twins) {
    traits.push({ trait: { kind: "twins" }, quote: twins[0] });
    clues.filter((c) => c.kind === "family" && twins[0].includes(c.quote)).forEach((c) => counted.add(c));
  }

  // The published rates of frequent diseases only cover adults.
  const isChild = age !== undefined && age.range.max <= 18;
  const seen = new Set<string>();
  for (const { id, text } of sentences) {
    for (const name of [...findConditions(text), ...commonConditions(text)]) {
      const info = lookupCondition(name);
      const at = text.toLowerCase().indexOf(name);
      if (seen.has(info.name) || NOT_THE_PATIENT.test(text.slice(0, at)) || ONLY_A_RISK.test(text.slice(at + name.length))) continue;
      const trait: Trait | null = info.type === "rated" ? { kind: "disease", name: info.name, per100k: info.per100k }
        : info.type === "common" && info.adultPercent && !isChild ? { kind: "common disease", name: info.name, adultPercent: info.adultPercent } : null;
      if (!trait) continue;
      seen.add(info.name);
      traits.push({ trait, quote: name });
      clues.filter((c) => c.kind === "condition" && c.sentence === id && c.value === name).forEach((c) => counted.add(c));
    }
  }
  // "a firefighter in Burlington for 12 years" says more than the job and the town that were counted.
  const same = (a: Clue, b: Clue) => a.sentence === b.sentence && (a.quote.includes(b.quote) || b.quote.includes(a.quote));
  const more = found.filter((c) => ![...counted].some((k) => k.sentence === c.sentence && k.quote.includes(c.quote)));
  const uncounted = [...more, ...clues.filter((c) => !more.some((m) => same(m, c)))].filter((c) => !counted.has(c) && c.kind !== "age" && c.kind !== "sex" && !(c.kind === "place" && c.value === "Vermont"));
  return { traits, uncounted };
}

/** Counts the fictional residents who fit a note, one detail after the other. */
export function trace(residents: Residents, note: string, found: Clue[] = []): Trace {
  const { traits, uncounted } = traitsOf(note, found);
  const { left, fits } = matchResidents(residents, traits.map((t) => t.trait));
  return { steps: traits.map((t, i) => ({ ...t, left: left[i]! })), left: left.at(-1) ?? residents.size, fits, uncounted };
}
