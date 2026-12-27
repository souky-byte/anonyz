/** Otevření dokumentu a zápis anonymizované kopie. Původní soubor se nikdy nemění. */
import JSZip from 'jszip';
import { PDFDocument } from '@cantoo/pdf-lib';
import { readDocx, readXlsx, writeAnonymizedDocxWithReport, writeAnonymizedXlsxWithReport, isUnsupportedDocumentError } from '@doccloak/core/dom';
import { applyPdfEdits, isPdfFile, PdfVerifyError, readPdf, writeAnonymizedPdfWithReport, type PdfExtraction, type PdfRegion } from '@doccloak/core/pdf';
import { loadPdfWorker, BASE } from './assets.ts';
import { OCR_WORKERS, recognize, releaseOcr } from './ocr.ts';
import { applySpans } from './vault.ts';

export type Kind = 'pdf' | 'docx' | 'xlsx' | 'text';
export interface Opened { name: string; kind: Kind; text: string; notes: string[]; file: File; ext: string; pdf?: PdfExtraction; images: number }
export type Edit = { start: number; end: number; replacement: string };
export interface Written { blob: Blob; ext: string; notes: string[] }

const TEXT = /\.(?:txt|md|csv|tsv|json|log|xml|html?|eml|srt|vtt|ya?ml|ini|rtf)$/i;
const IMAGE = /\.(?:png|jpe?g|webp|bmp|gif)$/i;
export const ACCEPT = '.pdf,.docx,.xlsx,.txt,.md,.csv,.tsv,.json,.log,.xml,.html,.eml,.srt,.vtt,.yaml,.yml,.png,.jpg,.jpeg,.webp,.bmp';
const MB = 1024 * 1024;

const pdfAssets = async () => ({ pdfjsWorkerUrl: await loadPdfWorker(), cMapUrl: BASE + 'cmaps/', standardFontDataUrl: BASE + 'standard_fonts/', wasmUrl: BASE + 'wasm/', fontsUrl: BASE + 'fonts/' });

export async function openFile(file: File, step: (s: string, part?: number) => void, password?: string): Promise<Opened> {
  const name = file.name, ext = /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? '';
  if (file.size > 50 * MB) throw new Error('Soubor je větší než 50 MB. Rozdělte ho na menší části.');
  if (ext === '.rtf') throw new Error('RTF neumíme bezpečně upravit. Otevřete ho ve Wordu nebo LibreOffice a uložte jako .docx.');
  step('Čtu dokument');
  const base = { name, file, ext, notes: [] as string[], images: 0 };
  if (/\.docx$/i.test(name) || /\.xlsx$/i.test(name)) {
    const kind: Kind = ext === '.docx' ? 'docx' : 'xlsx';
    const x = kind === 'docx' ? await readDocx(file) : await readXlsx(file);
    const images = Object.keys(x.zip.files).filter((f) => /\/media\//.test(f) && !x.zip.files[f].dir).length;
    const notes = [...new Set(x.unredactable.map((u) => u.kind))].flatMap((k) => (k === 'embedded-object' ? ['V dokumentu je vložený objekt (například tabulka). Do výstupu se nedostane.'] : []));
    if (x.empty) throw new Error('V dokumentu není žádný text.');
    if (kind === 'xlsx') notes.push('Krátká čísla v buňkách (částky, počty) se neprohledávají a zůstanou čitelná.');
    return { ...base, kind, text: x.plainText, images, notes };
  }
  if (isPdfFile(name) || IMAGE.test(name)) {
    const input = IMAGE.test(name) ? await imageToPdf(file) : file;
    const pdf = await readPdf(input, {
      assets: await pdfAssets(), password, recognizeText: recognize, ocrConcurrency: OCR_WORKERS,
      onOcrProgress: (done, total) => total && step(`Čtu text z obrázků, strana ${Math.min(done + 1, total)} z ${total}`, done / total),
    }).finally(releaseOcr);
    const notes: string[] = [];
    const blind = pdf.pages.filter((p) => p.imageOnly && !p.ocrWholePage).map((p) => p.index + 1);
    if (blind.length) notes.push(`Na ${blind.length > 1 ? 'stranách' : 'straně'} ${blind.join(', ')} je jen obrázek bez čitelného textu. Projděte ${blind.length > 1 ? 'je' : 'ji'} v zobrazení stran.`);
    if (pdf.pages.some((p) => p.ocrText || p.ocrReadWords)) notes.push('Část textu je přečtená z obrázku a může v ní být chyba. Podpisy a razítka zakryjte na stranách tažením myši.');
    const what: Record<string, string> = { annotations: 'komentáře a poznámky', 'form-fields': 'vyplněná políčka formuláře', attachments: 'přílohy', outlines: 'záložky', signatures: 'elektronický podpis', javascript: 'skripty' };
    const gone = pdf.removed.map((r) => what[r.kind]).filter(Boolean);
    if (gone.length) notes.push(`Z výstupu se odstraní celé: ${[...new Set(gone)].join(', ')}.`);
    return { ...base, ext: '.pdf', kind: 'pdf', text: pdf.plainText, pdf, notes };
  }
  if (TEXT.test(name)) {
    const buf = await file.arrayBuffer(); let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1250').decode(buf); }
    text = text.replace(/\r\n?/g, '\n'); if (!text.trim()) throw new Error('Soubor je prázdný.');
    return { ...base, kind: 'text', text };
  }
  const advice: Record<string, string> = { '.doc': 'Starý formát .doc otevřete ve Wordu nebo LibreOffice a uložte jako .docx.', '.xls': 'Starý formát .xls uložte jako .xlsx.', '.odt': 'Dokument .odt uložte v LibreOffice jako .docx.', '.ods': 'Tabulku .ods uložte v LibreOffice jako .xlsx.', '.heic': 'Fotku HEIC uložte jako JPG.' };
  throw new Error(advice[ext] ?? 'Tento formát neumíme. Vložte PDF, Word (.docx), Excel (.xlsx), text nebo obrázek.');
}

/** Fotku překreslí (tím zmizí EXIF s polohou) a vloží na stranu PDF. */
async function imageToPdf(file: File): Promise<Blob> {
  let bmp: ImageBitmap; try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('Obrázek se nepodařilo otevřít. Zkuste ho uložit jako JPG nebo PNG.'); }
  const k = Math.min(1, 3500 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  const jpg = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Obrázek je příliš velký.'))), 'image/jpeg', 0.92));
  const d = await PDFDocument.create(); const img = await d.embedJpg(await jpg.arrayBuffer()); const w = c.width > c.height ? 842 : 595; const h = (w * c.height) / c.width;
  d.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  return new Blob([(await d.save()) as Uint8Array<ArrayBuffer>]);
}

/** Ručně zakryté plochy zmizí i z textu. Z údaje zakrytého jen zčásti se skryje i zbytek. */
export function withRegions(doc: Opened, edits: Edit[], regions: PdfRegion[]): { doc: Opened; edits: Edit[] } {
  if (!regions.length || !doc.pdf) return { doc, edits };
  const { extraction, kept } = applyPdfEdits(doc.pdf, { regions });
  const moved = edits.flatMap((e) => kept.flatMap((k) => { const a = Math.max(e.start, k.from), b = Math.min(e.end, k.from + k.length); return b > a ? [{ start: k.to + a - k.from, end: k.to + b - k.from, replacement: e.replacement }] : []; }));
  return { doc: { ...doc, pdf: extraction, text: extraction.plainText }, edits: moved };
}

export async function writeFile(doc: Opened, edits: Edit[], opts: { asText: boolean; dropImages: boolean }): Promise<Written> {
  const values = [...new Map(edits.map((e) => [doc.text.slice(e.start, e.end), e.replacement])).entries()].map(([value, replacement]) => ({ value, replacement }));
  if (opts.asText || doc.kind === 'text') {
    const out = applySpans(doc.text, edits); assertClean(out, values.map((v) => v.value));
    return { blob: new Blob([out], { type: 'text/plain;charset=utf-8' }), ext: doc.kind === 'text' ? doc.ext || '.txt' : '.txt', notes: [] };
  }
  try {
    if (doc.kind === 'pdf') {
      const r = await writeAnonymizedPdfWithReport(doc.pdf!, edits, values, { assets: await pdfAssets(), allowUnredactable: true });
      const n = r.rasterizedPages.length; return { blob: r.blob, ext: '.pdf', notes: n ? [`${n} ${n === 1 ? 'strana se uložila' : 'stran se uložilo'} jako obrázek, protože text na ní nešel bezpečně upravit.`] : [] };
    }
    // Zapisovač mění přečtený dokument, proto se pokaždé čte znovu z původního souboru.
    if (doc.kind === 'docx') {
      const x = await readDocx(doc.file); refuseUnknown(x.unredactable);
      const r = await writeAnonymizedDocxWithReport(x, edits, values, { acceptTrackedChanges: true, allowUnredactable: true });
      return finishOffice(r.blob, doc, values.map((v) => v.value), opts.dropImages);
    }
    const x = await readXlsx(doc.file); refuseUnknown(x.unredactable);
    return finishOffice((await writeAnonymizedXlsxWithReport(x, edits, values, { allowUnredactable: true })).blob, doc, values.map((v) => v.value), opts.dropImages);
  } catch (e) {
    if (e instanceof PdfVerifyError) throw new Error('Závěrečná kontrola našla v PDF údaj, který měl zmizet. Soubor proto nevydáme. Zkuste místo PDF uložit jen text.');
    throw e;
  }
}

function refuseUnknown(parts: { kind: string; label: string }[]) {
  const bad = parts.filter((p) => p.kind !== 'embedded-object' && p.kind !== 'printer-settings');
  if (bad.length) throw new Error(`Soubor obsahuje části, které neumíme bezpečně vyčistit (${bad.map((b) => b.label).join(', ')}). Zkopírujte obsah do nového dokumentu, nebo uložte jen text.`);
}

const unxml = (s: string) => s.replace(/<\/(?:w:p|w:tr|a:p|si|row|c)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n as string]!);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Poslední pojistka: žádný zakrytý údaj nesmí být v hotovém souboru. */
export function assertClean(out: string, values: string[]) {
  for (const v of values) {
    if (v.replace(/[^\p{L}\p{N}]/gu, '').length < 4) continue;
    if (new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(v.trim()).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'u').test(out)) throw new Error(`Závěrečná kontrola našla v souboru údaj, který měl zmizet („${v}“). Soubor proto nevydáme.`);
  }
}

async function finishOffice(blob: Blob, doc: Opened, values: string[], dropImages: boolean): Promise<Written> {
  const zip = await JSZip.loadAsync(blob); const notes: string[] = []; let dropped = 0, objects = 0;
  for (const [path, f] of Object.entries(zip.files)) {
    if (f.dir) continue; const date = new Date(Date.UTC(1980, 0, 1));
    if (/\.(?:xml|rels|vml)$/i.test(path)) {
      let x = await f.async('string');
      // Popisky obrázků pro nevidomé často obsahují jméno a při čtení nejsou vidět.
      const y = x.replace(/<(?:\w+:)?(?:docPr|cNvPr)\b[^>]*>/g, (t) => t.replace(/\s(?:descr|title)="[^"]*"/g, ''));
      if (y !== x) zip.file(path, (x = y), { date });
      assertClean(unxml(x) + '\n' + [...x.matchAll(/="([^"]*)"/g)].map((m) => unxml(m[1])).join('\n'), values);
    } else if (/\/media\//.test(path)) {
      const clean = dropImages ? null : await redraw(await f.async('blob'), path);
      if (!clean) dropped++; zip.file(path, clean ?? (await blankImage(path)), { date });
    } else if (/\/(?:embeddings|printerSettings)\//.test(path)) { objects++; zip.file(path, new Uint8Array(0), { date }); }
  }
  if (dropped) notes.push(`Odstraněné obrázky: ${dropped}.`); if (objects) notes.push(`Odstraněné vložené objekty: ${objects}.`);
  const type = doc.kind === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return { blob: await zip.generateAsync({ type: 'blob', mimeType: type, compression: 'DEFLATE' }), ext: doc.ext, notes };
}

const mimeOf = (p: string) => (/\.jpe?g$/i.test(p) ? 'image/jpeg' : /\.webp$/i.test(p) ? 'image/webp' : 'image/png');
const toBlob = (c: HTMLCanvasElement, type: string) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.92));
/** Překreslením zmizí EXIF (poloha, čas, telefon). Co prohlížeč neumí překreslit, to se odstraní. */
async function redraw(b: Blob, path: string): Promise<Blob | null> {
  if (!/\.(?:png|jpe?g|webp|gif|bmp)$/i.test(path)) return null;
  try { const bmp = await createImageBitmap(b); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d')!.drawImage(bmp, 0, 0); return await toBlob(c, mimeOf(path)); } catch { return null; }
}
async function blankImage(path: string): Promise<Blob> { const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d')!; g.fillStyle = '#d9dedc'; g.fillRect(0, 0, 8, 8); return (await toBlob(c, mimeOf(path)))!; }

export function explain(e: unknown): string {
  if (isUnsupportedDocumentError(e)) return ({ encrypted: 'heslo', 'too-large': 'Dokument je příliš velký: nejvýš 50 MB a 500 stran.', 'invalid-package': 'Soubor je poškozený nebo má jinou příponu, než jaký je. Otevřete ho a uložte znovu.', 'unrecognized-namespace': 'Dokument je v neobvyklé variantě formátu. Otevřete ho ve Wordu a uložte znovu.' } as Record<string, string>)[e.code] ?? 'Dokument neumíme bezpečně zpracovat: ' + e.message;
  // JSZip u nečitelného .docx a .xlsx hlásí anglicky vnitřnosti zipu.
  if (e instanceof Error && /zip|central directory|corrupted/i.test(e.message)) return 'Soubor je poškozený nebo má jinou příponu, než jaký je. Otevřete ho a uložte znovu.';
  return e instanceof Error ? e.message : String(e);
}
