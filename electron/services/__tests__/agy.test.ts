/**
 * @file agy.test.ts
 * @brief Unit tests for the Antigravity CLI (agy) adapter and its read-only profile.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * The fixtures follow a real agy log's shape (field names and numbers from a
 * user's install, text removed). What these pin: which files are read, that
 * the three copies of one log collapse to one set of entries, that only the
 * model's own turns count, that `input_tokens` is taken as EXCLUDING the
 * cache, and where the project and model come from.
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
  fs.mkdirSync(path.join(logs, 'chunks', 'transcript'), { recursive: true });
  const file = path.join(logs, 'transcript.jsonl');
  const text = lines.join('\n') + '\n';
  fs.writeFileSync(file, text);
  // the unabridged twin repeats every step
  fs.writeFileSync(path.join(logs, 'transcript_full.jsonl'), text);
  // and the chunks cut the same log at a byte boundary, mid-line
  const cut = Math.floor(text.length / 2);
  fs.writeFileSync(path.join(logs, 'chunks', 'transcript', '00000000.jsonl'), text.slice(0, cut));
  fs.writeFileSync(path.join(logs, 'chunks', 'transcript', '00000001.jsonl'), text.slice(cut));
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
    status: 'DONE',
    created_at: '2026-12-30T08:00:05Z',
    model: 'gemini-4-neon-high',
    input_tokens: 11575,
    cache_read_tokens: 0,
    output_tokens: 173,
    response_id: 'r1',
    thinking: 'look at the error first',
    tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm run build' } }],
  }),
  // a tool result: no usage, not a turn
  step({
    step_index: 2,
    source: 'MODEL',
    type: 'GENERIC',
    status: 'DONE',
    exit_code: 0,
    created_at: '2026-12-30T08:00:09Z',
    content: 'build failed',
  }),
  step({
    step_index: 3,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    created_at: '2026-12-30T08:01:10Z',
    model: 'gemini-4-neon-high',
    input_tokens: 4323,
    cache_read_tokens: 11576,
    output_tokens: 127,
    response_id: 'r2',
    content: 'Fixed.',
  }),
  '{"step_index": 4, "source": "MODEL", "type": "PLANNER_RESPONSE", "created_at": "2026-12', // torn
];

describe('agy adapter', () => {
  it('reads the transcript, its _full twin and its chunks, and nothing else', () => {
    const base = path.join(home, 'brain', CONV, '.system_generated', 'logs');
    expect(agyAdapter.owns(path.join(base, 'transcript.jsonl'))).toBe(true);
    expect(agyAdapter.owns(path.join(base, 'transcript_full.jsonl'))).toBe(true);
    expect(agyAdapter.owns(path.join(base, 'chunks', 'transcript', '00000003.jsonl'))).toBe(true);
    expect(agyAdapter.owns(path.join(base, 'other.jsonl'))).toBe(false);
    expect(agyAdapter.owns(path.join(home, 'history.jsonl'))).toBe(false);
    expect(agyAdapter.owns(path.join(home, 'brain', CONV, 'transcript.jsonl'))).toBe(false);
  });

  it('detects the brain dir under a home, and only when it exists', () => {
    expect(agyAdapter.detectRoots([home])).toEqual([]);
    fs.mkdirSync(path.join(home, 'brain'), { recursive: true });
    expect(agyAdapter.detectRoots([home])).toContain(path.join(home, 'brain'));
  });

  it('counts each model turn once across all copies, with its tokens', async () => {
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

    // user input, the tool result and the torn line are skipped, and the
    // _full twin and the chunks collapse onto the same two turns
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.agent === 'agy')).toBe(true);
    expect(entries.every((e) => e.sessionId === CONV)).toBe(true);
    expect(entries.every((e) => e.project === '/home/me/ccmon')).toBe(true);
    expect(entries.every((e) => e.model === 'gemini-4-neon-high')).toBe(true);
    const first = entries.find((e) => e.key === `agy:${CONV}:1`);
    expect(first?.tools).toEqual(['run_command']);
    expect(first?.ts).toBe(Date.parse('2026-12-30T08:00:05Z'));
    // input EXCLUDES the cache: taken as written, never reduced by it
    const second = entries.find((e) => e.key === `agy:${CONV}:3`);
    expect(second).toMatchObject({ in: 4323, read: 11576, out: 127, w5m: 0, w1h: 0 });
    expect(first).toMatchObject({ in: 11575, read: 0, out: 173 });
  });

  it('falls back to "agy" as the project when history has no workspace', () => {
    const file = writeConversation(SAMPLE);
    const st = agyAdapter.createState!(file);
    const e = agyAdapter.parseLine(SAMPLE[3], file, 4, null, st);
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

  it('skips tool-result lines before decoding them', () => {
    expect(agyAdapter.mayCarryData!(Buffer.from(SAMPLE[1]))).toBe(true);
    expect(agyAdapter.mayCarryData!(Buffer.from(SAMPLE[2]))).toBe(false);
  });

  it('prices a token-free entry at $0 without listing its model as unpriced', () => {
    const engine = new PricingEngine();
    expect(engine.cost('agy', { in: 0, out: 0 })).toBe(0);
    expect(engine.unknown()).not.toContain('agy');
  });
});

describe('agy pricing', () => {
  it('prices a Gemini model named with its thinking level at the base rates', () => {
    const engine = new PricingEngine();
    // gemini/gemini-4-neon: $3 in, $15 out, $0.15 cache read per MTok
    const usd = engine.cost('gemini-4-neon-high', { in: 4323, read: 11576, out: 127 });
    expect(usd).toBeCloseTo(4323 * 3e-6 + 11576 * 1.5e-7 + 127 * 1.5e-5, 10);
    expect(engine.unknown()).not.toContain('gemini-4-neon-high');
  });
});
