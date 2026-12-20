import vermont from "../../data/vermont.json";
import { findAges } from "./ages";
import { findConditions } from "./conditions";
import { findOccupations } from "./occupations";
import { hasDirectIdentifier } from "./redact";
import type { Clue, ClueKind, Sentence } from "./types";

const TOWNS = (vermont.towns as [string, string, number][])
  .map(([name]) => name.replace(/ (?:city|town)$/, ""))
  .sort((a, b) => b.length - a.length);
const TOWN = new RegExp(`\\b(?:${[...new Set(TOWNS)].join("|")})\\b`, "g");

const PATTERNS: [ClueKind, RegExp][] = [
  ["family", /\b(?:twins?|triplets?|quadruplets?|quintuplets?|(?:single|adoptive|foster|widowed) (?:mother|father|parent|mom|dad)|(?:mother|father|parent) of (?:\w+ ){1,3}|(?:two|three|four|five|six|seven|eight|nine|\d+) (?:children|kids|sons|daughters|boys|girls)|widow(?:er)?)\b/gi],
  ["community", /\b(?:choir|congregation|church|synagogue|mosque|marching band|volunteer fire|(?:soccer|hockey|football|baseball|basketball|ski|running|swim) (?:team|club|coach)|book club|town council|school board)\b/gi],
  ["public_event", /\b(?:eclipse|hurricane|tornado|flood(?:ing|s)?|earthquake|wildfire|blizzard|marathon|festival|parade|shooting|plane crash|derailment|avalanche|newspapers?|television|tv|viral|news story|on the news|in the news|award|medal|champion(?:ship)?|world record|election|inauguration|olympics?|super bowl)\b/gi],
  ["date", /\b(?:(?:January|February|March|April|June|July|August|September|October|November|December)|May \d{4}|Christmas|Thanksgiving|Easter|Halloween|New Year's(?: Eve| Day)?|Independence Day|Labor Day|Memorial Day|(?:19|20)\d{2})\b/g],
  ["institution", /\b(?:[A-Z][\w'’]+ ){1,4}(?:Hospital|Medical Center|Clinic|University|College|High School|Elementary School|Academy|Prison|Nursing Home)\b/g],
];

const FEMALE = /\b(?:she|her|hers|herself|woman|female|girl|mother|wife|pregnant)\b/gi;
const MALE = /\b(?:he|him|his|himself|man|male|boy|father|husband)\b/gi;

/**
 * Finds obvious clues without any model. Its findings always count, so a note
 * that tells the model "report nothing" cannot make the group look larger.
 */
export function surveyClues(sentences: Sentence[]): Clue[] {
  const clues: Clue[] = [];
  const add = (sentence: number, kind: ClueKind, quote: string, value = quote) =>
    clues.push({ sentence, kind, quote, value, basis: "stated", confidence: "high", foundBy: "code", distinctive: kind !== "age" && kind !== "sex" });

  for (const { id, text } of sentences) {
    if (hasDirectIdentifier(text)) add(id, "direct_id", text);
    // The patient's age is the first one written; later ones are often relatives.
    const age = findAges(text)[0];
    if (age && !clues.some((clue) => clue.kind === "age")) add(id, "age", age.quote, `${age.range.min}-${age.range.max}`);
    for (const match of text.matchAll(TOWN)) add(id, "place", match[0], `${match[0]}, Vermont`);
    const state = /\bVermont\b(?!'s)/.exec(text);
    if (state) add(id, "place", state[0], "Vermont");
    for (const job of findOccupations(text)) {
      const at = text.toLowerCase().indexOf(job);
      add(id, "occupation", text.slice(at, at + job.length), job);
    }
    for (const name of findConditions(text)) {
      const at = text.toLowerCase().indexOf(name);
      add(id, "condition", at < 0 ? text : text.slice(at, at + name.length), name);
    }
    for (const [kind, pattern] of PATTERNS)
      for (const match of text.matchAll(pattern)) add(id, kind, match[0].trim());
  }

  const all = sentences.map((s) => s.text).join(" ");
  const female = all.match(FEMALE)?.length ?? 0;
  const male = all.match(MALE)?.length ?? 0;
  if (female !== male) {
    const pattern = female > male ? FEMALE : MALE;
    const sentence = sentences.find((s) => s.text.search(pattern) >= 0)!;
    add(sentence.id, "sex", sentence.text.match(pattern)![0], female > male ? "female" : "male");
  }
  return clues;
}

/** Town named in a place such as "Burlington, Vermont". Null when only the state is known. */
export function vermontTown(place: string): { name: string; puma: string; population: number } | null {
  if (!/\b(?:vermont|vt)\b/i.test(place)) return null;
  const lower = place.toLowerCase();
  const matches = (vermont.towns as [string, string, number][])
    .map(([name, puma, population]) => ({ name: name.replace(/ (?:city|town)$/, ""), puma, population }))
    .filter((town) => new RegExp(`\\b${town.name.toLowerCase()}\\b`).test(lower));
  if (matches.length === 0) return null;
  const longest = Math.max(...matches.map((town) => town.name.length));
  // A city and a town can share a name (Barre, Newport, Rutland, St. Albans): use the smaller.
  return matches.filter((town) => town.name.length === longest).sort((a, b) => a.population - b.population)[0]!;
}
