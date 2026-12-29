/** Formáty, které knihovna DocCloak neumí: OpenDocument, PowerPoint, starý Word, RTF, e-mail a HTML. */
import JSZip from 'jszip';
import type { Edit } from './docs.ts';

const parse = (xml: string, path: string) => {
  const d = new DOMParser().parseFromString(xml, 'application/xml');
  if (d.getElementsByTagName('parsererror').length)
    throw new Error(`Část dokumentu ${path} je poškozená. Otevřete soubor a uložte ho znovu.`);
  return d;
};
const serialize = (d: Document) => {
  const x = new XMLSerializer().serializeToString(d);
  return x.startsWith('<?xml') ? x : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + x;
};
const all = (d: Document | Element, name: string) => [...d.getElementsByTagNameNS('*', name)];
const drop = (l: Element[]) => {
  for (const e of l) e.parentNode?.removeChild(e);
  return l.length;
};

/** Úsek textu a místo v XML, odkud pochází. Bez místa je to jen oddělovač. */
interface Seg {
  start: number;
  end: number;
  node?: Text | Attr;
}
export interface Package {
  text: string;
  segs: Seg[];
  docs: Map<string, Document>;
  zip: JSZip;
  images: number;
  notes: string[];
}
class Builder {
  text = '';
  segs: Seg[] = [];
  add(node: Text | Attr) {
    const v = node.nodeValue ?? '';
    if (!v) return;
    const start = this.text.length;
    this.text += v.replace(node.nodeType === 2 ? /[\n\r\t_]/g : /[\n\r\t]/g, ' ');
    this.segs.push({ start, end: this.text.length, node });
  }
  sep(s: string) {
    this.text += s;
  }
  line() {
    if (this.text && !this.text.endsWith('\n')) this.text += '\n';
  }
}

const isText = (n: Node) => n.nodeType === 3 || n.nodeType === 4;
/** Projde odstavce v pořadí dokumentu. Řádek jednoduché tabulky zůstane na jednom řádku s tabulátory, aby hlavička platila pro celý sloupec. */
function walk(
  root: Element,
  b: Builder,
  o: {
    para: (e: Element) => boolean;
    row: string;
    cell: RegExp;
    leaf: (e: Element) => string | null;
    textOnly?: string;
  },
) {
  const para = (el: Element) => {
    const nested: Element[] = [];
    const go = (e: Element) => {
      for (const c of [...e.childNodes]) {
        if (isText(c)) {
          if (!o.textOnly || e.localName === o.textOnly) b.add(c as Text);
        } else if (c.nodeType === 1) {
          const x = c as Element,
            s = o.leaf(x);
          if (s !== null) b.sep(s);
          else if (o.para(x)) nested.push(x);
          else go(x);
        }
      }
    };
    go(el);
    return nested;
  };
  const visit = (el: Element) => {
    if (o.para(el)) {
      const inner = para(el);
      b.line();
      inner.forEach(visit);
      return;
    }
    if (el.localName === o.row) {
      const cells = [...el.children].filter((c) => o.cell.test(c.localName));
      const paras = cells.map((c) => [...c.getElementsByTagNameNS('*', '*')].filter(o.para));
      if (
        cells.length > 1 &&
        paras.every((p) => p.length <= 1) &&
        !cells.some((c) => c.getElementsByTagNameNS('*', o.row).length)
      ) {
        const before = b.text.length;
        const nested: Element[] = [];
        cells.forEach((c, i) => {
          if (i) b.sep('\t');
          if (paras[i][0]) nested.push(...para(paras[i][0]));
          const again = Math.min(50, Number(c.getAttribute('table:number-columns-repeated')) || 1);
          if (again > 1 && i < cells.length - 1) b.sep('\t'.repeat(again - 1));
        });
        if (!b.text.slice(before).trim()) {
          b.text = b.text.slice(0, before);
          return;
        }
        b.line();
        nested.forEach(visit);
        return;
      }
    }
    for (const c of [...el.children]) visit(c);
  };
  visit(root);
}

// ---------- názvy listů a oblastí ----------
const PLAIN_NAME =
  /^(?:(?:List|Sheet|Table|Tabulka|Hárok|Graf|Chart|__Anonymous_Sheet_DB_)[\s_]*\d*_*|_xl.*|Print_(?:Area|Titles)|_FilterDatabase)$/i;
/** Přejmenuje listy a oblasti ve vzorci. Texty v uvozovkách nechá být, tečka odděluje list od buňky jen v OpenDocument. */
function renameIn(formula: string, map: Map<string, string>): string {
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
const renames = (names: { name: string; sheet: boolean }[], hidden: (name: string) => boolean) => {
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

// ---------- OpenDocument ----------
const ODF_LEAF = (e: Element) =>
  e.localName === 's' && e.prefix === 'text'
    ? ' '.repeat(Math.min(100, Number(e.getAttribute('text:c')) || 1))
    : e.localName === 'tab'
      ? ' '
      : e.localName === 'line-break'
        ? '\n'
        : null;
const ODF_ATTR = [
  'office:string-value',
  'form:current-value',
  'form:value',
  'form:label',
  'form:title',
  'text:condition',
  'draw:name',
  'table:name',
  'text:name',
  'office:title',
  'table:title',
  'table:message-type',
];
const named = (e: Element) =>
  e.prefix === 'table' && /^(?:table|named-range|named-expression|database-range)$/.test(e.localName);
/** Výchozí záhlaví a zápatí tabulek z LibreOffice („Page 1“, „???“) ke kontrole nepatří. */
const emptyFooter = (e: Element) =>
  /^(?:Page|Strana|Stránka|List|Sheet|[\s\d?()/,:.])*$/.test(e.textContent ?? '') &&
  (() => {
    for (let x: Element | null = e; x; x = x.parentElement)
      if (/^(?:header|footer)/.test(x.localName) && x.prefix === 'style') return true;
    return false;
  })();
async function readOdf(zip: JSZip): Promise<Package> {
  const names = Object.keys(zip.files);
  const notes: string[] = [];
  const manifest = await zip.file('META-INF/manifest.xml')?.async('string');
  if (manifest?.includes('encryption-data'))
    throw new Error('Dokument je chráněný heslem. Otevřete ho a uložte bez hesla.');
  if (!zip.file('content.xml'))
    throw new Error('Soubor je poškozený nebo má jinou příponu, než jaký je. Otevřete ho a uložte znovu.');
  const paths = [
    ...names.filter((n) => /(?:^|\/)content\.xml$/.test(n)).sort((a, b) => a.length - b.length || a.localeCompare(b)),
    ...names.filter((n) => /(?:^|\/)styles\.xml$/.test(n)),
  ];
  const docs = new Map<string, Document>();
  const b = new Builder();
  let comments = 0,
    changes = 0;
  for (const p of paths) {
    const d = parse(await zip.file(p)!.async('string'), p);
    docs.set(p, d);
    comments += drop(all(d, 'annotation'));
    drop(all(d, 'annotation-end'));
    changes += drop(all(d, 'tracked-changes'));
    drop([...all(d, 'change'), ...all(d, 'change-start'), ...all(d, 'change-end')].filter((e) => e.prefix === 'text'));
    drop([...all(d, 'desc'), ...all(d, 'title')].filter((e) => e.prefix === 'svg'));
    drop(all(d, 'event-listeners'));
    for (const e of [...d.getElementsByTagNameNS('*', '*')]) {
      const h = e.getAttribute('xlink:href');
      if (h && /^(?:mailto|tel|sms|file):/i.test(h)) e.setAttribute('xlink:href', '#');
      if (named(e)) {
        const n = e.getAttributeNode('table:name');
        if (n && !PLAIN_NAME.test(n.value)) {
          b.line();
          b.add(n);
          b.line();
        }
      } else if (e.prefix === 'form' || /-decl$/.test(e.localName))
        for (const a of ODF_ATTR) {
          const n = e.getAttributeNode(a);
          if (n?.value && a !== 'text:name') {
            b.line();
            b.add(n);
            b.line();
          }
        }
    }
    walk(d.documentElement, b, {
      para: (e) => (e.localName === 'p' || e.localName === 'h') && e.prefix === 'text' && !emptyFooter(e),
      row: 'table-row',
      cell: /^(?:covered-)?table-cell$/,
      leaf: ODF_LEAF,
    });
  }
  if (comments) notes.push('Komentáře se do výstupu nedostanou.');
  if (changes) notes.push('Sledované změny se přijmou a smazaný text zmizí.');
  if (names.some((n) => /^(?:Basic|Scripts)\//.test(n))) notes.push('Makra se odstraní.');
  return {
    text: b.text.trimEnd(),
    segs: b.segs,
    docs,
    zip,
    images: names.filter((n) => /(?:^|\/)Pictures\/./.test(n)).length,
    notes,
  };
}

// ---------- PowerPoint ----------
const num = (p: string) => Number(/(\d+)\.xml$/.exec(p)?.[1] ?? 0);
async function readPptx(zip: JSZip): Promise<Package> {
  const names = Object.keys(zip.files);
  if (!zip.file('ppt/presentation.xml'))
    throw new Error('Soubor je poškozený nebo má jinou příponu, než jaký je. Otevřete ho a uložte znovu.');
  if (names.some((n) => /vbaProject/i.test(n)))
    throw new Error('Prezentace obsahuje makra. Uložte ji jako .pptx bez maker.');
  const dirs = [
    'slides',
    'notesSlides',
    'diagrams',
    'charts',
    'drawings',
    'slideLayouts',
    'slideMasters',
    'notesMasters',
    'handoutMasters',
  ];
  const docs = new Map<string, Document>();
  const b = new Builder();
  const notes: string[] = [];
  for (const dir of dirs)
    for (const p of names
      .filter((n) => new RegExp(`^ppt/${dir}/[^/]+\\.xml$`).test(n))
      .sort((x, y) => num(x) - num(y) || x.localeCompare(y))) {
      const d = parse(await zip.file(p)!.async('string'), p);
      docs.set(p, d);
      const template = /Layouts|Masters/.test(dir);
      // Cvičný text šablon („Kliknutím lze upravit styl“) ke kontrole nepatří, pevné texty šablon ano.
      const hint = (e: Element) => {
        for (let x: Element | null = e; x; x = x.parentElement)
          if (x.localName === 'sp')
            return all(x, 'nvPr').some((n) => [...n.children].some((c) => c.localName === 'ph'));
        return false;
      };
      walk(d.documentElement, b, {
        para: (e) => e.localName === 'p' && e.prefix === 'a' && !(template && hint(e)),
        row: 'tr',
        cell: /^tc$/,
        leaf: (e) => (e.localName === 'br' ? '\n' : null),
        textOnly: 't',
      });
      if (dir === 'charts')
        for (const v of all(d, 'v'))
          if (
            v.parentElement?.localName === 'pt' &&
            v.parentElement.parentElement?.localName !== 'numCache' &&
            v.parentElement.parentElement?.localName !== 'numLit'
          ) {
            b.line();
            [...v.childNodes].filter(isText).forEach((n) => b.add(n as Text));
            b.line();
          }
    }
  if (names.some((n) => /^ppt\/(?:comments|commentAuthors|authors)/.test(n)))
    notes.push('Komentáře se do výstupu nedostanou.');
  if (names.some((n) => /^ppt\/embeddings\//.test(n)))
    notes.push('Vložené sešity a objekty se odstraní, grafy zůstanou jako obraz dat.');
  return {
    text: b.text.trimEnd(),
    segs: b.segs,
    docs,
    zip,
    images: names.filter((n) => /^ppt\/media\/./.test(n)).length,
    notes,
  };
}

export async function readPackage(file: File, kind: 'odt' | 'ods' | 'pptx'): Promise<Package> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  let size = 0;
  for (const f of Object.values(zip.files))
    size += (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  if (size > 500 * 1024 * 1024) throw new Error('Dokument je po rozbalení příliš velký.');
  return kind === 'pptx' ? readPptx(zip) : readOdf(zip);
}

/** Bajt na znak beze změny. Kódování „latin1“ v TextDecoder je ve skutečnosti windows-1252. */
const latin1 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n as string]!);
/** Atributy, které popisují stavbu souboru, ne obsah: cesty, typy a jmenné prostory. */
const STRUCTURE = /^(?:xmlns(?::\w+)?|PartName|ContentType|Extension|Type|(?:manifest:)?(?:full-path|media-type))$/;
const ATTR = /([\w:.-]+)=(?:"([^"]*)"|'([^']*)')/g;
const keyword = (v: string) => /^[a-z][A-Za-z]*$/.test(v);
const inner = (name: string, v: string) =>
  STRUCTURE.test(name) || keyword(v) || (name === 'Target' && !/^[a-z]+:/i.test(v));
/** „Dobromila_20_Sešitová“ (OpenDocument) a „Se%C5%A1itov%C3%A1“ (adresy) v čitelné podobě. */
const decoded = (v: string) => {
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
type Values = { value: string; replacement: string }[];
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

/** Odstraní část balíčku i s odkazy na ni, aby Office soubor nehlásil jako poškozený. */
async function dropParts(zip: JSZip, bad: RegExp) {
  const gone = new Set(Object.keys(zip.files).filter((n) => bad.test(n)));
  if (!gone.size) return;
  for (const n of gone) {
    zip.remove(n);
    zip.remove(n.replace(/([^/]+)$/, '_rels/$1.rels'));
  }
  const resolve = (base: string, t: string) => {
    if (t.startsWith('/')) return t.slice(1);
    const out = base.split('/').filter(Boolean);
    for (const s of t.split('/')) s === '..' ? out.pop() : s !== '.' && out.push(s);
    return out.join('/');
  };
  for (const n of Object.keys(zip.files).filter((x) => x.endsWith('.rels'))) {
    const base = n.replace(/_rels\/[^/]+$/, '');
    const x = await zip.file(n)!.async('string');
    zip.file(
      n,
      x.replace(/<Relationship\b[^>]*?(?:\/>|>\s*<\/Relationship>)/g, (r) =>
        gone.has(resolve(base, unesc(/Target="([^"]*)"/.exec(r)?.[1] ?? ''))) ? '' : r,
      ),
    );
  }
  const ct = zip.file('[Content_Types].xml');
  if (ct)
    zip.file(
      '[Content_Types].xml',
      (await ct.async('string')).replace(/<Override\b[^>]*?(?:\/>|>\s*<\/Override>)/g, (r) =>
        gone.has(/PartName="\/([^"]*)"/.exec(r)?.[1] ?? '') ? '' : r,
      ),
    );
}

const NUMERIC = /^(?:float|currency|percentage|time)$/;
/** Zapíše náhrady do čerstvě přečteného balíčku. Vrací zip bez metadat, závěrečnou kontrolu dělá volající. */
export async function writePackage(
  x: Package,
  kind: 'odt' | 'ods' | 'pptx',
  edits: Edit[],
  values: Values,
  dropNumbers: boolean,
): Promise<JSZip> {
  const cells = new Set<Element>();
  const touched = new Set<string>();
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    const hit = x.segs.filter((s) => s.node && s.start < e.end && s.end > e.start);
    hit.reverse().forEach((s, i) => {
      if (s.node!.nodeType === 2 && named((s.node as Attr).ownerElement!)) {
        touched.add(s.node!.nodeValue!);
        return;
      }
      const v = s.node!.nodeValue ?? '';
      const first = i === hit.length - 1;
      s.node!.nodeValue =
        v.slice(0, Math.max(0, e.start - s.start)) +
        (first ? (s.node!.nodeType === 2 ? e.replacement.replace(/[[\]]/g, '') : e.replacement) : '') +
        v.slice(Math.min(v.length, e.end - s.start));
      const cell = s.node!.nodeType === 2 ? null : (s.node as Text).parentElement?.closest?.('*');
      for (let c = cell; c; c = c.parentElement)
        if (c.localName === 'table-cell') {
          cells.add(c);
          break;
        }
    });
  }
  if (kind !== 'pptx') {
    const every = [...x.docs.values()].flatMap((d) => [...d.getElementsByTagNameNS('*', '*')]);
    const hide = hider(values);
    const map = renames(
      every.filter(named).map((e) => ({ name: e.getAttribute('table:name') ?? '', sheet: e.localName === 'table' })),
      (n) => touched.has(n) || (!PLAIN_NAME.test(n) && hide(n) !== n),
    );
    // Text porovnávaný ve vzorci dostane stejnou náhradu jako buňka, jinak by se výsledek změnil.
    const exact = new Map(values.map((v) => [v.value, v.replacement]));
    for (const e of every) {
      const f = e.getAttributeNode('table:formula');
      if (f) f.value = f.value.replace(/"((?:[^"]|"")*)"/g, (m, v: string) => (exact.has(v) ? `"${exact.get(v)}"` : m));
    }
    if (map.size) {
      const style = new Map([...map].map(([a, b]) => ['PageStyle_' + a, 'PageStyle_' + b]));
      for (const e of every)
        for (const a of [...e.attributes]) {
          if (named(e) && a.name === 'table:name') {
            const n = map.get(a.value);
            if (n) a.value = n;
          } else if (
            /^(?:formula|condition|expression|(?:.*-)?(?:range|cell)(?:-range)?-address(?:es)?|print-ranges|data-cell-range-address|href)$/.test(
              a.localName,
            ) &&
            (a.localName !== 'href' || a.value.startsWith('#'))
          ) {
            const v = renameIn(a.value, map);
            if (v !== a.value) a.value = v;
          } else if (style.has(decoded(a.value))) a.value = style.get(decoded(a.value))!;
        }
      const st = x.zip.file('settings.xml');
      if (st)
        x.zip.file(
          'settings.xml',
          (await st.async('string')).replace(/(config:name="|>)([^"<>]+)(?=["<])/g, (m, a: string, v: string) => {
            const n = map.get(unesc(v));
            return n ? a + n : m;
          }),
        );
    }
    for (const d of x.docs.values())
      if (dropNumbers)
        for (const c of all(d, 'table-cell'))
          if (NUMERIC.test(c.getAttribute('office:value-type') ?? '')) {
            cells.add(c);
            for (const p of [...c.children]) c.removeChild(p);
          }
    // Číselná a datová hodnota buňky je v atributu, i když je zobrazený text už skrytý.
    for (const c of cells) {
      const typed = c.getAttribute('office:value-type');
      for (const a of ['value', 'date-value', 'time-value', 'boolean-value', 'string-value', 'currency'])
        c.removeAttribute('office:' + a);
      c.removeAttribute('table:formula');
      if (typed) {
        c.setAttribute('office:value-type', 'string');
        if (c.hasAttribute('calcext:value-type')) c.setAttribute('calcext:value-type', 'string');
      }
    }
  }
  for (const [p, d] of x.docs) x.zip.file(p, serialize(d));
  if (kind === 'pptx') {
    await dropParts(
      x.zip,
      /^(?:ppt\/(?:comments\/|commentAuthors|authors|revisionInfo|changesInfos\/)|customXml\/|docProps\/(?:custom\.xml|thumbnail))/,
    );
    const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    if (x.zip.file('docProps/core.xml'))
      x.zip.file(
        'docProps/core.xml',
        X + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>',
      );
    if (x.zip.file('docProps/app.xml'))
      x.zip.file(
        'docProps/app.xml',
        X + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>',
      );
    for (const n of Object.keys(x.zip.files).filter((f) => f.endsWith('.rels')))
      x.zip.file(
        n,
        (await x.zip.file(n)!.async('string')).replace(
          /Target="(?:mailto|tel|sms|file):[^"]*"/gi,
          'Target="about:blank"',
        ),
      );
  } else {
    const bad =
      /^(?:Thumbnails\/|Basic\/|Scripts\/|Versions\/|VersionList\.xml|META-INF\/(?:document|macro)signatures\.xml|ObjectReplacements\/|manifest\.rdf|layout-cache|Configurations2\/)/;
    const gone = Object.keys(x.zip.files).filter((n) => bad.test(n));
    for (const n of gone) x.zip.remove(n);
    x.zip.file(
      'meta.xml',
      '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2"><office:meta/></office:document-meta>',
    );
    const st = x.zip.file('settings.xml');
    if (st)
      x.zip.file(
        'settings.xml',
        (await st.async('string')).replace(
          /(<config:config-item config:name="(?:Printer\w*|\w*User\w*|Current\w*DataSource|\w*DataSource\w*|\w*Command)"[^>]*>)[^<]*/g,
          '$1',
        ),
      );
    const mf = x.zip.file('META-INF/manifest.xml');
    if (mf)
      x.zip.file(
        'META-INF/manifest.xml',
        (await mf.async('string')).replace(/<manifest:file-entry\b[^>]*?(?:\/>|>\s*<\/manifest:file-entry>)/g, (r) =>
          bad.test(unesc(/full-path="([^"]*)"/.exec(r)?.[1] ?? '')) ? '' : r,
        ),
      );
  }
  return x.zip;
}

// ---------- formáty, ze kterých se bere jen text ----------
/** Jednoduchý Word z prostého textu: pro starý .doc a RTF, kde by úprava původního souboru nebyla bezpečná. */
export async function makeDocx(text: string): Promise<Blob> {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const z = new JSZip();
  const date = new Date(Date.UTC(1980, 0, 1));
  const put = (n: string, s: string) => z.file(n, X + s, { date });
  put(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  put(
    '_rels/.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  put(
    'word/document.xml',
    `<w:document xmlns:w="${W}"><w:body>${text
      .split('\n')
      .map(
        (l) =>
          `<w:p>${l
            .split('\t')
            .map((t) =>
              t
                ? `<w:r><w:t xml:space="preserve">${esc(t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''))}</w:t></w:r>`
                : '',
            )
            .join('<w:r><w:tab/></w:r>')}</w:p>`,
      )
      .join('')}<w:sectPr/></w:body></w:document>`,
  );
  return z.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
  });
}

const CODEPAGE: Record<string, string> = {
  '437': 'windows-1252',
  '850': 'windows-1252',
  '852': 'iso-8859-2',
  '10000': 'macintosh',
};
/** Text z RTF včetně záhlaví a poznámek. Obrázky, objekty a vlastnosti dokumentu vynechá. */
export function rtfToText(raw: Uint8Array): string {
  const s = latin1(raw);
  if (!s.startsWith('{\\rtf'))
    throw new Error('Soubor je poškozený nebo má jinou příponu, než jaký je. Otevřete ho a uložte znovu.');
  const SKIP =
    /^(?:fonttbl|colortbl|stylesheet|listtable|listoverridetable|rsidtbl|generator|info|pict|object|objdata|themedata|colorschememapping|datastore|latentstyles|xmlnstbl|fldinst|filetbl|revtbl|wgrffmtfilter|mmathPr|nonshppict|annotation|atnauthor|atnid|atndate|atnref|atrfstart|atrfend|bkmkstart|bkmkend|userprops|docvar|ftnsep|ftnsepc|aftnsep|aftnsepc|pntext|pn|listtext)$/;
  const LINE: Record<string, string> = {
    par: '\n',
    line: '\n',
    sect: '\n',
    page: '\n',
    row: '\n',
    cell: '\t',
    nestcell: '\t',
    nestrow: '\n',
    tab: '\t',
    emdash: '—',
    endash: '–',
    lquote: '‘',
    rquote: '’',
    ldblquote: '“',
    rdblquote: '”',
    bullet: '•',
    emspace: ' ',
    enspace: ' ',
    '~': '\u00a0',
    _: '-',
    footnote: '\n',
  };
  let page = 'windows-1250',
    out = '',
    bytes: number[] = [],
    uc = 1,
    eat = 0,
    skip = false,
    star = false;
  const fonts = new Map<string, string>();
  let font = '';
  const stack: [boolean, number, string][] = [];
  let table = false;
  const label = (cp: string) => CODEPAGE[cp] ?? 'windows-' + cp;
  const CHARSET: Record<string, string> = {
    '0': 'windows-1252',
    '238': 'windows-1250',
    '204': 'windows-1251',
    '161': 'windows-1253',
    '162': 'windows-1254',
    '186': 'windows-1257',
  };
  const flush = () => {
    if (!bytes.length) return;
    let d;
    try {
      d = new TextDecoder(fonts.get(font) ?? page);
    } catch {
      d = new TextDecoder('windows-1250');
    }
    if (!skip) out += d.decode(new Uint8Array(bytes));
    bytes = [];
  };
  const re = /\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z'])|([{}])|([\r\n]+)|([^\\{}\r\n]+)/g;
  let cur = '';
  for (let m; (m = re.exec(s));) {
    const [, word, arg, hex, sym, brace, nl, plain] = m;
    if (hex === undefined) flush();
    if (brace === '{') {
      stack.push([skip, uc, font]);
      star = false;
    } else if (brace === '}') {
      const p = stack.pop();
      if (!p) break;
      if (table && stack.length < 2) table = false;
      [skip, uc, font] = p;
    } else if (hex !== undefined) {
      if (eat > 0) eat--;
      else bytes.push(parseInt(hex, 16));
    } else if (sym !== undefined) {
      if (sym === '*') star = true;
      else if (!skip) {
        if (eat > 0) eat--;
        else out += '\\{}'.includes(sym) ? sym : (LINE[sym] ?? (sym === '\n' || sym === '\r' ? '\n' : ''));
      }
    } else if (word) {
      if (word === 'fonttbl') {
        table = true;
        skip = true;
      } else if (word === 'f') {
        if (table) cur = arg;
        else font = arg;
      } else if (word === 'fcharset' && table) {
        const c = CHARSET[arg];
        if (c) fonts.set(cur, c);
      } else if (word === 'ansicpg') page = label(arg);
      else if (word === 'bin') re.lastIndex += Number(arg) || 0;
      else if (word === 'uc') uc = Number(arg);
      else if (word === 'v' && arg !== '0') {
        /* skrytý text se čte také */
      } else if (word === 'deleted') skip = arg !== '0';
      else if (SKIP.test(word) || (star && !/^(?:shpinst|shptxt|footnote|hlinkbase)$/.test(word))) skip = true;
      else if (word === 'u' && !skip) {
        out += String.fromCharCode((Number(arg) + 65536) % 65536);
        eat = uc;
      } else if (!skip && LINE[word]) out += LINE[word];
      star = false;
    } else if (plain && !skip) {
      let t = plain;
      if (eat > 0) {
        const n = Math.min(eat, t.length);
        t = t.slice(n);
        eat -= n;
      }
      out += t;
    } else if (nl) {
      /* konce řádků ve zdroji nic neznamenají */
    }
  }
  flush();
  return out
    .replace(/\u0000/g, '')
    .replace(/\t\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const BLOCK =
  /^(?:address|article|aside|blockquote|br|dd|div|dl|dt|fieldset|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|tr|ul|title)$/;
/** Viditelný text HTML bez značek, skriptů a adres odkazů. */
export function htmlToText(html: string): string {
  const d = new DOMParser().parseFromString(html, 'text/html');
  let out = '';
  const go = (n: Node) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) out += c.nodeValue!.replace(/[ \t\r\n]+/g, ' ');
      else if (c.nodeType === 1) {
        const e = c as Element,
          t = e.localName.toLowerCase();
        if (/^(?:script|style|template|noscript|svg|math|head)$/.test(t) && t !== 'head') continue;
        if (BLOCK.test(t)) out += '\n';
        go(e);
        if (t === 'td' || t === 'th') out += '\t';
        else if (BLOCK.test(t) && t !== 'br') out += '\n';
        if (t === 'input' || t === 'textarea') out += ' ' + (e.getAttribute('value') ?? '');
      }
    }
  };
  go(d.documentElement);
  return out
    .replace(/\t\s*\n/g, '\n')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const decode = (b: Uint8Array, charset: string) => {
  let d;
  try {
    d = new TextDecoder(charset || 'utf-8');
  } catch {
    d = new TextDecoder('windows-1250');
  }
  if (/^(?:|us-ascii|utf-?8)$/i.test(charset)) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      return new TextDecoder('windows-1250').decode(b);
    }
  }
  return d.decode(b);
};
const bin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const b64 = (s: string) => {
  const t = s.replace(/[^A-Za-z0-9+/]/g, '');
  return bin(atob(t.slice(0, t.length - (t.length % 4 === 1 ? 1 : 0))));
};
const qp = (s: string) =>
  bin(s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
const words = (s: string) =>
  s
    .replace(/(\?=)\s+(=\?)/g, '$1$2')
    .replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, cs, enc, v) =>
      decode(/b/i.test(enc) ? b64(v) : qp(v.replace(/_/g, ' ')), cs),
    );
const HEAD: Record<string, string> = {
  from: 'Od',
  to: 'Komu',
  cc: 'Kopie',
  bcc: 'Skrytá kopie',
  'reply-to': 'Odpověď na',
  date: 'Datum',
  subject: 'Předmět',
};
/** E-mail (.eml): hlavičky, rozkódovaný text a názvy příloh. Obsah příloh se do výstupu nedostane. */
export function emlToText(raw: Uint8Array): string {
  const part = (s: string, depth: number): string => {
    const cut = /\r?\n\r?\n/.exec(s);
    const headText = s.slice(0, cut?.index ?? s.length),
      body = cut ? s.slice(cut.index + cut[0].length) : '';
    const h = new Map<string, string>();
    for (const l of headText.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
      const m = /^([\w-]+):\s*(.*)$/.exec(l);
      if (m && !h.has(m[1].toLowerCase())) h.set(m[1].toLowerCase(), m[2]);
    }
    const param = (v: string, n: string) => {
      const x = new RegExp(`${n}\\*?=(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(v);
      const y = x?.[1] ?? x?.[2] ?? '';
      const ext = /^([\w-]+)'[^']*'(.*)$/.exec(y);
      return ext
        ? decode(bin(ext[2].replace(/%([0-9a-f]{2})/gi, (_, q) => String.fromCharCode(parseInt(q, 16)))), ext[1])
        : words(y);
    };
    const type = h.get('content-type') ?? 'text/plain',
      disp = h.get('content-disposition') ?? '',
      enc = (h.get('content-transfer-encoding') ?? '').toLowerCase().trim();
    const file = param(disp, 'filename') || param(type, 'name');
    const out: string[] = [];
    if (h.has('from') || h.has('subject'))
      out.push(
        Object.entries(HEAD)
          .filter(([k]) => h.has(k))
          .map(([k, l]) => `${l}: ${/[\x80-\xff]/.test(h.get(k)!) ? decode(bin(h.get(k)!), '') : words(h.get(k)!)}`)
          .join('\n'),
        '',
      );
    const content = () => (enc === 'base64' ? b64(body) : enc === 'quoted-printable' ? qp(body) : bin(body));
    if (/^multipart\//i.test(type) && depth < 10) {
      const bound = param(type, 'boundary');
      const parts = ('\n' + body)
        .split(new RegExp(`\\r?\\n--${bound.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*(?=\\r?\\n|$)`))
        .slice(1)
        .map((x) => x.replace(/^\r?\n/, ''))
        .filter((x) => x.trim() && !/^--/.test(x));
      const kind = (p: string) =>
        /content-type:\s*([\w/.+-]+)/i.exec(p.slice(0, 3000))?.[1].toLowerCase() ?? 'text/plain';
      if (/alternative/i.test(type)) {
        const best =
          parts.find((p) => kind(p) === 'text/plain') ?? parts.find((p) => /^multipart/.test(kind(p))) ?? parts.at(-1);
        if (best) out.push(part(best, depth + 1));
      } else for (const p of parts) out.push(part(p, depth + 1));
    } else if (/^message\/rfc822/i.test(type) && depth < 10)
      out.push('--- Přeposlaná zpráva ---', part(latin1(content()), depth + 1));
    else if (file || /^attachment/i.test(disp) || !/^text\//i.test(type)) out.push(`Příloha: ${file || 'bez názvu'}`);
    else {
      const t = decode(content(), param(type, 'charset'));
      out.push(/^text\/html/i.test(type) ? htmlToText(t) : t.replace(/\r\n?/g, '\n').trim());
    }
    return out.join('\n');
  };
  return part(latin1(raw).replace(/^From .*\r?\n/, ''), 0)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
