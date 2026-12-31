/**
 * @file window-state.ts
 * @brief Window geometry persistence across launches.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import fs from 'fs';
import path from 'path';
// type-only import — erased at compile time, so this module stays pure Node
import type { BrowserWindow } from 'electron';

export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

export function loadState(file: string, defaults: WindowState): WindowState {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<WindowState>;
    return { ...defaults, ...s };
  } catch {
    return { ...defaults };
  }
}

/** Persist window bounds (debounced) so the app reopens where it was left. */
export function trackState(win: BrowserWindow, file: string): void {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    try {
      if (win.isDestroyed()) return;
      const bounds = win.getNormalBounds();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ...bounds, maximized: win.isMaximized() }));
    } catch {
      /* best effort */
    }
  };
  const onChange = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  };
  win.on('resize', onChange);
  win.on('move', onChange);
  win.on('close', save);
}

// ---- island placement (docs/v2-spec.md §6.1) --------------------------------

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where the island sits: the horizontal CENTRE of the pill and its top edge,
 * in screen coordinates. Stored as a centre rather than a left edge because the
 * window changes width when it opens into the card, and a centre keeps the pill
 * from jumping sideways when it does.
 */
export interface IslandAnchor {
  cx: number;
  y: number;
}

/** Gap above the island at its default spot. */
export const ISLAND_TOP_GAP = 8;
/** Drop the island this close to its default spot and it snaps home. */
export const ISLAND_SNAP_PX = 28;

const contains = (r: Rect, px: number, py: number) =>
  px >= r.x && px < r.x + r.width && py >= r.y && py < r.y + r.height;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * The window bounds for an island of `size` at `anchor`. No anchor, or one on
 * a display that is no longer attached, means the default: top centre of the
 * primary work area. A kept anchor is clamped into its display, so opening the
 * card near an edge never pushes it off screen.
 */
export function placeIsland(
  anchor: IslandAnchor | null,
  size: { width: number; height: number },
  workAreas: Rect[],
  primary: Rect,
): Rect {
  const wa = anchor ? workAreas.find((r) => contains(r, anchor.cx, anchor.y)) : undefined;
  if (!anchor || !wa) {
    return {
      x: Math.round(primary.x + (primary.width - size.width) / 2),
      y: primary.y + ISLAND_TOP_GAP,
      width: size.width,
      height: size.height,
    };
  }
  return {
    x: Math.round(clamp(anchor.cx - size.width / 2, wa.x, wa.x + wa.width - size.width)),
    y: Math.round(clamp(anchor.y, wa.y, wa.y + wa.height - size.height)),
    width: size.width,
    height: size.height,
  };
}

/**
 * Where a drag that ended at `anchor` should leave the island. Close to the
 * top centre of its display it snaps there; on the primary display that is
 * the default spot, returned as null so nothing is stored and the island
 * follows the primary display if it changes.
 */
export function snapIsland(
  anchor: IslandAnchor,
  workAreas: Rect[],
  primary: Rect,
): IslandAnchor | null {
  const wa = workAreas.find((r) => contains(r, anchor.cx, anchor.y)) ?? primary;
  const home = { cx: wa.x + wa.width / 2, y: wa.y + ISLAND_TOP_GAP };
  const near =
    Math.abs(anchor.cx - home.cx) <= ISLAND_SNAP_PX &&
    Math.abs(anchor.y - home.y) <= ISLAND_SNAP_PX;
  if (!near) return { cx: Math.round(anchor.cx), y: Math.round(anchor.y) };
  const isPrimary =
    wa.x === primary.x &&
    wa.y === primary.y &&
    wa.width === primary.width &&
    wa.height === primary.height;
  return isPrimary ? null : home;
}

/** Read the island's saved spot; anything missing or malformed means default. */
export function loadIslandAnchor(file: string): IslandAnchor | null {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<IslandAnchor>;
    return Number.isFinite(s.cx) && Number.isFinite(s.y) ? { cx: s.cx!, y: s.y! } : null;
  } catch {
    return null;
  }
}

/** Save the island's spot; null (the default) removes the file. */
export function saveIslandAnchor(file: string, anchor: IslandAnchor | null): void {
  try {
    if (!anchor) {
      fs.rmSync(file, { force: true });
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(anchor));
  } catch {
    /* best effort */
  }
}
