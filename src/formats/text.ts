/** Formáty, ze kterých se bere jen text: RTF, HTML a e-mail. Z textu jde udělat jednoduchý Word. */
import JSZip from 'jszip';
import { esc } from './xml.ts';

/** Bajt na znak beze změny. Kódování „latin1“ v TextDecoder je ve skutečnosti windows-1252. */
const latin1 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};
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
