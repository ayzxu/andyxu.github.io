/* bayIcons — the buildings everybody knows San Francisco by, made by hand
   on their own outlines, in place of what bayCity.ts would have made: the
   Pyramid, Salesforce Tower, Coit Tower, the Ferry Building, City Hall, the
   Palace of Fine Arts and the rest. Like the bridges they're drawn wherever
   you are (bayFar.ts), so what a chunk does about one is leave it out.

   Heights are the buildings' own, in metres. */

import type { BayCtx, Own } from './bayCity';
import type { Chunk } from './outskirts';
import { inBridge, type Works } from './bayBridges';
import { crooked, inSight } from './baySights';
import { beam, block, domed, oblong, round, scaled, steps, top, rope, tube, turned, walls, type Wear } from './bayForms';
import { IRON, LAYER, blend, dim, paint, type Paint, type Sheet, type V2, type V3 } from './bayMesh';

type Build = (g: Works, ring: V2[], y: number, h: number) => void;

/** A building's own frame: its middle, its long way (ux, uz), and its size along and across that */
type Frame = { x: number; z: number; ux: number; uz: number; l: number; w: number; at(u: number, v: number): V2; ring(u: number, v: number, l: number, w: number): V2[] };
/** the tightest rectangle round an outline */
function frameOf(ring: V2[]): Frame {
  let best: { a: number; box: [number, number, number, number]; ux: number; uz: number } | null = null;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const d = Math.hypot(bx - ax, bz - az);
    if (d < 1) return;
    const [ux, uz] = [(bx - ax) / d, (bz - az) / d];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of ring) {
      const [u, v] = [x * ux + z * uz, -x * uz + z * ux];
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const a = (u1 - u0) * (v1 - v0);
    if (!best || a < best.a - 0.01) best = { a, box: [u0, u1, v0, v1], ux, uz };
  });
  const { box, ux, uz } = best!;
  const [u0, u1, v0, v1] = box;
  const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
  const f = framed(u * ux - v * uz, u * uz + v * ux, ux, uz, u1 - u0, v1 - v0);
  return f.l >= f.w ? f : framed(f.x, f.z, -uz, ux, f.w, f.l);
}
const framed = (x: number, z: number, ux: number, uz: number, l: number, w: number): Frame => {
  const at = (u: number, v: number): V2 => [x + ux * u - uz * v, z + uz * u + ux * v];
  return { x, z, ux, uz, l, w, at, ring: (u, v, ll, ww) => oblong(...at(u, v), ux, uz, ll, ww) };
};
/** the same frame turned to look toward a point: its u runs that way */
const toward = (f: Frame, x: number, z: number): Frame => {
  const ways: [number, number, number, number][] = [
    [f.ux, f.uz, f.l, f.w],
    [-f.ux, -f.uz, f.l, f.w],
    [-f.uz, f.ux, f.w, f.l],
    [f.uz, -f.ux, f.w, f.l],
  ];
  const [ux, uz, l, w] = ways.sort((a, b) => b[0] * (x - f.x) + b[1] * (z - f.z) - (a[0] * (x - f.x) + a[1] * (z - f.z)))[0];
  return framed(f.x, f.z, ux, uz, l, w);
};
const up = ([x, z]: V2, y: number): V3 => [x, y, z];

/** Columns round (part of) a line */
function columns(S: Sheet, pts: V2[], y0: number, y1: number, r: number, c: Paint, n = 10) {
  for (const [x, z] of pts) {
    block(S, oblong(x, z, 1, 0, r * 2.7, r * 2.7), y0, y0 + r * 0.6, { layer: 'smooth', c });
    turned(S, x, z, [[r * 1.08, y0 + r * 0.6], [r, y0 + (y1 - y0) * 0.3], [r * 0.84, y1 - r * 1.5], [r * 1.35, y1 - r * 0.5]], n, { layer: 'smooth', c });
    block(S, oblong(x, z, 1, 0, r * 2.8, r * 2.8), y1 - r * 0.5, y1, { layer: 'smooth', c });
  }
}
/** a gable over a front: across from p to q, `deep` back along (bx, bz) */
function pediment(S: Sheet, p: V2, q: V2, y: number, rise: number, back: V2, deep: number, c: Paint, roof: Paint) {
  const m: V2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const on = ([x, z]: V2): V2 => [x + back[0] * deep, z + back[1] * deep];
  const [tx, tz] = [(q[0] - p[0]) / Math.hypot(q[0] - p[0], q[1] - p[1]), (q[1] - p[1]) / Math.hypot(q[0] - p[0], q[1] - p[1])];
  S.shape([up(p, y), up(q, y), up(m, y + rise)], tx, tz, 'stone', c);
  S.quad(up(on(p), y), up(p, y), up(m, y + rise), up(on(m), y + rise), 0, 0, deep / 4, 1, roof, LAYER.shingles.index);
  S.quad(up(q, y), up(on(q), y), up(on(m), y + rise), up(m, y + rise), 0, 0, deep / 4, 1, roof, LAYER.shingles.index);
  S.shape([up(on(q), y), up(on(p), y), up(on(m), y + rise)], -tx, -tz, 'stone', c);
  for (const [a, b] of [[p, m], [q, m]] as [V2, V2][]) beam(S, up(a, y + (a === m ? rise : 0) + 0.3), up(b, y + rise + 0.3), 1, 0.7, { layer: 'smooth', c });
}
const flag = (g: Works, x: number, y: number, z: number, high: number) => {
  rope(g.lines, [[x, y, z], [x, y + high, z]], 0.12, 5, paint('#d8d8d4'), 0.06);
  const [w, h] = [high * 0.34, high * 0.2];
  for (const k of [1, -1]) {
    const pts: V3[] = [[x, y + high - h, z], [x + w, y + high - h - 0.2, z + 0.4], [x + w, y + high - 0.2, z + 0.4], [x, y + high, z]];
    if (k > 0) g.walls.quad(pts[0], pts[1], pts[2], pts[3], 0, 0, 1, 1, paint('#b3383c'), LAYER.smooth.index);
    else g.walls.quad(pts[1], pts[0], pts[3], pts[2], 0, 0, 1, 1, paint('#b3383c'), LAYER.smooth.index);
  }
};
/** a clock face on a wall: white, with its rim, marks and hands */
function clock(S: Sheet, x: number, y: number, z: number, nx: number, nz: number, r: number) {
  const [tx, tz] = [-nz, nx];
  const at = (a: number, k: number, out: number): V3 => [x + tx * Math.cos(a) * r * k + nx * out, y + Math.sin(a) * r * k, z + tz * Math.cos(a) * r * k + nz * out];
  const disc = (k: number, out: number, c: Paint) => {
    const pts = Array.from({ length: 28 }, (_, i) => at((i / 28) * Math.PI * 2, k, out));
    // (counter-clockwise as you face it)
    S.shape(nx * (pts[7][1] - pts[0][1]) * 0 + 1 > 0 ? pts.reverse() : pts, tx, tz, 'smooth', c);
  };
  disc(1.08, 0.06, paint('#6b6455'));
  disc(1, 0.1, paint('#f6f2e4'));
  const ink: Wear = { layer: 'smooth', c: paint('#1f1f22') };
  for (let i = 0; i < 12; i++) beam(S, at((i * Math.PI) / 6, 0.8, 0.15), at((i * Math.PI) / 6, 0.93, 0.15), 0.05 * r, 0.05 * r, ink);
  beam(S, at(Math.PI / 2 + 0.9, -0.1, 0.18), at(Math.PI / 2 + 0.9, 0.52, 0.18), 0.09 * r, 0.09 * r, ink);
  beam(S, at(Math.PI / 2 - 1.2, -0.12, 0.2), at(Math.PI / 2 - 1.2, 0.8, 0.2), 0.06 * r, 0.06 * r, ink);
}

/* --- Downtown ------------------------------------------------------------------------- */

/** 48 floors of white quartz, narrowing all the way: 260 m to the tip */
const pyramid: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const [WHITE, SHADE] = [paint('#eeebe2'), paint('#d5d1c5')];
  const half = 26.5;
  const TIP = 260;
  const wide = (h: number) => half * Math.max(0.012, 1 - h / 257);
  const sq = (h: number, k = 1) => f.ring(0, 0, wide(h) * 2 * k, wide(h) * 2 * k);
  // it stands on a forest of leaning struts
  const [low, foot] = [13.5, 0];
  for (let side = 0; side < 4; side++) {
    const r0 = sq(foot, 1.03);
    const r1 = sq(low);
    const [a, b, c, d] = [r0[side], r0[(side + 1) % 4], r1[side], r1[(side + 1) % 4]];
    const at = (p: V2, q: V2, t: number, h: number): V3 => [p[0] + (q[0] - p[0]) * t, y + h, p[1] + (q[1] - p[1]) * t];
    for (let k = 0; k < 5; k++) {
      const t = (k + 0.5) / 5;
      beam(S, at(a, b, t, foot), at(c, d, k / 5 + 0.005, low), 1.5, 1.5, { layer: 'smooth', c: WHITE });
      beam(S, at(a, b, t, foot), at(c, d, (k + 1) / 5 - 0.005, low), 1.5, 1.5, { layer: 'smooth', c: WHITE });
    }
  }
  block(S, sq(0, 0.8), y - 2, y + low, { layer: 'lobby', c: paint('#cfd2cf'), floors: 2 });
  top(S, sq(low), y + low, { layer: 'smooth', c: SHADE }, false);
  // its floors: a row of windows each, in line down the middle of each face
  const FLOOR = 3.72;
  const LAST = 197;
  const l = LAYER.grid;
  for (let h = low, k = 0; h < LAST; h += FLOOR, k++) {
    const [lo, hi] = [sq(h), sq(h + FLOOR)];
    for (let i = 0; i < 4; i++) {
      const [a, b, a1, b1] = [lo[i], lo[(i + 1) % 4], hi[i], hi[(i + 1) % 4]];
      const [w0, w1] = [wide(h) / 2.35, wide(h + FLOOR) / 2.35];
      const n: V3 = [a[1] < b[1] ? 0 : 0, 0, 0];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      [n[0], n[1], n[2]] = [(b[1] - a[1]) / d, 0.1, -(b[0] - a[0]) / d];
      const v = (p: V2, yy: number, u: number, t: number) => S.vert(p[0], y + yy, p[1], n[0], n[1], n[2], u, t, WHITE, 0, l.index, (k * 5 + i * 31) & 255);
      const [p, q, r, s] = [v(b, h, -w0 + 0.5, 0), v(a, h, w0 + 0.5, 0), v(a1, h + FLOOR, w1 + 0.5, 1), v(b1, h + FLOOR, -w1 + 0.5, 1)];
      S.tri(p, q, r);
      S.tri(p, r, s);
    }
  }
  // the edges, plain
  const [lo, hi] = [sq(low), sq(LAST + 2)];
  for (let i = 0; i < 4; i++) beam(S, up(lo[i], y + low), up(hi[i], y + LAST + 2), 1.5, 1.5, { layer: 'smooth', c: WHITE });
  // the crown: ribs of aluminium, lit at the tip
  walls(S, sq(LAST), sq(TIP - 6), y + LAST, y + TIP - 6, { layer: 'fins', c: paint('#dfe0dc') });
  walls(S, sq(TIP - 6, 1.15), f.ring(0, 0, 0.1, 0.1), y + TIP - 6, y + TIP, { layer: 'smooth', c: paint('#e9f0f2') });
  g.lights.push(f.x, y + TIP - 2, f.z, 1, 0.97, 0.9);
  // the two wings, where the lifts and the stairs come out as the sides close in
  for (const s of [-1, 1]) {
    const [from, to] = [102, 205];
    const w = 7.4;
    const out = wide(from) - 0.2;
    const face = (u: number, v: number, h: number): V3 => up(f.at(u, v), y + h);
    const q = (a: V3, b: V3, c: V3, d: V3, layer: 'smooth' | 'slots' = 'smooth') => S.quad(a, b, c, d, 0, 0, layer === 'smooth' ? 2 : 1, layer === 'smooth' ? 20 : 27, WHITE, LAYER[layer].index);
    // (each a slab, straight up outside and sloping within)
    const outer = [face(s * out, -w / 2, from), face(s * out, w / 2, from), face(s * out * 0.93, w / 2, to), face(s * out * 0.93, -w / 2, to)];
    if (s > 0) q(outer[1], outer[0], outer[3], outer[2]);
    else q(outer[0], outer[1], outer[2], outer[3]);
    for (const e of [-1, 1]) {
      const a = face(s * out, (e * w) / 2, from);
      const b = face(s * out * 0.93, (e * w) / 2, to);
      const c = face(s * wide(to) * 0.5, (e * w) / 2, to);
      const d = face(s * wide(from) * 0.8, (e * w) / 2, from);
      if (e * s > 0) S.shape([d, a, b, c].reverse(), f.ux, f.uz, 'smooth', SHADE);
      else S.shape([d, a, b, c], f.ux, f.uz, 'smooth', SHADE);
    }
    S.shape([face(s * out * 0.93, -w / 2, to), face(s * wide(to) * 0.5, -w / 2, to), face(s * wide(to) * 0.5, w / 2, to), face(s * out * 0.93, w / 2, to)][s > 0 ? 'slice' : 'reverse']() as V3[], f.ux, f.uz, 'smooth', WHITE);
  }
};

/** A tower of rounded glass, 326 m, drawing in as it goes up, with a lattice for a crown */
const salesforce: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const [a, b] = [f.l / 2, f.w / 2];
  // a square with its corners rounded right off
  const plan = (k: number): V2[] =>
    Array.from({ length: 36 }, (_, i) => {
      const t = (i / 36) * Math.PI * 2;
      const [c, s] = [Math.cos(t), Math.sin(t)];
      const e = (v: number) => Math.sign(v) * Math.abs(v) ** 0.56;
      return f.at(e(c) * a * k, e(s) * b * k);
    });
  const inset = (h: number) => 1 - 0.36 * Math.max(0, (h - 80) / 246) ** 1.9;
  const silver = paint('#ccd3d6');
  walls(S, plan(1), plan(1), y - 3, y + 12, { layer: 'lobby', c: silver, floors: 2 });
  const N = 17;
  for (let i = 0; i < N; i++) {
    const [h0, h1] = [12 + (i * 280) / N, 12 + ((i + 1) * 280) / N];
    walls(S, plan(inset(h0)), plan(inset(h1)), y + h0, y + h1, { layer: 'sky', c: silver, floors: 4, seed: i * 11 });
  }
  // the fins that run round every few floors
  for (let h = 12; h < 290; h += 8.2) {
    const [p, q] = [plan(inset(h) * 1.006), plan(inset(h) * 1.006)];
    walls(S, p, q, y + h, y + h + 0.7, { layer: 'smooth', c: paint('#eef1f1') });
  }
  for (let i = 0; i < 5; i++) {
    const [h0, h1] = [292 + i * 7, 292 + (i + 1) * 7];
    const k = (h: number) => inset(h) * (h < 318 ? 1 : 1 - 0.28 * ((h - 318) / 9) ** 2);
    walls(S, plan(k(h0)), plan(k(h1)), y + h0, y + h1, { layer: 'fins', c: paint('#dfe5e7'), glow: 0.4 });
  }
  top(S, plan(0.45), y + 326.5, { layer: 'steel', c: paint('#c5cbcd') });
  for (let i = 0; i < 36; i += 2) g.lights.push(...up(plan(inset(300))[i], y + 300 + (i % 4) * 5), 0.55, 0.75, 1);
};

/** 555 California: dark red granite, its face all bays, its top cut away in steps */
const carnelian: Build = (g, ring, y, h) => {
  const S = g.walls;
  const c = paint('#6d4a41');
  const f = frameOf(ring);
  block(S, ring, y - 6, y + h - 22, { layer: 'pairs', c, floors: 52 }, { layer: 'roof', c: paint('#6a625b') });
  block(S, scaled(ring, ...f.at(-f.l * 0.12, 0), 0.76), y + h - 22, y + h - 9, { layer: 'pairs', c, floors: 3 }, { layer: 'roof', c: paint('#6a625b') });
  block(S, scaled(ring, ...f.at(f.l * 0.1, 0), 0.5), y + h - 9, y + h, { layer: 'fins', c }, { layer: 'roof', c: paint('#6a625b') });
};

/* --- The waterfront and the hills ----------------------------------------------------- */

/** Coit Tower: a fluted column of concrete, 64 m, open at the top */
const coit: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const c = paint('#e4dccb');
  const shade = dim(c, 0.86);
  block(S, f.ring(0, 0, 19, 19), y - 4, y + 5.6, { layer: 'concrete', c });
  block(S, round(f.x, f.z, 9.6, 32), y + 5.6, y + 8.4, { layer: 'concrete', c });
  // (twenty-four flutes: a ring that goes in and out)
  const N = 24;
  const flutes = (r: number, deep: number): V2[] =>
    Array.from({ length: N * 4 }, (_, i) => {
      const a = (i / (N * 4)) * Math.PI * 2;
      const k = r - (i % 4 === 0 ? 0 : i % 4 === 2 ? deep : deep * 0.7);
      return [f.x + k * Math.cos(a), f.z + k * Math.sin(a)];
    });
  walls(S, flutes(6.7, 0.62), flutes(6.1, 0.5), y + 8.4, y + 50.5, { layer: 'concrete', c, low: 0.96 });
  block(S, round(f.x, f.z, 6.6, 40), y + 50.5, y + 52, { layer: 'concrete', c });
  // the loggia: an arch between every two piers, and dark within
  walls(S, round(f.x, f.z, 4.3, 24), round(f.x, f.z, 4.3, 24), y + 52, y + 60, { layer: 'smooth', c: paint('#6f675a') });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    block(S, oblong(f.x + cx * 5.7, f.z + cz * 5.7, cx, cz, 1, 1.5), y + 52, y + 58, { layer: 'concrete', c });
    block(S, oblong(f.x + Math.cos(a + 0.26) * 5.6, f.z + Math.sin(a + 0.26) * 5.6, Math.cos(a + 0.26), Math.sin(a + 0.26), 0.8, 3), y + 57, y + 58.4, { layer: 'concrete', c: shade });
  }
  block(S, round(f.x, f.z, 6.3, 40), y + 58, y + 60.4, { layer: 'concrete', c });
  // the small arches of its crown
  walls(S, round(f.x, f.z, 4.4, 24), round(f.x, f.z, 4.4, 24), y + 60.4, y + 64, { layer: 'smooth', c: paint('#7d7466') });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    block(S, oblong(f.x + Math.cos(a) * 5.2, f.z + Math.sin(a) * 5.2, Math.cos(a), Math.sin(a), 0.6, 0.62), y + 60.4, y + 63, { layer: 'concrete', c });
  }
  block(S, round(f.x, f.z, 5.6, 40), y + 63, y + 64.2, { layer: 'concrete', c });
  for (let i = 0; i < 8; i++) g.lights.push(f.x + Math.cos(i * 0.785) * 7, y + 51, f.z + Math.sin(i * 0.785) * 7, 1, 0.86, 0.6);
};

/** The Ferry Building: 200 m of arches along the Embarcadero, and its clock tower */
const ferry: Build = (g, ring, y) => {
  const f = toward(frameOf(ring), 0, 0);
  const S = g.walls;
  const c = paint('#d3cdbd');
  const roof = paint('#8d8a83');
  const long = f.w;
  const deep = f.l;
  const stone: Wear = { layer: 'smooth', c };
  // two floors of arches, a cornice, and the long skylit roof
  walls(S, f.ring(0, 0, deep, long), f.ring(0, 0, deep, long), y - 3, y + 9.4, { layer: 'arcade', c, floors: 1 });
  walls(S, f.ring(0, 0, deep, long), f.ring(0, 0, deep, long), y + 9.4, y + 14.6, { layer: 'beaux', c, floors: 1 });
  block(S, f.ring(0, 0, deep + 1, long + 1), y + 9.1, y + 9.7, stone);
  block(S, f.ring(0, 0, deep + 1.6, long + 1.6), y + 14.6, y + 15.6, stone, { layer: 'roof', c: roof });
  for (const s of [-1, 1]) {
    const [e, m] = [(deep / 2) * 0.9, 0];
    const p = (u: number, v: number, h: number) => up(f.at(u, v), y + h);
    const L = long / 2 - 1;
    const slope = [p(s * e, -L, 15.6), p(s * e, L, 15.6), p(s * 4, L, 20.4), p(s * 4, -L, 20.4)];
    S.shape(s > 0 ? slope.reverse() : slope, -f.uz, f.ux, 'roof', roof);
    const light = [p(s * 4, -L, 20.4), p(s * 4, L, 20.4), p(m, L, 23), p(m, -L, 23)];
    S.shape(s > 0 ? light.reverse() : light, -f.uz, f.ux, 'glass', paint('#b8c8cd'));
    const gable = [p(-e, s * L, 15.6), p(e, s * L, 15.6), p(4, s * L, 20.4), p(0, s * L, 23), p(-4, s * L, 20.4)];
    S.shape(s > 0 ? gable.reverse() : gable, f.ux, f.uz, 'stone', c);
  }
  // the middle of its front: a taller block, three great arches and its paired columns
  const front = deep / 2;
  block(S, f.ring(front - 5, 0, 14, 41), y - 3, y + 17.5, { layer: 'arcade', c, floors: 2 }, { layer: 'roof', c: roof });
  block(S, f.ring(front - 5, 0, 15.4, 42.4), y + 17.5, y + 18.8, stone);
  for (let k = -3; k <= 3; k += 2) for (const e of [-1.1, 1.1]) columns(S, [f.at(front + 3, k * 5.8 + e)], y + 6.8, y + 16.4, 0.62, c, 9);
  // the tower, after Seville's: a plain shaft, the clocks, then lantern upon lantern
  const t = f.at(front - 9, 0);
  const at = (u: number, v: number): V2 => [t[0] + f.ux * u - f.uz * v, t[1] + f.uz * u + f.ux * v];
  const sq = (s: number) => oblong(t[0], t[1], f.ux, f.uz, s, s);
  block(S, sq(10.8), y + 14, y + 38, { layer: 'stone', c });
  for (const s of [0, 1, 2, 3]) {
    const [nx, nz] = [[f.ux, f.uz], [-f.uz, f.ux], [-f.ux, -f.uz], [f.uz, -f.ux]][s];
    // (slits up the shaft, pilasters at its corners)
    for (const h of [22, 28, 34]) for (const v of [-2.4, 0, 2.4]) block(S, oblong(t[0] + nx * 5.4 - nz * v, t[1] + nz * 5.4 + nx * v, nx, nz, 0.16, 0.9), y + h, y + h + 3.2, { layer: 'smooth', c: paint('#4c4a45') });
    for (const v of [-4.7, 4.7]) beam(S, [t[0] + nx * 5.5 - nz * v, y + 16, t[1] + nz * 5.5 + nx * v], [t[0] + nx * 5.5 - nz * v, y + 46, t[1] + nz * 5.5 + nx * v], 1.1, 0.5, stone);
    clock(S, t[0] + nx * 5.65, y + 43, t[1] + nz * 5.65, nx, nz, 3.35);
    g.lights.push(t[0] + nx * 7, y + 43, t[1] + nz * 7, 1, 0.93, 0.75);
  }
  block(S, sq(11.2), y + 38, y + 39, stone);
  block(S, sq(11), y + 39, y + 47.4, { layer: 'smooth', c });
  block(S, sq(12.6), y + 47.4, y + 48.4, stone);
  const open = (size: number, y0: number, y1: number, n: number, r: number) => {
    block(S, sq(size * 0.56), y0, y1, { layer: 'smooth', c: dim(c, 0.72) });
    const e = size / 2 - r;
    const pts: V2[] = [];
    for (let i = 0; i < n; i++) {
      const v = -e + (2 * e * i) / (n - 1);
      pts.push(at(e, v), at(-e, v));
      if (i && i < n - 1) pts.push(at(v, e), at(v, -e));
    }
    columns(S, pts, y0, y1, r, c, 8);
  };
  open(9.4, y + 48.4, y + 55, 5, 0.42);
  block(S, sq(10.2), y + 55, y + 56, stone);
  open(6.8, y + 56, y + 61.6, 4, 0.36);
  block(S, sq(7.4), y + 61.6, y + 62.4, stone);
  columns(S, Array.from({ length: 8 }, (_, i): V2 => [t[0] + 2 * Math.cos((i * Math.PI) / 4), t[1] + 2 * Math.sin((i * Math.PI) / 4)]), y + 62.4, y + 67, 0.26, c, 7);
  block(S, round(t[0], t[1], 2.7, 20), y + 67, y + 67.7, stone);
  turned(S, t[0], t[1], domed(2.5, y + 67.7, 3.4, 6, 0.1), 18, stone);
  flag(g, t[0], y + 71, t[1], 11);
};

/** City Hall: four floors of granite, and the fifth-largest dome there is */
const cityHall: Build = (g, ring, y) => {
  const f = toward(frameOf(ring), 300, 0);
  const S = g.walls;
  const c = paint('#d6d1c4');
  const [SLATE, GOLD] = [paint('#5f6a70'), paint('#c9a24a')];
  const stone: Wear = { layer: 'smooth', c };
  walls(S, ring, ring, y - 3, y + 7.4, { layer: 'stone', c: dim(c, 0.94) });
  walls(S, ring, ring, y + 7.4, y + 21.6, { layer: 'beaux', c, floors: 3 });
  const lip = scaled(ring, f.x, f.z, 1.012);
  block(S, lip, y + 7, y + 7.8, stone);
  block(S, lip, y + 21.6, y + 23, stone, { layer: 'roof', c: paint('#9d9a92') });
  block(S, scaled(ring, f.x, f.z, 0.94), y + 23, y + 25.6, { layer: 'beaux', c, floors: 1 }, { layer: 'roof', c: paint('#9d9a92') });
  // a temple front on either street, up its steps
  for (const s of [1, -1]) {
    const u = (f.l / 2) * s;
    const row = [-14, -9.4, -4.7, 0, 4.7, 9.4, 14].map((v) => f.at(u + s * 3.2, v));
    block(S, f.ring(u + s * 1, 0, 8, 34), y - 2, y + 7.6, { layer: 'arcade', c, floors: 1, bays: 7 });
    columns(S, row, y + 7.6, y + 20, 0.92, c, 14);
    block(S, f.ring(u + s * 1, 0, 8.4, 35), y + 20, y + 22.6, stone);
    const [p, q] = [f.at(u + s * 5, s * 17.5), f.at(u + s * 5, -s * 17.5)];
    pediment(S, p, q, y + 22.6, 6, [-f.ux * s, -f.uz * s], 12, c, paint('#8b9297'));
    steps(S, ...f.at(u + s * 5, 0), f.ux * s, f.uz * s, 26, y - 0.6, y + 2, 5, 7, c);
  }
  // the dome: a square base, the drum in its colonnade, the shell and its lantern
  block(S, f.ring(0, 0, 40, 40), y + 23, y + 31, { layer: 'beaux', c, floors: 2 }, { layer: 'roof', c: paint('#9d9a92') });
  block(S, round(f.x, f.z, 18.6, 48), y + 31, y + 35, { layer: 'stone', c });
  walls(S, round(f.x, f.z, 13.6, 48), round(f.x, f.z, 13.6, 48), y + 35, y + 47.6, { layer: 'beaux', c, floors: 2, bays: 1 });
  const ringOf = (r: number, n: number, from = 0): V2[] => Array.from({ length: n }, (_, i) => [f.x + r * Math.cos(from + (i / n) * Math.PI * 2), f.z + r * Math.sin(from + (i / n) * Math.PI * 2)]);
  columns(S, ringOf(16.7, 36), y + 35, y + 46.6, 0.68, c, 9);
  block(S, round(f.x, f.z, 18, 48), y + 46.6, y + 48.4, stone);
  walls(S, round(f.x, f.z, 15.2, 48), round(f.x, f.z, 15.2, 48), y + 48.4, y + 54, { layer: 'beaux', c, floors: 1, bays: 1 });
  block(S, round(f.x, f.z, 16, 48), y + 54, y + 55.2, stone);
  turned(S, f.x, f.z, domed(15, y + 55.2, 17.6, 12, 2.6), 48, { layer: 'smooth', c: SLATE });
  // (its gilt: a rib every fifteen degrees, and swags between them)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const line = domed(15.15, y + 55.2, 17.6, 10, 2.7).map(([r, h]): V3 => [f.x + r * Math.cos(a), h, f.z + r * Math.sin(a)]);
    tube(S, line, 0.24, 5, i % 2 ? blend(SLATE, GOLD, 0.45) : GOLD);
    const [r, h] = domed(15.1, y + 55.2, 17.6, 10, 2.7)[2];
    turned(S, f.x + r * Math.cos(a + 0.13), f.z + r * Math.sin(a + 0.13), domed(0.9, h - 0.4, 1.4, 3), 7, { layer: 'smooth', c: GOLD });
  }
  block(S, round(f.x, f.z, 3.5, 24), y + 72.6, y + 74, { layer: 'smooth', c: GOLD });
  walls(S, round(f.x, f.z, 2, 16), round(f.x, f.z, 2, 16), y + 74, y + 81, { layer: 'smooth', c: paint('#77756c') });
  columns(S, ringOf(2.8, 12), y + 74, y + 81, 0.26, GOLD, 7);
  block(S, round(f.x, f.z, 3.3, 24), y + 81, y + 82, { layer: 'smooth', c: GOLD });
  turned(S, f.x, f.z, [...domed(2.9, y + 82, 4, 5, 0.9), [0.5, y + 88], [0.12, y + 93.6]], 16, { layer: 'smooth', c: GOLD });
  for (const p of ringOf(18, 12)) g.lights.push(...up(p, y + 37), 1, 0.85, 0.62);
};

/** The Palace of Fine Arts: a rotunda like a ruin's dream of Rome, at the edge of its lagoon */
const palace: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const [c, OCHRE, DOME] = [paint('#cfae84'), paint('#b98a5e'), paint('#c28a5f')];
  const stone: Wear = { layer: 'stucco', c };
  const R = 21;
  const face = (i: number) => (i / 8) * Math.PI * 2 + Math.PI / 8;
  const eight = (r: number, from = 0): V2[] => round(f.x, f.z, r, 8, from);
  // eight piers, an arch between each pair, columns in twos before every pier
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const [ux, uz] = [Math.cos(a), Math.sin(a)];
    const pier = oblong(f.x + ux * (R - 3), f.z + uz * (R - 3), ux, uz, 6.5, 8.4);
    block(S, pier, y - 2, y + 27, stone);
    const spots: V2[] = [];
    for (const v of [-3.1, 3.1]) spots.push([f.x + ux * (R + 2) - uz * v, f.z + uz * (R + 2) + ux * v]);
    block(S, oblong(f.x + ux * (R + 1.7), f.z + uz * (R + 1.7), ux, uz, 4.6, 9.4), y - 2, y + 3, stone);
    columns(S, spots, y + 3, y + 22.4, 1.05, OCHRE, 14);
    block(S, oblong(f.x + ux * (R + 1.2), f.z + uz * (R + 1.2), ux, uz, 5, 9.6), y + 22.4, y + 25.4, stone);
    // (an urn on each)
    turned(S, f.x + ux * (R + 2), f.z + uz * (R + 2), [[0.7, y + 25.4], [1.6, y + 27.4], [1.2, y + 28.6], [1.7, y + 29.2]], 10, stone);
    // the arch: a curve of blocks from pier to pier
    const b = face(i);
    const [nx, nz] = [Math.cos(b), Math.sin(b)];
    const apothem = (R - 3) * Math.cos(Math.PI / 8);
    const half = apothem * Math.tan(Math.PI / 8) - 3.2;
    const N = 12;
    const at = (t: number, r: number, out: number): V3 => [f.x + nx * (apothem + out) - nz * Math.cos(t) * r, y + 17 + Math.sin(t) * r, f.z + nz * (apothem + out) + nx * Math.cos(t) * r];
    for (let k = 0; k < N; k++) {
      const [t0, t1] = [(k / N) * Math.PI, ((k + 1) / N) * Math.PI];
      for (const [out, side] of [[2.8, 1], [-2.8, -1]]) {
        // the wall over it, up to the entablature
        const lid = (t: number): V3 => {
          const p = at(t, half + 0.6, out);
          return [p[0], y + 27, p[2]];
        };
        const q: V3[] = [at(t0, half, out), at(t1, half, out), lid(t1), lid(t0)];
        S.shape(side > 0 ? q : q.reverse(), -nz, nx, 'stucco', c);
      }
      const soffit: V3[] = [at(t0, half, 2.8), at(t0, half, -2.8), at(t1, half, -2.8), at(t1, half, 2.8)];
      S.shape(soffit, nx, nz, 'panel', dim(OCHRE, 0.92));
    }
  }
  // the frieze and cornice, the attic with its panels, and the dome
  block(S, eight(R + 1.4), y + 27, y + 29.4, { layer: 'panel', c: OCHRE });
  block(S, eight(R + 2.4), y + 29.4, y + 30.4, { layer: 'dentils', c });
  walls(S, eight(R - 1.6), eight(R - 1.6), y + 30.4, y + 36, { layer: 'panel', c });
  block(S, eight(R - 0.6), y + 36, y + 37, stone);
  turned(S, f.x, f.z, domed(R - 2.6, y + 36.6, 12.8, 10, 0.4), 40, { layer: 'smooth', c: DOME });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    tube(S, domed(R - 2.5, y + 36.6, 12.8, 8, 0.5).map(([r, h]): V3 => [f.x + r * Math.cos(a), h, f.z + r * Math.sin(a)]), 0.28, 5, dim(DOME, 0.86));
  }
  // (and its inside, coffered, as you see it from under)
  const under = domed(R - 5, y + 27, 10, 8, 0.3);
  turned(S, f.x, f.z, [...under].reverse(), 32, { layer: 'panel', c: paint('#a56f49') });
  for (let i = 0; i < 8; i++) g.lights.push(f.x + Math.cos(face(i)) * 17, y + 3, f.z + Math.sin(face(i)) * 17, 1, 0.7, 0.36);
};

/* --- Churches ------------------------------------------------------------------------- */

const spire = (S: Sheet, x: number, z: number, ux: number, uz: number, size: number, y0: number, y1: number, w: Wear, n = 8) => {
  const ring = n === 4 ? oblong(x, z, ux, uz, size, size) : round(x, z, size / 2 / Math.cos(Math.PI / 8), 8, Math.atan2(uz, ux) + Math.PI / 8);
  walls(S, ring, scaled(ring, x, z, 0.02), y0, y1, w);
};
const cross = (S: Sheet, x: number, y: number, z: number, ux: number, uz: number, h: number, c: Paint) => {
  beam(S, [x, y, z], [x, y + h, z], h * 0.1, h * 0.1, { layer: 'smooth', c });
  beam(S, [x + uz * h * 0.28, y + h * 0.68, z - ux * h * 0.28], [x - uz * h * 0.28, y + h * 0.68, z + ux * h * 0.28], h * 0.1, h * 0.1, { layer: 'smooth', c });
};
/** a window or a door, set just off a wall that faces (nx, nz): a pointed or a round head */
function opening(S: Sheet, x: number, z: number, nx: number, nz: number, y: number, w: number, h: number, c: Paint, pointed: boolean, out = 0.12, glow = 0) {
  const [tx, tz] = [-nz, nx];
  const head = pointed ? w * 0.85 : w / 2;
  const pts: V2[] = [[w / 2, 0]];
  for (let k = 0; k <= 8; k++) {
    const t = (k / 8) * Math.PI;
    pts.push(pointed ? [(w / 2) * (1 - (k / 8) * 2), h - head + head * Math.sin(Math.PI / 2) * (1 - Math.abs(1 - k / 4) ** 1.7)] : [(w / 2) * Math.cos(t), h - head + head * Math.sin(t)]);
  }
  pts.push([-w / 2, 0]);
  const shape = pts.map(([a, b]): V3 => [x + tx * a + nx * out, y + b, z + tz * a + nz * out]);
  const first = shape.map((p, i) => S.vert(...p, nx, 0, nz, pts[i][0] / 4, pts[i][1] / 4, c, glow, LAYER.smooth.index, 5));
  for (let i = 1; i + 1 < first.length; i++) S.tri(first[0], first[i + 1], first[i]);
}

/** Grace Cathedral: French Gothic in concrete, two towers and a copper flèche */
const grace: Build = (g, ring, y) => {
  // (its towers stand at its east end, over the steps)
  const f = toward(frameOf(ring), 2000, -1385);
  const S = g.walls;
  const c = paint('#cdc6b8');
  const [LEAD, GLASS] = [paint('#74807c'), paint('#39424f')];
  const w: Wear = { layer: 'concrete', c };
  const e = f.l / 2;
  block(S, f.ring(-4, 0, f.l - 14, 30), y - 6, y + 13, w, { layer: 'roof', c: LEAD });
  block(S, f.ring(-4, 0, f.l - 14, 14), y + 13, y + 27, w);
  block(S, f.ring(-22, 0, 14, 40), y - 6, y + 27, w);
  // steep roofs over the nave and the crossing
  const gable = (u0: number, u1: number, v0: number, v1: number, y0: number, rise: number, along: boolean) => {
    const p = (u: number, v: number, h: number) => up(f.at(u, v), h);
    if (along) {
      S.shape([p(u0, v0, y0), p(u1, v0, y0), p(u1, 0, y0 + rise), p(u0, 0, y0 + rise)].reverse(), f.ux, f.uz, 'shingles', LEAD);
      S.shape([p(u1, v1, y0), p(u0, v1, y0), p(u0, 0, y0 + rise), p(u1, 0, y0 + rise)].reverse(), f.ux, f.uz, 'shingles', LEAD);
      S.shape([p(u0, v1, y0), p(u0, v0, y0), p(u0, 0, y0 + rise)].reverse(), -f.uz, f.ux, 'concrete', c);
    } else {
      const m = (u0 + u1) / 2;
      S.shape([p(u0, v1, y0), p(u0, v0, y0), p(m, v0, y0 + rise), p(m, v1, y0 + rise)].reverse(), -f.uz, f.ux, 'shingles', LEAD);
      S.shape([p(u1, v0, y0), p(u1, v1, y0), p(m, v1, y0 + rise), p(m, v0, y0 + rise)].reverse(), -f.uz, f.ux, 'shingles', LEAD);
      for (const [v, s] of [[v0, -1], [v1, 1]]) {
        const t = [p(u0, v, y0), p(u1, v, y0), p(m, v, y0 + rise)];
        S.shape(s > 0 ? t.reverse() : t, f.ux, f.uz, 'concrete', c);
      }
    }
  };
  gable(-f.l / 2 + 3, e - 11, -7, 7, y + 27, 9, true);
  gable(-29, -15, -20, 20, y + 27, 9, false);
  spire(S, ...f.at(-22, 0), f.ux, f.uz, 4, y + 34, y + 75, { layer: 'smooth', c: paint('#7fa093') });
  // buttresses and windows down each side
  for (const s of [-1, 1])
    for (let u = -f.l / 2 + 10; u < e - 12; u += 7.4) {
      if (u > -31 && u < -13) continue;
      const [nx, nz] = [-f.uz * s, f.ux * s];
      block(S, f.ring(u, s * 16, 1.3, 3), y - 6, y + 17, w);
      const [a, b] = [f.at(u, s * 15.5), f.at(u, s * 7)];
      beam(S, up(a, y + 16), up(b, y + 23), 0.8, 1, w);
      opening(S, ...f.at(u + 3.7, s * 15), nx, nz, y + 3, 3, 8, GLASS, true, 0.12, 0.5);
      opening(S, ...f.at(u + 3.7, s * 7), nx, nz, y + 16, 3, 9, GLASS, true, 0.12, 0.5);
    }
  // the front: a tower either side of the rose
  for (const s of [-1, 1]) {
    const t = f.at(e - 6, s * 12);
    const sq = (k: number) => oblong(t[0], t[1], f.ux, f.uz, k, k);
    block(S, sq(11.4), y - 6, y + 33, w);
    block(S, sq(10.4), y + 33, y + 50, w);
    block(S, sq(11), y + 50, y + 52, { layer: 'brackets', c });
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const q: V2 = [t[0] + f.ux * a * 5 - f.uz * b * 5, t[1] + f.uz * a * 5 + f.ux * b * 5];
      block(S, oblong(...q, f.ux, f.uz, 2.2, 2.2), y - 6, y + 52, w);
      spire(S, ...q, f.ux, f.uz, 2, y + 52, y + 57, w, 4);
    }
    for (const [nx, nz] of [[f.ux, f.uz], [-f.ux, -f.uz], [-f.uz, f.ux], [f.uz, -f.ux]])
      for (const v of [-2.1, 2.1]) {
        opening(S, t[0] + nx * 5.2 - nz * v, t[1] + nz * 5.2 + nx * v, nx, nz, y + 35, 2.6, 13, paint('#4e4a43'), true, 0.15);
        opening(S, t[0] + nx * 5.7 - nz * v, t[1] + nz * 5.7 + nx * v, nx, nz, y + 19, 2.2, 9, GLASS, true, 0.15, 0.4);
      }
    opening(S, ...f.at(e - 0.3, s * 12), f.ux, f.uz, y + 0.4, 4.2, 7.6, paint('#4a3a2c'), true, 0.3);
  }
  block(S, f.ring(e - 7, 0, 10, 14), y - 6, y + 30, w);
  opening(S, ...f.at(e - 2, 0), f.ux, f.uz, y + 0.4, 6.4, 10, paint('#9a7638'), true, 0.3);
  const [rx, rz] = f.at(e - 2, 0);
  const rose = (r: number, out: number, col: Paint, glow: number) => {
    const ids = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2;
      return S.vert(rx - f.uz * Math.cos(a) * r + f.ux * out, y + 20.5 + Math.sin(a) * r, rz + f.ux * Math.cos(a) * r + f.uz * out, f.ux, 0, f.uz, 0, 0, col, glow, LAYER.smooth.index, 9);
    });
    for (let i = 1; i + 1 < 28; i++) S.tri(ids[0], ids[i + 1], ids[i]);
  };
  rose(5.2, 0.1, c, 0);
  rose(4.5, 0.2, paint('#43507a'), 0.8);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    beam(S, [rx + f.ux * 0.3, y + 20.5, rz + f.uz * 0.3], [rx - f.uz * Math.cos(a) * 4.6 + f.ux * 0.3, y + 20.5 + Math.sin(a) * 4.6, rz + f.ux * Math.cos(a) * 4.6 + f.uz * 0.3], 0.3, 0.3, w);
  }
  steps(S, ...f.at(e, 0), f.ux, f.uz, 30, y - 4, y + 0.4, 9, 12, c);
};

/** Saints Peter and Paul, over Washington Square: two white spires, 58 m */
const peterPaul: Build = (g, ring, y) => {
  // (it faces the square, to the south)
  const f = toward(frameOf(ring), 740, -2100);
  const S = g.walls;
  const c = paint('#ebe5d8');
  const w: Wear = { layer: 'stucco', c };
  const e = f.l / 2;
  block(S, f.ring(-3, 0, f.l - 6, Math.min(f.w, 26)), y - 3, y + 18, w, { layer: 'roof', c: paint('#8f8a82') });
  const [p, q] = [f.at(e - 1, 8.5), f.at(e - 1, -8.5)];
  block(S, f.ring(e - 5, 0, 9, 16), y - 3, y + 23, w);
  pediment(S, p, q, y + 23, 7, [-f.ux, -f.uz], f.l - 8, c, paint('#8f8a82'));
  for (const s of [-1, 1]) {
    const t = f.at(e - 5, s * 11.5);
    const sq = (k: number) => oblong(t[0], t[1], f.ux, f.uz, k, k);
    block(S, sq(8.6), y - 3, y + 24, w);
    block(S, sq(9.2), y + 24, y + 25, w);
    block(S, sq(7.6), y + 25, y + 34, w);
    block(S, sq(8.2), y + 34, y + 35, w);
    for (const [nx, nz] of [[f.ux, f.uz], [-f.ux, -f.uz], [-f.uz, f.ux], [f.uz, -f.ux]]) {
      opening(S, t[0] + nx * 3.8, t[1] + nz * 3.8, nx, nz, y + 26, 3, 6.8, paint('#4a463f'), true, 0.15);
      opening(S, t[0] + nx * 4.3, t[1] + nz * 4.3, nx, nz, y + 12, 2, 7, paint('#4a463f'), true, 0.15);
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) spire(S, t[0] + (f.ux * a - f.uz * b) * 3.4, t[1] + (f.uz * a + f.ux * b) * 3.4, f.ux, f.uz, 1.4, y + 35, y + 41, w, 4);
    spire(S, t[0], t[1], f.ux, f.uz, 7, y + 35, y + 57, { layer: 'smooth', c });
    cross(S, t[0], y + 56.4, t[1], f.ux, f.uz, 2.6, paint('#c9a24a'));
  }
  for (const v of [-5.6, 0, 5.6]) opening(S, ...f.at(e - 0.5, v), f.ux, f.uz, y + 0.6, v ? 2.8 : 3.8, v ? 6 : 8, paint('#5a4632'), true, 0.2);
  const [rx, rz] = f.at(e - 0.5, 0);
  for (const [r, out, col] of [[3.6, 0.15, dim(c, 0.9)], [3, 0.25, paint('#3f4a5e')]] as [number, number, Paint][]) {
    const pts = Array.from({ length: 24 }, (_, i): V3 => [rx - f.uz * Math.cos((i / 12) * Math.PI) * r + f.ux * out, y + 15 + Math.sin((i / 12) * Math.PI) * r, rz + f.ux * Math.cos((i / 12) * Math.PI) * r + f.uz * out]);
    S.shape(pts.reverse(), -f.uz, f.ux, 'smooth', col);
  }
  steps(S, ...f.at(e - 0.5, 0), f.ux, f.uz, 22, y - 2, y + 0.6, 5, 9, c);
};

/** Mission Dolores' basilica: Spanish baroque, two towers that don't match */
const basilica: Build = (g, ring, y) => {
  const f = toward(frameOf(ring), -560, 1650);
  const S = g.walls;
  const c = paint('#e8dcc3');
  const w: Wear = { layer: 'stucco', c };
  const TILE = paint('#a8593c');
  const e = f.l / 2;
  block(S, f.ring(-3, 0, f.l - 7, f.w * 0.82), y - 3, y + 11, w, { layer: 'tiles', c: TILE });
  block(S, f.ring(-3, 0, f.l - 7, f.w * 0.42), y + 11, y + 17, w, { layer: 'tiles', c: TILE });
  turned(S, ...f.at(-f.l * 0.28, 0), [[6.4, y + 17], [6.4, y + 20], ...domed(6.2, y + 20, 6, 7, 0.2)], 20, { layer: 'smooth', c: paint('#c98d4e') });
  block(S, f.ring(e - 4, 0, 6, 16), y - 3, y + 17, w);
  pediment(S, f.at(e - 1, 7), f.at(e - 1, -7), y + 17, 4, [-f.ux, -f.uz], 5, c, TILE);
  for (const [s, high, size] of [[-1, 25, 7.4], [1, 18, 6.4]]) {
    const t = f.at(e - 4, s * 11.2);
    const sq = (k: number) => oblong(t[0], t[1], f.ux, f.uz, k, k);
    block(S, sq(size), y - 3, y + high * 0.62, w);
    block(S, sq(size + 0.8), y + high * 0.62, y + high * 0.62 + 0.7, { layer: 'brackets', c });
    block(S, sq(size * 0.8), y + high * 0.62, y + high, { layer: 'panel', c });
    for (const [nx, nz] of [[f.ux, f.uz], [-f.ux, -f.uz], [-f.uz, f.ux], [f.uz, -f.ux]]) opening(S, t[0] + nx * size * 0.4, t[1] + nz * size * 0.4, nx, nz, y + high * 0.68, size * 0.34, high * 0.24, paint('#4b4136'), false, 0.2);
    block(S, sq(size * 0.9), y + high, y + high + 0.7, { layer: 'dentils', c });
    turned(S, t[0], t[1], domed(size * 0.36, y + high + 0.7, size * 0.5, 7, 0.1), 16, { layer: 'smooth', c: paint('#c98d4e') });
    cross(S, t[0], y + high + size * 0.5 + 0.5, t[1], f.ux, f.uz, 1.8, paint('#5a4a35'));
  }
  // the carving round its door
  opening(S, ...f.at(e - 1, 0), f.ux, f.uz, y, 5.4, 12, dim(c, 0.9), false, 0.15);
  opening(S, ...f.at(e - 1, 0), f.ux, f.uz, y, 3.2, 5.8, paint('#54371f'), false, 0.3);
  opening(S, ...f.at(e - 1, 0), f.ux, f.uz, y + 8, 2.6, 3.4, paint('#40505c'), false, 0.3, 0.6);
};

/** …and the old mission beside it, 1791: adobe, four columns, a tiled roof */
const oldMission: Build = (g, ring, y) => {
  const f = toward(frameOf(ring), -560, 1650);
  const S = g.walls;
  const c = paint('#f2ece0');
  const TILE = paint('#a4553a');
  const [e, w] = [f.l / 2, Math.min(f.w, 12)];
  block(S, f.ring(0, 0, f.l, w), y - 3, y + 7, { layer: 'stucco', c });
  pediment(S, f.at(e + 1.4, w / 2 + 1), f.at(e + 1.4, -w / 2 - 1), y + 7, 4.4, [-f.ux, -f.uz], f.l + 2, c, TILE);
  for (const v of [-4.4, -2.2, 2.2, 4.4]) columns(S, [f.at(e + 0.7, v)], y - 0.4, y + 4.6, 0.5, c, 12);
  block(S, f.ring(e + 0.6, 0, 1.8, w), y + 4.6, y + 5.4, { layer: 'planks', c: paint('#7a5639') });
  for (const v of [-4.4, -2.2, 2.2, 4.4]) columns(S, [f.at(e + 0.7, v)], y + 5.4, y + 7.4, 0.24, c, 8);
  opening(S, ...f.at(e, 0), f.ux, f.uz, y, 2.4, 3.6, paint('#6b4526'), false, 0.12);
};

/* --- The parks ------------------------------------------------------------------------- */

/** The Conservatory of Flowers: a white wooden glasshouse, 1879 */
const conservatory: Build = (g, ring, y) => {
  const f = toward(frameOf(ring), -3600, 900);
  const S = g.walls;
  const [WHITE, PANE] = [paint('#f4f4ef'), paint('#c9dadb')];
  const rib: Wear = { layer: 'smooth', c: WHITE };
  const long = f.w;
  // an arched glass wing: from v0 to v1, its section a pointed curve
  const wing = (u: number, v0: number, v1: number, half: number, wall: number, rise: number, along: boolean) => {
    const at = (a: number, s: number, h: number): V3 => up(along ? f.at(u + a, s) : f.at(s, u + a), y + h);
    const n = Math.max(2, Math.round((v1 - v0) / 1.6));
    const line: V2[] = [];
    for (let k = 0; k <= 12; k++) {
      const t = (k / 12) * Math.PI;
      line.push([half * Math.cos(t), wall + rise * Math.sin(t) ** 0.85]);
    }
    for (const [a, s] of [[half, 1], [-half, -1]]) {
      const q = [at(a, v0, 0), at(a, v1, 0), at(a, v1, wall), at(a, v0, wall)];
      S.shape((s > 0) === along ? q.reverse() : q, 0, 0, 'smooth', WHITE);
    }
    for (let k = 0; k < 12; k++) {
      const [p, q] = [line[k], line[k + 1]];
      const s = [at(p[0], v0, p[1]), at(p[0], v1, p[1]), at(q[0], v1, q[1]), at(q[0], v0, q[1])];
      const uv = (v1 - v0) / 3;
      const quad = along ? [s[1], s[0], s[3], s[2]] : s;
      S.quad(quad[0], quad[1], quad[2], quad[3], 0, 0, uv, 0.5, PANE, LAYER.smooth.index);
    }
    for (let i = 0; i <= n; i++) {
      const v = v0 + ((v1 - v0) * i) / n;
      tube(S, line.map(([a, h]) => at(a, v, h + 0.05)), 0.09, 4, WHITE);
    }
    for (const v of [v0, v1]) {
      const pts = line.map(([a, h]) => at(a, v, h));
      const end = [at(half, v, 0), ...pts, at(-half, v, 0)];
      S.shape((v === v1) === along ? end.reverse() : end, 0, 0, 'smooth', PANE);
    }
  };
  const half = long / 2;
  wing(0, 9, half - 5, 5, 2.6, 4.4, true);
  wing(0, -half + 5, -9, 5, 2.6, 4.4, true);
  for (const s of [-1, 1]) wing(s * (half - 9), -8, 8, 5.4, 2.8, 5, false);
  wing(0, 6, 15, 5, 3, 5, false);
  // the middle: eight-sided, a clerestory, and the dome
  const eight = (r: number) => round(f.x, f.z, r, 16);
  walls(S, eight(10), eight(10), y, y + 5.6, { layer: 'smooth', c: PANE });
  block(S, eight(10.4), y + 5.6, y + 6.2, rib);
  turned(S, f.x, f.z, [[9.8, y + 6.2], [8.9, y + 7.6], [7.4, y + 8.4]], 16, { layer: 'smooth', c: PANE });
  walls(S, eight(7.3), eight(7.3), y + 8.2, y + 10.8, { layer: 'smooth', c: PANE });
  block(S, eight(7.7), y + 10.8, y + 11.2, rib);
  turned(S, f.x, f.z, domed(7.2, y + 11.2, 5.8, 9, 0.8), 32, { layer: 'smooth', c: PANE });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    tube(S, domed(7.25, y + 11.2, 5.85, 8, 0.8).map(([r, h]): V3 => [f.x + r * Math.cos(a), h, f.z + r * Math.sin(a)]), 0.1, 4, WHITE);
    for (const r of [10, 7.3]) beam(S, [f.x + r * Math.cos(a), y + (r > 9 ? 0 : 8.2), f.z + r * Math.sin(a)], [f.x + r * Math.cos(a), y + (r > 9 ? 5.8 : 11), f.z + r * Math.sin(a)], 0.3, 0.3, rib);
  }
  block(S, round(f.x, f.z, 1.1, 12), y + 17, y + 18, rib);
  turned(S, f.x, f.z, domed(1, y + 18, 0.9, 4, 0.05), 12, rib);
  rope(g.lines, [[f.x, y + 18.8, f.z], [f.x, y + 20.6, f.z]], 0.06, 4, WHITE);
};

/** A windmill at the park's ocean end */
const windmill = (high: number, sails: number, r0: number, cap: Paint, body: Paint): Build => (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const eight = (r: number) => round(f.x, f.z, r, 8, Math.PI / 8);
  const base = high * 0.22;
  block(S, eight(r0), y - 2, y + base, { layer: 'concrete', c: paint('#cfc7b6') });
  // the gallery you'd reef the sails from
  block(S, round(f.x, f.z, r0 + 1.9, 24), y + base, y + base + 0.35, { layer: 'planks', c: paint('#e9e6dc') });
  const n = 24;
  for (let i = 0; i < n; i++) {
    const [a, b] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    const p = (t: number, h: number): V3 => [f.x + (r0 + 1.8) * Math.cos(t), y + base + 0.35 + h, f.z + (r0 + 1.8) * Math.sin(t)];
    g.iron.quad(p(b, 0), p(a, 0), p(a, 1.1), p(b, 1.1), 0, 0, 1.4, 1, paint('#eceae2'), IRON.rail.index);
  }
  walls(S, eight(r0 * 0.94), eight(r0 * 0.56), y + base + 0.35, y + high * 0.86, { layer: 'scales', c: body });
  block(S, eight(r0 * 0.63), y + high * 0.86, y + high * 0.885, { layer: 'smooth', c: paint('#e9e6dc') });
  turned(S, f.x, f.z, domed(r0 * 0.6, y + high * 0.885, high * 0.115, 6, 0.1), 16, { layer: 'smooth', c: cap });
  for (let i = 0; i < 8; i += 2) for (const k of [0.42, 0.62]) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 4;
    const r = r0 * (0.94 - 0.38 * ((k * high - base) / (high * 0.86 - base))) * 0.93;
    opening(S, f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, Math.cos(a), Math.sin(a), y + k * high, 1, 1.7, paint('#e6e3d8'), false, 0.3);
  }
  // the sails, facing the sea
  const [ux, uz] = [-0.985, 0.17];
  const hub: V3 = [f.x + ux * (r0 * 0.72), y + high * 0.93, f.z + uz * (r0 * 0.72)];
  beam(S, [f.x, hub[1] - 0.4, f.z], [hub[0] + ux * 0.6, hub[1] + 0.1, hub[2] + uz * 0.6], 0.9, 0.9, { layer: 'planks', c: paint('#6b4a35') }, true);
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2) + 0.42;
    const arm = (d: number, off: number): V3 => {
      const [p, q] = [Math.cos(a) * d - Math.sin(a) * off, Math.sin(a) * d + Math.cos(a) * off];
      return [hub[0] - uz * p + ux * 0.5, hub[1] + q, hub[2] + ux * p + uz * 0.5];
    };
    const wood: Wear = { layer: 'smooth', c: paint('#e7e4da') };
    beam(S, arm(0, 0), arm(sails / 2, 0), 0.34, 0.34, wood, true);
    for (const o of [0.9, 1.9]) beam(S, arm(sails * 0.1, o), arm(sails * 0.49, o), 0.1, 0.1, wood);
    for (let d = sails * 0.1; d < sails * 0.49; d += 0.75) beam(S, arm(d, -0.2), arm(d, 1.95), 0.08, 0.08, wood);
  }
};

/** The Legion of Honor: a court of columns above Lands End */
const legion: Build = (g, ring, y) => {
  const f = toward(frameOf(ring), -7180, 0);
  const S = g.walls;
  const c = paint('#ddd6c6');
  const w: Wear = { layer: 'stone', c };
  const [a, b] = [f.l / 2, f.w / 2];
  const lid: Wear = { layer: 'roof', c: paint('#a19d94') };
  // three wings round a court, and a colonnade to close it
  block(S, f.ring(-a + 13, 0, 26, f.w), y - 3, y + 15, w, lid);
  for (const s of [-1, 1]) block(S, f.ring(10, s * (b - 9), f.l - 20, 18), y - 3, y + 13, w, lid);
  for (const s of [-1, 1]) columns(S, Array.from({ length: Math.floor((f.l - 34) / 4) }, (_, i) => f.at(-a + 30 + i * 4, s * (b - 21))), y, y + 9, 0.6, c, 10);
  for (const s of [-1, 1]) block(S, f.ring(2, s * (b - 20.4), f.l - 30, 5), y + 9, y + 10.6, { layer: 'dentils', c }, lid);
  columns(S, Array.from({ length: 17 }, (_, i) => f.at(a - 5, -b + 21 + ((f.w - 42) * i) / 16)).filter((_, i) => i < 7 || i > 9), y, y + 9, 0.6, c, 10);
  block(S, f.ring(a - 5, 0, 4, f.w - 36), y + 9, y + 11, { layer: 'dentils', c }, lid);
  // the arch you go in by, and the glass pyramid in the court
  for (const s of [-1, 1]) block(S, f.ring(a - 5, s * 6.4, 7, 5), y - 1, y + 13, w);
  block(S, f.ring(a - 5, 0, 7.6, 18.4), y + 10.4, y + 15.4, w, lid);
  columns(S, [-5, -2.2, 2.2, 5].map((v) => f.at(-a + 28, v * 1.4)), y, y + 11, 0.8, c, 12);
  walls(S, f.ring(-4, 0, 9, 9), f.ring(-4, 0, 0.2, 0.2), y, y + 5, { layer: 'glass', c: paint('#c3d0d2') });
};

/** The Peace Pagoda: five round roofs, one on another */
const peace: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const c = paint('#d9d4c8');
  const w: Wear = { layer: 'concrete', c };
  block(S, round(f.x, f.z, 9.5, 32), y - 1, y + 0.6, w);
  let h = y + 0.6;
  for (let k = 0; k < 5; k++) {
    const r = 8.6 - k * 1.25;
    const rise = k ? 3.4 : 5.6;
    if (!k) for (let i = 0; i < 8; i++) block(S, oblong(f.x + 3.4 * Math.cos((i * Math.PI) / 4), f.z + 3.4 * Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4), 0.9, 0.9), h, h + rise, w);
    else walls(S, round(f.x, f.z, r * 0.44, 20), round(f.x, f.z, r * 0.44, 20), h, h + rise, w);
    turned(S, f.x, f.z, [[r * 0.4, h + rise - 0.7], [r, h + rise - 0.2], [r, h + rise + 0.15], [r * 0.5, h + rise + 0.8]], 32, w, false);
    h += rise + 0.5;
  }
  turned(S, f.x, f.z, [[0.7, h], [0.5, h + 1.6]], 12, w);
  for (let k = 0; k < 7; k++) turned(S, f.x, f.z, [[0.2, h + 1.6 + k * 0.7], [0.62 - k * 0.05, h + 1.8 + k * 0.7], [0.2, h + 2 + k * 0.7]], 12, { layer: 'smooth', c: paint('#b98b3e') });
  rope(g.lines, [[f.x, h, f.z], [f.x, h + 7.4, f.z]], 0.1, 5, paint('#b98b3e'));
};

/** The Tea Garden's pagoda: five vermilion storeys under curling roofs */
const teaPagoda: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const [RED, ROOF] = [paint('#b23a26'), paint('#4d5a4f')];
  let h = y;
  for (let k = 0; k < 5; k++) {
    const s = 5 - k * 0.55;
    block(S, f.ring(0, 0, s, s), h, h + 2, { layer: 'boards', c: RED });
    const [lo, hi] = [f.ring(0, 0, s + 2.7, s + 2.7), f.ring(0, 0, s * 0.7, s * 0.7)];
    walls(S, lo, hi, h + 1.8, h + 2.9, { layer: 'shingles', c: ROOF });
    walls(S, [...lo].reverse(), [...f.ring(0, 0, s, s)].reverse(), h + 1.8, h + 1.9, { layer: 'planks', c: dim(RED, 0.8) });
    for (const p of lo) beam(S, up(p, h + 1.8), [p[0] + (p[0] - f.x) * 0.1, h + 2.3, p[1] + (p[1] - f.z) * 0.1], 0.2, 0.2, { layer: 'smooth', c: ROOF });
    h += 2.6;
  }
  rope(g.lines, [[f.x, h, f.z], [f.x, h + 4, f.z]], 0.1, 5, paint('#b98b3e'));
  for (let k = 0; k < 5; k++) turned(S, f.x, f.z, [[0.08, h + 0.8 + k * 0.5], [0.34, h + 0.9 + k * 0.5], [0.08, h + 1 + k * 0.5]], 9, { layer: 'smooth', c: paint('#b98b3e') });
};

/* --- And the rest --------------------------------------------------------------------- */

/** Alcatraz's light: eight sides of concrete, 26 m */
const lighthouse: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const c = paint('#d9d4c7');
  const eight = (r: number) => round(f.x, f.z, r, 8, Math.PI / 8);
  walls(S, eight(2.7), eight(1.9), y - 1, y + 19, { layer: 'concrete', c });
  block(S, eight(3.1), y + 19, y + 19.6, { layer: 'concrete', c });
  block(S, eight(1.6), y + 19.6, y + 21, { layer: 'concrete', c });
  walls(S, eight(1.5), eight(1.5), y + 21, y + 23.4, { layer: 'glass', c: paint('#b8c4c6'), floors: 1 });
  turned(S, f.x, f.z, domed(1.8, y + 23.4, 1.7, 4, 0.1), 12, { layer: 'smooth', c: paint('#4a4d4c') });
  g.lights.push(f.x, y + 22.2, f.z, 1, 1, 0.9, f.x, y + 22.3, f.z, 1, 1, 0.9);
};

/** Chase Center: a white drum in swirling bands, dark glass between them */
const chase: Build = (g, ring, y) => {
  const f = frameOf(ring);
  const S = g.walls;
  const [WHITE, DARK] = [paint('#e6e7e4'), paint('#565f66')];
  const H = 38;
  const at = (k: number) => scaled(ring, f.x, f.z, k);
  walls(S, at(0.97), at(0.97), y - 2, y + 9, { layer: 'lobby', c: DARK, floors: 1 });
  walls(S, at(0.985), at(0.97), y + 9, y + H - 3, { layer: 'ribbon', c: DARK, floors: 6 });
  // the bands lean out and back as they go round
  const n = ring.length;
  for (let k = 0; k < 7; k++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const wave = (q: number) => 1.6 * Math.sin((q / n) * Math.PI * 4 + k * 0.7);
      const out = (q: number) => 1.012 + 0.012 * Math.sin((q / n) * Math.PI * 6 + k);
      const p = (q: number, h: number, more: number): V3 => up([f.x + (ring[q][0] - f.x) * (out(q) + more), f.z + (ring[q][1] - f.z) * (out(q) + more)], y + 9.6 + k * 4 + wave(q) + h);
      S.quad(p(j, 0, 0), p(i, 0, 0), p(i, 2.5, 0.006), p(j, 2.5, 0.006), 0, 0, 2, 0.7, WHITE, LAYER.smooth.index);
      S.quad(p(j, 2.5, 0.006), p(i, 2.5, 0.006), p(i, 2.5, -0.035), p(j, 2.5, -0.035), 0, 0, 1, 1, WHITE, LAYER.smooth.index);
      S.quad(p(j, 0, -0.035), p(i, 0, -0.035), p(i, 0, 0), p(j, 0, 0), 0, 0, 1, 1, dim(WHITE, 0.8), LAYER.smooth.index);
    }
  }
  walls(S, at(1), at(0.9), y + H - 3, y + H + 1, { layer: 'steel', c: WHITE });
  walls(S, at(0.9), at(0.3), y + H + 1, y + H + 5, { layer: 'roof', c: paint('#cfd0cc') });
  top(S, at(0.3), y + H + 5, { layer: 'roof', c: paint('#cfd0cc') });
};

/** The Castro Theatre: a baroque front, its marquee and its blade of neon */
const castro: Build = (g, ring, y, h) => {
  // (it faces Castro Street, to the west)
  const f = toward(frameOf(ring), -1440, 1912);
  const S = g.walls;
  const c = paint('#e2cfae');
  const w: Wear = { layer: 'stucco', c };
  const e = f.l / 2;
  const roof: Wear = { layer: 'roof', c: paint('#9d968a') };
  block(S, f.ring(-4, 0, f.l - 8, f.w), y - 3, y + Math.min(h, 14), { layer: 'concrete', c: dim(c, 0.92) }, roof);
  const wide = Math.min(f.w, 25);
  block(S, f.ring(e - 4, 0, 8, wide), y - 3, y + 15, w, roof);
  // the gable's curves
  const line: V2[] = [[1, 0], [1, 1.2], [0.78, 1.6], [0.7, 3.4], [0.5, 4], [0.42, 5.4], [0.2, 6.6], [0, 7]];
  const pts = [...line.map(([a, b]): V2 => [a, b]), ...[...line].reverse().slice(1).map(([a, b]): V2 => [-a, b])];
  for (const [u, back] of [[e, false], [e - 0.9, true]] as [number, boolean][]) {
    const poly = pts.map(([a, b]): V3 => up(f.at(u, (a * wide) / 2), y + 15 + b));
    const mid = S.vert(...up(f.at(u, 0), y + 15), f.ux * (back ? -1 : 1), 0, f.uz * (back ? -1 : 1), 0, 0, c, 0, LAYER.stucco.index);
    const ids = poly.map((p, i) => S.vert(...p, f.ux * (back ? -1 : 1), 0, f.uz * (back ? -1 : 1), (pts[i][0] * wide) / 8, pts[i][1] / 4, c, 0, LAYER.stucco.index));
    for (let i = 0; i + 1 < ids.length; i++) {
      if (back) S.tri(mid, ids[i], ids[i + 1]);
      else S.tri(mid, ids[i + 1], ids[i]);
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const q = (k: number): V3 => up(f.at(e - 0.45, (pts[k][0] * wide) / 2), y + 15 + pts[k][1]);
    beam(S, q(i), q(i + 1), 1.2, 0.4, { layer: 'smooth', c: paint('#f0e4cc') });
  }
  // the great window, framed, and the shops under it
  opening(S, ...f.at(e, 0), f.ux, f.uz, y + 7, 8.6, 11.4, paint('#f0e4cc'), false, 0.1);
  opening(S, ...f.at(e, 0), f.ux, f.uz, y + 7.4, 6.6, 9.8, paint('#5c4a52'), false, 0.22, 0.8);
  for (const v of [-2.2, 0, 2.2]) beam(S, up(f.at(e + 0.3, v), y + 7.4), up(f.at(e + 0.3, v), y + 16), 0.2, 0.2, { layer: 'smooth', c: paint('#f0e4cc') });
  for (const v of [-9.4, 9.4]) opening(S, ...f.at(e, v), f.ux, f.uz, y + 8, 2.4, 5, paint('#6b5a50'), false, 0.15, 0.4);
  opening(S, ...f.at(e, 0), f.ux, f.uz, y, 9, 4.6, paint('#3d3230'), false, 0.12, 0.6);
  // the marquee
  const RED = paint('#b22a34');
  block(S, f.ring(e + 1.9, 0, 3.8, 11), y + 5, y + 6.7, { layer: 'smooth', c: paint('#f4ecd8'), glow: 1 }, { layer: 'smooth', c: RED });
  for (const h2 of [4.8, 6.7]) block(S, f.ring(e + 1.9, 0, 4.1, 11.3), y + h2, y + h2 + 0.24, { layer: 'smooth', c: RED });
  for (let v = -5; v <= 5; v += 1) g.lights.push(...up(f.at(e + 3.9, v), y + 4.8), 1, 0.8, 0.5);
  // the blade: CASTRO, down it
  const blade = (u: number, v: number, hh: number): V3 => up(f.at(e + 0.6 + u, v), y + hh);
  const [lo, hi] = [7.6, 22.6];
  block(S, f.ring(e + 1.75, 0, 2.3, 0.7), y + lo, y + hi, { layer: 'smooth', c: paint('#27437a') });
  for (const u of [0.05, 2.25]) beam(S, blade(u, 0, lo - 0.3), blade(u, 0, hi + 0.5), 0.9, 0.24, { layer: 'smooth', c: RED });
  spire(S, ...f.at(e + 1.75, 0), f.ux, f.uz, 2, y + hi, y + hi + 1.6, { layer: 'smooth', c: RED }, 4);
  const LETTERS: [string, [number, number, number, number][]][] = [
    ['C', [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0]]],
    ['A', [[0, 0, 0.5, 1], [0.5, 1, 1, 0], [0.22, 0.4, 0.78, 0.4]]],
    ['S', [[1, 1, 0, 1], [0, 1, 0, 0.5], [0, 0.5, 1, 0.5], [1, 0.5, 1, 0], [1, 0, 0, 0]]],
    ['T', [[0, 1, 1, 1], [0.5, 1, 0.5, 0]]],
    ['R', [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0.5], [1, 0.5, 0, 0.5], [0.4, 0.5, 1, 0]]],
    ['O', [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0]]],
  ];
  LETTERS.forEach(([, strokes], i) => {
    const y0 = hi - 2.3 * (i + 1) - 0.4;
    for (const side of [-1, 1])
      for (const [x0, h0, x1, h1] of strokes) {
        // (it reads left to right from either side)
        const u = (x: number) => 0.6 + 1.1 * (side > 0 ? x : 1 - x);
        beam(S, blade(u(x0), side * 0.4, y0 + h0 * 1.7), blade(u(x1), side * 0.4, y0 + h1 * 1.7), 0.2, 0.2, { layer: 'smooth', c: paint('#ffe9ea'), glow: 1 }, true);
      }
    for (const side of [-1, 1]) g.lights.push(...blade(1.1, side * 0.8, y0 + 0.9), 1, 0.35, 0.45);
  });
};

/** By the name each goes by in the data (icons, build-world.mjs) */
export const GRAND_BUILDINGS: Record<string, Build> = {
  'Transamerica Pyramid': pyramid,
  'Salesforce Tower': salesforce,
  '555 California Street': carnelian,
  'Coit Tower': coit,
  'San Francisco Ferry Building': ferry,
  'San Francisco City Hall': cityHall,
  'Palace of Fine Arts': palace,
  'Sutro Tower': () => {},
  'Grace Cathedral': grace,
  'Saints Peter and Paul Church': peterPaul,
  'Mission Dolores Basilica': basilica,
  'Old Mission Dolores': oldMission,
  'Conservatory of Flowers': conservatory,
  'Dutch Windmill': windmill(22.9, 31, 5.6, paint('#5f7f74'), paint('#6f5a47')),
  'Murphy Windmill': windmill(29, 34.7, 7, paint('#a86a45'), paint('#7a624c')),
  'Legion of Honor': legion,
  'Peace Pagoda': peace,
  'Japanese Pagoda': teaPagoda,
  'Alcatraz Island Lighthouse': lighthouse,
  'Chase Center': chase,
  'Castro Theatre': castro,
};

/* --- What a chunk makes itself --------------------------------------------------------- */

/** The Palace's colonnades, either side of its rotunda: two rows of columns, bent round the lagoon */
function colonnade(c: BayCtx, ring: V2[], y: number) {
  const S = c.S.walls;
  const [STONE, OCHRE] = [paint('#cfae84'), paint('#b98a5e')];
  // the columns stand along its outline, wherever that isn't doubling back on itself
  const spots: V2[] = [];
  let left = 0;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const d = Math.hypot(bx - ax, bz - az);
    for (let s = left; s < d; s += 5.2) spots.push([ax + ((bx - ax) * s) / d, az + ((bz - az) * s) / d]);
    left = (((left - d) % 5.2) + 5.2) % 5.2;
  });
  const kept: V2[] = [];
  for (const p of spots) if (kept.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 3.4)) kept.push(p);
  columns(S, kept, y, y + 14.6, 0.92, OCHRE, c.near ? 12 : 7);
  walls(S, ring, ring, y + 14.6, y + 17.6, { layer: 'panel', c: STONE });
}

export type Icons = Own & { /** what else stands in a chunk that isn't a building */ about(c: BayCtx, chunk: Chunk): void };

const DX = 32768;
export function bayIcons(): Icons {
  return {
    building(c, p) {
      const { b } = p;
      if ((b.name && GRAND_BUILDINGS[b.name]) || (b.under?.name && GRAND_BUILDINGS[b.under.name])) return true;
      const [x, z] = [(b.box[0] + b.box[2]) / 2 + DX, (b.box[1] + b.box[3]) / 2];
      // (the bridges' own towers; and the arch over Fort Point, which the laser took for its roof)
      if (b.under?.name === 'Fort Point' || (b.name !== 'Fort Point' && inBridge(x, z))) return true;
      if (inSight(x, z)) return true;
      // the colonnades, either side of the Palace of Fine Arts
      if (Math.abs(x + 2559) < 60 && Math.abs(z + 2610) < 130 && b.ring.length > 60) {
        colonnade(c, b.ring as V2[], b.base);
        return true;
      }
      return false;
    },
    about(c, chunk) {
      crooked(c, chunk);
    },
  };
}
