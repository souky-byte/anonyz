/** Protokol o anonymizaci: co a jak se skrylo, bez jediného skrytého údaje. Dá se založit ke spisu. */
import { deaccent, FIRST_NAMES, stem, SURNAMES } from './detect/names.ts';
import { LABELS, TYPES, type PiiType } from './detect/types.ts';
import type { Style } from './settings.ts';

export interface ReportDoc {
  output: string;
  source: string;
  sha256: string | null;
  counts: Partial<Record<PiiType, number>>;
  unsure: number;
  readable: number;
  regions: number;
  removedPages: number[];
  notes: string[];
}
const STYLE: Record<Style, string> = {
  znacka: 'značkou, kterou lze s převodním klíčem vrátit',
  popisek: 'obecným popiskem, nevratně',
  pruh: 'černým pruhem, nevratně',
};
export function report(
  docs: ReportDoc[],
  o: { version: string; style: Style; organizace: string; checked: boolean; date?: Date },
): string {
  const L: string[] = [
    'PROTOKOL O ANONYMIZACI',
    '',
    ...(o.organizace ? [`Organizace: ${o.organizace}`] : []),
    `Datum: ${(o.date ?? new Date()).toLocaleString('cs-CZ', { dateStyle: 'long', timeStyle: 'short' })}`,
    `Nástroj: Anonyz ${o.version}, zpracování bez přístupu k síti`,
    `Údaje nahrazeny: ${STYLE[o.style]}`,
    `Kontrola člověkem: ${o.checked ? 'potvrzena u všech dokumentů' : 'neproběhla, dokumenty prošly automaticky'}`,
    '',
  ];
  for (const d of docs) {
    L.push(d.output, `  Původní název: ${d.source}`);
    if (d.sha256) L.push(`  Otisk výstupu (SHA-256): ${d.sha256}`);
    const c = TYPES.filter((t) => d.counts[t]);
    L.push(c.length ? '  Skryto:' : '  Skryto: nic', ...c.map((t) => `    ${LABELS[t][0]}: ${d.counts[t]}×`));
    if (d.unsure) L.push(`  Z toho nejistých údajů: ${d.unsure}`);
    if (d.readable) L.push(`  Nalezené údaje ponechané čitelné: ${d.readable}`);
    if (d.regions) L.push(`  Ručně zakryté plochy: ${d.regions}`);
    if (d.removedPages.length) L.push(`  Vynechané strany: ${d.removedPages.map((p) => p + 1).join(', ')}`);
    L.push(...d.notes.map((n) => `  Poznámka: ${n}`), '');
  }
  L.push(
    'Protokol neobsahuje skryté údaje. Program může něco přehlédnout, za kontrolu odpovídá člověk.',
    '',
    'Zkontroloval(a): ______________________    Podpis: ______________________',
    '',
  );
  return L.join('\r\n');
}

/** Název souboru často obsahuje jméno klienta. Skryté údaje, známá jména a dlouhá čísla v něm nahradí písmeno X. */
export function cleanName(name: string, hidden: Iterable<string>): string {
  const secret = new Set<string>();
  for (const v of hidden)
    for (const w of deaccent(v).split(/[^\p{L}\p{N}]+/u))
      if (w.length > 2) secret.add(/\d/.test(w) ? w.toLowerCase() : stem(w));
  const base = name
    .replace(/\.[^.]+$/, '')
    .normalize('NFC')
    .replace(/[\p{L}\p{N}]+/gu, (w) => {
      const s = stem(w);
      return secret.has(s) ||
        secret.has(deaccent(w).toLowerCase()) ||
        (w.length > 2 && (FIRST_NAMES.has(s) || SURNAMES.has(s))) ||
        w.replace(/\D/g, '').length > 5
        ? 'X'
        : w;
    });
  return (
    base
      .replace(/[\\/:*?"<>|\p{Cc}]/gu, '_')
      .replace(/X(?:[\s_.-]+X)+/g, 'X')
      .slice(0, 100)
      .trim() || 'dokument'
  );
}
