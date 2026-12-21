import { anthropicModel } from "../src/engine/anthropic";
import { createRelay } from "../src/server/relay";

const relay = createRelay(anthropicModel());

/** Vercel function: one model call for the engine running in the browser. */
export async function POST(request: Request): Promise<Response> {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  let body: unknown;
  try { body = await request.json(); } catch { body = null; }
  const { status, reply } = await relay(body, client);
  return Response.json(reply, { status, headers: { "cache-control": "no-store" } });
}
