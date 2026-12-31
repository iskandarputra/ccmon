/**
 * @file pricing.ts
 * @brief Layered model-pricing engine: LiteLLM snapshots, models.dev, user overrides.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Layered pricing engine (ccusage parity). Resolves Claude model ids to
 * per-TOKEN USD rates; later layers are consulted only when earlier ones
 * miss:
 *
 *   1. bundled LiteLLM snapshot   data/litellm-claude.json
 *   2. runtime LiteLLM refresh    <cacheDir>/pricing-cache.json — fetched in
 *                                 the background with a 24 h TTL, never
 *                                 blocking and never throwing
 *   3. bundled models.dev         data/modelsdev-anthropic.json (per-MTok,
 *                                 divided by 1e6 on load)
 *   4. user overrides             ~/.config/ccmon/config.json "pricing"
 *                                 (case-insensitive regex → per-MTok
 *                                 {in, out, w5m, w1h, read}) — always win
 *
 * These are API list prices; for subscription (Pro/Max) accounts the result
 * reads as "API-equivalent cost". Pure Node — no Electron imports; the disk
 * cache directory is injected by the caller. The bundled snapshots are JSON
 * imports so the esbuild bundle is self-contained.
 */

import fs from 'fs';
import path from 'path';
import type {
  CostMode,
  LitellmEntry,
  ModelsDevEntry,
  PricingMeta,
  PricingOverride,
  PricingSource,
  RateRow,
  TokenCounts,
  UsageEntry,
} from '../../shared/types';
import bundledLitellmJson from './data/litellm-claude.json';
import bundledDeepseekJson from './data/litellm-deepseek.json';
import bundledGeminiJson from './data/litellm-gemini.json';
import bundledModelsDevJson from './data/modelsdev-anthropic.json';
import bundledModelsDevDeepseekJson from './data/modelsdev-deepseek.json';
import bundledModelsDevOpenaiJson from './data/modelsdev-openai.json';
import { localDateKey } from './parser';
import type { PricingArchive } from './pricing-archive';

const LITELLM_URL =
  'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
// `gemini/` is Google's first-party API keys — what agy (Antigravity CLI) bills
// against. Not `vertex_ai/` or the resellers: same prices, many more keys.
const LITELLM_PREFIXES = [
  'claude-',
  'anthropic.',
  'anthropic/',
  'deepseek/',
  'deepseek.',
  'gemini/',
];
/** Fields kept when compacting the raw LiteLLM catalog (snapshot + cache). */
const LITELLM_FIELDS = [
  'input_cost_per_token',
  'output_cost_per_token',
  'cache_creation_input_token_cost',
  'cache_read_input_token_cost',
  'input_cost_per_token_above_200k_tokens',
  'output_cost_per_token_above_200k_tokens',
  'cache_creation_input_token_cost_above_200k_tokens',
  'cache_read_input_token_cost_above_200k_tokens',
  'max_input_tokens',
  'provider_specific_entry',
] as const;

const CACHE_FILE = 'pricing-cache.json';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;

const TIER_THRESHOLD = 200_000; // in+read+w5m+w1h above this → above-200k rates
const CACHE_1H_MULTIPLIER = 2; // ccusage CACHE_CREATE_1H_INPUT_MULTIPLIER
const DEFAULT_FAST_MULTIPLIER = 2; // when provider_specific_entry.fast is absent
const DEFAULT_CONTEXT_LIMIT = 200_000;

type LitellmCatalog = Record<string, LitellmEntry>;
type ModelsDevCatalog = Record<string, ModelsDevEntry>;

interface PricingCacheFile {
  fetchedAt: number;
  models: LitellmCatalog;
}

export interface PricingEngineOptions {
  /** userData dir for the fetched-pricing disk cache */
  cacheDir?: string | null;
  /** never touch the network */
  offline?: boolean;
  /** ~/.config/ccmon/config.json "pricing" (regex → row) */
  overrides?: Record<string, PricingOverride>;
  /** date-stamped pricing layers — enables rates-of-the-day costing */
  archive?: PricingArchive | null;
}

function readJsonSafe<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Filter a raw LiteLLM catalog down to Claude entries and the fields the
 * engine uses. Entries without any token pricing are dropped. Shared with
 * scripts/update-pricing-snapshots.ts so snapshot and runtime cache agree.
 */
export function compactLitellm(raw: Record<string, unknown> | null | undefined): LitellmCatalog {
  const out: LitellmCatalog = {};
  for (const [key, entry] of Object.entries(raw || {})) {
    if (!LITELLM_PREFIXES.some((p) => key.startsWith(p))) continue;
    if (!entry || typeof entry !== 'object') continue;
    const src = entry as Record<string, unknown>;
    const row: Record<string, unknown> = {};
    for (const f of LITELLM_FIELDS) if (src[f] !== undefined) row[f] = src[f];
    const typed = row as LitellmEntry;
    if (typed.input_cost_per_token == null && typed.output_cost_per_token == null) continue;
    out[key] = typed;
  }
  return out;
}

/** Fetch + compact the live LiteLLM catalog (10 s timeout, throws on failure). */
async function fetchLitellm(): Promise<LitellmCatalog> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(LITELLM_URL, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`litellm fetch: HTTP ${res.status}`);
    return compactLitellm((await res.json()) as Record<string, unknown>);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lookup key variants, tried in order: exact, trailing `-YYYYMMDD` date
 * suffix stripped, trailing `[...]` bracket suffix stripped (then both).
 */
/** agy's thinking-level suffix on a Gemini model id. */
const GEMINI_EFFORT_RE = /-(?:minimal|low|medium|high|max)$/;

function candidates(model: string): string[] {
  const out = [model];
  const push = (v: string) => {
    if (!out.includes(v)) out.push(v);
  };
  push(model.replace(/-\d{8}$/, ''));
  const bare = model.replace(/\[[^\]]*\]$/, '');
  push(bare);
  push(bare.replace(/-\d{8}$/, ''));
  return out;
}

function normalizeLitellm(e: LitellmEntry, source: string): RateRow | null {
  if (e.input_cost_per_token == null && e.output_cost_per_token == null) return null;
  const input = e.input_cost_per_token || 0;
  const tierInput = e.input_cost_per_token_above_200k_tokens;
  const hasTier =
    tierInput != null ||
    e.output_cost_per_token_above_200k_tokens != null ||
    e.cache_creation_input_token_cost_above_200k_tokens != null ||
    e.cache_read_input_token_cost_above_200k_tokens != null;
  const ti = tierInput ?? input;
  return {
    source,
    input,
    output: e.output_cost_per_token || 0,
    cacheCreate: e.cache_creation_input_token_cost ?? input * 1.25,
    cacheRead: e.cache_read_input_token_cost ?? input * 0.1,
    cacheCreate1h: null,
    tiered: hasTier
      ? {
          input: ti,
          output: e.output_cost_per_token_above_200k_tokens ?? e.output_cost_per_token ?? 0,
          cacheCreate: e.cache_creation_input_token_cost_above_200k_tokens ?? ti * 1.25,
          cacheRead: e.cache_read_input_token_cost_above_200k_tokens ?? ti * 0.1,
        }
      : null,
    // LiteLLM names its bands `*_above_200k_tokens`, so the threshold is in
    // the field name rather than the data — null takes the engine default.
    tierAt: null,
    contextLimit: e.max_input_tokens ?? null,
    fast: e.provider_specific_entry?.fast || null,
    fastApplied: 1,
  };
}

/**
 * Fast-multiplier DEVIATIONS from `DEFAULT_FAST_MULTIPLIER`, by exact model id.
 *
 * models.dev publishes no fast multiplier at all (LiteLLM carries it in
 * `provider_specific_entry.fast`), so every model resolved from that layer
 * takes the 2× default. The gpt-5.6 family is genuinely 2×; gpt-5.5 is 2.5×.
 * Only the deviations are listed — an entry equal to the default would be
 * noise that still has to be kept in step with upstream.
 */
const FAST_MULTIPLIER_OVERRIDES: Readonly<Record<string, number>> = {
  'gpt-5.5': 2.5,
};

/** models.dev entries carry per-MTok costs — divide by 1e6 on load. */
function normalizeModelsDev(e: ModelsDevEntry, model?: string): RateRow | null {
  const c = e?.cost;
  if (!c) return null;
  const input = (c.input || 0) / 1e6;
  // The first CONTEXT band only: the engine bills a request entirely at one
  // rate rather than splitting it across bands, so a second band would have
  // nowhere to apply. Bands keyed on anything other than context (models.dev
  // also uses the shape for time-of-day tiers) are ignored outright.
  const band = c.tiers?.find((t) => t.tier?.type === 'context' && (t.tier.size ?? 0) > 0);
  const tierIn = band ? (band.input || 0) / 1e6 : 0;
  return {
    source: 'modelsdev',
    input,
    output: (c.output || 0) / 1e6,
    cacheCreate: c.cache_write != null ? c.cache_write / 1e6 : input * 1.25,
    cacheRead: c.cache_read != null ? c.cache_read / 1e6 : input * 0.1,
    cacheCreate1h: null,
    tiered: band
      ? {
          input: tierIn,
          // same derivations the LiteLLM layer uses for unstated tier fields
          output: band.output != null ? band.output / 1e6 : (c.output || 0) / 1e6,
          cacheCreate: band.cache_write != null ? band.cache_write / 1e6 : tierIn * 1.25,
          cacheRead: band.cache_read != null ? band.cache_read / 1e6 : tierIn * 0.1,
        }
      : null,
    tierAt: band?.tier?.size ?? null,
    contextLimit: e.limit?.context || null,
    fast: (model && FAST_MULTIPLIER_OVERRIDES[model]) || null,
    fastApplied: 1,
  };
}

/**
 * User override row (per-MTok like v1) → internal per-token row.
 *
 * Overrides reach every field the engine consumes, not just the five base
 * rates: a private deployment or proxy can be tiered, can have its own context
 * window, and can bill fast turns at its own multiplier. Unset tier fields
 * derive from `tier.in` the same way the LiteLLM layer derives them, so a
 * one-line `tier: { in: N }` is enough for the common case.
 */
function overrideRow(rate: PricingOverride): RateRow {
  const input = (rate.in || 0) / 1e6;
  const output = (rate.out || 0) / 1e6;
  const tier = rate.tier;
  const ti = tier?.in != null ? tier.in / 1e6 : input;
  return {
    source: 'override',
    input,
    output,
    cacheCreate: rate.w5m != null ? rate.w5m / 1e6 : input * 1.25,
    cacheRead: rate.read != null ? rate.read / 1e6 : input * 0.1,
    cacheCreate1h: rate.w1h != null ? rate.w1h / 1e6 : null,
    tiered: tier
      ? {
          input: ti,
          output: tier.out != null ? tier.out / 1e6 : output,
          cacheCreate: tier.w5m != null ? tier.w5m / 1e6 : ti * 1.25,
          cacheRead: tier.read != null ? tier.read / 1e6 : ti * 0.1,
        }
      : null,
    // a user override can state its own threshold; unset keeps the default
    tierAt: rate.tierAt ?? null,
    contextLimit: rate.contextLimit ?? null,
    fast: rate.fast || null,
    fastApplied: 1,
  };
}

/**
 * The cost formula against one resolved row: in×input + out×output +
 * read×cacheRead + w5m×cacheCreate + w1h×(input×2 | explicit override); the
 * whole entry moves to the above-200k rates when its context exceeds the
 * tier threshold.
 */
export function costWith(row: RateRow, t: TokenCounts): number {
  const inTok = t.in || 0;
  const outTok = t.out || 0;
  const read = t.read || 0;
  const w5m = t.w5m || 0;
  const w1h = t.w1h || 0;
  // The threshold is the MODEL's when the catalog states one (OpenAI's
  // long-context tier starts at 272K, not Anthropic's 200K) — a global
  // constant would double-bill a 250K gpt-5.6 turn.
  const threshold = row.tierAt ?? TIER_THRESHOLD;
  const r = row.tiered && inTok + read + w5m + w1h > threshold ? row.tiered : row;
  const w1hRate = row.cacheCreate1h ?? r.input * CACHE_1H_MULTIPLIER;
  return (
    inTok * r.input + outTok * r.output + read * r.cacheRead + w5m * r.cacheCreate + w1h * w1hRate
  );
}

/** Scale every rate in a row for a `-fast` variant (limits unchanged). */
function applyFast(row: RateRow, mult: number): RateRow {
  return {
    ...row,
    input: row.input * mult,
    output: row.output * mult,
    cacheCreate: row.cacheCreate * mult,
    cacheRead: row.cacheRead * mult,
    cacheCreate1h: row.cacheCreate1h != null ? row.cacheCreate1h * mult : null,
    tiered: row.tiered && {
      input: row.tiered.input * mult,
      output: row.tiered.output * mult,
      cacheCreate: row.tiered.cacheCreate * mult,
      cacheRead: row.tiered.cacheRead * mult,
    },
    fastApplied: mult,
  };
}

/**
 * True when an entry carries no tokens at all. Such an entry costs exactly $0
 * whatever its model, so it is never looked up — otherwise a turn logged
 * without usage (an agy step that names no model falls back to the
 * placeholder `agy`) would list that placeholder as "unpriced" on every scan.
 */
const noTokens = (t: TokenCounts): boolean => !t.in && !t.out && !t.read && !t.w5m && !t.w1h;

export class PricingEngine {
  private readonly cacheDir: string | null;
  readonly offline: boolean;
  private readonly overrides: Array<{ re: RegExp; row: RateRow }> = [];
  private readonly bundled: LitellmCatalog;
  private readonly bundledDeepseek: LitellmCatalog;
  private readonly bundledGemini: LitellmCatalog;
  private readonly modelsdev: ModelsDevCatalog;
  private readonly modelsdevDeepseek: ModelsDevCatalog;
  private readonly modelsdevOpenai: ModelsDevCatalog;
  private runtime: LitellmCatalog | null = null;
  private readonly archive: PricingArchive | null;
  private source: PricingSource = 'bundled';
  private fetchedAtMs: number | null = null;
  private readonly resolveMemo = new Map<string, RateRow | null>();
  private readonly dataMemo = new Map<string, RateRow | null>();
  /** layer index → model → resolved row (archive layers are append-only) */
  private readonly archiveMemo = new Map<number, Map<string, RateRow | null>>();
  private readonly unknownModels = new Set<string>();
  private inflight: Promise<void> | null = null;
  private refreshErrorMsg: string | null = null;

  constructor({
    cacheDir = null,
    offline = false,
    overrides = {},
    archive = null,
  }: PricingEngineOptions = {}) {
    this.cacheDir = cacheDir;
    this.offline = !!offline;
    this.archive = archive;

    // Overrides compiled once; first match wins (insertion order, like v1).
    for (const [pattern, rate] of Object.entries(overrides || {})) {
      try {
        this.overrides.push({ re: new RegExp(pattern, 'i'), row: overrideRow(rate || {}) });
      } catch {
        // invalid user regex — skip the row rather than crash at startup
      }
    }

    this.bundled = bundledLitellmJson as LitellmCatalog;
    this.bundledDeepseek = bundledDeepseekJson;
    this.bundledGemini = bundledGeminiJson;
    this.modelsdev = bundledModelsDevJson;
    this.modelsdevDeepseek = bundledModelsDevDeepseekJson;
    this.modelsdevOpenai = bundledModelsDevOpenaiJson;

    // Runtime LiteLLM layer from the disk cache, when present and sane.
    // A stale cache is still kept as a layer — better than nothing until
    // the background refresh lands.
    if (cacheDir) {
      const c = readJsonSafe<PricingCacheFile>(path.join(cacheDir, CACHE_FILE));
      if (c && typeof c.fetchedAt === 'number' && c.models && typeof c.models === 'object') {
        this.runtime = c.models;
        this.source = 'litellm-cache';
        this.fetchedAtMs = c.fetchedAt;
      }
    }
  }

  /** Resolved per-token rate row, or null when no layer knows the model. */
  rates(model: string): RateRow | null {
    const row = this.resolve(model);
    if (row) this.unknownModels.delete(model);
    else this.unknownModels.add(model);
    return row;
  }

  /**
   * USD for one entry's token counts, or null for unknown models.
   * Formula: in×input + out×output + read×cacheRead + w5m×cacheCreate +
   * w1h×(input×2). When in+read+w5m+w1h > 200k and the model has
   * above-200k rates, the whole entry is priced at those rates.
   */
  cost(model: string, t: TokenCounts): number | null {
    if (noTokens(t)) return 0;
    const row = this.rates(model);
    if (!row) return null;
    return costWith(row, t);
  }

  /**
   * Like cost(), but at the rates of the entry's day when the pricing
   * archive has a layer covering it. Overrides still win (they're
   * timeless); models missing from the dated layer fall back to the normal
   * current-rates resolution, as do dates before the first layer.
   */
  costAt(model: string, t: TokenCounts, dateKey: string): number | null {
    if (noTokens(t)) return 0;
    const layer = this.archive?.layerFor(dateKey);
    if (!layer) return this.cost(model, t);
    const row = this.resolveInLayer(model, layer.idx, layer.models) ?? this.rates(model);
    if (!row) return null;
    return costWith(row, t);
  }

  /**
   * `contextLimit` override / max_input_tokens (LiteLLM) / limit.context
   * (models.dev) for the model, or 200000. The `-fast` suffix is ignored —
   * a fast variant has the same window as its base.
   *
   * An override wins here as it does for rates, but ONLY when it sets
   * `contextLimit`: a rates-only override must not shrink a model's window to
   * the default, so it falls through to the data layers.
   */
  contextLimit(model: string): number {
    const base = model.endsWith('-fast') ? model.slice(0, -5) : model;
    const override = this.matchOverride(base)?.contextLimit;
    if (override) return override;
    const row = this.lookupData(base);
    return row?.contextLimit || DEFAULT_CONTEXT_LIMIT;
  }

  /** Models that resolved to null since creation (self-healing on refresh). */
  unknown(): string[] {
    return [...this.unknownModels];
  }

  /**
   * { source: 'litellm-live'|'litellm-cache'|'bundled', fetchedAt: ms|null,
   *   modelCount, lastError } — source describes the freshest LiteLLM layer
   * in use; modelCount is the distinct keys across all data layers;
   * lastError is the verbose reason the most recent refresh failed (null
   * after a success).
   */
  meta(): PricingMeta {
    const keys = new Set([
      ...Object.keys(this.bundled),
      ...Object.keys(this.bundledDeepseek),
      ...Object.keys(this.bundledGemini),
      ...(this.runtime ? Object.keys(this.runtime) : []),
      ...Object.keys(this.modelsdev),
      ...Object.keys(this.modelsdevDeepseek),
      ...Object.keys(this.modelsdevOpenai),
    ]);
    return {
      source: this.source,
      fetchedAt: this.fetchedAtMs,
      modelCount: keys.size,
      lastError: this.refreshErrorMsg,
    };
  }

  /**
   * Force a LiteLLM refetch (ignores `offline`). Always resolves with
   * meta() — on failure the previous layer stays active and the verbose
   * reason lands in meta().lastError. Concurrent calls share one in-flight
   * fetch.
   */
  refresh(): Promise<PricingMeta> {
    if (!this.inflight) {
      this.inflight = fetchLitellm()
        .then((models) => {
          this.applyFetched(models);
          this.refreshErrorMsg = null;
        })
        .catch((err) => {
          const e = err as Error;
          this.refreshErrorMsg =
            e.name === 'AbortError'
              ? `timeout after ${FETCH_TIMEOUT_MS / 1000}s fetching the LiteLLM catalog`
              : `${e.name}: ${e.message || 'fetch failed'}`;
          console.warn('[ccmon] pricing refresh failed:', this.refreshErrorMsg);
        })
        .finally(() => {
          this.inflight = null;
        });
    }
    return this.inflight.then(() => this.meta());
  }

  private applyFetched(models: LitellmCatalog): void {
    this.runtime = models;
    this.source = 'litellm-live';
    this.fetchedAtMs = Date.now();
    this.resolveMemo.clear();
    this.dataMemo.clear();
    // today's layer may have been replaced by the fresh table — drop memos
    // Archive layers are dated in the SYSTEM zone, deliberately not the user's
    // display timezone: a layer records "these were the live rates when we
    // fetched them", and re-dating history every time the setting changes would
    // rewrite the past. The cost is that `costAt` can pick the neighbouring
    // day's layer for entries near a zone boundary — bounded to one day, and
    // only visible if rates also changed that day (see docs/v2-spec.md §2).
    if (this.archive?.record(localDateKey(this.fetchedAtMs), models)) this.archiveMemo.clear();
    if (!this.cacheDir) return;
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      fs.writeFileSync(
        path.join(this.cacheDir, CACHE_FILE),
        JSON.stringify({ fetchedAt: this.fetchedAtMs, models }),
      );
    } catch {
      // disk cache is best-effort; the in-memory layer is already updated
    }
  }

  /**
   * Override lookup for one model name; first match wins (insertion order).
   *
   * A `-fast` variant resolves against the BASE name and then takes the
   * multiplier, mirroring the data path — otherwise an overridden model's fast
   * turns would silently bill at the base rate. Set `fast: 1` on the override
   * to price a fast variant absolutely instead.
   */
  private matchOverride(model: string): RateRow | null {
    const isFast = model.endsWith('-fast');
    const name = isFast ? model.slice(0, -5) : model;
    for (const o of this.overrides) {
      if (!o.re.test(name)) continue;
      return isFast ? applyFast(o.row, o.row.fast || DEFAULT_FAST_MULTIPLIER) : o.row;
    }
    return null;
  }

  /** Full resolution: overrides → `-fast` base × multiplier → data layers. */
  private resolve(model: string): RateRow | null {
    const memo = this.resolveMemo.get(model);
    if (memo !== undefined) return memo;
    let row: RateRow | null = this.matchOverride(model);
    if (!row) {
      if (model.endsWith('-fast')) {
        const base = this.resolve(model.slice(0, -5));
        row = base ? applyFast(base, base.fast || DEFAULT_FAST_MULTIPLIER) : null;
      } else {
        row = this.lookupData(model);
      }
    }
    this.resolveMemo.set(model, row);
    return row;
  }

  /**
   * Resolution against one dated archive layer: overrides → `-fast` base ×
   * multiplier → the layer's catalog only. Returns null on a layer miss so
   * costAt can fall back to the normal current-rates path.
   */
  private resolveInLayer(model: string, layerIdx: number, models: LitellmCatalog): RateRow | null {
    let memo = this.archiveMemo.get(layerIdx);
    if (!memo) this.archiveMemo.set(layerIdx, (memo = new Map<string, RateRow | null>()));
    const hit = memo.get(model);
    if (hit !== undefined) return hit;
    let row: RateRow | null = this.matchOverride(model);
    if (!row) {
      if (model.endsWith('-fast')) {
        const base = this.resolveInLayer(model.slice(0, -5), layerIdx, models);
        row = base ? applyFast(base, base.fast || DEFAULT_FAST_MULTIPLIER) : null;
      } else {
        for (const key of candidates(model)) {
          if (!Object.prototype.hasOwnProperty.call(models, key)) continue;
          row = normalizeLitellm(models[key], `archive:${layerIdx}`);
          if (row) break;
        }
      }
    }
    memo.set(model, row);
    return row;
  }

  /** Data layers in order, all key candidates per layer before moving on. */
  private lookupData(model: string): RateRow | null {
    const memo = this.dataMemo.get(model);
    if (memo !== undefined) return memo;
    const layers: Array<{
      models: LitellmCatalog | ModelsDevCatalog | null;
      litellm: boolean;
      source: string;
    }> = [
      { models: this.bundled, litellm: true, source: 'litellm-bundled' },
      { models: this.bundledDeepseek, litellm: true, source: 'litellm-bundled-deepseek' },
      { models: this.bundledGemini, litellm: true, source: 'litellm-bundled-gemini' },
      { models: this.runtime, litellm: true, source: this.source },
      { models: this.modelsdev, litellm: false, source: 'modelsdev' },
      { models: this.modelsdevDeepseek, litellm: false, source: 'modelsdev-deepseek' },
      // Codex CLI models. models.dev is the only upstream that publishes their
      // long-context tiers, so this layer carries the tier band too.
      { models: this.modelsdevOpenai, litellm: false, source: 'modelsdev-openai' },
    ];
    let row: RateRow | null = null;
    for (const layer of layers) {
      if (!layer.models) continue;
      const keys = candidates(model);
      // Bridge provider prefixes for LiteLLM layers: deepseek-v4-pro →
      // deepseek/deepseek-v4-pro so runtime-fetched LiteLLM catalogs match.
      if (layer.litellm) {
        const bare = model.replace(/\[[^\]]*\]$/, '');
        if (bare.startsWith('deepseek-')) {
          keys.push('deepseek/' + bare, 'deepseek/' + bare.replace(/-\d{8}$/, ''));
        }
        // gemini-4-neon-high → gemini/gemini-4-neon. agy names a model with
        // its thinking level appended; the level changes how many output
        // tokens a turn spends, not the price of each one, and no catalog
        // lists the suffixed ids.
        if (bare.startsWith('gemini-')) {
          keys.push('gemini/' + bare, 'gemini/' + bare.replace(GEMINI_EFFORT_RE, ''));
        }
      }
      for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(layer.models, key)) continue;
        row = layer.litellm
          ? normalizeLitellm((layer.models as LitellmCatalog)[key], layer.source)
          : normalizeModelsDev((layer.models as ModelsDevCatalog)[key], key);
        if (row) break;
      }
      if (row) break;
    }
    this.dataMemo.set(model, row);
    return row;
  }
}

/**
 * Build the engine. Resolves immediately from bundled + cached data; when
 * the disk cache is missing or older than 24 h (and not offline) a
 * background refresh is kicked off — it never blocks and never throws.
 */
// Async with nothing awaited, on purpose: the signature is the contract that
// this MAY do IO, and callers already await it. Making it synchronous today
// would force every call site to change the day it needs to block on a fetch.
// eslint-disable-next-line @typescript-eslint/require-await
export async function createPricingEngine(opts: PricingEngineOptions = {}): Promise<PricingEngine> {
  const engine = new PricingEngine(opts);
  const fetchedAt = engine.meta().fetchedAt;
  const stale = fetchedAt == null || Date.now() - fetchedAt >= CACHE_TTL_MS;
  if (!engine.offline && stale) void engine.refresh(); // fire-and-forget; never rejects
  return engine;
}

/**
 * Per-entry cost under the costMode setting:
 *   'display'   → the cost recorded on the line, else 0
 *   'calculate' → always computed from token counts, else 0
 *   'auto'      → recorded cost, else computed, else 0
 * Computed costs use the rates of the entry's day when the pricing archive
 * covers it (engine.costAt) — identical to cost() until layers exist.
 */
export function costForMode(entry: UsageEntry, mode: CostMode, engine: PricingEngine): number {
  if (mode === 'display') return entry.costUSD ?? 0;
  if (mode === 'calculate') return engine.costAt(entry.model, entry, entry.dateKey) ?? 0;
  return entry.costUSD ?? engine.costAt(entry.model, entry, entry.dateKey) ?? 0;
}
