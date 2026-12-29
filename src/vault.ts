/** Značky: stejný údaj dostane stejnou značku ve všech dokumentech a převodní klíč ji umí vrátit. */
import { decrypt, encrypt } from './crypt.ts';
import { Identity, LABELS, TYPES, type PiiType } from './detect/index.ts';
import type { Style } from './settings.ts';

export const BAR = '█████';
export const isToken = (s: string) => /^\[[A-Z]+_\d{4,6}\]$/.test(s);
export interface KeyFile {
  format: 'anonyz-klic';
  verze: 1;
  znacky: Record<string, string>;
}

export class Vault {
  readonly identity = new Identity();
  private tokens = new Map<string, string>();
  private originals = new Map<string, string>();
  /** Kolik značek už má který druh údaje. */
  private counts: Partial<Record<PiiType, number>> = {};
  /** S dřívějším klíčem dostanou stejné údaje stejné značky jako minule. */
  constructor(key?: KeyFile) {
    for (const [token, value] of Object.entries(key?.znacky ?? {})) {
      const type = /^\[([A-Z]+)_\d{4,6}\]$/.exec(token)?.[1] as PiiType | undefined;
      if (type) {
        this.tokens.set(this.identity.keyOf(type, value), token);
        this.originals.set(token, value);
        this.counts[type] = (this.counts[type] ?? 0) + 1;
      }
    }
  }
  /** Čtyřmístných čísel je 9 000. Od poloviny se losuje šestimístné, aby se volné vždy brzy našlo. */
  private number(type: PiiType) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0];
    return (this.counts[type] ?? 0) < 4500 ? 1000 + (n % 9000) : 100000 + (n % 900000);
  }
  token(type: PiiType, key: string, value: string): string {
    let t = this.tokens.get(key);
    // Náhodné číslo: cizí převodní klíč pak skoro jistě nedoplní nesprávné jméno.
    if (!t) {
      if (this.counts[type]! >= 450000) throw new Error('Značek je příliš mnoho. Zvolte popisek nebo pruh.');
      do t = `[${type}_${this.number(type)}]`;
      while (this.originals.has(t));
      this.counts[type] = (this.counts[type] ?? 0) + 1;
      this.tokens.set(key, t);
      this.originals.set(t, value);
    } else if (type === 'OSOBA' && value.split(/\s+/).length > this.originals.get(t)!.split(/\s+/).length)
      this.originals.set(t, value);
    return t;
  }
  replace(style: Style, type: PiiType, key: string, value: string) {
    return style === 'pruh' ? BAR : style === 'popisek' ? `[${LABELS[type][1]}]` : this.token(type, key, value);
  }
  keyFile(used: Set<string> | null): KeyFile {
    return {
      format: 'anonyz-klic',
      verze: 1,
      znacky: Object.fromEntries([...this.originals].filter(([t]) => !used || used.has(t))),
    };
  }
}

export function parseKey(json: string): KeyFile {
  let k: KeyFile;
  try {
    k = JSON.parse(json);
  } catch {
    throw new Error('Tohle není převodní klíč. Vyberte soubor, který končí na „klic.json“.');
  }
  if (
    k?.format !== 'anonyz-klic' ||
    !k.znacky ||
    typeof k.znacky !== 'object' ||
    Object.values(k.znacky).some((v) => typeof v !== 'string')
  )
    throw new Error('Tohle není převodní klíč. Vyberte soubor, který končí na „klic.json“.');
  return k;
}

/** Klíč uzamčený heslem je pořád soubor JSON, jen místo údajů nese šifru. */
export async function lockKey(key: KeyFile, password: string): Promise<string> {
  const b = await encrypt(new TextEncoder().encode(JSON.stringify(key)), password);
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return JSON.stringify({ format: 'anonyz-klic', verze: 1, sifra: btoa(s) }, null, 1);
}
export const isLocked = (json: string) => {
  try {
    return typeof JSON.parse(json)?.sifra === 'string';
  } catch {
    return false;
  }
};
export async function openKey(json: string, password?: string): Promise<KeyFile> {
  if (!isLocked(json)) return parseKey(json);
  if (!password) throw new Error('Převodní klíč je chráněný heslem.');
  let b;
  try {
    b = Uint8Array.from(atob(JSON.parse(json).sifra), (c) => c.charCodeAt(0));
  } catch {
    throw new Error('Převodní klíč je poškozený.');
  }
  return parseKey(new TextDecoder().decode(await decrypt(b, password)));
}

/** Najde značky i lehce pozměněné umělou inteligencí: „OSOBA 4829“, „[osoba_4829]“, „**[OSOBA\_4829]**“. */
export function restoreSpans(text: string, key: KeyFile) {
  const byId = new Map(Object.entries(key.znacky).map(([t, v]) => [t.replace(/[[\]]/g, ''), v]));
  const types = TYPES.join('|');
  const spans: { start: number; end: number; replacement: string }[] = [];
  const unknown = new Set<string>();
  for (const m of text.matchAll(
    new RegExp(`\\[(${types})\\\\?[ _-]?(\\d{4,6})\\]|(?<![\\p{L}\\d_])(${types})\\\\?[ _-](\\d{4,6})(?!\\d)`, 'giu'),
  )) {
    const id = `${(m[1] ?? m[3]).toUpperCase()}_${m[2] ?? m[4]}`;
    const v = byId.get(id);
    if (v === undefined) unknown.add(m[0]);
    else spans.push({ start: m.index!, end: m.index! + m[0].length, replacement: v });
  }
  return { spans, unknown: [...unknown] };
}
