/* city — how the buildings beyond the campus are drawn.

   The campus's buildings were each looked at: their heights from LiDAR,
   their roofs wing by wing, their walls from photographs. A city's 600,000
   can't be, so each is worked out instead from what the map does say (its
   outline, its height, what kind of thing it is, the colour of its roof
   from the air, where its street runs) and from where it stands, which
   picks its colours and its details so no two on a street match:

   - a house gets walls in its own stucco, siding or brick, a front that
     faces its street with a garage door, a front door and a picture window,
     windows down its sides sized for a house, a patio door behind, a
     chimney, and a shingled roof in the colour it is from the air;
   - everything else is fitted floor by floor and bay by bay, so no window
     is cut off at a corner or a roofline: shops with a glass front and a
     band for their sign, offices in ribbon windows or curtain wall, flats,
     schools, sheds of ribbed metal with loading doors, car parks, towers.

   This file is the plan and the geometry, with no canvas in it: quads in
   a dozen materials (cityLook.ts paints them), each vertex in its
   building's colour. */

import * as THREE from 'three';
import { groundAt, type Building, type Strip } from './world';

type V2 = [number, number];
type RGB = [number, number, number];

/* --- The materials, and the kit of parts ------------------------------------------- */

/** Plain walls tile by the metre; the modules are one bay by one floor; the
    kit is windows and doors, each used whole */
export const CITY_MATERIALS = ['plaster', 'brick', 'siding', 'metal', 'punched', 'ribbon', 'curtain', 'storefront', 'slots', 'kit', 'shingle', 'flat'] as const;
export type CityMaterial = (typeof CITY_MATERIALS)[number];
export type Module = 'punched' | 'ribbon' | 'curtain' | 'storefront' | 'slots';
type Plain = 'plaster' | 'brick' | 'siding' | 'metal';

/** How many metres one repeat of a plain wall's texture covers */
export const TILE: Record<Plain | 'shingle' | 'flat', number> = { plaster: 4, brick: 2.4, siding: 2.4, metal: 3, shingle: 4, flat: 24 };
/** How wide a module's bay would like to be (m) */
export const BAY: Record<Module, number> = { punched: 3.2, ribbon: 3.6, curtain: 3, storefront: 4.2, slots: 6 };

export const KIT_SIZE = 1024;
/** The kit's parts: where each is in the atlas (px) and how big it is built (m) */
export const KIT = {
  garage2: { x: 4, y: 4, w: 628, h: 276, wide: 4.9, high: 2.15 },
  garage1: { x: 640, y: 4, w: 346, h: 276, wide: 2.7, high: 2.15 },
  dock: { x: 4, y: 288, w: 384, h: 436, wide: 3, high: 3.4 },
  door: { x: 396, y: 288, w: 128, h: 270, wide: 1, high: 2.1 },
  door2: { x: 532, y: 288, w: 128, h: 270, wide: 1, high: 2.1 },
  patio: { x: 668, y: 288, w: 230, h: 262, wide: 1.8, high: 2.05 },
  picture: { x: 4, y: 732, w: 230, h: 166, wide: 1.8, high: 1.3 },
  slider: { x: 242, y: 732, w: 192, h: 140, wide: 1.5, high: 1.1 },
  sash: { x: 442, y: 732, w: 116, h: 192, wide: 0.9, high: 1.5 },
  small: { x: 566, y: 732, w: 102, h: 102, wide: 0.8, high: 0.8 },
  square: { x: 676, y: 732, w: 154, h: 154, wide: 1.2, high: 1.2 },
  attic: { x: 838, y: 732, w: 90, h: 90, wide: 0.7, high: 0.7 },
} as const;
export type KitPart = keyof typeof KIT;

/* --- Colours ----------------------------------------------------------------------- */

export const lin = (hex: string): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const pal = (list: string[]) => list.map(lin);

const STUCCO = pal(['#efe4cf', '#e3d2b4', '#d9c5a4', '#f0ebe0', '#d6cfbd', '#c9b999', '#e4d9c5', '#cdd3c6', '#b9c4c2', '#dfc3a3', '#d3ad8c', '#f5efe3', '#c6b9a3', '#a9b4aa', '#e8c9a8', '#b7c5cf']);
const SIDING = pal(['#e9e6de', '#cfd6d9', '#b9c3c9', '#d9d2b8', '#a8b39f', '#c7b79d', '#8f9da6', '#e3d7c2']);
const BRICK = pal(['#9a4f3c', '#8a4433', '#a65c44', '#7d3f33', '#b06a4c', '#94583f', '#a8795a', '#c2a073']);
const SHINGLE = pal(['#4a4744', '#5b5048', '#3d3f43', '#6a5a4c', '#55514d', '#7a6250']);
const SHOP = pal(['#e4dccb', '#d6cbb4', '#c9b79b', '#ece7dc', '#b9b2a4', '#cfa98a', '#a8a49b']);
const ACCENT = pal(['#8c2f2a', '#2f5d8a', '#2f6b4f', '#c08a2d', '#5a5148', '#3a3d42', '#7a3b5e', '#b4532a']);
const OFFICE = pal(['#d9d6cf', '#c5c8c9', '#b3a999', '#e6e2d8', '#9fa6aa', '#c9b9a2']);
const GLASS = pal(['#7fb4d9', '#6fb8b0', '#9fb6cc', '#5f8fc4', '#8fc0c9', '#c9a882']);
const WORKS = pal(['#c9ccce', '#b8b0a2', '#9fb0bd', '#d6d2c6', '#8f9790']);
const SCHOOL = pal(['#e6dcc4', '#d8cbb0', '#e9e4d8', '#d9c9a8']);
const CIVIC = pal(['#cfc6b4', '#b9b0a0', '#a98f78', '#d8d2c4']);
const CONCRETE = lin('#b5b0a6');
const WHITE: RGB = [1, 1, 1];
const DOORS = pal(['#7a2e28', '#2f4a5e', '#3f5a3c', '#4a3628', '#d9d4c8', '#26282b', '#8a6a3c']);
const GARAGES = pal(['#f1ede4', '#e2d9c6', '#c9bfae', '#8a7660', '#d8dcdc']);
const ROOF_FLAT = pal(['#b9b6ae', '#a8a59e', '#c9c6bd', '#8f8d88', '#d6d3ca']);

export const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** A whole number from a place, and from it shares of one */
export function hashOf(x: number, z: number): number {
  let h = (Math.round(x * 10) * 374761393 + Math.round(z * 10) * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
export const share = (seed: number, k: number) => {
  let h = (seed + Math.imul(k + 1, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const pick = <T>(list: T[], seed: number, k: number): T => list[Math.floor(share(seed, k) * list.length) % list.length];

const tmp = new THREE.Color();
const hsl = { h: 0, s: 0, l: 0 };
/** A roof's colour from the air, made a roof's: neither washed out nor
    black, a little more itself */
export function roofColour(tint: number | undefined, seed: number, pitched: boolean): RGB {
  if (tint === undefined) return pick(pitched ? SHINGLE : ROOF_FLAT, seed, 11);
  tmp.setHex(tint).getHSL(hsl, THREE.SRGBColorSpace);
  const l = pitched ? Math.min(0.52, Math.max(0.24, hsl.l * 0.95)) : Math.min(0.76, Math.max(0.38, hsl.l));
  // warm roofs (tile, cedar, brown shingle) keep their colour and a little
  // more; the rest are greys, whatever cast the picture gave them
  const warm = hsl.h < 0.13 || hsl.h > 0.94;
  const s = warm ? Math.min(0.5, hsl.s * 1.5 + 0.05) : Math.min(0.1, hsl.s * 0.4);
  const h = warm ? hsl.h : 0.09;
  tmp.setHSL(h, s, l, THREE.SRGBColorSpace);
  if (!pitched) return [tmp.r, tmp.g, tmp.b];
  // (and a little of a street's own variety: no two roofs' shingles the same batch)
  const own = pick(SHINGLE, seed, 11);
  return [tmp.r * 0.72 + own[0] * 0.28, tmp.g * 0.72 + own[1] * 0.28, tmp.b * 0.72 + own[2] * 0.28];
}

/* --- What a building is -------------------------------------------------------------- */

export type Kind = 'home' | 'flats' | 'shop' | 'office' | 'works' | 'school' | 'civic' | 'parking' | 'minor' | 'tower';
const KINDS: Kind[] = ['home', 'flats', 'shop', 'office', 'works', 'school', 'civic', 'parking', 'minor', 'tower'];

export function areaOf(ring: V2[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    a += ax * bz - bx * az;
  }
  return Math.abs(a) / 2;
}

/** What the map says it is; or, where it doesn't (older chunks), a guess
    from its shape */
export function kindOf(b: Building): Kind {
  const high = b.top - b.base;
  const area = areaOf(b.ring);
  const pitched = b.roofs.some((r) => r.kind !== 0);
  const said = b.kind && KINDS.includes(b.kind as Kind) ? (b.kind as Kind) : null;
  if (pitched) return area < 30 ? 'minor' : said && said !== 'minor' && said !== 'home' ? said : 'home';
  if (high > 42) return 'tower';
  if (said) return said === 'home' && area > 700 ? 'flats' : said;
  if (area < 30) return 'minor';
  if (b.style === 'stone') return high > 7 ? 'civic' : 'school';
  if (b.style === 'house') return area > 260 ? 'flats' : 'home';
  if (high > 13) return 'office';
  if (area > 3500) return high > 9 ? 'works' : 'shop';
  return high > 8.5 ? 'office' : 'shop';
}

/* --- The plan: which way each building faces, and its drive ---------------------------- */

export type Planned = {
  b: Building;
  kind: Kind;
  seed: number;
  area: number;
  /** the wall that faces the street (an index into its ring), or −1 */
  front: number;
  /** which way the street is, from its middle */
  toRoad: V2 | null;
  /** its garage: which wall, where along it (m), how wide; and the drive from it */
  garage: { edge: number; at: number; wide: number } | null;
  drive: V2[] | null;
};

/** The nearest road's edge to a point: how far, and which way */
function roadFrom(x: number, z: number, roads: Strip[]): { d: number; dir: V2 } | null {
  let best: { d: number; dir: V2 } | null = null;
  for (const s of roads) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
    const px = s.ax + dx * t - x;
    const pz = s.az + dz * t - z;
    const d = Math.hypot(px, pz);
    if (d - s.half < (best?.d ?? 80) && d > 0.01) best = { d: d - s.half, dir: [px / d, pz / d] };
  }
  return best;
}

export const edgeOf = (ring: V2[], i: number) => {
  const [ax, az] = ring[i];
  const [bx, bz] = ring[(i + 1) % ring.length];
  const len = Math.hypot(bx - ax, bz - az) || 1e-6;
  // (rings run counter-clockwise in x/z: this faces out)
  return { ax, az, bx, bz, len, tx: (bx - ax) / len, tz: (bz - az) / len, nx: (bz - az) / len, nz: -(bx - ax) / len };
};

export function planChunk(buildings: Building[], strips: Strip[], stucco: boolean): Planned[] {
  const roads = strips.filter((s) => s.road && !s.bridge);
  return buildings.map((b) => {
    const kind = kindOf(b);
    const seed = hashOf(b.centre[0], b.centre[1]);
    const road = roadFrom(b.centre[0], b.centre[1], roads);
    let front = -1;
    let best = 0;
    for (let i = 0; i < b.ring.length; i++) {
      const e = edgeOf(b.ring, i);
      const facing = road ? e.nx * road.dir[0] + e.nz * road.dir[1] : 0.5;
      const score = facing > 0.3 || !road ? e.len * facing : 0;
      if (score > best) {
        best = score;
        front = i;
      }
    }
    const p: Planned = { b, kind, seed, area: areaOf(b.ring), front, toRoad: road?.dir ?? null, garage: null, drive: null };
    // a house out west: its garage at one end of its front, and the drive to the street
    if (kind === 'home' && stucco && front >= 0 && b.style !== 'house' && share(seed, 1) < 0.86) {
      const e = edgeOf(b.ring, front);
      if (e.len >= 7.2) {
        const wide = e.len >= 11.5 && share(seed, 2) < 0.8 ? KIT.garage2.wide : KIT.garage1.wide;
        const at = share(seed, 3) < 0.5 ? 0.55 + wide / 2 : e.len - 0.55 - wide / 2;
        p.garage = { edge: front, at, wide };
        // (from the wall to the kerb: the road's edge is that far from its middle, less the house's depth)
        const cx0 = e.ax + e.tx * at;
        const cz0 = e.az + e.tz * at;
        const kerb = roadFrom(cx0 + e.nx * 0.5, cz0 + e.nz * 0.5, roads);
        const reach = kerb ? Math.min(24, kerb.d + 1.2) : 0;
        if (kerb && reach > 1.5 && kerb.dir[0] * e.nx + kerb.dir[1] * e.nz > 0.5) {
          const cx = e.ax + e.tx * at;
          const cz = e.az + e.tz * at;
          const h = wide / 2 + 0.15;
          p.drive = [
            [cx - e.tx * h, cz - e.tz * h],
            [cx + e.tx * h, cz + e.tz * h],
            [cx + e.tx * h + e.nx * reach, cz + e.tz * h + e.nz * reach],
            [cx - e.tx * h + e.nx * reach, cz - e.tz * h + e.nz * reach],
          ];
        }
      }
    }
    return p;
  });
}

/* --- Geometry ------------------------------------------------------------------------ */

export type Parts = { pos: number[]; nor: number[]; uv: number[]; col: number[]; glow: number[] };
const parts = (): Parts => ({ pos: [], nor: [], uv: [], col: [], glow: [] });

/** A wall's worth of quad: from a to b along the ground, y0 to y1, facing
    (nx, nz), pushed `out` off the wall; darker at its foot when `foot` */
export function quad(p: Parts, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, nx: number, nz: number, u0: number, u1: number, v0: number, v1: number, c: RGB, glow = 0, out = 0, foot = 1) {
  const ox = nx * out;
  const oz = nz * out;
  p.pos.push(ax + ox, y0, az + oz, bx + ox, y1, bz + oz, bx + ox, y0, bz + oz, ax + ox, y0, az + oz, ax + ox, y1, az + oz, bx + ox, y1, bz + oz);
  for (let k = 0; k < 6; k++) p.nor.push(nx, 0, nz);
  p.uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
  const lo = shade(c, foot);
  p.col.push(...lo, ...c, ...lo, ...lo, ...c, ...c);
  for (let k = 0; k < 6; k++) p.glow.push(glow);
}

/** A flat polygon (a roof slope, a gable), facing as it's wound; its uvs
    along (tx, tz) and up the slope */
export function face(p: Parts, pts: [number, number, number][], tx: number, tz: number, tile: number, c: RGB) {
  const [a, b, d] = pts;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const n = Math.hypot(nx, ny, nz) || 1;
  nx /= n; ny /= n; nz /= n;
  const slope = Math.hypot(nx, nz) || 1;
  const sx = -nx / slope, sz = -nz / slope;
  const cos = Math.max(0.2, Math.abs(ny));
  const flat = Math.hypot(nx, nz) < 1e-3;
  for (let i = 1; i + 1 < pts.length; i++)
    for (const q of [pts[0], pts[i], pts[i + 1]]) {
      p.pos.push(q[0], q[1], q[2]);
      p.nor.push(nx, ny, nz);
      if (flat) p.uv.push(q[0] / tile, q[2] / tile);
      else if (Math.abs(ny) < 1e-3) p.uv.push((q[0] * tx + q[2] * tz) / tile, q[1] / tile);
      else p.uv.push((q[0] * tx + q[2] * tz) / tile, (q[0] * sx + q[2] * sz) / cos / tile);
      p.col.push(c[0], c[1], c[2]);
      p.glow.push(0);
    }
}

/** A box on a roof or beside a wall: four sides and a top */
export function box(sides: Parts, top: Parts, cx: number, cz: number, ux: number, uz: number, hl: number, hw: number, y0: number, y1: number, c: RGB, tile: number, topC = c) {
  const corner = (a: number, w: number): V2 => [cx + ux * a * hl - uz * w * hw, cz + uz * a * hl + ux * w * hw];
  const ring = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  let area = 0;
  for (let i = 0; i < 4; i++) area += ring[i][0] * ring[(i + 1) % 4][1] - ring[(i + 1) % 4][0] * ring[i][1];
  if (area < 0) ring.reverse();
  for (let i = 0; i < 4; i++) {
    const e = edgeOf(ring, i);
    quad(sides, e.ax, e.az, e.bx, e.bz, y0, y1, e.nx, e.nz, 0, e.len / tile, y0 / tile, y1 / tile, c);
  }
  face(top, ring.map(([x, z]) => [x, y1, z] as [number, number, number]).reverse(), 1, 0, TILE.flat, topC);
}

export function cap(p: Parts, b: Building, y: number, up: boolean, c: RGB) {
  const contour = b.ring.map(([x, z]) => new THREE.Vector2(x, z));
  const holes = b.holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
  const all = [...contour, ...holes.flat()];
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, holes)) {
    const q = tri.map((k) => all[k]);
    const cross = (q[1].x - q[0].x) * (q[2].y - q[0].y) - (q[1].y - q[0].y) * (q[2].x - q[0].x);
    for (const k of cross < 0 === up ? [0, 1, 2] : [0, 2, 1]) {
      p.pos.push(q[k].x, y, q[k].y);
      p.nor.push(0, up ? 1 : -1, 0);
      p.uv.push(q[k].x / TILE.flat, q[k].y / TILE.flat);
      p.col.push(c[0], c[1], c[2]);
      p.glow.push(0);
    }
  }
}

export function inRing(x: number, z: number, ring: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** How far a pitched roof reaches past its walls */
const OVERHANG = 0.5;

export type Acc = Record<CityMaterial, Parts>;

/** One part of the kit on a wall: centred `at` metres along it, its foot at y */
export function fit(acc: Acc, e: ReturnType<typeof edgeOf>, part: KitPart, at: number, y: number, c: RGB, glow: number, scale = 1) {
  const k = KIT[part];
  const hw = (k.wide * scale) / 2;
  const ax = e.ax + e.tx * (at - hw);
  const az = e.az + e.tz * (at - hw);
  const bx = e.ax + e.tx * (at + hw);
  const bz = e.az + e.tz * (at + hw);
  const pad = 0.75;
  quad(acc.kit, ax, az, bx, bz, y, y + k.high * scale, e.nx, e.nz, (k.x + pad) / KIT_SIZE, (k.x + k.w - pad) / KIT_SIZE, 1 - (k.y + k.h - pad) / KIT_SIZE, 1 - (k.y + pad) / KIT_SIZE, c, glow, 0.035);
}

/** Lit after dark, or not: a house's windows mostly together */
const litness = (seed: number, k: number, home: number) => (share(seed, 40 + k) < 0.25 + 0.6 * home ? 0.55 + 0.45 * share(seed, 70 + k) : 0);

function home(acc: Acc, p: Planned, stucco: boolean) {
  const { b, seed } = p;
  const brick = b.style === 'house';
  const r = share(seed, 4);
  const wall: Plain = brick ? (r < 0.62 ? 'brick' : r < 0.95 ? 'siding' : 'plaster') : r < 0.74 ? 'plaster' : r < 0.95 ? 'siding' : 'brick';
  const colour = pick(wall === 'brick' ? BRICK : wall === 'siding' ? SIDING : STUCCO, seed, 5);
  // (the map's eaves can be lower than a door: the walls are a storey at
  // least, and the roof is lifted with them)
  const lift = Math.max(0, 2.75 - (b.eave - b.base));
  const eave = b.eave + lift;
  const high = eave - b.base;
  const storeys = high >= 4.7 ? 2 : 1;
  const someoneHome = share(seed, 6);
  const tile = TILE[wall];
  let run = (seed % 7) * tile;
  const rings = [b.ring, ...b.holes];
  // the wall most nearly behind the front one gets the patio door
  let back = -1;
  if (p.front >= 0) {
    const f = edgeOf(b.ring, p.front);
    let most = 0.4;
    for (let i = 0; i < b.ring.length; i++) {
      const e = edgeOf(b.ring, i);
      const away = -(e.nx * f.nx + e.nz * f.nz) * Math.min(e.len, 12);
      if (away > most) {
        most = away;
        back = i;
      }
    }
  }
  rings.forEach((ring, ri) => {
    for (let i = 0; i < ring.length; i++) {
      const e = edgeOf(ring, i);
      if (e.len < 0.05) continue;
      quad(acc[wall], e.ax, e.az, e.bx, e.bz, b.foot, eave, e.nx, e.nz, run / tile, (run + e.len) / tile, (b.foot - b.base) / tile, (eave - b.base) / tile, colour, 0, 0, 0.82);
      run += e.len;
      if (ri > 0 || e.len < 2.3) continue;
      // the floor at this wall: the ground here, where it's above the lowest
      const ground = Math.max(b.base, groundAt((e.ax + e.bx) / 2 + e.nx * 0.6, (e.az + e.bz) / 2 + e.nz * 0.6));
      const floor = ground + 0.12;
      const room = eave - floor;
      if (room < 2.3) continue;
      const k = seed + i * 977;
      const upper = storeys === 2 && eave - (b.base + 3.0) > 2.2;
      const window: KitPart = brick ? 'sash' : (['slider', 'square', 'picture', 'slider'] as KitPart[])[Math.floor(share(k, 8) * 4)];
      const sill = floor + (brick ? 0.75 : 0.95);
      let from = 0.55;
      let to = e.len - 0.55;
      if (i === p.front) {
        const g = p.garage;
        if (g && room >= KIT.garage2.high + 0.2) {
          fit(acc, e, g.wide > 3 ? 'garage2' : 'garage1', g.at, floor - 0.1, pick(GARAGES, seed, 9), 0);
          if (g.at < e.len / 2) from = g.at + g.wide / 2 + 0.5;
          else to = g.at - g.wide / 2 - 0.5;
        }
        // the front door, next the garage (or a third of the way along)
        if (to - from >= 1.5) {
          const at = g ? (g.at < e.len / 2 ? from + 0.6 : to - 0.6) : from + (to - from) * (0.3 + 0.4 * share(seed, 10));
          fit(acc, e, share(seed, 12) < 0.5 ? 'door' : 'door2', at, floor, pick(DOORS, seed, 13), 0);
          if (brick) box(acc.plaster, acc.plaster, e.ax + e.tx * at + e.nx * 0.5, e.az + e.tz * at + e.nz * 0.5, e.tx, e.tz, 0.8, 0.5, b.foot, floor, CONCRETE, TILE.plaster);
          // what's left, to the wider side of it
          if (g ? g.at < e.len / 2 : at - from < to - at) from = at + 0.95;
          else to = at - 0.95;
        }
        const big: KitPart = brick ? 'sash' : 'picture';
        const each = KIT[big].wide + (brick ? 1.0 : 1.3);
        const n = Math.floor((to - from + 0.6) / each);
        for (let j = 0; j < n; j++) fit(acc, e, big, from + ((j + 0.5) * (to - from)) / n, sill - (brick ? 0 : 0.15), WHITE, litness(k, j, someoneHome));
      } else {
        if (i === back && to - from >= 2.4 && !brick) {
          fit(acc, e, 'patio', from + 1.1, floor, WHITE, litness(k, 30, someoneHome));
          from += 2.5;
        }
        const each = KIT[window].wide + 1.9;
        const n = Math.min(4, Math.floor((to - from + 1.2) / each));
        for (let j = 0; j < n; j++) fit(acc, e, window, from + ((j + 0.5) * (to - from)) / n, sill, WHITE, litness(k, j, someoneHome));
      }
      if (upper) {
        const each = KIT[brick ? 'sash' : 'square'].wide + 1.7;
        const n = Math.min(5, Math.floor((e.len - 0.6) / each));
        for (let j = 0; j < n; j++) fit(acc, e, brick ? 'sash' : 'square', ((j + 0.5) * e.len) / n, b.base + 3.0 + 0.9, WHITE, litness(k, 10 + j, someoneHome));
      }
    }
  });

  // the roof, wing by wing, in the colour it is from the air
  const roof = roofColour(b.tint, seed, true);
  let ridge: { x: number; z: number; y: number; ux: number; uz: number; long: number } | null = null;
  for (const w of b.roofs) {
    if (w.kind === 0) {
      cap(acc.flat, b, w.ridge + lift, true, roofColour(b.tint, seed, false));
      continue;
    }
    const top = w.ridge + lift;
    const sill = w.eave + lift;
    const k = (top - sill) / w.short;
    const L = w.long + OVERHANG;
    const S = w.short + OVERHANG;
    const low = sill - OVERHANG * k;
    const at = (a: number, c: number, y: number): [number, number, number] => [w.cx + w.ux * a - w.uz * c, y, w.cz + w.uz * a + w.ux * c];
    // (out east the houses are gabled, whatever the map's rectangle says)
    const gabled = w.kind === 2 || (brick && share(seed, 14) < 0.8);
    const end = gabled ? L : Math.max(0, w.long - w.short);
    face(acc.shingle, [at(-L, S, low), at(L, S, low), at(end, 0, top), at(-end, 0, top)], w.ux, w.uz, TILE.shingle, roof);
    face(acc.shingle, [at(L, -S, low), at(-L, -S, low), at(-end, 0, top), at(end, 0, top)], -w.ux, -w.uz, TILE.shingle, roof);
    if (!gabled) {
      face(acc.shingle, [at(L, S, low), at(L, -S, low), at(end, 0, top)], -w.uz, w.ux, TILE.shingle, roof);
      face(acc.shingle, [at(-L, -S, low), at(-L, S, low), at(-end, 0, top)], w.uz, -w.ux, TILE.shingle, roof);
    } else
      for (const s of [1, -1]) {
        // the gable: wall up to the ridge, and a small window under it
        face(acc[wall], [at(s * w.long, s * w.short, sill), at(s * w.long, -s * w.short, sill), at(s * w.long, 0, top)], -w.uz * s, w.ux * s, tile, colour);
        if (top - sill > 1.7) {
          const g = { ax: at(s * w.long, -s * 0.35, 0)[0], az: at(s * w.long, -s * 0.35, 0)[2], tx: -w.uz * s, tz: w.ux * s, nx: w.ux * s, nz: w.uz * s, bx: 0, bz: 0, len: 0.7 };
          fit(acc, g, 'attic', 0.35, sill + 0.25, WHITE, litness(seed, 50 + s, someoneHome * 0.4));
        }
      }
    if (!ridge || w.long > ridge.long) ridge = { x: w.cx, z: w.cz, y: top, ux: w.ux, uz: w.uz, long: Math.max(0, w.long - (gabled ? 0 : w.short)) };
    // under the eaves, so the roof doesn't hang in the air from below
    cap(acc[wall], b, sill - 0.02, false, shade(colour, 0.7));
  }
  if (!b.roofs.length) cap(acc.flat, b, eave, true, roofColour(b.tint, seed, false));
  // a chimney through the ridge
  if (ridge && share(seed, 15) < (brick ? 0.7 : stucco ? 0.3 : 0.5)) {
    const a = (share(seed, 16) - 0.5) * 2 * ridge.long * 0.8;
    box(acc.brick, acc.brick, ridge.x + ridge.ux * a, ridge.z + ridge.uz * a, ridge.ux, ridge.uz, 0.42, 0.3, ridge.y - 1.2, ridge.y + 0.75, pick(BRICK, seed, 17), TILE.brick);
  }
}

/** How a kind of building is built: what its ground floor and the floors
    above are (a module, or a plain wall), and how tall those would like to be */
type Build = { ground: Module | Plain; upper: Module | Plain; gh: number; fh: number; wall: Plain; colours: RGB[] };

function buildOf(p: Planned): Build {
  const r = share(p.seed, 20);
  switch (p.kind) {
    case 'shop':
      return { ground: 'storefront', upper: 'punched', gh: 4.3, fh: 3.6, wall: r < 0.8 ? 'plaster' : 'brick', colours: r < 0.8 ? SHOP : BRICK };
    case 'office': {
      const m: Module = r < 0.45 ? 'ribbon' : r < 0.75 ? 'punched' : 'curtain';
      return { ground: m, upper: m, gh: 4, fh: 3.7, wall: 'plaster', colours: m === 'curtain' ? GLASS : OFFICE };
    }
    case 'tower': {
      return { ground: 'curtain', upper: 'curtain', gh: 5, fh: 3.9, wall: 'plaster', colours: GLASS };
    }
    case 'flats':
      return { ground: 'punched', upper: 'punched', gh: 3.2, fh: 3, wall: r < 0.6 ? 'plaster' : r < 0.85 ? 'brick' : 'siding', colours: r < 0.6 ? STUCCO : r < 0.85 ? BRICK : SIDING };
    case 'school':
      return { ground: 'ribbon', upper: 'ribbon', gh: 3.7, fh: 3.6, wall: 'plaster', colours: SCHOOL };
    case 'civic':
      return { ground: 'punched', upper: 'punched', gh: 4.6, fh: 4.2, wall: r < 0.5 ? 'brick' : 'plaster', colours: r < 0.5 ? BRICK : CIVIC };
    case 'parking':
      return { ground: 'slots', upper: 'slots', gh: 3.2, fh: 3, wall: 'plaster', colours: [CONCRETE] };
    case 'works':
      return { ground: 'metal', upper: 'metal', gh: 5, fh: 5, wall: 'metal', colours: WORKS };
    default:
      return { ground: 'plaster', upper: 'plaster', gh: 3, fh: 3, wall: r < 0.5 ? 'plaster' : 'siding', colours: r < 0.5 ? STUCCO : SIDING };
  }
}

export const isModule = (m: Module | Plain): m is Module => m === 'punched' || m === 'ribbon' || m === 'curtain' || m === 'storefront' || m === 'slots';

/** The floors a wall of this height is cut into: the ground floor's top,
    and how many above it */
export function floorsOf(high: number, gh: number, fh: number): { ground: number; upper: number } {
  if (high <= gh * 1.45) return { ground: high, upper: 0 };
  const upper = Math.max(1, Math.round((high - gh) / fh));
  return { ground: (high * gh) / (gh + upper * fh), upper };
}

function block(acc: Acc, p: Planned) {
  const { b, seed, kind } = p;
  const build = buildOf(p);
  const colour = pick(build.colours, seed, 21);
  const raised = b.bottom > b.base + 0.5;
  const base = raised ? b.bottom : b.base;
  const high = b.eave - base;
  // a band along the top: a shop's fascia in its own colour, a coping elsewhere
  const band = kind === 'minor' || high < 3 ? 0 : kind === 'shop' ? Math.min(0.9, high * 0.16) : 0.3;
  const accent = kind === 'shop' && share(seed, 22) < 0.7 ? pick(ACCENT, seed, 23) : shade(colour, kind === 'tower' || build.upper === 'curtain' ? 0.55 : 0.8);
  const { ground, upper } = floorsOf(high - band, build.gh, build.fh);
  const big = kind === 'shop' && p.area > 1500;
  const wallTile = TILE[build.wall];
  // each building starts its bays a whole number along, so what's lit differs
  const start = seed % 29;
  let run = (seed % 5) * wallTile;
  const plain = (e: ReturnType<typeof edgeOf>, y0: number, y1: number, c: RGB, foot = 1) => quad(acc[build.wall], e.ax, e.az, e.bx, e.bz, y0, y1, e.nx, e.nz, run / wallTile, (run + e.len) / wallTile, (y0 - base) / wallTile, (y1 - base) / wallTile, c, 0, 0, foot);
  const rings = [b.ring, ...b.holes];
  rings.forEach((ring, ri) => {
    for (let i = 0; i < ring.length; i++) {
      const e = edgeOf(ring, i);
      if (e.len < 0.05) continue;
      // below the floor line, down into the ground
      if (!raised) plain(e, b.foot, base, shade(colour, 0.8));
      const facesRoad = p.toRoad ? e.nx * p.toRoad[0] + e.nz * p.toRoad[1] > 0.45 : ri === 0 && i === p.front;
      let g = build.ground;
      // a big shed of a shop is glass only toward its street; a works has no windows to speak of
      if (g === 'storefront' && (ri > 0 || (big && !facesRoad) || e.len < 4.6)) g = build.wall;
      const layer = (m: Module | Plain, y0: number, y1: number, floors: number, foot: number) => {
        if (!isModule(m) || e.len < 2.7) return plain(e, y0, y1, colour, foot);
        const bays = Math.max(1, Math.round(e.len / BAY[m]));
        quad(acc[m], e.ax, e.az, e.bx, e.bz, y0, y1, e.nx, e.nz, start, start + bays, start, start + floors, colour, 1, 0, foot);
      };
      layer(g, base, base + ground, 1, raised ? 1 : 0.84);
      if (upper) layer(build.upper, base + ground, b.eave - band, upper, 1);
      if (band) plain(e, b.eave - band, b.eave, accent);
      // a works' loading doors, along the wall that faces its street
      if (kind === 'works' && ri === 0 && facesRoad && high > 4.2 && e.len > 9) {
        const n = Math.min(5, Math.floor(e.len / 9));
        for (let j = 0; j < n; j++) fit(acc, e, 'dock', ((j + 0.5) * e.len) / n, base, shade(colour, 0.9), 0);
      }
      if (kind === 'minor' && ri === 0 && i === p.front && e.len > 3.2 && high > 2.4) fit(acc, e, 'garage1', e.len / 2, base, pick(GARAGES, seed, 9), 0);
      run += e.len;
    }
  });
  const roof = roofColour(b.tint, seed, false);
  cap(acc.flat, b, b.eave - (band ? 0.12 : 0), true, roof);
  if (raised) cap(acc[build.wall], b, b.bottom, false, shade(colour, 0.7));
  // plant on the roof of anything big enough to need it
  if (kind !== 'minor' && kind !== 'parking' && p.area > 220) {
    const [x0, z0, x1, z1] = b.box;
    const want = Math.min(5, Math.floor(p.area / 420) + 1);
    for (let k = 0, placed = 0; k < want * 4 && placed < want; k++) {
      const x = x0 + (x1 - x0) * (0.15 + 0.7 * share(seed, 100 + k * 2));
      const z = z0 + (z1 - z0) * (0.15 + 0.7 * share(seed, 101 + k * 2));
      const ok = [-1.6, 1.6].every((dx) => [-1.6, 1.6].every((dz) => inRing(x + dx, z + dz, b.ring) && !b.holes.some((h) => inRing(x + dx, z + dz, h))));
      if (!ok) continue;
      const e = edgeOf(b.ring, Math.max(0, p.front));
      box(acc.metal, acc.flat, x, z, e.tx, e.tz, 0.9 + share(seed, 130 + k), 0.7, b.eave - 0.2, b.eave + 0.9 + 0.6 * share(seed, 140 + k), lin('#a9adae'), TILE.metal, lin('#8d9192'));
      placed++;
    }
  }
}

function toGeometry(p: Parts, origin: V2, mono: boolean): THREE.BufferGeometry | null {
  if (!p.pos.length) return null;
  for (let i = 0; i < p.pos.length; i += 3) {
    p.pos[i] -= origin[0];
    p.pos[i + 2] -= origin[1];
  }
  // (the 1-bit look: no colours, only how light each is)
  if (mono)
    for (let i = 0; i < p.col.length; i += 3) {
      const l = Math.min(1, 0.35 + 0.9 * (0.2126 * p.col[i] + 0.7152 * p.col[i + 1] + 0.0722 * p.col[i + 2]));
      p.col[i] = p.col[i + 1] = p.col[i + 2] = l;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(p.glow, 1));
  return g;
}

/** A chunk's buildings as one mesh a material, measured from `origin`.
    `stucco`: a western town (garages, low hipped roofs); else an eastern one. */
export function cityGeometry(
  plan: Planned[],
  origin: V2,
  stucco: boolean,
  mono = false,
  /** the buildings that are built their own way (cityLandmarks.ts): `building`
      says whether it built this one; `extra` adds what isn't a building at all */
  own?: { building(acc: Acc, p: Planned): boolean; extra(acc: Acc): void },
  /** the ground from the air, where there is one: the aerial tile's corner
      and side. Then the flat roofs of everything no taller than `under` come back
      as `roof`, to wear that picture where they lie in it (a tall building
      leans in an aerial photograph: its roof isn't where its outline is) */
  photo?: { x0: number; z0: number; size: number; under: number },
): Partial<Record<CityMaterial | 'roof', THREE.BufferGeometry>> {
  const acc = Object.fromEntries(CITY_MATERIALS.map((m) => [m, parts()])) as Acc;
  const roof = parts();
  /** everything a building added to a roof material goes to the photographed roof instead */
  const take = (from: Parts, start: number) => {
    for (let i = start; i < from.pos.length; i += 3) {
      roof.pos.push(from.pos[i], from.pos[i + 1], from.pos[i + 2]);
      roof.nor.push(from.nor[i], from.nor[i + 1], from.nor[i + 2]);
      roof.uv.push((from.pos[i] - photo!.x0) / photo!.size, (from.pos[i + 2] - photo!.z0) / photo!.size);
      roof.col.push(1, 1, 1);
      roof.glow.push(0);
    }
    from.pos.length = from.nor.length = from.col.length = start;
    from.uv.length = (start / 3) * 2;
    from.glow.length = start / 3;
  };
  for (const p of plan) {
    if (p.b.ring.length < 3) continue;
    if (own?.building(acc, p)) continue;
    const flat = acc.flat.pos.length;
    if (p.kind === 'home') home(acc, p, stucco);
    else block(acc, p);
    if (photo && !mono && p.b.top - p.b.base <= photo.under) {
      // (flat roofs only: a pitched roof's slopes are a smear in the photograph, and it has
      // its colour from the air already, under shingles drawn sharp)
      take(acc.flat, flat);
    }
  }
  own?.extra(acc);
  const out: Partial<Record<CityMaterial | 'roof', THREE.BufferGeometry>> = {};
  for (const m of CITY_MATERIALS) {
    const g = toGeometry(acc[m], origin, mono);
    if (g) out[m] = g;
  }
  const g = toGeometry(roof, origin, false);
  if (g) out.roof = g;
  return out;
}
