/** Server: vydává aplikaci pro prohlížeč a s nastaveným klíčem i API. Dokumenty drží jen v paměti a nikdy je nezapisuje do logu. */
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { DEFAULTS, parseSettings, settingsFile } from '../src/settings.ts';
import { checkOptions, createEngine, Failure, withSettings } from './engine.ts';
import type { Finding, Job, Op, Result } from './job.ts';

/** Chyba v nastavení se vypíše jednou větou, ne výpisem zásobníku. */
process.on('uncaughtException', (e) => {
  console.error(
    e.message.startsWith('ENOENT') || e.message.startsWith('EACCES')
      ? `Soubor nejde přečíst: ${(e as NodeJS.ErrnoException).path}`
      : e.message,
  );
  process.exit(1);
});
const here = (f: string) => fileURLToPath(new URL(f, import.meta.url));
const env = process.env;
const num = (k: string, d: number) => {
  const n = Number(env[k] || d);
  if (!(n > 0)) throw new Error(`${k} musí být kladné číslo`);
  return n;
};
const PORT = num('ANONYZ_PORT', 8080),
  HOST = env.ANONYZ_HOST ?? '127.0.0.1',
  JOBS = num('ANONYZ_JOBS', 2),
  THREADS = num('ANONYZ_THREADS', Math.max(1, Math.min(4, availableParallelism() - 1))),
  MAX_BODY = 55 * 1024 * 1024;
if (!env.ANONYZ_TLS_CERT !== !env.ANONYZ_TLS_KEY)
  throw new Error('Pro HTTPS nastavte ANONYZ_TLS_CERT i ANONYZ_TLS_KEY.');
const tls =
  env.ANONYZ_TLS_CERT || env.ANONYZ_TLS_KEY
    ? { cert: fs.readFileSync(env.ANONYZ_TLS_CERT!), key: fs.readFileSync(env.ANONYZ_TLS_KEY!) }
    : null;

// Kontrola zdraví pro Docker: node index.js --health
if (process.argv.includes('--health'))
  (tls ? https : http)
    .get(
      { host: '127.0.0.1', port: PORT, path: '/health', timeout: 2500, ...(tls && { rejectUnauthorized: false }) },
      (r) => process.exit(r.statusCode === 200 ? 0 : 1),
    )
    .on('error', () => process.exit(1))
    .on('timeout', () => process.exit(1));
else start();

function start() {
  const digest = (s: string) => createHash('sha256').update(s).digest();
  // „ucetnictvi:klíč“ pojmenuje klíč, aby bylo v logu vidět, který systém dokument poslal.
  const keys = ((env.ANONYZ_API_KEY_FILE ? fs.readFileSync(env.ANONYZ_API_KEY_FILE, 'utf8') : env.ANONYZ_API_KEY) ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((raw, i) => {
      const m = /^([\w.-]{1,40}):(.+)$/.exec(raw);
      return { name: m?.[1] ?? `klic-${i + 1}`, key: m?.[2] ?? raw };
    });
  if (keys.some((k) => k.key.length < 24))
    throw new Error('Klíč k API musí mít aspoň 24 znaků. Vytvoříte ho třeba příkazem: openssl rand -hex 24');
  const clients = keys.map((k) => ({ name: k.name, digest: digest(k.key) }));
  let settings = DEFAULTS;
  if (env.ANONYZ_SETTINGS)
    try {
      settings = parseSettings(fs.readFileSync(env.ANONYZ_SETTINGS, 'utf8'));
    } catch (e) {
      throw new Error(`Soubor ${env.ANONYZ_SETTINGS}: ${(e as Error).message}`);
    }
  const engine = clients.length
    ? createEngine({
        jobs: JOBS,
        threads: THREADS,
        timeout: num('ANONYZ_TIMEOUT', 300) * 1000,
        queue: num('ANONYZ_QUEUE', 20),
      })
    : null;

  // ---- stránka: společné nastavení je vložené přímo v ní, prohlížeč si nic dalšího nestahuje
  const CSP = fs.readFileSync(here('./data/csp.txt'), 'utf8').trim();
  let PAGE = fs.readFileSync(here('./data/anonyz.html.gz'));
  if (env.ANONYZ_SETTINGS) {
    const slot = '<script type="text/plain" id="nastaveni" data-a>';
    const html = gunzipSync(PAGE).toString();
    if (!html.includes(slot)) throw new Error('Ve stránce chybí místo pro nastavení.');
    PAGE = gzipSync(
      html.replace(slot, () => slot + settingsFile(settings).replace(/</g, '\\u003c')),
      { level: 6 },
    );
  }
  const ETAG = `"${createHash('sha256').update(PAGE).digest('hex').slice(0, 32)}"`;
  const OPENAPI = fs.readFileSync(here('./data/openapi.json'));
  const SAFE = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(tls && { 'Strict-Transport-Security': 'max-age=31536000' }),
  };
  const send = (
    res: http.ServerResponse,
    status: number,
    body: string | Buffer,
    headers: http.OutgoingHttpHeaders = {},
  ) => {
    if (res.destroyed) return;
    res.writeHead(status, {
      ...SAFE,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body),
      ...headers,
    });
    res.end(body);
  };

  function authorize(req: http.IncomingMessage): string {
    if (!clients.length)
      throw new Failure(
        403,
        'api-disabled',
        'API je vypnuté. Správce ho zapne proměnnou ANONYZ_API_KEY nebo ANONYZ_API_KEY_FILE.',
      );
    const got = digest(/^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '');
    let who = '';
    for (const c of clients) if (timingSafeEqual(c.digest, got)) who = c.name;
    if (!who) throw new Failure(401, 'unauthorized', 'Chybí platný klíč v hlavičce Authorization: Bearer.');
    return who;
  }

  async function readJob(req: http.IncomingMessage, op: Op): Promise<Omit<Job, 'lanes'>> {
    const parts: Buffer[] = [];
    let size = 0;
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY)
      throw new Failure(413, 'too-large', 'Požadavek je větší než 55 MB.');
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw new Failure(413, 'too-large', 'Požadavek je větší než 55 MB.');
      parts.push(c);
    }
    const type = req.headers['content-type'] ?? '';
    const body = Buffer.concat(parts);
    parts.length = 0;
    const options = (o: unknown) => {
      const c = checkOptions(o);
      return op === 'restore' ? c : withSettings(settings, c);
    };
    if (/^application\/json\b/i.test(type)) {
      let j;
      try {
        j = JSON.parse(body.toString());
      } catch {
        throw new Failure(400, 'bad-request', 'Tělo požadavku není platný JSON.');
      }
      if (typeof j?.text !== 'string' || !j.text.trim()) throw new Failure(400, 'bad-request', 'Chybí text.');
      return { op, text: j.text.replace(/\r\n?/g, '\n'), options: options(j.options ?? {}) };
    }
    if (/^multipart\/form-data\b/i.test(type)) {
      let form: FormData;
      try {
        form = await new Response(body, { headers: { 'content-type': type } }).formData();
      } catch {
        throw new Failure(400, 'bad-request', 'Formulář se nepodařilo přečíst.');
      }
      const f = form.get('file'),
        raw = form.get('options');
      if (!f || typeof f === 'string') throw new Failure(400, 'bad-request', 'Chybí soubor v poli file.');
      let o;
      try {
        o = raw ? JSON.parse(typeof raw === 'string' ? raw : await (raw as File).text()) : {};
      } catch {
        throw new Failure(400, 'bad-request', 'Pole options není platný JSON.');
      }
      return { op, file: { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, options: options(o) };
    }
    throw new Failure(
      415,
      'unsupported-media-type',
      'Pošlete application/json s textem nebo multipart/form-data se souborem.',
    );
  }

  // ---- metriky pro Prometheus
  const total = new Map<string, number>();
  let seconds = 0,
    done = 0;
  const found = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
  const metrics = () =>
    [
      '# TYPE anonyz_requests_total counter',
      ...[...total].map(([k, n]) => `anonyz_requests_total{${k}} ${n}`),
      '# TYPE anonyz_request_seconds summary',
      `anonyz_request_seconds_sum ${seconds.toFixed(3)}`,
      `anonyz_request_seconds_count ${done}`,
      '# TYPE anonyz_findings_total counter',
      ...[...found].map(([k, n]) => `anonyz_findings_total{type="${k}"} ${n}`),
      '# TYPE anonyz_running gauge',
      `anonyz_running ${engine?.running ?? 0}`,
      '# TYPE anonyz_queue gauge',
      `anonyz_queue ${engine?.waiting ?? 0}`,
      '# TYPE anonyz_model_threads_ready gauge',
      `anonyz_model_threads_ready ${engine?.ready ?? 0}`,
      '',
    ].join('\n');

  const OPS: Record<string, Op> = {
    '/api/v1/anonymize': 'anonymize',
    '/api/v1/detect': 'detect',
    '/api/v1/restore': 'restore',
  };
  const handler = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const [path, query = ''] = (req.url ?? '/').split('?');
    const get = req.method === 'GET' || req.method === 'HEAD';
    const begin = Date.now();
    const op = Object.hasOwn(OPS, path) ? OPS[path] : undefined;
    let who = '',
      kind = '',
      bytes = 0,
      result: Result | undefined,
      release: (() => void) | undefined,
      status = 0;
    try {
      if (get && path === '/')
        return req.headers['if-none-match'] === ETAG
          ? void res.writeHead(304, { ETag: ETAG }).end()
          : send(res, 200, PAGE, {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Encoding': 'gzip',
              'Cache-Control': 'no-cache',
              ETag: ETAG,
              'Content-Security-Policy': CSP,
            });
      if (get && path === '/health') return send(res, 200, JSON.stringify({ status: 'ok', api: clients.length > 0 }));
      if (get && path === '/ready') {
        const ok = !engine || (engine.ready > 0 && !stopping);
        return send(res, ok ? 200 : 503, JSON.stringify({ ready: ok }));
      }
      if (get && path === '/metrics' && env.ANONYZ_METRICS === '1')
        return send(res, 200, metrics(), { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
      if (get && path === '/api/v1/openapi.json') return send(res, 200, OPENAPI);
      if (!op) throw new Failure(404, 'not-found', 'Tahle adresa neexistuje.');
      if (req.method !== 'POST') throw new Failure(405, 'method-not-allowed', 'Použijte POST.');
      who = authorize(req);
      const download = new URLSearchParams(query).get('download') === '1';
      const gone = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) gone.abort();
      });
      if (stopping) throw new Failure(503, 'stopping', 'Server se vypíná. Zkuste to za chvíli znovu.');
      release = engine!.enter();
      const job = await readJob(req, op);
      kind = job.file ? (/\.(\w{1,5})$/.exec(job.file.name)?.[1].toLowerCase() ?? '?') : 'json';
      bytes = job.file?.bytes.length ?? job.text!.length;
      if (download && (!job.file || op === 'detect'))
        throw new Failure(400, 'bad-request', 'Parametr download=1 je jen pro soubory.');
      // Značky by bez převodního klíče nešlo vrátit a klíč do hlaviček nepatří, proto download počítá s nevratným nahrazením.
      if (download && op === 'anonymize' && (job.options.style ?? 'token') === 'token')
        throw new Failure(
          400,
          'bad-request',
          'Parametr download=1 nevrací převodní klíč. Přidejte options.style "bar" nebo "label", nebo použijte odpověď JSON.',
        );
      result = await engine!.run(job, gone.signal);
      const { file, ...rest } = result;
      if (download)
        return send(res, 200, Buffer.from(file!.bytes), {
          'Content-Type': file!.mediaType,
          'Content-Disposition': `attachment; filename="${file!.name.normalize('NFD').replace(/[^\x20-\x7e]|["\\]/g, '')}"; filename*=UTF-8''${encodeURIComponent(file!.name)}`,
          'X-Anonyz-Uncertain': (rest.findings as Finding[] | undefined)?.filter((f) => !f.certain).length ?? 0,
          'X-Anonyz-Warnings': rest.warnings?.length ?? 0,
        });
      send(
        res,
        200,
        JSON.stringify({
          ...rest,
          ...(file && {
            file: { name: file.name, mediaType: file.mediaType, base64: Buffer.from(file.bytes).toString('base64') },
          }),
        }),
      );
    } catch (e) {
      const f = e instanceof Failure ? e : new Failure(500, 'internal', 'Požadavek se nepodařilo zpracovat.');
      if (!(e instanceof Failure)) console.error('chyba:', (e as Error)?.name);
      status = f.status;
      send(
        res,
        f.status,
        JSON.stringify({ error: { code: f.code, message: f.message } }),
        f.status === 429 || f.status === 503
          ? { 'Retry-After': 10, ...(f.status === 503 && { Connection: 'close' }) }
          : f.status === 401
            ? { 'WWW-Authenticate': 'Bearer' }
            : { ...(!req.complete && { Connection: 'close' }) },
      );
    } finally {
      release?.();
      // Do logu jde jen kdo, co, kdy a s jakým výsledkem. Nikdy obsah, název souboru ani adresa klienta.
      if (op) {
        status ||= res.statusCode;
        const ms = Date.now() - begin;
        const counts: Record<string, number> = {};
        let uncertain = 0;
        if (op !== 'restore')
          for (const f of result?.findings ?? []) {
            counts[f.type] = (counts[f.type] ?? 0) + ('count' in f ? f.count : 1);
            if (!f.certain) uncertain++;
          }
        bump(total, `op="${op}",status="${status}"`);
        if (result) {
          seconds += ms / 1000;
          done++;
          for (const [t, n] of Object.entries(counts)) bump(found, t, n);
        }
        console.log(
          env.ANONYZ_LOG === 'json'
            ? JSON.stringify({
                time: new Date().toISOString(),
                op,
                status,
                ms,
                client: who || null,
                ...(kind && { kind, bytes }),
                ...(result && { findings: counts, uncertain }),
              })
            : `${new Date().toISOString()} ${op} ${status} ${ms} ms${who ? ' ' + who : ''}${kind ? ' ' + kind : ''}`,
        );
      }
    }
  };
  const server = tls ? https.createServer({ ...tls, minVersion: 'TLSv1.2' }, handler) : http.createServer(handler);
  server.requestTimeout = 120_000;
  server.on('error', (e: NodeJS.ErrnoException) => {
    console.error(
      e.code === 'EADDRINUSE'
        ? `Port ${PORT} už používá jiný program. Zvolte jiný v ANONYZ_PORT.`
        : `Server se nespustil: ${e.message}`,
    );
    process.exit(1);
  });
  server.listen(PORT, HOST, () =>
    console.log(
      `Anonyz běží na ${tls ? 'https' : 'http'}://${HOST}:${PORT}, API je ${clients.length ? `zapnuté (${JOBS} dokumenty najednou, ${THREADS} vlákna modelu)` : 'vypnuté'}${env.ANONYZ_SETTINGS ? ', platí společné nastavení' : ''}.`,
    ),
  );
  // Rozdělané dokumenty se při vypínání dokončí, nejdéle 25 vteřin.
  let stopping = false;
  for (const s of ['SIGTERM', 'SIGINT'] as const)
    process.on(s, () => {
      if (stopping || !engine?.running) process.exit(0);
      stopping = true;
      server.close();
      setTimeout(() => process.exit(0), 25_000);
      setInterval(() => {
        if (!engine.running) setTimeout(() => process.exit(0), 200);
      }, 100);
    });
}
