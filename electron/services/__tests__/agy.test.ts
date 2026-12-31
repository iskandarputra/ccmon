/**
 * @file agy.test.ts
 * @brief Unit tests for the Antigravity CLI (agy) adapter and its read-only profile.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * agy's step logs carry no confirmed token counts, so what these pin is the
 * shape ccmon depends on: which file is read (and which twin is not), what
 * counts as one agent step, where the project comes from, and that the
 * token-free entries cost $0 without turning up as an unpriced model.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agyAdapter } from '../adapters';
import { UsageWatcher } from '../watcher';
import { accountLabel } from '../accounts';
import { identityFor } from '../tools/identity';
import { liveSessions } from '../tools/sessions';
import { createAccountDir, renameAccountDir } from '../account-setup';
import { PricingEngine } from '../pricing';
import { TOOLS, accountRootFor, toolFor, toolForRoot } from '../../../shared/tools';

let tmp: string;
let home: string;
const CONV = '3f2a9c1e-0000-4000-8000-000000000001';

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmon-agy-'));
  home = path.join(tmp, '.gemini', 'antigravity-cli');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const step = (o: Record<string, unknown>) => JSON.stringify(o);

function writeConversation(lines: string[], id = CONV): string {
  const logs = path.join(home, 'brain', id, '.system_generated', 'logs');
  fs.mkdirSync(logs, { recursive: true });
  const file = path.join(logs, 'transcript.jsonl');
  fs.writeFileSync(file, lines.join('\n') + '\n');
  // the unabridged twin repeats every step — it must never be read
  fs.writeFileSync(path.join(logs, 'transcript_full.jsonl'), lines.join('\n') + '\n');
  return file;
}

const SAMPLE = [
  step({
    step_index: 0,
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    created_at: '2026-12-30T08:00:00Z',
    content: 'fix the build',
  }),
  step({
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-12-30T08:00:05Z',
    thinking: 'look at the error first',
    tool_calls: [{ name: 'run_command', args: { cmd: 'npm run build' } }],
  }),
  step({
    step_index: 2,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-12-30T08:01:10Z',
    content: 'Fixed.',
  }),
  '{"step_index": 3, "source": "MODEL", "created_at": "2026-12', // torn last line
];

describe('agy adapter', () => {
  it('reads only the transcript, never its _full twin or other logs', () => {
    const base = path.join(home, 'brain', CONV, '.system_generated', 'logs');
    expect(agyAdapter.owns(path.join(base, 'transcript.jsonl'))).toBe(true);
    expect(agyAdapter.owns(path.join(base, 'transcript_full.jsonl'))).toBe(false);
    expect(agyAdapter.owns(path.join(home, 'history.jsonl'))).toBe(false);
    expect(agyAdapter.owns(path.join(home, 'brain', CONV, 'transcript.jsonl'))).toBe(false);
  });

  it('detects the brain dir under a home, and only when it exists', () => {
    expect(agyAdapter.detectRoots([home])).toEqual([]);
    fs.mkdirSync(path.join(home, 'brain'), { recursive: true });
    expect(agyAdapter.detectRoots([home])).toContain(path.join(home, 'brain'));
  });

  it('counts one entry per agent step, zero tokens, project from history', async () => {
    writeConversation(SAMPLE);
    fs.writeFileSync(
      path.join(home, 'history.jsonl'),
      step({
        display: 'fix the build',
        timestamp: 1767081600000,
        workspace: '/home/me/ccmon',
        conversationId: CONV,
      }) + '\n',
    );

    const entries = await new UsageWatcher({
      dirs: [{ dir: path.join(home, 'brain'), adapter: agyAdapter }],
      watch: false,
    }).start();

    // the user's input and the torn line are skipped; the _full twin adds nothing
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.agent === 'agy')).toBe(true);
    expect(entries.every((e) => e.sessionId === CONV)).toBe(true);
    expect(entries.every((e) => e.project === '/home/me/ccmon')).toBe(true);
    expect(entries.every((e) => e.in + e.out + e.read + e.w5m + e.w1h === 0)).toBe(true);
    const first = entries.find((e) => e.key === `agy:${CONV}:1`);
    expect(first?.tools).toEqual(['run_command']);
    expect(first?.ts).toBe(Date.parse('2026-12-30T08:00:05Z'));
  });

  it('falls back to "agy" as the project when history has no workspace', () => {
    const file = writeConversation(SAMPLE);
    const st = agyAdapter.createState!(file);
    const e = agyAdapter.parseLine(SAMPLE[2], file, 3, null, st);
    expect(e && e.kind === 'entry' && e.project).toBe('agy');
  });

  it('accepts epoch timestamps and never throws on junk', () => {
    const file = writeConversation([]);
    const st = agyAdapter.createState!(file);
    const sec = agyAdapter.parseLine(
      step({ step_index: 9, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: 1767081600 }),
      file,
      1,
      null,
      st,
    );
    expect(sec && sec.kind === 'entry' && sec.ts).toBe(1767081600000);
    for (const junk of ['', 'nope', '{"step_index":', 'null', '[]', '{"step_index":1}']) {
      expect(() => agyAdapter.parseLine(junk, file, 1, null, st)).not.toThrow();
    }
  });
});

describe('agy as an account', () => {
  it('maps its brain dir to the agy profile and the antigravity-cli home', () => {
    const brain = path.join(home, 'brain');
    expect(toolFor(brain).id).toBe('agy');
    expect(accountRootFor(brain)).toBe(home);
    expect(toolForRoot(home).id).toBe('agy');
    expect(accountLabel(brain)).toBe('agy');
  });

  it('gets no wrappers, no live sessions, no plan, and cannot be created or renamed', () => {
    expect(TOOLS.map((t) => t.id)).not.toContain('agy');
    expect(liveSessions(home)).toEqual([]);
    expect(identityFor(home)).toMatchObject({ tool: 'agy', plan: null, hasCredentials: false });
    expect(createAccountDir('work', 'agy', { home: tmp } as never).ok).toBe(false);
    expect(
      renameAccountDir(path.join(tmp, 'antigravity-cli-x'), 'y', { home: tmp } as never).ok,
    ).toBe(false);
  });

  it('prices a token-free entry at $0 without listing its model as unpriced', () => {
    const engine = new PricingEngine();
    expect(engine.cost('agy', { in: 0, out: 0 })).toBe(0);
    expect(engine.unknown()).not.toContain('agy');
  });
});
