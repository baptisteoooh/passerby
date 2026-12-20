import { ageGroup, findAges } from "./ages";
import type { Fact } from "./types";

/**
 * Clinical checks made by code, before any model is asked. A veto given here
 * is final: the model reviewer can add vetoes, never lift one.
 */

const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", once: "1 times", twice: "2 times",
};
const UNIT = "(?:mg|mcg|µg|g|kg|ml|l|dl|mmol|mol|meq|units?|iu|mmhg|bpm|%|°c|°f|cm|mm|times|tablets?|doses?|hours?|hrs?|h|minutes?|min|days?|weeks?|months?|years?)";
const NEGATION = /\b(?:no|not|without|denie[sd]|denying|never|negative|absent|absence|neither|nor|ruled out)\b|n't\b/g;
const SIDE = /\b(?:left|right|bilateral|unilateral)\b/g;
const DOUBT = /\b(?:possible|possibly|probable|probably|suspected|likely|presumed|may|might|uncertain)\b/g;

const normalize = (text: string) =>
  text.toLowerCase().replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|once|twice)\b/g, (w) => NUMBER_WORDS[w]!);

const sorted = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).map((m) => m.trim()).sort();
const same = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

/** Every number with its unit, "60 mg", "3 times", "120/80 mmhg". */
function measures(text: string): string[] {
  return [...normalize(text).matchAll(new RegExp(`\\d+(?:[.,/]\\d+)*(?:\\s*(?:-|–|to)\\s*\\d+(?:\\.\\d+)?)?[\\s-]*${UNIT}?(?![a-z])`, "g"))]
    .map((m) => m[0].replace(/[\s-]+/g, " ").replace(/(week|day|month|year|hour|minute|unit|tablet|dose)s\b/, "$1").trim())
    .sort();
}

/** Removes wording that only identifies the patient, so that losing it is not a clinical loss. */
function withoutIdentifiers(text: string, quotes: string[]): string {
  let result = text;
  for (const quote of [...quotes].sort((a, b) => b.length - a.length)) if (quote) result = result.split(quote).join(" ");
  for (const { quote } of findAges(result)) result = result.replace(quote, " ");
  return result;
}

const STARTERS = new Set(["a", "an", "the", "she", "he", "they", "her", "his", "this", "after", "before", "on", "in", "at", "day", "united", "states"]);

/**
 * Reasons to refuse an edit; an empty list means the code found no damage.
 * `identifying` holds the quotes the edit is meant to remove.
 */
export function checkEdit(original: string, edited: string, facts: Fact[], identifying: string[]): string[] {
  const reasons: string[] = [];
  if (edited.trim() === "") {
    return facts.length > 0 ? [`would delete the clinical fact "${facts[0]!.quote}"`] : [];
  }
  const before = withoutIdentifiers(original, identifying);
  const after = withoutIdentifiers(edited, []);
  const lowerAfter = normalize(edited);

  for (const fact of facts) {
    const lost = fact.mustKeep.find((word) => !lowerAfter.includes(normalize(word)));
    if (lost) reasons.push(`loses "${lost}"`);
  }

  const oldMeasures = measures(before);
  const newMeasures = measures(after);
  const missing = oldMeasures.find((m) => !newMeasures.includes(m));
  const added = newMeasures.find((m) => !measures(original).includes(m));
  if (missing) reasons.push(`loses the value "${missing}"`);
  if (added) reasons.push(`adds the value "${added}"`);

  if (!same(sorted(normalize(before), NEGATION).map(() => "no"), sorted(normalize(after), NEGATION).map(() => "no"))) reasons.push("changes a negation");
  if (!same(sorted(before.toLowerCase(), SIDE), sorted(after.toLowerCase(), SIDE))) reasons.push("changes the side of the body");
  if ((sorted(before.toLowerCase(), DOUBT).length > 0) !== (sorted(after.toLowerCase(), DOUBT).length > 0)) reasons.push("changes how certain a finding is");

  const oldAge = findAges(original)[0]?.range;
  const newAge = findAges(edited)[0]?.range;
  if (oldAge) {
    const group = ageGroup(oldAge.min);
    if (newAge && (ageGroup(newAge.min) !== group || ageGroup(Math.max(newAge.min, newAge.max - 0.001)) !== group)) reasons.push("moves the patient to another age group");
    if (!newAge && (oldAge.min < 18 || oldAge.min >= 65)) reasons.push("removes an age that matters clinically");
  }

  const known = normalize(original);
  const invented = [...edited.matchAll(/(?<![.!?]\s|^)\b[A-Z][a-zA-Z]+\b/g)]
    .map((m) => m[0]).find((word) => !STARTERS.has(word.toLowerCase()) && !known.includes(word.toLowerCase()));
  if (invented) reasons.push(`adds the name "${invented}"`);
  return reasons;
}
