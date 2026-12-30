/**
 * @file island-placement.test.ts
 * @brief Pins where the island sits, opens and snaps across displays.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  ISLAND_TOP_GAP,
  loadIslandAnchor,
  placeIsland,
  saveIslandAnchor,
  snapIsland,
  type Rect,
} from '../window-state';

const primary: Rect = { x: 0, y: 0, width: 1920, height: 1080 };
const right: Rect = { x: 1920, y: 0, width: 1280, height: 1024 };
const both = [primary, right];
const pill = { width: 340, height: 40 };
const card = { width: 460, height: 304 };

describe('placeIsland', () => {
  it('defaults to the top centre of the primary work area', () => {
    expect(placeIsland(null, pill, both, primary)).toEqual({
      x: 790,
      y: ISLAND_TOP_GAP,
      width: 340,
      height: 40,
    });
  });

  it('keeps the pill centred on its anchor as the card opens', () => {
    const a = { cx: 600, y: 300 };
    const p = placeIsland(a, pill, both, primary);
    const c = placeIsland(a, card, both, primary);
    expect(p.x + p.width / 2).toBe(600);
    expect(c.x + c.width / 2).toBe(600);
    expect(c.y).toBe(300);
  });

  it('clamps the card inside the display near an edge', () => {
    const c = placeIsland({ cx: 1900, y: 1060 }, card, both, primary);
    expect(c.x + c.width).toBeLessThanOrEqual(1920);
    expect(c.y + c.height).toBeLessThanOrEqual(1080);
  });

  it('follows an anchor onto a second display', () => {
    const c = placeIsland({ cx: 2500, y: 100 }, pill, both, primary);
    expect(c.x).toBe(2330);
  });

  it('falls back to the default when the anchor display is gone', () => {
    expect(placeIsland({ cx: 2500, y: 100 }, pill, [primary], primary).x).toBe(790);
  });
});

describe('snapIsland', () => {
  it('returns null (the default) when dropped near the primary top centre', () => {
    expect(snapIsland({ cx: 975, y: 20 }, both, primary)).toBeNull();
  });

  it('snaps to the top centre of another display without forgetting the display', () => {
    expect(snapIsland({ cx: 2570, y: 15 }, both, primary)).toEqual({
      cx: 2560,
      y: ISLAND_TOP_GAP,
    });
  });

  it('keeps a spot away from home as dropped', () => {
    expect(snapIsland({ cx: 400.4, y: 700.6 }, both, primary)).toEqual({ cx: 400, y: 701 });
  });
});

describe('island anchor file', () => {
  it('round-trips, and null removes it', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccmon-island-')), 'island.json');
    expect(loadIslandAnchor(file)).toBeNull();
    saveIslandAnchor(file, { cx: 10, y: 20 });
    expect(loadIslandAnchor(file)).toEqual({ cx: 10, y: 20 });
    saveIslandAnchor(file, null);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('treats a malformed file as the default', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccmon-island-')), 'island.json');
    fs.writeFileSync(file, '{"cx":"left"}');
    expect(loadIslandAnchor(file)).toBeNull();
  });
});
