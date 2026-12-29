/** Názvy listů, pojmenovaných oblastí a tabulek v sešitech. */
import type JSZip from 'jszip';
import { all, dropParts, esc, parse, serialize, unesc } from './xml.ts';

export const PLAIN_NAME =
  /^(?:(?:List|Sheet|Table|Tabulka|Hárok|Graf|Chart|__Anonymous_Sheet_DB_)[\s_]*\d*_*|_xl.*|Print_(?:Area|Titles)|_FilterDatabase)$/i;
/** Přejmenuje listy a oblasti ve vzorci. Texty v uvozovkách nechá být, tečka odděluje list od buňky jen v OpenDocument. */
export function renameIn(formula: string, map: Map<string, string>): string {
  return formula.replace(/"(?:[^"]|"")*"|'((?:[^']|'')*)'|[\p{L}_][\p{L}\p{N}_.]*/gu, (m, quoted?: string) => {
    if (m[0] === '"') return m;
    if (quoted !== undefined) {
      const n = map.get(quoted.replace(/''/g, "'"));
      return n ? `'${n}'` : m;
    }
    const whole = map.get(m);
    if (whole) return whole;
    const dot = m.indexOf('.');
    const first = dot > 0 ? map.get(m.slice(0, dot)) : undefined;
    return first ? first + m.slice(dot) : m;
  });
}
export const renames = (names: { name: string; sheet: boolean }[], hidden: (name: string) => boolean) => {
  const map = new Map<string, string>();
  for (const { name, sheet } of names)
    if (!map.has(name) && hidden(name)) map.set(name, `${sheet ? 'Skryty_list' : 'Skryta_oblast'}_${map.size + 1}`);
  return map;
};
async function workbook(zip: JSZip) {
  const f = zip.file('xl/workbook.xml');
  if (!f) return null;
  const book = parse(await f.async('string'), 'xl/workbook.xml');
  const tables: [string, Document][] = [];
  for (const n of Object.keys(zip.files).filter((x) => /^xl\/tables\/[^/]+\.xml$/.test(x)))
    tables.push([n, parse(await zip.file(n)!.async('string'), n)]);
  const of = (l: Element[], a: string, sheet: boolean) =>
    l.flatMap((e) => {
      const name = e.getAttribute(a);
      return name ? [{ name, sheet }] : [];
    });
  return {
    book,
    tables,
    names: [
      ...of(all(book, 'sheet'), 'name', true),
      ...of(all(book, 'definedName'), 'name', false),
      ...tables.flatMap(([, d]) => [
        ...of([d.documentElement], 'displayName', false),
        ...of([d.documentElement], 'name', false),
      ]),
    ],
  };
}
/** Názvy listů, oblastí a tabulek z Excelu. V buňkách vidět nejsou, ale jméno v nich bývá často. */
export const workbookNames = async (zip: JSZip) => [
  ...new Set((await workbook(zip))?.names.map((n) => n.name).filter((n) => !PLAIN_NAME.test(n)) ?? []),
];
/** Přejmenuje je v celém sešitu včetně vzorců, takže výpočty fungují dál. */
export async function renameWorkbook(zip: JSZip, hidden: (name: string) => boolean): Promise<void> {
  const w = await workbook(zip);
  if (!w) return;
  // Hlavička tabulky se musí shodovat s buňkou. Když se skrývá, tabulka se změní na obyčejné buňky.
  const broken = new Set(
    w.tables.filter(([, d]) => all(d, 'tableColumn').some((c) => hidden(c.getAttribute('name') ?? ''))).map(([n]) => n),
  );
  if (broken.size) {
    for (const n of Object.keys(zip.files).filter((x) => /^xl\/worksheets\/_rels\/./.test(x))) {
      const rels = await zip.file(n)!.async('string');
      const ids = [...rels.matchAll(/<Relationship\b[^>]*>/g)]
        .filter(([r]) => [...broken].some((b) => r.includes('/' + b.split('/').pop()! + '"')))
        .map(([r]) => /\bId="([^"]*)"/.exec(r)![1]);
      const sheet = n.replace('_rels/', '').replace(/\.rels$/, '');
      if (ids.length && zip.file(sheet))
        zip.file(
          sheet,
          (await zip.file(sheet)!.async('string')).replace(
            /<(\w+:)?tableParts\b[\s\S]*?<\/(?:\w+:)?tableParts>/,
            (m) => {
              const left = m
                .match(/<(?:\w+:)?tablePart\b[^>]*>/g)!
                .filter((t) => !ids.some((i) => t.includes(`"${i}"`)));
              return left.length ? `<tableParts count="${left.length}">${left.join('')}</tableParts>` : '';
            },
          ),
        );
    }
    await dropParts(zip, new RegExp(`^(?:${[...broken].map((b) => b.replace(/\./g, '\\.')).join('|')})$`));
    // Vzorce, které na zrušenou tabulku odkazují, zůstanou jako hodnoty. Jinak by Excel hlásil poškozený sešit.
    const lost = w.tables
      .filter(([n]) => broken.has(n))
      .map(([, d]) => (d.documentElement.getAttribute('displayName') ?? '') + '[');
    const uses = (t: string) => lost.some((l) => unesc(t).includes(l));
    for (const n of Object.keys(zip.files).filter((x) => /^xl\/worksheets\/[^/]+\.xml$/.test(x))) {
      const x = await zip.file(n)!.async('string');
      const shared = new Set<string>();
      const F = /<((?:\w+:)?f)\b([^>]*?)(?:\/>|>([^<]*)<\/\1>)/g;
      let y = x.replace(F, (m, _t, a: string, t = '') => {
        if (!uses(t)) return m;
        const si = /\bsi="(\d+)"/.exec(a)?.[1];
        if (si) shared.add(si);
        return '';
      });
      if (shared.size) y = y.replace(F, (m, _t, a: string) => (shared.has(/\bsi="(\d+)"/.exec(a)?.[1] ?? '') ? '' : m));
      if (y !== x) zip.file(n, y);
    }
    for (const e of all(w.book, 'definedName')) if (uses(esc(e.textContent ?? ''))) e.textContent = '#REF!';
    zip.file('xl/workbook.xml', serialize(w.book));
  }
  const map = renames(w.names, hidden);
  if (!map.size) return;
  const swap = (e: Element, a: string) => {
    const n = map.get(e.getAttribute(a) ?? '');
    if (n) e.setAttribute(a, n);
  };
  for (const e of [...all(w.book, 'sheet'), ...all(w.book, 'definedName')]) swap(e, 'name');
  zip.file('xl/workbook.xml', serialize(w.book));
  for (const [n, d] of w.tables)
    if (!broken.has(n)) {
      swap(d.documentElement, 'name');
      swap(d.documentElement, 'displayName');
      zip.file(n, serialize(d));
    }
  for (const [n, f] of Object.entries(zip.files))
    if (!f.dir && /^xl\/.*\.xml$/.test(n) && !/sharedStrings|styles|theme/.test(n)) {
      const x = await f.async('string');
      const y = x
        .replace(
          /(<((?:\w+:)?(?:f|definedName|formula[12]?|calculatedColumnFormula|totalsRowFormula))\b[^>]*>)([^<]+)(?=<\/\2>)/g,
          (_, open: string, _n, t: string) => open + esc(renameIn(unesc(t), map)),
        )
        .replace(/(<(?:\w+:)?(?:hyperlink|worksheetSource|rangeSet)\b[^>]*?>)/g, (t) =>
          t.replace(
            /\b(location|sheet|name)="([^"]*)"/g,
            (_, a: string, v: string) =>
              `${a}="${esc(a === 'location' ? renameIn(unesc(v), map) : (map.get(unesc(v)) ?? unesc(v)))}"`,
          ),
        );
      if (y !== x) zip.file(n, y);
    }
}
