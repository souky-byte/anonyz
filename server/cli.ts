/** Hromadné zpracování z příkazové řádky: soubory, celé složky a hlídaná složka. Bez serveru a bez sítě. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ACCEPT } from '../src/accept.ts';
import { LABELS, type PiiType } from '../src/detect/types.ts';
import { DEFAULTS, parseSettings, type Style } from '../src/settings.ts';
import { lockKey, openKey, type KeyFile } from '../src/vault.ts';
import { createEngine, withSettings } from './engine.ts';
import type { Finding } from './job.ts';

const HELP = `Použití: anonyz VSTUP... --vystup SLOŽKA [volby]

VSTUP je soubor nebo složka i s podsložkami. Originály se nemění.

  --vystup SLOŽKA       kam uložit anonymní kopie (povinné)
  --nastaveni SOUBOR    nastavení uložené z aplikace (slovník, vzory, druhy údajů); jinak platí ANONYZ_SETTINGS
  --zpusob ZPŮSOB       pruh (výchozí), popisek nebo znacka
  --klic SOUBOR         převodní klíč ke značkám; existující se doplní, takže stejný člověk má stejnou značku
  --heslo-klice SOUBOR  soubor s heslem, kterým se klíč zašifruje
  --jen-text            uložit jen text
  --nazvy ZPŮSOB        obecne (výchozí, dokument-anonymni-001) nebo puvodni (původní název a složky bez nalezených jmen)
  --protokol SOUBOR     tabulka CSV: co se zpracovalo, kolik se skrylo a co nevyšlo
  --ke-kontrole SLOŽKA  sem místo do výstupu uložit dokumenty s nejistými nálezy
  --sledovat            běžet dál a zpracovávat nové soubory; vyžaduje --hotovo
  --hotovo SLOŽKA       kam po zpracování přesunout originály; nezpracované skončí v podsložce nezpracovane
  --napoveda            tato nápověda

Návratový kód: 0 vše v pořádku, 1 některý dokument se nezpracoval, 2 chybné zadání.`;
const stop = (m: string): never => {
  console.error(m);
  process.exit(2);
};
let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      vystup: { type: 'string' },
      nastaveni: { type: 'string' },
      zpusob: { type: 'string' },
      nazvy: { type: 'string' },
      klic: { type: 'string' },
      'heslo-klice': { type: 'string' },
      'jen-text': { type: 'boolean' },
      protokol: { type: 'string' },
      'ke-kontrole': { type: 'string' },
      sledovat: { type: 'boolean' },
      hotovo: { type: 'string' },
      napoveda: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
} catch (e) {
  stop(`${(e as Error).message}\n\n${HELP}`);
}
const { values: v, positionals: inputs } = args!;
if (v.napoveda || v.help) {
  console.log(HELP);
  process.exit(0);
}
if (!inputs.length || !v.vystup) stop(HELP);
if (v.sledovat && !v.hotovo)
  stop('Volba --sledovat potřebuje i --hotovo, jinak by se stejné soubory zpracovávaly pořád dokola.');
const out = path.resolve(v.vystup!),
  review = v['ke-kontrole'] && path.resolve(v['ke-kontrole']),
  finished = v.hotovo && path.resolve(v.hotovo);
for (const i of inputs) if (!fs.existsSync(i)) stop(`Vstup ${i} neexistuje.`);
const shown = (f: string) => {
  const r = path.relative(process.cwd(), f);
  return r.startsWith('..') ? f : r;
};
const inside = (a: string, b: string) => {
  const r = path.relative(b, a);
  return !r.startsWith('..') && !path.isAbsolute(r);
};
for (const d of [out, review, finished])
  if (d) for (const i of inputs) if (path.resolve(i) === d) stop('Vstupní a výstupní složka musí být různé.');
const settingsFile = v.nastaveni ?? process.env.ANONYZ_SETTINGS;
let settings = DEFAULTS;
try {
  if (settingsFile) settings = parseSettings(fs.readFileSync(settingsFile, 'utf8'));
} catch (e) {
  stop(`Nastavení ${settingsFile}: ${(e as Error).message}`);
}
const style = (v.zpusob ??
  (v.klic ? 'znacka' : settingsFile && settings.nahrazeni !== 'znacka' ? settings.nahrazeni : 'pruh')) as Style;
if (!['pruh', 'popisek', 'znacka'].includes(style)) stop('--zpusob musí být pruh, popisek nebo znacka.');
if (v.nazvy && !['obecne', 'puvodni'].includes(v.nazvy)) stop('--nazvy musí být obecne nebo puvodni.');
if (v.nazvy) settings = { ...settings, nazvySouboru: v.nazvy as 'obecne' };
if (style === 'znacka' && !v.klic)
  stop(
    'Pro značky zadejte --klic SOUBOR, kam se uloží převodní klíč. Bez něj by údaje nešly vrátit. Nebo zvolte --zpusob pruh.',
  );
const keyPassword = v['heslo-klice'] ? fs.readFileSync(v['heslo-klice'], 'utf8').trim() : undefined;
if (v['heslo-klice'] && !keyPassword) stop('Soubor s heslem ke klíči je prázdný.');
let key: KeyFile | undefined;
if (v.klic && fs.existsSync(v.klic))
  try {
    key = await openKey(fs.readFileSync(v.klic, 'utf8'), keyPassword);
  } catch (e) {
    stop(`${v.klic}: ${(e as Error).message}`);
  }

// Nezapisovatelné místo ohlásí hned, ne až po prvním zpracovaném dokumentu.
for (const d of [
  out,
  review,
  finished,
  v.protokol && path.dirname(path.resolve(v.protokol)),
  v.klic && path.dirname(path.resolve(v.klic)),
])
  if (d)
    try {
      fs.mkdirSync(d, { recursive: true });
      fs.accessSync(d, fs.constants.W_OK);
    } catch {
      stop(`Do složky ${d} nejde zapisovat.`);
    }

const threads = Math.max(1, Math.min(Number(process.env.ANONYZ_THREADS) || 6, availableParallelism() - 1));
const jobs =
  style === 'znacka' ? 1 : Math.max(1, Math.min(Number(process.env.ANONYZ_JOBS) || 3, availableParallelism()));
const engine = createEngine({
  jobs,
  threads,
  timeout: (Number(process.env.ANONYZ_TIMEOUT) || 900) * 1000,
  queue: Infinity,
});
const known = new Set(ACCEPT.split(','));
const junk = /^(?:\.|~\$)|\.(?:tmp|part|partial|crdownload|download)$|^(?:Thumbs\.db|desktop\.ini)$/i;
interface Item {
  file: string;
  rel: string;
}
interface Row {
  source: string;
  output: string;
  state: string;
  found: number;
  unsure: number;
  note: string;
  sha: string;
}
/** Odkazy se nesledují, aby se nečetlo mimo zadanou složku. */
function list(): Item[] {
  const items: Item[] = [];
  const walk = (d: string, base: string) => {
    for (const e of fs
      .readdirSync(d, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, 'cs', { numeric: true }))) {
      const p = path.join(d, e.name);
      if (junk.test(e.name) || [out, review, finished].some((x) => x && inside(p, x))) continue;
      if (e.isDirectory()) walk(p, base);
      else if (e.isFile()) items.push({ file: p, rel: path.relative(base, p) });
    }
  };
  for (const i of inputs) {
    const p = path.resolve(i);
    if (fs.statSync(p).isDirectory()) walk(p, p);
    else items.push({ file: p, rel: path.basename(p) });
  }
  return items;
}
/** Zapíše nejdřív vedle a pak přejmenuje, takže nikdo neuvidí rozepsaný soubor. */
function write(to: string, data: string | Uint8Array, mode?: number) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const tmp = path.join(path.dirname(to), `.${process.pid}-${path.basename(to)}.tmp`);
  fs.writeFileSync(tmp, data, { mode });
  fs.renameSync(tmp, to);
}
/** Poslední použité číslo pro každý název, aby se u tisíců dokumentů nezkoušelo pokaždé od jedničky. */
const numbers = new Map<string, number>();
/** Volný název. Zapsat se musí hned, bez čekání na cokoli jiného. */
function free(dir: string, name: string) {
  const { name: n, ext } = path.parse(name);
  const base = path.join(dir, name);
  for (let i = (numbers.get(base) ?? 0) + 1; ; i++) {
    const p =
      i > 1 || name.startsWith('dokument-anonymni') ? path.join(dir, `${n}-${String(i).padStart(3, '0')}${ext}`) : base;
    if (fs.existsSync(p)) continue;
    numbers.set(base, i);
    return p;
  }
}
function move(from: string, to: string) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  let t = to;
  for (let i = 2; fs.existsSync(t); i++)
    t = path.join(path.dirname(to), `${path.parse(to).name}-${i}${path.extname(to)}`);
  try {
    fs.renameSync(from, t);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
    fs.copyFileSync(from, t);
    fs.unlinkSync(from);
  }
}
const cell = (s: string | number) => {
  const t = String(s).replace(/^[=+@-]/, "'$&");
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const rows: Row[] = [];
const HEAD = 'zdroj;výstup;stav;skryto;nejistých;poznámka;sha256\n';
function log(r: Row) {
  if (!v.sledovat) rows.push(r);
  if (v.protokol) {
    if (!fs.existsSync(v.protokol)) fs.writeFileSync(v.protokol, '\ufeff' + HEAD, { mode: 0o600 });
    fs.appendFileSync(
      v.protokol,
      [r.source, r.output, r.state, r.found, r.unsure, r.note, r.sha].map(cell).join(';') + '\n',
    );
  }
  console.log(
    `${r.state === 'hotovo' ? 'ok  ' : r.state === 'ke kontrole' ? '?   ' : 'CHYBA'} ${r.source}${r.output ? ` → ${r.output}` : ''}${r.found ? `, skryto ${r.found}` : ''}${r.unsure ? `, nejistých ${r.unsure}` : ''}${r.state === 'chyba' ? `: ${r.note}` : ''}`,
  );
}

async function one({ file, rel }: Item) {
  const row: Row = { source: rel, output: '', state: 'chyba', found: 0, unsure: 0, note: '', sha: '' };
  try {
    if (!known.has(path.extname(file).toLowerCase())) throw new Error('Tento formát neumíme.');
    if (fs.statSync(file).size > 50 * 1024 * 1024) throw new Error('Soubor je větší než 50 MB.');
    const options = withSettings(
      { ...settings, zamceno: false },
      {
        style: ({ znacka: 'token', popisek: 'label', pruh: 'bar' } as const)[style],
        output: v['jen-text'] ? 'text' : 'same',
        key,
      },
    );
    const folders =
      settings.nazvySouboru === 'puvodni' && path.dirname(rel) !== '.' ? path.dirname(rel).split(path.sep) : [];
    const r = await engine.run(
      {
        op: 'anonymize',
        file: { name: path.basename(file), bytes: new Uint8Array(fs.readFileSync(file)), folders },
        options,
      },
      new AbortController().signal,
    );
    const f = (r.findings ?? []) as Finding[];
    row.unsure = f.filter((x) => !x.certain).length;
    row.found = f.reduce((a, x) => a + x.count, 0);
    const toReview = !!review && row.unsure > 0;
    // Klíč se uloží dřív než dokument, jinak by po výpadku zůstaly značky, které nejde vrátit.
    if (r.key) {
      key = { ...r.key, znacky: { ...key?.znacky, ...r.key.znacky } };
      write(path.resolve(v.klic!), keyPassword ? await lockKey(key, keyPassword) : JSON.stringify(key, null, 1), 0o600);
    }
    const to = free(path.join(toReview ? review! : out, ...(r.file!.folders ?? [])), r.file!.name);
    write(to, r.file!.bytes);
    Object.assign(row, {
      output: shown(to),
      state: toReview ? 'ke kontrole' : 'hotovo',
      note: [...counts(f), ...(r.warnings ?? [])].join(' '),
      sha: createHash('sha256').update(r.file!.bytes).digest('hex'),
    });
  } catch (e) {
    row.note = e instanceof Error ? e.message : String(e);
  }
  log(row);
  if (finished)
    try {
      move(file, path.join(finished, row.state === 'chyba' ? 'nezpracovane' : '', rel));
    } catch (e) {
      console.error(`Originál ${rel} se nepodařilo přesunout: ${(e as Error).message}`);
      if (v.sledovat) process.exit(1);
    }
}
const counts = (f: Finding[]) => {
  const m = new Map<PiiType, number>();
  for (const x of f) m.set(x.type, (m.get(x.type) ?? 0) + x.count);
  return m.size ? [[...m].map(([t, n]) => `${LABELS[t][0]}: ${n}`).join(', ') + '.'] : [];
};
async function batch(items: Item[]) {
  let i = 0;
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      for (let x; (x = items[i++]);) await one(x);
    }),
  );
}

if (!v.sledovat) {
  const items = list();
  if (!items.length) stop('Ve vstupu nejsou žádné soubory.');
  await batch(items);
  const bad = rows.filter((r) => r.state === 'chyba').length;
  console.log(
    `\nHotovo: ${rows.length - bad} z ${rows.length} dokumentů.${rows.some((r) => r.state === 'ke kontrole') ? ` Ke kontrole: ${rows.filter((r) => r.state === 'ke kontrole').length}.` : ''} Před zveřejněním výstup projděte.`,
  );
  process.exit(bad ? 1 : 0);
}
console.log(`Hlídám ${inputs.join(', ')}. Ukončíte Ctrl+C.`);
const seen = new Map<string, string>();
let end = false,
  working = false;
for (const s of ['SIGTERM', 'SIGINT'] as const)
  process.on(s, () => {
    if (!working) process.exit(0);
    end = true;
  });
while (!end) {
  // Soubor se vezme, až když se mezi dvěma pohledy nezměnil, takže je dokopírovaný.
  const ready: Item[] = [];
  try {
    for (const x of list()) {
      const s = fs.statSync(x.file);
      const mark = `${s.size}:${s.mtimeMs}`;
      if (seen.get(x.file) === mark && s.size) ready.push(x);
      else seen.set(x.file, mark);
    }
  } catch (e) {
    console.error(`Složku teď nejde přečíst: ${(e as Error).message}`);
  }
  if (ready.length) {
    working = true;
    await batch(ready);
    working = false;
    ready.forEach((x) => seen.delete(x.file));
  }
  if (!end) await new Promise((r) => setTimeout(r, Number(process.env.ANONYZ_INTERVAL) || 2000));
}
process.exit(0);
