import { expect, test } from "vitest";
import { buildResidents } from "../src/engine/town";
import { trace, traitsOf } from "../src/engine/trace";

const residents = buildResidents();
const kinds = (note: string) => traitsOf(note).traits.map((t) => t.trait.kind);

test("counts who still fits, and grows again once the note is made vaguer", () => {
  const before = trace(residents, "A 38-year-old Burlington firefighter was admitted after a fire. He has asthma.");
  expect(before.steps.map((s) => s.trait.kind)).toEqual(["sex", "age", "town", "job", "common disease"]);
  expect(before.left).toBeLessThan(5);
  const after = trace(residents, "A man in his thirties was admitted after a fire. He has asthma.");
  expect(after.left).toBeGreaterThan(1000);
});

test("ignores what is denied or belongs to a relative", () => {
  expect(kinds("She has no history of asthma. Her father had diabetes.")).toEqual(["sex"]);
  expect(kinds("He had ST depression and a high risk of asthma. The pill was stopped because of stroke risk.")).toEqual(["sex"]);
  expect(kinds("A 9-year-old boy with diabetes.")).toEqual(["sex", "age"]);
  expect(kinds("29M with a cough. Crohn disease since age 21.")).toContain("age");
  expect(traitsOf("29M with a cough. Pain since age 21.").traits.find((t) => t.trait.kind === "age")!.quote).toBe("29M");
});

test("does not count a town where the patient is only treated, nor a past job", () => {
  expect(kinds("She was transferred to Burlington.")).not.toContain("town");
  expect(kinds("An 80-year-old retired firefighter.")).not.toContain("job");
});

test("lists what the census cannot count", () => {
  const { uncounted } = trace(residents, "She sings in the church choir and won a medal last May.");
  expect(uncounted.map((c) => c.kind)).toEqual(expect.arrayContaining(["community", "public_event"]));
});

test("reads the sex in the header a clinician writes", () => {
  const sexOf = (note: string) => trace(residents, note).steps.find((s) => s.trait.kind === "sex")?.trait;
  expect(sexOf("29M, snowboard instructor in Ludlow.")).toEqual({ kind: "sex", value: "male" });
  expect(sexOf("44M brought in by his wife. She says she found him on the floor and she called her sister.")).toEqual({ kind: "sex", value: "male" });
  expect(sexOf("A 14F catheter was placed.")).toBeUndefined();
});

test("a Vermont town counts in any case, and a town of another state never does", () => {
  const towns = (note: string) => traitsOf(note).traits.flatMap((t) => t.trait.kind === "town" ? t.trait.names : []).map((name) => name.toLowerCase());
  for (const note of ["52M from Stowe", "52M from stowe", "52M from STOWE", "52M in stowe vt", "runs the only bakery in stowe, 52M", "52-year-old man, Stowe"]) expect(towns(note), note).toEqual(["stowe"]);
  expect(towns("She lives in west rutland.")).toEqual(["west rutland"]);
  expect(towns("He was born in Berlin, Vermont.")).toEqual(["berlin"]);
  for (const note of ["45M from Burlington, Iowa", "45M in Manchester, UK", "45M from Burlington, MA.", "45M, Manchester, New Hampshire", "45M from Jamaica", "He moved from Peru.", "He has trouble in reading.", "Swab in wells 3 and 4.", "Pain at bristol stool type 6.", "She lives in Addison County.", "seen in windsor hospital", "sister in troy ny has lupus", "from manchester, new hampshire"]) expect(towns(note), note).toEqual([]);
  expect(traitsOf("45M from Burlington, Iowa").uncounted.map((c) => c.quote)).toEqual(["Burlington, Iowa"]);
});
