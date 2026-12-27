/** Pravý sloupec: přehled nálezů a uložení. */
import { useEffect, useState } from 'preact/hooks';
import JSZip from 'jszip';
import { explain } from './docs.ts';
import * as S from './state.ts';
import { LABELS, TYPES, type Doc } from './state.ts';
import { hue, Icon, Segments } from './ui.tsx';

export function save(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

export function Panel({ d, groups, onFocus }: { d: Doc; groups: S.Group[]; onFocus: (k: string) => void }) {
  const [add, setAdd] = useState(''); const [msg, setMsg] = useState('');
  return <><div class="finds">
    <h2>Co se skryje</h2>
    {!groups.length && <p>Nic jsme nenašli. Dokument přesto projděte a chybějící údaje označte.</p>}
    <div class="types">{TYPES.filter((t) => groups.some((g) => g.type === t)).map((t) => { const list = groups.filter((g) => g.type === t); const n = list.filter((g) => S.isHidden(g.key, t)).length;
      return <details key={t} class={hue(t)}><summary><i class="dot" /><span>{LABELS[t][0]}</span><span class="num">{n === list.length ? n : `${n} z ${list.length}`}</span><input type="checkbox" class="switch" aria-label={`Skrýt: ${LABELS[t][0]}`} checked={n > 0} indeterminate={n > 0 && n < list.length} onClick={(e) => e.stopPropagation()} onChange={(e) => S.setType(t, e.currentTarget.checked)} /></summary>
        <ul>{list.map((g) => <li key={g.key}><label><input type="checkbox" checked={S.isHidden(g.key, t)} onChange={(e) => S.decide(g.key, e.currentTarget.checked)} /><span class={g.sure || S.seen.value[g.key] ? '' : 'maybe'}>{g.value}</span></label><button type="button" class="link" title="Ukázat v dokumentu" onClick={() => onFocus(g.key)}>{g.count}×</button></li>)}</ul></details>; })}</div>
    <form class="add" onSubmit={(e) => { e.preventDefault(); const n = S.addManual(add); setMsg(n ? `Skryto na ${n} ${n === 1 ? 'místě' : 'místech'}.` : 'V dokumentu jsme to nenašli.'); if (n) setAdd(''); }}><label for="dalsi">Něco chybí?</label><div class="row join"><input id="dalsi" placeholder="Slovo nebo jméno" value={add} onInput={(e) => setAdd(e.currentTarget.value)} /><button type="submit" disabled={!add.trim()}>Skrýt</button></div><p role="status" class="soft">{msg || (d.opened!.pdf ? 'Nebo přetáhněte myší přes plochu na straně.' : 'Nebo text označte myší v dokumentu.')}</p></form>
  </div><Export d={d} /></>;
}

function Export({ d }: { d: Doc }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState<string[] | null>(null); const [keyBlob, setKey] = useState<Blob | null>(null);
  const ready = S.docs.value.filter((x) => x.state === 'hotovo'); const checked = ready.filter((x) => x.checked); const many = S.docs.value.length > 1; const images = d.opened!.images > 0 && !S.asText.value;
  useEffect(() => { setErr(''); setDone(null); setKey(null); }, [d.id, d.findings, d.checked, S.decisions.value, S.style.value, S.asText.value, S.dropImages.value]);
  const go = async (list: Doc[]) => {
    setBusy(true); setErr(''); setDone(null); await new Promise((r) => setTimeout(r, 30));
    try {
      const used = new Set<string>(); const notes: string[] = [];
      if (list.length === 1 && !many) { const r = await S.exportDoc(list[0], used); notes.push(...r.notes); save(r.blob, 'dokument-anonymni' + r.ext); }
      else { const zip = new JSZip(); for (const x of list) { let r; try { r = await S.exportDoc(x, used); } catch (e) { throw new Error(`${x.name}: ${explain(e)}`); } const i = String(S.docs.value.indexOf(x) + 1).padStart(2, '0'); zip.file(`dokument-${i}${r.ext}`, r.blob); notes.push(...r.notes.map((n) => `Dokument ${i}: ${n}`)); } save(await zip.generateAsync({ type: 'blob' }), 'dokumenty-anonymni.zip'); }
      setKey(used.size ? new Blob([JSON.stringify(S.vault.keyFile(used), null, 1)], { type: 'application/json' }) : null); setDone(notes);
    } catch (e) { setErr(explain(e)); } finally { setBusy(false); }
  };
  return <div class="export">
    <div class="choice"><span>Údaje nahradit</span><Segments label="Údaje nahradit" value={S.style.value} onChange={(v) => (S.style.value = v)} options={[['značka', 'Značkou'], ['pruh', 'Černým pruhem']]} /><p class="soft">{S.style.value === 'značka' ? 'Jako [OSOBA_4829]. Hodí se pro ChatGPT nebo Claude, údaje půjde vrátit.' : 'Hodí se pro zveřejnění. Údaje už vrátit nepůjde.'}</p></div>
    {d.opened!.kind !== 'text' && <div class="choice"><span>Uložit jako</span><Segments label="Uložit jako" value={S.asText.value ? 'text' : 'stejný'} onChange={(v) => (S.asText.value = v === 'text')} options={[['stejný', d.opened!.kind === 'pdf' ? 'PDF' : d.opened!.kind === 'docx' ? 'Word' : 'Excel'], ['text', 'Jen text']]} /></div>}
    {images && <label class="opt"><input type="checkbox" checked={S.dropImages.value} onChange={(e) => (S.dropImages.value = e.currentTarget.checked)} /><span>Odstranit obrázky ({d.opened!.images})<small>Podpisy, razítka ani obličeje v nich nehledáme.</small></span></label>}
    <label class="opt confirm"><input type="checkbox" id="kontrola" checked={d.checked} onChange={(e) => S.setChecked(d.id, e.currentTarget.checked)} /><span>Prošel(a) jsem celý dokument<small>Program může něco přehlédnout.</small></span></label>
    <button type="button" id="ulozit" class="primary wide" disabled={busy || !checked.length} onClick={() => go(many ? checked : [d])}>{busy ? 'Ukládám a kontroluji…' : many ? `Uložit zkontrolované (${checked.length} z ${S.docs.value.length})` : 'Uložit anonymní dokument'}</button>
    {err && <p class="error" role="alert">{err}</p>}
    {done && <div class="ok" role="status"><p><Icon n="check" /><b>Uloženo mezi stažené soubory.</b> Závěrečná kontrola v souboru nenašla žádný ze skrytých údajů.</p>{done.map((n) => <p>{n}</p>)}{keyBlob && <><button type="button" id="klic" onClick={() => save(keyBlob, 'anonyz-klic.json')}><Icon n="key" />Uložit převodní klíč</button><p class="soft">Klíč vrátí skutečné údaje do odpovědi od AI. Obsahuje je všechny, proto ho nikam neposílejte.</p></>}</div>}
  </div>;
}
