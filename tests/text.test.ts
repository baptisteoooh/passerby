import { expect, test } from "vitest";
import { redact } from "../src/engine/redact";
import { joinSentences, splitSentences } from "../src/engine/sentences";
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
