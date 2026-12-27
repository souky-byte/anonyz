// node test/e2e.mjs [chromium|firefox|webkit] [file|http://adresa]   – průchod celou aplikací bez sítě
import { fileURLToPath, pathToFileURL } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'; import * as pw from 'playwright'; import JSZip from 'jszip'; import { PDFDocument } from '@cantoo/pdf-lib'; import { dump, KEEP, present, SECRETS } from './read-output.mjs';
const [, , name = 'chromium', target = 'file'] = process.argv; const dir = fileURLToPath(new URL('./files/', import.meta.url)); const outDir = fileURLToPath(new URL(`./out/${name}/`, import.meta.url)); fs.mkdirSync(outDir, { recursive: true });
const url = target === 'file' ? pathToFileURL(path.resolve('dist/anonyz.html')).href : target; let failed = 0; const reqs = [], errors = [];
// Každý test má vlastní prohlížeč: Firefox posílá klávesy z testu jen jednomu aktivnímu oknu.
const fresh = async () => { const b = await pw[name].launch({ args: process.env.ARGY?.split('|') }); const c = await b.newContext({ acceptDownloads: true }); const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && r.url() !== url) reqs.push(r.url()); }); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); p.on('dialog', (d) => d.accept()); await p.goto(url); await p.waitForSelector('#soubory', { state: 'attached' }); if (target === 'file') await c.setOffline(true); return p; };
const only = process.env.JEN;
// Kolik prohlížečů smí běžet naráz. Na slabém stroji by se jinak navzájem zdržely přes časový limit.
let free = Number(process.env.SOUBEZNE ?? 6); const line = [];
const test = async (title, fn) => { if (only && !title.includes(only)) return; if (free > 0) free--; else await new Promise((ok) => line.push(ok)); try { await run(title, fn); } finally { const n = line.shift(); if (n) n(); else free++; } };
const run = async (title, fn) => { const t = Date.now(); let p; try { p = await fresh(); await fn(p); console.log(`ok   ${name} ${title} ${Date.now() - t} ms`); } catch (e) { failed++; console.log(`CHYBA ${name} ${title}: ${e.message.slice(0, 700)}`); await p?.screenshot({ path: outDir + title.replace(/\W+/g, '-') + '.png' }).catch(() => {}); } await p?.context().browser().close(); };
const saveDoc = async (p, sel = '#ulozit') => { const d = p.waitForEvent('download', { timeout: 30000 }); d.catch(() => {}); const fail = p.waitForSelector('aside .error', { timeout: 30000 }).then(async (e) => { throw new Error('nevydáno: ' + (await e.innerText())); }); fail.catch(() => {}); await p.click(sel); const x = await Promise.race([d, fail]); const f = outDir + Date.now() + '-' + x.suggestedFilename(); await x.saveAs(f); return { buf: fs.readFileSync(f), name: x.suggestedFilename(), f }; };
const ready = async (p) => { const t = { timeout: 25000 }; const bad = p.waitForSelector('main .error, .tray .error', t).then(async (e) => { throw new Error('aplikace hlásí: ' + (await e.innerText())); }); bad.catch(() => {}); await Promise.race([p.waitForSelector('#kontrola', t), bad]); };

const files = (ext, f) => test('soubor ' + f, async (p) => {
  await p.setInputFiles('#soubory', dir + f); await ready(p); await p.screenshot({ path: outDir + f + '.png' }); await p.check('#kontrola'); const o = await saveDoc(p); const s = await dump(o.buf); fs.writeFileSync(outDir + f + '.dump.txt', s);
  assert.deepEqual(present(s, SECRETS[ext]), [], 'uniklo'); assert.deepEqual(present(s, KEEP[ext]), KEEP[ext], 'zmizelo, co mělo zůstat'); assert.ok(!/zakerny|sken/.test(o.name));
});
await Promise.all([files('docx', 'zakerny.docx'), files('xlsx', 'zakerny.xlsx'), files('pdf', 'zakerny.pdf')]);
await Promise.all([files('png', 'sken.png'),
  test('ukázka, klíč a vrácení údajů', async (p) => {
    await p.click('text=Vyzkoušet na ukázce'); await ready(p); assert.ok(await p.isDisabled('#ulozit')); await p.check('#kontrola'); const o = await saveDoc(p); const text = o.buf.toString();
    assert.ok(!/Dvořákov|Šťastn|777 123/.test(text), text); assert.match(text, /Alfa Stavby/); assert.equal(text.match(/\[OSOBA_\d+\]/g).length, 4); assert.equal(new Set(text.match(/\[OSOBA_\d+\]/g)).size, 2, text);
    const k = await saveDoc(p, '#klic'); await p.click('text=Vrátit údaje'); await p.setInputFiles('#klic-soubor', k.f); await p.fill('#odpoved', text.replace(/\[(OSOBA)_/, '**[$1\\_')); await p.click('button.primary:has-text("Vrátit údaje")'); const back = await p.inputValue('#vysledek'); assert.match(back, /Jiřina Dvořáková, nar\. 5\. 3\. 1980/); assert.ok(!/_\d{4}\]/.test(back), back);
  }),
  test('více dokumentů a ruční označení', async (p) => {
    const t = (n, s) => ({ name: n, mimeType: 'text/plain', buffer: Buffer.from(s) });
    await p.setInputFiles('#soubory', [t('Novak.txt', 'Smlouvu podepsala Hedvika Brůnová. Heslo projektu je Modrý leden.'), t('b.txt', 'Předání proběhlo za účasti Brůnové. Modrý leden začíná v březnu.')]);
    await p.waitForFunction(() => [...document.querySelectorAll('.tray small')].every((x) => x.textContent === 'ke kontrole'), null, { timeout: 30000 });
    await p.fill('#dalsi', 'Modrý leden'); await p.click('.add button'); await p.waitForSelector('text=Skryto na 2 místech'); await p.check('#kontrola'); await p.click('.tray li:nth-child(2) button'); assert.ok(!(await p.isChecked('#kontrola'))); await p.check('#kontrola');
    const o = await saveDoc(p); const z = await JSZip.loadAsync(o.buf); const n = Object.keys(z.files); assert.deepEqual(n, ['dokument-01.txt', 'dokument-02.txt']); const s = (await Promise.all(n.map((x) => z.file(x).async('string')))).join('\n'); assert.ok(!/Hedvik|Brůnov|Modrý/.test(s), s); assert.equal(new Set(s.match(/\[OSOBA_\d+\]/g)).size, 1, s);
  }),
  test('ruční zakrytí plochy v PDF', async (p) => {
    await p.setInputFiles('#soubory', dir + 'zakerny.pdf'); await ready(p); await p.waitForSelector('.page canvas'); await p.waitForSelector('.find.hid'); const r = await p.locator('.page').first().boundingBox(); const k = r.width / 595;
    const y = (842 - 700) * k + r.y; await p.mouse.move(r.x + 50 * k, y - 6 * k); await p.mouse.move(r.x + 50 * k, y); await p.mouse.down(); await p.mouse.move(r.x + 250 * k, y + 16 * k, { steps: 4 }); await p.mouse.up(); await p.waitForSelector('.mine'); await p.screenshot({ path: outDir + 'strany.png' });
    await p.check('#kontrola'); const o = await saveDoc(p); const s = await dump(o.buf); assert.ok(!s.includes('60 000'), 'plocha nezmizela z textu'); assert.deepEqual(present(s, SECRETS.pdf), []);
  }),
  test('nepodporovaný soubor a síť', async (p) => {
    await p.setInputFiles('#soubory', { name: 'a.doc', mimeType: 'application/msword', buffer: Buffer.from('x') }); await p.waitForSelector('text=uložte jako .docx');
    const got = await p.evaluate(async () => { const r = []; const t = async (n, f) => { try { await f(); r.push(n); } catch { /* zakázáno */ } };
      await t('fetch', () => fetch('https://example.com/')); await t('xhr', () => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.onload = ok; x.onerror = no; x.open('GET', location.protocol === 'file:' ? 'https://example.com/' : location.origin + '/x'); x.send(); })); await t('img', () => new Promise((ok, no) => { const i = new Image(); i.onload = ok; i.onerror = no; i.src = 'https://example.com/a.png'; })); await t('ws', () => new Promise((ok, no) => { const w = new WebSocket('wss://example.com'); w.onopen = ok; w.onerror = no; })); return r; });
    assert.deepEqual(got, []); errors.length = 0;
  }),
]);
const bar = (ext, f) => test('černý pruh ' + f, async (p) => {
  await p.setInputFiles('#soubory', dir + f); await ready(p); await p.click('button:has-text("Černým pruhem")'); await p.check('#kontrola'); const o = await saveDoc(p); const s = await dump(o.buf); assert.deepEqual(present(s, SECRETS[ext]), [], 'uniklo'); assert.ok(!/OSOBA_\d/.test(s)); assert.equal(await p.locator('#klic').count(), 0);
});
await Promise.all([test('nejisté údaje a náhled výsledku', async (p) => {
  await p.setInputFiles('#soubory', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('Schůzku vedla paní Hedvika Brůnová, tel. 777 123 456.\nPotom ji střídal Kučera, jindy zase Dvořák nebo Procházka.\nV kartotéce je veden pod 84-5512-77-AB a píše jako honza_k85.\nNa stole ležela Zima a Vlk.') }); await ready(p);
  const n = await p.locator('mark.unsure').count(); assert.ok(n >= 2, 'nejisté: ' + n); const first = await p.locator('.ask q').innerText(); await p.screenshot({ path: outDir + 'nejiste.png' }); await p.click('.ask button:has-text("Nechat čitelné")'); await p.waitForFunction((v) => document.querySelector('.ask q')?.textContent !== v, first);
  while (await p.locator('.ask').count()) await p.click('.ask button.primary'); assert.equal(await p.locator('mark.unsure').count(), 0);
  await p.click('button:has-text("Výsledek")'); const shown = await p.locator('.text').innerText(); await p.check('#kontrola'); const out = (await saveDoc(p)).buf.toString(); assert.equal(shown.trim(), out.trim()); assert.ok(out.includes(first) && !/Brůnov|777 123/.test(out), out); assert.equal(await p.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0, 'tlačítko Uložit není vidět');
})]);
const people = ['Matouš Krupička', 'Ludmila Švábová', 'Oldřich Pospíchal', 'Dorota Nezvalová'];
await Promise.all([bar('docx', 'zakerny.docx'), bar('pdf', 'zakerny.pdf'), bar('xlsx', 'zakerny.xlsx'),
  test('výstup jen jako text', async (p) => { await p.setInputFiles('#soubory', dir + 'zakerny.pdf'); await ready(p); await p.click('button:has-text("Jen text")'); await p.check('#kontrola'); const o = await saveDoc(p); assert.match(o.name, /\.txt$/); assert.deepEqual(present(o.buf.toString(), SECRETS.pdf), []); }),
  test('dlouhý dokument (100 tisíc znaků)', async (p) => {
    const line = (i) => `${i}. Dne ${1 + (i % 28)}. 3. 2025 ${people[i % 4]}, tel. ${601000000 + i * 7}, převzal(a) zásilku a potvrdil(a) stav bez závad podle bodu ${i % 9} dohody.`; const text = Array.from({ length: 850 }, (_, i) => line(i)).join('\n');
    const t = Date.now(); await p.setInputFiles('#soubory', { name: 'dlouhy.txt', mimeType: 'text/plain', buffer: Buffer.from(text) }); await p.waitForSelector('#kontrola', { timeout: 50000 }); console.log(`     ${name} ${text.length} znaků za ${Date.now() - t} ms`); await p.check('#kontrola'); const s = (await saveDoc(p)).buf.toString();
    assert.ok(!people.some((x) => s.includes(x.split(' ')[1])), 'jméno'); assert.ok(!/\b60\d{7}\b/.test(s), 'telefon'); assert.equal(new Set(s.match(/\[OSOBA_\d+\]/g)).size, 4); assert.equal(s.split('\n').length, 850);
  }),
  test('PDF s heslem a poškozený soubor', async (p) => {
    const d = await PDFDocument.load(fs.readFileSync(dir + 'zakerny.pdf')); await d.encrypt({ userPassword: 'tajne', ownerPassword: 'tajne2' }); const buffer = Buffer.from(await d.save());
    await p.setInputFiles('#soubory', { name: 'zamceny.pdf', mimeType: 'application/pdf', buffer }); await p.fill('input[type=password]', 'spatne'); await p.keyboard.press('Enter'); await p.waitForSelector('text=Heslo nesouhlasí'); await p.fill('input[type=password]', 'tajne'); await p.keyboard.press('Enter'); await p.waitForSelector('#kontrola'); await p.check('#kontrola'); assert.deepEqual(present(await dump((await saveDoc(p)).buf), SECRETS.pdf), []);
    await p.click('text=Začít znovu'); await p.setInputFiles('#soubory', { name: 'rozbity.docx', mimeType: 'application/zip', buffer: Buffer.from('PK nesmysl') }); await p.waitForSelector('text=Soubor je poškozený');
  }),
]);
const bad = errors.filter((e) => !/Content.Security.Policy|example\.com|Refused to|blocked/i.test(e)); if (bad.length) { failed++; console.log('CHYBY V KONZOLI', name, [...new Set(bad)].slice(0, 5)); }
const out = reqs.filter((r) => !/example\.com|\/x$|favicon/.test(r)); if (out.length) { failed++; console.log('SÍŤOVÉ POŽADAVKY', out); } else console.log(`ok   ${name} žádný síťový požadavek`);
process.exit(failed ? 1 : 0);
