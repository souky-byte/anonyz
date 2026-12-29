/** Ochrana souboru heslem: AES-256-GCM, klíč z hesla přes PBKDF2. Stejný formát čte stránka, server i příkazová řádka. */
const MAGIC = new TextEncoder().encode('ANONYZ1\n');
const ROUNDS = 600_000;
/** Prohlížeč šifruje jen na stránce z disku nebo přes HTTPS, ne přes obyčejné http ve vnitřní síti. */
export const canEncrypt = () => !!globalThis.crypto?.subtle;
async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (!canEncrypt()) throw new Error('Šifrování tu prohlížeč nepovolí. Otevřete aplikaci z disku nebo přes HTTPS.');
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS },
    k,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function encrypt(data: Uint8Array<ArrayBuffer>, password: string): Promise<Uint8Array<ArrayBuffer>> {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, await derive(password, salt), data),
  );
  const out = new Uint8Array(36 + body.length);
  out.set(MAGIC);
  out.set(salt, 8);
  out.set(iv, 24);
  out.set(body, 36);
  return out;
}
export const isEncrypted = (b: Uint8Array) => b.length > 52 && MAGIC.every((x, i) => b[i] === x);
export async function decrypt(b: Uint8Array<ArrayBuffer>, password: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = await derive(password, b.slice(8, 24));
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(24, 36), additionalData: MAGIC }, key, b.slice(36)),
    );
  } catch {
    throw new Error('Heslo nesouhlasí, nebo je soubor poškozený.');
  }
}
export const sha256 = async (b: ArrayBuffer): Promise<string | null> =>
  canEncrypt()
    ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('')
    : null;
