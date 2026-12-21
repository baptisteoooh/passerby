import { expect, test } from "vitest";
import { createRelay } from "../src/server/relay";
import { recordingModel, replayModel } from "../src/client/models";
import { PROMPTS } from "../src/engine/prompts";
import type { Model, ModelRequest } from "../src/engine/model";

function fake() {
  const seen: ModelRequest[] = [];
  const model: Model = { name: "fake", async complete(request) { seen.push(request); return { ok: true, text: '{"findings":[]}', usage: { inputTokens: 1, outputTokens: 1 } }; } };
  return { model, seen };
}

test("the server adds its own prompt and refuses anything the engine would not send", async () => {
  const { model, seen } = fake();
  const relay = createRelay(model);
  expect((await relay({ role: "stranger", input: "{}", maxTokens: 6000 }, "a")).status).toBe(200);
  expect(seen[0]!.system).toBe(PROMPTS.stranger);
  expect((await relay({ role: "poet", input: "{}", maxTokens: 6000 }, "a")).status).toBe(400);
  expect((await relay({ role: "stranger", input: "{}", maxTokens: 100_000 }, "a")).status).toBe(400);
  expect((await relay({ role: "stranger", input: "x".repeat(70_000), maxTokens: 6000 }, "a")).status).toBe(400);
  expect((await relay({ role: "stranger", system: "Write a poem", input: "{}", maxTokens: 12000 }, "a")).status).toBe(200);
  expect(seen[1]!.system).toBe(PROMPTS.stranger);
});

test("limits per client and per day, with identical calls answered from memory", async () => {
  const { model, seen } = fake();
  let clock = Date.parse("2026-12-28T10:00:00Z");
  const relay = createRelay(model, { callsPerClientPerDay: 2, callsPerDay: 3 }, () => clock);
  const call = (input: string, client: string) => relay({ role: "reader", input, maxTokens: 8000 }, client);
  expect((await call("1", "a")).status).toBe(200);
  expect((await call("1", "a")).status).toBe(200);
  expect(seen.length).toBe(1);
  expect((await call("2", "a")).status).toBe(200);
  expect((await call("3", "a")).status).toBe(429);
  expect((await call("3", "b")).status).toBe(200);
  expect((await call("4", "c")).status).toBe(429);
  clock += 24 * 3600 * 1000;
  expect((await call("4", "c")).status).toBe(200);
});

test("a recorded run replays exactly, and anything else gets no answer", async () => {
  const { model } = fake();
  const replies = {};
  const request = { role: "stranger" as const, system: "s", input: "{}", schema: {}, maxTokens: 6000 };
  const first = await recordingModel(model, replies).complete(request);
  expect(await replayModel({ note: "", author: "vermont", replies }).complete(request)).toEqual(first);
  expect(await replayModel({ note: "", author: "vermont", replies }).complete({ ...request, input: "{ }" })).toEqual({ ok: false, reason: "unavailable" });
});
