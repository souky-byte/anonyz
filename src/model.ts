import { asset, assetUrl } from './assets.ts';
import { detectInChunks } from './chunks.ts';
import { detect, type Finding, type ModelSpan } from './detect/index.ts';

/** Každé vlákno drží vlastní kopii modelu, proto jich není víc než šest. */
const LANES = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1));
type Lane = (text: string) => Promise<ModelSpan[]>;
const lanes: (Promise<Lane> | undefined)[] = [];

const lane = (n: number) =>
  (lanes[n] ??= start().catch((e) => {
    lanes[n] = undefined;
    throw e;
  }));
async function start(): Promise<Lane> {
  const [url, model, tokenizer] = await Promise.all([
    assetUrl('model.worker.js'),
    asset('model.onnx'),
    asset('tokenizer.json'),
  ]);
  const w = new Worker(url);
  const failed = (e: ErrorEvent) => new Error('Rozpoznávání se nespustilo: ' + e.message);
  const ask = (msg: object) =>
    new Promise<any>((ok, no) => {
      w.onerror = (e) => no(failed(e));
      w.onmessage = ({ data }) => (data.error ? no(new Error(data.error)) : ok(data));
      w.postMessage(msg);
    });
  await ask({ model, tokenizer });
  return async (text) => (await ask({ text })).spans;
}
export const warmUp = () => void lane(0).catch(() => {});

export const find = async (text: string, onProgress: (part: number) => void, hints?: Finding[]): Promise<Finding[]> =>
  detect(text, await detectInChunks(text, LANES, async (chunk, n) => (await lane(n))(chunk), onProgress), hints);
