/* bayBridges — San Francisco's great steel, at its true size and place: the
   Golden Gate Bridge, both halves of the Bay Bridge, and Sutro Tower. Each
   stands where the laser found its towers, and its deck runs at the heights
   the laser measured, so the streets the chunks lay over it meet it.

   They're drawn whatever chunks are up (BayFar.tsx): you see them from all
   over the city. In the city's own metres. */

import { beam, block, oblong, top, rope, walls, type Wear } from './bayForms';
import { IRON, paint, type Paint, type Sheet, type V2, type V3 } from './bayMesh';

/** What a landmark's written into: its walls, its ironwork, thin things
    (cables, masts: kept wide enough to see however far off), and its lights
    (x, y, z, and a colour 0–1 each) */
export type Works = { walls: Sheet; iron: Sheet; lines: Sheet; lights: number[] };

/** International Orange, as it stands in the sun */
export const ORANGE = paint('#cf5f3a');
const ORANGE_DEEP = paint('#a94a2e');
const PIER = paint('#b9b3a4');
const SILVER = paint('#a3abad');
const ROAD = paint('#6b6d70');

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** a height read off a list of [how far along, how high] */
const along = (table: V2[], d: number) => {
  let i = 0;
  while (i + 2 < table.length && table[i + 1][0] < d) i++;
  const [a, b] = [table[i], table[i + 1]];
  return lerp(a[1], b[1], Math.max(0, Math.min(1, (d - a[0]) / (b[0] - a[0]))));
};

/** A line to build along: d metres on, o to its right, y up */
type Line = { at(d: number, o: number, y: number): V3; x: number; z: number; ux: number; uz: number };
const lineOf = (x: number, z: number, tx: number, tz: number): Line => {
  const l = Math.hypot(tx - x, tz - z);
  const [ux, uz] = [(tx - x) / l, (tz - z) / l];
  return { x, z, ux, uz, at: (d, o, y) => [x + ux * d - uz * o, y, z + uz * d + ux * o] };
};
const slab = (l: Line, d: number, o: number, long: number, wide: number): V2[] => {
  const [x, , z] = l.at(d, o, 0);
  return oblong(x, z, l.ux, l.uz, long, wide);
};
/** A rectangle with its corners stepped in, twice: the plan of an art deco pier */
const stepped = (l: Line, d: number, o: number, long: number, wide: number, k: number): V2[] => {
  const [a, b] = [long / 2, wide / 2];
  const corner: V2[] = [[a, b - 2 * k], [a - k, b - 2 * k], [a - k, b - k], [a - 2 * k, b - k], [a - 2 * k, b]];
  const pts: V2[] = [];
  pts.push(...corner);
  pts.push(...[...corner].reverse().map(([p, q]): V2 => [-p, q]));
  pts.push(...corner.map(([p, q]): V2 => [-p, -q]));
  pts.push(...[...corner].reverse().map(([p, q]): V2 => [p, -q]));
  return pts.map(([p, q]) => {
    const [x, , z] = l.at(d + p, o + q, 0);
    return [x, z];
  });
};

/** A deck's side truss: chords, posts and a diagonal a panel, from d0 to d1 */
function truss(g: Works, l: Line, d0: number, d1: number, o: number, deck: (d: number) => number, deep: number, panel: number, w: Wear, size = 0.5, sink = 0.4) {
  const n = Math.max(1, Math.round((d1 - d0) / panel));
  const step = (d1 - d0) / n;
  const hi = (k: number) => l.at(d0 + k * step, o, deck(d0 + k * step) - sink);
  const lo = (k: number) => l.at(d0 + k * step, o, deck(d0 + k * step) - deep);
  for (let k = 0; k < n; k += 4) {
    const e = Math.min(n, k + 4);
    beam(g.walls, hi(k), hi(e), size * 1.3, size * 1.8, w);
    beam(g.walls, lo(k), lo(e), size * 1.3, size * 1.6, w);
  }
  for (let k = 0; k <= n; k++) {
    beam(g.walls, lo(k), hi(k), size * 0.8, size * 0.8, w);
    if (k < n) beam(g.walls, k % 2 ? hi(k) : lo(k), k % 2 ? lo(k + 1) : hi(k + 1), size, size, w);
  }
}

/** A deck: its road (just under the one the chunks draw), its edges, its
    underside with the floor beams across */
function deckOf(g: Works, l: Line, d0: number, d1: number, wide: number, deck: (d: number) => number, step: number, road: Paint, edge: Wear, thick = 0.9, beams = true) {
  const n = Math.max(1, Math.round((d1 - d0) / step));
  const s = (d1 - d0) / n;
  const h = wide / 2;
  for (let k = 0; k < n; k++) {
    const [a, b] = [d0 + k * s, d0 + (k + 1) * s];
    const [ya, yb] = [deck(a) - 0.35, deck(b) - 0.35];
    g.walls.quad(l.at(a, -h, ya), l.at(a, h, ya), l.at(b, h, yb), l.at(b, -h, yb), 0, a / 6, wide / 6, b / 6, road, 5);
    g.walls.quad(l.at(b, -h, yb - thick), l.at(b, h, yb - thick), l.at(a, h, ya - thick), l.at(a, -h, ya - thick), 0, 0, wide / 4, s / 4, edge.c, 6);
    g.walls.quad(l.at(a, h, ya - thick), l.at(b, h, yb - thick), l.at(b, h, yb), l.at(a, h, ya), 0, 0, s / 3, thick / 3, edge.c, 6);
    g.walls.quad(l.at(b, -h, yb - thick), l.at(a, -h, ya - thick), l.at(a, -h, ya), l.at(b, -h, yb), 0, 0, s / 3, thick / 3, edge.c, 6);
    if (beams) beam(g.walls, l.at(a, -h, ya - thick - 0.7), l.at(a, h, ya - thick - 0.7), 0.5, 1.4, edge);
  }
}

/** A railing cut out of iron along a deck's side */
function railing(g: Works, l: Line, d0: number, d1: number, o: number, deck: (d: number) => number, c: Paint, high = 1.3) {
  const n = Math.max(1, Math.round((d1 - d0) / 30));
  const s = (d1 - d0) / n;
  for (let k = 0; k < n; k++) {
    const [a, b] = [d0 + k * s, d0 + (k + 1) * s];
    const [ya, yb] = [deck(a) - 0.05, deck(b) - 0.05];
    g.iron.quad(l.at(a, o, ya), l.at(b, o, yb), l.at(b, o, yb + high), l.at(a, o, ya + high), a / 1.2, 0, b / 1.2, 1, c, IRON.rail.index);
  }
}

/** Two cables between two heights, hung `sag` below the straight line, and
    the ropes down from them to the deck */
function hung(g: Works, l: Line, d0: number, y0: number, d1: number, y1: number, sag: number, o: number, r: number, gap: number, deck: (d: number) => number, c: Paint, lights?: { every: number; c: V3; ropes?: V3 }) {
  const y = (d: number) => {
    const t = (d - d0) / (d1 - d0);
    return lerp(y0, y1, t) - 4 * sag * t * (1 - t);
  };
  const n = Math.max(6, Math.round((d1 - d0) / 24));
  for (const side of [-1, 1]) {
    rope(g.lines, Array.from({ length: n + 1 }, (_, i) => l.at(lerp(d0, d1, i / n), side * o, y(lerp(d0, d1, i / n)))), r, 8, c);
    const ropes = Math.floor((d1 - d0) / gap);
    for (let k = 1; k < ropes; k++) {
      const d = d0 + ((d1 - d0) * k) / ropes;
      const [lo, hi] = [deck(d) - 0.4, y(d)];
      if (hi - lo < 1.2) continue;
      rope(g.lines, [l.at(d, side * o, lo), l.at(d, side * o, hi)], 0.07, 3, c);
      // (the ropes on the city's side of the Bay Bridge are strung with lights)
      if (lights?.ropes && side < 0) for (let h = lo + 2; h < hi - 1; h += 5.5) g.lights.push(...l.at(d, side * o, h), ...lights.ropes);
    }
    if (lights) for (let d = d0 + lights.every / 2; d < d1; d += lights.every) g.lights.push(...l.at(d, side * o, y(d) + 0.6), ...lights.c);
  }
}

/* --- The Golden Gate Bridge ----------------------------------------------------------- */

/** from the south tower to the north one */
const GATE = lineOf(-5156.4, -3838.2, -5271.6, -5106.3);
const SPAN = 1273.3;
const SIDE = 343;
/** its road, as measured: m on from the south tower, m above the sea */
const GATE_DECK: V2[] = [[-700, 58.6], [-600, 59.6], [-510, 61], [-343, 64], [-240, 66.6], [-120, 69.8], [0, 73.6], [60, 75.8], [120, 77.8], [240, 80], [360, 81.2], [480, 81.7], [640, 82], [780, 81.6], [960, 80.6], [1080, 78.9], [1200, 76.6], [1273, 75.2], [1380, 73.1], [1500, 70.4], [1616, 67.8], [1740, 64.8], [1860, 63.4], [1960, 62.4]];
export const gateDeck = (d: number) => along(GATE_DECK, d);
const CABLES = 13.7;
const DEEP = 7.6;

function gateTower(g: Works, d: number, south: boolean) {
  const steel: Wear = { layer: 'steel', c: ORANGE };
  const shade: Wear = { layer: 'steel', c: ORANGE_DEEP };
  const l = GATE;
  // the pier, and round the south one its fender, standing in the tide
  const stone: Wear = { layer: 'concrete', c: PIER };
  block(g.walls, stepped(l, d, 0, 27, 50, 2.6), -14, 9, stone);
  block(g.walls, stepped(l, d, 0, 23, 45, 2), 9, 13.4, stone);
  if (south) {
    const oval = (k: number): V2[] =>
      Array.from({ length: 40 }, (_, i) => {
        const a = (i / 40) * Math.PI * 2;
        const [x, , z] = l.at(d + Math.cos(a) * 24 * k, Math.sin(a) * 47 * k, 0);
        return [x, z];
      });
    const [out, inn] = [oval(1), oval(0.83)];
    walls(g.walls, out, out, -14, 5.2, stone);
    walls(g.walls, [...inn].reverse(), [...inn].reverse(), -14, 5.2, stone);
    for (let i = 0; i < 40; i++) {
      const j = (i + 1) % 40;
      const at = ([x, z]: V2): V3 => [x, 5.2, z];
      g.walls.quad(at(inn[i]), at(inn[j]), at(out[j]), at(out[i]), 0, 0, 1, 1, PIER, 5);
    }
  }
  // each leg, in lengths that step in as they go up
  const lengths: [number, number, number, number][] = [
    [13.4, 71, 16.4, 10.2],
    [71, 117, 14.8, 8.7],
    [117, 153, 13, 7.8],
    [153, 186, 11.4, 6.9],
    [186, 217, 9.8, 6.1],
    [217, 223.6, 8.4, 5.2],
  ];
  for (const o of [-CABLES, CABLES]) {
    for (const [y0, y1, long, wide] of lengths) {
      const ring = stepped(l, d, o, long, wide, Math.min(1.05, wide / 7));
      walls(g.walls, ring, ring, y0, y1, steel);
      top(g.walls, ring, y1, steel);
      // (a moulding where each length ends, and the flutes down its broad faces)
      const lip = stepped(l, d, o, long + 0.7, wide + 0.7, Math.min(1.05, wide / 7));
      if (y1 < 220) {
        walls(g.walls, lip, lip, y1 - 2.6, y1 - 0.5, steel);
        top(g.walls, lip, y1 - 0.5, steel);
        top(g.walls, lip, y1 - 2.6, shade, false);
      }
      for (const side of [-1, 1])
        for (const k of [-0.16, 0.16]) beam(g.walls, l.at(d + long * k, o + (side * wide) / 2, y0 + 1), l.at(d + long * k, o + (side * wide) / 2, y1 - 3), 0.7, 0.5, steel);
    }
    // the saddle's housing, where the cable goes over
    block(g.walls, slab(l, d, o, 9.4, 3.4), 223.6, 226.4, steel);
    block(g.walls, slab(l, d, o, 5, 2.2), 226.4, 228.2, steel);
    rope(g.lines, [l.at(d, o, 228), l.at(d, o, 232)], 0.12, 5, ORANGE);
    g.lights.push(...l.at(d, o, 232.4), 1, 0.12, 0.08);
  }
  // the four portals over the road, with their stepped corners and chevroned faces
  const portals: [number, number, number, number][] = [
    [112, 121.5, 11.6, 8.7],
    [149, 157.4, 10.2, 7.8],
    [182, 189.8, 8.8, 6.9],
    [211, 221.6, 7.6, 6.1],
  ];
  for (const [y0, y1, long, wide] of portals) {
    const clear = 2 * CABLES - wide + 0.6;
    block(g.walls, slab(l, d, 0, long, clear), y0, y1, steel);
    top(g.walls, slab(l, d, 0, long, clear), y0, shade, false);
    for (const y of [y0 + 0.7, y1 - 0.7]) block(g.walls, slab(l, d, 0, long + 1, clear), y - 0.6, y + 0.6, steel);
    for (const face of [-1, 1]) {
      for (let k = -5; k <= 5; k++) {
        const o = (k / 5.6) * (clear / 2);
        // (each rib stands out a little further toward the middle)
        const out = (long / 2 + 0.16 + 0.34 * (1 - Math.abs(k) / 6)) * face;
        beam(g.walls, l.at(d + out, o, y0 + 1.3), l.at(d + out, o, y1 - 1.3), 0.95, 0.5, steel);
      }
    }
    for (const side of [-1, 1])
      for (const [w, h] of [[3, 1.5], [1.9, 3.2], [0.9, 5.4]]) {
        const o = side * (clear / 2 - w / 2);
        block(g.walls, slab(l, d, o, long - 0.8, w), y0 - h, y0 + 0.2, steel);
        top(g.walls, slab(l, d, o, long - 0.8, w), y0 - h, shade, false);
      }
  }
  // under the road: struts, and the crosses between them
  const inner = CABLES - 4.6;
  for (const [y0, y1] of [[13.4, 16.4], [38, 41.4], [61, 65.4]]) block(g.walls, slab(l, d, 0, 11, 2 * inner), y0, y1, steel);
  for (const [y0, y1] of [[16.4, 38], [41.4, 61]])
    for (const face of [-4.6, 4.6]) {
      beam(g.walls, l.at(d + face, -inner, y0), l.at(d + face, inner, y1), 1.6, 1.9, steel);
      beam(g.walls, l.at(d + face, inner, y0), l.at(d + face, -inner, y1), 1.6, 1.9, steel);
    }
}

/** The concrete pylons where the bridge comes ashore: a pair, either side of the road */
function pylon(g: Works, d: number, over = 9) {
  const stone: Wear = { layer: 'concrete', c: PIER };
  const y = gateDeck(d);
  for (const s of [-1, 1]) {
    const o = s * 16.4;
    block(g.walls, stepped(GATE, d, o, 13, 7.6, 0.9), -4, y - 9, stone);
    block(g.walls, stepped(GATE, d, o, 11, 6.2, 0.7), y - 9, y + over - 3, stone);
    block(g.walls, stepped(GATE, d, o, 9, 4.8, 0.6), y + over - 3, y + over - 1, stone);
    block(g.walls, stepped(GATE, d, o, 7, 3.4, 0.5), y + over - 1, y + over, stone);
    for (const k of [-2.6, 0, 2.6]) beam(g.walls, GATE.at(d + k, o + s * 3.1, y - 7), GATE.at(d + k, o + s * 3.1, y + over - 4), 0.8, 0.6, stone);
  }
  // (a wall between them, up to the steel)
  block(g.walls, slab(GATE, d, 0, 8, 30), -4, y - DEEP - 0.4, stone);
}
/** …and the great blocks behind them that hold the ends of the cables down */
function anchorage(g: Works, d0: number, d1: number, foot: number) {
  const stone: Wear = { layer: 'concrete', c: PIER };
  const y = Math.min(gateDeck(d0), gateDeck(d1));
  const mid = (d0 + d1) / 2;
  block(g.walls, stepped(GATE, mid, 0, d1 - d0, 36, 1.6), foot, y - 12, stone);
  block(g.walls, stepped(GATE, mid, 0, d1 - d0 - 4, 31, 1.2), y - 12, y - 1.2, stone);
  const n = Math.round((d1 - d0) / 9);
  for (let k = 1; k < n; k++) for (const s of [-1, 1]) beam(g.walls, GATE.at(d0 + ((d1 - d0) * k) / n, s * 15.8, foot + 2), GATE.at(d0 + ((d1 - d0) * k) / n, s * 15.8, y - 2), 1.4, 0.9, stone);
}

function viaduct(g: Works, d0: number, d1: number) {
  const steel: Wear = { layer: 'steel', c: ORANGE };
  truss(g, GATE, d0, d1, -CABLES, gateDeck, DEEP, 7.62, steel);
  truss(g, GATE, d0, d1, CABLES, gateDeck, DEEP, 7.62, steel);
  deckOf(g, GATE, d0, d1, 28.4, gateDeck, 7.62, ROAD, { layer: 'steel', c: ORANGE_DEEP });
  const n = Math.max(1, Math.round((d1 - d0) / 38));
  for (let k = 1; k < n; k++) {
    const d = d0 + ((d1 - d0) * k) / n;
    const y = gateDeck(d) - DEEP;
    // (its feet are wherever the hill is: they go on down into it)
    for (const o of [-1, 1])
      for (const a of [-4, 4]) {
        beam(g.walls, GATE.at(d + a, o * CABLES * 1.18, y - 46), GATE.at(d + a, o * CABLES, y), 1.1, 1.1, steel);
        beam(g.walls, GATE.at(d + a, o * CABLES * 1.18, y - 46), GATE.at(d - a, o * CABLES * 1.09, y - 23), 0.6, 0.6, steel);
        beam(g.walls, GATE.at(d + a, o * CABLES * 1.09, y - 23), GATE.at(d - a, o * CABLES, y), 0.6, 0.6, steel);
      }
    for (const a of [-4, 4]) {
      beam(g.walls, GATE.at(d + a, -CABLES * 1.09, y - 23), GATE.at(d + a, CABLES * 1.09, y - 23), 0.9, 0.9, steel);
      beam(g.walls, GATE.at(d + a, -CABLES * 1.09, y - 23), GATE.at(d + a, CABLES, y), 0.7, 0.7, steel);
      beam(g.walls, GATE.at(d + a, CABLES * 1.09, y - 23), GATE.at(d + a, -CABLES, y), 0.7, 0.7, steel);
    }
  }
}

function goldenGate(g: Works) {
  const steel: Wear = { layer: 'steel', c: ORANGE };
  gateTower(g, 0, true);
  gateTower(g, SPAN, false);
  // the deck hung between them, stiffened by its trusses
  const [from, to] = [-SIDE, SPAN + SIDE];
  for (const o of [-CABLES, CABLES]) truss(g, GATE, from, to, o, gateDeck, DEEP, 7.62, steel);
  deckOf(g, GATE, from, to, 28.4, gateDeck, 7.62, ROAD, { layer: 'steel', c: ORANGE_DEEP });
  // (the bracing under it, that keeps it still in a wind)
  for (let d = from; d < to - 15; d += 15.24) {
    const y = gateDeck(d) - DEEP;
    beam(g.walls, GATE.at(d, -CABLES, y), GATE.at(d + 15.24, CABLES, gateDeck(d + 15.24) - DEEP), 0.5, 0.5, steel);
    beam(g.walls, GATE.at(d, CABLES, y), GATE.at(d, -CABLES, y), 0.6, 0.8, steel);
  }
  const warm: V3 = [1, 0.72, 0.35];
  hung(g, GATE, 0, 227.4, SPAN, 227.4, 227.4 - 86, CABLES, 0.47, 15.24, gateDeck, ORANGE);
  hung(g, GATE, -SIDE, gateDeck(-SIDE) + 2.5, 0, 227.4, 10.4, CABLES, 0.47, 15.24, gateDeck, ORANGE);
  hung(g, GATE, SPAN, 227.4, SPAN + SIDE, gateDeck(SPAN + SIDE) + 2.5, 10.4, CABLES, 0.47, 15.24, gateDeck, ORANGE);
  for (const o of [-CABLES - 0.5, CABLES + 0.5]) railing(g, GATE, -640, 1900, o, gateDeck, ORANGE, 1.35);
  // the lamps along the kerbs
  for (let d = -600, k = 0; d < 1860; d += 22.86, k++) {
    const o = (k % 2 ? 1 : -1) * 10.3;
    const y = gateDeck(d);
    rope(g.lines, [GATE.at(d, o, y - 0.3), GATE.at(d, o, y + 7.6), GATE.at(d, o * 0.88, y + 8.4)], 0.13, 5, ORANGE);
    block(g.walls, slab(GATE, d, o * 0.86, 0.5, 1), y + 8.1, y + 8.45, steel);
    g.lights.push(...GATE.at(d, o * 0.86, y + 8), ...warm);
  }
  // ashore, south: the pylons, and between them the arch over Fort Point
  pylon(g, -SIDE - 2, 8);
  pylon(g, -453, 8);
  pylon(g, SPAN + SIDE + 2, 8);
  pylon(g, 1717, 8);
  anchorage(g, -556, -460, 2);
  anchorage(g, 1624, 1711, 12);
  const [a0, a1] = [-SIDE - 9, -446];
  const rib = (t: number, up: number): V2 => [lerp(a0, a1, t), 21 + up + 4 * (28 - up * 0.4) * t * (1 - t)];
  for (const o of [-CABLES, CABLES]) {
    const N = 14;
    for (let k = 0; k < N; k++) {
      const [p, q] = [k / N, (k + 1) / N];
      const [lo, lo1, hi, hi1] = [rib(p, 0), rib(q, 0), rib(p, 6), rib(q, 6)];
      beam(g.walls, GATE.at(lo[0], o, lo[1]), GATE.at(lo1[0], o, lo1[1]), 1, 1.3, steel);
      beam(g.walls, GATE.at(hi[0], o, hi[1]), GATE.at(hi1[0], o, hi1[1]), 1, 1.3, steel);
      beam(g.walls, GATE.at(lo[0], o, lo[1]), GATE.at(hi[0], o, hi[1]), 0.6, 0.6, steel);
      beam(g.walls, GATE.at(k % 2 ? lo[0] : hi[0], o, k % 2 ? lo[1] : hi[1]), GATE.at(k % 2 ? hi1[0] : lo1[0], o, k % 2 ? hi1[1] : lo1[1]), 0.6, 0.6, steel);
      if (k) beam(g.walls, GATE.at(hi[0], o, hi[1]), GATE.at(hi[0], o, gateDeck(hi[0]) - DEEP), 0.8, 0.8, steel);
      if (o < 0) beam(g.walls, GATE.at(lo[0], -CABLES, lo[1]), GATE.at(lo[0], CABLES, lo[1]), 0.6, 0.6, steel);
    }
    truss(g, GATE, a1, a0, o, gateDeck, DEEP, 7.62, steel);
    rope(g.lines, [GATE.at(-SIDE, o, gateDeck(-SIDE) + 2.5), GATE.at(-470, o * 1.02, 57)], 0.47, 8, ORANGE);
  }
  deckOf(g, GATE, -560, a0 + 12, 28.4, gateDeck, 7.62, ROAD, { layer: 'steel', c: ORANGE_DEEP });
  // …and the steel trestles that carry it on to the hills either side
  viaduct(g, -652, -556);
  deckOf(g, GATE, SPAN + SIDE, 1724, 28.4, gateDeck, 7.62, ROAD, { layer: 'steel', c: ORANGE_DEEP });
  viaduct(g, 1722, 1880);
}

/* --- The Bay Bridge ------------------------------------------------------------------- */

/** the west crossing: from its first tower off the Embarcadero to its last, at Yerba Buena */
const WEST = lineOf(2946.2, -1266.4, 4348.3, -2912.1);
const WEST_DECK: V2[] = [[-787, 42.4], [-647, 46], [-527, 49.4], [-417, 53.4], [-307, 57], [-197, 59.6], [-87, 62.2], [23, 65.4], [133, 69.4], [243, 72.6], [353, 74.6], [463, 76], [573, 77.2], [683, 78.2], [793, 79], [1453, 79], [1563, 78], [1673, 76.2], [1783, 74.2], [1893, 72.2], [2003, 69.8], [2113, 66.5], [2223, 63.2], [2333, 60.2], [2443, 58], [2553, 55]];
const westDeck = (d: number) => along(WEST_DECK, d);
const TOWERS: V2[] = [[0, 143], [704.5, 158], [1459.5, 158], [2162, 144]];
const HALF = 10.05;

function westTower(g: Works, d: number, high: number) {
  const steel: Wear = { layer: 'steel', c: SILVER };
  const y = westDeck(d);
  block(g.walls, stepped(WEST, d, 0, 20, 40, 2.4), -14, 9, { layer: 'concrete', c: PIER });
  for (const s of [-1, 1]) {
    // (they lean in a little on the way up)
    const ring = (o: number, long: number, wide: number) => stepped(WEST, d, s * o, long, wide, wide / 5.5);
    walls(g.walls, ring(HALF + 3.4, 9.6, 6.8), ring(HALF + 1.5, 7.6, 5.2), 9, y, steel);
    walls(g.walls, ring(HALF + 1.5, 7.6, 5.2), ring(HALF + 0.2, 5.8, 3.9), y, high, steel);
    top(g.walls, ring(HALF + 0.2, 5.8, 3.9), high, steel);
    block(g.walls, slab(WEST, d, s * HALF, 7.4, 2), high, high + 2, steel);
    g.lights.push(...WEST.at(d, s * HALF, high + 3), 1, 0.12, 0.08);
  }
  const at = (h: number) => (h < y ? lerp(HALF + 3.4, HALF + 1.5, (h - 9) / (y - 9)) : lerp(HALF + 1.5, HALF + 0.2, (h - y) / (high - y)));
  const panels: V2[] = [[10, lerp(10, y - 11, 0.5)], [lerp(10, y - 11, 0.5), y - 11], [y + 7, lerp(y + 7, high - 2, 0.52)], [lerp(y + 7, high - 2, 0.52), high - 2]];
  for (const [lo, hi] of panels)
    for (const face of [-2.4, 2.4]) {
      const [a, b] = [at(lo) - 1.6, at(hi) - 1.6];
      beam(g.walls, WEST.at(d + face, -a, lo), WEST.at(d + face, b, hi), 1.3, 1.7, steel);
      beam(g.walls, WEST.at(d + face, a, lo), WEST.at(d + face, -b, hi), 1.3, 1.7, steel);
      for (const [h, w] of [[lo, a], [hi, b]]) beam(g.walls, WEST.at(d + face, -w, h), WEST.at(d + face, w, h), 1.5, 2.4, steel);
    }
}

function westCrossing(g: Works) {
  const steel: Wear = { layer: 'steel', c: SILVER };
  for (const [d, h] of TOWERS) westTower(g, d, h);
  const [from, to] = [-354, 2516];
  const deep = 10;
  for (const o of [-HALF, HALF]) truss(g, WEST, from, to, o, westDeck, deep, 9.2, steel, 0.6);
  deckOf(g, WEST, from, to, 19.6, westDeck, 9.2, ROAD, steel, 0.8);
  // (and the one below it, going the other way)
  deckOf(g, WEST, from, to, 19.2, (d) => westDeck(d) - 6.8, 9.2, ROAD, steel, 0.7);
  const white: V3 = [0.86, 0.93, 1];
  const lit = { every: 24, c: [1, 0.86, 0.62] as V3, ropes: white };
  const hang = (d0: number, y0: number, d1: number, y1: number, sag: number) => hung(g, WEST, d0, y0, d1, y1, sag, HALF, 0.4, 9.2, westDeck, SILVER, lit);
  hang(-354, westDeck(-354) + 3, 0, 143, 17.6);
  hang(0, 143, 704.5, 158, 66);
  hang(704.5, 158, 1058, westDeck(1058) + 3, 17.6);
  hang(1106, westDeck(1106) + 3, 1459.5, 158, 17.6);
  hang(1459.5, 158, 2162, 144, 66);
  hang(2162, 144, 2516, westDeck(2516) + 3, 17.6);
  // the anchorage between its two halves: a block of concrete as tall as the road
  const stone: Wear = { layer: 'concrete', c: paint('#aba698') };
  block(g.walls, stepped(WEST, 1082, 0, 62, 34, 3), -14, 24, stone);
  block(g.walls, stepped(WEST, 1082, 0, 54, 28, 2.4), 24, 60, stone);
  block(g.walls, stepped(WEST, 1082, 0, 48, 25, 2), 60, westDeck(1082) + 1.2, stone);
  for (const k of [-18, -9, 0, 9, 18]) for (const s of [-1, 1]) beam(g.walls, WEST.at(1082 + k, s * 14, 27), WEST.at(1082 + k, s * 14, 72), 2.4, 1.2, stone);
  // ashore: up from Rincon Hill on its columns
  for (const [d, o] of [[-354, 0], [2516, 0]]) block(g.walls, stepped(WEST, d, o, 14, 27, 1.8), -6, westDeck(d) + 1, stone);
  const ramp: [V3, V3][] = [];
  const pts: V3[] = [-354, -420, -500, -600, -700, -787].map((d) => WEST.at(d, -24 * ((-354 - d) / 433) ** 2, westDeck(d)));
  for (let i = 0; i + 1 < pts.length; i++) ramp.push([pts[i], pts[i + 1]]);
  for (const [a, b] of ramp) {
    const l = lineOf(a[0], a[2], b[0], b[2]);
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const y = (d: number) => lerp(a[1], b[1], d / len);
    deckOf(g, l, 0, len, 19.6, y, 12, ROAD, steel, 1);
    deckOf(g, l, 0, len, 19.2, (d) => y(d) - 6.8, 12, ROAD, steel, 1);
    for (const o of [-HALF, HALF]) truss(g, l, 0, len, o, y, deep, 9.2, steel, 0.6);
    for (const o of [-8, 8]) block(g.walls, slab(l, len / 2, o, 2.4, 3), -4, y(len / 2) - deep, stone);
  }
}

/** The new east crossing: a white tower, one cable looped under both decks, then the skyway to Oakland */
function eastCrossing(g: Works) {
  const white = paint('#e4e5e1');
  const deckC: Wear = { layer: 'concrete', c: paint('#cfcfc8') };
  const north: V2[] = [[5091, -3757], [5145, -3802], [5208, -3849], [5723, -4216], [5786, -4253], [5851, -4286], [5918, -4314], [5987, -4337], [6057, -4355], [7540, -4629], [7829, -4675], [8190, -4713], [8632, -4779]].map(([x, z]) => [x, z]);
  const south: V2[] = [[5101, -3815], [5154, -3859], [5637, -4208], [5697, -4249], [5760, -4286], [5825, -4320], [5891, -4348], [5960, -4372], [6030, -4392], [6101, -4407], [7586, -4679], [7873, -4721], [8017, -4737], [8462, -4783]].map(([x, z]) => [x, z]);
  // (the map has the two the other way about: the north deck is the one further up it)
  const level = (x: number) => (x < 5350 ? 57 - (5350 - x) * -0.004 : x < 6000 ? lerp(57, 47, (x - 5350) / 650) : lerp(47, 6, (x - 6000) / 2500));
  const run = (pts: V2[], o: number) => {
    let to = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const l = lineOf(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      const y = (d: number) => level(pts[i][0] + l.ux * d);
      // a box of a deck, narrower below
      const n = Math.max(1, Math.round(len / 60));
      for (let k = 0; k < n; k++) {
        const [a, b] = [(k * len) / n, ((k + 1) * len) / n];
        const [ya, yb] = [y(a) - 0.35, y(b) - 0.35];
        const [w, v, h] = [12.4 + 0 * o, 6.5, 5.4];
        g.walls.quad(l.at(a, -w, ya), l.at(a, w, ya), l.at(b, w, yb), l.at(b, -w, yb), 0, a / 6, 4, b / 6, ROAD, 5);
        g.walls.quad(l.at(a, v, ya - h), l.at(b, v, yb - h), l.at(b, w, yb), l.at(a, w, ya), 0, 0, 12, 1.5, deckC.c, 5);
        g.walls.quad(l.at(b, -v, yb - h), l.at(a, -v, ya - h), l.at(a, -w, ya), l.at(b, -w, yb), 0, 0, 12, 1.5, deckC.c, 5);
        g.walls.quad(l.at(b, -v, yb - h), l.at(b, v, yb - h), l.at(a, v, ya - h), l.at(a, -v, ya - h), 0, 0, 4, 12, deckC.c, 5);
      }
      for (let d = to; d < len; d += 1) {
        to = 0;
        const x = pts[i][0] + l.ux * d;
        if (x < 5700) continue;
        // its columns, one every 140 m
        const top = y(d) - 5.4;
        block(g.walls, slab(l, d, 0, 5, 8), -14, top, deckC);
        to = d + 140 - len;
        d += 139;
        if (d + 1 < len) to = 0;
      }
      for (let d = 20; d < len; d += 45) g.lights.push(...l.at(d, 0, y(d) + 9), 1, 0.95, 0.85);
    }
  };
  run(north, 1);
  run(south, -1);
  // the tower: four shafts close together, tied across, tapering
  const l = lineOf(5208, -3890, 5723, -4247);
  const [tx, tz] = [5350.2, -3976];
  const d = (tx - l.x) * l.ux + (tz - l.z) * l.uz;
  const o = -(tx - l.x) * l.uz + (tz - l.z) * l.ux;
  block(g.walls, stepped(l, d, o, 24, 20, 2), -14, 8, deckC);
  const shine: Wear = { layer: 'smooth', c: white };
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const ring = (k: number): V2[] => slab(l, d + a * (0.9 + 2.2 * k), o + b * (0.9 + 1.9 * k), 4.2 * k, 3.6 * k);
      walls(g.walls, ring(1), ring(0.62), 8, 158, shine);
      top(g.walls, ring(0.62), 158, shine);
    }
  for (let y = 16; y < 155; y += 9) block(g.walls, slab(l, d, o, 3.6, 3), y, y + 3, { layer: 'smooth', c: paint('#c9ccc9') });
  block(g.walls, slab(l, d, o, 8, 7), 157, 160.5, shine);
  g.lights.push(...l.at(d, o, 162), 1, 0.12, 0.08);
  // the cable: out from the top to the decks' outer edges
  for (const side of [-1, 1])
    for (const [reach, sag] of [[385, 34], [-180, 9]]) {
      const N = 22;
      const p = (t: number): V3 => {
        const at = d + reach * t;
        const x = l.x + l.ux * at;
        return l.at(at, o + side * lerp(0.6, 46, Math.min(1, t * 1.5) ** 0.8), lerp(159, level(x) + 1.2, t) - 4 * sag * t * (1 - t));
      };
      rope(g.lines, Array.from({ length: N + 1 }, (_, i) => p(i / N)), 0.4, 8, white);
      const ropes = Math.round(Math.abs(reach) / 10);
      for (let k = 1; k < ropes; k++) {
        const q = p(k / ropes);
        const x = q[0];
        const foot = l.at(d + (reach * k) / ropes, o + side * 46, level(x) - 0.6);
        if (q[1] - foot[1] > 2) rope(g.lines, [foot, q], 0.06, 3, white);
      }
    }
}

/* --- Sutro Tower ---------------------------------------------------------------------- */

function sutro(g: Works) {
  const [cx, cz, foot] = [-2948, 2660, 254];
  const RED = paint('#b8402b');
  const WHITE = paint('#e8e5df');
  // how far out its three legs stand, up its height
  const out: V2[] = [[0, 26.5], [56, 20.5], [116, 13.8], [170, 10.6], [184, 10.6], [232, 17.4]];
  const angle = (k: number) => Math.PI + (k * 2 * Math.PI) / 3;
  const leg = (k: number, h: number): V3 => {
    const r = along(out, h);
    return [cx + r * Math.cos(angle(k)), foot + h, cz + r * Math.sin(angle(k))];
  };
  const tint = (h: number) => (Math.floor(h / 33.1) % 2 ? WHITE : RED);
  const levels = [0, 28, 56, 86, 116, 143, 170, 184, 208, 232];
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i + 1 < levels.length; i++) {
      const [a, b] = [levels[i], levels[i + 1]];
      const parts = 3;
      for (let q = 0; q < parts; q++) {
        const [h0, h1] = [lerp(a, b, q / parts), lerp(a, b, (q + 1) / parts)];
        const w = lerp(2.9, 1.7, h0 / 232);
        rope(g.lines, [leg(k, h0), leg(k, h1)], w / 2, 6, tint((h0 + h1) / 2));
      }
      // the bracing between this leg and the next
      const n = (k + 1) % 3;
      const w = i > 5 ? 0.42 : 0.55;
      if (i) rope(g.lines, [leg(k, a), leg(n, a)], w * 0.9, 5, tint(a));
      rope(g.lines, [leg(k, a), leg(n, b)], w * 0.42, 4, tint((a + b) / 2));
      rope(g.lines, [leg(n, a), leg(k, b)], w * 0.42, 4, tint((a + b) / 2));
    }
    const n = (k + 1) % 3;
    // the belts, two deep, that you see from below as decks
    for (const h of [56, 116, 170, 184, 232]) {
      for (const up of [0, 4.2]) beam(g.walls, [leg(k, h)[0], foot + h + up, leg(k, h)[2]], [leg(n, h)[0], foot + h + up, leg(n, h)[2]], 1.3, 1.1, { layer: 'steel', c: tint(h) });
      for (let q = 0; q < 6; q++) {
        const at = (t: number, up: number): V3 => {
          const [p, r] = [leg(k, h), leg(n, h)];
          return [lerp(p[0], r[0], t), foot + h + up, lerp(p[2], r[2], t)];
        };
        beam(g.walls, at(q / 6, q % 2 ? 4.2 : 0), at((q + 1) / 6, q % 2 ? 0 : 4.2), 0.4, 0.4, { layer: 'steel', c: tint(h) });
      }
    }
    // the masts on top, banded
    const [x, , z] = leg(k, 232);
    const high = [297, 292, 288][k];
    for (let h = 232; h < high; h += 11) rope(g.lines, [[x, foot + h, z], [x, foot + Math.min(high, h + 11), z]], h < 262 ? 1.1 : h < 280 ? 0.75 : 0.35, 6, Math.round((h - 232) / 11) % 2 ? WHITE : RED);
    g.lights.push(x, foot + high + 1, z, 1, 0.1, 0.06, x, foot + 233, z, 1, 0.1, 0.06, ...leg(k, 116), 1, 0.1, 0.06);
  }
  const deck = [0, 1, 2].map((k): V2 => [leg(k, 232)[0], leg(k, 232)[2]]);
  block(g.walls, deck, foot + 231.6, foot + 232.4, { layer: 'steel', c: paint('#8d8f8e') });
}

/** Each one: where it's measured from, and how it's made */
export const GRAND_BRIDGES: { id: string; at: V2; build(g: Works): void }[] = [
  { id: 'gate', at: [-5210, -4470], build: goldenGate },
  { id: 'west', at: [3650, -2090], build: westCrossing },
  { id: 'east', at: [6500, -4300], build: eastCrossing },
  { id: 'sutro', at: [-2948, 2660], build: sutro },
];

/** Whether something the map has at (x, z) is part of one of these: a
    tower, a pylon, an anchorage. (It's drawn here instead.) */
export function inBridge(x: number, z: number): boolean {
  const along = (l: Line): V2 => [(x - l.x) * l.ux + (z - l.z) * l.uz, -(x - l.x) * l.uz + (z - l.z) * l.ux];
  const [d, o] = along(GATE);
  if (d > -575 && d < 1735 && Math.abs(o) < 24) return true;
  const [e, p] = along(WEST);
  if (Math.abs(p) < 30 && [0, 704.5, 1082, 1459.5, 2162].some((t) => Math.abs(e - t) < 45)) return true;
  return Math.hypot(x - 5350, z + 3976) < 22;
}
