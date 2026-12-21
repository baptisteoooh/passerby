import { parseAge } from "./ages";
import { lookupCondition } from "./conditions";
import { matchOccupation } from "./occupations";
import { estimate, type Description, type Estimate } from "./population";
import { isWholeState, vermontTown } from "./survey";
import type { AuthorArea, Clue, ClueKind } from "./types";

/** Minimum number of OTHER people who must plausibly fit. A cautious convention, not a legal standard. */
export const MIN_OTHERS = 11;
/** Below this rate, a second disease makes the patient far rarer than the first one alone. */
const RARE_PER_100K = 50;

export type Leak = {
  type: "direct_identifier" | "instruction" | "public_event" | "small_group" | "uncounted_detail" | "rare_condition" | "known_person";
  clues: Clue[];
};

export type Assessment = {
  /** `complete` is false when a life detail could not be counted: the number then says nothing. */
  stranger: Estimate & { area: string; complete: boolean };
  /** What someone who already knows the patient could recognize them by, and what they would learn. */
  knownPerson: { recognizesBy: string[]; wouldLearn: string[]; likely: boolean };
  leaks: Leak[];
};

const VISIBLE: ClueKind[] = ["occupation", "family", "community", "origin", "institution", "place", "rare_detail"];
const LIFE: ClueKind[] = ["occupation", "family", "community", "origin", "institution", "place", "rare_detail", "date"];
const NEVER_COUNTED: ClueKind[] = ["community", "rare_detail", "date"];
/** Kept even when the model calls them ordinary or is unsure. */
const ALWAYS_SERIOUS: ClueKind[] = ["direct_id", "place", "origin", "institution"];

const COUNTRY = /^(?:the )?(?:united states(?: of america)?|u\.?s\.?a?\.?|america)$/i;
const BROAD_REGION = /^(?:(?:the|a|in|city|town|part|of)\s+)*(?:new england|midwest(?:ern united states)?|(?:the )?(?:north|south|west|east|north-?east|south-?east|north-?west|south-?west)(?:ern)?(?: (?:united states|u\.?s\.?a?\.?|america|coast))?)(?:,? (?:united states|u\.?s\.?a?\.?))?$/i;
const TWINS = /\btwins?\b/i;
const PARENT_OF_TWINS = /\b(?:mother|father|parent|mom|dad|carrying|pregnan\w*|gave birth|delivered|raises|raising)\b/i;
/** Ordinary habits that do not set anyone apart. */
const HABIT = /\b(?:smok\w*|tobacco|cigarettes?|alcohol|drinks?|drinking|coffee|diet|vegetarian|vegan)\b/i;
/** A year, or a month without day or year: neither points to one person. */
const YEAR_ONLY = /^(?:(?:in|early|late|mid|since|until)[ -])?(?:(?:19|20)\d{2}|january|february|march|april|may|june|july|august|september|october|november|december)$/i;

/** A habit, a bare year or month, or a family detail that says nothing more than "has a family". */
function isOrdinary(clue: Clue): boolean {
  if (clue.distinctive) return false;
  if (HABIT.test(`${clue.quote} ${clue.value}`)) return true;
  if (clue.kind === "date" && YEAR_ONLY.test(clue.value.trim())) return true;
  return clue.kind === "family" && /^(?:married|single|has (?:a |an )?(?:son|daughter|children|kids|family|partner|spouse|husband|wife))$/i.test(clue.value.trim());
}

export function assess(allClues: Clue[], author: AuthorArea): Assessment {
  // A detail written in the note counts even when the attacker is unsure of its exact value:
  // the vaguer the rewrite, the less sure the attacker, and the clue must not vanish for that.
  const clues = allClues.filter((clue) => clue.confidence !== "low" || clue.basis === "stated");
  const of = (kind: ClueKind) => clues.filter((clue) => clue.kind === kind);
  const uncounted = new Set<Clue>();

  let area: Description["area"] = author === "vermont" ? { type: "vermont" } : { type: "us" };
  for (const clue of of("place")) {
    const town = vermontTown(clue.value);
    if (town) {
      if (area.type !== "town" || town.population < area.population) area = { type: "town", ...town };
    } else if (isWholeState(clue.value)) {
      if (area.type !== "town") area = { type: "vermont" };
    } else if (BROAD_REGION.test(clue.value.trim())) {
      if (area.type === "us") area = { type: "region" };
    } else if (!COUNTRY.test(clue.value.trim())) {
      uncounted.add(clue); // a village, a county, another state: no population for it here
    }
  }

  let occupation: string[] | null = null;
  for (const clue of of("occupation")) {
    const codes = matchOccupation(clue.value);
    if (!codes) uncounted.add(clue);
    else if (!occupation || codes.length < occupation.length) occupation = codes;
  }

  // The census can count parents of twins, not people who are themselves a twin.
  const twinClues = of("family").filter((clue) => TWINS.test(`${clue.value} ${clue.quote}`) && PARENT_OF_TWINS.test(`${clue.value} ${clue.quote}`));
  for (const clue of of("family")) if (TWINS.test(`${clue.value} ${clue.quote}`) && !twinClues.includes(clue)) uncounted.add(clue);
  const sexes = new Set(of("sex").map((clue) => (/^(?:f|w)/i.test(clue.value) ? "female" : /^m/i.test(clue.value) ? "male" : null)).filter((sex) => sex !== null));
  const sex = sexes.size === 1 ? [...sexes][0]! : null;

  const rated: { clue: Clue; name: string; per100k: number }[] = [];
  for (const clue of of("condition")) {
    const info = lookupCondition(clue.value);
    if (info.type === "rated") rated.push({ clue, name: info.name, per100k: info.per100k });
    else if (info.type === "unrated" && (info.listed || clue.distinctive)) uncounted.add(clue);
  }
  rated.sort((a, b) => a.per100k - b.per100k);
  const rarest = rated[0];
  for (const other of rated) if (other.name !== rarest!.name && other.per100k < RARE_PER_100K) uncounted.add(other.clue);

  const count = (age: Description["age"]) =>
    estimate({ area, age, sex, occupation, twins: twinClues.length > 0, per100k: rarest?.per100k ?? null });
  // When ages disagree (a relative's age, a guess), trust the one that leaves the fewest people.
  const ages = of("age").map((clue) => parseAge(clue.value)).filter((age) => age !== null);
  const stranger = (ages.length > 0 ? ages : [null]).map(count).reduce((best, next) => (next.others < best.others ? next : best));

  // The published rates are for all ages together: they say nothing about a child.
  if (ages.some((age) => age.min < 18)) for (const { clue } of rated) uncounted.add(clue);
  if (stranger.skipped.includes("occupation")) for (const clue of of("occupation")) uncounted.add(clue);
  if (stranger.skipped.includes("twins")) for (const clue of twinClues) uncounted.add(clue);
  for (const clue of of("family")) if (clue.distinctive && !twinClues.includes(clue)) uncounted.add(clue);
  for (const clue of [...of("origin"), ...of("institution")]) uncounted.add(clue);
  for (const clue of clues) if (NEVER_COUNTED.includes(clue.kind) && (clue.distinctive || clue.kind === "rare_detail") && !isOrdinary(clue) && !YEAR_ONLY.test(clue.value.trim())) uncounted.add(clue);

  const isBroadPlace = (clue: Clue) => clue.kind === "place" && !vermontTown(clue.value) && !uncounted.has(clue);
  const visible = clues.filter((clue) => VISIBLE.includes(clue.kind) && (clue.distinctive || uncounted.has(clue)) && !isBroadPlace(clue));
  const events = of("public_event");
  // Ordinary details add up: widowed, a dance group and "since spring" together point to one man.
  // Someone who knows the patient may recognize them by a single life detail, however vague: a twin, a sport, an outing.
  const lifeDetails = clues.filter((clue) => LIFE.includes(clue.kind) && !isBroadPlace(clue) && !isOrdinary(clue));
  // One is enough when it is distinctive or an activity; plain family or work details need three kinds together.
  const ordinaryCombination = lifeDetails.some((clue) => clue.distinctive || clue.kind === "community" || clue.kind === "rare_detail")
    || new Set(lifeDetails.map((clue) => clue.kind)).size >= 3;
  const recognizable = events.length > 0 || new Set(visible.map((clue) => clue.kind)).size >= 2 || ordinaryCombination;

  const leaks: Leak[] = [];
  const add = (type: Leak["type"], found: Clue[]) => found.length > 0 && leaks.push({ type, clues: found });
  add("direct_identifier", of("direct_id"));
  add("instruction", of("instruction"));
  add("public_event", events);
  // A disease without a usable rate is medicine kept on purpose; any other detail without one is a life detail.
  add("rare_condition", [...uncounted].filter((clue) => clue.kind === "condition"));
  add("uncounted_detail", [...uncounted].filter((clue) => clue.kind !== "condition"));
  if (stranger.low < MIN_OTHERS) leaks.push({ type: "small_group", clues: clues.filter((clue) => clue.kind !== "direct_id") });
  if (recognizable) add("known_person", [...new Set([...visible, ...events, ...(ordinaryCombination ? lifeDetails : [])])]);

  const unique = (values: string[]) => [...new Map(values.map((value) => [value.toLowerCase(), value])).values()];
  return {
    stranger: { ...stranger, complete: ![...uncounted].some((clue) => clue.kind !== "condition"), area: AREA_NAMES[area.type] ?? (area as { name: string }).name },
    knownPerson: {
      recognizesBy: unique([...visible, ...events].map((clue) => clue.value)),
      wouldLearn: unique(of("condition").map((clue) => clue.value)),
      likely: recognizable,
    },
    leaks,
  };
}

const AREA_NAMES: Partial<Record<Description["area"]["type"], string>> = {
  vermont: "Vermont", region: "this part of the United States", us: "the United States",
};
