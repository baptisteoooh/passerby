// Builds the extension into extension/dist. Usage: node extension/build.mjs [address of the models] [address of the website]
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url)), root = here + "../", out = here + "dist/";
const models = process.argv[2] ?? "https://huggingface.co/baptisteoooh/passerby/resolve/main", site = process.argv[3] ?? "https://passerby-seven.vercel.app/";
rmSync(out, { recursive: true, force: true });
mkdirSync(out + "fonts", { recursive: true });

/**
 * The rewriting engine normally writes its worker scripts while running. Chrome forbids that in an extension,
 * so the same scripts are written here once, and the engine is told to open the files.
 */
const engine = root + "node_modules/@wllama/wllama/";
const wasm = await WebAssembly.compile(readFileSync(engine + "esm/wasm/wllama.wasm"));
const [section] = WebAssembly.Module.customSections(wasm, "wllama_js");
const generated = await build({ entryPoints: [engine + "src/workers-code/generated.ts"], write: false, format: "esm" });
const parts = await import("data:text/javascript;base64," + Buffer.from(generated.outputFiles[0].text).toString("base64"));
writeFileSync(out + "writer-worker.js", [
  "const RUN_OPTIONS = JSON.parse(decodeURIComponent(location.hash.slice(1)));",
  parts.WEBGPU_POLL_PATCH_CODE,
  `function wModuleInit() { ${new TextDecoder().decode(section).replace("var Module", "var ___Module")}; return Module; }`,
  parts.RPC_TRANSPORT_WORKER_CODE,
  parts.LLAMA_CPP_WORKER_CODE,
].join(";\n\n"));
writeFileSync(out + "storage-worker.js", parts.OPFS_UTILS_WORKER_CODE);
const openFile = { name: "open-the-worker-file", setup(b) {
  b.onLoad({ filter: /@wllama[\\/]wllama[\\/]esm[\\/]index\.js$/ }, ({ path }) => {
    const code = readFileSync(path, "utf8"), start = code.indexOf("var createWorker = "), end = code.indexOf("var cbToAsyncIter");
    if (start < 0 || end < start) throw new Error("The rewriting engine changed: check createWorker.");
    return { loader: "js", contents: code.slice(0, start) + `var createWorker = (code) => { const run = /^const RUN_OPTIONS = (\\{.*\\});/.exec(code); return new Worker(run ? "/writer-worker.js#" + encodeURIComponent(run[1]) : "/storage-worker.js", { type: "module" }); };\n` + code.slice(end) };
  });
} };

await build({
  entryPoints: ["background.ts", "panel.ts", "brain.ts"].map((name) => here + name), outdir: out, bundle: true, format: "esm", target: "chrome137",
  minify: true, define: { MODELS: JSON.stringify(models), SITE: JSON.stringify(site), WEB: "false" }, plugins: [openFile], legalComments: "none",
});
const manifest = JSON.parse(readFileSync(here + "manifest.json", "utf8"));
manifest.host_permissions = [new URL(models).origin + "/*"];
writeFileSync(out + "manifest.json", JSON.stringify(manifest, null, 2));
for (const name of ["panel.html", "panel.css", "icon-16.png", "icon-48.png", "icon-128.png"]) cpSync(here + name, out + name);
for (const name of ["gloock", "schibsted-grotesk"]) cpSync(`${root}web/fonts/${name}.woff2`, `${out}fonts/${name}.woff2`);
cpSync(engine + "esm/wasm/wllama.wasm", out + "wllama.wasm");
for (const kind of ["mjs", "wasm"]) cpSync(`${root}node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.${kind}`, `${out}ort-wasm-simd-threaded.asyncify.${kind}`);
console.log("Built extension/dist, models from " + models);
