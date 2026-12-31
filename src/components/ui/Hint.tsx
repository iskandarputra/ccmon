/**
 * @file Hint.tsx
 * @brief Subtle methodology note — crisp inline info trigger or foldable disclosure.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import './hint.css';
import { useState, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

interface HintProps {
  /** label shown as tooltip / dialog title, e.g. 'How it is computed' */
  label?: string;
  children: ReactNode;
  /**
   * 'popup' (default) renders a subtle (?) trigger that opens a centred modal.
   * 'inline' folds open in place under a clean disclosure button.
   */
  mode?: 'popup' | 'inline';
}

export function Hint({ label = 'Methodology', children, mode = 'popup' }: HintProps) {
  const [open, setOpen] = useState(false);
  const regionId = useId();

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
          <svg className="hint-chev" width="11" height="11" viewBox="0 0 10 10" aria-hidden>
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
      <span className="hint">
        <button
          type="button"
          className="hint-icon-btn"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-label={label}
          title={label}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="6.2" />
            <path d="M8 7.5v3.3M8 5.1h.01" />
          </svg>
        </button>
      </span>

      {open &&
        createPortal(
          <div className="hint-overlay" onClick={() => setOpen(false)}>
            <div
              className="hint-popup"
              role="dialog"
              aria-modal
              onClick={(e) => e.stopPropagation()}
            >
              <div className="hint-popup-header">
                <h3 className="hint-popup-title">{label}</h3>
                <button
                  type="button"
                  className="hint-close-btn"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                    <path
                      d="M9 3L3 9M3 3L9 9"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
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
