/**
 * @file OverviewView.tsx
 * @brief Pulse: live plan limits, aligned hero KPI strip, daily spend, live feed, and breakdowns.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useState } from 'react';
import './overview.css';
import { useUsageStore } from '../store/useUsageStore';
import { useScopedDirs } from '../hooks/useScopedDirs';
import { PageHeader } from '../components/layout/PageHeader';
import { CountUp } from '../components/ui/CountUp';
import { Hint } from '../components/ui/Hint';
import { StatCard } from '../components/cards/StatCard';
import { PlanLimits } from '../components/cards/PlanLimits';
import { BlockCard } from '../components/cards/BlockCard';
import { WeekCard } from '../components/cards/WeekCard';
import { DailyChart } from '../components/charts/DailyChart';
import { TokenMix } from '../components/charts/TokenMix';
import { ModelSplit } from '../components/charts/ModelSplit';
import { Heatmap } from '../components/charts/Heatmap';
import { LiveFeed } from '../components/feed/LiveFeed';
import { ProjectsTable } from '../components/tables/ProjectsTable';
import { DayDrilldown } from '../components/insights/DayDrilldown';
import { fmtUSD, fmtTok, fmtInt } from '../lib/format';

export function OverviewView() {
  const snapshot = useUsageStore((s) => s.snapshot);
  const limits = useUsageStore((s) => s.limits);
  const toolLimits = useUsageStore((s) => s.toolLimits);
  const accounts = useUsageStore((s) => s.accounts);
  const scoped = useScopedDirs();
  const [drillDay, setDrillDay] = useState<string | null>(null);
  const haveLimits = scoped.some((d) => limits[d] || toolLimits[d]);

  const retentionDays = Array.from(
    new Set(
      scoped
        .map((d) => accounts[d]?.cleanupPeriodDays)
        .filter((n): n is number => typeof n === 'number'),
    ),
  );
  const retentionNote =
    retentionDays.length === 1
      ? `${retentionDays[0]} days`
      : retentionDays.length > 1
        ? `${Math.min(...retentionDays)}–${Math.max(...retentionDays)} days, depending on the account`
        : '30 days by default';

  if (!snapshot) {
    return (
      <div className="grid">
        <div className="g12 ovr-empty">
          <span className="ovr-empty-rule" aria-hidden="true" />
          <p className="ovr-empty-lead">Reading your transcripts</p>
          <p className="ovr-empty-sub">
            Local CLI transcripts are being indexed. Pulse fills in the moment the first pass
            finishes.
          </p>
        </div>
      </div>
    );
  }

  const { today, totals, range } = snapshot;
  const isAll = range.preset === 'all';

  return (
    <>
      <PageHeader
        title="Pulse"
        subtitle="Real-time spend, active 5-hour block, and live plan limits"
      />

      <div className="grid ovr">
        {/* 1. Aligned Hero KPI Strip */}
        <div className="g3 ovr-metric is-hero">
          <StatCard
            hero
            label="Today"
            value={<CountUp value={today.cost} format={fmtUSD} />}
            delta={today.vsYesterdayPct}
            sub={`${fmtTok(today.tokens)} tok · ${today.sessions} session${today.sessions === 1 ? '' : 's'}`}
            hint={
              <Hint label="How cost is computed">
                Cost is estimated locally by multiplying your token usage by the active provider
                pricing sheet.
              </Hint>
            }
          />
        </div>
        <div className="g3 ovr-metric">
          <BlockCard />
        </div>
        <div className="g3 ovr-metric">
          <WeekCard />
        </div>
        <div className="g3 ovr-metric">
          <StatCard
            label={isAll ? 'All time' : range.label}
            value={<CountUp value={totals.cost} format={fmtUSD} />}
            sub={`${fmtTok(totals.tokens)} tok · ${fmtInt(totals.sessions)} sessions`}
            aside={
              isAll && totals.firstTs
                ? `since ${new Date(totals.firstTs).toLocaleDateString([], {
                    month: 'short',
                    year: 'numeric',
                  })}`
                : isAll
                  ? null
                  : `${fmtInt(totals.entries)} entries`
            }
            hint={
              <Hint label="About this total">
                {isAll
                  ? `All-time estimated spend and token usage across indexed transcripts (${retentionNote}).`
                  : `Estimated spend and token usage over the selected range (${range.label}).`}
              </Hint>
            }
          />
        </div>

        {/* 2. Live Plan Limits (when configured) */}
        {haveLimits && (
          <div className="g12">
            <PlanLimits />
          </div>
        )}

        {/* 3. Daily Trend + Live Feed */}
        <div className="g8">
          <DailyChart onSelectDay={setDrillDay} />
        </div>
        <div className="g4">
          <LiveFeed />
        </div>

        {/* 4. Rhythm, Models, Token Mix */}
        <div className="g5">
          <Heatmap />
        </div>
        <div className="g4">
          <ModelSplit />
        </div>
        <div className="g3">
          <TokenMix />
        </div>

        {/* 5. Top Projects */}
        <div className="g12">
          <ProjectsTable />
        </div>
      </div>

      <DayDrilldown date={drillDay} onClose={() => setDrillDay(null)} />
    </>
  );
}
