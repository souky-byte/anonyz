/** Vlákna s modelem a fronta dokumentů. Společné pro server i příkazovou řádku. */
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { TYPES, type PiiType } from '../src/detect/types.ts';
import { compile, typeIsOn, type Settings } from '../src/settings.ts';
import type { Job, Options, Result } from './job.ts';

export class Failure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const here = (f: string) => fileURLToPath(new URL(f, import.meta.url));

export function createEngine({
  jobs,
  threads,
  timeout,
  queue,
}: {
  jobs: number;
  threads: number;
  timeout: number;
  queue: number;
}) {
  type Ask = { text: string; owner: object; done: (r: object) => void };
  let asks: Ask[] = [];
  const idle: Worker[] = [];
  const busy = new Map<Worker, Ask>();
  let ready = 0,
    closed = false;
  const wait: (() => void)[] = [];
  const pump = () => {
    while (asks.length && idle.length) {
      const w = idle.pop()!,
        a = asks.shift()!;
      busy.set(w, a);
      w.postMessage(a.text);
    }
  };
  const startModel = () => {
    const w = new Worker(here('./model.js'));
    let up = false;
    w.on('message', (r) => {
      if (r.failed) {
        console.error('Model se nespustil:', r.failed);
        void w.terminate();
        return;
      }
      if (r.ready) {
        up = true;
        ready++;
        idle.push(w);
        wait.splice(0).forEach((f) => f());
      } else {
        const a = busy.get(w);
        busy.delete(w);
        idle.push(w);
        a?.done(r);
      }
      pump();
    });
    w.on('error', () => {});
    w.on('exit', () => {
      if (up) ready--;
      busy.get(w)?.done({ error: 'Rozpoznávání selhalo.' });
      busy.delete(w);
      const i = idle.indexOf(w);
      if (i >= 0) idle.splice(i, 1);
      if (!closed) setTimeout(startModel, 1000).unref();
    });
  };
  for (let i = 0; i < threads; i++) startModel();

  let inside = 0;
  /** Místo pro požadavek se zabere, ještě než se přečte jeho obsah. Vrací uvolnění místa. */
  function enter(): () => void {
    if (inside >= jobs + queue) throw new Failure(429, 'busy', 'Server je vytížený. Zkuste to za chvíli.');
    inside++;
    return () => void inside--;
  }

  const left = () => new Failure(499, 'closed', 'Klient spojení ukončil.');
  let running = 0;
  const line: (() => void)[] = [];
  /** Počká, až na dokument přijde řada. Kdo mezitím odejde, frontu hned uvolní. */
  const turn = (gone: AbortSignal) =>
    new Promise<void>((ok, no) => {
      const go = () => {
        gone.removeEventListener('abort', leave);
        ok();
      };
      const leave = () => {
        line.splice(line.indexOf(go), 1);
        no(left());
      };
      line.push(go);
      gone.addEventListener('abort', leave, { once: true });
    });
  async function run(job: Omit<Job, 'lanes'>, gone: AbortSignal): Promise<Result> {
    if (gone.aborted) throw left();
    if (running >= jobs) await turn(gone);
    else running++;
    try {
      return await new Promise<Result>((ok, no) => {
        const w = new Worker(here('./job.js'), {
          workerData: { ...job, lanes: threads } satisfies Job,
          // Soubor se předá, nekopíruje.
          transferList: job.file ? [job.file.bytes.buffer] : [],
          resourceLimits: { maxOldGenerationSizeMb: 1536 },
        });
        let ended = false;
        const end = (fn: () => void) => {
          if (ended) return;
          ended = true;
          clearTimeout(timer);
          gone.removeEventListener('abort', leave);
          asks = asks.filter((a) => a.owner !== w);
          void w.terminate();
          fn();
        };
        const leave = () => end(() => no(left()));
        const timer = setTimeout(
          () => end(() => no(new Failure(504, 'timeout', 'Dokument se nestihl zpracovat v časovém limitu.'))),
          timeout,
        );
        gone.addEventListener('abort', leave);
        w.on('message', (m) => {
          if (m.detect !== undefined) {
            asks.push({ text: m.detect, owner: w, done: (r) => w.postMessage({ id: m.id, ...r }) });
            pump();
          } else if (m.result) end(() => ok(m.result));
          else end(() => no(new Failure(422, m.failed.code, m.failed.message)));
        });
        w.on('error', (e: NodeJS.ErrnoException) => {
          console.error('chyba vlákna:', e.code ?? e.name);
          end(() => no(new Failure(500, 'internal', 'Dokument se nepodařilo zpracovat.')));
        });
        // Vlákno může skončit i beze zprávy. Bez tohohle by místo drželo až do časového limitu.
        w.on('exit', () => end(() => no(new Failure(500, 'internal', 'Dokument se nepodařilo zpracovat.'))));
      });
    } finally {
      const n = line.shift();
      if (n) n();
      else running--;
    }
  }
  return {
    enter,
    run,
    get running() {
      return running;
    },
    get waiting() {
      return line.length;
    },
    get ready() {
      return ready;
    },
    whenReady: () => (ready ? Promise.resolve() : new Promise<void>((ok) => wait.push(ok))),
    close() {
      closed = true;
      for (const w of [...idle, ...busy.keys()]) void w.terminate();
    },
  };
}

const STYLE = { znacka: 'token', popisek: 'label', pruh: 'bar' } as const;
/** Spojí nastavení správce s přáním volajícího. Výrazy se sčítají, ostatní může volající změnit, pokud nastavení není zamčené. */
export function withSettings(s: Settings, o: Options): Options {
  if (s.zamceno) {
    const bad = (['types', 'keep', 'style', 'keepImages', 'removeNumbers', 'fileName'] as const).filter(
      (k) => o[k] !== undefined,
    );
    if (bad.length)
      throw new Failure(
        403,
        'locked',
        `Nastavení zamkl správce. Vynechejte: ${bad.map((k) => 'options.' + k).join(', ')}.`,
      );
  }
  return {
    ...o,
    style: o.style ?? STYLE[s.nahrazeni],
    types: o.types ?? TYPES.filter((t) => typeIsOn(s, t)),
    hide: [...s.skryt, ...(o.hide ?? [])],
    keep: [...s.nechat, ...(o.keep ?? [])],
    patterns: [...s.vzory.map((p) => ({ name: p.nazev, pattern: p.vzor })), ...(o.patterns ?? [])],
    keepImages: o.keepImages ?? s.obrazky === 'nechat',
    removeNumbers: o.removeNumbers ?? s.cislaVTabulkach === 'odstranit',
    fileName: o.fileName ?? (s.nazvySouboru === 'puvodni' ? 'original' : 'generic'),
  };
}

/** Překlep v nastavení nesmí tiše skrýt míň, než volající čeká. Neznámé pole proto požadavek zastaví. */
export function checkOptions(o: any): Options {
  const bad = (m: string) => {
    throw new Failure(400, 'bad-request', m);
  };
  const strings = (v: unknown) =>
    Array.isArray(v) && v.length <= 10000 && v.every((x) => typeof x === 'string' && x.length <= 500);
  if (!o || typeof o !== 'object' || Array.isArray(o)) bad('options musí být objekt.');
  const flag = [(v: any) => typeof v === 'boolean', 'true nebo false'] as [(v: any) => boolean, string];
  const text = [(v: any) => typeof v === 'string', 'text'] as typeof flag;
  const rules: Record<keyof Options, typeof flag> = {
    style: [(v) => ['token', 'label', 'bar'].includes(v), '"token", "label" nebo "bar"'],
    output: [(v) => v === 'same' || v === 'text', '"same" nebo "text"'],
    hide: [strings, 'seznam textů'],
    keep: [strings, 'seznam textů'],
    types: [
      (v) => Array.isArray(v) && v.length > 0 && v.every((x) => TYPES.includes(x as PiiType)),
      'seznam z hodnot ' + TYPES.join(', '),
    ],
    patterns: [
      (v) =>
        Array.isArray(v) &&
        v.length <= 200 &&
        v.every((p) => p && typeof p.name === 'string' && typeof p.pattern === 'string' && p.pattern.length <= 500),
      'seznam objektů s poli name a pattern',
    ],
    fileName: [(v) => v === 'generic' || v === 'original', '"generic" nebo "original"'],
    keepImages: flag,
    removeNumbers: flag,
    password: text,
    keyPassword: text,
    key: [
      (v) =>
        v?.format === 'anonyz-klic' &&
        (typeof v.sifra === 'string' ||
          (v.znacky && typeof v.znacky === 'object' && Object.values(v.znacky).every((x) => typeof x === 'string'))),
      'převodní klíč z dřívější odpovědi',
    ],
  };
  for (const [k, v] of Object.entries(o)) {
    const r = Object.hasOwn(rules, k) ? rules[k as keyof Options] : bad(`Neznámé nastavení ${k}.`)!;
    if (!r[0](v)) bad(`options.${k} musí být ${r[1]}.`);
  }
  for (const p of o.patterns ?? [])
    try {
      compile(p.pattern);
    } catch (e) {
      bad((e as Error).message);
    }
  return o;
}
