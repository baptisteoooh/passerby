import { z } from "zod";

export type Role = "reader" | "stranger" | "acquaintance" | "defender" | "guardian";

export type ModelRequest = {
  role: Role;
  system: string;
  input: string;
  schema: Record<string, unknown>;
  maxTokens: number;
};

export type Usage = { inputTokens: number; outputTokens: number };
export type FailureReason = "refused" | "truncated" | "unavailable" | "invalid";
export type ModelReply = { ok: true; text: string; usage: Usage } | { ok: false; reason: FailureReason; usage?: Usage };

/** Any provider that returns JSON for a schema can drive the loop. */
export type Model = { name: string; complete(request: ModelRequest): Promise<ModelReply> };

const text = z.string();
const sentence = z.number().int();

export const ReaderOutput = z.object({
  facts: z.array(z.object({
    sentence,
    quote: text,
    category: z.enum(["diagnosis", "symptom", "medication", "allergy", "measurement", "procedure", "timeline",
      "pregnancy", "exposure", "patient_age", "outcome", "other_clinical"]),
    necessity: z.enum(["essential", "supporting"]),
    must_keep: z.array(text),
  })),
});

export const AttackOutput = z.object({
  findings: z.array(z.object({
    sentence,
    quote: text,
    attribute: z.enum(["direct_id", "age", "sex", "place", "occupation", "family", "origin", "community",
      "institution", "public_event", "date", "rare_detail", "condition"]),
    value: text,
    basis: z.enum(["stated", "inferred"]),
    confidence: z.enum(["high", "medium", "low"]),
    distinctive: z.boolean(),
  })),
});

export const DefenderOutput = z.object({
  edits: z.array(z.object({ sentence, light: text, strong: text, kept_on_purpose: z.array(text) })),
});

export const GuardianOutput = z.object({
  reviews: z.array(z.object({
    edit_id: text,
    fact_id: text,
    verdict: z.enum(["preserved", "acceptable_broader", "lost", "contradicted", "added"]),
  })),
});

export const ROLES: Role[] = ["reader", "stranger", "acquaintance", "defender", "guardian"];
export const MAX_TOKENS: Record<Role, number> = { reader: 8000, stranger: 6000, acquaintance: 6000, defender: 8000, guardian: 5000 };
export const OUTPUTS: Record<Role, z.ZodType> = {
  reader: ReaderOutput, stranger: AttackOutput, acquaintance: AttackOutput, defender: DefenderOutput, guardian: GuardianOutput,
};

/** The JSON Schema sent to the API for an output type. */
export function jsonSchema(output: z.ZodType): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(output, {
    // The API answers 400 to numeric limits, which zod adds to every integer.
    override: ({ jsonSchema }) => { delete jsonSchema.minimum; delete jsonSchema.maximum; },
  }) as Record<string, unknown>;
  return schema;
}

export type AskResult<T> = { ok: true; value: T } | { ok: false; reason: FailureReason };

/** Calls the model once; only a truncated answer is retried, with twice the room. */
export async function ask<T>(
  model: Model, role: Role, system: string, input: unknown, output: z.ZodType<T>,
  onUsage: (role: Role, usage: Usage) => void,
): Promise<AskResult<T>> {
  const request = { role, system, input: JSON.stringify(input), schema: jsonSchema(output), maxTokens: MAX_TOKENS[role] };
  let reply = await model.complete(request);
  if (reply.usage) onUsage(role, reply.usage);
  if (!reply.ok && reply.reason === "truncated") {
    reply = await model.complete({ ...request, maxTokens: request.maxTokens * 2 });
    if (reply.usage) onUsage(role, reply.usage);
  }
  if (!reply.ok) return { ok: false, reason: reply.reason };
  try {
    return { ok: true, value: output.parse(JSON.parse(reply.text)) };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}
