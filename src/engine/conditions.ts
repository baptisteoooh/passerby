import table from "../../data/conditions.json";

type Row = [per100k: number | null, scope: string | null, orphaCode: string];
const CONDITIONS = table.conditions as unknown as Record<string, Row>;

/**
 * Frequent diagnoses that do not single anyone out in a large group. They are
 * listed by name only: no rate is claimed, and they never change a count.
 */
const COMMON = new Set([
  "migraine", "hypertension", "high blood pressure", "asthma", "type 2 diabetes", "type 2 diabetes mellitus", "diabetes",
  "diabetes mellitus", "obesity", "depression", "major depressive disorder", "anxiety", "generalized anxiety disorder",
  "hypothyroidism", "osteoarthritis", "knee osteoarthritis", "hyperlipidemia", "dyslipidemia", "high cholesterol", "hypercholesterolemia",
  "gastroesophageal reflux", "gastroesophageal reflux disease", "gerd", "reflux", "back pain", "low back pain", "eczema",
  "atopic dermatitis", "seasonal allergies", "allergic rhinitis", "hay fever", "influenza", "flu", "common cold", "covid-19",
  "pneumonia", "community-acquired pneumonia", "bronchitis", "acute bronchitis", "sinusitis", "acute sinusitis", "otitis media",
  "acute otitis media", "pharyngitis", "strep throat", "urinary tract infection", "cystitis", "uncomplicated cystitis", "insomnia",
  "anemia", "iron deficiency anemia", "iron deficiency", "copd", "chronic obstructive pulmonary disease", "coronary artery disease",
  "atrial fibrillation", "osteoporosis", "gout", "irritable bowel syndrome", "constipation", "gastroenteritis", "viral gastroenteritis",
  "tension headache", "plantar fasciitis", "pneumothorax", "spontaneous pneumothorax", "primary spontaneous pneumothorax",
  "recurrent pneumothorax", "impulse control disorder", "kidney stones", "nephrolithiasis", "appendicitis", "cholecystitis", "diverticulitis",
  "deep vein thrombosis", "primary aldosteronism", "hyperaldosteronism", "pulmonary embolism", "heart failure", "stroke", "concussion", "fracture", "sciatica", "lyme disease", "cataract", "glaucoma", "carpal tunnel syndrome", "psoriasis", "acne", "shingles", "cellulitis", "ankle sprain",
]);

const ALIASES: Record<string, string> = {
  als: "amyotrophic lateral sclerosis",
  "lou gehrig's disease": "amyotrophic lateral sclerosis",
  "huntington's disease": "huntington disease",
  "wilson's disease": "wilson disease",
  "addison's disease": "addison disease",
  "behcet's disease": "behcet disease",
  "cushing's disease": "cushing disease",
  "fabry's disease": "fabry disease",
  "gaucher's disease": "gaucher disease",
  scleroderma: "systemic sclerosis",
  "wegener granulomatosis": "granulomatosis with polyangiitis",
  "sickle cell disease": "sickle cell anemia",
  narcolepsy: "narcolepsy type 1",
};

const QUALIFIERS = /^(?:(?:mild|moderate|severe|chronic|acute|essential|recurrent|seropositive|generalized|uncomplicated|known|suspected|probable|possible|likely|newly diagnosed|a|an|the|history of)\s+)+/;

const normalize = (name: string) =>
  name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

const BY_NAME = new Map(Object.entries(CONDITIONS).map(([name, row]) => [normalize(name), { name, row }]));

export type ConditionInfo =
  | { type: "rated"; name: string; per100k: number; scope: string; orphaCode: string }
  | { type: "common"; name: string }
  /** `listed`: Orphanet knows it as a rare disease, without a usable rate. */
  | { type: "unrated"; name: string; listed: boolean };

/**
 * Whole names only. A match inside a longer name would give a rare subtype the
 * rate of the common form: neurosarcoidosis is not sarcoidosis.
 */
export function lookupCondition(term: string): ConditionInfo {
  const full = normalize(term);
  const head = full.replace(/\s*[,(;].*$/, "");
  for (const text of [full, head, head.replace(QUALIFIERS, "")]) {
    if (COMMON.has(text)) return { type: "common", name: term };
    const match = BY_NAME.get(ALIASES[text] ?? text);
    if (!match) continue;
    const [per100k, scope, orphaCode] = match.row;
    return per100k === null ? { type: "unrated", name: match.name, listed: true } : { type: "rated", name: match.name, per100k, scope: scope!, orphaCode };
  }
  return { type: "unrated", name: term, listed: false };
}

const SEARCHABLE = [...BY_NAME.keys(), ...Object.keys(ALIASES)].filter((name) => name.length >= 6).sort((a, b) => b.length - a.length);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Rare disease names written in a sentence, used by the code survey. */
export function findConditions(text: string): string[] {
  const lower = normalize(text);
  const found: string[] = [];
  for (const name of SEARCHABLE) {
    if (lower.includes(name) && new RegExp(`(?<![\\w-])${escape(name)}(?![\\w-])`).test(lower)
      && !found.some((longer) => longer.includes(name))) found.push(name);
  }
  return found;
}
