/** Pravidla pro údaje, které se poznají podle tvaru, kontrolního součtu nebo popisku. */
import type { Finding, PiiType } from './types.ts';
import { deaccent, FIRST_NAMES, NOT_NAME, PLACE_PHRASE, stem, SURNAMES } from './names.ts';

const digits = (s: string) => s.replace(/\D/g, '');
const before = (t: string, i: number, n: number) => t.slice(Math.max(0, i - n), i);

// ---------- kontrolní součty ----------
export function validBirthNumber(raw: string): boolean {
  const d = digits(raw);
  if (d.length !== 9 && d.length !== 10) return false;
  const mm = +d.slice(2, 4),
    dd = +d.slice(4, 6),
    yy = +d.slice(0, 2);
  const month = [0, 20, 50, 70].map((x) => mm - x).find((x) => x >= 1 && x <= 12);
  if (!month || dd < 1 || dd > 31) return false;
  if (d.length === 9) return yy < 54;
  const r = Number(d.slice(0, 9)) % 11;
  return (r === 10 ? 0 : r) === +d[9];
}
const WEIGHTS = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];
const mod11 = (s: string) => [...s.padStart(10, '0')].reduce((a, c, i) => a + +c * WEIGHTS[i], 0) % 11 === 0;
const BANKS = new Set(
  '0100 0300 0600 0710 0800 2010 2060 2070 2100 2200 2220 2250 2260 2275 2600 2700 3030 3050 3060 3500 4000 4300 5500 5800 6000 6100 6200 6210 6300 6363 6700 6800 7910 7950 7960 7970 7990 8030 8040 8060 8090 8150 8190 8198 8199 8200 8220 8250 8255 8265 8270 8280 8293 8299 8500'.split(
    ' ',
  ),
);
export function validIban(raw: string): boolean {
  const s = raw.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  let r = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) r = Number(String(r) + (c >= 'A' ? c.charCodeAt(0) - 55 : c)) % 97;
  return r === 1;
}
export function luhn(raw: string): boolean {
  let sum = 0;
  [...digits(raw)].reverse().forEach((c, i) => {
    let v = +c;
    if (i % 2) {
      v *= 2;
      if (v > 9) v -= 9;
    }
    sum += v;
  });
  return sum % 10 === 0;
}

// ---------- pravidla podle tvaru ----------
type Check = (m: RegExpMatchArray, text: string, at: number) => boolean | 'maybe';
interface Rule {
  type: PiiType;
  re: RegExp;
  ok?: Check;
  group?: number;
  /** Rychlejší hledání se stejným výsledkem jako matchAll, pro výrazy, které by jinak zkoušely každé písmeno. */
  find?: (text: string, re: RegExp) => Iterable<RegExpExecArray>;
}
/** `\\b` v JavaScriptu nezná písmena s diakritikou („narozený“), proto ho nahradí hranicí podle Unicode. */
const czechBoundaries = (re: RegExp) =>
  new RegExp(
    re.source.replace(/\\b/g, '(?:(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_])|(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_]))'),
    re.flags.replace('u', '') + 'u',
  );
/** Čísla, která osobu neidentifikují: spisové značky, částky, čísla smluv a faktur. */
const OFFICIAL =
  /(?:IČO?|IČ|č\.\s?j\.|č\. ?jedn\.|sp\.\s?zn\.|zn\.|smlouv\p{L}* č\.|faktur\p{L}* č\.|DOKLAD č\.|variabilní symbol|VS|KS|SS|parc\.? ?č\.|p\.\s?č\.|LV|usnesení č\.|objednávk\p{L}*(?: č\.)?|Ticket #?|portu?|verze|§)\s*:?\s*$/iu;
const NOT_MONEY = /^\s*(?:Kč|CZK|EUR|€|USD|,-|,–|%|m2|m²|kg|km|ks)/i;

/** E-mail se hledá od zavináče zpátky. Výraz od začátku by na dlouhém textu bez mezer běžel kvadraticky. */
function* emails(text: string, re: RegExp) {
  const at = new RegExp(re.source, 'yiu');
  let last = 0;
  for (const m of text.matchAll(/@|[([](?:at|zavináč)[)\]]/giu)) {
    let i = m.index;
    if (i < last) continue;
    if (i > last && /\s/.test(text[i - 1])) i--;
    const end = i;
    while (i > last && /[\p{L}\p{N}._%+-]/u.test(text[i - 1])) i--;
    if (i === end) continue;
    at.lastIndex = i;
    const hit = at.exec(text);
    if (hit) {
      last = at.lastIndex;
      yield hit;
    }
  }
}

const RULES: Rule[] = (
  [
    // Mezera za tečkou jen u první části domény: v „jan@firma.cz. Děkuji“ už začíná další věta.
    {
      type: 'EMAIL',
      re: /[\p{L}\p{N}._%+-]+\s?(?:@|\(at\)|\[at\]|\(zavináč\)|\[zavináč\])\s?[\p{L}\p{N}-]+(?:\s?(?:\.|\(dot\)|\(tečka\))\s?[\p{L}\p{N}-]+(?:(?:\.| \. |\s?(?:\(dot\)|\(tečka\))\s?)[\p{L}\p{N}-]+)*)?(?<=\p{L}{2})/giu,
      find: emails,
    },
    // Čísla zalomená na konci řádku
    {
      type: 'UCET',
      re: /\b[A-Z]{2}\d{2}(?:[ \n]?[A-Z0-9]{4}){3,7}(?:[ \n]?[A-Z0-9]{1,3})?\b/g,
      ok: (m) => m[0].includes('\n') && validIban(m[0]),
    },
    {
      type: 'KARTA',
      re: /(?<![\d-])\d{4}(?:[ \n]\d{4}){3}(?![\d-])/g,
      ok: (m) => m[0].includes('\n') && luhn(m[0]) && /^[3-6]/.test(m[0]),
    },
    {
      type: 'TELEFON',
      re: /(?<![\d/.,-])(?:(?:\+|00)42[01][ \n]?\d{3}[ \n]?\d{3}[ \n]?\d{3}|[67]\d{2}(?:\n\d{3} | \d{3}\n)\d{3})(?![\d/]|[ ]\d)/g,
      ok: (m, t, i) =>
        m[0].includes('\n') && !OFFICIAL.test(before(t, i, 24)) && !NOT_MONEY.test(t.slice(i + m[0].length)),
    },
    {
      type: 'UCET',
      re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g,
      ok: (m, t, i) => validIban(m[0]) || /IBAN\W*$/i.test(before(t, i, 8)),
    },
    {
      type: 'UCET',
      re: /(?<![\d/-])(?:(\d{1,6}) ?[-–] ?)?(\d{2,10}) ?\/ ?(\d{4})(?![\d/])/g,
      ok: (m, t, i) => {
        if (OFFICIAL.test(before(t, i, 24))) return false;
        if (/(?:účt?u?|účet|ú\.|konto|kont[au])[^\d\n]{0,25}$/i.test(before(t, i, 40))) return true;
        return BANKS.has(m[3]) && m[2].length >= 6 && mod11(m[2]) && (!m[1] || mod11(m[1]));
      },
    },
    {
      type: 'KARTA',
      re: /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g,
      ok: (m, t, i) => luhn(m[0]) && /^[3-6]/.test(m[0]) && !/EAN|EIC|IMEI/i.test(before(t, i, 30)),
    },
    {
      type: 'DIC',
      re: /\b(?:CZ|SK)\s?(\d{9,10})\b/g,
      ok: (m, t, i) =>
        validBirthNumber(m[1]) ||
        (/(?:DIČ|IČ DPH)\s*[:|;]?\s*$/i.test(before(t, i, 12)) && m[0].startsWith('CZ') && !m[1].startsWith('699')),
    }, // 699… je skupina firem
    {
      type: 'RC',
      re: /(?<![\d/-])\d{6}\s?\/\s?\d{3,4}(?![\d/])/g,
      ok: (m, t, i) =>
        validBirthNumber(m[0]) ||
        (/(?:r\.\s?č|rč|rodn)[^\d\n]{0,14}$/i.test(before(t, i, 24))
          ? true
          : /^\d{2}(?:[0257][1-9]|[1368][0-2])/.test(m[0]) && !OFFICIAL.test(before(t, i, 24))
            ? 'maybe'
            : false),
    },
    {
      type: 'RC',
      re: /(?:\br\.\s?č\.|\bRČ|\brodn\p{L}+ čísl\p{L}+|čísl\p{L}+ pojištěnce|\brodne cislo)\s*[:;|]?\s*(\d{6}\s?\/?\s?\d{3,4})(?!\d)/giu,
      group: 1,
    },
    {
      type: 'RC',
      re: /(?<![\d/.,-])\d{10}(?![\d/])/g,
      ok: (m, t, i) =>
        validBirthNumber(m[0]) && !OFFICIAL.test(before(t, i, 24)) && !NOT_MONEY.test(t.slice(i + 10)) && 'maybe',
    },
    { type: 'TELEFON', re: /(?<![\d/.,-])(?:\(?(?:\+|00)\d{2,3}\)?[ -]?)(?:\d[ -]?){6,11}\d(?![\d/])/g },
    {
      type: 'TELEFON',
      re: /(?<![\d/.,-]|CZ|SK)[2-9]\d{2}([ -/]?)\d{3}[ -]?\d{3}(?![\d/]|[ ]\d{3}(?!\d))/g,
      ok: (m, t, i) => {
        const b = before(t, i, 30);
        if (
          OFFICIAL.test(b) ||
          NOT_MONEY.test(t.slice(i + m[0].length)) ||
          /(?:\bOP|občansk\p{L}+ průkaz\p{L}*|\bpasu?|\bŘP)\s*(?:č\.?|čísl\p{L}*)?\s*[:|]?\s*$/iu.test(b)
        )
          return false;
        if (/(?:tel|mob|telef|volej|volat|gsm|kontakt|zavolej|phone|č\.)[^\d\n]{0,18}$/i.test(b))
          return !/(?:OP|pas\p{L}*|průkaz\p{L}*|smlouv\p{L}*)[^\d]{0,6}$/iu.test(b);
        return /^[67]/.test(m[0]) || 'maybe';
      },
    },
    {
      type: 'TELEFON',
      re: /(?:\btel(?:efon)?|\bmob(?:il)?|\blinka|\bklapka)\.?\s*(?:č\.)?\s*[:|]?\s*((?:\d[ /-]?){4,12}\d)(?!\d)/giu,
      group: 1,
    },
    {
      type: 'SIT',
      re: /(?<![\d.])(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?![\d.])/g,
      ok: (_, t, i) => !/verze|version|v\.?\s*$/i.test(before(t, i, 10)),
    },
    { type: 'SIT', re: /\b[0-9A-F]{2}(?:[:-][0-9A-F]{2}){5}\b/gi },
    { type: 'SIT', re: /(?<![\w:])(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{0,4}(?::[0-9a-f]{1,4})*(?![\w:])/gi },
    {
      type: 'SPZ',
      re: /(?:\bRZ|\bSPZ|registrační značk\p{L}+|\bvoz\p{L}*|\bauto\p{L}*)\W{0,3}\s*((?=\w*\d)[A-Z0-9]{2,3}[ -]?[A-Z0-9]{4,5})\b/gu,
      group: 1,
    },
    { type: 'SPZ', re: /\b\d[A-Z][A-Z0-9] ?\d{4}\b/g },
    { type: 'SPZ', re: /\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-Z]{2})[A-HJ-NPR-Z0-9]{17}\b/g },
    {
      type: 'DS',
      re: /(?:datov\p{L}+ schránk\p{L}+|\bID ?DS|\bDS)[^\n:]{0,20}:?\s*(?:ID\s*)?\b((?=[a-z0-9]*[a-z])(?=[a-z0-9]*\d)[a-z0-9]{7})\b/giu,
      group: 1,
    },
    {
      type: 'DOKLAD',
      re: /(?:\bOP\b|občansk\p{L}+ průkaz\p{L}*|\bpas(?:u|sport)?\b|passport|cestovní\p{L}* doklad\p{L}*|\bŘP\b|řidičsk\p{L}+ průkaz\p{L}*|pasov\p{L}+(?= čísl))(?:\s*(?:č(?:ísl\p{L}*)?|no|nr)?\.?)?\s*[:|]?\s*((?=[A-Z0-9 ]*\d{3})[A-Z]{0,3}[ ]?\d[\d ]{4,10}\d)/giu,
      group: 1,
    },
    {
      type: 'ID',
      re: /(?:čísl\p{L}+ (?:zákazník\p{L}*|klient\p{L}*|pacient\p{L}*|člen\p{L}*|odběrn\p{L}+ míst\p{L}*)|(?:zákaznick|klientsk|člensk|osobní|služební)\p{L}* číslo|\bos\. ?č\.|\bsl\. ?č\.|(?:pojistn\p{L}+ smlouv\p{L}+)|\bEAN\b[^\n:]{0,25}|\bEIC\b)(?: je| č\.)?\s*[:|]?\s*((?=[\w-]*\d)[A-Z0-9][\w-]{3,20})/giu,
      group: 1,
    },
    {
      type: 'NAROZENI',
      re: /(?:\bnar(?:oz\p{L}*|od\p{L}*)?\b\.?|\bn\.|datum\s+naroz\p{L}+|datum\s+naroden\p{L}+|\bborn(?: on)?|geboren(?: am)?|date of birth|\*)\s*(?:dne|dňa|v roce|r\.)?\s*[:|]?\s*(\d{1,2}\s?[./]\s?\d{1,2}\s?[./]\s?\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\.? \p{L}{3,9} \d{4}|(?:19|20)\d{2}(?!\d))/giu,
      group: 1,
    },
    { type: 'PROFIL', re: /(?<![\p{L}\p{N}.@])@[A-Za-z][\w.]{2,30}(?<!\.)/gu },
    {
      type: 'PROFIL',
      re: /(?:https?:\/\/)?(?:www\.)?(?:facebook|instagram|linkedin|twitter|x|tiktok|github|t)\.(?:com|me)\/[\w\-./?=%]+[\w/]/gi,
    },
    {
      type: 'PROFIL',
      re: /(?:uživatel\p{L}*|\blogin|\busername|\buser|přezdívk\p{L}+|\bnick)\s*(?:jméno)?\s*[:=]?\s+?([a-z][a-z0-9._-]{3,30})(?![\p{L}@])/gu,
      group: 1,
      ok: (m) => (/[\d._-]/.test(m[1]) ? true : 'maybe'),
    },
    {
      type: 'TAJNE',
      re: /(?:\bheslo|\bpassword|\bpasswd|\bpwd|\bPIN|\bapi[_-]?key|\btoken|\bsecret|přístupový kód)\s*(?:je)?\s*[:=]\s*["']?([^\s"',;]{4,})/giu,
      group: 1,
    },
    { type: 'TAJNE', re: /\b(?:sk|pk|ghp|gho|xox[bp]|AKIA|eyJ)[_A-Za-z0-9-]{16,}\b/g },
  ] as Rule[]
).map((r) => ({ ...r, re: czechBoundaries(r.re) }));

// ---------- osoby podle kontextu ----------
const CAP = `\\p{Lu}\\p{Ll}+(?:[-'’]\\p{Lu}?\\p{Ll}+)*`;
const NAME = `(?:${CAP}|\\p{Lu}['’]${CAP}|\\p{Lu}{2,}(?:-\\p{Lu}{2,})*(?!\\p{L})|\\p{Lu}\\.)`;
const TITLE = `(?:Mgr|Ing|Bc|MUDr|MDDr|MVDr|JUDr|PhDr|RNDr|PaedDr|PharmDr|ThDr|doc|prof|DiS|Dr|prap|nprap|pprap|por|kpt|npor|mjr|plk|Mr|Mrs|Ms)\\.?(?: et (?:Mgr|Ing|Bc)\\.)?`;
const PERSON_CTX: Rule[] = [
  { type: 'OSOBA', re: new RegExp(`(?<!\\p{L})(?:${TITLE}\\s+)+(${NAME}(?:[ \\t]${NAME}){0,2})`, 'gu'), group: 1 },
  {
    type: 'OSOBA',
    re: new RegExp(
      `(?<!\\p{L})(?:[Pp]ane?|[Pp]an[aeiíu]|[Pp]anem|[Ss]lečn\\p{L}+|[Hh]err[n]?|[Ff]rau|[Ss]věd(?:ek|kyně)|[Pp]ředsed\\p{L}+|[Mm]anžel\\p{L}*|[Ss]yn\\p{L}*|[Dd]cer\\p{L}*|[Vv]nu[kč]\\p{L}*|[Mm]atk\\p{L}+|[Oo]t(?:ec|c\\p{L}+)|[Jj]ednatel\\p{L}*|[Ss]taros\\p{L}+|[Mm]ístostaros\\p{L}+|[Zz]apsala?|[Vv]yřizuje|[Vv]ystavila?|[Rr]ozen\\p{L}+|[Vv]lastník\\p{L}*|[Jj]menuji se|[Zz]vonek je)[:,]?\\s+(?:${TITLE}\\s+)*(${NAME}(?:[ \\t]${NAME}){0,2})`,
      'gu',
    ),
    group: 1,
  },
  // Kdo píše v chatu: „[9:15] Míša: …“. Neznámé slovo jen tehdy, když se opakuje, jinak by to mohl být program schůze.
  {
    type: 'OSOBA',
    re: new RegExp(
      `(?<=^[^\\p{L}\\n]{0,24}\\d{1,2}[:.]\\d{2}(?::\\d{2})?[ \\t]*[\\])–-]?[ \\t]*)(${CAP}(?: ${CAP})?)(?=:[ \\t])`,
      'gmu',
    ),
    group: 1,
    ok: (m, t) => FIRST_NAMES.has(stem(m[1].split(' ')[0])) || (t.split(m[1] + ': ').length > 2 && 'maybe'),
  },
  // „Josefu a Marii Vaňkovým“
  // „S Krupičkovou jednal“: příjmení s ženskou koncovkou uvnitř věty. Na začátku věty bývá i „Cenová nabídka“.
  {
    type: 'OSOBA',
    re: /(?<=\p{Ll},? |(?:^|[.!?\n] ?)(?:Se?|Ke?|Od?|U|Pro|Za|Po|Podle|Před|Proti) )\p{Lu}\p{Ll}{2,}ov(?:á|é|ou)(?!\p{L})/gu,
    ok: (m) => (/^(?:Králov|Ledov|Růžov|Hradcov)/.test(m[0]) ? false : 'maybe'),
  },
  {
    type: 'OSOBA',
    re: new RegExp(`(?<!\\p{L})${CAP} a ${CAP} ${CAP}`, 'gu'),
    ok: (m) => {
      const w = m[0].split(/\s+/);
      return FIRST_NAMES.has(stem(w[0])) && FIRST_NAMES.has(stem(w[2]));
    },
  },
];

const isNameWord = (w: string) => !NOT_NAME.has(deaccent(w.toLowerCase()).replace(/\.$/, ''));
const LABEL_PERSON =
  /^(?:jméno(?: a příjmení|,? příjmení)?|příjmení(?: a jméno)?|titul,? jméno|zákazník|klient(?:ka)?|pacient(?:ka)?|zaměstnanec|žák(?:yně)?|student(?:ka)?|dítě|pojištěn\p{L}+|zástupce|kontaktní osoba|řidič(?:ka)?|vlastník|name)$/iu;
const LABEL_ADDRESS =
  /^(?:ulice(?: a č\p{L}*\.?(?: ?p\.)?)?|č\. ?p\.|číslo popisné|obec|město|psč(?: a (?:obec|město))?|(?:trvalé |přechodné )?(?:bydliště|bytem)|(?:trvalá |doručovací |korespondenční |kontaktní )?adresa(?: \p{L}+)?|místo (?:trvalého )?pobytu|trvalý pobyt|address|street|city)$/iu;
export const ANY_LABEL = (s: string) =>
  LABEL_PERSON.test(s) ||
  LABEL_ADDRESS.test(s) ||
  /^(?:rodné číslo|datum narození|narození|telefon|mobil|e-?mail|(?:hrubá |čistá )?mzda|odměna|oslovení|vážen[áýí]|poznámka|číslo [\p{L} ]+)$/iu.test(
    s,
  );
const COMPANY =
  /(?:s\.\s?r\.\s?o\.|spol\. s|a\.\s?s\.|\bSE\b|z\.\s?[súp]\.|v\.\s?o\.\s?s\.|k\.\s?s\.|o\.\s?p\.\s?s\.|Ltd|GmbH|Inc\.|s\.\s?p\.|p\.\s?o\.|\p{L}*[Úú]řad\p{L}*|[Ss]oud(?:em|u)?(?!\p{L})|[Mm]inisterstv\p{L}+|se sídlem|sídlo)/gu;
const PERSONAL_ADDR = /byt(?:em|om)|bydl|pobyt|hlášen|narozen|nar\./iu;

/** Je adresa sídlem firmy nebo úřadu? (Naposledy zmíněná byla firma, ne člověk.) */
export function isCompanySeat(text: string, at: number, peopleFrom: (from: number) => Finding[]): boolean {
  const from = Math.max(0, at - 130);
  const ctx = text.slice(from, at);
  let last = -1;
  for (const m of ctx.matchAll(COMPANY)) last = m.index! + m[0].length;
  if (last < 0 || ctx.slice(last).split('\n').length > 2) return false;
  if (PERSONAL_ADDR.test(ctx.slice(last))) return false;
  return !peopleFrom(from + last).some((p) => p.start >= from + last && p.end <= at);
}

const CONNECT =
  /^(?:nad|pod|u|v|ve|na|ke|k|za|při|okres|okr\.|část|čp\.|č\.p\.|č\.|p\.|ul\.|ulice|nám\.|náměstí|tř\.|třída|trida|sídliště|in|–|-|města|míru)$/iu;
const NUM = /^\d{1,4}(?:[a-z]|\/\d{1,4}[a-z]?)?$/i;
/** Od pozice čte adresu slovo po slově, dokud slova adresou být mohou. Vrací konec, nebo -1. */
function readAddress(text: string, from: number): number {
  const re = /[^\s,]+|,/gu;
  re.lastIndex = from;
  let end = -1,
    prevComma = false,
    pos = from,
    words = 0,
    hasNum = false,
    hasCap = false;
  for (let m; (m = re.exec(text)) && words < 14; words++) {
    if (/\n/.test(text.slice(pos, m.index))) {
      // zalomení: pokračuje jen PSČ
      if (!/^\d{3}\s?\d{2}\s+\p{Lu}/u.test(text.slice(m.index)) || end < 0) break;
    }
    const raw = m[0];
    if (raw === ',') {
      prevComma = true;
      pos = re.lastIndex;
      continue;
    }
    const w = raw.replace(/[.;:)]+$/, '');
    const stop = /[;:)]$/.test(raw) || (/\.$/.test(raw) && !CONNECT.test(raw) && !/^\p{Lu}?\p{Ll}{0,3}\.$/u.test(raw));
    const cap =
      /^\p{Lu}[\p{L}.\-–]*$/u.test(w) || /^\p{L}+[-–]\p{Lu}\p{L}+$/u.test(w) || (hasNum && /^[IVX]+$/.test(w));
    if (/^PSČ:?$/i.test(raw)) {
      prevComma = false;
      pos = re.lastIndex;
      continue;
    }
    const psc =
      (/^\d{3}$/.test(w) && /^\d{3}\s\d{2}(?!\d)/.test(text.slice(m.index))) ||
      (/^\d{2}$/.test(w) && /\d{3}\s$/.test(before(text, m.index, 4))) ||
      /^\d{5}$/.test(w);
    if (
      prevComma &&
      cap &&
      (/^(?:IČ|DIČ|RČ|SPZ|RZ|OP|Tel(?:$|efon)|Mobil|Email|Nar|Č)/u.test(w) ||
        (FIRST_NAMES.has(stem(w)) && /^\s+\p{Lu}\p{Ll}+/u.test(text.slice(re.lastIndex))))
    )
      break;
    if (!cap && !psc && !NUM.test(w) && !CONNECT.test(raw)) {
      // malé písmeno uvnitř názvu ulice: „Na výsluní 5“, „Hlavní třída 45“
      if (
        prevComma ||
        !hasCap ||
        hasNum ||
        !/^\p{Ll}{3,}$/u.test(w) ||
        !/^ \d{1,4}/.test(text.slice(m.index + raw.length))
      )
        break;
    }
    if (prevComma && CONNECT.test(raw) && !/^(?:č|ul|nám|tř|okr|sídl)/i.test(raw)) break;
    if (cap) hasCap = true;
    if (NUM.test(w) || psc) hasNum = true;
    if (cap || psc || NUM.test(w)) end = m.index + w.length;
    prevComma = false;
    pos = re.lastIndex;
    if (stop) break;
  }
  return hasCap || hasNum ? end : -1;
}

const ADDR_TRIGGER =
  /(?:(?:trvale |naposledy )?byt(?:em|om)|byt na|dům na|bydliště|bydlištěm|bydl(?:í|ím|im|el|ela)(?: na adrese| v obci| v| na)?|na adrese|v obci|žije v(?: obci)?|místem pobytu|pobytem|trvale hlášen[aý]?|adresa|adresu|wohnhaft in|residing at|lives at)\s*:?\s+/giu;
const ADDR_FULL =
  /(?:(?:\p{Lu}|(?:ul|nám|tř)\. ?\p{Lu})[\p{L}.]{0,40}(?: [\p{L}.]+){0,3} \d{1,4}[a-z]?(?:\/\d{1,4}[a-z]?)?\s*,?\s*)?(?<!\d)\d{3} ?\d{2} \p{Lu}\p{Ll}+(?: (?:nad|pod|u|na|v) \p{Lu}\p{Ll}+| \p{Lu}\p{Ll}+){0,2}(?: \d{1,2}(?!\d))?/gu;

export function runRules(text: string): Finding[] {
  const out: Finding[] = [];
  const add = (type: PiiType, start: number, end: number, sure = true) => {
    if (end > start) out.push({ type, start, end, sure, by: 'pravidlo' });
  };
  for (const r of [...RULES, ...PERSON_CTX])
    for (const m of r.find ? r.find(text, r.re) : text.matchAll(r.re)) {
      const v = r.group ? m[r.group] : m[0];
      if (!v) continue;
      const at = r.group ? m.index! + m[0].lastIndexOf(v) : m.index!;
      const ok = r.ok ? r.ok(m, text, at) : true;
      if (!ok) continue;
      if (r.type === 'OSOBA') {
        for (const [s, e] of nameParts(text, at, at + v.length)) add('OSOBA', s, e, ok === true);
        continue;
      }
      add(r.type, at, at + v.trimEnd().length, ok === true);
    }
  labelled(text, add);
  lists(text, add);
  dictionary(text, add);
  for (const m of text.matchAll(ADDR_TRIGGER)) {
    const s = m.index! + m[0].length;
    const e = readAddress(text, s);
    if (e > s) add('ADRESA', s, e);
  }
  for (const m of text.matchAll(ADDR_FULL)) add('ADRESA', m.index!, m.index! + m[0].length);
  return out;
}

const MONTH =
  '(?:ledna|února|března|dubna|května|června|července|srpna|září|října|listopadu|prosince|januára|februára|marca|apríla|mája|júna|júla|augusta|septembra|októbra|novembra|decembra)';
const EXTRAS: Rule[] = (
  [
    { type: 'ICO', re: /\bIČ(?:O|\b)\s*:?\s*(\d{2,3} ?\d{3} ?\d{3})(?!\d)/gu, group: 1 },
    { type: 'ICO', re: /\b(?:CZ|SK) ?\d{8,10}\b/g },
    {
      type: 'CASTKA',
      re: /(?<![\d.,/])(?:\d{1,3}(?:[ .\u00a0\u202f]\d{3}){1,6}|\d+)(?:[,.]\d{1,2})?(?:,[-–]+)?(?:\s?(?:tis\.|mil\.|mld\.|tisíc|milion\p{L}*|miliard\p{L}*))?\s?(?:Kč|CZK|EUR|eur\p{L}*|€|USD|\$|korun\p{L}*)(?!\p{L})/gu,
    },
    { type: 'CASTKA', re: /(?<![\d.,/])\d{1,3}(?:[ .\u00a0\u202f]?\d{3}){0,6},[-–]+/g },
    { type: 'CASTKA', re: /(?:Kč|CZK|EUR|€|USD|\$)\s?\d{1,3}(?:[ .,\u00a0]?\d{3})*(?:[,.]\d{1,2})?(?!\d)/g },
    { type: 'CASTKA', re: /\(\s*slovy:?\s+([^)\n]{3,120})\)/giu, group: 1 },
    {
      type: 'DATUM',
      re: new RegExp(
        `(?<![\\d.])\\d{1,2}\\.\\s?(?:\\d{1,2}\\.\\s?(?:\\d{4}|\\d{2}(?!\\d))|${MONTH}(?:\\s\\d{4})?)(?!\\d)`,
        'giu',
      ),
    },
    { type: 'DATUM', re: /(?<!\d)(?:19|20)\d{2}-\d{2}-\d{2}(?!\d)/g },
  ] as Rule[]
).map((r) => ({ ...r, re: czechBoundaries(r.re) }));
/** Částky, data a IČO: hledají se vždy, ale skrývají se jen na přání. */
export function runExtras(text: string): Finding[] {
  return EXTRAS.flatMap((r) =>
    [...text.matchAll(r.re)].map((m): Finding => {
      const v = r.group ? m[r.group] : m[0];
      const start = m.index! + (r.group ? m[0].lastIndexOf(v) : 0);
      return { type: r.type, start, end: start + v.trimEnd().length, sure: true, by: 'pravidlo' };
    }),
  );
}

/** Z úseku odřízne slova, která jménem nejsou („Paní“, „Smlouva“). */
export function nameParts(text: string, start: number, end: number): [number, number][] {
  const parts: [number, number][] = [];
  let cur: [number, number] | null = null;
  for (const m of text.slice(start, end).matchAll(/[^\s,;:()"„“<>|]+/gu)) {
    const s = start + m.index!,
      e = s + m[0].replace(/[.!?]+$/, (x) => (/^\p{Lu}\.$/u.test(m[0]) ? x : '')).length;
    if (!isNameWord(m[0]) || !/\p{L}/u.test(m[0])) {
      cur = null;
      continue;
    }
    if (cur && /^[ \t]$/.test(text.slice(cur[1], s))) cur[1] = e;
    else parts.push((cur = [s, e]));
  }
  return parts.filter(([s, e]) => /\p{L}{2}/u.test(text.slice(s, e)));
}

type Add = (type: PiiType, s: number, e: number, sure?: boolean) => void;
/** Formuláře a tabulky: „Popisek: hodnota“, „Popisek | hodnota“ nebo hodnota na dalším řádku. */
function labelled(text: string, add: Add) {
  let pos = 0;
  const lines = text.split('\n').map((l) => {
    const s = pos;
    pos += l.length + 1;
    return { s, l };
  });
  const value = (label: string, s: number, v: string) => {
    const lead = v.length - v.trimStart().length;
    const t = v.trim();
    if (!t || ANY_LABEL(t.replace(/:$/, ''))) return;
    if (LABEL_PERSON.test(label)) {
      if (/^\p{Lu}/u.test(t) && t.split(/\s+/).length <= 6 && !COMPANY.test(t))
        for (const [a, b] of nameParts(text, s + lead, s + lead + t.length))
          if (/^\p{Lu}/u.test(text.slice(a, b))) add('OSOBA', a, b);
      COMPANY.lastIndex = 0;
    } else if (LABEL_ADDRESS.test(label) && t.length < 90) {
      const e = readAddress(text, s + lead);
      if (e > 0) add('ADRESA', s + lead, e);
    }
  };
  lines.forEach(({ s, l }, i) => {
    // Odsazení se odřízne předem: výraz by jinak u řádku plného mezer zkoušel všechny jejich kombinace.
    const m = /^([^:|\t]{2,40}?)\s*[:|\t]\s*(.*)$/u.exec(l.trimStart());
    if (m && m[2].trim()) value(m[1].trim(), s + l.length - m[2].length, m[2]);
    else {
      const label = l.trim().replace(/:$/, '');
      const next = lines[i + 1];
      if (next && ANY_LABEL(label)) {
        value(label, next.s, next.l);
        if (/adresa/i.test(label) && lines[i + 2] && /^\s*\d{3} ?\d{2} \p{Lu}/u.test(lines[i + 2].l))
          add('ADRESA', lines[i + 2].s, lines[i + 2].s + lines[i + 2].l.trimEnd().length);
      }
    }
  });
  tables(lines, add);
}

export const COLUMN: [RegExp, PiiType][] = [
  [
    /^(?:jméno|příjmení|jméno a příjmení|příjmení a jméno|zaměstnanec|žák|student|klient|pacient|name|first name|last name)$/iu,
    'OSOBA',
  ],
  [/^(?:datum )?naroz\p{L}*$/iu, 'NAROZENI'],
  [/^(?:adresa|bydliště|ulice|obec|město|psč|address)$/iu, 'ADRESA'],
  [/^(?:tel\p{L}*\.?|mobil|phone)$/iu, 'TELEFON'],
  [/^(?:rč|r\. ?č\.|rodné číslo)$/iu, 'RC'],
  [/^(?:účet|číslo účtu|iban)$/iu, 'UCET'],
  [/^(?:osobní číslo|os\. ?č\.|číslo zákazníka|číslo klienta)$/iu, 'ID'],
];
/** Tabulky s hlavičkou (CSV, TSV, „|“): typ sloupce platí pro celý sloupec. */
function tables(lines: { s: number; l: string }[], add: Add) {
  for (let i = 0; i < lines.length - 1; i++)
    for (const d of ['|', '\t', ';', ',']) {
      const head = lines[i].l.split(d);
      if (head.length < 2) continue;
      const cols = head.map((h) => COLUMN.find(([re]) => re.test(h.trim().replace(/^"|"$/g, '')))?.[1]);
      if (cols.filter(Boolean).length < 1 || head.some((h) => h.trim().length > 40)) continue;
      let j = i + 1;
      for (; j < lines.length; j++) {
        const cells = lines[j].l.split(d);
        if (cells.length !== head.length) break;
        let p = lines[j].s;
        cells.forEach((c, k) => {
          const v = c.trim().replace(/^"|"$/g, '');
          if (cols[k] && /[\p{L}\d]/u.test(v)) {
            const a = p + c.indexOf(v);
            add(cols[k]!, a, a + v.length);
          }
          p += c.length + 1;
        });
      }
      if (j > i + 1) {
        i = j - 1;
        break;
      }
    }
}

/** Výčty příjmení: „Přítomni: Vrba, Svoboda, Veselá“. */
function lists(text: string, add: Add) {
  const item = `(?:${TITLE}\\s+)*${CAP}(?: ${CAP})?(?: (?:st|ml)\\.)?`;
  const re = new RegExp(
    `(?:(Přítomn\\p{L}+|Omluven\\p{L}+|Nepřítomn\\p{L}+|Účastní\\p{L}+|Členov\\p{L}+|Účast|Pro|Proti|Dět\\p{L}+|Sourozenc\\p{L}+|Dědic\\p{L}*)\\s*:\\s*)?(${item}(?:\\s*,\\s*${item}|\\s+a\\s+${item}){1,})`,
    'gu',
  );
  for (const m of text.matchAll(re)) {
    const s0 = m.index! + m[0].length - m[2].length;
    const items = [...m[2].matchAll(new RegExp(item, 'gu'))];
    const known = items.filter((x) =>
      x[0].split(' ').some((w) => SURNAMES.has(stem(w)) || FIRST_NAMES.has(stem(w))),
    ).length;
    if (!m[1] && (known < 2 || items.length < 3)) continue;
    for (const x of items)
      for (const [s, e] of nameParts(text, s0 + x.index!, s0 + x.index! + x[0].replace(/ (?:st|ml)\.$/, '').length))
        add('OSOBA', s, e, !!m[1]);
  }
}

/** Slovník: známé křestní jméno + slovo s velkým písmenem; známé příjmení uprostřed věty. */
function dictionary(text: string, add: Add) {
  const places = [...text.matchAll(PLACE_PHRASE)].map((m) => [m.index!, m.index! + m[0].length]);
  const words = [...text.matchAll(/(?<![\p{L}\p{N}@._/-])\p{Lu}[\p{L}'’-]+/gu)]
    .map((m) => ({ w: m[0], s: m.index!, e: m.index! + m[0].length }))
    .filter((x) => !places.some(([a, b]) => x.s >= a && x.s < b));
  words.forEach((x, i) => {
    if (!isNameWord(x.w) || x.w.length < 3) return;
    const n = words[i + 1];
    const adj = n && /^ (?:\p{Lu}\. )?$/u.test(text.slice(x.e, n.s)) && isNameWord(n.w) ? n : null;
    const first = FIRST_NAMES.has(stem(x.w)),
      sur = SURNAMES.has(stem(x.w));
    if (adj && first)
      return add('OSOBA', x.s, adj.e, SURNAMES.has(stem(adj.w)) || /(?:ov(?:á|é|ou)|ý|á|ský|cký)$/.test(adj.w));
    if (adj && sur && FIRST_NAMES.has(stem(adj.w))) return add('OSOBA', x.s, adj.e, true);
    if (!sur || adj || x.w === x.w.toUpperCase()) return;
    if (/(?:\p{Ll}{2,}|,)\s$/u.test(before(text, x.s, 4)) && !/^\s*(?:ulic|náměst|\d)/u.test(text.slice(x.e, x.e + 8)))
      add('OSOBA', x.s, x.e, false);
  });
}
