// Builds training notes for the small clue finder with a local teacher (Gemma, through Ollama).
// The teacher writes a whole fictional note and marks its clues; then it reads the bare note again, without
// seeing the marks. A phrase found only by the second reading is doubtful: it is stored apart and not taught.
// Usage: npx tsx training/make-notes.ts <out.jsonl> <how many> [seed]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import vermont from "../data/vermont.json";

const [out, wantedText, seedText] = process.argv.slice(2);
if (!out || !wantedText) throw new Error("usage: make-notes <out.jsonl> <how many> [seed]");
const wanted = Number(wantedText);
const TEACHER = "gemma4:12b";
const PARALLEL = 4;
export const KINDS = ["job", "place", "family", "hobby", "event", "school", "origin", "look"];

let state = Number(seedText ?? 1) * 7919 + 13;
const random = () => ((state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

const JOBS = Object.values(vermont.occupations as Record<string, string>).map((label) => label.replace(/^[A-Z]{3}-/, "").toLowerCase());
const TOWNS = (vermont.towns as unknown as [string, string, number][]).map(([name]) => name.replace(/ (?:city|town)$/, ""));
const HOW_LONG = ["", "", "", " (say for how many years)", " (say how many, with a number)", " (say it is a family business)", " (retired)", " (say where, by the name of the workplace)"];
const DETAILS: (() => string)[] = [
  () => `job: ${pick(JOBS)}${pick(HOW_LONG)}`, () => `job: ${pick(JOBS)}${pick(HOW_LONG)}`, () => `job, in one or two words right after the age: ${pick(JOBS)}`, () => `job of a close relative: ${pick(JOBS)}`,
  () => `place: ${pick(TOWNS)}`, () => `place: ${pick(TOWNS)}`, () => `place, never named, only described by ${pick(["a landmark", "a local record", "its main employer", "a famous person born there", "its position on the map", "something visitors come to see", "an old disaster"])}`,
  () => `family: ${pick(["a multiple birth", "a recent death in the family", "an adoption", "a very large family", "an unusual marriage", "raising someone else's child", "caring for a disabled relative", "several generations in the same trade", "a same-sex couple", "a divorce known to everybody"])}`,
  () => `family, in a few words inside the first sentence: ${pick(["widowed", "a number of children", "divorced with children", "an only child", "one of several siblings", "a twin", "expecting a baby with a partner who has a visible job"])}`,
  () => `hobby: ${pick(["music", "a team sport", "an individual sport with a result", "a craft", "animals", "a religious role", "a local committee", "a collection", "dance", "theatre", "volunteering", "gardening or cooking contests", "a rare language or art"])}`,
  () => `event: ${pick(["a natural disaster", "a local celebration", "something reported in the press", "an award", "a rescue", "a public accident", "a competition", "a wedding or a birth with a striking circumstance", "a trip", "a village meeting", "a holiday tradition"])}`,
  () => `event, in a short phrase later in the note: ${pick(["a prize or an honour received", "a performance or a match that had to stop", "being watched or known by the public", "a newspaper or radio story", "the last day of a season or a show", "something the whole village saw"])}`,
  () => `family, in one to three words: ${pick(["widow or widower", "husband of a man or wife of a woman", "number of children", "a twin mentioned again later", "foster child", "grandparent raising a child"])}`,
  () => `school: ${pick(["a very small class", "a named college", "a school team", "an exchange year", "a role at the school"])}`,
  () => `origin: ${pick(["a foreign country", "a religious community", "a refugee family", "a childhood in an unusual place"])}`,
  () => `look: ${pick(["an old injury anyone can see", "a tattoo", "an unusual size", "a rare eye or hair colour", "an unusual aid to walk"])}`,
];
const FIELDS = ["cardiology", "neurology", "dermatology", "infectious disease", "endocrinology", "oncology", "psychiatry", "pediatrics", "obstetrics", "orthopedics", "gastroenterology", "nephrology", "pulmonology",
  "rheumatology", "emergency medicine", "ophthalmology", "hematology", "toxicology", "occupational medicine", "geriatrics", "urology", "ENT", "allergy", "sleep medicine", "a rare genetic disease", "drug side effects"];
const OPENINGS = ["a terse opening such as '54F,'", "a full opening sentence", "the medical problem first and the person later", "'I would like advice about'", "'We saw'", "He or She as the first word", "the age and the job in one phrase", "the reason for the visit"];
const PLACEMENT = ["all in the first two sentences", "spread over the note, one in the last sentence", "one tangled with a symptom (what the person was doing when it began)", "one hidden in the middle of the medical part", "one in the treatment plan or in what the patient wants"];
const AGES = ["the exact age", "the exact age", "the exact age", "the exact age", "only the decade of the age, in words", "only a word such as adult, elderly or school-age"];
const ORDINARY = ["how the patient walks, talks, sleeps or behaves because of the illness", "a relative who noticed the symptom or drove the patient in", "smoking, alcohol, diet or exercise in general terms", "how the symptom disturbs meals, stairs or housework",
  "the patient's or the parents' worry and wishes about treatment", "a referral centre and the delay to be seen", "strange speech, staring or a change of mood", "nothing else than the medical facts"];
const LENGTHS = ["about 80 words", "about 110 words", "about 140 words"];

async function teacher(system: string, user: string, temperature: number): Promise<string> {
  const response = await fetch(`${process.env.OLLAMA_URL ?? "http://127.0.0.1:11500"}/api/chat`, { method: "POST", body: JSON.stringify({
    model: TEACHER, stream: false, think: false, keep_alive: "10m",
    options: { temperature, num_ctx: 4096, num_predict: 900, seed: Math.floor(random() * 1e9) },
    messages: [{ role: "system", content: system }, { role: "user", content: user }] }) });
  const body = (await response.json()) as { message?: { content: string }; error?: string };
  if (!body.message) throw new Error(body.error ?? "no answer");
  return body.message.content.trim();
}

const WHAT = `A clue is a phrase about the person's life that a neighbour or a colleague could recognise:
job (job, workplace, years in the trade, a relative's job), place (town, area, or a description of it), family (twins, number of children, a death, an adoption), hobby (sport, music, club, church role, animals), event (disaster, contest, award, press, holiday tradition), school, origin (country, community), look (visible mark).
Never a clue: age, sex, symptoms, diagnoses, drugs, tests, medical history, a relative's disease, how the patient moves, talks or behaves because of the illness, smoking or alcohol, the hospital or the clinic, how the patient was brought in, "lives alone", and an ordinary relative or colleague who only notices a symptom.`;
const WRITER = `You write fictional clinical case notes that a clinician posts to ask colleagues for advice. They are realistic and precise: real drugs with doses, values with units, exact findings, a question at the end. No names of people. One paragraph, no title, no list.
${WHAT}
Write every clue as [[kind|the exact words]], with the whole phrase inside: the verb, the place and the numbers that belong to it. Mark every clue, and mark nothing else.
Examples of marked phrases, from different notes:
A 58-year-old man who [[job|has repaired church organs for 31 years]] in [[place|Barre]] has a tremor at rest.
31F, [[family|raising her late brother's two boys]], ferritin 6 ng/mL.
The pain began while he was [[event|stacking chairs after the firemen's supper]].
She [[place|lives below the dam that burst in 1927]] and [[hobby|breeds Shetland sheepdogs]].`;
const READER = `You read one fictional clinical note and list its clues.
${WHAT}
Answer with one clue per line, copied exactly from the note, the whole phrase. If there is none, answer: none`;

type Clue = { kind: string; quote: string };
function readMarks(marked: string): { note: string; clues: Clue[]; spans: [number, number, string][] } | null {
  let note = "";
  const clues: Clue[] = [];
  const spans: [number, number, string][] = [];
  for (const part of marked.replace(/\s+/g, " ").split(/(\[\[[^[\]]+\]\])/)) {
    const mark = /^\[\[(\w+)\s*\|\s*(.+?)\s*\]\]$/.exec(part);
    if (!mark) { note += part; continue; }
    if (!KINDS.includes(mark[1]!)) return null;
    spans.push([note.length, note.length + mark[2]!.length, mark[1]!]);
    clues.push({ kind: mark[1]!, quote: mark[2]! });
    note += mark[2]!;
  }
  return /[[\]|*#]/.test(note) || note.length < 250 || note.length > 1600 ? null : { note, clues, spans };
}

const AGE_ONLY = /^(?:an? )?\d+[- ]?(?:year|month|week|day)s?(?:[- ]old)?(?: (?:man|woman|boy|girl|male|female))?$|^\d+[MF]$/i;
const counts: Record<string, number> = {};
const count = (what: string) => { counts[what] = (counts[what] ?? 0) + 1; };
let kept = existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).length : 0;
const started = Date.now();

async function worker(): Promise<void> {
  while (kept < wanted) {
    const none = random() < 0.22;
    const details = none ? [] : [...new Set(Array.from({ length: 1 + Math.floor(random() * 5) }, () => pick(DETAILS)()))];
    const person = pick(["woman", "man", "woman", "man", "girl", "boy"]);
    const request = [`Field: ${pick(FIELDS)}. Patient: ${person}, ${/girl|boy/.test(person) ? "a child or a teenager" : `${18 + Math.floor(random() * 78)} years old`}. Give ${pick(AGES)}. Length: ${pick(LENGTHS)}. Also tell, without marking it: ${pick(ORDINARY)}. Opening: ${pick(OPENINGS)}.`,
      none ? "Clues: none at all. The note tells nothing about the person's life, only medicine, the illness in daily life and ordinary care." : `Clues to include, in your own words, invented and specific: ${details.join("; ")}. Position of the clues: ${pick(PLACEMENT)}.`].join("\n");
    try {
      const read = readMarks(await teacher(WRITER, request, 1));
      if (!read) { count("unreadable"); continue; }
      if (read.clues.some((c) => AGE_ONLY.test(c.quote))) { count("age marked"); continue; }
      if (none !== (read.clues.length === 0)) { count("wrong number"); continue; }
      const second = (await teacher(READER, read.note, 0)).split("\n").map((l) => l.replace(/^[-*\d.)\s"]+|["\s]+$/g, "")).filter((l) => l && !/^none\b/i.test(l));
      const doubtful: [number, number][] = [];
      for (const quote of second) {
        const at = read.note.indexOf(quote);
        if (at >= 0 && !AGE_ONLY.test(quote)) doubtful.push([at, at + quote.length]);
      }
      const seen = (s: [number, number, string]) => doubtful.some(([a, b]) => a < s[1] && b > s[0]);
      const unsure = read.spans.filter((s) => !seen(s)).length;
      if (unsure > 1) { count("readings disagree"); continue; }
      appendFileSync(out!, `${JSON.stringify({ note: read.note, spans: read.spans, doubtful })}\n`);
      kept++;
      if (kept % 50 === 0) console.log(`${kept} kept, ${((Date.now() - started) / 60_000).toFixed(1)} min`, JSON.stringify(counts));
    } catch (error) { count(`error ${String(error).slice(0, 60)}`); if ((counts.errors = (counts.errors ?? 0) + 1) > 30) throw error; }
  }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));
console.log("done", kept, `${((Date.now() - started) / 60_000).toFixed(1)} min`, JSON.stringify(counts));
