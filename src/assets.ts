/**
 * Model, OCR a písma jsou vložené přímo v HTML. Stránka nic nestahuje:
 * `fetch` je nahrazený funkcí, která umí jen vložené soubory a blob:/data: adresy.
 */
import JSZip from 'jszip';

export const BASE = 'https://soubor.invalid/';
const cache = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

export function asset(name: string): Promise<Uint8Array<ArrayBuffer>> {
  let p = cache.get(name);
  if (!p) cache.set(name, (p = load(name)));
  return p;
}

async function load(name: string) {
  const el = document.getElementById('soubor:' + name);
  if (!el) throw new Error(`V aplikaci chybí soubor ${name}`);
  const b64 = el.textContent!.trim();
  const U8 = Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> };
  const gz = U8.fromBase64 ? U8.fromBase64(b64) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Uint8Array(
    await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
}

const urls = new Map<string, Promise<string>>();
/** blob: adresa vloženého skriptu (workery a jádro OCR). */
export function assetUrl(name: string, type = 'text/javascript'): Promise<string> {
  let p = urls.get(name);
  if (!p) urls.set(name, (p = asset(name).then((b) => URL.createObjectURL(new Blob([b], { type })))));
  return p;
}

let pdfZip: Promise<JSZip> | undefined;
async function virtual(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  pdfZip ??= asset('pdf.zip').then((b) => JSZip.loadAsync(b));
  const f = (await pdfZip).file(path);
  return f ? new Uint8Array(await f.async('arraybuffer')) : null;
}

// PDF.js žádá modulový worker a při otevření z disku ho ještě obalí dalším. Safari takový nespustí, proto dostane rovnou obyčejný skript.
const NativeWorker = globalThis.Worker;
let pdfWorkerUrl = '';
globalThis.Worker = class extends NativeWorker {
  constructor(url: string | URL, options?: WorkerOptions) {
    super(options?.type === 'module' ? pdfWorkerUrl : url);
  }
};
export const loadPdfWorker = async () => (pdfWorkerUrl = await assetUrl('pdf.worker.js'));

const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (/^(?:blob|data):/.test(url)) return nativeFetch(input, init);
  if (url.startsWith(BASE)) {
    const b = await virtual(url.slice(BASE.length));
    return b ? new Response(b) : new Response(null, { status: 404 });
  }
  throw new TypeError('Síť je v této aplikaci vypnutá.');
};
