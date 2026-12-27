/** Jeden dokument, jedno vlákno. Po dokončení vlákno zanikne i s pamětí, na disk se nic nezapisuje. */
import './dom.ts';
import { parentPort, workerData } from 'node:worker_threads';
import { readDocx, writeRestoredDocxWithReport } from '@doccloak/core/dom';
import { detectInChunks } from '../src/chunks.ts';
import { cleanTerm, detect, hideTerm, type ModelSpan, type PiiType } from '../src/detect/index.ts';
import { explain, openFile, writeFile, type Edit, type Opened } from '../src/docs.ts';
import { applySpans, BAR, parseKey, restoreSpans, Vault, type KeyFile } from '../src/vault.ts';

export interface Options { style?: 'token' | 'bar'; types?: PiiType[]; hide?: string[]; keep?: string[]; key?: KeyFile; output?: 'same' | 'text'; keepImages?: boolean; password?: string }
export type Job = { op: 'anonymize' | 'restore'; text?: string; file?: { name: string; bytes: Uint8Array<ArrayBuffer> }; options: Options; lanes: number };
export interface Finding { type: PiiType; replacement: string; count: number; certain: boolean }
export type Result = { text?: string; file?: { name: string; mediaType: string; bytes: Uint8Array }; findings?: Finding[]; key?: KeyFile | null; warnings?: string[]; restored?: number; unknown?: string[] };

const job = workerData as Job; const o = job.options;
const waiting = new Map<number, (r: { spans?: ModelSpan[]; error?: string }) => void>(); let next = 0;
parentPort!.on('message', ({ id, ...r }) => { waiting.get(id)?.(r); waiting.delete(id); });
const model = (chunk: string) => new Promise<ModelSpan[]>((ok, no) => { const id = next++; waiting.set(id, (r) => (r.spans ? ok(r.spans) : no(new Error(r.error)))); parentPort!.postMessage({ detect: chunk, id }); });
const toFile = () => new File([job.file!.bytes], job.file!.name);

async function anonymize(): Promise<Result> {
  const doc: Opened = job.file ? await openFile(toFile(), () => {}, o.password) : { name: '', kind: 'text', ext: '.txt', text: job.text!, notes: [], images: 0, file: new File([], '') };
  if (!doc.text.trim()) throw new Error('V dokumentu není žádný čitelný text.');
  let list = detect(doc.text, await detectInChunks(doc.text, job.lanes, model));
  const vault = new Vault(o.key); const keyOf = (type: PiiType, v: string) => vault.identity.keyOf(type, v); const forced = new Set<string>();
  for (const raw of o.hide ?? []) { const term = cleanTerm(raw); if (!term) continue; list = hideTerm(doc.text, list, term).findings; for (const f of list) { const v = doc.text.slice(f.start, f.end); if (v.toLowerCase().includes(term.toLowerCase())) forced.add(keyOf(f.type, v)); } }
  const groups = new Map<string, Finding>(); const edits: Edit[] = []; const used = new Set<string>();
  for (const f of list) {
    const value = doc.text.slice(f.start, f.end), key = keyOf(f.type, value);
    if (!forced.has(key) && (!(o.types ? o.types.includes(f.type) : f.type !== 'FIRMA') || o.keep?.some((k) => keyOf(f.type, k) === key))) continue;
    const replacement = o.style === 'bar' ? BAR : vault.token(f.type, key, value); if (replacement !== BAR) used.add(replacement);
    edits.push({ start: f.start, end: f.end, replacement });
    const g = groups.get(key); if (g) { g.count++; g.certain ||= f.sure; } else groups.set(key, { type: f.type, replacement, count: 1, certain: f.sure });
  }
  const out = await writeFile(doc, edits, { asText: o.output === 'text', dropImages: !o.keepImages });
  const rest = { findings: [...groups.values()], key: used.size ? vault.keyFile(used) : null, warnings: [...doc.notes, ...out.notes] };
  if (!job.file) return { text: await out.blob.text(), ...rest };
  return { file: { name: 'dokument-anonymni' + out.ext, mediaType: out.blob.type || 'application/octet-stream', bytes: new Uint8Array(await out.blob.arrayBuffer()) }, ...rest };
}

async function restore(): Promise<Result> {
  const key = parseKey(JSON.stringify(o.key ?? null));
  if (!job.file) { const r = restoreSpans(job.text!, key); return { text: applySpans(job.text!, r.spans), restored: r.spans.length, unknown: r.unknown }; }
  if (!/\.docx$/i.test(job.file.name)) throw new Error('Údaje umíme vrátit do textu a do souboru .docx.');
  const x = await readDocx(toFile()); const r = restoreSpans(x.plainText, key); const w = await writeRestoredDocxWithReport(x, r.spans, { restoreText: (t) => applySpans(t, restoreSpans(t, key).spans) });
  return { file: { name: 's-udaji.docx', mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: new Uint8Array(await w.blob.arrayBuffer()) }, restored: r.spans.length, unknown: r.unknown };
}

(job.op === 'restore' ? restore() : anonymize()).then((result) => parentPort!.postMessage({ result }), (e) => { const m = explain(e); parentPort!.postMessage({ failed: m === 'heslo' ? { code: 'password', message: o.password ? 'Heslo k dokumentu nesouhlasí.' : 'Dokument je chráněný heslem. Pošlete ho v options.password.' } : { code: 'unprocessable', message: m } }); });
