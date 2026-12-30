/**
 * @file Heatmap.tsx
 * @brief Weekly rhythm as a dot field: one dot per weekday-hour, area ∝ tokens.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * A filled-square heatmap encodes volume as colour depth, which the eye reads
 * poorly and which washes out in light themes. Dot AREA is read far more
 * accurately, so the radius goes with the square root of the hour's tokens.
 * Empty hours keep a pinpoint so the grid's shape stays legible.
 */

import { Panel } from '../ui/Panel';
import { useUsageStore } from '../../store/useUsageStore';
import { fmtTok } from '../../lib/format';

const DAY_LABELS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const MAX_D = 15;
const MIN_D = 3;

const diameter = (v: number, max: number) =>
  v > 0 ? MIN_D + (MAX_D - MIN_D) * Math.sqrt(v / max) : 0;

export function Heatmap() {
  const hourly = useUsageStore((s) => s.snapshot?.hourly);
  // the heat window follows a bounded range, else stays the rolling 30 days
  const range = useUsageStore((s) => s.snapshot?.range);
  const rangeLabel = !range || range.preset === 'all' ? '30 days' : range.label;
  if (!hourly) return null;

  const max = Math.max(1, ...hourly.flat());
  // "you are here" — hourly is Monday-first
  const t = new Date();
  const nowDay = (t.getDay() + 6) % 7;
  const nowHour = t.getHours();

  // the busiest weekday-hour, named in the head so the chart has a reading
  let peak = { d: 0, h: 0, v: 0 };
  hourly.forEach((row, d) =>
    row.forEach((v, h) => {
      if (v > peak.v) peak = { d, h, v };
    }),
  );

  return (
    <Panel
      title={`rhythm · ${rangeLabel}`}
      right={
        peak.v > 0 ? (
          <span className="panel-note">
            busiest {DAY_LABELS[peak.d]} {String(peak.h).padStart(2, '0')}:00
          </span>
        ) : null
      }
    >
      <div className="hm-grid">
        <span className="hm-label" />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="hm-cell hm-hour">
            {h % 6 === 0 ? String(h).padStart(2, '0') : ''}
          </span>
        ))}
        {hourly.map((row, d) => (
          <HeatRow
            key={DAY_LABELS[d]}
            label={DAY_LABELS[d]}
            row={row}
            max={max}
            nowHour={d === nowDay ? nowHour : null}
          />
        ))}
      </div>
      <div className="hm-scale" aria-hidden="true">
        <span>fewer</span>
        {[0.05, 0.25, 0.6, 1].map((f) => {
          const px = diameter(f * max, max);
          return <i key={f} style={{ width: px, height: px }} />;
        })}
        <span>more tokens</span>
      </div>
    </Panel>
  );
}

interface HeatRowProps {
  label: string;
  row: number[];
  max: number;
  nowHour: number | null;
}

function HeatRow({ label, row, max, nowHour }: HeatRowProps) {
  return (
    <>
      <span className="hm-label">{label}</span>
      {row.map((v, h) => {
        const px = diameter(v, max);
        const isNow = h === nowHour;
        return (
          <span
            key={h}
            className={`hm-cell${isNow ? ' hm-now' : ''}${v > 0 ? '' : ' is-zero'}`}
            title={`${label} ${String(h).padStart(2, '0')}:00 · ${fmtTok(v)} tokens${isNow ? ' · now' : ''}`}
          >
            <i
              style={
                v > 0
                  ? { width: px, height: px, opacity: 0.35 + 0.65 * Math.sqrt(v / max) }
                  : undefined
              }
            />
          </span>
        );
      })}
    </>
  );
}
