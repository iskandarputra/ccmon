/**
 * @file BlockCard.tsx
 * @brief Overview card — the active 5-hour block with countdown and burn.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import { useScopedDirs } from '../../hooks/useScopedDirs';
import { fmtUSD, fmtTok, clockTime, countdown, relTime } from '../../lib/format';
import { bindingSession, displayWindow, limitColor } from '../../lib/limits';
import { CountUp } from '../ui/CountUp';
import { Hint } from '../ui/Hint';

export function BlockCard() {
  const block = useUsageStore((s) => s.snapshot?.block);
  const blocks = useUsageStore((s) => s.snapshot?.blocks);
  const limitResetTs = useUsageStore((s) => s.snapshot?.usageLimitResetTs);
  const limits = useUsageStore((s) => s.limits);
  const scoped = useScopedDirs();
  const now = useNow(1000);

  const liveSession = bindingSession(limits, scoped);
  const sessionPct = typeof liveSession?.pct === 'number' ? liveSession.pct : null;

  const hint = (
    <Hint label="How 5-hour blocks work">
      Anthropic enforces a dynamic rate limit over a rolling 5-hour window. This card tracks your
      elapsed time, estimated spend, and token burn through the active window until it resets.
    </Hint>
  );

  if (!block) {
    const used = blocks ? blocks.filter((b) => !b.isGap) : [];
    const lastEnd = used.length ? used[used.length - 1].actualEnd : null;
    const limited = limitResetTs != null && limitResetTs > now;
    return (
      <div className="panel stat-card">
        <div className="stat-top">
          <span className="stat-label">Current 5h block</span>
          {hint}
        </div>
        <div className={`stat-value${limited ? '' : ' dim'}`}>{limited ? 'Limited' : '—'}</div>
        <div className="stat-foot">
          <span className="stat-sub">
            {limited
              ? `Resets in ${countdown(limitResetTs - now)} (${clockTime(limitResetTs)})`
              : lastEnd
                ? `Last ended ${relTime(lastEnd, now)}`
                : 'No active window'}
          </span>
        </div>
      </div>
    );
  }

  const win = displayWindow(block, liveSession, now);
  const remaining = Math.max(0, win.end - now);
  const progress = Math.min(1, Math.max(0, (now - win.start) / (win.end - win.start)));

  return (
    <div className="panel stat-card">
      <div className="stat-top">
        <span className="stat-label">Current 5h block</span>
        {hint}
      </div>
      <div className="stat-value">
        <CountUp value={block.cost} format={fmtUSD} />
      </div>
      <div className="stat-mid">
        <div className="bar">
          <div
            className="bar-fill"
            style={{
              width: `${progress * 100}%`,
              background: sessionPct != null ? limitColor(sessionPct) : 'var(--accent)',
            }}
          />
        </div>
      </div>
      <div className="stat-foot">
        <span
          className="stat-sub"
          title={`${fmtTok(block.in + block.out)} tokens · ${block.entries} messages`}
        >
          {sessionPct != null ? `${Math.round(sessionPct)}% · ` : ''}
          {fmtTok(block.in + block.out)} tok
        </span>
        <span
          className="stat-delta"
          title={`${win.live ? 'Live session window' : 'Estimated window'} ${clockTime(win.start)} – ${clockTime(win.end)}`}
        >
          {countdown(remaining)} left
        </span>
      </div>
    </div>
  );
}
