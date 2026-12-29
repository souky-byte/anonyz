/** Spojí pravidla a model do jednoho seřazeného seznamu nálezů bez překryvů. */
import { deaccent, FIRST_NAMES, isFeminine, NOT_NAME, PLACE_PHRASE, stem, SURNAMES } from './names.ts';
import { ANY_LABEL, isCompanySeat, nameParts, runExtras, runRules } from './rules.ts';
import type { Finding, ModelSpan, PiiType } from './types.ts';
export * from './types.ts';

/** Při překryvu vyhrává typ s nižším pořadím: přesný tvar před odhadem. */
const ORDER: PiiType[] = [
  'JINE',
  'EMAIL',
  'KARTA',
  'UCET',
  'DIC',
  'RC',
  'SIT',
  'TAJNE',
  'NAROZENI',
  'TELEFON',
  'DOKLAD',
  'SPZ',
  'DS',
  'ID',
  'PROFIL',
  'ADRESA',
  'OSOBA',
  'FIRMA',
  'ICO',
  'CASTKA',
  'DATUM',
];
const rank = (f: Finding) => ORDER.indexOf(f.type);

const MODEL_TYPE: Record<string, PiiType> = {
  PERSON: 'OSOBA',
  PERSON_L2: 'OSOBA',
  EMAIL: 'EMAIL',
  PHONE: 'TELEFON',
  ADDRESS: 'ADRESA',
  ID_NUMBER: 'ID',
  FINANCIAL: 'UCET',
  ORG: 'FIRMA',
  USERNAME: 'PROFIL',
  URL_L2: 'PROFIL',
  DATE_OF_BIRTH: 'NAROZENI',
  SECRET: 'TAJNE',
};
const NOT_ID =
  /(?:IČO?|č\.\s?j\.|sp\.\s?zn\.|smlouv\p{L}*(?: č\.)?|faktur\p{L}*|DOKLAD č\.|symbol|VS|parc\.? ?č\.|p\.\s?č\.|usnesení č\.|objednávk\p{L}*|EX|Ticket #|portu?|verze|SWIFT|BIC|číslo|IQ|ZP|§)\s*:?\s*$/iu;
const NOT_BIRTH = /(?:zemřel\p{L}*|úmrtí|ze dne|splatn\p{L}*|do dne|od|do|dne|platnost\p{L}*)(?: dne)?\s*:?\s*$/iu;

function fromModel(text: string, spans: ModelSpan[]): Finding[] {
  const out: Finding[] = [];
  for (const sp of spans) {
    const type = MODEL_TYPE[sp.label];
    if (!type) continue;
    // Model občas přetáhne přes konec řádku; každý řádek se posuzuje zvlášť.
    let pos = sp.start;
    for (const line of text.slice(sp.start, sp.end).split('\n')) {
      let s = pos,
        e = pos + line.length;
      pos = e + 1;
      while (s < e && /[\s,;:("„'<|]/.test(text[s])) s++;
      while (e > s && /[\s,;:)"“'>|]/.test(text[e - 1])) e--;
      const v = text.slice(s, e);
      if (!/[\p{L}\p{N}]/u.test(v)) continue;
      const ctx = text.slice(Math.max(0, s - 24), s);
      const f = (a: number, b: number, sure = true) => out.push({ type, start: a, end: b, sure, by: 'model' });
      if (type === 'OSOBA') {
        if (!/\d/.test(v) && !/(?:s\.\s?r\.\s?o|a\.\s?s\.)/.test(v))
          for (const [a, b] of nameParts(text, s, e))
            if (b - a > 2) f(a, b, /^\p{Lu}/u.test(text.slice(a, b)) && b - a > 3);
      } else if (type === 'ID') {
        if (
          /\d/.test(v) &&
          v.length > 3 &&
          !NOT_ID.test(ctx) &&
          !/^\d{1,5}$/.test(v) &&
          !/^(?:§|\d+\s?\p{Lu}{1,4}\s\d+\/\d+)/u.test(v) &&
          !/^\s*(?:Kč|CZK|EUR|m2)/.test(text.slice(e)) &&
          !/^\s*(?:v )?k\. ?ú\./.test(text.slice(e))
        )
          f(s, e, false);
      } else if (type === 'UCET') {
        if (
          v.replace(/\D/g, '').length >= 6 &&
          !NOT_ID.test(ctx) &&
          !/^\s*(?:,-|Kč|CZK|EUR)|,\d\d$/.test(text.slice(e)) &&
          !/Kč|CZK|EUR|€|£|\$/.test(v)
        )
          f(s, e, false);
      } else if (type === 'NAROZENI') {
        if (!NOT_BIRTH.test(ctx) && /\d/.test(v)) f(s, e, /nar|rozen|\*|born/i.test(ctx));
      } else if (type === 'TELEFON') {
        if (v.replace(/\D/g, '').length >= 6) f(s, e, false);
      } else if (type === 'ADRESA') {
        if (v.length > 2 && (/\p{L}{2}/u.test(v) || /^\d{3} ?\d{2}$/.test(v))) f(s, e, /\d/.test(v));
      } else if (type === 'PROFIL') {
        if (v.length > 3) f(s, e, false);
      } else if (type !== 'TAJNE' || (v.length > 5 && !/^\d+$/.test(v))) f(s, e, type !== 'TAJNE');
    }
  }
  return out;
}

/** Adresa ani jméno nepřetéká do sousední buňky tabulky: „Lesní 45, Liberec“ a vedle mzda 42000. */
function byCell(text: string, list: Finding[]): Finding[] {
  return list.flatMap((f) => {
    if ((f.type !== 'ADRESA' && f.type !== 'OSOBA') || !text.slice(f.start, f.end).includes('\t')) return [f];
    const out: Finding[] = [];
    let pos = f.start;
    for (const cell of text.slice(f.start, f.end).split('\t')) {
      const v = cell.trim(),
        start = pos + cell.indexOf(v),
        end = start + v.length;
      pos += cell.length + 1;
      if (!v) continue;
      // Číslo v samostatné buňce patří k adrese jen jako PSČ, za kterým je obec.
      if (
        f.type === 'ADRESA' &&
        /^[\d ]+$/.test(v) &&
        !(/^\d{3} ?\d{2}$/.test(v) && /^\t\p{Lu}/u.test(text.slice(end, end + 2)))
      )
        continue;
      out.push({ ...f, start, end });
    }
    return out;
  });
}

/** Překryvy sloučí: vyhraje přesnější typ, zakrytí je sjednocením obou úseků. */
function merge(list: Finding[], text: string): Finding[] {
  const sorted = [...list].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Finding[] = [];
  for (const f of sorted) {
    const p = out[out.length - 1];
    const glue = p && p.type === 'ADRESA' && f.type === 'ADRESA' && /^[ ,]{1,2}$/.test(text.slice(p.end, f.start));
    if (!p || (f.start >= p.end && !glue)) {
      out.push({ ...f });
      continue;
    }
    // Sloupec „Jméno“ je jistější než odhad modelu, že jde o obec.
    const guess = (x: Finding) => x.by === 'model' && x.type === 'ADRESA' && !x.sure,
      known = (x: Finding) => x.by === 'pravidlo' && x.type === 'OSOBA' && x.sure;
    const win = guess(p) && known(f) ? f : guess(f) && known(p) ? p : rank(f) < rank(p) ? f : p;
    const same = p.type === f.type;
    p.end = Math.max(p.end, f.end);
    p.type = win.type;
    p.sure = same ? p.sure || f.sure : win.sure;
    p.by = win.by;
  }
  return out;
}

const WORD = /\p{L}[\p{L}'’-]*/gu;
/** Slovo rozdělené na konci řádku: „Přího-⏎dová“. */
const joined = (s: string) => s.replace(/(?<=\p{L})[-‐\u00AD]\n(?=\p{Ll})/gu, '');
/** Nález v první půlce rozděleného slova se protáhne na celé, aby druhá půlka nezůstala čitelná. Obyčejná slova („Smlu-⏎vní“) se vynechají. */
const wholeWords = (text: string, list: Finding[]) =>
  list.flatMap((f) => {
    if (f.type !== 'OSOBA' && f.type !== 'ADRESA') return [f];
    const m = /^[-‐\u00AD]?\n\p{Ll}+/u.exec(
      text.slice(f.end - (/[-‐\u00AD]/.test(text[f.end - 1]) ? 1 : 0), f.end + 40),
    );
    if (!m || !/[-‐\u00AD]/.test(m[0])) return [f];
    const end = f.end - (/[-‐\u00AD]/.test(text[f.end - 1]) ? 1 : 0) + m[0].length;
    const last = joined(text.slice(f.start, end)).split(/\s+/).pop()!;
    if (
      f.type === 'OSOBA' &&
      !/\s/.test(text.slice(f.start, f.end).trim()) &&
      (NOT_NAME.has(deaccent(last.toLowerCase())) || /(?:ní|ost|osti|ství|ova(?:t|l|li|né|ný))$/.test(last))
    )
      return [];
    return [{ ...f, end }];
  });
const nameWords = (s: string) =>
  [...joined(s).matchAll(WORD)]
    .map((m) => m[0])
    .filter((w) => w.length > 2 && !NOT_NAME.has(deaccent(w.toLowerCase())));

/** Základy jmen nalezených v dokumentu, aby se hledaly i v ostatních. */
export function knownNames(text: string, list: Finding[]): Map<string, boolean> {
  const m = new Map<string, boolean>();
  for (const f of list)
    if (f.type === 'OSOBA' && f.sure)
      for (const w of nameWords(text.slice(f.start, f.end))) if (/^\p{Lu}/u.test(w)) m.set(stem(w), true);
  return m;
}

/** Jméno nalezené jednou se hledá všude, i v jiných pádech a s ženskou koncovkou. */
export function propagate(text: string, list: Finding[], also: Iterable<[string, boolean]> = []): Finding[] {
  const known = new Map<string, boolean>(also);
  for (const f of list)
    if (f.type === 'OSOBA')
      for (const w of nameWords(text.slice(f.start, f.end)))
        if (/^\p{Lu}/u.test(w)) known.set(stem(w), known.get(stem(w)) || f.sure);
  // Model občas označí za adresu jméno, které dokument jinde uvádí jako osobu.
  const isPerson = (f: Finding) => {
    if (f.type !== 'ADRESA' || f.by !== 'model' || /\d/.test(text.slice(f.start, f.end))) return false;
    const w = nameWords(text.slice(f.start, f.end));
    return w.length > 1 && w.every((x) => known.get(stem(x)));
  };
  list = list.map((f) => (isPerson(f) ? { ...f, type: 'OSOBA', sure: true } : f));
  const taken = new Uint8Array(text.length);
  for (const f of list) taken.fill(1, f.start, f.end);
  for (const m of text.matchAll(PLACE_PHRASE)) taken.fill(1, m.index!, m.index! + m[0].length);
  const extra: Finding[] = [];
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])\p{Lu}(?:[\p{L}'’-]*?[-‐\u00AD]\n\p{Ll}+|[\p{L}'’-]*)/gu)) {
    const s = m.index!,
      e = s + m[0].length,
      w = joined(m[0]);
    if (taken[s] || w.length < 3 || NOT_NAME.has(deaccent(w.toLowerCase()))) continue;
    if (known.has(stem(w))) extra.push({ type: 'OSOBA', start: s, end: e, sure: known.get(stem(w))!, by: 'výskyt' });
  }
  const all = [...list, ...extra].sort((a, b) => a.start - b.start);
  const out: Finding[] = [];
  for (const f of all) {
    const p = out[out.length - 1];
    if (
      p?.type === 'OSOBA' &&
      f.type === 'OSOBA' &&
      /^(?:[ ]|\p{Lu}\. ?| \p{Lu}\. )$/u.test(text.slice(p.end, f.start))
    ) {
      p.end = f.end;
      p.sure ||= f.sure;
    } else out.push({ ...f });
  }
  return out;
}

/** Číslo nebo e-mail, který je jednou jistě osobní údaj, se skryje i tam, kde u něj chybí popisek. */
function repeat(text: string, list: Finding[]): Finding[] {
  const known = new Map<string, PiiType>();
  for (const f of list) {
    const v = text.slice(f.start, f.end);
    if (f.sure && !['OSOBA', 'ADRESA', 'FIRMA'].includes(f.type) && v.replace(/[^\p{L}\p{N}]/gu, '').length >= 6)
      known.set(v, f.type);
  }
  const taken = new Uint8Array(text.length);
  for (const f of list) taken.fill(1, f.start, f.end);
  // Textem se projde jednou a hodnoty se poznají podle prvních šesti znaků. Hledat každou zvlášť by u velké tabulky trvalo vteřiny.
  const byHead = new Map<string, string[]>(),
    first = new Uint8Array(65536);
  for (const v of known.keys()) {
    first[v.charCodeAt(0)] = 1;
    const l = byHead.get(v.slice(0, 6));
    if (l) l.push(v);
    else byHead.set(v.slice(0, 6), [v]);
  }
  const places = new Map<string, number[]>();
  for (let i = 0; i < text.length; i++) {
    if (!first[text.charCodeAt(i)] || taken[i]) continue;
    for (const v of byHead.get(text.slice(i, i + 6)) ?? []) {
      if (!text.startsWith(v, i) || /[\p{L}\p{N}]/u.test((text[i - 1] ?? '') + (text[i + v.length] ?? ''))) continue;
      const l = places.get(v);
      if (l) l.push(i);
      else places.set(v, [i]);
    }
  }
  const out = [...list];
  for (const [v, type] of known)
    for (const i of places.get(v) ?? []) {
      const e = i + v.length;
      if (taken.subarray(i, e).includes(1)) continue;
      taken.fill(1, i, e);
      out.push({ type, start: i, end: e, sure: true, by: 'výskyt' });
    }
  return out;
}

/** Nálezy podle místa v textu, aby se u každé adresy neprocházeli všichni lidé z dokumentu. */
class Nearby {
  private blocks = new Map<number, Finding[]>();
  constructor(list: Finding[]) {
    for (const f of list)
      for (let b = f.start >> 8; b <= f.end >> 8; b++) {
        const l = this.blocks.get(b);
        if (l) l.push(f);
        else this.blocks.set(b, [f]);
      }
  }
  /** Všechny, které do úseku zasahují, a pár okolních. */
  at(from: number, to = from): Finding[] {
    const out: Finding[] = [];
    for (let b = from >> 8; b <= to >> 8; b++) out.push(...(this.blocks.get(b) ?? []));
    return out;
  }
}

/** „Hrubá mzda“ a „Čistý příjem“ nejsou příjmení. */
const GROSS =
  /^(?:hrub|čist|superhrub)\p{L}{1,3} (?:mzd|plat|příj|zisk|výnos|měsíčn|roční|výměr|hmotnost|částk|objem)/iu;
/** `hints` jsou nálezy, které vyplynuly ze stavby dokumentu, třeba ze sloupce „Příjmení“ v tabulce. */
export function detect(text: string, model: ModelSpan[], hints: Finding[] = []): Finding[] {
  // Písmo v kódu záhlaví Excelu: &"Times New Roman"
  const fonts = [...text.matchAll(/&"[^"\n]*"/g)];
  // Samotný popisek z formuláře nebo hlavičky tabulky („Ulice“, „Mzda“) není údaj.
  const raw = byCell(text, [...runRules(text), ...fromModel(text, model), ...hints]).filter(
    (f) =>
      !ANY_LABEL(text.slice(f.start, f.end)) &&
      !(f.type === 'OSOBA' && GROSS.test(text.slice(f.start, f.end + 20))) &&
      !fonts.some((x) => x.index! < f.end && x.index! + x[0].length > f.start),
  );
  const people = new Nearby(raw.filter((f) => f.type === 'OSOBA'));
  const kept = raw.filter(
    (f) => f.type !== 'ADRESA' || !isCompanySeat(text, f.start, (from) => people.at(from, f.start)),
  );
  // Osoba uvnitř adresy („Masarykova 5“) je název ulice, ne člověk; „Jan Novák, Horní 7“ se naopak rozdělí.
  const persons = new Nearby(
    kept.filter(
      (f) =>
        f.type === 'OSOBA' && f.sure && nameWords(text.slice(f.start, f.end)).some((w) => FIRST_NAMES.has(stem(w))),
    ),
  );
  const split = kept.flatMap((f) => {
    if (f.type !== 'ADRESA') return [f];
    const p = persons.at(f.start).find((x) => x.start <= f.start && x.end > f.start && x.end < f.end);
    return p ? [{ ...f, start: p.end + /^[ ,]*/.exec(text.slice(p.end))![0].length }] : [f];
  });
  const main = repeat(text, propagate(text, merge(wholeWords(text, split), text)));
  const taken = new Uint8Array(text.length);
  for (const f of main) taken.fill(1, f.start, f.end);
  for (const f of runExtras(text))
    if (!taken.subarray(f.start, f.end).includes(1)) {
      taken.fill(1, f.start, f.end);
      main.push(f);
    }
  return main.sort((a, b) => a.start - b.start);
}

export const cleanTerm = (raw: string) => {
  const v = raw.trim().replace(/^[,.;:]+|[,;:]+$/g, '');
  return /[\p{L}\p{N}]/u.test(v) ? v : '';
};
/** „Projekt Leden“ jméno není, i když má obě slova s velkým písmenem. Skryje se jen celý výraz. */
export const looksLikeName = (v: string) =>
  /^\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+){0,3}$/u.test(v) &&
  (!NOT_NAME.has(deaccent(v.split(/[ -]/)[0].toLowerCase())) ||
    v.split(/[ -]/).some((w) => FIRST_NAMES.has(stem(w)) || SURNAMES.has(stem(w))));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
/** Výraz ze slovníku platí pro celá slova. Hvězdička zastoupí libovolné písmeno a číslice: „Krupičk*“. */
export const termRegex = (term: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${escape(term.replace(/\*+/g, '*')).replaceAll('\\*', '[\\p{L}\\p{N}]*')}(?![\\p{L}\\p{N}])`,
    'giu',
  );

type Span = { start: number; end: number; type: PiiType };
/** Úseky určené člověkem nebo slovníkem. Se staršími nálezy se sloučí a skryjí se vždy. */
export function force(list: Finding[], spans: Span[]): Finding[] {
  if (!spans.length) return list;
  // Vzájemně se ovlivní jen úseky, které se překrývají. Každý takový shluk se proto vyřeší zvlášť.
  const all = [...list.map((f) => ({ f, s: undefined })), ...spans.map((s) => ({ f: undefined, s }))].sort(
    (a, b) => (a.f ?? a.s!).start - (b.f ?? b.s!).start,
  );
  const out: Finding[] = [];
  let found: Finding[] = [],
    wanted: Span[] = [],
    end = -1;
  const order = new Map(spans.map((s, i) => [s, i]));
  const flush = () => {
    wanted.sort((a, b) => order.get(a)! - order.get(b)!);
    for (const f of wanted.length ? forceIn(found, wanted) : found) out.push(f);
    found = [];
    wanted = [];
  };
  for (const { f, s } of all) {
    const x = f ?? s!;
    if (x.start >= end) flush();
    end = Math.max(end, x.end);
    if (f) found.push(f);
    else wanted.push(s!);
  }
  flush();
  return out;
}
function forceIn(list: Finding[], spans: Span[]): Finding[] {
  for (const { start: s, end: e, type } of spans) {
    const same = list.findIndex((f) => f.start === s && f.end === e);
    if (same >= 0) {
      if (!list[same].forced) list = list.with(same, { ...list[same], sure: true, forced: true });
      continue;
    }
    const over = list.filter((f) => f.start < e && f.end > s);
    const hold = over.find((f) => f.start <= s && f.end >= e);
    if (hold) list = list.with(list.indexOf(hold), { ...hold, forced: true });
    else
      list = [
        ...list.filter((f) => !over.includes(f)),
        {
          type,
          start: Math.min(s, ...over.map((f) => f.start)),
          end: Math.max(e, ...over.map((f) => f.end)),
          sure: true,
          by: 'ručně' as const,
          forced: true,
        },
      ].sort((a, b) => a.start - b.start);
  }
  return list;
}
const spansOf = (text: string, re: RegExp, type: PiiType): Span[] =>
  [...text.matchAll(re)].filter((m) => m[0]).map((m) => ({ start: m.index!, end: m.index! + m[0].length, type }));
/** Jména skryje i v jiných pádech. */
function forceNames(text: string, list: Finding[], names: string[]): Finding[] {
  const known = new Map<string, boolean>();
  for (const n of names)
    for (const [k] of knownNames(n, [{ type: 'OSOBA', start: 0, end: n.length, sure: true, by: 'ručně' }]))
      known.set(k, true);
  if (!known.size) return list;
  const old = new Set(list.map((f) => `${f.start}-${f.end}`));
  return propagate(text, list, known).map((f) =>
    f.type === 'OSOBA' &&
    !f.forced &&
    (!old.has(`${f.start}-${f.end}`) || nameWords(text.slice(f.start, f.end)).every((w) => known.has(stem(w))))
      ? { ...f, sure: true, forced: true }
      : f,
  );
}

/** Text označený člověkem skryje na všech místech dokumentu, i uprostřed slova. */
export function hideTerm(text: string, findings: Finding[], value: string): { findings: Finding[]; count: number } {
  const type: PiiType = looksLikeName(value) ? 'OSOBA' : 'JINE';
  const spans = spansOf(text, new RegExp(escape(value), 'giu'), type);
  const list = force(findings, spans);
  if (type !== 'OSOBA') return { findings: list, count: spans.length };
  const all = forceNames(text, list, [value]);
  return { findings: all, count: spans.length + Math.max(0, all.length - list.length) };
}

/** Slovník a vlastní vzory z nastavení. */
export function applyDictionary(text: string, findings: Finding[], terms: string[], patterns: RegExp[]): Finding[] {
  const low = text.toLowerCase();
  const names: string[] = [];
  const spans: Span[][] = [];
  for (const raw of terms) {
    const term = cleanTerm(raw);
    if (!term) continue;
    const name = looksLikeName(term);
    if (name) names.push(term);
    if (
      low.includes(
        term
          .toLowerCase()
          .split(/[\s*]+/)
          .find(Boolean)!,
      )
    )
      spans.push(spansOf(text, termRegex(term), name ? 'OSOBA' : 'JINE'));
  }
  for (const re of patterns) spans.push(spansOf(text, re, 'JINE'));
  return forceNames(text, force(findings, spans.flat()), names);
}

/** Rozhodnutí před zásahem člověka: skrýt údaj s tímto klíčem? Slovník „skrýt“ má přednost před „nechat“ a ten před druhem údaje. */
export function policy(
  docs: { text: string; findings: Finding[] }[],
  keyOf: (type: PiiType, value: string) => string,
  on: (t: PiiType) => boolean,
  keep: string[],
): (key: string, type: PiiType) => boolean {
  const forced = new Set<string>(),
    kept = new Map<string, boolean>();
  const terms = keep.map(cleanTerm).filter(Boolean);
  const same = new Set(terms.filter(looksLikeName).map((t) => keyOf('OSOBA', t)));
  for (const { text, findings } of docs) {
    const low = text.toLowerCase();
    const zones = terms
      .filter((t) =>
        low.includes(
          t
            .toLowerCase()
            .split(/[\s*]+/)
            .find(Boolean)!,
        ),
      )
      .flatMap((t) => spansOf(text, termRegex(t), 'JINE'))
      .sort((a, b) => a.start - b.start);
    // Nejvzdálenější konec ze všech výrazů, které začínají nejpozději tady
    let reach = 0;
    const reaches = zones.map((z) => (reach = Math.max(reach, z.end)));
    const covered = (f: Finding) => {
      let lo = 0,
        hi = zones.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (zones[mid].start <= f.start) lo = mid + 1;
        else hi = mid;
      }
      return lo > 0 && reaches[lo - 1] >= f.end;
    };
    for (const f of findings) {
      const key = keyOf(f.type, text.slice(f.start, f.end));
      if (f.forced) forced.add(key);
      if (terms.length) kept.set(key, (kept.get(key) ?? true) && (same.has(key) || covered(f)));
    }
  }
  return (key, type) => forced.has(key) || (!kept.get(key) && on(type));
}

/** Čísla, která se píší různě („777-123-456“, „777 123 456“). U ostatních údajů tečka nebo čárka mění význam: 1.11. není 11.1. */
const LOOSE: readonly PiiType[] = ['TELEFON', 'RC', 'KARTA', 'DIC', 'ICO', 'SPZ', 'DOKLAD'];
const spelled = (type: PiiType, value: string): string => {
  const v = deaccent(value).toLowerCase();
  if (type === 'EMAIL')
    return v
      .replace(/\s+/g, '')
      .replace(/\(at\)|\[at\]|\(zavinac\)|\[zavinac\]/g, '@')
      .replace(/\(dot\)|\(tecka\)/g, '.');
  if (!/\d/.test(v) || type === 'ADRESA') return v.replace(/[\s,.]+/g, ' ').trim();
  return LOOSE.includes(type) ? v.replace(/[^\p{L}\p{N}]/gu, '') : v.replace(/\s+/g, '');
};
/** Klíče ve verzi 0.2.0. Podle nich se v dřív uložené práci najdou rozhodnutí člověka. */
export const oldKey = (type: PiiType, value: string) =>
  type +
  ':' +
  (/\d/.test(value) && type !== 'ADRESA'
    ? deaccent(value).replace(/[^\p{L}\p{N}@]/gu, '')
    : deaccent(value)
        .replace(/[\s,.]+/g, ' ')
        .trim()
  ).toLowerCase();

interface Person {
  key: string;
  words: { s: string; fem: boolean }[];
}
/** Klíč údaje: stejný člověk (i skloňovaný) a stejné číslo mají stejný klíč, tedy i stejnou značku. */
export class Identity {
  /** Lidé podle základu každého ze svých jmen, v pořadí, v jakém přibyli. */
  private people = new Map<string, Person[]>();
  private parsed = new Map<string, Person['words']>();
  keyOf(type: PiiType, value: string): string {
    if (type !== 'OSOBA') return type + ':' + spelled(type, value);
    let words = this.parsed.get(value);
    if (!words) this.parsed.set(value, (words = nameWords(value).map((w) => ({ s: stem(w), fem: isFeminine(w) }))));
    if (!words.length) return 'OSOBA:' + value.toLowerCase();
    const full = words.length > 1,
      last = words[words.length - 1];
    const has = (p: Person, w: Person['words'][0]) => p.words.some((x) => x.s === w.s && (full || x.fem === w.fem));
    const hit = (this.people.get(words[0].s) ?? []).filter((p) =>
      full
        ? words.length === p.words.length &&
          words.every((w) => has(p, w)) &&
          last.fem === p.words[p.words.length - 1].fem
        : has(p, last),
    );
    if (hit.length && (full || hit.length === 1 || hit[0].words.length === 1)) return hit[0].key;
    const person = { key: 'OSOBA:' + words.map((w) => w.s + (w.fem ? '♀' : '')).join(' '), words };
    for (const s of new Set(words.map((w) => w.s))) {
      const l = this.people.get(s);
      if (l) l.push(person);
      else this.people.set(s, [person]);
    }
    return person.key;
  }
}
