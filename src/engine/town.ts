import vermont from "../../data/vermont.json";
import type { AgeRange } from "./ages";

/**
 * A fictional Vermont at full size: one invented resident for every person the census survey stands for.
 * Age, sex, job and region follow the survey records together; the town is drawn by population within the region.
 * Nobody here is real, and no resident carries a name.
 */

type Row = [puma: string, age: number, sex: number, occupation: string, sameAge: number, weight: number, records: number];
const ROWS = vermont.rows as unknown as Row[];
const TOWNS = vermont.towns as unknown as [name: string, puma: string, population: number][];
const JOBS = Object.keys(vermont.occupations as Record<string, string>).sort();

export type Residents = {
  size: number;
  age: Uint8Array;
  /** 1 male, 2 female. */
  sex: Uint8Array;
  /** Index in `jobs`, 0 when the census gives no job. */
  job: Uint16Array;
  /** Index in `towns`. */
  town: Uint8Array;
  /** 1 for a parent living with children of the same age, the census stand-in for twins. */
  twins: Uint8Array;
  jobs: string[];
  towns: string[];
};

/** Small repeatable generator (mulberry32): the same Vermont on every computer. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildResidents(seed = 1791): Residents {
  const size = ROWS.reduce((sum, row) => sum + row[5], 0);
  const residents: Residents = {
    size, age: new Uint8Array(size), sex: new Uint8Array(size), job: new Uint16Array(size), town: new Uint8Array(size), twins: new Uint8Array(size),
    jobs: ["", ...JOBS], towns: TOWNS.map(([name]) => name.replace(/ (?:city|town)$/, "")),
  };
  const jobIndex = new Map(residents.jobs.map((code, i) => [code, i]));
  const byRegion = new Map<string, { index: number; upTo: number }[]>();
  TOWNS.forEach(([, puma, population], index) => {
    const list = byRegion.get(puma) ?? [];
    list.push({ index, upTo: (list.at(-1)?.upTo ?? 0) + population });
    byRegion.set(puma, list);
  });
  const random = generator(seed);
  let person = 0;
  for (const [puma, age, sex, occupation, sameAge, weight] of ROWS) {
    const towns = byRegion.get(puma)!;
    const total = towns.at(-1)!.upTo;
    const job = jobIndex.get(occupation) ?? 0;
    for (let i = 0; i < weight; i++, person++) {
      residents.age[person] = age;
      residents.sex[person] = sex;
      residents.job[person] = job;
      residents.twins[person] = sameAge >= 2 ? 1 : 0;
      const draw = random() * total;
      let low = 0;
      let high = towns.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (towns[middle]!.upTo > draw) high = middle; else low = middle + 1;
      }
      residents.town[person] = towns[low]!.index;
    }
  }
  return residents;
}

export type Trait =
  | { kind: "age"; range: AgeRange }
  | { kind: "sex"; value: "female" | "male" }
  | { kind: "town"; name: string }
  /** Census job codes. */
  | { kind: "job"; codes: string[] }
  | { kind: "twins" }
  /** People with the disease per 100,000, all ages together. */
  | { kind: "disease"; name: string; per100k: number }
  /** A frequent diagnosis, as a share of adults. */
  | { kind: "common disease"; name: string; adultPercent: { female: number; male: number } };

export type Match = {
  /** People left after each trait, in the order given. */
  left: number[];
  /** 1 for each resident who fits every trait. */
  fits: Uint8Array;
};

/** The same resident always has, or never has, a given disease. Rates do not vary with age: a known limit. */
function hasDisease(person: number, name: string, per100k: number): boolean {
  let hash = 2166136261 ^ person;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296 < per100k / 100_000;
}

export function matchResidents(residents: Residents, traits: Trait[]): Match {
  const fits = new Uint8Array(residents.size).fill(1);
  const left = traits.map((trait) => {
    const test = testFor(residents, trait);
    let count = 0;
    for (let person = 0; person < residents.size; person++) {
      if (fits[person] === 0) continue;
      if (test(person)) count++; else fits[person] = 0;
    }
    return count;
  });
  return { left, fits };
}

function testFor(residents: Residents, trait: Trait): (person: number) => boolean {
  switch (trait.kind) {
    case "age": {
      // Census ages are whole years: a baby of five weeks can only be compared with children under one.
      const from = Math.floor(trait.range.min + 1e-6);
      const to = Math.ceil(trait.range.max - 1e-6);
      return (person) => residents.age[person]! >= from && residents.age[person]! < to;
    }
    case "sex": {
      const sex = trait.value === "male" ? 1 : 2;
      return (person) => residents.sex[person] === sex;
    }
    case "town": {
      const wanted = new Set(residents.towns.flatMap((name, i) => (name.toLowerCase() === trait.name.toLowerCase() ? [i] : [])));
      return (person) => wanted.has(residents.town[person]!);
    }
    case "job": {
      const wanted = new Set(trait.codes.map((code) => residents.jobs.indexOf(code)));
      return (person) => wanted.has(residents.job[person]!);
    }
    case "twins": return (person) => residents.twins[person] === 1;
    case "common disease":
      return (person) => residents.age[person]! >= 18
        && hasDisease(person, trait.name, 1000 * (residents.sex[person] === 1 ? trait.adultPercent.male : trait.adultPercent.female));
    case "disease": return (person) => hasDisease(person, trait.name, trait.per100k);
  }
}
