import { expect, test } from "vitest";
import { checkEdit } from "../src/engine/guard";
import { parseAge } from "../src/engine/ages";
import { broadAge, rewriteSentence, stillTold } from "../src/engine/rewrite";
import type { Fact } from "../src/engine/types";

const fact = (quote: string, ...mustKeep: string[]): Fact =>
  ({ id: "f1", sentence: 1, quote, category: "diagnosis", essential: true, mustKeep });

const dose = "We started pyridostigmine 60 mg three times daily in her left arm.";

test("accepts a generalization that keeps the medicine", () => {
  expect(checkEdit(
    "A 43-year-old dental hygienist has myasthenia gravis.",
    "A woman in her forties has myasthenia gravis.",
    [fact("myasthenia gravis", "myasthenia gravis")], ["dental hygienist"], "female",
  )).toEqual([]);
  expect(checkEdit(dose, "We started pyridostigmine 60 mg 3 times daily in her left arm.", [fact("pyridostigmine", "pyridostigmine")], [])).toEqual([]);
});

test.each([
  ["a dose", dose, "We started pyridostigmine 600 mg three times daily in her left arm."],
  ["a frequency", dose, "We started pyridostigmine 60 mg twice daily in her left arm."],
  ["a side", dose, "We started pyridostigmine 60 mg three times daily in her right arm."],
  ["a negation", "Chest CT showed no thymoma.", "Chest CT showed thymoma."],
  ["a doubt", "Suspected lupus.", "Lupus."],
  ["a delay", "Fever three days after the fall.", "Fever after the fall."],
])("refuses an edit that changes %s", (_, original, edited) => {
  const all = { id: "f", sentence: 1, quote: original, category: "symptom", essential: true, mustKeep: [] };
  expect(checkEdit(original, edited, [all], [])).not.toEqual([]);
});

test("refuses to lose a word the fact needs, or the whole sentence", () => {
  const voice = fact("her voice now faded by the last hymn", "voice");
  const original = "She sings in her church choir, where her voice now faded by the last hymn.";
  expect(checkEdit(original, "She is active in her community.", [voice], ["church choir"])).toEqual(['loses "voice"']);
  expect(checkEdit(original, "", [voice], ["church choir"])).toHaveLength(1);
  expect(checkEdit(original, "Her voice fades with prolonged use.", [voice], ["church choir"])).toEqual([]);
});

test("keeps children in their age group", () => {
  const original = "A five-week-old boy had projectile vomiting.";
  expect(checkEdit(original, "A young child had projectile vomiting.", [], [])).not.toEqual([]);
  expect(checkEdit(original, "A patient had projectile vomiting.", [], [])).not.toEqual([]);
  expect(checkEdit(original, "A four-to-six-week-old boy had projectile vomiting.", [], [])).toEqual([]);
  // One to two months crosses 60 days, a limit that changes care.
  expect(checkEdit(original, "A one-to-two-month-old boy had projectile vomiting.", [], [])).not.toEqual([]);
});

test("refuses invented names and numbers", () => {
  expect(checkEdit("She works at a bakery.", "She works at Lakeside Bakery.", [], ["a bakery"])).not.toEqual([]);
  expect(checkEdit("She has children.", "She has 3 children.", [], [])).not.toEqual([]);
});

test.each([
  ["swapped doses", "She took aspirin 81 mg and metoprolol 25 mg.", "She took aspirin 25 mg and metoprolol 81 mg."],
  ["a moved negation", "He had chest pain but no fever.", "He had fever but no chest pain."],
  ["a compound unit", "Creatinine was 3.8 mg/dL.", "Creatinine was 3.8 mg/L."],
  ["a comparator", "Platelets were below 50.", "Platelets were above 50."],
  ["a reversal", "Warfarin was stopped.", "Warfarin was started."],
  ["a number word", "He had fifteen seizures.", "He had fifty seizures."],
  ["a deleted value", "Potassium was 2.9 mmol/L.", ""],
])("red team: refuses %s", (_, original, edited) => {
  expect(checkEdit(original, edited, [], [])).not.toEqual([]);
});

test("words that only look like limits or values are not vetoed", () => {
  expect(checkEdit("He came home from over there.", "He came home.", [], ["over there"])).toEqual([]);
  expect(checkEdit("He is 231 cm tall.", "He is very tall.", [{ id: "f", sentence: 1, quote: "231 cm tall", category: "measurement", essential: false, mustKeep: ["cm"] }], ["231 cm tall"])).toEqual([]);
});

test("plain counts outside the medicine may be broadened, doses may not", () => {
  expect(checkEdit("A mother of three gave birth.", "A mother gave birth.", [], [])).toEqual([]);
  expect(checkEdit("Potassium was 2.9 mmol/L.", "Potassium was low.", [], [])).not.toEqual([]);
  const symptom: any = { id: "f", sentence: 1, quote: "three weeks of cough", category: "symptom", essential: true, mustKeep: [] };
  expect(checkEdit("She had three weeks of cough.", "She had a cough.", [symptom], [])).not.toEqual([]);
});

test("identifying words kept as they were do not count as a new side", () => {
  const injury = "missing the tips of two fingers on the left hand";
  expect(checkEdit(`He is ${injury} from an old evaporator accident.`, `He is ${injury} from an old injury.`, [], [injury, "evaporator accident"])).toEqual([]);
});

test("ages: a range must hold the real age, and the age never just disappears", () => {
  expect(checkEdit("A 61-year-old man has alkaptonuria.", "A man in his sixties has alkaptonuria.", [], [])).toEqual([]);
  expect(checkEdit("A 19-year-old man fell.", "A man in his twenties fell.", [], [])).not.toEqual([]);
  expect(checkEdit("A 36-year-old woman fell.", "A woman fell.", [], [])).not.toEqual([]);
  expect(checkEdit("He fell.", "They fell.", [], [])).not.toEqual([]);
});

const twin = "His identical twin brother was diagnosed with hypertrophic cardiomyopathy two years ago and already has an ICD.";
const twinQuotes = ["identical twin brother", "twin"];

test("keeps a relative's disease with the relative", () => {
  const moved = "changes who the finding belongs to";
  expect(checkEdit(twin, "A male patient who is a sibling of another individual has had an ICD for two years.", [], twinQuotes)).toContain(moved);
  expect(checkEdit(twin, "He was diagnosed with hypertrophic cardiomyopathy two years ago and already has an ICD.", [], twinQuotes)).toContain(moved);
  expect(checkEdit(twin, "A close relative was diagnosed with hypertrophic cardiomyopathy two years ago and already has an ICD.", [], twinQuotes)).toEqual([]);
  expect(checkEdit("Mom also reports lifelong heavy periods.", "A woman reports lifelong heavy periods.", [], ["Mom"])).toContain("changes who the finding belongs to");
  expect(checkEdit("Mom also reports lifelong heavy periods.", "A relative also reports lifelong heavy periods.", [], ["Mom"])).toEqual([]);
  expect(checkEdit("Her niece found her confused on the floor.", "She was found confused on the floor.", [], ["Her niece found her"])).toEqual([]);
  expect(checkEdit("A mother of three has lupus.", "A woman with children has lupus.", [], ["mother of three"])).not.toContain(moved);
});

test("reads ages written as 76M, and does not take a temperature for an age", () => {
  expect(checkEdit("76M with chest pain.", "A man in his sixties with chest pain.", [], [])).not.toEqual([]);
  expect(checkEdit("76M with chest pain.", "A man in his seventies with chest pain.", [], [])).toEqual([]);
  expect(checkEdit("Placed a 14F catheter.", "Placed a 14F catheter.", [], [])).toEqual([]);
  expect(checkEdit("Warmed saline at 42 °C.", "Warmed saline at 42 °C.", [], [])).toEqual([]);
});

test("refuses an age the note does not give", () => {
  expect(checkEdit("A dairy farmer with chest pain.", "A man in his forties with chest pain.", [], ["dairy farmer"])).toContain("adds an age that the note does not give");
});

test("every broad age holds the real one and passes the checks", () => {
  for (const age of ["5 days old", "5 weeks old", "3 months old", "11 months old", "18 months old", "2 years old", "5 years old", "11 years old", "12 years old", "17 years old", "19 years old", "43 years old", "99 years old"]) {
    const broad = broadAge(parseAge(age)!);
    expect(broad, age).not.toBeNull();
    expect(checkEdit(`The patient is ${age}.`, /ties$/.test(broad!) ? `The patient is in their ${broad}.` : `The patient is ${broad}.`, [], []), age).toEqual([]);
  }
});

test("refuses to lose a test named in capitals", () => {
  expect(checkEdit("Locksmith, CT shows a 2.4 cm mass.", "The patient shows a 2.4 cm mass.", [], ["Locksmith"])).toContain('loses "CT"');
});

test("keeps the patient's sex", () => {
  expect(checkEdit("A 59-year-old man has a cough.", "A woman in her fifties has a cough.", [], [])).toContain("changes the patient's sex");
  expect(checkEdit("A 50-year-old librarian has a cough.", "A woman in her fifties has a cough.", [], [])).toContain("adds a sex that the sentence does not give");
  expect(checkEdit("A 50-year-old librarian has a cough.", "A woman in her fifties has a cough.", [], [], "male")).toContain("adds a sex that the sentence does not give");
  expect(checkEdit("90-year-old widow with a cough.", "A woman in her nineties with a cough.", [], [])).toEqual([]);
  expect(checkEdit("34F with a cough.", "A woman in her thirties with a cough.", [], [])).toEqual([]);
});

test("sees a detail that is only slightly reworded", () => {
  const parade = "rode at the front of the Fourth of July parade this summer";
  expect(stillTold(parade, "She rode at the front of a parade this summer and fainted.")).toBe(true);
  expect(stillTold(parade, "She fainted during a public event.")).toBe(false);
  expect(stillTold("52-year-old woman", "A woman in her fifties has a cough.")).toBe(false);
});

test("sends a detail left behind back to the model, and never accepts a damaged dose", async () => {
  const sentence = "She sings in a choir in Barre and takes warfarin 5 mg.";
  const details = ["sings in a choir", "in Barre"];
  const facts = [{ id: "m", sentence: 1, quote: "takes warfarin 5 mg", category: "drug", essential: true, mustKeep: [] }];
  const answers = ["She sings in a choir and takes warfarin 5 mg.", "She takes warfarin 5 mg."];
  expect(await rewriteSentence(async () => answers.shift()!, sentence, details, facts)).toMatchObject({ text: "She takes warfarin 5 mg.", usable: true, calls: 2 });
  expect(await rewriteSentence(async () => "She takes warfarin 10 mg.", sentence, details, facts)).toMatchObject({ usable: false });
});

test("a finding of an unborn twin stays with that twin", () => {
  expect(checkEdit("The donor twin has no visible bladder.", "The patient has no visible bladder.", [], ["twin"])).toContain("changes who the finding belongs to");
});
