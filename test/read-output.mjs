// Nezávislé čtení výstupu: vše, co v souboru je, včetně metadat a atributů.
import fs from 'node:fs';
import JSZip from 'jszip';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
export const SECRETS = {
  docx: [
    'Metadata Autorová',
    'Titulková',
    'Upravil Poslední',
    'odkaz.skryty',
    'Hedvika',
    'Záhlavová',
    '606 111 222',
    'Komentátor',
    'Zbyňka',
    'Poznámky',
    '607 333 444',
    'Oldřicha',
    'Čárového',
    'Popisková',
    'Leona',
    'Rámečková',
    'Bartoloměj',
    'Rozdělen',
    'Dlouhá 12',
    '110 00',
    'Jarmila',
    'Smazaná',
    '805305',
    'Vladimír',
    'Neviditelný',
    'Radovan',
    'Tabulka',
    'Zahradní 77',
    '537 01',
    '750714',
  ],
  pdf: [
    'Pdf Autorka',
    'Tajný Název',
    'Klíčová',
    'Květuš',
    'Pedefov',
    '4. 4. 1949',
    'Krátká 8',
    '602 00',
    '495404',
    '608 222 333',
    'Hugo',
    'Druhý',
    '2000145399',
    'Ludmila',
    'Neviditelná',
    'Mojmír',
    'Svislý',
    '609 444 555',
    '601 555 666',
    'Radana',
    'Začerněn',
    'Formular',
    'Vyplneny',
    'Nováčková',
    'Autor Anotace',
    'Priloha Tajna',
  ],
  png: [
    'Blanka',
    'Skenov',
    '7. 8. 1962',
    'Polní 33',
    '543 01',
    'Rostislav',
    'Fotk',
    '840229',
    '723 456 789',
    '2000145399',
  ],
  pptx: [
    'Miloslava',
    'Prezentov',
    'Autor Prezentace',
    'Bohdan',
    'Snímkov',
    '608 111 999',
    'Radomír',
    'Odrážk',
    'odrazka',
    'Evženie',
    'Poznámkov',
    '805305',
    'Květoslav',
    'Tabulkov',
    'Lipová 14',
    '602 00',
    'Hynek',
    'Tvarov',
  ],
  vzorce: [
    'Otýli',
    'Listov',
    'Quido',
    'Bořek',
    '805305',
    '750714',
    '5.3.1980',
    '14.7.1975',
    '1980-03-05',
    '29285',
    'C3%BD',
  ],
  listy: ['"Eva"', 'Hodiny_Eva', 'Eva!', 'Horymír', 'Listopádek', 'Artagnan'],
  deleni: ['Radoslav', 'Přího', 'dová', 'Jungman', 'Králov', '776', '410 552', 'Vlastimil', 'Cha‐', 'loupk'],
  eml: ['Bronislav', 'Poštovní', '604 222 111', 'Vít', 'Odesílač', 'odesilac', '203.0.113.77', '=?UTF-8'],
  html: ['Zoja', 'Zo<b>', 'Webov', 'zoja@', '605'],
  csv: ['Žížal', 'Růžen', '604111222', 'Šťastn', 'Řehoř', '604333444', '604 111 222'],
  xlsx: [
    'Dobromila',
    'Sešitov',
    '777321654',
    'Lesní 45',
    'Ctirad',
    'Buňka',
    '602111999',
    'Větrná',
    'Autor Sešitu',
    'Vavřin',
    'Komentář',
    '608 777 666',
  ],
};
/** Co musí zůstat čitelné. */
export const KEEP = {
  deleni: ['Nájemkyně', 'strany souhlasí', '12 500 Kč'],
  docx: ['45 000 Kč', 'Jméno', 'Ulice', 'Smlouva o dílo'],
  pdf: ['60 000 Kč', 'DAROVACÍ SMLOUVA'],
  png: ['25 000 Kč'],
  xlsx: ['Jméno', 'Mzda', '42000'],
  pptx: ['Hodnocení zaměstnanců 2025', 'Jméno', 'Adresa'],
  vzorce: ['Hrubá mzda', 'Mzdy celkem', '41250', '79750', 'Vážená paní'],
  listy: ['Souhrn', 'Hodiny', '31000', 'DPH'],
  eml: ['1 250 Kč', 'reklamaci'],
  html: ['Detail zákazníka', '980 Kč'],
  csv: ['Dluh'.toLowerCase()],
};
for (const o of [SECRETS, KEEP]) Object.assign(o, { odt: o.docx, doc: o.docx, rtf: o.docx, ods: o.xlsx });
const unxml = (s) =>
  s.replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n]);
export async function dump(buf) {
  if (buf.subarray(0, 2).toString() === 'PK') {
    const z = await JSZip.loadAsync(buf);
    let s = '';
    for (const n in z.files)
      if (!z.files[n].dir && /\.(xml|rels|vml)$/.test(n)) {
        const x = await z.file(n).async('string');
        s +=
          unxml(x.replace(/<[^>]+>/g, '')) +
          '\n' +
          [...x.matchAll(/="([^"]*)"/g)].map((m) => unxml(m[1])).join('\n') +
          '\n';
      }
    return s;
  }
  if (buf.subarray(0, 4).toString() !== '%PDF') return buf.toString();
  const d = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise;
  let s =
    JSON.stringify(await d.getMetadata()) +
    JSON.stringify(await d.getAttachments()) +
    JSON.stringify(await d.getOutline());
  for (let i = 1; i <= d.numPages; i++) {
    const p = await d.getPage(i);
    s +=
      '\n' +
      (await p.getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('') +
      JSON.stringify(await p.getAnnotations());
  }
  return s;
}
// Čísla ve značkách jsou náhodná: [TELEFON_2605] není uniklé „605“.
const flat = (s) =>
  s
    .replace(/\s+/g, '')
    .replace(/(\[[A-Z]+_)\d{4,6}\]/g, '$1]')
    .toLowerCase();
export const present = (s, list) => list.filter((x) => flat(s).includes(flat(x)));
