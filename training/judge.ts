/** Second opinion by the teacher model on a rewrite that already passed the code checks. */
export const JUDGE = `You compare a sentence of a medical note with its rewritten version. The listed personal details were meant to become vaguer or to disappear, so never object to that, even when only a few words such as "A man in his forties." are left. Answer with one word.
yes: every medical statement (symptom, diagnosis, test, value, drug, dose, time course) that the original makes is still there with the same meaning and about the same person, nothing was invented, and the rewrite reads like normal English or clinic shorthand.
no: something medical was lost, changed or moved to another person, a fact was invented, the grammar is broken, or a listed detail can still be read or guessed.`;

export const judgeInput = (sentence: string, details: string[], text: string) => `Original: ${sentence}\nPersonal details: ${details.join("; ")}\nRewritten: ${text}`;

/** "A man in his forties." after a sentence that was only personal: right, though the judge tends to refuse it. */
export const isBarePerson = (text: string) =>
  /^(?:the patient is )?(?:an?|the) (?:\w+ )?(?:man|woman|person|patient|girl|boy|teenager|newborn)(?: (?:in (?:his|her|their) \w+|\d+ to \d+ \w+ old))?\.?$/i.test(text.trim());
