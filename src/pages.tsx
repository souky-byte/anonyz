/** Strany PDF: nálezy vyznačené v obraze a ruční zakrývání tažením myši. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  openPdfPreview,
  pixelRectToUserRect,
  type GlyphRun,
  type PdfPreview,
  type RenderedPage,
} from '@doccloak/core/pdf';
import * as S from './state.ts';
import type { Doc } from './state.ts';
import { hue } from './ui.tsx';

export function Pages({ d, focus }: { d: Doc; focus: string | null }) {
  const list = useRef<HTMLDivElement>(null);
  const [pv, setPv] = useState<PdfPreview | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let p: PdfPreview | undefined,
      dead = false;
    openPdfPreview(d.opened!.pdf!).then(
      (x) => {
        p = x;
        dead ? void x.close() : setPv(x);
      },
      (e) => setErr(String(e)),
    );
    return () => {
      dead = true;
      void p?.close();
    };
  }, []);
  useEffect(() => {
    const f = focus && d.findings.find((x) => S.keyOf(d, x) === focus);
    if (!f || !pv) return;
    const p = d.opened!.pdf!.pages.findIndex((x) => f.start < x.textEnd && f.end > x.textStart);
    const el = list.current?.querySelectorAll('.page')[p] as HTMLElement | undefined;
    if (!el) return;
    const y = d
      .opened!.pdf!.runs.filter((r) => r.page === p && !r.space)
      .map((r) => quad(r, f.start, f.end))
      .find(Boolean)?.[0][1];
    void pv.pageSize(p).then(({ height }) => {
      const box = el.closest<HTMLElement>('.app.fixed .doc');
      const at =
        el.getBoundingClientRect().top +
        (y === undefined ? 0 : Math.max(0, 1 - y / height)) * el.offsetHeight -
        innerHeight / 2;
      const behavior = matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth';
      for (const t of [box, window]) t?.scrollBy({ top: at, behavior });
    });
  }, [focus, pv]);
  if (err)
    return (
      <p class="error" role="alert">
        Strany se nepodařilo zobrazit. {err}
      </p>
    );
  return (
    <>
      <p class="note">Podpis, razítko nebo obličej zakryjte tažením myši. Kliknutím na plochu ji zase zrušíte.</p>
      <div ref={list}>
        {pv && d.opened!.pdf!.pages.map((p) => <Page key={p.index} d={d} pv={pv} index={p.index} focus={focus} />)}
      </div>
    </>
  );
}

function Page({ d, pv, index, focus }: { d: Doc; pv: PdfPreview; index: number; focus: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 595, height: 842 });
  const [page, setPage] = useState<Pick<RenderedPage, 'widthPx' | 'heightPx' | 'transform'> | null>(null);
  const [drag, setDrag] = useState<number[] | null>(null);
  useEffect(() => {
    void pv.pageSize(index).then(setSize);
    // Obraz strany zabírá kolem šesti megabajtů. Drží se proto jen u stran poblízku, u ostatních zůstane prázdné místo.
    let near = false,
      busy = false,
      shown: HTMLCanvasElement | undefined;
    const free = (c: HTMLCanvasElement | OffscreenCanvas) => (c.width = c.height = 0);
    const hide = () => {
      if (!shown) return;
      shown.remove();
      free(shown);
      shown = undefined;
      setPage(null);
    };
    const show = async () => {
      if (busy || shown) return;
      busy = true;
      try {
        const { canvas, widthPx, heightPx, transform } = await pv.render(index, 1.7);
        const drawn = (canvas as unknown as { canvas: HTMLCanvasElement | OffscreenCanvas }).canvas;
        if (near) {
          shown = document.createElement('canvas');
          shown.width = widthPx;
          shown.height = heightPx;
          shown.getContext('2d')!.drawImage(drawn, 0, 0);
          box.current!.prepend(shown);
          setPage({ widthPx, heightPx, transform });
        }
        free(drawn);
      } catch {
        /* strana bez obrazu; nálezy zůstávají v textu */
      }
      busy = false;
    };
    const io = new IntersectionObserver(
      (e) => {
        near = e[e.length - 1].isIntersecting;
        if (near) void show();
        else hide();
      },
      // scrollMargin platí uvnitř posuvného panelu, rootMargin pro celé okno. Starší prohlížeč neznámý údaj přeskočí.
      { rootMargin: '1500px', scrollMargin: '1500px' } as IntersectionObserverInit,
    );
    io.observe(box.current!);
    return () => {
      io.disconnect();
      near = false;
      hide();
    };
  }, []);
  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * page!.widthPx, ((e.clientY - r.top) / r.height) * page!.heightPx];
  };
  const T = page?.transform;
  const pt = (x: number, y: number) => `${T![0] * x + T![2] * y + T![4]},${T![1] * x + T![3] * y + T![5]}`;
  // Při tažení myší se mění jen kreslený obdélník, nálezy zůstávají.
  const finds = useMemo(
    () =>
      page &&
      boxes(d, index).map((b) => (
        <polygon
          class={`find ${b.hue} ${b.hidden ? 'hid' : 'vis'}${b.sure ? '' : ' unsure'}${b.key === focus ? ' focus' : ''}`}
          points={b.c.map(([x, y]) => pt(x, y)).join(' ')}
          onClick={() => S.decide(b.key, !b.hidden)}
        >
          <title>{b.title}</title>
        </polygon>
      )),
    [page, focus, S.docs.value, S.decisions.value, S.seen.value, S.typeOn.value, S.settings.value, S.vault],
  );
  const mine = d.regions.filter((r) => r.page === index);
  const gone = d.removed.includes(index);
  const count = d.opened!.pdf!.pages.length;
  // Plocha přesahuje největší možnou stranu PDF, zmizí tak i text schovaný za ořezem.
  const whole = () =>
    S.setRegions(d.id, [
      ...d.regions.filter((r) => r.page !== index),
      { page: index, rect: { x0: -14400, y0: -14400, x1: 14400, y1: 14400 } },
    ]);
  // Stejné plochy na ostatních stranách: hlavička, logo nebo podpis v zápatí.
  const everywhere = () => {
    const have = new Set(d.regions.map((r) => r.page + JSON.stringify(r.rect)));
    S.setRegions(d.id, [
      ...d.regions,
      ...Array.from({ length: count }, (_, page) => mine.map((r) => ({ page, rect: r.rect })))
        .flat()
        .filter((r) => !have.has(r.page + JSON.stringify(r.rect))),
    ]);
  };
  return (
    <>
      <div class="tools">
        <b>Strana {index + 1}</b>
        {!gone && mine.length > 0 && count > 1 && (
          <button type="button" onClick={everywhere}>
            Zakrýt totéž na všech stranách
          </button>
        )}
        {!gone && (
          <button type="button" onClick={whole}>
            Zakrýt stranu
          </button>
        )}
        {count > 1 && (
          <button
            type="button"
            onClick={() => S.setRemoved(d.id, gone ? d.removed.filter((p) => p !== index) : [...d.removed, index])}
          >
            {gone ? 'Vrátit stranu' : 'Vynechat stranu'}
          </button>
        )}
      </div>
      <div
        class={gone ? 'page gone' : 'page'}
        ref={box}
        style={{ aspectRatio: `${size.width}/${size.height}` }}
        data-page={index + 1}
        onPointerDown={(e) => {
          if (!page || gone || e.button || (e.target as Element).closest('.mine,.find')) return;
          e.preventDefault();
          box.current!.setPointerCapture(e.pointerId);
          const [x, y] = at(e);
          setDrag([x, y, x, y]);
        }}
        onPointerMove={(e) => {
          if (drag && page) {
            const [x, y] = at(e);
            setDrag([drag[0], drag[1], x, y]);
          }
        }}
        onPointerUp={() => {
          if (!drag) return;
          const [a, b, c, f] = drag;
          setDrag(null);
          if (!page || Math.abs(c - a) < 6 || Math.abs(f - b) < 6) return;
          S.setRegions(d.id, [
            ...d.regions,
            {
              page: index,
              rect: pixelRectToUserRect(page.transform, {
                x0: Math.min(a, c),
                y0: Math.min(b, f),
                x1: Math.max(a, c),
                y1: Math.max(b, f),
              }),
            },
          ]);
        }}
      >
        {page && (
          <svg viewBox={`0 0 ${page.widthPx} ${page.heightPx}`}>
            {finds}
            {mine.map((r) => (
              <polygon
                class="mine"
                points={[
                  pt(r.rect.x0, r.rect.y0),
                  pt(r.rect.x1, r.rect.y0),
                  pt(r.rect.x1, r.rect.y1),
                  pt(r.rect.x0, r.rect.y1),
                ].join(' ')}
                onClick={() =>
                  S.setRegions(
                    d.id,
                    d.regions.filter((x) => x !== r),
                  )
                }
              />
            ))}
            {drag && (
              <rect
                class="drag"
                x={Math.min(drag[0], drag[2])}
                y={Math.min(drag[1], drag[3])}
                width={Math.abs(drag[2] - drag[0])}
                height={Math.abs(drag[3] - drag[1])}
              />
            )}
          </svg>
        )}
      </div>
    </>
  );
}

function boxes(d: Doc, page: number) {
  const out: { c: number[][]; key: string; hidden: boolean; sure: boolean; hue: string; title: string }[] = [];
  const p = d.opened!.pdf!.pages[page];
  const runs = d.opened!.pdf!.runs.filter((r) => r.page === page && !r.space);
  for (const f of d.findings) {
    if (f.end <= p.textStart || f.start >= p.textEnd) continue;
    const key = S.keyOf(d, f);
    if (!S.isShown(key, f)) continue;
    const base = {
      key,
      hidden: S.isHidden(key, f.type),
      sure: f.sure || !!S.seen.value[key],
      hue: hue(f.type),
      title: `${S.textOf(d, f)} (${S.LABELS[f.type][1]})`,
    };
    for (const r of runs) {
      const c = quad(r, f.start, f.end);
      if (c) out.push({ ...base, c });
    }
  }
  return out;
}
function quad(r: GlyphRun, start: number, end: number): number[][] | null {
  const hit = r.glyphs.filter((_, i) => r.textOffsets[i] >= start && r.textOffsets[i] < end);
  if (!hit.length) return null;
  const a = hit[0],
    b = hit[hit.length - 1],
    w = b.width / 1000;
  const [ux, uy] = r.emX,
    [vx, vy] = r.emY;
  const x1 = b.x + ux * w,
    y1 = b.y + uy * w;
  return [
    [a.x - vx * 0.24, a.y - vy * 0.24],
    [x1 - vx * 0.24, y1 - vy * 0.24],
    [x1 + vx * 0.86, y1 + vy * 0.86],
    [a.x + vx * 0.86, a.y + vy * 0.86],
  ];
}
