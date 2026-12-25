/* world — the Carnegie Mellon campus as data and geometry, decoded from
   src/data/campus.json (built from OpenStreetMap and AWS terrain tiles by
   tools/campus/build-campus.mjs), and the rules of the place: where the
   floor is (ground, paths, bridge decks), what you bump into, what a spot
   is called, and where to stand to see a landmark.

   Units are metres in a frame centred on the Cut: x east, z south, y up
   (metres above the lowest ground in the area). Geometry is merged by
   material, so the whole campus draws in a handful of calls. */

import * as THREE from 'three';
import raw from '../../data/campus.json';
import { sfx } from './sfx';
import { addBlock, blockTop } from './blocks';
import { BOOTHS, WHEEL, WHEEL_DECK, boothCorners, wheelPoint } from './carnival';
import { smoothTerrain } from './terrain';
import { clearRoadways, dressRoads, settleBridges } from './pathsTidy';
import { baseFor, layoutPitches, pitchLocal, pitchPosts, pitchWorld, trackLoop, type Pitch } from './pitches';
import { SKY, WATCHERS, WATCHER_RADIUS } from './skyStatue';
import { PARK, PARK_NAME, SLAB, inPark, layPark, parkDug, parkU, parkV, parkWalk, parkX, parkZ } from './skatepark';

export type BuildingStyle = 'cmu' | 'stone' | 'house' | 'plain' | 'limestone' | 'aluminium' | 'zinc' | 'glass' | 'concrete' | 'stucco';
export const STYLES: BuildingStyle[] = ['cmu', 'stone', 'house', 'plain', 'limestone', 'aluminium', 'zinc', 'glass', 'concrete', 'stucco'];

/** Buildings that don't look like the rest of their kind, by name (from
    photographs: materials.ts paints each) */
const SKINS: Record<string, BuildingStyle> = {
  'Cohon University Center': 'limestone',
  'Purnell Center for the Arts': 'limestone',
  'Posner Hall': 'limestone',
  'Hunt Library': 'aluminium',
  'Gates Center for Computer Science': 'zinc',
  'Hillman Center for Future Generation Technologies': 'zinc',
  'Scott Hall': 'glass',
  'TCS Hall': 'glass',
  'Tepper School of Business': 'glass',
  'Collaborative Innovation Center': 'glass',
  'Highmark Center': 'glass',
  'ANSYS Hall': 'glass',
  'Richard King Mellon Hall of Sciences': 'glass',
  'Wean Hall': 'concrete',
};
type AreaKind = 'grass' | 'wood' | 'field' | 'parking' | 'water' | 'plaza';

type RawWorld = {
  terrain: { cols: number; rows: number; x0: number; z0: number; cell: number; dm: string };
  /** e: where the walls stop and a pitched roof starts; r: its roofs, one
      per wing: [kind (0 flat, 1 hipped, 2 gabled), four corners in
      decimetres, the wing's eave and ridge above y in decimetres] */
  buildings: {
    h: number;
    y: number;
    s: BuildingStyle;
    p: number[];
    q?: number[][];
    m?: number;
    n?: string;
    /** what kind of thing it is, where the map says (city.ts) */
    k?: string;
    t?: number;
    e?: number;
    r?: number[][];
    /** a loggia (tools/campus/loggias.py): the way its pillars face, ×1000,
        then the pillars, in decimetres */
    l?: number[];
    /** its roof's own colour, 0xRRGGBB (the worlds beyond the campus) */
    c?: number;
    /** where a city was measured (tools/world/measure.mjs): a the quarter it's
        in, g 1 where there's a shop at the pavement, j how high up each wall the
        building next door stands against it (dm), o how far back in the list
        the building this is an upper tier of is */
    a?: string;
    g?: number;
    j?: number[];
    z?: [number, number, number, string][];
    o?: number;
    /** its walls on a street, and how far off the kerb is: wall, dm, wall, dm… the longest first */
    f?: number[];
  }[];
  /** b: a bridge, with its deck's height at either end in y; slab: it ends at the skate park's */
  paths: { k: 'road' | 'walk'; w: number; p: number[]; b?: 1; y?: [number, number]; n?: string; slab?: boolean }[];
  areas: { k: AreaKind; p: number[]; n?: string }[];
  trees: number[];
  woodTrees: number[];
  landmarks: { n: string; x: number; z: number }[];
  fence: number[] | null;
};

const data: RawWorld = {
  ...(raw as unknown as RawWorld),
  // (the footpath the skate park's laid over leads to it instead)
  paths: (raw as unknown as RawWorld).paths.map((p) => {
    const to = parkWalk(p.p);
    return to === p.p ? p : { ...p, p: to, slab: true };
  }),
};

/** decimetre pairs → metre [x, z] points */
function points(flat: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i] / 10, flat[i + 1] / 10]);
  return out;
}

function inRing(x: number, z: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from a point to a segment, and how far along it the nearest point is */
function toSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  // one shared answer, read straight away by every caller: this runs for
  // every person and car every frame, and a new object each time added up
  SEGMENT.d = Math.hypot(ax + dx * t - x, az + dz * t - z);
  SEGMENT.t = t;
  return SEGMENT;
}
const SEGMENT = { d: 0, t: 0 };

/** Nothing found in a cell (shared, never written to) */
const NONE: readonly never[] = Object.freeze([]);

/** A cell's key as a number (strings made for every lookup were most of
    the cost of the ground-height checks run for everyone each frame) */
const cellKey = (gx: number, gz: number) => (gx + 0x400000) * 0x800000 + (gz + 0x400000);

/** A spatial hash: things listed under every cell their box touches */
function grid<T>(cell: number) {
  const cells = new Map<number, T[]>();
  // a NaN, an infinity or a huge coordinate would never step from one cell
  // to the next (1e308 + 1 is 1e308), so those find nothing rather than hang
  const sane = (...v: number[]) => v.every((n) => Math.abs(n) < 1e7);
  return {
    add(item: T, x0: number, z0: number, x1: number, z1: number) {
      if (!sane(x0, z0, x1, z1)) return;
      for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
        for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
          const k = cellKey(gx, gz);
          const list = cells.get(k);
          if (list) list.push(item);
          else cells.set(k, [item]);
        }
      }
    },
    /** Take an item back out of every cell its box touches (as it was added) */
    remove(item: T, x0: number, z0: number, x1: number, z1: number) {
      if (!sane(x0, z0, x1, z1)) return;
      for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
        for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
          const k = cellKey(gx, gz);
          const list = cells.get(k);
          if (!list) continue;
          const at = list.indexOf(item);
          if (at >= 0) list.splice(at, 1);
          if (!list.length) cells.delete(k);
        }
      }
    },
    at(x: number, z: number): readonly T[] {
      if (!(Math.abs(x) < 1e7 && Math.abs(z) < 1e7)) return NONE;
      return cells.get(cellKey(Math.floor(x / cell), Math.floor(z / cell))) ?? NONE;
    },
    /** Everything filed in any cell within `reach` of a point (an item can
        turn up twice; fine for `some`) */
    around(x: number, z: number, reach: number): T[] {
      const out: T[] = [];
      if (!sane(x, z, reach)) return out;
      for (let gx = Math.floor((x - reach) / cell); gx <= Math.floor((x + reach) / cell); gx++) {
        for (let gz = Math.floor((z - reach) / cell); gz <= Math.floor((z + reach) / cell); gz++) {
          const list = cells.get(cellKey(gx, gz));
          if (list) for (const item of list) out.push(item);
        }
      }
      return out;
    },
  };
}

/* --- Terrain ---------------------------------------------------------------- */

/** The ground is drawn and stood on as triangles this many times finer than
    the terrain tiles' 8 m grid, on a smooth surface through them (terrain.ts) */
const REFINE = 2;
const { heights, T } = (() => {
  const tiles8 = data.terrain;
  const bin = atob(tiles8.dm);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const tiles = Float32Array.from(new Int16Array(bytes.buffer), (v) => v / 10);
  const g = smoothTerrain(tiles, tiles8.cols, tiles8.rows, REFINE);
  return { heights: g.heights, T: { cols: g.cols, rows: g.rows, x0: tiles8.x0, z0: tiles8.z0, cell: tiles8.cell / REFINE } };
})();

/* --- Streets cut level ---------------------------------------------------------- */

/** Level the ground across each street: the terrain knows nothing of
    streets, so on a hillside one lay tilted, with its pavements a step above
    it on one side and below it on the other. Now the ground across a
    street and its pavements is at the height of the street's middle, easing
    back to the hill over the next 9 m. (Bridges are left alone: there the
    ground is whatever is under them.) */
(function grade() {
  const before = Float32Array.from(heights);
  const at = (x: number, z: number) => {
    const gx = Math.min(T.cols - 1.001, Math.max(0, (x - T.x0) / T.cell));
    const gz = Math.min(T.rows - 1.001, Math.max(0, (z - T.z0) / T.cell));
    const c = Math.floor(gx);
    const r = Math.floor(gz);
    const fx = gx - c;
    const fz = gz - r;
    const i = r * T.cols + c;
    return before[i] * (1 - fx) * (1 - fz) + before[i + 1] * fx * (1 - fz) + before[i + T.cols] * (1 - fx) * fz + before[i + T.cols + 1] * fx * fz;
  };
  /** how far past the street's edge is level, and where the easing ends */
  const FLAT = 3.6;
  const EASE = 9;
  /** the most the ground is moved (m) */
  const MOST = 1.2;
  // for each grid point: the nearest street's middle (by how far past its edge), and the height there
  const off = new Float32Array(heights.length).fill(Infinity);
  const target = new Float32Array(heights.length);
  for (const p of data.paths) {
    if (p.k !== 'road' || p.b) continue;
    const pts = points(p.p);
    const half = p.w / 2;
    const reach = half + FLAT + EASE;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1];
      const [bx, bz] = pts[k];
      const len = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(len / 2));
      for (let s = 0; s <= steps; s++) {
        const x = ax + ((bx - ax) * s) / steps;
        const z = az + ((bz - az) * s) / steps;
        const h = at(x, z);
        const c0 = Math.max(0, Math.ceil((x - reach - T.x0) / T.cell));
        const c1 = Math.min(T.cols - 1, Math.floor((x + reach - T.x0) / T.cell));
        const r0 = Math.max(0, Math.ceil((z - reach - T.z0) / T.cell));
        const r1 = Math.min(T.rows - 1, Math.floor((z + reach - T.z0) / T.cell));
        for (let r = r0; r <= r1; r++)
          for (let c = c0; c <= c1; c++) {
            const d = Math.hypot(T.x0 + c * T.cell - x, T.z0 + r * T.cell - z) - half;
            const i = r * T.cols + c;
            if (d < off[i]) {
              off[i] = d;
              target[i] = h;
            }
          }
      }
    }
  }
  for (let i = 0; i < heights.length; i++) {
    if (off[i] >= FLAT + EASE) continue;
    const t = off[i] <= FLAT ? 1 : 1 - (off[i] - FLAT) / EASE;
    // (only a hillside's tilt is taken out: where the street's middle is far
    // above or below, that's a bank or a cutting, and it stays one)
    const by = Math.max(-MOST, Math.min(MOST, target[i] - heights[i]));
    heights[i] += by * t * t * (3 - 2 * t);
  }
})();

/* --- The playing fields, and the level ground they're laid on ------------------ */

export const { pitches: PITCHES, track: TRACK } = layoutPitches(data.areas.filter((a) => a.k === 'field').map((a) => ({ ring: points(a.p), name: a.n })));

/** The ground a pitch (or the track) needs flat: its rectangle, plus a metre */
type Zone = Pick<Pitch, 'x' | 'z' | 'ux' | 'uz'> & { hu: number; hv: number };
/** (the skate park's slab: skatepark.ts) */
const PARK_ZONE: Zone = { ...PARK, hu: PARK.hu + 1, hv: PARK.hv + 1 };
const ZONES: Zone[] = [
  ...PITCHES.filter((p) => p.kind !== 'baseball').map((p) => ({ ...p, hu: p.len / 2 + p.run[0] + 1, hv: p.wid / 2 + p.run[1] + 1 })),
  ...(TRACK ? [{ ...TRACK, hu: TRACK.straight / 2 + TRACK.radius + TRACK.lanes * TRACK.lane + 2, hv: TRACK.radius + TRACK.lanes * TRACK.lane + 2 }] : []),
  PARK_ZONE,
];

/** How far a point is outside a zone (0 inside it) */
function outside(zn: Zone, x: number, z: number) {
  const [u, v] = pitchLocal(zn, x, z);
  return Math.hypot(Math.max(0, Math.abs(u) - zn.hu), Math.max(0, Math.abs(v) - zn.hv));
}

/** Level the ground under each pitch: the terrain tiles are 8 m apart and
    a metre or two out, enough to tilt a tennis court like a ramp. Pitches
    side by side share one level (the middle of what's under them), and the
    ground eases back to the hills over the next 8 m. Within a few metres of
    a building it's left alone, so no door ends up in a bank; and the skate
    park, on a lawn that falls six metres from one corner to the other, leaves
    the roads and walks past it alone too, with a bank between them and it. */
(function level() {
  const at = (x: number, z: number) => {
    const gx = Math.min(T.cols - 1.001, Math.max(0, (x - T.x0) / T.cell));
    const gz = Math.min(T.rows - 1.001, Math.max(0, (z - T.z0) / T.cell));
    const c = Math.floor(gx);
    const r = Math.floor(gz);
    const fx = gx - c;
    const fz = gz - r;
    const i = r * T.cols + c;
    const [a, b, d] = [heights[i], heights[i + 1], heights[i + T.cols]];
    if (fx + fz <= 1) return a + (b - a) * fx + (d - a) * fz;
    const e = heights[i + T.cols + 1];
    return e + (d - e) * (1 - fx) + (b - e) * (1 - fz);
  };
  // neighbours (less than 16 m apart) share a level
  const group = ZONES.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  const corners = (zn: Zone) =>
    [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ].map(([a, b]) => [zn.x + zn.ux * zn.hu * a - zn.uz * zn.hv * b, zn.z + zn.uz * zn.hu * a + zn.ux * zn.hv * b]);
  for (let i = 0; i < ZONES.length; i++)
    for (let j = i + 1; j < ZONES.length; j++) {
      const near = corners(ZONES[i]).some(([x, z]) => outside(ZONES[j], x, z) < 16) || corners(ZONES[j]).some(([x, z]) => outside(ZONES[i], x, z) < 16);
      if (near) group[root(i)] = root(j);
    }
  const walls = data.buildings.map((b) => points(b.p));
  const FADE = 8;
  /** the ways past the park (not the one that leads to it): their segments, and half their width */
  const past = data.paths
    .map((p) => ({ half: p.w / 2, pts: points(p.p) }))
    .filter(({ pts }) => !pts.some(([x, z]) => inPark(x, z, 0.5)) && pts.some(([x, z]) => inPark(x, z, 60)))
    .flatMap(({ half, pts }) => pts.slice(1).map(([bx, bz], i) => ({ ax: pts[i][0], az: pts[i][1], bx, bz, half })));
  /** How much of the park's levelling a point near one of them gets: none at its edge, all of it 3.5 m off */
  const clearOfWays = (x: number, z: number) => {
    let d = Infinity;
    for (const s of past) d = Math.min(d, toSegment(x, z, s.ax, s.az, s.bx, s.bz).d - s.half);
    return Math.min(1, Math.max(0, (d - 0.5) / 3));
  };
  /** Ground this far from a wall is levelled in full; nearer, less, and none
      within 1.5 m */
  const WALL_REACH = 4.5;
  for (const g of new Set(ZONES.map((_, i) => root(i)))) {
    const zones = ZONES.filter((_, i) => root(i) === g);
    const samples: number[] = [];
    for (const zn of zones)
      for (let u = -zn.hu; u <= zn.hu; u += 2)
        for (let v = -zn.hv; v <= zn.hv; v += 2) samples.push(at(zn.x + zn.ux * u - zn.uz * v, zn.z + zn.uz * u + zn.ux * v));
    samples.sort((a, b) => a - b);
    const h = samples[samples.length >> 1];
    // the grid points within reach, and the walls near them
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const zn of zones)
      for (const [x, z] of corners(zn)) {
        x0 = Math.min(x0, x - FADE - T.cell);
        z0 = Math.min(z0, z - FADE - T.cell);
        x1 = Math.max(x1, x + FADE + T.cell);
        z1 = Math.max(z1, z + FADE + T.cell);
      }
    // a wall only matters within WALL_REACH, so each grid point checks the
    // wall segments filed near it rather than every wall around the pitch
    const near = grid<[number, number, number, number]>(WALL_REACH);
    for (const ring of walls) {
      if (!ring.some(([x, z]) => x > x0 - 60 && x < x1 + 60 && z > z0 - 60 && z < z1 + 60)) continue;
      for (let k = 0; k < ring.length; k++) {
        const [ax, az] = ring[k];
        const [bx, bz] = ring[(k + 1) % ring.length];
        near.add([ax, az, bx, bz], Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz));
      }
    }
    const changes: [number, number][] = [];
    for (let r = Math.max(0, Math.floor((z0 - T.z0) / T.cell)); r <= Math.min(T.rows - 1, Math.ceil((z1 - T.z0) / T.cell)); r++)
      for (let c = Math.max(0, Math.floor((x0 - T.x0) / T.cell)); c <= Math.min(T.cols - 1, Math.ceil((x1 - T.x0) / T.cell)); c++) {
        const x = T.x0 + c * T.cell;
        const z = T.z0 + r * T.cell;
        let w = 0;
        // flat a cell's width beyond the zone, so every ground triangle
        // under it is flat; then easing back
        for (const zn of zones) {
          const by = Math.min(1, 1 - (outside(zn, x, z) - T.cell) / FADE);
          if (by > w) w = Math.max(w, zn === PARK_ZONE ? by * clearOfWays(x, z) : by);
        }
        if (w <= 0) continue;
        let wall = Infinity;
        for (const [ax, az, bx, bz] of near.around(x, z, WALL_REACH)) wall = Math.min(wall, toSegment(x, z, ax, az, bx, bz).d);
        w *= Math.min(1, Math.max(0, (wall - 1.5) / (WALL_REACH - 1.5)));
        if (w > 0) changes.push([r * T.cols + c, heights[r * T.cols + c] + (h - heights[r * T.cols + c]) * w]);
      }
    for (const [i, y] of changes) heights[i] = y;
  }
})();

const BOUNDS = {
  minX: T.x0,
  minZ: T.z0,
  maxX: T.x0 + (T.cols - 1) * T.cell,
  maxZ: T.z0 + (T.rows - 1) * T.cell,
};

/* --- Beyond the map: the outskirts (outskirts.ts) -------------------------------
   This file is the campus, built by hand and whole from the start. The
   streets, park and river round it come from the world engine, a chunk at a
   time as you near them; these are the few places it plugs in: the ground
   out there, how far anyone may go, and (further down) its buildings and
   roads, made solid and walkable as they arrive. */

export type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };
/** The campus's own rectangle: the ground this file knows */
export const CORE: Readonly<Rect> = BOUNDS;
/** A region beyond the campus with ground to stand on, and what the place
    line calls it */
export type Region = Rect & { name?: string; climate?: 'mild' | 'bay' };
const REGIONS: Region[] = [];
let outerGround: ((x: number, z: number) => number) | null = null;

/** Give the world ground beyond the campus, and the regions it covers (or,
    with null, take it away: the world ends at the campus again) */
export function setOuterGround(ground: ((x: number, z: number) => number) | null, regions: Region[] = []) {
  outerGround = ground;
  REGIONS.length = 0;
  if (ground) REGIONS.push(...regions);
}

const within = (r: Rect, x: number, z: number, margin: number) => x >= r.minX + margin && x <= r.maxX - margin && z >= r.minZ + margin && z <= r.maxZ - margin;

/** The region beyond the campus a point is in, if it's off the campus */
export function regionAt(x: number, z: number): Region | null {
  if (within(BOUNDS, x, z, 0)) return null;
  return REGIONS.find((r) => within(r, x, z, 0)) ?? null;
}

/** Ground height (m) at a point: on the same two triangles per cell that
    terrainGeometry draws (split along the (c+1, r)–(c, r+1) diagonal), so
    feet, wheels and the grass sit exactly on the ground you see. Bilinear
    would be smoother but disagrees with the mesh by up to a metre and a half
    on the steep slopes. */
export function groundAt(x: number, z: number): number {
  if (outerGround && (x < BOUNDS.minX || x > BOUNDS.maxX || z < BOUNDS.minZ || z > BOUNDS.maxZ)) return outerGround(x, z);
  const gx = Math.min(T.cols - 1.001, Math.max(0, (x - T.x0) / T.cell));
  const gz = Math.min(T.rows - 1.001, Math.max(0, (z - T.z0) / T.cell));
  const c = Math.floor(gx);
  const r = Math.floor(gz);
  const fx = gx - c;
  const fz = gz - r;
  const i = r * T.cols + c;
  const a = heights[i];
  const b = heights[i + 1];
  const d = heights[i + T.cols];
  // (less the skate park's bowl, dug out of it)
  if (fx + fz <= 1) return a + (b - a) * fx + (d - a) * fz - parkDug(x, z);
  const e = heights[i + T.cols + 1];
  return e + (d - e) * (1 - fx) + (b - e) * (1 - fz) - parkDug(x, z);
}
layPark(groundAt(PARK.x, PARK.z));

/** The ground's triangles that touch a box, as flat [x, y, z] × 3 each
    (split as groundAt splits them) */
export function terrainTriangles(x0: number, z0: number, x1: number, z1: number): number[] {
  const out: number[] = [];
  const c0 = Math.max(0, Math.floor((x0 - T.x0) / T.cell));
  const c1 = Math.min(T.cols - 2, Math.floor((x1 - T.x0) / T.cell));
  const r0 = Math.max(0, Math.floor((z0 - T.z0) / T.cell));
  const r1 = Math.min(T.rows - 2, Math.floor((z1 - T.z0) / T.cell));
  const at = (c: number, r: number) => [T.x0 + c * T.cell, heights[r * T.cols + c], T.z0 + r * T.cell];
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) out.push(...at(c, r), ...at(c, r + 1), ...at(c + 1, r), ...at(c + 1, r), ...at(c, r + 1), ...at(c + 1, r + 1));
  return out;
}

/** Cut the ground out from under the skate park's slab (its bowl goes well
    down into it): every triangle that reaches in under it is replaced by
    whatever of it is outside */
function cutPark(g: THREE.BufferGeometry) {
  const at = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  // (a hand's breadth in from the slab's edge, so no gap shows)
  const hu = PARK.hu - 0.25;
  const hv = PARK.hv - 0.25;
  /** how far outside each of its four sides a point is */
  const sides = [(u: number) => u - hu, (u: number) => -hu - u, (_: number, v: number) => v - hv, (_: number, v: number) => -hv - v];
  type V = number[]; // x, y, z and the normal
  const vertex = (i: number): V => [at.getX(i), at.getY(i), at.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i)];
  const off = (p: V, k: number) => sides[k](parkU(p[0], p[2]), parkV(p[0], p[2]));
  /** the part of a face beyond (or, `within`, not beyond) a side */
  const clip = (face: V[], k: number, within: boolean): V[] => {
    const out: V[] = [];
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length];
      const da = off(a, k) * (within ? -1 : 1);
      const db = off(b, k) * (within ? -1 : 1);
      if (da >= 0) out.push(a);
      if (da * db < 0) out.push(a.map((v, j) => v + ((b[j] - v) * da) / (da - db)));
    });
    return out;
  };
  const old = g.index!.array;
  const index: number[] = [];
  const more: V[] = [];
  for (let i = 0; i < old.length; i += 3) {
    let face = [old[i], old[i + 1], old[i + 2]].map(vertex);
    if (sides.some((_, k) => face.every((p) => off(p, k) >= 0))) {
      index.push(old[i], old[i + 1], old[i + 2]);
      continue;
    }
    for (let k = 0; k < 4 && face.length > 2; k++) {
      const outside = clip(face, k, false);
      const first = at.count + more.length;
      if (outside.length > 2) {
        more.push(...outside);
        for (let j = 1; j + 1 < outside.length; j++) index.push(first, first + j, first + j + 1);
      }
      face = clip(face, k, true);
    }
  }
  const joined = (a: ArrayLike<number>, from: number) => {
    const out = new Float32Array(a.length + more.length * 3);
    out.set(a);
    more.forEach((v, i) => out.set(v.slice(from, from + 3), a.length + i * 3));
    return new THREE.BufferAttribute(out, 3);
  };
  g.setAttribute('position', joined(at.array, 0));
  g.setAttribute('normal', joined(nor.array, 3));
  g.setIndex(index);
}

export function terrainGeometry(): THREE.BufferGeometry {
  const pos = new Float32Array(T.cols * T.rows * 3);
  for (let r = 0; r < T.rows; r++) {
    for (let c = 0; c < T.cols; c++) {
      const i = r * T.cols + c;
      pos.set([T.x0 + c * T.cell, heights[i], T.z0 + r * T.cell], i * 3);
    }
  }
  const index = new Uint32Array((T.rows - 1) * (T.cols - 1) * 6);
  let k = 0;
  for (let r = 0; r < T.rows - 1; r++) {
    for (let c = 0; c < T.cols - 1; c++) {
      const i = r * T.cols + c;
      index.set([i, i + T.cols, i + 1, i + 1, i + T.cols, i + T.cols + 1], k);
      k += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals();
  cutPark(g);
  return g;
}

let heightTex: THREE.DataTexture | null = null;

/** The terrain heights as a float texture (for the grass shader), with the
    grid it covers */
export function terrainTexture() {
  if (!heightTex) {
    heightTex = new THREE.DataTexture(heights, T.cols, T.rows, THREE.RedFormat, THREE.FloatType);
    heightTex.magFilter = heightTex.minFilter = THREE.NearestFilter;
    heightTex.needsUpdate = true;
  }
  return { texture: heightTex, origin: new THREE.Vector2(T.x0, T.z0), cell: T.cell, size: new THREE.Vector2(T.cols, T.rows) };
}

/* --- Buildings -------------------------------------------------------------- */

/** One window bay is BAY metres wide; one floor FLOOR metres tall. Facade
    textures hold 4 × 4 of them. */
const BAY = 3.3;
const FLOOR = 3.8;
const SINK = 2.5; // walls start below the ground, so a slope never shows a gap

/** One wing's roof, in its own frame: centred at (cx, cz), running half
    `long` along (ux, uz) and half `short` across it; a hipped or gabled roof
    rises from `eave` at the walls to `ridge` along the middle, a flat one
    is a box up to `ridge`. */
export type WingRoof = {
  kind: 0 | 1 | 2;
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  long: number;
  short: number;
  eave: number;
  ridge: number;
};

export type Building = {
  ring: [number, number][];
  holes: [number, number][][];
  /** the lowest ground under its walls */
  base: number;
  /** where its walls start: the base, or higher for a skybridge or an upper storey */
  bottom: number;
  /** where its walls are drawn from, when they start on the ground: below
      the lowest ground anywhere along them, so no slope shows a gap */
  foot: number;
  /** the highest point of its roof */
  top: number;
  /** where its walls stop, under a pitched roof (else the top) */
  eave: number;
  roofs: WingRoof[];
  /** a loggia: a walkway under the building, open between pillars along
      (ux, uz) */
  loggia?: { ux: number; uz: number; pillars: [number, number][] };
  style: BuildingStyle;
  name?: string;
  kind?: string;
  spire?: number;
  /** its roof's own colour, 0xRRGGBB, where it's known */
  tint?: number;
  /** the quarter of its city it's in, as a letter, where the city says (bayCity.ts) */
  quarter?: string;
  /** a shop at the pavement, whatever's above */
  shopfront?: boolean;
  /** the shops in it that have their name over the door: where on its walls, what sort (bayShops.ts SHOP_KINDS), and the name */
  shops?: { x: number; z: number; kind: number; name: string }[];
  /** how high up each wall of its ring another building stands against it (m, over its base): 0 in the open */
  party?: number[];
  /** its walls on a street, the longest first: which, and how far off the kerb is (m) */
  fronts?: { wall: number; kerb: number }[];
  /** the building this is an upper tier of */
  under?: Building;
  box: [number, number, number, number];
  centre: [number, number];
};

function wingRoof(r: number[], y: number): WingRoof {
  const c = points(r.slice(1, 9));
  const along = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]);
  const across = Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1]);
  // the ridge runs the long way (or, measured to run the short way, the way the first side does)
  const long = along >= across || r[11] === 1;
  const [a, b] = long ? [c[0], c[1]] : [c[1], c[2]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return {
    kind: r[0] as 0 | 1 | 2,
    cx: (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4,
    cz: (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4,
    ux: (b[0] - a[0]) / len,
    uz: (b[1] - a[1]) / len,
    long: (long ? along : across) / 2,
    short: (long ? across : along) / 2,
    eave: y + r[9] / 10,
    ridge: y + r[10] / 10,
  };
}

/** The lowest ground anywhere along a ring's walls, a metre apart */
function lowestAlong(ring: [number, number][]): number {
  let low = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
    for (let k = 0; k < n; k++) low = Math.min(low, groundAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n));
  }
  return low;
}

type RawBuilding = RawWorld['buildings'][number];

function makeBuilding(b: RawBuilding): Building {
  const ring = points(b.p);
  const holes = (b.q ?? []).map(points);
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const roofs = b.e !== undefined && b.r ? b.r.map((r) => wingRoof(r, b.y)) : [];
  return {
    ring,
    holes,
    base: b.y,
    bottom: b.y + (b.m ?? 0),
    foot: Math.min(b.y - SINK, ...[ring, ...holes].map(lowestAlong).map((y) => y - 0.4)),
    top: b.y + b.h,
    eave: roofs.length ? b.y + b.e! : b.y + b.h,
    roofs,
    loggia: b.l ? { ux: b.l[0] / 1000, uz: b.l[1] / 1000, pillars: points(b.l.slice(2)) } : undefined,
    style: (b.n && SKINS[b.n]) || b.s,
    name: b.n,
    kind: b.k,
    spire: b.t,
    tint: b.c,
    ...(b.a ? { quarter: b.a } : {}),
    ...(b.g ? { shopfront: true } : {}),
    ...(b.z ? { shops: b.z.map(([x, z, kind, name]) => ({ x: x / 10, z: z / 10, kind, name })) } : {}),
    ...(b.j ? { party: b.j.map((v) => v / 10) } : {}),
    ...(b.f ? { fronts: Array.from({ length: b.f.length >> 1 }, (_, i) => ({ wall: b.f![i * 2], kerb: b.f![i * 2 + 1] / 10 })) } : {}),
    box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
    centre: [xs.reduce((a, v) => a + v, 0) / xs.length, zs.reduce((a, v) => a + v, 0) / zs.length],
  };
}

export const BUILDINGS: Building[] = data.buildings.map(makeBuilding);

/** Buildings from beyond the campus (outskirts.ts): each stood on the lowest
    ground under its walls, and solid from now on */
export function addBuildings(raw: (Omit<RawBuilding, 'y'> & { y?: number })[]): Building[] {
  const made = raw.map((b) => makeBuilding({ ...b, y: b.y ?? Math.round(lowestAlong(points(b.p)) * 10) / 10 }));
  raw.forEach((b, i) => {
    if (b.o && made[i - b.o]) made[i].under = made[i - b.o];
  });
  for (const b of made) buildingGrid.add(b, ...b.box);
  return made;
}

/** …and taken back out, when their chunk is let go */
export function removeBuildings(list: Building[]) {
  for (const b of list) buildingGrid.remove(b, ...b.box);
}

/* A raised part (OpenStreetMap's min_height) is a skybridge, or an upper
   storey over a lower one. A wide one with nothing under it is a building
   whose ground floor the map leaves out (Hillman Library, the William Pitt
   Union, David Lawrence Hall): it stands on the ground instead of floating. */
{
  const inside = (o: Building, x: number, z: number) =>
    x >= o.box[0] && x <= o.box[2] && z >= o.box[1] && z <= o.box[3] && inRing(x, z, o.ring) && !o.holes.some((h) => inRing(x, z, h));
  for (const b of BUILDINGS) {
    if (b.bottom <= b.base || b.loggia) continue;
    let area = 0;
    let edge = 0;
    for (let i = 0; i < b.ring.length; i++) {
      const [ax, az] = b.ring[i];
      const [bx, bz] = b.ring[(i + 1) % b.ring.length];
      area += ax * bz - bx * az;
      edge += Math.hypot(bx - ax, bz - az);
    }
    // area over half the perimeter: ab/(a+b) for an a × b box, so a 5 × 36 m
    // bridge is 4.4 and a 29 × 52 m hall 18.6
    const width = Math.abs(area) / 2 / (edge / 2);
    if (width < 6) continue;
    const [cx, cz] = b.centre;
    const held = BUILDINGS.some((o) => o !== b && o.bottom < b.bottom && o.top >= b.bottom - 1 && inside(o, cx, cz));
    if (!held && groundAt(cx, cz) < b.bottom - 0.5) b.bottom = b.base;
  }
}

/** How high a wing's roof is over a point, or −∞ off it */
function wingHeight(w: WingRoof, x: number, z: number): number {
  const dx = x - w.cx;
  const dz = z - w.cz;
  const along = Math.abs(dx * w.ux + dz * w.uz);
  const across = Math.abs(-dx * w.uz + dz * w.ux);
  if (along > w.long || across > w.short) return -Infinity;
  if (w.kind === 0) return w.ridge;
  const k = (w.ridge - w.eave) / w.short;
  const up = w.kind === 1 ? Math.min(w.short - across, w.long - along) : w.short - across;
  return w.eave + k * up;
}

/** The top of a building over a point: its flat roof, or the pitched roof
    over the wing there */
function topOf(b: Building, x: number, z: number): number {
  if (!b.roofs.length) return b.top;
  let h = b.eave;
  for (const w of b.roofs) h = Math.max(h, wingHeight(w, x, z));
  return h;
}

/** trim: per vertex, how much of it is dressed stone (a cornice, a
    parapet's coping, a plinth: 0 or 1) and how light that stone is */
type GeometryParts = { pos: number[]; nor: number[]; uv: number[]; trim: number[]; col: number[] };

const parts = (): GeometryParts => ({ pos: [], nor: [], uv: [], trim: [], col: [] });

/** Every vertex so far that has no colour of its own gets this one (r, g, b in 0…1) */
function padColour(p: GeometryParts, r = 1, g = 1, b = 1) {
  while (p.col.length < p.pos.length) p.col.push(r, g, b);
}

/** Every vertex so far that isn't trim is facade */
function padTrim(p: GeometryParts) {
  while (p.trim.length < (p.pos.length / 3) * 2) p.trim.push(0, 0);
}

/** `origin`: where the mesh will be placed, so its own numbers stay small
    (out at a city's far side, single precision would have them twitch) */
function toGeometry(p: GeometryParts, origin?: [number, number]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  if (origin)
    for (let i = 0; i < p.pos.length; i += 3) {
      p.pos[i] -= origin[0];
      p.pos[i + 2] -= origin[1];
    }
  padColour(p);
  g.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
  padTrim(p);
  g.setAttribute('trim', new THREE.Float32BufferAttribute(p.trim, 2));
  return g;
}

/** Walls around one ring. Rings come counter-clockwise (outer) or clockwise
    (holes) in x/z, so (dz, −dx) always faces away from the solid. */
function addWalls(out: GeometryParts, ring: [number, number][], y0: number, y1: number, floorBase: number, uStart = 0) {
  let run = uStart;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const u0 = run / (BAY * 4);
    const u1 = (run + len) / (BAY * 4);
    const v0 = (y0 - floorBase) / (FLOOR * 4);
    const v1 = (y1 - floorBase) / (FLOOR * 4);
    // a0 b1 b0, a0 a1 b1: wound to face (nx, nz)
    out.pos.push(ax, y0, az, bx, y1, bz, bx, y0, bz, ax, y0, az, ax, y1, az, bx, y1, bz);
    for (let k = 0; k < 6; k++) out.nor.push(nx, 0, nz);
    out.uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
    run += len;
  }
}

/** A flat cap over the footprint at height y, facing up (a roof) or down
    (the underside of a skybridge) */
function addCap(out: GeometryParts, b: Building, y: number, up: boolean) {
  const contour = b.ring.map(([x, z]) => new THREE.Vector2(x, z));
  const holes = b.holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
  const all = [...contour, ...holes.flat()];
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, holes)) {
    const p = tri.map((k) => all[k]);
    // this winding faces up when the x/z cross product is negative
    const cross = (p[1].x - p[0].x) * (p[2].y - p[0].y) - (p[1].y - p[0].y) * (p[2].x - p[0].x);
    const order = cross < 0 === up ? [0, 1, 2] : [0, 2, 1];
    for (const k of order) {
      out.pos.push(p[k].x, y, p[k].y);
      out.nor.push(0, up ? 1 : -1, 0);
      out.uv.push(p[k].x / ROOF_SPAN, p[k].y / ROOF_SPAN);
    }
  }
}

/** A flat roof's texture (materials.ts roofMembrane) covers this many metres */
export const ROOF_SPAN = 36;

/** A loggia's pillars are this many metres square */
const PILLAR = 0.8;

/** How far a pitched roof reaches past its walls */
const OVERHANG = 0.45;
/** Roof tiles are laid in a texture this many metres square */
const TILE = 4;

/** A flat polygon of roof, facing outward, its uvs along `t` and up the slope */
function addFace(out: GeometryParts, pts: [number, number, number][], tx: number, tz: number, tile = TILE) {
  const [a, b, c] = pts;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const n = Math.hypot(nx, ny, nz) || 1;
  nx /= n; ny /= n; nz /= n;
  // up the slope: the horizontal direction away from the eave, then lifted
  const slope = Math.hypot(nx, nz) || 1;
  const sx = -nx / slope, sz = -nz / slope;
  const cos = Math.max(0.2, ny);
  const flat = Math.hypot(nx, nz) < 1e-3;
  // a flat face is laid square to the map; a slope along the eave and up
  const uv = (p: [number, number, number]) =>
    flat ? [p[0] / tile, p[2] / tile] : [(p[0] * tx + p[2] * tz) / tile, (p[0] * sx + p[2] * sz) / cos / tile];
  for (let i = 1; i + 1 < pts.length; i++) {
    for (const p of [pts[0], pts[i], pts[i + 1]]) {
      out.pos.push(...p);
      out.nor.push(nx, ny, nz);
      out.uv.push(...uv(p));
    }
  }
}

/** One wing's roof: two slopes and two hipped ends (or two gable walls, in
    the walls' own brick), reaching a little past the walls */
function addWingRoof(tiles: GeometryParts, walls: GeometryParts, w: WingRoof, floorBase: number) {
  const k = (w.ridge - w.eave) / w.short;
  const L = w.long + OVERHANG;
  const S = w.short + OVERHANG;
  const low = w.eave - OVERHANG * k;
  const at = (a: number, c: number, y: number): [number, number, number] => [
    w.cx + w.ux * a - w.uz * c,
    y,
    w.cz + w.uz * a + w.ux * c,
  ];
  const run = w.kind === 1 ? Math.max(0, w.long - w.short) : L;
  // the two long slopes, wound to face out and up
  addFace(tiles, [at(-L, S, low), at(L, S, low), at(run, 0, w.ridge), at(-run, 0, w.ridge)], w.ux, w.uz);
  addFace(tiles, [at(L, -S, low), at(-L, -S, low), at(-run, 0, w.ridge), at(run, 0, w.ridge)], -w.ux, -w.uz);
  if (w.kind === 1) {
    addFace(tiles, [at(L, S, low), at(L, -S, low), at(run, 0, w.ridge)], -w.uz, w.ux);
    addFace(tiles, [at(-L, -S, low), at(-L, S, low), at(-run, 0, w.ridge)], w.uz, -w.ux);
    return;
  }
  // gable ends: triangles of wall up to the ridge
  for (const end of [1, -1]) {
    const a = at(end * w.long, end * w.short, w.eave);
    const b = at(end * w.long, -end * w.short, w.eave);
    const top = at(end * w.long, 0, w.ridge);
    const nx = w.ux * end;
    const nz = w.uz * end;
    const v = (y: number) => (y - floorBase) / (FLOOR * 4);
    walls.pos.push(...a, ...b, ...top);
    for (let i = 0; i < 3; i++) walls.nor.push(nx, 0, nz);
    walls.uv.push(0, v(w.eave), (2 * w.short) / (BAY * 4), v(w.eave), w.short / (BAY * 4), v(w.ridge));
  }
}

/** A flat-topped wing standing above a pitched building's eaves: its walls
    and its roof */
function addWingBox(walls: GeometryParts, roofs: GeometryParts, w: WingRoof, from: number, floorBase: number) {
  const ring: [number, number][] = [
    [-w.long, -w.short],
    [w.long, -w.short],
    [w.long, w.short],
    [-w.long, w.short],
  ].map(([a, c]) => [w.cx + w.ux * a - w.uz * c, w.cz + w.uz * a + w.ux * c]);
  // counter-clockwise in x/z, so the walls face out
  let area = 0;
  for (let i = 0; i < 4; i++) area += ring[i][0] * ring[(i + 1) % 4][1] - ring[(i + 1) % 4][0] * ring[i][1];
  if (area < 0) ring.reverse();
  addWalls(walls, ring, from, w.ridge, floorBase);
  addFace(roofs, ring.map(([x, z]) => [x, w.ridge, z] as [number, number, number]).reverse(), 1, 0, ROOF_SPAN);
}

/* --- Cornices, parapets and plinths -------------------------------------------- */

/** How a style is finished where its walls meet the roof: Hornbostel's brick
    and Oakland's stone with a projecting cornice under a parapet, the rest
    with a plain coping; houses with neither */
const FINISH: Record<BuildingStyle, 'cornice' | 'coping' | null> = {
  cmu: 'cornice',
  stone: 'cornice',
  limestone: 'cornice',
  plain: 'coping',
  glass: 'coping',
  concrete: 'coping',
  aluminium: 'coping',
  zinc: 'coping',
  house: null,
  stucco: null,
};

/** How far from the Cut the town's buildings are finished, metres */
const FINISH_REACH = 600;

/** A moulding's cross-section: points [out from the wall, up from a datum],
    walked from the wall outward and over; each step becomes a strip along
    the wall, facing to the right of the walk (down, then out, then up…) */
type Profile = [number, number][];

/** under a flat roof: a projecting cornice, the parapet behind it with its
    coping, and the parapet's inner face down to the roof */
const CORNICE: Profile = [
  [0, -0.6],
  [0.44, -0.6],
  [0.44, 0.1],
  [0.12, 0.1],
  [0.12, 0.74],
  [-0.3, 0.74],
  [-0.3, 0],
];
/** under eaves: the cornice alone, kept below the roof's overhang */
const EAVE_CORNICE: Profile = [
  [0, -1.35],
  [0.3, -1.35],
  [0.3, -0.62],
  [0, -0.5],
];
/** a modern building's parapet: its outer face flush with the wall */
const COPING: Profile = [
  [0, 0],
  [0, 0.5],
  [-0.24, 0.5],
  [-0.24, 0],
];
/** the base course, from below the ground to a sloped wash */
const PLINTH_TOP = 0.75;
const plinth = (depth: number): Profile => [
  [0.1, -depth],
  [0.1, PLINTH_TOP],
  [0, PLINTH_TOP + 0.08],
];

/** Each corner's mitre: the offset that keeps a moulding parallel to both
    walls meeting there (wall normals face out of the solid, as addWalls) */
function mitres(ring: [number, number][]) {
  const n = ring.length;
  const normals: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % n];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    normals.push([(bz - az) / len, -(bx - ax) / len]);
  }
  const mit: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [px, pz] = normals[(i + n - 1) % n];
    const [qx, qz] = normals[i];
    const d = Math.max(0.15, 1 + px * qx + pz * qz);
    let mx = (px + qx) / d;
    let mz = (pz + qz) / d;
    const m = Math.hypot(mx, mz);
    // a needle-sharp corner would throw the moulding far out: clip it
    if (m > 2.5) {
      mx *= 2.5 / m;
      mz *= 2.5 / m;
    }
    mit.push([mx, mz]);
  }
  return { normals, mit };
}

/** Run a profile around a ring at height y, skipping the walls `skip` says
    are hidden. tone: how light the stone is (the plinth darker). */
function addProfile(
  out: GeometryParts,
  ring: [number, number][],
  profile: Profile,
  y: number,
  floorBase: number,
  tone: number,
  uStart: number,
  skip: (i: number) => boolean,
) {
  const n = ring.length;
  if (n < 3) return;
  const { normals, mit } = mitres(ring);
  padTrim(out);
  const runs: number[] = [uStart];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % n];
    runs.push(runs[i] + Math.hypot(bx - ax, bz - az));
  }
  const at = (i: number, o: number, h: number): [number, number, number] => [
    ring[i % n][0] + mit[i % n][0] * o,
    y + h,
    ring[i % n][1] + mit[i % n][1] * o,
  ];
  for (let i = 0; i < n; i++) {
    if (skip(i)) continue;
    const j = i + 1;
    const [nx, nz] = normals[i];
    const u0 = runs[i] / (BAY * 4);
    const u1 = runs[j] / (BAY * 4);
    for (let k = 0; k + 1 < profile.length; k++) {
      const [o0, h0] = profile[k];
      const [o1, h1] = profile[k + 1];
      // the strip faces to the right of the walk across the section
      let co = h1 - h0;
      let cy = -(o1 - o0);
      const cl = Math.hypot(co, cy) || 1;
      co /= cl;
      cy /= cl;
      const fn: [number, number, number] = [nx * co, cy, nz * co];
      const a0 = at(i, o0, h0);
      const b0 = at(j, o0, h0);
      const a1 = at(i, o1, h1);
      const b1 = at(j, o1, h1);
      const v0 = (y + h0 - floorBase) / (FLOOR * 4);
      const v1 = (y + h1 - floorBase) / (FLOOR * 4);
      const quad: [[number, number, number], number, number][] = [
        [a0, u0, v0],
        [b0, u1, v0],
        [b1, u1, v1],
        [a1, u0, v1],
      ];
      for (const tri of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        const [p, q, r] = tri.map((t) => quad[t][0]);
        const cx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]);
        const cyy = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
        const cz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        const order = cx * fn[0] + cyy * fn[1] + cz * fn[2] >= 0 ? tri : [tri[0], tri[2], tri[1]];
        for (const t of order) {
          const [pt, u, v] = quad[t];
          out.pos.push(...pt);
          out.nor.push(...fn);
          out.uv.push(u, v);
          out.trim.push(1, tone);
        }
      }
    }
  }
}

/** A building's cornice or coping at its eaves and its plinth at its foot,
    leaving out the walls a neighbouring part stands against */
function addFinish(out: GeometryParts, b: Building, uStart: number) {
  // Oakland's stone and render far off across the park: too small to see
  const far = (b.style === 'stone' || b.style === 'plain') && Math.hypot(b.centre[0], b.centre[1]) > FINISH_REACH;
  const finish = far ? null : FINISH[b.style];
  const raised = b.bottom > b.base;
  const rings = [b.ring, ...b.holes];
  if (finish && b.eave - b.bottom > 4) {
    const profile = finish === 'coping' ? (b.roofs.length ? null : COPING) : b.roofs.length ? EAVE_CORNICE : CORNICE;
    if (profile) {
      for (const ring of rings) {
        const skip = (i: number) => {
          const [ax, az] = ring[i];
          const [bx, bz] = ring[(i + 1) % ring.length];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.05) return true;
          // just outside the wall's middle: another part at least as tall
          // there hides the moulding (or would wear it as a stripe)
          const x = (ax + bx) / 2 + ((bz - az) / len) * 0.3;
          const z = (az + bz) / 2 - ((bx - ax) / len) * 0.3;
          return buildingGrid.at(x, z).some((o) => o !== b && o.bottom <= b.eave && topOf(o, x, z) >= b.eave - 0.4 && contains(o, x, z));
        };
        addProfile(out, ring, profile, b.eave, b.base, 1, uStart, skip);
      }
    }
  }
  if (finish === 'cornice' && !raised) {
    for (const ring of rings) addProfile(out, ring, plinth(b.base - b.foot), b.base, b.base, 0.74, uStart, () => false);
  }
}

export type BuildingMeshes = { walls: THREE.BufferGeometry; roofs: THREE.BufferGeometry; tiles: THREE.BufferGeometry };

/** Walls (and the undersides of raised parts), flat roofs and pitched
    roofs per style, merged */
/** Stucco comes in a few colours down a street: a house's own, by where it stands */
const STUCCO = ['#ffffff', '#f3e3c8', '#e6d3bd', '#d9dcd2', '#f1d9c9', '#cfd6dd', '#eadfb8'].map((c) => new THREE.Color(c));

export function buildingGeometry(list: Building[] = BUILDINGS, origin?: [number, number]): Record<BuildingStyle, BuildingMeshes> {
  const styles = STYLES;
  const acc = Object.fromEntries(styles.map((s) => [s, { walls: parts(), roofs: parts(), tiles: parts() }])) as Record<
    BuildingStyle,
    { walls: GeometryParts; roofs: GeometryParts; tiles: GeometryParts }
  >;
  list.forEach((b, n) => {
    const a = acc[b.style];
    const raised = b.bottom > b.base;
    const from = raised ? b.bottom : b.foot;
    // each building starts its facade a whole number of textures along, so
    // the shader's per-window choices (lit, blinds) differ between them
    const uStart = (((n * 2654435761) >>> 0) % 61) * BAY * 4;
    addWalls(a.walls, b.ring, from, b.eave, b.base, uStart);
    for (const h of b.holes) addWalls(a.walls, h, from, b.eave, b.base, uStart);
    addFinish(a.walls, b, uStart);
    // (a stucco house's walls: one of a street's few colours)
    if (b.style === 'stucco') {
      const c = STUCCO[Math.abs(Math.round(b.centre[0] * 7 + b.centre[1] * 13)) % STUCCO.length];
      padColour(a.walls, c.r, c.g, c.b);
    } else padColour(a.walls);
    addCap(a.roofs, b, b.eave, true);
    if (raised) {
      // the ceiling over an arcade or under a bridge, finished in the
      // facade's own stone: every corner on the brick between two windows
      const from = a.walls.uv.length;
      addCap(a.walls, b, b.bottom, false);
      for (let i = from; i < a.walls.uv.length; i += 2) {
        a.walls.uv[i] = 0;
        a.walls.uv[i + 1] = 0.15;
      }
    }
    // a loggia's pillars, square, from the ground up to its ceiling
    if (b.loggia) {
      const { ux, uz } = b.loggia;
      const h = PILLAR / 2;
      for (const [x, z] of b.loggia.pillars) {
        let ring: [number, number][] = [
          [-h, -h],
          [h, -h],
          [h, h],
          [-h, h],
        ].map(([a, c]) => [x + ux * a - uz * c, z + uz * a + ux * c]);
        let area = 0;
        for (let i = 0; i < 4; i++) area += ring[i][0] * ring[(i + 1) % 4][1] - ring[(i + 1) % 4][0] * ring[i][1];
        if (area < 0) ring = ring.reverse();
        const from = a.walls.uv.length;
        addWalls(a.walls, ring, groundAt(x, z) - 1, b.bottom, b.base);
        // every face on the brick between two windows (bays meet at u = 0)
        for (let i = from; i < a.walls.uv.length; i += 12) {
          for (const k of [0, 6, 8]) a.walls.uv[i + k] = -PILLAR / 2 / (BAY * 4);
          for (const k of [2, 4, 10]) a.walls.uv[i + k] = PILLAR / 2 / (BAY * 4);
        }
      }
    }
    for (const w of b.roofs) {
      if (w.kind === 0) {
        addWingBox(a.walls, a.roofs, w, b.eave, b.base);
        continue;
      }
      // a wing whose eaves sit above the rest: brick up to them
      if (w.eave > b.eave + 0.2) {
        const lift = { ...w, kind: 0 as const, ridge: w.eave };
        addWingBox(a.walls, a.roofs, lift, b.eave, b.base);
      }
      addWingRoof(a.tiles, a.walls, w, b.base);
    }
    // its roofs in their own colour, where that's known (white leaves a material's own)
    padColour(a.walls);
    if (b.tint === undefined) {
      padColour(a.roofs);
      padColour(a.tiles);
    } else {
      const [r, g, bl] = [((b.tint >> 16) & 255) / 255, ((b.tint >> 8) & 255) / 255, (b.tint & 255) / 255].map((v) => Math.pow(v, 2.2));
      padColour(a.roofs, r, g, bl);
      padColour(a.tiles, r, g, bl);
    }
  });
  return Object.fromEntries(
    styles.map((s) => [s, { walls: toGeometry(acc[s].walls, origin), roofs: toGeometry(acc[s].roofs, origin), tiles: toGeometry(acc[s].tiles, origin) }]),
  ) as Record<BuildingStyle, BuildingMeshes>;
}

const buildingGrid = grid<Building>(40);
for (const b of BUILDINGS) buildingGrid.add(b, ...b.box);

const contains = (b: Building, x: number, z: number) =>
  x >= b.box[0] && x <= b.box[2] && z >= b.box[1] && z <= b.box[3] && inRing(x, z, b.ring) && !b.holes.some((h) => inRing(x, z, h));

/** The building a point stands in, if any (a courtyard doesn't count) */
export function buildingAt(x: number, z: number): Building | null {
  return buildingGrid.at(x, z).find((b) => contains(b, x, z)) ?? null;
}

/** Whether a point in space is inside any building, or underground */
export function solidAt(x: number, y: number, z: number): boolean {
  return y < groundAt(x, z) || y < blockTop(x, z) || buildingGrid.at(x, z).some((b) => y >= b.bottom && y <= topOf(b, x, z) && contains(b, x, z));
}

/** Whether a point in space is in something with sides to run into: a
    building, or a tier or a ramp too far over it to be floor (ragdoll.ts) */
export function wallAt(x: number, y: number, z: number): boolean {
  return blockTop(x, z) > y + 0.2 || buildingGrid.at(x, z).some((b) => y >= b.bottom && y <= topOf(b, x, z) && contains(b, x, z));
}

/* --- Roads, paths and bridges ------------------------------------------------- */

/** A stretch of road or path short enough to follow the hill: its ends, its
    half-width, and the height of its surface at each end */
/** rail: which sides of a bridge's deck have a parapet (pathsTidy.ts): 1 the
    +side, 2 the −side, 3 both */
export type Strip = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  ya: number;
  yb: number;
  bridge: boolean;
  road: boolean;
  at: number;
  rail?: number;
  /** a deck that hangs from something (cables), or whose legs are built elsewhere: no piers under it */
  hung?: boolean;
  /** How it's drawn, not where it's stood on. `ma`, `mb`: the way across
      it at each end, a half-width long, so one strip's corners are the
      next's (a mitre: no wedge missing outside a bend, none doubled inside).
      `ends`: 1 its path starts here, 2 it ends here (a deck is closed off
      there). `cap`: 1 rounded off at a, 2 at b. `ja`, `jb`: how far each end
      is from where another road joins (m, less than 0 inside the crossing).
      `one`: one carriageway of two. */
  ma?: [number, number];
  mb?: [number, number];
  ends?: number;
  cap?: number;
  ja?: number;
  jb?: number;
  one?: boolean;
  /** the nearest crossing is the one its road ends at: a stop line before it */
  stop?: boolean;
  /** a raised pavement down each side, this wide (m) */
  kerb?: number;
};

/** How far a raised pavement stands above its road (m) */
export const KERB = 0.13;
/** The top of a raised pavement: a kerb above the road at its edge, easing
    to the ground behind it. `top` is the road's height there, `k` how far
    across the pavement (0 the kerb, 1 its back), `ground` the ground's. */
export const pavementTop = (top: number, ground: number, k: number) => {
  const kerb = Math.max(top, ground + 0.1) + KERB;
  return kerb + (ground + 0.15 - kerb) * Math.max(0, Math.min(1, k));
};

type RawPath = RawWorld['paths'][number] & { rail?: number; flush?: boolean; fill?: [number | null, number | null]; cap?: [boolean, boolean]; joins?: number[]; one?: boolean; hung?: boolean; kerb?: number };

/** A road or path as the strips it's drawn and walked on */
function stripsOf(p: RawPath): Strip[] {
  const out: Strip[] = [];
  const pts = points(p.p);
  const dense: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 5));
    for (let s = 1; s <= steps; s++) dense.push([ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps]);
  }
  let total = 0;
  for (let i = 1; i < dense.length; i++) total += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
  // a bridge's deck runs straight between its two ends' heights, never into
  // the ground; everything else lies on the ground, a little proud of it
  const [y0, y1] = p.y ?? [0, 0];
  // (a deck that's been settled, pathsTidy.ts, is as proud of the ground as
  // the road or walk that runs onto it: no step where they meet)
  const lift = p.b && !p.flush ? 0.4 : p.k === 'road' ? 0.12 : 0.2;
  let run = 0;
  // (a way that runs onto a deck is held up to the deck's height at that
  // end, pathsTidy.ts, easing down to the ground at 4 in 100 behind it)
  const held = (g: number) => {
    let h = g;
    if (p.fill?.[0] != null) h = Math.max(h, p.fill[0] - run * 0.04);
    if (p.fill?.[1] != null) h = Math.max(h, p.fill[1] - (total - run) * 0.04);
    return h;
  };
  const heightAt = (x: number, z: number) =>
    (p.b ? Math.max(y0 + ((y1 - y0) * run) / (total || 1), groundAt(x, z)) : p.fill ? held(groundAt(x, z)) : groundAt(x, z)) + (p.slab ? Math.min(lift, SLAB + 0.005 + (total - run) * 0.04) : lift);
  let prev = heightAt(...dense[0]);
  for (let i = 1; i < dense.length; i++) {
    const [ax, az] = dense[i - 1];
    const [bx, bz] = dense[i];
    const at = run;
    run += Math.hypot(bx - ax, bz - az);
    const next = heightAt(bx, bz);
    // (held well clear of the ground, it's on a slab like the deck it runs onto, open at the sides)
    const raised = !p.b && !!p.fill && Math.min(prev - groundAt(ax, az), next - groundAt(bx, bz)) > 0.45;
    out.push({ ax, az, bx, bz, half: p.w / 2, ya: prev, yb: next, bridge: !!p.b || raised, road: p.k === 'road', at, rail: raised ? 0 : (p.rail ?? 3), ...(p.hung ? { hung: true } : {}), ...(p.kerb && !p.b && !raised ? { kerb: p.kerb } : {}) });
    prev = next;
  }
  // how each is drawn: mitred to its neighbours, closed and capped at the path's ends, and how near a crossing
  const across = (k: number): [number, number] => {
    const len = Math.hypot(out[k].bx - out[k].ax, out[k].bz - out[k].az) || 1;
    return [-(out[k].bz - out[k].az) / len, (out[k].bx - out[k].ax) / len];
  };
  /** how far a point this far along is from the nearest crossing's edge */
  const clear = (d: number): [number, boolean] => {
    let best = 99;
    let last = false;
    if (p.joins)
      for (let k = 0; k + 1 < p.joins.length; k += 2) {
        const c = Math.abs(d - p.joins[k]) - p.joins[k + 1];
        if (c >= best) continue;
        best = c;
        // (the crossing this road itself ends at: it's the one that stops there)
        last = p.joins[k] < 0.5 || p.joins[k] > total - 0.5;
      }
    return [best, last];
  };
  for (let k = 0; k < out.length; k++) {
    const s = out[k];
    const n = across(k);
    const mitre = (o: number): [number, number] => {
      if (o < 0 || o >= out.length || out[o].bridge !== s.bridge) return n;
      const m = across(o);
      const [x, z] = [n[0] + m[0], n[1] + m[1]];
      const l = Math.hypot(x, z);
      // (a hairpin's mitre would run off to nowhere: held to half as long again)
      const cos = Math.max(0.67, (x * n[0] + z * n[1]) / (l || 1));
      return l < 1e-6 ? n : [x / l / cos, z / l / cos];
    };
    s.ma = mitre(k - 1);
    s.mb = mitre(k + 1);
    s.ends = (k === 0 || out[k - 1].bridge !== s.bridge ? 1 : 0) | (k === out.length - 1 || out[k + 1].bridge !== s.bridge ? 2 : 0);
    if (p.k === 'road') {
      s.cap = (k === 0 && p.cap?.[0] ? 1 : 0) | (k === out.length - 1 && p.cap?.[1] ? 2 : 0);
      const [ja, sa] = clear(s.at);
      const [jb, sb] = clear(s.at + Math.hypot(s.bx - s.ax, s.bz - s.az));
      s.ja = ja;
      s.jb = jb;
      s.stop = sa || sb;
      if (p.one) s.one = true;
    }
  }
  return out;
}

/** The map's ways made buildable (pathsTidy.ts): each crossing's decks one
    bridge, and no pavement inside a roadway */
const tidy = (paths: RawPath[]): RawPath[] => dressRoads(settleBridges(clearRoadways(paths), groundAt));

const STRIPS: Strip[] = tidy(data.paths).flatMap(stripsOf);

const stripGrid = grid<Strip>(16);
const wideOf = (s: Strip) => s.half + (s.kerb ?? 0);
const fileStrip = (s: Strip) =>
  stripGrid.add(s, Math.min(s.ax, s.bx) - wideOf(s), Math.min(s.az, s.bz) - wideOf(s), Math.max(s.ax, s.bx) + wideOf(s), Math.max(s.az, s.bz) + wideOf(s));
for (const s of STRIPS) fileStrip(s);

/** Roads and paths from beyond the campus (outskirts.ts), walkable from now
    on: each one's strips, in the order given */
export function addPaths(raw: RawPath[], edge?: (x: number, z: number) => boolean): Strip[][] {
  // (a chunk's bridges come already made one by the world's builder: only
  // its pavements are moved out of its roadways, and its roads dressed.
  // `edge`: where the chunk cut a road that carries on in the next)
  return dressRoads(clearRoadways(raw), edge).map((p) => {
    const strips = stripsOf(p);
    for (const s of strips) fileStrip(s);
    return strips;
  });
}

/** …and taken back out, when their chunk is let go */
export function removePaths(strips: Strip[]) {
  for (const s of strips)
    stripGrid.remove(s, Math.min(s.ax, s.bx) - wideOf(s), Math.min(s.az, s.bz) - wideOf(s), Math.max(s.ax, s.bx) + wideOf(s), Math.max(s.az, s.bz) + wideOf(s));
}

/** Piers every 24 m along the bridges, wherever the deck is well above the
    ground; `along` is how far into the run of bridges this strip starts */
function piersOf(s: Strip, along: number) {
  const out: { x: number; z: number; y: number; ux: number; uz: number; w: number }[] = [];
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
  for (let d = (24 - (along % 24)) % 24; d < len; d += 24) {
    const t = d / len;
    const x = s.ax + (s.bx - s.ax) * t;
    const z = s.az + (s.bz - s.az) * t;
    const y = s.ya + (s.yb - s.ya) * t;
    if (y - groundAt(x, z) < 3.5) continue;
    out.push({ x, z, y, ux: (s.bx - s.ax) / len, uz: (s.bz - s.az) / len, w: s.road ? s.half * 1.4 : 0.8 });
  }
  return out;
}

function piersFor(strips: Strip[]) {
  const out: ReturnType<typeof piersOf> = [];
  let along = 0;
  for (const s of strips) {
    if (!s.bridge || s.hung) continue;
    out.push(...piersOf(s, along));
    along += Math.hypot(s.bx - s.ax, s.bz - s.az);
  }
  return out;
}

const PIERS = piersFor(STRIPS);

export type PathPalette = { road: THREE.Color; walk: THREE.Color; deck: THREE.Color };

/** How many pieces a road's rounded end is made of */
const CAP = 8;

/** Kinds of surface in a ribbon's `aPath` attribute */
export const PATH_KIND = { walk: 0, road: 1, deck: 2 } as const;

/** The surfaces of roads, paths and bridge decks, as ribbons, with a kerb
    down each side of the ones on the ground. Each vertex carries `aPath`:
    metres across from the middle (signed), metres along its path, the
    half-width, and the kind, so a shader can score slabs, wear the lanes and
    bank the snow. */
export function pathGeometry(palette: PathPalette, strips: Strip[] = STRIPS, origin: [number, number] = [0, 0]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const att: number[] = [];
  /** how far from a crossing (m), and whether it's one carriageway of two */
  const road: number[] = [];
  // shared corners: the same triangles in the same order as before, but each
  // corner sent once (a third fewer vertices in the biggest mesh there is)
  const idx: number[] = [];
  let n = 0;
  // roads first, then walks on top of them where they cross
  const ordered = [...strips].sort((a, b) => Number(b.road) - Number(a.road));
  const kerbs: { s: Strip; side: number; c: THREE.Color; kind: number; nx: number; nz: number; len: number }[] = [];
  for (const s of ordered) {
    // (a road's bridge is a road: asphalt and paint, as the street either side of it)
    const c = s.road ? palette.road : s.bridge ? palette.deck : palette.walk;
    const kind = s.road ? PATH_KIND.road : s.bridge ? PATH_KIND.deck : PATH_KIND.walk;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
    const nx = -(s.bz - s.az) / len;
    const nz = (s.bx - s.ax) / len;
    const a = s.at;
    const b = s.at + len;
    const h = s.half;
    // (its corners are its neighbours' corners: mitred, where it has neighbours)
    const [max, maz] = s.ma ?? [nx, nz];
    const [mbx, mbz] = s.mb ?? [nx, nz];
    // (one cut at a chunk's edge, where the next chunk has the rest of it, reaches a finger's
    // breadth over: rounded each on its own side, the two left a hairline across the street)
    const [ta, tb] = [s.road && !s.bridge && (s.ends ?? 0) & 1 && !((s.cap ?? 0) & 1) ? 0.06 : 0, s.road && !s.bridge && (s.ends ?? 0) & 2 && !((s.cap ?? 0) & 2) ? 0.06 : 0];
    const [ux, uz] = [(s.bx - s.ax) / len, (s.bz - s.az) / len];
    const [ax, az, bx, bz] = [s.ax - ux * ta, s.az - uz * ta, s.bx + ux * tb, s.bz + uz * tb];
    // corners 0 (a, +side), 1 (b, −side), 2 (a, −side), 3 (b, +side)
    pos.push(ax + max * h, s.ya, az + maz * h, bx - mbx * h, s.yb, bz - mbz * h, ax - max * h, s.ya, az - maz * h, bx + mbx * h, s.yb, bz + mbz * h);
    // (across a slope the ground rises past the road's middle on the uphill side, and bit ragged
    // pieces out of its edge: there the edge comes up with it. Never down: the kerb covers that.)
    if (!s.bridge) for (let k = pos.length - 12; k < pos.length; k += 3) pos[k + 1] = Math.max(pos[k + 1], groundAt(pos[k], pos[k + 2]) + 0.1);
    // (two streets that cross, at the very same height, shimmer from up in the air: the one that
    // runs up the map goes under the one across it, by less than you'd notice)
    if (s.road && !s.bridge && Math.abs(s.bz - s.az) > Math.abs(s.bx - s.ax)) for (let k = pos.length - 12; k < pos.length; k += 3) pos[k + 1] -= 0.014;
    att.push(h, a, h, kind, -h, b, h, kind, -h, a, h, kind, h, b, h, kind);
    const [ja, jb, one] = [s.ja ?? 99, s.jb ?? 99, (s.one ? 1 : 0) + (s.stop ? 2 : 0)];
    road.push(ja, one, jb, one, ja, one, jb, one);
    idx.push(n, n + 1, n + 2, n, n + 3, n + 1);
    n += 4;
    // the face's normal (the hill tilts it along the strip)
    const rise = (s.yb - s.ya) / len;
    const fn = new THREE.Vector3(-(s.bx - s.ax) / len * rise, 1, -(s.bz - s.az) / len * rise).normalize();
    for (let k = 0; k < 4; k++) {
      col.push(c.r, c.g, c.b);
      nor.push(fn.x, fn.y, fn.z);
    }
    // an end rounded off: half a disc of plain asphalt, which fills the corner where roads meet at an angle
    if (!s.bridge && s.cap)
      for (const e of [1, 2]) {
        if (!(s.cap & e)) continue;
        // (a finger's breadth under the road: whatever road it meets there lies over it, paint and all)
        const [x, y, z, along] = e === 1 ? [s.ax, s.ya - 0.02, s.az, a] : [s.bx, s.yb - 0.02, s.bz, b];
        // (from the +side round the outside of the end to the −side)
        const [ux, uz] = e === 1 ? [-(s.bx - s.ax) / len, -(s.bz - s.az) / len] : [(s.bx - s.ax) / len, (s.bz - s.az) / len];
        const turn = e === 1 ? 1 : -1;
        const centre = n++;
        pos.push(x, y, z);
        att.push(0, along, h, kind);
        road.push(-1, one);
        col.push(c.r, c.g, c.b);
        nor.push(0, 1, 0);
        for (let k = 0; k <= CAP; k++) {
          const t = (k / CAP) * Math.PI;
          // (cos along the +side's way across, sin out past the end)
          const [dx, dz] = [nx * Math.cos(t) + ux * Math.sin(t), nz * Math.cos(t) + uz * Math.sin(t)];
          pos.push(x + dx * h, y, z + dz * h);
          att.push(0, along, h, kind);
          road.push(-1, one);
          col.push(c.r, c.g, c.b);
          nor.push(0, 1, 0);
          if (k) idx.push(...(turn > 0 ? [centre, n - 1, n] : [centre, n, n - 1]));
          n++;
        }
      }
    if (!s.bridge) for (const side of [1, -1]) kerbs.push({ s, side, c, kind, nx: nx * side, nz: nz * side, len });
  }
  // the kerbs: a face from each edge down into the ground, facing out
  for (const { s, side, c, kind, nx, nz, len } of kerbs) {
    const [max, maz] = s.ma ?? [nx * side, nz * side];
    const [mbx, mbz] = s.mb ?? [nx * side, nz * side];
    const A = [s.ax + max * side * s.half, s.ya, s.az + maz * side * s.half];
    const B = [s.bx + mbx * side * s.half, s.yb, s.bz + mbz * side * s.half];
    // (the edge's height is the ribbon's there)
    A[1] = Math.max(A[1], groundAt(A[0], A[2]) + 0.1);
    B[1] = Math.max(B[1], groundAt(B[0], B[2]) + 0.1);
    const drop = s.road ? 0.3 : 0.38;
    const A0 = [A[0], A[1] - drop, A[2]];
    const B0 = [B[0], B[1] - drop, B[2]];
    // wound so the face looks outward (+n) from the strip
    const corners = [A, A0, B0, B];
    idx.push(...(side > 0 ? [n, n + 1, n + 2, n, n + 2, n + 3] : [n, n + 2, n + 1, n, n + 3, n + 2]));
    n += 4;
    // (a kerb face carries a negative half-width, and how far down it is
    // in the fraction of its kind)
    for (const p of corners) {
      pos.push(...p);
      const along = p === B || p === B0 ? s.at + len : s.at;
      att.push(side * s.half, along, -s.half, kind + (p === A0 || p === B0 ? 0.9 : 0));
      road.push(p === B || p === B0 ? (s.jb ?? 99) : (s.ja ?? 99), (s.one ? 1 : 0) + (s.stop ? 2 : 0));
      col.push(c.r, c.g, c.b);
      nor.push(nx, 0, nz);
    }
  }
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] -= origin[0];
    pos[i + 2] -= origin[1];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPath', new THREE.Float32BufferAttribute(att, 4));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 2));
  g.setIndex(idx);
  return g;
}

/** What holds the bridges up: under each deck a slab with a deeper girder
    down its middle, a parapet along its open edges, and piers with a
    crossbeam where it's well off the ground. The slab and the parapets are
    one piece from end to end (each strip's corners are the next's, as the
    ribbon's are), closed only at the bridge's ends: no slab ends showing
    through each other at every bend. */
export function bridgeGeometry(strips: Strip[] = STRIPS, origin: [number, number] = [0, 0]): THREE.BufferGeometry {
  const pos: number[] = [];
  type P = [number, number, number];
  const quad = (a: P, b: P, c: P, d: P) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  /** a beam from one cross-section to the next: each section runs from
      `l` to `r` across (m from the middle, along that end's mitre), between
      heights `lo` and `hi` below or above the deck there; `ends`: closed at a (1), at b (2) */
  const beam = (s: Strip, l: number, r: number, lo: number, hi: number, ends: number) => {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
    const n: [number, number] = [-(s.bz - s.az) / len, (s.bx - s.ax) / len];
    const [ma, mb] = [s.ma ?? n, s.mb ?? n];
    const at = (b: boolean, across: number, up: number): P => (b ? [s.bx + mb[0] * across, s.yb + up, s.bz + mb[1] * across] : [s.ax + ma[0] * across, s.ya + up, s.az + ma[1] * across]);
    // the +side face, the −side face, the top, the underside
    quad(at(false, l, hi), at(false, l, lo), at(true, l, lo), at(true, l, hi));
    quad(at(true, r, hi), at(true, r, lo), at(false, r, lo), at(false, r, hi));
    quad(at(false, l, hi), at(true, l, hi), at(true, r, hi), at(false, r, hi));
    quad(at(false, l, lo), at(false, r, lo), at(true, r, lo), at(true, l, lo));
    if (ends & 1) quad(at(false, r, hi), at(false, r, lo), at(false, l, lo), at(false, l, hi));
    if (ends & 2) quad(at(true, l, hi), at(true, l, lo), at(true, r, lo), at(true, r, hi));
  };
  /** an upright box, w across and t along the way (ux, uz), from y0 up to y1 */
  const post = (x: number, z: number, ux: number, uz: number, w: number, t: number, y0: number, y1: number) =>
    beam({ ax: x - (ux * t) / 2, az: z - (uz * t) / 2, bx: x + (ux * t) / 2, bz: z + (uz * t) / 2, half: w / 2, ya: y1, yb: y1, bridge: true, road: false, at: 0 }, w / 2, -w / 2, y0 - y1, 0, 3);
  for (const s of strips) {
    if (!s.bridge) continue;
    const h = s.half;
    const ends = s.ends ?? 3;
    // the slab the road lies on, its edge a fascia; under it, set in from the edges, the girder
    const slab = s.road ? 0.45 : 0.3;
    beam(s, h, -h, -slab, 0, ends);
    if (h > 1.6) beam(s, h * 0.62, -h * 0.62, s.road ? -1.35 : -0.75, -slab + 0.01, ends);
    for (const side of [1, -1]) {
      // (no parapet between a deck and its own footway, or across a crossing)
      if (!((s.rail ?? 3) & (side > 0 ? 1 : 2))) continue;
      // a road's is a concrete barrier, a footbridge's a slimmer wall
      const [w, up] = s.road ? [0.36, 0.95] : [0.2, 1.05];
      beam(s, side > 0 ? h : -(h - w), side > 0 ? h - w : -h, 0, up, ends);
    }
  }
  for (const p of strips === STRIPS ? PIERS : piersFor(strips)) {
    const g = groundAt(p.x, p.z) - 0.5;
    if (p.w < 1.2) {
      post(p.x, p.z, p.ux, p.uz, p.w, 0.8, g, p.y - 0.7);
      continue;
    }
    // a crossbeam under the girder, on a column (two under a wide deck)
    const cap = p.y - 1.3;
    post(p.x, p.z, p.ux, p.uz, p.w, 1.5, cap - 1.1, cap);
    const columns = p.w > 9 ? [-p.w * 0.27, p.w * 0.27] : [0];
    for (const o of columns) post(p.x - p.uz * o, p.z + p.ux * o, p.ux, p.uz, Math.min(2.2, p.w * 0.36), 1.1, g, cap - 1.1);
  }
  for (let k = 0; k < pos.length; k += 3) {
    pos[k] -= origin[0];
    pos[k + 2] -= origin[1];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Every road and walk as a line to follow (for the people, the traffic and
    the map): whether it's a road, its name if it has one, its half-width, whether it's a bridge, its points,
    and its points' raw decimetre keys (equal where two lines meet) */
export const ROUTE_LINES = data.paths.map((p) => ({
  road: p.k === 'road',
  name: p.n,
  half: p.w / 2,
  bridge: !!p.b,
  pts: points(p.p),
  keys: Array.from({ length: p.p.length / 2 }, (_, i) => `${p.p[i * 2]},${p.p[i * 2 + 1]}`),
}));

/** The ground's kinds as the map has them, for drawing one (campusMap.ts) */
export const AREAS = data.areas.map((a) => ({ kind: a.k, name: a.n, ring: points(a.p) }));

/* --- Car parks and plazas: crisp shapes on the ground ---------------------------- */

const LOTS = AREAS.filter((a) => a.kind === 'parking' || a.kind === 'plaza').map((a) => ({ k: a.kind, ring: a.ring }));
const LOT_LIFT = 0.08;
const lotGrid = grid<[number, number][]>(40);
for (const { ring } of LOTS) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  lotGrid.add(ring, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
}

/* --- Lawns: where the map has grass ---------------------------------------------- */

const lawnGrid = grid<[number, number][]>(40);
for (const a of data.areas) {
  if (a.k !== 'grass' && a.k !== 'field') continue;
  const ring = points(a.p);
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  lawnGrid.add(ring, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
}

/** Whether the map has grass here (the green of the ground mask, below):
    level open ground that isn't is paving, bare as it looks on the map */
export function onGrass(x: number, z: number): boolean {
  return !inPark(x, z, 0.5) && lawnGrid.at(x, z).some((ring) => inRing(x, z, ring));
}

export function lotGeometry(palette: { parking: THREE.Color; plaza: THREE.Color }): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  // each vertex's `aLot`: car park (0) or plaza (1); a plaza's paving
  // (0 concrete slabs, 1 brick pavers); and the way the lot runs (its
  // longest side), for the slab joints and the parking bays
  const att: number[] = [];
  for (const [n, a] of LOTS.entries()) {
    const c = palette[a.k as 'parking' | 'plaza'];
    let best = 0;
    let dir: [number, number] = [1, 0];
    a.ring.forEach(([x, z], i) => {
      const [x2, z2] = a.ring[(i + 1) % a.ring.length];
      const l = Math.hypot(x2 - x, z2 - z);
      if (l > best) [best, dir] = [l, [(x2 - x) / l, (z2 - z) / l]];
    });
    const kind = a.k === 'plaza' ? 1 : 0;
    const variant = kind && ((n * 2654435761) >>> 0) % 5 < 2 ? 1 : 0;
    const contour = a.ring.map(([x, z]) => new THREE.Vector2(x, z));
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const p = tri.map((k) => contour[k]);
      const cross = (p[1].x - p[0].x) * (p[2].y - p[0].y) - (p[1].y - p[0].y) * (p[2].x - p[0].x);
      for (const k of cross < 0 ? [0, 1, 2] : [0, 2, 1]) {
        pos.push(p[k].x, groundAt(p[k].x, p[k].y) + LOT_LIFT, p[k].y);
        col.push(c.r, c.g, c.b);
        att.push(kind, variant, dir[0], dir[1]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aLot', new THREE.Float32BufferAttribute(att, 4));
  g.computeVertexNormals();
  return g;
}

/* --- Where your feet go ------------------------------------------------------------- */

/** How high a step can be: onto a kerb, or the end of a bridge */
export const STEP = 0.7;

/** How far in from a deck's lip its parapet's inner face is, metres
    (bridgeGeometry stands the parapet on the last 24 cm) */
export const PARAPET = 0.24;
const RING = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);

/** Whether somewhere on a deck at height y is within `reach` of its lip: a
    drop of more than a step, that near. (With reach 0, whether it's over
    the lip itself.) */
export function overLip(x: number, z: number, y: number, reach: number): boolean {
  if (y - floorAt(x, z, y).y > 1.2) return true;
  if (reach <= 0) return false;
  for (const [cx, cz] of RING) if (y - floorAt(x + cx * reach, z + cz * reach, y).y > 1.2) return true;
  return false;
}

/** Whether a move on a deck from (fx, fz) to (x, z) runs into its parapet:
    `room` is how far whatever's moving sticks out. (Already in against
    it, as something put down there is, it can still move, short of over
    the lip.) */
export function lipStops(fx: number, fz: number, x: number, z: number, y: number, room: number): boolean {
  if (!overLip(x, z, y, PARAPET + room)) return false;
  return !overLip(fx, fz, y, PARAPET + room) || overLip(x, z, y, 0);
}

/** The floor under a point: the ground, or the path, car park or plaza laid
    on it, or a bridge deck no higher than a step above `y` (so you can walk
    under a bridge without being lifted onto it). `deck` says the floor is a
    bridge, with a drop beside it. */
export function floorAt(x: number, z: number, y = Infinity): { y: number; deck: boolean } {
  const ground = groundAt(x, z);
  let floor = ground;
  let deck = false;
  // (a pavement stops where another road's carriageway crosses it)
  let paved = -Infinity;
  let inRoad = false;
  // A strip's round ends lap over the next one: up a steep street that's the
  // road from half its width further up the hill, so they only count where
  // nothing's beside you (the outside of a bend). (The campus's own streets
  // keep them: everything on it is set down on the floor as it is.) On the
  // ground, on a bridge, and on the pavement:
  const hills = x < CORE.minX || x > CORE.maxX || z < CORE.minZ || z > CORE.maxZ;
  const ends = [-Infinity, -Infinity, -Infinity];
  const beside = [false, false, false];
  for (const s of stripGrid.at(x, z)) {
    const { d, t } = toSegment(x, z, s.ax, s.az, s.bx, s.bz);
    const top = s.ya + (s.yb - s.ya) * t;
    const end = hills && (t <= 0 || t >= 1);
    if (d > s.half) {
      if (!s.kerb || d >= s.half + s.kerb) continue;
      const up = pavementTop(top, ground, (d - s.half) / s.kerb);
      if (end) ends[2] = Math.max(ends[2], up);
      else {
        paved = Math.max(paved, up);
        beside[2] = true;
      }
      continue;
    }
    if (s.road && !s.bridge) inRoad = true;
    if (s.bridge && top > y + STEP) continue;
    const k = s.bridge ? 1 : 0;
    if (end) {
      ends[k] = Math.max(ends[k], top);
      continue;
    }
    beside[k] = true;
    if (top <= floor) continue;
    floor = top;
    deck = s.bridge && top > ground + 1;
  }
  for (const k of [0, 1])
    if (!beside[k] && ends[k] > floor) {
      floor = ends[k];
      deck = k === 1 && floor > ground + 1;
    }
  if (!beside[2]) paved = ends[2];
  if (!inRoad && paved > floor) floor = paved;
  if (floor < ground + LOT_LIFT && lotGrid.at(x, z).some((ring) => inRing(x, z, ring))) floor = ground + LOT_LIFT;
  // a stand's tier, if it's no more than a step up (blocks.ts)
  const tier = blockTop(x, z);
  if (tier > floor && tier <= y + STEP) {
    floor = tier;
    deck = false;
  }
  return { y: floor, deck };
}

/** The highest roof under a point no higher than a step above `y`, or −∞ */
export function roofAt(x: number, z: number, y = Infinity): number {
  let best = -Infinity;
  for (const b of buildingGrid.at(x, z)) {
    if (b.eave > y + STEP || !contains(b, x, z)) continue;
    const top = topOf(b, x, z);
    if (top <= y + STEP && top > best) best = top;
  }
  return best;
}

/** How high the bed is under the water at a place, or null where it's dry (water.ts) */
let bedUnder: ((x: number, z: number) => number | null) | null = null;
export const setSea = (at: typeof bedUnder) => {
  bedUnder = at;
};

/** What you'd stand on: the floor (floorAt), or a roof you've landed on */
export function standAt(x: number, z: number, y = Infinity): { y: number; deck: boolean; roof: boolean } {
  const f = floorAt(x, z, y);
  // (in the water it's the bed of it, however shallow the map has it: a pier or a bridge over it is still a floor)
  const bed = bedUnder && !f.deck ? bedUnder(x, z) : null;
  if (bed !== null && f.y > bed && f.y < bed + 7.2 && f.y <= groundAt(x, z) + 0.4) f.y = bed;
  const r = roofAt(x, z, y);
  return r > f.y ? { y: r, deck: false, roof: true } : { y: f.y, deck: f.deck, roof: false };
}

/* --- Trees ---------------------------------------------------------------------- */

/** [x, z, scale] for every tree, mapped ones and the woods' */
export const TREES: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  const add = (flat: number[], big: boolean) => {
    for (let i = 0; i < flat.length; i += 2) {
      const s = (big ? 1.05 : 0.85) + ((((i * 2654435761) >>> 0) % 1000) / 1000) * 0.55;
      out.push([flat[i] / 10, flat[i + 1] / 10, s]);
    }
  };
  add(data.trees, false);
  add(data.woodTrees, true);
  return out;
})();

/* --- Landmarks and the Fence ---------------------------------------------------- */

export const LANDMARKS = data.landmarks;
export const FENCE = data.fence ? points(data.fence) : null;
export const FENCE_CENTRE: [number, number] | null = FENCE
  ? [FENCE.reduce((a, p) => a + p[0], 0) / FENCE.length, FENCE.reduce((a, p) => a + p[1], 0) / FENCE.length]
  : null;

/* --- What you bump into ------------------------------------------------------------ */

/** Round things in the way: trunks, lamp posts, statues, piers, the Fence.
    Each is as wide as what's drawn and stands from the ground to its top, so
    you can jetpack over a tree or a lamp and only the trunk stops you.
    Trees, lamps and the Fence can be smashed (see `smash`). */
export type Breakable = 'tree' | 'lamp' | 'fence';
export type Post = { x: number; z: number; r: number; top: number; kind: Breakable | 'pier' | 'statue'; id: number; broken: boolean };
const postGrid = grid<Post>(8);
const breakable: Record<Breakable, Post[][]> = { tree: [], lamp: [], fence: [] };
export function addPost(x: number, z: number, r: number, height: number, kind: Post['kind'], id = 0) {
  const p: Post = { x, z, r, top: groundAt(x, z) + height, kind, id, broken: false };
  postGrid.add(p, x - r, z - r, x + r, z + r);
  if (kind === 'tree' || kind === 'lamp' || kind === 'fence') (breakable[kind][id] ??= []).push(p);
}

/** The trunk (materials.ts trunkGeometry) tapers from 0.27 to 0.15 over its
    3.6 m, eight-sided, scaled by the tree's size: this is its radius about a
    metre up, where you'd walk into it. The crown starts at about 3.4. */
export const trunkRadius = (s: number) => 0.27 * s - 0.04;
TREES.forEach(([x, z, s], i) => addPost(x, z, trunkRadius(s), 3.4 * s, 'tree', i));
for (const p of PIERS) addPost(p.x, p.z, Math.max(0.5, p.w / 2), p.y - 1 - groundAt(p.x, p.z), 'pier');
for (const b of BUILDINGS) for (const [x, z] of b.loggia?.pillars ?? []) addPost(x, z, PILLAR * 0.6, b.bottom - groundAt(x, z), 'pier');
// the goalposts, hoops and net posts on the playing fields (Sports.tsx draws them)
for (const p of PITCHES) {
  for (const q of pitchPosts(p)) {
    const [x, z] = pitchWorld(p, q.u, q.v);
    addPost(x, z, q.r, q.height, 'pier');
  }
}
for (const l of LANDMARKS) {
  if (l.n === 'Scotty') addPost(l.x, l.z, 0.9, 2, 'statue');
  if (l.n === 'Walking to the Sky') {
    // the pole where it meets the ground, and the three looking up at it
    addPost(l.x, l.z, SKY.radius + 0.05, Infinity, 'statue');
    for (const w of WATCHERS) addPost(l.x + w.dx, l.z + w.dz, WATCHER_RADIUS * w.scale + 0.05, 1.8 * w.scale, 'statue');
  }
}

/** The Fence in sections of up to 4 m, each of which can be knocked down on
    its own: [ax, az, bx, bz] */
export const FENCE_PIECES: [number, number, number, number][] = [];
if (FENCE) {
  for (let i = 1; i < FENCE.length; i++) {
    const [ax, az] = FENCE[i - 1];
    const [bx, bz] = FENCE[i];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
    for (let k = 0; k < n; k++)
      FENCE_PIECES.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, ax + ((bx - ax) * (k + 1)) / n, az + ((bz - az) * (k + 1)) / n]);
  }
  FENCE_PIECES.forEach(([ax, az, bx, bz], id) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3);
    for (let k = 0; k <= n; k++) addPost(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 0.27, 1.6, 'fence', id);
  });
}

/** Whether a body can stand here with its feet at height y: no building in
    the way (a skybridge overhead is fine) within radius r, and no post within
    `slim` (a body is slimmer than the room it needs from a wall, so it can
    brush past a trunk). A negative `slim` leaves the posts out. */
export function isFree(x: number, z: number, r = 0.45, y = groundAt(x, z), slim = r): boolean {
  return clearOfBuildings(x, z, r, y) && (slim < 0 || !postAt(x, z, slim, y));
}

export function clearOfBuildings(x: number, z: number, r: number, y: number): boolean {
  if (!Number.isFinite(x + z + r + y)) return false;
  // (as far as anyone can go: the campus, and whatever regions there's ground for beyond it)
  if (!within(BOUNDS, x, z, 5) && !REGIONS.some((r) => within(r, x, z, 5))) return false;
  for (let a = -1; a < 8; a++) {
    const px = a < 0 ? x : x + Math.cos((a / 8) * Math.PI * 2) * r;
    const pz = a < 0 ? z : z + Math.sin((a / 8) * Math.PI * 2) * r;
    if (buildingGrid.at(px, pz).some((b) => b.bottom < y + 2 && contains(b, px, pz) && topOf(b, px, pz) > y + 0.5)) return false;
    if (blockTop(px, pz) > y + 0.5) return false;
  }
  return true;
}

/** The post a body of radius r with its feet at y overlaps, if any */
export function postAt(x: number, z: number, r: number, y: number): Post | null {
  for (const p of postGrid.around(x, z, r)) {
    if (!p.broken && p.top > y + 0.15 && Math.hypot(p.x - x, p.z - z) < p.r + r) return p;
  }
  return null;
}

/** The posts still standing within `reach` of a point, into `out` */
export function postsNear(x: number, z: number, reach: number, out: Post[]): Post[] {
  out.length = 0;
  for (const p of postGrid.around(x, z, reach)) if (!p.broken && Math.hypot(p.x - x, p.z - z) < reach + p.r && !out.includes(p)) out.push(p);
  return out;
}

/** How far to move a body of radius r (feet at y) to step it clear of the
    posts it overlaps, or null if it overlaps none */
export function outOfPosts(x: number, z: number, r: number, y: number): [number, number] | null {
  let dx = 0;
  let dz = 0;
  let hit = false;
  for (const p of new Set(postGrid.around(x, z, r))) {
    if (p.broken || p.top <= y + 0.15) continue;
    const ox = x - p.x;
    const oz = z - p.z;
    const d = Math.hypot(ox, oz);
    const need = p.r + r - d;
    if (need <= 0) continue;
    hit = true;
    if (d < 1e-4) dx += need + 0.01;
    else {
      dx += (ox / d) * (need + 0.01);
      dz += (oz / d) * (need + 0.01);
    }
  }
  return hit ? [dx, dz] : null;
}

/* --- Knocking things down ------------------------------------------------------- */

/** How fast you have to be going to knock down a tree, a lamp or the Fence */
export const SMASH_SPEED = 9.5;
/** Seconds until what you knocked down grows (or is put) back */
const REGROW = 45;
const G = 9.81;

/** Something knocked down. 'hit': just struck (a trunk snaps near the
    ground, a lamp post is knocked off its base, the Fence splinters);
    'land': a tree or lamp that toppled has hit the ground. (x, y, z) is
    where: the impact, or the crown or lantern as it lands; (vx, vz) how
    fast it was going. */
export type Smash = { kind: Breakable; id: number; phase: 'hit' | 'land'; x: number; y: number; z: number; vx: number; vz: number };

/** A tree or a lamp falling over: toppling the way (ux, uz), `angle`
    radians from upright and turning at `spin` rad/s */
export type Fall = { ux: number; uz: number; angle: number; spin: number };

/** A trunk snaps this far up (× the tree's size), leaving a stump */
export const STUMP = 0.32;
/** The middle of a tree's crown, above the ground (× size) */
export const CROWN_Y = 5.4;
/** A lamp post's height */
export const LAMP_H = 4.7;

/** What's down and since when, what's just come back and since when (scene
    seconds), what's still toppling, and the smashes the shards haven't flown
    from yet. `version` goes up whenever what's down or back changes. */
export const damage = {
  version: 0,
  now: 0,
  down: { tree: new Map<number, number>(), lamp: new Map<number, number>(), fence: new Map<number, number>() },
  back: { tree: new Map<number, number>(), lamp: new Map<number, number>(), fence: new Map<number, number>() },
  falling: { tree: new Map<number, Fall>(), lamp: new Map<number, Fall>() },
  events: [] as Smash[],
};

/** Knock a post's tree, lamp or piece of Fence down, hit at (vx, vz) m/s.
    A tree or a lamp topples the way it was hit (and shatters when it lands);
    the Fence splinters at once. False if it can't be knocked down (or
    already is). */
export function smash(p: Post, vx: number, vz: number): boolean {
  if (p.broken || (p.kind !== 'tree' && p.kind !== 'lamp' && p.kind !== 'fence')) return false;
  for (const q of breakable[p.kind][p.id]) q.broken = true;
  damage.down[p.kind].set(p.id, damage.now);
  damage.back[p.kind].delete(p.id);
  const g = groundAt(p.x, p.z);
  damage.events.push({ kind: p.kind, id: p.id, phase: 'hit', x: p.x, y: g + (p.kind === 'fence' ? 0.8 : 0.6), z: p.z, vx, vz });
  sfx(p.kind === 'tree' ? 'treeHit' : p.kind === 'lamp' ? 'lampHit' : 'fenceHit', p.x, g + 1, p.z, Math.hypot(vx, vz) / SMASH_SPEED);
  if (p.kind !== 'fence') {
    const speed = Math.hypot(vx, vz) || 1;
    // a shove at the bottom sets the top turning; a tree's crown is heavy, so slowly
    const spin = p.kind === 'tree' ? 0.12 + speed * 0.028 : 0.3 + speed * 0.06;
    damage.falling[p.kind].set(p.id, { ux: vx / speed, uz: vz / speed, angle: 0.02, spin });
  }
  damage.version++;
  return true;
}

/** Where a toppling tree's crown middle (or a lamp's lantern) is now */
export function fallTip(kind: 'tree' | 'lamp', id: number, f: Fall): [number, number, number] {
  const [x, z, s] = kind === 'tree' ? TREES[id] : [...LAMPS[id], 1];
  const pivot = kind === 'tree' ? STUMP * s : 0;
  const reach = kind === 'tree' ? (CROWN_Y - STUMP) * s : LAMP_H - 0.45;
  const out = Math.sin(f.angle) * reach;
  return [x + f.ux * out, groundAt(x, z) + pivot + Math.cos(f.angle) * reach, z + f.uz * out];
}

/** The clock for the damage: topples what's falling (a pendulum upside
    down: a tree's weight is in its crown, a lamp's all along the post),
    and puts back what's been down a while, unless something's standing
    where it would go (`blocked`, given a point and a radius). */
export function tickDamage(now: number, dt: number, blocked: (x: number, z: number, r: number) => boolean) {
  damage.now = now;
  for (const kind of ['tree', 'lamp'] as const) {
    for (const [id, f] of damage.falling[kind]) {
      const s = kind === 'tree' ? TREES[id][2] : 1;
      const k = kind === 'tree' ? G / ((CROWN_Y - STUMP) * s) : (1.5 * G) / LAMP_H;
      f.spin += k * Math.sin(f.angle) * dt;
      f.angle += f.spin * dt;
      const [x, y, z] = fallTip(kind, id, f);
      // a crown is about 2 m deep below its middle; a lantern a hand's width
      const touch = kind === 'tree' ? 1.9 * s : 0.25;
      if (y - groundAt(x, z) > touch && f.angle < Math.PI / 2) continue;
      const reach = kind === 'tree' ? (CROWN_Y - STUMP) * s : LAMP_H;
      const v = f.spin * reach;
      damage.events.push({ kind, id, phase: 'land', x, y, z, vx: f.ux * v, vz: f.uz * v });
      sfx(kind === 'tree' ? 'treeLand' : 'lampLand', x, y, z, kind === 'tree' ? TREES[id][2] : 1);
      damage.falling[kind].delete(id);
      damage.version++;
    }
  }
  for (const kind of ['tree', 'lamp', 'fence'] as const) {
    for (const [id, since] of damage.down[kind]) {
      if (now - since < REGROW || (kind !== 'fence' && damage.falling[kind].has(id))) continue;
      const posts = breakable[kind][id];
      if (posts.some((p) => blocked(p.x, p.z, p.r + 0.6))) continue;
      for (const q of posts) q.broken = false;
      damage.down[kind].delete(id);
      damage.back[kind].set(id, now);
      damage.version++;
    }
  }
}

const treeGrid = grid<number>(8);
TREES.forEach(([x, z], i) => treeGrid.add(i, x, z, x, z));

/** Where a snowball at a point hits a tree: its trunk (with the way the bark
    faces) or its leafy crown, or null */
export function treeHit(x: number, y: number, z: number): { trunk: boolean; x: number; z: number; nx: number; nz: number } | null {
  for (const i of treeGrid.around(x, z, 5)) {
    if (damage.down.tree.has(i)) continue;
    const [tx, tz, s] = TREES[i];
    const dx = x - tx;
    const dz = z - tz;
    const h = y - groundAt(tx, tz);
    if (h < 0 || h > 8.6 * s) continue;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d;
    const nz = dz / d;
    // where on the bark it is (the trunk tapers as it rises)
    const r = 0.27 * s - (0.12 * Math.min(h, 3.6 * s)) / 3.6;
    if (h < 3.6 * s && d < r + 0.06) return { trunk: true, x: tx + nx * r, z: tz + nz * r, nx, nz };
    // the crown: about 2.5 m (× size) out from its middle, flatter underneath
    const cy = (h - 5.4 * s) / (h < 5.4 * s ? 0.72 : 0.92);
    if (Math.hypot(dx, cy, dz) < 2.5 * s) return { trunk: false, x, z, nx, nz };
  }
  return null;
}

/* --- Street lamps along the footpaths ---------------------------------------------- */

/** [x, z] for a lamp post every 30 m or so along the walks, at the path's
    edge, never in a building and never crowding another lamp */
export const LAMPS: [number, number][] = (() => {
  const out: [number, number][] = [];
  const taken = new Set<string>();
  const near = (x: number, z: number) => {
    const cx = Math.floor(x / 16);
    const cz = Math.floor(z / 16);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (taken.has(`${cx + i},${cz + j}`)) return true;
    return false;
  };
  for (const p of data.paths) {
    if (p.k !== 'walk' || p.b) continue;
    const pts = points(p.p);
    let carry = 6;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      let d = carry;
      for (; d < len; d += 30) {
        const off = p.w / 2 + 0.75;
        const x = ax + ux * d - uz * off;
        const z = az + uz * d + ux * off;
        if (near(x, z) || !isFree(x, z, 0.6)) continue;
        taken.add(`${Math.floor(x / 16)},${Math.floor(z / 16)}`);
        out.push([x, z]);
      }
      carry = d - len;
    }
  }
  return out;
})();
LAMPS.forEach(([x, z], i) => addPost(x, z, 0.14, 4.7, 'lamp', i));

/* --- The chess table ------------------------------------------------------------------ */

/** A stone chess table on the Cut, a short walk from the Fence: the nearest
    level patch of lawn with room all round (no path, trunk, lamp or wall
    within a few metres), its two seats on the line to the Fence */
export const CHESS_TABLE: { x: number; z: number; yaw: number } | null = (() => {
  if (!FENCE_CENTRE) return null;
  const [cx, cz] = FENCE_CENTRE;
  for (let r = 10; r <= 60; r += 1.5)
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!isFree(x, z, 2.6)) continue;
      const g = groundAt(x, z);
      let lawn = true;
      for (let j = 0; j < 12 && lawn; j++) {
        const b = (j / 12) * Math.PI * 2;
        for (const d of [1, 2, 3.2]) {
          const px = x + Math.cos(b) * d;
          const pz = z + Math.sin(b) * d;
          if (floorAt(px, pz).y - groundAt(px, pz) > 0.02 || Math.abs(groundAt(px, pz) - g) > 0.3) {
            lawn = false;
            break;
          }
        }
      }
      if (lawn) return { x, z, yaw: Math.atan2(cx - x, cz - z) };
    }
  return null;
})();
/** How far each seat is from the table's middle, along its axis: the
    visitor's at +1, the one who's always sat there at −1 */
export const CHESS_SEAT = 0.8;
/** The table top's radius (m) */
export const CHESS_TOP = 0.5;
if (CHESS_TABLE) {
  const { x, z, yaw } = CHESS_TABLE;
  addPost(x, z, CHESS_TOP + 0.02, 0.78, 'pier');
  // and its two seats
  for (const s of [-1, 1]) addPost(x + Math.sin(yaw) * CHESS_SEAT * s, z + Math.cos(yaw) * CHESS_SEAT * s, 0.22, 0.46, 'pier');
}

/* --- Spring Carnival: the booths' walls and the Ferris wheel's feet ------------------- */

for (const b of BOOTHS) {
  // a post every half metre round each booth's walls
  const corners = boothCorners(b);
  corners.forEach(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % 4];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5);
    for (let k = 0; k < n; k++) addPost(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 0.3, 7.5, 'pier');
  });
}
for (const sx of [-1, 1])
  for (const sz of [-1, 1]) {
    const [x, z] = wheelPoint(sx * WHEEL.width, sz * WHEEL.legs);
    addPost(x, z, 0.35, WHEEL.axle, 'pier');
  }
// and its boarding deck, a step up off the lawn (ferris.ts lets you on from it)
{
  const [x, z] = wheelPoint(0, -WHEEL_DECK.across / 2);
  const c = Math.cos(WHEEL.yaw);
  const s = Math.sin(WHEEL.yaw);
  addBlock({ x, z, ux: c, uz: -s, bx: s, bz: c, half: WHEEL_DECK.along / 2, depth: WHEEL_DECK.across, rows: 1, rise: WHEEL_DECK.height, base: groundAt(WHEEL.x, WHEEL.z) });
}


/* --- The ground mask ----------------------------------------------------------------- */

let mask: { texture: THREE.DataTexture; origin: THREE.Vector2; size: THREE.Vector2 } | null = null;

/** The map painted at a metre a pixel: R, grass may grow; G, lawn colour;
    B, woods. Lawns light R and G; paths, plazas, car parks, water and
    buildings on the ground take R away again. Built once. */
export function groundMask() {
  if (mask) return mask;
  const w = Math.ceil(BOUNDS.maxX - BOUNDS.minX);
  const h = Math.ceil(BOUNDS.maxZ - BOUNDS.minZ);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  g.setTransform(1, 0, 0, 1, -BOUNDS.minX, -BOUNDS.minZ);
  const fillRing = (ring: [number, number][]) => {
    g.beginPath();
    ring.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    g.closePath();
    g.fill();
  };
  const areas = data.areas.map((a) => ({ k: a.k, ring: points(a.p) }));
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = 'rgb(255,255,0)';
  for (const a of areas) if (a.k === 'grass' || a.k === 'field') fillRing(a.ring);
  // round the houses and halls out beyond the campus's own quads, a garden:
  // the map draws few lawns there, and without them those streets are bare
  // paving from wall to wall (the campus itself is left as the map has it)
  g.strokeStyle = 'rgb(255,255,0)';
  g.lineJoin = 'round';
  g.lineWidth = 13;
  for (const b of BUILDINGS) {
    if ((b.style !== 'house' && b.style !== 'plain') || b.bottom - b.base > 2) continue;
    const [x, z] = b.centre;
    if (z > -165 && z < 340 && Math.abs(x) < 470) continue;
    g.beginPath();
    b.ring.forEach(([px, pz], i) => (i ? g.lineTo(px, pz) : g.moveTo(px, pz)));
    g.closePath();
    g.stroke();
  }
  g.fillStyle = 'rgb(0,0,255)';
  for (const a of areas) if (a.k === 'wood') fillRing(a.ring);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = g.strokeStyle = 'rgb(0,255,255)';
  for (const a of areas) if (a.k === 'parking' || a.k === 'plaza' || a.k === 'water') fillRing(a.ring);
  for (const b of BUILDINGS) if (b.bottom - b.base < 2) fillRing(b.ring);
  // no grass through the pitches' paint, the track, or a diamond's dirt
  const diamonds: [number, number][][] = [];
  for (const p of PITCHES) {
    if (p.kind === 'baseball') {
      // the dirt (Sports.tsx paints the same), but the grass inside the
      // base paths grows
      const base = baseFor(p);
      const home = -p.len / 2 + 6;
      const d = base / Math.SQRT2;
      const [mx, mz] = pitchWorld(p, home + base * 0.7, 0);
      g.beginPath();
      g.arc(mx, mz, base * 1.05, 0, Math.PI * 2);
      g.fill();
      diamonds.push(
        [
          [home + 2.6, 0],
          [home + d, -d + 1.6],
          [home + 2 * d - 2.6, 0],
          [home + d, d - 1.6],
        ].map(([u, v]) => pitchWorld(p, u, v)),
      );
      continue;
    }
    if (TRACK && Math.hypot(TRACK.x - p.x, TRACK.z - p.z) < 1) {
      // the turf inside the track only reaches its inside edge
      fillRing(trackLoop(TRACK, 0).map(({ x, z }) => [x, z]));
      continue;
    }
    const hu = p.len / 2 + p.run[0];
    const hv = p.wid / 2 + p.run[1];
    fillRing(
      [
        [hu, hv],
        [hu, -hv],
        [-hu, -hv],
        [-hu, hv],
      ].map(([u, v]) => pitchWorld(p, u, v)),
    );
  }
  // nor through the skate park
  fillRing([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [parkX(u * (PARK.hu + 0.35), v * (PARK.hv + 0.35)), parkZ(u * (PARK.hu + 0.35), v * (PARK.hv + 0.35))]));
  if (TRACK) {
    g.lineWidth = TRACK.lanes * TRACK.lane + 1.2;
    g.beginPath();
    for (const { x, z } of trackLoop(TRACK, (TRACK.lanes * TRACK.lane) / 2)) g.lineTo(x, z);
    g.closePath();
    g.stroke();
  }
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = 'rgb(255,0,0)';
  for (const ring of diamonds) fillRing(ring);
  g.globalCompositeOperation = 'multiply';
  g.lineCap = g.lineJoin = 'round';
  for (const s of STRIPS) {
    if (s.bridge) continue;
    g.lineWidth = s.half * 2 + 0.9;
    g.beginPath();
    g.moveTo(s.ax, s.az);
    g.lineTo(s.bx, s.bz);
    g.stroke();
  }
  const pixels = new Uint8Array(g.getImageData(0, 0, w, h).data);
  // A: what's beside the ground, for its shader. Above a half, nearness to a
  // path, a car park or a plaza (where snow is banked and lawns are worn);
  // below, the foot of a tree or a wall (where snow lies thin). Painted in
  // soft rings, red for the edges and green for the feet, then folded in.
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  g.setTransform(1, 0, 0, 1, -BOUNDS.minX, -BOUNDS.minZ);
  g.globalCompositeOperation = 'lighter';
  const lots = areas.filter((a) => a.k === 'parking' || a.k === 'plaza');
  for (const [extra, shade] of [
    [5.5, 40],
    [3.4, 40],
    [1.6, 60],
  ] as const) {
    g.strokeStyle = `rgb(${shade},0,0)`;
    for (const s of STRIPS) {
      if (s.bridge) continue;
      g.lineWidth = s.half * 2 + extra;
      g.beginPath();
      g.moveTo(s.ax, s.az);
      g.lineTo(s.bx, s.bz);
      g.stroke();
    }
    g.lineWidth = extra;
    for (const a of lots) {
      g.beginPath();
      a.ring.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.closePath();
      g.stroke();
    }
  }
  for (const [x, z, s] of TREES) {
    for (const [r, shade] of [
      [2.6, 60],
      [1.5, 90],
    ] as const) {
      g.fillStyle = `rgb(0,${shade},0)`;
      g.beginPath();
      g.arc(x, z, r * s, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.strokeStyle = 'rgb(0,70,0)';
  g.lineWidth = 2.4;
  for (const b of BUILDINGS) {
    if (b.bottom - b.base > 2) continue;
    g.beginPath();
    b.ring.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    g.closePath();
    g.stroke();
  }
  const near = g.getImageData(0, 0, w, h).data;
  for (let i = 0; i < w * h; i++) pixels[i * 4 + 3] = Math.max(0, Math.min(255, 128 + near[i * 4] - near[i * 4 + 1]));
  const texture = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  mask = { texture, origin: new THREE.Vector2(BOUNDS.minX, BOUNDS.minZ), size: new THREE.Vector2(w, h) };
  return mask;
}

/* --- Names and views -------------------------------------------------------------------- */

/** The named building or landmark nearest a point, within reach */
export function placeNear(x: number, z: number): string | null {
  if (inPark(x, z, 3)) return PARK_NAME;
  let best: string | null = null;
  let bestD = 28;
  for (const l of LANDMARKS) {
    const d = Math.hypot(l.x - x, l.z - z);
    if (d < bestD) {
      bestD = d;
      best = l.n;
    }
  }
  const inside = buildingAt(x, z);
  if (inside?.name) return inside.name;
  let bestB: string | null = null;
  let bestBD = 22;
  for (const b of buildingGrid.at(x, z)) {
    if (!b.name) continue;
    for (let i = 0; i < b.ring.length; i++) {
      const [ax, az] = b.ring[i];
      const [bx, bz] = b.ring[(i + 1) % b.ring.length];
      const { d } = toSegment(x, z, ax, az, bx, bz);
      if (d < bestBD) {
        bestBD = d;
        bestB = b.name;
      }
    }
  }
  // (off the campus and nowhere in particular: the region's own name, if it has one)
  return (best && bestD < bestBD ? best : (bestB ?? best)) ?? regionAt(x, z)?.name ?? null;
}

export type Viewpoint = { x: number; z: number; yaw: number; pitch: number };

/** Landmarks that aren't buildings but stand well over a person's head */
const TALL: Record<string, number> = { 'Walking to the Sky': 30 };

/** Whether a tree stands across the line from (ax, az) to (bx, bz): any
    crown when looking up at something tall; otherwise only a trunk, since
    the crowns are above head height */
function treeBetween(ax: number, az: number, bx: number, bz: number, lookingUp: boolean): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  for (const [x, z, s] of TREES) {
    const t = ((x - ax) * dx + (z - az) * dz) / len2;
    if (t <= 0 || t >= 1) continue;
    if (Math.hypot(ax + dx * t - x, az + dz * t - z) < (lookingUp ? 3.1 * s + 0.4 : 0.6)) return true;
  }
  return false;
}

/** Where to stand to see a landmark: back far enough to take in a building
    (close up for a statue or the Fence), with nothing else in the way,
    preferring the side that faces the Cut. Looks up at anything tall. */
export function viewpointFor(tx: number, tz: number, name?: string): Viewpoint {
  const target = buildingAt(tx, tz);
  const half = target ? Math.hypot(target.box[2] - target.box[0], target.box[3] - target.box[1]) / 2 : 0;
  const tall = target ? target.top - target.base : (name && TALL[name]) || 2;
  const lookUp = !!target || tall > 6;
  const distances = target
    ? [half + Math.max(24, tall * 0.6), half + 40, half + 15, half + 70]
    : lookUp
      ? [tall * 0.8, tall, tall * 0.6, tall * 1.4]
      : [11, 15, 8, 22];
  const toward = Math.atan2(0 - tz, 0 - tx);
  const face = (x: number, z: number): Viewpoint => {
    const d = Math.hypot(tx - x, tz - z);
    const rise = lookUp ? Math.min(tall * 0.45, 40) - 1.7 : -0.8;
    return {
      x,
      z,
      yaw: Math.atan2(-(tx - x), -(tz - z)),
      pitch: Math.max(-0.15, Math.min(0.5, Math.atan2(rise, Math.max(1, d - half * 0.7)))),
    };
  };

  // first with nothing in the way, trees included; then minding only buildings
  for (const mindTrees of [true, false]) {
    for (const d of distances) {
      for (let k = 0; k < 24; k++) {
        const a = toward + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
        const x = tx + Math.cos(a) * d;
        const z = tz + Math.sin(a) * d;
        if (!isFree(x, z, target ? 4 : 3)) continue;
        // sampled finely enough to catch a corner; something small also
        // wants a metre clear either side of the line
        const ux = (tx - x) / d;
        const uz = (tz - z) / d;
        const sides = target ? [] : [-1, 1];
        let clear = !mindTrees || !treeBetween(x, z, tx, tz, lookUp);
        for (let t = 1; clear && t < d - 1; t += 0.75) {
          const hit = buildingAt(x + ux * t, z + uz * t);
          if (target && hit === target) break;
          clear = !hit && sides.every((o) => !buildingAt(x + ux * t - uz * o, z + uz * t + ux * o));
        }
        if (clear) return face(x, z);
      }
    }
  }
  // nowhere clear: settle for anywhere free
  for (const d of distances) {
    for (let k = 0; k < 24; k++) {
      const a = toward + (k / 24) * Math.PI * 2;
      const x = tx + Math.cos(a) * d;
      const z = tz + Math.sin(a) * d;
      if (isFree(x, z)) return face(x, z);
    }
  }
  return face(tx, tz + 30);
}
