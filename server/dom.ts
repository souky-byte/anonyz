/** To málo z prohlížeče, co potřebuje čtení a zápis dokumentů: XML, plátno a čtení souborů. Žádná síť. */
import fs from 'node:fs/promises';
import { createCanvas, loadImage } from '@napi-rs/canvas';
// @ts-expect-error jsdom nemá vlastní typy
import { JSDOM } from 'jsdom';
import { BASE } from './assets.ts';

const { DOMParser, XMLSerializer, Node, Element } = new JSDOM('').window;
class FileReader {
  result: ArrayBuffer | null = null;
  onload?: (e: { target: FileReader }) => void;
  onerror?: (e: { target: { error: unknown } }) => void;
  readAsArrayBuffer(b: Blob) {
    b.arrayBuffer().then(
      (r) => {
        this.result = r;
        this.onload?.({ target: this });
      },
      (error) => this.onerror?.({ target: { error } }),
    );
  }
}
Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  Node,
  Element,
  FileReader,
  document: {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error('Nepodporovaný prvek ' + tag);
      return createCanvas(1, 1);
    },
  },
  createImageBitmap: async (b: Blob) =>
    Object.assign(await loadImage(Buffer.from(await b.arrayBuffer())), { close() {} }),
  // Vlákno s dokumentem smí číst jen přibalené soubory. Spojení se sítí nemá čím navázat.
  fetch: async (url: unknown) => {
    const u = String(url);
    if (!u.startsWith(BASE) || u.includes('..')) throw new TypeError('Síť je vypnutá.');
    return new Response(await fs.readFile(u));
  },
});
