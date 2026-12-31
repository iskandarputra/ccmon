/**
 * @file agy-usage.test.ts
 * @brief Unit tests for reading agy's quota through `agy usage --json`.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import { describe, expect, it } from 'vitest';
import { parseAgyUsage, readAgyUsage } from '../agy-usage';

const NOW = 1_800_000_000_000;

// the shape agy prints, as Agent Office's own fixture has it
const SAMPLE = {
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            {
              id: 'gemini-weekly',
              window: 'weekly',
              remaining_fraction: 0.82,
              reset_time: '2026-12-30T13:54:01Z',
            },
            {
              id: 'gemini-5h',
              window: '5h',
              remaining_fraction: 0.77,
              reset_time: '2026-12-28T11:45:12Z',
            },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { id: 'cg-weekly', window: 'weekly', remaining_fraction: 1 },
            { id: 'cg-5h', window: '5h', remaining_fraction: 1 },
          ],
        },
      ],
    },
  },
};

describe('parseAgyUsage', () => {
  it('turns REMAINING into USED, per group, with resets in epoch ms', () => {
    const r = parseAgyUsage(SAMPLE, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.marker;
    expect(m.polled).toBe(true);
    expect(m.observedAt).toBe(NOW);
    expect(m.groups).toHaveLength(2);
    expect(m.groups![0]).toEqual({
      name: 'Gemini Models',
      primary: {
        usedPercent: 23,
        windowMinutes: 300,
        resetsAt: Date.parse('2026-12-28T11:45:12Z'),
      },
      secondary: {
        usedPercent: 18,
        windowMinutes: 10080,
        resetsAt: Date.parse('2026-12-30T13:54:01Z'),
      },
    });
    expect(m.groups![1].primary).toEqual({ usedPercent: 0, windowMinutes: 300, resetsAt: null });
    // primary/secondary carry the busiest group, for one-pair surfaces
    expect(m.primary?.usedPercent).toBe(23);
    expect(m.secondary?.usedPercent).toBe(18);
  });

  it('accepts groups at the top level too', () => {
    expect(parseAgyUsage({ groups: SAMPLE.command.data.groups }, NOW).ok).toBe(true);
  });

  it('refuses shapes it does not recognise rather than guessing', () => {
    expect(parseAgyUsage(null).ok).toBe(false);
    expect(parseAgyUsage({ groups: [] }).ok).toBe(false);
    expect(
      parseAgyUsage({
        groups: [{ name: 'X', buckets: [{ window: 'daily', remaining_fraction: 1 }] }],
      }).ok,
    ).toBe(false);
  });
});

/** A fake child process that prints `stdout`/`stderr` and exits with `code`. */
function fakeSpawn(opts: { stdout?: string; stderr?: string; code?: number; fail?: boolean }) {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const fn = ((cmd: string, args: string[]) => {
    calls.push({ cmd, args });
    const child = new EventEmitter() as EventEmitter & {
      stdout: PassThrough;
      stderr: PassThrough;
      kill: () => void;
    };
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    setImmediate(() => {
      if (opts.fail) {
        child.emit('error', Object.assign(new Error('spawn agy ENOENT'), { code: 'ENOENT' }));
        return;
      }
      if (opts.stdout) child.stdout.write(opts.stdout);
      if (opts.stderr) child.stderr.write(opts.stderr);
      child.stdout.end();
      child.stderr.end();
      setImmediate(() => child.emit('close', opts.code ?? 0));
    });
    return child;
  }) as unknown as typeof import('child_process').spawn;
  return { fn, calls };
}

describe('readAgyUsage', () => {
  it('runs `agy usage --json` and parses what it prints', async () => {
    const { fn, calls } = fakeSpawn({ stdout: JSON.stringify(SAMPLE) });
    const r = await readAgyUsage({ spawnFn: fn });
    expect(calls).toEqual([{ cmd: 'agy', args: ['usage', '--json'] }]);
    expect(r.ok && r.marker.groups?.length).toBe(2);
  });

  it('says agy is missing when it cannot be started', async () => {
    const r = await readAgyUsage({ spawnFn: fakeSpawn({ fail: true }).fn });
    expect(r).toEqual({ ok: false, error: 'agy is not installed or not on PATH' });
  });

  it('says to sign in when agy refuses for lack of a login', async () => {
    const r = await readAgyUsage({
      spawnFn: fakeSpawn({ stderr: 'Error: not authenticated, please login', code: 1 }).fn,
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/agy login/);
  });

  it('reports output that is not JSON instead of throwing', async () => {
    const r = await readAgyUsage({ spawnFn: fakeSpawn({ stdout: 'Usage: …' }).fn });
    expect(r).toEqual({ ok: false, error: 'agy usage printed something that is not JSON' });
  });

  it('gives up when agy hangs', async () => {
    const hang = (() => {
      const child = new EventEmitter() as EventEmitter & { kill: () => void };
      child.kill = () => {};
      return child;
    }) as unknown as typeof import('child_process').spawn;
    const r = await readAgyUsage({ spawnFn: hang, timeoutMs: 20 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/did not answer/);
  });
});
