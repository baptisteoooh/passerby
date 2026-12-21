// Records every model call for a few fictional notes, so the site can replay them in the real engine for free.
// Usage: npx tsx scripts/record-demo.ts <cases.json> <out-dir> <id> [id...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { anthropicModel } from "../src/engine/anthropic";
import { protect } from "../src/engine/loop";
import type { ModelReply } from "../src/engine/model";
import { recordingModel, replayModel, type Recording } from "../src/client/models";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const [file, out, ...ids] = process.argv.slice(2);
if (!file || !out || ids.length === 0) throw new Error("usage: record-demo <cases.json> <out-dir> <id>...");
const cases = JSON.parse(readFileSync(file, "utf8")) as { id: string; note: string }[];
mkdirSync(out, { recursive: true });

for (const id of ids) {
  const note = cases.find((c) => c.id === id)?.note;
  if (!note) throw new Error(`no case ${id}`);
  const replies: Record<string, ModelReply> = {};
  const live = await protect(note, recordingModel(anthropicModel(), replies), { author: "vermont" });
  const recording: Recording = { note, author: "vermont", replies };
  const replayed = await protect(note, replayModel(recording), { author: "vermont" });
  const same = replayed.verdict === live.verdict && replayed.text === live.text && replayed.reasons.join() === live.reasons.join();
  writeFileSync(`${out}/${id}.json`, JSON.stringify(recording));
  console.log(id, live.verdict, `${Object.keys(replies).length} calls`, same ? "replay identical" : "REPLAY DIFFERS");
}
