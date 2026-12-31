/**
 * @file AdvisorView.tsx
 * @brief AI usage advisor — high-energy, real-time interactive chat over your usage
 *        AGGREGATES, powered by the Claude Messages API using your Claude Code login.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import './advisor.css';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PageHeader } from '../components/layout/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Hint } from '../components/ui/Hint';
import { Markdown } from '../components/ui/Markdown';
import { useUsageStore } from '../store/useUsageStore';
import { fmtUSD, sourceLabel } from '../lib/format';
import type { AdvisorMessage } from '../../shared/types';

interface Suggestion {
  title: string;
  desc: string;
  prompt: string;
}

const SUGGESTIONS: Suggestion[] = [
  {
    title: 'Where the money went',
    desc: 'Which models, projects and days drove your spend, and the cost per million tokens',
    prompt: 'Where did my spend go, and what drove it?',
  },
  {
    title: 'Cut cost, keep quality',
    desc: 'Changes that lower spend without moving work to a weaker model',
    prompt: 'How can I cut cost without losing quality?',
  },
  {
    title: 'Room left on each account',
    desc: 'Which account has headroom now, and where to move work before a cap',
    prompt: 'Which account has the most room left, and should I move work?',
  },
  {
    title: 'Is the cache working?',
    desc: 'Cache hit rate, what pauses past five minutes cost, and compactions',
    prompt: 'Is my prompt cache working, and what are pauses costing me?',
  },
];

const FOLLOW_UPS = [
  {
    label: 'cache vs idle waste',
    prompt: 'Break down my prompt cache savings against idle TTL waste penalties',
  },
  {
    label: 'subagent overhead',
    prompt: 'Analyze my subagent sidechain cost and recursion depth',
  },
  {
    label: 'cheaper model what-if',
    prompt: 'Show counterfactual what-if re-pricing across model tiers',
  },
  {
    label: 'when do I hit a cap?',
    prompt: 'Forecast limit exhaustion across my active accounts',
  },
];

const PROMPT_HINTS = [
  'Where did my spend go this week?',
  'How can I cut cost without losing reasoning quality?',
  'Is my 5-minute prompt cache TTL being thrashed?',
  'Which project has the highest subagent overhead?',
  'Am I about to hit my 5-hour rolling session limit?',
  'What would my spend be on Sonnet 4.6 or Haiku?',
];

/** small inline SVG wrapper so all glyphs share stroke styling */
function Glyph({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Assistant spark avatar with animated aura */
const AVATAR = (
  <span className="adv-avatar" aria-hidden>
    <Glyph className="adv-avatar-icon">
      <path d="M12 4l1.3 3.9L17.2 9 13.3 10.3 12 14.2 10.7 10.3 6.8 9l3.9-1.1z" />
    </Glyph>
  </span>
);

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      type="button"
      className={`adv-copy-btn ${copied ? 'is-copied' : ''}`}
      onClick={copy}
      title="Copy markdown answer"
    >
      {copied ? (
        <>
          <Glyph className="adv-copy-icon">
            <polyline points="20 6 9 17 4 12" />
          </Glyph>
          <span>copied</span>
        </>
      ) : (
        <>
          <Glyph className="adv-copy-icon">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </Glyph>
          <span>copy</span>
        </>
      )}
    </button>
  );
}

export function AdvisorView() {
  const snapshot = useUsageStore((s) => s.snapshot);
  const model = useUsageStore((s) => s.settings?.aiModel) ?? 'claude-sonnet-4-6';
  const accounts = useUsageStore((s) => s.accounts);
  const limits = useUsageStore((s) => s.limits);
  const sourceDirs = useUsageStore((s) => s.sourceDirs);
  const turns = useUsageStore((s) => s.advisorTurns);
  const appendTurn = useUsageStore((s) => s.appendAdvisorTurn);
  const clearTurns = useUsageStore((s) => s.clearAdvisorTurns);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [thinkingStage, setThinkingStage] = useState(0);
  const [account, setAccount] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Typewriter dynamic placeholder effect
  const [placeholderText, setPlaceholderText] = useState('');
  const [hintIdx, setHintIdx] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (draft.length > 0) return;
    const current = PROMPT_HINTS[hintIdx % PROMPT_HINTS.length];
    const speed = isDeleting ? 22 : 40;

    const timer = setTimeout(() => {
      if (!isDeleting) {
        if (placeholderText.length < current.length) {
          setPlaceholderText(current.slice(0, placeholderText.length + 1));
        } else {
          setTimeout(() => setIsDeleting(true), 2400);
        }
      } else {
        if (placeholderText.length > 0) {
          setPlaceholderText(current.slice(0, placeholderText.length - 1));
        } else {
          setIsDeleting(false);
          setHintIdx((i) => (i + 1) % PROMPT_HINTS.length);
        }
      }
    }, speed);

    return () => clearTimeout(timer);
  }, [draft, placeholderText, isDeleting, hintIdx]);

  // Animated thinking stages cycle
  useEffect(() => {
    if (!busy) {
      setThinkingStage(0);
      return;
    }
    const interval = setInterval(() => {
      setThinkingStage((s) => (s + 1) % 3);
    }, 1800);
    return () => clearInterval(interval);
  }, [busy]);

  const candidates = useMemo(() => {
    const sessionPct = (d: string) => {
      const r = limits[d];
      return r?.ok ? (r.session?.pct ?? null) : null;
    };
    return sourceDirs
      .filter((d) => accounts[d]?.tool === 'claude' && accounts[d]?.hasCredentials)
      .map((dir) => ({ dir, pct: sessionPct(dir) }))
      .sort((a, b) => (a.pct ?? 999) - (b.pct ?? 999));
  }, [sourceDirs, accounts, limits]);

  useEffect(() => {
    if (!candidates.some((c) => c.dir === account)) {
      setAccount(candidates[0]?.dir ?? null);
    }
  }, [candidates, account]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, busy]);

  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [draft]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history: AdvisorMessage[] = turns
      .filter((t) => !t.error)
      .map(({ role, content }) => ({ role, content }));
    appendTurn({ role: 'user', content: q });
    setDraft('');
    setBusy(true);
    const r = await window.ccmon?.askAdvisor(q, history, account ?? undefined);
    setBusy(false);
    if (!r) {
      appendTurn({ role: 'assistant', content: 'Advisor unavailable', error: true });
      return;
    }
    appendTurn(
      r.ok
        ? { role: 'assistant', content: r.answer }
        : { role: 'assistant', content: r.error, error: true },
    );
  }

  const thinkingMessages = [
    'Decomposing aggregate tokenomics & unit rates…',
    'Evaluating prompt cache retention & TTL penalties…',
    'Synthesizing high-leverage optimization playbook…',
  ];

  return (
    <>
      <PageHeader
        title="AI Advisor"
        subtitle="Ask questions about your usage aggregates — transcripts never leave your machine"
        showScope={false}
        showRange={false}
      />
      <div className="grid adv-grid">
        <div className="g12 adv-col">
          <Panel
            className="adv-panel"
            title={
              <>
                Usage advisor{' '}
                <Hint label="How this works">
                  Asks a Claude model about a privacy-preserving summary of your usage — totals,
                  per-model and per-project spend, cache stats, tool counts, and live plan limits.
                  Your transcripts, prompts, and code never leave your machine. It reuses your
                  Claude Code login; if it&apos;s expired, sign in from the Accounts view.
                </Hint>
              </>
            }
            right={
              <span className="adv-meta">
                {turns.length > 0 && (
                  <button
                    type="button"
                    className="adv-newchat"
                    onClick={clearTurns}
                    disabled={busy}
                    title="Start a new conversation"
                  >
                    <Glyph className="adv-newchat-icon">
                      <path d="M12 5v14M5 12h14" />
                    </Glyph>
                    New chat
                  </button>
                )}
                {candidates.length > 1 && (
                  <label
                    className="adv-account"
                    title="which account's Claude Code login spends this request — pick one with headroom to avoid rate limits"
                  >
                    <span className="adv-account-cap" aria-hidden>
                      acct
                    </span>
                    <select
                      value={account ?? ''}
                      disabled={busy}
                      onChange={(e) => setAccount(e.target.value)}
                    >
                      {candidates.map((c) => (
                        <option key={c.dir} value={c.dir}>
                          {sourceLabel(c.dir)}
                          {c.pct != null ? ` · ${Math.round(c.pct)}%` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <span className="adv-live-tag">
                  <span className="adv-live-radar" />
                  {model}
                </span>
              </span>
            }
          >
            {!snapshot ? (
              <div className="adv-wait">
                <span className="adv-wait-dot" />
                waiting for the first scan to finish…
              </div>
            ) : (
              <div className="adv-shell">
                <div className="adv-scroll" ref={scrollRef}>
                  {turns.length === 0 ? (
                    <div className="adv-intro">
                      {/* Live Telemetry Ribbon */}
                      <div className="adv-live-ribbon">
                        <div className="adv-ribbon-pill is-glow" title="Prompt Cache Efficiency">
                          <span className="adv-ribbon-dot is-green" />
                          <span className="adv-ribbon-key">cache hit</span>
                          <span className="adv-ribbon-val">
                            {((snapshot.cache?.hitRate ?? 0) * 100).toFixed(0)}%
                          </span>
                          {snapshot.cache?.savedUSD ? (
                            <span className="adv-ribbon-sub">
                              ({fmtUSD(snapshot.cache.savedUSD)} saved)
                            </span>
                          ) : null}
                        </div>
                        <div className="adv-ribbon-pill" title="7-Day Spend Velocity">
                          <span className="adv-ribbon-dot is-amber" />
                          <span className="adv-ribbon-key">7d spend</span>
                          <span className="adv-ribbon-val">{fmtUSD(snapshot.week?.cost ?? 0)}</span>
                        </div>
                        <div className="adv-ribbon-pill" title="Blended Unit Cost">
                          <span className="adv-ribbon-dot is-blue" />
                          <span className="adv-ribbon-key">unit cost</span>
                          <span className="adv-ribbon-val">
                            $
                            {(snapshot.totals?.tokens
                              ? (snapshot.totals.cost / snapshot.totals.tokens) * 1_000_000
                              : 0
                            ).toFixed(1)}
                            /M
                          </span>
                        </div>
                      </div>

                      <div className="adv-hero">
                        <span className="adv-hero-kicker">advisor · claude</span>
                        <h2 className="adv-hero-title">Ask about your own numbers.</h2>
                        <p className="adv-hero-sub">
                          The advisor reads the totals on this screen, never your transcripts, and
                          answers with the figures it used.
                        </p>
                      </div>

                      <div className="adv-suggest">
                        {SUGGESTIONS.map((s, i) => (
                          <button
                            key={s.title}
                            type="button"
                            className="adv-chip"
                            onClick={() => ask(s.prompt)}
                          >
                            <span className="adv-chip-num">0{i + 1}</span>
                            <div className="adv-chip-body">
                              <span className="adv-chip-title">{s.title}</span>
                              <span className="adv-chip-desc">{s.desc}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="adv-thread">
                      {turns.map((t, i) => (
                        <div
                          key={i}
                          className={`adv-turn adv-${t.role}${t.error ? ' is-error' : ''}`}
                        >
                          {t.role === 'assistant' && AVATAR}
                          <div className="adv-bubble">
                            {t.role === 'assistant' && !t.error && (
                              <div className="adv-bubble-actions">
                                <CopyButton text={t.content} />
                              </div>
                            )}
                            {t.role === 'assistant' && !t.error ? (
                              <Markdown content={t.content} />
                            ) : (
                              t.content
                            )}
                          </div>
                        </div>
                      ))}
                      {busy && (
                        <div className="adv-turn adv-assistant">
                          {AVATAR}
                          <div className="adv-bubble adv-thinking-box">
                            <div className="adv-thinking-header">
                              <span className="adv-thinking-wave">
                                <span className="adv-bar" />
                                <span className="adv-bar" />
                                <span className="adv-bar" />
                                <span className="adv-bar" />
                              </span>
                              <span className="adv-thinking-label">
                                {thinkingMessages[thinkingStage]}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Quick follow-ups when thread is active */}
                {turns.length > 0 && !busy && (
                  <div className="adv-followup-tray">
                    <span className="adv-followup-cap">Suggested follow-ups:</span>
                    <div className="adv-followup-pills">
                      {FOLLOW_UPS.map((f) => (
                        <button
                          key={f.label}
                          type="button"
                          className="adv-followup-chip"
                          onClick={() => ask(f.prompt)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <form
                  className={`adv-composer ${busy ? 'is-busy' : ''}`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void ask(draft);
                  }}
                >
                  <div className="adv-composer-box">
                    <textarea
                      ref={inputRef}
                      className="adv-field"
                      value={draft}
                      rows={1}
                      placeholder={
                        placeholderText ? `Ask: "${placeholderText}"` : 'Ask about your usage…'
                      }
                      spellCheck={false}
                      disabled={busy}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void ask(draft);
                        }
                      }}
                    />
                    <div className="adv-composer-footer">
                      <span className="adv-composer-privacy">
                        sends totals only · no transcripts
                      </span>
                      <button
                        type="submit"
                        className="adv-send"
                        disabled={busy || !draft.trim()}
                        title="send (Enter)"
                      >
                        <Glyph className="adv-send-icon">
                          <path d="M5 12h13M12 5l7 7-7 7" />
                        </Glyph>
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
