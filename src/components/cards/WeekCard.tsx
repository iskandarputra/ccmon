/**
 * @file WeekCard.tsx
 * @brief Overview card — rolling 7-day spend with the binding weekly limit.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import { useScopedDirs } from '../../hooks/useScopedDirs';
import { fmtUSD, fmtTok } from '../../lib/format';
import { limitColor, bindingWeek } from '../../lib/limits';
import { CountUp } from '../ui/CountUp';
import { Hint } from '../ui/Hint';

export function WeekCard() {
  const week = useUsageStore((s) => s.snapshot?.week);
  const limits = useUsageStore((s) => s.limits);
  const scoped = useScopedDirs();
  const now = useNow(30000);

  const wk = bindingWeek(limits, scoped);
  const pct = typeof wk?.pct === 'number' ? wk.pct : null;
  const resetDay =
    wk?.resetsAt && wk.resetsAt > now
      ? new Date(wk.resetsAt).toLocaleDateString([], { weekday: 'short' })
      : null;

  return (
    <div className="panel stat-card">
      <div className="stat-top">
        <span className="stat-label">This week</span>
        <Hint label="Why 7 days?">
          Your Anthropic account is subject to a rolling 7-day plan limit. This tracks your rolling
          7-day estimated spend alongside the binding weekly cap utilization.
        </Hint>
      </div>
      <div className="stat-value">
        <CountUp value={week?.cost || 0} format={fmtUSD} />
      </div>
      {pct != null && (
        <div className="stat-mid">
          <div className="bar">
            <div
              className="bar-fill"
              style={{
                width: `${Math.min(100, Math.max(pct, 1.5))}%`,
                background: limitColor(pct),
              }}
            />
          </div>
        </div>
      )}
      <div className="stat-foot">
        <span className="stat-sub">{fmtTok(week?.tokens)} tok · 7d</span>
        {pct != null && (
          <span className="stat-delta" title="Weekly plan limit · all models">
            <span style={{ color: limitColor(pct) }}>{Math.round(pct)}%</span>
            {resetDay ? ` · ${resetDay}` : ''}
          </span>
        )}
      </div>
    </div>
  );
}
