// node test/cli.mjs   – hromadné zpracování z příkazové řádky a hlídaná složka
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dump, present, SECRETS } from './read-output.mjs';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'anonyz-test-'));
let failed = 0;
const cli = (args, env = {}) => {
  const p = spawn(process.execPath, [here('../dist/server/cli.js'), ...args], {
    env: { ...process.env, ANONYZ_THREADS: 3, ANONYZ_INTERVAL: 200, ...env },
  });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  return {
    p,
    get out() {
      return out;
    },
    done: new Promise((ok) => p.on('close', (code) => ok({ code, out }))),
  };
};
const test = async (name, fn) => {
  const t = Date.now();
  const dir = path.join(root, name.replace(/\W+/g, '-'));
  fs.mkdirSync(path.join(dir, 'vstup'), { recursive: true });
  try {
    await fn(dir, (n, s) => {
      const f = path.join(dir, n);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, s);
      return f;
    });
    console.log(`ok   cli ${name} ${Date.now() - t} ms`);
  } catch (e) {
    failed++;
    console.log(`CHYBA cli ${name}: ${e.message.slice(0, 900)}`);
  }
};
const tree = (d) =>
  fs.existsSync(d)
    ? fs
        .readdirSync(d, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.relative(d, path.join(e.parentPath, e.name)).replaceAll('\\', '/'))
        .sort()
    : [];
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const until = async (what, fn, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (fn()) return;
  throw new Error('nestihlo se: ' + what);
};
await Promise.all([
  test('složka se vším možným', async (d) => {
    const v = path.join(d, 'vstup'),
      o = path.join(d, 'vystup');
    const all = {
      docx: 'zakerny.docx',
      xlsx: 'zakerny.xlsx',
      pdf: 'zakerny.pdf',
      eml: 'zprava.eml',
      listy: 'listy.xlsx',
    };
    for (const f of Object.values(all)) fs.copyFileSync(here('files/' + f), path.join(v, f));
    fs.mkdirSync(path.join(v, 'Spis Novák'));
    fs.copyFileSync(here('fixtures/prezentace.pptx'), path.join(v, 'Spis Novák', 'Jana Nováková.pptx'));
    fs.writeFileSync(path.join(v, 'foto.xyz'), 'x');
    fs.writeFileSync(path.join(v, 'rozbity.docx'), 'PK nic');
    fs.writeFileSync(path.join(v, '~$zamek.docx'), 'x');
    const r = await cli([v, '--vystup', o, '--nazvy', 'puvodni', '--protokol', path.join(d, 'protokol.csv')]).done;
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Hotovo: 6 z 8/);
    assert.deepEqual(tree(o), [
      'Spis X/X-anonymni.pptx',
      'listy-anonymni.xlsx',
      'zakerny-anonymni.docx',
      'zakerny-anonymni.pdf',
      'zakerny-anonymni.xlsx',
      'zprava-anonymni.txt',
    ]);
    for (const [k, f] of [
      ['docx', 'zakerny-anonymni.docx'],
      ['xlsx', 'zakerny-anonymni.xlsx'],
      ['pdf', 'zakerny-anonymni.pdf'],
      ['eml', 'zprava-anonymni.txt'],
      ['listy', 'listy-anonymni.xlsx'],
      ['pptx', 'Spis X/X-anonymni.pptx'],
    ])
      assert.deepEqual(present(await dump(fs.readFileSync(path.join(o, f))), SECRETS[k]), [], f);
    const csv = read(d, 'protokol.csv');
    assert.equal(csv.trim().split('\n').length, 9);
    assert.match(csv, /rozbity\.docx;;chyba/);
    assert.ok(!/Rozdělen|Hedvika|606 111/.test(csv), csv);
    assert.equal(fs.existsSync(path.join(v, 'zakerny.docx')), true);
  }),
  test('složka se jménem z dokumentu', async (d, put) => {
    // V názvu souboru jméno není, prozradila by ho jen složka.
    put('vstup/Spis Hedvika Brůnová/2025/smlouva.txt', 'Smlouvu podepsala Hedvika Brůnová.');
    const r = await cli([path.join(d, 'vstup'), '--vystup', path.join(d, 'v'), '--nazvy', 'puvodni']).done;
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(tree(path.join(d, 'v')), ['Spis X/2025/smlouva-anonymni.txt']);
  }),
  test('značky, klíč s heslem a pokračování', async (d, put) => {
    put('vstup/a.txt', 'Volala Jana Nováková, tel. 777 123 456.');
    const h = put('heslo.txt', 'tajne-heslo\n');
    const k = path.join(d, 'klic.json');
    const run = (from, to) =>
      cli([path.join(d, from), '--vystup', path.join(d, to), '--zpusob', 'znacka', '--klic', k, '--heslo-klice', h])
        .done;
    let r = await run('vstup', 'v1');
    assert.equal(r.code, 0, r.out);
    assert.ok(!/Novák/.test(read(k)));
    if (process.platform !== 'win32') assert.equal(fs.statSync(k).mode & 0o77, 0);
    put('vstup2/b.txt', 'Přišla Jana Nováková s Petrem Svobodou.');
    r = await run('vstup2', 'v2');
    assert.equal(r.code, 0, r.out);
    const id = (s) => s.match(/\[OSOBA_\d+\]/g);
    const a = read(d, 'v1', tree(path.join(d, 'v1'))[0]),
      b = read(d, 'v2', tree(path.join(d, 'v2'))[0]);
    assert.equal(id(a)[0], id(b)[0]);
    assert.equal(new Set(id(b)).size, 2);
    r = await cli([path.join(d, 'vstup'), '--vystup', path.join(d, 'v3'), '--klic', k]).done;
    assert.equal(r.code, 2);
    assert.match(r.out, /hesl/);
  }),
  test('společné nastavení a dokumenty ke kontrole', async (d, put) => {
    const n = put(
      'nastaveni.json',
      JSON.stringify({
        format: 'anonyz-nastaveni',
        verze: 1,
        skryt: ['Modrý leden'],
        nechat: ['Petr Svoboda'],
        vzory: [{ nazev: 'Zaměstnanec', vzor: 'ZAM-#####' }],
        druhy: { CASTKA: true },
        nahrazeni: 'popisek',
        zamceno: true,
      }),
    );
    put('vstup/a.txt', 'Projekt Modrý leden vede Petr Svoboda, ZAM-12345, za 45 000 Kč.');
    put('vstup/b.txt', 'V kartotéce je veden pod 84-5512-77-AB a píše jako honza_k85.');
    const r = await cli([
      path.join(d, 'vstup'),
      '--vystup',
      path.join(d, 'v'),
      '--nastaveni',
      n,
      '--nazvy',
      'puvodni',
      '--ke-kontrole',
      path.join(d, 'kontrola'),
    ]).done;
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(tree(path.join(d, 'kontrola')), ['b-anonymni.txt']);
    const s = read(d, 'v', 'a-anonymni.txt');
    assert.ok(/Petr Svoboda/.test(s) && !/Modrý|12345|45 000/.test(s) && /\[částka\]/.test(s), s);
  }),
  test('hlídaná složka', async (d, put) => {
    const w = cli([
      path.join(d, 'vstup'),
      '--vystup',
      path.join(d, 'v'),
      '--sledovat',
      '--hotovo',
      path.join(d, 'hotovo'),
    ]);
    await until('start', () => /Hlídám/.test(w.out));
    put('vstup/pod/a.txt', 'Jana Nováková');
    put('vstup/spatny.pdf', '%PDF nic');
    put('vstup/b.txt.part', 'Petr');
    await until('první soubory', () => tree(path.join(d, 'hotovo')).length === 2);
    assert.deepEqual(tree(path.join(d, 'hotovo')), ['nezpracovane/spatny.pdf', 'pod/a.txt']);
    // Soubor, který se teprve kopíruje, musí počkat na dokončení.
    const f = path.join(d, 'vstup/c.txt');
    for (let i = 0; i < 6; i++) {
      fs.appendFileSync(f, `Řádek ${i}: Petr Svoboda\n`);
      await new Promise((r) => setTimeout(r, 120));
    }
    await until('dopisovaný soubor', () => tree(path.join(d, 'v')).length === 2);
    assert.equal(
      read(d, 'v', tree(path.join(d, 'v'))[1])
        .trim()
        .split('\n').length,
      6,
    );
    assert.deepEqual(tree(path.join(d, 'vstup')), ['b.txt.part']);
    w.p.kill('SIGTERM');
    const r = await w.done;
    if (process.platform !== 'win32') assert.equal(r.code, 0, r.out);
  }),
  test('chybné zadání', async (d, put) => {
    const a = put('vstup/a.txt', 'Jana Nováková');
    const v = path.join(d, 'vstup'),
      o = path.join(d, 'v');
    const bad = put('spatne.json', '{"format":"anonyz-nastaveni","verze":1,"skryt":"x"}');
    for (const [args, re] of [
      [[], /Použití/],
      [[v], /Použití/],
      [[v, '--vystup', v], /různé/],
      [[v, '--vystup', o, '--zpusob', 'cary'], /zpusob/],
      [[v, '--vystup', o, '--zpusob', 'znacka'], /--klic/],
      [[v, '--vystup', o, '--sledovat'], /--hotovo/],
      [[v, '--vystup', o, '--nastaveni', bad], /Nastavení/],
      [[path.join(d, 'neni'), '--vystup', o], /neexistuje/],
      [[v, '--vystup', o, '--neco'], /neco/],
      [[v, '--vystup', path.join(a, 'x')], /nejde zapisovat/],
    ]) {
      const r = await cli(args).done;
      assert.equal(r.code, 2, args.join(' ') + r.out);
      assert.match(r.out, re);
      assert.ok(!/at file:|node:internal/.test(r.out), r.out);
    }
  }),
]);
fs.rmSync(root, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
