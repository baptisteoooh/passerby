import { expect, test } from "vitest";
import { redact } from "../src/engine/redact";
import { joinSentences, splitSentences } from "../src/engine/sentences";
import { wordsKept } from "../src/engine/rewrite";
import { surveyClues } from "../src/engine/survey";

test("splitting and joining give the same note back", () => {
  const note = 'Dr. Lee saw her at 3 p.m. today. Dose: 0.5 mg. "It hurts." She left.\n\nNext visit: fine';
  const sentences = splitSentences(note);
  expect(sentences.map((s) => s.text)).toEqual(["Dr. Lee saw her at 3 p.m. today.", "Dose: 0.5 mg.", '"It hurts."', "She left.", "Next visit: fine"]);
  expect(joinSentences(sentences)).toBe(note);
});

test("removes direct identifiers every time they appear", () => {
  const { text, removals } = redact("Mail jane.roe@mail.com or 802-555-0143. Dr. Alan Brooks wrote to jane.roe@mail.com. MRN: 48213377.");
  expect(text).toBe("Mail [email] or [phone]. [name] wrote to [email]. [record number].");
  expect(removals).toHaveLength(5);
});

test("turns dates into delays and leaves measurements alone", () => {
  expect(redact("She fell on March 14, 2025 and had fever on March 17. BP 120/80, dose 5 mg.").text)
    .toBe("She fell on day 0 and had fever on day 3. BP 120/80, dose 5 mg.");
  expect(redact("Born 3/4/1981, seen 2025-03-14.").text).toBe("Born [date of birth], seen [date].");
});

test("the code survey finds obvious clues without a model", () => {
  const clues = surveyClues(splitSentences(
    "A 43-year-old dental hygienist from Burlington came after the eclipse. She raises twin boys and sings in her church choir. She has myasthenia gravis.",
  ));
  const kinds = clues.map((clue) => `${clue.kind}:${clue.value}`);
  expect(kinds).toEqual(expect.arrayContaining([
    "age:43-year-old", "place:Burlington, Vermont", "occupation:dental hygienist", "public_event:eclipse",
    "family:twin", "community:choir", "condition:myasthenia gravis", "sex:female",
  ]));
});

test("a clinician is not mistaken for the patient's job", () => {
  expect(surveyClues(splitSentences("The surgeon called the patient's physician.")).filter((c) => c.kind === "occupation")).toEqual([]);
});

test("red team: names, dates without a year, and counts that look like dates", () => {
  expect(redact("Mr. O'Neill and Mrs. McDonald came.").text).toBe("[name] and [name] came.");
  expect(redact("The QTc was 480 ms. She takes sertraline. I saw ms. taylor.").text).toBe("The QTc was 480 ms. She takes sertraline. I saw [name].");
  expect(redact("Dose doubled on December 28 and she fainted on January 3.").text).toBe("Dose doubled on day 0 and she fainted on day 6.");
  expect(redact("In March 12 attacks were recorded.").text).toBe("In March 12 attacks were recorded.");
});

test("a patient's name is hidden however the note writes it", () => {
  for (const [note, name] of [
    ["John Whitcomb is a 47-year-old man with Crohn disease.", "Whitcomb"], ["Patient: Mary O'Connell, 62F, with asthma.", "Connell"],
    ["Name: Whitcomb, John. Crohn disease.", "Whitcomb"], ["WHITCOMB, JOHN 47M here for follow-up.", "WHITCOMB"], ["Pt John W. reports pain.", "John"],
    ["58F Linda Kowalski presents with chest pain.", "Kowalski"], ["His wife Karen agrees.", "Karen"], ["Her sister Ngozi has lupus.", "Ngozi"],
    ["Referred by Sarah Klein, NP.", "Klein"], ["Michael's rash is back.", "Michael"], ["Emma underwent surgery.", "Emma"], ["Kevin has kidney disease.", "Kevin"], ["Ask Jean-Pierre Dubois.", "Dubois"],
  ] as const) expect(redact(note).text, note).not.toContain(name);
  expect(redact("Michael's rash is back.").text).toBe("[name]'s rash is back.");
});

test("numbers that belong to one person are hidden", () => {
  expect(redact("Account 0048213377, insurance ID XQH883920114, serial SN 88213-AB, IP 192.168.4.21, @linda.kow. Seen 3/14.").text)
    .toBe("[number], [number], [number], IP [number], [account]. Seen [date].");
});

test("medical names, tests and towns are not people", () => {
  for (const note of [
    "Graves disease, Addison disease and Marfan syndrome were excluded. Bell palsy, left.", "Glasgow Coma Scale 14, Wells score 3, Murphy sign positive.",
    "ANA 1:320, SAM on echo, CK 2,300 U/L.", "Strength 3/5 in the left arm, 4/5 on the right.", "He lives in Jay, Vermont and skis at Jay Peak.",
    "Hodgkin lymphoma, Ann Arbor stage II.", "Austin Flint murmur heard. Sister Mary Joseph nodule. Tommy John surgery at 19.", "Ross procedure done; Allen test normal. Kelly clamp used.", "Martin-Gruber anastomosis seen.",
  ]) expect(redact(note).text).toBe(note);
});

test("a hidden number is a sentence of its own", () => {
  expect(splitSentences("[name] runs a bakery. [record number]. She was seen by [name].").map((s) => s.text)).toEqual(["[name] runs a bakery.", "[record number].", "She was seen by [name]."]);
});

test("a rewrite may drop a name that is already hidden", () => {
  expect(wordsKept("[name] is a 58-year-old woman who runs the bakery in Stowe.", ["58-year-old", "runs the bakery in Stowe"], "A woman in her fifties.")).toBe(1);
});

test("a name is hidden everywhere once it is known", () => {
  expect(redact("The patient, Desmond, 54M, is a ferry captain. Desmond takes warfarin 5 mg.").text).toBe("The patient, [name], 54M, is a ferry captain. [name] takes warfarin 5 mg.");
  expect(redact("Craig Barnett, 58M. Mr Barnett has gout. Barnett's INR is 3.2. Record 5589231.").text).toBe("[name], 58M. [name] has gout. [name]'s INR is 3.2. [number].");
  for (const note of ["Pt: Okonkwo, Chidinma. 34F. Ms Okonkwo is well. Okonkwo's TSH is 2.", "Siobhan Gallagher is a 41-year-old nurse. Siobhan is on methimazole.", "The patient, Tenzin Dorje, has gout. Encounter 99281-22.",
    "john smith, 45M, has gout.", "Patient is Bartholomew Quist.", "My patient Desmond (54M) is well.", "Grace, 62, has COPD.", "Jose Maria Garcia Lopez came.", "encounter #99281-22, case no. 2025-1187"])
    expect(redact(note).text, note).not.toMatch(/Okonkwo|Chidinma|Siobhan|Gallagher|Tenzin|Dorje|john|smith|Quist|Desmond|Grace|Lopez|99281|1187/);
  for (const note of ["Todd paralysis after the seizure. Bruce protocol stress test. Fluid in the Douglas pouch.", "Christian Scientist, refuses blood.", "The patient, Hispanic, 45, has gout.", "Retired farmer, 58M, has gout.", "Hypertension, Diabetes, Asthma.", "Patient is on Humira. Patient, Type 2 diabetes.", "Barrett esophagus. Chronic cough, 45M."])
    expect(redact(note).text).toBe(note);
});

test("names typed in a hurry, with initials, or from other countries are hidden", () => {
  for (const [note, text] of [
    ["My patient Jean-Luc has chest pain.", "My patient [name] has chest pain."], ["Saw maria gonzalez today, BP 140/90.", "Saw [name] today, BP 140/90."],
    ["Pt J. Smith 45M with gout.", "Pt [name] 45M with gout."], ["J. Smith, 45M, has gout.", "[name], 45M, has gout."], ["Nguyen Van An, 45M, has gout.", "[name], 45M, has gout."],
    ["My patient Okonjo has gout.", "My patient [name] has gout."], ["Yesterday Ximena Hernandez fainted.", "Yesterday [name] fainted."], ["pt maria febrile, WBC 14.", "pt [name] febrile, WBC 14."],
  ] as const) expect(redact(note).text).toBe(text);
  for (const note of ["Blood culture grew E. Coli, 45M.", "Patient will start a beta blocker. pt may go home. saw bill for the visit.", "Our patient History is long.", "My patient is well. Patient mark on the left arm.", "PT E. coli positive.", "Marie-Foix sign.", "Seen in the ED, called neurology.",
    "Chest Pain, 45M, troponin neg.", "Acute Kidney Injury, 62F on lisinopril.", "Pt C. Diff positive, on vancomycin.", "Our patient Hemoglobin was 7.", "H. Pylori, 45M, triple therapy.", "Patient V. Fib arrest.", "Garcia Sign positive.", "Pt B. Burgdorferi IgM positive."])
    expect(redact(note).text).toBe(note);
});
