import national from "../../data/us-age-sex.json";
import vermont from "../../data/vermont.json";
import type { AgeRange } from "./ages";

/**
 * Counts how many other people fit a description. Plain arithmetic on census
 * survey records and published disease rates: no model supplies a number.
 */

type Row = [puma: string, age: number, sex: number, occupation: string, marital: number,
  children: number, sameAge: number, weight: number, records: number];
const ROWS = vermont.rows as unknown as Row[];
const PUMAS = vermont.pumas as Record<string, number>;

export type Description = {
  area: { type: "town"; name: string; puma: string; population: number } | { type: "vermont" } | { type: "region" } | { type: "us" };
  age: AgeRange | null;
  sex: "female" | "male" | null;
  occupation: { codes: string[]; exact: boolean } | null;
  /** Parent living with at least two children of the same age, the census stand-in for twins. */
  twins: boolean;
  /** People with the disease per 100,000. */
  per100k: number | null;
};

export type Estimate = {
  /** Expected number of OTHER people who fit. */
  others: number;
  low: number;
  high: number;
  /** True when a detail could not be counted: the real number is smaller. */
  atMost: boolean;
  steps: { label: string; others: number }[];
};

/** Below this many survey records a group is too thin to trust on its own. */
const MIN_RECORDS = 30;
/** Census sampling error relative to 1/sqrt(records), measured at 1.48 for the 90th percentile. */
const DESIGN = 1.5;
/** Each multiplied share may be wrong by this factor; disease rates ignore age and place, so more. */
const SHARE_SPREAD = Math.log(3);
const DISEASE_SPREAD = Math.log(5);

/** Any broad part of the country is counted as if it were New England, the smallest census division or close to it. */
const REGION_SHARE = 0.045;

type Filter = (row: Row) => boolean;

function tally(filter: Filter) {
  let people = 0;
  let records = 0;
  for (const row of ROWS) {
    if (!filter(row)) continue;
    people += row[7];
    records += row[8];
  }
  return { people, records };
}

const samplingVariance = (records: number) => ((1.96 * DESIGN) ** 2) / Math.max(records, 1);

/** Share of people of this sex and about this age who pass the filter. Widens the age until enough records. */
function shareOf(filter: Filter, sexOk: Filter, age: AgeRange | null) {
  const windows: [number, number][] = age
    ? [[age.min, age.max], [age.min - 5, age.max + 5], [age.min - 15, age.max + 15], [16, 120]]
    : [[0, 120]];
  let last = { share: 0, records: 0 };
  for (const [min, max] of windows) {
    const group: Filter = (row) => sexOk(row) && row[1] >= min && row[1] <= max;
    const part = tally((row) => group(row) && filter(row));
    const whole = tally(group);
    last = { share: whole.people ? part.people / whole.people : 0, records: part.records };
    if (part.records >= MIN_RECORDS) break;
  }
  return last;
}

export function estimate(description: Description): Estimate {
  const { area, age, sex, occupation, twins, per100k } = description;
  const steps: Estimate["steps"] = [];
  let atMost = false;
  let variance = 0;
  let others: number;
  const track = (label: string) => steps.push({ label, others });

  const fraction = age && age.max - age.min < 1 && age.max < 2 ? Math.max(age.max - age.min, 1 / 365) : 1;
  const inAge: Filter = age ? (row) => row[1] >= Math.floor(age.min) && row[1] <= Math.floor(age.max) : () => true;
  const sexCode = sex === "male" ? 1 : 2;
  const sexOk: Filter = sex ? (row) => row[2] === sexCode : () => true;

  if (area.type === "us" || area.type === "region") {
    const counts = sex === null ? national.male.map((n, i) => n + national.female[i]!) : national[sex];
    others = counts.reduce((sum, n, i) => (age && (i < Math.floor(age.min) || i > Math.floor(age.max)) ? sum : sum + n), 0);
    track("Age and sex, United States");
    // The app only ships job and family records for Vermont.
    if (occupation || twins) atMost = true;
    if (area.type === "region") {
      others *= REGION_SHARE;
      variance += SHARE_SPREAD ** 2;
      track("Broad region");
    }
  } else {
    const inArea: Filter = area.type === "town" ? (row) => row[0] === area.puma : () => true;
    const base: Filter = (row) => inArea(row) && sexOk(row) && inAge(row);
    const jobOk: Filter = occupation ? (row) => occupation.codes.includes(row[3]) : () => true;
    const twinsOk: Filter = twins ? (row) => row[6] >= 2 : () => true;
    if (occupation && !occupation.exact) atMost = true;

    let start = tally(base);
    let widened = 1;
    // Too few records: use neighbouring ages and scale back to the original width.
    for (let extra = 1; age && start.records < MIN_RECORDS && extra <= 10; extra++) {
      const min = Math.max(0, Math.floor(age.min) - extra);
      const max = Math.floor(age.max) + extra;
      start = tally((row) => inArea(row) && sexOk(row) && row[1] >= min && row[1] <= max);
      widened = (Math.floor(age.max) - Math.floor(age.min) + 1) / (max - min + 1);
    }
    others = start.people * widened;
    if (widened < 1) variance += SHARE_SPREAD ** 2;

    // Count job and family together when the survey holds enough such people.
    const joint = widened === 1 && (occupation || twins) ? tally((row) => base(row) && jobOk(row) && twinsOk(row)) : null;
    const useJoint = joint !== null && joint.records >= MIN_RECORDS;
    variance += samplingVariance(useJoint ? joint.records : start.records);
    track(area.type === "town" ? "Age and sex, survey area around the town" : "Age and sex, Vermont");
    if (useJoint) {
      others = joint.people;
      track("Job and family, counted together");
    } else {
      for (const [wanted, filter, label] of [[occupation !== null, jobOk, "Job"], [twins, twinsOk, "Twins"]] as const) {
        if (!wanted) continue;
        const { share, records } = shareOf(filter, sexOk, age);
        if (records === 0) {
          atMost = true; // nobody in the survey is not proof of nobody in the state
          continue;
        }
        others *= share;
        variance += SHARE_SPREAD ** 2 + (records < MIN_RECORDS ? samplingVariance(records) : 0);
        track(label);
      }
    }
    if (area.type === "town") {
      others *= Math.min(1, area.population / PUMAS[area.puma]!);
      variance += SHARE_SPREAD ** 2;
      track(area.name);
    }
  }

  if (fraction < 1) {
    others *= fraction;
    track("Part of the year");
  }
  if (per100k !== null) {
    others *= per100k / 100_000;
    variance += DISEASE_SPREAD ** 2;
    track("Diagnosis");
  }
  const factor = Math.exp(Math.sqrt(variance));
  return { others, low: others / factor, high: others * factor, atMost, steps };
}
