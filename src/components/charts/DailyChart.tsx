/**
 * @file DailyChart.tsx
 * @brief Spend (or tokens) per day with clear semantic colors and click-to-drilldown.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { Panel } from '../ui/Panel';
import { useUsageStore } from '../../store/useUsageStore';
import { axisUSD, fmtUSD, fmtTok, dayLabel } from '../../lib/format';
import { TOKEN_COLORS, withAlpha } from '../../lib/palette';
import type { DayRow } from '../../../shared/types';

const AXIS_TICK = { fill: 'var(--text-faint)', fontSize: 10, fontFamily: 'JetBrains Mono' };

interface DayTipProps {
  active?: boolean;
  payload?: Array<{ payload: DayRow }>;
  avg: number;
}

function DayTip({ active, payload, avg }: DayTipProps) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const vsAvg = avg > 0 && d.cost > 0 ? (d.cost / avg - 1) * 100 : null;
  return (
    <div className="chart-tip">
      <div className="tip-title">
        {dayLabel(d.date)} · {fmtUSD(d.cost)}
      </div>
      {vsAvg != null && (
        <div className="tip-row">
          <span>vs average</span>
          <b>
            {vsAvg >= 0 ? '+' : ''}
            {vsAvg.toFixed(0)}%
          </b>
        </div>
      )}
      {(
        [
          ['output', d.out, TOKEN_COLORS.out],
          ['input', d.in, TOKEN_COLORS.in],
          ['cache read', d.read, TOKEN_COLORS.read],
          ['cache write', d.write, TOKEN_COLORS.write],
        ] as const
      ).map(([name, v, c]) => (
        <div className="tip-row" key={name}>
          <span>
            <i className="tip-swatch" style={{ background: c }} />
            {name}
          </span>
          <b>{fmtTok(v)}</b>
        </div>
      ))}
      <div className="tip-row">
        <span>sessions</span>
        <b>{d.sessions}</b>
      </div>
    </div>
  );
}

export function DailyChart({
  height = 248,
  onSelectDay,
}: {
  height?: number;
  onSelectDay?: (date: string) => void;
}) {
  const days = useUsageStore((s) => s.snapshot?.days) || [];
  const range = useUsageStore((s) => s.snapshot?.range);
  const todayKey = useUsageStore((s) => s.snapshot?.today.date);
  const [mode, setMode] = useState<'cost' | 'tokens'>('cost');

  const isAll = !range || range.preset === 'all';
  const data = isAll ? days.slice(-30) : days;

  const active = data.filter((d) => d.cost > 0);
  const total = data.reduce((s, d) => s + d.cost, 0);
  const avgCost = active.length ? total / active.length : 0;
  const peak = data.reduce<DayRow | null>((p, d) => (!p || d.cost > p.cost ? d : p), null);

  const tone = (d: DayRow) =>
    d.date === todayKey
      ? 'var(--accent)'
      : d.cost > avgCost
        ? withAlpha('var(--accent)', 0.72)
        : withAlpha('var(--chart-2)', 0.45);

  return (
    <Panel
      title={isAll ? 'Daily spend · 30 days' : `Daily spend · ${range.label}`}
      right={
        <div className="dc-head">
          {onSelectDay && <span className="panel-note">Click a bar to inspect</span>}
          <div className="pills">
            {(['cost', 'tokens'] as const).map((m) => (
              <button
                type="button"
                key={m}
                className={`pill ${mode === m ? 'is-active' : ''}`}
                onClick={() => setMode(m)}
              >
                {m === 'cost' ? 'Cost' : 'Tokens'}
              </button>
            ))}
          </div>
        </div>
      }
    >
      <dl className="dc-readout">
        <div>
          <dt>Total</dt>
          <dd>{fmtUSD(total)}</dd>
        </div>
        <div>
          <dt>Avg / active day</dt>
          <dd>{fmtUSD(avgCost)}</dd>
        </div>
        <div>
          <dt>Active days</dt>
          <dd>
            {active.length}
            <span> / {data.length}</span>
          </dd>
        </div>
        {peak && peak.cost > 0 && (
          <div>
            <dt>Peak day</dt>
            <dd>
              {fmtUSD(peak.cost)}
              <span> {dayLabel(peak.date)}</span>
            </dd>
          </div>
        )}
      </dl>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={data}
          margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
          barCategoryGap="24%"
          onClick={(state) => {
            if (onSelectDay && state?.activeLabel) onSelectDay(String(state.activeLabel));
          }}
          style={onSelectDay ? { cursor: 'pointer' } : undefined}
        >
          <CartesianGrid vertical={false} stroke="var(--line-soft)" />
          <XAxis
            dataKey="date"
            tickFormatter={dayLabel}
            tick={AXIS_TICK}
            axisLine={{ stroke: 'var(--line)' }}
            tickLine={false}
            minTickGap={28}
          />
          <YAxis
            orientation="right"
            width={52}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => (mode === 'cost' ? axisUSD(v) : fmtTok(v))}
          />
          <Tooltip cursor={{ fill: 'var(--wash)' }} content={<DayTip avg={avgCost} />} />
          {mode === 'cost' && avgCost > 0 && (
            <ReferenceLine
              y={avgCost}
              stroke="var(--text-faint)"
              strokeDasharray="3 4"
              label={{
                value: 'avg',
                position: 'insideTopLeft',
                fill: 'var(--text-faint)',
                fontSize: 10,
                fontFamily: 'JetBrains Mono',
              }}
            />
          )}
          {mode === 'cost' ? (
            <Bar dataKey="cost" maxBarSize={22} radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.date} fill={tone(d)} />
              ))}
            </Bar>
          ) : (
            (['read', 'write', 'in', 'out'] as const).map((k, idx) => (
              <Bar
                key={k}
                dataKey={k}
                stackId="t"
                fill={TOKEN_COLORS[k]}
                maxBarSize={22}
                radius={idx === 3 ? [3, 3, 0, 0] : [0, 0, 0, 0]}
                isAnimationActive={false}
              />
            ))
          )}
        </BarChart>
      </ResponsiveContainer>
    </Panel>
  );
}
