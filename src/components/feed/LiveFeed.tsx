/**
 * @file LiveFeed.tsx
 * @brief Live entry feed — clean 2-line rows with untruncated token metrics and click-to-project.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { Panel } from '../ui/Panel';
import { useUsageStore } from '../../store/useUsageStore';
import { fmtTok, fmtUSDPrecise, feedTime, shortModel, projectName } from '../../lib/format';

export function LiveFeed() {
  const feed = useUsageStore((s) => s.feed);
  const openProject = useUsageStore((s) => s.openProject);

  return (
    <Panel
      title="Live feed"
      right={feed.length > 0 && <span className="panel-note">{feed.length} recent</span>}
    >
      {feed.length === 0 ? (
        <div className="feed-empty">
          <span className="dot" />
          Waiting for activity — start a coding session to see live events
        </div>
      ) : (
        <ul className="feed">
          {feed.map((e) => (
            <li
              className="feed-item"
              key={e.key}
              onClick={() => e.project && openProject(e.project)}
              style={e.project ? { cursor: 'pointer' } : undefined}
              title={
                e.project
                  ? `Open ${projectName(e.project)} · cache: ${fmtTok(e.read)} read / ${fmtTok(e.write)} write`
                  : undefined
              }
            >
              <div className="feed-row-top">
                <span className="feed-row-left">
                  <span className="f-proj">{projectName(e.project)}</span>
                  <span className={`f-model ${e.sidechain ? 'is-side' : ''}`} title={e.model}>
                    {shortModel(e.model)}
                  </span>
                </span>
                <span className="f-cost">{fmtUSDPrecise(e.cost)}</span>
              </div>
              <div className="feed-row-bot">
                <span className="f-time">{feedTime(e.ts)}</span>
                <span className="f-tok">
                  {fmtTok(e.in)} in · {fmtTok(e.out)} out
                  {e.read > 0 ? ` · ${fmtTok(e.read)} cache` : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
