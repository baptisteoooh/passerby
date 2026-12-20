import Anthropic from "@anthropic-ai/sdk";
import type { Model } from "./model";

/** Server only: needs credentials from the environment. */
export function anthropicModel(name = "claude-haiku-5-5", client = new Anthropic({ timeout: 45_000, maxRetries: 1 })): Model {
  return {
    name,
    async complete({ system, input, schema, maxTokens }) {
      try {
        const response = await client.messages.create({
          model: name,
          max_tokens: maxTokens,
          system,
          messages: [{ role: "user", content: input }],
          output_config: { effort: "low", format: { type: "json_schema", schema } },
        });
        const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
        // A refusal arrives as a normal response: it must never look like "nothing found".
        if (response.stop_reason === "refusal") return { ok: false, reason: "refused", usage };
        if (response.stop_reason === "max_tokens") return { ok: false, reason: "truncated", usage };
        if (response.stop_reason !== "end_turn") return { ok: false, reason: "invalid", usage };
        const text = response.content.filter((block) => block.type === "text").map((block) => block.text).join("");
        return { ok: true, text, usage };
      } catch (error) {
        // Missing credentials, outage, rejected request: no answer, so no green light. The note is never logged.
        console.error("Model call failed:", error instanceof Anthropic.APIError ? `${error.status} ${error.type ?? ""}` : (error as Error).name);
        return { ok: false, reason: "unavailable" };
      }
    },
  };
}
