/**
 * @file StatCard.tsx
 * @brief Generic stat card — aligned baseline, inline hint trigger, optional progress bar, delta or aside.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import type { ReactNode } from 'react';

interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  /** percentage vs yesterday; rendered as ▲/▼ pill when finite */
  delta?: number | null;
  aside?: ReactNode;
  hint?: ReactNode;
  /** optional progress track rendered in the middle slot for consistent vertical rhythm */
  bar?: ReactNode;
  /** subtle emphasis for the lead KPI card */
  hero?: boolean;
}

export function StatCard({ label, value, sub, delta, aside, hint, bar, hero }: StatCardProps) {
  return (
    <div className={`panel stat-card ${hero ? 'is-hero' : ''}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {hint}
      </div>
      <div className="stat-value">{value}</div>
      {bar && <div className="stat-mid">{bar}</div>}
      <div className="stat-foot">
        <span className="stat-sub">{sub}</span>
        {delta != null && Number.isFinite(delta) ? (
          <span className={`stat-delta ${delta >= 0 ? 'is-up' : 'is-down'}`} title="vs yesterday">
            {delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(0)}%
          </span>
        ) : aside ? (
          <span className="stat-delta">{aside}</span>
        ) : null}
      </div>
    </div>
  );
}
