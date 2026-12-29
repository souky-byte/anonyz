// node test/api.mjs [http://adresa klíč]   – bez parametrů si spustí vlastní server
import JSZip from 'jszip';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { dump, KEEP, present, SECRETS } from './read-output.mjs';
const KEY = process.argv[3] ?? 'test-' + 'k'.repeat(24);
let url = process.argv[2],
  server,
  log = '';
const only = process.env.JEN;
let failed = 0;
const start = async (port, env) => {
  const p = spawn(process.execPath, ['dist/server/index.js'], {
    env: { ...process.env, ANONYZ_PORT: port, ANONYZ_THREADS: 6, ANONYZ_JOBS: 4, ...env },
  });
  p.stdout.on('data', (d) => (log += d));
  p.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/health`);
      return p;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error('server neběží: ' + log);
};
if (!url) {
  server = await start(18941, { ANONYZ_API_KEY: KEY });
  url = 'http://127.0.0.1:18941';
}
const post = async (path, body, { key = KEY, headers = {}, signal } = {}) => {
  const form = body instanceof FormData;
  const r = await fetch(url + path, {
    method: 'POST',
    signal,
    headers: {
      ...(key && { authorization: 'Bearer ' + key }),
      ...(!form && { 'content-type': 'application/json' }),
      ...headers,
    },
    body: form || typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const form = (name, bytes, options) => {
  const f = new FormData();
  f.set('file', new Blob([bytes]), name);
  if (options) f.set('options', JSON.stringify(options));
  return f;
};
const read = (f) => fs.readFileSync(new URL('./files/' + f, import.meta.url));
const text = async (t, options) => {
  const r = await post('/api/v1/anonymize', { text: t, options });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const bytes = (r) => Buffer.from(r.body.file.base64, 'base64');
// Fronta serveru pojme 20 požadavků, víc než 8 testů naráz by ji zaplnilo.
let free = 8;
const line = [];
const turn = async () => {
  if (free > 0) free--;
  else await new Promise((ok) => line.push(ok));
};
const leave = () => {
  const n = line.shift();
  if (n) n();
  else free++;
};
const run = async (name, fn) => {
  if (only && !name.includes(only)) return;
  const t = Date.now();
  try {
    await fn();
    console.log(`ok   api ${name} ${Date.now() - t} ms`);
  } catch (e) {
    failed++;
    console.log(`CHYBA api ${name}: ${e.message.slice(0, 600)}`);
  }
};
const test = async (name, fn) => {
  await turn();
  try {
    await run(name, fn);
  } finally {
    leave();
  }
};
const T =
  'Smlouvu podepsala Jana Nováková, tel. 777 123 456. S Novákovou jednal Petr Svoboda z firmy Alfa s.r.o. Projekt Modrý leden.';

await Promise.all([
  ...['docx', 'xlsx', 'pdf', 'png'].flatMap((ext) =>
    ['token', 'bar'].map((style) =>
      test(`soubor ${ext} ${style}`, async () => {
        const r = await post(
          '/api/v1/anonymize',
          form(ext === 'png' ? 'sken.png' : 'zakerny.' + ext, read(ext === 'png' ? 'sken.png' : 'zakerny.' + ext), {
            style,
          }),
        );
        assert.equal(r.status, 200, JSON.stringify(r.body));
        const s = await dump(bytes(r));
        assert.deepEqual(present(s, SECRETS[ext]), [], 'uniklo');
        assert.deepEqual(present(s, KEEP[ext]), KEEP[ext], 'zmizelo, co mělo zůstat');
        assert.match(r.body.file.name, /^dokument-anonymni\./);
        assert.equal(r.body.key === null, style === 'bar');
        fs.mkdirSync('test/out/api', { recursive: true });
        fs.writeFileSync(`test/out/api/${ext}-${style}${/\.\w+$/.exec(r.body.file.name)[0]}`, bytes(r));
      }),
    ),
  ),
  ...[
    ['odt', 'fixtures/zakerny.odt'],
    ['ods', 'fixtures/zakerny.ods'],
    ['doc', 'fixtures/zakerny.doc'],
    ['rtf', 'fixtures/zakerny.rtf'],
    ['pptx', 'fixtures/prezentace.pptx'],
    ['vzorce', 'fixtures/vzorce.xlsx'],
    ['vzorce', 'fixtures/vzorce.ods'],
    ['listy', 'files/listy.xlsx'],
    ['deleni', 'files/deleni.pdf'],
    ['eml', 'files/zprava.eml'],
    ['html', 'files/stranka.html'],
    ['csv', 'files/export.csv'],
  ].map(([k, f]) =>
    test(`soubor ${f} label`, async () => {
      const r = await post(
        '/api/v1/anonymize',
        form('Jana Nováková.' + f.split('.')[1], fs.readFileSync(new URL('./' + f, import.meta.url)), {
          style: 'label',
          fileName: 'original',
        }),
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const s = await dump(bytes(r));
      fs.mkdirSync('test/out/api', { recursive: true });
      fs.writeFileSync('test/out/api/' + k + '-label' + /\.\w+$/.exec(r.body.file.name)[0], bytes(r));
      assert.deepEqual(present(s, SECRETS[k]), [], 'uniklo');
      assert.deepEqual(present(s, KEEP[k]), KEEP[k], 'zmizelo, co mělo zůstat');
      assert.match(r.body.file.name, /^X-anonymni\./);
      assert.equal(r.body.key, null);
      assert.match(s, /\[(?:jméno|telefon)\]/);
    }),
  ),
  test('hledání bez nahrazení', async () => {
    const r = await post('/api/v1/detect', { text: T + ' Cena 5 000 Kč.' });
    assert.equal(r.status, 200);
    for (const f of r.body.findings) assert.equal(r.body.text.slice(f.start, f.end), f.value);
    assert.ok(r.body.findings.some((f) => f.type === 'OSOBA' && f.hidden && f.value === 'Jana Nováková'));
    assert.ok(r.body.findings.some((f) => f.type === 'CASTKA' && !f.hidden));
  }),
  test('stažení souboru', async () => {
    const get = (options) =>
      fetch(url + '/api/v1/anonymize?download=1', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + KEY },
        body: form('zakerny.pdf', read('zakerny.pdf'), options),
      });
    const r = await get({ style: 'bar' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/pdf');
    assert.match(r.headers.get('content-disposition'), /filename="dokument-anonymni\.pdf"/);
    assert.match(r.headers.get('x-anonyz-uncertain'), /^\d+$/);
    assert.deepEqual(present(await dump(Buffer.from(await r.arrayBuffer())), SECRETS.pdf), []);
    assert.equal((await get({ style: 'token' })).status, 400);
  }),
  test('vzory a čísla v buňkách', async () => {
    const a = await text('Kód ZAM-12345 a spis 77/AB/2024.', {
      style: 'label',
      patterns: [
        { name: 'Zaměstnanec', pattern: 'ZAM-#####' },
        { name: 'Spis', pattern: '/\\d+\\/[A-Z]+\\/\\d{4}/' },
      ],
    });
    assert.ok(!/12345|77\/AB/.test(a.text), a.text);
    const r = await post('/api/v1/anonymize', form('a.xlsx', read('listy.xlsx'), { removeNumbers: true }));
    // Čísla ve značkách jsou náhodná a mohla by se s hledanými shodovat.
    const s = await dump(bytes(r));
    assert.deepEqual(present(s.replace(/\[[A-Z]+_\d+\]/g, ''), ['31000', '312', '160']), [], s);
    const b = await post('/api/v1/anonymize', { text: 'x', options: { patterns: [{ name: 'a', pattern: '/(/' }] } });
    assert.equal(b.status, 400);
  }),
  ...['xlsx', 'ods'].map((ext) =>
    test(`všechna čísla pryč i s daty a vzorci: ${ext}`, async () => {
      const src = fs.readFileSync(new URL(`./fixtures/vzorce.${ext}`, import.meta.url));
      // Bez skrývání osobních údajů, aby bylo vidět, že data a čísla mizí sama.
      const options = { removeNumbers: true, types: ['EMAIL'], style: 'bar' };
      const numbers = /41250|4125|8053050008|29285|1980-03-05|5\. ?3\. ?1980/;
      assert.match(await dump(src), numbers);
      const z = await JSZip.loadAsync(src);
      if (ext === 'xlsx') {
        // Datum zapsané přímo v buňce, tak ho ukládá třeba Google Tabulky nebo openpyxl
        const n = 'xl/worksheets/sheet1.xml';
        const x = await z.file(n).async('string');
        z.file(n, x.replace('</sheetData>', '<row r="99"><c r="A99" t="d"><v>1980-03-05</v></c></row></sheetData>'));
      }
      const file = await z.generateAsync({ type: 'nodebuffer' });
      const r = await post('/api/v1/anonymize', form('a.' + ext, file, options));
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const s = await dump(bytes(r));
      assert.ok(!numbers.test(s), numbers.exec(s)?.[0]);
      const main = ext === 'ods' ? 'content.xml' : 'xl/worksheets/sheet1.xml';
      const x = await (await JSZip.loadAsync(bytes(r))).file(main).async('string');
      assert.ok(!/<f[ >]|table:formula|office:date-value/.test(x), 'vzorec nebo datum');
      assert.match(s, /Listová/);
      const t = await post('/api/v1/anonymize', form('a.' + ext, file, { ...options, output: 'text' }));
      assert.equal(t.status, 200, JSON.stringify(t.body));
      const plain = t.body.text ?? bytes(t).toString('utf8');
      assert.ok(/Listová/.test(plain) && !numbers.test(plain), plain);
    }),
  ),
  test('JSON zůstane platný', async () => {
    const src = { jmeno: 'Jana Nováková', mail: 'jana@firma.cz', telefon: 777123456, stav: [true, null, 7] };
    const raw = JSON.stringify(src).replaceAll('á', '\\u00e1').replace('@', '\\u0040');
    const r = await post('/api/v1/anonymize', form('a.json', Buffer.from(raw)));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const o = JSON.parse(bytes(r).toString('utf8'));
    assert.match(o.jmeno, /^\[OSOBA_\d+\]$/);
    assert.match(o.mail, /^\[EMAIL_\d+\]$/);
    assert.match(String(o.telefon), /^\[TELEFON_\d+\]$/);
    assert.deepEqual(o.stav, src.stav);
  }),
  test('podobné e-maily se vrátí přesně', async () => {
    const t = 'Pište na jan.1@firma.cz, jan1@firma.cz nebo jan-1@firma.cz.';
    const a = await text(t);
    assert.equal(new Set(a.text.match(/EMAIL_\d+/g)).size, 3, a.text);
    const b = await post('/api/v1/restore', { text: a.text, options: { key: a.key } });
    assert.equal(b.body.text, t);
  }),
  test('sloupce tabulky bez adres buněk', async () => {
    // Adresa buňky je v .xlsx nepovinná, některé programy ji nezapisují
    const z = await JSZip.loadAsync(read('listy.xlsx'));
    const c = (t) => `<c t="inlineStr"><is><t>${t}</t></is></c>`;
    const n = 'xl/worksheets/sheet3.xml';
    z.file(
      n,
      (await z.file(n).async('string')).replace(
        /<sheetData>.*<\/sheetData>/s,
        `<sheetData>${[
          ['Příjmení', 'Telefon', 'Poznámka'],
          ['Zlámal', '607 111 222', 'platí včas'],
        ]
          .map((r) => `<row>${r.map(c).join('')}</row>`)
          .join('')}</sheetData>`,
      ),
    );
    const r = await post(
      '/api/v1/anonymize',
      form('a.xlsx', await z.generateAsync({ type: 'nodebuffer' }), { style: 'label' }),
    );
    const x = await (await JSZip.loadAsync(bytes(r))).file(n).async('string');
    assert.deepEqual(
      [...x.matchAll(/<t[^>]*>([^<]*)/g)].map((m) => m[1]),
      ['Příjmení', 'Telefon', 'Poznámka', '[jméno]', '[telefon]', 'platí včas'],
    );
  }),
  test('text, klíč a vrácení', async () => {
    const a = await text(T);
    assert.ok(!/Novákov|Svobod|777 123/.test(a.text), a.text);
    assert.match(a.text, /Alfa s\.r\.o\./);
    const b = await text('Volala Jana Nováková.', { key: a.key });
    const id = a.findings.find((f) => a.key.znacky[f.replacement] === 'Jana Nováková').replacement;
    assert.ok(b.text.includes(id), b.text);
    const back = await post('/api/v1/restore', { text: a.text.replaceAll('[', '**['), options: { key: a.key } });
    assert.match(back.body.text, /podepsala \*\*Jana Nováková, tel\. \*\*777 123 456/);
    assert.equal(back.body.restored, 4);
  }),
  test('hide, keep, types', async () => {
    const a = await text(T, { hide: ['Modrý leden'], keep: ['Petr Svoboda'] });
    assert.ok(!/Modrý|Novákov/.test(a.text) && /Petr Svoboda/.test(a.text), a.text);
    const c = await text('Projekt Leden běží. Projekt Únor také. Leden byl teplý.', {
      hide: ['Projekt Leden'],
      style: 'label',
    });
    assert.equal(c.text, '[skryto] běží. Projekt Únor také. Leden byl teplý.');
    const b = await text(T, { types: ['TELEFON', 'FIRMA'] });
    assert.ok(/Jana Nováková/.test(b.text) && !/777 123|Alfa/.test(b.text), b.text);
  }),
  test('vrácení do Wordu', async () => {
    const a = await post('/api/v1/anonymize', form('zakerny.docx', read('zakerny.docx')));
    const b = await post('/api/v1/restore', form('x.docx', bytes(a), { key: a.body.key }));
    assert.equal(b.status, 200);
    assert.ok((await dump(bytes(b))).replace(/\s+/g, ' ').includes('Rozdělený'));
    assert.deepEqual(b.body.unknown, []);
  }),
  test('odmítnutí', async () => {
    const is = async (want, code, p) => {
      const r = await p;
      assert.deepEqual([r.status, r.body.error?.code], [want, code], JSON.stringify(r.body));
    };
    const A = '/api/v1/anonymize';
    await Promise.all([
      is(401, 'unauthorized', post(A, { text: T }, { key: '' })),
      is(401, 'unauthorized', post(A, { text: T }, { key: KEY + 'x' })),
      is(400, 'bad-request', post(A, '{"text":')),
      is(400, 'bad-request', post(A, { text: '' })),
      is(400, 'bad-request', post(A, { text: T, options: { hidden: ['x'] } })),
      is(400, 'bad-request', post(A, { text: T, options: { constructor: 1 } })),
      is(400, 'bad-request', post(A, { text: T, options: { types: ['JMENO'] } })),
      is(415, 'unsupported-media-type', post(A, 'x', { headers: { 'content-type': 'text/plain' } })),
      is(422, 'unprocessable', post(A, form('a.docx', 'PK nesmysl'))),
      is(422, 'unprocessable', post(A, form('a.pdf', '%PDF-1.7 nesmysl'))),
      is(422, 'unprocessable', post(A, form('a.exe', 'MZ'))),
      is(422, 'unprocessable', post('/api/v1/restore', { text: 'x', options: {} })),
    ]);
    const big = await post(A, form('a.txt', Buffer.alloc(56 * 1024 * 1024, 97))).catch((e) => ({
      status: 413,
      body: { error: { code: 'spojení' } },
    }));
    assert.equal(big.status, 413);
    assert.equal((await fetch(url + '/api/v1/anonymize')).status, 405);
    assert.equal((await fetch(url + '/data/model.onnx')).status, 404);
    assert.equal((await fetch(url + '/..%2f..%2fetc/passwd')).status, 404);
  }),
  test('dlouhý text (100 tisíc znaků)', async () => {
    const people = ['Matouš Krupička', 'Ludmila Švábová', 'Oldřich Pospíchal', 'Dorota Nezvalová'];
    const t = Array.from(
      { length: 850 },
      (_, i) =>
        `${i}. Dne ${1 + (i % 28)}. 3. 2025 ${people[i % 4]}, tel. ${601000000 + i * 7}, převzal(a) zásilku a potvrdil(a) stav bez závad podle bodu ${i % 9} dohody.`,
    ).join('\n');
    const a = await text(t);
    assert.ok(!/Krupičk|Švábov|Pospíchal|Nezvalov|\b60\d{7}\b/.test(a.text));
    assert.equal(a.findings.filter((f) => f.type === 'OSOBA').length, 4);
  }),
  test('stránka a popis API', async () => {
    const r = await fetch(url + '/');
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*frame-ancestors 'none'/);
    assert.match(await r.text(), /^<!doctype html>/);
    const d = await (await fetch(url + '/api/v1/openapi.json')).json();
    assert.equal(d.openapi, '3.1.0');
    assert.equal(r.headers.get('access-control-allow-origin'), null);
  }),
]);
if (server) {
  await test('zrušený požadavek a plná fronta', async () => {
    const c = new AbortController();
    const long = 'Jan Novák volal. '.repeat(6000);
    const p = post('/api/v1/anonymize', { text: long }, { signal: c.signal }).catch(() => 'zrušeno');
    setTimeout(() => c.abort(), 600);
    assert.equal(await p, 'zrušeno');
    const many = await Promise.all(Array.from({ length: 40 }, () => post('/api/v1/anonymize', { text: 'Jan Novák' })));
    const n = (s) => many.filter((r) => r.status === s).length;
    assert.equal(n(200) + n(429), 40);
    assert.ok(n(429) > 0 && n(200) >= 20, `${n(200)}/${n(429)}`);
  });
  await test('kdo odejde z fronty, uvolní místo', async () => {
    const p = await start(18947, {
      ANONYZ_API_KEY: KEY,
      ANONYZ_THREADS: 1,
      ANONYZ_JOBS: 1,
      ANONYZ_QUEUE: 2,
      ANONYZ_METRICS: 1,
    });
    const at = 'http://127.0.0.1:18947';
    const send = (t, signal) =>
      fetch(at + '/api/v1/detect', {
        method: 'POST',
        signal,
        headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ text: t }),
      }).then(
        (r) => r.status,
        () => 0,
      );
    const waiting = async (n) => {
      for (const end = Date.now() + 5000; Date.now() < end; await new Promise((r) => setTimeout(r, 20)))
        if ((await (await fetch(at + '/metrics')).text()).includes(`anonyz_queue ${n}\n`)) return;
      throw new Error(`ve frontě nejsou ${n}`);
    };
    try {
      for (const end = Date.now() + 15000; Date.now() < end; await new Promise((r) => setTimeout(r, 50)))
        if ((await fetch(at + '/ready')).ok) break;
      const c = new AbortController(),
        first = new AbortController();
      const long = send('Jan Novák volal. '.repeat(20000), first.signal);
      await new Promise((r) => setTimeout(r, 200));
      const two = [send('Jan', c.signal), send('Jan', c.signal)];
      await waiting(2);
      assert.equal(await send('Jan'), 429);
      c.abort();
      await Promise.all(two);
      await waiting(0);
      const next = send('Jan Novák');
      await waiting(1);
      first.abort();
      await long;
      assert.equal(await next, 200);
    } finally {
      p.kill('SIGKILL');
    }
  });
  const stop = (p, sig = 'SIGTERM') =>
    new Promise((ok) => {
      p.on('close', ok);
      p.kill(sig);
    });
  await Promise.all([
    test('společné nastavení, jména klíčů, log a metriky', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anonyz-api-'));
      const set = path.join(dir, 'nastaveni.json'),
        keys = path.join(dir, 'klice');
      fs.writeFileSync(
        set,
        JSON.stringify({
          format: 'anonyz-nastaveni',
          verze: 1,
          skryt: ['Modrý leden'],
          nahrazeni: 'pruh',
          organizace: 'Obec </script> Lhotka',
          zamceno: true,
        }),
      );
      fs.writeFileSync(keys, `ucetni:${'u'.repeat(30)}\npersonalni:${'p'.repeat(30)}\n`);
      let l = '';
      const p = await start(18943, {
        ANONYZ_API_KEY: '',
        ANONYZ_API_KEY_FILE: keys,
        ANONYZ_SETTINGS: set,
        ANONYZ_METRICS: 1,
        ANONYZ_LOG: 'json',
        ANONYZ_THREADS: 2,
      });
      p.stdout.on('data', (d) => (l += d));
      const base = 'http://127.0.0.1:18943';
      try {
        for (let i = 0; i < 100 && (await fetch(base + '/ready')).status !== 200; i++)
          await new Promise((r) => setTimeout(r, 100));
        assert.equal((await fetch(base + '/ready')).status, 200);
        const send = async (key, body) => {
          const r = await fetch(base + '/api/v1/anonymize', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
            body: JSON.stringify(body),
          });
          return { status: r.status, body: await r.json() };
        };
        const a = await send('p'.repeat(30), { text: T });
        assert.equal(a.status, 200, JSON.stringify(a));
        assert.ok(!/Modrý|Novák/.test(a.body.text) && a.body.key === null, a.body.text);
        const b = await send('u'.repeat(30), { text: T, options: { keep: ['Jana Nováková'] } });
        assert.deepEqual([b.status, b.body.error.code], [403, 'locked']);
        const page = await (await fetch(base + '/')).text();
        assert.match(page, /id="nastaveni" data-a>\{[\s\S]{0,900}Obec \\u003c\/script> Lhotka/);
        const m = await (await fetch(base + '/metrics')).text();
        assert.match(m, /anonyz_requests_total\{op="anonymize",status="200"\} 1/);
        assert.match(m, /anonyz_findings_total\{type="OSOBA"\} 3/);
        const row = l
          .split('\n')
          .filter((x) => x.startsWith('{'))
          .map((x) => JSON.parse(x));
        assert.deepEqual(
          row.map((r) => [r.client, r.status]),
          [
            ['personalni', 200],
            ['ucetni', 403],
          ],
        );
        assert.ok(!/Novák|Modrý|uuuu|pppp/.test(l), l);
      } finally {
        await stop(p);
        fs.rmSync(dir, { recursive: true });
      }
    }),
    test('HTTPS a kontrola zdraví', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anonyz-tls-'));
      const f = (n) => path.join(dir, n);
      if (
        spawnSync('openssl', [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          f('k.pem'),
          '-out',
          f('c.pem'),
          '-days',
          '2',
          '-subj',
          '/CN=localhost',
        ]).status !== 0
      )
        return console.log('     api HTTPS přeskočeno, chybí openssl');
      const env = { ANONYZ_API_KEY: '', ANONYZ_TLS_CERT: f('c.pem'), ANONYZ_TLS_KEY: f('k.pem'), ANONYZ_PORT: 18944 };
      const p = spawn(process.execPath, ['dist/server/index.js'], { env: { ...process.env, ...env } });
      const health = (e) =>
        spawnSync(process.execPath, ['dist/server/index.js', '--health'], { env: { ...process.env, ...e } }).status;
      try {
        let ok = 1;
        for (let i = 0; i < 20 && ok; i++) ok = health(env);
        assert.equal(ok, 0);
        assert.equal(health({ ANONYZ_PORT: 18999 }), 1);
        const r = await new Promise((yes, no) =>
          https
            .get({ port: 18944, rejectUnauthorized: false }, (x) => {
              x.resume();
              yes(x);
            })
            .on('error', no),
        );
        assert.equal(r.statusCode, 200);
        assert.match(r.headers['strict-transport-security'], /max-age/);
      } finally {
        await stop(p);
        fs.rmSync(dir, { recursive: true });
      }
    }),
    test('vypnutí dokončí rozdělaný dokument', async () => {
      if (process.platform === 'win32') return;
      const p = await start(18945, { ANONYZ_API_KEY: KEY, ANONYZ_THREADS: 2 });
      const r = fetch('http://127.0.0.1:18945/api/v1/anonymize', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Jan Novák volal Petru Svobodovi. '.repeat(150) }),
      });
      await new Promise((ok) => setTimeout(ok, 700));
      const gone = stop(p);
      const x = await r;
      assert.equal(x.status, 200);
      assert.ok(!/Novák/.test((await x.json()).text));
      await gone;
    }),
    test('chybné spuštění se vysvětlí', async () => {
      for (const [env, re] of [
        [{ ANONYZ_API_KEY: 'kratky' }, /24 znaků/],
        [{ ANONYZ_SETTINGS: 'package.json' }, /package\.json/],
        [{ ANONYZ_SETTINGS: '/neni' }, /neni/],
        [{ ANONYZ_PORT: 'x' }, /ANONYZ_PORT/],
        [{ ANONYZ_TLS_CERT: '/neni.pem' }, /ANONYZ_TLS_KEY/],
      ]) {
        const r = spawnSync(process.execPath, ['dist/server/index.js'], {
          env: { ...process.env, ANONYZ_API_KEY: '', ANONYZ_PORT: 18946, ...env },
          timeout: 8000,
        });
        const out = String(r.stderr);
        assert.equal(r.status, 1, JSON.stringify(env) + out);
        assert.match(out, re);
        assert.ok(!/^\s+at /m.test(out), out);
      }
    }),
  ]);
  await test('bez klíče je API vypnuté', async () => {
    const p = await start(18942, { ANONYZ_API_KEY: '' });
    const r = await fetch('http://127.0.0.1:18942/api/v1/anonymize', {
      method: 'POST',
      headers: { authorization: 'Bearer ' },
      body: 'x',
    });
    p.kill();
    assert.equal(r.status, 403);
  });
  await test('log neobsahuje obsah', async () => {
    assert.ok(!/Novák|Svobod|777 123|zakerny|127\.0\.0\.1.*anonymize|Rozděl/.test(log), log);
    assert.ok(!log.includes(KEY));
  });
  server.kill();
}
process.exit(failed ? 1 : 0);
