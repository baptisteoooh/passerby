// Builds the trial page of the website into web/trial, from the code of the extension. Usage: node trial/build.mjs [address of the models]
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url)), root = here + "../", out = root + "web/trial/";
const models = process.argv[2] ?? "https://huggingface.co/baptisteoooh/passerby/resolve/main";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const all = { outdir: out, bundle: true, format: "esm", target: "es2022", minify: true, legalComments: "none", define: { MODELS: JSON.stringify(models), SITE: '"../"', WEB: "true" } };
await build({ ...all, entryPoints: [root + "extension/panel.ts"], inject: [here + "host.ts"] });
await build({ ...all, entryPoints: [here + "brain.ts"] });
writeFileSync(out + "panel.html", readFileSync(root + "extension/panel.html", "utf8").replace(/<a class="site"/, '<a class="site" hidden'));
writeFileSync(out + "panel.css", readFileSync(root + "extension/panel.css", "utf8").replaceAll('url("fonts/', 'url("../fonts/'));
const { notes } = JSON.parse(readFileSync(here + "recorded.json", "utf8"));
writeFileSync(out + "samples.json", JSON.stringify({ notes: Object.fromEntries(Object.entries(notes).map(([id, { note }]) => [id, note])) }));
for (const kind of ["mjs", "wasm"]) cpSync(`${root}node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.${kind}`, `${out}ort-wasm-simd-threaded.${kind}`);
console.log("Built web/trial");
