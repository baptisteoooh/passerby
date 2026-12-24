import { lookupCondition } from "./conditions";
import { findAgain, findNames } from "./names";

/**
 * Rule-based removal of direct identifiers. Runs in the browser, before any
 * text leaves the computer. Rules cannot find every name: the interface must
 * show the result and say so.
 */

export type Removal = { kind: string; original: string };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const YEAR = "(?:,?\\s+((?:19|20)\\d{2}))?";
const NAME = "[A-Z][\\p{L}'’-]+";

const RULES: [kind: string, pattern: RegExp, replacement: string][] = [
  ["email", /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, "[email]"],
  ["link", /\b(?:https?:\/\/|www\.)\S+[^\s.,;:!?)]/gi, "[link]"],
  ["social security number", /\b\d{3}-\d{2}-\d{4}\b/g, "[number]"],
  ["record number", /\b(?:MRN|medical record(?: number)?|patient ID|chart|accession)\s*(?:number|no\.?)?\s*[:#]?\s*(?=[A-Z-]*\d)[A-Z\d][A-Z\d-]{3,}\b/gi, "[record number]"],
  // A number that belongs to one person: account, insurance, device, driving licence.
  ["personal number", /\b(?:account|acct|insurance|policy|member|medicare|medicaid|serial|licen[cs]e|passport|plate|record|encounter|case|file|specimen|ID|SN)\s*(?:ID|SN|number|no\.?|plate)?\s*[:#]?\s*(?=[A-Z-]*\d)[A-Z\d][A-Z\d-]{5,}\b/gi, "[number]"],
  ["computer address", /(?<=\bIP(?: address)?:?\s*)(?:\d{1,3}\.){3}\d{1,3}\b/gi, "[number]"],
  ["account name", /(?<![\w@.])@[A-Za-z][\w.]{2,}\b/g, "[account]"],
  ["phone", /(?<![\d-])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\d-])/g, "[phone]"],
  ["phone", /\b[2-9]\d{2}[2-9]\d{6}\b/g, "[phone]"],
  ["street address", /\bP\.?\s?O\.?\s+Box\s+\d+\b/gi, "[address]"],
  ["street address", /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Boulevard|Blvd|Way|Place|Pl)\b\.?/g, "[address]"],
  ["ZIP code", /\b(?:VT|Vermont),?\s+0\d{4}(?:-\d{4})?\b/g, "Vermont"],
  ["name", new RegExp(`\\b(?:Dr|Mr|Mrs|Ms|Miss|Prof|Nurse)\\.?\\s+${NAME}(?:\\s+${NAME})?`, "gu"), "[name]"],
  // Not after a number: "a QTc of 480 ms. She takes" speaks of milliseconds.
  ["name", /(?<!\d\s*)\b(?:dr|mr|mrs|ms)\.\s+\p{L}[\p{L}'’-]+/gu, "[name]"],
];
const CALLED = new RegExp(`(?<=\\b(?:named|called|name is|patient:|name:)\\s+)${NAME}(?:\\s+${NAME}){0,2}`, "gu");

type FoundDate = { start: number; end: number; days: { month: number; day: number }[]; year: number | null; birth: boolean };

function findDates(text: string): FoundDate[] {
  const found: FoundDate[] = [];
  const add = (match: RegExpMatchArray, month: number, days: (string | undefined)[], year: string | undefined) => {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const numbers = days.filter((day) => day !== undefined).map(Number);
    if (month < 1 || month > 12 || numbers.some((day) => day < 1 || day > 31)) return;
    if (found.some((date) => start < date.end && end > date.start)) return;
    const birth = /\b(?:born|dob|date of birth|birthday)\b[^.\d]{0,15}$/i.test(text.slice(0, start));
    found.push({
      start, end, birth, days: numbers.map((day) => ({ month, day })),
      year: year ? Number(year.length === 2 ? `20${year}` : year) : null,
    });
  };
  const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(m, Number(m[2]), [m[3]], m[1]);
  for (const m of text.matchAll(/\b(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})\b/g)) add(m, Number(m[1]), [m[3]], m[4]);
  for (const m of text.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g)) add(m, Number(m[2]), [m[1]], m[3]);
  for (const m of text.matchAll(/(?<=\b(?:on|since|by|until|from|dated|seen|admitted|discharged|visit|visited)\s)(\d{1,2})\/(\d{1,2})\b(?!\/)/gi)) add(m, Number(m[1]), [m[2]], undefined);
  // "In March 12 attacks were recorded" counts attacks, it is not a date.
  const notACount = "(?!\\s*(?:mg|mL|%))(?!\\s+(?!(?:was|is|has|his|this|as)\\b)[a-z]{3,}s\\b)";
  for (const m of text.matchAll(new RegExp(`\\b(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|and)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\b${notACount}${YEAR}`, "g")))
    add(m, monthNumber(m[1]!), [m[2], m[3]], m[4]);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})(?![a-z])${YEAR}`, "g")))
    add(m, monthNumber(m[2]!), [m[1]], m[3]);
  return found.sort((a, b) => a.start - b.start);
}

/** Exact dates become "day 0", "day 3": the delays stay, the calendar goes. */
function replaceDates(text: string, removals: Removal[]): string {
  const dates = findDates(text);
  const dayNumber = (year: number, { month, day }: { month: number; day: number }) => Date.UTC(year, month - 1, day) / 86_400_000;
  let previous: number | null = null;
  let year = dates.find((date) => !date.birth && date.year !== null)?.year ?? 2001;
  const numbers = new Map<FoundDate, number[]>();
  for (const date of dates) {
    if (date.birth) continue;
    if (date.year !== null) year = date.year;
    // Without a year, "December 28 … January 3" moves on to the next year.
    else if (previous !== null) {
      const near: number = previous;
      year = [year - 1, year, year + 1].reduce((best, candidate) =>
        Math.abs(dayNumber(candidate, date.days[0]!) - near) < Math.abs(dayNumber(best, date.days[0]!) - near) ? candidate : best);
    }
    const values = date.days.map((day) => dayNumber(year, day));
    numbers.set(date, values);
    previous = values.at(-1)!;
  }
  const all = [...numbers.values()].flat();
  const first = Math.min(...all);
  const single = new Set(all).size === 1;
  let result = text;
  for (const date of [...dates].reverse()) {
    removals.push({ kind: date.birth ? "date of birth" : "exact date", original: text.slice(date.start, date.end) });
    const label = date.birth ? "[date of birth]" : single ? "[date]" : numbers.get(date)!.map((value) => `day ${value - first}`).join(" to ");
    // "was seen on March 3 with fever": a lone date says nothing once hidden, so it goes with its "on".
    const start = label === "[date]" && result.slice(0, date.start).endsWith(" on ") ? date.start - 4 : null;
    result = start === null ? result.slice(0, date.start) + label + result.slice(date.end) : result.slice(0, start) + result.slice(date.end);
  }
  return result;
}

export function redact(text: string): { text: string; removals: Removal[] } {
  const removals: Removal[] = [];
  let result = text;
  for (const [kind, pattern, replacement] of RULES) {
    result = result.replace(pattern, (original) => {
      removals.push({ kind, original });
      return replacement;
    });
  }
  result = result.replace(CALLED, (original) => {
    if (lookupCondition(original).name !== original || /\b(?:disease|syndrome|phenomenon|sign|disorder|palsy)\b/i.test(original)) return original;
    removals.push({ kind: "name", original });
    return "[name]";
  });
  const hide = (places: { start: number; end: number }[]) => {
    for (const { start, end } of places.reverse()) {
      removals.push({ kind: "name", original: result.slice(start, end) });
      result = result.slice(0, start) + "[name]" + result.slice(end);
    }
  };
  hide(findNames(result));
  hide(findAgain(result, removals.filter((r) => r.kind === "name").map((r) => r.original)));
  return { text: replaceDates(result, removals), removals };
}

/** True when the rules still find something to remove. */
export function hasDirectIdentifier(text: string): boolean {
  return redact(text).removals.length > 0;
}
