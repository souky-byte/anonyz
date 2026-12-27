/** Spočítá, kolik označených údajů pokryly zakryté úseky [{start,end}]. */
export function score(doc, spans) {
  const cov = new Uint8Array(doc.text.length); for (const s of spans) cov.fill(1, s.start, s.end);
  const part = (e) => { let n = 0, t = 0; for (let i = e.start; i < e.end; i++) if (/[\p{L}\p{N}]/u.test(doc.text[i])) { t++; n += cov[i]; } return n / t; };
  const miss = doc.pii.map((e) => ({ ...e, c: part(e) })).filter((e) => e.c < 1);
  const over = doc.keep.map((e) => ({ ...e, c: part(e) })).filter((e) => e.c > 0);
  return { total: doc.pii.length, full: doc.pii.length - miss.length, miss, keep: doc.keep.length, over };
}
/** Z výstupu se značkami [TYP_123] zpětně odvodí zakryté úseky. */
export function align(src, out, re = /\[[\p{Lu}_]+_?\d+\]|█+/gu) {
  const lits = out.split(re), spans = []; let pos = 0;
  lits.forEach((l, i) => {
    if (i === 0) { pos = l.length; return; }
    const at = l === '' ? (i === lits.length - 1 ? src.length : pos + 1) : src.indexOf(l, pos + 1);
    if (at < 0) throw new Error('zarovnání selhalo: ' + JSON.stringify(l.slice(0, 40)));
    spans.push({ start: pos, end: at }); pos = at + l.length;
  });
  return spans;
}
