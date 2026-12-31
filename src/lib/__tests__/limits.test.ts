/**
 * @file limits.test.ts
 * @brief Unit tests for the island's list of rate-limit windows across tools.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { describe, expect, it } from 'vitest';
import { windowRows } from '../limits';
import type { LimitsMap, LimitsMarker } from '../../../shared/types';

const NOW = 1_800_000_000_000;
const H = 3600e3;

const claude = (session: number | null, week: number | null): LimitsMap[string] => ({
  ok: true,
  fetchedAt: NOW,
  session: session == null ? null : { pct: session, resetsAt: NOW + H },
  week: week == null ? null : { pct: week, resetsAt: NOW + 48 * H },
  weekOpus: null,
});

const codex = (observedAt: number, fiveUsed: number, fiveResets: number): LimitsMarker => ({
  kind: 'limits',
  ts: observedAt,
  observedAt,
  primary: { usedPercent: fiveUsed, windowMinutes: 300, resetsAt: fiveResets },
  secondary: { usedPercent: 40, windowMinutes: 10080, resetsAt: NOW + 72 * H },
  planType: 'plus',
  credits: null,
});

describe('windowRows', () => {
  it('lists every account five-hour window, Claude and Codex, before longer ones', () => {
    const rows = windowRows(
      { '/h/.claude/projects': claude(30, 50), '/h/.claude-work/projects': claude(70, 20) },
      { '/h/.codex/sessions': codex(NOW - H, 55, NOW + 2 * H) },
      NOW,
    );
    const fives = rows.filter((r) => r.window === '5h');
    expect(fives.map((r) => r.pct)).toEqual([70, 55, 30]);
    expect(rows.slice(0, 3).every((r) => r.window === '5h')).toBe(true);
    expect(rows.filter((r) => r.window === 'week')).toHaveLength(3);
  });

  it('marks a recorded window with when it was true', () => {
    const rows = windowRows({}, { '/h/.codex/sessions': codex(NOW - H, 55, NOW + 2 * H) }, NOW);
    expect(rows[0].asOf).toBe(NOW - H);
  });

  it('keeps one Codex account even though it has two source dirs, newest reading wins', () => {
    const rows = windowRows(
      {},
      {
        '/h/.codex/sessions': codex(NOW - H, 55, NOW + 2 * H),
        '/h/.codex/archived_sessions': codex(NOW - 30 * H, 90, NOW + 2 * H),
      },
      NOW,
    );
    expect(rows.filter((r) => r.window === '5h').map((r) => r.pct)).toEqual([55]);
  });

  it('rolls a recorded window over once its reset has passed', () => {
    // no newer reading means no turn since, so nothing used in the new window
    const rows = windowRows({}, { '/h/.codex/sessions': codex(NOW - 9 * H, 80, NOW - H) }, NOW);
    const five = rows.find((r) => r.window === '5h')!;
    expect(five.pct).toBe(0);
    expect(five.rolled).toBe(true);
    expect(five.resetsAt).toBeNull();
  });

  it('says an account has no five-hour limit rather than leaving it out', () => {
    // Ultra, once verified: a weekly window and no session window
    const rows = windowRows({ '/h/.claude/projects': claude(null, 12) }, {}, NOW);
    const five = rows.find((r) => r.window === '5h')!;
    expect(five.noLimit).toBe(true);
    expect(five.pct).toBeNull();
  });

  it('skips accounts whose poll failed', () => {
    const failed = { ok: false, error: 'no login' } as unknown as LimitsMap[string];
    expect(windowRows({ '/h/.claude/projects': failed }, {}, NOW)).toEqual([]);
  });
});
