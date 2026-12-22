import type { TokenChance } from "./clue-phrases";

/** The deciding part of the clue finder: a few plain matrices, applied to the vector the model gives for each token. */
export type ClueHead = { size: number; labels: string[]; eps: number; dense: string; norm: string; weight: string; bias: string };

/** Numbers stored on 16 bits, written in base64. */
function unpack(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: bytes.length / 2 }, (_, i) => {
    const h = view.getUint16(i * 2, true), sign = h & 0x8000 ? -1 : 1, power = (h >> 10) & 31, rest = h & 1023;
    return sign * (power === 0 ? rest * 2 ** -24 : (1 + rest / 1024) * 2 ** (power - 15));
  });
}

/** Error function, precise to about 1e-7: the "gelu" step of the model needs it. */
function erf(x: number): number {
  const t = 1 / (1 + 0.5 * Math.abs(x));
  const r = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806
    + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? 1 - r : r - 1;
}

export function clueHead(head: ClueHead): (vector: ArrayLike<number>) => { chance: number; kind: string } {
  const [dense, norm, weight, bias] = [head.dense, head.norm, head.weight, head.bias].map(unpack) as [Float32Array, Float32Array, Float32Array, Float32Array];
  const n = head.size;
  return (vector) => {
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < n; j++) sum += dense[i * n + j]! * vector[j]!;
      x[i] = sum * 0.5 * (1 + erf(sum / Math.SQRT2));
    }
    const mean = x.reduce((a, b) => a + b, 0) / n;
    const spread = Math.sqrt(x.reduce((a, b) => a + (b - mean) ** 2, 0) / n + head.eps);
    const scores = head.labels.map((_, k) => {
      let sum = bias[k]!;
      for (let i = 0; i < n; i++) sum += weight[k * n + i]! * ((x[i]! - mean) / spread) * norm[i]!;
      return sum;
    });
    const top = Math.max(...scores);
    const parts = scores.map((s) => Math.exp(s - top));
    const total = parts.reduce((a, b) => a + b, 0);
    let best = 1;
    for (let k = 2; k < parts.length; k++) if (parts[k]! > parts[best]!) best = k;
    return { chance: 1 - parts[0]! / total, kind: head.labels[best]!.slice(2) };
  };
}

/** Puts each token back at its place in the note. A token whose text is not found keeps the note readable: it is skipped. */
export function placeTokens(note: string, pieces: string[], scores: { chance: number; kind: string }[]): TokenChance[] {
  const placed: TokenChance[] = [];
  let from = 0;
  pieces.forEach((piece, i) => {
    const word = piece.trim();
    if (!word || !scores[i]) return;
    const at = note.indexOf(word, from);
    if (at < 0 || at - from > 12) return;
    placed.push([at, at + word.length, scores[i].chance, scores[i].kind]);
    from = at + word.length;
  });
  return placed;
}
