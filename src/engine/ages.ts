/** Years, from min (included) to max (excluded): 43 years old is 43 to 44. */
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
  [/\b(?:adolescent|teenager|teenage|teen)\b/, { min: 12, max: 18 }],
  [/\byoung adult\b/, { min: 18, max: 40 }],
  [/\bmiddle[- ]aged\b/, { min: 40, max: 65 }],
  [/\b(?:older|elderly) (?:adult|man|woman|patient|person)\b|\bsenior\b/, { min: 65, max: 120 }],
  [/(?<!\b(?:first|second|third|fourth|fifth|only|another|each|one|last|foster|unborn|her|his|their) )\bchild\b/, { min: 2, max: 12 }],
  [/\badult\b/, { min: 18, max: 65 }],
];
const UNIT = { day: 1 / 365, week: 7 / 365, month: 1 / 12, year: 1 } as const;
const NUMBER = `(\\d{1,3}|${Object.keys(WORDS).join("|")})`;

const toNumber = (value: string) => WORDS[value] ?? Number(value);
const years = (from: number, to = from): AgeRange => ({ min: from, max: to + 1 });

const RELATIVE = "(?:grand)?(?:daughter|son|mother|father|child|children|parents?)|wife|husband|partner|brother|sister|twin|aunt|uncle|niece|nephew|cousin|friend|neighbou?r";
const RELATIVE_AFTER = new RegExp(`^[\\s,]*(?:[\\w-]+\\s+)?(?:${RELATIVE})\\b`);
const OWNED_BEFORE = /\b(?:her|his|their|patient's)\s+(?:[\w-]+\s+)?$/;
const RELATIVE_BEFORE = new RegExp(`\\b(?:her|his|their|patient's)\\s+(?:[\\w-]+\\s+)?(?:${RELATIVE})[\\s,(]*(?:who\\s+)?(?:is\\s+|was\\s+)?$`);

/** "Her mother had a clot at 35". */
const RELATIVE_SUBJECT = new RegExp(`\\b(?:her|his|their|patient's)\\s+(?:[\\w-]+\\s+)?(?:${RELATIVE})\\s[^.,;]*$`);

export type FoundAge = {
  quote: string;
  range: AgeRange;
  /** "Her 24-year-old granddaughter": not the patient's age. */
  relative: boolean;
};

/** Every age written in the text, with the words it rests on. */
export function findAges(text: string): FoundAge[] {
  const lower = text.toLowerCase();
  const found: { index: number; length: number; range: AgeRange }[] = [];
  const add = (match: RegExpMatchArray, range: AgeRange) => {
    const index = match.index ?? 0;
    const length = match[0].length;
    if (!found.some((f) => index < f.index + f.length && index + length > f.index)) found.push({ index, length, range });
  };
  for (const m of lower.matchAll(new RegExp(`\\b${NUMBER}[\\s-]*(?:-|–|to|and)[\\s-]*${NUMBER}[- ](day|week|month|year)s?(?:[- ](?:of age|old)|-old)`, "g"))) {
    const unit = UNIT[m[3] as keyof typeof UNIT];
    add(m, { min: toNumber(m[1]!) * unit, max: (toNumber(m[2]!) + 1) * unit });
  }
  for (const m of lower.matchAll(new RegExp(`\\b${NUMBER}[- ](day|week|month|year)s?[- ](?:old|of age)\\b`, "g"))) {
    const unit = UNIT[m[2] as keyof typeof UNIT];
    add(m, { min: toNumber(m[1]!) * unit, max: (toNumber(m[1]!) + 1) * unit });
  }
  for (const m of lower.matchAll(/\b(?:aged?|age:?)\s+(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\b/g)) add(m, years(Number(m[1]), Number(m[2])));
  for (const m of lower.matchAll(/\b(?:aged?|age:?|at)\s+(\d{1,3})\b(?=[\s,.;)]|$)(?!\.\d)(?!\s*(?:°|º|�|%|degrees?\b|(?:c|f|mg|mcg|g|ml|l|units?|weeks?|days?|hours?|minutes?|months?|bpm|mmhg|cm|mm|kg|a\.?m|p\.?m)\b))/g)) add(m, years(Number(m[1])));
  for (const m of lower.matchAll(/\b(\d{1,3})\s?(?:y\/?o|yo)\b/g)) add(m, years(Number(m[1])));
  // "76M" and "34F" as clinicians write them; "14F catheter" is a size.
  for (const m of text.matchAll(/(?<![\d.,/-])(\d{1,3})[MF]\b(?!\s*(?:catheter|sheath|foley|tube|drain|stent|introducer|cannula))/g)) add(m, years(Number(m[1])));
  for (const m of lower.matchAll(/\b(?:(early|mid|late)[- ])?(twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties|[2-9]0s)\b/g)) {
    const start = DECADES[m[2]!] ?? Number(m[2]!.slice(0, 2));
    const [low, high] = m[1] === "early" ? [0, 3] : m[1] === "mid" ? [3, 6] : m[1] === "late" ? [6, 9] : [0, 9];
    add(m, years(start + low!, start + high!));
  }
  for (const [pattern, range] of NAMED) {
    const m = pattern.exec(lower);
    if (m) add(m, range);
  }
  return found.sort((a, b) => a.index - b.index)
    .map(({ index, length, range }) => {
      const before = lower.slice(0, index).replace(/’/g, "'");
      const relative = RELATIVE_BEFORE.test(before) || (OWNED_BEFORE.test(before) && !/\bin (?:her|his|their)\s+$/.test(before) && RELATIVE_AFTER.test(lower.slice(index + length)))
        || (/^at\s/.test(lower.slice(index)) && RELATIVE_SUBJECT.test(before));
      return { quote: text.slice(index, index + length), range, relative };
    });
}

/** Reads an age given as a bare value such as "43", "40-49" or "in her forties". */
export function parseAge(value: string): AgeRange | null {
  const inText = findAges(value)[0];
  if (inText) return inText.range;
  const range = /^\D{0,12}(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\D*$/.exec(value);
  if (range) return years(Number(range[1]), Number(range[2]));
  const single = /^\D{0,12}(\d{1,3})\s*(?:years?)?\s*$/.exec(value);
  return single ? years(Number(single[1])) : null;
}

/** Limits an edit may not cross: newborn, infant, child, teenager, adult, older adult. */
const LIMITS = [28 / 365, 2, 12, 18, 65];
const group = (age: number) => LIMITS.filter((limit) => age >= limit).length;
const EDGE = 1e-6;

/** The one age group a range belongs to, or null when it spans several. */
export function ageGroup({ min, max }: AgeRange): number | null {
  return group(min + EDGE) === group(max - EDGE) ? group(min + EDGE) : null;
}
