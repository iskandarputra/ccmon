/**
 * @file ModelSplit.tsx
 * @brief Cost share by model with click-through to Models & What-If lens.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { Panel } from '../ui/Panel';
import { useUsageStore } from '../../store/useUsageStore';
import { fmtUSD, fmtTok, fmtInt, shortModel } from '../../lib/format';
import { ACCENTS } from '../../lib/palette';

const MAX_ROWS = 6;

export function ModelSplit() {
  const models = useUsageStore((s) => s.snapshot?.models) || [];
  const rangeLabel = useUsageStore((s) => s.snapshot?.range.label) ?? 'All time';
  const setView = useUsageStore((s) => s.setView);
  const setAnalyticsTab = useUsageStore((s) => s.setAnalyticsTab);
  const rows = models.slice(0, MAX_ROWS);
  const max = rows[0]?.cost || 1;

  const openModels = () => {
    setAnalyticsTab('models');
    setView('insights');
  };

  return (
    <Panel
      title={`By model · ${rangeLabel}`}
      right={
        <button type="button" className="panel-link" onClick={openModels}>
          What-if →
        </button>
      }
    >
      <div className="ms-rows">
        {rows.map((m, i) => (
          <div
            className="ms-row is-clickable"
            key={m.model}
            title={`${m.model} — inspect model economics`}
            onClick={openModels}
          >
            <span className="ms-name">
              {shortModel(m.model)}
              <span className="ms-sub">
                {fmtTok(m.in + m.out)} tok · {fmtInt(m.entries)} msgs
              </span>
            </span>
            <div className="ms-track">
              <div
                className="ms-fill"
                style={{
                  width: `${Math.max(2, (m.cost / max) * 100)}%`,
                  background: i === 0 ? 'var(--accent)' : ACCENTS[(i % (ACCENTS.length - 1)) + 1],
                  animationDelay: `${i * 40}ms`,
                }}
              />
            </div>
            <span className="ms-val">{fmtUSD(m.cost)}</span>
          </div>
        ))}
        {models.length > MAX_ROWS && (
          <div className="ms-sub">+ {models.length - MAX_ROWS} more models</div>
        )}
      </div>
    </Panel>
  );
}
