/**
 * @file Icons.tsx
 * @brief The ccmon glyph set: square-cap, mitred 16px drafting strokes.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * One alphabet for the whole app, drawn on a 16-unit grid with square caps
 * and mitred joins, so every glyph reads as the same hand. Rounded 24px stroke
 * icons are what every generic dashboard ships; these are deliberately
 * flatter, thinner and more technical. All paths use currentColor, so a glyph
 * takes its colour from wherever it sits.
 */

import type { ReactNode, SVGProps } from 'react';
import type { ViewId } from '../../store/useUsageStore';

interface GlyphProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  children: ReactNode;
  size?: number;
}

/** A 16-unit drafting glyph. */
export function Glyph({ children, size = 14, className = '', ...rest }: GlyphProps) {
  return (
    <svg
      className={`glyph ${className}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="square"
      strokeLinejoin="miter"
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
      <path d="M1.5 13.5h13" />
      <path d="M4 13.5V9M8 13.5V3M12 13.5V6.5" />
    </>
  ),
  activity: <path d="M1.5 8.5h3l2-5 3 9 2-4h3" />,
  insights: (
    <>
      <path d="M2 13l4-5 3 2.5L14 3" />
      <rect x="12.5" y="1.5" width="3" height="3" />
    </>
  ),
  spatial: (
    <>
      <path d="M8 1.5l6 3.25v6.5L8 14.5l-6-3.25v-6.5z" />
      <path d="M2 4.75L8 8l6-3.25M8 8v6.5" />
    </>
  ),
  sessions: <path d="M2 4h1.5M6 4h8M2 8h1.5M6 8h8M2 12h1.5M6 12h5" />,
  blocks: (
    <>
      <path d="M3 2h10M3 14h10" />
      <path d="M4.5 2c0 3.5 3.5 4 3.5 6s-3.5 2.5-3.5 6M11.5 2c0 3.5-3.5 4-3.5 6s3.5 2.5 3.5 6" />
    </>
  ),
  models: (
    <>
      <rect x="4" y="4" width="8" height="8" />
      <path d="M6.5 1.5V4M9.5 1.5V4M6.5 12v2.5M9.5 12v2.5M1.5 6.5H4M1.5 9.5H4M12 6.5h2.5M12 9.5h2.5" />
    </>
  ),
  projects: (
    <>
      <path d="M1.5 5.5h9v9h-9z" />
      <path d="M5.5 3.5V1.5h9v9h-2" />
    </>
  ),
  accounts: (
    <>
      <rect x="1.5" y="3" width="13" height="10" />
      <circle cx="5.5" cy="8" r="1.6" />
      <path d="M9 6.75h3.5M9 9.25h2" />
    </>
  ),
  advisor: (
    <>
      <path d="M2 2.5h12v8H8.5L5 13.5v-3H2z" />
      <path d="M8 4.5v4M6 6.5h4" />
    </>
  ),
  links: (
    <>
      <path d="M9.5 1.5h5v5M14.5 1.5L7.5 8.5" />
      <path d="M12 9.5v5H1.5V4h5" />
    </>
  ),
  settings: (
    <>
      <path d="M1.5 4.5h13M1.5 11.5h13" />
      <rect x="8.5" y="2.75" width="3" height="3.5" className="glyph-knob" />
      <rect x="4" y="9.75" width="3" height="3.5" className="glyph-knob" />
    </>
  ),
};

/* utility glyphs, used by the shell and shared parts */
export const G = {
  search: (
    <>
      <circle cx="7" cy="7" r="4.75" />
      <path d="M10.5 10.5l4 4" />
    </>
  ),
  eye: (
    <>
      <path d="M1 8s2.5-4.75 7-4.75S15 8 15 8s-2.5 4.75-7 4.75S1 8 1 8z" />
      <circle cx="8" cy="8" r="1.75" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M1 8s2.5-4.75 7-4.75S15 8 15 8s-2.5 4.75-7 4.75S1 8 1 8z" />
      <path d="M2 14L14 2" />
    </>
  ),
  spark: (
    <path d="M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4M4 4l1.75 1.75M10.25 10.25L12 12M12 4l-1.75 1.75M5.75 10.25L4 12" />
  ),
  rescan: (
    <>
      <path d="M13.5 8A5.5 5.5 0 1 1 11.9 4.1" />
      <path d="M13.5 1.5v3.5H10" />
    </>
  ),
  folder: <path d="M1.5 3h5l1.5 2h6.5v8.5h-13z" />,
  min: <path d="M3 8h10" />,
  max: <rect x="3.5" y="3.5" width="9" height="9" />,
  close: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />,
  island: (
    <>
      <rect x="1.5" y="5" width="13" height="6" rx="3" />
      <circle cx="11.5" cy="8" r="1" />
    </>
  ),
  arrowR: <path d="M2 8h11M9.5 4.5L13 8l-3.5 3.5" />,
  calendar: (
    <>
      <rect x="1.5" y="3" width="13" height="11.5" />
      <path d="M1.5 6.5h13M5 1.5v3M11 1.5v3" />
    </>
  ),
} satisfies Record<string, ReactNode>;

/**
 * The ccmon mark, kept from the original: three rounded bars (sage, amber,
 * rose) under a live dot — the same drawing as the app icon
 * (`scripts/gen-icon.ts`), whose 1024-space geometry this reproduces. Colours
 * come from the theme's sage/amber/rose tokens so it follows the palette.
 */
export function BrandMark({ size = 18 }: { size?: number }) {
  // gen-icon geometry divided by 51.2 (1024 → 20), then framed on the bars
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
