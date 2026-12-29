/** Nastavení společné pro stránku, server i příkazovou řádku. Ukládá se jako čitelný JSON. */
import { TYPES, OFF, type PiiType } from './detect/types.ts';

export type Style = 'znacka' | 'popisek' | 'pruh';
export interface Pattern {
  nazev: string;
  vzor: string;
}
export interface Settings {
  /** Výrazy, které se skryjí vždy, a výrazy, které mají zůstat čitelné. */
  skryt: string[];
  nechat: string[];
  vzory: Pattern[];
  druhy: Partial<Record<PiiType, boolean>>;
  nahrazeni: Style;
  obrazky: 'odstranit' | 'nechat';
  cislaVTabulkach: 'nechat' | 'odstranit';
  nazvySouboru: 'obecne' | 'puvodni';
  /** Text pro lidi ve firmě: kdo nástroj spravuje a jaká platí pravidla. */
  organizace: string;
  pokyny: string;
  /** Zamčené nastavení se na stránce nedá měnit a volání API ho nesmí oslabit. */
  zamceno: boolean;
}
export const DEFAULTS: Settings = {
  skryt: [],
  nechat: [],
  vzory: [],
  druhy: {},
  nahrazeni: 'znacka',
  obrazky: 'odstranit',
  cislaVTabulkach: 'nechat',
  nazvySouboru: 'obecne',
  organizace: '',
  pokyny: '',
  zamceno: false,
};
export const typeIsOn = (s: Pick<Settings, 'druhy'>, t: PiiType) => s.druhy[t] ?? !OFF.includes(t);

const strings = (v: unknown, max = 10000) =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.length <= 500);
const one = (...a: string[]) =>
  [(v: unknown) => a.includes(v as string), a.map((x) => `„${x}“`).join(' nebo ')] as const;
const text = [(v: unknown) => typeof v === 'string' && v.length <= 5000, 'text'] as const;
const RULES: Record<keyof Settings, readonly [(v: any) => boolean, string]> = {
  skryt: [strings, 'seznam výrazů'],
  nechat: [strings, 'seznam výrazů'],
  vzory: [
    (v) =>
      Array.isArray(v) &&
      v.length <= 200 &&
      v.every((p) => p && typeof p.nazev === 'string' && typeof p.vzor === 'string' && Object.keys(p).length === 2),
    'seznam dvojic nazev a vzor',
  ],
  druhy: [
    (v) =>
      !!v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.entries(v).every(([k, x]) => (TYPES as readonly string[]).includes(k) && typeof x === 'boolean'),
    'objekt s druhy ' + TYPES.join(', ') + ' a hodnotami true nebo false',
  ],
  nahrazeni: one('znacka', 'popisek', 'pruh'),
  obrazky: one('odstranit', 'nechat'),
  cislaVTabulkach: one('nechat', 'odstranit'),
  nazvySouboru: one('obecne', 'puvodni'),
  organizace: text,
  pokyny: text,
  zamceno: [(v) => typeof v === 'boolean', 'true nebo false'],
};
/** Překlep v nastavení nesmí tiše skrýt míň, než člověk čeká. Neznámé pole proto nastavení odmítne. */
export function parseSettings(json: string): Settings {
  let o: any;
  try {
    o = JSON.parse(json.replace(/^\ufeff/, ''));
  } catch {
    throw new Error('Nastavení není platný JSON.');
  }
  if (o?.format !== 'anonyz-nastaveni' || o.verze !== 1) throw new Error('Tohle není soubor s nastavením Anonyzu.');
  const out: any = structuredClone(DEFAULTS);
  for (const [k, v] of Object.entries(o)) {
    if (k === 'format' || k === 'verze') continue;
    if (!Object.hasOwn(RULES, k)) throw new Error(`Nastavení obsahuje neznámé pole „${k}“.`);
    const [ok, want] = RULES[k as keyof Settings];
    if (!ok(v)) throw new Error(`Pole „${k}“ v nastavení musí být ${want}.`);
    out[k] = v;
  }
  out.vzory.forEach((p: Pattern) => compile(p.vzor));
  return out;
}
/** Uloží jen to, co se liší od výchozího stavu. */
export const settingsFile = (s: Settings) =>
  JSON.stringify(
    {
      format: 'anonyz-nastaveni',
      verze: 1,
      ...Object.fromEntries(
        Object.entries(s).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULTS[k as keyof Settings])),
      ),
    },
    null,
    2,
  );

/** „ZAM-#####“: # je číslice, ? písmeno, * libovolný počet písmen a číslic. Zkušení mohou napsat regulární výraz mezi lomítka. */
export function compile(raw: string): RegExp {
  const v = raw.trim();
  // Víc hvězdiček za sebou znamená totéž co jedna, jen by se hledalo o řády déle.
  const stars = v.replace(/\*+/g, '*');
  const re = /^\/(.+)\/(i?)$/.exec(v);
  let out: RegExp;
  try {
    out = re
      ? new RegExp(re[1], 'gu' + re[2])
      : new RegExp(
          `(?<![\\p{L}\\p{N}])${[...stars].map((c) => (c === '#' ? '\\d' : c === '?' ? '\\p{L}' : c === '*' ? '[\\p{L}\\p{N}]*' : /\s/.test(c) ? '\\s' : c.replace(/[.*+?^${}()|[\]\\/]/, '\\$&'))).join('')}(?![\\p{L}\\p{N}])`,
          'giu',
        );
  } catch {
    throw new Error(`Vzor „${v}“ není platný.`);
  }
  if (v.length < 2 || !/[^*\s]/.test(v) || ''.match(out)?.[0] === '')
    throw new Error(`Vzor „${v}“ by odpovídal čemukoli. Zpřesněte ho.`);
  return out;
}
