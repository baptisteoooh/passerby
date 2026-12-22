import { expect, test } from "vitest";
import { findAges, parseAge } from "../src/engine/ages";
import { lookupCondition } from "../src/engine/conditions";
import { matchOccupation } from "../src/engine/occupations";
import { vermontTown } from "../src/engine/survey";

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
  expect(findAges("A woman in her sixties, her daughter drove her in.")[0]!.relative).toBe(false);
  expect(findAges("Her 24-year-old daughter")[0]!.relative).toBe(true);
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
