/** OpenDocument a PowerPoint: čtení a zápis náhrad přímo do XML, vzhled dokumentu se nemění. */
import JSZip from 'jszip';
import type { Edit } from '../docs.ts';
import { all, drop, dropParts, parse, serialize, unesc } from './xml.ts';
import { decoded, hider, type Values } from './scrub.ts';
import { PLAIN_NAME, renameIn, renames } from './workbook.ts';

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

const NUMERIC = /^(?:float|currency|percentage|time|date)$/;
/** Buňka, i ta schovaná pod sloučenou. */
const isCell = (e: Element) => e.localName === 'table-cell' || e.localName === 'covered-table-cell';
/** Úseky s textem, do kterých náhrada zasahuje. Jsou seřazené, první se najde půlením. */
function segsIn(segs: Seg[], e: Edit): Seg[] {
  let lo = 0,
    hi = segs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid].end > e.start) hi = mid;
    else lo = mid + 1;
  }
  const out: Seg[] = [];
  for (; lo < segs.length && segs[lo].start < e.end; lo++) if (segs[lo].node) out.push(segs[lo]);
  return out;
}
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
    const hit = segsIn(x.segs, e);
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
        if (isCell(c)) {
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
    if (dropNumbers)
      for (const c of every.filter(isCell)) {
        c.removeAttribute('table:formula');
        if (!NUMERIC.test(c.getAttribute('office:value-type') ?? '')) continue;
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
