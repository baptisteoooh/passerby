import { assess, type Assessment, type Leak } from "./assess";
import { checkEdit } from "./guard";
import { ask, AttackOutput, DefenderOutput, GuardianOutput, ReaderOutput,
  type AskResult, type FailureReason, type Model, type Role, type Usage } from "./model";
import { PROMPTS } from "./prompts";
import { redact, type Removal } from "./redact";
import { joinSentences, splitSentences } from "./sentences";
import { parseAge } from "./ages";
import { isWholeState, surveyClues } from "./survey";
import type { AuthorArea, Clue, ClueKind, Fact, Sentence } from "./types";

export type Verdict = "shareable_with_caution" | "needs_decision" | "do_not_share" | "not_verified";

/** One proposed rewrite of one sentence and what the checks said about it. */
export type Option = {
  sentence: number;
  round: number;
  strength: "light" | "strong";
  original: string;
  text: string;
  /** Identifying details the defender kept because the medicine needs them. */
  keptOnPurpose: string[];
  /** Empty when accepted. */
  vetoes: { by: "code" | "model"; reason: string }[];
};

export type Round = { text: string; assessment: Assessment; clues: Clue[] };

export type Result = {
  verdict: Verdict;
  /** Plain reasons behind the verdict. */
  reasons: string[];
  removals: Removal[];
  original: string;
  /** The exact text the verdict is about. */
  text: string;
  facts: Fact[];
  options: Option[];
  /** Round 0 is the note before any edit. */
  rounds: Round[];
  /** The same text judged as if readers could not tell where the author works. */
  ifAuthorHidden: Assessment | null;
  calls: { role: Role; usage: Usage }[];
};

export type Settings = {
  author: AuthorArea;
  /** Set to false only to measure what the clinical guardian changes. */
  guardian?: boolean;
  onProgress?: (step: string) => void;
};

export const MAX_CHARACTERS = 6000;
/** Facts that cannot be told faithfully without their own words. */
const FIXED_WORDING = ["diagnosis", "symptom", "medication", "allergy", "measurement", "procedure", "pregnancy"];
const BODY_SIZE = /\b(?:tall|height|weigh\w*|cm|kg|lbs?|pounds)\b/i;
/** Serious whatever the model says about how ordinary they are. */
const ALWAYS_TARGET: ClueKind[] = ["direct_id", "place", "public_event", "origin", "institution", "instruction"];
const MAX_ATTACKS = 3;
const MAX_DEFENSES = 2;

class Stopped extends Error {
  constructor(readonly role: Role, readonly reason: FailureReason) {
    super(`${role}: ${reason}`);
  }
}

export async function protect(note: string, model: Model, settings: Settings): Promise<Result> {
  const { text: original, removals } = redact(note.trim());
  if (original === "") throw new RangeError("The note is empty.");
  if (original.length > MAX_CHARACTERS) throw new RangeError(`The note is longer than ${MAX_CHARACTERS} characters.`);

  const source = splitSentences(original);
  const current = new Map(source.map((sentence) => [sentence.id, sentence.text]));
  const result: Result = {
    verdict: "not_verified", reasons: [], removals, original, text: original, facts: [], options: [], rounds: [], ifAuthorHidden: null, calls: [],
  };
  const progress = settings.onProgress ?? (() => {});
  let open = true; // a call still running after a failure must not touch the returned result
  const request = async <T>(role: Role, input: unknown, schema: Parameters<typeof ask<T>>[4]): Promise<T> => {
    const reply: AskResult<T> = await ask(model, role, PROMPTS[role], input, schema, (r, usage) => { if (open) result.calls.push({ role: r, usage }); });
    if (!reply.ok) throw new Stopped(role, reply.reason);
    return reply.value;
  };
  const snapshot = (): Sentence[] => source.map((sentence) => ({ ...sentence, text: current.get(sentence.id)! }));

  const attack = async (): Promise<Round> => {
    const sentences = snapshot();
    progress(result.rounds.length === 0 ? "Trying to recognize the patient" : "Attacking the new version");
    const input = {
      author_context: settings.author === "vermont" ? "The author's public profile shows they work in Vermont, United States." : "Nothing is known about where the author works.",
      sentences: sentences.filter((s) => s.text !== "").map((s) => ({ sentence: s.id, text: s.text })),
    };
    const replies = await Promise.all([request("stranger", input, AttackOutput), request("acquaintance", input, AttackOutput)]);
    const fromModel: Clue[] = replies.flatMap((reply) => reply.findings)
      .flatMap(({ attribute, ...finding }) => {
        // A finding must rest on words that are really there.
        const place = locate(finding.quote, finding.sentence, sentences);
        return place ? [{ ...finding, ...place, kind: attribute, foundBy: "model" as const }] : [];
      });
    const fromCode = surveyClues(sentences.filter((s) => s.text !== ""));
    // An attacker that sees nothing while plain rules see clues has not done its job.
    if (fromModel.length === 0 && fromCode.some((clue) => clue.kind !== "sex" && clue.kind !== "age")) throw new Stopped("stranger", "invalid");
    // "No thymoma" says the patient does not have it.
    const clues = [...fromCode, ...fromModel].filter((clue) => clue.kind !== "condition" || !isNegated(current.get(clue.sentence) ?? "", clue.quote));
    return { text: joinSentences(sentences), clues, assessment: assess(clues, settings.author) };
  };
  /** Drops "rare details" that are really medical findings, then records the round. */
  const record = (round: Round): Round => {
    const clues = round.clues.filter((clue) => clue.kind !== "rare_detail" || clue.foundBy === "code" || isBodySize(clue)
      || !result.facts.some((fact) => fact.sentence === clue.sentence && FIXED_WORDING.includes(fact.category) && bare(fact.quote).includes(bare(clue.quote))));
    const recorded = { ...round, clues, assessment: assess(clues, settings.author) };
    result.rounds.push(recorded);
    result.text = recorded.text;
    return recorded;
  };

  try {
    progress("Reading the clinical facts");
    const [reading, firstRound] = await Promise.all([
      request("reader", { sentences: source.map((s) => ({ sentence: s.id, text: s.text })) }, ReaderOutput),
      attack(),
    ]);
    result.facts = reading.facts
      .filter((fact) => fact.quote !== "" && source.find((s) => s.id === fact.sentence)?.text.includes(fact.quote))
      // "Two days after the eclipse" dates the visit, it is not medicine. An exposure stays, to be told without the event.
      .filter((fact) => FIXED_WORDING.includes(fact.category) || fact.category === "exposure" || !surveyClues(splitSentences(fact.quote)).some((clue) => clue.kind === "public_event"))
      .map((fact, index) => ({
        id: `fact-${index + 1}`,
        sentence: fact.sentence,
        quote: fact.quote,
        category: fact.category,
        essential: fact.necessity === "essential",
        // Other facts, such as an exposure at work, can be reworded: the reviewer judges them.
        mustKeep: !FIXED_WORDING.includes(fact.category) ? [] : fact.must_keep.filter((word) => word.trim() !== "" && fact.quote.toLowerCase().includes(word.toLowerCase())),
      }));

    let round = record(firstRound);
    for (let defenses = 0; round.assessment.leaks.length > 0 && result.rounds.length < MAX_ATTACKS; ) {
      const targets = leakingSentences(round.assessment.leaks, settings.author);
      const stronger = targets.filter((id) => accepted(id, "strong").some((option) => option.text !== current.get(id)) && !isAtStrongest(id));
      const toDefend = targets.filter((id) => !stronger.includes(id) && !lockedAfterTwoTries(id));
      let changed = false;
      if (toDefend.length > 0 && defenses < MAX_DEFENSES) {
        defenses++;
        await defend(toDefend, round.clues, defenses);
        const choices = toDefend.map((id) => ({ id, light: accepted(id, "light", defenses)[0], strong: accepted(id, "strong", defenses)[0] }));
        // Keep the light rewrites only if plain rules see nothing left to fix with them.
        const trial = snapshot().map((s) => ({ ...s, text: choices.find((c) => c.id === s.id)?.light?.text ?? s.text }));
        const lightIsEnough = assess(surveyClues(trial.filter((s) => s.text !== "")), settings.author).leaks.length === 0;
        for (const { id, light, strong } of choices) {
          const best = lightIsEnough ? light ?? strong : strong ?? light;
          if (best && best.text !== current.get(id)) {
            current.set(id, best.text);
            changed = true;
          }
        }
      }
      for (const id of stronger) {
        current.set(id, accepted(id, "strong").at(-1)!.text);
        changed = true;
      }
      if (!changed) {
        // Every rewrite was refused: try once more, telling the defender why.
        if (toDefend.length > 0 && defenses < MAX_DEFENSES) continue;
        break;
      }
      round = record(await attack());
    }
    decide(round);
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    result.verdict = "not_verified";
    result.reasons = [`The ${error.role} check did not finish (${error.reason}). Nothing can be said about this text.`];
    result.text = joinSentences(snapshot());
  }
  open = false;
  return result;

  function accepted(id: number, strength: Option["strength"], round?: number): Option[] {
    return result.options.filter((option) => option.sentence === id && option.strength === strength
      && option.vetoes.length === 0 && (round === undefined || option.round === round));
  }

  function isAtStrongest(id: number): boolean {
    return accepted(id, "strong").at(-1)?.text === current.get(id);
  }

  function lockedAfterTwoTries(id: number): boolean {
    return new Set(result.options.filter((option) => option.sentence === id).map((option) => option.round)).size >= MAX_DEFENSES;
  }

  /** Rewrites always start from the original sentence, so small losses cannot add up. */
  async function defend(ids: number[], clues: Clue[], round: number): Promise<void> {
    progress("Rewriting the sentences that give the patient away");
    const originals = new Map(source.map((sentence) => [sentence.id, sentence.text]));
    const items = ids.map((id) => ({
      sentence: id,
      text: originals.get(id)!,
      identifying_details: [...new Set([...(result.rounds[0]?.clues ?? []), ...clues]
        .filter((clue) => clue.sentence === id && clue.kind !== "condition")
        .map((clue) => `${clue.quote} (${clue.kind}: ${clue.value})`))],
      clinical_facts: result.facts.filter((fact) => fact.sentence === id).map((fact) => fact.quote),
      refused_before: result.options.filter((option) => option.sentence === id && option.vetoes.length > 0)
        .map((option) => ({ text: option.text, problem: option.vetoes.map((veto) => veto.reason).join("; ") })),
      still_recognizable: round > 1 && current.get(id) !== originals.get(id) ? current.get(id) : undefined,
    }));
    const reply = await request("defender", { note: joinSentences(snapshot()), items }, DefenderOutput);

    const fresh: Option[] = [];
    for (const id of ids) {
      const edit = reply.edits.find((candidate) => candidate.sentence === id);
      if (!edit) continue;
      const sentenceText = originals.get(id)!;
      const facts = result.facts.filter((fact) => fact.sentence === id);
      const identifying = [...(result.rounds[0]?.clues ?? []), ...clues]
        .filter((clue) => clue.sentence === id && clue.kind !== "condition" && clue.quote !== sentenceText
          // Only medicine that must be told in its own words protects a detail; a body size never does.
          && (isBodySize(clue) || !facts.some((fact) => (fact.essential || FIXED_WORDING.includes(fact.category)) && overlaps(sentenceText, clue.quote, fact.quote))))
        .map((clue) => (clue.kind === "public_event" ? withItsDelay(sentenceText, clue.quote) : clue.quote));
      for (const strength of ["light", "strong"] as const) {
        const text = edit[strength].trim();
        const option: Option = { sentence: id, round, strength, original: sentenceText, text, keptOnPurpose: edit.kept_on_purpose.filter((q) => q.trim() !== ""), vetoes: [] };
        if (settings.guardian !== false) {
          option.vetoes = checkEdit(sentenceText, text, facts, identifying).map((reason) => ({ by: "code", reason }));
        }
        fresh.push(option);
      }
    }
    if (settings.guardian !== false) await review(fresh.filter((option) => option.vetoes.length === 0));
    result.options.push(...fresh);
  }

  /** The reviewer is not told why the text was edited, so it cannot trade meaning for privacy. */
  async function review(options: Option[]): Promise<void> {
    if (options.length === 0) return;
    progress("Checking that the medicine is intact");
    const items = options.map((option, index) => ({
      edit_id: `edit-${index + 1}`,
      original: option.original,
      edited: option.text === "" ? "(sentence removed)" : option.text,
      facts: [
        // Age groups are checked by code; an adult's exact age is not medicine.
        ...result.facts.filter((fact) => fact.sentence === option.sentence && !(fact.category === "patient_age" && !fact.essential)).map((fact) => ({ fact_id: fact.id, quote: fact.quote })),
        { fact_id: "whole", quote: "any other clinical content of the sentence" },
      ],
    }));
    const { reviews } = await request("guardian", { items }, GuardianOutput);
    items.forEach((item, index) => {
      for (const fact of item.facts) {
        const verdicts = reviews.filter((review) => review.edit_id === item.edit_id && review.fact_id === fact.fact_id).map((review) => review.verdict);
        const bad = verdicts.find((verdict) => verdict !== "preserved" && verdict !== "acceptable_broader");
        if (verdicts.length > 0 && !bad) continue;
        const what = fact.fact_id === "whole" ? "clinical content" : `"${fact.quote}"`;
        options[index]!.vetoes.push({ by: "model", reason: bad ? `${bad}: ${what}` : `no review of ${what}` });
      }
    });
  }

  function decide({ assessment, clues }: Round): void {
    if (settings.author === "vermont") result.ifAuthorHidden = assess(clues, "hidden");
    if (result.text === "") {
      result.verdict = "do_not_share";
      result.reasons = ["Nothing is left of the note."];
      return;
    }
    // Neither the clinical reader nor the attackers said anything about these: a person has to read them.
    const ignored = snapshot().filter((s) => s.text !== "" && !isPlainQuestion(s.text) && !result.facts.some((fact) => fact.sentence === s.id) && !clues.some((clue) => clue.sentence === s.id));
    const unread = ignored.map((s) => `No check had anything to say about this sentence, so read it yourself: "${s.text}"`);
    if (assessment.leaks.length === 0 && unread.length > 0) {
      result.verdict = "needs_decision";
      result.reasons = unread;
      return;
    }
    if (assessment.leaks.length === 0) {
      result.verdict = "shareable_with_caution";
      result.reasons = [
        `No stranger match found: at least ${Math.floor(assessment.stranger.low).toLocaleString("en-US")} other people in ${assessment.stranger.area} could match this note.`,
        "Someone who already knows the patient: no remaining detail found. This is not a guarantee.",
      ];
      return;
    }
    result.reasons = [...assessment.leaks.map((leak) => describe(leak, assessment, result.text)), ...unread];
    const stillOpen = leakingSentences(assessment.leaks, settings.author).filter((id) => !heldByMedicine(id, assessment));
    const direct = assessment.leaks.some((leak) => leak.type === "direct_identifier");
    result.verdict = direct || stillOpen.length > 0 ? "do_not_share" : "needs_decision";
    for (const id of stillOpen) {
      const options = result.options.filter((option) => option.sentence === id);

    }
  }

  /**
   * True when what still gives the patient away is medicine: every detail sits inside an essential
   * clinical fact, or every rewrite of the sentence was refused because it damaged the medicine.
   */
  function heldByMedicine(id: number, assessment: Assessment): boolean {
    const kept = assessment.leaks.flatMap((leak) => leak.clues).filter((clue) => clue.sentence === id && isTarget(clue, settings.author));
    const now = result.options.find((option) => option.sentence === id && option.vetoes.length === 0 && option.text === current.get(id));
    const onPurpose = (now?.keptOnPurpose ?? []).map((q) => q.toLowerCase());
    if (kept.length > 0 && kept.every((clue) => onPurpose.some((q) => q.includes(clue.quote.toLowerCase()) || clue.quote.toLowerCase().includes(q)))) {
      result.reasons.push(`Kept on purpose: ${quoteList(kept.map((clue) => clue.quote), result.text)}. The medicine or your question needs it, so a person has to decide.`);
      return true;
    }
    const tried = result.options.filter((option) => option.sentence === id);
    if (tried.length > 0 && tried.every((option) => option.vetoes.length > 0)) {
      result.reasons.push(`Kept on purpose: ${quoteList(kept.map((clue) => clue.quote), result.text)}. Every rewrite we tried damaged the medicine, so a person has to decide.`);
      return true;
    }
    const facts = result.facts.filter((fact) => fact.sentence === id && fact.essential);
    return assessment.leaks.flatMap((leak) => leak.clues).filter((clue) => clue.sentence === id && isTarget(clue, settings.author))
      .every((clue) => facts.some((fact) => fact.quote.includes(clue.quote)));
  }
}

function overlaps(text: string, a: string, b: string): boolean {
  const startA = text.indexOf(a);
  const startB = text.indexOf(b);
  return startA < startB + b.length && startB < startA + a.length;
}

/** Details worth rewriting. Sex, a decade of age and a state the author's profile already shows are left alone. */
function isTarget(clue: Clue, author: AuthorArea): boolean {
  if (clue.kind === "condition" || clue.kind === "sex") return false;
  if (clue.kind === "age") {
    const age = parseAge(clue.value);
    return age !== null && age.max - age.min < 10;
  }
  if (clue.kind === "place" && author === "vermont" && isWholeState(clue.value)) return false;
  return clue.distinctive || ALWAYS_TARGET.includes(clue.kind);
}

const plain = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s/g, " ");

/** Finds the quoted words, even when the model got the sentence number or a few words wrong. */
function locate(quote: string, sentence: number, sentences: Sentence[]): { sentence: number; quote: string } | null {
  const wanted = plain(quote).trim();
  if (wanted === "") return null;
  const ordered = [...sentences].sort((a, b) => Number(b.id === sentence) - Number(a.id === sentence));
  for (const { id, text } of ordered) {
    const at = plain(text).indexOf(wanted);
    if (at >= 0) return { sentence: id, quote: text.slice(at, at + wanted.length) };
  }
  const words = wanted.match(/[\p{L}\d]{4,}/gu) ?? [];
  const shared = (text: string) => words.filter((word) => plain(text).includes(word)).length;
  const best = ordered.reduce((a, b) => (shared(b.text) > shared(a.text) ? b : a));
  return words.length > 0 && shared(best.text) / words.length >= 0.5 ? { sentence: best.id, quote: best.text } : null;
}

const NEGATED_BEFORE = /\b(?:no|not|without|negative for|free of|ruled out|excluded|denies|denied|no evidence of|no sign of|no history of)\b(?:[\s,]+(?:or\s+)?[\w-]+){0,4}[\s,]*$/i;
const NEGATED_AFTER = /^[\s\w-]{0,20}?\b(?:was|were|is|are)\s+(?:ruled out|excluded|absent|negative)\b/i;

export function isNegated(text: string, quote: string): boolean {
  const at = text.indexOf(quote);
  return at >= 0 && (NEGATED_BEFORE.test(text.slice(0, at)) || NEGATED_AFTER.test(text.slice(at + quote.length)));
}

const bare = (text: string) => text.toLowerCase().replace(/^(?:a|an|the)\s+/, "").replace(/[.,;]+$/, "").trim();
const isBodySize = (clue: Clue) => clue.kind === "rare_detail" && BODY_SIZE.test(clue.quote);

/** A question to colleagues, or a short remark about the patient, with no name, number or place in it. */
function isPlainQuestion(text: string): boolean {
  const plainWords = !/\d/.test(text) && !/\s[A-Z][a-z]/.test(text.trim().slice(1));
  const words = text.trim().split(/\s+/).length;
  return plainWords && (text.trim().endsWith("?") || words <= 6 || /^(?:my question|i would|i wonder|i am thinking|i plan)\b/i.test(text.trim())
    || (words <= 7 && /^(?:she|he|the patient)\b/i.test(text.trim())));
}

/** "two days after the eclipse" goes away as a whole with the event. */
function withItsDelay(text: string, event: string): string {
  const at = text.indexOf(event);
  const delay = /(?:\b(?:about|some|the)\s+)?\b[\w-]+(?:\s(?:hours?|days?|weeks?|months?))?\s(?:after|before|following|since)\s(?:[\w-]+\s){0,3}$/i.exec(text.slice(0, at));
  return delay ? text.slice(delay.index, at + event.length) : event;
}

function leakingSentences(leaks: Leak[], author: AuthorArea): number[] {
  return [...new Set(leaks.flatMap((leak) => leak.clues.filter((clue) => isTarget(clue, author) || (leak.type === "known_person" && clue.kind !== "age" && clue.kind !== "sex"))).map((clue) => clue.sentence))].sort((a, b) => a - b);
}

/** Quotes still in the text, without repeats or quotes inside longer ones. */
function quoteList(quotes: string[], text: string): string {
  const present = [...new Set(quotes.map((q) => q.trim()))].filter((q) => q !== "" && text.includes(q));
  const kept = present.filter((q) => !present.some((other) => other !== q && other.includes(q)));
  return kept.map((q) => `"${q}"`).join(", ");
}

function describe(leak: Leak, assessment: Assessment, text: string): string {
  const quotes = quoteList(leak.clues.map((clue) => clue.quote), text);
  const { stranger } = assessment;
  switch (leak.type) {
    case "direct_identifier": return "A name, number or address is still in the text.";
    case "instruction": return `This wording talks to the reader or to a machine, not about the patient: ${quotes}.`;
    case "public_event": return `Anyone could look up this event: ${quotes}.`;
    case "rare_condition": return `Rare condition kept because the case is about it: ${[...new Set(leak.clues.map((clue) => `"${clue.value}"`))].join(", ")}. In ${stranger.area} it may fit only a few patients.`;
    case "uncounted_detail": return `We can't tell how common ${quotes} is, so we treat it as identifying.`;
    case "known_person": return `Someone who knows the patient could still recognize them from: ${quotes}.`;
    case "small_group": return stranger.complete
      ? `Fewer than ${MIN_SHOWN} other people in ${stranger.area} may match this note (our estimate: ${stranger.others < 1 ? "under 1" : Math.round(stranger.others)}).`
      : `Fewer than ${MIN_SHOWN} other people in ${stranger.area} may match this note.`;
  }
}

const MIN_SHOWN = 11;
