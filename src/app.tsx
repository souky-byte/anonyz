import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { ACCEPT } from './docs.ts';
import { warmUp } from './model.ts';
import { Pages } from './pages.tsx';
import { Panel } from './panel.tsx';
import { Restore } from './restore.tsx';
import * as S from './state.ts';
import { LABELS, type Doc } from './state.ts';
import { FileButton, hue, Icon, Logo, Segments } from './ui.tsx';

const view = signal<'skrýt' | 'vrátit' | 'info'>('skrýt');
const SAMPLE = `Kupní smlouva

Prodávající: Jiřina Dvořáková, nar. 5. 3. 1980, bytem Horní 7, 518 01 Lhotka
Kupující: Alfa Stavby s.r.o., IČO 12345679, zastoupená jednatelem Petrem Šťastným

Kupní cena 85 000 Kč bude uhrazena na účet č. 19-2000145399/0800 do 30. 6. 2025.
Kontakt na prodávající: 777 123 456, jirina.dvorakova@example.cz

Paní Dvořáková předá vozidlo SPZ 4H2 1234 panu Šťastnému osobně.`;

function Header() {
  const tab = (v: typeof view.value, t: string) => <button type="button" class="tab" aria-current={view.value === v ? 'page' : undefined} onClick={() => (view.value = v)}>{t}</button>;
  return <header><span class="brand"><Logo />Anonyz</span><nav aria-label="Hlavní">{tab('skrýt', 'Anonymizovat')}{tab('vrátit', 'Vrátit údaje')}</nav>
    {view.value === 'skrýt' && S.docs.value.length > 0 && <div class="acts"><FileButton accept={ACCEPT} multiple onFiles={S.addFiles}><Icon n="plus" />Přidat dokument</FileButton><button type="button" onClick={() => { if (confirm('Zahodit rozdělanou práci a začít znovu?')) S.reset(); }}><Icon n="reset" />Začít znovu</button></div>}
    <button type="button" class="offline" aria-current={view.value === 'info' ? 'page' : undefined} onClick={() => (view.value = 'info')}><Icon n="lock" /><span>Bez přístupu k síti</span></button></header>;
}

/** Ukázka na úvodní stránce: řádky smlouvy, ve kterých se údaje samy zakryjí. */
function Demo() {
  let n = 0; const X = ({ t, h }: { t: string; h: string }) => <span class={'x h-' + h} style={{ '--n': n++ }}>{t}</span>;
  return <div class="demo" aria-hidden="true"><b>Kupní smlouva</b>
    <p>Prodávající: <X t="Jiřina Dvořáková" h="who" />, nar. <X t="5. 3. 1980" h="number" />, bytem <X t="Horní 7, 518 01 Lhotka" h="where" /></p>
    <p>Kupující: Alfa Stavby s.r.o., zastoupená jednatelem <X t="Petrem Šťastným" h="who" /></p>
    <p>Kupní cena 85 000 Kč bude uhrazena na účet <X t="19-2000145399/0800" h="money" /> do 30. 6. 2025.</p>
    <p>Kontakt: <X t="777 123 456" h="contact" /></p></div>;
}

function Start() {
  const [text, setText] = useState(''); const [paste, setPaste] = useState(false); const useText = (t: string) => S.addFiles([new File([t], 'text.txt', { type: 'text/plain' })]);
  return <main class="start hero"><div class="lead">
    <h1>Skryjte osobní údaje, než dokument pošlete dál</h1>
    <p>Anonyz je najde, vy je zkontrolujete a uložíte si bezpečnou kopii. Všechno se děje v tomto zařízení, i s vypnutým internetem.</p>
    {paste ? <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) useText(text); }}><label for="vlozeny">Text k anonymizaci</label><textarea id="vlozeny" rows={7} autofocus value={text} onInput={(e) => setText(e.currentTarget.value)} /><div class="row"><button type="submit" class="primary" disabled={!text.trim()}>Najít údaje</button><button type="button" onClick={() => setPaste(false)}>Zpět</button></div></form>
      : <><div class="row big"><FileButton id="soubory" accept={ACCEPT} multiple primary onFiles={S.addFiles}><Icon n="upload" />Vybrat dokumenty</FileButton><button type="button" onClick={() => setPaste(true)}>Vložit text</button></div>
        <p class="soft">Nebo je sem přetáhněte. PDF, Word, Excel, text, sken i fotka do 50 MB.<br /><button type="button" class="link" onClick={() => useText(SAMPLE)}>Vyzkoušet na ukázce</button></p></>}
  </div><Demo /></main>;
}

function Marked({ d, focus, result }: { d: Doc; focus: string | null; result: boolean }) {
  const text = d.opened!.text; const dec = S.decisions.value, on = S.typeOn.value, seen = S.seen.value, style = S.style.value;
  return useMemo(() => {
    const out: preact.ComponentChildren[] = []; let at = 0;
    d.findings.forEach((f, i) => {
      const key = S.keyOf(d, f), hidden = S.isHidden(key, f.type), unsure = !f.sure && !seen[key]; out.push(text.slice(at, f.start)); at = f.end;
      if (result) return void out.push(hidden ? <span key={i} class={style === 'pruh' ? 'black' : 'token ' + hue(f.type)}>{S.replacement(d, f, key)}</span> : text.slice(f.start, f.end));
      out.push(<mark key={i} role="button" tabIndex={0} class={`${hue(f.type)} ${hidden ? 'hid' : 'vis'}${unsure ? ' unsure' : ''}${focus === key ? ' focus' : ''}`} aria-pressed={hidden} title={`${LABELS[f.type][1]}${unsure ? ', nejisté' : ''}. Kliknutím ${hidden ? 'ponecháte čitelné' : 'skryjete'}.`}
        onClick={() => S.decide(key, !hidden)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.decide(key, !hidden); } }}>{text.slice(f.start, f.end)}</mark>);
    });
    out.push(text.slice(at)); return out;
  }, [d.findings, d.opened, dec, on, seen, focus, result, style]);
}

type Tab = 'strany' | 'text' | 'výsledek';
function Review({ d }: { d: Doc }) {
  const pdf = !!d.opened!.pdf; const [tab, setTab] = useState<Tab>(pdf ? 'strany' : 'text'); const [focus, setFocus] = useState<string | null>(null); const [sel, setSel] = useState<{ t: string; x: number; y: number } | null>(null); const body = useRef<HTMLDivElement>(null);
  const groups = S.groupsOf(d); const unsure = groups.filter((g) => !g.sure && !S.seen.value[g.key] && S.typeOn.value[g.type] !== false); const now = unsure.find((g) => g.key === focus) ?? unsure[0];
  const show = (key: string) => { if (tab === 'výsledek') setTab('text'); setFocus(null); requestAnimationFrame(() => setFocus(key)); };
  useEffect(() => { if (focus && tab === 'text') body.current?.querySelector('mark.focus')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }, [focus, tab]);
  const answer = (hide: boolean) => { const i = unsure.indexOf(now); const next = unsure[i + 1] ?? unsure.find((g) => g !== now); S.decide(now.key, hide); if (next) show(next.key); else setFocus(null); };
  const pick = () => { const s = getSelection(); const t = s?.toString().trim() ?? ''; if (!t || t.length > 300 || !body.current?.contains(s!.anchorNode)) return setSel(null); const r = s!.getRangeAt(0).getBoundingClientRect(); setSel({ t, x: Math.min(innerWidth - 190, Math.max(8, r.left)), y: Math.min(innerHeight - 60, r.bottom + 8) }); };
  return <main class="review">
    <section class="doc" aria-label="Dokument">
      <div class="bar"><h1>{d.name}</h1><Segments label="Zobrazení" value={tab} onChange={(t) => { setSel(null); setTab(t); }} options={[...(pdf ? [['strany', 'Strany']] : []), ['text', pdf ? 'Text' : 'Kontrola'], ['výsledek', 'Výsledek']] as [Tab, string][]} /></div>
      {tab !== 'výsledek' && d.opened!.notes.map((n) => <p class="note">{n}</p>)}
      {tab === 'výsledek' && pdf && <p class="note">Text, který v dokumentu zůstane. Vzhled stran se zachová, zakryté plochy zmizí i s textem pod nimi.</p>}
      {tab === 'strany' ? <Pages d={d} focus={focus} /> : <div class="sheet text" ref={body} onMouseUp={() => tab === 'text' && setTimeout(pick)} onKeyUp={() => tab === 'text' && pick()}><Marked d={d} focus={focus} result={tab === 'výsledek'} /></div>}
      {sel && tab === 'text' && <button type="button" class="primary float" style={{ left: sel.x, top: sel.y }} onMouseDown={(e) => e.preventDefault()} onClick={() => { S.addManual(sel.t); getSelection()?.removeAllRanges(); setSel(null); }}>Skrýt označené</button>}
      {now && tab !== 'výsledek' && <div class="ask" role="region" aria-label="Nejisté údaje"><button type="button" class="what" onClick={() => show(now.key)}><small>{unsure.length === 1 ? 'Poslední nejistý údaj' : `Nejisté údaje: zbývá ${unsure.length}`}</small><span><q>{now.value}</q> Je to {LABELS[now.type][1]}?</span></button><div class="row"><button type="button" onClick={() => answer(false)}>Nechat čitelné</button><button type="button" class="primary" onClick={() => answer(true)}>Skrýt</button></div></div>}
    </section>
    <aside><Panel key={d.id} d={d} groups={groups} onFocus={show} /></aside>
  </main>;
}

function Waiting({ d }: { d: Doc }) {
  const [pw, setPw] = useState('');
  return <main class="start"><div class="card wait"><h1>{d.name}</h1>
    {d.state === 'chyba' ? <><p class="error" role="alert">{d.error}</p><button type="button" onClick={() => S.removeDoc(d.id)}>Vložit jiný dokument</button></>
      : d.state === 'heslo' ? <form onSubmit={(e) => { e.preventDefault(); S.retry(d.id, pw); }}><label for="heslo">Dokument je chráněný heslem</label><div class="row join"><input id="heslo" type="password" autofocus value={pw} onInput={(e) => setPw(e.currentTarget.value)} /><button type="submit" class="primary">Otevřít</button></div>{d.error && <p class="error" role="alert">{d.error}</p>}</form>
      : <><p role="status">{d.step}…</p><progress value={d.part} max={1} aria-label={d.step} /></>}</div></main>;
}

const STATE = (d: Doc) => (d.state === 'hotovo' ? (d.checked ? 'zkontrolováno' : 'ke kontrole') : d.state === 'chyba' ? 'nejde otevřít' : d.state === 'heslo' ? 'chce heslo' : 'zpracovává se');
function Tray() {
  return <div class="tray"><ul>{S.docs.value.map((d) => <li key={d.id}><button type="button" class={d.state === 'hotovo' ? (d.checked ? 'done' : 'todo') : d.state === 'chyba' || d.state === 'heslo' ? 'stop' : 'work'} aria-current={d.id === S.currentId.value ? 'true' : undefined} onClick={() => (S.currentId.value = d.id)}><span>{d.name}</span><small>{STATE(d)}</small></button></li>)}</ul></div>;
}

function Info() {
  const lic = document.getElementById('licence')!.textContent!;
  return <main class="start"><div class="card prose"><h1>Proč data nemohou odejít</h1>
    <p>Program, rozpoznávací model i čtení skenů jsou uvnitř této jediné stránky. Bezpečnostní pravidlo v její hlavičce (Content-Security-Policy) zakazuje prohlížeči jakékoli spojení se sítí. Nejjistější zkouška: odpojte se od internetu a pracujte dál.</p>
    <p>Pozor na rozšíření prohlížeče. Ta mohou číst každou stránku, i tuto. Na citlivé dokumenty použijte anonymní okno, kde bývají vypnutá.</p>
    <h2>Co musíte pohlídat sami</h2><ul><li>Podpisy, razítka, obličeje a ručně psaný text. V PDF a skenu je zakryjte tažením myši přímo na straně.</li><li>Popisy, které člověka prozradí i beze jména, třeba „jediný zubař v obci“.</li><li>Samostatná příjmení, neobvyklá jména a adresy rozdělené do více řádků.</li></ul>
    <p>Žádný program nenajde všechno a nástroj nenahrazuje právní posouzení, jestli je dokument podle GDPR anonymní.</p>
    <h2>O aplikaci</h2><p>Anonyz verze {document.documentElement.dataset.verze} je svobodný software pod licencí Apache 2.0. Rozpoznávání pohání newmean.ai, úpravu dokumentů DocCloak.Core a čtení skenů Tesseract.</p><details><summary>Texty licencí</summary><pre>{lic}</pre></details></div></main>;
}

function App() {
  const [over, setOver] = useState(false); const d = S.current.value;
  useEffect(() => {
    warmUp(); const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files') && view.value === 'skrýt';
    const drag = (e: DragEvent) => { e.preventDefault(); setOver(e.type === 'dragover' && !!files(e)); if (e.type === 'drop' && files(e) && e.dataTransfer!.files.length) S.addFiles(e.dataTransfer!.files); };
    const leave = (e: BeforeUnloadEvent) => { if (S.docs.value.length) e.preventDefault(); };
    for (const t of ['dragover', 'dragleave', 'drop'] as const) addEventListener(t, drag); addEventListener('beforeunload', leave);
  }, []);
  return <div class={d?.state === 'hotovo' && view.value === 'skrýt' ? 'app fixed' : 'app'}><Header />{view.value === 'vrátit' ? <Restore /> : view.value === 'info' ? <Info /> : <>{S.docs.value.length > 1 && <Tray />}{!d ? <Start /> : d.state === 'hotovo' ? <Review key={d.id} d={d} /> : <Waiting key={d.id} d={d} />}</>}{over && <div class="over"><p><Icon n="file" />Pusťte dokumenty kamkoli</p></div>}</div>;
}
render(<App />, document.getElementById('app')!);
