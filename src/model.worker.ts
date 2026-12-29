/** Model běží ve vlastním vlákně, aby stránka při hledání nezamrzla. Vlákno vždy zpracovává jeden kus. */
import { createRedactor, type Redactor } from '@newmean-ai/pii';

let redactor: Redactor;
export async function answer(data: {
  model?: Uint8Array<ArrayBuffer>;
  tokenizer?: Uint8Array<ArrayBuffer>;
  text?: string;
}) {
  try {
    if (data.text !== undefined)
      return { spans: (await redactor.detect(data.text)).map((s) => ({ label: s.label, start: s.start, end: s.end })) };
    const files: Record<string, Uint8Array<ArrayBuffer>> = {
      'onnx/model_q4e.onnx': data.model!,
      'tokenizer.web.json': data.tokenizer!,
    };
    redactor = await createRedactor({
      size: 'large',
      modelUrl: 'https://model.invalid/',
      cache: false,
      fetch: async (u) => {
        const b = files[String(u).replace('https://model.invalid/', '')];
        return b ? new Response(b) : new Response(null, { status: 404 });
      },
    });
    return { ready: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
if ('importScripts' in globalThis)
  self.onmessage = async ({ data }: MessageEvent) => self.postMessage(await answer(data));
