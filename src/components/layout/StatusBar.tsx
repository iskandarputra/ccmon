/**
 * @file StatusBar.tsx
 * @brief The ledger strip under the title bar: what is being read (accounts,
 *        range), how it is priced, and how fresh it is.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import { updateSettings } from '../../bootstrap';
import { fmtInt, relTime, tildify, shortModel, sourceLabel, primarySource } from '../../lib/format';
import { RangePicker } from '../RangePicker';
import { G, Glyph } from './Icons';
import './statusbar.css';

interface SourceScopeProps {
  sourceDirs: string[];
  sources: string[] | null | undefined;
}

/**
 * Multi-account scope selector pills.
 */
function SourceScope({ sourceDirs, sources }: SourceScopeProps) {
  const live = Array.isArray(sources) ? sources.filter((d) => sourceDirs.includes(d)) : [];
  const active = live.length ? live : [primarySource(sourceDirs)];
  const isAll = active.length === sourceDirs.length;

  return (
    <div className="sb-scope" title="Active telemetry data scope">
      <button
        type="button"
        className={`sb-scope-pill ${isAll ? 'is-active' : ''}`}
        onClick={() => updateSettings({ sources: [...sourceDirs] })}
      >
        all accounts
      </button>
      {sourceDirs.map((dir) => (
        <button
          type="button"
          key={dir}
          className={`sb-scope-pill ${!isAll && active.includes(dir) ? 'is-active' : ''}`}
          onClick={() => updateSettings({ sources: [dir] })}
          title={tildify(dir)}
        >
          {sourceLabel(dir)}
        </button>
      ))}
    </div>
  );
}

export function StatusBar() {
  const status = useUsageStore((s) => s.status);
  const snapshot = useUsageStore((s) => s.snapshot);
  const version = useUsageStore((s) => s.version);
  const sourceDirs = useUsageStore((s) => s.sourceDirs);
  const sources = useUsageStore((s) => s.settings?.sources);
  const pricingMeta = useUsageStore((s) => s.pricingMeta);
  // the range control scopes only views whose data it actually filters —
  // Accounts (live limits + fixed spend buckets) and Settings carry none
  const showRange = useUsageStore(
    (s) => !!s.snapshot && s.view !== 'settings' && s.view !== 'accounts',
  );
  const now = useNow(5000);

  const unknown = snapshot?.unknownModels || [];
  const isScanning = status === 'scanning';
  const pricingLabel = pricingMeta
    ? pricingMeta.source === 'litellm-live'
      ? 'live rates'
      : pricingMeta.source === 'litellm-cache'
        ? 'cached rates'
        : 'bundled rates'
    : null;

  return (
    <div className="statusbar" role="status">
      <div className="sb-left">
        {sourceDirs.length > 1 ? (
          <SourceScope sourceDirs={sourceDirs} sources={sources} />
        ) : (
          <button
            type="button"
            className="sb-dir-link"
            onClick={() => window.ccmon?.openDataDir()}
            title={sourceDirs.join('\n') || 'no data directory found'}
          >
            <Glyph size={12} className="sb-dir-glyph">
              {G.folder}
            </Glyph>
            <span>{sourceDirs.length ? tildify(sourceDirs[0]) : 'no data dir'}</span>
          </button>
        )}
        {showRange && <RangePicker />}
      </div>

      <dl className="sb-ledger">
        {snapshot && (
          <div className="sb-cell">
            <dt>lines</dt>
            <dd>{fmtInt(snapshot.entryCount)}</dd>
          </div>
        )}
        {snapshot && (
          <div
            className="sb-cell"
            title="auto uses a recorded cost when the transcript carries one, else computes it from token rates"
          >
            <dt>cost</dt>
            <dd>{snapshot.costMode || 'auto'}</dd>
          </div>
        )}
        {pricingMeta && (
          <div
            className={`sb-cell ${pricingMeta.source === 'litellm-live' ? 'is-live' : ''}`}
            title={
              pricingMeta.fetchedAt
                ? `Pricing catalog fetched ${relTime(pricingMeta.fetchedAt, now)} · ${pricingMeta.modelCount} models mapped`
                : `Bundled pricing catalog · ${pricingMeta.modelCount} models mapped`
            }
          >
            <dt>{pricingLabel}</dt>
            <dd>{fmtInt(pricingMeta.modelCount)} models</dd>
          </div>
        )}
        {unknown.length > 0 && (
          <div className="sb-cell is-warn" title={`Unpriced models: ${unknown.join(', ')}`}>
            <dt>unpriced</dt>
            <dd>
              {unknown.map(shortModel).slice(0, 2).join(', ')}
              {unknown.length > 2 ? ` +${unknown.length - 2}` : ''}
            </dd>
          </div>
        )}
      </dl>

      <div className="sb-right">
        {snapshot && (
          <span className="sb-sync-status">
            <span
              className={`sb-sync-dot ${isScanning ? 'is-scanning' : status === 'error' ? 'is-error' : ''}`}
            />
            {isScanning ? 'reading transcripts' : `synced ${relTime(snapshot.generatedAt, now)}`}
          </span>
        )}
        <button
          type="button"
          className="sb-action-btn"
          onClick={() => window.ccmon?.rescan()}
          disabled={isScanning}
          title="Read every transcript again from the start"
        >
          <Glyph size={12} className={`sb-action-glyph ${isScanning ? 'is-spin' : ''}`}>
            {G.rescan}
          </Glyph>
          <span>rescan</span>
        </button>
        <span className="sb-ver" title="ccmon version">
          {version ? `v${version}` : ''}
        </span>
      </div>
    </div>
  );
}
