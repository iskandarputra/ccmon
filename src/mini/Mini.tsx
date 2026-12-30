/**
 * @file Mini.tsx
 * @brief The compact windows: the island (top-centre pill) and the tray peek.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Mounted in place of <App/> when the page loads with `#island` or `#peek`
 * (docs/v2-spec.md §6.1). Same store, same bootstrap, same formatters as the
 * main window — so privacy mode, display currency and aliases all apply here
 * for free, and nothing in this file computes a number of its own beyond
 * picking which figures to show.
 *
 * The island sizes ITSELF through main (`mini('expand' | 'collapse')`) rather
 * than sitting in a large transparent window with click-through, because
 * click-through cannot forward the pointer on Linux.
 */

import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useBootstrap } from '../bootstrap';
import { useUsageStore } from '../store/useUsageStore';
import { useNow } from '../hooks/useNow';
import { BrandMark } from '../components/layout/Icons';
import {
  countdown,
  fmtTok,
  fmtUSD,
  projectName,
  relTime,
  shortModel,
  sourceLabel,
} from '../lib/format';
import { bindingSession, displayWindow, limitColor } from '../lib/limits';
import type { LimitWindow } from '../../shared/types';
import './mini.css';

export type MiniMode = 'island' | 'peek';

/** Delay before a collapse, so a pointer brushing the edge doesn't flicker it. */
const COLLAPSE_MS = 260;
/** Pointer travel before a press on the pill counts as a drag, not a click. */
const DRAG_SLOP_PX = 4;
/** Days in the pill's spend sparkline. */
const SPARK_DAYS = 14;

interface CapRow {
  key: string;
  account: string;
  window: string;
  pct: number;
  resetsAt: number | null;
}

/** Every account's session and weekly window, highest first. */
function capRows(limits: ReturnType<typeof useUsageStore.getState>['limits']): CapRow[] {
  const rows: CapRow[] = [];
  for (const [dir, r] of Object.entries(limits || {})) {
    if (!r?.ok) continue;
    const add = (name: string, w: LimitWindow | null | undefined) => {
      if (w?.pct == null) return;
      rows.push({
        key: `${dir}:${name}`,
        account: sourceLabel(dir),
        window: name,
        pct: w.pct,
        resetsAt: w.resetsAt,
      });
    };
    add('5h', r.session);
    add('week', r.week);
  }
  return rows.sort((a, b) => b.pct - a.pct);
}

export function Mini({ mode }: { mode: MiniMode }) {
  useBootstrap();
  const snapshot = useUsageStore((s) => s.snapshot);
  const limits = useUsageStore((s) => s.limits);
  const live = useUsageStore((s) => s.liveSessions);
  const feed = useUsageStore((s) => s.feed);
  const status = useUsageStore((s) => s.status);
  const now = useNow(1000);

  // the island starts collapsed and grows on hover; the peek IS the card
  const [open, setOpen] = useState(mode === 'peek');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // a press on the pill: a click opens ccmon, a drag moves the island
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const swallowClick = useRef(false);

  useEffect(() => {
    document.documentElement.classList.add('is-mini', `is-mini-${mode}`);
  }, [mode]);

  const enter = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (mode === 'peek') return window.ccmon?.mini('peek-enter');
    if (!open) {
      window.ccmon?.mini('expand');
      setOpen(true);
    }
  };
  const leave = () => {
    if (mode === 'peek') return window.ccmon?.mini('peek-leave');
    if (press.current?.dragging) return; // the window is catching up with the cursor
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setOpen(false);
      window.ccmon?.mini('collapse');
    }, COLLAPSE_MS);
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (mode !== 'island' || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { x: e.screenX, y: e.screenY, dragging: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p || p.dragging) return;
    if (Math.hypot(e.screenX - p.x, e.screenY - p.y) < DRAG_SLOP_PX) return;
    p.dragging = true;
    window.ccmon?.mini('drag-start');
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    press.current = null;
    if (!p?.dragging) return;
    swallowClick.current = true;
    window.ccmon?.mini('drag-end');
    // released off the island: no mouseleave follows a captured pointer, so
    // close the card here or it stays open with nothing under the pointer
    const { clientX: x, clientY: y } = e;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) leave();
  };
  const onPillClick = () => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    window.ccmon?.mini('open-main');
  };

  const block = snapshot?.block ?? null;
  const caps = useMemo(() => capRows(limits), [limits]);
  const busy = useMemo(
    () =>
      Object.values(live || {})
        .flat()
        .filter((s) => s.status !== 'idle').length,
    [live],
  );
  const session = bindingSession(limits);
  const win = block ? displayWindow(block, session, now) : null;
  const elapsed = win ? Math.min(1, Math.max(0, (now - win.start) / (win.end - win.start))) : 0;
  const left = win ? Math.max(0, win.end - now) : 0;
  const top = caps[0] ?? null;
  // the last fortnight of daily spend, today last — the pill's one chart
  const spark = useMemo(() => (snapshot?.days ?? []).slice(-SPARK_DAYS), [snapshot]);
  const sparkMax = spark.reduce((m, d) => Math.max(m, d.cost), 0);
  const last = feed[0] ?? null;

  const scanning = !snapshot;
  const state = scanning ? (status === 'error' ? 'error' : 'scanning') : busy ? 'live' : 'idle';

  return (
    <div
      className={`mini mini-${mode}${open ? ' is-open' : ''}`}
      onMouseEnter={enter}
      onMouseLeave={leave}
    >
      {/* the pill: always present; in the card it becomes the header row */}
      <button
        type="button"
        className="mini-pill"
        onClick={onPillClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        title={mode === 'island' ? 'click to open ccmon · drag to move' : 'open ccmon'}
      >
        <span className="mini-mark">
          <BrandMark size={14} />
        </span>
        <span className="mini-today">{scanning ? '—' : fmtUSD(snapshot.today.cost)}</span>
        <span className="mini-spark" aria-hidden="true">
          {spark.map((d, i) => (
            <i
              key={d.date}
              className={i === spark.length - 1 ? 'is-today' : undefined}
              style={{
                transform: `scaleY(${sparkMax ? Math.max(0.06, d.cost / sparkMax) : 0.06})`,
              }}
            />
          ))}
        </span>
        <span className="mini-left">{block ? `${countdown(left)} left` : 'idle'}</span>
        {top && (
          <span className="mini-cap" style={{ color: limitColor(top.pct) }}>
            {Math.round(top.pct)}%
          </span>
        )}
        <span className={`mini-dot is-${state}`} aria-label={state} />
      </button>

      <section className="mini-card" aria-hidden={!open}>
        <div className="mini-hero">
          <div>
            <span className="mini-cap-label">today</span>
            <b className="mini-big">{scanning ? '—' : fmtUSD(snapshot.today.cost)}</b>
            <span className="mini-sub">
              {scanning
                ? 'reading transcripts…'
                : `${fmtTok(snapshot.today.tokens)} tok · ${snapshot.today.sessions} sessions`}
            </span>
          </div>
          <div className="mini-hero-r">
            <span className="mini-cap-label">7 days</span>
            <b className="mini-mid">{scanning ? '—' : fmtUSD(snapshot.week.cost)}</b>
            <span className="mini-sub">{busy ? `${busy} running now` : 'nothing running'}</span>
          </div>
        </div>

        <div className="mini-block">
          <div className="mini-row">
            <span className="mini-cap-label">{win?.live ? 'session window' : 'block · 5h'}</span>
            <span className="mini-row-r">
              {block ? (
                <>
                  <b>{fmtUSD(block.cost)}</b> · {countdown(left)} left
                </>
              ) : (
                'none active'
              )}
            </span>
          </div>
          {block && (
            <div className="mini-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${elapsed})` }} />
            </div>
          )}
          {block?.burn && (
            <div className="mini-row mini-row-dim">
              <span>burn</span>
              <span className="mini-row-r">
                {fmtUSD(block.burn.costPerHour)}/hr · {block.burn.level}
              </span>
            </div>
          )}
        </div>

        <ul className="mini-caps">
          {caps.slice(0, 3).map((c) => (
            <li key={c.key}>
              <span className="mini-cap-name">
                {c.account} <em>{c.window}</em>
              </span>
              <span className="mini-cap-track">
                <i
                  style={{
                    transform: `scaleX(${Math.min(1, c.pct / 100)})`,
                    background: limitColor(c.pct),
                  }}
                />
              </span>
              <span className="mini-cap-pct">{Math.round(c.pct)}%</span>
              <span className="mini-cap-reset">
                {c.resetsAt && c.resetsAt > now ? countdown(c.resetsAt - now) : '—'}
              </span>
            </li>
          ))}
          {!caps.length && <li className="mini-none">no live plan limits</li>}
        </ul>

        <footer className="mini-foot">
          <span className="mini-last">
            {last
              ? `${projectName(last.project)} · ${shortModel(last.model)} · ${relTime(last.ts, now)}`
              : 'no activity yet'}
          </span>
          <span className="mini-actions">
            <button type="button" onClick={() => window.ccmon?.mini('open-main')}>
              open
            </button>
            {mode === 'island' && (
              <button type="button" onClick={() => window.ccmon?.mini('hide-island')}>
                hide
              </button>
            )}
          </span>
        </footer>
      </section>
    </div>
  );
}
