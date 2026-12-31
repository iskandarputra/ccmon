/**
 * @file agy.ts
 * @brief Source adapter for Google's Antigravity CLI (`agy`) step logs.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Where agy keeps its data (checked against a real install, 2026-12-31):
 *
 *   ~/.gemini/antigravity-cli/
 *     history.jsonl                one line per prompt:
 *                                  {display, timestamp, workspace, conversationId?}
 *     conversations/<id>.db        agy's own store (SQLite) — not read
 *     brain/<conversation-id>/.system_generated/logs/
 *       transcript.jsonl           the step log
 *       transcript_full.jsonl      the same steps, unabridged
 *       chunks/transcript/NNNNNNNN.jsonl   the log split into 100 KB pieces,
 *                                  cut mid-line at every boundary
 *
 * All three are read, because which of them a conversation still has varies,
 * and they COLLAPSE in dedupe: an entry's key is the conversation id plus the
 * step index, identical in every copy, and the watcher keeps the best copy.
 * A chunk's torn first and last lines fail to parse and are skipped — the
 * whole-file copies cover them.
 *
 * A line is one agent STEP. The model's own turns carry the usage:
 *
 *   {"step_index":3,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE",
 *    "created_at":"2026-12-30T09:34:50Z","model":"gemini-4-neon-high",
 *    "input_tokens":4323,"cache_read_tokens":11576,"output_tokens":127,
 *    "response_id":"…","tool_calls":[{"name":"run_command","args":{…}}]}
 *
 * `input_tokens` EXCLUDES the cache, unlike Codex. The real log settles it:
 * a turn with input 4,323 and cache 11,576 cannot have the cache inside its
 * input, and each turn's cache read equals the previous turn's input plus
 * cache. So `in = input_tokens` and `read = cache_read_tokens`, unadjusted.
 * agy reports no cache WRITES. Tool results arrive as separate `GENERIC`
 * steps with no usage and are not counted; neither is the user's own input.
 *
 * Quota lives server-side (agy's `/usage`), so there are no limits to read.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { dayKeyFor, type Zone } from '../../../shared/daykey';
import type { ParsedLine } from '../../../shared/types';
import { splitPathList } from '../paths';
import type { SourceAdapter } from './types';

/** transcript.jsonl, transcript_full.jsonl, and chunks/transcript/*.jsonl */
const TRANSCRIPT_RE =
  /[\\/]\.system_generated[\\/]logs[\\/](?:transcript(?:_full)?\.jsonl|chunks[\\/]transcript[\\/][^\\/]+\.jsonl)$/;

/** Model for a step that names none and follows no step that did. */
export const AGY_MODEL = 'agy';

interface AgyState {
  /** the `brain/<id>` directory name — agy's conversation id */
  conversationId: string;
  /** the workspace that conversation ran in, from history.jsonl, if known */
  workspace: string | null;
  /** the last model a step in this file named */
  model: string | null;
}

interface AgyStep {
  step_index?: unknown;
  stepIndex?: unknown;
  source?: unknown;
  type?: unknown;
  created_at?: unknown;
  createdAt?: unknown;
  timestamp?: unknown;
  thinking?: unknown;
  model?: unknown;
  input_tokens?: unknown;
  cache_read_tokens?: unknown;
  output_tokens?: unknown;
  tool_calls?: unknown;
  toolCalls?: unknown;
}

/** `<home>/brain/<id>/.system_generated/…` → the home and the conversation id. */
function locate(file: string): { home: string; conversationId: string } | null {
  const parts = file.split(/[\\/]/);
  const sys = parts.lastIndexOf('.system_generated');
  if (sys < 2 || parts[sys - 2] !== 'brain') return null;
  return { home: parts.slice(0, sys - 2).join(path.sep), conversationId: parts[sys - 1] };
}

/** A non-negative integer token count, or 0. */
const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;

/**
 * conversationId → workspace, read from `<home>/history.jsonl`.
 *
 * Memoised on the file's size and mtime. This is a READ of a file outside the
 * transcript, not parse state: the same history file yields the same map for
 * every caller, so sharing it between the app's and the CLI's watchers is
 * safe, which per-file state would not be.
 */
const historyMemo = new Map<string, { sig: string; map: Map<string, string> }>();

function workspaceFor(home: string, conversationId: string): string | null {
  const file = path.join(home, 'history.jsonl');
  let sig: string;
  try {
    const st = fs.statSync(file);
    sig = `${st.size}:${st.mtimeMs}`;
  } catch {
    return null; // no history yet, or agy never wrote one — not an error
  }
  let memo = historyMemo.get(file);
  if (!memo || memo.sig !== sig) {
    const map = new Map<string, string>();
    try {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.includes('conversationId')) continue;
        try {
          const rec = JSON.parse(line) as { conversationId?: unknown; workspace?: unknown };
          if (typeof rec.conversationId === 'string' && typeof rec.workspace === 'string') {
            if (rec.workspace) map.set(rec.conversationId, rec.workspace);
          }
        } catch {
          // a torn last line while agy is writing — skip it
        }
      }
    } catch {
      return null;
    }
    memo = { sig, map };
    historyMemo.set(file, memo);
  }
  return memo.map.get(conversationId) ?? null;
}

/** ISO string, or epoch seconds / milliseconds, as epoch ms; NaN otherwise. */
function toMs(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && v) {
    if (/^\d+(\.\d+)?$/.test(v)) return toMs(Number(v));
    return Date.parse(v);
  }
  return NaN;
}

/**
 * True for a step the AGENT took — the unit ccmon counts as one request. A
 * user's own input (`source: USER_EXPLICIT`, `type: USER_INPUT`) and settings
 * changes are not work the model did.
 */
function isAgentStep(step: AgyStep, tools: string[]): boolean {
  const source = typeof step.source === 'string' ? step.source.toUpperCase() : '';
  const type = typeof step.type === 'string' ? step.type.toUpperCase() : '';
  if (source.startsWith('USER') || type.startsWith('USER')) return false;
  if (tools.length > 0) return true;
  if (typeof step.thinking === 'string' && step.thinking) return true;
  return type.includes('PLANNER') || type.includes('RESPONSE');
}

function toolNames(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const call of v) {
    const name = (call as { name?: unknown } | null)?.name;
    if (typeof name === 'string' && name) out.push(name);
  }
  return out;
}

export const agyAdapter: SourceAdapter = {
  id: 'agy',
  label: 'Antigravity CLI',

  detectRoots(extra: string[] = []): string[] {
    // agy has no home-override env var that ccmon knows of; ANTIGRAVITY_HOME is
    // read anyway (comma list, `~` expanded) so a moved home can be pointed at
    // without a config edit. Extras are homes too, as for Codex.
    const env = splitPathList(process.env.ANTIGRAVITY_HOME);
    const homes = [
      ...(env.length ? env : [path.join(os.homedir(), '.gemini', 'antigravity-cli')]),
      ...extra,
    ];
    const out: string[] = [];
    for (const home of homes) {
      // an extra may name the brain dir itself
      const dir = path.basename(home) === 'brain' ? home : path.join(home, 'brain');
      if (out.includes(dir)) continue;
      try {
        if (fs.statSync(dir).isDirectory()) out.push(dir);
      } catch {
        // agy not installed, or never run — the normal case
      }
    }
    return out;
  },

  owns: (file) => TRANSCRIPT_RE.test(file),

  createState(file?: string): AgyState {
    const where = file ? locate(file) : null;
    return {
      conversationId: where?.conversationId ?? (file ? path.basename(file, '.jsonl') : 'agy'),
      workspace: where ? workspaceFor(where.home, where.conversationId) : null,
      model: null,
    };
  },

  // Only the model's own turns carry usage; tool-result steps (often holding
  // whole images inline) are skipped before they are decoded.
  mayCarryData: (line) => line.includes('PLANNER_RESPONSE') || line.includes('input_tokens'),

  parseLine(raw: string, file: string, lineNo: number, zone: Zone, state?: unknown): ParsedLine {
    if (!raw.includes('step_index') && !raw.includes('stepIndex')) return null;
    let step: AgyStep;
    try {
      step = JSON.parse(raw) as AgyStep;
    } catch {
      return null; // a torn line at the end of a file being written
    }
    if (!step || typeof step !== 'object') return null;

    const st = (state as AgyState | undefined) ?? (agyAdapter.createState!(file) as AgyState);
    if (typeof step.model === 'string' && step.model) st.model = step.model;

    const tools = toolNames(step.tool_calls ?? step.toolCalls);
    if (!isAgentStep(step, tools)) return null;

    const ms = toMs(step.created_at ?? step.createdAt ?? step.timestamp);
    if (!Number.isFinite(ms)) return null;
    const ts = Math.round(ms);

    const idx = step.step_index ?? step.stepIndex;
    const stepKey = typeof idx === 'number' || typeof idx === 'string' ? String(idx) : `l${lineNo}`;

    return {
      kind: 'entry',
      // content-addressed per conversation, so a re-read or a copied log
      // collapses in dedupe instead of counting twice
      key: `agy:${st.conversationId}:${stepKey}`,
      msgId: null,
      ts,
      dateKey: dayKeyFor(ts, zone),
      model: st.model || AGY_MODEL,
      fast: false,
      project: st.workspace || 'agy',
      sessionId: st.conversationId,
      sidechain: false,
      in: count(step.input_tokens),
      out: count(step.output_tokens),
      read: count(step.cache_read_tokens),
      w5m: 0,
      w1h: 0,
      costUSD: null,
      ...(tools.length ? { tools } : {}),
    };
  },
};
