/** Skryté hodnoty v atributech a vzorcích, kam se text dokumentu opisuje. */
import { esc, unesc } from './xml.ts';

/** Atributy, které popisují stavbu souboru, ne obsah: cesty, typy a jmenné prostory. */
const STRUCTURE = /^(?:xmlns(?::\w+)?|PartName|ContentType|Extension|Type|(?:manifest:)?(?:full-path|media-type))$/;
const ATTR = /([\w:.-]+)=(?:"([^"]*)"|'([^']*)')/g;
const keyword = (v: string) => /^[a-z][A-Za-z]*$/.test(v);
const inner = (name: string, v: string) =>
  STRUCTURE.test(name) || keyword(v) || (name === 'Target' && !/^[a-z]+:/i.test(v));
/** „Dobromila_20_Sešitová“ (OpenDocument) a „Se%C5%A1itov%C3%A1“ (adresy) v čitelné podobě. */
export const decoded = (v: string) => {
  let s = v.replace(/_x?([0-9a-f]{2,4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  if (/%[0-9a-f]{2}/i.test(s))
    try {
      s = decodeURIComponent(s);
    } catch {
      /* není to adresa */
    }
  return s;
};
/** Hodnoty atributů v čitelné podobě pro závěrečnou kontrolu. */
export const attributes = (xml: string) =>
  [...xml.matchAll(ATTR)]
    .map((m) => [m[1], m[2] ?? m[3]])
    .filter(([n, v]) => !inner(n, v))
    .map(([, v]) => decoded(unesc(v)));
/** Hodnoty skryté v textu zmizí i z atributů a vzorců: názvy listů, oblastí, stylů a záložek, popisky tvarů, adresy odkazů. */
export type Values = { value: string; replacement: string }[];
export function hider(values: Values): (text: string) => string {
  // Každá hodnota dostane vlastní náhradu, protože dvě stejně pojmenované oblasti by Excel hlásil jako poškozený soubor.
  const norm = (v: string) =>
    v
      .toLowerCase()
      .replace(/[\s_+.-]+/g, ' ')
      .trim();
  const map = new Map<string, string>();
  for (const { value, replacement } of values) {
    const k = norm(value);
    if (value.replace(/[^\p{L}\p{N}]/gu, '').length >= 4 && !map.has(k))
      map.set(k, /^\[\p{Lu}+_\d+\]$/u.test(replacement) ? replacement.slice(1, -1) : `Skryto_${map.size + 1}`);
  }
  if (!map.size) return (t) => t;
  const list = [...map.keys()]
    .sort((a, b) => b.length - a.length)
    .map((v) => v.replace(/[*?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s_+.-]+'));
  const res: RegExp[] = [];
  for (let i = 0; i < list.length; i += 400)
    res.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.slice(i, i + 400).join('|')})(?![\\p{L}\\p{N}])`, 'giu'));
  return (v) => {
    let s = v;
    for (const re of res) s = s.replace(re, (x) => map.get(norm(x)) ?? 'X');
    return s;
  };
}
export function scrubber(values: Values): (xml: string) => string {
  const hide = hider(values);
  const value = (raw: string) => {
    if (raw.length < 4) return raw;
    const v = unesc(raw),
      s = hide(v);
    if (s !== v) return esc(s);
    const d = decoded(v),
      t = d === v ? d : hide(d);
    return t === d ? raw : /^https?:/i.test(v) ? esc(encodeURI(t)) : esc(t.replace(/[^\p{L}\p{N}_.-]/gu, '_'));
  };
  return (xml) =>
    xml
      .replace(ATTR, (m, name: string, a?: string, b?: string) => {
        const raw = (a ?? b)!;
        if (inner(name, raw)) return m;
        const v = value(raw);
        return v === raw ? m : `${name}="${v}"`;
      })
      .replace(
        /(<((?:\w+:)?(?:f|definedName|instrText))\b[^>]*>)([^<]+)(?=<\/\2>)/g,
        (_, open: string, _n, t: string) => open + value(t),
      );
}
