import { expect, test } from "vitest";
import vermont from "../data/vermont.json";
import { lookupCondition } from "../src/engine/conditions";
import { matchOccupation } from "../src/engine/occupations";
import { buildResidents, matchResidents, type Trait } from "../src/engine/town";

const residents = buildResidents();
const left = (...traits: Parameters<typeof matchResidents>[1]) => matchResidents(residents, traits).left;

test("holds as many residents as the census, spread over every town", () => {
  expect(residents.size).toBe(vermont.population);
  const burlington = left({ kind: "town", names: ["Burlington"] })[0]!;
  const real = (vermont.towns as [string, string, number][]).find(([name]) => name === "Burlington city")![2];
  expect(Math.abs(burlington - real) / real).toBeLessThan(0.05);
  expect(new Set(residents.town).size).toBeGreaterThan(245);
});

test("each detail leaves fewer people, whatever the order", () => {
  const traits: Trait[] = [
    { kind: "sex", value: "female" }, { kind: "age", range: { min: 40, max: 50 } },
    { kind: "job", codes: matchOccupation("dental hygienist")! }, { kind: "town", names: ["Burlington"] },
  ];
  const counts = left(...traits);
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  expect(counts[0]).toBeGreaterThan(300_000);
  expect(left(...[...traits].reverse()).at(-1)).toBe(counts.at(-1));
});

test("diseases follow their rate and stay with the same residents", () => {
  const migraine = { kind: "disease", name: "test disease", per100k: 1000 } as const;
  const count = left(migraine)[0]!;
  expect(Math.abs(count / residents.size - 0.01)).toBeLessThan(0.001);
  expect(left(migraine, migraine)[1]).toBe(count);
  expect(left({ ...migraine, name: "another" }, migraine)[1]! / count).toBeLessThan(0.05);
});

test("is the same Vermont every time", () => {
  expect(buildResidents().town.slice(0, 5000)).toEqual(residents.town.slice(0, 5000));
});

test("counts frequent diagnoses instead of ignoring them", () => {
  const common = (name: string) => {
    const info = lookupCondition(name);
    if (info.type !== "common" || !info.adultPercent) throw new Error(name);
    return { kind: "common disease", name: info.name, adultPercent: info.adultPercent } as const;
  };
  const [women, thirties, migraine, asthma] = left({ kind: "sex", value: "female" }, { kind: "age", range: { min: 30, max: 40 } }, common("migraine"), common("asthma"));
  expect(migraine! / thirties!).toBeCloseTo(0.201, 1);
  expect(asthma! / migraine!).toBeCloseTo(0.111, 1);
  expect(women).toBeGreaterThan(thirties!);
});
