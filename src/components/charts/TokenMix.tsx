/**
 * @file TokenMix.tsx
 * @brief Token composition as one proportional strip with a ledger under it.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * A donut makes you compare angles; a single strip lets you compare lengths
 * on one baseline, which is what "how much of this was cache?" really asks.
 */

import { Panel } from '../ui/Panel';
import { useUsageStore } from '../../store/useUsageStore';
import { fmtTok } from '../../lib/format';
import { TOKEN_COLORS } from '../../lib/palette';

export function TokenMix() {
  const totals = useUsageStore((s) => s.snapshot?.totals);
  const rangeLabel = useUsageStore((s) => s.snapshot?.range.label) ?? 'all time';
  if (!totals) return null;

  const slices = [
    { name: 'cache read', value: totals.read, color: TOKEN_COLORS.read },
    { name: 'cache write', value: totals.write, color: TOKEN_COLORS.write },
    { name: 'input', value: totals.in, color: TOKEN_COLORS.in },
    { name: 'output', value: totals.out, color: TOKEN_COLORS.out },
  ].filter((s) => s.value > 0);
  const sum = slices.reduce((a, s) => a + s.value, 0) || 1;
  const cacheShare = ((totals.read + totals.write) / sum) * 100;

  return (
    <Panel title={`token mix · ${rangeLabel}`}>
      <div className="mix-wrap">
        <div className="mix-total">
          <b>{fmtTok(sum)}</b>
          <span>tokens · {cacheShare.toFixed(0)}% cache</span>
        </div>
        <div className="mix-strip" role="img" aria-label="token composition">
          {slices.map((s, i) => (
            <span
              key={s.name}
              className="mix-seg"
              title={`${s.name} · ${fmtTok(s.value)} · ${((s.value / sum) * 100).toFixed(1)}%`}
              style={{
                flexGrow: s.value,
                flexBasis: 0,
                background: s.color,
                animationDelay: `${i * 60}ms`,
              }}
            />
          ))}
        </div>
        <ul className="mix-legend">
          {slices.map((s) => (
            <li key={s.name}>
              <i className="ml-swatch" style={{ background: s.color }} />
              <span className="ml-name">{s.name}</span>
              <span className="ml-val">{fmtTok(s.value)}</span>
              <span className="ml-pct">{((s.value / sum) * 100).toFixed(0)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
