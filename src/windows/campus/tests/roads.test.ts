/* The roads as they're drawn: rounded ends, no paint across a crossing, twin
   carriageways apart, strips mitred into one ribbon, and a bridge's slab in
   one piece. */
import { describe, expect, it } from 'vitest';
import { dressRoads, type TidyPath } from '../pathsTidy';
import { addPaths, bridgeGeometry, pathGeometry, removePaths } from '../world';
import * as THREE from 'three';

const road = (p: number[], w = 8, more: Partial<TidyPath> = {}): TidyPath => ({ k: 'road', w, p, ...more });

describe('roads, dressed for drawing', () => {
  it('rounds off an end, but not where the chunk cut the road', () => {
    const [a] = dressRoads([road([0, 0, 1000, 0])], (x) => x <= 0.15);
    expect(a.cap).toEqual([false, true]);
  });

  it('notes a crossing where three ways meet, and not where one road carries on as another', () => {
    const [through, side, onward] = dressRoads([road([0, 0, 500, 0, 1000, 0], 10), road([500, 0, 500, 800], 6), road([1000, 0, 2000, 0], 10)]);
    // the side street joins half way along: the crossing reaches the side street's half-width and a little more
    expect(through.joins).toEqual([50, 3.8]);
    expect(side.joins).toEqual([0, 5.8]);
    // end to end with the through road: one road, no crossing
    expect(onward.joins).toBeUndefined();
  });

  it('makes two wide roads drawn into each other two carriageways that clear each other', () => {
    const [a, b, far] = dressRoads([road([0, 0, 2000, 0], 16), road([0, 100, 2000, 100], 16), road([0, 900, 2000, 900], 16)]);
    expect(a.one && b.one).toBe(true);
    expect(a.w).toBeLessThanOrEqual(9.2);
    expect(a.w / 2 + b.w / 2).toBeLessThan(10);
    expect(far.one).toBeUndefined();
    expect(far.w).toBe(16);
  });

  it('leaves walks alone', () => {
    const walk: TidyPath = { k: 'walk', w: 2.6, p: [0, 0, 100, 0] };
    expect(dressRoads([walk, road([0, 50, 100, 50])])[0]).toBe(walk);
  });
});

describe('roads, drawn', () => {
  // far from the campus, on whatever ground is there
  const X = 90000;
  const bend = () => addPaths([{ k: 'road', w: 8, p: [X * 10, 0, X * 10 + 300, 0, X * 10 + 600, 300] }]);

  it('gives each strip its neighbour’s corners round a bend', () => {
    const [strips] = bend();
    try {
      for (let k = 1; k < strips.length; k++) {
        const [a, b] = [strips[k - 1], strips[k]];
        expect(a.mb![0]).toBeCloseTo(b.ma![0], 6);
        expect(a.mb![1]).toBeCloseTo(b.ma![1], 6);
      }
      // a mitre is at least a half-width long, and never runs away
      for (const s of strips) for (const m of [s.ma!, s.mb!]) expect(Math.hypot(...m)).toBeGreaterThanOrEqual(0.999);
      for (const s of strips) for (const m of [s.ma!, s.mb!]) expect(Math.hypot(...m)).toBeLessThanOrEqual(1.5);
      // capped at both ends (nothing cut it), and only there
      expect(strips[0].cap).toBe(1);
      expect(strips[strips.length - 1].cap).toBe(2);
      expect(strips.slice(1, -1).every((s) => !s.cap)).toBe(true);
    } finally {
      removePaths(strips);
    }
  });

  it('draws the ribbon with a crossing-distance for every vertex', () => {
    const [strips] = bend();
    try {
      const palette = { road: new THREE.Color('#444'), walk: new THREE.Color('#bbb'), deck: new THREE.Color('#999') };
      const g = pathGeometry(palette, strips);
      expect(g.getAttribute('aRoad').count).toBe(g.getAttribute('position').count);
      expect(g.getAttribute('aPath').count).toBe(g.getAttribute('position').count);
      const index = Array.from(g.getIndex()!.array);
      expect(Math.max(...index)).toBeLessThan(g.getAttribute('position').count);
    } finally {
      removePaths(strips);
    }
  });

  it('builds a bridge’s slab in one piece: closed at its two ends only', () => {
    const [strips] = addPaths([{ k: 'road', w: 8, b: 1, y: [400, 400], p: [X * 10, 5000, X * 10 + 600, 5000] }]);
    try {
      expect(strips.length).toBeGreaterThan(5);
      expect(strips.every((s) => s.bridge)).toBe(true);
      expect(strips.map((s) => s.ends)).toEqual([1, ...strips.slice(1, -1).map(() => 0), 2]);
      const one = (s: (typeof strips)[number]) => bridgeGeometry([{ ...s }]).getAttribute('position').count;
      // (an end face is one quad: six vertices; the slab, the girder and two barriers each have one)
      expect(one({ ...strips[0], ends: 3 }) - one({ ...strips[0], ends: 1 })).toBe(6 * 4);
    } finally {
      removePaths(strips);
    }
  });
});
