/**
 * Rule-based removal of direct identifiers. Runs in the browser, before any
 * text leaves the computer. Rules cannot find every name: the interface must
 * show the result and say so.
 */

export type Removal = { kind: string; original: string };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december"];
const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const YEAR = "(?:,?\\s+((?:19|20)\\d{2}))?";

const RULES: [kind: string, pattern: RegExp, replacement: string][] = [
  ["email", /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, "[email]"],
  ["link", /\b(?:https?:\/\/|www\.)\S+[^\s.,;:!?)]/gi, "[link]"],
  ["social security number", /\b\d{3}-\d{2}-\d{4}\b/g, "[number]"],
  ["phone", /(?<![\d-])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\d-])/g, "[phone]"],
  ["record number", /\b(?:MRN|medical record(?: number)?|patient ID|chart|accession)\s*(?:number|no\.?)?\s*[:#]?\s*(?=[A-Z-]*\d)[A-Z\d][A-Z\d-]{3,}\b/gi, "[record number]"],
  ["street address", /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Boulevard|Blvd|Way|Place|Pl)\b\.?/g, "[address]"],
  ["ZIP code", /\b(?:VT|Vermont),?\s+0\d{4}(?:-\d{4})?\b/g, "Vermont"],
  ["name", /\b(?:Dr|Mr|Mrs|Ms|Miss|Prof|Nurse)\.?\s+[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?/g, "[name]"],
  ["name", /(?<=\b(?:named|called|name is|patient:|name:)\s+)[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+){0,2}/g, "[name]"],
];

type FoundDate = { start: number; end: number; month: number; day: number; year: number | null; birth: boolean };

function findDates(text: string): FoundDate[] {
  const found: FoundDate[] = [];
  const add = (match: RegExpMatchArray, month: number, day: number, year: number | null) => {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (month < 1 || month > 12 || day < 1 || day > 31) return;
    if (found.some((date) => start < date.end && end > date.start)) return;
    const birth = /\b(?:born|dob|date of birth|birthday)\b[^.\d]{0,15}$/i.test(text.slice(0, start));
    found.push({ start, end, month, day, year, birth });
  };
  const monthNumber = (name: string) => MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3).toLowerCase())) + 1;
  const toYear = (value: string | undefined) => (value ? Number(value.length === 2 ? `20${value}` : value) : null);

  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(m, Number(m[2]), Number(m[3]), Number(m[1]));
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g)) add(m, Number(m[1]), Number(m[2]), toYear(m[3]));
  for (const m of text.matchAll(new RegExp(`\\b(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:mg|mL|%))${YEAR}`, "g")))
    add(m, monthNumber(m[1]!), Number(m[2]), toYear(m[3]));
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})(?![a-z])${YEAR}`, "g")))
    add(m, monthNumber(m[2]!), Number(m[1]), toYear(m[3]));
  return found.sort((a, b) => a.start - b.start);
}

/** Exact dates become "day 0", "day 3": the delays stay, the calendar goes. */
function replaceDates(text: string, removals: Removal[]): string {
  const dates = findDates(text);
  const timeline = dates.filter((date) => !date.birth);
  const fallbackYear = timeline.find((date) => date.year !== null)?.year ?? 2001;
  const dayNumber = (date: FoundDate) => Date.UTC(date.year ?? fallbackYear, date.month - 1, date.day) / 86_400_000;
  const first = Math.min(...timeline.map(dayNumber));
  const distinct = new Set(timeline.map(dayNumber)).size;
  let result = text;
  for (const date of [...dates].reverse()) {
    const original = text.slice(date.start, date.end);
    removals.push({ kind: date.birth ? "date of birth" : "exact date", original });
    const label = date.birth ? "[date of birth]" : distinct > 1 ? `day ${dayNumber(date) - first}` : "[date]";
    result = result.slice(0, date.start) + label + result.slice(date.end);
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
  return { text: replaceDates(result, removals), removals };
}

/** True when the rules still find something to remove. */
export function hasDirectIdentifier(text: string): boolean {
  return redact(text).removals.length > 0;
}
