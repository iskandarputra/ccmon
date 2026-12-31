/**
 * @file agy-usage.ts
 * @brief agy's 5-hour and weekly quota, asked of agy itself via `agy usage --json`.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * agy keeps its quota on Google's servers and writes none of it to disk, so
 * unlike Codex there is nothing in a transcript to read. But agy will report it
 * on request: `agy usage --json` prints
 *
 *   {"command":{"name":"usage","data":{"groups":[
 *     {"name":"Gemini Models","buckets":[
 *       {"id":"gemini-weekly","window":"weekly","remaining_fraction":0.82,"reset_time":"…Z"},
 *       {"id":"gemini-5h","window":"5h","remaining_fraction":0.77,"reset_time":"…Z"}]},
 *     {"name":"Claude and GPT models","buckets":[…]}]}}}
 *
 * (the shape Agent Office parses for the same purpose). agy makes the request
 * with its OWN sign-in, inside its own process: ccmon never reads, holds or
 * presents agy's credentials, and makes no request of its own. That keeps this
 * service in the same trust position as reading Codex's transcript — the tool
 * reports, ccmon displays — even though, unlike Codex, agy does go to the
 * network to answer.
 *
 * agy reports REMAINING; ccmon's windows carry USED, like every other tool.
 * Quota is split into model GROUPS, each with its own 5-hour and weekly
 * window, so the marker carries every group, and `primary` / `secondary` hold
 * the busiest group's windows for surfaces that show one pair.
 *
 * Pure Node: `child_process` only. Never throws — every failure is a result.
 */

import { spawn } from 'child_process';
import type { LimitGroup, LimitWindowReport, LimitsMarker } from '../../shared/types';

const FIVE_HOURS_MIN = 300;
const WEEK_MIN = 10080;

export type AgyUsageResult = { ok: true; marker: LimitsMarker } | { ok: false; error: string };

interface AgyBucket {
  window?: unknown;
  remaining_fraction?: unknown;
  reset_time?: unknown;
}

function windowOf(b: AgyBucket): LimitWindowReport | null {
  const minutes = b.window === '5h' ? FIVE_HOURS_MIN : b.window === 'weekly' ? WEEK_MIN : null;
  if (minutes == null) return null;
  const left = b.remaining_fraction;
  if (typeof left !== 'number' || !Number.isFinite(left)) return null;
  const used = Math.max(0, Math.min(100, (1 - left) * 100));
  const reset = typeof b.reset_time === 'string' ? Date.parse(b.reset_time) : NaN;
  return {
    usedPercent: Math.round(used * 10) / 10,
    windowMinutes: minutes,
    resetsAt: Number.isFinite(reset) ? reset : null,
  };
}

/** How full a group is: its fuller window, for picking the busiest. */
const fullness = (g: LimitGroup): number =>
  Math.max(g.primary?.usedPercent ?? -1, g.secondary?.usedPercent ?? -1);

/** `agy usage --json` output → a limits marker, or the reason it isn't one. */
export function parseAgyUsage(raw: unknown, now = Date.now()): AgyUsageResult {
  const r = raw as { command?: { data?: { groups?: unknown } }; groups?: unknown } | null;
  const list = r?.command?.data?.groups ?? r?.groups;
  if (!Array.isArray(list) || !list.length) {
    return { ok: false, error: 'agy usage returned no quota groups' };
  }
  const groups: LimitGroup[] = [];
  for (const g of list as Array<{ name?: unknown; buckets?: unknown }>) {
    if (typeof g?.name !== 'string' || !g.name || !Array.isArray(g.buckets)) continue;
    let primary: LimitWindowReport | null = null;
    let secondary: LimitWindowReport | null = null;
    for (const b of g.buckets as AgyBucket[]) {
      const w = b && typeof b === 'object' ? windowOf(b) : null;
      if (!w) continue;
      if (w.windowMinutes === FIVE_HOURS_MIN) primary = w;
      else secondary = w;
    }
    if (primary || secondary) groups.push({ name: g.name.slice(0, 40), primary, secondary });
  }
  if (!groups.length) return { ok: false, error: 'agy usage reported no 5-hour or weekly window' };
  const busiest = groups.reduce((a, b) => (fullness(b) > fullness(a) ? b : a));
  return {
    ok: true,
    marker: {
      kind: 'limits',
      ts: now,
      observedAt: now,
      primary: busiest.primary,
      secondary: busiest.secondary,
      planType: null,
      credits: null,
      groups,
      polled: true,
    },
  };
}

export interface ReadAgyUsageOptions {
  command?: string;
  args?: string[];
  /** ms before giving up on agy */
  timeoutMs?: number;
  /** test seam: stands in for child_process.spawn */
  spawnFn?: typeof spawn;
}

/**
 * Run `agy usage --json` and parse it. Resolves within `timeoutMs` whatever agy
 * does; a missing binary, a signed-out agy and malformed output each come back
 * as `{ ok: false, error }` with a message fit to show.
 */
export function readAgyUsage(opts: ReadAgyUsageOptions = {}): Promise<AgyUsageResult> {
  const { command = 'agy', args = ['usage', '--json'], timeoutMs = 15_000, spawnFn = spawn } = opts;
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    let child: ReturnType<typeof spawn> | null = null;
    const finish = (r: AgyUsageResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        child?.kill();
      } catch {
        // already exited
      }
      resolve(r);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: `agy usage did not answer within ${timeoutMs / 1000}s` }),
      timeoutMs,
    );
    try {
      child = spawnFn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch {
      finish({ ok: false, error: 'agy is not installed or not on PATH' });
      return;
    }
    child.on('error', () => finish({ ok: false, error: 'agy is not installed or not on PATH' }));
    child.stdout?.setEncoding('utf8').on('data', (d: string) => {
      if (out.length < 262_144) out += d;
    });
    child.stderr?.setEncoding('utf8').on('data', (d: string) => {
      if (err.length < 16_384) err += d;
    });
    child.on('close', (code: number | null) => {
      if (code !== 0) {
        finish({
          ok: false,
          error: /login|auth|sign/i.test(err + out)
            ? 'agy is signed out: run "agy login" to see its limits'
            : `agy usage exited with code ${code}`,
        });
        return;
      }
      try {
        finish(parseAgyUsage(JSON.parse(out)));
      } catch {
        finish({ ok: false, error: 'agy usage printed something that is not JSON' });
      }
    });
  });
}
