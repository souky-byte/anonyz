import { computed, signal } from '@preact/signals';
import type { PdfRegion } from '@doccloak/core/pdf';
import {
  applyDictionary,
  cleanTerm,
  force,
  hideTerm,
  knownNames,
  LABELS,
  oldKey,
  policy,
  propagate,
  TYPES,
  type Finding,
  type PiiType,
} from './detect/index.ts';
import { sha256 } from './crypt.ts';
import { explain, openFile, withRegions, writeFile, type Edit, type Opened, type Written } from './docs.ts';
import { find } from './model.ts';
import { cleanName, type ReportDoc } from './report.ts';
import { compile, DEFAULTS, parseSettings, settingsFile, typeIsOn, type Settings, type Style } from './settings.ts';
import { isToken, Vault, type KeyFile } from './vault.ts';

export { LABELS, TYPES };
/** Uložená rozdělaná práce na jednom dokumentu. */
export interface Saved {
  name: string;
  text: string;
  findings: Finding[];
  regions: PdfRegion[];
  removed: number[];
  checked: boolean;
}
export interface Doc {
  id: number;
  name: string;
  state: 'čeká' | 'čte' | 'hotovo' | 'chyba' | 'heslo';
  step: string;
  part?: number;
  error?: string;
  file: File;
  opened?: Opened;
  findings: Finding[];
  regions: PdfRegion[];
  removed: number[];
  checked: boolean;
  saved?: Saved;
}
export type Group = { key: string; type: PiiType; value: string; count: number; sure: boolean };

// ---------- nastavení ----------
const embedded = document.getElementById('nastaveni')?.textContent?.trim();
/** Kopie od správce má v prohlížeči vlastní místo. Jinak by ji přebilo nastavení uložené z jiné kopie na stejném počítači. */
const STORE =
  'anonyz-nastaveni' +
  (embedded ? '-' + [...embedded].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36) : '');
export const settingsError = signal('');
export const settings = signal<Settings>(DEFAULTS);
export const remembered = signal(false);
/** Nastavení vložené správcem platí, dokud si ho člověk nezmění. Zamčené nejde změnit vůbec. */
export const fromAdmin = !!embedded;
try {
  if (embedded) settings.value = parseSettings(embedded);
  let own: string | null = null;
  try {
    own = localStorage.getItem(STORE);
  } catch {
    /* prohlížeč úložiště nepovolil */
  }
  if (own && !settings.value.zamceno) {
    settings.value = parseSettings(own);
    remembered.value = true;
  }
} catch (e) {
  settingsError.value = (e as Error).message;
}

export const docs = signal<Doc[]>([]);
export const currentId = signal<number | null>(null);
export const current = computed(() => docs.value.find((d) => d.id === currentId.value));
/** Rozhodnutí člověka platí pro údaj ve všech dokumentech: klíč údaje → skrýt? */
export const decisions = signal<Record<string, boolean>>({});
/** Nejisté údaje, o kterých už člověk rozhodl. */
export const seen = signal<Record<string, boolean>>({});
export const typeOn = signal<Partial<Record<PiiType, boolean>>>({});
export const style = signal<Style>('znacka');
export const asText = signal(false);
export const dropImages = signal(true);
export const dropNumbers = signal(false);
export let vault = new Vault();
let lastKey: KeyFile | undefined;
export const continued = signal(0);
let nextId = 1,
  generation = 0;
const defaults = () => {
  style.value = settings.value.nahrazeni;
  dropImages.value = settings.value.obrazky === 'odstranit';
  dropNumbers.value = settings.value.cislaVTabulkach === 'odstranit';
  typeOn.value = {};
};
defaults();

export function changeSettings(next: Settings, remember: boolean) {
  settings.value = next;
  remembered.value = remember;
  settingsError.value = '';
  defaults();
  try {
    if (remember) localStorage.setItem(STORE, settingsFile(next));
    else localStorage.removeItem(STORE);
  } catch {
    remembered.value = false;
  }
  docs.value = docs.value.map((d) => {
    if (!d.opened) return d;
    const findings = dictionary(d.opened.text, d.findings);
    return { ...d, findings, checked: false };
  });
}
const dictionary = (text: string, list: Finding[]) =>
  applyDictionary(
    text,
    list,
    settings.value.skryt,
    settings.value.vzory.map((p) => compile(p.vzor)),
  );

const patch = (id: number, p: Partial<Doc>) => {
  docs.value = docs.value.map((d) => (d.id === id ? { ...d, ...p } : d));
};
export const textOf = (d: Doc, f: Finding) => d.opened!.text.slice(f.start, f.end);
export const keyOf = (d: Doc, f: Finding) => vault.identity.keyOf(f.type, textOf(d, f));
export const isTypeOn = (t: PiiType) => typeOn.value[t] ?? typeIsOn(settings.value, t);
let last: { in: unknown[]; out: (key: string, type: PiiType) => boolean } | undefined;
/** Co platí bez zásahu člověka: slovník, vlastní vzory a druhy údajů. Počítá se znovu, jen když se změní nálezy. */
const rules = computed(() => {
  const open = docs.value.filter((d) => d.opened);
  const input = [vault, typeOn.value, settings.value, ...open.map((d) => d.findings)];
  if (!last || last.in.length !== input.length || last.in.some((x, i) => x !== input[i]))
    last = {
      in: input,
      out: policy(
        open.map((d) => ({ text: d.opened!.text, findings: d.findings })),
        (t, v) => vault.identity.keyOf(t, v),
        isTypeOn,
        settings.value.nechat,
      ),
    };
  return last.out;
});
export const isHidden = (key: string, type: PiiType) => decisions.value[key] ?? rules.value(key, type);
/** Částky, data a IČO se v dokumentu vyznačí, jen když se skrývají. */
export const isShown = (key: string, f: Finding) =>
  !['ICO', 'CASTKA', 'DATUM'].includes(f.type) || isTypeOn(f.type) || key in decisions.value || isHidden(key, f.type);

export function reset() {
  generation++;
  docs.value = [];
  currentId.value = null;
  decisions.value = {};
  seen.value = {};
  past.value = [];
  resumed = {};
  vault = new Vault(lastKey);
  defaults();
}
/** Stejní lidé pak dostanou stejné značky jako minule. */
export function continueKey(key: KeyFile) {
  lastKey = key;
  continued.value = Object.keys(key.znacky).length;
  vault = new Vault(key);
  docs.value = [...docs.value];
}

// ---------- krok zpět ----------
interface Snapshot {
  decisions: Record<string, boolean>;
  seen: Record<string, boolean>;
  typeOn: Partial<Record<PiiType, boolean>>;
  docs: Map<number, Pick<Doc, 'findings' | 'regions' | 'removed'>>;
}
export const past = signal<Snapshot[]>([]);
const remember = () => {
  past.value = [
    ...past.value.slice(-99),
    {
      decisions: decisions.value,
      seen: seen.value,
      typeOn: typeOn.value,
      docs: new Map(
        docs.value
          .filter((d) => d.opened)
          .map((d) => [d.id, { findings: d.findings, regions: d.regions, removed: d.removed }]),
      ),
    },
  ];
};
export function undo() {
  const s = past.value.at(-1);
  if (!s) return;
  past.value = past.value.slice(0, -1);
  decisions.value = s.decisions;
  seen.value = s.seen;
  typeOn.value = s.typeOn;
  docs.value = docs.value.map((d) => (s.docs.has(d.id) ? { ...d, ...s.docs.get(d.id), checked: false } : d));
  crossCheck();
}

const queue: { id: number; password?: string }[] = [];
let running = false;
const blank = (file: File, saved?: Saved): Doc => ({
  id: nextId++,
  name: saved?.name ?? file.name,
  state: 'čeká',
  step: 'Čeká',
  file,
  findings: [],
  regions: saved?.regions ?? [],
  removed: saved?.removed ?? [],
  checked: false,
  saved,
});
export function addFiles(files: Iterable<File>) {
  add([...files].map((f) => blank(f)));
}
function add(fresh: Doc[]) {
  docs.value = [...docs.value, ...fresh];
  currentId.value ??= fresh[0]?.id ?? null;
  queue.push(...fresh.map((d) => ({ id: d.id })));
  void run();
}
export function retry(id: number, password: string) {
  queue.push({ id, password });
  void run();
}
export function removeDoc(id: number) {
  docs.value = docs.value.filter((d) => d.id !== id);
  if (currentId.value === id) currentId.value = docs.value[0]?.id ?? null;
}

async function run() {
  if (running) return;
  running = true;
  for (let job; (job = queue.shift());) {
    const g = generation;
    const { id, password } = job;
    const d = docs.value.find((x) => x.id === id);
    if (!d) continue;
    const say = (step: string, part?: number) => {
      if (g === generation) patch(id, { state: 'čte', step, part });
    };
    try {
      say('Otevírám');
      const opened = await openFile(d.file, say, password);
      if (!opened.text.trim()) {
        patch(id, { state: 'hotovo', opened, findings: [] });
        continue;
      }
      // Rozdělaná práce má nálezy s sebou. Když se text přečte jinak nebo hledala jiná verze, hledá se znovu.
      const saved = d.saved?.text === opened.text ? d.saved : undefined;
      let findings = saved?.findings ?? [];
      if (!saved || resumed.app) {
        say('Hledám osobní údaje', 0);
        const progress = (p: number) => {
          // Po „Začít znovu“ nebo odebrání dokumentu nemá další dokument na co čekat.
          if (g !== generation || !docs.value.some((x) => x.id === id)) throw new Error('zrušeno');
          say('Hledám osobní údaje', p);
        };
        findings = await find(opened.text, progress, opened.hints);
        if (saved)
          findings = force(
            findings,
            saved.findings.filter((f) => f.forced),
          );
      }
      if (g !== generation) continue;
      findings = dictionary(opened.text, findings);
      if (saved && !resumed.app && !resumed.rules) {
        patch(id, { state: 'hotovo', opened, findings, checked: saved.checked, saved: undefined });
        continue;
      }
      if (d.saved) {
        carryOver(opened.text, findings);
        opened.notes = [...opened.notes, CHANGED];
      }
      patch(id, { state: 'hotovo', opened, findings, checked: false, saved: undefined });
      crossCheck();
    } catch (e) {
      if (g !== generation) continue;
      const m = explain(e);
      m === 'heslo'
        ? patch(id, { state: 'heslo', error: password ? 'Heslo nesouhlasí. Zkuste ho zadat znovu.' : undefined })
        : patch(id, { state: 'chyba', error: m });
    }
  }
  running = false;
}

/** Počet nestačí: dvě části jména se můžou spojit a jiné jméno přibýt. */
const same = (a: Finding[], b: Finding[]) =>
  a.length === b.length &&
  a.every((x, i) => {
    const y = b[i];
    return x.start === y.start && x.end === y.end && x.type === y.type && x.sure === y.sure;
  });
/** Jméno nalezené v jednom dokumentu se dohledá i v ostatních. */
function crossCheck() {
  const ready = docs.value.filter((d) => d.opened);
  if (ready.length < 2) return;
  const all = new Map<string, boolean>();
  for (const d of ready) for (const [k, v] of knownNames(d.opened!.text, d.findings)) all.set(k, v);
  docs.value = docs.value.map((d) => {
    if (!d.opened) return d;
    const f = propagate(d.opened.text, d.findings, all);
    return same(f, d.findings) ? d : { ...d, findings: f, checked: false };
  });
}

export function groupsOf(d: Doc): Group[] {
  const m = new Map<string, Group>();
  for (const f of d.findings) {
    const key = keyOf(d, f),
      value = textOf(d, f);
    const g = m.get(key);
    if (g) {
      g.count++;
      g.sure ||= f.sure;
      if (value.length > g.value.length && f.type === 'OSOBA') g.value = value;
    } else m.set(key, { key, type: f.type, value, count: 1, sure: f.sure });
  }
  return [...m.values()];
}

const touch = () => {
  docs.value = docs.value.map((d) => (d.checked ? { ...d, checked: false } : d));
};
export function decide(key: string, hide: boolean) {
  remember();
  seen.value = { ...seen.value, [key]: true };
  decisions.value = { ...decisions.value, [key]: hide };
  touch();
}
export function setType(t: PiiType, on: boolean) {
  remember();
  typeOn.value = { ...typeOn.value, [t]: on };
  const next = { ...decisions.value };
  for (const d of docs.value) if (d.opened) for (const g of groupsOf(d)) if (g.type === t) delete next[g.key];
  decisions.value = next;
  touch();
}
export const setChecked = (id: number, checked: boolean) => patch(id, { checked });
export const setRegions = (id: number, regions: PdfRegion[]) => {
  remember();
  patch(id, { regions, checked: false });
};
export const setRemoved = (id: number, removed: number[]) => {
  remember();
  patch(id, { removed: [...removed].sort((a, b) => a - b), checked: false });
};

/** Ručně označený text se skryje všude, jména i v jiných pádech. Vrací počet míst. */
export function addManual(raw: string): number {
  const value = cleanTerm(raw);
  if (!value) return 0;
  let n = 0;
  remember();
  docs.value = docs.value.map((d) => {
    if (!d.opened) return d;
    const r = hideTerm(d.opened.text, d.findings, value);
    n += r.count;
    return r.count ? { ...d, findings: r.findings, checked: false } : d;
  });
  if (!n) {
    past.value = past.value.slice(0, -1);
    return 0;
  }
  const next = { ...decisions.value };
  for (const d of docs.value)
    if (d.opened)
      for (const f of d.findings)
        if (textOf(d, f).toLowerCase().includes(value.toLowerCase())) next[keyOf(d, f)] = true;
  decisions.value = next;
  return n;
}

export const replacement = (d: Doc, f: Finding, key: string) => vault.replace(style.value, f.type, key, textOf(d, f));

export async function exportDoc(
  d: Doc,
  used: Set<string>,
  text = asText.value,
): Promise<Written & { report: ReportDoc; base: string }> {
  const edits: Edit[] = [];
  const counts: ReportDoc['counts'] = {};
  const unsure = new Set<string>(),
    readable = new Set<string>();
  const out = (f: Finding) =>
    d.removed.some((p) => {
      const x = d.opened!.pdf?.pages[p];
      return x && f.start >= x.textStart && f.end <= x.textEnd;
    });
  for (const f of d.findings) {
    const key = keyOf(d, f);
    if (out(f)) continue;
    if (!isHidden(key, f.type)) {
      if (isShown(key, f) && isTypeOn(f.type)) readable.add(key);
      continue;
    }
    const t = replacement(d, f, key);
    if (isToken(t)) used.add(t);
    edits.push({ start: f.start, end: f.end, replacement: t });
    counts[f.type] = (counts[f.type] ?? 0) + 1;
    if (!f.sure) unsure.add(key);
  }
  const base = cleanName(
    d.name,
    d.findings.filter((f) => isHidden(keyOf(d, f), f.type)).map((f) => textOf(d, f)),
  );
  const r = await withRegions(d.opened!, edits, d.regions, d.removed);
  const w = await writeFile(r.doc, r.edits, {
    asText: text,
    dropImages: dropImages.value,
    dropNumbers: dropNumbers.value,
  });
  return {
    ...w,
    base,
    report: {
      output: '',
      source: base,
      sha256: await sha256(await w.blob.arrayBuffer()),
      counts,
      unsure: unsure.size,
      readable: readable.size,
      regions: d.regions.length,
      removedPages: d.removed,
      notes: w.notes,
    },
  };
}

// ---------- rozdělaná práce ----------
const APP = document.documentElement.dataset.verze;
const CHANGED =
  'Práce vznikla s jiným nastavením nebo v jiné verzi Anonyzu. Platí nynější nastavení, dokument proto znovu zkontrolujte.';
/** V čem se otevřená práce liší od této kopie: pravidla, verze aplikace, starý zápis klíčů. */
let resumed: { rules?: boolean; app?: boolean; old?: boolean } = {};
/** Rozhodnutí z práce uložené jinde. „Skrýt“ platí dál, „nechat čitelné“ ustoupí slovníku. */
function carryOver(text: string, findings: Finding[]) {
  const next = { ...decisions.value };
  for (const f of findings) {
    const value = text.slice(f.start, f.end),
      key = vault.identity.keyOf(f.type, value);
    if (resumed.old && next[oldKey(f.type, value)]) next[key] = true;
    if (f.forced && next[key] === false) delete next[key];
  }
  decisions.value = next;
}
export interface Work {
  format: 'anonyz-prace';
  /** Verze 1 (Anonyz 0.2.0) nemá `settings` ani `app`. */
  verze: 1 | 2;
  /** Nastavení a verze aplikace, se kterými nálezy vznikly. */
  settings?: string;
  app?: string;
  docs: Saved[];
  decisions: Record<string, boolean>;
  seen: Record<string, boolean>;
  typeOn: Partial<Record<PiiType, boolean>>;
  style: Style;
  asText: boolean;
  dropImages: boolean;
  dropNumbers: boolean;
  key: KeyFile;
}
export function snapshot(): { work: Work; files: File[] } {
  const ready = docs.value.filter((d) => d.state !== 'chyba');
  return {
    files: ready.map((d) => d.file),
    work: {
      format: 'anonyz-prace',
      verze: 2,
      settings: settingsFile(settings.value),
      app: APP,
      docs: ready.map((d) => ({
        name: d.name,
        text: d.opened?.text ?? '',
        findings: d.findings,
        regions: d.regions,
        removed: d.removed,
        checked: d.checked,
      })),
      decisions: decisions.value,
      seen: seen.value,
      typeOn: typeOn.value,
      style: style.value,
      asText: asText.value,
      dropImages: dropImages.value,
      dropNumbers: dropNumbers.value,
      key: vault.keyFile(null),
    },
  };
}
export function resume(work: Work, files: File[]) {
  reset();
  resumed = { rules: work.settings !== settingsFile(settings.value), app: work.app !== APP, old: work.verze === 1 };
  vault = new Vault(work.key);
  decisions.value = work.decisions;
  seen.value = work.seen;
  asText.value = work.asText;
  if (resumed.rules) {
    // Práce uložená s jiným nastavením nesmí obejít to nynější, třeba zamčené správcem. Zpřísnit ho může.
    typeOn.value = Object.fromEntries(Object.entries(work.typeOn).filter(([, on]) => on));
    dropImages.value ||= work.dropImages;
    dropNumbers.value ||= work.dropNumbers;
  } else {
    typeOn.value = work.typeOn;
    style.value = work.style;
    dropImages.value = work.dropImages;
    dropNumbers.value = work.dropNumbers;
  }
  add(files.map((f, i) => blank(f, work.docs[i])));
}
