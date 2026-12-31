/**
 * @file KnowledgeGraphCanvas.tsx
 * @brief Change map — files the agent changed, grouped by folder, linked by co-change.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Every mark is a measurement (electron/services/knowledge.ts):
 *   - a dot is a file; its AREA is the number of sessions that changed it;
 *   - a hollow ring is a file that was only read, never changed;
 *   - colour is the folder group the file lives in;
 *   - a line joins two files changed in the same sessions, thicker the more
 *     often (code-maat change coupling). No line means no measured link —
 *     the old graph drew lines from a fake root to fake "layer" hubs.
 *
 * The layout is seeded from file ids, so the same data lands in the same
 * place every time, and it settles in one synchronous pass when the user
 * prefers reduced motion.
 */

/*
 * The simulation OWNS node positions and mutates them in place every frame —
 * holding them in React state would re-render on every tick. Same reason the
 * React-Compiler-era rules are WARN in eslint.config.mjs.
 */
/* eslint-disable react-hooks/immutability */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtInt, fmtUSD, relTime } from '../../lib/format';
import { tokenColor } from '../../lib/themeColors';
import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import type { FileActivity, KnowledgeData } from '../../../shared/types';
import './knowledgegraph.css';

/** Folder colours, most-edited folder first; the last is shared by the rest. */
export const AREA_TOKENS = [
  '--chart-1',
  '--chart-3',
  '--chart-4',
  '--chart-5',
  '--chart-6',
  '--chart-2',
];

interface Node {
  f: FileActivity;
  r: number;
  areaIdx: number;
  anchor: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pinned: boolean;
}

interface Link {
  a: Node;
  b: Node;
  shared: number;
  degree: number;
}

interface Partner {
  other: FileActivity;
  shared: number;
  degree: number;
}

interface Props {
  data: KnowledgeData;
  height?: number;
}

/** Deterministic 0..1 from a string — positions must not change per render. */
function hash01(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const fileName = (p: string) => p.split('/').pop() || p;

export function KnowledgeGraphCanvas({ data, height = 460 }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeId = useUsageStore((s) => s.settings?.theme);
  const now = useNow(60_000);

  const [area, setArea] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{
    f: FileActivity;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const view = useRef({ x: 0, y: 0, k: 1 });
  const heat = useRef(1);
  const frame = useRef(0);
  const userMoved = useRef(false);
  const drag = useRef<{ node: Node | null; sx: number; sy: number; moved: boolean } | null>(null);

  const areaIndex = useMemo(() => {
    const m = new Map<string, number>();
    data.areas.forEach((a, i) => m.set(a.area, Math.min(i, AREA_TOKENS.length - 1)));
    return m;
  }, [data.areas]);

  const colors = useMemo(
    () => ({
      area: AREA_TOKENS.map((t) => tokenColor(t)),
      text: tokenColor('--text', '#eeeeee'),
      dim: tokenColor('--text-dim', '#aaaaaa'),
      line: tokenColor('--line', '#333333'),
      mono: tokenColor('--mono', 'monospace'),
    }),
    // re-resolve when the theme changes; the canvas can't read var(--token)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [themeId],
  );

  // ---- model -------------------------------------------------------------
  const { nodes, links, partners } = useMemo(() => {
    const maxChange = Math.max(1, ...data.files.map((f) => f.editSessions));
    const anchors = Math.max(1, data.areas.length);
    const order = new Map(data.areas.map((a, i) => [a.area, i]));
    const nodes: Node[] = data.files.map((f) => {
      const anchor = ((order.get(f.area) ?? 0) / anchors) * Math.PI * 2;
      const spread = 30 + hash01(f.id) * 70;
      const jitter = hash01(f.id, 7) * Math.PI * 2;
      return {
        f,
        // area ∝ change frequency, so radius ∝ √editSessions
        r: f.editSessions > 0 ? 4 + 11 * Math.sqrt(f.editSessions / maxChange) : 3.5,
        areaIdx: areaIndex.get(f.area) ?? AREA_TOKENS.length - 1,
        anchor,
        x: Math.cos(anchor) * 170 + Math.cos(jitter) * spread,
        y: Math.sin(anchor) * 120 + Math.sin(jitter) * spread,
        vx: 0,
        vy: 0,
        pinned: false,
      };
    });
    const byId = new Map(nodes.map((n) => [n.f.id, n]));
    const links: Link[] = [];
    const partners = new Map<string, Partner[]>();
    const push = (id: string, p: Partner) => {
      const list = partners.get(id);
      if (list) list.push(p);
      else partners.set(id, [p]);
    };
    for (const c of data.coupling) {
      const a = byId.get(c.a);
      const b = byId.get(c.b);
      if (!a || !b) continue;
      links.push({ a, b, shared: c.shared, degree: c.degree });
      push(a.f.id, { other: b.f, shared: c.shared, degree: c.degree });
      push(b.f.id, { other: a.f, shared: c.shared, degree: c.degree });
    }
    for (const list of partners.values()) list.sort((x, y) => y.shared - x.shared);
    return { nodes, links, partners };
  }, [data, areaIndex]);

  const visible = useCallback(
    (n: Node) => {
      if (area !== 'all' && n.f.area !== area) return false;
      const q = query.trim().toLowerCase();
      return !q || n.f.path.toLowerCase().includes(q);
    },
    [area, query],
  );

  // ---- physics -----------------------------------------------------------
  const step = useCallback(() => {
    const alpha = heat.current;
    for (const n of nodes) {
      // a gentle pull toward the folder's anchor, so folders read as regions
      n.vx += (Math.cos(n.anchor) * 160 - n.x) * 0.004 * alpha;
      n.vy += (Math.sin(n.anchor) * 115 - n.y) * 0.004 * alpha;
    }
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) {
          dx = 0.1;
          dy = 0.1;
          d2 = 0.02;
        }
        const min = a.r + b.r + 12;
        const f = (Math.min(1200, (min * min) / d2) * alpha * 0.8) / Math.sqrt(d2);
        a.vx -= dx * f;
        a.vy -= dy * f;
        b.vx += dx * f;
        b.vy += dy * f;
      }
    }
    for (const l of links) {
      const dx = l.b.x - l.a.x;
      const dy = l.b.y - l.a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const rest = 40 + (100 - l.degree) * 0.8 + l.a.r + l.b.r;
      const k = ((d - rest) / d) * 0.02 * alpha * (0.5 + l.degree / 200);
      l.a.vx += dx * k;
      l.a.vy += dy * k;
      l.b.vx -= dx * k;
      l.b.vy -= dy * k;
    }
    for (const n of nodes) {
      if (n.pinned) {
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx *= 0.8;
      n.vy *= 0.8;
      n.x += n.vx;
      n.y += n.vy;
    }
    heat.current = Math.max(0, alpha * 0.985 - 0.0005);
  }, [nodes, links]);

  const fit = useCallback(() => {
    const c = canvasRef.current;
    if (!c || !nodes.length) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x - n.r);
      maxX = Math.max(maxX, n.x + n.r + 90); // room for the label
      minY = Math.min(minY, n.y - n.r);
      maxY = Math.max(maxY, n.y + n.r);
    }
    const w = c.clientWidth;
    const h = c.clientHeight;
    const k = Math.min(1.5, (w - 48) / (maxX - minX || 1), (h - 64) / (maxY - minY || 1));
    view.current = { k, x: w / 2 - ((minX + maxX) / 2) * k, y: h / 2 - ((minY + maxY) / 2) * k };
  }, [nodes]);

  // ---- render ------------------------------------------------------------
  const draw = useCallback(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr);
    if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { x: tx, y: ty, k } = view.current;
    ctx.translate(tx, ty);
    ctx.scale(k, k);

    const focus = selected
      ? new Set([selected, ...(partners.get(selected) ?? []).map((p) => p.other.id)])
      : null;
    const lit = (n: Node) => visible(n) && (!focus || focus.has(n.f.id));

    for (const l of links) {
      const on =
        lit(l.a) && lit(l.b) && (!selected || l.a.f.id === selected || l.b.f.id === selected);
      ctx.strokeStyle = on ? colors.text : colors.line;
      ctx.globalAlpha = on ? 0.16 + (l.degree / 100) * 0.5 : 0.5;
      ctx.lineWidth = (0.6 + Math.min(6, l.shared) * 0.5) / Math.sqrt(k);
      ctx.beginPath();
      ctx.moveTo(l.a.x, l.a.y);
      ctx.lineTo(l.b.x, l.b.y);
      ctx.stroke();
    }

    for (const n of nodes) {
      const col = colors.area[n.areaIdx];
      ctx.globalAlpha = lit(n) ? 1 : 0.12;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      if (n.f.editSessions > 0) {
        ctx.fillStyle = col;
        ctx.fill();
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4 / Math.sqrt(k);
        ctx.stroke();
      }
      if (n.f.id === selected) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colors.text;
        ctx.lineWidth = 1.5 / k;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // labels: the most-changed files, or the selection and its partners
    ctx.globalAlpha = 1;
    ctx.font = `${11 / k}px ${colors.mono}`;
    ctx.textBaseline = 'middle';
    const labelled = nodes
      .filter(lit)
      .sort((a, b) => b.r - a.r)
      .slice(0, focus ? 20 : 10);
    for (const n of labelled) {
      ctx.fillStyle = n.f.id === selected ? colors.text : colors.dim;
      ctx.fillText(fileName(n.f.path), n.x + n.r + 5 / k, n.y);
    }
  }, [nodes, links, colors, selected, partners, visible]);

  const run = useCallback(
    (from: number) => {
      cancelAnimationFrame(frame.current);
      heat.current = Math.max(heat.current, from);
      if (reducedMotion()) {
        for (let i = 0; i < 500 && heat.current > 0.01; i++) step();
        heat.current = 0;
        if (!userMoved.current) fit();
        draw();
        return;
      }
      const tick = () => {
        step();
        if (!userMoved.current) fit();
        draw();
        if (heat.current > 0.01 || drag.current?.node) {
          frame.current = requestAnimationFrame(tick);
        }
      };
      frame.current = requestAnimationFrame(tick);
    },
    [step, fit, draw],
  );

  // a fresh model settles from hot; it stops by itself once cool (no idle CPU)
  useEffect(() => {
    userMoved.current = false;
    heat.current = 0;
    run(1);
    return () => cancelAnimationFrame(frame.current);
  }, [nodes, run]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (!userMoved.current) fit();
      draw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, draw]);

  // ---- interaction -------------------------------------------------------
  const toWorld = (ev: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const { x, y, k } = view.current;
    return { x: (ev.clientX - rect.left - x) / k, y: (ev.clientY - rect.top - y) / k };
  };
  const hit = (wx: number, wy: number) => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (!visible(n)) continue;
      const dx = n.x - wx;
      const dy = n.y - wy;
      if (dx * dx + dy * dy <= (n.r + 3) * (n.r + 3)) return n;
    }
    return null;
  };

  const onDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const w = toWorld(ev);
    const n = hit(w.x, w.y);
    drag.current = { node: n, sx: ev.clientX, sy: ev.clientY, moved: false };
    if (n) n.pinned = true;
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  const onMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (d) {
      if (Math.abs(ev.clientX - d.sx) + Math.abs(ev.clientY - d.sy) > 3) d.moved = true;
      if (!d.moved) return;
      userMoved.current = true;
      if (d.node) {
        const w = toWorld(ev);
        d.node.x = w.x;
        d.node.y = w.y;
        if (heat.current < 0.05) run(0.15);
        else draw();
      } else {
        view.current.x += ev.movementX;
        view.current.y += ev.movementY;
        draw();
      }
      return;
    }
    const w = toWorld(ev);
    const n = hit(w.x, w.y);
    const rect = ev.currentTarget.getBoundingClientRect();
    setHover(
      n
        ? {
            f: n.f,
            x: ev.clientX - rect.left,
            y: ev.clientY - rect.top,
            w: rect.width,
            h: rect.height,
          }
        : null,
    );
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.node) d.node.pinned = false;
    if (!d.moved) setSelected(d.node && d.node.f.id !== selected ? d.node.f.id : null);
  };
  const onWheel = (ev: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const v = view.current;
    const k = Math.min(4, Math.max(0.3, v.k * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
    v.x = mx - ((mx - v.x) / v.k) * k;
    v.y = my - ((my - v.y) / v.k) * k;
    v.k = k;
    userMoved.current = true;
    draw();
  };

  const sel = selected ? nodes.find((n) => n.f.id === selected) : null;
  const selPartners = sel ? (partners.get(sel.f.id) ?? []) : [];

  return (
    <div className="kg" ref={wrapRef}>
      <div className="kg-toolbar">
        <div className="kg-areas" aria-label="Folder">
          <button
            type="button"
            className={`kg-area${area === 'all' ? ' is-active' : ''}`}
            onClick={() => setArea('all')}
          >
            all folders
          </button>
          {data.areas.slice(0, 6).map((a) => (
            <button
              key={a.area}
              type="button"
              className={`kg-area${area === a.area ? ' is-active' : ''}`}
              onClick={() => setArea(area === a.area ? 'all' : a.area)}
            >
              <i
                style={{
                  background: `var(${AREA_TOKENS[areaIndex.get(a.area) ?? AREA_TOKENS.length - 1]})`,
                }}
              />
              {a.area}
            </button>
          ))}
        </div>
        <input
          className="kg-search"
          placeholder="find a file"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Find a file"
        />
      </div>

      <div className="kg-stage" style={{ height }}>
        <canvas
          ref={canvasRef}
          className="kg-canvas"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={() => setHover(null)}
          onWheel={onWheel}
          onDoubleClick={() => {
            userMoved.current = false;
            fit();
            draw();
          }}
        />

        {hover && (
          <div
            className="kg-tip"
            style={{
              // keep the card inside the canvas: flip left of / above the
              // pointer near the right and bottom edges instead of spilling
              left: Math.max(8, hover.x + 274 > hover.w ? hover.x - 264 : hover.x + 14),
              ...(hover.y > hover.h * 0.6
                ? { bottom: hover.h - hover.y + 14 }
                : { top: hover.y + 14 }),
            }}
          >
            <div className="kg-tip-path">{hover.f.path}</div>
            <div className="kg-tip-row">
              <b>{fmtInt(hover.f.editSessions)}</b>{' '}
              {hover.f.editSessions === 1 ? 'session' : 'sessions'} changed it
            </div>
            <div className="kg-tip-row">
              {fmtInt(hover.f.edits)} edits · {fmtInt(hover.f.reads)} reads
              {hover.f.writes ? ` · ${fmtInt(hover.f.writes)} full rewrites` : ''}
            </div>
            <div className="kg-tip-row">
              {fmtUSD(hover.f.cost)} attributed · last touched {relTime(hover.f.lastTs, now)}
            </div>
          </div>
        )}

        <div className="kg-stats-badge">
          {fmtInt(nodes.length)} files · {fmtInt(links.length)} co-change links
        </div>

        <div className="kg-legend" aria-hidden="true">
          <span>
            <i className="kg-lg-dot" /> changed · size = sessions
          </span>
          <span>
            <i className="kg-lg-ring" /> only read
          </span>
          <span>
            <i className="kg-lg-line" /> changed together
          </span>
        </div>

        {sel && (
          <aside className="kg-focus">
            <div className="kg-focus-head">
              <span className="kg-focus-path" title={sel.f.path}>
                {sel.f.path}
              </span>
              <button type="button" className="kg-x" onClick={() => setSelected(null)}>
                close
              </button>
            </div>
            {selPartners.length === 0 ? (
              <p className="kg-focus-none">
                Never changed together with another file often enough to count.
              </p>
            ) : (
              <>
                <div className="kg-focus-cap">usually changes with</div>
                <ul className="kg-focus-list">
                  {selPartners.slice(0, 8).map((p) => (
                    <li key={p.other.id}>
                      <span className="kg-focus-file" title={p.other.path}>
                        {fileName(p.other.path)}
                      </span>
                      <span className="kg-focus-num">{p.shared} sessions</span>
                      <span className="kg-focus-deg">{p.degree}%</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </aside>
        )}

        {nodes.length === 0 && (
          <div className="kg-empty">
            No file activity recorded here yet. It fills in from the files the agent reads and
            edits.
          </div>
        )}
      </div>
    </div>
  );
}
