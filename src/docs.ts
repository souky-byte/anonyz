/** Otevření dokumentu a zápis anonymizované kopie. Původní soubor se nikdy nemění. */
import JSZip from 'jszip';
import {
  readDocx,
  readXlsx,
  writeAnonymizedDocxWithReport,
  writeAnonymizedXlsxWithReport,
  isUnsupportedDocumentError,
} from '@doccloak/core/dom';
import type { PdfExtraction, PdfRegion } from '@doccloak/core/pdf';
import { readDocText } from '@doccloak/core';
import { loadPdfWorker, BASE } from './assets.ts';
import { COLUMN } from './detect/rules.ts';
import type { Finding } from './detect/types.ts';
import { readPackage, writePackage } from './formats/package.ts';
import { attributes, hider, scrubber } from './formats/scrub.ts';
import { emlToText, htmlToText, makeDocx, rtfToText } from './formats/text.ts';
import { renameWorkbook, workbookNames } from './formats/workbook.ts';
import { OCR_WORKERS, recognize, releaseOcr } from './ocr.ts';
import { readJson, writeJson, type JsonSource } from './json.ts';
import { cleanCheck, writeText, type Replacement } from './text.ts';

export type Kind = 'pdf' | 'docx' | 'xlsx' | 'odt' | 'ods' | 'pptx' | 'text';
export const KIND_NAME: Record<Kind, string> = {
  pdf: 'PDF',
  docx: 'Word',
  xlsx: 'Excel',
  odt: 'ODT',
  ods: 'ODS',
  pptx: 'PowerPoint',
  text: 'Text',
};
export interface Opened {
  name: string;
  kind: Kind;
  text: string;
  notes: string[];
  file: File;
  ext: string;
  pdf?: PdfExtraction;
  images: number;
  /** nálezy ze stavby tabulky */ hints?: Finding[];
  /** názvy listů a oblastí připojené na konec textu, `at` je jejich začátek */ names?: { at: number; list: string[] };
  /** z textu se vyrobí nový Word */ rebuild?: boolean;
  bom?: boolean;
  /** původní JSON a místa v něm */ json?: JsonSource;
}
export type Edit = Replacement;
export interface Written {
  blob: Blob;
  ext: string;
  notes: string[];
}

const TEXT = /\.(?:txt|md|csv|tsv|json|log|xml|srt|vtt|ya?ml|ini)$/i;
const IMAGE = /\.(?:png|jpe?g|webp|bmp|gif)$/i;
const MB = 1024 * 1024;

/** Knihovny pro PDF se načtou, až když přijde PDF nebo obrázek. Server tak Word a Excel nezdržuje. */
const pdfLibrary = () => import('@doccloak/core/pdf');
const pdfAssets = async () => ({
  pdfjsWorkerUrl: await loadPdfWorker(),
  cMapUrl: BASE + 'cmaps/',
  standardFontDataUrl: BASE + 'standard_fonts/',
  wasmUrl: BASE + 'wasm/',
  fontsUrl: BASE + 'fonts/',
});

export async function openFile(
  file: File,
  step: (s: string, part?: number) => void,
  password?: string,
): Promise<Opened> {
  const name = file.name,
    ext = /\.[^.]+$/.exec(name.trim())?.[0].toLowerCase() ?? '';
  if (file.size > 50 * MB) throw new Error('Soubor je větší než 50 MB. Rozdělte ho na menší části.');
  step('Čtu dokument');
  // Zaheslovaný Office soubor není zip, ale starý kontejner OLE.
  if (
    /^\.(?:docx|xlsx|pptx)$/.test(ext) &&
    new Uint8Array(await file.slice(0, 4).arrayBuffer()).join() === '208,207,17,224'
  )
    throw new Error('Dokument je chráněný heslem, nebo je ve starém formátu. Otevřete ho a uložte znovu bez hesla.');
  const base = { name, file, ext, notes: [] as string[], images: 0 };
  if (/\.docx$/i.test(name) || /\.xlsx$/i.test(name)) {
    const kind: Kind = ext === '.docx' ? 'docx' : 'xlsx';
    const x = kind === 'docx' ? await readDocx(file) : await readXlsx(file);
    const images = Object.keys(x.zip.files).filter((f) => /\/media\//.test(f) && !x.zip.files[f].dir).length;
    const notes = [...new Set(x.unredactable.map((u) => u.kind))].flatMap((k) =>
      k === 'embedded-object' ? ['V dokumentu je vložený objekt (například tabulka). Do výstupu se nedostane.'] : [],
    );
    if (x.empty) throw new Error('V dokumentu není žádný text.');
    if (kind === 'xlsx') notes.push(NUMBERS_NOTE);
    const list = kind === 'xlsx' ? await workbookNames(x.zip) : [];
    const text = x.plainText + list.map((n) => '\n' + n.replace(/[\s_]/g, ' ')).join('');
    return {
      ...base,
      kind,
      text,
      names: list.length ? { at: x.plainText.length, list } : undefined,
      images,
      notes,
      hints: kind === 'xlsx' ? columnHints(x as Awaited<ReturnType<typeof readXlsx>>) : undefined,
    };
  }
  if (ext === '.odt' || ext === '.ods' || ext === '.pptx') {
    const kind = ext.slice(1) as 'odt' | 'ods' | 'pptx';
    const x = await readPackage(file, kind);
    if (!x.text.trim()) throw new Error('V dokumentu není žádný text.');
    return { ...base, kind, text: x.text, images: x.images, notes: x.notes };
  }
  if (ext === '.doc' || ext === '.rtf') {
    const buf = await file.arrayBuffer();
    let text: string;
    const head = new Uint8Array(buf.slice(0, 5));
    const rtf = String.fromCharCode(...head) === '{\\rtf';
    if (rtf) text = rtfToText(new Uint8Array(buf));
    else if (ext === '.rtf') throw new Error(BROKEN);
    else
      try {
        text = readDocText(buf);
      } catch (e) {
        throw isUnsupportedDocumentError(e)
          ? new Error(
              (e.code as string) === 'encrypted'
                ? 'Dokument je chráněný heslem. Otevřete ho a uložte bez hesla.'
                : 'Tenhle starý dokument .doc neumíme bezpečně přečíst. Otevřete ho ve Wordu nebo LibreOffice a uložte jako .docx.',
            )
          : new Error(BROKEN);
      }
    if (!rtf) text = withoutFields(text);
    text = text
      .replace(/\r\n?|[\u000b\u000c]/g, '\n')
      .replace(/\u0007/g, '\t')
      .replace(/\u0013[^\u0014\u0015]*\u0014?|\u0015/g, '')
      .replace(/[\u0000-\u0008\u000e-\u001f]/g, '')
      .replace(/\t\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!text) throw new Error('V dokumentu není žádný text.');
    return {
      ...base,
      ext: '.docx',
      kind: 'text',
      text,
      rebuild: true,
      notes: [
        (rtf ? 'Z RTF' : 'Ze starého formátu') +
          ' bereme jen text. Uloží se jako nový Word bez obrázků a formátování.' +
          (rtf ? '' : ' Může v něm být i text dřív smazaný ve sledovaných změnách a komentáře, projděte ho celý.'),
      ],
    };
  }
  if (ext === '.eml' || ext === '.html' || ext === '.htm') {
    const raw = new Uint8Array(await file.arrayBuffer());
    const text = ext === '.eml' ? emlToText(raw) : htmlToText(decodeText(raw));
    if (!text.trim()) throw new Error('V souboru není žádný text.');
    return {
      ...base,
      ext: '.txt',
      kind: 'text',
      text,
      notes: [
        ext === '.eml'
          ? 'Uloží se jako text. Obsah příloh se do výstupu nedostane, anonymizujte je zvlášť.'
          : 'Uloží se jen viditelný text stránky.',
      ],
    };
  }
  if (ext === '.pdf' || IMAGE.test(name)) {
    const input = IMAGE.test(name) ? await imageToPdf(file) : file;
    const { readPdf } = await pdfLibrary();
    // Knihovna chybu čtení obrázku spolkne a stranu nechá být. Člověk se o ní musí dozvědět.
    let failure: Error | undefined;
    const pdf = await readPdf(input, {
      assets: await pdfAssets(),
      password,
      recognizeText: (...region) =>
        recognize(...region).catch((e) => {
          failure ??= e as Error;
          throw e;
        }),
      ocrConcurrency: OCR_WORKERS,
      onOcrProgress: (done, total) =>
        total && step(`Čtu text z obrázků, strana ${Math.min(done + 1, total)} z ${total}`, done / total),
    }).finally(releaseOcr);
    if (failure && !pdf.plainText.trim()) throw new Error(`Text z obrázku se nepodařilo přečíst. ${failure.message}`);
    const notes: string[] = [];
    if (failure)
      notes.push(
        'Text v některých obrázcích se nepodařilo přečíst. Projděte strany a údaje v obrázcích zakryjte tažením myši.',
      );
    const unread = pdf.pages
      .filter((p) => !p.imageOnly && p.ocrMissingLines && !p.ocrReadWords)
      .map((p) => p.index + 1);
    if (unread.length)
      notes.push(
        `V obrázku na ${unread.length > 1 ? 'stranách' : 'straně'} ${unread.join(', ')} může být text, který jsme nepřečetli. Projděte ${unread.length > 1 ? 'je' : 'ji'} v zobrazení stran.`,
      );
    const blind = pdf.pages.filter((p) => p.imageOnly && !p.ocrWholePage).map((p) => p.index + 1);
    if (blind.length)
      notes.push(
        `Na ${blind.length > 1 ? 'stranách' : 'straně'} ${blind.join(', ')} je jen obrázek bez čitelného textu. Projděte ${blind.length > 1 ? 'je' : 'ji'} v zobrazení stran.`,
      );
    if (pdf.pages.some((p) => p.ocrText || p.ocrReadWords))
      notes.push(
        'Část textu je přečtená z obrázku a může v ní být chyba. Podpisy a razítka zakryjte na stranách tažením myši.',
      );
    const what: Record<string, string> = {
      annotations: 'komentáře a poznámky',
      'form-fields': 'vyplněná políčka formuláře',
      attachments: 'přílohy',
      outlines: 'záložky',
      signatures: 'elektronický podpis',
      javascript: 'skripty',
    };
    const gone = pdf.removed.map((r) => what[r.kind]).filter(Boolean);
    if (gone.length) notes.push(`Z výstupu se odstraní celé: ${[...new Set(gone)].join(', ')}.`);
    return { ...base, ext: '.pdf', kind: 'pdf', text: pdf.plainText, pdf, notes };
  }
  if (TEXT.test(name)) {
    const raw = new Uint8Array(await file.arrayBuffer());
    let text = decodeText(raw).replace(/\r\n?/g, '\n');
    if (!text.trim()) throw new Error('Soubor je prázdný.');
    if (ext === '.json') {
      const { text: readable, ...json } = readJson(text) ?? { text: '' };
      if (readable) return { ...base, kind: 'text', text: readable, json: json as JsonSource };
    }
    // „Nov\\u00e1k“ a „Nov&#225;k“ by se jménem nestaly nikdy, výstup je vždy v UTF-8.
    if (ext === '.json')
      text = text.replace(/\\u([0-9a-f]{4})/gi, (m, h) =>
        parseInt(h, 16) >= 0xa0 ? String.fromCharCode(parseInt(h, 16)) : m,
      );
    if (ext === '.xml')
      text = text
        .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (m, h, d) => {
          const c = h ? parseInt(h, 16) : Number(d);
          return c >= 0xa0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
        })
        .replace(/^(<\?xml[^>]*encoding=)(["'])[^"']*\2/, '$1$2UTF-8$2');
    // Excel pozná češtinu v CSV jen podle značky na začátku souboru.
    return { ...base, kind: 'text', text, bom: /^\.[ct]sv$/.test(ext) };
  }
  const advice: Record<string, string> = {
    '.docm': 'Dokument s makry uložte jako .docx.',
    '.xlsm': 'Sešit s makry uložte jako .xlsx.',
    '.ppt': 'Starý formát .ppt uložte jako .pptx.',
    '.odp': 'Prezentaci .odp uložte jako .pptx.',
    '.msg': 'Zprávu z Outlooku uložte jako text nebo ji vytiskněte do PDF.',
    '.pages': 'Dokument z Pages vyexportujte jako Word nebo PDF.',
    '.zip': 'Archiv nejdřív rozbalte a vložte jednotlivé dokumenty.',
    '.xls': 'Starý formát .xls uložte jako .xlsx.',
    '.heic': 'Fotku HEIC uložte jako JPG.',
  };
  throw new Error(
    advice[ext] ??
      'Tento formát neumíme. Vložte PDF, Word, Excel, PowerPoint, OpenDocument, text, e-mail nebo obrázek.',
  );
}

const BROKEN = 'Soubor je poškozený nebo má jinou příponu, než jaký je. Otevřete ho a uložte znovu.';
const NUMBERS_GONE = 'Čísla v buňkách a vzorce jsou odstraněné.';
export const NUMBERS_NOTE =
  'Krátká čísla v buňkách (mzdy, počty) se neprohledávají a zůstanou čitelná. Můžete je při uložení odstranit všechna.';
function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  if (b.subarray(0, 4000).includes(0)) throw new Error('Tohle není textový soubor. Zkontrolujte jeho příponu.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1250').decode(b);
  }
}

/** Sloupec nadepsaný „Příjmení“ obsahuje příjmení, i když je žádný slovník nezná. Text buněk přitom leží v souboru mimo tabulku. */
function columnHints(x: Awaited<ReturnType<typeof readXlsx>>): Finding[] {
  const spans = new Map<Element, { start: number; end: number }>();
  const grow = (e: Element | null, a: number, b: number) => {
    if (!e) return;
    const s = spans.get(e);
    if (s) {
      s.start = Math.min(s.start, a);
      s.end = Math.max(s.end, b);
    } else spans.set(e, { start: a, end: b });
  };
  const shared: Element[] = [];
  const out: Finding[] = [];
  const done = new Set<string>();
  for (const p of x.contentParts) {
    if (p.path === 'xl/sharedStrings.xml') shared.push(...p.xmlDoc.getElementsByTagNameNS('*', 'si'));
    if (p.path === 'xl/sharedStrings.xml' || p.path.startsWith('xl/worksheets/'))
      for (const n of p.textNodes)
        grow(n.element.closest(p.path === 'xl/sharedStrings.xml' ? 'si' : 'c'), n.flatStart, n.flatEnd);
  }
  for (const p of x.contentParts)
    if (p.path.startsWith('xl/worksheets/')) {
      let columns = new Map<number, Finding['type']>();
      for (const row of p.xmlDoc.getElementsByTagNameNS('*', 'row')) {
        let at = 0; // Adresa buňky (r) je nepovinná, bez ní buňka navazuje na předchozí
        const cells = [...row.children]
          .filter((c) => c.localName === 'c')
          .map((c) => {
            const ref = (c.getAttribute('r') ?? '').replace(/[^A-Z]/g, '');
            at = ref ? [...ref].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) : at + 1;
            const i =
              c.getAttribute('t') === 's'
                ? shared[Number([...c.children].find((e) => e.localName === 'v')?.textContent)]
                : c;
            const s = i && spans.get(i);
            return { col: at, s, v: s ? x.plainText.slice(s.start, s.end).trim() : '' };
          });
        const heads = cells.map((c) => COLUMN.find(([re]) => re.test(c.v))?.[1]);
        if (heads.filter(Boolean).length > (columns.size ? 1 : 0)) {
          columns = new Map(cells.flatMap((c, i) => (heads[i] ? [[c.col, heads[i]!] as const] : [])));
          continue;
        }
        for (const c of cells) {
          const type = columns.get(c.col);
          if (!type || !c.s || !/[\p{L}\d]/u.test(c.v) || c.v.length > 120) continue;
          const k = c.s.start + type;
          if (!done.has(k)) {
            done.add(k);
            out.push({ type, start: c.s.start, end: c.s.end, sure: true, by: 'pravidlo' });
          }
        }
      }
    }
  return out;
}

/** Fotku překreslí (tím zmizí EXIF s polohou) a vloží na stranu PDF. */
async function imageToPdf(file: File): Promise<Blob> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Obrázek se nepodařilo otevřít. Zkuste ho uložit jako JPG nebo PNG.');
  }
  const k = Math.min(1, 3500 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const jpg = await new Promise<Blob>((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(new Error('Obrázek je příliš velký.'))), 'image/jpeg', 0.92),
  );
  const { PDFDocument } = await import('@cantoo/pdf-lib');
  const d = await PDFDocument.create();
  const img = await d.embedJpg(await jpg.arrayBuffer());
  const w = c.width > c.height ? 842 : 595;
  const h = (w * c.height) / c.width;
  d.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  return new Blob([(await d.save()) as Uint8Array<ArrayBuffer>]);
}

/** Starý Word má v textu i kódy polí: HYPERLINK "adresa", PAGE, SHAPE. A konec řádku tabulky jako dva tabulátory. */
const withoutFields = (t: string) =>
  t
    .replace(
      / ?\b(?:(?:HYPERLINK|PAGEREF|REF|SEQ|STYLEREF|TOC|EMBED|INCLUDEPICTURE)(?:\s+(?:\\[a-z*@#]+|"[^"\n]*"|_\w+|MERGEFORMAT|(?:Word|Excel|PowerPoint|Package|Visio)\.?\S*))+|(?:PAGE|NUMPAGES|SHAPE|FORMTEXT|FORMCHECKBOX)(?:\s+\\\*\s+MERGEFORMAT)?(?= )) ?/g,
      '',
    )
    .replace(/\t\t/g, '\n');

/** Ručně zakryté plochy zmizí i z textu. Z údaje zakrytého jen zčásti se skryje i zbytek. */
export async function withRegions(
  doc: Opened,
  edits: Edit[],
  regions: PdfRegion[],
  removedPages: number[] = [],
): Promise<{ doc: Opened; edits: Edit[] }> {
  if ((!regions.length && !removedPages.length) || !doc.pdf) return { doc, edits };
  if (removedPages.length >= doc.pdf.pages.length)
    throw new Error('Vynechali jste všechny strany. Aspoň jednu nechte.');
  const { applyPdfEdits } = await pdfLibrary();
  const { extraction, kept } = applyPdfEdits(doc.pdf, { regions, removedPages });
  const moved = edits.flatMap((e) =>
    kept.flatMap((k) => {
      const a = Math.max(e.start, k.from),
        b = Math.min(e.end, k.from + k.length);
      return b > a ? [{ start: k.to + a - k.from, end: k.to + b - k.from, replacement: e.replacement }] : [];
    }),
  );
  return { doc: { ...doc, pdf: extraction, text: extraction.plainText }, edits: moved };
}

export async function writeFile(
  doc: Opened,
  edits: Edit[],
  opts: { asText: boolean; dropImages: boolean; dropNumbers?: boolean },
): Promise<Written> {
  const values = [...new Map(edits.map((e) => [doc.text.slice(e.start, e.end), e.replacement])).entries()].map(
    ([value, replacement]) => ({ value, replacement }),
  );
  const table = doc.kind === 'xlsx' || doc.kind === 'ods';
  if (opts.asText && opts.dropNumbers && table) {
    // Čísla zmizí při zápisu tabulky, text se proto bere až z hotové.
    const w = await writeFile(doc, edits, { ...opts, asText: false });
    const { text } = await openFile(new File([w.blob], 'tabulka' + doc.ext), () => {});
    return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), ext: '.txt', notes: [NUMBERS_GONE] };
  }
  if (opts.asText || doc.kind === 'text') {
    let out = writeText(doc.text, edits);
    if (doc.json) {
      out = writeJson(doc.json, edits);
      cleanCheck(values.map((v) => v.value))(readJson(out)!.text);
    }
    if (doc.rebuild && !opts.asText) return { blob: await makeDocx(out), ext: '.docx', notes: [] };
    return {
      blob: new Blob([doc.bom ? '\ufeff' : '', out], { type: 'text/plain;charset=utf-8' }),
      ext: doc.kind === 'text' && !doc.rebuild ? doc.ext || '.txt' : '.txt',
      notes: [],
    };
  }
  try {
    if (doc.kind === 'pdf') {
      const { writeAnonymizedPdfWithReport } = await pdfLibrary();
      const r = await writeAnonymizedPdfWithReport(doc.pdf!, edits, values, {
        assets: await pdfAssets(),
        allowUnredactable: true,
      });
      const n = r.rasterizedPages.length;
      return {
        blob: r.blob,
        ext: '.pdf',
        notes: n
          ? [
              `${n} ${n === 1 ? 'strana se uložila' : 'stran se uložilo'} jako obrázek, protože text na ní nešel bezpečně upravit.`,
            ]
          : [],
      };
    }
    // Zapisovač mění přečtený dokument, proto se pokaždé čte znovu z původního souboru.
    if (doc.kind === 'docx') {
      const x = await readDocx(doc.file);
      refuseUnknown(x.unredactable);
      const r = await writeAnonymizedDocxWithReport(x, edits, values, {
        acceptTrackedChanges: true,
        allowUnredactable: true,
      });
      return finishOffice(await JSZip.loadAsync(r.blob), doc, values, opts);
    }
    if (doc.kind !== 'xlsx')
      return finishOffice(
        await writePackage(
          await readPackage(doc.file, doc.kind as 'odt'),
          doc.kind as 'odt',
          edits,
          values,
          !!opts.dropNumbers,
        ),
        doc,
        values,
        opts,
      );
    let file = doc.file;
    const end = doc.names?.at ?? doc.text.length;
    if (doc.names) {
      let at = end;
      const touched = new Set(
        doc.names.list.filter((n) => {
          const a = at + 1;
          at = a + n.length;
          return edits.some((e) => e.start < at && e.end > a);
        }),
      );
      const hide = hider(values);
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      await renameWorkbook(zip, (n) => touched.has(n) || hide(n) !== n);
      file = new File([(await zip.generateAsync({ type: 'uint8array' })) as Uint8Array<ArrayBuffer>], file.name);
    }
    const x = await readXlsx(file);
    refuseUnknown(x.unredactable);
    if (doc.names && x.plainText !== doc.text.slice(0, end))
      throw new Error('Sešit se nepodařilo bezpečně upravit. Uložte ho jen jako text.');
    edits = edits.filter((e) => e.start < end).map((e) => ({ ...e, end: Math.min(e.end, end) }));
    return finishOffice(
      await JSZip.loadAsync((await writeAnonymizedXlsxWithReport(x, edits, values, { allowUnredactable: true })).blob),
      doc,
      values,
      opts,
    );
  } catch (e) {
    if ((e as Error).name === 'PdfVerifyError')
      throw new Error(
        'Závěrečná kontrola našla v PDF údaj, který měl zmizet. Soubor proto nevydáme. Zkuste místo PDF uložit jen text.',
      );
    throw e;
  }
}

function refuseUnknown(parts: { kind: string; label: string }[]) {
  const bad = parts.filter((p) => p.kind !== 'embedded-object' && p.kind !== 'printer-settings');
  if (bad.length)
    throw new Error(
      `Soubor obsahuje části, které neumíme bezpečně vyčistit (${bad.map((b) => b.label).join(', ')}). Zkopírujte obsah do nového dokumentu, nebo uložte jen text.`,
    );
}

const unxml = (s: string) =>
  s
    .replace(/<\/(?:w:p|w:tr|a:p|si|row|c|text:p|text:h|table:table-cell|c:pt)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(
      /&(lt|gt|quot|apos|amp);/g,
      (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n as string]!,
    );
const MIME: Partial<Record<Kind, string>> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
};
/** Čísla v buňkách, jejich vzorce a stejná čísla uložená podruhé u grafů a kontingenčních tabulek. */
const withoutNumbers = (x: string, path: string) =>
  /xl\/worksheets\/[^/]+$/.test(path)
    ? x.replace(/<((?:\w+:)?c)\b([^>]*[^/>])?>([\s\S]*?)<\/\1>/g, (m, tag, attrs = '') =>
        // Bez typu, „n“ a „d“ (datum) jsou čísla, u ostatních buněk zmizí jen vzorec.
        /\st=(["'])(?!(?:n|d)\1)/.test(attrs)
          ? m.replace(/<((?:\w+:)?f)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g, '')
          : `<${tag}${attrs}/>`,
      )
    : /\/charts?\/|pivotCache/i.test(path)
      ? x
          .replace(/<((?:\w+:)?num(?:Cache|Lit))>[\s\S]*?<\/\1>/g, '<$1><c:ptCount val="0"/></$1>')
          .replace(/<n v="[^"]*"/g, '<n v="0"')
          .replace(/<d v="[^"]*"/g, '<d v="1900-01-01T00:00:00"')
          .replace(/\s(?:min|max)(?:Value|Date)="[^"]*"/g, '')
      : x;

async function finishOffice(
  zip: JSZip,
  doc: Opened,
  edited: { value: string; replacement: string }[],
  { dropImages, dropNumbers }: { dropImages: boolean; dropNumbers?: boolean },
): Promise<Written> {
  const notes: string[] = [];
  let dropped = 0,
    objects = 0;
  const check = cleanCheck(edited.map((v) => v.value));
  const scrub = scrubber(edited);
  for (const [path, f] of Object.entries(zip.files)) {
    if (f.dir) continue;
    const date = new Date(Date.UTC(1980, 0, 1));
    if (/\.(?:xml|rels|vml)$/i.test(path)) {
      let x = await f.async('string');
      // Popisky obrázků pro nevidomé často obsahují jméno a při čtení nejsou vidět.
      const y = x.replace(/<(?:\w+:)?(?:docPr|cNvPr)\b[^>]*>/g, (t) => t.replace(/\s(?:descr|title)="[^"]*"/g, ''));
      const z = scrub(dropNumbers && doc.kind === 'xlsx' ? withoutNumbers(y, path) : y);
      if (z !== x) zip.file(path, (x = z), { date });
      check(unxml(x) + '\n' + attributes(x).join('\n'));
    } else if (/\/media\/|(?:^|\/)Pictures\//.test(path)) {
      const clean = dropImages ? null : await redraw(await f.async('blob'), path);
      if (!clean) dropped++;
      zip.file(path, clean ?? (await blankImage(path)), { date });
    } else if (
      /\/(?:embeddings|printerSettings)\//.test(path) ||
      (/^od[ts]$/.test(doc.kind) && /^Object [^/]*$/.test(path))
    ) {
      objects++;
      zip.file(path, new Uint8Array(0), { date });
    }
  }
  if (dropped) notes.push(`Odstraněné obrázky: ${dropped}.`);
  if (objects) notes.push(`Odstraněné vložené objekty: ${objects}.`);
  if (dropNumbers && /^(?:xlsx|ods)$/.test(doc.kind)) notes.push(NUMBERS_GONE);
  const type = MIME[doc.kind]!;
  let out = zip;
  // OpenDocument musí začínat nezkomprimovaným souborem mimetype.
  if (/^od[ts]$/.test(doc.kind)) {
    out = new JSZip();
    out.file('mimetype', type, { compression: 'STORE' });
    for (const [n, f] of Object.entries(zip.files))
      if (!f.dir && n !== 'mimetype')
        out.file(n, await f.async('uint8array'), { date: new Date(Date.UTC(1980, 0, 1)), createFolders: false });
  }
  return {
    blob: await out.generateAsync({ type: 'blob', mimeType: type, compression: 'DEFLATE' }),
    ext: doc.ext,
    notes,
  };
}

const mimeOf = (p: string) => (/\.jpe?g$/i.test(p) ? 'image/jpeg' : /\.webp$/i.test(p) ? 'image/webp' : 'image/png');
const toBlob = (c: HTMLCanvasElement, type: string) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.92));
/** Překreslením zmizí EXIF (poloha, čas, telefon). Co prohlížeč neumí překreslit, to se odstraní. */
async function redraw(b: Blob, path: string): Promise<Blob | null> {
  if (!/\.(?:png|jpe?g|webp|gif|bmp)$/i.test(path)) return null;
  try {
    const bmp = await createImageBitmap(b);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    return await toBlob(c, mimeOf(path));
  } catch {
    return null;
  }
}
async function blankImage(path: string): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d9dedc';
  g.fillRect(0, 0, 8, 8);
  return (await toBlob(c, mimeOf(path)))!;
}

export function explain(e: unknown): string {
  if (isUnsupportedDocumentError(e))
    return (
      (
        {
          encrypted: 'heslo',
          'too-large': 'Dokument je příliš velký: nejvýš 50 MB a 500 stran.',
          'invalid-package': BROKEN,
          'unrecognized-namespace': 'Dokument je v neobvyklé variantě formátu. Otevřete ho ve Wordu a uložte znovu.',
        } as Record<string, string>
      )[e.code] ?? 'Dokument neumíme bezpečně zpracovat: ' + e.message
    );
  // JSZip u nečitelného .docx a .xlsx hlásí anglicky vnitřnosti zipu.
  if (e instanceof Error && /zip|central directory|corrupted/i.test(e.message)) return BROKEN;
  return e instanceof Error ? e.message : String(e);
}
