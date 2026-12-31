/**
 * @file ScopePicker.tsx
 * @brief Explicit multi-account scope selector with checkboxes and one-click "Only".
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useEffect, useRef, useState } from 'react';
import { useUsageStore } from '../store/useUsageStore';
import { updateSettings } from '../bootstrap';
import { primarySource, sourceLabel, tildify } from '../lib/format';
import { accountGroups, toolFor } from '../../shared/tools';
import { G, Glyph } from './layout/Icons';
import './scopepicker.css';

export function ScopePicker() {
  const sourceDirs = useUsageStore((s) => s.sourceDirs);
  const sources = useUsageStore((s) => s.settings?.sources);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const groups = accountGroups(sourceDirs);
  if (groups.length <= 1) return null;

  const live = Array.isArray(sources) ? sources.filter((d) => sourceDirs.includes(d)) : [];
  const fallback = primarySource(sourceDirs);
  const activeSet = new Set<string>(live.length ? live : fallback ? [fallback] : []);
  const activeGroups = groups.filter((g) => g.dirs.some((d) => activeSet.has(d)));
  const isAll = activeGroups.length === groups.length;

  const triggerText = isAll
    ? `All accounts (${groups.length})`
    : activeGroups.length === 1
      ? sourceLabel(activeGroups[0].dirs[0])
      : `${activeGroups.length} of ${groups.length} accounts`;

  const toggleGroup = (dirs: string[]) => {
    const next = new Set(activeSet);
    const hasAny = dirs.some((d) => next.has(d));
    if (hasAny) {
      for (const d of dirs) next.delete(d);
    } else {
      for (const d of dirs) next.add(d);
    }
    if (!next.size) return;
    updateSettings({ sources: [...next] });
  };

  return (
    <div className="sp sb-scope" ref={rootRef}>
      <button
        type="button"
        className={`sp-trigger ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Choose which accounts are included in the current view"
      >
        <Glyph size={13} className="sp-icon">
          {G.users}
        </Glyph>
        <span className="sp-label">{triggerText}</span>
        <Glyph size={11} className="sp-chev">
          {G.chevronDown}
        </Glyph>
      </button>

      {open && (
        <div className="sp-pop" role="menu">
          <div className="sp-pop-head">
            <span>Accounts in scope</span>
            {!isAll && (
              <button
                type="button"
                className="sp-all-btn"
                onClick={() => {
                  updateSettings({ sources: [...sourceDirs] });
                }}
              >
                Select all
              </button>
            )}
          </div>
          <div className="sp-list">
            {groups.map((g) => {
              const checked = g.dirs.some((d) => activeSet.has(d));
              const onlyOneLeft = checked && activeGroups.length === 1;
              const tool = toolFor(g.dirs[0]);
              return (
                <div key={g.root} className={`sp-row ${checked ? 'is-checked' : ''}`}>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    className="sp-row-main"
                    disabled={onlyOneLeft}
                    onClick={() => toggleGroup(g.dirs)}
                    title={tildify(g.root)}
                  >
                    <span className={`sp-check ${checked ? 'is-on' : ''}`} aria-hidden="true">
                      {checked && <Glyph size={10}>{G.check}</Glyph>}
                    </span>
                    <span className="sp-row-text">
                      <span className="sp-row-name">{sourceLabel(g.dirs[0])}</span>
                      <span className="sp-row-tool">{tool.label}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="sp-only-btn"
                    onClick={() => {
                      updateSettings({ sources: [...g.dirs] });
                      setOpen(false);
                    }}
                  >
                    Only
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
