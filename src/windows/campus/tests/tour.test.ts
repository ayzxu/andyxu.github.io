import { describe, expect, it } from 'vitest';
import { TOUR, TOUR_CHESS, placeExists } from '../tour';
import { CHESS_TABLE, LANDMARKS, isFree, viewpointFor } from '../world';
import { WINDOW_META, type StaticWindowId } from '../../../components/windowConfig';

describe("Andy's tour", () => {
  it('keeps every stop: each place is on the map', () => {
    expect(TOUR.length).toBe(6);
    for (const s of TOUR) expect(placeExists(s.place), s.place).toBe(true);
  });

  it('stands somewhere free in sight of each landmark', () => {
    for (const s of TOUR) {
      if (s.place === TOUR_CHESS) {
        expect(CHESS_TABLE).not.toBeNull();
        continue;
      }
      const l = LANDMARKS.find((m) => m.n === s.place)!;
      const v = viewpointFor(l.x, l.z, l.n);
      expect(isFree(v.x, v.z), s.place).toBe(true);
    }
  });

  it('has short captions and opens only real windows', () => {
    for (const s of TOUR) {
      expect(s.caption.length).toBeGreaterThan(20);
      expect(s.caption.length).toBeLessThan(240);
      for (const o of s.open ?? []) expect(WINDOW_META[o.id as StaticWindowId], o.id).toBeDefined();
    }
  });

  it('opens the résumé and the projects somewhere along the way', () => {
    const ids = TOUR.flatMap((s) => (s.open ?? []).map((o) => o.id));
    expect(ids).toContain('resume');
    expect(ids).toContain('projects');
  });
});
