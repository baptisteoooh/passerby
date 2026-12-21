import vermont from "../../data/vermont.json";

const LABELS = Object.entries(vermont.occupations as Record<string, string>);

const group = (...prefixes: string[]) =>
  LABELS.filter(([code, label]) => prefixes.some((p) => label.startsWith(p) || code === p)).map(([code]) => code);

const singular = (word: string) =>
  word.replace(/men$/, "man").replace(/ies$/, "y").replace(/(ss|sh|ch)es$/, "$1").replace(/([^s])s$/, "$1");
const singularTitle = (title: string) => {
  const words = title.toLowerCase().split(" ");
  return [...words.slice(0, -1), singular(words.at(-1)!)].join(" ");
};

/** Census groups that hold a single job: "Dental Hygienists", "Bakers". */
const SINGLE_JOBS = new Map<string, string[]>(LABELS
  .map(([code, label]) => [label.replace(/^[A-Z]{3}-/, ""), code] as const)
  .filter(([title]) => !/,|\band\b|\bor\b|\bother\b|\bmiscellaneous\b|\bexcept\b|\//i.test(title))
  .map(([title, code]) => [singularTitle(title), [code]]));

/** Everyday words that are as broad as the census group they point to. */
const EVERYDAY: [RegExp, string[]][] = [
  [/^(?:health ?care|medical|hospital|clinical|health)(?: (?:worker|professional|staff|provider|employee|field|sector|setting))?$/, group("MED-", "HLS-")],
  [/^(?:food|food[- ](?:service|industry|preparation|production|related work)|the food industry)(?: worker| employee)?$/, group("EAT-", "7800", "7810", "7830", "7840", "7850", "7855")],
  [/^(?:agriculture|agricultural work|farming)$/, ["0205", ...group("FFF-")]],
  [/^(?:agricultural|farm) worker$/, ["0205", ...group("FFF-")]],
  [/^(?:education|educator|education worker|school employee)$/, group("EDU-")],
  [/^(?:education|school|educational) (?:administration|administrator|management|leadership)$/, ["0230", ...group("EDU-")]],
  [/^(?:office|administrative|clerical) (?:worker|job|work|employee)$/, group("OFF-")],
  [/^(?:manual|physical) (?:worker|job|work|laborer|labor)$|^manual trade$/, group("CON-", "EXT-", "PRD-", "TRN-", "FFF-", "RPR-")],
  [/^construction(?: worker| job| work)?$/, group("CON-")],
  [/^(?:manufacturing|factory)(?: worker| job| work)?$/, group("PRD-")],
  [/^(?:sales|retail)(?: worker| job| work| employee)?$/, group("SAL-")],
  [/^nurse$/, ["3255", "3256", "3258", "3500"]],
  [/^(?:school ?)?teacher$/, ["2300", "2310", "2320", "2330", "2360"]],
  [/^engineer$/, group("ENG-").filter((code) => code >= "1320" && code <= "1530")],
  [/^scientist$/, group("SCI-")],
  [/^(?:physician|doctor)$/, ["3090", "3100"]],
  [/^farmer$/, ["0205"]],
  [/^(?:waiter|waitress)$/, ["4110"]],
  [/^(?:hairdresser|hairstylist)$/, ["4510"]],
  [/^accountant$/, ["0800"]],
  [/^(?:janitor|custodian)$/, ["4220"]],
  [/^plumber$/, ["6442"]],
  [/^welder$/, ["8140"]],
  [/^truck driver$/, ["9130"]],
  [/^(?:car )?mechanic$/, group("7200", "7210", "7220")],
  [/^secretary$/, group("5710", "5720", "5730", "5740")],
  [/^police officer$/, ["3870"]],
];

const PREFIX = /^(?:(?:an?|the|is|was|works?|worked|working|employed|retired|former|local|full[- ]time|part[- ]time|in|as|with|job|for)\s+)+/;

/**
 * Census codes for a job, or null when no census group matches the whole term.
 * "School nurse" is null: counting all nurses would make the group look larger.
 */
export function matchOccupation(term: string): string[] | null {
  const title = term.toLowerCase().replace(/\s*\(.*$/, "").replace(/[.,;]+$/, "").trim().replace(PREFIX, "");
  return SINGLE_JOBS.get(title) ?? SINGLE_JOBS.get(singularTitle(title)) ?? EVERYDAY.find(([pattern]) => pattern.test(title))?.[1] ?? null;
}

/** Words that name a job somewhere in the census labels; only used to notice that a job is mentioned. */
const JOB_WORDS = new Set(LABELS.flatMap(([, label]) => label.replace(/^[A-Z]{3}-/, "").toLowerCase().split(/[^a-z-]+/).map(singular))
  .filter((word) => /(?:er|or|ist|ian|man|ant|yst|ner|nurse|chef|cook|clergy|judge|aide|pilot|guard|host|coach|scout|tutor|clerk|surgeon)$/.test(word)
    && word.length >= 4 && !["other", "later", "under", "order", "water", "power", "paper", "senior", "major", "motor", "outdoor", "consumer", "computer"].includes(word)));
const JOB_CONTEXT = /(?:\byear[- ]old|\bworks? as|\bworked as|\bworking as|\bemployed as|\bjob as|\b(?:he|she|patient|they) (?:is|was|are)|\bretired|\bformer)\s+(?:an?\s+)?(?=((?:[\w-]+\s+){0,3}[\w-]+))/g;

/** The patient's job when the wording makes it clear. Clinicians named in passing are ignored. */
export function findOccupations(text: string): string[] {
  const found: string[] = [];
  for (const context of text.toLowerCase().matchAll(JOB_CONTEXT)) {
    const words = context[1]!.split(/\s+/);
    const end = words.findIndex((word) => JOB_WORDS.has(word));
    if (end < 0) continue;
    const start = words.slice(0, end).findLastIndex((word) => /^(?:a|an|the|as|and|who|with|works?|worked|retired|former|woman|man|male|female|local|is|was)$/.test(word)) + 1;
    const title = words.slice(start, end + 1).join(" ");
    if (!found.includes(title)) found.push(title);
  }
  return found;
}
