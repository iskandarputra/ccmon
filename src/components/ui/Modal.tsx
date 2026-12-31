/**
 * @file Modal.tsx
 * @brief Centred window for lists and details that are too wide to drop down
 *        from the button that opened them.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import './modal.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  title: ReactNode;
  /** one quiet line under the title */
  subtitle?: ReactNode;
  children: ReactNode;
  /** right-aligned footer row, e.g. actions */
  footer?: ReactNode;
  /** card width in px (capped by the window) */
  width?: number;
  onClose: () => void;
}

/**
 * Renders into `document.body`, never inline. An inline `position: fixed`
 * overlay is positioned against the nearest ancestor with a `transform`,
 * `filter` or running transform animation (every card hover lift and the
 * `.view-anim` entrance qualify), so a dialog mounted inside a card would be
 * clipped to that card. The portal makes the window always centre on the app.
 */
export function Modal({
  open,
  title,
  subtitle,
  children,
  footer,
  width = 560,
  onClose,
}: ModalProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => cardRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="dlg-overlay" onMouseDown={onClose}>
      <div
        ref={cardRef}
        className="dlg"
        role="dialog"
        aria-modal
        tabIndex={-1}
        style={{ width: `min(${width}px, calc(100vw - 48px))` }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="dlg-head">
          <div className="dlg-titles">
            <div className="dlg-title">{title}</div>
            {subtitle && <div className="dlg-sub">{subtitle}</div>}
          </div>
          <button type="button" className="dlg-close" onClick={onClose} aria-label="Close">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
              <path
                d="M9 3L3 9M3 3L9 9"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        <div className="dlg-body">{children}</div>
        {footer && <footer className="dlg-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
