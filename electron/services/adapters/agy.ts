/**
 * @file agy.ts
 * @brief Source adapter for Google's Antigravity CLI (`agy`) step logs.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Where agy keeps its data:
 *
 *   ~/.gemini/antigravity-cli/
 *     history.jsonl                          one line per prompt:
 *                                            {display, timestamp, workspace, conversationId}
 *     brain/<conversation-id>/
 *       .system_generated/logs/transcript.jsonl       the step log (this adapter)
 *       .system_generated/logs/transcript_full.jsonl  same steps, unabridged — skipped,
 *                                                     or every step would count twice
 *
 * A transcript line is one agent STEP:
 *
 *   {"step_index":12,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE",
 *    "created_at":"2026-12-30T08:14:02Z","content":"…","thinking":"…",
 *    "tool_calls":[{"name":"run_command","args":{…}}]}
 *
 * WHAT IS MISSING, and why the entries carry zero tokens. No public description
 * of this format agrees on token counts: one reader of these logs reports no
 * usage, model or cost fields at all; another claims planner steps carry
 * `input_tokens` / `cache_read_tokens` / `output_tokens`. Neither has been
 * checked against a real log from this machine, and guessing would be worse
 * than leaving them out — Codex taught that one wrong assumption (does input
 * include the cache?) double-bills every cached token. So agy contributes
 * SESSIONS, TIMING, PROJECTS and TOOL CALLS, with every token field 0 and a
 * placeholder model `agy`. The pricing engine returns $0 for a token-free
 * entry without a lookup, so the placeholder never shows up as "unpriced".
 * Quota lives server-side (agy's `/usage`), so there is nothing local to read
 * for limits either.
 *
 * Once a real transcript confirms the token fields, they belong in `parseLine`
 * below and nowhere else.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { dayKeyFor, type Zone } from '../../../shared/daykey';
import type { ParsedLine } from '../../../shared/types';
import { splitPathList } from '../paths';
import type { SourceAdapter } from './types';

/** The step log ccmon reads; the `_full` twin repeats the same steps. */
const TRANSCRIPT_RE = /[\\/]\.system_generated[\\/]logs[\\/]transcript\.jsonl$/;

/** Placeholder model for token-free agy entries — see the file header. */
export const AGY_MODEL = 'agy';

interface AgyState {
  /** the `brain/<id>` directory name — agy's conversation id */
  conversationId: string;
  /** the workspace that conversation ran in, from history.jsonl, if known */
  workspace: string | null;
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
  tool_calls?: unknown;
  toolCalls?: unknown;
}

/** `<home>/brain/<id>/.system_generated/logs/transcript.jsonl` → its parts. */
function locate(file: string): { home: string; conversationId: string } | null {
  const logs = path.dirname(file); // …/logs
  const sysgen = path.dirname(logs); // …/.system_generated
  const convDir = path.dirname(sysgen); // …/brain/<id>
  const brain = path.dirname(convDir);
  if (path.basename(brain) !== 'brain') return null;
  return { home: path.dirname(brain), conversationId: path.basename(convDir) };
}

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
    };
  },

  parseLine(raw: string, file: string, lineNo: number, zone: Zone, state?: unknown): ParsedLine {
    if (!raw.includes('step_index') && !raw.includes('stepIndex')) return null;
    let step: AgyStep;
    try {
      step = JSON.parse(raw) as AgyStep;
    } catch {
      return null; // a torn line at the end of a file being written
    }
    if (!step || typeof step !== 'object') return null;

    const tools = toolNames(step.tool_calls ?? step.toolCalls);
    if (!isAgentStep(step, tools)) return null;

    const ms = toMs(step.created_at ?? step.createdAt ?? step.timestamp);
    if (!Number.isFinite(ms)) return null;
    const ts = Math.round(ms);

    const st = (state as AgyState | undefined) ?? (agyAdapter.createState!(file) as AgyState);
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
      model: AGY_MODEL,
      fast: false,
      project: st.workspace || 'agy',
      sessionId: st.conversationId,
      sidechain: false,
      in: 0,
      out: 0,
      read: 0,
      w5m: 0,
      w1h: 0,
      costUSD: null,
      ...(tools.length ? { tools } : {}),
    };
  },
};
