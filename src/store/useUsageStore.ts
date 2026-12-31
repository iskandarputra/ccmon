/**
 * @file useUsageStore.ts
 * @brief Single zustand store mirroring main-process state into the renderer.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { create } from 'zustand';
import type {
  AccountsMap,
  AdvisorMessage,
  AppSettings,
  CurrencyRates,
  DeepseekAuth,
  DeepseekResult,
  FeedEvent,
  LimitsMap,
  LimitsMarker,
  LiveSession,
  PricingMeta,
  Snapshot,
  TimeRange,
} from '../../shared/types';
import type { ScanProgress } from '../../shared/ipc';

const FEED_LIMIT = 80;

export type ViewId =
  | 'overview'
  | 'activity'
  | 'insights'
  | 'spatial'
  | 'sessions'
  | 'blocks'
  | 'models'
  | 'projects'
  | 'accounts'
  | 'advisor'
  | 'links'
  | 'settings';

export type AnalyticsTab = 'intelligence' | 'models' | 'blocks' | 'timeline' | 'all';

export interface AdvisorTurn extends AdvisorMessage {
  error?: boolean;
}

export type StoreStatus = 'connecting' | 'scanning' | 'ready' | 'error';

export interface UsageState {
  status: StoreStatus;
  progress: ScanProgress;
  snapshot: Snapshot | null;
  feed: FeedEvent[];
  lastEventTs: number | null;
  version: string;
  /** display-only alias maps from the user config (see shared/aliases.ts) */
  aliases: { models: Record<string, string>; projects: Record<string, string> };
  /** the accounts ccmon shows — discovered dirs minus hidden ones */
  sourceDirs: string[];
  /** every discovered dir, hidden included — the shell-wrapper controls use it */
  allSourceDirs: string[];
  view: ViewId;
  /** selected project when drilling from Pulse into Projects */
  selectedProjectPath: string | null;
  /** active lens inside Analytics */
  analyticsTab: AnalyticsTab;
  /** unified conversation shared between AdvisorDrawer and AdvisorView */
  advisorTurns: AdvisorTurn[];
  /** loaded from main on boot */
  settings: AppSettings | null;
  /** {source, fetchedAt, modelCount} from main */
  pricingMeta: PricingMeta | null;
  /** source dir → {plan, email, organization, hasCredentials} */
  accounts: AccountsMap;
  /** source dir → live plan-limit result */
  limits: LimitsMap;
  /**
   * Limits a tool recorded in its own transcript, per source dir (Codex).
   * Separate from `limits`, which is a polled endpoint result — see AppState.
   */
  toolLimits: Record<string, LimitsMarker>;
  /** sessions running right now, per account root */
  liveSessions: Record<string, LiveSession[]>;
  /** hourly USD exchange rates for display conversion */
  currency: CurrencyRates | null;
  /** live DeepSeek balance, null without a connected key */
  deepseek: DeepseekResult | null;
  /** whether a DeepSeek key is configured, and where it came from */
  deepseekAuth: DeepseekAuth | null;
  /** the user-selected global analytics range (drives the snapshot's body) */
  range: TimeRange;

  setView: (view: ViewId) => void;
  openProject: (path: string) => void;
  setSelectedProjectPath: (path: string | null) => void;
  setAnalyticsTab: (tab: AnalyticsTab) => void;
  appendAdvisorTurn: (turn: AdvisorTurn) => void;
  clearAdvisorTurns: () => void;
  setRange: (range: TimeRange) => void;
  setSettings: (settings: AppSettings | null) => void;
  setProgress: (progress: ScanProgress) => void;
  setLimits: (limits: LimitsMap | null | undefined) => void;
  setSnapshot: (snapshot: Snapshot) => void;
  pushEvents: (events: FeedEvent[]) => void;
  reset: () => void;
}

/**
 * Single renderer-side store. The main process owns the data; this store
 * mirrors the latest snapshot plus a live-feed ring buffer, the active view,
 * and persisted app settings.
 */
export const useUsageStore = create<UsageState>((set) => ({
  status: 'connecting',
  progress: { scanned: 0, total: 0, entries: 0 },
  snapshot: null,
  feed: [],
  lastEventTs: null,
  version: '',
  aliases: { models: {}, projects: {} },
  sourceDirs: [],
  allSourceDirs: [],
  view: 'overview',
  selectedProjectPath: null,
  analyticsTab: 'intelligence',
  advisorTurns: [],
  settings: null,
  pricingMeta: null,
  accounts: {},
  limits: {},
  toolLimits: {},
  liveSessions: {},
  currency: null,
  deepseek: null,
  deepseekAuth: null,
  range: { preset: 'all' },

  setView: (view) => set({ view }),
  openProject: (path) => set({ selectedProjectPath: path, view: 'projects' }),
  setSelectedProjectPath: (path) => set({ selectedProjectPath: path }),
  setAnalyticsTab: (analyticsTab) => set({ analyticsTab }),
  appendAdvisorTurn: (turn) => set((st) => ({ advisorTurns: [...st.advisorTurns, turn] })),
  clearAdvisorTurns: () => set({ advisorTurns: [] }),
  // optimistic local update; main re-scopes and pushes a fresh snapshot
  setRange: (range) => {
    set({ range });
    void window.ccmon?.setRange(range);
  },
  setSettings: (settings) => set({ settings }),
  setProgress: (progress) => set({ progress }),
  setLimits: (limits) => set({ limits: limits || {} }),

  setSnapshot: (snapshot) =>
    set((st) => ({
      snapshot,
      status: 'ready',
      // Seed the feed from the snapshot's recent entries on first load.
      feed: st.feed.length ? st.feed : (snapshot.recentEvents || []).slice().reverse(),
      lastEventTs: Math.max(st.lastEventTs || 0, snapshot.totals.lastTs || 0) || null,
    })),

  pushEvents: (events) =>
    set((st) => ({
      feed: [...events.slice().reverse(), ...st.feed].slice(0, FEED_LIMIT),
      lastEventTs: Math.max(st.lastEventTs || 0, ...events.map((e) => e.ts)) || null,
    })),

  reset: () =>
    set({
      status: 'scanning',
      snapshot: null,
      feed: [],
      progress: { scanned: 0, total: 0, entries: 0 },
    }),
}));
