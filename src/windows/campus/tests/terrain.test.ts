import { describe, expect, it } from 'vitest';
import raw from '../../../data/campus.json';
import { feetOn, foldAngle, smoothTerrain } from '../terrain';
import { inPark } from '../skatepark';
import { floorAt, groundAt, PITCHES } from '../world';

const tiles = (() => {
  const t = raw.terrain;
  const bin = atob(t.dm);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { heights: Float32Array.from(new Int16Array(bytes.buffer), (v) => v / 10), cols: t.cols, rows: t.rows, cell: t.cell, x0: t.x0, z0: t.z0 };
})();

/** a little deterministic noise */
function noise(n: number) {
  let s = 12345;
  return Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff - 0.5;
  });
}

describe('smoothTerrain', () => {
  it('samples k times finer, keeping the corners of the grid', () => {
    const g = smoothTerrain(new Float32Array(4 * 3), 4, 3, 2);
    expect(g.cols).toBe(7);
    expect(g.rows).toBe(5);
    expect(g.heights.length).toBe(35);
  });

  it('leaves a straight slope exactly as it was, edges included', () => {
    const cols = 6;
    const rows = 5;
    const plane = (x: number, z: number) => 3 + 0.4 * x - 0.25 * z;
    const src = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) src[r * cols + c] = plane(c, r);
    const g = smoothTerrain(src, cols, rows, 4);
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) expect(g.heights[r * g.cols + c]).toBeCloseTo(plane(c / 4, r / 4), 4);
  });

  it('never overshoots the heights it was given', () => {
    // a cliff: the worst case for a spline that rings
    const cols = 12;
    const src = new Float32Array(cols * 2);
    for (let c = 0; c < cols; c++) src[c] = src[cols + c] = c < 6 ? 0 : 10;
    const g = smoothTerrain(src, cols, 2, 4);
    for (const h of g.heights) {
      expect(h).toBeGreaterThanOrEqual(-1e-4);
      expect(h).toBeLessThanOrEqual(10 + 1e-4);
    }
  });

  it('takes out post-to-post noise', () => {
    const cols = 40;
    const rows = 40;
    const n = noise(cols * rows);
    const src = Float32Array.from(n, (v, i) => 20 + 0.05 * (i % cols) + v);
    const g = smoothTerrain(src, cols, rows, 2);
    expect(foldAngle(g, 4, 0.99)).toBeLessThan(foldAngle({ heights: src, cols, rows }, 8, 0.99) / 3);
  });
});

describe('the campus ground', () => {
  const smooth = smoothTerrain(tiles.heights, tiles.cols, tiles.rows, 2);

  it('folds far less than the raw tiles', () => {
    const before = foldAngle(tiles, tiles.cell, 0.99);
    const after = foldAngle(smooth, tiles.cell / 2, 0.99);
    expect(before).toBeGreaterThan(15);
    expect(after).toBeLessThan(6);
    expect(foldAngle(smooth, tiles.cell / 2, 0.9)).toBeLessThan(2.5);
  });

  it('keeps the hills where they were: within a metre almost everywhere', () => {
    const off: number[] = [];
    for (let r = 0; r < tiles.rows; r++)
      for (let c = 0; c < tiles.cols; c++) off.push(Math.abs(smooth.heights[r * 2 * smooth.cols + c * 2] - tiles.heights[r * tiles.cols + c]));
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length * 0.5)]).toBeLessThan(0.3);
    expect(off[Math.floor(off.length * 0.99)]).toBeLessThan(2);
  });

  it('is continuous underfoot: no step between two points 10 cm apart', () => {
    let worst = 0;
    for (let x = -600; x < 600; x += 7.3)
      // (the skate park's bowl is steeper than any bank, and meant to be: skatepark.test.ts)
      for (let z = -400; z < 500; z += 6.1) if (!inPark(x, z, 0.2)) worst = Math.max(worst, Math.abs(groundAt(x + 0.1, z) - groundAt(x, z)), Math.abs(groundAt(x, z + 0.1) - groundAt(x, z)));
    // the steepest banks run about 1 in 1
    expect(worst).toBeLessThan(0.15);
  });

  it('is still level under the pitches', () => {
    for (const p of PITCHES) {
      if (p.kind === 'baseball') continue;
      const h: number[] = [];
      for (const [u, v] of [
        [0, 0],
        [0.4, 0.4],
        [-0.4, 0.4],
        [0.4, -0.4],
        [-0.4, -0.4],
      ])
        h.push(groundAt(p.x + p.ux * u * p.len - p.uz * v * p.wid, p.z + p.uz * u * p.len + p.ux * v * p.wid));
      expect(Math.max(...h) - Math.min(...h)).toBeLessThan(0.02);
    }
  });
});

describe('feet on the floor', () => {
  it('never sink into a slope, running up or down it', () => {
    // sprinting (12.5 m/s) up and down the steepest stretch of a line across campus
    let worst = 0;
    for (const dir of [1, -1]) {
      let x = dir > 0 ? -500 : 500;
      let y = floorAt(x, 60).y;
      for (let i = 0; i < 60 * 80; i++) {
        x += (dir * 12.5) / 60;
        const floor = floorAt(x, 60, y).y;
        if (y - floor > 0.5) y = floor; // off an edge: a fall, which the game handles apart
        y = feetOn(y, floor, 1 / 60);
        worst = Math.max(worst, floor - y);
      }
    }
    expect(worst).toBe(0);
  });

  it('eases down a step, and follows a slope down without floating', () => {
    expect(feetOn(10.1, 10, 1 / 60)).toBe(10);
    const step = feetOn(10.4, 10, 1 / 60);
    expect(step).toBeLessThan(10.4);
    expect(step).toBeGreaterThan(10);
  });
});
