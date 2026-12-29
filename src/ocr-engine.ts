import Tesseract from 'tesseract.js';
import { asset, assetUrl } from './assets.ts';

export const OCR_WORKERS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
export async function startWorker(errorHandler: (e: unknown) => void): Promise<Tesseract.Worker> {
  const [workerPath, data] = await Promise.all([assetUrl('ocr.worker.js'), asset('ces.traineddata')]);
  return Tesseract.createWorker([{ code: 'ces', data } as unknown as string], 1, {
    workerPath,
    workerBlobURL: false,
    cacheMethod: 'none',
    errorHandler,
  });
}
export const toInput = (c: HTMLCanvasElement) => c;
