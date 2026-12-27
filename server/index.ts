/** Server: vydává aplikaci pro prohlížeč a s nastaveným klíčem i API. Dokumenty drží jen v paměti a nikdy je nezapisuje do logu. */
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { Job, Options, Result } from './job.ts';

const here = (f: string) => fileURLToPath(new URL(f, import.meta.url)); const env = process.env; const num = (k: string, d: number) => { const n = Number(env[k] ?? d); if (!(n > 0)) throw new Error(`${k} musí být kladné číslo`); return n; };
const PORT = num('ANONYZ_PORT', 8080), HOST = env.ANONYZ_HOST ?? '127.0.0.1', JOBS = num('ANONYZ_JOBS', 2), THREADS = num('ANONYZ_THREADS', Math.max(1, Math.min(4, availableParallelism() - 1))), TIMEOUT = num('ANONYZ_TIMEOUT', 300) * 1000, QUEUE = 20, MAX_BODY = 55 * 1024 * 1024;
const digest = (s: string) => createHash('sha256').update(s).digest();
const keys = ((env.ANONYZ_API_KEY_FILE ? fs.readFileSync(env.ANONYZ_API_KEY_FILE, 'utf8') : env.ANONYZ_API_KEY) ?? '').split(/[\s,]+/).filter(Boolean);
if (keys.some((k) => k.length < 24)) throw new Error('Klíč k API musí mít aspoň 24 znaků. Vytvoříte ho třeba příkazem: openssl rand -hex 24');
const keyDigests = keys.map(digest);
const TYPES = ['OSOBA', 'ADRESA', 'NAROZENI', 'RC', 'TELEFON', 'EMAIL', 'UCET', 'KARTA', 'DIC', 'DOKLAD', 'ID', 'DS', 'SPZ', 'SIT', 'PROFIL', 'TAJNE', 'FIRMA', 'JINE'];

class Failure extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }

// ---- vlákna s modelem, společná pro všechny dokumenty
type Ask = { text: string; done: (r: object) => void }; const asks: Ask[] = []; const idle: Worker[] = []; const busy = new Map<Worker, Ask>();
function pump() { while (asks.length && idle.length) { const w = idle.pop()!, a = asks.shift()!; busy.set(w, a); w.postMessage(a.text); } }
function startModel() {
  const w = new Worker(here('./model.js')); idle.push(w);
  w.on('message', (r) => { const a = busy.get(w); busy.delete(w); idle.push(w); a?.done(r); pump(); });
  w.on('error', () => {}); w.on('exit', () => { busy.get(w)?.done({ error: 'Rozpoznávání selhalo.' }); busy.delete(w); const i = idle.indexOf(w); if (i >= 0) idle.splice(i, 1); setTimeout(startModel, 1000); });
}

// ---- fronta dokumentů
let running = 0; const line: (() => void)[] = [];
async function process_(job: Omit<Job, 'lanes'>, gone: AbortSignal): Promise<Result> {
  if (running >= JOBS) { if (line.length >= QUEUE) throw new Failure(429, 'busy', 'Server je vytížený. Zkuste to za chvíli.'); await new Promise<void>((ok) => line.push(ok)); } else running++;
  try {
    if (gone.aborted) throw new Failure(499, 'closed', 'Klient spojení ukončil.');
    return await new Promise<Result>((ok, no) => {
      const w = new Worker(here('./job.js'), { workerData: { ...job, lanes: THREADS } satisfies Job, resourceLimits: { maxOldGenerationSizeMb: 1536 } });
      const end = (fn: () => void) => { clearTimeout(timer); gone.removeEventListener('abort', leave); void w.terminate(); fn(); };
      const leave = () => end(() => no(new Failure(499, 'closed', 'Klient spojení ukončil.')));
      const timer = setTimeout(() => end(() => no(new Failure(504, 'timeout', 'Dokument se nestihl zpracovat v časovém limitu.'))), TIMEOUT); gone.addEventListener('abort', leave);
      w.on('message', (m) => { if (m.detect !== undefined) { asks.push({ text: m.detect, done: (r) => w.postMessage({ id: m.id, ...r }) }); pump(); } else if (m.result) end(() => ok(m.result)); else end(() => no(new Failure(422, m.failed.code, m.failed.message))); });
      w.on('error', (e: NodeJS.ErrnoException) => { console.error('chyba vlákna:', e.code ?? e.name); end(() => no(new Failure(500, 'internal', 'Dokument se nepodařilo zpracovat.'))); });
    });
  } finally { const n = line.shift(); if (n) n(); else running--; }
}

// ---- HTTP
const CSP = fs.readFileSync(here('./data/csp.txt'), 'utf8').trim(); const PAGE = fs.readFileSync(here('./data/anonyz.html.gz')), ETAG = `"${createHash('sha256').update(PAGE).digest('hex').slice(0, 32)}"`; const OPENAPI = fs.readFileSync(here('./data/openapi.json'));
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
const send = (res: http.ServerResponse, status: number, body: string | Buffer, headers: http.OutgoingHttpHeaders = {}) => { if (res.destroyed) return; res.writeHead(status, { ...SAFE, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body), ...headers }); res.end(body); };

function authorize(req: http.IncomingMessage) {
  if (!keyDigests.length) throw new Failure(403, 'api-disabled', 'API je vypnuté. Správce ho zapne proměnnou ANONYZ_API_KEY nebo ANONYZ_API_KEY_FILE.');
  const got = digest(/^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? ''); let ok = false; for (const k of keyDigests) if (timingSafeEqual(k, got)) ok = true;
  if (!ok) throw new Failure(401, 'unauthorized', 'Chybí platný klíč v hlavičce Authorization: Bearer.');
}

async function readJob(req: http.IncomingMessage, op: Job['op']): Promise<Omit<Job, 'lanes'>> {
  const parts: Buffer[] = []; let size = 0; if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) throw new Failure(413, 'too-large', 'Požadavek je větší než 55 MB.');
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw new Failure(413, 'too-large', 'Požadavek je větší než 55 MB.'); parts.push(c); }
  const type = req.headers['content-type'] ?? ''; const body = Buffer.concat(parts);
  if (/^application\/json\b/i.test(type)) {
    let j; try { j = JSON.parse(body.toString()); } catch { throw new Failure(400, 'bad-request', 'Tělo požadavku není platný JSON.'); }
    if (typeof j?.text !== 'string' || !j.text.trim()) throw new Failure(400, 'bad-request', 'Chybí text.');
    return { op, text: j.text.replace(/\r\n?/g, '\n'), options: check(j.options ?? {}) };
  }
  if (/^multipart\/form-data\b/i.test(type)) {
    let form: FormData; try { form = await new Response(body, { headers: { 'content-type': type } }).formData(); } catch { throw new Failure(400, 'bad-request', 'Formulář se nepodařilo přečíst.'); }
    const f = form.get('file'), raw = form.get('options'); if (!f || typeof f === 'string') throw new Failure(400, 'bad-request', 'Chybí soubor v poli file.');
    let options; try { options = raw ? JSON.parse(typeof raw === 'string' ? raw : await (raw as File).text()) : {}; } catch { throw new Failure(400, 'bad-request', 'Pole options není platný JSON.'); }
    return { op, file: { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, options: check(options) };
  }
  throw new Failure(415, 'unsupported-media-type', 'Pošlete application/json s textem nebo multipart/form-data se souborem.');
}

/** Překlep v nastavení nesmí tiše skrýt míň, než volající čeká. Neznámé pole proto požadavek zastaví. */
function check(o: any): Options {
  const bad = (m: string) => { throw new Failure(400, 'bad-request', m); }; const strings = (v: unknown) => Array.isArray(v) && v.length <= 1000 && v.every((x) => typeof x === 'string' && x.length <= 500);
  if (!o || typeof o !== 'object' || Array.isArray(o)) bad('options musí být objekt.');
  const rules: Record<string, [(v: any) => boolean, string]> = {
    style: [(v) => v === 'token' || v === 'bar', '"token" nebo "bar"'], output: [(v) => v === 'same' || v === 'text', '"same" nebo "text"'], hide: [strings, 'seznam textů'], keep: [strings, 'seznam textů'], types: [(v) => Array.isArray(v) && v.length > 0 && v.every((x) => TYPES.includes(x)), 'seznam z hodnot ' + TYPES.join(', ')],
    keepImages: [(v) => typeof v === 'boolean', 'true nebo false'], password: [(v) => typeof v === 'string', 'text'], key: [(v) => v?.format === 'anonyz-klic' && v.znacky && typeof v.znacky === 'object' && Object.values(v.znacky).every((x) => typeof x === 'string'), 'převodní klíč z dřívější odpovědi'],
  };
  for (const [k, v] of Object.entries(o)) { const r = Object.hasOwn(rules, k) ? rules[k] : bad(`Neznámé nastavení ${k}.`)!; if (!r[0](v)) bad(`options.${k} musí být ${r[1]}.`); }
  return o;
}

const server = http.createServer(async (req, res) => {
  const path = (req.url ?? '/').split('?')[0]; const get = req.method === 'GET' || req.method === 'HEAD'; const start = Date.now(); const op = ({ '/api/v1/anonymize': 'anonymize', '/api/v1/restore': 'restore' } as Record<string, Job['op']>)[path];
  try {
    if (get && path === '/') return req.headers['if-none-match'] === ETAG ? void res.writeHead(304, { ETag: ETAG }).end() : send(res, 200, PAGE, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-cache', ETag: ETAG, 'Content-Security-Policy': CSP });
    if (get && path === '/health') return send(res, 200, JSON.stringify({ status: 'ok', api: keys.length > 0 }));
    if (get && path === '/api/v1/openapi.json') return send(res, 200, OPENAPI);
    if (!op) throw new Failure(404, 'not-found', 'Tahle adresa neexistuje.');
    if (req.method !== 'POST') throw new Failure(405, 'method-not-allowed', 'Použijte POST.');
    authorize(req); const gone = new AbortController(); res.on('close', () => { if (!res.writableEnded) gone.abort(); });
    const { file, ...rest } = await process_(await readJob(req, op), gone.signal);
    send(res, 200, JSON.stringify({ ...rest, ...(file && { file: { name: file.name, mediaType: file.mediaType, base64: Buffer.from(file.bytes).toString('base64') } }) }));
  } catch (e) {
    const f = e instanceof Failure ? e : new Failure(500, 'internal', 'Požadavek se nepodařilo zpracovat.'); if (!(e instanceof Failure)) console.error('chyba:', (e as Error)?.name);
    send(res, f.status, JSON.stringify({ error: { code: f.code, message: f.message } }), f.status === 429 ? { 'Retry-After': 10 } : f.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : { ...(!req.complete && { Connection: 'close' }) });
  }
  // Do logu jde jen výsledek a čas, nikdy obsah, název souboru ani adresa klienta.
  if (op) console.log(`${new Date().toISOString()} ${op} ${res.statusCode} ${Date.now() - start} ms`);
});
server.requestTimeout = 120_000;
if (keys.length) for (let i = 0; i < THREADS; i++) startModel();
server.listen(PORT, HOST, () => console.log(`Anonyz běží na http://${HOST}:${PORT}, API je ${keys.length ? `zapnuté (${JOBS} dokumenty najednou, ${THREADS} vlákna modelu)` : 'vypnuté'}.`));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => process.exit(0));
