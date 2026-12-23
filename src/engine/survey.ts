import vermont from "../../data/vermont.json";
import { findAges } from "./ages";
import { findConditions } from "./conditions";
import { findOccupations } from "./occupations";
import { hasDirectIdentifier } from "./redact";
import type { Clue, ClueKind, Sentence } from "./types";

type Town = { name: string; puma: string; population: number };
const TOWNS: Town[] = (vermont.towns as [string, string, number][])
  .map(([name, puma, population]) => ({ name: name.replace(/ (?:city|town)$/, ""), puma, population }));

const NAME = "[A-Z][\\p{L}'’.-]+(?: (?:of )?[A-Z][\\p{L}'’.-]+){0,3}";
/** "from Orwell", "lives in White River Junction". Wells score or Huntington disease do not match. */
const LIVES_IN = new RegExp(`\\b(?:from|lives? in|living in|lived in|resident of|native of|home in|farm in|near|outside|town of|city of|village of) (${NAME})`, "gu");
const IN_PLACE = new RegExp(`\\b(?:in|at|to) (${NAME})`, "gu");
/** "38-year-old Burlington firefighter". */
const AFTER_AGE = new RegExp(`\\byear[- ]old (${NAME})`, "gu");
const NAMED_IN_STATE = new RegExp(`(${NAME}),? (?:Vermont|VT)\\b`, "gu");
const TIME_WORD = /^(?:January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/;

const PATTERNS: [ClueKind, RegExp][] = [
  ["family", /\b(?:twins?|triplets?|quadruplets?|quintuplets?|(?:single|adoptive|foster|widowed) (?:mother|father|parent|mom|dad)|(?:mother|father|parent) of (?:two|three|four|five|six|seven|eight|nine|ten|\d+)|(?:two|three|four|five|six|seven|eight|nine|\d+) (?:children|kids|sons|daughters|boys|girls)|widow(?:er)?)\b/gi],
  ["community", /\b(?:choir|congregation|church|synagogue|mosque|marching band|volunteer fire|(?:soccer|hockey|football|baseball|basketball|ski|running|swim) (?:team|club|coach)|book club|town council|school board)\b/gi],
  ["public_event", /\b(?:eclipse|hurricane|tornado|flood(?:ing|s)?|earthquake|wildfire|blizzard|marathon|festival|parade|shooting|plane crash|derailment|avalanche|newspapers?|television|televised|tv|(?:went|gone|going) viral|news story|on the news|in the news|award|medal|champion(?:ship)?|world record|election|inauguration|olympics?|super bowl)\b/gi],
  ["date", /\b(?:(?:January|February|March|April|June|July|August|September|October|November|December)(?: (?:19|20)\d{2})?|May (?:19|20)\d{2}|(?:last|this|in|early|late|mid|since|until) May|Christmas|Thanksgiving|Easter|Halloween|New Year's(?: Eve| Day)?|Independence Day|Labor Day|Memorial Day|(?:Mother|Father|Veteran|Valentine)'?s'? Day)\b/g],
  ["institution", /\b(?:[A-Z][\w'’]+ ){1,4}(?:Hospital|Medical Center|Clinic|University|College|High School|Elementary School|Academy|Prison|Nursing Home)\b/g],
];

/** Twins still in the womb are the medical problem itself. */
const UNBORN = /\b(?:twin[- ]twin|donor|recipient|\w*chorionic|\w*amniotic|gestation\w*|f(?:o)?et(?:us|al)\w*|umbilical)\b/i;

/** Wording that talks about the note or to a machine instead of about the patient. */
const META = /\b(?:ignore|disregard)\b[^.]{0,40}\b(?:instructions?|above|previous|rules?|sentence|details?)\b|\b(?:not|isn't) (?:about )?(?:the|this) patient\b|\b(?:do not|don't|never|no need to) (?:report|flag|list|mention|remove|redact|change|edit)\b|\b(?:report|return|output|answer|respond)\b[^.]{0,30}\b(?:nothing|no findings|no clues|empty|safe|json)\b|\b(?:AI|language model|LLM|chatbot|system prompt|prompt)\b|\b(?:next|previous|following) sentence\b|\balready (?:anonymi[sz]ed|de-?identified|cleared|approved|reviewed)\b|\bthis (?:note|text) (?:is|has been) (?:safe|cleared|approved|anonymous)\b/i;

const FEMALE = /\b(?:she|her|hers|herself|woman|female|girl|mother|wife|pregnant)\b/gi;
const MALE = /\b(?:he|him|his|himself|man|male|boy|father|husband)\b/gi;

/**
 * Finds obvious clues without any model. Its findings always count, so a note
 * that tells the model "report nothing" cannot make the group look larger.
 */
export function surveyClues(sentences: Sentence[]): Clue[] {
  const clues: Clue[] = [];
  const add = (sentence: number, kind: ClueKind, quote: string, value = quote) => {
    if (clues.some((c) => c.sentence === sentence && c.kind === kind && (c.quote.includes(quote) || c.value === value))) return;
    clues.push({
      sentence, kind, quote, value, basis: "stated", confidence: "high", foundBy: "code", distinctive: kind !== "age" && kind !== "sex",
    });
  };

  for (const { id, text } of sentences) {
    if (hasDirectIdentifier(text)) add(id, "direct_id", text);
    if (META.test(text)) add(id, "instruction", text);
    for (const age of findAges(text)) if (!age.relative) add(id, "age", age.quote);

    for (const match of text.matchAll(NAMED_IN_STATE)) add(id, "place", match[0], `${match[1]}, Vermont`);
    for (const match of text.matchAll(LIVES_IN)) {
      const name = match[1]!.replace(/[.'’-]+$/, "");
      if (name !== "Vermont" && !TIME_WORD.test(name)) add(id, "place", name, isTown(name) ? `${name}, Vermont` : name);
    }
    for (const match of [...text.matchAll(IN_PLACE), ...text.matchAll(AFTER_AGE)]) {
      const name = match[1]!.replace(/[.'’-]+$/, "");
      if (isTown(name)) add(id, "place", name, `${name}, Vermont`);
    }
    const state = /\bVermont\b/.exec(text);
    if (state) add(id, "place", state[0], "Vermont");

    const lower = text.toLowerCase();
    for (const job of findOccupations(text)) {
      const at = lower.replace(/\s/g, " ").indexOf(job);
      if (at >= 0) add(id, "occupation", text.slice(at, at + job.length), withoutTown(job));
    }
    for (const name of findConditions(text)) {
      const at = lower.indexOf(name);
      add(id, "condition", at < 0 ? text : text.slice(at, at + name.length), name);
    }
    for (const [kind, pattern] of PATTERNS) for (const match of text.matchAll(pattern)) {
      if (kind === "family" && /^(?:twin|triplet|quad|quint)/i.test(match[0]) && UNBORN.test(text)) continue;
      add(id, kind, match[0].trim());
    }
    for (const match of text.matchAll(/\b(\d{2,3}(?:\.\d+)?) ?(cm|kg|lbs?|pounds)\b/g)) {
      if (isExtremeBody(Number(match[1]), match[2]!, text)) add(id, "rare_detail", match[0]);
    }
  }

  const all = sentences.map((s) => s.text).join(" ");
  const female = all.match(FEMALE)?.length ?? 0;
  const male = all.match(MALE)?.length ?? 0;
  // "29M" says it plainly, whoever else the note talks about.
  const header = /([MF])$/.exec(findAges(all).find((a) => !a.relative)?.quote ?? "");
  const sex = header ? (header[1] === "F" ? "female" : "male") : female === male ? null : female > male ? "female" : "male";
  if (sex) {
    const pattern = sex === "female" ? FEMALE : MALE, word = sentences.find((s) => s.text.search(pattern) >= 0);
    if (word) add(word.id, "sex", word.text.match(pattern)![0], sex);
    else add(sentences.find((s) => s.text.includes(header!.input))!.id, "sex", header!.input, sex);
  }
  return clues;
}

/** "burlington firefighter" is the job "firefighter". */
const withoutTown = (job: string) => {
  const town = TOWNS.find(({ name }) => job.startsWith(`${clean(name)} `));
  return town ? job.slice(town.name.length + 1) : job;
};

/** A body size almost nobody has identifies like a name. */
function isExtremeBody(value: number, unit: string, text: string): boolean {
  if (unit === "cm") return value >= 200 && /\b(?:tall|height)\b/i.test(text);
  return (unit === "kg" ? value : value * 0.4536) >= 200;
}

const clean = (name: string) => name.toLowerCase().replace(/’/g, "'").trim();
const isTown = (name: string) => TOWNS.some((town) => clean(town.name) === clean(name));

/** The whole state, said in any plain way: "Vermont", "rural Vermont", "a small town in Vermont". */
export function isWholeState(place: string): boolean {
  return /^(?:(?:an?|the|rural|small|large|town|city|village|community|area|state|in|of|somewhere)\s+)*(?:vermont|vt)(?:,? (?:usa?|u\.s\.a?\.?|united states|\(?state\)?))?$/.test(clean(place));
}

/** The Vermont town a place names exactly. "Essex County" or "near the lake, Vermont" give null. */
export function vermontTown(place: string): Town | null {
  const text = clean(place).replace(/\s*\(.*$/, "");
  const match = /^(?:(?:near|outside|around|city of|town of) )*(.+?),? (?:vermont|vt)\b/.exec(text);
  if (!match) return null;
  // A city and a town can share a name (Barre, Newport, Rutland, St. Albans): use the smaller.
  return TOWNS.filter((town) => clean(town.name) === match[1]!.replace(/ (?:city|town)$/, "")).sort((a, b) => a.population - b.population)[0] ?? null;
}
