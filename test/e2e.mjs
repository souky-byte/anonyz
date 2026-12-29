// node test/e2e.mjs [chromium|firefox|webkit] [file|http://adresa]   – průchod celou aplikací bez sítě
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as pw from 'playwright';
import JSZip from 'jszip';
import { PDFDocument } from '@cantoo/pdf-lib';
import { dump, KEEP, present, SECRETS } from './read-output.mjs';
const [, , name = 'chromium', target = 'file'] = process.argv;
const dir = fileURLToPath(new URL('./files/', import.meta.url));
const outDir = fileURLToPath(new URL(`./out/${name}/`, import.meta.url));
fs.mkdirSync(outDir, { recursive: true });
const url = target === 'file' ? pathToFileURL(path.resolve('dist/anonyz.html')).href : target;
let failed = 0;
const reqs = [],
  errors = [];
// Každý test má vlastní prohlížeč: Firefox posílá klávesy z testu jen jednomu aktivnímu oknu.
const fresh = async () => {
  const b = await pw[name].launch({ args: process.env.ARGY?.split('|') });
  const c = await b.newContext({ acceptDownloads: true });
  const p = await c.newPage();
  p.setDefaultTimeout(8000);
  p.setDefaultNavigationTimeout(30000);
  /* 31 MB na pomalém stroji */ p.on('request', (r) => {
    if (!/^(blob|data):/.test(r.url()) && r.url() !== url) reqs.push(r.url());
  });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('dialog', (d) => d.accept());
  await p.goto(url);
  await p.waitForSelector('#soubory', { state: 'attached' });
  if (target === 'file') await c.setOffline(true);
  return p;
};
const only = process.env.JEN;
// Kolik prohlížečů smí běžet naráz. Na slabém stroji by se jinak navzájem zdržely přes časový limit.
let free = Number(process.env.SOUBEZNE ?? 6);
const line = [];
const test = async (title, fn) => {
  if (only && !title.includes(only)) return;
  if (free > 0) free--;
  else await new Promise((ok) => line.push(ok));
  try {
    await run(title, fn);
  } finally {
    const n = line.shift();
    if (n) n();
    else free++;
  }
};
const run = async (title, fn) => {
  const t = Date.now();
  let p;
  try {
    p = await fresh();
    await fn(p);
    console.log(`ok   ${name} ${title} ${Date.now() - t} ms`);
  } catch (e) {
    failed++;
    console.log(`CHYBA ${name} ${title}: ${e.message.slice(0, 700)}`);
    await p?.screenshot({ path: outDir + title.replace(/\W+/g, '-') + '.png' }).catch(() => {});
  }
  await p?.context().browser().close();
};
const saveDoc = async (p, sel = '#ulozit') => {
  const d = p.waitForEvent('download', { timeout: 30000 });
  d.catch(() => {});
  const fail = p.waitForSelector('aside .error', { timeout: 30000 }).then(async (e) => {
    throw new Error('nevydáno: ' + (await e.innerText()));
  });
  fail.catch(() => {});
  await p.click(sel);
  const x = await Promise.race([d, fail]);
  const f = outDir + Date.now() + '-' + x.suggestedFilename();
  await x.saveAs(f);
  return { buf: fs.readFileSync(f), name: x.suggestedFilename(), f };
};
const ready = async (p) => {
  const t = { timeout: 25000 };
  const bad = p.waitForSelector('main .error, .tray .error', t).then(async (e) => {
    throw new Error('aplikace hlásí: ' + (await e.innerText()));
  });
  bad.catch(() => {});
  await Promise.race([p.waitForSelector('#kontrola', t), bad]);
};

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const files = (ext, f, from = dir) =>
  test('soubor ' + f, async (p) => {
    await p.setInputFiles('#soubory', from + f);
    await ready(p);
    await p.screenshot({ path: outDir + f + '.png' });
    await p.check('#kontrola');
    const o = await saveDoc(p);
    const s = await dump(o.buf);
    fs.writeFileSync(outDir + f + '.dump.txt', s);
    assert.deepEqual(present(s, SECRETS[ext]), [], 'uniklo');
    assert.deepEqual(present(s, KEEP[ext]), KEEP[ext], 'zmizelo, co mělo zůstat');
    assert.ok(!/zakerny|sken/.test(o.name));
  });
await Promise.all([
  files('docx', 'zakerny.docx'),
  files('xlsx', 'zakerny.xlsx'),
  files('pdf', 'zakerny.pdf'),
  files('eml', 'zprava.eml'),
  files('html', 'stranka.html'),
  files('csv', 'export.csv'),
  files('csv', 'export16.txt'),
  files('listy', 'listy.xlsx'),
  ...['odt', 'ods', 'doc', 'rtf'].map((x) => files(x, 'zakerny.' + x, fixtures)),
  files('pptx', 'prezentace.pptx', fixtures),
  files('vzorce', 'vzorce.xlsx', fixtures),
  files('vzorce', 'vzorce.ods', fixtures),
]);
await Promise.all([
  files('png', 'sken.png'),
  test('ukázka, klíč a vrácení údajů', async (p) => {
    await p.click('text=Vyzkoušet na ukázce');
    await ready(p);
    assert.ok(await p.isDisabled('#ulozit'));
    await p.check('#kontrola');
    const o = await saveDoc(p);
    const text = o.buf.toString();
    assert.ok(!/Dvořákov|Šťastn|777 123/.test(text), text);
    assert.match(text, /Alfa Stavby/);
    assert.equal(text.match(/\[OSOBA_\d+\]/g).length, 4);
    assert.equal(new Set(text.match(/\[OSOBA_\d+\]/g)).size, 2, text);
    const k = await saveDoc(p, '#klic');
    await p.click('text=Vrátit údaje');
    await p.setInputFiles('#klic-soubor', k.f);
    await p.fill('#odpoved', text.replace(/\[(OSOBA)_/, '**[$1\\_'));
    await p.click('button.primary:has-text("Vrátit údaje")');
    const back = await p.inputValue('#vysledek');
    assert.match(back, /Jiřina Dvořáková, nar\. 5\. 3\. 1980/);
    assert.ok(!/_\d{4}\]/.test(back), back);
  }),
  test('více dokumentů a ruční označení', async (p) => {
    const t = (n, s) => ({ name: n, mimeType: 'text/plain', buffer: Buffer.from(s) });
    await p.setInputFiles('#soubory', [
      t('Novak.txt', 'Smlouvu podepsala Hedvika Brůnová. Heslo projektu je Modrý leden.'),
      t('b.txt', 'Předání proběhlo za účasti Brůnové. Modrý leden začíná v březnu.'),
    ]);
    await p.waitForFunction(
      () => [...document.querySelectorAll('.tray small')].every((x) => x.textContent === 'ke kontrole'),
      null,
      { timeout: 30000 },
    );
    await p.fill('#dalsi', 'Modrý leden');
    await p.click('.add button');
    await p.waitForSelector('text=Skryto na 2 místech');
    await p.check('#kontrola');
    await p.click('.tray li:nth-child(2) button');
    assert.ok(!(await p.isChecked('#kontrola')));
    await p.check('#kontrola');
    const o = await saveDoc(p);
    const z = await JSZip.loadAsync(o.buf);
    const n = Object.keys(z.files);
    assert.deepEqual(n, ['dokument-01.txt', 'dokument-02.txt']);
    const s = (await Promise.all(n.map((x) => z.file(x).async('string')))).join('\n');
    assert.ok(!/Hedvik|Brůnov|Modrý/.test(s), s);
    assert.equal(new Set(s.match(/\[OSOBA_\d+\]/g)).size, 1, s);
  }),
  test('ruční zakrytí plochy v PDF', async (p) => {
    await p.setInputFiles('#soubory', dir + 'zakerny.pdf');
    await ready(p);
    await p.waitForSelector('.page canvas');
    await p.waitForSelector('.find.hid');
    const r = await p.locator('.page').first().boundingBox();
    const k = r.width / 595;
    const y = (842 - 700) * k + r.y;
    await p.mouse.move(r.x + 50 * k, y - 6 * k);
    await p.mouse.move(r.x + 50 * k, y);
    await p.mouse.down();
    await p.mouse.move(r.x + 250 * k, y + 16 * k, { steps: 4 });
    await p.mouse.up();
    await p.waitForSelector('.mine');
    await p.screenshot({ path: outDir + 'strany.png' });
    await p.check('#kontrola');
    const o = await saveDoc(p);
    const s = await dump(o.buf);
    assert.ok(!s.includes('60 000'), 'plocha nezmizela z textu');
    assert.deepEqual(present(s, SECRETS.pdf), []);
  }),
  test('nepodporovaný soubor a síť', async (p) => {
    await p.setInputFiles('#soubory', { name: 'a.docm', mimeType: 'application/msword', buffer: Buffer.from('x') });
    await p.waitForSelector('text=uložte jako .docx');
    const got = await p.evaluate(async () => {
      const r = [];
      const t = async (n, f) => {
        try {
          await f();
          r.push(n);
        } catch {
          /* zakázáno */
        }
      };
      await t('fetch', () => fetch('https://example.com/'));
      await t(
        'xhr',
        () =>
          new Promise((ok, no) => {
            const x = new XMLHttpRequest();
            x.onload = ok;
            x.onerror = no;
            x.open('GET', location.protocol === 'file:' ? 'https://example.com/' : location.origin + '/x');
            x.send();
          }),
      );
      await t(
        'img',
        () =>
          new Promise((ok, no) => {
            const i = new Image();
            i.onload = ok;
            i.onerror = no;
            i.src = 'https://example.com/a.png';
          }),
      );
      await t(
        'ws',
        () =>
          new Promise((ok, no) => {
            const w = new WebSocket('wss://example.com');
            w.onopen = ok;
            w.onerror = no;
          }),
      );
      return r;
    });
    assert.deepEqual(got, []);
    errors.length = 0;
  }),
]);
const bar = (ext, f) =>
  test('černý pruh ' + f, async (p) => {
    await p.setInputFiles('#soubory', dir + f);
    await ready(p);
    await p.click('button:has-text("Pruhem")');
    await p.check('#kontrola');
    const o = await saveDoc(p);
    const s = await dump(o.buf);
    assert.deepEqual(present(s, SECRETS[ext]), [], 'uniklo');
    assert.ok(!/OSOBA_\d/.test(s));
    assert.equal(await p.locator('#klic').count(), 0);
  });
await Promise.all([
  test('nejisté údaje a náhled výsledku', async (p) => {
    await p.setInputFiles('#soubory', {
      name: 'a.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'Schůzku vedla paní Hedvika Brůnová, tel. 777 123 456.\nPotom ji střídal Kučera, jindy zase Dvořák nebo Procházka.\nV kartotéce je veden pod 84-5512-77-AB a píše jako honza_k85.\nNa stole ležela Zima a Vlk.',
      ),
    });
    await ready(p);
    const n = await p.locator('mark.unsure').count();
    assert.ok(n >= 2, 'nejisté: ' + n);
    const first = await p.locator('.ask q').innerText();
    await p.screenshot({ path: outDir + 'nejiste.png' });
    await p.click('.ask button:has-text("Nechat čitelné")');
    await p.waitForFunction((v) => document.querySelector('.ask q')?.textContent !== v, first);
    while (await p.locator('.ask').count()) await p.click('.ask button.primary');
    assert.equal(await p.locator('mark.unsure').count(), 0);
    await p.click('button:has-text("Výsledek")');
    const shown = await p.locator('.text').innerText();
    await p.check('#kontrola');
    const out = (await saveDoc(p)).buf.toString();
    assert.equal(shown.trim(), out.trim());
    assert.ok(out.includes(first) && !/Brůnov|777 123/.test(out), out);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollHeight - innerHeight),
      0,
      'tlačítko Uložit není vidět',
    );
  }),
]);
const people = ['Matouš Krupička', 'Ludmila Švábová', 'Oldřich Pospíchal', 'Dorota Nezvalová'];
await Promise.all([
  bar('docx', 'zakerny.docx'),
  bar('pdf', 'zakerny.pdf'),
  bar('xlsx', 'zakerny.xlsx'),
  test('výstup jen jako text', async (p) => {
    await p.setInputFiles('#soubory', dir + 'zakerny.pdf');
    await ready(p);
    await p.click('button:has-text("Jen text")');
    await p.check('#kontrola');
    const o = await saveDoc(p);
    assert.match(o.name, /\.txt$/);
    assert.deepEqual(present(o.buf.toString(), SECRETS.pdf), []);
  }),
  test('dlouhý dokument (100 tisíc znaků)', async (p) => {
    const line = (i) =>
      `${i}. Dne ${1 + (i % 28)}. 3. 2025 ${people[i % 4]}, tel. ${601000000 + i * 7}, převzal(a) zásilku a potvrdil(a) stav bez závad podle bodu ${i % 9} dohody.`;
    const text = Array.from({ length: 850 }, (_, i) => line(i)).join('\n');
    const t = Date.now();
    await p.setInputFiles('#soubory', { name: 'dlouhy.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
    await p.waitForSelector('#kontrola', { timeout: 50000 });
    console.log(`     ${name} ${text.length} znaků za ${Date.now() - t} ms`);
    await p.check('#kontrola');
    const s = (await saveDoc(p)).buf.toString();
    assert.ok(!people.some((x) => s.includes(x.split(' ')[1])), 'jméno');
    assert.ok(!/\b60\d{7}\b/.test(s), 'telefon');
    assert.equal(new Set(s.match(/\[OSOBA_\d+\]/g)).size, 4);
    assert.equal(s.split('\n').length, 850);
  }),
  test('PDF s heslem a poškozený soubor', async (p) => {
    const d = await PDFDocument.load(fs.readFileSync(dir + 'zakerny.pdf'));
    await d.encrypt({ userPassword: 'tajne', ownerPassword: 'tajne2' });
    const buffer = Buffer.from(await d.save());
    await p.setInputFiles('#soubory', { name: 'zamceny.pdf', mimeType: 'application/pdf', buffer });
    await p.fill('input[type=password]', 'spatne');
    await p.keyboard.press('Enter');
    await p.waitForSelector('text=Heslo nesouhlasí');
    await p.fill('input[type=password]', 'tajne');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#kontrola');
    await p.check('#kontrola');
    assert.deepEqual(present(await dump((await saveDoc(p)).buf), SECRETS.pdf), []);
    await p.click('text=Začít znovu');
    await p.setInputFiles('#soubory', {
      name: 'rozbity.docx',
      mimeType: 'application/zip',
      buffer: Buffer.from('PK nesmysl'),
    });
    await p.waitForSelector('text=Soubor je poškozený');
  }),
]);
const txt = (n, s) => ({ name: n, mimeType: 'text/plain', buffer: Buffer.from(s) });
const TEXT =
  'Smlouvu podepsala Jana Nováková, tel. 777 123 456.\nS Krupičkovou jednal starosta Petr Svoboda, kód ZAM-12345, projekt Modrý leden.\nCena 45 000 Kč, splatnost 1. 2. 2026.';
const tab = (p, n) => p.click(`nav button:has-text("${n}")`);
const saved = async (p) => {
  await p.check('#kontrola');
  return (await saveDoc(p)).buf.toString();
};
await Promise.all([
  test('nastavení: slovník, vzory, druhy a zapamatování', async (p) => {
    await tab(p, 'Nastavení');
    await p.fill('#n-skryt', 'Modrý leden\nKrupičk*');
    await p.fill('#n-nechat', 'Petr Svoboda');
    await p.click('#n-vzor');
    await p.fill('[aria-label="Vzor"]', 'ZAM-#####');
    await p.uncheck('.checks label:has-text("Telefony") input');
    await p.check('.checks label:has-text("Částky") input');
    await p.click('.settings button:has-text("Popiskem")');
    await p.check('#n-pamatovat');
    await p.click('#n-pouzit');
    await p.waitForSelector('.settings .ok');
    await p.context().setOffline(false);
    await p.reload();
    await p.waitForSelector('#soubory', { state: 'attached' });
    await p.setInputFiles('#soubory', txt('a.txt', TEXT));
    await ready(p);
    const s = await saved(p);
    assert.equal(
      s,
      'Smlouvu podepsala [jméno], tel. 777 123 456.\nS [jméno] jednal starosta Petr Svoboda, kód [osobní nebo zákaznické číslo], projekt [skryto].\nCena [částka], splatnost 1. 2. 2026.',
    );
    assert.equal(await p.locator('#klic').count(), 0);
    await tab(p, 'Nastavení');
    assert.equal(await p.inputValue('#n-skryt'), 'Modrý leden\nKrupičk*');
    await p.fill('[aria-label="Vzor"]', '/(/');
    await p.click('#n-pouzit');
    await p.waitForSelector('.settings .error');
    await p.fill('[aria-label="Vzor"]', 'X-##');
    await p.uncheck('#n-pamatovat');
    await p.click('#n-pouzit');
    await p.waitForSelector('text=do zavření stránky');
    assert.equal(await p.evaluate(() => localStorage.length), 0);
  }),
  test('kopie aplikace se zamčeným nastavením', async (p) => {
    await tab(p, 'Nastavení');
    await p.fill('#n-skryt', 'Modrý leden </script><b>');
    await p.click('summary');
    await p.fill('#n-org', 'Obec <Lhotka>');
    await p.fill('#n-pokyny', 'Hotové soubory uložte do složky Zveřejnit.');
    await p.check('label:has-text("Zamknout nastavení") input');
    const c = await saveDoc(p, '#n-kopie');
    const b = p.context().browser();
    const x = await b.newContext({ acceptDownloads: true });
    const q = await x.newPage();
    q.setDefaultTimeout(8000);
    q.setDefaultNavigationTimeout(30000);
    q.on('pageerror', (e) => errors.push(e.message));
    q.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await q.goto(pathToFileURL(c.f).href);
    await q.waitForSelector('.org:has-text("Obec <Lhotka>")');
    await q.setInputFiles('#soubory', txt('a.txt', TEXT + ' Modrý leden </script><b>'));
    await ready(q);
    const s = await saved(q);
    assert.ok(!/Nováková|<b>/.test(s), s);
    await tab(q, 'Nastavení');
    await q.waitForSelector('text=zamkl správce');
    assert.ok(await q.locator('#n-skryt').isDisabled());
    assert.equal(await q.locator('#n-pouzit').count(), 0);
    assert.equal(
      await q.evaluate(() =>
        fetch('https://example.com/').then(
          () => 1,
          () => 0,
        ),
      ),
      0,
    );
  }),
  test('nastavení do souboru a zpět', async (p) => {
    await tab(p, 'Nastavení');
    await p.fill('#n-nechat', 'Jana Nováková');
    const f = await saveDoc(p, '#n-soubor');
    await p.fill('#n-nechat', '');
    await p.setInputFiles('#n-nacist', f.f);
    await p.waitForSelector('text=Nastavení je načtené');
    await p.click('#n-pouzit');
    await tab(p, 'Anonymizovat');
    await p.setInputFiles('#soubory', txt('a.txt', TEXT));
    await ready(p);
    assert.match(await saved(p), /Jana Nováková/);
    await tab(p, 'Nastavení');
    await p.setInputFiles('#n-nacist', txt('x.json', '{"format":"anonyz-nastaveni","verze":1,"skrit":["a"]}'));
    await p.waitForSelector('.settings .error');
  }),
  test('rozdělaná práce s heslem a krok zpět', async (p) => {
    await p.setInputFiles('#soubory', [
      { name: 'a.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(dir + 'zakerny.pdf') },
      txt('b.txt', TEXT),
    ]);
    await p.waitForFunction(
      () =>
        [...document.querySelectorAll('.tray small')].length === 2 &&
        [...document.querySelectorAll('.tray small')].every((x) => x.textContent === 'ke kontrole'),
      null,
      { timeout: 30000 },
    );
    await p.click('.tray li:nth-child(2) button');
    await p.waitForSelector('mark:has-text("Petr Svoboda")');
    await p.click('mark:has-text("Petr Svoboda")');
    await p.waitForSelector('mark.vis:has-text("Petr Svoboda")');
    await p.keyboard.press('Control+z');
    await p.waitForSelector('mark.hid:has-text("Petr Svoboda")');
    assert.ok(await p.isDisabled('#zpet'));
    await p.click('mark:has-text("Petr Svoboda")');
    await p.fill('#dalsi', 'Modrý leden');
    await p.click('.add button');
    await p.check('#kontrola');
    await p.click('#prace');
    await p.fill('[role=dialog] input', 'tajné heslo');
    const w = await saveDoc(p, '[role=dialog] .secret button');
    assert.ok(!/Svoboda|prace\.json|PK\x03\x04/.test(w.buf.toString('latin1').slice(0, 5000)));
    await p.click('text=Začít znovu');
    await p.setInputFiles('#soubory', w.f);
    await p.fill('.secret input', 'špatně');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.secret .error');
    await p.fill('.secret input', 'tajné heslo');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.tray li:nth-child(2) button', { timeout: 20000 });
    await p.click('.tray li:nth-child(2) button');
    await p.waitForSelector('#kontrola:checked');
    const o = await saveDoc(p);
    const z = await JSZip.loadAsync(o.buf);
    const s = await z.file('dokument-02.txt').async('string');
    assert.ok(/Petr Svoboda/.test(s) && !/Modrý|Nováková/.test(s), s);
  }),
  test('práce uložená jinde nesmí obejít zamčené nastavení', async (p) => {
    const input = txt('a.txt', 'Projekt Leden vede Petr Svoboda, a.1@firma.cz a a1@firma.cz. Termín 1.11.2025.');
    await p.setInputFiles('#soubory', input);
    await ready(p);
    await p.click('mark:has-text("Petr Svoboda")');
    await p.waitForSelector('mark.vis:has-text("Petr Svoboda")');
    await p.fill('#dalsi', 'Termín');
    await p.click('.add button');
    await p.check('#kontrola');
    await p.click('#prace');
    const w = await saveDoc(p, '[role=dialog] .secret button');
    // Stejná kopie: otevře se přesně tak, jak byla uložená.
    await p.click('text=Začít znovu');
    await p.setInputFiles('#soubory', w.f);
    await p.waitForSelector('#kontrola:checked', { timeout: 20000 });
    assert.equal(await p.locator('.doc .note').count(), 0);
    // Soubor z verze 0.2.0 nemá nastavení ani verzi a e-maily v něm mají společný klíč.
    const z = await JSZip.loadAsync(w.buf);
    const work = JSON.parse(await z.file('prace.json').async('string'));
    assert.equal(work.verze, 2);
    const { settings, app, ...old } = work;
    z.file(
      'prace.json',
      JSON.stringify({
        ...old,
        verze: 1,
        decisions: { ...old.decisions, 'DATUM:1112025': true, 'EMAIL:a1@firmacz': false },
      }),
    );
    const v1 = {
      name: 'stara.anonyz',
      mimeType: 'application/octet-stream',
      buffer: await z.generateAsync({ type: 'nodebuffer' }),
    };
    await tab(p, 'Nastavení');
    await p.fill('#n-skryt', 'Projekt Leden\nPetr Svoboda');
    await p.click('summary');
    await p.check('label:has-text("Zamknout nastavení") input');
    const c = await saveDoc(p, '#n-kopie');
    const x = await p.context().browser().newContext({ acceptDownloads: true });
    const q = await x.newPage();
    q.setDefaultTimeout(8000);
    q.setDefaultNavigationTimeout(30000);
    q.on('pageerror', (e) => errors.push(e.message));
    q.on('dialog', (d) => d.accept());
    await q.goto(pathToFileURL(c.f).href);
    for (const file of [w.f, v1]) {
      await q.setInputFiles('#soubory', file);
      await ready(q);
      await q.waitForSelector('.doc .note:has-text("jiným nastavením")');
      assert.equal(await q.isChecked('#kontrola'), false);
      const s = await saved(q);
      assert.ok(!/Leden|Svoboda|firma|Termín/.test(s), s);
      if (file === v1) assert.ok(!/1\.11\.2025/.test(s), s);
      await q.click('text=Začít znovu');
    }
  }),
  test('Začít znovu zastaví hledání v dlouhém dokumentu', async (p) => {
    await p.setInputFiles(
      '#soubory',
      txt('dlouhy.txt', 'Smlouvu podepsala Jana Nováková, tel. 777 123 456.\n'.repeat(12000)),
    );
    await p.waitForSelector('text=/Hledám osobní údaje/', { timeout: 20000 });
    // Pomalý stroj má při hledání plno, na klik se proto čeká déle. Celý dokument by na něm trval přes dvě minuty.
    await p.click('text=Začít znovu', { timeout: 40000 });
    await p.setInputFiles('#soubory', txt('a.txt', TEXT));
    await ready(p);
    // Seznam se vykreslí až po rozbalení.
    assert.equal(await p.locator('.types li').count(), 0);
    await p.click(
      '.types details.' + (await p.locator('.types details').first().getAttribute('class')) + ' summary span',
    );
    await p.waitForSelector('.types li');
  }),
  test('nepřečtený obrázek v PDF se ohlásí', async (p) => {
    const d = await PDFDocument.create();
    const img = await d.embedPng(fs.readFileSync(dir + 'sken.png'));
    const pdf = async (text) => {
      const g = d.addPage([595, 842]);
      if (text) g.drawText(text, { x: 60, y: 780, size: 14 });
      g.drawImage(img, { x: 40, y: 60, width: 500, height: 660 });
      const buffer = Buffer.from(await d.save());
      return { name: 'a.pdf', mimeType: 'application/pdf', buffer };
    };
    const scan = await pdf('');
    d.removePage(0);
    const mixed = await pdf('Smlouva o dilo, podepsala Jana Novakova');
    await p.evaluate(() => document.getElementById('soubor:ces.traineddata').remove());
    await p.setInputFiles('#soubory', mixed);
    await ready(p);
    await p.waitForSelector('.doc .note:has-text("nepodařilo přečíst")');
    await p.waitForSelector('.doc .note:has-text("může být text")');
    await p.click('text=Začít znovu');
    await p.setInputFiles('#soubory', scan);
    await p.waitForSelector('main .error:has-text("Text z obrázku se nepodařilo přečíst")', { timeout: 20000 });
  }),
  test('dlouhé PDF drží v paměti jen strany poblízku', async (p) => {
    const d = await PDFDocument.create();
    for (let i = 1; i <= 40; i++)
      d.addPage([595, 842]).drawText(`Strana ${i}: Jana Novakova, 777 123 456`, { x: 40, y: 700 });
    await p.setInputFiles('#soubory', {
      name: 'a.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await d.save()),
    });
    await ready(p);
    await p.waitForSelector('.page canvas');
    const height = await p.evaluate(() => document.querySelectorAll('.page')[39].offsetHeight);
    for (const n of [10, 25, 39, 0]) {
      await p.evaluate((n) => document.querySelectorAll('.page')[n].scrollIntoView(), n);
      const at = `.page[data-page="${n + 1}"]`;
      await p.waitForSelector(at + ' canvas');
      await p.waitForSelector(at + ' .find', { state: 'attached' });
      await p.waitForFunction(() => document.querySelectorAll('.page canvas').length <= 8);
    }
    assert.equal(await p.evaluate(() => document.querySelectorAll('.page')[39].offsetHeight), height);
  }),
  test('strany PDF: vynechat, zakrýt celou a na všech', async (p) => {
    const d = await PDFDocument.create();
    for (let i = 1; i <= 4; i++) {
      const g = d.addPage([595, 842]);
      g.drawText(`Strana cislo ${i} text${i}`, { x: 60, y: 600, size: 14 });
      g.drawText(`Hlavicka tajna${i}`, { x: 60, y: 800, size: 14 });
    }
    await p.setInputFiles('#soubory', {
      name: 'a.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await d.save()),
    });
    await ready(p);
    await p.waitForSelector('.page canvas');
    const tool = (i, t) => p.locator('.tools').nth(i).locator(`button:has-text("${t}")`).click();
    await tool(1, 'Vynechat');
    await tool(2, 'Zakrýt stranu');
    await p.evaluate(() => document.querySelector('.tools').scrollIntoView());
    await p.waitForSelector('.page[data-page="1"] canvas');
    const r = await p.locator('.page').first().boundingBox();
    const k = r.width / 595;
    await p.mouse.move(r.x + 50 * k, r.y + 20 * k);
    await p.mouse.down();
    await p.mouse.move(r.x + 300 * k, r.y + 55 * k, { steps: 4 });
    await p.mouse.up();
    await p.waitForSelector('.mine');
    await tool(0, 'na všech stranách');
    await p.check('#kontrola');
    const o = await saveDoc(p);
    const s = await dump(o.buf);
    assert.ok(!/tajna|text2|text3/.test(s), s);
    assert.ok(/text1/.test(s) && /text4/.test(s), s);
    assert.equal((await PDFDocument.load(o.buf)).getPageCount(), 3);
    const t = (await saveDoc(p, '#protokol')).buf.toString();
    assert.match(t, /Vynechané strany: 2/);
    assert.ok(!/tajna/.test(t));
  }),
  test('klíč s heslem, navázání na klíč, protokol a schránka', async (p) => {
    await p.setInputFiles('#soubory', txt('Smlouva Nováková 2025.txt', TEXT));
    await ready(p);
    await p.check('#kontrola');
    const o = await saveDoc(p);
    const a = o.buf.toString();
    const t = (await saveDoc(p, '#protokol')).buf.toString();
    assert.match(t, /PROTOKOL O ANONYMIZACI[\s\S]*Otisk výstupu[\s\S]*Jména osob: 3×/);
    // Otisk je náhodný a „777“ v něm může vyjít.
    assert.ok(!/Novák|Svobod|777/.test(t.replace(/[0-9a-f]{64}/g, '')), t);
    await p.click('#klic-heslo');
    await p.fill('.export .secret input', 'tajné');
    const k = await saveDoc(p, '.export .secret button');
    assert.ok(!/Novák|Svobod/.test(k.buf.toString()));
    await p.evaluate(() => {
      document.execCommand = () => {
        window.vlozeno = document.activeElement.value;
        return true;
      };
      navigator.clipboard && (navigator.clipboard.writeText = () => Promise.reject(new Error('ne')));
    });
    await p.click('#kopirovat');
    await p.waitForSelector('text=Text je ve schránce');
    assert.equal(await p.evaluate(() => window.vlozeno), a);
    await tab(p, 'Vrátit údaje');
    await p.setInputFiles('#klic-soubor', k.f);
    await p.fill('.secret input', 'jiné');
    await p.keyboard.press('Enter');
    await p.waitForSelector('main .error');
    await p.fill('.secret input', 'tajné');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.secret', { state: 'detached' });
    await p.fill('#odpoved', a);
    await p.click('button.primary:has-text("Vrátit údaje")');
    assert.equal((await p.inputValue('#vysledek')).trim(), TEXT);
    await p.context().setOffline(false);
    await p.reload();
    await tab(p, 'Nastavení');
    await p.setInputFiles('#n-klic', k.f);
    await p.fill('.secret input', 'tajné');
    await p.keyboard.press('Enter');
    await p.waitForSelector('text=Navázáno na dřívější klíč');
    await tab(p, 'Anonymizovat');
    await p.setInputFiles('#soubory', txt('b.txt', 'Volala Jana Nováková.'));
    await ready(p);
    const b = await saved(p);
    assert.ok(a.includes(/\[OSOBA_\d+\]/.exec(b)[0]), b);
  }),
  test('všechna čísla z tabulky a názvy podle původních', async (p) => {
    await tab(p, 'Nastavení');
    await p.click('button:has-text("Podle původních")');
    await p.click('#n-pouzit');
    await tab(p, 'Anonymizovat');
    await p.setInputFiles('#soubory', [
      {
        name: 'Mzdy Horymír Listopádek 2025.xlsx',
        mimeType: 'application/octet-stream',
        buffer: fs.readFileSync(dir + 'listy.xlsx'),
      },
    ]);
    await ready(p);
    await p.check('#cisla');
    await p.check('#kontrola');
    const o = await saveDoc(p);
    assert.equal(o.name.replaceAll('_', ' '), 'Mzdy X 2025-anonymni.xlsx'); /* WebKit mezery mění na podtržítka */
    const s = await dump(o.buf);
    assert.deepEqual(present(s, SECRETS.listy), []);
    const z = await JSZip.loadAsync(o.buf);
    const x = await z.file('xl/worksheets/sheet4.xml').async('string');
    assert.ok(!/31000|312|<f>/.test(x), x);
    // Volba platí i pro uložení jako text.
    await p.click('button:has-text("Jen text")');
    assert.ok(await p.isChecked('#cisla'));
    const t = (await saveDoc(p)).buf.toString('utf8').replace(/\[[A-Z]+_\d+\]/g, '');
    assert.ok(!/31000|312/.test(t), t);
  }),
  test('složka i s podsložkou', async (p) => {
    const f = path.join(outDir, 'slozka');
    fs.mkdirSync(path.join(f, 'pod'), { recursive: true });
    fs.writeFileSync(path.join(f, 'a.txt'), 'Jana Nováková');
    fs.writeFileSync(path.join(f, 'pod/b.txt'), 'Petr Svoboda');
    fs.writeFileSync(path.join(f, 'c.bin'), 'x');
    if (name === 'webkit') return;
    await p.setInputFiles('#slozka', f);
    await p.waitForFunction(
      () => [...document.querySelectorAll('.tray small')].filter((x) => x.textContent === 'ke kontrole').length === 2,
      null,
      { timeout: 20000 },
    );
    assert.equal(await p.locator('.tray li').count(), 2);
  }),
]);
const bad = errors.filter((e) => !/Content.Security.Policy|example\.com|Refused to|blocked/i.test(e));
if (bad.length) {
  failed++;
  console.log('CHYBY V KONZOLI', name, [...new Set(bad)].slice(0, 5));
}
const out = reqs.filter((r) => !/example\.com|\/x$|favicon/.test(r));
if (out.length) {
  failed++;
  console.log('SÍŤOVÉ POŽADAVKY', out);
} else console.log(`ok   ${name} žádný síťový požadavek`);
process.exit(failed ? 1 : 0);
