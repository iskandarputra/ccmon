/**
 * @file Icons.tsx
 * @brief Unified 16px precision icon set for ccmon shell and views.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import type { ReactNode, SVGProps } from 'react';
import type { ViewId } from '../../store/useUsageStore';

interface GlyphProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  children: ReactNode;
  size?: number;
}

/** A clean 16-unit precision icon. */
export function Glyph({ children, size = 15, className = '', ...rest }: GlyphProps) {
  return (
    <svg
      className={`glyph ${className}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const VIEW_GLYPHS: Record<ViewId, ReactNode> = {
  overview: (
    <>
      <path d="M2 13.5h12" />
      <path d="M4.2 13.5V9M8 13.5V3.5M11.8 13.5V6.8" />
    </>
  ),
  activity: <path d="M1.5 8.5h3l2-5 3 9 2-4h3" />,
  insights: (
    <>
      <path d="M2.2 12.2l3.8-4.4 2.8 2.4 5-6" />
      <path d="M10.5 4.2h3.3v3.3" />
    </>
  ),
  spatial: (
    <>
      <path d="M8 1.8l5.6 3.1v6.2L8 14.2l-5.6-3.1V4.9z" />
      <path d="M2.4 4.9L8 8l5.6-3.1M8 8v6.2" />
    </>
  ),
  sessions: <path d="M2.5 4.5h1.5M6 4.5h7.5M2.5 8h1.5M6 8h7.5M2.5 11.5h1.5M6 11.5h5" />,
  blocks: (
    <>
      <path d="M3.5 2.5h9M3.5 13.5h9" />
      <path d="M5 2.5c0 3 3 3.6 3 5.5s-3 2.5-3 5.5M11 2.5c0 3-3 3.6-3 5.5s3 2.5 3 5.5" />
    </>
  ),
  models: (
    <>
      <rect x="4" y="4" width="8" height="8" rx="1.5" />
      <path d="M6.5 1.8V4M9.5 1.8V4M6.5 12v2.2M9.5 12v2.2M1.8 6.5H4M1.8 9.5H4M12 6.5h2.2M12 9.5h2.2" />
    </>
  ),
  projects: (
    <>
      <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.4 1.6h4.6A1.5 1.5 0 0 1 14 6.1v5.4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
    </>
  ),
  accounts: (
    <>
      <rect x="1.8" y="3" width="12.4" height="10" rx="1.8" />
      <circle cx="5.6" cy="8" r="1.5" />
      <path d="M9 6.8h3M9 9.2h2.2" />
    </>
  ),
  advisor: (
    <>
      <path d="M8 2l1.2 3.6L12.8 6.8 9.2 8 8 11.6 6.8 8 3.2 6.8l3.6-1.2z" />
      <path d="M12.5 11.5l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z" />
    </>
  ),
  links: (
    <>
      <path d="M9.5 2h4.5v4.5M14 2L7.5 8.5" />
      <path d="M12 9.5v4.5H2V4h4.5" />
    </>
  ),
  settings: (
    <>
      <path d="M2 4.8h12M2 11.2h12" />
      <circle cx="10" cy="4.8" r="1.8" className="glyph-knob" />
      <circle cx="6" cy="11.2" r="1.8" className="glyph-knob" />
    </>
  ),
};

/* utility glyphs, used by the shell and shared parts */
export const G = {
  search: (
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5l3.5 3.5" />
    </>
  ),
  eye: (
    <>
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="1.7" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z" />
      <path d="M2.5 13.5L13.5 2.5" />
    </>
  ),
  spark: <path d="M8 2l1.2 3.6L12.8 6.8 9.2 8 8 11.6 6.8 8 3.2 6.8l3.6-1.2z" />,
  rescan: (
    <>
      <path d="M13.5 8A5.5 5.5 0 1 1 11.9 4.1" />
      <path d="M13.5 2v3h-3" />
    </>
  ),
  folder: (
    <path d="M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.3 1.5h5.3A1.2 1.2 0 0 1 14 5.7v6.1a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.8z" />
  ),
  min: <path d="M3 8h10" />,
  max: <rect x="3.5" y="3.5" width="9" height="9" rx="1.2" />,
  close: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />,
  island: (
    <>
      <rect x="1.5" y="5" width="13" height="6" rx="3" />
      <circle cx="11.5" cy="8" r="1" />
    </>
  ),
  arrowR: <path d="M2.5 8h11M9.5 4.5L13.5 8l-4 3.5" />,
  calendar: (
    <>
      <rect x="2" y="3.2" width="12" height="10.8" rx="1.5" />
      <path d="M2 6.8h12M5.2 1.8v2.6M10.8 1.8v2.6" />
    </>
  ),
  sidebar: (
    <>
      <rect x="1.8" y="2.5" width="12.4" height="11" rx="1.6" />
      <path d="M5.8 2.5v11" />
    </>
  ),
  chevronDown: <path d="M4 6l4 4 4-4" />,
  check: <path d="M3.2 8.4l3 3 6.6-6.8" />,
  info: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.4v3.4M8 5.2h.01" />
    </>
  ),
  more: (
    <>
      <circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  expand: (
    <>
      <path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" />
    </>
  ),
  users: (
    <>
      <circle cx="6.2" cy="5.5" r="2.2" />
      <path d="M2.2 13c.4-2.2 1.9-3.4 4-3.4s3.6 1.2 4 3.4" />
      <path d="M11 4.2a2 2 0 0 1 0 3.4M12 9.8c1.3.4 2.1 1.4 2.3 3.2" />
    </>
  ),
} satisfies Record<string, ReactNode>;

/**
 * The ccmon mark: three rounded bars (sage, amber, rose) under a live dot —
 * matching scripts/gen-icon.ts.
 */
export function BrandMark({ size = 18 }: { size?: number }) {
  const bars = [
    { x: 5.66, top: 10.16, cls: 'brand-bar-1' },
    { x: 8.87, top: 6.45, cls: 'brand-bar-2' },
    { x: 12.07, top: 11.33, cls: 'brand-bar-3' },
  ];
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="3.6 3.2 12.8 12.8"
      aria-hidden="true"
    >
      {bars.map((b) => (
        <rect
          key={b.cls}
          className={b.cls}
          x={b.x}
          y={b.top}
          width="2.27"
          height={15 - b.top}
          rx="1.13"
        />
      ))}
      <circle className="brand-dot" cx="10" cy="4.57" r="0.86" />
    </svg>
  );
}
