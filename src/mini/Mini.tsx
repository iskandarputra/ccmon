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

import { useEffect, useMemo, useRef, useState } from 'react';
import { useBootstrap } from '../bootstrap';
import { useUsageStore } from '../store/useUsageStore';
import { useNow } from '../hooks/useNow';
import { BrandMark } from '../components/layout/Icons';
import { countdown, fmtTok, fmtUSD, projectName, relTime, shortModel } from '../lib/format';
import { bindingSession, displayWindow, limitColor, windowRows } from '../lib/limits';
import type { WindowRow } from '../lib/limits';
import './mini.css';

export type MiniMode = 'island' | 'peek';

/** Delay before a collapse, so a pointer brushing the edge doesn't flicker it. */
const COLLAPSE_MS = 260;
/** Days in the pill's spend sparkline. */
const SPARK_DAYS = 14;

export function Mini({ mode }: { mode: MiniMode }) {
  useBootstrap();
  const snapshot = useUsageStore((s) => s.snapshot);
  const limits = useUsageStore((s) => s.limits);
  const toolLimits = useUsageStore((s) => s.toolLimits);
  const live = useUsageStore((s) => s.liveSessions);
  const feed = useUsageStore((s) => s.feed);
  const status = useUsageStore((s) => s.status);
  const now = useNow(1000);

  // the island starts collapsed and grows on hover; the peek IS the card
  const [open, setOpen] = useState(mode === 'peek');
  // while the main window is closed and no tray can bring it back, "hide" would
  // leave nothing on screen, so main makes it quit and the label follows
  const [lastSurface, setLastSurface] = useState(false);
  useEffect(() => window.ccmon?.onLastSurface?.(setLastSurface), []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const windowsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('is-mini', `is-mini-${mode}`);
  }, [mode]);

  const rowCount = useMemo(() => windowRows(limits, toolLimits).length, [limits, toolLimits]);
  // The card is as tall as its windows list: one row per account and window,
  // however many tools are connected. Report the natural height so main can
  // size the window to it instead of cutting the list off.
  useEffect(() => {
    const card = cardRef.current;
    if (!card || !window.ccmon?.miniHeight) return;
    const report = () => {
      const kids = Array.from(card.children) as HTMLElement[];
      const style = getComputedStyle(card);
      const gap = parseFloat(style.rowGap) || 0;
      const pad = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      // scrollHeight: a list squeezed by a too-short window still reports its full size
      const body =
        kids.reduce((h, k) => h + Math.max(k.offsetHeight, k.scrollHeight), 0) +
        gap * Math.max(0, kids.length - 1);
      const pill = (card.previousElementSibling as HTMLElement | null)?.offsetHeight ?? 0;
      window.ccmon?.miniHeight?.(Math.ceil(pill + pad + body + 2));
    };
    const ro = new ResizeObserver(report);
    for (const k of Array.from(card.children)) ro.observe(k);
    report();
    return () => ro.disconnect();
  }, [rowCount]);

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
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setOpen(false);
      window.ccmon?.mini('collapse');
    }, COLLAPSE_MS);
  };

  const block = snapshot?.block ?? null;
  // re-derived each tick so a recorded window that resets rolls over on time
  const caps = useMemo(() => windowRows(limits, toolLimits, now), [limits, toolLimits, now]);
  const fives = caps.filter((c) => c.window === '5h');
  const longer = caps.filter((c) => c.window !== '5h');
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
  // the pill's figure: the fullest window anywhere, the one hit first
  const top = caps.reduce<WindowRow | null>(
    (m, c) => (c.pct != null && (!m || c.pct > (m.pct ?? -1)) ? c : m),
    null,
  );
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
        onClick={() => window.ccmon?.mini('open-main')}
        title="open ccmon"
      >
        {/* The island's handle. A native drag region, like the title bar, so
            the window manager moves it on every platform; the rest of the
            pill stays a button. */}
        {mode === 'island' ? (
          <span className="mini-grip" aria-label="drag to move">
            <span className="mini-grip-dots" aria-hidden="true" />
            <span className="mini-mark">
              <BrandMark size={14} />
            </span>
          </span>
        ) : (
          <span className="mini-mark">
            <BrandMark size={14} />
          </span>
        )}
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
            {Math.round(top.pct ?? 0)}%
          </span>
        )}
        <span className={`mini-dot is-${state}`} aria-label={state} />
      </button>

      <section className="mini-card" aria-hidden={!open} ref={cardRef}>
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

        <div className="mini-windows" ref={windowsRef}>
          <span className="mini-cap-label">5-hour windows</span>
          <ul className="mini-caps">
            {fives.map((c) => (
              <CapLine key={c.key} row={c} now={now} />
            ))}
            {!fives.length && <li className="mini-none">no 5-hour windows reported</li>}
          </ul>
          {longer.length > 0 && (
            <>
              <span className="mini-cap-label">weekly and longer</span>
              <ul className="mini-caps">
                {longer.map((c) => (
                  <CapLine key={c.key} row={c} now={now} />
                ))}
              </ul>
            </>
          )}
        </div>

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
              <button
                type="button"
                onClick={() => window.ccmon?.mini('hide-island')}
                title={lastSurface ? 'Quit ccmon' : 'Hide the island'}
              >
                {lastSurface ? 'quit' : 'hide'}
              </button>
            )}
          </span>
        </footer>
      </section>
    </div>
  );
}

/** One window: account, which window, how full, and when it resets. */
function CapLine({ row, now }: { row: WindowRow; now: number }) {
  const when = row.noLimit
    ? 'no limit'
    : row.rolled
      ? 'reset'
      : row.resetsAt && row.resetsAt > now
        ? countdown(row.resetsAt - now)
        : '—';
  return (
    <li className={row.asOf ? 'is-recorded' : undefined}>
      <span className="mini-cap-name">
        {row.account} <em>{row.window}</em>
        {row.asOf != null && <em className="mini-asof"> · as of {relTime(row.asOf, now)}</em>}
      </span>
      <span className="mini-cap-track">
        {row.pct != null && (
          <i
            style={{
              transform: `scaleX(${Math.min(1, row.pct / 100)})`,
              background: limitColor(row.pct),
            }}
          />
        )}
      </span>
      <span className="mini-cap-pct">{row.pct == null ? '—' : `${Math.round(row.pct)}%`}</span>
      <span className="mini-cap-reset">{when}</span>
    </li>
  );
}
