import { parseAge, type AgeRange } from "./ages";
import { lookupCondition } from "./conditions";
import { matchOccupation } from "./occupations";
import { estimate, type Description, type Estimate } from "./population";
import { vermontTown } from "./survey";
import type { AuthorArea, Clue, ClueKind } from "./types";

/** Minimum number of OTHER people who must plausibly fit. A cautious convention, not a legal standard. */
export const MIN_OTHERS = 11;

export type Leak = {
  type: "direct_identifier" | "public_event" | "small_group" | "uncounted_detail" | "known_person";
  clues: Clue[];
};

export type Assessment = {
  stranger: Estimate & { area: string };
  /** What someone who already knows the patient could recognize them by, and what they would learn. */
  knownPerson: { recognizesBy: string[]; wouldLearn: string[]; likely: boolean };
  leaks: Leak[];
};

const VISIBLE: ClueKind[] = ["occupation", "family", "community", "origin", "institution", "place", "rare_detail"];
const NEVER_COUNTED: ClueKind[] = ["community", "origin", "institution", "rare_detail", "date"];

const BROAD_REGION = /\bnew england\b|\bmidwest\b|\b(?:north|south|west|east|mid)[\w-]*\s?\w*\s+(?:united states|u\.?s\.?|america)\b|^(?:the )?(?:north|south)?(?:east|west)(?:ern|\s*coast)?$/i;

const isYearOnly = (clue: Clue) => clue.kind === "date" && /^\D*(?:19|20)\d{2}$/.test(clue.value);

function narrowest(ranges: AgeRange[]): AgeRange | null {
  return ranges.reduce<AgeRange | null>((best, range) => (!best || range.max - range.min < best.max - best.min ? range : best), null);
}

export function assess(allClues: Clue[], author: AuthorArea): Assessment {
  const clues = allClues.filter((clue) => clue.confidence !== "low");
  const of = (kind: ClueKind) => clues.filter((clue) => clue.kind === kind);
  const uncounted: Clue[] = [];

  let area: Description["area"] = author === "vermont" ? { type: "vermont" } : { type: "us" };
  for (const clue of of("place")) {
    const town = vermontTown(clue.value);
    if (town) {
      if (area.type !== "town" || town.population < area.population) area = { type: "town", ...town };
    } else if (/\b(?:vermont|vt)\b/i.test(clue.value)) {
      if (area.type === "us") area = { type: "vermont" };
    } else if (BROAD_REGION.test(clue.value)) {
      if (area.type === "us") area = { type: "region" };
    } else if (!/^(?:the )?(?:united states|u\.?s\.?a?\.?|america)$/i.test(clue.value.trim())) {
      uncounted.push(clue);
    }
  }

  let occupation: Description["occupation"] = null;
  for (const clue of of("occupation")) {
    const match = matchOccupation(clue.value);
    if (!match) uncounted.push(clue);
    else if (!occupation || match.codes.length < occupation.codes.length) occupation = match;
  }

  let per100k: number | null = null;
  for (const clue of of("condition")) {
    const info = lookupCondition(clue.value);
    if (info.type === "rated") per100k = Math.min(per100k ?? Infinity, info.per100k);
    else if (info.type === "unrated") uncounted.push(clue);
  }

  const twins = of("family").some((clue) => /\btwins?\b/i.test(`${clue.value} ${clue.quote}`));
  uncounted.push(...of("family").filter((clue) => clue.distinctive && !/\btwins?\b/i.test(`${clue.value} ${clue.quote}`)));
  uncounted.push(...clues.filter((clue) => NEVER_COUNTED.includes(clue.kind) && clue.distinctive && !isYearOnly(clue)));

  const sexes = new Set(of("sex").map((clue) => (/^(?:f|w)/i.test(clue.value) ? "female" : /^m/i.test(clue.value) ? "male" : null)));
  const sex = sexes.has("female") && !sexes.has("male") ? "female" : sexes.has("male") && !sexes.has("female") ? "male" : null;
  const age = narrowest(of("age").map((clue) => parseAge(clue.value)).filter((range) => range !== null));

  const stranger = estimate({ area, age, sex, occupation, twins, per100k });
  if (uncounted.length > 0) stranger.atMost = true;

  const visible = clues.filter((clue) => VISIBLE.includes(clue.kind) && clue.distinctive
    && !(clue.kind === "place" && !vermontTown(clue.value) && !uncounted.includes(clue)));
  const events = of("public_event");
  const recognizable = events.length > 0 || new Set(visible.map((clue) => clue.kind)).size >= 2;

  const leaks: Leak[] = [];
  const add = (type: Leak["type"], found: Clue[]) => found.length > 0 && leaks.push({ type, clues: found });
  add("direct_identifier", of("direct_id"));
  add("public_event", events);
  add("uncounted_detail", uncounted);
  if (stranger.low < MIN_OTHERS) leaks.push({ type: "small_group", clues: clues.filter((clue) => clue.kind !== "direct_id") });
  if (recognizable) add("known_person", [...visible, ...events]);

  const unique = (values: string[]) => [...new Map(values.map((value) => [value.toLowerCase(), value])).values()];
  return {
    stranger: { ...stranger, area: area.type === "town" ? area.name : area.type === "vermont" ? "Vermont" : area.type === "region" ? "this part of the United States" : "the United States" },
    knownPerson: {
      recognizesBy: unique([...visible, ...events].map((clue) => clue.value)),
      wouldLearn: unique(of("condition").map((clue) => clue.value)),
      likely: recognizable,
    },
    leaks,
  };
}
