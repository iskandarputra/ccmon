# ccmon — data contracts

This file is the single source of truth for ccmon's data contracts. Read
the relevant section before changing anything that crosses a module
boundary. TypeScript everywhere (strict): the contracts below exist as
types in `shared/types.ts` / `shared/ipc.ts`, and spec and types must stay
in sync. ESM syntax throughout; esbuild emits CJS for the Electron main
process (`dist-electron/`), Vite bundles the renderer.

Source files cite these sections by number (e.g. `docs/v2-spec.md §4`), so
the section numbering is stable. Don't renumber.

## 1. Entry contract (parser output)

Entries reach the watcher through a {@link SourceAdapter}
(`electron/services/adapters/`): the adapter owns root discovery, which files
carry usage (`owns`), and line parsing; the watcher owns tailing, dedupe and
markers, and stamps `agent` with the adapter's id. Three ship: `claude`, `codex`, and
`agy` (Antigravity CLI — `PLANNER_RESPONSE` steps, input excluding the cache;
see `adapters/agy.ts`).

`parseLine(raw, file, lineNo, zone)` in `electron/services/parser.ts` — the
Claude Code implementation — returns one of four things:

```mermaid
flowchart TD
  L["transcript line"] --> J{"valid JSON?"}
  J -- no --> N["null"]
  J -- yes --> E{"isApiErrorMessage?"}
  E -- yes --> RX{"matches<br/>'usage limit reached|ts'?"}
  RX -- yes --> RES["reset marker<br/>{ kind: 'reset', ts, resetTs }"]
  RX -- no --> N
  E -- no --> CS{"isCompactSummary?"}
  CS -- yes --> CMP["compact marker<br/>{ kind: 'compact', ts, sessionId }"]
  CS -- no --> AS{"assistant line with usage,<br/>real model, valid timestamp?"}
  AS -- no --> N
  AS -- yes --> ENT["usage entry<br/>{ kind: 'entry', ...e }"]
```

Skip rules (the `null` paths): non-assistant lines, no `message.usage`,
model missing or `'<synthetic>'`, unparseable timestamp. The reset marker's
`resetTs` is the captured unix seconds × 1000; API-error lines that don't
match the usage-limit pattern return null. Compact markers are collected by
the watcher (source-stamped on `watcher.compactions`, cleared on rescan)
and passed scope-filtered into `buildSnapshot` by main.

Entry `e`:

```js
{
  key,        // `${message.id}:${requestId}` | `m:${id}` | `f:${file}#${line}`
  msgId,      // message.id or null (for sidechain-aware dedupe)
  ts,         // epoch ms (Date.parse of line.timestamp)
  dateKey,    // 'YYYY-MM-DD' in settings.timezone ('' = system zone).
              //   Derived by shared/daykey.ts#dayKeyFor — the ONE
              //   timestamp→calendar point. Re-stamped in place (no rescan)
              //   when the setting changes.
  model,      // model id; '-fast' suffix appended when usage.speed === 'fast'
  fast,       // bool, usage.speed === 'fast'
  project,    // line.cwd, else lossy-decoded dir name
  sessionId,  // line.sessionId, else path-derived
  sidechain,  // bool
  in, out,    // input_tokens, output_tokens
  read,       // cache_read_input_tokens
  w5m, w1h,   // cache_creation split: prefer usage.cache_creation
              //   {ephemeral_5m_input_tokens, ephemeral_1h_input_tokens};
              //   if the object is absent, w5m = cache_creation_input_tokens.
              //   If the object exists but w5m+w1h < cache_creation_input_tokens,
              //   bill the remainder as w5m.
  costUSD,    // number from the line, or null (NOT computed here — cost is
              //   resolved at aggregate time so cost-mode/pricing changes
              //   apply without rescanning)
  tools,      // tool_use block names from message.content, in order (may
              //   repeat — one element per invocation); omitted when none
  files,      // file paths those tool calls named, never directories
              //   (Glob/Grep/LS name a folder to search); omitted when none
  fileOps,    // one op per `files` element: 'r' read, 'e' edited in place,
              //   'w' written whole (parser.ts#fileTouch). Missing = 'r'.
  stop,       // message.stop_reason ('tool_use'|'end_turn'|'max_tokens'|…)
              //   or null
}
```

Dedupe lives in the watcher and is best-wins, ccusage parity: duplicate
`key`s (streaming chunks carry cumulative usage) and msgId-only matches
across a sidechain boundary (subagent usage mirrored into parent
transcripts) merge into the stored entry, keeping the non-sidechain copy,
else the larger token total, else the fast-flagged copy. The merge also
upgrades `tools`/`stop` from the later cumulative chunk, never downgrading
a known value to null. `files`/`fileOps` are UNIONED instead, by
(path, op), and before the best-wins decision: Claude Code writes one line
per content block under one key, so the line that holds a tool_use is
rarely the one with the largest usage. See `watcher.accept` /
`watcher.merge`; verify changes with `npm run parity`.

## 2. Pricing engine contract — `electron/services/pricing.ts`

```js
const engine = await createPricingEngine({
  cacheDir,            // userData dir for the fetched-pricing disk cache
  offline = false,     // never touch the network
  overrides = {},      // ~/.config/ccmon/config.json "pricing" (regex → row)
  archive = null,      // PricingArchive — enables rates-of-the-day costing
});
engine.rates(model)        // → resolved rate row or null (memoized)
engine.cost(model, {in, out, read, w5m, w1h})  // → USD or null if unknown
engine.costAt(model, tokens, dateKey)  // → USD at the rates of that day when
                           //   the archive covers it; overrides still win,
                           //   layer misses + pre-archive dates fall back to
                           //   cost()'s current-rates resolution
engine.contextLimit(model) // → max_input_tokens or 200000 fallback
engine.meta()              // → { source: 'litellm-live'|'litellm-cache'|'bundled',
                           //     fetchedAt: ms|null, modelCount, lastError }
engine.refresh()           // → re-fetch from network (ignores offline), resolves meta
engine.unknown()           // → string[] of models that resolved null since creation
```

### Resolution order

```mermaid
flowchart LR
  MID["model id"] --> O{"user override<br/>regex match?"}
  O -- yes --> ROW["rate row"]
  O -- no --> F{"ends in<br/>-fast?"}
  F -- yes --> FB["resolve base id,<br/>multiply by fast factor"] --> ROW
  F -- no --> L1{"bundled LiteLLM<br/>snapshot"}
  L1 -- hit --> ROW
  L1 -- miss --> L2{"runtime LiteLLM<br/>(24h disk cache)"}
  L2 -- hit --> ROW
  L2 -- miss --> L3{"bundled<br/>models.dev"}
  L3 -- hit --> ROW
  L3 -- miss --> NU["null — unknown model"]
```

The layered sources (later layers consulted only on miss, ccusage parity):

1. **Bundled LiteLLM snapshot** `electron/services/data/litellm-claude.json`
   (committed; per-TOKEN USD costs, fields: `input_cost_per_token`,
   `output_cost_per_token`, `cache_creation_input_token_cost`,
   `cache_read_input_token_cost`, `*_above_200k_tokens` ×4,
   `max_input_tokens`, `provider_specific_entry.fast`).
2. **Runtime LiteLLM refresh** (skipped when offline):
   `https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json`
   via global `fetch` with a 10 s AbortController timeout; keep only keys
   starting `claude-` / `anthropic.` / `anthropic/`; persist compacted JSON
   plus `fetchedAt` to `<cacheDir>/pricing-cache.json`. On startup use the
   cache if under 24 h old, else refresh in the background (never block
   scanning). Failures keep the previous layer silently.
3. **Bundled models.dev snapshots** —
   `modelsdev-anthropic.json`, `modelsdev-deepseek.json`,
   `modelsdev-openai.json` (committed; per-MTOK costs ÷ 1e6 on load:
   `{cost: {input, output, cache_read, cache_write, tiers}, limit: {context}}`).

   **OpenAI lives here and NOWHERE ELSE, and that placement is load-bearing.**
   Every LiteLLM layer is consulted before models.dev, and LiteLLM does not
   publish the gpt-5.x long-context bands — so a LiteLLM OpenAI split would
   resolve `gpt-5.6-terra` to base rates and silently drop its 272K tier. Until
   the `openai` provider was added, ccmon carried no OpenAI prices at all and
   every Codex token billed at $0.

   `cost.tiers[]` carries above-threshold bands. Only the first band whose
   `tier.type === 'context'` is read, because the engine bills a request
   entirely at ONE rate rather than splitting it across bands. Its
   `tier.size` becomes `RateRow.tierAt` — the threshold is per-MODEL, since
   OpenAI's starts at 272K where Anthropic's is 200K, and a global constant
   double-billed a 250K gpt-5.6 turn.
4. **User overrides** (regex pattern keys, case-insensitive, per-MTok
   values: `{in, out, w5m, w1h, read, tier: {in, out, w5m, read}, tierAt,
   contextLimit, fast}`) — always win. Overrides reach EVERY field the engine
   consumes, so a private deployment or proxy can declare its own above-200k
   tier, context window and fast multiplier; a model with no `tier` block
   never switches rates. Unset `tier` fields derive from `tier.in` by the same
   rules as the LiteLLM layer (`w5m = in × 1.25`, `read = in × 0.1`), and
   `tier.out` falls back to the base `out`.

### Resolution rules

- Key lookup per layer: exact, else strip a trailing `-YYYYMMDD` (8-digit)
  date suffix and retry, else strip a trailing `[...]` bracket suffix and
  retry both forms.
- Missing cache fields default: `cache_create = input × 1.25`,
  `cache_read = input × 0.1`.
- Cost formula per entry:
  `in×input + out×output + read×cache_read + w5m×cache_create + w1h×(input×2)`.
  1h cache writes price at 2× input (ccusage
  `CACHE_CREATE_1H_INPUT_MULTIPLIER`) unless an explicit per-model override
  provides `w1h`.
- Tiered >200k rates: when the entry's `in + read + w5m + w1h > 200_000`
  and `*_above_200k_tokens` fields exist (or the override sets `tier`), the
  WHOLE entry prices at the above-200k rates (ccusage threshold = 200_000).
- Fast entries (model ends in `-fast`): resolve the base model and multiply
  the final cost by `provider_specific_entry.fast` / the override's `fast`,
  else 2.0. `-fast` is stripped BEFORE override matching, so a prefix pattern
  can't accidentally match the fast variant and skip its multiplier; set
  `fast: 1` to price a fast variant absolutely instead.
- `contextLimit(model)` prefers an override's `contextLimit`, then the data
  layers, then 200_000. A rates-only override does NOT shrink the window.
- Archive layers are dated in the SYSTEM zone, NOT `settings.timezone`: a layer
  records when rates were observed, so re-dating it whenever the display zone
  changes would rewrite the past. Consequence: for an entry whose `dateKey`
  falls on the other side of a zone boundary, `costAt` may resolve the
  neighbouring day's layer — bounded to one day, and only observable when rates
  changed on exactly that day.
- `engine.cost` returns null only when no layer knows the model.

### Historical pricing — `electron/services/pricing-archive.ts`

Every successful LiteLLM refresh records the compacted catalog as a
`{since: 'YYYY-MM-DD', models}` layer in `<userData>/pricing-archive.json`,
appended only when the table actually differs from the newest layer, so the
file grows only on real price changes. `engine.costAt` resolves against the
newest layer with `since ≤ entry.dateKey` (per-layer memoized). The archive
builds FORWARD from the first run: dates before the first layer cost at
current rates, because the past can't be fetched retroactively.

### Cost modes

`costForMode(entry, mode, engine)`:

| mode | result |
|---|---|
| `auto` | `entry.costUSD ?? engine.costAt(model, entry, entry.dateKey) ?? 0` |
| `calculate` | `engine.costAt(...) ?? 0` |
| `display` | `entry.costUSD ?? 0` |

`scripts/update-pricing-snapshots.ts` refetches both catalog URLs,
recompacts with the same field/prefix rules, and rewrites the two committed
data files. Pure Node.

## 3. Blocks contract — `electron/services/blocks.ts`

ccusage-parity 5-hour billing windows, all UTC-epoch math.

- A block opens at `floorHour(ts) = Math.floor(ts / 3_600_000) * 3_600_000`
  and spans exactly 5 h.
- A new block starts when `ts - block.start > 5h` OR `ts - lastEntryTs > 5h`
  (both strict >). In the second case, insert a **gap block**
  `{ isGap: true, start: lastEntryTs + 5h, end: nextEntryTs }`.
- Active: `now - lastEntryTs < 5h && now < block.end` (strict <). Gap
  blocks are never active.
- `totalTokens = in + out + read + write` — cache INCLUDED, and this applies
  to block totals, burn rate, and limits alike.
- Burn (active block, ≥2 entries, over `lastTs - firstTs` minutes):
  `tokensPerMin = totalTokens / mins`,
  `tokensPerMinIndicator = (in + out) / mins`
  (level: `<2000 'normal'`, `<5000 'moderate'`, else `'high'`),
  `costPerHour = cost / mins × 60`.
- Projection (active block):
  `remainingMinutes = Math.round((end - now) / 60000)`,
  `totalTokens = Math.round(current + tokensPerMin × remainingMinutes)`,
  `totalCost = round2(cost + (costPerHour / 60) × remainingMinutes)`.
- Token limit: setting `'max'` → max `totalTokens` over COMPLETED (non-gap,
  non-active) blocks; numeric → as-is. Status vs the projection:
  `'exceeds'` > 100%, `'warning'` > 80%, else `'ok'`.

`computeBlocks(entries, { now, tokenLimit, costOf })` →
`{ active, blocks, count, maxBlockTokens }` where `blocks` is the last
30 days including gaps, ascending, each row per the §4 `blocks[]` shape.

## 4. Snapshot v2 contract (aggregate output)

`buildSnapshot(entries, { now, sourceDirs, version, pricing, settings,
resetTs, compactions })` in `electron/services/aggregate.ts`. Per-entry cost
is `costForMode(entry, settings.costMode, pricing)`, resolved exactly once
per entry (a memo shared with blocks and the feed). One full pass plus
small post-passes; ~200 ms at 45k entries, debounced upstream.

```js
{
  generatedAt, version, sourceDirs, entryCount, costMode,
  unknownModels: [],            // from pricing.unknown()
  totals: { cost, in, out, read, write, tokens /* in+out */,
            allTokens /* +cache */, entries, sessions, firstTs, lastTs },
  today: <day>,                 // days[last]
  week: { cost, tokens },       // rolling last-7-days incl today
  days: [ <day> × 35 ],         // continuous, zero-filled
  weekly: [ { week /* 'YYYY-MM-DD' bucket start */, cost, in, out, read,
              write, tokens, entries, days } × ≤12 ],   // per settings.startOfWeek
  monthly: [ { month /* 'YYYY-MM' */, cost, in, out, read, write, tokens,
               entries, days } × ≤12 ],
  hourly,                       // 7×24 (in+out), Monday-first
  hourlyCost,                   // 7×24 est cost, same orientation
  models: [ { model, cost, in, out, read, write, entries, sessions,
              firstTs, lastTs } ],                       // cost desc
  projects: [ { path, cost, todayCost, weekCost, in, out, read, write,
                tokens, entries, sessions, lastTs, sidechainCost,
                daily: [{date, cost} × 14] } × ≤40 ],    // lastTs desc
  sessions: [ { id, project, firstTs, lastTs, durationMs, cost, in, out,
                read, write, tokens, entries, models: [ids], compactions,
                context: { tokens, limit, pct } | null } × ≤150 ],
                // lastTs desc; context only for sessions active in the last
                // 48h: last entry's in+read+w5m+w1h vs
                // pricing.contextLimit(lastModel)
  block: {                      // active block or null
    start, end, entries, cost, in, out, read, write, totalTokens,
    models: [ids], firstTs, lastTs, remainingMs,
    burn: { tokensPerMin, tokensPerMinIndicator, costPerHour, level } | null,
    projection: { totalTokens, totalCost, remainingMinutes } | null,
    limit: { value, source: 'max'|'custom', currentPct, projectedPct,
             status: 'ok'|'warning'|'exceeds' } | null,
    usageLimitResetTs: ms | null,   // from resetTs when in the future
  } | null,
  blocks: [ { id, start, end, actualEnd, isActive, isGap, entries, cost,
              in, out, read, write, totalTokens, models,
              burn: {...}|null } ],   // last 30 days incl gaps, ascending
  cache: { readTokens, writeTokens, hitRate /* read/(read+in) */,
           savedUSD /* Σ read × (input_rate − read_rate) */,
           wouldHaveCostUSD /* totals.cost + savedUSD */,
           idle: { events, tokens, extraUSD } },   // §4.1
  whatIf: [ { model, totalCost, delta /* totalCost − totals.cost */,
              daily: [×35] /* per-day re-priced cost, aligned to days[] */
            } × ≤6 ],                              // §4.2
  sidechain: { cost, entries },                    // §4.3
  toolUse: { rows: [ { name, invocations, entries, cost } × ≤20 ],
             daily: [ { name, days: [×35] } × ≤8 ],
             turns, invocations },                 // §4.4
  stopReasons: { [stop_reason]: count },  // max_tokens = truncations
  compactions: number,  // total compact markers in scope; per-session
                        // counts live on sessions[].compactions
  records: { maxDay: {date, cost} | null,
             maxBlockTokens: number,
             longestSession: {id, project, durationMs} | null,
             activeDays, totalDays /* span first→last */,
             streak: {current, longest} /* consecutive active days */,
             avgDailyCost /* over active days */ },
  recentEvents: [ <feedEvent> × 15 ],
}
```

`<day>` = `{ date, cost, in, out, read, write, tokens, allTokens, entries,
sessions, models: [{model, cost, in, out, read, write, entries}] }`
(models sorted cost desc — powers stacked-by-model charts).

`<feedEvent>` = entry essentials + `ctx` (the entry's
`in + read + w5m + w1h` context footprint).

### 4.1 `cache.idle` — the cost of walking away

Within a session, an entry arriving after an idle gap longer than a cache
tier's TTL (5m tier: gap > 5 min; 1h tier: gap > 60 min since the session's
previous entry) re-writes cache the session already paid for. Such an entry
counts as one of `events`, its gap-expired `w5m`/`w1h` tokens add to
`tokens`, and `extraUSD` adds `tokens × (write_rate − read_rate)`, the
marginal cost vs returning before expiry (1h tier write rate: explicit
override else `input × 2`). Heuristic by design: prompt edits also
invalidate caches, so gap-correlated writes are attributed to idling. A
session's first entry never counts; unknown-model entries contribute
tokens/events but $0.

### 4.2 `whatIf` — counterfactual re-pricing

EVERY entry re-priced onto each of the top-6 models (by cost) with its
exact token splits and tier rules. Entry-exact, not an average: candidate
rate rows resolve once, then the per-entry loop is pure arithmetic
(`costWith`). Sorted totalCost ascending; candidates the engine can't price
are skipped.

### 4.3 `sidechain` — subagent spend floor

Spend on entries that survive dedupe still flagged sidechain. Mirrored
subagent usage dedupes to the parent's NON-sidechain copy, so this counts
only sidechain-exclusive entries: a floor on true subagent spend, not the
ceiling.

### 4.4 `toolUse` — tool attribution

`rows` sorted invocations desc. Per-tool `cost` is the estimated cost of
the TURNS where the tool appears; a turn invoking several tools counts
fully toward each, so rows overlap. It answers "where do tokens go", not an
exact split. Raw tool names are kept verbatim (`mcp__server__tool`).
`daily` aligns to `days[]` and holds the top ≤8 tools by in-window count.

### 4.5 `knowledge` — where the agent worked (`electron/services/knowledge.ts`)

`snapshot.knowledge` (all projects, paths prefixed with the project folder)
and `ProjectRow.knowledge` (one project) share one shape: `files`, `areas`,
`coupling`, `totals`, `method`. Measured from `files`/`fileOps`, never
guessed from names:

- Paths are project-relative. A file outside the project root is counted in
  `totals.outsideFiles` and kept out of everything else.
- `areas` are the repo's own folders, two levels deep (`src/views`).
- A file's change frequency is `editSessions`, sessions that edited it; the
  file list ranks by it, reads only break ties.
- `coupling` is code-maat's change coupling with a session as the commit:
  `degree = shared / average(editSessions) × 100`, kept when
  `shared ≥ 2` and `degree ≥ 30`, skipping sessions that changed more than
  30 files.
- `cost` is attributed: each turn's cost split evenly over the files it
  named, so it sums to less than project spend.

## 5. Settings, accounts, limits, currency

### 5.1 Settings

```js
{ theme: 'tokyo-night', costMode: 'auto'|'calculate'|'display',
  pricingOffline: false,
  startOfWeek: 'monday',  // forced — the sunday option is retired; the type
                          // keeps the union for old settings files, which
                          // are normalized to monday on load
  tokenLimit: 'max' | <number> | null, compactNumbers: true,
  currency: 'USD',        // display currency code — see §5.4
  timezone: '',           // IANA zone for ALL day bucketing; '' = system zone
  privacyMode: false,     // blank every money figure (display only, §5)
  closeToTray: false,     // opt-in: close hides to tray instead of quitting
  island: false,          // opt-in: compact always-on-top pill at the top centre
  blockHours: null,       // block window in hours; null = 5 (real billing window)
  sources: null | [<project-dir path>] }
```

`sources` scopes analytics to a subset of detected data roots
(multi-account setups). `null` (no saved choice) means the PRIMARY account
only: the literal `~/.claude` root when present, else the first detected;
extra roots are opt-in. An array selects exactly those dirs; selecting
every dir means all. Entries carry a `source` tag (their owning root, added
by the watcher); main filters entries by scope before `buildSnapshot` and
before emitting feed events, so switching scope never rescans. Stale paths
in `sources` are ignored; an all-stale selection falls back to the default.

`privacyMode` masks money in the renderer (`format.ts`), the tray and the CLI
statusline (`status-text.ts#money`) — never in `ccmon json`/`csv`, which are
data. `blockHours` (1-24) is threaded as a parameter into `computeBlocks`; only
5 matches Anthropic's billing window.

`timezone` decides which calendar day every message counts against — entry
`dateKey`s, the day/week/month rollups, the rhythm heatmap, `accountSpend.today`
and range resolution — via the single `shared/daykey.ts#dayKeyFor(ts, zone)`.
Changing it re-buckets history WITHOUT a rescan: main re-stamps every entry's
`dateKey` in one pass, bumps `dataEpoch`, and `recomputeSig` includes the zone
so the forced recompute cannot be elided. 5-hour blocks are real-time windows
and are unaffected. The pricing archive keeps SYSTEM-zone dates (see §2).

The renderer patches via `window.ccmon.setSettings(partial)`; main echoes
`settings:changed` and recomputes the snapshot when costMode / startOfWeek /
tokenLimit / timezone / blockHours / sources change. `privacyMode` needs no
recompute (format-time only) but does refresh the tray immediately. `window.ccmon.refreshPricing()` forces a
pricing refetch; `pricing:meta` events carry `engine.meta()`.

`accountWrapperPrefs: Record<config-root, { name?, disabled? }>` holds
per-account overrides for the generated shell wrapper (`claude-*` commands,
§8): `name` overrides the wrapper command; `disabled: true` untracks the
account — it's dropped from the next generated
`~/.config/ccmon/claude-accounts.sh`, but the config root, its transcripts,
and its credentials are never touched. Absent/empty means every detected
root gets its auto-suggested name (`~/.claude` → `claude-personal`, else
`claude-<suffix>`). `AccountsView`'s per-account rename/remove controls and
`SetupWizard` both read and write this map via `effectiveWrapperAccounts()`
(`src/lib/crossAccount.ts`) so the wizard and the quick-action buttons never
disagree on what the wrapper file should contain.

For every account EXCEPT the default `~/.claude` root, `name` is never set
independently of the folder — `AccountsView`'s single "rename" control (§8)
always renames the config-root folder AND sets `name` to
`claude-<newSuffix>` in the same action, so the wrapper command and the
folder suffix can never drift apart (a real bug from the two-control design
this replaced: a user's own hand-maintained shell rc could fall out of sync
with a renamed folder with no indication anything was wrong). The default
root has no folder to rename, so it's the one place `name` is still a
free-text label. Untracking (`disabled`) and re-adding are unaffected by
this and still call `updateWrapperAccounts(accounts)` directly, which only
rewrites the managed wrapper file (`writeWrapperAccounts` in
`account-setup.ts`) — never rc files, so no shell selection is needed. This
map is keyed by absolute config-root path, so a folder rename (§8,
`renameAccountDir`) migrates the entry to the new root key itself — the map
has no path-rename awareness of its own.

### 5.2 Accounts and live limits — `electron/services/accounts.ts`

**An account is a tool HOME, not a source dir.** A Claude home contributes one
source dir (`projects`); a Codex home contributes two (`sessions`,
`archived_sessions`) and is still one account. `AccountsMap` stays keyed by
source dir — `accounts[dir]` is read across five renderer components and
re-keying it would be a wide change for no gain — so both Codex dirs map to
the SAME `AccountInfo`, and anything rendering or scoping one row per account
iterates `shared/tools.ts#accountGroups` instead. Root derivation has exactly
one definition, `accountRootFor`; two disagreeing ones (a `/projects` regex in
the renderer vs `path.dirname` in the service) meant the hide-prefs and the
wizard targeted different roots for the same Codex account.

Identity is read per tool, dispatched by `tools/identity.ts#identityFor`:

- **claude** — plan / tier / email / org from `<root>/.claude.json` (or the
  sibling `~/.claude.json` for the default root) plus
  `<root>/.credentials.json`'s `rateLimitTier` (`default_claude_max_5x` → tier
  `'5x'`, distinguishing Max 5x from Max 20x; the same value exists
  server-side at `/api/oauth/profile` `organization.rate_limit_tier`).
- **codex** — `<root>/auth.json`: `auth_mode` gives `AccountInfo.authMode`
  (`'chatgpt' | 'apikey'`), and the `tokens.id_token` JWT payload gives email,
  plan (`…/auth.chatgpt_plan_type`) and org. The payload is base64url-decoded
  with NO signature verification and no network call — ccmon has no key, never
  presents the token to anything, and is reading display metadata from a 0600
  file in the user's own home, the same trust level as `.claude.json`.
  `tier` is always null (no multiplier concept) and so is `cleanupPeriodDays`.

**Codex limits come from the transcript, not a poll.** Every `token_count`
event carries a `rate_limits` block, so `SourceAdapter.parseLimits` reads them
with no network call and no credentials; the watcher keeps the newest per root
(`limitsFor`) and main publishes them as `AppState.toolLimits`. `refreshLimits`
still skips Codex homes — there is nothing to poll — but the card now renders
real meters rather than an apology.

They are kept OUT of `LimitsResult` deliberately. That type means "a poll of an
authenticated endpoint succeeded" and carries Claude's session/week/weekOpus
windows; Codex's are duration-labelled (`window_minutes`: 300 = 5 h,
10080 = weekly, 43200 = monthly, plan-dependent) and were never fetched.
Reusing it would either mislabel a monthly window as "session" or claim a fetch
that never happened.

`parseLimits` is a separate seam hook rather than a `ParsedLine` kind because
one `token_count` line yields BOTH a usage entry and a limits reading.

**agy limits come from asking agy.** agy keeps its quota on the server and
writes none of it to disk, but `agy usage --json` reports it, fetched by agy
with its own sign-in. `services/agy-usage.ts` runs that command (15 s timeout,
`spawn` injectable for tests) and main polls it every 5 min for the DEFAULT
agy home only. The reply is model groups ("Gemini Models", "Claude and GPT
models"), each with `5h` and `weekly` buckets carrying `remaining_fraction` and
an ISO `reset_time`. It lands as a `LimitsMarker` with `groups` (USED percent
per group), `polled: true`, and `primary`/`secondary` set to the busiest
group's pair; it rides `toolLimits` under the agy source dir. A failed ask
keeps the last good windows and sets `error` (not installed / signed out / not
JSON / timed out). `windowRows` gives each group its own rows ("agy · Gemini")
and treats a polled reading as live (`asOf: null`) until it carries an error.

**Sessions running right now** come from each tool's own registry, exposed as
`AppState.liveSessions` (dir → `LiveSession[]`) and polled locally every 10 s:

- **claude** — `<root>/sessions/<pid>.json`, one per process, carrying `pid`,
  `sessionId`, `cwd`, `procStart` and a `status` (busy | idle) the CLI keeps
  updated.
- **codex** — `<home>/thread-writer-locks/<id>.lock`, one per running session,
  removed on exit. `.coordination.lock` is Codex's own and is not a session.

Liveness is `process.kill(pid, 0)` on every platform PLUS, on Linux, a
`/proc/<pid>` start-time comparison against `procStart`. The second check is
what rules out a REUSED pid; without it a long-dead session whose number came
around again reads as running. macOS and Windows cannot make that distinction
and are documented as such. Codex's count is an upper bound — a crashed
session leaves its lock behind — while Claude's is exact.

**Freshness is the real constraint.** The block rides on a real TURN — `/status`
and `/usage` write nothing — so the newest reading on disk can be days behind.
`LimitsMarker.observedAt` records when it was true, and every surface showing
these MUST show it: the account card uses a hollow, still dot and "as of",
never the pulsing "live" one that means a current poll. A Codex account is also excluded from the advisor's login picker
(`tool === 'claude'` before `hasCredentials`): it HAS credentials, but they are
an OpenAI token the Anthropic Messages API will reject.

Exposed as `accounts` (dir-keyed) in `app:getState`.

**A plan and a tier are separate facts.** `AccountInfo.plan` is the billing
relationship (team / enterprise / pro / max, or Codex's free / plus / pro);
`AccountInfo.tier` is that SEAT's rate-limit multiplier. On a Team org the
tier is per member, so `claudeIdentity` reads `oauthAccount.userRateLimitTier`
BEFORE the credentials' `rateLimitTier` — a member upgraded to Max 5x records
`organizationType: 'claude_team'`, `rateLimitTier: 'default_raven'` (an org
codename that parses to no multiplier at all) and
`userRateLimitTier: 'default_claude_max_5x'`. `src/lib/plans.ts#planLabel`
composes the pair for display ("Team - Pro Max x5").

**`AccountInfo.organization` is null for a personal plan.** Both vendors model
a solo subscriber as a one-person org — OpenAI titles it "Personal", Anthropic
uses the account holder's own name — so the field is present, truthful and
useless. `isPersonalPlan` suppresses it; only team/business/enterprise keep one.

`AccountInfo.cleanupPeriodDays` is `number | null` — NULL for Codex, which has
no retention setting. Never coerce that null to 0: it would report "deletes
everything immediately" instead of "no policy". For Claude it reads
`<root>/settings.json`'s
`cleanupPeriodDays` (Claude Code's own transcript-retention window — it
deletes session transcripts older than this, at CLI startup) via
`cleanupPeriodDays()` in `accounts.ts`, falling back to Claude Code's
default of 30 when the file is missing or the value is invalid (< 1 or
non-numeric — the CLI itself rejects those). This is why "all time" totals
(`OverviewView.tsx`'s summary card) can't cover more history than that
window: ccmon has no data beyond whatever transcripts are still on disk.
The overview Hint names the actual configured window(s) for the accounts in
scope rather than assuming the default.

**Hiding an account, and why there is no delete.** An account root holds the
OAuth credentials AND every session transcript — ccmon's entire data source —
so removing one would be an irreversible `rm -rf` with no preview that could
make it safe, and every other write in the app is narrow and reversible. So
"remove this account" is `AccountWrapperPrefs.hidden`, a per-root view
preference: the account drops out of the grid, the scope picker, the limits
poll and the snapshot, while nothing on disk is touched and the shell wrapper
is left alone.

Main therefore keeps TWO lists: `allSourceDirs` (everything
`detectProjectDirs()` found) and `sourceDirs` (`visibleAccountDirs()` in
`account-setup.ts` applied on top). `sourceDirs` is what the rest of the app
sees; `allSourceDirs` exists because the wrapper controls must still be able
to name a hidden account — hiding must never quietly rewrite the user's
shell. Three consequences worth knowing:

- The watcher subscribes to `allSourceDirs`, so unhiding restores an account
  live rather than needing a relaunch.
- With anything hidden, `sourceScope()` can no longer return `null` for
  "all" — null means "don't filter", which would let hidden entries back in
  through the side door — so it returns the explicit visible set instead.
  `accountEntries` (scope-independent per-account spend) is filtered the same
  way: hidden is out of the app, not merely out of scope.
- `visibleAccountDirs()` refuses to hide everything, falling back to showing
  all — an empty dashboard with no obvious way back is worse than a cluttered
  one. The UI also disables "hide" on the last visible account and keeps a
  restore bar at the top of the accounts view whenever anything is hidden.

Toggling it re-derives visibility, rebuilds `accounts`, re-polls limits and
pushes `accounts:data`.

Main ALWAYS polls Anthropic's OAuth usage endpoint (the same one Claude
Code's `/usage` screen calls) every 60 s for EVERY discovered account —
independent of the data scope, since the account about to cap may not be the
one whose usage is on screen (this powers the accounts dashboard and
cross-account headroom). The overview's `<PlanLimits/>` then scope-filters
`limits` to the viewed account(s) via `useScopedDirs()`, so its behavior is
unchanged. Polling uses the account's stored login read-only — see the
credential-store note below. The poller
NEVER refreshes tokens (refresh-token rotation could invalidate the user's
Claude Code login); an expired login reports an error string instead, and the
UI offers a "Log in" control. Accounts with no stored login are omitted. A
shape guard fails loudly if the endpoint answers 200 with no recognizable
windows (it is undocumented and may change).

Re-login (`auth.ts`) is the ONLY place ccmon writes credentials and runs
solely from that explicit user action. A click first tries the refresh-token
grant against `https://console.anthropic.com/v1/oauth/token` (public Claude
Code client `9d1c250a-…`); a dead refresh token falls back to a browser PKCE
flow (authorize on `claude.ai/oauth/authorize` with `code=true`, the user
pastes the returned `code#state`). Both grants persist the rotated pair back
to the SAME store they were read from, atomically (file: temp + rename, mode
0600), reusing the account's existing scopes so a re-login never downgrades
them — which is what keeps ccmon and Claude Code in lockstep. Exposed as
`login(dir)` / `submitLoginCode(dir, code)` on `CcmonApi`.

**Where the credentials live — `electron/services/keychain.ts`.** Linux and
Windows: `<root>/.credentials.json`. **macOS: the login Keychain**, service
`Claude Code-credentials` — Claude Code writes no file there, which used to
leave live limits, the tray cap row, the near-cap alert, limits history and
the advisor (it reuses the token) dark on every Mac. `keychain.ts` reads that
item through `security(1)` — no native module, so `electron/services` stays
pure Node — and `auth.ts` writes the rotated pair straight back to it. The
resolution order is FILE FIRST, Keychain second: the file is per-root and
authoritative wherever it exists.

The Keychain is consulted for the **default `~/.claude` root only**. The item
is keyed by service name and carries nothing identifying a
`CLAUDE_CONFIG_DIR`, so reusing it for a second root would report one login's
limits under another account's name — a wrong number is worse than a missing
one. `keychainReason()` supplies the explanation that `fetchLiveLimits`
appends to its error, so a Mac user reads why rather than a missing-file
message that is not even true on their machine. Reads are cached 5 s
(identity resolves on every snapshot publish; each miss is a process spawn)
and the cache is dropped on write.

`classifySecurityError` separates "you are not logged in" (exit 44, no item —
say nothing extra) from "the credentials exist but this process cannot reach
them". The second case is common and otherwise baffling: a Keychain unlock is
bound to the GUI security session, so ccmon started over SSH or from a tmux
server that predates login gets `errSecInteractionNotAllowed` and would report
"no stored login" on a Mac that is plainly logged in. `keychainReason` appends
that explanation instead.

Results per dir, `{ok, fetchedAt, session, week, weekOpus, weekSonnet}`
with windows as `{pct, resetsAt}` (from `five_hour` / `seven_day` /
`seven_day_opus` / `seven_day_sonnet`), flow via `limits:data` events and
`limits` in getState. The `<PlanLimits/>` panel renders the scoped
account(s) on the overview view only (the Blocks view used to duplicate it;
now it just reads `haveLiveLimits` off the same `limits` map to decide
whether to hide its own local block-derived estimate); the accounts
dashboard (`src/views/AccountsView.tsx`) renders ALL of them. `bindingSession`/
`bindingWeek` in `src/lib/limits.ts` take an optional `dirs` allow-list so a
caller can bind across the scoped accounts (overview) or all of them.

Failures are VERBOSE and graceful: a failed refresh keeps the last good
result (flagged `stale: true` with `lastError` + `nextRetryAt`) instead of
dropping to an error; first-ever failures carry `{ok: false, error, status,
nextRetryAt}` with a human-readable reason. Failing dirs retry on a FIXED
60 s cadence, no exponential growth; only a server `Retry-After` longer
than that extends a wait. Manual refresh fires immediately and never
escalates the schedule. Scope changes no longer trigger a limits refresh —
the poll is account-wide, so scope only re-buckets the snapshot.

### 5.3 Limits history and forecast — `electron/services/limits-history.ts`

Pure Node. Main records every successful NON-stale poll as a
`{ts, session, week, weekOpus}` utilization-pct sample per dir, persisted
to `<userData>/limits-history.json`: raw for the last 2 h, thinned to one
sample per 15 min beyond that, capped at 7 days.

Each ok `LimitsResult` then carries:

- `history` — ≤120 ascending points for sparklines.
- `forecast: {session, week}` — each window a `{etaTs, pctPerHour}` from a
  least-squares fit over the trailing samples (session: 60 min lookback,
  ≥10 min span; week: 6 h lookback, ≥30 min span; both ≥3 samples), cut at
  the most recent utilization drop > 5 pts (a window reset — utilization
  only climbs between resets). `etaTs` is when the fit reaches 100%
  (clamped to now), null when the pace is ≤0.05 pct/h. The UI shows
  "caps ~thu 15:04 at this pace" only when `etaTs` lands before the
  window's `resetsAt`, else just the pace.
- `caps` — a retrospective per window over the retained history:
  `{resets, capped}`, where a reset is a drop > 5 pts between consecutive
  samples and counts as capped when the pre-drop utilization was ≥95%.

Failed refreshes re-serve the last good history/forecast/caps unchanged,
under the same `stale` flag.

Samples are keyed by project dir, so a folder rename (§8,
`renameAccountDir`) would otherwise orphan them under the old key —
`renameDir(oldDir, newDir)` moves (merging + re-sorting by `ts` if the new
key somehow already has samples) and deletes the old entry; the
`setup:renameAccount` handler calls it right after a successful rename.

### 5.4 Display currency — `electron/services/currency.ts`

Everything internal stays USD: snapshot, pricing, settings thresholds. Main
refreshes on startup and every 1 h (plus `window.ccmon.refreshCurrency()`
for the manual button), fetching TWO legs in parallel with 10 s timeouts:

- all-world fiat from `https://open.er-api.com/v6/latest/USD` (~160 codes)
- top-10 crypto from CoinGecko `simple/price` (`CRYPTO_CURRENCIES` in
  `shared/types.ts`: BTC ETH USDT XRP BNB SOL USDC DOGE ADA TRX;
  rate = 1 ÷ usd price)

Legs merge over the previous table so a failed leg keeps serving its last
rates; `lastError` names the failed leg(s) and is null only when both
succeeded. Persisted to `<userData>/currency-cache.json`; emitted as
`CurrencyRates` via `currency:data` and `currency` in getState.

Conversion happens at FORMAT time in the renderer:
`configureCurrency(code, rate)` in `src/lib/format.ts` retargets
`fmtUSD` / `fmtUSDPrecise` / `axisUSD` / `currencySymbol`; bootstrap calls
it when `settings.currency` or the rates change and re-emits the snapshot
and feed (cloned) so every subscriber re-renders. Crypto codes bypass Intl
currency style (4-letter codes are invalid there) and format with 5
significant digits plus a symbol/code prefix. Unknown or missing rates fall
back to USD silently.

### 5.5 Live data is authoritative

When any scoped account has an ok limits result, the renderer hides the
token-based local limit gauge (`block.limit`); the local estimate renders
only as an offline / no-credentials fallback. The active-block hero and the
overview block card also use the binding live session window
(`resetsAt − 5h → resetsAt`, see `src/lib/limits.ts`) instead of the
floor-hour block bounds, which can run up to 59 min early. The snapshot
carries top-level `usageLimitResetTs` (ms | null) so the UI can show the
local "limit reached, resets at" marker even when there is no active block.

### 5.6 Cross-account resume — `electron/services/cross-account.ts`, `src/lib/crossAccount.ts`

Two read-only halves. `recentSessions(<root>/projects, limit)` (pure Node)
walks the transcripts recursively (depth-capped; subagent transcripts nest),
reads each file's first `cwd` from a 64 KB head, dedupes by session id
(newest wins) and returns `RecentSession {id, cwd, project, mtime}` newest
first. Exposed read-only via `listRecentSessions` (the `sessions:recent` IPC
guards that the dir is a known source root — never an arbitrary path).

`crossAccountAdvice(accounts, limits)` (renderer, pure) compares every
account's session and weekly windows and returns advice only when the
binding account is ≥80 % utilized AND another account with a stored login is
≥25 pts lower AND itself below 70 % — i.e. genuinely worth switching to.
`crossResumeCommand(fromDir, toDir, id?)` emits the canonical
`~/.local/bin/claude-cross-resume <fromRoot> <toRoot> <id>` — spelled with the
install path, not a bare command, because `~/.local/bin` is on PATH by default
on most Linux distros but NOT on macOS (roots via `accountRoot()`,
shell-quoted). ccmon NEVER copies or launches a session — it surfaces the
command for the user to run their own wrapper.

### 5.7 DeepSeek balance — `electron/services/deepseek.ts`, `deepseek-history.ts`, `deepseek-key.ts`

DeepSeek is API-key billing against a **prepaid balance**, not a
subscription, and the platform has **no OAuth** — so this is deliberately
not shaped like §5.2. There is no browser grant, no token to rotate, and no
credentials file shared with another app. There is also no usage, quota, or
rate-limit endpoint: `GET https://api.deepseek.com/user/balance` (Bearer, 10 s
timeout, read-only) is the *only* account endpoint DeepSeek publishes.
Everything more interesting than the raw balance is therefore MEASURED
locally, not reported.

**Key handling (`deepseek-key.ts`).** The one secret ccmon owns, so ccmon is
responsible for it. Stored at `<userData>/deepseek-key.json`, atomic write,
mode 0600, encrypted through an INJECTED `KeyCrypto` (Electron `safeStorage`,
wrapped in `main.ts` so the service itself stays pure Node per §7). With no
OS keyring the key is stored plaintext and `DeepseekAuth.encrypted: false`
is reported all the way to the UI, which says so — silently downgrading a
secret is the failure mode worth avoiding. `envKey()` detects
`DEEPSEEK_API_KEY`, or `ANTHROPIC_AUTH_TOKEN` **only** when
`ANTHROPIC_BASE_URL` points at DeepSeek (the Claude-Code-through-DeepSeek
setup, where that token *is* the DeepSeek key); a bare `ANTHROPIC_AUTH_TOKEN`
is never sent to DeepSeek. A saved key beats an env key. The key crosses the
IPC bridge once, inbound; only a masked 4-char tail comes back
(`connectDeepseek()` with no argument adopts the detected env key, so it
never has to cross at all). `deepseek:connect` VERIFIES against the balance
endpoint before persisting — an invalid key fails at the click, not five
minutes later on a poll.

**Polling.** Every 5 min (`DEEPSEEK_REFRESH_MS`) when a key is configured,
with the same keep-last-good contract as §5.2: last good balance stays on
screen flagged `stale` with `lastError` + `nextRetryAt`, fixed 5-minute
retry, server `Retry-After` honoured when longer. Startup polls only after
the first currency refresh, since a CNY balance needs a rate to become USD.

**Currency.** `balance_infos[]` amounts are in the account's own currency
(commonly CNY) and arrive as decimal STRINGS. `primary` is the USD row when
present, else the first. This is the one number in ccmon that is not already
USD (§5.4), so every DERIVED figure is converted to USD first
(`deepseekToUSD` in main, `nativeToUSD` in the renderer); a missing rate
nulls the derived figures rather than guessing, and the native amount still
renders.

**Derived, in `deepseek-history.ts`** (pure Node; conversion and
transcript cost are injected). Samples `{ts, total, currency}` persist to
`<userData>/deepseek-history.json` — raw for 24 h, thinned hourly beyond,
capped at 30 days:

- `consumption()` sums only the DROPS over a trailing 7-day window. A top-up
  re-baselines rather than netting against spend, and consecutive samples in
  different currencies are never differenced.
- `burnUSDPerDay` / `runwayDays` — measured spend per day and balance ÷ burn,
  needing ≥2 h of span; a burn under $0.01/day yields no runway rather than
  one measured in centuries. The renderer falls back to a transcript-derived
  burn (`transcriptBurnUSDPerDay`, averaged over the ACTIVE days of the last
  week) until then, and labels which source it used — measured vs estimated.
- `drift` — the reconciliation, needing ≥6 h of span: balance actually
  consumed vs `deepseekCostBetween()` in main over the same span, as
  `observedUSD` / `computedUSD` / `ratio`. **The one place ccmon can check
  its own cost math against ground truth.** A large positive ratio means real
  spend outran the computed cost: usage on the same key from another tool or
  machine, or a stale pricing snapshot. Caveat it cannot see: expiring granted
  credit also drops the balance and reads as spend.

`deepseekCostBetween()` is deliberately **unscoped** — one key bills all of
it regardless of which config root the transcript landed in, so scoping would
compare a subset of spend against the whole balance drop and manufacture
drift. It walks `entries` backwards with an early break (sorted-only), so a
few hours of entries stay cheap enough to run on the poll without its own
aggregation pass.

**Surfaces.** `DeepseekResult` / `DeepseekAuth` flow via `deepseek:data` /
`deepseek:auth` events and `deepseek` / `deepseekAuth` in getState.
`<DeepseekCard/>` (accounts view, shown only when a key is connected or
DeepSeek models appear in the snapshot) carries the balance, sparkline,
runway, granted-left and cost check; `<DeepseekConnect/>` is the
connect/adopt/disconnect control; the Insights billing panel adds balance
left, runway and the cost check beside per-provider spend; the title bar
carries an always-visible balance chip that colours on a short runway (a
prepaid balance hitting zero stops work with no warning from Claude Code
itself). Disconnecting clears the balance history too, so a new key never
inherits the old curve.

## 6. Renderer conventions

- One store: `src/store/useUsageStore.ts`. Subscribe with selectors
  (`useUsageStore((s) => s.snapshot)` etc.); patch settings via
  `updateSettings(partial)` from `src/bootstrap.ts`.
- Reuse `src/lib/format.ts` (`fmtUSD`, `fmtUSDPrecise`, `fmtTok`, `fmtInt`,
  `shortModel`, `relTime`, `countdown`, `clockTime`, `dayLabel`,
  `projectName`, `tildify`, `axisUSD`, `currencySymbol`) and
  `src/lib/palette.ts` (`ACCENTS`, `TOKEN_COLORS`, `withAlpha`). View-local
  helpers stay inside their own files.
- Layout primitives: `<Panel title right>`, grid classes `g3 g4 g5 g7 g8
  g12` (g6 via inline span) inside `<div className="grid">`, `useNow(ms)`
  for ticking time.
- Styling: CSS classes only, colors ONLY via theme tokens
  (`--bg0..2, --line, --line-soft, --text, --text-dim, --text-faint,
  --sage, --amber, --rose, --blue, --chart-1..6, --ok, --warn, --bad`),
  alpha via `color-mix(in srgb, var(--x) N%, transparent)`. Each view owns
  a co-located css file with view-prefixed classes (`.act-`, `.ins-`,
  `.spa-`, …). Do NOT edit `global.css` from a view change. The one
  exception is the "shared surfaces" layer at the end of `global.css`: it
  owns only the SURFACE of idioms that recur across views (headline
  figures, list rows, open sections, model chips, floating sheets), scoped
  under `.content` so it outranks a lazily loaded view file. Layout stays in
  the view's own file; a new view that reuses an idiom adds its class there.
- Charts: recharts with `isAnimationActive={false}`, axis ticks
  `{ fill: 'var(--text-faint)', fontSize: 10, fontFamily: 'JetBrains Mono' }`,
  tooltips as custom `.chart-tip` content. `DailyChart.tsx` is the house
  style.
- Aesthetic ("ink & signal"): a flat ink ground; sections are open and
  hairline-ruled, never filled tiles; uppercase mono labels; display
  numerals in `--display` (Space Grotesk) with `tnum`; ONE accent
  (`--accent`, = `--chart-1`) for the thing that matters now, bone
  (`--chart-2`) for everything else; square corners, no shadows, no glass,
  no gradients, no emoji in UI chrome. Tooltips and the active tab are
  inverse. The island is the only rounded surface (§6.1).
- Methodology notes: never inline long explanatory prose in a panel.
  Collapse it behind `<Hint label="why?">` (`src/components/ui/Hint.tsx`).
- Month-end projection (InsightsView, renderer-only): weekday-adjusted —
  current month spend plus the 35-day weekday-average profile for each
  remaining calendar day, with a ±1σ band (std of daily residuals vs the
  profile × √remaining days; the low end floors at spent-so-far). Spike
  days: daily cost above `median + 3.5 × 1.4826 × MAD` of the window's
  nonzero days (needs ≥5 active days and MAD > 0, else no flags).
- Plan value (InsightsView, renderer-only, no snapshot field): the current
  month's API-equivalent cost (current `monthly` row, current costMode) vs
  the scoped accounts' subscription prices via `planPriceUSD()` in
  `src/lib/plans.ts` (shared with the accounts dashboard; table in
  `shared/plans.ts`: pro $20,
  max $100, ultra $200 — Max 5x and Max 20x until their October 2026 rename,
  and a stored login may still use the old names; the single place to update;
  max with unknown tier assumes Max). Team/enterprise are excluded (seat pricing unknown →
  no-plan placeholder). Scope resolution mirrors main's `sourceScope()` via
  `scopedDirs()` in `src/lib/limits.ts`; prices sum across scoped accounts.

### 6.1 The compact windows — island and tray peek

Two small frameless windows load the SAME renderer bundle with a hash route
(`#island`, `#peek`) and mount `src/mini/Mini.tsx` in place of `<App/>`. They
share the store and the bootstrap, so they receive every push the main window
does — main's `send()` broadcasts to all three — and never fetch on their own.

- **Island** (`settings.island`, default false): a pill that starts at the
  top centre of the primary display's work area and can be dragged anywhere, always on top, on every workspace. It
  sizes itself rather than relying on click-through: collapsed it is exactly
  the pill, and hovering asks main (`mini('expand')`) to grow the window to
  the expanded card; leaving collapses it after a short delay. Click-through
  with forwarded mouse events was rejected because `setIgnoreMouseEvents`'s
  `forward` option does nothing on Linux, where the transparent margin would
  then swallow clicks on whatever sits under it.
  The pill's left end, a dotted grip with the mark, is a native drag region
  (`-webkit-app-region: drag`), the same mechanism as the main window's title
  bar, so the window manager runs the drag on every platform; the rest of the
  pill is a button that opens ccmon. Main never moves the island itself: it
  watches the window's `move` events, ignores the ones its own `setBounds`
  caused, takes the new spot as the anchor at once, and snaps and saves it
  once the island has sat still for 600 ms (on Windows, at `moved`). Two
  earlier designs moved the window from main under a captured pointer — first
  following `screen.getCursorScreenPoint()`, then the renderer's pointer
  coordinates — and both stalled a few steps into a drag on Linux, where
  pointer events stop once their window moves under them. On Linux the island
  is created focusable, because Electron makes a non-focusable window
  override-redirect there, which no window manager can move or keep on top;
  it is still only ever shown inactive. Under a Wayland session main runs
  through XWayland (`ozone-platform=x11`, when DISPLAY is set and no platform
  was chosen; `CCMON_WAYLAND=1` opts out), because Wayland ignores an app's
  own window positions and always-on-top. The spot is kept as the
  pill's horizontal centre and top in `<userData>/island-state.json` — a centre
  so the pill doesn't shift when the window widens into the card — clamped
  into its display on every placement and re-placed when a display is removed
  or rescaled. Dropping it within 28 px of a display's top centre snaps it
  there, and on the primary display that deletes the file, so the default
  follows the primary display again (`window-state.ts#placeIsland`,
  `#snapIsland`).
- **Closing the main window keeps the island.** While the island is on
  screen, a close hides the main window instead of quitting, and the island's
  "open" brings it back (the dock icon does too on macOS). If no tray can
  restore the window, the island's "hide" turns into "quit", so the app is
  never left running with nothing on screen.
- **The card's windows list** (`src/lib/limits.ts#windowRows`) holds every
  account's five-hour window across every tool, then the weekly and longer
  ones: Claude's from the polled usage endpoint, Codex's from what Codex wrote
  into its transcript, each Codex row marked "as of" its reading. A recorded
  window whose reset has passed shows as rolled over at 0% (Codex writes a
  reading every turn, so none since means nothing used). A Claude account with
  a weekly window and no session window — Ultra, once verified — is listed as
  having no five-hour limit. The card reports its natural height
  (`miniHeight`) and main sizes the window to it, 300–620 px, so the list is
  never cut off; past the top bound it scrolls.
- **Tray peek**: on macOS and Windows, hovering the tray icon shows the same
  expanded card beside the icon (Electron emits `mouse-enter` / `mouse-leave`
  on those platforms only). Linux trays emit no hover, so there the context
  menu stays the readable surface (Gotchas, CLAUDE.md).
- Neither window carries numbers of its own: everything comes from the
  snapshot, limits and live-session pushes, and money goes through the same
  formatters, so privacy mode masks them too.

## 7. Module boundaries

Keep changes scoped to one area per PR where possible:

| Area | Files | Validate with |
|---|---|---|
| pricing | `electron/services/pricing.ts`, `pricing-archive.ts`, `scripts/update-pricing-snapshots.ts` | `npm test` + `npm run smoke` |
| analytics | `electron/services/parser.ts`, `blocks.ts`, `aggregate.ts` | `npm test` + `npm run smoke`; `npm run parity` when parsing/dedupe changes |
| themes | `src/theme/themes.ts` | `npm run typecheck` (the `Theme` type enforces every token) |
| views | one `src/views/<X>View.tsx` + its co-located css | `npm run typecheck` |
| accounts | `electron/services/accounts.ts`, `keychain.ts`, `auth.ts`, `cross-account.ts`, `account-setup.ts`, `tools/`, `shared/tools.ts`, `shared/providerPresets.ts`, `src/lib/crossAccount.ts`, `src/views/AccountsView.tsx`, `src/components/accounts/` | `npm test` + `npm run smoke`; `npx tsx scripts/dump-helpers.ts <dir>` + `bash -n` when a cross-resume script changes |
| deepseek | `electron/services/deepseek.ts`, `deepseek-history.ts`, `deepseek-key.ts`, `src/lib/deepseek.ts`, `src/components/deepseek/` | `npm test` |
| cli | `cli/` (`args.ts`, `statusline.ts`, `userdata.ts`, `index.ts`) | `npm test` + `npm run build:cli` then run `dist-cli/index.cjs` |
| ambient text | `electron/services/status-text.ts` (tray + CLI statusline strings) | `npm test` |
| adapters | `electron/services/adapters/` (seam + registry) | `npm test` + `npm run parity` (the Claude path must stay at 0.000%) |
| tool registry | `shared/tools.ts` (pure) + `electron/services/tools/` (fs) | `npm test` — the drift test asserts every `ADAPTERS` id has an `ALL_TOOLS` entry, and that read-only tools stay out of `TOOLS` |
| wiring | `main.ts`, `preload.ts`, `watcher.ts`, store, bootstrap, `shared/` | all of the above |

Cross-boundary changes (snapshot fields, IPC, settings) start in this spec
and `shared/types.ts`, then fan out.

`cli/` may import from `electron/services/` and `shared/` but NOTHING from
`electron/main.ts`, `preload.ts` or `src/` — it is a peer of the Electron main
process, not a client of it. Adding a snapshot field automatically exposes it
to `ccmon json`, so treat the snapshot as the CLI's public contract too.

## 8. Multi-account setup wizard — `electron/services/account-setup.ts`

Pure Node, fully unit-tested, NEVER imports Electron. Turns the manual
multi-account flow into a guided, idempotent, preview-first action that
writes shell startup files. Design rule: **never edit an rc file in place**
(except the opt-in tidy, below). **OS-aware**: a `family` (`posix` |
`powershell`) is derived from `process.platform` and threaded through
generation, detection, and linking — one family per run.

- `resolveLoginShell(platform, probe)` trusts the system account record over
  `$SHELL` — `$SHELL` lies in wrapped/nested shells (reads `zsh` while the
  login shell is `zy`) and need not be in our environment at all. The record
  is read per-OS: `getent passwd $USER` (field 7) on Linux/BSD, and on macOS
  `dscl . -read /Users/$USER UserShell`, since there is NO `getent` there.
  That macOS branch matters more than the Linux one: an app launched from
  Finder or the Dock inherits launchd's environment, which need not carry
  `$SHELL`, so a `$SHELL`-only fallback could resolve nothing. `$SHELL` stays
  the last resort. `probe` is injectable so both OS branches are unit-tested
  on one host. On Windows `resolvePowershellProfile()` asks
  `pwsh`/`powershell` for `$PROFILE` — that answer is what gets
  `Documents\PowerShell` (7) vs `Documents\WindowsPowerShell` (5.1) and
  OneDrive folder redirection right; the hardcoded fallback can only guess,
  and honours the OneDrive `Documents` only when the plain one is absent.
- `detectShells(env)` returns `{platform, shells}`. On Linux/macOS the
  candidates are zy/zsh/bash (bash → `~/.bash_profile` on macOS, the file
  login shells read there), but a shell is shown ONLY when it's the login
  shell OR its rc already exists — an unconfigured shell the user doesn't run
  (e.g. zsh with no `~/.zshrc`) is hidden rather than offered for creation.
  Two refinements keep macOS honest: bash also counts as in play when
  `~/.bashrc` exists (common when carried over from Linux and sourced from
  `.bash_profile`) while the write target stays `~/.bash_profile`; and the
  list is NEVER empty — if nothing matches (fresh macOS account: zsh login
  shell, no `~/.zshrc`, and possibly no resolvable login shell) it falls back
  to the platform default (zsh on macOS, bash elsewhere) with a note saying
  so, and the wizard pre-picks a lone candidate. The login shell is flagged
  `detected`. On Windows it's a single PowerShell `$PROFILE` target.
  Injectable `env {home, loginShell, platform, psProfile}` for tests, so every
  OS path is unit-tested on one host.
- `renderManagedScript(accounts, home, family, tool)` builds the contents of
  ONE TOOL's ccmon-owned file — `~/.config/ccmon/<tool>-accounts.{sh,ps1}`,
  written **0600** because an account's `env` may carry a provider API token.
  POSIX: a `<tool>-<name>() { ( export <HOME_VAR>=… …; <bin> "$@" ); }`
  launcher (`$HOME`-relative) per account of that tool, plus a
  `<tool>-<to>-from-<from>` resume helper per ordered pair, calling the helper
  by its install path (`$HOME/.local/bin/…`, since macOS does not put it on
  PATH). PowerShell: a `function <tool>-<name> { … }` per account and the same
  `-from-` set. `<HOME_VAR>`, `<bin>` and the helper name all come from the
  tool's profile in `shared/tools.ts`. Regenerated wholesale on every apply.
- **One managed file per tool**, not one shared file. `SetupPlan.managed` is
  an array with an entry per tool that HAS accounts; a tool with none is
  removed on apply. Two reasons: a Claude-only user's `claude-accounts.sh`
  must not churn because a Codex account appeared, and deleting your last
  account of a tool should clean up rather than leave a file the rc keeps
  sourcing. `SetupPlan.helpers` mirrors this for the cross-resume helpers.
- **Cross-resume pairs partition by tool.** `crossPairs` groups by
  `AccountSpec.tool` and pairs only within a group — a
  `claude-work-from-codex-personal` wrapper would copy a Claude transcript
  into a Codex home. Two accounts per tool yield 2 + 2 pairs, not 12.
- **The rc block is replaced, not only appended.** It carries one guarded
  source line per tool, emitted unconditionally, so its content never depends
  on which accounts exist. `upsertManagedBlock` swaps the marker-delimited
  region and returns the text unchanged when it already matches, keeping apply
  idempotent; `SetupPlan.rcEdits[].blockReplaces` distinguishes replace from
  append so the preview can say which. Without replacement the block could
  never gain a line: every already-linked user would keep the old one-line
  version, and their Codex wrappers would be written and never sourced. This
  is the ONLY place ccmon rewrites a file it did not create, so it stays
  marker-narrow and goes through `writeAtomic`.
- **`AccountSpec.env`** — extra variables the wrapper exports beside the
  tool's home variable. This is what makes an alternate-provider account
  expressible: Claude Code pointed at DeepSeek is `ANTHROPIC_BASE_URL` +
  `ANTHROPIC_AUTH_TOKEN` + a model mapping, none of which is a config dir.
  Values are emitted as fully-literal single-quoted strings in both families
  (nothing expands), names must match `[A-Za-z_][A-Za-z0-9_]*`, EVERY tool's
  home variable is rejected (`CLAUDE_CONFIG_DIR`, `CODEX_HOME` — they come
  from the root, and two sources for one variable is a silent-mismatch bug),
  and a newline in a value is rejected
  because it would break out of its line. The POSIX subshell already scopes
  the exports; PowerShell's `$env:` writes the PROCESS environment, so the
  generated function saves every variable it touches and restores it in a
  `finally` — otherwise one `claude-work` would rebind every later bare
  `claude` in that session. A cross-resume re-exports the DESTINATION's env,
  so resuming into a DeepSeek account keeps DeepSeek instead of silently
  falling back to Anthropic's endpoint. Persisted in
  `accountWrapperPrefs[root].env` (settings.json, also 0600) so a later apply
  cannot regenerate the file without it.
- **Presets + secret references — `shared/providerPresets.ts`.** Running Claude
  Code on DeepSeek needs ~10 variables, several undocumented (the capability
  flags, without which effort/thinking are silently dropped for an unrecognised
  model). `PROVIDER_PRESETS` is that knowledge written down once; the wizard
  drops it into the editable env box, so model ids stay the user's to change.
  A preset value may be `${ccmon:<name>}`, resolved by `resolveEnvSecrets` in
  MAIN — the DeepSeek key is stored encrypted and the renderer never sees it,
  so the reference means the token is not typed twice, never crosses IPC and
  never reaches `settings.json`. `setup:apply` resolves with the real value;
  `setup:preview` resolves MASKED, because `planSetup.managedScript` is
  rendered on screen and a preview that prints an API key defeats the point of
  encrypting it — the one place the preview is deliberately not byte-exact. An
  unresolved reference is a blocking `problem`, never written verbatim.
- `applySetup(opts)` (re)writes that file, then appends a single guarded
  block (`# >>> ccmon managed >>>` … `. claude-accounts.sh` … `# <<< … <<<`)
  to each chosen rc that lacks it (creating the rc's PARENT dir first — a
  POSIX rc always sits in `$HOME`, but Windows' `Documents\PowerShell` does
  not exist until a profile does, and writing into it blind is an ENOENT; the
  rename also falls back to an in-place rewrite on Windows EPERM/EBUSY, which
  is what a file held open by an editor or AV scanner produces),
  and optionally installs the cross-resume helper: bash to
  `~/.local/bin/claude-cross-resume` (mode 0755) on POSIX, PowerShell to
  `~/.config/ccmon/claude-cross-resume.ps1` on Windows (same contract, same
  overwrite policy, 5.1-compatible; `planSetup` warns that an execution policy
  may block it, which the wizard cannot fix for the user). The helper's
  overwrite policy makes the personal↔work round-trip lossless: it copies the
  transcript when the destination is missing or the source has more lines (a
  resumed session only appends, so more lines == newer), backing any
  overwritten destination up to a timestamped `*.bak` first; `--force`/`--keep`
  override the heuristic, `--dry-run`/`--no-launch` stop short of resuming.
  Idempotent: a
  second apply links nothing new and never duplicates the block; by default
  rc files are only ever appended to, never rewritten. `planSetup(opts)` is
  the dry run — exact contents + per-rc append/no-op + helper status +
  validation `problems` — and the UI requires it before `apply` is enabled,
  so the user always sees the diff before any write.
- **Conflict handling.** `scanRcForWrappers` finds pre-existing hand-written
  definitions of any managed name (launchers + resume helpers, via the shared
  `managedNames`/`crossPairs`) OUTSIDE ccmon's block. `planSetup` reports them
  per-rc (`existing`) plus a non-blocking `warning`: identical managed copies
  would merely shadow them (last-wins). Opt-in `tidyExisting` comments out the
  single-line ones with a reversible `# ccmon superseded → ` prefix
  (multi-line defs are flagged for manual removal, never auto-edited). Tidy is
  the ONLY path that rewrites an rc, and it does so atomically (temp +
  rename); it's idempotent (already-commented lines are skipped).
- `createAccountDir(suffix)` makes `~/.claude-<suffix>/projects` (validated
  suffix) so a new account shows up; live file-watching of it still needs an
  app relaunch.
- `renameAccountDir(root, suffix)` moves `~/.claude-<old>` →
  `~/.claude-<suffix>` on disk with `fs.renameSync`. Refuses the literal
  `~/.claude` root unconditionally — Claude Code's CLI, and anything else
  that doesn't go through a ccmon wrapper, falls back to that exact path
  when `CLAUDE_CONFIG_DIR` is unset, so moving it would break tools outside
  ccmon's control (`isDefaultAccountRoot` in `src/lib/crossAccount.ts` gates
  the UI control for the same reason). Rejects a collision with an existing
  dir. The Accounts view's single "rename" control (every account except the
  default root) calls this AND sets `accountWrapperPrefs[newRoot].name` to
  `claude-<suffix>` in the same confirmed action (§5.1) — the folder and the
  wrapper command always rename together, never independently, then
  re-detects `sourceDirs`/`accounts` the same way `createAccount` does —
  live file-watching of the new path still needs an app relaunch, so the UI
  says so after a successful rename. The `setup:renameAccount` IPC handler
  (main.ts) ALSO migrates the two other places a pre-rename project-dir
  path can be pinned, so the renamed account doesn't quietly vanish or lose
  history after a restart: `LimitsHistory.renameDir()` (§5.3, moves the
  sparkline/forecast/caps samples to the new dir key) and, if the old dir
  was named in `settings.sources` (§5.1 — e.g. the account was individually
  scoped or included in "view all together"), that entry is rewritten to
  the new dir and `settings:changed` is re-broadcast. Without this, a saved
  scope naming the old path goes stale per §5.1's "stale paths are ignored"
  rule and the renamed account silently drops out of Overview/Insights
  while still showing correctly in the Accounts view (which lists every
  `sourceDirs` entry unscoped).
- `writeWrapperAccounts(accounts)` rewrites ONLY the managed script file —
  no rc edits, no helper install, no rc-selection requirement. Backs the
  Accounts view's combined rename (above), the default root's label-only
  rename (inline edit — the one case with no folder to move), and untrack
  ("remove from shell", confirmed via `ConfirmDialog`) controls, all of
  which persist to `settings.accountWrapperPrefs` (§5.1) and then call this
  so the wrapper file matches immediately, without going through the full
  wizard/rc flow. `SetupWizard` filters `disabled` roots out of the accounts
  it manages, so an untracked account isn't resurrected by a later full
  apply; re-adding it (no confirmation — non-destructive) is a plain toggle
  in the Accounts view.

IPC: `detectShells`, `previewSetup`, `applySetup`, `createAccount`,
`renameAccount`, `updateWrapperAccounts`. Within the POSIX family the wrapper body is
identical across bash/zsh/zy; only the target rc differs. PowerShell uses
its own syntax and skips the bash helper, so on Windows the dashboard's
cross-resume command needs WSL/Git Bash. The read-only features (accounts
dashboard, live limits, cross-account headroom) are platform-independent —
only this wizard is shell/OS-specific.
