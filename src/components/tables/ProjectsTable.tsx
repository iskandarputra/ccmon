/**
 * @file ProjectsTable.tsx
 * @brief Overview projects table — clicking any row drills straight into that project.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { Panel } from '../ui/Panel';
import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import { fmtUSD, fmtTok, relTime, projectName, tildify } from '../../lib/format';

export function ProjectsTable() {
  const projects = useUsageStore((s) => s.snapshot?.projects) || [];
  const setView = useUsageStore((s) => s.setView);
  const openProject = useUsageStore((s) => s.openProject);
  const now = useNow(30000);

  return (
    <Panel
      title="Projects"
      right={
        <button
          type="button"
          className="panel-link"
          onClick={() => setView('projects')}
          title="Open Projects explorer"
        >
          {projects.length} tracked →
        </button>
      }
    >
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Project</th>
              <th>Last active</th>
              <th>Today</th>
              <th>7 days</th>
              <th>Total</th>
              <th>Tokens</th>
            </tr>
          </thead>
          <tbody>
            {projects.slice(0, 12).map((p) => (
              <tr
                key={p.path}
                className="is-clickable"
                onClick={() => openProject(p.path)}
                title={`Inspect ${tildify(p.path)}`}
              >
                <td className="t-name">{projectName(p.path)}</td>
                <td>{relTime(p.lastTs, now)}</td>
                <td>{p.todayCost > 0 ? fmtUSD(p.todayCost) : '—'}</td>
                <td>{p.weekCost > 0 ? fmtUSD(p.weekCost) : '—'}</td>
                <td className="t-cost">{fmtUSD(p.cost)}</td>
                <td>{fmtTok(p.tokens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
