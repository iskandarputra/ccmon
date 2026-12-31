/**
 * @file TitleBar.tsx
 * @brief Slim top bar: sidebar toggle, brand + live status, centered command trigger, quick tools, window controls.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import '../deepseek/deepseek.css';
import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import { BrandMark, G, Glyph } from './Icons';
import { fmtUSD } from '../../lib/format';
import { deriveRunway, fmtNative, nativeToUSD, runwayLabel } from '../../lib/deepseek';
import { updateSettings } from '../../bootstrap';

const LIVE_WINDOW_MS = 90_000;

function DeepseekLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 2C6.48 2 2 6.48 2 12c0 3.69 2.01 6.91 5 8.65v-2.22c-1.83-1.39-3-3.62-3-6.43 0-4.41 3.59-8 8-8s8 3.59 8 8c0 2.81-1.17 5.04-3 6.43v2.22c2.99-1.74 5-4.96 5-8.65 0-5.52-4.48-10-10-10z" />
    </svg>
  );
}

function DeepseekChip() {
  const result = useUsageStore((s) => s.deepseek);
  const rates = useUsageStore((s) => s.currency);
  const days = useUsageStore((s) => s.snapshot?.days);
  const setView = useUsageStore((s) => s.setView);
  if (!result?.ok) return null;

  const { primary } = result;
  const usd = nativeToUSD(primary.total, primary.currency, rates);
  const runway = deriveRunway(result, rates, days ?? []);
  const level =
    !result.isAvailable || (runway && runway.days < 3)
      ? 'is-critical'
      : runway && runway.days < 10
        ? 'is-low'
        : '';

  return (
    <button
      type="button"
      className={`tb-ds ${level}`}
      onClick={() => setView('accounts')}
      title={`DeepSeek balance${runway ? ` · ~${runwayLabel(runway.days)} left (${runway.source})` : ''}${result.stale ? ' · last refresh failed' : ''}`}
    >
      <DeepseekLogo className="tb-ds-logo" />
      <span className="tb-ds-name">DeepSeek</span>
      <b>{usd == null ? fmtNative(primary.total, primary.currency) : fmtUSD(usd)}</b>
      {runway && <span>{runwayLabel(runway.days)}</span>}
    </button>
  );
}

interface TitleBarProps {
  collapsed: boolean;
  onToggleSidebar: () => void;
  onToggleAdvisor?: () => void;
}

export function TitleBar({ collapsed, onToggleSidebar, onToggleAdvisor }: TitleBarProps) {
  const lastEventTs = useUsageStore((s) => s.lastEventTs);
  const now = useNow(5000);
  const live = !!lastEventTs && now - lastEventTs < LIVE_WINDOW_MS;

  const privacy = useUsageStore((s) => !!s.settings?.privacyMode);
  const togglePrivacy = () => {
    const st = useUsageStore.getState().settings;
    updateSettings({ privacyMode: !st?.privacyMode });
  };

  const island = useUsageStore((s) => !!s.settings?.island);
  const toggleIsland = () => {
    const st = useUsageStore.getState().settings;
    updateSettings({ island: !st?.island });
  };

  const openCmdk = () => {
    window.dispatchEvent(new CustomEvent('open-cmdk'));
  };

  return (
    <header className="titlebar" onDoubleClick={() => window.ccmon?.toggleMaximize()}>
      <div className="tb-left">
        <button
          type="button"
          className="tb-collapse-btn"
          onClick={onToggleSidebar}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <Glyph size={14}>{G.sidebar}</Glyph>
        </button>
        <div className="tb-brand">
          <BrandMark size={17} />
          <span className="tb-name">ccmon</span>
          <span
            className={`tb-live ${live ? 'is-live' : ''}`}
            title={
              live
                ? 'A transcript changed in the last 90 seconds'
                : 'No transcript activity in the last 90 seconds'
            }
          >
            <span className="dot" />
            {live ? 'Live' : 'Idle'}
          </span>
        </div>
      </div>

      <div className="tb-center" onDoubleClick={(e) => e.stopPropagation()}>
        <button
          className="tb-search"
          onClick={openCmdk}
          type="button"
          title="Command palette (Ctrl+K / ⌘K)"
        >
          <Glyph size={13}>{G.search}</Glyph>
          <span className="tb-search-placeholder">Search views &amp; actions…</span>
          <kbd className="tb-kbd">⌘K</kbd>
        </button>
      </div>

      <div className="tb-right" onDoubleClick={(e) => e.stopPropagation()}>
        <DeepseekChip />
        {onToggleAdvisor && (
          <button
            type="button"
            className="tb-tool"
            onClick={onToggleAdvisor}
            title="Ask AI Advisor (⌘J)"
          >
            <Glyph size={14}>{G.spark}</Glyph>
            <span>Ask AI</span>
            <kbd className="tb-kbd">⌘J</kbd>
          </button>
        )}
        <button
          type="button"
          className={`tb-tool tb-privacy ${privacy ? 'is-private' : ''}`}
          onClick={togglePrivacy}
          aria-pressed={privacy}
          title={
            privacy
              ? 'Money figures are hidden. Click or press ⌘P to show them.'
              : 'Click or press ⌘P to hide money figures'
          }
        >
          <Glyph size={14}>{privacy ? G.eyeOff : G.eye}</Glyph>
          <span>{privacy ? 'Hidden' : 'Privacy'}</span>
        </button>
        <button
          type="button"
          className={`tb-tool tb-island ${island ? 'is-on' : ''}`}
          onClick={toggleIsland}
          aria-pressed={island}
          title={island ? 'Hide floating island' : 'Show floating island pill at top of screen'}
        >
          <Glyph size={14}>{G.island}</Glyph>
        </button>
        <button
          type="button"
          className="tb-tool tb-github"
          onClick={() => window.ccmon?.openUrl('https://github.com/iskandarputra/ccmon')}
          aria-label="GitHub repository"
          title="View on GitHub"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path
              d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38
              0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52
              -.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2
              -3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82
              .64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92
              .08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0
              1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
            />
          </svg>
        </button>
        <div className="tb-controls">
          <button
            type="button"
            className="tb-btn"
            onClick={() => window.ccmon?.minimize()}
            aria-label="Minimize"
          >
            <Glyph size={12}>{G.min}</Glyph>
          </button>
          <button
            type="button"
            className="tb-btn"
            onClick={() => window.ccmon?.toggleMaximize()}
            aria-label="Maximize"
          >
            <Glyph size={12}>{G.max}</Glyph>
          </button>
          <button
            type="button"
            className="tb-btn tb-close"
            onClick={() => window.ccmon?.close()}
            aria-label="Close"
          >
            <Glyph size={12}>{G.close}</Glyph>
          </button>
        </div>
      </div>
    </header>
  );
}
