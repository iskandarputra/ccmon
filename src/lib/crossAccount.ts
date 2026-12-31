/**
 * @file crossAccount.ts
 * @brief Cross-account headroom advice — when one account is capping and another has room.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { accountGroups, accountRootFor, toolForRoot } from '../../shared/tools';
import type { AccountSpec, AccountWrapperPrefs, AccountsMap, LimitsMap } from '../../shared/types';

/**
 * ccmon polls every account's live limits, so it uniquely knows when the
 * account you're working on is about to cap while another sits idle. This
 * derive turns that into a concrete nudge: "personal session 96% · work 12% —
 * continue on work", plus the canonical `claude-cross-resume` command. It is
 * pure (no IPC, no DOM): inputs are the accounts + limits maps already in the
 * store. The user runs their own wrapper — ccmon never moves or launches a
 * session itself.
 */

export type LimitKind = 'session' | 'week';

export interface CrossTarget {
  /** a candidate account — its `<root>/projects` dir and utilization */
  dir: string;
  pct: number;
  /**
   * true when this account is clearly below its own cap AND a worthwhile gap
   * below the source — i.e. switching here genuinely buys headroom. false
   * targets are still valid to resume onto (the user asked for flexibility),
   * they just aren't a headroom win.
   */
  hasRoom: boolean;
}

export interface CrossAccountAdvice {
  /** which window this ranking is over */
  kind: LimitKind;
  /** the highest-utilization account's `<root>/projects` dir, and its pct */
  fromDir: string;
  fromPct: number;
  /**
   * true when the source is close enough to its cap (and the best target has
   * real room) that the move is genuinely worth nudging — drives the urgent
   * "capping" styling. false means this is an always-available manual switch.
   */
  urgent: boolean;
  /**
   * every other logged-in account, most headroom first. Always non-empty when
   * an advice is returned (there is at least one account to switch to).
   */
  targets: CrossTarget[];
  /** the single best target (= `targets[0]`), kept for one-pick callers */
  toDir: string;
  toPct: number;
}

/** Thresholds — govern the *urgency* signal, not whether advice is shown. */
export const ADVICE = {
  /** the source must be at least this utilized for the move to read as urgent */
  HIGH: 80,
  /** a target must be at least this many points lower to count as real room */
  GAP: 25,
  /** ...and itself below this, i.e. genuinely have room */
  ROOM: 70,
} as const;

const WINDOW_PCT: Record<LimitKind, (limits: LimitsMap, dir: string) => number | null> = {
  session: (l, d) => {
    const r = l[d];
    return r?.ok ? (r.session?.pct ?? null) : null;
  },
  week: (l, d) => {
    const r = l[d];
    return r?.ok ? (r.week?.pct ?? null) : null;
  },
};

interface Candidate {
  dir: string;
  pct: number;
  hasLogin: boolean;
}

function candidates(accounts: AccountsMap, limits: LimitsMap, kind: LimitKind): Candidate[] {
  const out: Candidate[] = [];
  for (const dir of Object.keys(limits)) {
    const pct = WINDOW_PCT[kind](limits, dir);
    if (pct == null) continue;
    out.push({ dir, pct, hasLogin: accounts[dir]?.hasCredentials ?? false });
  }
  return out;
}

function adviceForKind(
  accounts: AccountsMap,
  limits: LimitsMap,
  kind: LimitKind,
): CrossAccountAdvice | null {
  const cands = candidates(accounts, limits, kind);
  if (cands.length < 2) return null;
  // the highest-utilization account is the source we'd copy the session off…
  const from = cands.reduce((a, b) => (b.pct > a.pct ? b : a));
  // …and every other logged-in account is a valid target, ranked most-headroom
  // first. We no longer gate on the source being near a cap — the user can
  // cross-resume at any utilization — but we still flag which targets have
  // real room so the UI can nudge urgently only when it matters.
  const targets = cands
    .filter((c) => c.dir !== from.dir && c.hasLogin)
    .sort((a, b) => a.pct - b.pct)
    .map<CrossTarget>((c) => ({
      dir: c.dir,
      pct: c.pct,
      hasRoom: c.pct < ADVICE.ROOM && from.pct - c.pct >= ADVICE.GAP,
    }));
  if (targets.length === 0) return null;
  const best = targets[0];
  const urgent = from.pct >= ADVICE.HIGH && best.hasRoom;
  return {
    kind,
    fromDir: from.dir,
    fromPct: from.pct,
    urgent,
    targets,
    toDir: best.dir,
    toPct: best.pct,
  };
}

/**
 * Cross-account advice across both windows, highest-utilization first (the
 * session window caps faster than the weekly one, so it leads on a tie).
 * Always available when at least two accounts report limits and at least one
 * *other* account is logged in — so the resume command is there whenever you
 * want to switch, not only when a cap looms. Empty only when there's nowhere
 * to switch to (one account, or no other logged-in account).
 */
export function crossAccountAdvice(accounts: AccountsMap, limits: LimitsMap): CrossAccountAdvice[] {
  const out: CrossAccountAdvice[] = [];
  for (const kind of ['session', 'week'] as const) {
    const a = adviceForKind(accounts, limits, kind);
    if (a) out.push(a);
  }
  return out.sort((a, b) => b.fromPct - a.fromPct);
}

/**
 * A source dir → the account root (home) the tool reads. Tool-aware: a Claude
 * source dir is `<root>/projects`, a Codex one is `<home>/sessions` or
 * `<home>/archived_sessions`. See `shared/tools.ts#accountRootFor`, which is
 * the single definition — `visibleAccountDirs` keys the hide-prefs on it too.
 */
export const accountRoot = accountRootFor;

const needsQuote = (s: string) => /[^A-Za-z0-9_./-]/.test(s);
const sh = (s: string) => (needsQuote(s) ? `"${s.replace(/(["$`\\])/g, '\\$1')}"` : s);

/** Where the setup panel installs the helper — the one path we can count on. */
export const CROSS_RESUME_BIN = '~/.local/bin/claude-cross-resume';

/**
 * The canonical, always-available resume command (mirrors the user's
 * `claude-cross-resume` helper): copy a session into the other account's root
 * and relaunch it there. ccmon emits this for the user to run; it never runs
 * it. `sessionId` is optional so the command can be shown before a specific
 * session is picked.
 *
 * Spelled with the install path rather than a bare name because `~/.local/bin`
 * is on PATH by default on most Linux distros but NOT on macOS — a bare
 * command is a copy-paste that fails there. `~` is expanded by the shell the
 * user pastes into, and works even if PATH never picks the directory up.
 */
export function crossResumeCommand(fromDir: string, toDir: string, sessionId?: string): string {
  const from = sh(accountRoot(fromDir));
  const to = sh(accountRoot(toDir));
  return `${CROSS_RESUME_BIN} ${from} ${to} ${sessionId ?? '<session-id>'}`;
}

// ---- shell-wrapper naming ---------------------------------------------------
// Both of these used to be hand-copied from account-setup.ts, because a
// service cannot import from `src/`. They now come from `shared/tools.ts`,
// which BOTH sides can import — one definition, no drift.

/** A nice default wrapper name for a home (~/.claude → claude-personal). */
export const suggestWrapperName = (root: string): string =>
  toolForRoot(root).suggestWrapperName(root);

/**
 * True for a tool's default home — the path its bare CLI falls back to when
 * the home env var is unset (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`). Anything not
 * going through a ccmon wrapper still expects to find it there, so it is the
 * one root per tool that must never be renamed or moved.
 */
export const isDefaultAccountRoot = (root: string): boolean =>
  toolForRoot(root).isDefaultRoot(root);

/** Same shape the service enforces server-side (`account-setup.ts#NAME_RE`). */
export const WRAPPER_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

/**
 * The account list the managed wrapper file should contain, given every
 * discovered source dir and the user's rename/untrack prefs: disabled roots
 * are dropped, others get their custom name or the suggested default.
 *
 * The saved `env` is carried through, and that is not optional: this is what
 * the quick rename/untrack controls pass to `updateWrapperAccounts`, which
 * REGENERATES the whole managed file. Dropping it here would silently strip an
 * alternate-provider account's entire configuration on an unrelated rename.
 */
export function effectiveWrapperAccounts(
  sourceDirs: string[],
  prefs: Record<string, AccountWrapperPrefs>,
): AccountSpec[] {
  // groups, not source dirs: a Codex home contributes two source dirs but is
  // ONE account, and emitting it twice would be a duplicate function name that
  // validateAccounts rejects on apply.
  // and only tools that HAVE wrappers: agy is read-only, and an agy spec
  // reaching account-setup fails validation ("unknown tool"), which broke
  // every rename/unlink on a machine with agy installed
  return accountGroups(sourceDirs)
    .filter(({ root, tool }) => tool.wrappers !== false && !prefs[root]?.disabled)
    .map(({ root, tool }) => {
      const env = prefs[root]?.env;
      return {
        tool: tool.id,
        name: prefs[root]?.name || tool.suggestWrapperName(root),
        root,
        ...(env && Object.keys(env).length ? { env } : {}),
      };
    });
}
