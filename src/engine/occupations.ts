import vermont from "../../data/vermont.json";

const LABELS = Object.entries(vermont.occupations as Record<string, string>);

const startsWith = (...prefixes: string[]) =>
  LABELS.filter(([code, label]) => prefixes.some((p) => label.startsWith(p) || code === p)).map(([code]) => code);

/** Everyday words that really are as broad as the census group they point to. */
const BROAD: [RegExp, string[]][] = [
  [/\b(?:health ?care|medical|hospital|clinical) (?:worker|professional|staff|provider|job|role)/, startsWith("MED-", "HLS-")],
  [/\bhealth professional|\bhealth ?care$|\b(?:in|the) health ?care\b/, startsWith("MED-", "HLS-")],
  [/\bagricultur\w*\b|\bfarm (?:worker|work)\b|\bfarming\b/, ["0205", ...startsWith("FFF-")]],
  [/\bfood[- ](?:related|service|industry|preparation|production)\b|\bworks? (?:in|with) food\b/, startsWith("EAT-", "7800", "7810", "7830", "7840", "7850", "7855")],
  [/\b(?:nurse)\b/, ["3255", "3256", "3258", "3500"]],
  [/\b(?:school ?teacher|teacher)\b/, ["2300", "2310", "2320", "2330", "2360"]],
  [/\b(?:educator|works? in education|education worker)\b/, startsWith("EDU-")],
  [/\b(?:office|administrative|clerical) (?:worker|job|work|employee)/, startsWith("OFF-")],
  [/\b(?:manual|physical) (?:worker|job|work|laborer|labor)/, startsWith("CON-", "EXT-", "PRD-", "TRN-", "FFF-")],
  [/\bconstruction (?:worker|job)/, startsWith("CON-")],
  [/\bfactory worker\b/, startsWith("PRD-")],
  [/\bengineer\b/, startsWith("13", "ENG-").filter((code) => code >= "1320" && code <= "1530")],
  [/\bscientist\b/, startsWith("SCI-")],
  [/\b(?:sales|retail) (?:worker|job|employee)|\bworks? in (?:sales|retail)\b/, startsWith("SAL-")],
  [/\bfarmer\b/, ["0205"]],
  [/\b(?:physician|doctor)\b/, ["3090", "3100"]],
];

const singular = (word: string) =>
  word.replace(/men$/, "man").replace(/ies$/, "y").replace(/(ss|sh|ch)es$/, "$1").replace(/([^s])s$/, "$1");

/** Single job titles taken from census labels, e.g. "dental hygienist". */
const TITLES = new Map<string, { code: string; exact: boolean }>();
for (const [code, label] of LABELS) {
  const parts = label.replace(/^[A-Z]{3}-/, "").replace(/,? except.*$/i, "").split(/,\s*(?:and\s+)?|\s+and\s+|\s+or\s+/i)
    .map((part) => part.trim().toLowerCase()).filter((part) => part && !/\b(?:other|miscellaneous|including|related)\b/.test(part));
  for (const part of parts) {
    const words = part.split(" ");
    const title = [...words.slice(0, -1), singular(words.at(-1)!)].join(" ");
    if (title.length >= 4 && !TITLES.has(title)) TITLES.set(title, { code, exact: parts.length === 1 });
  }
}
const ORDERED_TITLES = [...TITLES].sort((a, b) => b[0].length - a[0].length);

/**
 * Census codes for a job. `exact` is false when the census group also holds
 * other jobs: the count is then only an upper limit.
 */
export function matchOccupation(term: string): { codes: string[]; exact: boolean } | null {
  const text = term.toLowerCase();
  for (const [title, entry] of ORDERED_TITLES) {
    if (title.includes(" ") && new RegExp(`\\b${title}s?\\b`).test(text)) return { codes: [entry.code], exact: entry.exact };
  }
  for (const [pattern, codes] of BROAD) if (pattern.test(text)) return { codes, exact: true };
  for (const [title, entry] of ORDERED_TITLES) {
    if (!title.includes(" ") && new RegExp(`\\b${title}s?\\b`).test(text)) return { codes: [entry.code], exact: entry.exact };
  }
  return null;
}

const JOB_CONTEXT = /(?:\byear[- ]old|\bworks? as|\bworked as|\bworking as|\bemployed as|\bjob as|\b(?:he|she|patient|they) (?:is|was|are)|\bretired|\bformer|\blocal)\s+(?:an?\s+)?(?=((?:[\w-]+\s+){0,3}[\w-]+))/g;

/** The patient's job when the wording makes it clear. Clinicians named in passing are ignored. */
export function findOccupations(text: string): string[] {
  const found: string[] = [];
  for (const context of text.toLowerCase().matchAll(JOB_CONTEXT)) {
    const title = ORDERED_TITLES.find(([name]) => new RegExp(`\\b${name}\\b`).test(context[1]!))?.[0];
    if (title && !found.includes(title)) found.push(title);
  }
  return found;
}
