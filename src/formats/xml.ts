/** Čtení a zápis XML v balíčcích Office a OpenDocument. */
import type JSZip from 'jszip';

export const parse = (xml: string, path: string) => {
  const d = new DOMParser().parseFromString(xml, 'application/xml');
  if (d.getElementsByTagName('parsererror').length)
    throw new Error(`Část dokumentu ${path} je poškozená. Otevřete soubor a uložte ho znovu.`);
  return d;
};
export const serialize = (d: Document) => {
  const x = new XMLSerializer().serializeToString(d);
  return x.startsWith('<?xml') ? x : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + x;
};
export const all = (d: Document | Element, name: string) => [...d.getElementsByTagNameNS('*', name)];
export const drop = (l: Element[]) => {
  for (const e of l) e.parentNode?.removeChild(e);
  return l.length;
};

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const unesc = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n as string]!);

/** Odstraní část balíčku i s odkazy na ni, aby Office soubor nehlásil jako poškozený. */
export async function dropParts(zip: JSZip, bad: RegExp) {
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
