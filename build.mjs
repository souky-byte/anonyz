// Sestaví dist/anonyz.html: jediný soubor se vším uvnitř. Potřebuje soubory z `npm run vendor`.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import JSZip from 'jszip';
import openapi from './server/openapi.mjs';
const nm = (p) => path.resolve('node_modules', p);
const read = (p) => fs.readFileSync(p);
const { version } = JSON.parse(read('package.json'));
const stub = {
  name: 'stub',
  setup(b) {
    b.onResolve(
      { filter: /^onnxruntime-web|^node:|^(?:fs|http|https|url|path|module|worker_threads|canvas)$/ },
      (a) => ({ path: a.path, namespace: 'stub' }),
    );
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {}', loader: 'js' }));
  },
};
const common = {
  bundle: true,
  write: false,
  minify: true,
  target: ['chrome110', 'firefox113', 'safari16.4'],
  legalComments: 'none',
  plugins: [stub],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { 'process.env.NODE_ENV': '"production"' },
  logOverride: { 'empty-import-meta': 'silent' },
  logLevel: 'warning',
};
const js = async (entry, format) => (await build({ ...common, entryPoints: [entry], format })).outputFiles[0].text;
const [app, worker, pdfWorker] = await Promise.all([
  js('src/app.tsx', 'esm'),
  js('src/model.worker.ts', 'iife'),
  js(nm('pdfjs-dist/legacy/build/pdf.worker.min.mjs'), 'iife'),
]);

const zip = new JSZip();
const opt = { date: new Date(Date.UTC(1980, 0, 1)), createFolders: false }; // pevné datum: stejný zdroj dá stejný soubor
const put = (dir, from, ok) => {
  for (const f of fs.readdirSync(from).sort()) if (ok.test(f)) zip.file(dir + '/' + f, read(path.join(from, f)), opt);
};
put('cmaps', nm('pdfjs-dist/cmaps'), /\.bcmap$/);
put('standard_fonts', nm('pdfjs-dist/standard_fonts'), /\.(ttf|pfb)$/);
put('wasm', nm('pdfjs-dist/wasm'), /\.(wasm|js)$/);
put('fonts', nm('@doccloak/core/fonts/liberation'), /\.ttf$/);
// Jádro OCR je ve stejném souboru jako worker: ze stránky otevřené z disku si worker další skript načíst nesmí.
// Oprava názvu jazyka: Tesseract.js 7 při předání dat v paměti pošle do jádra místo kódu jazyka samotná data.
function ocrWorker() {
  const src = read(nm('tesseract.js/dist/worker.min.js')).toString(),
    bug = '"string"==typeof t?t:t.data})).join("+")';
  if (src.split(bug).length !== 2) throw new Error('Tesseract.js se změnil, zkontrolujte opravu v build.mjs');
  return Buffer.from(
    read(nm('tesseract.js-core/tesseract-core-simd-lstm.wasm.js')) +
      '\n;' +
      src.replace(bug, bug.replace('t.data', 't.code')).replace(/\n\/\/# sourceMappingURL=.*/, ''),
  );
}
const files = {
  'model.worker.js': worker,
  'model.onnx': read('vendor/model/onnx/model_q4e.onnx'),
  'tokenizer.json': read('vendor/model/tokenizer.web.json'),
  'ces.traineddata': read('vendor/ces.traineddata'),
  'ocr.worker.js': ocrWorker(),
  'pdf.worker.js': pdfWorker,
  'pdf.zip': await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }),
};
const font = (f) =>
  'data:font/woff2;base64,' +
  read(nm('@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-' + f + '-wght-normal.woff2')).toString(
    'base64',
  );
const css = (
  await build({
    stdin: {
      contents: read('src/style.css', 'utf8')
        .toString()
        .replace('grot-latin.woff2', font('latin'))
        .replace('grot-ext.woff2', font('latin-ext')),
      loader: 'css',
    },
    minify: true,
    write: false,
  })
).outputFiles[0].text;
const script = app.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const sha = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
// connect-src nepouští nic mimo paměť stránky. 'self' záměrně chybí, takže ani server aplikace nemůže nic přijmout.
const csp = [
  "default-src 'none'",
  `script-src ${sha(script)} blob: 'wasm-unsafe-eval'`,
  'worker-src blob:',
  'connect-src blob: data:',
  'img-src blob: data:',
  'font-src data:',
  `style-src ${sha(css)}`,
  "style-src-attr 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const icon = 'data:image/svg+xml;base64,' + read('assets/logo.svg').toString('base64');
// Značka data-a: z těchto prvků aplikace umí složit svou kopii s nastavením uvnitř (src/own-copy.ts).
const html = `<!doctype html>
<html lang="cs" data-verze="${version}"><head><meta charset="utf-8" data-a><meta http-equiv="Content-Security-Policy" content="${csp}" data-a><meta name="referrer" content="no-referrer" data-a><meta name="viewport" content="width=device-width,initial-scale=1" data-a><title data-a>Anonyz: anonymizace dokumentů bez internetu</title><link data-a rel="icon" href="${icon}"><style data-a>${css}</style></head>
<body><div id="app"></div><noscript>Zapněte v prohlížeči JavaScript.</noscript>
<script type="text/plain" id="nastaveni" data-a></script>
<script type="text/plain" id="licence" data-a>${esc(read('THIRD_PARTY_LICENSES.txt').toString())}</script>
${Object.entries(files)
  .map(
    ([n, b]) =>
      `<script type="text/plain" id="soubor:${n}" data-a>${gzipSync(b, { level: 9 }).toString('base64')}</script>`,
  )
  .join('\n')}
<script type="module" data-a>${script}</script></body></html>`;
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/anonyz.html', html);
console.log(
  `dist/anonyz.html ${(html.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(html).digest('hex')}`,
);

// Server: stejný kód detekce a zápisu dokumentů, jen části závislé na prohlížeči mají náhradu ve složce server/.
const onServer = {
  name: 'server',
  setup(b) {
    b.onResolve({ filter: /\/(?:assets|ocr-engine)\.ts$/ }, (a) => ({
      path: path.resolve('server', path.basename(a.path)),
    }));
    // Hlavní soubor knihovny by na serveru zbytečně načítal ONNX Runtime pro prohlížeč, který v obrazu Dockeru není.
    b.onResolve({ filter: /^@doccloak\/core$/ }, () => ({
      path: '../../node_modules/@doccloak/core/dist/doc.js',
      external: true,
    }));
  },
};
fs.rmSync('dist/server', { recursive: true, force: true });
await build({
  entryPoints: ['server/index.ts', 'server/job.ts', 'server/model.ts', 'server/cli.ts'],
  outdir: 'dist/server',
  bundle: true,
  splitting: true, // knihovny pro dokumenty se načtou, až když přijde soubor
  chunkNames: 'cast-[hash]',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  plugins: [onServer],
  logLevel: 'warning',
});
const data = (name, content) => {
  const to = 'dist/server/data/' + name;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, content);
};
data('csp.txt', `${csp}; frame-ancestors 'none'`);
data('anonyz.html.gz', gzipSync(html, { level: 9 }));
data('openapi.json', JSON.stringify(openapi(version), null, 1));
for (const n of ['model.onnx', 'tokenizer.json', 'ces.traineddata']) data(n, files[n]);
for (const [n, f] of Object.entries(zip.files)) data(n, await f.async('nodebuffer'));
