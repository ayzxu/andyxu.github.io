/* bayCity — San Francisco's buildings, worked out one by one.

   What each is comes from the map and the laser (tools/world): its outline,
   which of its walls look onto a street, how high it is to the eaves, how
   much of each wall the house next door hides, what quarter it's in and
   whether there's a shop at the pavement. What it looks like is worked out
   here, the way the city was built:

   - a row house is a front between two party walls: a garage and a door at
     the pavement, a bay window standing out over them from the first floor to
     the cornice, and a false front hiding a flat roof. Italianates, Sticks,
     Queen Annes and Edwardians in the old quarters; stucco with one big
     window over the garage in the Sunset and the Richmond; Mediterranean in
     the Marina; painted balconies in Chinatown; brick flats with fire escapes
     on Nob Hill and in the Tenderloin.
   - bigger ones are cut into floors and bays: terracotta towers with a base,
     a shaft and a cornice, concrete grids, bronze and marble, glass; brick
     lofts with steel windows south of Market.

   A chunk is built twice over: plainly, for the far side of town, and near
   to with its stoops, sills, brackets, awnings and ironwork. No canvas in
   here: bayMesh.ts is what it's drawn with, bayLook.ts paints that. */

import { EATS, FRONT, SHOP_KINDS, boardFor, faceOf, plateOf, shareOut, type Shop } from './bayShops';
import { areaOf, edgeOf, hashOf, inRing, pick, roofColour, share, type Planned } from './city';
import {
  LAYER, PART, Sheet, blend, dim, iron, lid, moulding, moved, paint, paints, part, photoLid, plain, slab, spot, units, wallOf,
  type Layer, type Paint, type Part, type Sheets, type V2, type V3, type Wall,
} from './bayMesh';
import { groundAt, type Building } from './world';

/* --- Colours --------------------------------------------------------------------------- */

const VICTORIAN = paints('#ece0c6', '#dccaa2', '#b7c8cd', '#8eabb8', '#6d92a3', '#c6d1bd', '#98ad98', '#e9cdaa', '#dba183', '#c9a29f', '#ead68b', '#b9b2cb', '#7f8ea0', '#f1ede4', '#aaa69a', '#5f7384', '#66776c', '#9a5e52', '#d8c3b4', '#e4e0d4', '#a9c0b4', '#cfae6e', '#f3e4b7', '#d9b7ae', '#4d6273');
const TRIM = paints('#f6f2e7', '#f3ecd8', '#fbf9f3', '#efe6cf', '#e9e4d6', '#f7f0e0');
const ACCENT = paints('#7b2d2a', '#2d4a63', '#2f5a48', '#b98a34', '#5b3c5f', '#3c4348', '#a3532f', '#1f3a3d', '#8a6a2c');
const SUNSET = paints('#f0e8d5', '#f3e4c5', '#ecd3b8', '#dbe5de', '#d1dde4', '#f1dbd0', '#e7e2c8', '#f6f1e6', '#cbd8cb', '#ecdada', '#ded4c2', '#e8c9a9', '#c9d2da', '#f4ecce', '#dcc0a0', '#bfcfc4');
const MARINA = paints('#f3e8d3', '#ecd8b8', '#e5c8a2', '#f5efe4', '#dfcaad', '#eadaca', '#dab896', '#f1e2c6', '#e9dfd0', '#d8c6b0');
const PLAIN = paints('#e6e0d2', '#d6d0c2', '#c9c4b6', '#dcd8cf', '#b9b7ae', '#cfc2a8', '#d9d9d4', '#a9aca8', '#e3d6bd', '#8f959a', '#c2b39b');
const NEW = paints('#e9e9e6', '#3f4447', '#8a8f92', '#5a5f61', '#c8c6bf', '#a87b52', '#6f7a70', '#d8d6cf');
const BRICKS = paints('#9c5341', '#8a4636', '#a9634b', '#7f4537', '#b57a5a', '#a08064', '#c9a97e', '#8f5a4a', '#74483d', '#bb8f6c');
const STONE = paints('#ded5c2', '#e6dfd0', '#cfc6b3', '#d8cfc0', '#c4bba9', '#e9e3d6', '#bdb5a6', '#d4c3a5', '#c9beb0');
const CONCRETE = paints('#c9c5bb', '#b8b4aa', '#d6d2c7', '#a9a69e', '#c2bbab', '#dad4c4');
const DARK = paints('#4a4038', '#3b3d40', '#5a4e44', '#2f3336');
const GLASS = paints('#b9c9cf', '#a7bccb', '#9db4bd', '#c4ccca', '#93aabc', '#aebfb9', '#8b9dac');
const CHINA = paints('#e8d9b8', '#d9c39a', '#c8d2c0', '#e6c5a4', '#d8b0a0', '#b8c6cc', '#efe6d2', '#c96f55', '#a85743');
const LACQUER = paints('#a8261f', '#b5342a', '#1f6b4a', '#d3a02c', '#2a6d62', '#8f1f1c');
const DOORS = paints('#7b2d2a', '#26394a', '#31533f', '#4d3426', '#23282b', '#8a6231', '#5c2f3f', '#d8d2c4', '#6b4a32');
const AWNING = paints('#7d2424', '#22513d', '#24405f', '#2b2e30', '#b0552a', '#d9d0b8', '#8a7a2a', '#5a2440');
const IRONWORK = paints('#2b2b2b', '#3a3734', '#4a463f', '#26302d');
const CLAY = paints('#b5633f', '#a9573a', '#c0724a', '#9d5238', '#b96a4a');
const WHITE: Paint = [255, 255, 255];
const STEP = paint('#c6c0b3');
const BLACK = paint('#2a2b2c');

const some = <T,>(list: T[], seed: number, k: number) => pick(list, seed, k);
/** a roof's colour, as it's painted */
const roofPaint = (b: Building, seed: number, pitched: boolean): Paint => {
  const c = roofColour(b.tint, seed, pitched);
  return c.map((v) => Math.round(255 * Math.pow(Math.max(0, v), 1 / 2.2))) as Paint;
};

/* --- What each is built as ----------------------------------------------------------------- */

export type Era = 'italianate' | 'stick' | 'queen' | 'edwardian' | 'sunset' | 'marina' | 'plain' | 'new' | 'chinatown' | 'flats' | 'villa' | 'post';
export type Mass = 'beaux' | 'grid' | 'ribbon' | 'fins' | 'glass' | 'sky' | 'loft' | 'condo' | 'civic' | 'shed' | 'slots' | 'school';

/** A quarter's houses: each era's share of them */
const HOUSES: Record<string, Partial<Record<Era, number>>> = {
  '': { italianate: 0.24, stick: 0.17, queen: 0.17, edwardian: 0.24, plain: 0.1, sunset: 0.04, new: 0.04 },
  s: { sunset: 0.72, marina: 0.1, plain: 0.12, edwardian: 0.05, new: 0.01 },
  richmond: { sunset: 0.33, edwardian: 0.37, marina: 0.1, plain: 0.16, queen: 0.03, new: 0.01 },
  m: { marina: 0.74, plain: 0.1, edwardian: 0.12, new: 0.04 },
  n: { edwardian: 0.62, italianate: 0.1, plain: 0.14, marina: 0.09, new: 0.05 },
  t: { edwardian: 0.62, plain: 0.2, italianate: 0.1, marina: 0.08 },
  c: { chinatown: 1 },
  f: { edwardian: 0.5, plain: 0.5 },
  b: { new: 0.8, plain: 0.2 },
  w: { new: 0.3, plain: 0.3, edwardian: 0.3, italianate: 0.1 },
  p: { post: 1 },
  h: { villa: 0.85, marina: 0.15 },
};

function eraOf(p: Planned): Era {
  const { b, seed } = p;
  const [x, z] = b.centre;
  let q = b.quarter ?? '';
  // (between the park and the Presidio: the Richmond, older the nearer in it is)
  const lx = x + 32768;
  if (q === 's' && z < 700 && lx > -4600) q = 'richmond';
  const shares = HOUSES[q] ?? HOUSES[''];
  // (a street was mostly built at once: half the choice is the block's)
  const block = hashOf(Math.floor(x / 90) * 90, Math.floor(z / 90) * 90);
  let r = share(seed, 1) < 0.5 ? share(block, 2) : share(seed, 3);
  for (const [era, k] of Object.entries(shares) as [Era, number][]) {
    if (r < k) {
      // (a Queen Anne has its gable to the street; without a pitched roof it's one of the others)
      if (era === 'queen' && !b.roofs.some((w) => w.kind)) return share(seed, 4) < 0.5 ? 'stick' : 'italianate';
      return era;
    }
    r -= k;
  }
  return 'edwardian';
}

type Style = {
  era: Era;
  body: Paint;
  trim: Paint;
  accent: Paint;
  /** the ground floor's own */
  base: Paint;
  wall: Layer;
  baseWall: Layer;
  /** how high the ground floor would like to be, and the ones over it */
  gh: number;
  fh: number;
  /** its bays: how many metres of front to each, how wide, how far out, and how much of that their sides splay (0: square) */
  bay: { every: number; wide: number; out: number; splay: number } | null;
  front: Part;
  side: Part;
  flat: Part;
  cornice: 'brackets' | 'dentils' | 'tiles' | 'band' | 'none';
  /** its false front stands this far over the roof */
  parapet: number;
};

function styleOf(p: Planned, era: Era, floors: number): Style {
  const { seed } = p;
  const r = share(seed, 20);
  const trim = some(TRIM, seed, 21);
  const accent = some(ACCENT, seed, 22);
  const old = some(VICTORIAN, seed, 23);
  const base = { era, trim, accent, wall: 'boards' as Layer, baseWall: 'boards' as Layer, gh: 2.9, fh: 3.35, parapet: 0.75 };
  switch (era) {
    case 'italianate':
      return { ...base, body: old, base: share(seed, 24) < 0.5 ? old : dim(old, 0.88), bay: { every: 7, wide: 2.9, out: 0.95, splay: 0.72 }, front: 'arch', side: 'thinArch', flat: r < 0.5 ? 'arch' : 'hood', cornice: 'brackets', parapet: 1 };
    case 'stick':
      return { ...base, body: old, base: share(seed, 24) < 0.5 ? old : dim(old, 0.86), bay: { every: 7, wide: 2.7, out: 0.8, splay: 0 }, front: 'hood', side: 'thin', flat: 'hood', cornice: 'brackets', parapet: 0.9 };
    case 'queen':
      return { ...base, body: old, base: dim(old, 0.9), bay: { every: 7.4, wide: 3, out: 0.9, splay: 0.6 }, front: 'hood', side: 'thin', flat: 'sash', cornice: 'dentils', parapet: 0 };
    case 'edwardian': {
      const body = r < 0.75 ? blend(old, some(PLAIN, seed, 25), 0.45) : some(TRIM, seed, 26);
      return { ...base, body, base: r < 0.4 ? dim(body, 0.85) : body, wall: share(seed, 27) < 0.65 ? 'boards' : 'stucco', bay: { every: 4, wide: 2.55, out: 0.8, splay: 0.55 }, front: 'wide', side: 'thin', flat: 'sash', cornice: 'dentils', parapet: 0.7, fh: 3.2 };
    }
    case 'sunset': {
      const body = some(SUNSET, seed, 28);
      return { ...base, body, trim: share(seed, 29) < 0.6 ? WHITE : dim(body, 0.8), base: body, wall: 'stucco', baseWall: 'stucco', gh: 2.65, fh: 3, bay: share(seed, 30) < 0.62 ? { every: 7.6, wide: 3.7, out: 0.55, splay: share(seed, 31) < 0.5 ? 0.45 : 0 } : null, front: 'picture', side: 'thin', flat: r < 0.4 ? 'steel' : r < 0.7 ? 'slider' : 'round', cornice: r < 0.45 ? 'tiles' : r < 0.8 ? 'band' : 'none', parapet: 0.65 };
    }
    case 'marina':
    case 'villa': {
      const body = some(MARINA, seed, 32);
      return { ...base, body, trim: r < 0.5 ? some(TRIM, seed, 33) : dim(body, 0.72), base: r < 0.35 ? dim(body, 0.86) : body, wall: 'stucco', baseWall: 'stucco', gh: 2.7, fh: 3.1, bay: era === 'marina' ? { every: 7.6, wide: 3.6, out: 0.8, splay: 0.6 } : null, front: r < 0.6 ? 'fan' : 'picture', side: 'thin', flat: r < 0.55 ? 'round' : 'steel', cornice: r < 0.75 ? 'tiles' : 'band', parapet: 0.6 };
    }
    case 'plain': {
      const body = some(PLAIN, seed, 34);
      return { ...base, body, trim: share(seed, 35) < 0.5 ? paint('#d9dbdc') : some(TRIM, seed, 36), base: share(seed, 37) < 0.3 ? some(BRICKS, seed, 38) : body, baseWall: share(seed, 37) < 0.3 ? 'brick' : 'stucco', wall: 'stucco', gh: 2.6, fh: 2.8, bay: r < 0.4 ? { every: 6, wide: 3, out: 0.5, splay: 0 } : null, front: 'plate', side: 'bath', flat: 'slider', cornice: 'band', parapet: 0.45 };
    }
    case 'new': {
      const body = some(NEW, seed, 39);
      return { ...base, body, trim: BLACK, base: some(NEW, seed, 40), wall: r < 0.4 ? 'planks' : 'smooth', baseWall: 'concrete', gh: 3, fh: 3.1, bay: r < 0.6 ? { every: 7, wide: 3.4, out: 0.6, splay: 0 } : null, front: 'plate', side: 'tall', flat: 'tall', cornice: 'none', parapet: 0.5 };
    }
    case 'chinatown': {
      const brick = r < 0.42;
      const body = brick ? some(BRICKS, seed, 41) : some(CHINA, seed, 42);
      return { ...base, body, trim: share(seed, 43) < 0.5 ? some(LACQUER, seed, 44) : trim, accent: some(LACQUER, seed, 45), base: brick ? dim(body, 0.9) : body, wall: brick ? 'brick' : 'stucco', baseWall: 'smooth', gh: 3.8, fh: 3.3, bay: null, front: 'sash', side: 'thin', flat: 'sash', cornice: share(seed, 46) < 0.5 ? 'tiles' : 'dentils', parapet: 0.9 };
    }
    case 'flats': {
      const brick = r < ('twf'.includes(p.b.quarter ?? '-') ? 0.5 : 0.14);
      const body = brick ? some(BRICKS, seed, 47) : blend(some(STONE, seed, 48), some(MARINA, seed, 49), 0.5);
      return { ...base, body, base: brick ? some(STONE, seed, 50) : dim(body, 0.88), wall: brick ? 'brick' : 'stucco', baseWall: 'stone', gh: 3.8, fh: 3.05, bay: share(seed, 51) < 0.72 ? { every: 6.2, wide: 2.8, out: 0.75, splay: 0.55 } : null, front: 'wide', side: 'thin', flat: floors > 3 ? 'sash2' : 'sash', cornice: 'brackets', parapet: 1 };
    }
    case 'post':
      return { ...base, body: r < 0.6 ? paint('#f1ebdd') : r < 0.8 ? some(BRICKS, seed, 52) : paint('#e8dfc6'), trim: WHITE, base: r < 0.6 ? paint('#ece5d5') : some(BRICKS, seed, 52), wall: r < 0.6 ? 'stucco' : r < 0.8 ? 'brick' : 'boards', baseWall: r < 0.8 && r >= 0.6 ? 'brick' : 'stucco', gh: 3.4, fh: 3.3, bay: null, front: 'sash', side: 'thin', flat: 'sash', cornice: 'none', parapet: 0.3 };
  }
}

/* --- Fronts --------------------------------------------------------------------------------- */

/** A stretch of a building's outline that's one front: the line it's drawn on,
    and how much of the ring it takes (`from` to `to`, corners) */
type Front = { from: number; count: number; line: V2[]; wall: Wall; kerb: number };

/** The fronts of a building: each of its street walls with the jogs and bays
    of the outline either side of it, as far as it goes on facing that way */
export function frontsOf(b: Building, fallback: number): Front[] {
  const ring = b.ring;
  const n = ring.length;
  const used = new Uint8Array(n);
  const out: Front[] = [];
  const seeds = b.fronts ?? (fallback >= 0 ? [{ wall: fallback, kerb: 5 }] : []);
  for (const { wall, kerb } of seeds) {
    if (wall >= n || used[wall]) continue;
    const f = edgeOf(ring, wall);
    if (f.len < 1.2) continue;
    // (one more wall along: is it still this front?)
    const goes = (i: number, end: V2) => {
      if (used[i] || (b.party?.[i] ?? 0) > 2) return false;
      const e = edgeOf(ring, i);
      const out = (end[0] - f.ax) * f.nx + (end[1] - f.az) * f.nz;
      if (Math.abs(out) > 1.9) return false;
      return e.nx * f.nx + e.nz * f.nz > 0.25 || e.len < 1.9;
    };
    let from = wall;
    let count = 1;
    while (count < n - 1 && goes((from + n - 1) % n, ring[(from + n - 1) % n])) {
      from = (from + n - 1) % n;
      count++;
    }
    while (count < n - 1 && goes((from + count) % n, ring[(from + count + 1) % n])) count++;
    // (a jog at either end that turns away belongs to the side)
    const turns = (i: number) => {
      const e = edgeOf(ring, i);
      return e.nx * f.nx + e.nz * f.nz < 0.25;
    };
    while (count > 1 && turns(from)) {
      from = (from + 1) % n;
      count--;
    }
    while (count > 1 && turns((from + count - 1) % n)) count--;
    const line: V2[] = [];
    for (let k = 0; k <= count; k++) line.push(ring[(from + k) % n]);
    const [a, z] = [line[0], line[line.length - 1]];
    // (a short wall is only a front as part of one: a bay drawn in the outline, and what's either side of it)
    if (f.len < 2.4 && Math.hypot(z[0] - a[0], z[1] - a[1]) < 3.2) continue;
    for (let k = 0; k < count; k++) used[(from + k) % n] = 1;
    out.push({ from, count, line, wall: wallOf(a[0], a[1], z[0], z[1]), kerb });
  }
  return out;
}

/** The walls along a line of points */
const wallsAlong = (line: V2[]): Wall[] => line.slice(1).map((q, i) => wallOf(line[i][0], line[i][1], q[0], q[1]));

/** A flat front with bays standing out of it */
function withBays(e: Wall, bays: { s: number; wide: number }[], out: number, splay: number): V2[] {
  const at = (s: number, o: number): V2 => {
    const [x, , z] = spot(e, s, 0, o);
    return [x, z];
  };
  const line: V2[] = [at(0, 0)];
  for (const { s, wide } of bays) {
    const [a, b] = [s - wide / 2, s + wide / 2];
    line.push(at(a, 0), at(a + splay, out), at(b - splay, out), at(b, 0));
  }
  line.push(at(e.len, 0));
  return line.filter((p, i) => !i || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 0.02);
}

/** Lit after dark or not, and how brightly */
const lit = (seed: number, k: number) => (share(seed, 300 + k) < 0.52 ? 0.45 + 0.55 * share(seed, 500 + k) : 0);

type Ctx = { S: Sheets; near: boolean; tile: { x0: number; z0: number; size: number } | null; /** where each garage meets the kerb: nobody parks across it */ cuts?: V2[] };

/** The lowest ground along the front of a wall */
const footing = (e: Wall) => {
  let low = Infinity;
  const n = Math.max(2, Math.ceil(e.len / 3));
  for (let k = 0; k <= n; k++) {
    const [x, , z] = spot(e, (e.len * k) / n, 0, 0.5);
    low = Math.min(low, groundAt(x, z));
  }
  return low;
};

/** Windows along one wall of a floor, sized to it */
function windows(c: Ctx, e: Wall, y: number, fh: number, style: Style, seed: number, k: number, role: 'front' | 'side' | 'flat', keep?: [number, number]) {
  const { S, near } = c;
  const name = role === 'front' ? style.front : role === 'side' ? style.side : style.flat;
  const size = PART[name];
  if (e.len < 0.55) return;
  const high = Math.min(size.high, fh - 0.55);
  // (its foot: a tall sash starts low, a short one at a sill's height)
  const sill = y + Math.max(0.32, Math.min(1, (fh - high) * 0.55));
  const put = (s: number, w: number, j: number) => {
    if (keep && s > keep[0] && s < keep[1]) return;
    const glow = lit(seed, k * 13 + j);
    part(S, e, name === 'sash' && share(seed, k * 7 + j) < 0.45 ? 'sash2' : name, s, sill, style.trim, glow, w, high, 0.05, seed + j);
    if (!near) return;
    // a sill, and over the old ones a hood, standing out of the wall
    slab(S, e, s - w / 2 - 0.05, s + w / 2 + 0.05, 0, 0.13, sill - 0.09, sill + 0.02, 'smooth', style.trim, 'u');
    if (name === 'hood') slab(S, e, s - w / 2 - 0.07, s + w / 2 + 0.07, 0, 0.2, sill + high - 0.12, sill + high, 'smooth', style.trim);
    else if (name === 'sash' || name === 'sash2' || name === 'wide') slab(S, e, s - w / 2 - 0.03, s + w / 2 + 0.03, 0, 0.12, sill + high - 0.02, sill + high + 0.07, 'smooth', style.trim);
  };
  if (role !== 'flat') {
    // one window to a bay's front (two, or three, if it's wide), one to its sides
    const n = role === 'side' ? 1 : Math.max(1, Math.round(e.len / (size.wide + 0.55)));
    const w = Math.min(size.wide * 1.25, (e.len - 0.18) / n - (n > 1 ? 0.12 : 0));
    if (w < 0.32) return;
    for (let j = 0; j < n; j++) put(((j + 0.5) * e.len) / n, w, j);
    return;
  }
  const room = size.wide + (size.wide > 1.5 ? 1.1 : 0.85);
  const n = Math.floor((e.len + 0.35) / room);
  if (n < 1) {
    if (e.len > size.wide * 0.72 + 0.2) put(e.len / 2, Math.min(size.wide, e.len - 0.25), 0);
    return;
  }
  for (let j = 0; j < n; j++) put(((j + 0.5) * e.len) / n, size.wide, j);
}

const shopsIn = (b: Building): Shop[] => (b.shops ?? []).map((s) => ({ ...s, kind: SHOP_KINDS[s.kind] ?? 'shop' }));
/** Shops, each with the wall it's nearest to */
function shopsBy(list: Shop[], walls: Wall[]): Shop[][] {
  const out: Shop[][] = walls.map(() => []);
  for (const shop of list) {
    const { x, z } = shop;
    let [best, near] = [-1, 6];
    walls.forEach((e, i) => {
      const s = Math.max(0, Math.min(e.len, (x - e.ax) * e.tx + (z - e.az) * e.tz));
      const d = Math.hypot(e.ax + e.tx * s - x, e.az + e.tz * s - z) + (e.len < 2.4 ? 3 : 0);
      if (d < near) [best, near] = [i, d];
    });
    if (best >= 0) out[best].push(shop);
  }
  return out;
}

/** Nothing hangs lower than this over a pavement: people walk under it (m) */
export const HEADROOM = 2.1;
/** …though a bay window may be only just over your head, as they are on the hills */
const JUST_UNDER = 1.85;
/** How low an awning that starts at `foot` can come down over ground as high as `ground`, its hem and all:
    the full way, or as far as leaves room to walk under it, or not worth having (null) */
export function awningTo(foot: number, ground: number): number | null {
  const lo = Math.max(foot - 0.64, ground + HEADROOM + HEM);
  return foot - lo < 0.28 ? null : lo;
}
/** The highest of the ground in front of a wall, from `s0` along it to `s1`, and `out` from it */
function highest(e: Wall, s0: number, s1: number, out: number): number {
  let y = -Infinity;
  const n = Math.max(2, Math.ceil((s1 - s0) / 3));
  for (let i = 0; i <= n; i++)
    for (const o of [0.3, out]) {
      const [x, , z] = spot(e, s0 + ((s1 - s0) * i) / n, 0, o);
      y = Math.max(y, groundAt(x, z));
    }
  return y;
}
/** The strip along an awning's front edge */
const HEM = 0.22;

/** Shop windows along the pavement: each shop's own, with its name over it, and plain glass where nobody's known to be */
function shops(c: Ctx, e: Wall, y0: number, y1: number, style: { trim: Paint; accent: Paint; base: Paint; baseWall: Layer }, seed: number, china: boolean, here: Shop[]) {
  const { S, near } = c;
  const high = y1 - y0;
  const along = (p: Shop) => (p.x - e.ax) * e.tx + (p.z - e.az) * e.tz;
  const list = [...here].sort((a, b) => along(a) - along(b));
  const n = Math.max(1, Math.round(e.len / 4.6), Math.min(list.length, Math.floor(e.len / 2.6)));
  const each = e.len / n;
  const whose = shareOut(list.map(along), n, each);
  const glass = Math.min(3.1, high - 0.75);
  if (glass < 1.9 || each < 1.95) return;
  // (the ground may lie above the lowest of it here)
  const floorAt = (s: number) => {
    const [gx, , gz] = spot(e, s, 0, 0.6);
    return Math.max(y0, Math.min(y0 + 1.2, groundAt(gx, gz)));
  };
  for (let j = 0; j < n; j++) {
    const shop = list[whose[j]];
    const k = seed + j * 131;
    const w = Math.min(4.6, each - 0.35);
    const floor = floorAt((j + 0.5) * each);
    const top = Math.min(y1 - 0.05, floor + glass + 0.66);
    const front = !shop ? 'blank' : china && FRONT[shop.kind] === 'goods' ? 'import' : FRONT[shop.kind];
    const frame = shop ? blend(style.trim, plateOf(faceOf(shop, china)), 0.45) : style.trim;
    part(S, e, front, (j + 0.5) * each, floor, frame, shop ? 0.75 + 0.25 * share(k, 62) : 0.12, w, Math.min(glass, top - floor - 0.1), 0.05, k);
  }
  // over them: a board the width of the shop, its name on it
  for (let a = 0; a < n; ) {
    let b = a;
    while (b + 1 < n && whose[b + 1] === whose[a]) b++;
    const shop = list[whose[a]];
    const [s0, s1] = [a * each + 0.16, (b + 1) * each - 0.16];
    const mid = (s0 + s1) / 2;
    const k = seed + a * 131;
    a = b + 1;
    if (!shop) continue;
    const face = faceOf(shop, china);
    const plate = plateOf(face);
    // (level all along, clear of the ground's highest)
    const floor = Math.max(floorAt(s0 + 0.4), floorAt(mid), floorAt(s1 - 0.4));
    const foot = Math.min(floor + glass + 0.03, y1 - 0.62);
    const tall = Math.min(0.62, y1 - 0.04 - foot);
    if (tall < 0.3 || foot < floor + 1.9) continue;
    slab(S, e, s0, s1, 0.02, 0.13, foot, foot + tall, 'smooth', plate);
    if (!near) continue;
    const wide = Math.min(s1 - s0 - 0.1, boardFor(shop.name, tall * 0.92));
    const board = (q: Wall, s: number, y: number, w: number, h: number, out: number) => S.signs.push({ words: shop.name, face, at: [spot(q, s + w / 2, y, out), spot(q, s - w / 2, y, out), spot(q, s - w / 2, y + h, out), spot(q, s + w / 2, y + h, out)], wide: w, high: h });
    board(e, mid, foot + tall * 0.04, wide, tall * 0.92, 0.14);
    // (level itself, whatever the pavement does under it: it's the highest of that it has to clear)
    const ground = highest(e, s0, s1, 1.2);
    const lo = awningTo(foot, ground);
    const awn = share(k, 66) < (EATS.has(shop.kind) ? 0.55 : 0.3) && s1 - s0 < 12;
    if (awn && lo !== null) {
      // an awning, on its frame
      const col = share(k, 67) < 0.5 ? some(AWNING, k, 67) : dim(plate, 0.9);
      const [hi, out] = [foot + 0.02, 1.15];
      const l = LAYER.smooth;
      const w = s1 - s0;
      S.walls.quad(spot(e, s1, lo, out), spot(e, s0, lo, out), spot(e, s0, hi, 0.08), spot(e, s1, hi, 0.08), 0, 0, w / 4, 0.3, col, l.index);
      S.walls.quad(spot(e, s0, lo, out), spot(e, s1, lo, out), spot(e, s1, hi, 0.08), spot(e, s0, hi, 0.08), 0, 0, w / 4, 0.3, dim(col, 0.6), l.index);
      S.walls.quad(spot(e, s1, lo - HEM, out), spot(e, s0, lo - HEM, out), spot(e, s0, lo, out), spot(e, s1, lo, out), 0, 0, w / 4, 0.1, dim(col, 1.1), l.index);
      S.walls.quad(spot(e, s0, lo - HEM, out), spot(e, s1, lo - HEM, out), spot(e, s1, lo, out), spot(e, s0, lo, out), 0, 0, w / 4, 0.1, dim(col, 0.6), l.index);
      for (const [q, r] of [[s0, s1], [s1, s0]]) {
        const pts: V3[] = q < r ? [spot(e, q, lo, 0.08), spot(e, q, hi, 0.08), spot(e, q, lo, out)] : [spot(e, q, lo, 0.08), spot(e, q, lo, out), spot(e, q, hi, 0.08)];
        S.walls.shape(pts, e.nx, e.nz, 'smooth', col);
        S.walls.shape([...pts].reverse(), e.nx, e.nz, 'smooth', dim(col, 0.6));
      }
    } else if (!awn && share(k, 68) < 0.5 && wide / tall < 5.2 && y1 - foot > 0.4 && foot - 0.15 - Math.min(1.5, wide * 0.6) * ((tall * 0.92) / wide) > ground + HEADROOM) {
      // its name again on a board hung out over the pavement, to be read along the street
      const [w, h] = [Math.min(1.5, wide * 0.6), Math.min(1.5, wide * 0.6) * ((tall * 0.92) / wide)];
      const [y, o] = [foot - h - 0.12, 0.25];
      const at = s1 - 0.12;
      for (const flip of [1, -1]) {
        const [bx, , bz] = spot(e, at - 0.05 * flip, 0, flip > 0 ? o : o + w);
        board(wallOf(bx, bz, bx + e.nx * w * flip, bz + e.nz * w * flip), w / 2, y, w, h, 0.008);
      }
      slab(S, e, at - 0.045, at + 0.045, o - 0.03, o + w + 0.03, y - 0.03, y + h + 0.03, 'smooth', BLACK);
    }
  }
}

/** A fire escape down a front: a landing a floor with its rail, and the ladders between */
function escape(S: Sheets, e: Wall, s: number, y1: number, fh: number, floors: number, c: Paint) {
  const [w, out] = [1.55, 1.05];
  for (let f = 1; f < floors; f++) {
    const y = y1 + f * fh + 0.12;
    slab(S, e, s - w, s + w, 0, out, y - 0.05, y, 'steel', c);
    iron(S, spot(e, s + w, y, out), spot(e, s - w, y, out), 0.95, 'rail', c);
    iron(S, spot(e, s + w, y, 0), spot(e, s + w, y, out), 0.95, 'rail', c);
    iron(S, spot(e, s - w, y, out), spot(e, s - w, y, 0), 0.95, 'rail', c);
    if (f + 1 < floors) {
      // the stair up to the next, leaning along the wall
      const d = f % 2 ? 1 : -1;
      const [a, b] = [spot(e, s - d * w * 0.8, y, out * 0.62), spot(e, s + d * w * 0.55, y + fh, out * 0.62)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const [ox, oz] = [e.nx * 0.42, e.nz * 0.42];
      S.iron.quad(a, [a[0] + ox, a[1], a[2] + oz], [b[0] + ox, b[1], b[2] + oz], b, 0, 0, 1, l / 0.6, c, 1);
    }
  }
}

/** What crowns a front: its cornice, its parapet, the coping */
function crown(c: Ctx, line: V2[], y: number, style: Style, seed: number) {
  const { S, near } = c;
  const top = y + style.parapet;
  switch (style.cornice) {
    case 'brackets': {
      const h = 0.78;
      for (const e of wallsAlong(line)) if (e.len > 0.25) units(S, e, 0, e.len, top - 0.42 - h, top - 0.42, 'brackets', style.trim, 1, 0.045);
      moulding(S, line, top - 0.42, top, 0.42, 0.68, 'smooth', style.trim);
      if (near) moulding(S, line, top - 0.5 - h, top - 0.42 - h, 0.1, 0.1, 'smooth', style.accent);
      break;
    }
    case 'dentils':
      for (const e of wallsAlong(line)) if (e.len > 0.25) units(S, e, 0, e.len, top - 0.85, top - 0.36, 'dentils', style.trim, 1, 0.045);
      moulding(S, line, top - 0.36, top, 0.3, 0.55, 'smooth', style.trim);
      break;
    case 'tiles': {
      // a strip of clay tile along the top, leaning back
      const clay = style.era === 'chinatown' ? some(paints('#2f7a55', '#3a8a6a', '#c8912c', '#2f6f7a'), seed, 80) : some(CLAY, seed, 80);
      const [lo, hi] = [moved(line, 0.42), moved(line, -0.12)];
      const l = LAYER.tiles;
      let run = 0;
      for (let i = 1; i < line.length; i++) {
        const len = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
        S.walls.quad([lo[i][0], top - 0.55, lo[i][1]], [lo[i - 1][0], top - 0.55, lo[i - 1][1]], [hi[i - 1][0], top + 0.12, hi[i - 1][1]], [hi[i][0], top + 0.12, hi[i][1]], (run + len) / l.wide, 0, run / l.wide, 0.75 / l.high, clay, l.index);
        run += len;
      }
      moulding(S, line, top - 0.66, top - 0.54, 0.4, 0.42, 'smooth', dim(clay, 0.75));
      break;
    }
    case 'band':
      moulding(S, line, top - 0.24, top, 0.08, 0.1, 'smooth', style.trim);
      break;
    case 'none':
      moulding(S, line, top - 0.1, top, 0.03, 0.03, 'smooth', dim(style.trim, 0.85));
  }
}

/** How a front's length is shared out: where its bays go */
function bayPlan(style: Style, len: number, seed: number): { s: number; wide: number }[] {
  const b = style.bay;
  if (!b || len < b.wide + 1) return [];
  let wide = Math.min(b.wide, len * 0.62);
  const n = Math.max(1, Math.min(12, Math.floor((len + 0.6) / b.every)));
  if (n === 1) {
    if (style.era === 'edwardian' && len < 5.4) wide = Math.min(2.4, len - 1.4);
    // to one side: the door's under the other
    const left = share(seed, 90) < 0.5;
    const edge = style.era === 'sunset' || style.era === 'marina' || style.era === 'plain' || style.era === 'new' ? 0.55 : 0.4;
    return [{ s: left ? edge + wide / 2 : len - edge - wide / 2, wide }];
  }
  if (n === 2) return [{ s: 0.35 + wide / 2, wide }, { s: len - 0.35 - wide / 2, wide }];
  return Array.from({ length: n }, (_, i) => ({ s: ((i + 0.5) * len) / n, wide }));
}

/** A front, from the pavement to its cornice */
function facade(c: Ctx, p: Planned, f: Front, style: Style, eave: number, main: boolean, /** the shops along it (none known of: only the glass), or null for a house's ground floor */ shop: Shop[] | null) {
  const { S, near } = c;
  const { b, seed } = p;
  const e = f.wall;
  if (e.len < 1.4) return;
  const y0 = Math.max(b.bottom > b.base + 0.5 ? b.bottom : -Infinity, footing(e));
  const high = eave - y0;
  if (high < 1.8) {
    // (all but buried by the hill: only its wall)
    for (const w of wallsAlong(f.line)) plain(S, w, 0, w.len, Math.min(b.foot, y0 - 0.6), eave + style.parapet, style.wall, style.body);
    if (style.parapet > 0.05) for (const w of wallsAlong([...f.line].reverse())) plain(S, w, 0, w.len, eave - 0.1, eave + style.parapet, style.wall, dim(style.body, 0.85));
    return;
  }
  // its floors
  const gh = shop ? Math.min(4.2, Math.max(3.3, style.gh)) : style.gh;
  const floors = high < gh + 2.1 ? 0 : Math.max(1, Math.round((high - gh) / style.fh));
  const y1 = floors ? y0 + (high - floors * style.fh > 2.3 && high - floors * style.fh < 4.6 ? high - floors * style.fh : (high * gh) / (gh + floors * style.fh)) : eave;
  const fh = floors ? (eave - y1) / floors : 0;
  // the outline's own bays, or, where it's a straight line, some of ours
  const deep = f.line.map(([x, z]) => (x - e.ax) * e.nx + (z - e.az) * e.nz);
  const own = f.line.length > 3 && Math.max(...deep) - Math.min(...deep) > 0.32;
  const straight = !own;
  // (not where the street's climbed so far up the front that it'd be in your way)
  const plan = straight && floors ? bayPlan(style, e.len, seed).filter(({ s, wide }) => highest(e, s - wide / 2, s + wide / 2, style.bay!.out) < y1 - JUST_UNDER) : [];
  const upper = plan.length ? withBays(e, plan, style.bay!.out, style.bay!.splay) : straight ? [f.line[0], f.line[f.line.length - 1]] : f.line;
  const lower = straight ? [f.line[0], f.line[f.line.length - 1]] : f.line;
  const lowerWalls = wallsAlong(lower);
  const upperWalls = wallsAlong(upper);
  const top = eave + style.parapet;

  // the walls: the ground floor's, and what stands over it
  for (const w of lowerWalls) plain(S, w, 0, w.len, Math.min(b.foot, y0 - 0.6), y1, style.baseWall, style.base, 0, 0.82, seed);
  if (floors) for (const w of upperWalls) plain(S, w, 0, w.len, y1, top, style.wall, style.body, 0, 1, seed);
  else for (const w of lowerWalls) plain(S, w, 0, w.len, y1, top, style.baseWall, style.base, 0, 1, seed);
  // the false front's back, seen from the hill above
  if (style.parapet > 0.25 && !b.roofs.some((r) => r.kind)) for (const w of wallsAlong([...lower].reverse())) plain(S, w, 0, w.len, eave - 0.1, top, style.wall, dim(style.body, 0.85));
  // the bays' roofs, and their undersides drawn in to the wall
  for (const { s, wide } of plan) {
    const { out, splay } = style.bay!;
    const [a, z] = [s - wide / 2, s + wide / 2];
    S.walls.quad(spot(e, z - splay, top - 0.02, out), spot(e, a + splay, top - 0.02, out), spot(e, a, top - 0.02, 0), spot(e, z, top - 0.02, 0), 0, 0, wide / 4, out / 4, dim(style.trim, 0.8), LAYER.smooth.index);
    const drop = style.era === 'new' || style.era === 'plain' ? 0 : 0.42;
    const l = LAYER.smooth;
    const col = drop ? style.trim : dim(style.body, 0.7);
    const q = (m: V3, n: V3, o: V3, r: V3) => S.walls.quad(m, n, o, r, 0, 0, 0.6, 0.15, col, l.index);
    const inn = splay + 0.25;
    q(spot(e, z - inn, y1 - drop, 0.01), spot(e, a + inn, y1 - drop, 0.01), spot(e, a + splay, y1, out), spot(e, z - splay, y1, out));
    q(spot(e, z, y1 - drop * 0.5, 0.01), spot(e, z - inn, y1 - drop, 0.01), spot(e, z - splay, y1, out), spot(e, z, y1, 0));
    q(spot(e, a + inn, y1 - drop, 0.01), spot(e, a, y1 - drop * 0.5, 0.01), spot(e, a, y1, 0), spot(e, a + splay, y1, out));
  }

  // upstairs, floor by floor
  const roles = upperWalls.map((w) => {
    const facing = w.nx * e.nx + w.nz * e.nz;
    const mid = (w.ax + (w.tx * w.len) / 2 - e.ax) * e.nx + (w.az + (w.tz * w.len) / 2 - e.az) * e.nz;
    if (facing < 0.93) return 'side' as const;
    const low = Math.min(...(own ? deep : [0]));
    return mid > low + 0.3 && w.len < 5.5 ? ('front' as const) : ('flat' as const);
  });
  for (let k = 0; k < floors; k++) {
    const y = y1 + k * fh;
    upperWalls.forEach((w, i) => windows(c, w, y, fh, style, seed + i * 53, k * 7 + i, roles[i]));
    if (near && (k > 0 || !shop) && style.cornice !== 'none') moulding(S, upper, y - 0.06, y + 0.08, 0.05, 0.09, 'smooth', k ? style.trim : blend(style.trim, style.body, 0.3));
    // panels under a bay's windows, in the colour the painter picked out
    if (near && (style.era === 'stick' || style.era === 'italianate') && fh > 3)
      upperWalls.forEach((w, i) => roles[i] === 'front' && w.len > 1 && units(S, w, 0.12, w.len - 0.12, y + 0.06, y + 0.3, 'panel', blend(style.body, style.accent, 0.5), 1, 0.03));
  }
  crown(c, floors ? upper : lower, eave, style, seed);
  if (style.era === 'chinatown' && floors) {
    // a balcony a floor, right across, in red or green
    const col = style.accent;
    for (let k = 0; k < floors; k++) {
      if (!near && k !== floors - 1) continue;
      if (share(seed, 95) > 0.7 && k !== floors - 1) continue;
      if (!k && highest(e, 0, e.len, 1.1) > y1 - HEADROOM - 0.1) continue;
      const y = y1 + k * fh + 0.02;
      slab(S, e, 0.25, e.len - 0.25, 0, 1.05, y - 0.12, y, 'smooth', col);
      iron(S, spot(e, e.len - 0.25, y, 1.02), spot(e, 0.25, y, 1.02), 1, 'rail', col);
      if (near) for (const s of [0.3, e.len - 0.3]) slab(S, e, s - 0.06, s + 0.06, 0.94, 1.05, y, y + fh - 0.14, 'smooth', col, 'tu');
    }
  }
  if (floors > 2 && ['flats', 'chinatown', 'edwardian'].includes(style.era) && share(seed, 96) < (style.era === 'edwardian' ? 0.18 : 0.6)) {
    // (where there's room for one between the bays)
    let best: { s: number; w: number } | null = null;
    const edges = [0, ...plan.flatMap((q) => [q.s - q.wide / 2, q.s + q.wide / 2]), e.len];
    for (let k = 0; k + 1 < edges.length; k += 2) if (!best || edges[k + 1] - edges[k] > best.w) best = { s: (edges[k] + edges[k + 1]) / 2, w: edges[k + 1] - edges[k] };
    if (best && best.w > 2 && straight && near) escape(S, e, best.s, y1, fh, floors, some(IRONWORK, seed, 97));
  }

  // the ground floor
  if (shop) {
    const theirs = shopsBy(shop, lowerWalls);
    // (their boards go under what the bays above come down to)
    const under = plan.length && style.era !== 'new' && style.era !== 'plain' ? y1 - 0.43 : y1;
    lowerWalls.forEach((w, i) => w.len > 2 && shops(c, w, y0, under, style, seed + i * 7, style.era === 'chinatown', theirs[i]));
    return;
  }
  const g = lowerWalls.reduce((a, w) => (w.len > a.len && w.nx * e.nx + w.nz * e.nz > 0.9 ? w : a), lowerWalls[0]);
  ground(c, p, g, style, y0, y1, main, floors, f.kerb, plan);
  // (a front whose outline steps in and out has more than one wall down here: a window or so in each of the others)
  const low = { ...style, flat: style.flat === 'arch' || style.flat === 'hood' ? ('sash' as const) : style.flat };
  if (own) lowerWalls.forEach((w, i) => w !== g && windows(c, w, y0 + (y1 - y0) * 0.12, (y1 - y0) * 0.88, low, seed + 11 + i, 230 + i, 'flat'));
}

const GARAGES: Part[] = ['garage', 'garageLit', 'garageBoards', 'garageFlush', 'garage'];

/** A house's ground floor: its garage, its door and the way up to it */
function ground(c: Ctx, p: Planned, e: Wall, style: Style, y0: number, y1: number, main: boolean, floors: number, kerb: number, bays: { s: number }[]) {
  const { S, near } = c;
  const { seed } = p;
  const high = y1 - y0;
  if (e.len < 1.7 || high < 2.2) return;
  const at = (s: number) => {
    const [x, , z] = spot(e, s, 0, 0.5);
    return Math.max(y0, Math.min(y0 + high * 0.45, groundAt(x, z)));
  };
  const old = style.era === 'italianate' || style.era === 'stick' || style.era === 'queen';
  const wantGarage = main && e.len > 4.4 && share(seed, 100) < (style.era === 'post' || style.era === 'villa' ? 0.4 : old ? 0.62 : style.era === 'flats' ? 0.5 : 0.94);
  // (under the bay, the garage; the door on the side the bay isn't)
  const bay = bays.length === 1 ? bays[0].s : null;
  const garageLeft = bay !== null ? bay < e.len / 2 : share(seed, 90) < 0.5;
  let from = 0.35;
  let to = e.len - 0.35;
  if (wantGarage) {
    const many = Math.max(1, Math.min(style.era === 'flats' ? 3 : 2, Math.floor((e.len - 2) / 6.4)));
    for (let j = 0; j < many; j++) {
      const w = 2.55;
      const s = garageLeft ? 0.45 + w / 2 + j * (w + 0.5) : e.len - 0.45 - w / 2 - j * (w + 0.5);
      const y = at(s);
      const h = Math.min(2.25, y1 - y - 0.25);
      if (h < 1.7) continue;
      const [gx, , gz] = spot(e, s, 0, kerb);
      c.cuts?.push([gx, gz]);
      part(S, e, style.era === 'new' ? 'garageFlush' : some(GARAGES, seed + j, 101), s, y, style.era === 'new' ? style.trim : share(seed, 102) < 0.55 ? style.trim : blend(style.body, WHITE, 0.4), 0.15, w, h, 0.03, seed);
      if (near) {
        slab(S, e, s - w / 2 - 0.12, s + w / 2 + 0.12, 0, 0.09, y + h, y + h + 0.16, 'smooth', style.trim);
        // the kerb's crossing, and the apron up to it
        const l = LAYER.concrete;
        const out = Math.min(1.1, kerb);
        const ga = spot(e, s + w / 2, y + 0.02, 0.02), gb = spot(e, s - w / 2, y + 0.02, 0.02);
        S.walls.quad([ga[0] + e.nx * out, groundAt(ga[0] + e.nx * out, ga[2] + e.nz * out) + 0.03, ga[2] + e.nz * out], [gb[0] + e.nx * out, groundAt(gb[0] + e.nx * out, gb[2] + e.nz * out) + 0.03, gb[2] + e.nz * out], gb, ga, 0, 0, w / l.wide, out / l.high, STEP, l.index);
      }
      if (garageLeft) from = Math.max(from, s + w / 2 + 0.3);
      else to = Math.min(to, s - w / 2 - 0.3);
    }
  }
  // the door
  const door: Part = old ? (floors ? 'porch' : 'double') : style.era === 'edwardian' ? (share(seed, 103) < 0.6 ? 'porch' : 'glazed') : style.era === 'sunset' || style.era === 'marina' ? (share(seed, 103) < 0.72 ? 'tunnel' : 'glazed') : style.era === 'flats' ? 'iron' : style.era === 'new' || style.era === 'plain' ? 'modern' : 'double';
  const size = PART[door];
  if (to - from > 1.1 && (main || e.len > 9)) {
    const s = wantGarage ? (garageLeft ? from + (to - from) * 0.5 : to - (to - from) * 0.5) : bay !== null ? (bay < e.len / 2 ? to - 1.1 : from + 1.1) : (from + to) / 2;
    const w = Math.min(size.wide, to - from - 0.1);
    const y = at(s);
    // a stoop, where the house is set back far enough for one: up to the first floor's own door
    const rise = y1 - y;
    const room = kerb - 2.4;
    const steps = old && floors && rise > 1.2 && rise < 3.4 && room > 1.2 && e.len > 5.4;
    if (steps) {
      const run = Math.min(room, rise * 1.15);
      const n = near ? Math.max(4, Math.round(rise / 0.2)) : 3;
      const landing = 1;
      for (let k = 0; k < n; k++) slab(S, e, s - 0.75, s + 0.75, 0, landing + run * (1 - k / n), k ? y + (rise * k) / n : y - 0.8, y + (rise * (k + 1)) / n, 'concrete', STEP, 'u');
      part(S, e, 'double', s, y1 + 0.02, some(DOORS, seed, 104), lit(seed, 90), 1.5, Math.min(2.95, high + 0.2), 0.055, seed);
      if (near) {
        // its cheeks, and the rail up them
        for (const d of [-1, 1]) {
          const q = s + d * 0.82;
          const [a, b] = [spot(e, q, y + 0.25, landing + run), spot(e, q, y1 + 0.05, landing)];
          iron(S, a, b, 0.85, 'rail', some(IRONWORK, seed, 105));
          slab(S, e, q - 0.06, q + 0.06, landing + run - 0.06, landing + run + 0.06, y - 0.1, y + 1.2, 'smooth', style.trim);
          slab(S, e, q - 0.06, q + 0.06, landing - 0.06, landing + 0.06, y1 - 0.3, y1 + 1, 'smooth', style.trim);
          slab(S, e, q - 0.07, q + 0.07, 0, landing, y - 0.4, y1, 'boards', style.base);
        }
        // a hood over the door, on its brackets
        slab(S, e, s - 1, s + 1, 0, 0.75, y1 + 3, y1 + 3.18, 'smooth', style.trim);
        for (const d of [-0.85, 0.85]) slab(S, e, s + d - 0.06, s + d + 0.06, 0, 0.55, y1 + 2.55, y1 + 3, 'smooth', style.accent);
      }
    } else {
      const h = Math.min(size.high, y1 - y - 0.12);
      if (h > 1.8) {
        part(S, e, door, s, y + 0.02, door === 'porch' || door === 'tunnel' ? style.trim : some(DOORS, seed, 104), lit(seed, 91), w, h, 0.045, seed);
        if (near) {
          slab(S, e, s - w / 2, s + w / 2, 0, 0.4, y - 0.4, y + 0.14, 'concrete', STEP, 'u');
          if (style.era === 'flats') {
            // an apartment house's canopy
            const col = some(AWNING, seed, 106);
            const o = Math.min(2.4, kerb * 0.6);
            slab(S, e, s - 1, s + 1, 0, o, y + h + 0.05, y + h + 0.4, 'smooth', col);
            for (const d of [-0.92, 0.92]) slab(S, e, s + d - 0.03, s + d + 0.03, o - 0.1, o - 0.04, y, y + h + 0.05, 'steel', paint('#b8a368'), 'tu');
          }
        }
      }
    }
    // what's left either side: a small window
    const half = Math.max(w, steps ? 1.7 : 0) / 2 + 0.25;
    for (const [q, r] of [[from, s - half], [s + half, to]])
      if (r - q > 1.5) {
        const t: Wall = { ...e, ax: e.ax + e.tx * q, az: e.az + e.tz * q, len: r - q };
        windows(c, t, y0 + high * 0.12, high * 0.88, { ...style, flat: style.flat === 'arch' || style.flat === 'hood' ? 'sash' : style.flat }, seed + 7, 200 + Math.round(q), 'flat');
      }
  } else if (to - from > 1.5) {
    const t: Wall = { ...e, ax: e.ax + e.tx * from, az: e.az + e.tz * from, len: to - from };
    windows(c, t, y0 + high * 0.12, high * 0.88, { ...style, flat: style.flat === 'arch' || style.flat === 'hood' ? 'sash' : style.flat }, seed + 9, 210, 'flat');
  }
}

/* --- The rest of a house: its sides, its back, its roof ------------------------------------------ */

const SHINGLED: Layer = 'shingles';

function sides(c: Ctx, p: Planned, fronts: Front[], eave: number, layer: Layer, colour: Paint, module: Layer | null, fh = 3.1) {
  const { S } = c;
  const { b, seed } = p;
  const taken = new Set(fronts.flatMap((f) => Array.from({ length: f.count }, (_, k) => (f.from + k) % b.ring.length)));
  const raised = b.bottom > b.base + 0.5;
  const foot = raised ? b.bottom : b.foot;
  [b.ring, ...b.holes].forEach((ring, ri) => {
    for (let i = 0; i < ring.length; i++) {
      if (ri === 0 && taken.has(i)) continue;
      const e = edgeOf(ring, i);
      if (e.len < 0.05) continue;
      const hid = ri === 0 && b.party?.[i] ? b.base + b.party[i] : -Infinity;
      // (up against next door: no windows, but a wall all the same, since there may be a slot between the two to look down)
      if (hid > eave - 0.4) {
        plain(S, e, 0, e.len, foot, eave, layer, colour, 0, 0.86, seed);
        continue;
      }
      const g = Math.max(hid, raised ? b.bottom : Math.max(b.base, groundAt((e.ax + e.bx) / 2 + e.nx * 0.7, (e.az + e.bz) / 2 + e.nz * 0.7)));
      const floors = Math.round((eave - g) / fh);
      if (!module || e.len < 2.5 || floors < 1 || eave - g < 2.4) {
        plain(S, e, 0, e.len, foot, eave, layer, colour, 0, 0.86, seed);
        continue;
      }
      plain(S, e, 0, e.len, foot, g + 0.02, layer, colour, 0, 0.86, seed);
      units(S, e, 0, e.len, g, eave, module, colour, floors, 0, 1, seed + i * 3);
    }
  });
}

/** What's on a flat roof, near to: skylights, vents, a hatch, a few panels */
function clutter(c: Ctx, p: Planned, y: number, big: boolean) {
  const { S } = c;
  const { b, seed } = p;
  const [x0, z0, x1, z1] = b.box;
  const along = b.ring.length ? edgeOf(b.ring, Math.max(0, p.front)) : null;
  if (!along) return;
  const n = Math.min(big ? 7 : 4, 1 + Math.floor(p.area / (big ? 200 : 45)));
  for (let k = 0, placed = 0; k < n * 4 && placed < n; k++) {
    const x = x0 + (x1 - x0) * (0.12 + 0.76 * share(seed, 600 + k * 2));
    const z = z0 + (z1 - z0) * (0.12 + 0.76 * share(seed, 601 + k * 2));
    const r = big ? 1.9 : 1;
    if (![-r, r].every((dx) => [-r, r].every((dz) => inRing(x + dx, z + dz, b.ring) && !b.holes.some((h) => inRing(x + dx, z + dz, h))))) continue;
    placed++;
    const kind = share(seed, 700 + k);
    const [hl, hw, h] = big ? [0.9 + kind, 0.8, 1.1 + kind] : kind < 0.35 ? [0.55, 0.4, 0.28] : kind < 0.6 ? [0.2, 0.2, 0.9] : kind < 0.8 ? [0.75, 0.6, 1.9] : [0.9, 0.55, 0.25];
    const e: Wall = { ax: x - along.tx * hl - along.nx * hw, az: z - along.tz * hl - along.nz * hw, tx: along.tx, tz: along.tz, nx: along.nx, nz: along.nz, len: hl * 2 };
    const col = big ? paint('#a6aaab') : kind < 0.35 ? paint('#8fa3ad') : kind < 0.6 ? paint('#8c8a85') : kind < 0.8 ? paint('#c8c2b4') : paint('#26323f');
    slab(S, e, 0, hl * 2, 0, hw * 2, y - 0.1, y + h, big ? 'steel' : 'smooth', col, 'u');
    const back: Wall = wallOf(e.ax + e.tx * hl * 2, e.az + e.tz * hl * 2, e.ax, e.az);
    plain(S, back, 0, hl * 2, y - 0.1, y + h, 'smooth', dim(col, 0.9));
  }
}

function flatRoof(c: Ctx, p: Planned, y: number, big = false) {
  const { b, seed } = p;
  if (c.tile && !c.near && b.top - b.base < 16) photoLid(c.S, b.ring, b.holes, y, c.tile);
  else lid(c.S, b.ring, b.holes, y, true, 'roof', roofPaint(b, seed, false), seed);
  if (c.near && p.kind !== 'minor' && p.area > 40) clutter(c, p, y, big);
}

type Wing = Building['roofs'][number];
/** A wing of a roof no bigger than the walls under it: it's measured as a
    rectangle, and an outline that isn't one would leave its gable standing in the air */
function trimmed(w: Wing, ring: V2[]): Wing {
  const over = (a: number, q: number) => inRing(w.cx + w.ux * a - w.uz * q, w.cz + w.uz * a + w.ux * q, ring);
  const SPREAD = [-0.75, -0.4, 0, 0.4, 0.75];
  /** how far out this way the walls go, for at least two of five places across */
  const reach = (most: number, at: (d: number, k: number) => boolean) => {
    let d = most;
    while (d > most * 0.35 && SPREAD.filter((k) => at(d - 0.3, k)).length < 2) d -= 0.3;
    return d > most * 0.35 ? d : most;
  };
  const [a1, a0] = [reach(w.long, (d, k) => over(d, k * w.short)), reach(w.long, (d, k) => over(-d, k * w.short))];
  const [q1, q0] = [reach(w.short, (d, k) => over(k * w.long, d)), reach(w.short, (d, k) => over(k * w.long, -d))];
  if (a1 + a0 > 2 * w.long - 0.5 && q1 + q0 > 2 * w.short - 0.5) return w;
  const [a, q] = [(a1 - a0) / 2, (q1 - q0) / 2];
  return { ...w, cx: w.cx + w.ux * a - w.uz * q, cz: w.cz + w.uz * a + w.ux * q, long: (a1 + a0) / 2, short: (q1 + q0) / 2 };
}

/** A pitched roof, wing by wing, and its gables */
function pitched(c: Ctx, p: Planned, style: Style, fronts: Front[]) {
  const { S, near } = c;
  const { b, seed } = p;
  const clay = style.era === 'post' ? share(seed, 110) < 0.9 : style.era === 'villa' ? share(seed, 110) < 0.45 : style.era === 'marina' && share(seed, 110) < 0.7;
  const layer: Layer = clay ? 'tiles' : SHINGLED;
  const roof = clay ? some(CLAY, seed, 111) : roofPaint(b, seed, true);
  for (const wing of b.roofs) {
    if (wing.kind === 0) {
      flatRoof(c, p, wing.ridge);
      continue;
    }
    const w = trimmed(wing, b.ring);
    const k = (w.ridge - w.eave) / Math.max(0.5, w.short);
    // (between party walls it stops at them; in the open it reaches past its walls)
    const free = !b.party?.some((v) => v > 2);
    const [oa, oc] = [0.4, free ? 0.45 : 0.06];
    const [L, D] = [w.long + oa, w.short + oc];
    const low = w.eave - oc * k;
    const at = (a: number, q: number, y: number): V3 => [w.cx + w.ux * a - w.uz * q, y, w.cz + w.uz * a + w.ux * q];
    const gabled = w.kind === 2;
    const end = gabled ? L : Math.max(0, w.long - w.short);
    const slope = (a: V3, q: V3, r: V3, s: V3, tx: number, tz: number) => {
      const pts = [a, q, r, s].filter((v, i, l) => !i || Math.hypot(v[0] - l[i - 1][0], v[1] - l[i - 1][1], v[2] - l[i - 1][2]) > 1e-3);
      S.walls.shape(pts, tx, tz, layer, roof, seed);
      // (and its underside: from the pavement you look up into the eaves)
      S.walls.shape([...pts].reverse(), tx, tz, 'smooth', dim(style.trim, 0.72), seed);
    };
    slope(at(-L, D, low), at(L, D, low), at(end, 0, w.ridge), at(-end, 0, w.ridge), w.ux, w.uz);
    slope(at(L, -D, low), at(-L, -D, low), at(-end, 0, w.ridge), at(end, 0, w.ridge), -w.ux, -w.uz);
    if (!gabled) {
      slope(at(L, D, low), at(L, -D, low), at(end, 0, w.ridge), at(end, 0, w.ridge), -w.uz, w.ux);
      slope(at(-L, -D, low), at(-L, D, low), at(-end, 0, w.ridge), at(-end, 0, w.ridge), w.uz, -w.ux);
    } else
      for (const s of [1, -1]) {
        const facing = fronts.some((f) => f.wall.nx * w.ux * s + f.wall.nz * w.uz * s > 0.7);
        const scaly = facing && (style.era === 'queen' || style.era === 'stick');
        const tri: V3[] = [at(s * w.long, s * w.short, w.eave), at(s * w.long, -s * w.short, w.eave), at(s * w.long, 0, w.ridge)];
        S.walls.shape(tri, -w.uz * s, w.ux * s, scaly ? 'scales' : style.wall, scaly ? blend(style.body, style.accent, 0.25) : style.body, seed);
        // (and its inside, where the walls under it stop short)
        S.walls.shape([...tri].reverse(), -w.uz * s, w.ux * s, 'smooth', dim(style.trim, 0.72), seed);
        const g: Wall = (() => {
          const [a, z] = [at(s * w.long, s * -w.short, 0), at(s * w.long, s * w.short, 0)];
          return wallOf(a[0], a[2], z[0], z[2]);
        })();
        const rise = w.ridge - w.eave;
        if (rise > 1.5 && g.nx * w.ux * s + g.nz * w.uz * s > 0) {
          if (facing && rise > 2.4) part(S, g, style.era === 'queen' ? 'sash' : 'round', w.short, w.eave + 0.3, style.trim, lit(seed, 95 + s), Math.min(1.1, w.short * 0.5), Math.min(1.6, rise * 0.55), 0.05, seed);
          else part(S, g, 'vent', w.short, w.eave + rise * 0.45, style.trim, 0, 0.55, 0.55, 0.05, seed);
        }
        if (near && facing) {
          // the bargeboards
          const l = LAYER.smooth;
          for (const q of [1, -1]) {
            const [a0, a1] = [at(s * L, q * D, low - 0.28), at(s * L, 0, w.ridge - 0.28)];
            const [b0, b1] = [at(s * L, q * D, low), at(s * L, 0, w.ridge)];
            S.walls.quad(a0, a1, b1, b0, 0, 0, 1, 0.1, style.trim, l.index);
            S.walls.quad(a1, a0, b0, b1, 0, 0, 1, 0.1, style.trim, l.index);
          }
        }
      }
    // the walls' tops, and the underside of the eaves
    if (near) lid(S, b.ring, b.holes, w.eave - 0.02, false, 'smooth', dim(style.trim, 0.75));
    // (and a flat roof under it all, for any corner of the outline it doesn't reach)
    lid(S, b.ring, b.holes, w.eave - 0.01, true, 'roof', roof, seed);
    if (near && share(seed, 112) < 0.4) {
      const a = (share(seed, 113) - 0.5) * w.long * 1.2;
      const [x, , z] = at(a, w.short * 0.3, 0);
      const e: Wall = { ax: x - w.ux * 0.35 - -w.uz * -0.3, az: z - w.uz * 0.35 - w.ux * -0.3, tx: w.ux, tz: w.uz, nx: w.uz, nz: -w.ux, len: 0.7 };
      slab(S, e, 0, 0.7, 0, 0.6, w.eave, w.ridge + 0.8, 'brick', some(BRICKS, seed, 114), 'u');
      plain(S, wallOf(e.ax + e.tx * 0.7, e.az + e.tz * 0.7, e.ax, e.az), 0, 0.7, w.eave, w.ridge + 0.8, 'brick', some(BRICKS, seed, 114));
    }
  }
}

/* The row on Steiner Street across from Alamo Square, that Matthew Kavanaugh
   built in the 1890s and everybody has a picture of: each in its own three
   colours, from the foot of the row up. (By where each one's middle is.) */
const LADIES: [number, Partial<Style>][] = (
  [
    [313, '#e9e4d3', '#cfc6ad', '#fbf8ef', '#6b7f8c'],
    [322.5, '#8fa3b8', '#75899f', '#f6f3e8', '#c9a24a'],
    [329, '#b9c7a6', '#9fae8a', '#faf6ea', '#7a3b34'],
    [336, '#ecd99a', '#d6bf79', '#fdfaf0', '#5a7a5e'],
    [343, '#c4806a', '#a96652', '#f7ecd9', '#3f5560'],
    [350.5, '#7fa39b', '#668a83', '#f8f4e6', '#b98a3c'],
    [357, '#a9a0bd', '#8c83a3', '#f7f3ea', '#5b4a78'],
  ] as const
).map(([z, body, base, trim, accent]) => [z, { body: blend(paint(body), WHITE, 0.3), base: blend(paint(base), WHITE, 0.2), trim: paint(trim), accent: paint(accent), wall: 'boards', baseWall: 'boards' }]);
const ladyOf = (b: Building): Partial<Style> | null => {
  const [x, z] = b.centre;
  if (x + 32768 < -1197 || x + 32768 > -1170 || z < 306 || z > 362 || !b.roofs.length) return null;
  return LADIES.reduce((a, c) => (Math.abs(c[0] - z) < Math.abs(a[0] - z) ? c : a))[1];
};

/** A row house, a house on its own, flats over a shop: up to half a dozen floors */
function house(c: Ctx, p: Planned) {
  const { b, seed } = p;
  const fronts = frontsOf(b, p.front);
  const eave = b.eave;
  const high = eave - b.base;
  const storeys = Math.round(high / 3.2);
  let era = eraOf(p);
  if ((b.quarter === 't' || b.quarter === 'n' || !b.quarter) && (storeys >= 4 || (p.area > 330 && storeys > 2)) && share(seed, 5) < 0.75) era = 'flats';
  if (b.quarter === 'm' && storeys >= 4) era = 'flats';
  const lady = ladyOf(b);
  if (lady) era = 'queen';
  const style = styleOf(p, era, storeys);
  if (lady) Object.assign(style, lady);
  if (b.roofs.some((r) => r.kind)) style.parapet = Math.min(style.parapet, 0.02);
  // (a shop's windows where there's a shop on that street; and on a building that's all shop, whoever has it)
  const theirs = shopsBy(shopsIn(b), fronts.map((f) => f.wall));
  fronts.forEach((f, i) => facade(c, p, f, style, eave, i === 0, theirs[i].length || (p.kind === 'shop' && i === 0) ? theirs[i] : null));
  // (a timber house's sides are plain boards, painted when they can be seen)
  const wall: Layer = style.wall === 'brick' ? 'brick' : style.wall === 'boards' ? 'boards' : 'stucco';
  const side = blend(style.body, paint('#cfc9bc'), 0.35);
  sides(c, p, fronts, eave, wall, side, style.wall === 'brick' ? 'flats' : 'rear', style.fh);
  if (b.roofs.length) pitched(c, p, style, fronts);
  else flatRoof(c, p, eave);
}

/* --- Bigger ones ------------------------------------------------------------------------------------ */

type Build = { mass: Mass; ground: Layer; upper: Layer; gh: number; fh: number; wall: Layer; body: Paint; base: Paint; trim: Paint; cornice: 'grand' | 'band' | 'none'; parapet: number };

/** What a big building is: by its height, its quarter and its own number.
    A tier is the same as what it stands on. */
export function buildOf(p: Planned): Build {
  const { b } = p;
  const root = b.under ?? b;
  const seed = b.under ? hashOf(root.centre[0], root.centre[1]) : p.seed;
  const q = root.quarter ?? '';
  const high = Math.max(b.top, root.top) - root.base;
  const r = share(seed, 120);
  const stone = some(STONE, seed, 121);
  const beaux = (): Build => {
    const brick = r > 0.72;
    const body = brick ? some(BRICKS, seed, 122) : stone;
    return { mass: 'beaux', ground: 'arcade', upper: 'beaux', gh: high > 24 ? 7.5 : 5, fh: 3.75, wall: brick ? 'brick' : 'stone', body, base: brick ? some(STONE, seed, 123) : dim(stone, 0.94), trim: brick ? some(STONE, seed, 123) : stone, cornice: 'grand', parapet: 1.1 };
  };
  const grid = (): Build => ({ mass: 'grid', ground: 'lobby', upper: 'grid', gh: 6, fh: 3.8, wall: 'concrete', body: some(CONCRETE, seed, 124), base: some(CONCRETE, seed, 124), trim: some(CONCRETE, seed, 125), cornice: 'none', parapet: 0.8 });
  const fins = (): Build => ({ mass: 'fins', ground: 'lobby', upper: 'fins', gh: 7, fh: 3.8, wall: 'smooth', body: share(seed, 126) < 0.45 ? some(DARK, seed, 127) : some(CONCRETE, seed, 127), base: some(DARK, seed, 128), trim: some(CONCRETE, seed, 129), cornice: 'none', parapet: 1 });
  const glass = (): Build => ({ mass: 'glass', ground: 'lobby', upper: share(seed, 130) < 0.5 ? 'glass' : 'sky', gh: 7, fh: 4, wall: 'smooth', body: some(GLASS, seed, 131), base: some(GLASS, seed, 131), trim: paint('#9aa3a8'), cornice: 'none', parapet: 1.2 });
  const ribbon = (): Build => ({ mass: 'ribbon', ground: 'lobby', upper: 'ribbon', gh: 5, fh: 3.8, wall: 'smooth', body: some(CONCRETE, seed, 132), base: dim(some(CONCRETE, seed, 132), 0.9), trim: some(CONCRETE, seed, 133), cornice: 'band', parapet: 0.8 });
  const condo = (): Build => ({ mass: 'condo', ground: 'lobby', upper: 'condo', gh: 5, fh: 3.1, wall: 'smooth', body: some(NEW, seed, 134), base: some(NEW, seed, 135), trim: BLACK, cornice: 'none', parapet: 0.9 });
  const loft = (): Build => {
    const brick = r < 0.6;
    return { mass: 'loft', ground: 'loft', upper: 'loft', gh: 4.8, fh: 4.2, wall: brick ? 'brick' : 'concrete', body: brick ? some(BRICKS, seed, 136) : some(CONCRETE, seed, 136), base: brick ? some(BRICKS, seed, 136) : dim(some(CONCRETE, seed, 136), 0.92), trim: some(STONE, seed, 137), cornice: 'band', parapet: 0.9 };
  };
  if (p.kind === 'parking') return { mass: 'slots', ground: 'slots', upper: 'slots', gh: 3.4, fh: 3, wall: 'concrete', body: some(CONCRETE, seed, 138), base: some(CONCRETE, seed, 138), trim: some(CONCRETE, seed, 139), cornice: 'none', parapet: 1 };
  if (p.kind === 'works' || (p.kind === 'minor' && p.area > 200)) {
    if (q === 'f' || share(seed, 140) < 0.45) return loft();
    return { mass: 'shed', ground: 'steel', upper: 'steel', gh: 5, fh: 5, wall: share(seed, 141) < 0.5 ? 'steel' : 'stucco', body: some(PLAIN, seed, 142), base: some(PLAIN, seed, 142), trim: some(ACCENT, seed, 143), cornice: 'none', parapet: 0.5 };
  }
  if (p.kind === 'school') return { mass: 'school', ground: 'pairs', upper: 'pairs', gh: 4, fh: 3.9, wall: 'stucco', body: some(MARINA, seed, 144), base: dim(some(MARINA, seed, 144), 0.86), trim: some(TRIM, seed, 145), cornice: 'band', parapet: 0.9 };
  if (p.kind === 'civic') return { ...beaux(), mass: 'civic', upper: 'pairs', cornice: 'grand' };
  if (q === 'p') return { ...loft(), mass: 'civic', upper: 'pairs', ground: 'pairs', gh: 3.6, fh: 3.4, wall: 'stucco', body: paint('#f1ebdd'), base: paint('#e9e2d1'), trim: WHITE };
  if (high > 150) return r < 0.42 ? fins() : r < 0.86 ? glass() : grid();
  if (high > 78) return q === 'f' || q === 'n' || q === 't' ? (r < 0.3 ? grid() : r < 0.6 ? fins() : r < 0.86 ? glass() : ribbon()) : r < 0.55 ? glass() : condo();
  if (q === 'b') return r < 0.45 ? condo() : r < 0.75 ? glass() : ribbon();
  if (q === 'f' || q === 't' || q === 'n' || q === 'c') return share(seed, 146) < 0.7 ? beaux() : r < 0.4 ? grid() : r < 0.7 ? ribbon() : fins();
  if (q === 'w') return p.kind === 'office' || p.kind === 'shop' ? (r < 0.62 ? loft() : r < 0.8 ? ribbon() : glass()) : r < 0.55 ? condo() : loft();
  if (p.kind === 'flats') return r < 0.35 ? condo() : { ...beaux(), upper: 'flats', gh: 3.8, fh: 3.1, wall: r < ('twf'.includes(p.b.quarter ?? '-') ? 0.7 : 0.93) ? 'stucco' : 'brick' };
  return r < 0.35 ? beaux() : r < 0.7 ? ribbon() : r < 0.85 ? grid() : loft();
}

function massing(c: Ctx, p: Planned) {
  const { S, near } = c;
  const { b } = p;
  const m = buildOf(p);
  const root = b.under ?? b;
  const seed = b.under ? hashOf(root.centre[0], root.centre[1]) : p.seed;
  const raised = b.bottom > b.base + 0.5;
  const fronts = raised ? [] : frontsOf(b, p.front);
  const eave = b.eave;
  const base = raised ? b.bottom : Math.max(b.base, ...fronts.slice(0, 1).map((f) => footing(f.wall)));
  const high = eave - base;
  if (high < 0.3) return;
  // whole floors: the ground's (none on an upper tier), and those over it
  const gh = raised ? 0 : high < m.gh * 1.5 ? high : m.gh;
  const upper = high - gh > 1.5 ? Math.max(1, Math.round((high - gh) / m.fh)) : 0;
  const y1 = upper ? base + (raised ? 0 : (high * gh) / (gh + upper * m.fh)) : eave;
  const street = new Set<number>();
  for (const f of fronts) for (let k = 0; k < f.count; k++) street.add((f.from + k) % b.ring.length);
  // each street wall's shops
  const streetWalls = [...street];
  const theirs = !raised && y1 - base > 3 ? shopsBy(shopsIn(b), streetWalls.map((i) => edgeOf(b.ring, i))) : [];
  const shopsAt = (i: number) => theirs[streetWalls.indexOf(i)] ?? [];
  const allShop = !raised && y1 - base > 3 && p.kind === 'shop';
  const top = eave + (b.under && raised ? Math.min(0.6, m.parapet) : m.parapet);
  [b.ring, ...b.holes].forEach((ring, ri) => {
    for (let i = 0; i < ring.length; i++) {
      const e = edgeOf(ring, i);
      if (e.len < 0.05) continue;
      const facing = ri === 0 && street.has(i);
      const hid = ri === 0 && b.party?.[i] ? b.base + b.party[i] : -Infinity;
      if (!raised) plain(S, e, 0, e.len, b.foot, base, m.wall, dim(m.base, 0.85), 0, 1, seed);
      // (its parapet's inside, over the roof)
      if (top > eave + 0.05) plain(S, wallOf(e.bx, e.bz, e.ax, e.az), 0, e.len, eave - 0.1, top, m.wall, dim(m.body, 0.85));
      // (what's up against next door still has a wall: there may be a slot between the two)
      if (hid > base) plain(S, e, 0, e.len, base, Math.min(top, hid > top - 0.5 ? top : hid - 0.3), m.wall, dim(m.body, 0.92), 0, 1, seed);
      if (hid > top - 0.5) continue;
      const blank = !facing && !raised && (hid > base + 1 || share(seed, 150 + i) < 0.35) && b.party !== undefined && upper < 14;
      const lo = Math.max(base, hid - 0.3);
      if (blank && m.mass !== 'glass' && m.mass !== 'sky') {
        // (a wall built against a neighbour, or for one that never came)
        const wall: Layer = m.wall === 'stone' ? 'brick' : m.wall;
        const colour = m.wall === 'stone' ? blend(m.body, some(BRICKS, seed, 151), 0.4) : m.body;
        if (e.len > 6 && upper > 1 && hid < base + 1) {
          plain(S, e, 0, e.len, lo, y1, wall, colour, 0, 0.88, seed);
          units(S, e, 0, e.len, y1, eave, 'flats', colour, upper, 0, 1, seed + i * 5);
          plain(S, e, 0, e.len, eave, top, wall, colour);
        } else plain(S, e, 0, e.len, lo, top, wall, colour, 0, 0.88, seed);
        continue;
      }
      if (!raised && y1 > lo) {
        const here = facing && e.len > 2.4 ? shopsAt(i) : [];
        if (here.length || (allShop && facing && e.len > 3 && upper < 9)) {
          plain(S, e, 0, e.len, base, y1, m.wall === 'stone' ? 'smooth' : m.wall, m.base, 0, 0.88, seed);
          shops(c, e, base, y1, { trim: m.trim, accent: some(ACCENT, seed, 152), base: m.base, baseWall: 'smooth' }, seed + i * 17, root.quarter === 'c', here);
        } else if (e.len < 2.2 || lo > base + 1) plain(S, e, 0, e.len, lo, y1, m.wall, m.base, 0, 0.88, seed);
        else if (m.mass === 'shed') {
          plain(S, e, 0, e.len, base, y1, m.wall, m.base, 0, 0.88, seed);
          if (facing && e.len > 6)
            for (let j = 0, n = Math.min(5, Math.floor(e.len / 7)); j < n; j++) part(S, e, 'dock', ((j + 0.5) * e.len) / n, base, some(NEW, seed, 153), 0, Math.min(3.6, y1 - base - 0.4) * 1, Math.min(3.6, y1 - base - 0.4), 0.05, seed);
        } else units(S, e, 0, e.len, base, y1, m.ground, m.base, m.ground === m.upper ? Math.max(1, Math.round((y1 - base) / m.fh)) : 1, 0, 1, seed + 3);
      }
      if (upper) {
        const from = Math.max(y1, lo);
        const left = Math.max(1, Math.round(((eave - from) / (eave - y1)) * upper));
        if (e.len < (LAYER[m.upper].wide > 2 ? 1.6 : 0.8) || eave - from < 1.5) plain(S, e, 0, e.len, from, eave, m.wall, m.body, 0, 1, seed);
        else units(S, e, 0, e.len, from, eave, m.upper, m.body, left, 0, 1, seed);
      }
      plain(S, e, 0, e.len, eave, top, m.wall, m.mass === 'glass' ? m.trim : m.body, 0, 1, seed);
    }
  });
  if (m.cornice === 'grand' && !raised) {
    for (const f of fronts) {
      for (const e of wallsAlong(f.line)) if (e.len > 1) units(S, e, 0, e.len, top - 1.9, top - 0.95, 'brackets', m.trim, 1, 0.05, 0, seed, 1.5);
      moulding(S, f.line, top - 0.95, top, 0.55, 1.15, 'smooth', m.trim);
      if (upper) moulding(S, f.line, y1 - 0.3, y1 + 0.15, 0.2, 0.34, 'smooth', m.trim);
      if (upper > 6) moulding(S, f.line, eave - m.fh * 2 - 0.2, eave - m.fh * 2 + 0.15, 0.12, 0.22, 'smooth', m.trim);
    }
  } else if (m.cornice === 'grand') moulding(S, b.ring, top - 0.6, top, 0.25, 0.5, 'smooth', m.trim, true);
  else if (m.cornice === 'band') for (const f of fronts) moulding(S, f.line, top - 0.35, top, 0.1, 0.14, 'smooth', m.trim);
  if (b.roofs.some((r) => r.kind)) {
    const st = styleOf(p, root.quarter === 'p' ? 'post' : 'villa', 2);
    pitched(c, p, { ...st, body: m.body, wall: m.wall }, fronts);
  } else flatRoof(c, p, eave, p.area > 260);
  if (raised) lid(S, b.ring, b.holes, b.bottom, false, 'smooth', dim(m.body, 0.6));
  // the plant room a tower has, if the laser didn't give it one
  if (high > 60 && !raised && !b.under && near) {
    const e = edgeOf(b.ring, Math.max(0, p.front));
    void e;
  }
}

/** A shed or a lean-to in a yard */
function shed(c: Ctx, p: Planned) {
  const { S } = c;
  const { b, seed } = p;
  const wall: Layer = share(seed, 160) < 0.6 ? 'boards' : 'stucco';
  const colour = blend(some(PLAIN, seed, 161), some(VICTORIAN, seed, 162), 0.3);
  const raised = b.bottom > b.base + 0.5;
  for (let i = 0; i < b.ring.length; i++) {
    const e = edgeOf(b.ring, i);
    if (e.len < 0.05) continue;
    plain(S, e, 0, e.len, raised ? b.bottom : b.foot, b.eave, wall, colour, 0, 0.85, seed);
    if (i === p.front && e.len > 2.6 && b.eave - b.base > 2.3 && !raised) part(S, e, 'garageBoards', e.len / 2, Math.max(b.base, footing(e)), some(TRIM, seed, 163), 0, Math.min(2.6, e.len - 0.3), 2.1, 0.03, seed);
  }
  if (raised) lid(S, b.ring, b.holes, b.bottom, false, 'smooth', dim(colour, 0.6));
  if (b.roofs.some((r) => r.kind)) pitched(c, p, styleOf(p, 'plain', 1), []);
  else flatRoof(c, p, b.eave);
}

/** A dock that floats (outskirts.ts afloat): low planks with a rubbing strip, held by tall piles it rides up and down */
function float({ S, near }: Ctx, b: Building, deck: Paint, seed: number) {
  lid(S, b.ring, [], b.top, true, 'planks', dim(deck, 1.08), seed);
  b.ring.forEach((_, i) => {
    const e = edgeOf(b.ring, i);
    if (e.len < 0.05) return;
    plain(S, e, 0, e.len, b.top - 0.65, b.top, 'planks', paint('#77695a'));
    if (!near || e.len < 1) return;
    slab(S, e, 0, e.len, -0.01, 0.1, b.top - 0.2, b.top + 0.05, 'planks', paint('#5d5145'));
    if (e.len < 9) return;
    for (let s = 4 + 3 * share(seed, i); s < e.len - 2; s += 15) {
      slab(S, e, s - 0.17, s + 0.17, 0.12, 0.46, b.top - 3.4, b.top + 2.7, 'planks', paint('#4c4137'));
      slab(S, e, s - 0.2, s + 0.2, 0.09, 0.49, b.top + 2.7, b.top + 2.95, 'smooth', paint('#e9e6dc'));
    }
  });
}

/** A pier: a deck on piles over the water, a timber edge to it */
function pier(c: Ctx, b: Building, seed: number) {
  const { S, near } = c;
  const deck = blend(paint('#a59f93'), paint('#8d8172'), share(seed, 170));
  if (b.base === 0 && b.bottom > 0.4 && b.top < 2) return float(c, b, deck, seed);
  lid(S, b.ring, b.holes, b.top, true, areaOf(b.ring) > 4000 ? 'concrete' : 'planks', deck, seed);
  for (const ring of [b.ring, ...b.holes])
    for (let i = 0; i < ring.length; i++) {
      const e = edgeOf(ring, i);
      if (e.len < 0.05) continue;
      plain(S, e, 0, e.len, b.top - 0.75, b.top, 'concrete', dim(deck, 0.8));
      const y = Math.max(b.base, b.top - 9);
      if (near && e.len > 1.5) {
        slab(S, e, 0, e.len, -0.02, 0.22, b.top - 0.25, b.top + 0.18, 'planks', paint('#6b5b4a'));
        // the piles along it
        const n = Math.min(60, Math.max(1, Math.round(e.len / 3.4)));
        for (let k = 0; k < n; k++) slab(S, e, ((k + 0.5) * e.len) / n - 0.19, ((k + 0.5) * e.len) / n + 0.19, -0.45, -0.1, y, b.top - 0.7, 'planks', paint('#4f4438'), 'tu');
      } else if (e.len > 1.5) {
        // far off, the shade under it
        plain(S, e, 0, e.len, y, b.top - 0.75, 'planks', paint('#3a342d'), -0.6);
      }
    }
}

/* --- A chunk ------------------------------------------------------------------------------------------ */

/** Buildings up to this many floors are houses or flats, cut like them; anything more is a block */
const HOUSE_FLOORS = 7;

export type Own = { building(c: Ctx, p: Planned): boolean; /** a pier, a rock: not a building */ };
export type BayCtx = Ctx;

export function newSheets(origin: V2, mono: boolean): Sheets {
  return { walls: new Sheet(origin, mono), kit: new Sheet(origin, mono), iron: new Sheet(origin, mono), roof: new Sheet(origin, mono), marks: new Sheet(origin, mono), signs: [] };
}

/** One building, into the sheets */
export function raise(c: Ctx, p: Planned, own?: Own) {
  const { b } = p;
  if (b.ring.length < 3) return;
  if (b.kind === 'pier') return pier(c, b, p.seed);
  if (b.kind === 'rocks') {
    lid(c.S, b.ring, [], b.top, true, 'concrete', paint('#7d776c'), p.seed);
    for (let i = 0; i < b.ring.length; i++) {
      const e = edgeOf(b.ring, i);
      plain(c.S, e, 0, e.len, b.base, b.top, 'stone', paint('#6f6a60'));
    }
    return;
  }
  if (own?.building(c, p)) return;
  const high = b.eave - b.base;
  if (p.kind === 'minor' && p.area < 200 && high < 5.5) return shed(c, p);
  const floors = high / 3.2;
  const tier = !!b.under;
  const row = !tier && (p.kind === 'home' || p.kind === 'flats' || (p.kind === 'shop' && p.area < 900) || (p.kind === 'minor' && p.area < 200) || (p.kind === 'office' && p.area < 420 && floors < 4.5 && b.quarter !== 'w' && b.quarter !== 'f' && b.quarter !== 'b'));
  if (row && floors < HOUSE_FLOORS && p.area < 2600 && b.bottom < b.base + 0.5) house(c, p);
  else massing(c, p);
}
