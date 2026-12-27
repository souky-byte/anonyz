/** Spojí pravidla a model do jednoho seřazeného seznamu nálezů bez překryvů. */
import { deaccent, FIRST_NAMES, isFeminine, NOT_NAME, PLACE_PHRASE, stem } from './names.ts';
import { ANY_LABEL, isCompanySeat, nameParts, runRules } from './rules.ts';
import type { Finding, ModelSpan, PiiType } from './types.ts';
export * from './types.ts';

/** Při překryvu vyhrává typ s nižším pořadím: přesný tvar před odhadem. */
const ORDER: PiiType[] = ['JINE', 'EMAIL', 'KARTA', 'UCET', 'DIC', 'RC', 'SIT', 'TAJNE', 'NAROZENI', 'TELEFON', 'DOKLAD', 'SPZ', 'DS', 'ID', 'PROFIL', 'ADRESA', 'OSOBA', 'FIRMA'];
const rank = (f: Finding) => ORDER.indexOf(f.type);

const MODEL_TYPE: Record<string, PiiType> = { PERSON: 'OSOBA', PERSON_L2: 'OSOBA', EMAIL: 'EMAIL', PHONE: 'TELEFON', ADDRESS: 'ADRESA', ID_NUMBER: 'ID', FINANCIAL: 'UCET', ORG: 'FIRMA', USERNAME: 'PROFIL', URL_L2: 'PROFIL', DATE_OF_BIRTH: 'NAROZENI', SECRET: 'TAJNE' };
const NOT_ID = /(?:IČO?|č\.\s?j\.|sp\.\s?zn\.|smlouv\p{L}*(?: č\.)?|faktur\p{L}*|DOKLAD č\.|symbol|VS|parc\.? ?č\.|p\.\s?č\.|usnesení č\.|objednávk\p{L}*|EX|Ticket #|portu?|verze|SWIFT|BIC|číslo|IQ|ZP|§)\s*:?\s*$/iu;
const NOT_BIRTH = /(?:zemřel\p{L}*|úmrtí|ze dne|splatn\p{L}*|do dne|od|do|dne|platnost\p{L}*)(?: dne)?\s*:?\s*$/iu;

function fromModel(text: string, spans: ModelSpan[]): Finding[] {
  const out: Finding[] = [];
  for (const sp of spans) {
    const type = MODEL_TYPE[sp.label]; if (!type) continue;
    // Model občas přetáhne přes konec řádku; každý řádek se posuzuje zvlášť.
    let pos = sp.start;
    for (const line of text.slice(sp.start, sp.end).split('\n')) {
      let s = pos, e = pos + line.length; pos = e + 1;
      while (s < e && /[\s,;:("„'<|]/.test(text[s])) s++;
      while (e > s && /[\s,;:)"“'>|]/.test(text[e - 1])) e--;
      const v = text.slice(s, e); if (!/[\p{L}\p{N}]/u.test(v)) continue;
      const ctx = text.slice(Math.max(0, s - 24), s); const f = (a: number, b: number, sure = true) => out.push({ type, start: a, end: b, sure, by: 'model' });
      if (type === 'OSOBA') { if (!/\d/.test(v) && !/(?:s\.\s?r\.\s?o|a\.\s?s\.)/.test(v)) for (const [a, b] of nameParts(text, s, e)) if (b - a > 2) f(a, b, /^\p{Lu}/u.test(text.slice(a, b)) && b - a > 3); }
      else if (type === 'ID') { if (/\d/.test(v) && v.length > 3 && !NOT_ID.test(ctx) && !/^\d{1,5}$/.test(v) && !/^(?:§|\d+\s?\p{Lu}{1,4}\s\d+\/\d+)/u.test(v) && !/^\s*(?:Kč|CZK|EUR|m2)/.test(text.slice(e)) && !/^\s*(?:v )?k\. ?ú\./.test(text.slice(e))) f(s, e, false); }
      else if (type === 'UCET') { if (v.replace(/\D/g, '').length >= 6 && !NOT_ID.test(ctx) && !/^\s*(?:,-|Kč|CZK|EUR)|,\d\d$/.test(text.slice(e)) && !/Kč|CZK|EUR|€|£|\$/.test(v)) f(s, e, false); }
      else if (type === 'NAROZENI') { if (!NOT_BIRTH.test(ctx) && /\d/.test(v)) f(s, e, /nar|rozen|\*|born/i.test(ctx)); }
      else if (type === 'TELEFON') { if (v.replace(/\D/g, '').length >= 6) f(s, e, false); }
      else if (type === 'ADRESA') { if (v.length > 2 && (/\p{L}{2}/u.test(v) || /^\d{3} ?\d{2}$/.test(v))) f(s, e, /\d/.test(v)); }
      else if (type === 'PROFIL') { if (v.length > 3) f(s, e, false); }
      else if (type !== 'TAJNE' || (v.length > 5 && !/^\d+$/.test(v))) f(s, e, type !== 'TAJNE');
    }
  }
  return out;
}

/** Překryvy sloučí: vyhraje přesnější typ, zakrytí je sjednocením obou úseků. */
function merge(list: Finding[], text: string): Finding[] {
  const sorted = [...list].sort((a, b) => a.start - b.start || b.end - a.end); const out: Finding[] = [];
  for (const f of sorted) {
    const p = out[out.length - 1];
    const glue = p && p.type === 'ADRESA' && f.type === 'ADRESA' && /^[ ,]{1,2}$/.test(text.slice(p.end, f.start));
    if (!p || (f.start >= p.end && !glue)) { out.push({ ...f }); continue; }
    const win = rank(f) < rank(p) ? f : p; const same = p.type === f.type;
    p.end = Math.max(p.end, f.end); p.type = win.type; p.sure = same ? p.sure || f.sure : win.sure; p.by = win.by;
  }
  return out;
}

const WORD = /\p{L}[\p{L}'’-]*/gu;
const nameWords = (s: string) => [...s.matchAll(WORD)].map((m) => m[0]).filter((w) => w.length > 2 && !NOT_NAME.has(deaccent(w.toLowerCase())));

/** Základy jmen nalezených v dokumentu, aby se hledaly i v ostatních. */
export function knownNames(text: string, list: Finding[]): Map<string, boolean> {
  const m = new Map<string, boolean>();
  for (const f of list) if (f.type === 'OSOBA' && f.sure) for (const w of nameWords(text.slice(f.start, f.end))) if (/^\p{Lu}/u.test(w)) m.set(stem(w), true);
  return m;
}

/** Jméno nalezené jednou se hledá všude, i v jiných pádech a s ženskou koncovkou. */
export function propagate(text: string, list: Finding[], also: Iterable<[string, boolean]> = []): Finding[] {
  const known = new Map<string, boolean>(also);
  for (const f of list) if (f.type === 'OSOBA') for (const w of nameWords(text.slice(f.start, f.end))) if (/^\p{Lu}/u.test(w)) known.set(stem(w), known.get(stem(w)) || f.sure);
  // Model občas označí za adresu jméno, které dokument jinde uvádí jako osobu.
  const isPerson = (f: Finding) => { if (f.type !== 'ADRESA' || f.by !== 'model' || /\d/.test(text.slice(f.start, f.end))) return false; const w = nameWords(text.slice(f.start, f.end)); return w.length > 1 && w.every((x) => known.get(stem(x))); };
  list = list.map((f) => (isPerson(f) ? { ...f, type: 'OSOBA', sure: true } : f));
  const taken = new Uint8Array(text.length); for (const f of list) taken.fill(1, f.start, f.end);
  for (const m of text.matchAll(PLACE_PHRASE)) taken.fill(1, m.index!, m.index! + m[0].length);
  const extra: Finding[] = [];
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}'’-]*/gu)) {
    const s = m.index!, e = s + m[0].length; if (taken[s] || m[0].length < 3 || NOT_NAME.has(deaccent(m[0].toLowerCase()))) continue;
    if (known.has(stem(m[0]))) extra.push({ type: 'OSOBA', start: s, end: e, sure: known.get(stem(m[0]))!, by: 'výskyt' });
  }
  const all = [...list, ...extra].sort((a, b) => a.start - b.start); const out: Finding[] = [];
  for (const f of all) { const p = out[out.length - 1]; if (p?.type === 'OSOBA' && f.type === 'OSOBA' && /^(?:[ ]|\p{Lu}\. ?| \p{Lu}\. )$/u.test(text.slice(p.end, f.start))) { p.end = f.end; p.sure ||= f.sure; } else out.push({ ...f }); }
  return out;
}

export function detect(text: string, model: ModelSpan[]): Finding[] {
  // Samotný popisek z formuláře nebo hlavičky tabulky („Ulice“, „Mzda“) není údaj.
  const raw = [...runRules(text), ...fromModel(text, model)].filter((f) => !ANY_LABEL(text.slice(f.start, f.end)));
  const people = raw.filter((f) => f.type === 'OSOBA');
  const kept = raw.filter((f) => f.type !== 'ADRESA' || !isCompanySeat(text, f.start, people));
  // Osoba uvnitř adresy („Masarykova 5“) je název ulice, ne člověk; „Jan Novák, Horní 7“ se naopak rozdělí.
  const persons = kept.filter((f) => f.type === 'OSOBA' && f.sure && nameWords(text.slice(f.start, f.end)).some((w) => FIRST_NAMES.has(stem(w))));
  const split = kept.flatMap((f) => { if (f.type !== 'ADRESA') return [f]; const p = persons.find((x) => x.start <= f.start && x.end > f.start && x.end < f.end); return p ? [{ ...f, start: p.end + (/^[ ,]*/.exec(text.slice(p.end))![0].length) }] : [f]; });
  return propagate(text, merge(split, text));
}

export const cleanTerm = (raw: string) => { const v = raw.trim().replace(/^[,.;:]+|[,;:]+$/g, ''); return /[\p{L}\p{N}]/u.test(v) ? v : ''; };
/** Text určený člověkem skryje na všech místech dokumentu, jména i v jiných pádech. */
export function hideTerm(text: string, findings: Finding[], value: string): { findings: Finding[]; count: number } {
  const type: PiiType = /^\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+){0,3}$/u.test(value) ? 'OSOBA' : 'JINE'; let list = findings, count = 0;
  for (const m of text.matchAll(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'giu'))) {
    const s = m.index!, e = s + m[0].length; count++; if (list.some((f) => f.start === s && f.end === e)) continue;
    const over = list.filter((f) => f.start < e && f.end > s);
    list = [...list.filter((f) => !over.includes(f)), { type, start: Math.min(s, ...over.map((f) => f.start)), end: Math.max(e, ...over.map((f) => f.end)), sure: true, by: 'ručně' as const }].sort((a, b) => a.start - b.start);
  }
  if (type === 'OSOBA') { const before = list.length; list = propagate(text, list, knownNames(value, [{ type, start: 0, end: value.length, sure: true, by: 'ručně' }])); count += Math.max(0, list.length - before); }
  return { findings: list, count };
}

/** Klíč údaje: stejný člověk (i skloňovaný) a stejné číslo mají stejný klíč, tedy i stejnou značku. */
export class Identity {
  private people: { key: string; words: { s: string; fem: boolean }[] }[] = [];
  keyOf(type: PiiType, value: string): string {
    if (type !== 'OSOBA') return type + ':' + (/\d/.test(value) && type !== 'ADRESA' ? deaccent(value).replace(/[^\p{L}\p{N}@]/gu, '') : deaccent(value).replace(/[\s,.]+/g, ' ').trim()).toLowerCase();
    const words = nameWords(value).map((w) => ({ s: stem(w), fem: isFeminine(w) }));
    if (!words.length) return 'OSOBA:' + value.toLowerCase();
    const has = (p: (typeof this.people)[0], w: (typeof words)[0]) => p.words.some((x) => x.s === w.s && (words.length > 1 || x.fem === w.fem));
    const full = words.length > 1;
    const hit = this.people.filter((p) => (full && p.words.length > 1 ? words.length === p.words.length && words.every((w) => has(p, w)) && words[words.length - 1].fem === p.words[p.words.length - 1].fem : !full && words.every((w) => has(p, w))));
    if (hit.length >= 1 && (full || hit.length === 1 || hit[0].words.length === 1)) return hit[0].key;
    const key = 'OSOBA:' + words.map((w) => w.s + (w.fem ? '♀' : '')).join(' '); this.people.push({ key, words }); return key;
  }
}
