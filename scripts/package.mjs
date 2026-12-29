// dist/anonyz-<verze>.zip: přenosná složka na flashku i pro instalaci. Stejný obsah dá vždy stejný zip.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import JSZip from 'jszip';
const { version } = JSON.parse(fs.readFileSync('package.json'));
const dir = `anonyz-${version}/`;
const zip = new JSZip();
const sums = [];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const add = (name, data, mode = 0o644) =>
  zip.file(dir + name, data, {
    date: new Date(Date.UTC(2026, 0, 1)),
    unixPermissions: 0o100000 | mode,
    createFolders: false,
  });
for (const [name, from] of [
  ['anonyz.html', 'dist/anonyz.html'],
  ['anonyz.svg', 'assets/logo.svg'],
  ['CTI-ME.txt', 'prenosna/CTI-ME.txt'],
  ['instalovat-windows.cmd', 'prenosna/instalovat-windows.cmd'],
  ['instalovat-linux-macos.sh', 'prenosna/instalovat-linux-macos.sh'],
  ['LICENSE', 'LICENSE'],
  ['NOTICE', 'NOTICE'],
  ['THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_LICENSES.txt'],
]) {
  let b = fs.readFileSync(from);
  if (name === 'CTI-ME.txt') b = Buffer.from('\ufeff' + b.toString().replace(/\n/g, '\r\n')); // Poznámkový blok
  add(name, b, name.endsWith('.sh') ? 0o755 : 0o644);
  sums.push(`${sha(b)}  ${name}\n`);
}
add('SHA256SUMS.txt', sums.join(''));
const out = await zip.generateAsync({
  type: 'nodebuffer',
  platform: 'UNIX',
  compression: 'DEFLATE',
  compressionOptions: { level: 9 },
});
fs.writeFileSync(`dist/anonyz-${version}.zip`, out);
fs.writeFileSync('dist/SHA256SUMS.txt', `${sha(out)}  anonyz-${version}.zip\n` + sums[0]);
console.log(`dist/anonyz-${version}.zip ${(out.length / 1e6).toFixed(1)} MB`);
