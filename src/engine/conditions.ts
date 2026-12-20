import table from "../../data/conditions.json";

type Row = [per100k: number, scope: string, orphaCode: string];
const CONDITIONS = table.conditions as unknown as Record<string, Row>;

/**
 * Frequent diagnoses that do not single anyone out in a large group. They are
 * listed by name only: no rate is claimed, and they never enlarge a count.
 */
const COMMON = [
  "migraine", "hypertension", "high blood pressure", "asthma", "type 2 diabetes", "diabetes", "obesity",
  "depression", "anxiety", "hypothyroidism", "osteoarthritis", "hyperlipidemia", "high cholesterol",
  "gastroesophageal reflux", "reflux", "back pain", "eczema", "seasonal allergies", "allergic rhinitis",
  "influenza", "pneumonia", "urinary tract infection", "insomnia", "anemia", "copd",
];

const ALIASES: Record<string, string> = {
  als: "amyotrophic lateral sclerosis",
  "lou gehrig's disease": "amyotrophic lateral sclerosis",
  "huntington's disease": "huntington disease",
  "wilson's disease": "wilson disease",
  "addison's disease": "addison disease",
  "behcet's disease": "behcet disease",
  "cushing's disease": "cushing disease",
  scleroderma: "systemic sclerosis",
  "guillain-barre": "guillain-barre syndrome",
  "wegener granulomatosis": "granulomatosis with polyangiitis",
  "sickle cell disease": "sickle cell anemia",
  narcolepsy: "narcolepsy type 1",
};

const normalize = (name: string) =>
  name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/’/g, "'").replace(/\s+/g, " ").trim();

const BY_NAME = new Map(Object.entries(CONDITIONS).map(([name, row]) => [normalize(name), { name, row }]));

export type ConditionInfo =
  | { type: "rated"; name: string; per100k: number; scope: string; orphaCode: string }
  | { type: "common"; name: string }
  | { type: "unrated"; name: string };

export function lookupCondition(term: string): ConditionInfo {
  const text = normalize(term);
  const exact = BY_NAME.get(ALIASES[text] ?? text);
  const inside = exact ?? longestInside(text);
  if (inside) {
    const [per100k, scope, orphaCode] = inside.row;
    return { type: "rated", name: inside.name, per100k, scope, orphaCode };
  }
  // Whole name only: "occupational asthma" is far rarer than "asthma".
  if (COMMON.includes(text.replace(/^(?:(?:mild|moderate|chronic|essential|history of|a history of)\s+)+/, ""))) return { type: "common", name: term };
  return { type: "unrated", name: term };
}

const NAMES = [...BY_NAME.keys()].filter((name) => name.length >= 6).sort((a, b) => b.length - a.length);
const LONG_ALIASES = Object.keys(ALIASES).filter((name) => name.length >= 6);

function longestInside(text: string) {
  const alias = LONG_ALIASES.find((name) => text.includes(name));
  if (alias) return BY_NAME.get(ALIASES[alias]!);
  const name = NAMES.find((candidate) => text.includes(candidate));
  return name ? BY_NAME.get(name) : undefined;
}

/** Rated disease names written in a sentence, used by the code survey. */
export function findConditions(text: string): string[] {
  const lower = normalize(text);
  const found: string[] = [];
  for (const name of [...LONG_ALIASES, ...NAMES]) {
    if (lower.includes(name) && new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower)
      && !found.some((longer) => longer.includes(name))) found.push(name);
  }
  return found;
}
