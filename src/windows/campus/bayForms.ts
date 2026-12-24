/* bayForms — shapes for San Francisco's landmarks (bayBridges.ts,
   bayIcons.ts, baySights.ts), written into the same sheets as its houses:
   walls between two rings, turned columns and domes, beams, tubes, stairs.

   Rings run as a building's outline does here: clockwise on a map with
   north up reversed (x east, z south), so a wall's normal faces out. */

import { LAYER, dim, type Layer, type Paint, type Sheet, type V2, type V3 } from './bayMesh';

/** A circle's ring, `n` a side; `from` turns it (rad) */
export const round = (x: number, z: number, r: number, n: number, from = 0): V2[] => Array.from({ length: n }, (_, i) => [x + r * Math.cos(from + (i * 2 * Math.PI) / n), z + r * Math.sin(from + (i * 2 * Math.PI) / n)]);

/** A rectangle's ring: `l` along (ux, uz) and `w` across it, about (x, z) */
export const oblong = (x: number, z: number, ux: number, uz: number, l: number, w: number): V2[] => {
  const [a, b] = [l / 2, w / 2];
  const at = (u: number, v: number): V2 => [x + ux * u - uz * v, z + uz * u + ux * v];
  return [at(a, -b), at(a, b), at(-a, b), at(-a, -b)];
};

/** A ring drawn in (or out) toward a point */
export const scaled = (ring: V2[], x: number, z: number, k: number): V2[] => ring.map(([a, b]) => [x + (a - x) * k, z + (b - z) * k]);

/** How brightly a wall's windows are lit after dark, if it doesn't say (a wall with no glass in it has none to light) */
const LIT = 0.7;
export type Wear = { layer: Layer; c: Paint; /** a module's: how many floors up and bays across (else by its own size) */ floors?: number; bays?: number; glow?: number; seed?: number; low?: number };

/** Walls between one ring at y0 and another (as many corners) at y1 */
export function walls(S: Sheet, lo: V2[], hi: V2[], y0: number, y1: number, w: Wear) {
  const l = LAYER[w.layer];
  const n = lo.length;
  let run = 0;
  for (let i = 0; i < n; i++) {
    const [a, b, a1, b1] = [lo[i], lo[(i + 1) % n], hi[i], hi[(i + 1) % n]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const top = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
    if (len < 0.02 && top < 0.02) continue;
    const across = w.bays ?? (w.floors ? Math.max(1, Math.round(Math.max(len, top) / l.wide)) : Math.max(len, top) / l.wide);
    const up = w.floors ?? (y1 - y0) / l.high;
    const u = w.floors || w.bays ? 0 : -run / l.wide;
    S.quad([b[0], y0, b[1]], [a[0], y0, a[1]], [a1[0], y1, a1[1]], [b1[0], y1, b1[1]], u - across, w.floors ? 0 : y0 / l.high, u, w.floors ? up : y1 / l.high, w.c, l.index, w.glow ?? LIT, (w.seed ?? 0) + i * 7, w.low ?? 1);
    run += len;
  }
}

/** A flat top (or underside) over a ring that's convex, or near enough */
export function top(S: Sheet, ring: V2[], y: number, w: Wear, up = true) {
  let [x, z] = [0, 0];
  for (const p of ring) {
    x += p[0] / ring.length;
    z += p[1] / ring.length;
  }
  const l = LAYER[w.layer];
  const c = S.vert(x, y, z, 0, up ? 1 : -1, 0, x / l.wide, z / l.high, w.c, 0, l.index, w.seed ?? 0);
  const at = ring.map(([a, b]) => S.vert(a, y, b, 0, up ? 1 : -1, 0, a / l.wide, b / l.high, w.c, 0, l.index, w.seed ?? 0));
  for (let i = 0; i < at.length; i++) {
    const j = (i + 1) % at.length;
    if (up) S.tri(c, at[j], at[i]);
    else S.tri(c, at[i], at[j]);
  }
}

/** A block: walls straight up from a ring, its top, and its underneath (a ledge's is seen from the street) */
export function block(S: Sheet, ring: V2[], y0: number, y1: number, w: Wear, lid: Wear = w, under = y1 - y0 < 12) {
  walls(S, ring, ring, y0, y1, w);
  top(S, ring, y1, { layer: lid.floors ? 'smooth' : lid.layer, c: lid.c });
  if (under) top(S, ring, y0, { layer: 'smooth', c: dim(w.c, 0.8) }, false);
}

/** Something turned on a lathe: its outline as radius and height, from the foot up; smooth round, smooth or not up it */
export function turned(S: Sheet, x: number, z: number, line: V2[], n: number, w: Wear, soft = true) {
  const l = LAYER[w.layer];
  const rows: number[][] = [];
  const put = (r: number, y: number, nr: number, ny: number) => {
    const row: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i * 2 * Math.PI) / n;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      row.push(S.vert(x + r * c, y, z + r * s, nr * c, ny, nr * s, -(w.bays ? (i * w.bays) / n : (i * 2 * Math.PI * Math.max(1, line[0][0])) / n / l.wide), y / l.high, w.c, w.glow ?? LIT, l.index, w.seed ?? 0));
    }
    rows.push(row);
  };
  const slope = (k: number): V2 => {
    const [a, b] = [line[k], line[k + 1]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / d, -(b[0] - a[0]) / d];
  };
  for (let k = 0; k + 1 < line.length; k++) {
    const here = slope(k);
    const [p, q] = [soft && k ? slope(k - 1) : here, soft && k + 2 < line.length ? slope(k + 1) : here];
    const mix = (o: V2): V2 => {
      const m: V2 = [here[0] + o[0], here[1] + o[1]];
      const d = Math.hypot(m[0], m[1]) || 1;
      return [m[0] / d, m[1] / d];
    };
    put(line[k][0], line[k][1], ...mix(p));
    put(line[k + 1][0], line[k + 1][1], ...mix(q));
    const [lo, hi] = [rows[rows.length - 2], rows[rows.length - 1]];
    for (let i = 0; i < n; i++) {
      S.tri(lo[i + 1], lo[i], hi[i]);
      S.tri(lo[i + 1], hi[i], hi[i + 1]);
    }
  }
}

/** A dome's outline: from radius r at y, `h` high */
export const domed = (r: number, y: number, h: number, n: number, tip = 0): V2[] => Array.from({ length: n + 1 }, (_, i) => [tip + (r - tip) * Math.cos((i / n) * (Math.PI / 2)), y + h * Math.sin((i / n) * (Math.PI / 2))]);

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A bar from a to b, `w` wide (level) and `h` deep; its ends open unless asked */
export function beam(S: Sheet, a: V3, b: V3, w: number, h: number, wear: Wear, ends = false) {
  const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  let s = cross(d, [0, 1, 0]);
  if (Math.hypot(...s) < 1e-3) s = [1, 0, 0];
  s = unit(s);
  const u = cross(s, d);
  const at = (p: V3, i: number, j: number): V3 => [p[0] + (s[0] * i * w + u[0] * j * h) / 2, p[1] + (s[1] * i * w + u[1] * j * h) / 2, p[2] + (s[2] * i * w + u[2] * j * h) / 2];
  const l = LAYER[wear.layer];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const turns: [number, number][] = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
  for (let k = 0; k < 4; k++) {
    const [p, q] = [turns[k], turns[(k + 1) % 4]];
    S.quad(at(a, ...p), at(b, ...p), at(b, ...q), at(a, ...q), 0, 0, len / l.wide, (k % 2 ? w : h) / l.high, k === 3 ? dim(wear.c, 0.8) : wear.c, l.index);
  }
  if (ends) {
    S.quad(at(b, 1, -1), at(b, -1, -1), at(b, -1, 1), at(b, 1, 1), 0, 0, 1, 1, wear.c, l.index);
    S.quad(at(a, -1, -1), at(a, 1, -1), at(a, 1, 1), at(a, -1, 1), 0, 0, 1, 1, wear.c, l.index);
  }
}

/** A round bar along a line of points */
export function tube(S: Sheet, line: V3[], r: number, n: number, c: Paint, r1 = r, glow = 0) {
  const l = LAYER.smooth;
  let last: number[] | null = null;
  line.forEach((p, k) => {
    const [a, b] = [line[Math.max(0, k - 1)], line[Math.min(line.length - 1, k + 1)]];
    const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    let s = cross(d, [0, 1, 0]);
    if (Math.hypot(...s) < 1e-3) s = [1, 0, 0];
    s = unit(s);
    const u = cross(s, d);
    const q = r + ((r1 - r) * k) / Math.max(1, line.length - 1);
    const row = Array.from({ length: n }, (_, i) => {
      const t = (i * 2 * Math.PI) / n;
      const v: V3 = [s[0] * Math.cos(t) + u[0] * Math.sin(t), s[1] * Math.cos(t) + u[1] * Math.sin(t), s[2] * Math.cos(t) + u[2] * Math.sin(t)];
      return S.vert(p[0] + v[0] * q, p[1] + v[1] * q, p[2] + v[2] * q, ...v, 0, 0, c, glow, l.index);
    });
    if (last)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        S.tri(last[i], row[i], row[j]);
        S.tri(last[i], row[j], last[j]);
      }
    last = row;
  });
}

/** A cable, a rope, a mast: a tube that knows how thin it is, so it can be
    kept from thinning to nothing far off (bayFar.ts) */
export const rope = (S: Sheet, line: V3[], r: number, n: number, c: Paint, r1 = r) => tube(S, line, r, n, c, r1, Math.min(1, Math.min(r, r1) / 2));

/** Steps up a side: `n` of them from (x, z), rising along (ux, uz) */
export function steps(S: Sheet, x: number, z: number, ux: number, uz: number, wide: number, y0: number, y1: number, run: number, n: number, c: Paint) {
  for (let k = 0; k < n; k++) {
    const l = run * (1 - k / n);
    block(S, oblong(x + ux * (run - l / 2), z + uz * (run - l / 2), ux, uz, l, wide), y0 + ((y1 - y0) * k) / n, y0 + ((y1 - y0) * (k + 1)) / n, { layer: 'concrete', c });
  }
}
