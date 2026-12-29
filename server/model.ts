/** Vlákno s jednou kopií modelu. */
import fs from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { answer } from '../src/model.worker.ts';
import { BASE } from './assets.ts';

const read = (f: string) => new Uint8Array(fs.readFileSync(BASE + f));
const ready = answer({ model: read('model.onnx'), tokenizer: read('tokenizer.json') });
void ready.then((r) => parentPort!.postMessage('error' in r ? { failed: r.error } : { ready: true }));
parentPort!.on('message', async (text: string) => {
  const r = await ready;
  parentPort!.postMessage('error' in r ? r : await answer({ text }));
});
