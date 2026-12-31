/**
 * @file Hint.tsx
 * @brief Collapsed methodology note — a quiet "why?" disclosure.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import './hint.css';
import { useState, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

interface HintProps {
  /** collapsed button label, e.g. 'why?' or 'how it works' */
  label?: string;
  children: ReactNode;
  /**
   * 'popup' (default) opens the note in a centred window. 'inline' folds it
   * open in place under the button, collapsed until clicked: for notes that
   * belong to the panel's flow rather than interrupting it.
   */
  mode?: 'popup' | 'inline';
}

/**
 * Collapsed methodology note (docs/v2-spec.md §6): a quiet disclosure button
 * that expands a short explanation as a popup. Keeps analysis panels clean
 * while the reasoning stays one click away.
 */
export function Hint({ label = 'why?', children, mode = 'popup' }: HintProps) {
  const [open, setOpen] = useState(false);
  const regionId = useId();

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  if (mode === 'inline') {
    return (
      <div className={`hint hint-inline ${open ? 'is-open' : ''}`}>
        <button
          type="button"
          className="hint-fold-btn"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={regionId}
        >
          <svg className="hint-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path
              d="M3.5 2l3 3-3 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {label}
        </button>
        <div id={regionId} className="hint-fold" aria-hidden={!open}>
          <div className="hint-fold-inner">
            <div className="hint-fold-body">{children}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="hint">
        <button
          type="button"
          className="hint-btn"
          onClick={() => setOpen(true)}
          aria-expanded={open}
        >
          {label}
        </button>
      </div>

      {open &&
        createPortal(
          <div className="hint-overlay" onClick={() => setOpen(false)}>
            <div className="hint-popup panel" onClick={(e) => e.stopPropagation()}>
              <div className="hint-popup-header">
                <h3 className="hint-popup-title">{label}</h3>
                <button
                  type="button"
                  className="hint-close-btn"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M9 3L3 9M3 3L9 9"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
              <div className="hint-popup-body">{children}</div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
