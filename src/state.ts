import { computed, signal } from '@preact/signals';
import type { PdfRegion } from '@doccloak/core/pdf';
import { cleanTerm, hideTerm, knownNames, propagate, type Finding, type PiiType } from './detect/index.ts';
import { explain, openFile, withRegions, writeFile, type Edit, type Opened } from './docs.ts';
import { find } from './model.ts';
import { BAR, Vault } from './vault.ts';

export const LABELS: Record<PiiType, [string, string]> = {
  OSOBA: ['Jména osob', 'jméno'], ADRESA: ['Adresy', 'adresa'], NAROZENI: ['Data narození', 'datum narození'], RC: ['Rodná čísla', 'rodné číslo'], TELEFON: ['Telefony', 'telefon'], EMAIL: ['E-maily', 'e-mail'], UCET: ['Bankovní účty', 'účet'], KARTA: ['Platební karty', 'karta'], DIC: ['DIČ živnostníků', 'DIČ'], DOKLAD: ['Čísla dokladů', 'doklad'], ID: ['Zákaznická a osobní čísla', 'osobní nebo zákaznické číslo'], DS: ['Datové schránky', 'datová schránka'], SPZ: ['SPZ a VIN', 'vozidlo'], SIT: ['IP a MAC adresy', 'síťová adresa'], PROFIL: ['Profily a přezdívky', 'profil'], TAJNE: ['Hesla a klíče', 'heslo'], FIRMA: ['Názvy firem', 'firma'], JINE: ['Ručně označené', 'ručně označené'],
};
export const TYPES = Object.keys(LABELS) as PiiType[];

export interface Doc { id: number; name: string; state: 'čeká' | 'čte' | 'hotovo' | 'chyba' | 'heslo'; step: string; part?: number; error?: string; file: File; opened?: Opened; findings: Finding[]; regions: PdfRegion[]; checked: boolean }
export type Group = { key: string; type: PiiType; value: string; count: number; sure: boolean };

export const docs = signal<Doc[]>([]);
export const currentId = signal<number | null>(null);
export const current = computed(() => docs.value.find((d) => d.id === currentId.value));
/** Rozhodnutí člověka platí pro údaj ve všech dokumentech: klíč údaje → skrýt? */
export const decisions = signal<Record<string, boolean>>({});
/** Nejisté údaje, o kterých už člověk rozhodl. */
export const seen = signal<Record<string, boolean>>({});
export const typeOn = signal<Partial<Record<PiiType, boolean>>>({ FIRMA: false });
export const style = signal<'značka' | 'pruh'>('značka');
export const asText = signal(false);
export const dropImages = signal(true);
export let vault = new Vault();
let nextId = 1, generation = 0;

const patch = (id: number, p: Partial<Doc>) => { docs.value = docs.value.map((d) => (d.id === id ? { ...d, ...p } : d)); };
export const textOf = (d: Doc, f: Finding) => d.opened!.text.slice(f.start, f.end);
export const keyOf = (d: Doc, f: Finding) => vault.identity.keyOf(f.type, textOf(d, f));
export const isHidden = (key: string, type: PiiType) => decisions.value[key] ?? typeOn.value[type] ?? true;

export function reset() { generation++; docs.value = []; currentId.value = null; decisions.value = {}; seen.value = {}; vault = new Vault(); }

const queue: { id: number; password?: string }[] = []; let running = false;
export function addFiles(files: Iterable<File>) {
  const fresh = [...files].map((file): Doc => ({ id: nextId++, name: file.name, state: 'čeká', step: 'Čeká', file, findings: [], regions: [], checked: false }));
  docs.value = [...docs.value, ...fresh]; currentId.value ??= fresh[0]?.id ?? null; queue.push(...fresh.map((d) => ({ id: d.id }))); void run();
}
export function retry(id: number, password: string) { queue.push({ id, password }); void run(); }
export function removeDoc(id: number) { docs.value = docs.value.filter((d) => d.id !== id); if (currentId.value === id) currentId.value = docs.value[0]?.id ?? null; }

async function run() {
  if (running) return; running = true;
  for (let job; (job = queue.shift()); ) {
    const g = generation; const { id, password } = job; const d = docs.value.find((x) => x.id === id); if (!d) continue;
    const say = (step: string, part?: number) => { if (g === generation) patch(id, { state: 'čte', step, part }); };
    try {
      say('Otevírám'); const opened = await openFile(d.file, say, password);
      if (!opened.text.trim()) { patch(id, { state: 'hotovo', opened, findings: [] }); continue; }
      say('Hledám osobní údaje', 0);
      const findings = await find(opened.text, (p) => say('Hledám osobní údaje', p));
      if (g !== generation) continue;
      patch(id, { state: 'hotovo', opened, findings, checked: false }); crossCheck();
    } catch (e) { if (g !== generation) continue; const m = explain(e); m === 'heslo' ? patch(id, { state: 'heslo', error: password ? 'Heslo nesouhlasí. Zkuste ho zadat znovu.' : undefined }) : patch(id, { state: 'chyba', error: m }); }
  }
  running = false;
}

/** Jméno nalezené v jednom dokumentu se dohledá i v ostatních. */
function crossCheck() {
  const ready = docs.value.filter((d) => d.opened); if (ready.length < 2) return;
  const all = new Map<string, boolean>(); for (const d of ready) for (const [k, v] of knownNames(d.opened!.text, d.findings)) all.set(k, v);
  docs.value = docs.value.map((d) => { if (!d.opened) return d; const f = propagate(d.opened.text, d.findings, all); return f.length === d.findings.length ? d : { ...d, findings: f, checked: false }; });
}

export function groupsOf(d: Doc): Group[] {
  const m = new Map<string, Group>();
  for (const f of d.findings) { const key = keyOf(d, f), value = textOf(d, f); const g = m.get(key); if (g) { g.count++; g.sure ||= f.sure; if (value.length > g.value.length && f.type === 'OSOBA') g.value = value; } else m.set(key, { key, type: f.type, value, count: 1, sure: f.sure }); }
  return [...m.values()];
}

const touch = () => { docs.value = docs.value.map((d) => (d.checked ? { ...d, checked: false } : d)); };
export function decide(key: string, hide: boolean) { seen.value = { ...seen.value, [key]: true }; decisions.value = { ...decisions.value, [key]: hide }; touch(); }
export function setType(t: PiiType, on: boolean) { typeOn.value = { ...typeOn.value, [t]: on }; const next = { ...decisions.value }; for (const d of docs.value) if (d.opened) for (const g of groupsOf(d)) if (g.type === t) delete next[g.key]; decisions.value = next; touch(); }
export const setChecked = (id: number, checked: boolean) => patch(id, { checked });
export const setRegions = (id: number, regions: PdfRegion[]) => patch(id, { regions, checked: false });

/** Ručně označený text se skryje všude, jména i v jiných pádech. Vrací počet míst. */
export function addManual(raw: string): number {
  const value = cleanTerm(raw); if (!value) return 0; let n = 0;
  docs.value = docs.value.map((d) => { if (!d.opened) return d; const r = hideTerm(d.opened.text, d.findings, value); n += r.count; return r.count ? { ...d, findings: r.findings, checked: false } : d; });
  const next = { ...decisions.value }; for (const d of docs.value) if (d.opened) for (const f of d.findings) if (textOf(d, f).toLowerCase().includes(value.toLowerCase())) next[keyOf(d, f)] = true; decisions.value = next;
  return n;
}

export const replacement = (d: Doc, f: Finding, key: string) => (style.value === 'pruh' ? BAR : vault.token(f.type, key, textOf(d, f)));

export async function exportDoc(d: Doc, used: Set<string>) {
  const edits: Edit[] = [];
  for (const f of d.findings) { const key = keyOf(d, f); if (!isHidden(key, f.type)) continue; const t = replacement(d, f, key); if (t !== BAR) used.add(t); edits.push({ start: f.start, end: f.end, replacement: t }); }
  const r = withRegions(d.opened!, edits, d.regions);
  return writeFile(r.doc, r.edits, { asText: asText.value, dropImages: dropImages.value });
}
