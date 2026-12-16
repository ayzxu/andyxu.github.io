/* The phone home screen: every app lands on screen, none overlap, and the
   dock sits below the grid, from a small phone up to a big one and sideways. */

import { describe, expect, it } from 'vitest';
import { DOCK_IDS, GRID_IDS, phoneLayout } from './phoneLayout';
import { MENU_TOP } from './windowBounds';

const PHONES = [
  { w: 320, h: 568 },
  { w: 375, h: 667 },
  { w: 390, h: 844 },
  { w: 430, h: 932 },
  { w: 844, h: 390 },
];

describe('phoneLayout', () => {
  it('puts four apps across in portrait', () => {
    for (const vp of PHONES.filter((p) => p.h > p.w)) {
      expect(phoneLayout(vp).cols).toBe(4);
    }
  });

  it('shows the hello widget on a tall phone and drops it sideways', () => {
    expect(phoneLayout({ w: 390, h: 844 }).widget).not.toBeNull();
    expect(phoneLayout({ w: 844, h: 390 }).widget).toBeNull();
  });

  for (const vp of PHONES) {
    it(`keeps every tile on screen and apart at ${vp.w}×${vp.h}`, () => {
      const l = phoneLayout(vp);
      const ids = [...GRID_IDS, ...DOCK_IDS];
      const layerH = vp.h - MENU_TOP;
      for (const id of ids) {
        const c = l.centres[id];
        expect(c.x - l.tile / 2).toBeGreaterThanOrEqual(0);
        expect(c.x + l.tile / 2).toBeLessThanOrEqual(vp.w);
        expect(c.y - l.tile / 2).toBeGreaterThanOrEqual(0);
        expect(c.y + l.tile / 2).toBeLessThanOrEqual(layerH);
      }
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = l.centres[ids[i]];
          const b = l.centres[ids[j]];
          const apart = Math.abs(a.x - b.x) >= l.tile || Math.abs(a.y - b.y) >= l.tile;
          expect(apart, `${ids[i]} vs ${ids[j]}`).toBe(true);
        }
      }
      const lowestGrid = Math.max(...GRID_IDS.map((id) => l.centres[id].y));
      expect(lowestGrid + l.tile / 2 + l.label).toBeLessThanOrEqual(l.dock.y);
      if (l.widget) {
        const highestGrid = Math.min(...GRID_IDS.map((id) => l.centres[id].y));
        expect(l.widget.y + l.widget.h).toBeLessThanOrEqual(highestGrid - l.tile / 2);
      }
    });
  }
});
