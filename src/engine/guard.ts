import { findAges, type AgeRange } from "./ages";
import type { Fact } from "./types";

/**
 * Clinical checks made by code, before any model is asked. A veto given here
 * is final: the model reviewer can add vetoes, never lift one.
 */

const UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SIMPLE_UNIT = "(?:mg|mcg|µg|μg|ng|pg|g|kg|ml|dl|l|mmol|µmol|μmol|nmol|mol|meq|miu|units?|iu|mmhg|mm hg|bpm|%|°c|°f|cm|mm|times|tablets?|doses?|seconds?|hours?|hrs?|h|minutes?|min|days?|weeks?|months?|years?)";
const UNIT = `${SIMPLE_UNIT}(?:\\s?(?:/|per)\\s?(?:${SIMPLE_UNIT}|day|week|µl|μl|mm3|hpf))*`;
const NEGATION = /\b(?:no|not|without|denie[sd]|denying|never|negative|absent|absence|neither|nor|ruled out)\b|n't\b/g;
const SIDE = /\b(?:left|right|bilateral|unilateral)\b/g;
// "may" only in lower case: May is a month.
const DOUBT = /\b(?:[Pp]ossibl[ey]|[Pp]robabl[ey]|[Ss]uspected|[Ll]ikely|[Pp]resumed|may|might|[Uu]ncertain)\b/;
const COMPARATORS: [RegExp, string][] = [
  [/(?:<|≤|\b(?:below|under|less than|fewer than|at most|up to)\b)(?=\s*(?:about\s+)?\d)/g, "<"],
  [/(?:>|≥|\b(?:above|over|more than|greater than|at least|exceeding)\b)(?=\s*(?:about\s+)?\d)/g, ">"],
];
/** An edit that swaps one side for the other reverses the meaning. */
const OPPOSITES: [RegExp, RegExp][] = [
  [/\b(?:start(?:ed|ing)?|began|initiated)\b/, /\b(?:stop(?:ped|ping)?|discontinued|ceased|withdrawn)\b/],
  [/\b(?:improv\w+|resolved|recovered)\b/, /\b(?:worsen\w*|deteriorat\w+|progressed)\b/],
  [/\b(?:increas\w+|rose|raised|elevated|high)\b/, /\b(?:decreas\w+|fell|lowered|reduced|low)\b/],
  [/\bstable\b/, /\bunstable\b/],
  [/\bnormal\b/, /\babnormal\b/],
  [/\bpositive\b/, /\bnegative\b/],
  [/\bbenign\b/, /\bmalignant\b/],
  [/\bacute\b/, /\bchronic\b/],
  [/\ballerg\w+\b/, /\btolerat\w+\b/],
  [/\bbefore\b/, /\bafter\b/],
];
const FILLER = new Set(("a an the and or but with then plus of in on at to for from by as is was were are be been being has had have having he she they his her "
  + "him them their it its this that these those who which when while after before during about also later per day daily times time did does do very").split(" "));

/** Number words become digits. "One" only counts in front of a unit: "the one who" is not a value. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/’/g, "'")
    .replace(new RegExp(`\\b(${TENS.join("|")})(?:[- ](${UNITS.slice(1, 10).join("|")}))?\\b`, "g"),
      (_, ten: string, unit?: string) => String((TENS.indexOf(ten) + 2) * 10 + (unit ? UNITS.indexOf(unit) : 0)))
    .replace(new RegExp(`\\bone(?=[\\s-]${SIMPLE_UNIT}\\b)`, "g"), "1")
    .replace(new RegExp(`\\b(?:zero|${UNITS.slice(2).join("|")})\\b`, "g"), (word) => String(UNITS.indexOf(word)))
    .replace(/\bonce\b/g, "1 times").replace(/\btwice\b/g, "2 times")
    .replace(/\bthrice\b/g, "3 times");
}

const MEASURE = new RegExp(`\\d+(?:[.,/]\\d+)*(?:\\s*(?:-|–|to)\\s*\\d+(?:\\.\\d+)?)?(?:[\\s-]*${UNIT}(?![a-zµμ])|(?![a-z]))`, "g");
const tidy = (measure: string) => measure.replace(/[\s-]+/g, " ").replace(/ ?(\/|per) ?/g, "/")
  .replace(/\b(week|day|month|year|hour|minute|second|unit|tablet|dose)s\b/g, "$1").trim();
/** A bare number, or a number of hours, days, weeks, months or years. */
const TIME_OR_COUNT = /^[\d.,]+(?:\s*(?:-|–|to)\s*[\d.]+)?(?: (?:second|hour|hr|h|minute|min|day|week|month|year))?$/;
const measures = (normalized: string) => [...normalized.matchAll(MEASURE)].map((m) => tidy(m[0]));

const stem = (word: string) => word.replace(/(?:es|s|ed|ing)$/, "").slice(0, 7);
const contentWords = (text: string) => (text.match(/[a-z][a-z'-]+/g) ?? []).filter((word) => !FILLER.has(word)
  && !new RegExp(`^(?:${SIMPLE_UNIT}|left|right|bilateral|unilateral)$`).test(word)).map(stem);

type Anchor = { token: string; words: string[] };

/** Each value, side and negation together with the clinical words it belongs to. */
function anchors(normalized: string): Anchor[] {
  const found: Anchor[] = [];
  for (const clause of normalized.split(/[,;:](?=\s)|\b(?:and|but|then|plus|with|while|whereas)\b/)) {
    const all = contentWords(clause.replace(NEGATION, " "));
    for (const m of clause.matchAll(MEASURE)) found.push({ token: tidy(m[0]), words: all });
    for (const m of clause.matchAll(SIDE)) found.push({ token: m[0], words: all });
    for (const m of clause.matchAll(NEGATION)) {
      const following = contentWords(clause.slice(m.index + m[0].length).replace(NEGATION, " "));
      found.push({ token: "no", words: following.length > 0 ? following : all });
    }
  }
  return found;
}

/** A value, side or negation that now sits next to another finding of the original sentence. */
function movedToken(before: string, after: string): string | undefined {
  const old = anchors(before);
  const known = new Set(contentWords(before));
  return anchors(after).find(({ token, words }) => {
    const home = new Set(old.filter((anchor) => anchor.token === token).flatMap((anchor) => anchor.words));
    return home.size > 0 && !words.some((word) => home.has(word)) && words.some((word) => known.has(word));
  })?.token;
}

/** Items of `a` left over once each item of `b` is taken away once. */
function missingFrom(a: string[], b: string[]): string[] {
  const rest = [...b];
  return a.filter((item) => {
    const at = rest.indexOf(item);
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
}
const sameItems = (a: string[], b: string[]) => a.length === b.length && missingFrom(a, b).length === 0;
const found = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[0]);

/** Newborn, infant, child and adult limits, in years. */
const CHILD_LIMITS = [28 / 365, 60 / 365, 1, 2, 12, 18];
const contains = (wide: AgeRange, real: AgeRange) => wide.min <= real.min + 1e-6 && wide.max >= real.max - 1e-6;

const KIN = "(?:(?:half-|step-?|grand)?(?:mother|father|brother|sister|son|daughter|parents?|child(?:ren)?|sibling)s?|twin|aunt|uncle|cousin|niece|nephew|wife|husband|spouse|partner|relatives?|family|mom|mum|mommy|dad|daddy|grandma|grandpa)";
/** "His twin brother was diagnosed": the finding belongs to someone else. "A mother of three" is the patient. */
const OTHERS_FINDING = new RegExp(`\\b(?:his|her|their|(?:the )?patient's)\\s+(?:[\\w-]+\\s+){0,3}?${KIN}\\b|\\b(?:an?|one)\\s+(?:[\\w-]+\\s+){0,2}?(?:brother|sister|sibling|twin|aunt|uncle|cousin|relative)\\b|^${KIN}\\b(?!\\s+of\\b)`, "i");
/** "Her niece found her confused": a relative speaks or acts, the finding is still the patient's.
 *  "Mom also reports heavy periods" names nobody else: the finding is hers. */
const WITNESS = new RegExp(`\\b${KIN}\\b(?:\\s+\\w+)?\\s+(?:found|noticed|noted|saw|says|said|reports?|reported|brought|called|describes?|described|witnessed|drove|took|thinks?|worries|heard|recalls?)\\s+(?:that\\s+)?(?:he|she|him|her|his|the patient)\\b`, "i");
const ANY_KIN = new RegExp(`\\b${KIN}\\b`, "i");
const PATIENT_FIRST = /^(?:(?:an?|the|this)\s+)?(?:[\w-]+\s+){0,3}?(?:man|woman|boy|girl|patient|male|female)\b|^(?:he|she|they)\b/i;
const firstWords = (text: string) => text.trim().split(/\s+/).slice(0, 6).join(" ").replace(/’/g, "'");

const UNBORN = /\b(?:f(?:o)?etus|donor|recipient)\b/g;

/** True when a relative's finding is told as the patient's, or the other way round. */
function changesWhoHasIt(original: string, edited: string): boolean {
  // "The donor twin has no visible bladder" must not become "The patient has no visible bladder".
  if (found(original.toLowerCase(), UNBORN).some((word) => !edited.toLowerCase().includes(word))) return true;
  const before = firstWords(original);
  const after = firstWords(edited);
  if (WITNESS.test(original)) return false;
  const relativeFirst = OTHERS_FINDING.test(before) && !PATIENT_FIRST.test(before);
  if (relativeFirst) return PATIENT_FIRST.test(after) || !ANY_KIN.test(edited);
  return PATIENT_FIRST.test(before) && OTHERS_FINDING.test(after) && !PATIENT_FIRST.test(after);
}

const FEMALE = /\b(?:she|her|hers|herself|woman|female|girl)\b|\b\d{1,3}F\b/i;
const MALE = /\b(?:he|him|his|himself|man|male|boy|gentleman)\b|\b\d{1,3}M\b/i;

/** "A 59-year-old man" told as "a woman". Sentences that speak of both sexes are left to the reader. */
function changesSex(original: string, edited: string): boolean {
  return [[FEMALE, MALE], [MALE, FEMALE]].some(([was, now]) => was!.test(original) && !now!.test(original) && now!.test(edited));
}

type Sex = "female" | "male";
const HINTS_FEMALE = /\b(?:widow|mother|mom|wife|daughter|sister|aunt|niece|grandmother|granddaughter|pregnant|pregnancy|\w+(?:woman|girl|ress))\b/i;
const HINTS_MALE = /\b(?:widower|father|dad|husband|son|brother|uncle|nephew|grandfather|grandson|\w+(?:man|boy))\b/i;

/** "A 50-year-old librarian" told as "a woman": the sentence never said so. Allowed when the rest of the note does. */
function addsSex(original: string, edited: string, known: Sex | null): boolean {
  return ([["female", FEMALE, HINTS_FEMALE], ["male", MALE, HINTS_MALE]] as const).some(([name, sex, hint]) => name !== known && sex.test(edited) && !sex.test(original) && !hint.test(original));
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
 * `identifying` holds the quotes the edit is meant to remove, `sex` what the whole note says about the patient.
 */
export function checkEdit(original: string, edited: string, facts: Fact[], identifying: string[], sex: Sex | null = null): string[] {
  const reasons: string[] = [];
  const before = normalize(withoutIdentifiers(original, identifying));
  // The same identifying words may stay in the edit; they are ignored on both sides.
  const after = normalize(withoutIdentifiers(edited, identifying));
  // Doses and lab values always count. Plain numbers and durations count only inside a clinical fact:
  // "a mother of three" or "three weeks away" may be broadened.
  const inFacts = facts.flatMap((fact) => measures(normalize(fact.quote)));
  const oldMeasures = measures(before).filter((m) => !TIME_OR_COUNT.test(m) || inFacts.includes(m));
  if (edited.trim() === "") {
    if (facts.length > 0) return [`would delete the clinical fact "${facts[0]!.quote}"`];
    return oldMeasures.length > 0 ? [`would delete the value "${oldMeasures[0]}"`] : [];
  }

  const everything = normalize(edited);
  // A fact that is itself an identifying detail ("231 cm tall") may be broadened: the model reviewer judges it.
  for (const fact of facts.filter((f) => !identifying.some((quote) => f.quote.includes(quote) || quote.includes(f.quote)))) {
    const lost = fact.mustKeep.find((word) => !everything.includes(normalize(word)));
    if (lost) reasons.push(`loses "${lost}"`);
  }

  // CT, MRI, WBC, ICD: a test or a device named in capitals must still be there.
  const kept = edited.toUpperCase();
  const acronym = found(withoutIdentifiers(original, identifying), /\b[A-Z]{2,6}\b/g).find((word) => !["VT", "US", "USA"].includes(word) && !kept.includes(word));
  if (acronym) reasons.push(`loses "${acronym}"`);
  if (changesSex(original, edited)) reasons.push("changes the patient's sex");
  else if (addsSex(original, edited, sex)) reasons.push("adds a sex that the sentence does not give");
  if (changesWhoHasIt(original, edited)) reasons.push("changes who the finding belongs to");

  const missing = missingFrom(oldMeasures, measures(after))[0];
  const added = missingFrom(measures(after), measures(normalize(original)))[0];
  if (missing) reasons.push(`loses the value "${missing}"`);
  if (added) reasons.push(`adds the value "${added}"`);

  if (found(before, NEGATION).length !== found(after, NEGATION).length) reasons.push("changes a negation");
  if (!sameItems(found(before, SIDE), found(after, SIDE))) reasons.push("changes the side of the body");
  if (DOUBT.test(withoutIdentifiers(original, identifying)) !== DOUBT.test(edited)) reasons.push("changes how certain a finding is");
  if (COMPARATORS.some(([pattern]) => found(before, pattern).length !== found(after, pattern).length)) reasons.push("changes a limit such as above or below");
  for (const [one, other] of OPPOSITES) {
    const reversed = [[one, other], [other, one]].some(([was, now]) => was!.test(before) && !now!.test(before) && now!.test(after));
    if (reversed) reasons.push(`reverses "${(one.exec(after) ?? other.exec(after))![0]}"`);
  }
  if (reasons.length === 0) {
    const moved = movedToken(before, after);
    if (moved) reasons.push(`attaches "${moved}" to another finding`);
  }

  // An age may become a range that holds the true value and stays on one side of the
  // limits that change care for children; it is never removed without a replacement.
  const oldAges = findAges(original).filter((age) => !age.relative).map((age) => age.range);
  const newAges = findAges(edited).filter((age) => !age.relative).map((age) => age.range);
  if (oldAges.length > 0) {
    if (newAges.length === 0) reasons.push("removes the patient's age without a broader one");
    else if (!newAges.some((age) => oldAges.some((old) => contains(age, old)))) reasons.push("gives an age range that does not hold the real age");
    else if (newAges.some((age) => CHILD_LIMITS.some((limit) => age.min < limit - 1e-6 && age.max > limit + 1e-6))) reasons.push("crosses an age limit that changes care for children");
  } else if (newAges.length > 0) reasons.push("adds an age that the note does not give");
  if (/\b(?:they|their|them|theirs)\b/i.test(edited) && !/\b(?:they|their|them|theirs)\b/i.test(original) && /\b(?:he|she|his|her)\b/i.test(original)) {
    reasons.push("changes the patient's pronouns");
  }

  const source = original.toLowerCase();
  const invented = [...edited.matchAll(/(?<![.!?]\s|^)\b[A-Z][a-zA-Z]+\b/g)]
    .map((m) => m[0]).find((word) => !STARTERS.has(word.toLowerCase()) && !source.includes(word.toLowerCase()));
  if (invented) reasons.push(`adds the name "${invented}"`);
  return reasons;
}
