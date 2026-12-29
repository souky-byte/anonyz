/** Soubor .anonyz s rozdělanou prací: původní dokumenty a všechna rozhodnutí. Volitelně zašifrovaný heslem. */
import JSZip from 'jszip';
import { decrypt, encrypt, isEncrypted } from './crypt.ts';
import { resume, snapshot, type Work } from './state.ts';

export async function saveWork(password: string): Promise<Blob> {
  const { work, files } = snapshot();
  const zip = new JSZip();
  zip.file('prace.json', JSON.stringify(work));
  files.forEach((f, i) => zip.file(`soubory/${i}/${f.name.replace(/[\\/]/g, '_')}`, f));
  const b = (await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })) as Uint8Array<ArrayBuffer>;
  return new Blob([password ? await encrypt(b, password) : b], { type: 'application/octet-stream' });
}
/** Vrací false, když soubor potřebuje heslo. */
export async function openWork(file: File, password?: string): Promise<boolean> {
  let b = new Uint8Array(await file.arrayBuffer());
  if (isEncrypted(b)) {
    if (!password) return false;
    b = await decrypt(b, password);
  }
  const bad = () => new Error('Tohle není soubor s rozdělanou prací, nebo je poškozený.');
  let zip;
  try {
    zip = await JSZip.loadAsync(b);
  } catch {
    throw bad();
  }
  const json = await zip.file('prace.json')?.async('string');
  let work: Work;
  try {
    work = JSON.parse(json!);
  } catch {
    throw bad();
  }
  if (work?.format !== 'anonyz-prace' || !Array.isArray(work.docs)) throw bad();
  if (![1, 2].includes(work.verze)) throw new Error('Tuhle práci uložila novější verze Anonyzu. Otevřete ji v ní.');
  const files: File[] = [];
  for (let i = 0; i < work.docs.length; i++) {
    const f = Object.values(zip.files).find((x) => !x.dir && x.name.startsWith(`soubory/${i}/`));
    if (!f) throw bad();
    files.push(new File([await f.async('arraybuffer')], f.name.split('/').slice(2).join('/')));
  }
  resume(work, files);
  return true;
}
