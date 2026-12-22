// Builds training examples for the small rewriting model with a local teacher (Gemma, through Ollama).
// The teacher writes fictional sentences and rewrites them; plain code keeps only the rewrites that pass every check.
// Usage: npx tsx training/make-examples.ts <out.jsonl> <how many> [seed]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import vermont from "../data/vermont.json";
import { checkEdit } from "../src/engine/guard";
import type { Fact } from "../src/engine/types";
import { REWRITE_PROMPT, rewriteInput, stillTold } from "../src/engine/rewrite";

const [out, wantedText, seedText] = process.argv.slice(2);
if (!out || !wantedText) throw new Error("usage: make-examples <out.jsonl> <how many> [seed]");
const wanted = Number(wantedText);
const TEACHER = "gemma4:12b";
const PARALLEL = 4;

let state = Number(seedText ?? 1) * 7919 + 13;
const random = () => ((state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

const OCCUPATIONS = Object.values(vermont.occupations as Record<string, string>).map((label) => label.replace(/^[A-Z]{3}-/, "").toLowerCase());
const TOWNS = (vermont.towns as unknown as [string, string, number][]).map(([name]) => name.replace(/ (?:city|town)$/, ""));
const DETAILS: (() => string)[] = [
  () => `job: ${pick(OCCUPATIONS)}`, () => `job: ${pick(OCCUPATIONS)}`, () => `lives in ${pick(TOWNS)}`, () => `works in ${pick(TOWNS)}`,
  () => pick(["a twin", "mother or father of triplets", "widowed last winter", "adopted", "cares for a disabled brother", "youngest of nine", "married to a town official", "single parent of four", "raised by grandparents"]),
  () => pick(["sings in a choir", "races sled dogs", "plays the bagpipes", "coaches a youth team", "keeps bees", "restores old tractors", "rows competitively", "performs in a circus group", "judges dog shows", "runs ultramarathons", "carves ice sculptures", "volunteers as a firefighter"]),
  () => pick(["hurt during a flood", "fainted at a parade", "was in the local newspaper", "won a national award", "survived a barn fire", "was on a rescued ferry", "met the governor last month", "fell at a town festival", "was in a bus crash reported on television"]),
  () => pick(["moved from Iceland", "came as a refugee from Bhutan", "exchange student from Chile", "member of a small religious community", "served on a submarine", "born on a ship"]),
  () => pick(["has a missing finger", "is unusually tall", "has a facial tattoo", "uses a hand-built wheelchair", "has one blue and one brown eye"]),
];
const ADULT_AGE = () => `${18 + Math.floor(random() * 78)} years old`;
const CHILD_AGE = () => pick([() => `${2 + Math.floor(random() * 16)} years old`, () => `${2 + Math.floor(random() * 16)} years old`, () => `${2 + Math.floor(random() * 21)} months old`, () => `${1 + Math.floor(random() * 6)} weeks old`])();
const CHILD_DETAILS: (() => string)[] = [
  () => `the parents work as ${pick(OCCUPATIONS)}`, () => `lives in ${pick(TOWNS)}`, () => `goes to a small school in ${pick(TOWNS)}`,
  () => pick(["a twin", "a triplet", "adopted from abroad", "lives with grandparents", "youngest of eight", "in foster care"]),
  () => pick(["was hurt during a flood", "was in the local newspaper", "was on a school bus that crashed", "fell ill at a town festival", "was rescued from a frozen lake"]),
];

function profile(): string {
  const child = random() < 0.2;
  const details = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(child ? CHILD_DETAILS : DETAILS)());
  if (child || random() < 0.6) details.unshift((child ? CHILD_AGE : ADULT_AGE)());
  return `${child ? pick(["girl", "boy"]) : pick(["woman", "man"])}; personal details: ${[...new Set(details)].join("; ")}`;
}
const FIELDS = ["cardiology", "neurology", "dermatology", "infectious disease", "endocrinology", "oncology", "psychiatry", "pediatrics", "obstetrics", "orthopedics", "gastroenterology",
  "nephrology", "pulmonology", "rheumatology", "emergency medicine", "ophthalmology", "hematology", "toxicology", "occupational medicine", "geriatrics", "urology", "ENT", "allergy", "sleep medicine"];
const CONTENT = ["symptoms with their timing", "a drug with its dose", "a lab value with its unit", "an imaging finding with a side", "a finding that is absent (no, without, denies)", "a procedure and its result",
  "an exposure that explains the illness", "a relative's disease", "how a sign shows in daily life", "a treatment that was stopped", "a delay between two medical events", "a suspected diagnosis",
  "a symptom that interrupted the hobby or the job", "a symptom first noticed by someone close", "what the patient wants or refuses"];
const STYLES = ["a complete, formal sentence", "short telegraphic clinic notes", "a conversational sentence to a colleague", "a long sentence with two clauses", "an abbreviated opening line such as '54F, ...'",
  "a story-like sentence where the personal details and the illness are tangled together", "a sentence that hints at the personal details without naming them"];

type Draft = { sentence: string; details: string[]; medical: string };

async function teacher(system: string, user: string, temperature: number): Promise<string> {
  const response = await fetch(`${process.env.OLLAMA_URL ?? "http://127.0.0.1:11434"}/api/chat`, { method: "POST", body: JSON.stringify({
    model: TEACHER, stream: false, think: false, keep_alive: "10m",
    options: { temperature, num_ctx: 4096, num_predict: 1500, seed: Math.floor(random() * 1e9) },
    messages: [{ role: "system", content: system }, { role: "user", content: user }] }) });
  const body = (await response.json()) as { message?: { content: string }; error?: string };
  if (!body.message) throw new Error(body.error ?? "no answer");
  return body.message.content.trim();
}

const WRITER = `You write single sentences from fictional medical case notes, varied and realistic, the way clinicians really write. For each numbered request write one sentence that contains the personal details and precise medical content: name real drugs with doses, real tests with values and units, exact findings. Say the personal details in your own words, sometimes only hinted. No patient names.
Put every phrase that says who the person is (age, job, place, family, hobby, event, origin, visible mark) between double square brackets. Never put a symptom, a drug, a test or a diagnosis between brackets.
Answer with one numbered line per request and nothing else. Examples of lines:
1. [[58-year-old]] man who [[repairs church organs]] in [[Barre]], with a tremor of the right hand at rest and no bradykinesia.
2. [[31F]], [[mother of twins]], ferritin 6 ng/mL, started ferrous sulfate 325 mg every other day.
3. Since [[the barge accident]] he has woken twice a night with palpitations, and propranolol 20 mg did not help.
4. Her [[older sister, a judge in Stowe]], had the same rash after amoxicillin.
5. [[The night the river took the lower bridge]] she had been [[carrying sandbags with her crew]] for six hours, and the chest pain began then.
6. He had to [[stop in the middle of the second reel]], because his left calf cramped after ten minutes.`;

async function drafts(): Promise<Draft[]> {
  const specs = Array.from({ length: 6 }, (_, i) => `${i + 1}. ${pick(FIELDS)}; ${profile()}; medical content: ${pick(CONTENT)}; style: ${pick(STYLES)}`);
  return (await teacher(WRITER, specs.join("\n"), 1)).split("\n").flatMap((line) => {
    const marked = line.replace(/^\s*\d+[.)]\s*/, "").trim();
    const details = [...marked.matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]!.trim());
    const sentence = marked.replace(/\[\[|\]\]/g, "");
    const medical = marked.replace(/\[\[.+?\]\]/g, " ");
    return details.length > 0 && !/[[\]]/.test(sentence) && sentence.length > 40 && sentence.length < 420 && medical.trim().length > 25 ? [{ sentence, details, medical }] : [];
  });
}

const JUDGE = `You compare a sentence of a medical note with its rewritten version. Personal details (age, job, place, family, hobby, event, origin, looks) are meant to become vaguer or to disappear: never object to that. Answer with one word.
yes: every medical statement is still there with the same meaning and about the same person, nothing was added, and the rewrite is a natural sentence or clinic note.
no: something medical was lost, changed, moved to another person or invented, a personal fact was invented, or the rewrite still gives an exact job, town, event or hobby.`;

/** Share of the medical words that the rewrite still holds. */
function wordsKept(medical: string, text: string): number {
  const words = medical.toLowerCase().match(/[a-z]{5,}/g) ?? [];
  const lower = text.toLowerCase();
  return words.length === 0 ? 1 : words.filter((word) => lower.includes(word.slice(0, 5))).length / words.length;
}

const counts: Record<string, number> = {};
const count = (what: string) => { counts[what] = (counts[what] ?? 0) + 1; };
let kept = existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).length : 0;
const started = Date.now();
let reported = kept;

async function worker(): Promise<void> {
  while (kept < wanted) {
    let batch: Draft[];
    try { batch = await drafts(); } catch { count("unreadable batch"); continue; }
    for (const { sentence, details, medical } of batch) {
      count("sentences");
      const facts: Fact[] = [{ id: "m", sentence: 1, quote: medical, category: "symptom", essential: true, mustKeep: [] }];
      const input = rewriteInput(sentence, details);
      const text = (await teacher(REWRITE_PROMPT, input, 0.3)).replace(/^Answer:\s*/i, "");
      if (details.some((quote) => stillTold(quote, text))) { count("detail left"); continue; }
      if (wordsKept(medical, text) < 0.75) { count("medical words lost"); continue; }
      const vetoes = checkEdit(sentence, text, facts, details);
      if (vetoes.length > 0) { count("refused by code"); if (process.env.SHOW) console.log("CODE", vetoes.join("; "), "\n  ", sentence, "\n  ", text); continue; }
      if (!/^yes/i.test(await teacher(JUDGE, `Original: ${sentence}\nRewritten: ${text}`, 0))) { count("refused by teacher"); if (process.env.SHOW) console.log("TEACHER\n  ", sentence, "\n  ", text); continue; }
      appendFileSync(out!, `${JSON.stringify({ sentence, details, text })}\n`);
      kept++;
      if (kept - reported >= 100) { reported = kept; console.log(`${kept} kept, ${((Date.now() - started) / 60_000).toFixed(1)} min`, JSON.stringify(counts)); }
    }
  }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));
console.log("done", kept, `${((Date.now() - started) / 60_000).toFixed(1)} min`, JSON.stringify(counts));
