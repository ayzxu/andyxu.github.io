/* bayMesh — what San Francisco is drawn with (bayCity.ts, bayIcons.ts).

   A city this dense needs its triangles cheap. Everything a chunk builds is
   written into a few sheets: quads with shared corners, small attributes
   (a normal in bytes, a colour in bytes), and every kind of wall in one
   texture array, a layer each, so all of a chunk's walls are one draw.

   `LAYER` says what the walls can be: plain ones, which tile by the metre,
   and modules, a bay wide and a floor high. `PART` says what the kit has:
   windows, doors, garage doors, shop fronts and signs, each used whole.
   bayLook.ts paints both. */

import * as THREE from 'three';

export type V2 = [number, number];
export type V3 = [number, number, number];
/** a colour as it's painted, 0–255 (sRGB) */
export type Paint = [number, number, number];

export const paint = (hex: string): Paint => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
export const paints = (...list: string[]) => list.map(paint);
export const dim = (c: Paint, k: number): Paint => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
export const blend = (a: Paint, b: Paint, t: number): Paint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* --- Walls ------------------------------------------------------------------------- */

/** Every layer of the walls' texture, in order: how many metres one repeat
    covers across and up (for a module: how wide its bay and how high its
    floor would like to be) */
export const LAYERS = [
  // plain
  ['stucco', 4, 4],
  ['brick', 2.4, 2.4],
  ['boards', 2.4, 2.4],
  ['scales', 1.4, 1.4],
  ['smooth', 4, 4],
  ['concrete', 3.6, 3.6],
  ['steel', 3, 3],
  ['tiles', 2.4, 2.4],
  ['stone', 2.8, 2.8],
  ['shingles', 4, 4],
  ['roof', 24, 24],
  ['planks', 3, 3],
  // trims: a unit across, the whole of it up
  ['brackets', 1.1, 0.75],
  ['dentils', 0.9, 0.5],
  ['panel', 1.5, 0.8],
  // modules
  ['rear', 3, 3.1],
  ['flats', 2.9, 3.1],
  ['beaux', 3.2, 3.7],
  ['pairs', 3.6, 3.6],
  ['ribbon', 3.6, 3.7],
  ['grid', 3, 3.7],
  ['fins', 1.5, 3.8],
  ['glass', 3, 3.9],
  ['sky', 1.5, 4],
  ['loft', 5, 4.2],
  ['condo', 6, 3.1],
  ['lobby', 4, 5.5],
  ['slots', 6, 3],
  ['arcade', 5, 8],
  // underfoot
  ['walk', 3.66, 3.66],
  ['asphalt', 6, 6],
  // in a bed
  ['leaves', 1.6, 1.6],
  ['bloom', 0.6, 0.6],
] as const;
export type Layer = (typeof LAYERS)[number][0];
export const LAYER = Object.fromEntries(LAYERS.map(([n, wide, high], index) => [n, { index, wide, high }])) as Record<Layer, { index: number; wide: number; high: number }>;

/** What's cut out of ironwork: fire escapes, balconies, gates, fences, trusses */
export const IRONS = [
  ['rail', 1.2, 1],
  ['ladder', 0.5, 0.6],
  ['gate', 1, 2],
  ['mesh', 1.2, 1.2],
  ['lattice', 1, 1],
  ['net', 0.6, 0.6],
] as const;
export type Iron = (typeof IRONS)[number][0];
export const IRON = Object.fromEntries(IRONS.map(([n, wide, high], index) => [n, { index, wide, high }])) as Record<Iron, { index: number; wide: number; high: number }>;

/* --- The kit ------------------------------------------------------------------------- */

/** Its parts: how wide and how high each is built (m) */
const SIZES = {
  // Victorian and Edwardian sashes
  hood: [1.2, 2.5],
  arch: [1.2, 2.5],
  sash: [1.05, 2.05],
  sash2: [1.05, 2.05],
  thin: [0.72, 2.05],
  thinArch: [0.72, 2.5],
  wide: [1.85, 2.05],
  oval: [0.7, 0.9],
  // the Sunset's and the Marina's
  picture: [2.7, 1.7],
  steel: [1.7, 1.45],
  fan: [2.7, 2.2],
  round: [0.95, 1.9],
  // later ones
  slider: [1.7, 1.25],
  plate: [2.1, 1.9],
  bath: [0.65, 0.85],
  tall: [1.1, 2.4],
  // doors
  double: [1.6, 3],
  glazed: [1.05, 2.5],
  porch: [1.8, 2.7],
  tunnel: [1.35, 2.35],
  modern: [1.1, 2.4],
  iron: [1.4, 2.5],
  // garages
  garage: [2.6, 2.2],
  garageLit: [2.6, 2.2],
  garageBoards: [2.6, 2.2],
  garageFlush: [2.6, 2.2],
  dock: [3.6, 3.6],
  // shops: a front each
  cafe: [4, 3.1],
  market: [4, 3.1],
  books: [4, 3.1],
  plain: [4, 3.1],
  shut: [4, 3.1],
  bar: [4, 3.1],
  import: [4, 3.1],
  // …and what's written over them (a trade, never a name)
  s_cafe: [4, 0.62],
  s_market: [4, 0.62],
  s_books: [4, 0.62],
  s_taqueria: [4, 0.62],
  s_laundry: [4, 0.62],
  s_bakery: [4, 0.62],
  s_flowers: [4, 0.62],
  s_pizza: [4, 0.62],
  s_noodles: [4, 0.62],
  s_records: [4, 0.62],
  s_hardware: [4, 0.62],
  s_gallery: [4, 0.62],
  s_tea: [4, 0.62],
  s_dimsum: [4, 0.62],
  s_herbs: [4, 0.62],
  s_jewel: [4, 0.62],
  // hung out over the pavement
  b_open: [0.7, 1.4],
  b_hotel: [0.8, 4],
  b_tea: [0.7, 2.4],
  b_food: [0.7, 2.4],
  b_parking: [0.8, 1.6],
  // bits
  sunburst: [2.4, 1.2],
  vent: [0.6, 0.6],
  mural: [6, 4],
  mural2: [6, 4],
  clock: [2, 2],
} as const;
export type Part = keyof typeof SIZES;

/** The kit's picture is this many pixels square, at this many to the metre
    (its lower-detail copy is drawn at half that) */
export const KIT_SIDE = 2048;
const PER_METRE = 92;
/** where each part is in the picture (px) and how big it's built (m) */
export const PART: Record<Part, { x: number; y: number; w: number; h: number; wide: number; high: number }> = (() => {
  const out = {} as Record<Part, { x: number; y: number; w: number; h: number; wide: number; high: number }>;
  // shelves, the tallest first
  const list = (Object.entries(SIZES) as [Part, readonly [number, number]][]).map(([n, [wide, high]]) => {
    const k = n.startsWith('mural') ? 60 : PER_METRE;
    return { n, wide, high, w: Math.round(wide * k), h: Math.round(high * k) };
  });
  list.sort((a, b) => b.h - a.h || b.w - a.w);
  const GAP = 6;
  let x = GAP;
  let y = GAP;
  let shelf = 0;
  for (const { n, wide, high, w, h } of list) {
    if (x + w + GAP > KIT_SIDE) {
      x = GAP;
      y += shelf + GAP;
      shelf = 0;
    }
    out[n] = { x, y, w, h, wide, high };
    x += w + GAP;
    shelf = Math.max(shelf, h);
  }
  return out;
})();

/* --- Sheets --------------------------------------------------------------------------- */

const grown = <T extends Float32Array | Int8Array | Uint8Array | Uint32Array>(old: T, size: number): T => {
  const next = new (old.constructor as new (n: number) => T)(size);
  next.set(old as never);
  return next;
};

/** A mesh in the making. Positions are measured from its origin as they go
    in, so they stay small and exact. */
export class Sheet {
  private at = 0;
  private count = 0;
  private pos = new Float32Array(3 * 512);
  private nor = new Int8Array(4 * 512);
  private uv = new Float32Array(2 * 512);
  private tint = new Uint8Array(4 * 512);
  private kind = new Uint8Array(4 * 512);
  private index = new Uint32Array(6 * 256);
  private readonly ox: number;
  private readonly oz: number;
  private readonly mono: boolean;

  constructor(origin: V2 = [0, 0], mono = false) {
    [this.ox, this.oz] = origin;
    this.mono = mono;
  }

  get empty() {
    return this.count === 0;
  }
  get triangles() {
    return this.count / 3;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: Paint, glow = 0, layer = 0, seed = 0): number {
    const i = this.at++;
    if (i * 3 + 3 > this.pos.length) {
      const n = (this.pos.length / 3) * 2;
      this.pos = grown(this.pos, n * 3);
      this.nor = grown(this.nor, n * 4);
      this.uv = grown(this.uv, n * 2);
      this.tint = grown(this.tint, n * 4);
      this.kind = grown(this.kind, n * 4);
    }
    this.pos[i * 3] = x - this.ox;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z - this.oz;
    this.nor[i * 4] = Math.round(nx * 127);
    this.nor[i * 4 + 1] = Math.round(ny * 127);
    this.nor[i * 4 + 2] = Math.round(nz * 127);
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = v;
    if (this.mono) {
      // (the 1-bit look: only how light it is)
      const l = Math.min(255, 70 + 0.75 * (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]));
      this.tint[i * 4] = this.tint[i * 4 + 1] = this.tint[i * 4 + 2] = l;
    } else {
      this.tint[i * 4] = c[0];
      this.tint[i * 4 + 1] = c[1];
      this.tint[i * 4 + 2] = c[2];
    }
    this.tint[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, glow)) * 255);
    this.kind[i * 4] = layer;
    this.kind[i * 4 + 1] = seed & 255;
    return i;
  }

  tri(a: number, b: number, c: number) {
    if (this.count + 3 > this.index.length) this.index = grown(this.index, this.index.length * 2);
    this.index[this.count++] = a;
    this.index[this.count++] = b;
    this.index[this.count++] = c;
  }

  /** four corners as you face it: bottom left, bottom right, top right, top
      left; its picture from (u0, v0) at the bottom left to (u1, v1) */
  quad(a: V3, b: V3, c: V3, d: V3, u0: number, v0: number, u1: number, v1: number, col: Paint, layer = 0, glow = 0, seed = 0, low = 1) {
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2];
    const vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const n = Math.hypot(nx, ny, nz);
    if (n < 1e-9) return;
    nx /= n; ny /= n; nz /= n;
    const under = low === 1 ? col : dim(col, low);
    const i = this.vert(a[0], a[1], a[2], nx, ny, nz, u0, v0, under, glow, layer, seed);
    this.vert(b[0], b[1], b[2], nx, ny, nz, u1, v0, under, glow, layer, seed);
    this.vert(c[0], c[1], c[2], nx, ny, nz, u1, v1, col, glow, layer, seed);
    this.vert(d[0], d[1], d[2], nx, ny, nz, u0, v1, col, glow, layer, seed);
    this.tri(i, i + 1, i + 2);
    this.tri(i, i + 2, i + 3);
  }

  /** a flat shape, facing the way it's wound (counter-clockwise as you face it); textured along (tx, tz) and up it */
  shape(pts: V3[], tx: number, tz: number, layer: Layer, col: Paint, seed = 0) {
    const [a, b] = pts;
    const c = pts[pts.length - 1];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const n = Math.hypot(nx, ny, nz);
    if (n < 1e-9) return;
    nx /= n; ny /= n; nz /= n;
    const l = LAYER[layer];
    const run = Math.hypot(nx, nz);
    const cos = Math.max(0.2, Math.abs(ny));
    const first = this.at;
    for (const [x, y, z] of pts) {
      const along = x * tx + z * tz;
      const up = run < 1e-3 ? -x * tz + z * tx : Math.abs(ny) < 0.05 ? y : -(x * nx + z * nz) / run / cos;
      this.vert(x, y, z, nx, ny, nz, along / l.wide, up / l.high, col, 0, l.index, seed);
    }
    for (let k = 1; k + 1 < pts.length; k++) this.tri(first, first + k, first + k + 1);
  }

  /** null if there's nothing in it */
  geometry(): THREE.BufferGeometry | null {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    const n = this.at;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
    g.setAttribute('tint', new THREE.BufferAttribute(this.tint.slice(0, n * 4), 4, true));
    g.setAttribute('kind', new THREE.BufferAttribute(this.kind.slice(0, n * 4), 4));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.index.subarray(0, this.count)) : this.index.slice(0, this.count), 1));
    return g;
  }
}

/* --- Pieces, on a wall ------------------------------------------------------------------ */

/** A stretch of wall: from a, `len` along (tx, tz), facing (nx, nz). As you
    face it, a is at your right. */
export type Wall = { ax: number; az: number; tx: number; tz: number; nx: number; nz: number; len: number };

export const wallOf = (ax: number, az: number, bx: number, bz: number): Wall => {
  const len = Math.hypot(bx - ax, bz - az) || 1e-6;
  const [tx, tz] = [(bx - ax) / len, (bz - az) / len];
  return { ax, az, tx, tz, nx: tz, nz: -tx, len };
};

export const spot = (e: Wall, s: number, y: number, out = 0): V3 => [e.ax + e.tx * s + e.nx * out, y, e.az + e.tz * s + e.nz * out];

/** The sheets a building is written into */
export type Sheets = { walls: Sheet; kit: Sheet; iron: Sheet; /** flat roofs, to wear the aerial photograph (their uv is where they are) */ roof: Sheet; /** what's painted on a street or let into it: crosswalks, tracks */ marks: Sheet };

/** A plain wall between two heights and two places along it */
export function plain(S: Sheets, e: Wall, s0: number, s1: number, y0: number, y1: number, layer: Layer, c: Paint, out = 0, low = 1, seed = 0) {
  if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return;
  const l = LAYER[layer];
  const off = (seed % 7) * 0.37;
  S.walls.quad(spot(e, s1, y0, out), spot(e, s0, y0, out), spot(e, s0, y1, out), spot(e, s1, y1, out), -s1 / l.wide + off, y0 / l.high, -s0 / l.wide + off, y1 / l.high, c, l.index, 0, seed, low);
}

/** A trim or a module along a wall: a whole number of units across it, `floors` up */
export function units(S: Sheets, e: Wall, s0: number, s1: number, y0: number, y1: number, layer: Layer, c: Paint, floors = 1, out = 0, glow = 0, seed = 0, wide = LAYER[layer].wide) {
  if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return;
  const n = Math.max(1, Math.round((s1 - s0) / wide));
  const u = seed % 31;
  S.walls.quad(spot(e, s1, y0, out), spot(e, s0, y0, out), spot(e, s0, y1, out), spot(e, s1, y1, out), u, u, u + n, u + floors, c, LAYER[layer].index, glow, seed);
}

/** One part of the kit, its middle `s` along a wall and its foot at y; fitted to a width and a height if they're given */
export function part(S: Sheets, e: Wall, name: Part, s: number, y: number, c: Paint, glow = 0, wide?: number, high?: number, out = 0.04, seed = 0) {
  const k = PART[name];
  const w = (wide ?? k.wide) / 2;
  const h = high ?? k.high;
  const pad = 0.8;
  S.kit.quad(spot(e, s + w, y, out), spot(e, s - w, y, out), spot(e, s - w, y + h, out), spot(e, s + w, y + h, out), (k.x + pad) / KIT_SIDE, 1 - (k.y + k.h - pad) / KIT_SIDE, (k.x + k.w - pad) / KIT_SIDE, 1 - (k.y + pad) / KIT_SIDE, c, 0, glow, seed);
}

/** A box standing out of a wall: from o0 to o1 out of it. `open`: faces left off (t top, u underside, e ends) */
export function slab(S: Sheets, e: Wall, s0: number, s1: number, o0: number, o1: number, y0: number, y1: number, layer: Layer, c: Paint, open = '') {
  const l = LAYER[layer];
  const q = (a: V3, b: V3, d: V3, f: V3, w: number, h: number, col = c) => S.walls.quad(a, b, d, f, 0, 0, w / l.wide, h / l.high, col, l.index);
  const [w, h, d] = [s1 - s0, y1 - y0, o1 - o0];
  q(spot(e, s1, y0, o1), spot(e, s0, y0, o1), spot(e, s0, y1, o1), spot(e, s1, y1, o1), w, h);
  if (!open.includes('t')) q(spot(e, s1, y1, o1), spot(e, s0, y1, o1), spot(e, s0, y1, o0), spot(e, s1, y1, o0), w, d);
  if (!open.includes('u')) q(spot(e, s1, y0, o0), spot(e, s0, y0, o0), spot(e, s0, y0, o1), spot(e, s1, y0, o1), w, d, dim(c, 0.8));
  // (against a wall there's nothing behind it to see; standing clear of one, it has a back)
  if (o0 < 0 || o0 > 0.02) q(spot(e, s0, y0, o0), spot(e, s1, y0, o0), spot(e, s1, y1, o0), spot(e, s0, y1, o0), w, h, dim(c, 0.9));
  if (!open.includes('e')) {
    q(spot(e, s1, y0, o0), spot(e, s1, y0, o1), spot(e, s1, y1, o1), spot(e, s1, y1, o0), d, h);
    q(spot(e, s0, y0, o1), spot(e, s0, y0, o0), spot(e, s0, y1, o0), spot(e, s0, y1, o1), d, h);
  }
}

/** Ironwork: a railing, a ladder, a gate, both its faces */
export function iron(S: Sheets, a: V3, b: V3, high: number, name: Iron, c: Paint) {
  const l = IRON[name];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(1, Math.round(len / l.wide));
  const m = Math.max(1, Math.round(high / l.high));
  S.iron.quad(a, b, [b[0], b[1] + high, b[2]], [a[0], a[1] + high, a[2]], 0, 0, n, m, c, l.index);
}

/** Where a line of points lies moved out by d (its corners mitred) */
export function moved(line: V2[], d: number, closed = false): V2[] {
  const n = line.length;
  const normal = (i: number): V2 | null => {
    const [a, b] = [line[(i + n) % n], line[(i + 1 + n) % n]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return l < 1e-6 ? null : [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };
  return line.map(([x, z], i) => {
    const p = i > 0 || closed ? normal(i - 1) : null;
    const q = i < n - 1 || closed ? normal(i) : null;
    const [a, b] = [p ?? q ?? [0, 0], q ?? p ?? [0, 0]];
    const [mx, mz] = [a[0] + b[0], a[1] + b[1]];
    const m = Math.hypot(mx, mz) || 1;
    const cos = Math.max(0.5, (mx * a[0] + mz * a[1]) / m);
    return [x + ((mx / m) * d) / cos, z + ((mz / m) * d) / cos];
  });
}

/** A moulding along a line: out by d0 at its foot and d1 at its top, closed over and under */
export function moulding(S: Sheets, line: V2[], y0: number, y1: number, d0: number, d1: number, layer: Layer, c: Paint, closed = false, ends = true) {
  const [lo, hi] = [moved(line, d0, closed), moved(line, d1, closed)];
  const l = LAYER[layer];
  const n = line.length;
  const at = (p: V2, y: number): V3 => [p[0], y, p[1]];
  let run = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n;
    const len = Math.hypot(line[j][0] - line[i][0], line[j][1] - line[i][1]);
    if (len < 0.02) continue;
    S.walls.quad(at(lo[j], y0), at(lo[i], y0), at(hi[i], y1), at(hi[j], y1), -(run + len) / l.wide, y0 / l.high, -run / l.wide, y1 / l.high, c, l.index);
    S.walls.quad(at(hi[j], y1), at(hi[i], y1), at(line[i], y1), at(line[j], y1), 0, 0, len / l.wide, d1 / l.high, dim(c, 0.92), l.index);
    S.walls.quad(at(line[j], y0), at(line[i], y0), at(lo[i], y0), at(lo[j], y0), 0, 0, len / l.wide, d0 / l.high, dim(c, 0.7), l.index);
    run += len;
  }
  if (closed || !ends) return;
  const k = n - 1;
  S.walls.quad(at(line[k], y0), at(lo[k], y0), at(hi[k], y1), at(line[k], y1), 0, 0, 0.2, 0.2, c, l.index);
  S.walls.quad(at(lo[0], y0), at(line[0], y0), at(line[0], y1), at(hi[0], y1), 0, 0, 0.2, 0.2, c, l.index);
}

/** A flat lid over a ring (and round its holes), facing up or down */
export function lid(S: Sheets, ring: V2[], holes: V2[][], y: number, up: boolean, layer: Layer, c: Paint, seed = 0) {
  const l = LAYER[layer];
  flatten(ring, holes, up, (pts, tris) => {
    const first = pts.map(([x, z]) => S.walls.vert(x, y, z, 0, up ? 1 : -1, 0, x / l.wide, z / l.high, c, 0, l.index, seed));
    for (const [a, b, d] of tris) S.walls.tri(first[a], first[b], first[d]);
  });
}

/** …the same, wearing the aerial photograph: the tile's corner and side */
export function photoLid(S: Sheets, ring: V2[], holes: V2[][], y: number, tile: { x0: number; z0: number; size: number }) {
  flatten(ring, holes, true, (pts, tris) => {
    const first = pts.map(([x, z]) => S.roof.vert(x, y, z, 0, 1, 0, (x - tile.x0) / tile.size, (z - tile.z0) / tile.size, [255, 255, 255]));
    for (const [a, b, d] of tris) S.roof.tri(first[a], first[b], first[d]);
  });
}

function flatten(ring: V2[], holes: V2[][], up: boolean, put: (pts: V2[], tris: [number, number, number][]) => void) {
  const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
  const inner = holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
  const pts: V2[] = [...ring, ...holes.flat()];
  const tris = THREE.ShapeUtils.triangulateShape(contour, inner).map(([a, b, c]) => {
    const cross = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
    return (cross < 0 === up ? [a, b, c] : [a, c, b]) as [number, number, number];
  });
  put(pts, tris);
}
