// node test/libreoffice.mjs   – otevře výstupy z test/api.mjs v LibreOffice a zkontroluje, co je opravdu vidět
// Potřebuje soffice a pdftotext. Jinde: OBRAZ=<obraz Dockeru s LibreOffice a poppler-utils>
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { KEEP, present, SECRETS } from './read-output.mjs';
const from = path.resolve('test/out/api');
let failed = 0;
const image = process.env.OBRAZ;
const run = (cmd, args) =>
  new Promise((ok, no) => {
    const p = spawn(cmd, args);
    let s = '';
    p.stdout.on('data', (d) => (s += d));
    p.stderr.on('data', () => {});
    p.on('error', no);
    p.on('close', (c) => (c ? no(new Error(`${cmd} skončil s kódem ${c}`)) : ok(s)));
  });
const text = (f) => {
  const script =
    'd=$(mktemp -d); soffice -env:UserInstallation=file://$d/profil --headless --convert-to pdf --outdir $d "$1" >/dev/null 2>&1; pdftotext -layout $d/*.pdf -';
  return image
    ? run('docker', [
        'run',
        '--rm',
        '--network',
        'none',
        '--user',
        '0',
        '-v',
        `${from}:/w:ro`,
        '--entrypoint',
        'sh',
        image,
        '-c',
        script,
        'sh',
        '/w/' + f,
      ])
    : run('sh', ['-c', script, 'sh', path.join(from, f)]);
};
const list = fs.readdirSync(from).filter((f) => /\.(?:docx|xlsx|pptx|odt|ods)$/.test(f));
assert.ok(list.length >= 10, 'nejdřív pusťte npm run test:api');
let i = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let f; (f = list[i++]);)
      try {
        const kind = f.split('-')[0];
        const keep = (KEEP[kind] ?? []).filter((x) => x !== 'Souhrn');
        /* název listu se do PDF netiskne */ const s = await text(f);
        assert.deepEqual(present(s, SECRETS[kind]), [], 'uniklo');
        assert.deepEqual(present(s, keep), keep, 'zmizelo');
        const bad = /#(?:NAME|REF|VALUE)[?!]|Err:\d+|#NÁZEV|#ODKAZ/.exec(s);
        assert.equal(bad, null, 'rozbitý vzorec ' + bad);
        console.log('ok   LibreOffice ' + f);
      } catch (e) {
        failed++;
        console.log(`CHYBA LibreOffice ${f}: ${e.message.slice(0, 500)}`);
      }
  }),
);
process.exit(failed ? 1 : 0);
