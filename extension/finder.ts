import type * as Ort from "onnxruntime-web";
import { clueFinder, type ClueFinder } from "../src/engine/clue-model";

export const FINDER = ["clues.onnx", "tokenizer.json", "tokenizer_config.json", "labels.json"];

/** The clue finder, for the extension and the trial page. Its files are downloaded once, then kept on this computer. */
export async function loadFinder(ort: typeof Ort, models: string, runtime: string, onBytes: (bytes: number) => void): Promise<ClueFinder["find"]> {
  const cache = await caches.open("models");
  const file = async (name: string): Promise<Response> => {
    const url = `${models}/${name}`;
    const kept = await cache.match(url);
    if (kept) return kept;
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`Could not download ${name}.`);
    const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, out) { onBytes(chunk.length); out.enqueue(chunk); } }));
    await cache.put(url, new Response(counted, { headers: { "content-type": "application/octet-stream" } }));
    return (await cache.match(url))!;
  };
  const [net, ...texts] = await Promise.all(FINDER.map(file));
  ort.env.wasm.wasmPaths = runtime;
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(new Uint8Array(await net!.arrayBuffer()), { executionProviders: "gpu" in navigator && "webgpu" in ort.env ? ["webgpu", "wasm"] : ["wasm"] });
  const [tokenizer, config, labels] = await Promise.all(texts.map((t) => t.json()));
  const row = (values: number[]) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
  return clueFinder(async (ids) => (await session.run({ input_ids: row(ids), attention_mask: row(ids.map(() => 1)) })).chances!.data as Float32Array, tokenizer, config, labels).find;
}
