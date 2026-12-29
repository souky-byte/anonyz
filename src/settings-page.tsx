/** Nastavení: slovník, vlastní vzory, výchozí volby a sdílení s ostatními. */
import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { ownCopy } from './own-copy.ts';
import { save } from './panel.tsx';
import { compile, DEFAULTS, parseSettings, settingsFile, typeIsOn, type Pattern, type Settings } from './settings.ts';
import * as S from './state.ts';
import { LABELS, TYPES } from './state.ts';
import { FileButton, Icon, Segments, Secret } from './ui.tsx';
import { isLocked, openKey } from './vault.ts';

type Draft = Omit<Settings, 'skryt' | 'nechat'> & { skryt: string; nechat: string };
const toDraft = (s: Settings): Draft => ({ ...s, skryt: s.skryt.join('\n'), nechat: s.nechat.join('\n') });
const lines = (t: string) => [
  ...new Set(
    t
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
function fromDraft(d: Draft): Settings {
  const vzory = d.vzory.map((p) => ({ nazev: p.nazev.trim(), vzor: p.vzor.trim() })).filter((p) => p.vzor);
  vzory.forEach((p) => compile(p.vzor));
  return parseSettings(
    JSON.stringify({
      format: 'anonyz-nastaveni',
      verze: 1,
      ...d,
      skryt: lines(d.skryt),
      nechat: lines(d.nechat),
      vzory,
    }),
  );
}
/** Rozepsané změny přežijí přepnutí na jinou záložku. */
const draft = signal<Draft | null>(null);

export function SettingsPage() {
  const locked = S.settings.value.zamceno;
  const d = draft.value ?? toDraft(S.settings.value);
  const [keep, setKeep] = useState(S.remembered.value);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState(S.settingsError.value);
  const [lock, setLock] = useState<File | null>(null);
  const set = (p: Partial<Draft>) => {
    draft.value = { ...d, ...p };
    setMsg('');
  };
  const guard = (fn: () => void | Promise<void>) => {
    setErr('');
    setMsg('');
    void (async () => {
      try {
        await fn();
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
  };
  const pattern = (i: number, p: Partial<Pattern>) =>
    set({ vzory: d.vzory.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const apply = () =>
    guard(() => {
      S.changeSettings(fromDraft(d), keep);
      draft.value = null;
      setMsg(
        keep && !S.remembered.value
          ? 'Nastavení platí, ale prohlížeč si ho nepovolil zapamatovat. Uložte si ho do souboru.'
          : keep
            ? 'Nastavení platí a prohlížeč si ho pamatuje.'
            : 'Nastavení platí do zavření stránky.',
      );
    });
  const list = (which: 'skryt' | 'nechat') => (
    <FileButton
      accept=".txt,.csv"
      onFiles={([f]) =>
        guard(async () => {
          const t = (await f.text())
            .replace(/^\ufeff/, '')
            .split(/\r?\n/)
            .map((l) =>
              l
                .replace(/"/g, '')
                .split(/[;,\t]/)
                .map((x) => x.trim())
                .filter(Boolean)
                .join(' '),
            )
            .join('\n');
          set({ [which]: lines(d[which] + '\n' + t).join('\n') });
        })
      }
    >
      Přidat ze souboru
    </FileButton>
  );
  const openLast = (f: File, password?: string) =>
    guard(async () => {
      const t = await f.text();
      if (isLocked(t) && !password) return setLock(f);
      S.continueKey(await openKey(t, password));
      setLock(null);
      setMsg('Navázáno na dřívější klíč. Stejné údaje dostanou stejné značky jako minule.');
    });
  return (
    <main class="start">
      <form
        class="card prose settings"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <h1>Nastavení</h1>
        {locked && (
          <p class="note">
            Nastavení zamkl správce{S.settings.value.organizace && ` (${S.settings.value.organizace})`}. Můžete si ho
            prohlédnout, změnit ho nejde.
          </p>
        )}
        <fieldset disabled={locked}>
          <section>
            <h2>Slovník</h2>
            <p class="soft">
              Každý výraz na vlastní řádek. Jména se najdou i v jiných pádech. Hvězdička zastoupí zbytek slova:{' '}
              <code>Krupičk*</code>.
            </p>
            <div class="two">
              <div>
                <label for="n-skryt">Vždy skrýt</label>
                <textarea
                  id="n-skryt"
                  rows={6}
                  placeholder={'Projekt Leden\nHedvika Brůnová'}
                  value={d.skryt}
                  onInput={(e) => set({ skryt: e.currentTarget.value })}
                />
                {!locked && list('skryt')}
              </div>
              <div>
                <label for="n-nechat">Nikdy neskrývat</label>
                <textarea
                  id="n-nechat"
                  rows={6}
                  placeholder={'Městský úřad Lhotka\nstarosta Jan Novák'}
                  value={d.nechat}
                  onInput={(e) => set({ nechat: e.currentTarget.value })}
                />
                {!locked && list('nechat')}
              </div>
            </div>
          </section>
          <section>
            <h2>Vlastní vzory</h2>
            <p class="soft">
              Pro čísla, která používá jen vaše firma. <code>#</code> je číslice, <code>?</code> písmeno, <code>*</code>{' '}
              libovolný konec. Příklad: <code>ZAM-#####</code>
            </p>
            {d.vzory.map((p, i) => (
              <div class="row pattern" key={i}>
                <input
                  aria-label="Název vzoru"
                  placeholder="Číslo zaměstnance"
                  value={p.nazev}
                  onInput={(e) => pattern(i, { nazev: e.currentTarget.value })}
                />
                <input
                  aria-label="Vzor"
                  placeholder="ZAM-#####"
                  value={p.vzor}
                  onInput={(e) => pattern(i, { vzor: e.currentTarget.value })}
                />
                <button type="button" onClick={() => set({ vzory: d.vzory.filter((_, k) => k !== i) })}>
                  Odebrat
                </button>
              </div>
            ))}
            <button type="button" id="n-vzor" onClick={() => set({ vzory: [...d.vzory, { nazev: '', vzor: '' }] })}>
              <Icon n="plus" />
              Přidat vzor
            </button>
          </section>
          <section>
            <h2>Co se má skrývat</h2>
            <div class="checks">
              {TYPES.map((t) => (
                <label key={t}>
                  <input
                    type="checkbox"
                    checked={typeIsOn(d, t)}
                    onChange={(e) => set({ druhy: { ...d.druhy, [t]: e.currentTarget.checked } })}
                  />
                  {LABELS[t][0]}
                </label>
              ))}
            </div>
          </section>
          <section>
            <h2>Výchozí způsob uložení</h2>
            <div class="choice">
              <span>Údaje nahradit</span>
              <Segments
                label="Výchozí nahrazení"
                value={d.nahrazeni}
                onChange={(nahrazeni) => set({ nahrazeni })}
                options={[
                  ['znacka', 'Značkou'],
                  ['popisek', 'Popiskem'],
                  ['pruh', 'Pruhem'],
                ]}
              />
            </div>
            <div class="choice">
              <span>Názvy souborů</span>
              <Segments
                label="Názvy souborů"
                value={d.nazvySouboru}
                onChange={(nazvySouboru) => set({ nazvySouboru })}
                options={[
                  ['obecne', 'Obecné'],
                  ['puvodni', 'Podle původních'],
                ]}
              />
              <p class="soft">
                {d.nazvySouboru === 'obecne'
                  ? 'dokument-anonymni.pdf. Původní název často prozradí jméno klienta.'
                  : 'Skryté údaje, známá jména a dlouhá čísla v názvu nahradí X. Název přesto před odesláním zkontrolujte.'}
              </p>
            </div>
            <label class="opt">
              <input
                type="checkbox"
                checked={d.obrazky === 'odstranit'}
                onChange={(e) => set({ obrazky: e.currentTarget.checked ? 'odstranit' : 'nechat' })}
              />
              <span>Odstraňovat obrázky z Wordu, Excelu a prezentací</span>
            </label>
            <label class="opt">
              <input
                type="checkbox"
                checked={d.cislaVTabulkach === 'odstranit'}
                onChange={(e) => set({ cislaVTabulkach: e.currentTarget.checked ? 'odstranit' : 'nechat' })}
              />
              <span>
                Odstraňovat všechna čísla z buněk tabulek<small>Třeba mzdy. Zmizí i data a vzorce.</small>
              </span>
            </label>
          </section>
          <section>
            <details>
              <summary>Pro správce ve firmě</summary>
              <div class="stack">
                <label for="n-org">Organizace</label>
                <input
                  id="n-org"
                  value={d.organizace}
                  placeholder="Zobrazí se v protokolu"
                  onInput={(e) => set({ organizace: e.currentTarget.value })}
                />
                <label for="n-pokyny">Pokyny pro lidi</label>
                <textarea
                  id="n-pokyny"
                  rows={3}
                  placeholder="S dotazy na Janu z právního, linka 123. Hotové dokumenty ukládejte do složky Zveřejnit."
                  value={d.pokyny}
                  onInput={(e) => set({ pokyny: e.currentTarget.value })}
                />
                <label class="opt">
                  <input
                    type="checkbox"
                    checked={d.zamceno}
                    onChange={(e) => set({ zamceno: e.currentTarget.checked })}
                  />
                  <span>
                    Zamknout nastavení
                    <small>Platí v kopii aplikace a na serveru. Jednotlivé údaje při kontrole půjde dál odkrýt.</small>
                  </span>
                </label>
              </div>
            </details>
          </section>
        </fieldset>
        {!locked && (
          <>
            <label class="opt">
              <input
                type="checkbox"
                id="n-pamatovat"
                checked={keep}
                onChange={(e) => {
                  setKeep(e.currentTarget.checked);
                  setMsg('');
                }}
              />
              <span>
                Pamatovat v tomto prohlížeči<small>Na cizím počítači nezapínejte. Slovník může obsahovat jména.</small>
              </span>
            </label>
            <div class="row">
              <button type="submit" id="n-pouzit" class="primary">
                Použít nastavení
              </button>
              <button
                type="button"
                onClick={() => {
                  draft.value = toDraft(DEFAULTS);
                  setKeep(false);
                  setMsg('Výchozí hodnoty jsou vyplněné. Potvrďte je tlačítkem Použít nastavení.');
                }}
              >
                Vrátit výchozí
              </button>
            </div>
          </>
        )}
        {err && (
          <p class="error" role="alert">
            {err}
          </p>
        )}
        {msg && (
          <p class="ok" role="status">
            {msg}
          </p>
        )}
        <section>
          <h2>Sdílet s ostatními</h2>
          <div class="row">
            <button
              type="button"
              id="n-soubor"
              onClick={() =>
                guard(() =>
                  save(new Blob([settingsFile(fromDraft(d))], { type: 'application/json' }), 'anonyz-nastaveni.json'),
                )
              }
            >
              Uložit do souboru
            </button>
            {!locked && (
              <FileButton
                id="n-nacist"
                accept=".json"
                onFiles={([f]) =>
                  guard(async () => {
                    draft.value = toDraft(parseSettings(await f.text()));
                    setMsg('Nastavení je načtené. Potvrďte ho tlačítkem Použít nastavení.');
                  })
                }
              >
                Načíst ze souboru
              </FileButton>
            )}
            <button type="button" id="n-kopie" onClick={() => guard(() => save(ownCopy(fromDraft(d)), 'anonyz.html'))}>
              Vytvořit kopii aplikace s nastavením
            </button>
          </div>
          <p class="soft">
            Kopii aplikace rozešlete kolegům nebo uložte na flashku. Otevře se rovnou s tímto nastavením. Soubor s
            nastavením umí i server a příkazová řádka.
          </p>
        </section>
        <section>
          <h2>Navázat na dřívější klíč</h2>
          <p class="soft">
            Vyberte převodní klíč z minula a stejní lidé dostanou stejné značky i v nových dokumentech.
            {S.continued.value > 0 && ` Navázáno, údajů v klíči: ${S.continued.value}.`}
          </p>
          {lock ? (
            <Secret label="Klíč je chráněný heslem" action="Odemknout" onSubmit={(p) => openLast(lock, p)} />
          ) : (
            <FileButton id="n-klic" accept=".json" onFiles={([f]) => openLast(f)}>
              <Icon n="key" />
              Vybrat klíč
            </FileButton>
          )}
        </section>
      </form>
    </main>
  );
}
