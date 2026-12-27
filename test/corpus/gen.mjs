// Smyšlené, ale kontrolně platné identifikátory. Žádný údaj nepatří skutečné osobě.
export const rc = (y, m, d, f, n) => {
  const p2 = (x) => String(x).padStart(2, '0');
  const head = p2(y % 100) + p2(m + (f ? 50 : 0)) + p2(d);
  for (let i = n; ; i++) {
    const nine = head + String(i).padStart(3, '0');
    const r = Number(nine) % 11;
    if (r < 10) return `${head}/${String(i).padStart(3, '0')}${r}`;
  }
};
const W = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];
const ok11 = (s) => [...s.padStart(10, '0')].reduce((a, c, i) => a + c * W[i], 0) % 11 === 0;
export const acct = (n, bank, prefix) => {
  let a = n; while (!ok11(String(a))) a++;
  let p = prefix; if (p) while (!ok11(String(p))) p++;
  return `${p ? p + '-' : ''}${a}/${bank}`;
};
export const iban = (n, bank, prefix = 0) => {
  const [l] = acct(n, bank, prefix).split('/'); const [a, p = '0'] = l.split('-').reverse();
  const b = bank + p.padStart(6, '0') + a.padStart(10, '0');
  const chk = 98n - (BigInt(b + '123500') % 97n); // CZ=1235
  return ('CZ' + String(chk).padStart(2, '0') + b).replace(/(.{4})(?=.)/g, '$1 ');
};
export const card = (s) => {
  let sum = 0; [...s].reverse().forEach((c, i) => { let v = +c; if (i % 2 === 0) { v *= 2; if (v > 9) v -= 9; } sum += v; });
  return (s + ((10 - (sum % 10)) % 10)).replace(/(.{4})(?=.)/g, '$1 ');
};
export const ico = (n) => {
  const s = String(n).padStart(7, '0'); const m = [...s].reduce((a, c, i) => a + c * (8 - i), 0) % 11;
  return s + (m === 0 ? 1 : m === 1 ? 0 : 11 - m);
};
/** «TYP|hodnota» = musí zmizet, ‹hodnota› = má zůstat. */
export function parse(src) {
  let text = ''; const pii = [], keep = []; let last = 0;
  for (const m of src.matchAll(/«([A-Z]+)\|([^»]+)»|‹([^›]+)›/g)) {
    text += src.slice(last, m.index); const start = text.length; const v = m[2] ?? m[3];
    text += v; (m[1] ? pii : keep).push({ type: m[1], start, end: text.length, value: v }); last = m.index + m[0].length;
  }
  return { text: text + src.slice(last), pii, keep };
}
