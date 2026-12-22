import { expect, test } from "vitest";
import { findAges, parseAge } from "../src/engine/ages";
import { lookupCondition } from "../src/engine/conditions";
import { matchOccupation } from "../src/engine/occupations";
import { estimate, type Description } from "../src/engine/population";
import { vermontTown } from "../src/engine/survey";

const base: Description = { area: { type: "vermont" }, age: null, sex: null, occupation: null, twins: false, per100k: null };
const burlington = { type: "town" as const, ...vermontTown("Burlington, Vermont")! };

test("the whole state adds up to the survey total", () => {
  expect(estimate(base).others).toBe(647106);
});

test("women aged 42 around Burlington match the count made outside this code", () => {
  const result = estimate({ ...base, area: burlington, age: { min: 42, max: 43 }, sex: "female" });
  expect(result.steps[0]!.others).toBe(827);
  expect(result.others).toBeCloseTo((827 * 44432) / 168783, 6);
});

test("every extra detail makes the group smaller", () => {
  const woman = { ...base, age: { min: 43, max: 44 }, sex: "female" as const };
  const hygienist = { ...woman, occupation: matchOccupation("dental hygienist") };
  const withTwins = { ...hygienist, twins: true };
  const ill = { ...withTwins, per100k: 17 };
  const counts = [woman, hygienist, withTwins, ill].map((d) => estimate(d).others);
  expect([...counts].sort((a, b) => b - a)).toEqual(counts);
  expect(counts.at(-1)).toBeLessThan(0.01);
});

test("a rare disease keeps a whole age group under the limit in Vermont, not in the country", () => {
  const woman = { ...base, age: { min: 40, max: 50 }, sex: "female" as const, per100k: 17 };
  expect(estimate(woman).others).toBeCloseTo(6.2, 1);
  expect(estimate(woman).low).toBeLessThan(11);
  expect(estimate({ ...woman, area: { type: "us" } }).low).toBeGreaterThan(11);
});

test("a detail we cannot count gives an upper limit", () => {
  expect(estimate({ ...base, occupation: ["0000"] }).skipped).toEqual(["occupation"]);
  expect(estimate({ ...base, area: { type: "us" }, twins: true }).skipped).toEqual(["twins"]);
});

test("jobs map to census groups, and shared groups are only upper limits", () => {
  expect(matchOccupation("dental hygienist")).toEqual(["3310"]);
  expect(matchOccupation("baker")).toEqual(["7800"]);
  for (const job of ["school superintendent", "school nurse", "architect", "general store owner"]) expect(matchOccupation(job)).toBeNull();
  expect(matchOccupation("healthcare worker")!.length).toBeGreaterThan(50);
  expect(matchOccupation("works in health care")!.length).toBeGreaterThan(50);
  expect(matchOccupation("works in agriculture")!).toContain("0205");
  expect(matchOccupation("works in education administration")).toContain("0230");
  expect(matchOccupation("beekeeper")).toBeNull();
});

test("diseases: published rate, common, or unknown", () => {
  expect(lookupCondition("Myasthenia gravis, seropositive")).toMatchObject({ type: "rated", per100k: 7.77 });
  expect(lookupCondition("neurosarcoidosis").type).toBe("unrated");
  expect(lookupCondition("ALS")).toMatchObject({ name: "Amyotrophic lateral sclerosis" });
  expect(lookupCondition("chronic migraine").type).toBe("common");
  expect(lookupCondition("occupational asthma").type).toBe("unrated");
  expect(lookupCondition("glass bone syndrome of nowhere").type).toBe("unrated");
});

test("ages", () => {
  expect(findAges("A 43-year-old woman")[0]!.range).toEqual({ min: 43, max: 44 });
  expect(findAges("a woman in her forties")[0]!.range).toEqual({ min: 40, max: 50 });
  expect(findAges("a woman in her early 40s")[0]!.range).toEqual({ min: 40, max: 44 });
  expect(findAges("Her mother had a clot at 35, and she is well.")[0]!.relative).toBe(true);
  expect(findAges("Her mother is well. She had a clot at 35.")[0]!.relative).toBe(false);
  expect(findAges("a five-week-old boy")[0]!.range.max).toBeLessThan(0.2);
  expect(findAges("took 60 mg for 3 weeks")).toEqual([]);
  expect(parseAge("40-49")).toEqual({ min: 40, max: 50 });
  expect(parseAge("43 years old")).toEqual({ min: 43, max: 44 });
  expect(parseAge("unknown")).toBeNull();
});

test("towns", () => {
  expect(vermontTown("Vermont")).toBeNull();
  expect(vermontTown("Burlington, Vermont")!.name).toBe("Burlington");
  expect(vermontTown("South Burlington, VT")!.name).toBe("South Burlington");
  expect(vermontTown("Burlington, Massachusetts")).toBeNull();
});
