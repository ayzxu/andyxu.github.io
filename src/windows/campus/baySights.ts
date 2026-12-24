/* baySights — three more of San Francisco's places, made by hand where the
   map has only an outline: the ballpark on the cove and the gate into
   Chinatown, drawn wherever you are (bayFar.ts) like the bridges and the
   landmarks; and Lombard Street's crooked block, by the chunks it's in. */

import type { Works } from './bayBridges';
import type { BayCtx } from './bayCity';
import { beam, block, oblong, rope, tube, turned, walls, type Wear } from './bayForms';
import { LAYER, blend, dim, paint, type Paint, type Sheet, type V2, type V3 } from './bayMesh';
import type { Chunk } from './outskirts';
import { groundAt } from './world';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const on = (a: V2, b: V2, t: number): V2 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const up = ([x, z]: V2, y: number): V3 => [x, y, z];

/* --- The ballpark --------------------------------------------------------------------- */

const BRICK = paint('#9a5642');
const PALE = paint('#d9d2c2');
const GREEN = paint('#22473c');
const SEAT = paint('#2e5a4b');
const STEEL = paint('#2c4a42');

/** Its stands, from the left field pole round behind the plate to the right:
    the front row, and the street wall behind it */
const FRONT: V2[] = [[2656, 23], [2641, 36], [2612, 55], [2595, 73], [2580, 90], [2573.6, 98.5], [2572.8, 104], [2574.7, 111.5], [2580, 117], [2600, 132], [2628, 152], [2643, 160], [2655, 167]];
const BACK: V2[] = [[2654, -37], [2630, -39], [2596, -5], [2563, 28], [2530, 61], [2506, 86], [2492, 101], [2486, 126], [2488, 168], [2514, 194], [2560, 213], [2592, 203], [2634, 184]];
/** the fence round the outfield, left to right */
const FENCE: V2[] = [[2656, 23], [2662, 28], [2684, 48], [2699, 66], [2706, 72], [2711, 90], [2712, 110], [2708, 130], [2690, 146], [2657, 164]];

function ballpark(g: Works) {
  const S = g.walls;
  const y = 3.9;
  // a line three times as fine, its corners eased
  const fine = (line: V2[]): V2[] => {
    const out: V2[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const [p, a, b, q] = [line[Math.max(0, i - 1)], line[i], line[i + 1], line[Math.min(line.length - 1, i + 2)]];
      for (let k = 0; k < 4; k++) {
        const t = k / 4;
        const h = (n: 0 | 1) => 0.5 * (2 * a[n] + (b[n] - p[n]) * t + (2 * p[n] - 5 * a[n] + 4 * b[n] - q[n]) * t * t + (3 * a[n] - p[n] - 3 * b[n] + q[n]) * t * t * t);
        out.push([h(0), h(1)]);
      }
    }
    out.push(line[line.length - 1]);
    return out;
  };
  const front = fine(FRONT);
  const back = BACK.flatMap((p, i) => (i + 1 < BACK.length ? [0, 1, 2, 3].map((k) => on(p, BACK[i + 1], k / 4)) : [p]));
  const n = front.length;
  const row = (t: number) => front.map((p, i) => on(p, back[i], t));
  /** a strip along two lines at their heights, facing up or in to the field */
  const strip = (a: V2[], ya: number, b: V2[], yb: number, colour: (i: number) => Paint, layer: 'smooth' | 'brick' | 'concrete' | 'steel' | 'loft' | 'beaux' = 'smooth', glow = 0) => {
    const l = LAYER[layer];
    let run = 0;
    for (let i = 0; i + 1 < a.length; i++) {
      const d = Math.hypot(a[i + 1][0] - a[i][0], a[i + 1][1] - a[i][1]);
      S.quad(up(a[i + 1], ya), up(a[i], ya), up(b[i], yb), up(b[i + 1], yb), run / l.wide, ya / l.high, (run + d) / l.wide, yb / l.high, colour(i), l.index, glow);
      run += d;
    }
  };
  /** rows of seats, each a step up and back, an aisle every few */
  const seats = (t0: number, y0: number, t1: number, y1: number, steps: number, club = false) => {
    for (let k = 0; k < steps; k++) {
      const [a, b] = [row(lerp(t0, t1, k / steps)), row(lerp(t0, t1, (k + 1) / steps))];
      const [ya, yb] = [lerp(y0, y1, k / steps), lerp(y0, y1, (k + 1) / steps)];
      const c = (i: number): Paint => (i % 4 === 1 ? paint('#a9a79c') : dim(club ? blend(SEAT, paint('#1c3a52'), 0.35) : SEAT, 0.86 + 0.2 * (((i * 7 + k * 13) % 5) / 5)));
      strip(a, ya, a, yb, (i) => dim(c(i), 1.12));
      strip(a, yb, b, yb, (i) => dim(c(i), 0.86));
    }
  };
  /** a fascia across the front of a deck, and its underside back to the wall behind */
  const deck = (t0: number, y0: number, t1: number, y1: number, high: number) => {
    const [a, b] = [row(t0), row(t1)];
    strip(a, y0 - high, a, y0 + 0.9, () => GREEN);
    strip(b, y1 - high - 0.3, a, y0 - high, () => dim(STEEL, 1.2));
  };
  // the wall at the front, and the lower bowl
  strip(front, y - 0.4, front, y + 1.1, () => GREEN);
  seats(0, y + 1.1, 0.5, y + 11, 20);
  // the club level over it, and the boxes: a dark band of glass
  deck(0.4, y + 13.2, 0.58, y + 13.6, 0.8);
  seats(0.4, y + 13.2, 0.54, y + 17, 7, true);
  strip(row(0.5), y + 11, row(0.5), y + 13, () => paint('#4c4a44'));
  strip(row(0.54), y + 17, row(0.54), y + 21, (i) => (i % 2 ? paint('#1f2a2e') : paint('#28363a')), 'smooth', 0.35);
  // the upper deck
  deck(0.47, y + 21.6, 0.62, y + 21.6, 0.9);
  seats(0.47, y + 21.6, 0.84, y + 37, 17);
  // …its back, and the roof along the top of it
  const rear = row(0.86);
  strip([...rear].reverse(), y + 21, [...rear].reverse(), y + 38, () => STEEL, 'steel');
  strip(row(0.76), y + 41.4, row(0.95), y + 42.4, () => paint('#cfd3d0'));
  strip(row(0.95), y + 42.2, row(0.76), y + 41.2, () => paint('#6d7773'));
  strip(row(0.76), y + 40.9, row(0.76), y + 41.5, () => GREEN);
  for (let i = 0; i < n; i += 2) {
    beam(S, up(rear[i], y + 37), up(row(0.78)[i], y + 41.2), 0.35, 0.5, { layer: 'steel', c: STEEL });
    beam(S, up(rear[i], y + 37), up(row(0.94)[i], y + 42.2), 0.35, 0.5, { layer: 'steel', c: STEEL });
  }
  // the brick outside: an arcade at the street, two floors of tall windows, a cornice; the ramps' roof behind it
  const band = (y0: number, y1: number, wear: Wear, outBy = 0) => {
    const o = outBy ? back.map((p, i) => on(front[i], p, 1 + outBy / Math.hypot(p[0] - front[i][0], p[1] - front[i][1]))) : back;
    for (let i = 0; i + 1 < o.length; i++) walls2(S, o[i], o[i + 1], y0, y1, wear);
  };
  band(y - 2, y + 7.6, { layer: 'arcade', c: BRICK, floors: 1 });
  band(y + 7.6, y + 8.4, { layer: 'smooth', c: PALE }, 0.4);
  band(y + 8.4, y + 17.2, { layer: 'loft', c: BRICK, floors: 2 });
  band(y + 17.2, y + 18.2, { layer: 'smooth', c: PALE }, 0.5);
  band(y + 18.2, y + 21, { layer: 'brick', c: BRICK });
  strip(rear, y + 21, back, y + 21, () => paint('#8f938c'), 'concrete');
  // both its ends
  for (const [i, turn] of [[0, false], [n - 1, true]] as [number, boolean][]) {
    const [f, b] = [front[i], back[i]];
    const d = Math.hypot(b[0] - f[0], b[1] - f[1]);
    const [tx, tz] = [(b[0] - f[0]) / d, (b[1] - f[1]) / d];
    const pieces: [V2[], 'brick' | 'steel'][] = [
      [[[0, 0], [0.5, 0], [0.5, 11], [0, 1.1]], 'brick'],
      [[[0.5, 0], [1, 0], [1, 21], [0.5, 21]], 'brick'],
      [[[0.4, 12.4], [0.54, 12.4], [0.54, 17], [0.4, 13.2]], 'steel'],
      [[[0.47, 20.6], [0.86, 20.6], [0.86, 38], [0.84, 37], [0.47, 21.6]], 'steel'],
    ];
    for (const [outline, layer] of pieces) {
      const pts = outline.map(([t, h]) => up(on(f, b, t), y + h));
      if (turn) S.shape(pts.reverse(), -tx, -tz, layer, layer === 'brick' ? BRICK : STEEL);
      else S.shape(pts, tx, tz, layer, layer === 'brick' ? BRICK : STEEL);
    }
  }

  // the outfield: its fence, padded green; bleachers behind it from left to centre
  strip([...FENCE].reverse(), y - 0.3, [...FENCE].reverse(), y + 2.5, () => GREEN);
  strip(FENCE, y - 0.3, FENCE, y + 2.5, () => dim(GREEN, 0.8));
  const mid: V2 = [2585, 103];
  const beyond = (i: number, d: number): V2 => {
    const p = FENCE[i];
    const l = Math.hypot(p[0] - mid[0], p[1] - mid[1]);
    return [p[0] + ((p[0] - mid[0]) / l) * d, p[1] + ((p[1] - mid[1]) / l) * d];
  };
  for (let k = 0; k < 11; k++) {
    const line = (d: number) => [1, 2, 3, 4, 5, 6].map((i) => beyond(i, d)).reverse();
    const [a, b] = [line(3 + k * 1.15), line(3 + (k + 1) * 1.15)];
    const [ya, yb] = [y + 2.6 + k * 0.5, y + 3.1 + k * 0.5];
    strip(a, ya, a, yb, (i) => dim(SEAT, 1 + 0.06 * ((i + k) % 3)));
    strip(a, yb, b, yb, (i) => dim(SEAT, 0.84 + 0.05 * ((i + k) % 3)));
    if (k === 10) {
      strip([...b].reverse(), y - 2, [...b].reverse(), yb + 1, () => BRICK, 'brick');
      strip(b, yb, b, yb + 1, () => GREEN);
    }
  }
  // the scoreboard over centre
  {
    const at: V2 = [2741, 84];
    const [nx, nz] = [mid[0] - at[0], mid[1] - at[1]].map((v) => v / Math.hypot(mid[0] - at[0], mid[1] - at[1])) as V2;
    const [tx, tz]: V2 = [-nz, nx];
    const face = oblong(at[0], at[1], tx, tz, 50, 3.4);
    for (const s of [-19, -7, 7, 19]) block(S, oblong(at[0] + tx * s, at[1] + tz * s, tx, tz, 1.6, 1.6), y - 2, y + 11, { layer: 'steel', c: STEEL });
    block(S, face, y + 11, y + 35, { layer: 'steel', c: STEEL }, { layer: 'smooth', c: STEEL }, true);
    const q = (u: number, h: number, o: number): V3 => [at[0] + tx * u + nx * (1.7 + o), y + h, at[1] + tz * u + nz * (1.7 + o)];
    // (counter-clockwise from the plate: right to left is -t)
    const panel = (u0: number, u1: number, h0: number, h1: number, c: Paint, o: number, glow: number) => S.quad(q(u1, h0, o), q(u0, h0, o), q(u0, h1, o), q(u1, h1, o), 0, 0, 1, 1, c, LAYER.smooth.index, glow);
    const s = 1;
    panel(-24 * s, 24 * s, 12, 33, paint('#10181c'), 0.05, 0.15);
    panel(-9, 23.4, 13, 32.4, paint('#1b3a35'), 0.1, 0.6);
    panel(-23.4, -10, 23, 32.4, paint('#fd5a1e'), 0.1, 0.7);
    panel(-23.4, -10, 13, 22, paint('#1c2a30'), 0.1, 0.5);
    for (let k = 0; k < 6; k++) panel(-22, -11.4, 14 + k * 1.3, 14.7 + k * 1.3, paint('#e8e2cf'), 0.15, 0.7);
    // the letters: a stroke to each side of a tile
    const WORD: [number, number, number, number][][] = [
      [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 1, 0.5], [1, 0.5, 0.55, 0.5]],
      [[0.5, 0, 0.5, 1]],
      [[0, 0, 0.5, 1], [0.5, 1, 1, 0], [0.2, 0.4, 0.8, 0.4]],
      [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]],
      [[0, 1, 1, 1], [0.5, 1, 0.5, 0]],
      [[1, 1, 0, 1], [0, 1, 0, 0.5], [0, 0.5, 1, 0.5], [1, 0.5, 1, 0], [1, 0, 0, 0]],
    ];
    WORD.forEach((strokes, i) => {
      for (const [a, b, c, d] of strokes) {
        const u = (v: number) => 20.6 - i * 4.7 - v * 3.2;
        beam(S, q(u(a), 20 + b * 6, 0.3), q(u(c), 20 + d * 6, 0.3), 0.75, 0.3, { layer: 'smooth', c: paint('#fd6a26'), glow: 0.8 }, true);
      }
    });
    clockFace(S, q(0, 37.4, 0.1), nx, nz, 1.9);
    turned(S, at[0], at[1], [[2.4, y + 35], [2.4, y + 39.4], [0.2, y + 41.5]], 16, { layer: 'smooth', c: GREEN });
  }
  // the bottle, tipped over the left field seats, and the big mitt beside it
  {
    const [bx, bz] = [2697, 28];
    const red = paint('#c22026');
    const line = (t: number): V3 => [bx + t * 0.42 * 16, y + 6 + t * 21.5, bz + t * 0.3 * 16];
    const shape: V2[] = [[0, 2.3], [0.06, 2.6], [0.3, 2.65], [0.42, 2.25], [0.5, 2.5], [0.62, 2.35], [0.78, 1.25], [0.93, 1.05], [0.95, 1.3], [1, 1.25]];
    for (let i = 0; i + 1 < shape.length; i++) tube(S, [line(shape[i][0]), line(shape[i + 1][0])], shape[i][1], 14, i > 2 && i < 5 ? red : i > 6 ? red : paint('#5b2d22'), shape[i + 1][1], 0.15);
    for (const s of [-3, 3]) beam(S, [bx + s, y - 1, bz + s * 0.4], line(0.35), 0.5, 0.5, { layer: 'steel', c: STEEL });
    const leather = paint('#a5713f');
    const [gx, gz] = [2683, 13];
    const palm: V2[] = [[0.2, 0], [2.6, 0.5], [3.4, 2.4], [3.1, 4.4], [1.6, 5.6], [0.1, 5.9]];
    turned(S, gx, gz, palm.map(([r, h]) => [r, y + 7 + h]), 14, { layer: 'smooth', c: leather });
    for (let i = 0; i < 4; i++) {
      const a = -0.8 + i * 0.52;
      rope(S, [[gx + Math.sin(a) * 2.2, y + 11, gz - Math.cos(a) * 0.6], [gx + Math.sin(a) * 4.1, y + 15.6 - Math.abs(i - 1.5) * 0.6, gz - Math.cos(a) * 0.8]], 0.85, 9, dim(leather, 1 - (i % 2) * 0.08), 0.7);
    }
    rope(S, [[gx - 2.6, y + 9.4, gz], [gx - 5, y + 12.4, gz + 0.6]], 0.95, 9, leather, 0.75);
    block(S, oblong(gx, gz, 1, 0, 5, 5), y - 2, y + 7.2, { layer: 'steel', c: STEEL });
  }
  // the wall down right field on the cove: brick, arches through it, a walk along the top
  {
    const wall: V2[] = [[2655, 167], [2690, 149.5], [2716, 136], [2724, 128]];
    const back2 = wall.map(([x, z]): V2 => [x + 4.2, z + 8.2]);
    for (let i = 0; i + 1 < wall.length; i++) {
      walls2(S, wall[i + 1], wall[i], y - 0.4, y + 7.3, { layer: 'brick', c: BRICK });
      walls2(S, back2[i], back2[i + 1], y - 3, y + 6.4, { layer: 'arcade', c: BRICK, floors: 1 });
      strip([wall[i], wall[i + 1]], y + 6.4, [back2[i], back2[i + 1]], y + 6.4, () => paint('#a8a498'), 'concrete');
      strip([wall[i + 1], wall[i]], y + 6.4, [wall[i + 1], wall[i]], y + 7.3, () => BRICK, 'brick');
      const [a, b] = [back2[i], back2[i + 1]];
      for (const h of [6.9, 7.4]) beam(S, up(a, y + h), up(b, y + h), 0.06, 0.06, { layer: 'steel', c: STEEL });
    }
    for (let k = 0; k <= 9; k++) {
      const p = on(wall[0], wall[2], (k + 0.5) / 10);
      if (k % 3 === 0) flagpole(g, p[0] + 2, y + 6.4, p[1] + 4, 9, k % 2 ? '#fd5a1e' : '#f3efe2');
    }
  }
  // the towers at its two corners on King Street: brick, a clock, a steep green roof
  for (const [x, z, high] of [[2497, 104, 33], [2637, -42, 31]] as [number, number, number][]) {
    const [ux, uz] = [Math.SQRT1_2, -Math.SQRT1_2];
    const sq = (w: number) => oblong(x, z, ux, uz, w, w);
    block(S, sq(11), y - 2, y + 8, { layer: 'arcade', c: BRICK, floors: 1 });
    block(S, sq(11.8), y + 8, y + 8.8, { layer: 'smooth', c: PALE });
    block(S, sq(10.4), y + 8.8, y + high - 6, { layer: 'loft', c: BRICK, floors: 4, bays: 2 });
    block(S, sq(11.4), y + high - 6, y + high - 5.2, { layer: 'smooth', c: PALE });
    block(S, sq(9.8), y + high - 5.2, y + high, { layer: 'brick', c: BRICK });
    block(S, sq(11.2), y + high, y + high + 0.7, { layer: 'smooth', c: PALE });
    walls(S, sq(10.6), sq(0.3), y + high + 0.7, y + high + 12, { layer: 'shingles', c: paint('#4f7d6c') });
    for (const [nx, nz] of [[ux, uz], [-ux, -uz], [-uz, ux], [uz, -ux]]) clockFace(S, [x + nx * 5, y + high - 2.6, z + nz * 5], nx, nz, 1.8);
    rope(g.lines, [[x, y + high + 11.8, z], [x, y + high + 19, z]], 0.1, 5, paint('#d8d8d4'), 0.05);
    g.lights.push(x, y + high + 1.2, z, 1, 0.8, 0.5);
  }
  // the lights: six banks up over the top
  for (const i of [2, 11, 20, 28, 37, 46]) {
    const [fx, fz] = row(0.8)[Math.min(i, n - 1)];
    const [bx, bz] = row(0.9)[Math.min(i, n - 1)];
    const d = Math.hypot(mid[0] + 45 - fx, mid[1] - fz);
    const [nx, nz] = [(mid[0] + 45 - fx) / d, (mid[1] - fz) / d];
    const [tx, tz] = [-nz, nx];
    for (const s of [-3.4, 3.4]) {
      rope(g.lines, [[bx + tx * s, y + 36, bz + tz * s], [bx + tx * s * 0.8, y + 57, bz + tz * s * 0.8]], 0.34, 6, STEEL, 0.3);
      for (let k = 0; k < 5; k++) rope(g.lines, [[bx + tx * s, y + 37 + k * 4, bz + tz * s], [bx - tx * s, y + 41 + k * 4, bz - tz * s]], 0.1, 4, STEEL);
    }
    for (let r = 0; r < 4; r++) {
      const h = y + 50 + r * 2.1;
      beam(S, [bx + tx * 7 + nx * 0.4, h, bz + tz * 7 + nz * 0.4], [bx - tx * 7 + nx * 0.4, h, bz - tz * 7 + nz * 0.4], 0.5, 0.3, { layer: 'steel', c: STEEL });
      for (let k = 0; k < 9; k++) {
        const u = -6.4 + k * 1.6;
        const at: V2 = [bx + tx * u + nx * 0.9, bz + tz * u + nz * 0.9];
        block(S, oblong(at[0], at[1], tx, tz, 1.1, 0.5), h - 0.1, h + 1, { layer: 'smooth', c: paint('#e6e6de'), glow: 0.5 });
      }
      g.lights.push(bx + nx * 1.4, h + 0.4, bz + nz * 1.4, 1.5, 1.45, 1.3);
    }
  }
  // the bases, the mound's rubber, the lines
  const [u1, u3]: V2[] = [[0.769, 0.639], [0.642, -0.767]];
  const field = (a: number, b: number): V2 => [mid[0] + u1[0] * a + u3[0] * b, mid[1] + u1[1] * a + u3[1] * b];
  for (const [a, b] of [[27.4, 0], [27.4, 27.4], [0, 27.4]]) block(S, oblong(...field(a, b), u1[0], u1[1], 0.6, 0.6), y - 0.1, y + 0.32, { layer: 'smooth', c: paint('#f6f4ee') });
  for (const pole of [field(94, 0), field(0, 101)]) rope(S, [up(pole, y), up(pole, y + 26)], 0.28, 7, paint('#fd7a2a'));
}

/** One wall from a to b (its outside to the right as you go) */
function walls2(S: Sheet, a: V2, b: V2, y0: number, y1: number, w: Wear) {
  const l = LAYER[w.layer];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.05) return;
  const across = Math.max(1, Math.round(len / l.wide));
  const plain = w.floors === undefined;
  S.quad(up(a, y0), up(b, y0), up(b, y1), up(a, y1), 0, plain ? y0 / l.high : 0, plain ? len / l.wide : across, plain ? y1 / l.high : w.floors!, w.c, l.index, w.glow ?? 0.7);
}

function clockFace(S: Sheet, [x, y, z]: V3, nx: number, nz: number, r: number) {
  const [tx, tz] = [-nz, nx];
  const at = (a: number, k: number, o: number): V3 => [x + tx * Math.cos(a) * r * k + nx * o, y + Math.sin(a) * r * k, z + tz * Math.cos(a) * r * k + nz * o];
  const disc = (k: number, o: number, c: Paint, glow = 0) => {
    for (let i = 0; i < 20; i++) {
      const [a, b] = [(i / 20) * Math.PI * 2, ((i + 1) / 20) * Math.PI * 2];
      S.quad(at(0, 0, o), at(b, k, o), at(a, k, o), at(a, k, o), 0, 0, 1, 1, c, LAYER.smooth.index, glow);
    }
  };
  disc(1.12, 0.05, paint('#3f4a45'));
  disc(1, 0.1, paint('#f6f2e4'), 0.6);
  const ink: Wear = { layer: 'smooth', c: paint('#1f1f22') };
  beam(S, at(2.4, -0.1, 0.18), at(2.4, 0.5, 0.18), 0.1 * r, 0.05, ink);
  beam(S, at(0.5, -0.1, 0.2), at(0.5, 0.8, 0.2), 0.07 * r, 0.05, ink);
}

const flagpole = (g: Works, x: number, y: number, z: number, high: number, colour: string) => {
  rope(g.lines, [[x, y, z], [x, y + high, z]], 0.07, 5, paint('#d8d8d4'), 0.04);
  const c = paint(colour);
  const p: V3[] = [[x, y + high - 1.5, z], [x + 2.3, y + high - 1.6, z + 0.3], [x + 2.3, y + high - 0.2, z + 0.3], [x, y + high, z]];
  g.walls.quad(p[0], p[1], p[2], p[3], 0, 0, 1, 1, c, LAYER.smooth.index);
  g.walls.quad(p[1], p[0], p[3], p[2], 0, 0, 1, 1, c, LAYER.smooth.index);
};

/* --- The Dragon Gate -------------------------------------------------------------------- */

/** Over Grant Avenue at Bush: three ways through, three tiers of green tile */
function dragonGate(g: Works) {
  const S = g.walls;
  const [cx, cz, y] = [1203.9, -1272, GATE_Y];
  // along the avenue, and across it
  const [ax, az]: V2 = [-0.156, -0.9878];
  const [tx, tz]: V2 = [-az, ax];
  const at = (u: number, h: number, v = 0): V3 => [cx + tx * u + ax * v, y + h, cz + tz * u + az * v];
  const flat = (u: number, v = 0): V2 => [cx + tx * u + ax * v, cz + tz * u + az * v];
  const [STONE, TILE, RIDGE, GOLD, RED] = [paint('#b9b3a4'), paint('#2f7d5a'), paint('#3c9a6e'), paint('#d8a83a'), paint('#a83226')];
  const pillar = (u: number, high: number, w = 1.05) => {
    block(S, oblong(...flat(u), tx, tz, w + 0.5, w + 1.5), y - 1.4, y + 0.9, { layer: 'stone', c: dim(STONE, 0.92) });
    block(S, oblong(...flat(u), tx, tz, w, w + 0.35), y + 0.9, y + high, { layer: 'stone', c: STONE });
    block(S, oblong(...flat(u), tx, tz, w + 0.3, w + 0.65), y + high - 0.4, y + high, { layer: 'smooth', c: GOLD });
  };
  for (const s of [-1, 1]) {
    pillar(s * 4.4, 5.4);
    pillar(s * 7.1, 3.9, 0.9);
  }
  /** a tiled roof across the avenue: its eaves turned up at the ends, dragons along its ridge */
  const roof = (u0: number, u1: number, h: number, deep: number, rise: number) => {
    const cuts = 14;
    const lift = (t: number) => 0.75 * Math.abs(2 * t - 1) ** 3.2;
    const line = (v: number, base: number, k: number) => Array.from({ length: cuts + 1 }, (_, i) => at(lerp(u0, u1, i / cuts), base + lift(i / cuts) * k, v));
    for (const s of [1, -1]) {
      const eave = line(s * deep, h, 1);
      const waist = line(s * deep * 0.5, h + rise * 0.36, 0.85);
      const ridge = line(s * 0.12, h + rise, 0.7);
      for (const [lo, hi] of [[eave, waist], [waist, ridge]])
        for (let i = 0; i < cuts; i++) {
          const q: [V3, V3, V3, V3] = [lo[i], lo[i + 1], hi[i + 1], hi[i]];
          const c = i % 2 ? TILE : dim(TILE, 0.88);
          if (s > 0) S.quad(q[1], q[0], q[3], q[2], 0, 0, 0.6, 0.6, c, LAYER.tiles.index);
          else S.quad(q[0], q[1], q[2], q[3], 0, 0, 0.6, 0.6, c, LAYER.tiles.index);
          // under the eaves, red and gold
          if (lo === eave) {
            const [a, b] = [at(lerp(u0, u1, i / cuts), h - 0.32, 0), at(lerp(u0, u1, (i + 1) / cuts), h - 0.32, 0)];
            if (s > 0) S.quad(eave[i], eave[i + 1], b, a, 0, 0, 1, 1, RED, LAYER.brackets.index);
            else S.quad(eave[i + 1], eave[i], a, b, 0, 0, 1, 1, RED, LAYER.brackets.index);
          }
        }
      tube(S, eave, 0.09, 5, GOLD);
    }
    tube(S, line(0, h + rise + 0.08, 0.7), 0.17, 6, RIDGE);
    for (const e of [0, 1]) {
      const [u, dir] = [e ? u1 : u0, e ? 1 : -1];
      tube(S, [at(u - dir * 0.5, h + rise + 0.75), at(u - dir * 0.1, h + rise + 1.25), at(u + dir * 0.25, h + rise + 1.05), at(u + dir * 0.35, h + rise + 1.45)], 0.15, 6, GOLD, 0.05);
      const gable: V3[] = [at(u, h + 0.75, deep), at(u, h + 0.75, -deep), at(u, h + rise + 0.55, 0)];
      if (dir > 0) S.shape([gable[1], gable[0], gable[2]], ax, az, 'smooth', RED);
      else S.shape(gable, -ax, -az, 'smooth', RED);
    }
  };
  // beams between the pillars, painted; the plaque, its four characters in gold
  const lintel = (u0: number, u1: number, h0: number, h1: number, w: number, c: Paint) => {
    const m = (u0 + u1) / 2;
    block(S, oblong(...flat(m), tx, tz, Math.abs(u1 - u0), w), y + h0, y + h1, { layer: 'panel', c }, { layer: 'smooth', c }, true);
  };
  lintel(-4.9, 4.9, 5, 5.6, 0.9, RED);
  lintel(-4.7, 4.7, 5.6, 6.5, 0.6, paint('#2c5f86'));
  for (const s of [-1, 1]) lintel(s * 4.5, s * 7.5, 3.6, 4.5, 0.75, RED);
  roof(-5.7, 5.7, 6.6, 1.9, 1.8);
  for (const s of [-1, 1]) roof(Math.min(s * 4.6, s * 8.1), Math.max(s * 4.6, s * 8.1), 4.6, 1.6, 1.2);
  roof(-2.7, 2.7, 8.6, 1.35, 1.3);
  lintel(-1.7, 1.7, 7.8, 8.5, 0.6, RED);
  const LION = 4.75;
  for (const s of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const u = -1.95 + i * 1.3;
      block(S, oblong(...flat(u, s * 0.38), tx, tz, 0.7, 0.05), y + 5.72, y + 6.4, { layer: 'smooth', c: GOLD });
    }
    // the stone lions, one to each side, facing out down the avenue
    for (const e of [-1, 1]) {
      if (s > 0) continue;
      // (in front of the inner pillars: next door's wall comes nearly to the outer ones)
      const [lx, lz] = flat(e * LION, -1.9);
      block(S, oblong(lx, lz, tx, tz, 1, 1.5), y - 0.3, y + 0.95, { layer: 'stone', c: STONE });
      // (sitting up: haunches, chest and forelegs, a mane of curls, a blunt muzzle)
      const p = (u: number, h: number, v: number): V3 => at(e * LION + u, h, -1.9 + v);
      const ball = (u: number, h: number, v: number, r: number, c = STONE) => turned(S, ...flat(e * LION + u, -1.9 + v), [-1, -0.7, -0.25, 0.25, 0.7, 1].map((k): [number, number] => [Math.max(0.01, r * Math.sqrt(1 - k * k)), y + h + r * k]), 9, { layer: 'smooth', c });
      tube(S, [p(0, 1.15, 0.45), p(0, 1.55, 0.18), p(0, 2.05, -0.1)], 0.4, 9, STONE, 0.32);
      ball(0, 1.7, -0.16, 0.36);
      for (const f of [-1, 1]) {
        ball(f * 0.24, 1.22, 0.34, 0.33, dim(STONE, 0.96));
        tube(S, [p(f * 0.23, 1.8, -0.26), p(f * 0.24, 1.35, -0.42), p(f * 0.24, 0.96, -0.42)], 0.13, 7, STONE, 0.11);
        ball(f * 0.24, 1.03, -0.52, 0.14);
        ball(f * 0.26, 1.04, 0.02, 0.13);
        ball(f * 0.25, 2.62, -0.16, 0.09);
        // (its brow, and an eye in the shade of it)
        ball(f * 0.13, 2.42, -0.55, 0.075);
        ball(f * 0.13, 2.35, -0.59, 0.035, dim(STONE, 0.3));
      }
      ball(0, 2.3, -0.32, 0.33);
      for (let k = 0; k < 11; k++) {
        const a = (k / 11) * Math.PI * 2;
        ball(Math.cos(a) * 0.33, 2.27 + Math.sin(a) * 0.33, -0.16, 0.135, dim(STONE, k % 2 ? 0.86 : 0.93));
      }
      ball(0, 2.24, -0.62, 0.16);
      ball(0, 2.1, -0.57, 0.12, dim(STONE, 0.9));
      ball(0, 2.3, -0.76, 0.05, dim(STONE, 0.6));
      tube(S, [p(0, 1.2, 0.66), p(0, 1.7, 0.74), p(0, 2, 0.56)], 0.1, 6, dim(STONE, 0.9), 0.07);
    }
  }
  for (const u of [-7.1, -4.4, 4.4, 7.1]) g.lights.push(...at(u, 3.4, -0.9), 1, 0.55, 0.25);
}
/** the street's height there: set by the ground when it's built */
const GATE_Y = 25.5;

/* --- Lombard Street ---------------------------------------------------------------------- */

/** The crooked block, from Hyde down to Leavenworth: the middle of its one lane, in the city's metres */
const LANE: V2[] = [
  [-29.1, -2508.7], [-21.1, -2509], [-19, -2509.4], [-17.1, -2510.5], [-16.2, -2511.5], [-10.9, -2517.6], [-9.7, -2518.7], [-8.2, -2519.5], [-6.4, -2519.8], [-4.7, -2519.6], [-3.1, -2519], [-1.6, -2517.9], [0, -2516.1],
  [3.9, -2511.4], [5, -2510.3], [6.4, -2509.5], [7.9, -2509], [9.3, -2509.1], [10.8, -2509.6], [12.1, -2510.5], [13.2, -2511.7], [13.9, -2513.2], [16.3, -2520.3], [17.2, -2521.8], [18.4, -2523], [19.8, -2523.8], [21.5, -2524.3], [23.2, -2524.3], [24.9, -2523.9],
  [26.6, -2523], [27.7, -2521.9], [32.7, -2516], [33.9, -2514.9], [35.3, -2514.1], [36.8, -2513.8], [38.1, -2513.9], [39.3, -2514.3], [40.6, -2515.1], [41.7, -2516.6], [42.6, -2518.7], [45, -2525.1], [45.7, -2526.9], [47.1, -2528.4], [48.7, -2529], [50.5, -2529.3], [52.2, -2529.1], [54, -2528.5], [55.4, -2527.7], [57.1, -2526.1],
  [61.6, -2520.6], [62.8, -2519.5], [64.2, -2518.7], [65.7, -2518.3], [67.4, -2518.3], [68.8, -2518.9], [70.1, -2519.8], [71.1, -2521], [71.8, -2522.3], [74.3, -2529.5], [75, -2531], [75.9, -2532.3], [77.4, -2533.2], [79.3, -2533.6], [81, -2533.6], [82.7, -2533.1], [84.2, -2532.3], [85.5, -2531.1],
  [90.4, -2525.2], [91.6, -2524.1], [93, -2523.3], [94.5, -2522.9], [96.2, -2522.8], [97.8, -2523.3], [99.1, -2524.2], [102.9, -2530.5], [104.4, -2532.1], [106.3, -2532.8], [109.8, -2533.2],
];
/** the middle of the block, between its two rows of houses, and the way down it */
const BLOCK = { x: 43, z: -2521.3, ux: 0.9877, uz: -0.1562 };
const HYDRANGEAS = [paint('#c8628f'), paint('#7c86c9'), paint('#e6e4ea'), paint('#b78fc4'), paint('#d98aa9')];
const LEAVES = [paint('#3e6a33'), paint('#4a7a3a'), paint('#355c30')];

/** Its red brick, its hedges, its steps and its flowers: whatever of them a chunk has */
export function crooked(c: BayCtx, chunk: Chunk) {
  const { dx, dz } = chunk.world.def;
  const mine = (x: number, z: number) => x + dx >= chunk.x0 && x + dx < chunk.x0 + chunk.size && z + dz >= chunk.z0 && z + dz < chunk.z0 + chunk.size;
  if (!mine(-5, -2514) && !mine(60, -2523)) return;
  const S = c.S.walls;
  const y = (x: number, z: number) => groundAt(x + dx, z + dz);
  const at = (x: number, z: number, h: number): V3 => [x + dx, y(x, z) + h, z + dz];
  const some = (x: number, z: number, k: number) => {
    let h = Math.imul(Math.round(x * 10) ^ (k * 7919), 374761393) + Math.imul(Math.round(z * 10), 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  // the lane's own line, a metre and a half at a time
  const line: V2[] = [];
  let left = 0;
  for (let i = 1; i < LANE.length; i++) {
    const d = Math.hypot(LANE[i][0] - LANE[i - 1][0], LANE[i][1] - LANE[i - 1][1]);
    for (; left < d; left += 1.4) line.push(on(LANE[i - 1], LANE[i], left / d));
    left -= d;
  }
  const side = line.map((_, i): V2 => {
    const [a, b] = [line[Math.max(0, i - 2)], line[Math.min(line.length - 1, i + 2)]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
  });
  const off = (i: number, o: number): V2 => [line[i][0] + side[i][0] * o, line[i][1] + side[i][1] * o];
  const clear = (x: number, z: number) => Math.min(...line.map((p) => Math.hypot(p[0] - x, p[1] - z)));
  const across = (x: number, z: number) => -(x - BLOCK.x) * BLOCK.uz + (z - BLOCK.z) * BLOCK.ux;
  const along = (x: number, z: number) => (x - BLOCK.x) * BLOCK.ux + (z - BLOCK.z) * BLOCK.uz;
  const [BRICKS, KERB] = [paint('#c0705a'), paint('#c9c4b6')];
  const W = 2.3;
  for (let i = 0; i + 1 < line.length; i++) {
    if (!mine(...line[i])) continue;
    // brick, laid across the way you're going; a kerb to each side
    for (let k = 0; k < 4; k++) {
      const [o0, o1] = [-W + (k * W) / 2, -W + ((k + 1) * W) / 2];
      S.quad(at(...off(i, o0), 0.1), at(...off(i, o1), 0.1), at(...off(i + 1, o1), 0.1), at(...off(i + 1, o0), 0.1), (i * 1.4) / 2.4, o0 / 2.4, ((i + 1) * 1.4) / 2.4, o1 / 2.4, dim(BRICKS, 0.92 + 0.14 * some(i, k, 1)), LAYER.brick.index);
    }
    for (const s of [1, -1]) {
      const q = (j: number, o: number, h: number) => at(...off(j, s * o), h);
      const [a, b] = s > 0 ? [i, i + 1] : [i + 1, i];
      S.quad(q(b, W, 0.05), q(a, W, 0.05), q(a, W, 0.24), q(b, W, 0.24), 0, 0, 0.4, 0.1, KERB, LAYER.concrete.index);
      S.quad(q(a, W, 0.24), q(a, W + 0.2, 0.24), q(b, W + 0.2, 0.24), q(b, W, 0.24), 0, 0, 0.1, 0.4, KERB, LAYER.concrete.index);
      // the hedge along it, clipped square, where there's a bed to put it round
      const mid = off(i, s * (W + 0.62));
      if (Math.abs(across(...mid)) > 7.3 || Math.abs(along(...mid)) > 62 || clear(...mid) < W + 0.5) continue;
      const [o0, o1, h] = [W + 0.28, W + 0.95, 0.62 + 0.1 * some(i, s, 2)];
      const c0 = dim(LEAVES[i % 3], 0.9 + 0.2 * some(i, s, 3));
      S.quad(q(b, o0, 0.05), q(a, o0, 0.05), q(a, o0, h), q(b, o0, h), 0, 0, 1, 0.5, dim(c0, 0.8), LAYER.leaves.index);
      S.quad(q(a, o1, 0.05), q(b, o1, 0.05), q(b, o1, h), q(a, o1, h), 0, 0, 1, 0.5, dim(c0, 0.8), LAYER.leaves.index);
      S.quad(q(a, o0, h), q(a, o1, h), q(b, o1, h), q(b, o0, h), 0, 0, 0.5, 1, c0, LAYER.leaves.index);
    }
  }
  if (!c.near) return;
  // hydrangeas, bed by bed: each bed mostly the one colour
  for (let u = -58; u < 60; u += 1.05)
    for (let v = -7; v <= 7; v += 1.05) {
      const [ju, jv] = [u + 0.7 * (some(u, v, 4) - 0.5), v + 0.7 * (some(u, v, 5) - 0.5)];
      const [x, z] = [BLOCK.x + BLOCK.ux * ju - BLOCK.uz * jv, BLOCK.z + BLOCK.uz * ju + BLOCK.ux * jv];
      if (!mine(x, z) || clear(x, z) < W + 1.45) continue;
      const r = 0.5 + 0.28 * some(u, v, 6);
      const g = y(x, z);
      const leaf = LEAVES[Math.floor(some(u, v, 7) * 3)];
      turned(S, x + dx, z + dz, [[r * 0.86, g - 0.1], [r * 1.02, g + r * 0.4], [r * 0.9, g + r * 0.82], [r * 0.52, g + r * 1.12], [0.03, g + r * 1.22]], 9, { layer: 'leaves', c: leaf });
      if (some(u, v, 8) < 0.2) continue;
      const bloom = HYDRANGEAS[Math.floor((some(Math.round(ju / 9), Math.round(jv / 7), 9) * 0.8 + some(u, v, 10) * 0.2) * 5)];
      const heads = 9;
      for (let k = 0; k < heads; k++) {
        const a = k * 2.4 + some(u, v, 11) * 6;
        const e = r * 0.92 * Math.sqrt((k + 0.4) / heads);
        const [fx, fz, s] = [x + Math.cos(a) * e, z + Math.sin(a) * e, 0.13 + 0.05 * some(u + k, v, 12)];
        const fy = g + r * (1.24 - 0.62 * (e / r) ** 2.4) - 0.04;
        turned(S, fx + dx, fz + dz, [[s * 0.8, fy - s * 0.35], [s, fy + s * 0.1], [s * 0.72, fy + s * 0.62], [0.01, fy + s * 0.85]], 7, { layer: 'bloom', c: dim(bloom, 0.88 + 0.22 * some(u, v + k, 13)) });
      }
    }
  // the steps down both sides, by the front doors
  const riser = 0.8;
  for (const s of [1, -1])
    for (let u = -60; u < 62; u += riser) {
      const p = (uu: number, v: number): V2 => [BLOCK.x + BLOCK.ux * uu - BLOCK.uz * v, BLOCK.z + BLOCK.uz * uu + BLOCK.ux * v];
      const m = p(u + riser / 2, s * 8.7);
      if (!mine(...m)) continue;
      const [top0, next] = [Math.max(y(...p(u, s * 7.8)), y(...p(u, s * 9.6))) + 0.1, Math.max(y(...p(u + riser, s * 7.8)), y(...p(u + riser, s * 9.6))) + 0.1];
      const q = (uu: number, v: number, h: number): V3 => {
        const [x, z] = p(uu, s * v);
        return [x + dx, h, z + dz];
      };
      const [v0, v1] = s > 0 ? [7.7, 9.7] : [9.7, 7.7];
      S.quad(q(u, v1, top0), q(u + riser, v1, top0), q(u + riser, v0, top0), q(u, v0, top0), 0, 0, riser / 3.66, 2 / 3.66, dim(KERB, 0.94 + 0.1 * some(u, s, 14)), LAYER.walk.index);
      S.quad(q(u + riser, v1, Math.min(next, top0)), q(u + riser, v0, Math.min(next, top0)), q(u + riser, v0, top0), q(u + riser, v1, top0), 0, 0, 0.5, 0.06, dim(KERB, 0.8), LAYER.concrete.index);
    }
}

/** Each one: where it's measured from, and how it's made */
export const SIGHTS: { id: string; at: V2; build(g: Works): void }[] = [
  { id: 'ballpark', at: [2610, 80], build: ballpark },
  { id: 'dragon-gate', at: [1204, -1272], build: dragonGate },
];

/** Whether something the map has at (x, z) is part of one of these */
export const inSight = (x: number, z: number): boolean => {
  // (inside the ballpark's own outline)
  const ring = PARK;
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i];
    const [c, d] = ring[j];
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
};
const PARK: V2[] = [[2484, 100], [2640, -56], [2790, 60], [2770, 130], [2560, 222], [2470, 170]];
