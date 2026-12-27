// Nezávislé čtení výstupu: vše, co v souboru je, včetně metadat a atributů.
import fs from 'node:fs'; import JSZip from 'jszip'; import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
export const SECRETS = {
  docx: ['Metadata Autorová', 'Titulková', 'Upravil Poslední', 'odkaz.skryty', 'Hedvika', 'Záhlavová', '606 111 222', 'Komentátor', 'Zbyňka', 'Poznámky', '607 333 444', 'Oldřicha', 'Čárového', 'Popisková', 'Leona', 'Rámečková', 'Bartoloměj', 'Rozdělen', 'Dlouhá 12', '110 00', 'Jarmila', 'Smazaná', '805305', 'Vladimír', 'Neviditelný', 'Radovan', 'Tabulka', 'Zahradní 77', '537 01', '750714'],
  pdf: ['Pdf Autorka', 'Tajný Název', 'Klíčová', 'Květuš', 'Pedefov', '4. 4. 1949', 'Krátká 8', '602 00', '495404', '608 222 333', 'Hugo', 'Druhý', '2000145399', 'Ludmila', 'Neviditelná', 'Mojmír', 'Svislý', '609 444 555', '601 555 666', 'Radana', 'Začerněn', 'Formular', 'Vyplneny', 'Nováčková', 'Autor Anotace', 'Priloha Tajna'],
  png: ['Blanka', 'Skenov', '7. 8. 1962', 'Polní 33', '543 01', 'Rostislav', 'Fotk', '840229', '723 456 789', '2000145399'],
  xlsx: ['Dobromila', 'Sešitov', '777321654', 'Lesní 45', 'Ctirad', 'Buňka', '602111999', 'Větrná', 'Autor Sešitu', 'Vavřin', 'Komentář', '608 777 666'],
};
/** Co musí zůstat čitelné. */
export const KEEP = { docx: ['45 000 Kč', 'Jméno', 'Ulice', 'Smlouva o dílo'], pdf: ['60 000 Kč', 'DAROVACÍ SMLOUVA'], png: ['25 000 Kč'], xlsx: ['Jméno', 'Mzda', '42000'] };
export async function dump(buf) {
  if (buf.subarray(0, 2).toString() === 'PK') { const z = await JSZip.loadAsync(buf); let s = ''; for (const n in z.files) if (/\.(xml|rels|vml)$/.test(n)) { const x = await z.file(n).async('string'); s += x.replace(/<[^>]+>/g, '') + '\n' + [...x.matchAll(/="([^"]*)"/g)].map((m) => m[1]).join('\n') + '\n'; } return s; }
  const d = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise; let s = JSON.stringify(await d.getMetadata()) + JSON.stringify(await d.getAttachments()) + JSON.stringify(await d.getOutline());
  for (let i = 1; i <= d.numPages; i++) { const p = await d.getPage(i); s += '\n' + (await p.getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('') + JSON.stringify(await p.getAnnotations()); } return s;
}
const flat = (s) => s.replace(/\s+/g, '');
export const present = (s, list) => list.filter((x) => flat(s).includes(flat(x)));
