import { Tokenizer } from "@huggingface/tokenizers";
import { cluePhrases, type CluePhrase, type TokenChance } from "./clue-phrases";

/** Runs the network on one note: token numbers in, one row of label chances per token out. */
export type RunClueNet = (ids: number[]) => Promise<ArrayLike<number>>;
export type ClueFinder = { chances(note: string): Promise<TokenChance[]>; find(note: string): Promise<CluePhrase[]> };

/** Tokens the network reads at once. Longer notes are read in overlapping windows. */
const WINDOW = 510;
const OVERLAP = 100;

/**
 * The small model that finds clues, without any choice of runtime: the page gives `run`.
 * `labels` are "O", then "B-job", "I-job"…; the chance of a clue is everything but "O".
 */
export function clueFinder(run: RunClueNet, tokenizerJson: object, tokenizerConfig: object, labels: string[]): ClueFinder {
  const tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig);
  const [first, last] = [tokenizer.token_to_id("[CLS]"), tokenizer.token_to_id("[SEP]")];
  if (first === undefined || last === undefined) throw new Error("The tokenizer of the clue finder has no start or end mark.");

  async function chances(note: string): Promise<TokenChance[]> {
    const ids = tokenizer.encode(note, { add_special_tokens: false }).ids;
    const spots = placeTokens(note, ids.map((id) => tokenizer.decode([id], { clean_up_tokenization_spaces: false })));
    const found: TokenChance[] = [];
    for (let from = 0; ; from += WINDOW - OVERLAP) {
      const part = ids.slice(from, from + WINDOW);
      const rows = await run([first!, ...part, last!]);
      part.forEach((_, i) => {
        const spot = spots[from + i];
        if (!spot) return;
        const row = Array.from({ length: labels.length }, (_, k) => rows[(i + 1) * labels.length + k]!);
        let best = 1;
        for (let k = 2; k < row.length; k++) if (row[k]! > row[best]!) best = k;
        const old = found.find((t) => t[0] === spot[0] && t[1] === spot[1]);
        if (!old) found.push([...spot, 1 - row[0]!, labels[best]!.slice(2)]);
        else if (1 - row[0]! > old[2]) { old[2] = 1 - row[0]!; old[3] = labels[best]!.slice(2); }
      });
      if (from + WINDOW >= ids.length) return found;
    }
  }
  return { chances, find: async (note) => cluePhrases(note, await chances(note)) };
}

/** Place of each token in the note, or null for a token whose text is not found (half of a special character). */
export function placeTokens(note: string, pieces: string[]): ([number, number] | null)[] {
  let from = 0;
  return pieces.map((piece) => {
    const word = piece.trim();
    const at = word ? note.indexOf(word, from) : -1;
    if (at < 0 || at - from > 12) return null;
    from = at + word.length;
    return [at, from];
  });
}
