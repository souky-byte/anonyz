/** Náhrada src/assets.ts na serveru: soubory leží na disku vedle programu. */
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BASE = fileURLToPath(new URL('./data/', import.meta.url));
export const loadPdfWorker = async () =>
  pathToFileURL(createRequire(import.meta.url).resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
