/** Práce s prostým textem bez knihoven pro dokumenty. Server díky tomu na text odpoví několikrát rychleji. */
export interface Replacement {
  start: number;
  end: number;
  replacement: string;
}

export function applySpans(text: string, spans: Replacement[]): string {
  const out: string[] = [];
  let at = 0;
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    if (s.start < at) continue;
    out.push(text.slice(at, s.start), s.replacement);
    at = s.end;
  }
  out.push(text.slice(at));
  return out.join('');
}

const plain = (s: string) => s.replace(/\s+/g, ' ');
/**
 * Poslední pojistka: žádný zakrytý údaj nesmí být v hotovém souboru.
 * Text se projde jednou, údaje se hledají podle prvních čtyř znaků. Dokument jich může mít tisíce.
 */
export function cleanCheck(values: string[]): (out: string) => void {
  const byHead = new Map<string, string[]>(),
    first = new Uint8Array(65536);
  for (const raw of new Set(values)) {
    if (raw.replace(/[^\p{L}\p{N}]/gu, '').length < 4) continue;
    const v = plain(raw.trim()),
      head = v.slice(0, 4);
    first[v.charCodeAt(0)] = 1;
    const l = byHead.get(head);
    if (l) l.push(v);
    else byHead.set(head, [v]);
  }
  return (out) => {
    if (!byHead.size) return;
    const text = plain(out);
    for (let i = 0; i < text.length; i++) {
      if (!first[text.charCodeAt(i)]) continue;
      for (const v of byHead.get(text.slice(i, i + 4)) ?? [])
        if (text.startsWith(v, i) && !/[\p{L}\p{N}]/u.test((text[i - 1] ?? '') + (text[i + v.length] ?? '')))
          throw new Error(`Závěrečná kontrola našla v souboru údaj, který měl zmizet („${v}“). Soubor proto nevydáme.`);
    }
  };
}

/** Náhrady v textu i se závěrečnou kontrolou. */
export function writeText(text: string, edits: Replacement[]): string {
  const out = applySpans(text, edits);
  cleanCheck(edits.map((e) => text.slice(e.start, e.end)))(out);
  return out;
}
