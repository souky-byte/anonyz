/** Dělí text na konci řádků nebo vět a pouští kusy na víc vláken najednou. Společné pro prohlížeč i server. */
import type { ModelSpan } from './detect/types.ts';

const SIZE = 4000;
export async function detectInChunks(
  text: string,
  lanes: number,
  run: (chunk: string, lane: number) => Promise<ModelSpan[]>,
  onProgress?: (part: number) => void,
): Promise<ModelSpan[]> {
  const chunks: [number, number][] = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + SIZE);
    if (end < text.length) {
      // Hledá se jen v tomto kusu. Bez výřezu by se u textu bez konců řádků pokaždé prošel celý dokument.
      const part = text.slice(at, end + 2);
      const nl = Math.max(part.lastIndexOf('\n', SIZE), part.lastIndexOf('. ', SIZE));
      if (nl > SIZE / 2) end = at + nl + 1;
      else {
        const sp = part.lastIndexOf(' ', SIZE);
        if (sp > 0) end = at + sp;
      }
    }
    chunks.push([at, end]);
    at = end;
  }
  const out: ModelSpan[] = [];
  let next = 0,
    done = 0;
  const lane = async (n: number) => {
    for (let c; (c = chunks[next++]);) {
      const [from, to] = c;
      for (const s of await run(text.slice(from, to), n))
        out.push({ label: s.label, start: s.start + from, end: s.end + from });
      onProgress?.((done += to - from) / text.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, chunks.length) }, (_, n) => lane(n)));
  return out.sort((a, b) => a.start - b.start);
}
