/** A sentence of the note. Joining text + gap over all sentences gives the note back exactly. */
export type Sentence = { id: number; text: string; gap: string };

export const IDENTIFYING_KINDS = [
  "direct_id", "age", "sex", "place", "occupation", "family", "origin",
  "community", "institution", "public_event", "date", "rare_detail",
] as const;
export type IdentifyingKind = (typeof IDENTIFYING_KINDS)[number];
export type ClueKind = IdentifyingKind | "condition";

/** Something in the current text that helps to recognize the patient. */
export type Clue = {
  sentence: number;
  quote: string;
  kind: ClueKind;
  /** Normalized meaning, e.g. "43", "female", "Burlington, Vermont". */
  value: string;
  basis: "stated" | "inferred";
  confidence: "high" | "medium" | "low";
  /** Sets the patient apart from most people of the same age and sex. */
  distinctive: boolean;
  /** Who found it. Code clues cannot be hidden by a model. */
  foundBy: "code" | "model";
};

/** A medical fact that edits must not damage. */
export type Fact = {
  id: string;
  sentence: number;
  quote: string;
  category: string;
  essential: boolean;
  mustKeep: string[];
};

/** What readers can learn from the author's own profile. */
export type AuthorArea = "vermont" | "hidden";
