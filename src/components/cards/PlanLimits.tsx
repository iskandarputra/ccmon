/**
 * @file PlanLimits.tsx
 * @brief Live plan-limit cards with pace forecasts, scaled history sparkline, and cap retrospective.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import './planlimits.css';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Panel } from '../ui/Panel';
import { Hint } from '../ui/Hint';
import { LoginPrompt } from '../auth/LoginPrompt';
import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import { useScopedDirs } from '../../hooks/useScopedDirs';
import { updateSettings } from '../../bootstrap';
import { countdown, fmtPct, relTime, sourceLabel } from '../../lib/format';
import { limitColor, shortGroupName, windowLabel } from '../../lib/limits';
import { accountGroups, toolFor } from '../../../shared/tools';
import { planBadgeColor, planLabel } from '../../lib/plans';
import type { LimitSample, LimitWindow, WindowForecast } from '../../../shared/types';

function Glyph({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function isAuthIssue(err: string | undefined): boolean {
  return /expired|rejected|401|403|no stored login|refresh/i.test(err ?? '');
}

function fmtErr(err: string | undefined): string {
  if (!err) return '';
  const lower = err.toLowerCase();
  if (
    lower.includes('429') ||
    lower.includes('rate_limit') ||
    lower.includes('too many requests')
  ) {
    return 'Rate limited by Anthropic';
  }
  if (lower.includes('401') || lower.includes('403')) return 'Auth failed — log in';
  if (lower.includes('500') || lower.includes('502') || lower.includes('503'))
    return 'Anthropic API unavailable';
  if (lower.includes('fetch') || lower.includes('econn') || lower.includes('timeout'))
    return 'Network error';

  const brace = err.indexOf('{');
  const paren = err.indexOf('(');
  const cut = Math.min(brace > 0 ? brace : 999, paren > 0 ? paren : 999);
  if (cut > 5 && cut < 999) {
    const clean = err.substring(0, cut).replace(/—\s*$/, '').trim();
    if (clean) return clean;
  }

  return err.length > 50 ? err.substring(0, 47) + '...' : err;
}

const resetLabel = (ts: number) =>
  new Date(ts).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });

const cssVars = (vars: Record<string, string>) => vars as CSSProperties;

interface WindowTileProps {
  label: string;
  win: LimitWindow | null | undefined;
  forecast?: WindowForecast | null;
  now: number;
}

function WindowTile({ label, win, forecast, now }: WindowTileProps) {
  if (!win) return null;
  const pct = win.pct;
  const color = limitColor(pct);
  const reset = win.resetsAt
    ? win.resetsAt > now
      ? `Resets in ${countdown(win.resetsAt - now)} · ${resetLabel(win.resetsAt)}`
      : 'Resetting…'
    : '';
  const fc = forecast && forecast.pctPerHour > 0.05 && (pct ?? 0) < 100 ? forecast : null;
  const capsBeforeReset = fc?.etaTs != null && (!win.resetsAt || fc.etaTs < win.resetsAt);
  return (
    <div className="plim-win">
      <div className="plim-win-head">
        <span className="plim-win-label">{label}</span>
        <b className={`plim-win-pct${(pct ?? 0) >= 100 ? ' is-capped' : ''}`} style={{ color }}>
          {pct == null ? '—' : fmtPct(pct)}
        </b>
      </div>
      <div className="plim-win-track">
        <i style={{ width: `${Math.min(100, Math.max(pct ?? 0, 1.5))}%`, background: color }} />
      </div>
      <div className="plim-win-foot">
        {reset && (
          <span className="plim-win-meta" title={reset}>
            {reset}
          </span>
        )}
        {fc &&
          (capsBeforeReset ? (
            <span className="plim-win-eta is-warn">Caps ~{resetLabel(fc.etaTs!)}</span>
          ) : (
            <span className="plim-win-eta">+{fc.pctPerHour.toFixed(1)}%/h · clears reset</span>
          ))}
      </div>
    </div>
  );
}

/** Auto-scaled 7d weekly utilization trend sparkline with subtle fill. */
function HistorySpark({ samples }: { samples: LimitSample[] }) {
  const pts = samples.filter((s) => s.week != null);
  if (pts.length < 3) return null;
  const t0 = pts[0].ts;
  const span = Math.max(1, pts[pts.length - 1].ts - t0);
  if (span < 6 * 3600e3) return null;

  const vals = pts.map((s) => s.week as number);
  const minV = Math.max(0, Math.min(...vals) - 4);
  const maxV = Math.min(100, Math.max(...vals, minV + 10));
  const vSpan = Math.max(1, maxV - minV);

  const coords = pts.map((s) => {
    const x = ((s.ts - t0) / span) * 100;
    const y = 17 - (((s.week as number) - minV) / vSpan) * 15;
    return [x, y] as const;
  });
  const line = coords
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const area = `${line} L100,18 L0,18 Z`;

  return (
    <div
      className="plim-spark-wrap"
      title={`Weekly utilization over the last ${Math.round(span / 3600e3)}h (${Math.round(Math.min(...vals))}% – ${Math.round(Math.max(...vals))}%)`}
    >
      <span className="plim-spark-label">7d trend</span>
      <div className="plim-spark">
        <svg viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true">
          <path className="plim-spark-area" d={area} />
          <path className="plim-spark-line" d={line} />
        </svg>
      </div>
    </div>
  );
}

export function PlanLimits() {
  const limits = useUsageStore((s) => s.limits);
  const toolLimits = useUsageStore((s) => s.toolLimits);
  const accounts = useUsageStore((s) => s.accounts);
  const scoped = useScopedDirs();
  const now = useNow(30000);
  const [refreshing, setRefreshing] = useState(false);

  const dirs = scoped.filter((d) => limits[d]);
  const recordedDirs = accountGroups(scoped)
    .map((g) => g.dirs.find((d) => toolLimits[d]))
    .filter((d): d is string => !!d);
  if (!dirs.length && !recordedDirs.length) return null;

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await window.ccmon?.refreshLimits();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Panel
      title={
        <>
          <span className="plim-live-dot" aria-hidden="true" />
          <span>Plan limits</span>
          <Hint label="About plan limits">
            Utilization comes live from Anthropic&apos;s usage endpoint via your stored Claude Code
            login — read-only, tokens are never refreshed. &quot;Caps ~…&quot; is a linear pace fit
            shown only when your current burn would reach 100% before reset.
            {recordedDirs.length > 0 && (
              <>
                {' '}
                Codex writes its limits into each session log (read locally with no network call,
                labeled &quot;as of&quot; your last real turn). agy is queried via{' '}
                <code>agy usage --json</code> every 5 minutes using its own sign-in.
              </>
            )}
          </Hint>
        </>
      }
      right={
        <div className="plim-panel-right">
          <span className="panel-note">
            {recordedDirs.length ? 'Live + local tool limits' : '60s refresh'}
          </span>
          <button
            type="button"
            className="plim-refresh"
            onClick={refresh}
            disabled={refreshing}
            title="Force immediate refresh of rate limits"
          >
            <Glyph
              className={`sb-action-glyph ${refreshing ? 'is-spin' : ''}`}
              style={{ width: 12, height: 12 }}
            >
              <path d="M20 11a8 8 0 1 0-2.3 5.7" />
              <path d="M20 5v6h-6" />
            </Glyph>
            <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      }
    >
      <div className="plim-grid">
        {dirs.map((dir) => {
          const r = limits[dir];
          const acct = accounts[dir];
          const retryNote =
            r?.nextRetryAt && r.nextRetryAt > now
              ? `retrying in ${countdown(r.nextRetryAt - now)}`
              : 'retrying…';
          return (
            <div className="plim-account" key={dir}>
              <div className="plim-head">
                <div className="plim-head-left">
                  <button
                    type="button"
                    className="plim-name-btn"
                    onClick={() => updateSettings({ sources: [dir] })}
                    title={`Focus dashboard on ${sourceLabel(dir)}`}
                  >
                    {sourceLabel(dir)}
                  </button>
                  <span className="plim-tool">{toolFor(dir).label}</span>
                  {acct?.plan && (
                    <span
                      className="plim-plan"
                      style={cssVars({
                        '--pc': planBadgeColor(acct.plan, acct.tier) ?? 'var(--amber)',
                      })}
                    >
                      {planLabel(acct.plan, acct.tier, toolFor(dir).id)}
                    </span>
                  )}
                </div>
                <div className="plim-head-right">
                  {!r?.ok && (
                    <span className="plim-err" title={r?.error}>
                      {fmtErr(r?.error) || 'Unavailable'}
                      {r ? ` · ${retryNote}` : ''}
                    </span>
                  )}
                </div>
              </div>

              {!r?.ok && isAuthIssue(r?.error) && <LoginPrompt dir={dir} />}

              {r?.ok && (
                <>
                  <div className="plim-wins">
                    <WindowTile
                      label="Session · 5h"
                      win={r.session}
                      forecast={r.forecast?.session}
                      now={now}
                    />
                    <WindowTile
                      label="Week · All models"
                      win={r.week}
                      forecast={r.forecast?.week}
                      now={now}
                    />
                    {r.weekOpus && <WindowTile label="Week · Opus" win={r.weekOpus} now={now} />}
                    {r.weekSonnet && (
                      <WindowTile label="Week · Sonnet" win={r.weekSonnet} now={now} />
                    )}
                  </div>

                  {((r.history && r.history.length >= 3) ||
                    (r.caps && r.caps.session.resets + r.caps.week.resets > 0)) && (
                    <div className="plim-foot">
                      <HistorySpark samples={r.history ?? []} />
                      {r.caps && r.caps.session.resets + r.caps.week.resets > 0 && (
                        <div
                          className="plim-caps"
                          title="Resets observed in the retained 7-day poll history; capped = window reached ≥95% when it reset"
                        >
                          7d resets: session {r.caps.session.capped}/{r.caps.session.resets} capped
                          {r.caps.week.resets > 0
                            ? ` · week ${r.caps.week.capped}/${r.caps.week.resets} capped`
                            : ''}
                        </div>
                      )}
                    </div>
                  )}

                  {r.stale && (
                    <div className="plim-stale" title={r.lastError?.error}>
                      <Glyph className="plim-stale-icon">
                        <path d="M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                      </Glyph>
                      <span>
                        Cached from {relTime(r.fetchedAt, now)} —{' '}
                        {fmtErr(r.lastError?.error) || 'refresh failed'} · {retryNote}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}

        {recordedDirs.map((dir) => {
          const m = toolLimits[dir];
          const acct = accounts[dir];
          return (
            <div className="plim-account" key={dir}>
              <div className="plim-head">
                <div className="plim-head-left">
                  <button
                    type="button"
                    className="plim-name-btn"
                    onClick={() => updateSettings({ sources: [dir] })}
                    title={`Focus dashboard on ${sourceLabel(dir)}`}
                  >
                    {sourceLabel(dir)}
                  </button>
                  <span className="plim-tool">{toolFor(dir).label}</span>
                  {(m.planType || acct?.plan) && (
                    <span
                      className="plim-plan"
                      style={cssVars({ '--pc': 'var(--text-dim)' })}
                      title="Reported by tool per turn"
                    >
                      {planLabel(m.planType || acct?.plan || null, null, toolFor(dir).id)}
                    </span>
                  )}
                </div>
                <div className="plim-head-right">
                  <span
                    className="plim-recorded"
                    title={
                      m.polled
                        ? m.error || 'Polled every 5 minutes'
                        : 'Read from local session log, not polled'
                    }
                  >
                    {m.polled && !m.error ? 'Checked' : 'As of'} {relTime(m.observedAt, now)}
                  </span>
                </div>
              </div>

              <div className="plim-wins">
                {(m.groups?.length
                  ? m.groups
                  : [{ name: '', primary: m.primary, secondary: m.secondary }]
                ).flatMap((g) =>
                  [g.primary, g.secondary]
                    .filter((w): w is NonNullable<typeof w> => !!w)
                    .map((w) => (
                      <WindowTile
                        key={`${g.name}:${w.windowMinutes}`}
                        label={
                          g.name
                            ? `${shortGroupName(g.name)} · ${windowLabel(w.windowMinutes)}`
                            : windowLabel(w.windowMinutes)
                        }
                        win={{ pct: w.usedPercent, resetsAt: w.resetsAt }}
                        now={now}
                      />
                    )),
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
