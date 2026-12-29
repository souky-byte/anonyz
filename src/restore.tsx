import { useState } from 'preact/hooks';
import { readDocx, writeRestoredDocxWithReport } from '@doccloak/core/dom';
import { explain } from './docs.ts';
import { applySpans } from './text.ts';
import { isLocked, openKey, restoreSpans, type KeyFile } from './vault.ts';
import { save } from './panel.tsx';
import { FileButton, Icon, Secret } from './ui.tsx';

export function Restore() {
  const [key, setKey] = useState<KeyFile | null>(null);
  const [lock, setLock] = useState('');
  const [text, setText] = useState('');
  const [out, setOut] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const report = (n: number, unknown: string[]) =>
    setMsg(`Doplněno na ${n} místech.` + (unknown.length ? ` Bez údaje v klíči zůstaly: ${unknown.join(', ')}.` : ''));
  const guard = (fn: () => Promise<void>) => {
    setErr('');
    setMsg('');
    setOut(null);
    fn().catch((e) => setErr(explain(e)));
  };
  const file = (f: File) =>
    guard(async () => {
      if (!/\.docx$/i.test(f.name)) return setText(await f.text());
      const x = await readDocx(f);
      const r = restoreSpans(x.plainText, key!);
      const w = await writeRestoredDocxWithReport(x, r.spans, {
        restoreText: (t) => applySpans(t, restoreSpans(t, key!).spans),
      });
      save(w.blob, 's-udaji.docx');
      report(r.spans.length, r.unknown);
    });
  return (
    <main class="start">
      <div class="card prose">
        <h1>Vrátit údaje do odpovědi od AI</h1>
        <p>
          Značky jako [OSOBA_4829] nahradíme skutečnými údaji z převodního klíče. I tohle se děje jen na vašem zařízení.
        </p>
        <FileButton
          id="klic-soubor"
          accept=".json"
          primary={!key}
          onFiles={([f]) =>
            guard(async () => {
              const t = await f.text();
              setLock('');
              if (isLocked(t)) {
                setKey(null);
                setLock(t);
              } else setKey(await openKey(t));
            })
          }
        >
          <Icon n="key" />
          {key ? 'Vybrat jiný klíč' : 'Vybrat převodní klíč'}
        </FileButton>
        {lock && !key && (
          <Secret
            label="Klíč je chráněný heslem"
            action="Odemknout"
            onSubmit={(p) =>
              guard(async () => {
                setKey(await openKey(lock, p));
                setLock('');
              })
            }
          />
        )}
        {!key && !lock && <p class="soft">Soubor anonyz-klic.json jste si uložili spolu s anonymním dokumentem.</p>}
        {key && (
          <>
            <p role="status" class="soft">
              Klíč obsahuje údajů: {Object.keys(key.znacky).length}.
            </p>
            <label for="odpoved">Odpověď od AI</label>
            <textarea id="odpoved" rows={9} value={text} onInput={(e) => setText(e.currentTarget.value)} />
            <div class="row">
              <button
                type="button"
                class="primary"
                disabled={!text.trim()}
                onClick={() =>
                  guard(async () => {
                    const r = restoreSpans(text, key);
                    setOut(applySpans(text, r.spans));
                    report(r.spans.length, r.unknown);
                  })
                }
              >
                Vrátit údaje
              </button>
              <FileButton accept=".docx,.txt,.md" onFiles={([f]) => file(f)}>
                Načíst Word nebo text
              </FileButton>
            </div>
          </>
        )}
        {err && (
          <p class="error" role="alert">
            {err}
          </p>
        )}
        {msg && <p role="status">{msg}</p>}
        {out !== null && (
          <>
            <label for="vysledek">Výsledek s údaji</label>
            <textarea id="vysledek" rows={9} readOnly value={out} />
            <button
              type="button"
              onClick={() => save(new Blob([out], { type: 'text/plain;charset=utf-8' }), 's-udaji.txt')}
            >
              Uložit jako text
            </button>
          </>
        )}
      </div>
    </main>
  );
}
