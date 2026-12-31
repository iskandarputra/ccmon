/**
 * @file StatusBar.tsx
 * @brief Quiet bottom status strip: data source, live sync state, pricing metadata, rescan, version.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useUsageStore } from '../../store/useUsageStore';
import { useNow } from '../../hooks/useNow';
import { fmtInt, relTime, tildify, shortModel } from '../../lib/format';
import { G, Glyph } from './Icons';
import './statusbar.css';

export function StatusBar() {
  const status = useUsageStore((s) => s.status);
  const snapshot = useUsageStore((s) => s.snapshot);
  const version = useUsageStore((s) => s.version);
  const sourceDirs = useUsageStore((s) => s.sourceDirs);
  const pricingMeta = useUsageStore((s) => s.pricingMeta);
  const now = useNow(5000);

  const unknown = snapshot?.unknownModels || [];
  const isScanning = status === 'scanning';
  const pricingLabel = pricingMeta
    ? pricingMeta.source === 'litellm-live'
      ? 'Live rates'
      : pricingMeta.source === 'litellm-cache'
        ? 'Cached rates'
        : 'Bundled rates'
    : null;

  return (
    <footer className="statusbar" role="status">
      <div className="sb-left">
        {snapshot && (
          <span className="sb-sync-status">
            <span
              className={`sb-sync-dot ${isScanning ? 'is-scanning' : status === 'error' ? 'is-error' : ''}`}
            />
            {isScanning ? 'Reading transcripts…' : `Synced ${relTime(snapshot.generatedAt, now)}`}
          </span>
        )}

        <button
          type="button"
          className="sb-action-btn"
          onClick={() => window.ccmon?.rescan()}
          disabled={isScanning}
          title="Re-read every transcript from disk"
        >
          <Glyph size={11} className={`sb-action-glyph ${isScanning ? 'is-spin' : ''}`}>
            {G.rescan}
          </Glyph>
          <span>Rescan</span>
        </button>

        {sourceDirs.length > 0 && (
          <button
            type="button"
            className="sb-dir-link"
            onClick={() => window.ccmon?.openDataDir()}
            title={sourceDirs.map(tildify).join('\n')}
          >
            <Glyph size={11} className="sb-dir-glyph">
              {G.folder}
            </Glyph>
            <span>
              {sourceDirs.length === 1
                ? tildify(sourceDirs[0])
                : `${sourceDirs.length} data sources`}
            </span>
          </button>
        )}
      </div>

      <dl className="sb-ledger">
        {snapshot && (
          <div className="sb-cell">
            <dt>Entries</dt>
            <dd>{fmtInt(snapshot.entryCount)}</dd>
          </div>
        )}
        {snapshot && (
          <div
            className="sb-cell"
            title="auto uses a recorded cost when the transcript carries one, else computes from token rates"
          >
            <dt>Cost</dt>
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
            <dt>Unpriced</dt>
            <dd>
              {unknown.map(shortModel).slice(0, 2).join(', ')}
              {unknown.length > 2 ? ` +${unknown.length - 2}` : ''}
            </dd>
          </div>
        )}
      </dl>

      <div className="sb-right">
        <span className="sb-ver" title="ccmon version">
          {version ? `v${version}` : ''}
        </span>
      </div>
    </footer>
  );
}
