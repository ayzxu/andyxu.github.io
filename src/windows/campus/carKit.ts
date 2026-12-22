/* carKit — a little bodywork shop, for the sports cars (sportsCarModel.ts).

   A car's body is a loft: a handful of lines drawn nose to tail (the
   centre of the bonnet, the crest of the wings, the shoulder, the waist,
   the sill), each a smooth curve, and at every point along the car a
   section drawn through them, a spline from the middle of the top round to
   the bottom edge. So the whole skin is one function, `at(z, s)`: metres
   along the car, and how far round the section. The panels are cut out of
   it (wheel arches, the hole the cabin sits in, a door), and everything
   that lies on it (lamps, vents, shut lines, stripes, windows) is made by
   asking the same function for its own patch, a hair proud, so it fits the
   curve exactly.

   What's made goes into a Stock, by part (the body, each door), both sides
   at once (+x is the car's left; the right is its mirror image). Everything
   but the glass comes out of it as one geometry whatever it's made of: how
   shiny a bit is, whether it takes the car's paint and whether it lights up
   are written on its corners, and carMaterial reads them there. So a whole
   car is a handful of draws, and a road full of them hardly more. */

import * as THREE from 'three';
import { bends } from './crumple';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Knots = readonly (readonly [number, number])[];

/** A smooth curve through [z, value] points, in order of z: it never
    overshoots between two of them (Fritsch and Carlson's monotone cubic),
    and holds its last value past either end */
export function curve(knots: Knots): (z: number) => number {
  const n = knots.length;
  if (n === 1) return () => knots[0][1];
  const d: number[] = [];
  for (let i = 0; i + 1 < n; i++) d.push((knots[i + 1][1] - knots[i][1]) / (knots[i + 1][0] - knots[i][0]));
  const m = knots.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i + 1 < n; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = Math.hypot(a, b);
    if (h > 3) {
      m[i] = ((3 * a) / h) * d[i];
      m[i + 1] = ((3 * b) / h) * d[i];
    }
  }
  return (z) => {
    if (z <= knots[0][0]) return knots[0][1];
    if (z >= knots[n - 1][0]) return knots[n - 1][1];
    let i = 0;
    while (knots[i + 1][0] < z) i++;
    const h = knots[i + 1][0] - knots[i][0];
    const t = (z - knots[i][0]) / h;
    const u = 1 - t;
    return knots[i][1] * (1 + 2 * t) * u * u + m[i] * h * t * u * u + knots[i + 1][1] * t * t * (3 - 2 * t) - m[i + 1] * h * t * t * u;
  };
}

/** A line of the body: where it is across and up, all the way along, and
    how sharp an edge the skin turns over it (0 none … 1 a crease) */
export type Line = { x: (z: number) => number; y: (z: number) => number; sharp?: number };
export type P3 = [number, number, number];
/** A skin: the point `s` round the section at `z` (s = 0 the first line, 1
    the second, …). Any other sheet of two numbers will do as well (the
    face of the nose, the glass round the cabin), if the first crossed with
    the second points out of the car, or it says it's `flipped`. */
export type Skin = ((z: number, s: number) => P3) & { flipped?: boolean };

/** The skin drawn through some lines, in order from the middle of the top
    outward and down. `push` can move any of it (the nose swept back). */
export function loft(lines: Line[], push?: (p: P3, s: number) => void): Skin {
  const n = lines.length;
  // the last few sections are kept: everything asked for comes in runs along one
  type Section = { z: number; x: Float64Array; y: Float64Array; tl: Float64Array; tr: Float64Array };
  const kept = new Map<number, Section>();
  const make = (z: number): Section => {
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      x[i] = lines[i].x(z);
      y[i] = lines[i].y(z);
    }
    // the slope of the skin arriving at each line, and leaving it (metres
    // per metre round the section, x and y)
    const tl = new Float64Array(n * 2);
    const tr = new Float64Array(n * 2);
    const len = (i: number) => Math.max(1e-6, Math.hypot(x[i + 1] - x[i], y[i + 1] - y[i]));
    for (let i = 0; i < n; i++) {
      const hl = i > 0 ? len(i - 1) : 0;
      const hr = i < n - 1 ? len(i) : 0;
      const lx = i > 0 ? (x[i] - x[i - 1]) / hl : 0;
      const ly = i > 0 ? (y[i] - y[i - 1]) / hl : 0;
      const rx = i < n - 1 ? (x[i + 1] - x[i]) / hr : lx;
      const ry = i < n - 1 ? (y[i + 1] - y[i]) / hr : ly;
      if (i === 0) {
        // (level across the middle of the car, where it meets its mirror image)
        const flat = x[0] < 1e-6;
        tr[0] = tl[0] = flat ? 1 : rx;
        tr[1] = tl[1] = flat ? 0 : ry;
        continue;
      }
      if (i === n - 1) {
        tl[i * 2] = tr[i * 2] = lx;
        tl[i * 2 + 1] = tr[i * 2 + 1] = ly;
        continue;
      }
      const w = hl / (hl + hr);
      const k = lines[i].sharp ?? 0;
      const tx = lx * (1 - w) + rx * w;
      const ty = ly * (1 - w) + ry * w;
      tl[i * 2] = tx + (lx - tx) * k;
      tl[i * 2 + 1] = ty + (ly - ty) * k;
      tr[i * 2] = tx + (rx - tx) * k;
      tr[i * 2 + 1] = ty + (ry - ty) * k;
    }
    return { z, x, y, tl, tr };
  };
  return (z, s) => {
    let q = kept.get(z);
    if (!q) {
      if (kept.size > 240) kept.clear();
      kept.set(z, (q = make(z)));
    }
    const i = Math.min(n - 2, Math.max(0, Math.floor(s)));
    const t = s - i;
    const u = 1 - t;
    const h = Math.hypot(q.x[i + 1] - q.x[i], q.y[i + 1] - q.y[i]);
    const a = (1 + 2 * t) * u * u;
    const b = t * u * u * h;
    const c = t * t * (3 - 2 * t);
    const d = -t * t * u * h;
    const p: P3 = [
      q.x[i] * a + q.tr[i * 2] * b + q.x[i + 1] * c + q.tl[i * 2 + 2] * d,
      q.y[i] * a + q.tr[i * 2 + 1] * b + q.y[i + 1] * c + q.tl[i * 2 + 3] * d,
      z,
    ];
    push?.(p, s);
    return p;
  };
}

/** The `s` between `from` and `to` where a skin comes down to height y
    (its height falling all the way between the two) */
export function downTo(skin: Skin, z: number, y: number, from: number, to: number): number {
  if (skin(z, from)[1] <= y) return from;
  if (skin(z, to)[1] >= y) return to;
  let lo = from;
  let hi = to;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (skin(z, mid)[1] > y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/* --- The stock --------------------------------------------------------------------- */

/** What a bit is made of: [takes the paint, roughness, metalness, which
    lamp it is (0 none, 1 always lit, 2 head, 3 tail, 4 left and 5 right
    indicator)] */
const FINISH = {
  paint: [1, 0.3, 0.3, 0],
  /** the paint's colour, without its shine */
  matt: [0, 0.62, 0.1, 0],
  trim: [0, 0.8, 0.05, 0],
  /** black glass and lacquer */
  gloss: [0, 0.12, 0.25, 0],
  metal: [0, 0.3, 0.85, 0],
  chrome: [0, 0.1, 1, 0],
  rubber: [0, 0.92, 0, 0],
  glow: [0, 0.4, 0, 1],
  head: [0, 0.25, 0, 2],
  tail: [0, 0.3, 0, 3],
  left: [0, 0.3, 0, 4],
  right: [0, 0.3, 0, 5],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type Stuff = keyof typeof FINISH | 'glass';
type Pile = { pos: number[]; nor: number[]; uv: number[]; col: number[]; fin: number[]; idx: number[] };

/** How big a patch of the paint's pattern (tartan, carbon) is, metres */
const PATTERN = 0.9;
const E = 0.0015;

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Which way a skin faces at a point: out of the car */
export function outward(skin: Skin, z: number, s: number, dz = 1, ds = 1): P3 {
  const p = skin(z, s);
  const a = skin(z + E * dz, s);
  const b = skin(z, s + E * 4 * ds);
  // (round the section and along the car: out is the one crossed with the other)
  const n = cross(sub(a, p), sub(b, p));
  return unit(dz * ds > 0 !== !!skin.flipped ? n : [-n[0], -n[1], -n[2]]);
}

/** A bit's colour (its lamp's, if it's one; for glass, a tint and how much
    of it you can't see through) */
export type Shade = string | [string, number];
const shadeOf = (c: Shade | undefined, glass: boolean): number[] => {
  const k = new THREE.Color(c === undefined ? '#ffffff' : typeof c === 'string' ? c : c[0]);
  const a = Array.isArray(c) ? c[1] : 1;
  return glass ? [k.r, k.g, k.b, a] : [k.r * a, k.g * a, k.b * a];
};

/** A hole in a skin: from one station to another, and from one round to another */
export type Hole = [z0: number, z1: number, s0: number, s1: number];
/** A part of a skin that's made of something else (a stripe) */
export type Band = [z0: number, z1: number, s0: number, s1: number, stuff: Stuff, shade: Shade];

/** 0 both sides, 1 the left only, −1 the right only */
export type Side = 0 | 1 | -1;

export class Stock {
  private piles = new Map<string, Pile>();
  /** which part of the car what's made now belongs to (the body, or a door) */
  part = 'body';
  /** for a car seen from far off: patches and strips in fewer steps, and
      no little bits at all */
  readonly coarse: boolean;

  constructor(coarse = false) {
    this.coarse = coarse;
  }

  private pile(stuff: Stuff): Pile {
    const key = `${this.part}/${stuff === 'glass' ? 'glass' : 'solid'}`;
    let p = this.piles.get(key);
    if (!p) this.piles.set(key, (p = { pos: [], nor: [], uv: [], col: [], fin: [], idx: [] }));
    return p;
  }

  /** One four-sided bit, its corners in order round it as seen from
      outside, each with the way it faces */
  quad(stuff: Stuff, p: [P3, P3, P3, P3], n: [P3, P3, P3, P3], shade?: Shade, side: Side = 0) {
    const flat = cross(sub(p[2], p[0]), sub(p[3], p[1]));
    if (Math.hypot(flat[0], flat[1], flat[2]) < 1e-9) return;
    const k = this.pile(stuff);
    const c = shadeOf(shade, stuff === 'glass');
    const f = stuff === 'glass' ? null : FINISH[stuff];
    for (const m of side === 0 ? [1, -1] : [side]) {
      const at = k.pos.length / 3;
      for (let i = 0; i < 4; i++) {
        k.pos.push(p[i][0] * m, p[i][1], p[i][2]);
        k.nor.push(n[i][0] * m, n[i][1], n[i][2]);
        // (the pattern laid flat on whichever way it faces most)
        const up = Math.abs(n[i][1]) > 0.62;
        k.uv.push(p[i][2] / PATTERN, (up ? p[i][0] : p[i][1]) / PATTERN);
        k.col.push(...c);
        if (f) k.fin.push(...f);
      }
      if (m > 0) k.idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
      else k.idx.push(at, at + 2, at + 1, at, at + 3, at + 2);
    }
  }

  /** A stretch of skin over the stations `zs` (tail to nose) and rounds
      `ss`: `from` and `to` cut it short, station by station (the cabin's
      hole, a wheel arch), `holes` are left out of it and `bands` are of
      something else; `inside` turns it to face in, `off` moves it out */
  skin(stuff: Stuff, skin: Skin, along: number[], round: number[], o: { from?: (z: number) => number; to?: (z: number) => number; holes?: Hole[]; bands?: Band[]; off?: number; inside?: boolean; shade?: Shade; side?: Side } = {}) {
    const off = o.off ?? 0;
    const holes = o.holes ?? [];
    const bands = o.bands ?? [];
    const cuts = [...holes, ...bands];
    const within = (l: number[], v: number[]) => v.filter((x) => x > l[0] && x < l[l.length - 1]);
    const zs = stations(along, within(along, cuts.flatMap((h) => [h[0], h[1]])));
    const ss = stations(round, within(round, cuts.flatMap((h) => [h[2], h[3]])));
    const cut = zs.map((z) => [o.from?.(z) ?? ss[0], o.to?.(z) ?? ss[ss.length - 1]]);
    const point = (z: number, s: number, dz: number, ds: number): [P3, P3] => {
      const n = outward(skin, z, s, dz, ds);
      const p = skin(z, s);
      const w: P3 = [p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off];
      if (w[0] < 0 && p[0] >= -1e-9) w[0] = 0;
      return [w, o.inside ? [-n[0], -n[1], -n[2]] : n];
    };
    for (let i = 0; i + 1 < zs.length; i++) {
      const [z0, z1] = [zs[i], zs[i + 1]];
      if (z1 - z0 < 1e-6) continue;
      for (let j = 0; j + 1 < ss.length; j++) {
        const a0 = Math.min(cut[i][1], Math.max(cut[i][0], ss[j]));
        const a1 = Math.min(cut[i][1], Math.max(cut[i][0], ss[j + 1]));
        const b0 = Math.min(cut[i + 1][1], Math.max(cut[i + 1][0], ss[j]));
        const b1 = Math.min(cut[i + 1][1], Math.max(cut[i + 1][0], ss[j + 1]));
        if (a1 - a0 < 1e-6 && b1 - b0 < 1e-6) continue;
        const zm = (z0 + z1) / 2;
        const sm = (ss[j] + ss[j + 1]) / 2;
        if (holes.some((h) => zm > h[0] && zm < h[1] && sm > h[2] && sm < h[3])) continue;
        const A = point(z0, a0, 1, 1);
        const B = point(z1, b0, -1, 1);
        const C = point(z1, b1, -1, -1);
        const D = point(z0, a1, 1, -1);
        const band = bands.find((h) => zm > h[0] && zm < h[1] && sm > h[2] && sm < h[3]);
        const of = band ? band[4] : stuff;
        const shade = band ? band[5] : o.shade;
        if (!!o.inside === !!skin.flipped) this.quad(of, [A[0], B[0], C[0], D[0]], [A[1], B[1], C[1], D[1]], shade, o.side);
        else this.quad(of, [A[0], D[0], C[0], B[0]], [A[1], D[1], C[1], B[1]], shade, o.side);
      }
    }
  }

  /** The hollow behind a hole in a skin: its four walls going in `deep`
      metres (straight in along `way`, or square to the skin), and its back */
  hollow(skin: Skin, h: Hole, deep: number, o: { wall?: Stuff; back?: Stuff | null; shade?: Shade; backShade?: Shade; way?: P3; n?: number; side?: Side } = {}) {
    const n = this.coarse ? 1 : (o.n ?? 8);
    const rim: [number, number][] = [];
    const go = (a: [number, number], b: [number, number]) => {
      for (let i = 0; i < n; i++) rim.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
    };
    go([h[0], h[2]], [h[1], h[2]]);
    go([h[1], h[2]], [h[1], h[3]]);
    go([h[1], h[3]], [h[0], h[3]]);
    go([h[0], h[3]], [h[0], h[2]]);
    const mid = outward(skin, (h[0] + h[1]) / 2, (h[2] + h[3]) / 2);
    const way = o.way ?? [-mid[0], -mid[1], -mid[2]];
    const top = rim.map(([z, s]) => skin(z, s));
    const low = top.map((p): P3 => [p[0] + way[0] * deep, p[1] + way[1] * deep, p[2] + way[2] * deep]);
    const c = low.reduce((a, p): P3 => [a[0] + p[0] / low.length, a[1] + p[1] / low.length, a[2] + p[2] / low.length], [0, 0, 0]);
    for (let i = 0; i < top.length; i++) {
      const j = (i + 1) % top.length;
      if (o.back !== null) this.face(o.back ?? 'trim', [low[i], low[j], c, c], mid, o.backShade ?? o.shade, o.side);
      // (no wall down the middle of the car, where it meets its mirror image)
      if (top[i][0] < 1e-4 && top[j][0] < 1e-4) continue;
      // (a wall faces across the hollow)
      const f = unit(cross(sub(top[j], top[i]), way));
      const e = sub(c, low[i]);
      const s = f[0] * e[0] + f[1] * e[1] + f[2] * e[2] > 0 ? 1 : -1;
      const w: P3 = [f[0] * s, f[1] * s, f[2] * s];
      this.face(o.wall ?? 'trim', [top[i], top[j], low[j], low[i]], w, o.shade, o.side);
    }
  }

  /** A flat bit facing `n`, its corners given in either order */
  face(stuff: Stuff, p: [P3, P3, P3, P3], n: P3, shade?: Shade, side: Side = 0) {
    this.bend(stuff, p, [n, n, n, n], shade, side);
  }

  /** …or a bit of a curve, each corner facing its own way */
  bend(stuff: Stuff, p: [P3, P3, P3, P3], n: [P3, P3, P3, P3], shade?: Shade, side: Side = 0) {
    const f = cross(sub(p[2], p[0]), sub(p[3], p[1]));
    const m: P3 = [n[0][0] + n[2][0], n[0][1] + n[2][1], n[0][2] + n[2][2]];
    if (f[0] * m[0] + f[1] * m[1] + f[2] * m[2] < 0) this.quad(stuff, [p[0], p[3], p[2], p[1]], [n[0], n[3], n[2], n[1]], shade, side);
    else this.quad(stuff, p, n, shade, side);
  }

  /** A patch lying on a skin, `off` proud of it, between two edges drawn on
      it (each a line of [z, s] points gone along together): lamps, vents,
      panes. `n` steps along, `m` across. */
  patch(stuff: Stuff, skin: Skin, a: Knots, b: Knots, o: { off?: number; n?: number; m?: number; shade?: Shade; side?: Side; inside?: boolean } = {}) {
    const less = this.coarse ? 3 : 1;
    const n = Math.max(1, Math.ceil((o.n ?? 10) / less));
    const m = Math.max(1, Math.ceil((o.m ?? 3) / less));
    // (standing a little prouder on a car that's drawn in fewer steps)
    const off = (o.off ?? 0.004) + (this.coarse ? 0.006 : 0);
    const on = (k: Knots, t: number): [number, number] => {
      const f = t * (k.length - 1);
      const i = Math.min(k.length - 2, Math.floor(f));
      const u = f - i;
      return [k[i][0] + (k[i + 1][0] - k[i][0]) * u, k[i][1] + (k[i + 1][1] - k[i][1]) * u];
    };
    const rows: [P3, P3][][] = [];
    for (let i = 0; i <= n; i++) {
      const p = on(a, i / n);
      const q = on(b, i / n);
      const row: [P3, P3][] = [];
      for (let j = 0; j <= m; j++) {
        const z = p[0] + ((q[0] - p[0]) * j) / m;
        const s = p[1] + ((q[1] - p[1]) * j) / m;
        const w = outward(skin, z, s, 1, s > 0.02 ? -1 : 1);
        const at = skin(z, s);
        row.push([[at[0] + w[0] * off, at[1] + w[1] * off, at[2] + w[2] * off], w]);
      }
      rows.push(row);
    }
    // (whichever way round the edges were given, it faces out)
    const c = rows[0][0][0];
    const f = cross(sub(rows[1][0][0], c), sub(rows[0][1][0], c));
    const g = cross(sub(rows[n][m][0], rows[0][0][0]), sub(rows[0][m][0], rows[n][0][0]));
    const w = rows[n >> 1][m >> 1][1];
    const pick = Math.hypot(...g) > 1e-8 ? g : f;
    const same = pick[0] * w[0] + pick[1] * w[1] + pick[2] * w[2] > 0;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const q = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]];
        if (same === !!o.inside) q.reverse();
        const flip = (v: P3): P3 => (o.inside ? [-v[0], -v[1], -v[2]] : v);
        this.quad(stuff, q.map((k) => k[0]) as [P3, P3, P3, P3], q.map((k) => flip(k[1])) as [P3, P3, P3, P3], o.shade, o.side);
      }
  }

  /** A narrow band following a line drawn on a skin: a shut line, a strip of light */
  band(stuff: Stuff, skin: Skin, path: Knots, wide: number, o: { off?: number; steps?: number; shade?: Shade; side?: Side; round?: number } = {}) {
    const off = (o.off ?? 0.002) + (this.coarse ? 0.006 : 0);
    const steps = Math.ceil((o.steps ?? 6) / (this.coarse ? 3 : 1));
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k < steps; k++) pts.push([path[i][0] + ((path[i + 1][0] - path[i][0]) * k) / steps, path[i][1] + ((path[i + 1][1] - path[i][1]) * k) / steps]);
    pts.push([path[path.length - 1][0], path[path.length - 1][1]]);
    const on = pts.map(([z, s]) => ({ p: skin(z, s), n: outward(skin, z, s, 1, s > 0.02 ? -1 : 1) }));
    const edge = on.map(({ p, n }, i) => {
      const a = on[Math.max(0, i - 1)].p;
      const b = on[Math.min(on.length - 1, i + 1)].p;
      const across = unit(cross(unit(sub(b, a)), n));
      const w = (wide / 2) * (o.round ? Math.min(1, Math.min(i, on.length - 1 - i) / o.round + 0.12) : 1);
      const out = (k: number): P3 => [p[0] + n[0] * off + across[0] * w * k, p[1] + n[1] * off + across[1] * w * k, p[2] + n[2] * off + across[2] * w * k];
      return { l: out(-1), r: out(1), n };
    });
    for (let i = 0; i + 1 < edge.length; i++) {
      const [a, b] = [edge[i], edge[i + 1]];
      this.quad(stuff, [a.l, a.r, b.r, b.l], [a.n, a.n, b.n, b.n], o.shade, o.side);
    }
  }

  /** Any other geometry, put where it's wanted (mirrored on the other side unless told which) */
  add(stuff: Stuff, g: THREE.BufferGeometry, o: { at?: P3; turn?: P3; scale?: P3; shade?: Shade; side?: Side; smooth?: boolean } = {}) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(o.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.turn ?? [0, 0, 0]))),
      new THREE.Vector3(...(o.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
    if (this.coarse) {
      g.computeBoundingSphere();
      if (g.boundingSphere!.radius < 0.1) return g.dispose();
    }
    const k = this.pile(stuff);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const c = shadeOf(o.shade, stuff === 'glass');
    const f = stuff === 'glass' ? null : FINISH[stuff];
    for (const s of (o.side ?? 1) === 0 ? [1, -1] : [1]) {
      const at = k.pos.length / 3;
      for (let i = 0; i < pos.count; i++) {
        k.pos.push(pos.getX(i) * s, pos.getY(i), pos.getZ(i));
        k.nor.push(nor.getX(i) * s, nor.getY(i), nor.getZ(i));
        k.uv.push(pos.getZ(i) / PATTERN, pos.getX(i) / PATTERN);
        k.col.push(...c);
        if (f) k.fin.push(...f);
      }
      const index = g.index;
      const count = index ? index.count : pos.count;
      for (let i = 0; i < count; i += 3) {
        const v = (j: number) => at + (index ? index.getX(i + j) : i + j);
        if (s > 0) k.idx.push(v(0), v(1), v(2));
        else k.idx.push(v(0), v(2), v(1));
      }
    }
    g.dispose();
  }

  /** What's been made for a part, but its glass; or its glass (null if nothing has) */
  geometry(part: string, glass = false): THREE.BufferGeometry | null {
    const p = this.piles.get(`${part}/${glass ? 'glass' : 'solid'}`);
    if (!p || !p.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.col), glass ? 4 : 3));
    if (!glass) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.uv), 2));
      g.setAttribute('finish', new THREE.BufferAttribute(new Float32Array(p.fin), 4));
    }
    g.setIndex(p.idx);
    return g;
  }
}

/** How bright a car's lamps are: head, tail, left and right indicators */
export type Lamps = THREE.Vector4;

/** What a car (all but its glass) is painted with: `paint` colours only the
    bits that take it, and the rest are as their corners say. Drawn many at a
    time, each car's paint is its instance colour, and its lamps an instanced
    `lamps` attribute; one alone has them as a uniform. */
export function carMaterial(paint: { colour: THREE.ColorRepresentation; metalness: number; roughness: number; map?: THREE.Texture | null }, lamps: Lamps): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: paint.colour,
    map: paint.map ?? null,
    metalness: paint.metalness,
    roughness: paint.roughness,
    vertexColors: true,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.7,
  });
  m.onBeforeCompile = (shader) => {
    // (dented, drawn many at a time: crumple.ts)
    bends(shader);
    shader.uniforms.lamps = { value: lamps };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 finish;
        varying vec4 vFinish;
        varying vec3 vLamp;
        #ifdef USE_INSTANCING
          attribute vec4 lamps;
        #else
          uniform vec4 lamps;
        #endif`,
      )
      .replace(
        '#include <color_vertex>',
        `vColor = vec4(color, 1.0);
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, finish.x);
        #endif
        vFinish = finish;
        float lit = finish.w < 0.5 ? 0.0 : finish.w < 1.5 ? 1.0 : finish.w < 2.5 ? lamps.x : finish.w < 3.5 ? lamps.y : finish.w < 4.5 ? lamps.z : lamps.w;
        vLamp = color * lit;
        #ifdef USE_INSTANCING
          // (burnt out: soot all over, and nothing on it lit or shiny)
          if (lamps.x < -0.5) {
            vColor.rgb = vec3(0.016, 0.013, 0.011) + 0.035 * vColor.rgb * vColor.rgb;
            vFinish = vec4(0.0, 0.93, 0.1, 0.0);
            vLamp = vec3(0.0);
          }
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vFinish;\nvarying vec3 vLamp;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4(mix(vec3(1.0), diffuse, vFinish.x), opacity);')
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          diffuseColor.rgb *= mix(vec3(1.0), texture2D(map, vMapUv).rgb, vFinish.x);
        #endif`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vFinish.y, roughness, vFinish.x);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vFinish.z, metalness, vFinish.x);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vLamp;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= vFinish.x;');
  };
  m.customProgramCacheKey = () => 'campus-car';
  return m;
}

/** A car's glass: each pane's tint and how dark it is are on its corners */
export function glassMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.04, metalness: 0.35, envMapIntensity: 2.4, side: THREE.DoubleSide, depthWrite: false });
}

/* --- Odds and ends ------------------------------------------------------------------ */

/** Several geometries as one (a car's body, its doors shut, and what's bolted
    to them, for the traffic) */
export function joined(parts: (THREE.BufferGeometry | null)[]): THREE.BufferGeometry | null {
  const all = parts.filter((p) => p !== null);
  return all.length ? mergeGeometries(all) : null;
}

/** `n` even steps from a to b, both ends in */
export const steps = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

/** Several lists of stations as one: in order, none twice */
export function stations(...lists: number[][]): number[] {
  const all = lists.flat().sort((a, b) => a - b);
  const out: number[] = [];
  for (const z of all) if (!out.length || z - out[out.length - 1] > 1e-6) out.push(z);
  return out;
}

/** A flat plate the shape of an outline seen from above ([x, z] points,
    the left half, front to back or back to front, closed across the
    middle), `thick` metres with its top at y */
export function plate(outline: [number, number][], y: number, thick: number, bevel = 0.004): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const all = [...outline, ...outline.slice().reverse().map(([x, z]) => [-x, z] as [number, number])];
  all.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, thick - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1 });
  // (drawn in x and z: stood up along −y)
  g.rotateX(Math.PI / 2);
  g.translate(0, y - bevel, 0);
  return g;
}

/** A wing's blade: an aerofoil upside down, `chord` metres nose to tail and
    `wide` across the car, kicked up at its back edge; its ends `drop` lower
    than its middle and swept back by `sweep` */
export function blade(wide: number, chord: number, thick: number, o: { drop?: number; sweep?: number; kick?: number } = {}): THREE.BufferGeometry {
  const { drop = 0, sweep = 0, kick = 0.18 } = o;
  const round = 10;
  const across = 16;
  // round the section: along the top from the back edge to the front, and back underneath
  const ring: [number, number][] = [];
  for (let i = 0; i < round * 2; i++) {
    const a = (i / (round * 2)) * Math.PI * 2;
    const c = (1 - Math.cos(a)) / 2;
    const t = thick * 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1 * c ** 4);
    ring.push([(0.5 - c) * chord, kick * chord * (c * c - 0.3 * c) + (a < Math.PI ? t : -t)]);
  }
  const n = ring.length;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= across; j++) {
    const u = (j / across) * 2 - 1;
    for (const [z, y] of ring) pos.push((u * wide) / 2, y - drop * u * u, z - sweep * u * u);
  }
  for (let j = 0; j < across; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i;
      const b = j * n + ((i + 1) % n);
      idx.push(a, a + n, b, b, a + n, b + n);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
