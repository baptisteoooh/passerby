/** Age ranges in years. Months, weeks and days are fractions of a year. */
export type AgeRange = { min: number; max: number };

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
const DECADES: Record<string, number> = {
  twenties: 20, thirties: 30, forties: 40, fifties: 50, sixties: 60, seventies: 70, eighties: 80, nineties: 90,
};
const NAMED: [RegExp, AgeRange][] = [
  [/\bneonate|\bnewborn/, { min: 0, max: 28 / 365 }],
  [/\binfant/, { min: 0, max: 2 }],
  [/\btoddler/, { min: 1, max: 3 }],
  [/\b(?:adolescent|teenager|teenage|teen)\b/, { min: 12, max: 17 }],
  [/\byoung adult\b/, { min: 18, max: 39 }],
  [/\bmiddle[- ]aged\b/, { min: 40, max: 64 }],
  [/\b(?:older|elderly) (?:adult|man|woman|patient|person)\b|\bsenior\b/, { min: 65, max: 120 }],
  [/\bchild\b(?!ren)/, { min: 2, max: 17 }],
  [/\badult\b/, { min: 18, max: 64 }],
];
const UNIT = { day: 1 / 365, week: 7 / 365, month: 1 / 12, year: 1 } as const;

const toNumber = (value: string) => WORDS[value] ?? Number(value);

/** Every age written in the text, with the words it rests on. */
export function findAges(text: string): { quote: string; range: AgeRange }[] {
  const lower = text.toLowerCase();
  const found: { quote: string; range: AgeRange; index: number }[] = [];
  const add = (match: RegExpMatchArray, range: AgeRange) => {
    const index = match.index ?? 0;
    if (found.some((f) => index < f.index + f.quote.length && index + match[0].length > f.index)) return;
    found.push({ quote: text.slice(index, index + match[0].length), range, index });
  };
  const number = `(\\d{1,3}|${Object.keys(WORDS).join("|")})`;
  for (const m of lower.matchAll(new RegExp(`\\b${number}[\\s-]*(?:-|–|to|and)[\\s-]*${number}[- ](day|week|month|year)s?(?:[- ](?:of age|old)|-old)`, "g"))) {
    const unit = UNIT[m[3] as keyof typeof UNIT];
    add(m, { min: toNumber(m[1]!) * unit, max: (toNumber(m[2]!) + 1) * unit - (unit === 1 ? 1 : 0) });
  }
  for (const m of lower.matchAll(new RegExp(`\\b${number}[- ](day|week|month|year)s?[- ](?:old|of age)\\b`, "g"))) {
    const unit = UNIT[m[2] as keyof typeof UNIT];
    const value = toNumber(m[1]!);
    add(m, unit === 1 ? { min: value, max: value } : { min: value * unit, max: (value + 1) * unit });
  }
  for (const m of lower.matchAll(/\b(?:aged?|age:?)\s+(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\b/g)) add(m, { min: Number(m[1]), max: Number(m[2]) });
  for (const m of lower.matchAll(/\b(?:aged?|age:?|at)\s+(\d{1,3})\b(?=[\s,.;)]|$)(?!\s*(?:mg|ml|%|weeks|days|hours))/g)) add(m, { min: Number(m[1]), max: Number(m[1]) });
  for (const m of lower.matchAll(/\b(\d{1,3})\s?(?:y\/?o|yo)\b/g)) add(m, { min: Number(m[1]), max: Number(m[1]) });
  for (const m of lower.matchAll(/\b(early|mid|late)?[- ]?(twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties|[2-9]0s)\b/g)) {
    const start = DECADES[m[2]!] ?? Number(m[2]!.slice(0, 2));
    const [low, high] = m[1] === "early" ? [0, 3] : m[1] === "mid" ? [3, 6] : m[1] === "late" ? [6, 9] : [0, 9];
    add(m, { min: start + low!, max: start + high! });
  }
  for (const [pattern, range] of NAMED) {
    const m = pattern.exec(lower);
    if (m) add(m, range);
  }
  return found.map(({ quote, range }) => ({ quote, range }));
}

/** Reads an age given as a bare value such as "43", "40-49" or "in her forties". */
export function parseAge(value: string): AgeRange | null {
  const inText = findAges(value)[0];
  if (inText) return inText.range;
  const range = /^\D{0,12}(\d{1,3}(?:\.\d+)?)\s*(?:-|–|to)\s*(\d{1,3}(?:\.\d+)?)\b/.exec(value);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const single = /^\D{0,12}(\d{1,3})\s*(?:years?)?\s*$/.exec(value);
  return single ? { min: Number(single[1]), max: Number(single[1]) } : null;
}

/** Limits an edit may not cross: newborn, infant, child, teenager, adult, older adult. */
const LIMITS = [28 / 365, 2, 12, 18, 65];
export const ageGroup = (age: number) => LIMITS.filter((limit) => age >= limit).length;
