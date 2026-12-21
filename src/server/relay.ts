import { MAX_TOKENS, OUTPUTS, ROLES, jsonSchema, type Model, type ModelReply, type Role } from "../engine/model";
import { PROMPTS } from "../engine/prompts";
import { requestKey } from "../client/models";

/** The engine's largest request for a 6,000-character note stays well under this. */
const MAX_INPUT = 60_000;

export type Limits = { callsPerClientPerDay: number; callsPerDay: number };
export const DEFAULT_LIMITS: Limits = { callsPerClientPerDay: 80, callsPerDay: 3_000 };

/**
 * Relays one engine call to the model. It is not an open proxy: the client names a role and sends its input,
 * and the server adds its own prompt and schema. Counters live in memory, so on a serverless host they hold per
 * instance; the real ceiling is the spending limit set on the API account. The note is never logged.
 */
export function createRelay(model: Model, limits: Limits = DEFAULT_LIMITS, now = () => Date.now()) {
  let day = "";
  let total = 0;
  const perClient = new Map<string, number>();
  const cache = new Map<string, ModelReply>();

  return async function relay(body: unknown, client: string): Promise<{ status: number; reply: ModelReply | { error: string } }> {
    const request = parse(body);
    if (!request) return { status: 400, reply: { error: "bad request" } };

    const key = await requestKey(request);
    const cached = cache.get(key);
    if (cached) return { status: 200, reply: cached };

    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; total = 0; perClient.clear(); }
    const used = perClient.get(client) ?? 0;
    if (used >= limits.callsPerClientPerDay || total >= limits.callsPerDay) return { status: 429, reply: { error: "daily limit reached" } };
    perClient.set(client, used + 1);
    total += 1;

    const reply = await model.complete({
      role: request.role, system: PROMPTS[request.role], input: request.input,
      schema: jsonSchema(OUTPUTS[request.role]), maxTokens: request.maxTokens,
    });
    if (reply.ok) {
      if (cache.size > 2_000) cache.clear();
      cache.set(key, reply);
    }
    return { status: 200, reply };
  };
}

function parse(body: unknown): { role: Role; input: string; maxTokens: number } | null {
  if (typeof body !== "object" || body === null) return null;
  const { role, input, maxTokens } = body as Record<string, unknown>;
  if (typeof role !== "string" || !ROLES.includes(role as Role)) return null;
  if (typeof input !== "string" || input.length === 0 || input.length > MAX_INPUT) return null;
  // Only the sizes the engine itself asks for: the usual one, or twice it after a truncated answer.
  const base = MAX_TOKENS[role as Role];
  if (maxTokens !== base && maxTokens !== base * 2) return null;
  return { role: role as Role, input, maxTokens };
}
