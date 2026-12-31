/**
 * @file WorkBreakdown.tsx
 * @brief Where the agent worked in a project: folders, change hotspots, co-change pairs and the map.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Replaces the "Architecture & Knowledge" panel, whose fifteen layers were
 * keyword guesses. Everything here comes from the files tool calls named —
 * see electron/services/knowledge.ts for the method and its limits.
 */

import { useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { Hint } from '../ui/Hint';
import { fmtInt, fmtPct, fmtUSD, relTime } from '../../lib/format';
import { AREA_TOKENS, KnowledgeGraphCanvas } from './KnowledgeGraphCanvas';
import type { KnowledgeData } from '../../../shared/types';
import './knowledgegraph.css';

const fileName = (p: string) => p.split('/').pop() || p;
const dirName = (p: string) => p.split('/').slice(0, -1).join('/');

export function WorkBreakdown({
  data,
  mapHeight = 400,
  defaultView = 'list',
}: {
  data: KnowledgeData;
  mapHeight?: number;
  defaultView?: 'list' | 'map';
}) {
  const [view, setView] = useState<'list' | 'map'>(defaultView);
  const t = data.totals;
  const now = useNow(60_000);
  const areaColor = (area: string) => {
    const i = data.areas.findIndex((a) => a.area === area);
    return `var(${AREA_TOKENS[Math.min(i < 0 ? AREA_TOKENS.length - 1 : i, AREA_TOKENS.length - 1)]})`;
  };
  const byId = new Map(data.files.map((f) => [f.id, f]));
  const hot = data.files.filter((f) => f.editSessions > 0).slice(0, 8);
  const maxHot = Math.max(1, ...hot.map((f) => f.editSessions));

  if (t.files === 0) {
    return (
      <section className="kw">
        <header className="kw-head">
          <h4>Where the agent worked</h4>
        </header>
        <p className="kw-empty">
          No file reads or edits recorded for this project yet
          {t.outsideFiles > 0 ? `, only ${fmtInt(t.outsideFiles)} files outside its folder` : ''}.
        </p>
      </section>
    );
  }

  return (
    <section className="kw">
      <header className="kw-head">
        <h4>Where the agent worked</h4>
        <Hint>
          Counted from the files the agent&apos;s tool calls named: a read is a Read call, an edit
          is an Edit or Write. Folders are this repo&apos;s own, two levels deep. A file&apos;s
          change count is the number of sessions that edited it, the way code-forensics tools rank
          hotspots by commits. Two files are linked when they were edited in the same sessions at
          least {data.method.minShared} times and in at least {data.method.minDegree}% of the
          sessions that changed either; sessions that changed more than {data.method.maxChangeset}{' '}
          files are left out of linking. Dollars are attributed: each turn&apos;s cost is split
          evenly over the files it named, so they cover only turns that touched a file. Directory
          searches and shell commands are not counted.
        </Hint>
        <div className="kw-toggle pills">
          <button
            type="button"
            className={`pill${view === 'list' ? ' is-active' : ''}`}
            onClick={() => setView('list')}
          >
            breakdown
          </button>
          <button
            type="button"
            className={`pill${view === 'map' ? ' is-active' : ''}`}
            onClick={() => setView('map')}
          >
            map
          </button>
        </div>
      </header>

      <dl className="kw-sum">
        <div>
          <dt>files changed</dt>
          <dd>
            {fmtInt(t.changedFiles)}
            <small> of {fmtInt(t.files)} touched</small>
          </dd>
        </div>
        <div>
          <dt>edits</dt>
          <dd>
            {fmtInt(t.edits)}
            <small> in {fmtInt(t.editSessions)} sessions</small>
          </dd>
        </div>
        <div>
          <dt>reads</dt>
          <dd>{fmtInt(t.reads)}</dd>
        </div>
        <div>
          <dt>attributed</dt>
          <dd>{fmtUSD(t.cost)}</dd>
        </div>
        {t.outsideFiles > 0 && (
          <div>
            <dt>outside the repo</dt>
            <dd>
              {fmtInt(t.outsideFiles)}
              <small> files, not shown</small>
            </dd>
          </div>
        )}
      </dl>

      {view === 'map' ? (
        <KnowledgeGraphCanvas data={data} height={mapHeight} />
      ) : (
        <div className="kw-grid">
          <div className="kw-block">
            <div className="kw-cap">
              <span>folders</span>
              <span>share of edits</span>
            </div>
            <ul className="kw-areas">
              {data.areas.slice(0, 8).map((a) => (
                <li key={a.area}>
                  <span className="kw-area-name" title={a.area}>
                    <i style={{ background: areaColor(a.area) }} />
                    {a.area}
                  </span>
                  <span className="kw-area-bar">
                    <i
                      style={{
                        width: `${Math.max(a.edits > 0 ? 2 : 0, a.share)}%`,
                        background: areaColor(a.area),
                      }}
                    />
                  </span>
                  <span className="kw-area-val">{a.edits > 0 ? fmtPct(a.share, 0) : 'read'}</span>
                  <span className="kw-area-sub">
                    {fmtInt(a.changedFiles)}/{fmtInt(a.files)} files · {fmtInt(a.reads)} reads
                  </span>
                </li>
              ))}
            </ul>
            {data.areas.length > 8 && (
              <div className="kw-more">+{data.areas.length - 8} more folders</div>
            )}
          </div>

          <div className="kw-block">
            <div className="kw-cap">
              <span>most changed files</span>
              <span>sessions</span>
            </div>
            {hot.length === 0 ? (
              <p className="kw-none">Files were read here but none were changed.</p>
            ) : (
              <ol className="kw-hot">
                {hot.map((f) => (
                  <li key={f.id} title={f.path}>
                    <span className="kw-hot-file">
                      <b>{fileName(f.path)}</b>
                      <small>{dirName(f.path) || '(root)'}</small>
                    </span>
                    <span className="kw-hot-bar">
                      <i
                        style={{
                          width: `${(f.editSessions / maxHot) * 100}%`,
                          background: areaColor(f.area),
                        }}
                      />
                    </span>
                    <span className="kw-hot-n">{fmtInt(f.editSessions)}</span>
                    <span className="kw-hot-sub">
                      {fmtInt(f.edits)} edits · {fmtInt(f.reads)} reads · {fmtUSD(f.cost)} ·{' '}
                      {relTime(f.lastEditTs ?? f.lastTs, now)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="kw-block kw-block-wide">
            <div className="kw-cap">
              <span>changed together</span>
              <span>sessions · how often</span>
            </div>
            {data.coupling.length === 0 ? (
              <p className="kw-none">No two files were edited together often enough to link yet.</p>
            ) : (
              <ul className="kw-pairs">
                {data.coupling.slice(0, 6).map((c) => {
                  const a = byId.get(c.a);
                  const b = byId.get(c.b);
                  if (!a || !b) return null;
                  return (
                    <li key={`${c.a}|${c.b}`}>
                      <span className="kw-pair-file" title={a.path}>
                        {fileName(a.path)}
                      </span>
                      <span className="kw-pair-link" aria-hidden="true">
                        <i style={{ opacity: 0.35 + c.degree / 160 }} />
                      </span>
                      <span className="kw-pair-file" title={b.path}>
                        {fileName(b.path)}
                      </span>
                      <span className="kw-pair-n">{c.shared}</span>
                      <span className="kw-pair-deg">{c.degree}%</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
