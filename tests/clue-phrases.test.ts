import { expect, test } from "vitest";
import { cluePhrases, type TokenChance } from "../src/engine/clue-phrases";

/** Gives a chance to every word written with a mark: "word^9" means 0.9. */
function read(marked: string) {
  let note = "";
  const tokens: TokenChance[] = [];
  for (const piece of marked.split(" ")) {
    const [word, chance] = piece.split("^") as [string, string?];
    if (note) note += " ";
    tokens.push([note.length, note.length + word.length, Number(chance ?? 0) / 10, "hobby"]);
    note += word;
  }
  return cluePhrases(note, tokens).map((p) => p.quote);
}

test("joins the words of a clue, even over one weak word", () => {
  expect(read("He plays^9 the^1 tuba^9 in^8 a^8 band,^8 and coughs.")).toEqual(["plays the tuba in a band"]);
});

test("drops lone empty words, vague ages and unsure phrases", () => {
  expect(read("The^9 woman often stares^5 at length in^9 her^9 sixties.^9")).toEqual([]);
  expect(read("A 46-year-old^9 man.")).toEqual([]);
});

test("does not join two sentences, nor cut a word", () => {
  expect(read("She sings.^9 Boats^9 too.")).toEqual(["sings", "Boats"]);
  expect(cluePhrases("a beekeeper", [[2, 5, 0.9, "job"], [5, 11, 0.9, "job"]]).map((p) => p.quote)).toEqual(["beekeeper"]);
});
