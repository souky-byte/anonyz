/** JSON se kontroluje jako čitelný text a zapíše se zase jako platný JSON. */
import { applySpans, type Replacement } from './text.ts';

export interface JsonSource {
  source: string;
  /** Kde v souboru začíná který znak čitelného textu, na konci délka souboru. */
  at: Uint32Array;
  /** Znak je uvnitř řetězce. Mimo něj jsou čísla a stavba souboru. */
  quoted: Uint8Array;
}
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\n', b: ' ', f: ' ' };

/** Rozepíše řetězce do čitelné podoby: „Nov\\u00e1k“, „jana\\u0040firma.cz“ i konce řádků. Neplatný JSON vrátí null. */
export function readJson(source: string): (JsonSource & { text: string }) | null {
  try {
    JSON.parse(source);
  } catch {
    return null;
  }
  const at = new Uint32Array(source.length + 1),
    quoted = new Uint8Array(source.length + 1);
  let n = 0,
    inside = false;
  const out: string[] = [];
  for (let i = 0; i < source.length;) {
    const c = source[i];
    let char = c,
      length = 1;
    if (inside && c === '\\') {
      const kind = source[i + 1];
      length = kind === 'u' ? 6 : 2;
      char = kind === 'u' ? String.fromCharCode(parseInt(source.slice(i + 2, i + 6), 16)) : (ESCAPES[kind] ?? kind);
      if (char < ' ' && char !== '\n' && char !== '\t') char = ' ';
    } else if (c === '"') inside = !inside;
    at[n] = i;
    quoted[n++] = inside && !(c === '"' && length === 1) ? 1 : 0;
    out.push(char);
    i += length;
  }
  at[n] = source.length;
  return { text: out.join(''), source, at: at.slice(0, n + 1), quoted: quoted.slice(0, n) };
}

/** Náhrady v řetězcích zůstanou v uvozovkách, číslo se nahradí celé a uvozovky dostane. Závorky a čárky se nemění. */
export function writeJson({ source, at, quoted }: JsonSource, edits: Replacement[]): string {
  const spans: Replacement[] = [];
  for (const e of edits)
    for (let a = e.start, b: number; a < e.end; a = b) {
      for (b = a + 1; b < e.end && quoted[b] === quoted[a];) b++;
      const text = JSON.stringify(e.replacement);
      if (quoted[a]) {
        spans.push({ start: at[a], end: at[b], replacement: text.slice(1, -1) });
        continue;
      }
      const literal = /-?\d[\d.eE+-]*/g;
      literal.lastIndex = at[a];
      while (literal.lastIndex > 0 && /[\d.eE+-]/.test(source[literal.lastIndex - 1])) literal.lastIndex--;
      for (let m; (m = literal.exec(source)) && m.index < at[b];)
        spans.push({ start: m.index, end: literal.lastIndex, replacement: text });
    }
  const out = applySpans(source, spans);
  JSON.parse(out); // pojistka: neplatný soubor se nevydá
  return out;
}
