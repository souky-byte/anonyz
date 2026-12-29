/** Náhrada src/ocr-engine.ts na serveru: OCR běží v obyčejných vláknech Node a češtinu čte z disku. */
import type { Canvas } from '@napi-rs/canvas';
import Tesseract from 'tesseract.js';
import { BASE } from './assets.ts';

export const OCR_WORKERS = Number(process.env.ANONYZ_OCR ?? 2);
export const startWorker = async (fail: (e: unknown) => void) =>
  Tesseract.createWorker('ces', 1, { langPath: BASE, gzip: false, cacheMethod: 'none', errorHandler: fail });
export const toInput = (c: HTMLCanvasElement) =>
  (c as unknown as Canvas).toBuffer('image/png') as unknown as HTMLCanvasElement;
