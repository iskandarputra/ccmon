/**
 * @file limits.ts
 * @brief Limit-window helpers — binding windows, scope resolution, display window.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import type {
  ActiveBlock,
  LimitsMap,
  LimitsMarker,
  LimitWindow,
  LimitWindowReport,
} from '../../shared/types';
import { accountRootFor } from '../../shared/tools';
import { primarySource, sourceLabel } from './format';

/**
 * Renderer mirror of main's sourceScope(): the source dirs the current
 * snapshot is built from. No saved choice → the primary account only (when
 * several roots exist); a saved selection keeps its live entries; an
 * all-stale selection falls back to the default.
 */
export function scopedDirs(sources: string[] | null | undefined, all: string[]): string[] {
  if (Array.isArray(sources) && sources.length) {
    const live = sources.filter((d) => all.includes(d));
    if (live.length === all.length) return all;
    if (live.length) return live;
  }
  if (all.length > 1) {
    const p = primarySource(all);
    if (p) return [p];
  }
  return all;
}

/**
 * The binding live session window — the one with the highest utilization,
 * since that's the limit you'll hit first. `limits` now spans every account
 * (polled independently of the data scope), so callers that mean "the window
 * for the accounts I'm viewing" pass `dirs` = the scoped source dirs; omit it
 * to bind across all logins (e.g. the accounts dashboard). Returns
 * {pct, resetsAt} or null when no considered account has live data.
 */
export function bindingSession(limits: LimitsMap = {}, dirs?: string[]): LimitWindow | null {
  let best: LimitWindow | null = null;
  for (const k of dirs ?? Object.keys(limits)) {
    const r = limits[k];
    const s = r?.ok ? r.session : null;
    if (!s || (s.pct == null && !s.resetsAt)) continue;
    if (!best || (s.pct ?? 0) > (best.pct ?? 0)) best = s;
  }
  return best;
}

/** The binding weekly (all-models) window; `dirs` scopes it as bindingSession. */
export function bindingWeek(limits: LimitsMap = {}, dirs?: string[]): LimitWindow | null {
  let best: LimitWindow | null = null;
  for (const k of dirs ?? Object.keys(limits)) {
    const r = limits[k];
    const w = r?.ok ? r.week : null;
    if (!w || (w.pct == null && !w.resetsAt)) continue;
    if (!best || (w.pct ?? 0) > (best.pct ?? 0)) best = w;
  }
  return best;
}

/** ok → warn (≥70%) → bad (≥90%) accent for a utilization percentage. */
export const limitColor = (pct: number | null | undefined): string =>
  pct == null
    ? 'var(--text-faint)'
    : pct >= 90
      ? 'var(--bad)'
      : pct >= 70
        ? 'var(--warn)'
        : 'var(--ok)';

const SESSION_MS = 5 * 3600e3;

export interface DisplayWindow {
  start: number;
  end: number;
  live: boolean;
}

/**
 * The active window to DISPLAY: Anthropic's real session window when a live
 * reset is known (resetsAt − 5h → resetsAt), else the local floor-hour block.
 * The local estimate rounds the start down to the hour, so its countdown can
 * disagree with the real reset by up to 59 minutes.
 */
export function displayWindow(
  block: Pick<ActiveBlock, 'start' | 'end'>,
  liveSession: LimitWindow | null,
  now: number,
): DisplayWindow {
  const liveEnd = liveSession?.resetsAt && liveSession.resetsAt > now ? liveSession.resetsAt : null;
  return liveEnd
    ? { start: liveEnd - SESSION_MS, end: liveEnd, live: true }
    : { start: block.start, end: block.end, live: false };
}

/**
 * Human label for a self-reported rate-limit window, from its duration.
 *
 * The duration IS the identity here: Codex records `window_minutes` and
 * nothing else, and which windows exist depends on the plan — a free account
 * gets one monthly window, a paid one gets 5-hourly plus weekly. Codex's own
 * `/status` calls the 43200-minute window "Monthly limit", so these match the
 * words the user already sees there.
 */
export function windowLabel(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return 'limit';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) {
    const h = minutes / 60;
    return `session · ${Number.isInteger(h) ? h : h.toFixed(1)}h`;
  }
  const days = minutes / (60 * 24);
  if (days === 7) return 'week';
  if (days >= 28 && days <= 31) return 'month';
  return `${Number.isInteger(days) ? days : days.toFixed(1)}d`;
}

/** One rate-limit window as the island lists it. */
export interface WindowRow {
  key: string;
  /** the account's display name */
  account: string;
  /** '5h' for every five-hour window, whatever the tool calls it */
  window: string;
  /** used share, 0–100; null when the account has no such limit */
  pct: number | null;
  resetsAt: number | null;
  /**
   * When the figure was true, for windows a tool RECORDED rather than ccmon
   * polled (Codex). Null means live.
   */
  asOf: number | null;
  /** the account's plan has no five-hour limit (Ultra, once verified) */
  noLimit?: boolean;
  /** the recorded window has reset since it was read, with no turn since */
  rolled?: boolean;
}

const FIVE_HOURS_MIN = 300;

/**
 * Every account's windows across every tool, five-hour ones first.
 *
 * Claude's come from the polled usage endpoint. Codex's come from what Codex
 * wrote into its own transcript, which is only as fresh as the last turn — so
 * each carries `asOf`. A recorded window whose reset has passed is shown as
 * rolled over at 0%: Codex writes a new reading on every turn, so no newer
 * reading means nothing was used in the fresh window. agy's come from asking
 * agy (`agy usage --json`), one pair per model group, and read as live while
 * that poll keeps succeeding.
 *
 * A Claude account that reports a weekly window but no session window is on a
 * plan without a five-hour limit — Ultra, once the account is verified — and
 * gets a row saying so rather than silently missing from the list.
 */
export function windowRows(
  limits: LimitsMap = {},
  recorded: Record<string, LimitsMarker> = {},
  now: number = Date.now(),
): WindowRow[] {
  const five: WindowRow[] = [];
  const longer: WindowRow[] = [];

  for (const [dir, r] of Object.entries(limits)) {
    if (!r?.ok) continue;
    const account = sourceLabel(dir);
    if (r.session?.pct != null) {
      five.push({
        key: `${dir}:5h`,
        account,
        window: '5h',
        pct: r.session.pct,
        resetsAt: r.session.resetsAt,
        asOf: null,
      });
    } else if (r.week?.pct != null) {
      five.push({
        key: `${dir}:5h`,
        account,
        window: '5h',
        pct: null,
        resetsAt: null,
        asOf: null,
        noLimit: true,
      });
    }
    if (r.week?.pct != null) {
      longer.push({
        key: `${dir}:week`,
        account,
        window: 'week',
        pct: r.week.pct,
        resetsAt: r.week.resetsAt,
        asOf: null,
      });
    }
  }

  // a Codex home is two source dirs and one account: keep its newest reading
  const newest = new Map<string, { dir: string; marker: LimitsMarker }>();
  for (const [dir, marker] of Object.entries(recorded)) {
    if (!marker) continue;
    const root = accountRootFor(dir);
    const seen = newest.get(root);
    if (!seen || marker.observedAt > seen.marker.observedAt) newest.set(root, { dir, marker });
  }
  for (const [root, { dir, marker }] of newest) {
    // agy splits quota by model group, each with its own pair of windows; a
    // transcript reading (Codex) is one unnamed pair
    const groups = marker.groups?.length
      ? marker.groups.map((g) => ({ ...g, name: shortGroupName(g.name) }))
      : [{ name: '', primary: marker.primary, secondary: marker.secondary }];
    // a poll that just succeeded is live; a transcript reading, or a poll that
    // has started failing, is only as fresh as when it was taken
    const asOf = marker.polled && !marker.error ? null : marker.observedAt;
    for (const g of groups) {
      for (const w of [g.primary, g.secondary] as (LimitWindowReport | null)[]) {
        if (!w) continue;
        const rolled = w.resetsAt != null && w.resetsAt <= now;
        const row: WindowRow = {
          key: `${root}:${g.name}:${w.windowMinutes}`,
          account: g.name ? `${sourceLabel(dir)} · ${g.name}` : sourceLabel(dir),
          window: w.windowMinutes === FIVE_HOURS_MIN ? '5h' : shortWindow(w.windowMinutes),
          pct: rolled ? 0 : w.usedPercent,
          resetsAt: rolled ? null : w.resetsAt,
          asOf,
          rolled,
        };
        (w.windowMinutes === FIVE_HOURS_MIN ? five : longer).push(row);
      }
    }
  }

  const byUse = (a: WindowRow, b: WindowRow) => (b.pct ?? -1) - (a.pct ?? -1);
  return [...five.sort(byUse), ...longer.sort(byUse)];
}

/** "Gemini Models" → "Gemini", "Claude and GPT models" → "Claude & GPT". */
export function shortGroupName(name: string): string {
  return (
    name
      .replace(/\s+models?$/i, '')
      .replace(/\s+and\s+/i, ' & ')
      .trim() || name
  );
}

/** 'week' / 'month' / '5h' for a window length, without windowLabel's prefix. */
function shortWindow(minutes: number): string {
  return windowLabel(minutes).replace(/^session · /, '');
}
