// Měření detekce v Node: node test/bench.mjs [dev|holdout] [--detail]
import fs from 'node:fs';
import { createRedactor } from '@newmean-ai/pii';
import { detect, OFF } from '../src/detect/index.ts';
import { parse } from './corpus/gen.mjs';
import { score } from './corpus/score.mjs';
const dir = new URL('../vendor/model/', import.meta.url);
const file = (u) => new Response(fs.readFileSync(new URL(String(u).replace('https://model.invalid/', ''), dir)));
const red = await createRedactor({
  size: 'large',
  modelUrl: 'https://model.invalid/',
  fetch: async (u) => file(u),
  cache: false,
  sensitivity: Number(process.env.S ?? 0),
});
let bad = 0;
for (const s of process.argv[2] && !process.argv[2].startsWith('-') ? [process.argv[2]] : ['dev', 'holdout']) {
  let t = 0,
    f = 0,
    k = 0,
    o = 0;
  for (const [name, src] of Object.entries((await import(`./corpus/${s}.mjs`)).default)) {
    const d = parse(src);
    const found = detect(d.text, await red.detect(d.text)).filter((x) => !OFF.includes(x.type));
    const r = score(d, found);
    t += r.total;
    f += r.full;
    k += r.keep;
    o += r.over.length;
    if (process.argv.includes('--detail') || r.miss.length || r.over.length)
      console.log(
        name,
        `${r.full}/${r.total}`,
        r.miss.length ? '| unik: ' + r.miss.map((m) => m.type + ':' + m.value).join('; ') : '',
        r.over.length ? '| navíc: ' + r.over.map((m) => m.value).join('; ') : '',
      );
    if (process.argv.includes('--show'))
      console.log(found.map((x) => `${x.type}${x.sure ? '' : '?'}<${d.text.slice(x.start, x.end)}>`).join(' '));
  }
  console.log(`== ${s}: nalezeno ${f}/${t}, zakryto zbytečně ${o}/${k}`);
  bad += f / t < 0.97 ? 1 : 0;
}
process.exit(bad ? 1 : 0);
