// Jednorázově stáhne model a češtinu pro OCR a ověří jejich otisk. Jen při sestavení, nikdy za běhu.
import { createHash } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path';
const HF = 'https://huggingface.co/newmean-ai/pii-large/resolve/v1.1.0/';
const files = [
  ['vendor/model/onnx/model_q4e.onnx', HF + 'onnx/model_q4e.onnx', '576a030d803517d21423a2dc97d7a83fcb68563eec768ee7fbb0d95da91def40'],
  ['vendor/model/tokenizer.web.json', HF + 'tokenizer.web.json', '11838f41d00124e43170c8f4e6d025ac5ea301ffee40bc0508b1a412c4fbf11d'],
  ['vendor/ces.traineddata', 'https://github.com/tesseract-ocr/tessdata_fast/raw/4.1.0/ces.traineddata', '934bcaf97ef3348413263331131c9fa7f55f30db333c711929c124fb635f7e1b'],
];
const sha = (b) => createHash('sha256').update(b).digest('hex');
await Promise.all(files.map(async ([to, url, want]) => {
  if (fs.existsSync(to) && sha(fs.readFileSync(to)) === want) return console.log('beze změny', to);
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); const b = Buffer.from(await r.arrayBuffer());
  if (sha(b) !== want) throw new Error(`${to}: otisk nesouhlasí, soubor neukládám`);
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, b); console.log('staženo', to);
}));
