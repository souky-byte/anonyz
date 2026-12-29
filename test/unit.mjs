// node test/unit.mjs   – jádro bez modelu a bez prohlížeče: klíče údajů, značky, slovník, JSON a rychlost
import assert from 'node:assert/strict';
import { detectInChunks } from '../src/chunks.ts';
import { applyDictionary, detect, force, Identity, oldKey, policy, termRegex } from '../src/detect/index.ts';
import { readJson, writeJson } from '../src/json.ts';
import { compile } from '../src/settings.ts';
import { applySpans, writeText } from '../src/text.ts';
import { isToken, restoreSpans, Vault } from '../src/vault.ts';
let failed = 0;
const test = async (name, fn) => {
  const t = Date.now();
  try {
    await fn();
    console.log(`ok   jádro ${name} ${Date.now() - t} ms`);
  } catch (e) {
    failed++;
    console.log(`CHYBA jádro ${name}: ${e.message.slice(0, 600)}`);
  }
};
/** Nahradí všechny nálezy značkami a vrátí i klíč. */
const tokens = (text, findings) => {
  const v = new Vault();
  const edits = findings.map((f) => {
    const value = text.slice(f.start, f.end);
    return { ...f, replacement: v.token(f.type, v.identity.keyOf(f.type, value), value) };
  });
  return { out: applySpans(text, edits), key: v.keyFile(null) };
};
const back = ({ out, key }) => applySpans(out, restoreSpans(out, key).spans);

await test('různé údaje mají různé značky a vrátí se přesně', () => {
  for (const [type, ...values] of [
    ['EMAIL', 'a.1@firma.cz', 'a1@firma.cz', 'a-1@firma.cz', 'a_1@firma.cz'],
    ['DATUM', '1.11.', '11.1.', '1. 1. 2025', '11. 2025'],
    ['CASTKA', '1,50 Kč', '150 Kč', '15,0 Kč'],
    ['SIT', '10.1.11.1', '10.11.1.1'],
    ['PROFIL', 'jan.k85', 'jank85'],
    ['TAJNE', 'Heslo.1', 'heslo1'],
  ]) {
    const text = values.join(' ; ');
    let at = 0;
    const list = values.map((v) => {
      const start = text.indexOf(v, at);
      at = start + v.length;
      return { type, start, end: at };
    });
    const r = tokens(text, list);
    assert.equal(new Set(r.out.split(' ; ')).size, values.length, r.out);
    assert.equal(back(r), text);
  }
});
await test('stejný údaj v jiném zápisu má stejnou značku', () => {
  const id = new Identity();
  for (const [type, a, b] of [
    ['TELEFON', '777 123 456', '777-123-456'],
    ['RC', '805503/1234', '8055031234'],
    ['EMAIL', 'Jana@Firma.cz', 'jana(at)firma.cz'],
    ['CASTKA', '45 000 Kč', '45000 Kč'],
    ['OSOBA', 'Jana Nováková', 'Janou Novákovou'],
    ['ADRESA', 'Horní 7, Lhotka', 'Horní 7  Lhotka'],
  ])
    assert.equal(id.keyOf(type, a), id.keyOf(type, b), a);
  assert.equal(oldKey('EMAIL', 'a.1@x.cz'), oldKey('EMAIL', 'a1@x.cz'));
});
await test('víc než devět tisíc značek jednoho druhu', () => {
  const v = new Vault();
  const all = new Set();
  for (let i = 0; i < 20000; i++) all.add(v.token('EMAIL', 'EMAIL:' + i, `u${i}@x.cz`));
  assert.equal(all.size, 20000);
  assert.ok([...all].every(isToken));
  const key = v.keyFile(null);
  const text = [...all].join(' ');
  assert.equal(back({ out: text, key }).split(' ')[19999], 'u19999@x.cz');
  assert.equal(new Vault(key).token('EMAIL', 'EMAIL:u19999@x.cz', 'u19999@x.cz'), [...all][19999]);
});
await test('slovník: 150 tisíc výskytů a překryvy', () => {
  const list = applyDictionary('Leden '.repeat(150000), [], ['Leden'], [/Leden(?= Leden Leden$)/gu]);
  assert.equal(list.length, 150000);
  assert.ok(list.every((f) => f.forced));
  const f = (start, end, type = 'OSOBA') => ({ type, start, end, sure: false, by: 'model' });
  const r = force([f(0, 5), f(10, 20), f(30, 40)], [f(3, 12, 'JINE'), f(33, 35, 'JINE')]);
  assert.deepEqual(
    r.map((x) => [x.start, x.end, !!x.forced]),
    [
      [0, 20, true],
      [30, 40, true],
    ],
  );
});
await test('„skrýt“ má přednost před „nechat“', () => {
  const text = 'Projekt Leden vede Petr Svoboda.';
  const findings = applyDictionary(text, detect(text, []), ['Projekt Leden'], []);
  const id = new Identity();
  const hide = policy(
    [{ text, findings }],
    (t, v) => id.keyOf(t, v),
    () => true,
    ['Projekt Leden', 'Petr Svoboda'],
  );
  const by = (v) => findings.find((f) => text.slice(f.start, f.end) === v);
  assert.equal(hide(id.keyOf(by('Projekt Leden').type, 'Projekt Leden'), 'JINE'), true);
  assert.equal(hide(id.keyOf('OSOBA', 'Petr Svoboda'), 'OSOBA'), false);
});
await test('JSON zůstane platný', () => {
  const source =
    '{"jmeno":"Jana Nov\\u00e1kov\\u00e1","mail":"jana\\u0040firma.cz","pin":805503,"a":[1,-2.5e3,"x\\ny"]}';
  const j = readJson(source);
  assert.ok(j.text.includes('Jana Nováková') && j.text.includes('jana@firma.cz'), j.text);
  const edit = (v, replacement) => ({ start: j.text.indexOf(v), end: j.text.indexOf(v) + v.length, replacement });
  const o = JSON.parse(
    writeJson(j, [edit('Jana Nováková', '[OSOBA_1234]'), edit('jana@firma.cz', 'a"b\\c'), edit('805503', '█████')]),
  );
  assert.deepEqual(o, { jmeno: '[OSOBA_1234]', mail: 'a"b\\c', pin: '█████', a: [1, -2500, 'x\ny'] });
  assert.equal(readJson('{"a":1'), null);
  assert.equal(writeJson(j, []), source);
  // Nález přes hranici řetězce nesmí rozbít stavbu souboru.
  const s = j.text.indexOf('firma.cz');
  JSON.parse(writeJson(j, [{ start: s, end: j.text.indexOf('805503') + 6, replacement: 'X' }]));
});
await test('závěrečná kontrola zastaví únik', () => {
  assert.equal(writeText('Volala Jana.', [{ start: 7, end: 11, replacement: 'X' }]), 'Volala X.');
  assert.throws(() => writeText('Jana a Jana', [{ start: 0, end: 4, replacement: 'X' }]), /Závěrečná kontrola/);
});
await test('dělení na kusy nic nevynechá', async () => {
  const text = ('Věta s tečkou. '.repeat(200) + '\n' + 'x'.repeat(5000) + ' ').repeat(20);
  const seen = [];
  const spans = await detectInChunks(text, 3, async (c) => {
    seen.push(c);
    return [{ label: 'PERSON', start: 0, end: c.length }];
  });
  assert.equal(
    seen.reduce((n, c) => n + c.length, 0),
    text.length,
  );
  assert.equal(spans.map((s) => text.slice(s.start, s.end)).join(''), text);
});
await test('zrušené hledání skončí hned a uvolní vlákna', async () => {
  let runs = 0,
    active = 0;
  await assert.rejects(
    detectInChunks(
      'Věta. '.repeat(20000),
      3,
      async () => {
        runs++;
        active++;
        await new Promise((ok) => setTimeout(ok, 5 * runs));
        active--;
        return [];
      },
      () => {
        throw new Error('zrušeno');
      },
    ),
    /zrušeno/,
  );
  assert.equal(runs, 3);
  assert.equal(active, 0);
});
await test('hvězdičky za sebou nezdrží', () => {
  const t = performance.now();
  assert.ok(!compile('a' + '*'.repeat(12) + 'b').test('a'.repeat(5000) + '!'));
  assert.ok(!termRegex('a' + '*'.repeat(12) + 'b').test('a'.repeat(5000) + '!'));
  assert.ok(compile('ZAM-**').test('ZAM-12'));
  assert.ok(performance.now() - t < 1000);
});
// Hranice jsou proti běžnému stroji mnohonásobné. Zachytí jen výpočet, který roste s druhou mocninou délky.
await test('rychlost na dlouhých a nepřátelských vstupech', async () => {
  const line = (i) =>
    `Smlouvu č. ${i} podepsala Jana Nováková, nar. 5. 3. 1980, bytem Horní ${i % 90}, 518 01 Lhotka, tel. ${600000000 + i}, u${i}@firma.cz.\n`;
  for (const [name, text, limit] of [
    ['běžný text', Array.from({ length: 5000 }, (_, i) => line(i)).join(''), 12000],
    ['mezery', 'a' + ' '.repeat(60000) + 'b', 3000],
    ['e-mail bez konce', 'a.'.repeat(60000), 3000],
    ['zavináče', 'a@'.repeat(60000), 3000],
    ['číslice', '1 '.repeat(60000), 3000],
    ['jedno slovo', 'A' + 'a'.repeat(200000), 3000],
  ]) {
    const t = performance.now();
    detect(text, []);
    await detectInChunks(text, 1, async () => []);
    const ms = performance.now() - t;
    assert.ok(ms < limit, `${name}: ${ms.toFixed(0)} ms`);
  }
});
process.exit(failed ? 1 : 0);
