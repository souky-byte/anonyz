/** Čtení a zápis souborů. Načítá se, až když přijde soubor: samotné knihovny (jsdom, PDF.js) stojí skoro vteřinu. */
import './dom.ts';
export { readDocx, writeRestoredDocxWithReport } from '@doccloak/core/dom';
export { explain, openFile, writeFile } from '../src/docs.ts';
