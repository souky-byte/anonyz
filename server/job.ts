/** Jeden dokument, jedno vlákno. Po dokončení vlákno zanikne i s pamětí, na disk se nic nezapisuje. */
import { parentPort, workerData } from 'node:worker_threads';
import { detectInChunks } from '../src/chunks.ts';
import { applyDictionary, detect, policy, type ModelSpan, type PiiType } from '../src/detect/index.ts';
import type { Edit, Opened } from '../src/docs.ts';
import { cleanName } from '../src/report.ts';
import { compile, type Style } from '../src/settings.ts';
import { applySpans, writeText } from '../src/text.ts';
import { isToken, openKey, parseKey, restoreSpans, Vault, type KeyFile } from '../src/vault.ts';

export interface Options {
  style?: 'token' | 'label' | 'bar';
  types?: PiiType[];
  hide?: string[];
  keep?: string[];
  patterns?: { name: string; pattern: string }[];
  key?: KeyFile;
  keyPassword?: string;
  output?: 'same' | 'text';
  keepImages?: boolean;
  removeNumbers?: boolean;
  fileName?: 'generic' | 'original';
  password?: string;
}
export type Op = 'anonymize' | 'detect' | 'restore';
export type Job = {
  op: Op;
  text?: string;
  /** `folders` jsou názvy složek nad souborem. Vrátí se bez údajů, které se v dokumentu skryly. */
  file?: { name: string; bytes: Uint8Array<ArrayBuffer>; folders?: string[] };
  options: Options;
  lanes: number;
};
export interface Finding {
  type: PiiType;
  replacement: string;
  count: number;
  certain: boolean;
}
export interface Span {
  type: PiiType;
  start: number;
  end: number;
  value: string;
  certain: boolean;
  hidden: boolean;
}
export type Result = {
  text?: string;
  file?: { name: string; mediaType: string; bytes: Uint8Array; folders?: string[] };
  findings?: Finding[] | Span[];
  key?: KeyFile | null;
  warnings?: string[];
  readable?: number;
  restored?: number;
  unknown?: string[];
};

const job = workerData as Job;
const o = job.options;
const waiting = new Map<number, (r: { spans?: ModelSpan[]; error?: string }) => void>();
let next = 0;
parentPort!.on('message', ({ id, ...r }) => {
  waiting.get(id)?.(r);
  waiting.delete(id);
});
const model = (chunk: string) =>
  new Promise<ModelSpan[]>((ok, no) => {
    const id = next++;
    waiting.set(id, (r) => (r.spans ? ok(r.spans) : no(new Error(r.error))));
    parentPort!.postMessage({ detect: chunk, id });
  });
/** Samotný text knihovny pro dokumenty nepotřebuje a bez nich je odpověď několikrát rychlejší. */
const documents = () => import('./documents.ts');
const toFile = () => new File([job.file!.bytes], job.file!.name);
const STYLE = { token: 'znacka', label: 'popisek', bar: 'pruh' } as const satisfies Record<string, Style>;
const lastKey = async () => (o.key ? openKey(JSON.stringify(o.key), o.keyPassword) : undefined);

async function analyze() {
  const doc: Opened = job.file
    ? await (await documents()).openFile(toFile(), () => {}, o.password)
    : { name: '', kind: 'text', ext: '.txt', text: job.text!, notes: [], images: 0, file: new File([], '') };
  if (!doc.text.trim()) throw new Error('V dokumentu není žádný čitelný text.');
  const vault = new Vault(await lastKey());
  const keyOf = (type: PiiType, v: string) => vault.identity.keyOf(type, v);
  const list = applyDictionary(
    doc.text,
    detect(doc.text, await detectInChunks(doc.text, job.lanes, model), doc.hints),
    o.hide ?? [],
    (o.patterns ?? []).map((p) => compile(p.pattern)),
  );
  const hidden = policy([{ text: doc.text, findings: list }], keyOf, (t) => o.types!.includes(t), o.keep ?? []);
  return { doc, list, vault, keyOf, hidden };
}

async function find(): Promise<Result> {
  const { doc, list, keyOf, hidden } = await analyze();
  return {
    text: doc.text,
    findings: list.map((f): Span => {
      const value = doc.text.slice(f.start, f.end);
      return {
        type: f.type,
        start: f.start,
        end: f.end,
        value,
        certain: f.sure,
        hidden: hidden(keyOf(f.type, value), f.type),
      };
    }),
    warnings: doc.notes,
  };
}

async function anonymize(): Promise<Result> {
  const { doc, list, vault, keyOf, hidden } = await analyze();
  const groups = new Map<string, Finding>();
  const edits: Edit[] = [];
  const used = new Set<string>();
  const open = new Set<string>();
  for (const f of list) {
    const value = doc.text.slice(f.start, f.end),
      key = keyOf(f.type, value);
    if (!hidden(key, f.type)) {
      if (o.types!.includes(f.type)) open.add(key);
      continue;
    }
    const replacement = vault.replace(STYLE[o.style ?? 'token'], f.type, key, value);
    if (isToken(replacement)) used.add(replacement);
    edits.push({ start: f.start, end: f.end, replacement });
    const g = groups.get(key);
    if (g) {
      g.count++;
      g.certain ||= f.sure;
    } else groups.set(key, { type: f.type, replacement, count: 1, certain: f.sure });
  }
  const rest = {
    findings: [...groups.values()],
    key: used.size ? vault.keyFile(used) : null,
    readable: open.size,
  };
  if (!job.file) return { text: writeText(doc.text, edits), ...rest, warnings: [] };
  const out = await (
    await documents()
  ).writeFile(doc, edits, {
    asText: o.output === 'text',
    dropImages: !o.keepImages,
    dropNumbers: o.removeNumbers,
  });
  const values = edits.map((e) => doc.text.slice(e.start, e.end));
  const name = o.fileName === 'original' ? cleanName(job.file.name, values) + '-anonymni' : 'dokument-anonymni';
  return {
    file: {
      name: name + out.ext,
      mediaType: out.blob.type || 'application/octet-stream',
      bytes: new Uint8Array(await out.blob.arrayBuffer()),
      ...(job.file.folders && { folders: job.file.folders.map((f) => cleanName(f + '.x', values)) }),
    },
    ...rest,
    warnings: [...doc.notes, ...out.notes],
  };
}

async function restore(): Promise<Result> {
  const key = o.key ? (await lastKey())! : parseKey('null');
  if (!job.file) {
    const r = restoreSpans(job.text!, key);
    return { text: applySpans(job.text!, r.spans), restored: r.spans.length, unknown: r.unknown };
  }
  if (!/\.docx$/i.test(job.file.name)) throw new Error('Údaje umíme vrátit do textu a do souboru .docx.');
  const { readDocx, writeRestoredDocxWithReport } = await documents();
  const x = await readDocx(toFile());
  const r = restoreSpans(x.plainText, key);
  const w = await writeRestoredDocxWithReport(x, r.spans, {
    restoreText: (t) => applySpans(t, restoreSpans(t, key).spans),
  });
  return {
    file: {
      name: 's-udaji.docx',
      mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: new Uint8Array(await w.blob.arrayBuffer()),
    },
    restored: r.spans.length,
    unknown: r.unknown,
  };
}

({ anonymize, detect: find, restore })[job.op]().then(
  (result) => parentPort!.postMessage({ result }),
  async (e) => {
    const m = job.file ? (await documents()).explain(e) : (e as Error).message;
    parentPort!.postMessage({
      failed:
        m === 'heslo'
          ? {
              code: 'password',
              message: o.password
                ? 'Heslo k dokumentu nesouhlasí.'
                : 'Dokument je chráněný heslem. Pošlete ho v options.password.',
            }
          : { code: 'unprocessable', message: m },
    });
  },
);
