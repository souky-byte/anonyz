/** Značky: stejný údaj dostane stejnou značku ve všech dokumentech a převodní klíč ji umí vrátit. */
import { Identity, type PiiType } from './detect/index.ts';

export const BAR = '█████';
export interface KeyFile { format: 'anonyz-klic'; verze: 1; znacky: Record<string, string> }

export class Vault {
  readonly identity = new Identity();
  private tokens = new Map<string, string>();
  private originals = new Map<string, string>();
  /** S dřívějším klíčem dostanou stejné údaje stejné značky jako minule. */
  constructor(key?: KeyFile) { for (const [token, value] of Object.entries(key?.znacky ?? {})) { const type = /^\[([A-Z]+)_\d{4}\]$/.exec(token)?.[1] as PiiType | undefined; if (type) { this.tokens.set(this.identity.keyOf(type, value), token); this.originals.set(token, value); } } }
  token(type: PiiType, key: string, value: string): string {
    let t = this.tokens.get(key);
    // Náhodné číslo: cizí převodní klíč pak skoro jistě nedoplní nesprávné jméno.
    if (!t) { do t = `[${type}_${1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000)}]`; while (this.originals.has(t)); this.tokens.set(key, t); this.originals.set(t, value); }
    else if (type === 'OSOBA' && value.split(/\s+/).length > this.originals.get(t)!.split(/\s+/).length) this.originals.set(t, value);
    return t;
  }
  keyFile(used: Set<string>): KeyFile { return { format: 'anonyz-klic', verze: 1, znacky: Object.fromEntries([...this.originals].filter(([t]) => used.has(t))) }; }
}

export function parseKey(json: string): KeyFile {
  let k: KeyFile; try { k = JSON.parse(json); } catch { throw new Error('Tohle není převodní klíč. Vyberte soubor, který končí na „klic.json“.'); }
  if (k?.format !== 'anonyz-klic' || !k.znacky || typeof k.znacky !== 'object' || Object.values(k.znacky).some((v) => typeof v !== 'string')) throw new Error('Tohle není převodní klíč. Vyberte soubor, který končí na „klic.json“.');
  return k;
}

/** Najde značky i lehce pozměněné umělou inteligencí: „OSOBA 4829“, „[osoba_4829]“, „**[OSOBA\_4829]**“. */
export function restoreSpans(text: string, key: KeyFile) {
  const byId = new Map(Object.entries(key.znacky).map(([t, v]) => [t.replace(/[[\]]/g, ''), v]));
  const types = 'OSOBA|ADRESA|NAROZENI|RC|TELEFON|EMAIL|UCET|KARTA|DIC|DOKLAD|ID|DS|SPZ|SIT|PROFIL|TAJNE|FIRMA|JINE';
  const spans: { start: number; end: number; replacement: string }[] = []; const unknown = new Set<string>();
  for (const m of text.matchAll(new RegExp(`\\[(${types})\\\\?[ _-]?(\\d{4})\\]|(?<![\\p{L}\\d_])(${types})\\\\?[ _-](\\d{4})(?!\\d)`, 'giu'))) {
    const id = `${(m[1] ?? m[3]).toUpperCase()}_${m[2] ?? m[4]}`; const v = byId.get(id);
    if (v === undefined) unknown.add(m[0]); else spans.push({ start: m.index!, end: m.index! + m[0].length, replacement: v });
  }
  return { spans, unknown: [...unknown] };
}
export const applySpans = (text: string, spans: { start: number; end: number; replacement: string }[]) => {
  let out = '', at = 0; for (const s of [...spans].sort((a, b) => a.start - b.start)) { if (s.start < at) continue; out += text.slice(at, s.start) + s.replacement; at = s.end; } return out + text.slice(at);
};
