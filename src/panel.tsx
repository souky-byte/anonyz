/** Pravý sloupec: přehled nálezů a uložení. */
import { useEffect, useState } from 'preact/hooks';
import JSZip from 'jszip';
import { canEncrypt } from './crypt.ts';
import { explain, KIND_NAME } from './docs.ts';
import { report, type ReportDoc } from './report.ts';
import * as S from './state.ts';
import { LABELS, TYPES, type Doc } from './state.ts';
import type { PiiType } from './detect/types.ts';
import { hue, Icon, Secret, Segments } from './ui.tsx';
import { lockKey, type KeyFile } from './vault.ts';

export function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export function Panel({ d, groups, onFocus }: { d: Doc; groups: S.Group[]; onFocus: (k: string) => void }) {
  const byType = new Map<PiiType, S.Group[]>();
  for (const g of groups) {
    const l = byType.get(g.type);
    if (l) l.push(g);
    else byType.set(g.type, [g]);
  }
  return (
    <>
      <div class="finds">
        <h2>Co se skryje</h2>
        {!groups.length && <p>Nic jsme nenašli. Dokument přesto projděte a chybějící údaje označte.</p>}
        <div class="types">
          {TYPES.filter((t) => byType.has(t)).map((t) => (
            <Kind key={t} t={t} list={byType.get(t)!} onFocus={onFocus} />
          ))}
        </div>
        <AddTerm pdf={!!d.opened!.pdf} />
      </div>
      <Export d={d} />
    </>
  );
}

/** Jeden druh údajů. Seznam se vykreslí až po rozbalení, u velké tabulky jde o tisíce řádků. */
function Kind({ t, list, onFocus }: { t: PiiType; list: S.Group[]; onFocus: (k: string) => void }) {
  const [open, setOpen] = useState(false);
  const n = list.filter((g) => S.isHidden(g.key, t)).length;
  return (
    <details class={hue(t)} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <i class="dot" />
        <span>{LABELS[t][0]}</span>
        <span class="num">{n === list.length ? n : `${n} z ${list.length}`}</span>
        <input
          type="checkbox"
          class="switch"
          aria-label={`Skrýt: ${LABELS[t][0]}`}
          checked={n > 0}
          indeterminate={n > 0 && n < list.length}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => S.setType(t, e.currentTarget.checked)}
        />
      </summary>
      {open && (
        <ul>
          {list.map((g) => (
            <li key={g.key}>
              <label>
                <input
                  type="checkbox"
                  checked={S.isHidden(g.key, t)}
                  onChange={(e) => S.decide(g.key, e.currentTarget.checked)}
                />
                <span class={g.sure || S.seen.value[g.key] ? '' : 'maybe'}>{g.value}</span>
              </label>
              <button type="button" class="link" title="Ukázat v dokumentu" onClick={() => onFocus(g.key)}>
                {g.count}×
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
/** Pole „Něco chybí?“ má vlastní stav, aby psaní nepřekreslovalo celý přehled. */
function AddTerm({ pdf }: { pdf: boolean }) {
  const [add, setAdd] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <form
      class="add"
      onSubmit={(e) => {
        e.preventDefault();
        const n = S.addManual(add);
        setMsg(n ? `Skryto na ${n} ${n === 1 ? 'místě' : 'místech'}.` : 'V dokumentu jsme to nenašli.');
        if (n) setAdd('');
      }}
    >
      <label for="dalsi">Něco chybí?</label>
      <div class="row join">
        <input id="dalsi" placeholder="Slovo nebo jméno" value={add} onInput={(e) => setAdd(e.currentTarget.value)} />
        <button type="submit" disabled={!add.trim()}>
          Skrýt
        </button>
      </div>
      <p role="status" class="soft">
        {msg || (pdf ? 'Nebo přetáhněte myší přes plochu na straně.' : 'Nebo text označte myší v dokumentu.')}
      </p>
    </form>
  );
}

/** Schránka: novější rozhraní funguje jen na zabezpečené stránce, jinak zbývá starší cesta. */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    /* zkusí se starší způsob */
  }
  const t = document.createElement('textarea');
  t.value = text;
  t.style.position = 'fixed';
  document.body.append(t);
  t.select();
  const ok = document.execCommand('copy');
  t.remove();
  if (!ok) throw new Error('Prohlížeč kopírování nepovolil. Uložte dokument do souboru.');
}
type Done = { notes: string[]; reports: ReportDoc[]; key: KeyFile | null; copied: boolean };

function Export({ d }: { d: Doc }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [locking, setLocking] = useState(false);
  const o = d.opened!;
  const ready = S.docs.value.filter((x) => x.state === 'hotovo');
  const checked = ready.filter((x) => x.checked);
  const many = S.docs.value.length > 1;
  const images = o.images > 0 && !S.asText.value;
  const cells = /^(?:xlsx|ods)$/.test(o.kind);
  const keepName = S.settings.value.nazvySouboru === 'puvodni';
  useEffect(() => {
    setErr('');
    setDone(null);
    setLocking(false);
  }, [
    d.id,
    d.findings,
    d.checked,
    d.regions,
    d.removed,
    S.decisions.value,
    S.typeOn.value,
    S.style.value,
    S.asText.value,
    S.dropImages.value,
    S.dropNumbers.value,
  ]);
  const go = async (list: Doc[], clip = false) => {
    setBusy(true);
    setErr('');
    setDone(null);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const used = new Set<string>();
      const notes: string[] = [];
      const reports: ReportDoc[] = [];
      if (clip) {
        const r = await S.exportDoc(list[0], used, true);
        await copy((await r.blob.text()).replace(/^\ufeff/, ''));
      } else if (list.length === 1 && !many) {
        const r = await S.exportDoc(list[0], used);
        notes.push(...r.notes);
        const name = (keepName ? r.base + '-anonymni' : 'dokument-anonymni') + r.ext;
        reports.push({ ...r.report, output: name });
        save(r.blob, name);
      } else {
        const zip = new JSZip();
        const taken = new Set<string>();
        for (const x of list) {
          let r;
          try {
            r = await S.exportDoc(x, used);
          } catch (e) {
            throw new Error(`${x.name}: ${explain(e)}`);
          }
          const i = String(S.docs.value.indexOf(x) + 1).padStart(2, '0');
          let name = keepName ? r.base + '-anonymni' : `dokument-${i}`;
          if (taken.has(name + r.ext)) name += '-' + i;
          taken.add(name + r.ext);
          zip.file(name + r.ext, r.blob);
          reports.push({ ...r.report, output: name + r.ext });
          notes.push(...r.notes.map((n) => `Dokument ${i}: ${n}`));
        }
        save(await zip.generateAsync({ type: 'blob' }), 'dokumenty-anonymni.zip');
      }
      setDone({ notes, reports, copied: clip, key: used.size ? S.vault.keyFile(used) : null });
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  };
  const saveKey = async (password: string) => {
    try {
      save(
        new Blob([password ? await lockKey(done!.key!, password) : JSON.stringify(done!.key, null, 1)], {
          type: 'application/json',
        }),
        'anonyz-klic.json',
      );
      setLocking(false);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const protocol = () =>
    save(
      new Blob(
        [
          '\ufeff',
          report(done!.reports, {
            version: document.documentElement.dataset.verze!,
            style: S.style.value,
            organizace: S.settings.value.organizace,
            checked: true,
          }),
        ],
        { type: 'text/plain;charset=utf-8' },
      ),
      'protokol-o-anonymizaci.txt',
    );
  const HINT = {
    znacka: 'Jako [OSOBA_4829]. Hodí se pro ChatGPT nebo Claude, údaje půjde vrátit.',
    popisek: 'Jako [jméno]. Text zůstane čitelný, údaje už vrátit nepůjde.',
    pruh: 'Hodí se pro zveřejnění. Údaje už vrátit nepůjde.',
  };
  return (
    <div class="export">
      <div class="choice">
        <span>Údaje nahradit</span>
        <Segments
          label="Údaje nahradit"
          value={S.style.value}
          onChange={(v) => (S.style.value = v)}
          options={[
            ['znacka', 'Značkou'],
            ['popisek', 'Popiskem'],
            ['pruh', 'Pruhem'],
          ]}
        />
        <p class="soft">{HINT[S.style.value]}</p>
      </div>
      {(o.kind !== 'text' || o.rebuild) && (
        <div class="choice">
          <span>Uložit jako</span>
          <Segments
            label="Uložit jako"
            value={S.asText.value ? 'text' : 'stejný'}
            onChange={(v) => (S.asText.value = v === 'text')}
            options={[
              ['stejný', o.rebuild ? 'Word' : KIND_NAME[o.kind]],
              ['text', 'Jen text'],
            ]}
          />
        </div>
      )}
      {images && (
        <label class="opt">
          <input
            type="checkbox"
            checked={S.dropImages.value}
            onChange={(e) => (S.dropImages.value = e.currentTarget.checked)}
          />
          <span>
            Odstranit obrázky ({o.images})<small>Podpisy, razítka ani obličeje v nich nehledáme.</small>
          </span>
        </label>
      )}
      {cells && (
        <label class="opt">
          <input
            type="checkbox"
            id="cisla"
            checked={S.dropNumbers.value}
            onChange={(e) => (S.dropNumbers.value = e.currentTarget.checked)}
          />
          <span>
            Odstranit všechna čísla z buněk<small>Třeba mzdy. Zmizí i data a vzorce.</small>
          </span>
        </label>
      )}
      <label class="opt confirm">
        <input
          type="checkbox"
          id="kontrola"
          checked={d.checked}
          onChange={(e) => S.setChecked(d.id, e.currentTarget.checked)}
        />
        <span>
          Prošel(a) jsem celý dokument<small>Program může něco přehlédnout.</small>
        </span>
      </label>
      <div class="row join">
        <button
          type="button"
          id="ulozit"
          class="primary grow"
          disabled={busy || !checked.length}
          onClick={() => go(many ? checked : [d])}
        >
          {busy
            ? 'Ukládám a kontroluji…'
            : many
              ? `Uložit zkontrolované (${checked.length} z ${S.docs.value.length})`
              : 'Uložit anonymní dokument'}
        </button>
        <button
          type="button"
          id="kopirovat"
          class="only"
          title="Zkopírovat anonymní text"
          aria-label="Zkopírovat anonymní text"
          disabled={busy || !d.checked}
          onClick={() => go([d], true)}
        >
          <Icon n="copy" />
        </button>
      </div>
      {err && (
        <p class="error" role="alert">
          {err}
        </p>
      )}
      {done && (
        <div class="ok" role="status">
          <p>
            <Icon n="check" />
            <b>{done.copied ? 'Text je ve schránce.' : 'Uloženo mezi stažené soubory.'}</b> Závěrečná kontrola nenašla
            žádný ze skrytých údajů.
          </p>
          {done.notes.map((n) => (
            <p>{n}</p>
          ))}
          <div class="row">
            {done.key && (
              <button type="button" id="klic" onClick={() => void saveKey('')}>
                <Icon n="key" />
                Uložit převodní klíč
              </button>
            )}
            {!done.copied && (
              <button type="button" id="protokol" onClick={protocol}>
                <Icon n="file" />
                Uložit protokol
              </button>
            )}
          </div>
          {done.key && (
            <p class="soft">
              Klíč vrátí skutečné údaje do odpovědi od AI. Obsahuje je všechny, proto ho nikam neposílejte.
              {canEncrypt() && !locking && (
                <>
                  {' '}
                  <button type="button" class="link" id="klic-heslo" onClick={() => setLocking(true)}>
                    Uložit ho s heslem
                  </button>
                </>
              )}
            </p>
          )}
          {locking && (
            <Secret
              label="Heslo ke klíči"
              action="Uložit"
              onSubmit={(p) => void saveKey(p)}
              hint="Zapomenuté heslo nejde obnovit."
            />
          )}
        </div>
      )}
    </div>
  );
}
