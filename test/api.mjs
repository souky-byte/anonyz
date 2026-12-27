// node test/api.mjs [http://adresa klíč]   – bez parametrů si spustí vlastní server
import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import { dump, KEEP, present, SECRETS } from './read-output.mjs';
const KEY = process.argv[3] ?? 'test-' + 'k'.repeat(24); let url = process.argv[2], server, log = ''; const only = process.env.JEN; let failed = 0;
const start = async (port, env) => { const p = spawn(process.execPath, ['dist/server/index.js'], { env: { ...process.env, ANONYZ_PORT: port, ANONYZ_THREADS: 6, ANONYZ_JOBS: 4, ...env } }); p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d)); for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); return p; } catch { await new Promise((r) => setTimeout(r, 50)); } } throw new Error('server neběží: ' + log); };
if (!url) { server = await start(18941, { ANONYZ_API_KEY: KEY }); url = 'http://127.0.0.1:18941'; }
const post = async (path, body, { key = KEY, headers = {}, signal } = {}) => { const form = body instanceof FormData; const r = await fetch(url + path, { method: 'POST', signal, headers: { ...(key && { authorization: 'Bearer ' + key }), ...(!form && { 'content-type': 'application/json' }), ...headers }, body: form || typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const form = (name, bytes, options) => { const f = new FormData(); f.set('file', new Blob([bytes]), name); if (options) f.set('options', JSON.stringify(options)); return f; }; const read = (f) => fs.readFileSync(new URL('./files/' + f, import.meta.url));
const text = async (t, options) => { const r = await post('/api/v1/anonymize', { text: t, options }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; }; const bytes = (r) => Buffer.from(r.body.file.base64, 'base64');
const test = async (name, fn) => { if (only && !name.includes(only)) return; const t = Date.now(); try { await fn(); console.log(`ok   api ${name} ${Date.now() - t} ms`); } catch (e) { failed++; console.log(`CHYBA api ${name}: ${e.message.slice(0, 600)}`); } };
const T = 'Smlouvu podepsala Jana Nováková, tel. 777 123 456. S Novákovou jednal Petr Svoboda z firmy Alfa s.r.o. Projekt Modrý leden.';

await Promise.all([
  ...['docx', 'xlsx', 'pdf', 'png'].flatMap((ext) => ['token', 'bar'].map((style) => test(`soubor ${ext} ${style}`, async () => {
    const r = await post('/api/v1/anonymize', form(ext === 'png' ? 'sken.png' : 'zakerny.' + ext, read(ext === 'png' ? 'sken.png' : 'zakerny.' + ext), { style })); assert.equal(r.status, 200, JSON.stringify(r.body)); const s = await dump(bytes(r));
    assert.deepEqual(present(s, SECRETS[ext]), [], 'uniklo'); assert.deepEqual(present(s, KEEP[ext]), KEEP[ext], 'zmizelo, co mělo zůstat'); assert.match(r.body.file.name, /^dokument-anonymni\./); assert.equal(r.body.key === null, style === 'bar'); fs.mkdirSync('test/out/api', { recursive: true }); fs.writeFileSync(`test/out/api/${ext}-${style}${/\.\w+$/.exec(r.body.file.name)[0]}`, bytes(r));
  }))),
  test('text, klíč a vrácení', async () => {
    const a = await text(T); assert.ok(!/Novákov|Svobod|777 123/.test(a.text), a.text); assert.match(a.text, /Alfa s\.r\.o\./); const b = await text('Volala Jana Nováková.', { key: a.key }); const id = a.findings.find((f) => a.key.znacky[f.replacement] === 'Jana Nováková').replacement; assert.ok(b.text.includes(id), b.text);
    const back = await post('/api/v1/restore', { text: a.text.replaceAll('[', '**['), options: { key: a.key } }); assert.match(back.body.text, /podepsala \*\*Jana Nováková, tel\. \*\*777 123 456/); assert.equal(back.body.restored, 4);
  }),
  test('hide, keep, types', async () => {
    const a = await text(T, { hide: ['Modrý leden'], keep: ['Petr Svoboda'] }); assert.ok(!/Modrý|Novákov/.test(a.text) && /Petr Svoboda/.test(a.text), a.text);
    const b = await text(T, { types: ['TELEFON', 'FIRMA'] }); assert.ok(/Jana Nováková/.test(b.text) && !/777 123|Alfa/.test(b.text), b.text);
  }),
  test('vrácení do Wordu', async () => {
    const a = await post('/api/v1/anonymize', form('zakerny.docx', read('zakerny.docx'))); const b = await post('/api/v1/restore', form('x.docx', bytes(a), { key: a.body.key })); assert.equal(b.status, 200); assert.ok((await dump(bytes(b))).replace(/\s+/g, ' ').includes('Rozdělený')); assert.deepEqual(b.body.unknown, []);
  }),
  test('odmítnutí', async () => {
    const is = async (want, code, p) => { const r = await p; assert.deepEqual([r.status, r.body.error?.code], [want, code], JSON.stringify(r.body)); }; const A = '/api/v1/anonymize';
    await Promise.all([is(401, 'unauthorized', post(A, { text: T }, { key: '' })), is(401, 'unauthorized', post(A, { text: T }, { key: KEY + 'x' })), is(400, 'bad-request', post(A, '{"text":')), is(400, 'bad-request', post(A, { text: '' })), is(400, 'bad-request', post(A, { text: T, options: { hidden: ['x'] } })), is(400, 'bad-request', post(A, { text: T, options: { constructor: 1 } })), is(400, 'bad-request', post(A, { text: T, options: { types: ['JMENO'] } })), is(415, 'unsupported-media-type', post(A, 'x', { headers: { 'content-type': 'text/plain' } })), is(422, 'unprocessable', post(A, form('a.docx', 'PK nesmysl'))), is(422, 'unprocessable', post(A, form('a.pdf', '%PDF-1.7 nesmysl'))), is(422, 'unprocessable', post(A, form('a.exe', 'MZ'))), is(422, 'unprocessable', post('/api/v1/restore', { text: 'x', options: {} }))]);
    const big = await post(A, form('a.txt', Buffer.alloc(56 * 1024 * 1024, 97))).catch((e) => ({ status: 413, body: { error: { code: 'spojení' } } })); assert.equal(big.status, 413); assert.equal((await fetch(url + '/api/v1/anonymize')).status, 405); assert.equal((await fetch(url + '/data/model.onnx')).status, 404); assert.equal((await fetch(url + '/..%2f..%2fetc/passwd')).status, 404);
  }),
  test('dlouhý text (100 tisíc znaků)', async () => {
    const people = ['Matouš Krupička', 'Ludmila Švábová', 'Oldřich Pospíchal', 'Dorota Nezvalová']; const t = Array.from({ length: 850 }, (_, i) => `${i}. Dne ${1 + (i % 28)}. 3. 2025 ${people[i % 4]}, tel. ${601000000 + i * 7}, převzal(a) zásilku a potvrdil(a) stav bez závad podle bodu ${i % 9} dohody.`).join('\n');
    const a = await text(t); assert.ok(!/Krupičk|Švábov|Pospíchal|Nezvalov|\b60\d{7}\b/.test(a.text)); assert.equal(a.findings.filter((f) => f.type === 'OSOBA').length, 4);
  }),
  test('stránka a popis API', async () => { const r = await fetch(url + '/'); assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*frame-ancestors 'none'/); assert.match(await r.text(), /^<!doctype html>/); const d = await (await fetch(url + '/api/v1/openapi.json')).json(); assert.equal(d.openapi, '3.1.0'); assert.equal(r.headers.get('access-control-allow-origin'), null); }),
]);
if (server) {
  await test('zrušený požadavek a plná fronta', async () => {
    const c = new AbortController(); const long = 'Jan Novák volal. '.repeat(6000); const p = post('/api/v1/anonymize', { text: long }, { signal: c.signal }).catch(() => 'zrušeno'); setTimeout(() => c.abort(), 600); assert.equal(await p, 'zrušeno');
    const many = await Promise.all(Array.from({ length: 40 }, () => post('/api/v1/anonymize', { text: 'Jan Novák' }))); const n = (s) => many.filter((r) => r.status === s).length; assert.equal(n(200) + n(429), 40); assert.ok(n(429) > 0 && n(200) >= 20, `${n(200)}/${n(429)}`);
  });
  await test('bez klíče je API vypnuté', async () => { const p = await start(18942, { ANONYZ_API_KEY: '' }); const r = await fetch('http://127.0.0.1:18942/api/v1/anonymize', { method: 'POST', headers: { authorization: 'Bearer ' }, body: 'x' }); p.kill(); assert.equal(r.status, 403); });
  await test('log neobsahuje obsah', async () => { assert.ok(!/Novák|Svobod|777 123|zakerny|127\.0\.0\.1.*anonymize|Rozděl/.test(log), log); assert.ok(!log.includes(KEY)); });
  server.kill();
}
process.exit(failed ? 1 : 0);
