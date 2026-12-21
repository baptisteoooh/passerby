// Local server for development: serves web/ and relays engine calls like the deployed function.
// Usage: npx tsx scripts/serve.ts [port]
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { anthropicModel } from "../src/engine/anthropic";
import { createRelay } from "../src/server/relay";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const relay = createRelay(anthropicModel());
const root = join(process.cwd(), "web");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/complete") {
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (raw.length > 100_000) break; }
    let body: unknown = null;
    try { body = JSON.parse(raw); } catch {}
    const { status, reply } = await relay(body, req.socket.remoteAddress ?? "local");
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(reply));
    return;
  }
  const path = normalize(join(root, decodeURIComponent((req.url ?? "/").split("?")[0]!)));
  const file = path.startsWith(root) && existsSync(path) && statSync(path).isDirectory() ? join(path, "index.html") : path;
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
}).listen(Number(process.argv[2] ?? 8787), "127.0.0.1", () => console.log(`http://127.0.0.1:${process.argv[2] ?? 8787}`));
