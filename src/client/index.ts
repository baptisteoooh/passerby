import { z } from "zod";
import { protect, type Result, type Settings } from "../engine/loop";
import { proxyModel, replayModel, type Recording } from "./models";

// Extension pages forbid eval: zod must not try to compile its parsers.
z.config({ jitless: true });

export type { Recording, Result };

/** Runs the real engine on recorded answers: no network, no cost. */
export function runDemo(recording: Recording, onProgress?: Settings["onProgress"]): Promise<Result> {
  return protect(recording.note, replayModel(recording), { author: recording.author, onProgress });
}

/** Runs the engine in the page; each model call goes through our server. Nothing is sent before this is called. */
export function runLive(note: string, author: Settings["author"], server: string, onProgress?: Settings["onProgress"]): Promise<Result> {
  return protect(note, proxyModel(`${server}/api/complete`), { author, onProgress });
}
