import type { Model, ModelReply, ModelRequest } from "../engine/model";

/** Model calls that went out for one note, keyed so the same run can be replayed without the API. */
export type Recording = { note: string; author: "vermont" | "hidden"; replies: Record<string, ModelReply> };

/** The parts of a request that decide the answer. The system prompt and schema follow from the role. */
export async function requestKey(request: Pick<ModelRequest, "role" | "input" | "maxTokens">): Promise<string> {
  const bytes = new TextEncoder().encode(`${request.role}\n${request.maxTokens}\n${request.input}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Sends one call at a time to our server, which holds the key and the prompts. */
export function proxyModel(url: string): Model {
  return {
    name: "proxy",
    async complete({ role, input, maxTokens }) {
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role, input, maxTokens }),
        });
        if (!response.ok) return { ok: false, reason: "unavailable" };
        return (await response.json()) as ModelReply;
      } catch {
        return { ok: false, reason: "unavailable" };
      }
    },
  };
}

/** Replays recorded answers in the real engine. A request that was not recorded gets no answer, so no green light. */
export function replayModel(recording: Recording): Model {
  return {
    name: "replay",
    async complete(request) {
      return recording.replies[await requestKey(request)] ?? { ok: false, reason: "unavailable" };
    },
  };
}

/** Wraps a model and keeps every answer, to build a replayable demo. */
export function recordingModel(inner: Model, into: Record<string, ModelReply>): Model {
  return {
    name: `recording ${inner.name}`,
    async complete(request) {
      const reply = await inner.complete(request);
      into[await requestKey(request)] = reply;
      return reply;
    },
  };
}
