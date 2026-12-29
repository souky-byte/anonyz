import Tesseract from 'tesseract.js';
import type { RecognizeRegion, RecognizedLine } from '@doccloak/core/pdf';
import { OCR_WORKERS, startWorker, toInput } from './ocr-engine.ts';

export { OCR_WORKERS };
let all: Promise<Tesseract.Worker>[] = [];
let idle: Tesseract.Worker[] = [];
let queue: ((w: Tesseract.Worker) => void)[] = [];

async function take(): Promise<Tesseract.Worker> {
  const w = idle.pop();
  if (w) return w;
  if (all.length < OCR_WORKERS) {
    const p = new Promise<Tesseract.Worker>((ok, fail) => {
      const no = (e: unknown) =>
        fail(new Error('Rozpoznávání textu z obrázku se nespustilo: ' + (e instanceof Error ? e.message : String(e))));
      startWorker(no).then(ok, no);
    });
    all.push(p);
    return p;
  }
  return new Promise((ok) => queue.push(ok));
}
const give = (w: Tesseract.Worker) => {
  const q = queue.shift();
  if (q) q(w);
  else idle.push(w);
};

export async function releaseOcr() {
  const a = all;
  all = [];
  idle = [];
  queue = [];
  for (const w of a) await w.then((x) => x.terminate()).catch(() => {});
}

export const recognize: RecognizeRegion = async (source, r, dpi) => {
  const w = r.x1 - r.x0,
    h = r.y1 - r.y0;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(source as CanvasImageSource, r.x0, r.y0, w, h, 0, 0, w, h);
  const worker = await take();
  try {
    let best: RecognizedLine[] = [],
      letters = 0;
    const whole = h > 1200;
    for (const mode of whole ? [Tesseract.PSM.AUTO] : [Tesseract.PSM.AUTO, Tesseract.PSM.SINGLE_BLOCK]) {
      await worker.setParameters({ tessedit_pageseg_mode: mode, user_defined_dpi: String(Math.round(dpi)) });
      const { data } = await worker.recognize(toInput(c), {}, { blocks: true });
      const lines = (data.blocks ?? [])
        .flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
        .map((l) => ({
          baseline: l.baseline,
          words: l.words
            .filter((x) => x.text.trim())
            .map((x) => ({
              text: x.text.trim(),
              bbox: x.bbox,
              confidence: x.confidence,
              symbols: x.symbols.filter((s) => s.text.trim()).map((s) => ({ text: s.text, bbox: s.bbox })),
            })),
        }))
        .filter((l) => l.words.length);
      const n = lines.reduce((a, l) => a + l.words.reduce((q, x) => q + x.text.length, 0), 0);
      if (n > letters) {
        best = lines;
        letters = n;
      }
    }
    return best;
  } finally {
    give(worker);
  }
};
