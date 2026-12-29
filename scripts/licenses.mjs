// Sesbírá texty licencí všeho, co je uvnitř anonyz.html.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
const seen = new Set();
const out = [];
const add = (dir) => {
  const p = path.join(dir, 'package.json');
  if (!fs.existsSync(p)) return;
  const j = JSON.parse(fs.readFileSync(p));
  const id = `${j.name}@${j.version}`;
  if (seen.has(id)) return;
  seen.add(id);
  const f = fs
    .readdirSync(dir)
    .filter((x) => /^(licen[cs]e|notice|copying)/i.test(x) && fs.statSync(path.join(dir, x)).isFile());
  const l =
    typeof j.license === 'string' ? j.license : (j.license?.type ?? j.licenses?.map((x) => x.type).join(', ') ?? '?');
  out.push(
    `${'='.repeat(78)}\n${id} (${l})\n${'='.repeat(78)}\n` +
      (f.map((x) => fs.readFileSync(path.join(dir, x), 'utf8').trim()).join('\n\n') || `Licence: ${l}`),
  );
};
for (const d of execSync('npm ls --omit=dev --all --parseable').toString().trim().split('\n').slice(1).sort())
  if (!/onnxruntime|\/cfb$/.test(d)) add(d);
const extra = [
  ['Model newmean-pii-large v1.1.0', ['vendor/model/LICENSE', 'vendor/model/NOTICE']],
  ['Písma Liberation (SIL OFL 1.1)', ['node_modules/@doccloak/core/fonts/liberation/LICENSE']],
  [
    'Standardní písma a dekodéry PDF.js',
    [
      ...fs
        .readdirSync('node_modules/pdfjs-dist/standard_fonts')
        .filter((f) => /^LICENSE/.test(f))
        .map((f) => 'node_modules/pdfjs-dist/standard_fonts/' + f),
      ...fs
        .readdirSync('node_modules/pdfjs-dist/wasm')
        .filter((f) => /^LICENSE/.test(f))
        .map((f) => 'node_modules/pdfjs-dist/wasm/' + f),
    ],
  ],
];
for (const [t, fs_] of extra)
  out.push(
    `${'='.repeat(78)}\n${t}\n${'='.repeat(78)}\n` + fs_.map((f) => fs.readFileSync(f, 'utf8').trim()).join('\n\n'),
  );
out.push(
  `${'='.repeat(78)}\nČeština pro Tesseract, tessdata_fast 4.1.0 (Apache-2.0)\nhttps://github.com/tesseract-ocr/tessdata_fast\n${'='.repeat(78)}`,
);
fs.writeFileSync('THIRD_PARTY_LICENSES.txt', out.join('\n\n') + '\n');
console.log(seen.size, 'balíčků');
for (const o of out) {
  const m = o.split('\n')[1];
  if (/\?|GPL/.test(m)) console.log('ZKONTROLOVAT', m);
}
