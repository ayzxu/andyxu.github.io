/* outskirts — the worlds beyond the campus, streamed in chunks.

   The campus (world.ts) is one hand-finished map, whole from the start.
   Everything else is whatever the world engine built (tools/world): whole
   cities, as a manifest each (which chunks there are, the ground coarsely,
   places to go) and a file per 256 m chunk with its ground, land cover,
   buildings, roads and trees. This file fetches them, gives the world its
   ground out there, and makes each chunk's buildings solid and its roads
   walkable while it's in, and takes them out again when it's let go.
   OutskirtsScene.tsx draws them.

   WORLDS lists the built worlds and where each is set down. They all live
   in the campus's one frame of metres, so a world that isn't round the
   campus is moved well clear of it: a place of its own, reached by Go to…
   or a link, never by walking. */

import { CORE, addBuildings, addPaths, groundAt, removeBuildings, removePaths, setOuterGround, setSea, type Building, type Rect, type Strip } from './world';
import type { Climate } from './graphics';
import type { V2 } from './bayMesh';

export type WorldDef = {
  /** <data>/<id> */
  id: string;
  /** how far its own origin is moved, in metres (whole chunks) */
  dx: number;
  dz: number;
  /** its heading in the Go to… menu */
  menu: string;
  /** what the place line calls it when you're nowhere in particular there */
  label?: string;
  /** its weather, where that isn't Pittsburgh's (graphics.ts) */
  climate?: Climate;
  /** other names a link may call it by (…/cmu/?world=<name>) */
  also?: string[];
  /** a western town: stucco, low roofs, a garage on every front (city.ts) */
  west?: boolean;
  /** San Francisco: how its houses, streets and sights are built (bayCity.ts, bayIcons.ts) */
  bay?: boolean;
};

export const WORLDS: WorldDef[] = [
  // round the campus: it shares the campus's origin, and leaves the campus's own rectangle out
  { id: 'pittsburgh', dx: 0, dz: 0, menu: 'Pittsburgh', label: 'Pittsburgh' },
  // set down east of it: its own origin is Lynbrook High School
  { id: 'sanjose', dx: 16384, dz: 0, menu: 'San Jose', label: 'San Jose', climate: 'mild', also: ['lynbrook'], west: true },
  // well west of the campus: its own origin is City Hall
  { id: 'sanfrancisco', dx: -32768, dz: 0, menu: 'San Francisco', label: 'San Francisco', climate: 'bay', also: ['sf'], west: true, bay: true },
];

/** Where the built worlds are served from: a repo of their own, which
    GitHub Pages serves under this site's address (for work on this machine,
    public/world-data can be a link to a checkout of it) */
export const DATA = `${import.meta.env.BASE_URL}world-data/`;

/** Land cover kinds, as the builder numbers them */
export const COVER = { built: 0, grass: 1, wood: 2, water: 3, parking: 4, canopy: 5 } as const;


export type Place = { n: string; x: number; z: number; tx: number; tz: number };

export type RawManifest = {
  v: number;
  id: string;
  name: string;
  credit: string;
  chunk: number;
  cell: number;
  coverCell: number;
  bounds: Rect;
  exclude: Rect | null;
  grid: { i0: number; j0: number; cols: number; rows: number; bits: string };
  coarse: { x0: number; z0: number; cols: number; rows: number; cell: number; dm: string };
  places: Place[];
  spawn?: Place;
  /** the side of an aerial tile (m), where the world has the ground from the air */
  aerial?: number;
  /** one small picture of the whole world: its corner, size in pixels, metres a pixel */
  overview?: { x0: number; z0: number; w: number; h: number; cell: number };
  /** 1 where its chunks list every tree there is, so none are grown from the land cover */
  trees?: number;
  /** 1 where skyline.json has its tall buildings, for the far view */
  skyline?: number;
  /** the sea's level, where it's on one */
  sea?: number;
  /** how many boxes each chunk of the grid has in town.bin: its lower buildings, for the far view */
  town?: number[];
  /** …and how many trees, in woods.bin */
  woods?: number[];
  /** the landmarks the engine builds by hand: the ground they stand on, their height, their outline (m) */
  icons?: Record<string, { y: number; h: number; p: number[] }>;
  /** the land for tens of kilometres round, a height (m) every `cell` */
  horizon?: { x0: number; z0: number; cols: number; rows: number; cell: number; m: string };
};

/** What a world has for the view past its chunks, in its own frame */
export type Beyond = {
  grid: { i0: number; j0: number; cols: number; rows: number };
  skyline: string | null;
  town: { url: string; count: number[] } | null;
  woods: { url: string; count: number[] } | null;
  icons: Record<string, { y: number; h: number; ring: V2[] }>;
  horizon: { x0: number; z0: number; cols: number; rows: number; cell: number; heights: Int16Array } | null;
};

/** A world as loaded: everything in the campus's frame (moved by dx, dz) */
export type World = {
  def: WorldDef;
  name: string;
  credit: string;
  chunk: number;
  /** metres between the heights of a chunk's ground */
  cell: number;
  coverCell: number;
  bounds: Rect;
  places: Place[];
  spawn: Place | null;
  /** its chunks list every tree there is */
  everyTree: boolean;
  beyond: Beyond;
  /** the sea's level, or null inland */
  sea: number | null;
  /** whether it has chunk (i, j), in its own frame */
  has: (i: number, j: number) => boolean;
  /** the ground anywhere in it, coarsely */
  coarse: (x: number, z: number) => number;
  /** its chunks that are in, by (i, j) */
  loaded: Map<number, Chunk>;
  /** the side of an aerial tile (m), or 0 where there's none */
  aerial: number;
  /** the whole world at a glance, for the land beyond what's drawn in full:
      its picture and where that lies, and its ground on a coarse grid */
  overview: { url: string; x0: number; z0: number; w: number; h: number; cell: number } | null;
  land: { heights: Float32Array; cols: number; rows: number; x0: number; z0: number; cell: number };
};

export type RawChunk = {
  h: string;
  c: number[];
  wl?: number;
  g?: 1;
  /** the shops in it by name: [x, z, kind, name] */
  z?: [number, number, number, string][];
  b?: Parameters<typeof addBuildings>[0];
  /** t: a truss; g: which ends of a bridge's deck sit on the ground */
  p?: (Parameters<typeof addPaths>[0][number] & { t?: 1; g?: [number, number]; /** v: a deck as it was measured; o: one-way; np: no piers under it */ v?: 1; o?: 1; np?: 1 })[];
  t?: number[];
  /** each tree's height and its crown's radius (dm), where they were measured */
  tr?: number[];
  /** tracks: k tram (a cable car's or a streetcar's), light (rail) or rail */
  l?: { k: string; p: number[] }[];
  /** things on the ground with a shape: k what (pitch, track, pool, play,
      sand, green, lot), s a pitch's sport, p its outline */
  f?: { k: string; s?: string; n?: string; p: number[] }[];
};

/** Something on the ground with a shape of its own (cityGround.ts paints it) */
export type Feature = { kind: string; sport?: string; name?: string; ring: [number, number][] };

export type Chunk = {
  /** "<world>/<i>_<j>" */
  key: string;
  world: World;
  i: number;
  j: number;
  /** its corner, and its side (m) */
  x0: number;
  z0: number;
  size: number;
  /** its ground: heights every `world.cell` m (16, or finer), with one ring beyond each side */
  heights: Float32Array;
  /** land cover, `n` × `n` cells, row by row from the north */
  cover: Uint8Array;
  n: number;
  /** the water's level here, if there's any */
  water: number | null;
  buildings: Building[];
  strips: Strip[];
  /** the level spans of truss bridges, to put the steel on */
  trusses: Strip[][];
  /** trees the map marks, as x, z pairs (the rest are grown from the cover) */
  trees: number[];
  /** their heights and crowns' radii in pairs (m), where they were measured */
  treeSizes: number[] | null;
  /** tracks in and beside the streets */
  rails: { kind: string; line: [number, number][] }[];
  /** a picture of the ground's real colours, a pixel a cover cell, north up */
  ground: string | null;
  /** pitches, pools, playgrounds, car parks: whatever of each reaches into this chunk */
  features: Feature[];
  /** the aerial tile it lies in: its picture, its corner and its side (m) */
  aerial: { url: string; x0: number; z0: number; size: number } | null;
};

/* --- Small things ------------------------------------------------------------------ */

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const shift = (r: Rect, dx: number, dz: number): Rect => ({ minX: r.minX + dx, minZ: r.minZ + dz, maxX: r.maxX + dx, maxZ: r.maxZ + dz });
const moved = (p: Place, dx: number, dz: number): Place => ({ n: p.n, x: p.x + dx, z: p.z + dz, tx: p.tx + dx, tz: p.tz + dz });
/** How far a point is outside a rectangle (0 inside it) */
const outside = (r: Rect, x: number, z: number) => Math.hypot(x - clamp(x, r.minX, r.maxX), z - clamp(z, r.minZ, r.maxZ));

function bytesOf(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
const metres = (base64: string) => Float32Array.from(new Int16Array(bytesOf(base64).buffer), (v) => v / 10);

/** A grid of heights as a surface: on the same two triangles a cell as the
    campus's own ground, so what's stood on is what's drawn */
function surface(heights: Float32Array, cols: number, rows: number, x0: number, z0: number, cell: number) {
  return (x: number, z: number) => {
    const gx = clamp((x - x0) / cell, 0, cols - 1.001);
    const gz = clamp((z - z0) / cell, 0, rows - 1.001);
    const c = Math.floor(gx);
    const r = Math.floor(gz);
    const fx = gx - c;
    const fz = gz - r;
    const i = r * cols + c;
    const a = heights[i];
    const b = heights[i + 1];
    const d = heights[i + cols];
    if (fx + fz <= 1) return a + (b - a) * fx + (d - a) * fz;
    const e = heights[i + cols + 1];
    return e + (d - e) * (1 - fx) + (b - e) * (1 - fz);
  };
}

/* --- The ground out there -------------------------------------------------------- */

/** Metres over which the outer ground eases into the campus's at its edge
    (the two come from the same elevation data, but the campus's is smoothed
    and levelled under its pitches) */
const BLEND = 72;
/** …starting this far out, so what the campus built right on its edge
    stands on the ground it was made for */
const BLEND_FROM = 12;

/** A ground eased into the campus's own where the two meet */
export function easedInto(sample: (x: number, z: number) => number, core: Rect, coreGround: (x: number, z: number) => number) {
  return (x: number, z: number) => {
    const h = sample(x, z);
    const cx = clamp(x, core.minX, core.maxX);
    const cz = clamp(z, core.minZ, core.maxZ);
    const d = Math.hypot(x - cx, z - cz) - BLEND_FROM;
    if (d >= BLEND) return h;
    const k = d <= 0 ? 0 : (d / BLEND) * (d / BLEND) * (3 - (2 * d) / BLEND);
    return coreGround(cx, cz) * (1 - k) + h * k;
  };
}

/** Metres across the ground's quads where it's easing into the campus's: too
    curved there for quads of CELL to follow (houses, feet and the grass were
    up to a metre and a half off the ground that was drawn) */
export const FINE = 4;
/** Whether any of a box of the outer ground is where it eases into the campus's */
export const easing = (x0: number, z0: number, x1: number, z1: number) => Math.hypot(Math.max(0, CORE.minX - x1, x0 - CORE.maxX), Math.max(0, CORE.minZ - z1, z0 - CORE.maxZ)) < BLEND_FROM + BLEND;

/** The ground just as it's drawn there: flat triangles FINE metres across,
    on the same diagonal as the rest (every world's corner is a multiple of
    CELL from the campus's origin, so they fall on its own). Further out
    it's flat triangles already. */
export function faceted(ground: (x: number, z: number) => number) {
  return (x: number, z: number) => {
    if (outside(CORE, x, z) > BLEND_FROM + BLEND + FINE * 1.5) return ground(x, z);
    const cx = Math.floor(x / FINE);
    const cz = Math.floor(z / FINE);
    const fx = x / FINE - cx;
    const fz = z / FINE - cz;
    const b = ground((cx + 1) * FINE, cz * FINE);
    const d = ground(cx * FINE, (cz + 1) * FINE);
    if (fx + fz <= 1) {
      const a = ground(cx * FINE, cz * FINE);
      return a + (b - a) * fx + (d - a) * fz;
    }
    const e = ground((cx + 1) * FINE, (cz + 1) * FINE);
    return e + (d - e) * (1 - fx) + (b - e) * (1 - fz);
  };
}

/** `left`: how much of what's in reach is still to be fetched or drawn (the scene keeps it, for whoever's waiting to take a picture) */
export const outskirts: { worlds: World[]; chunks: Map<string, Chunk>; left: number; /** the chunks whose own ground is on screen, and what stands on it (OutskirtsScene.tsx) */ drawn: Set<string> } = { worlds: [], chunks: new Map(), left: 0, drawn: new Set() };

/** Whether there's ground drawn under a place out in a world: until its chunk's in, there's a hole there, and sky or sea in it */
export const groundDrawn = (x: number, z: number): boolean => {
  if (!outskirts.worlds.length) return false;
  const key = chunkKeyAt(x, z);
  return key === null || outskirts.drawn.has(key);
};

/** The chunk whose own ground answers for everything within its apron, while
    its buildings and roads are being stood on it or its meshes made: a
    point on its edge is then the same height whichever side asks */
let pinned: Chunk | null = null;

const chunkSurface = (c: Chunk) => {
  const cell = c.world.cell;
  const side = c.size / cell + 3;
  return surface(c.heights, side, side, c.x0 - cell, c.z0 - cell, cell);
};
const surfaces = new WeakMap<Chunk, (x: number, z: number) => number>();
const groundOf = (c: Chunk, x: number, z: number) => {
  let s = surfaces.get(c);
  if (!s) surfaces.set(c, (s = chunkSurface(c)));
  return s(x, z);
};

export const worldAt = (x: number, z: number) => {
  for (const w of outskirts.worlds) if (x >= w.bounds.minX && x <= w.bounds.maxX && z >= w.bounds.minZ && z <= w.bounds.maxZ) return w;
  return null;
};
/** A boat dock: narrow, and floating on the water, whatever height the map gives it (null for a pier on piles) */
function afloat(p: number[], sea: number): { y: number; h: number; m: number } | null {
  let [area, edge, x, z] = [0, 0, 0, 0];
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += (p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]) / 200;
    edge += Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]) / 10;
    x += p[i * 2] / 10 / n;
    z += p[i * 2 + 1] / 10 / n;
  }
  return (2 * Math.abs(area)) / edge < 3.2 && groundAt(x, z) < sea - 0.5 ? { y: 0, h: sea + 0.55, m: sea - 0.1 } : null;
}
const slot = (i: number, j: number) => (j + 32768) * 65536 + (i + 32768);

/** The ground beyond the campus, before it's eased into the campus's: the
    chunk's own where the chunk is in, the world's coarse grid where it isn't */
function rawGround(x: number, z: number): number {
  if (pinned) {
    const { x0, z0, size, world } = pinned;
    if (x >= x0 - world.cell && x <= x0 + size + world.cell && z >= z0 - world.cell && z <= z0 + size + world.cell) return groundOf(pinned, x, z);
  }
  let w = worldAt(x, z);
  if (!w) {
    // off every world: the nearest one's edge
    let near = Infinity;
    for (const o of outskirts.worlds) {
      const d = outside(o.bounds, x, z);
      if (d < near) [near, w] = [d, o];
    }
    if (!w) return 0;
  }
  const c = w.loaded.get(slot(Math.floor((x - w.def.dx) / w.chunk), Math.floor((z - w.def.dz) / w.chunk)));
  return c ? groundOf(c, x, z) : w.coarse(x, z);
}

/** Run something with a chunk's own ground answering round it (see `pinned`) */
export function onChunk<T>(chunk: Chunk, work: () => T): T {
  const before = pinned;
  pinned = chunk;
  try {
    return work();
  } finally {
    pinned = before;
  }
}

/* --- Worlds and chunks from their files ---------------------------------------------- */

const facingOut = (flat: number[]): V2[] => {
  const ring: V2[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
  let area = 0;
  ring.forEach(([x, z], i) => {
    const [a, b] = ring[(i + 1) % ring.length];
    area += x * b - a * z;
  });
  return area < 0 ? ring.reverse() : ring;
};

/** A world from its manifest as stored, set down where its definition says */
export function worldFromManifest(raw: RawManifest, def: WorldDef): World {
  if (raw.v !== 2) throw new Error(`world "${def.id}" is version ${raw.v}; this engine reads 2`);
  const bits = bytesOf(raw.grid.bits);
  const { i0, j0, cols, rows } = raw.grid;
  const places = raw.places.map((p) => moved(p, def.dx, def.dz));
  const k = raw.coarse;
  return {
    def,
    name: raw.name,
    credit: raw.credit,
    chunk: raw.chunk,
    cell: raw.cell,
    coverCell: raw.coverCell,
    bounds: shift(raw.bounds, def.dx, def.dz),
    places,
    spawn: raw.spawn ? moved(raw.spawn, def.dx, def.dz) : (places[0] ?? null),
    has: (i, j) => {
      if (i < i0 || j < j0 || i >= i0 + cols || j >= j0 + rows) return false;
      const n = (j - j0) * cols + (i - i0);
      return (bits[n >> 3] & (1 << (n & 7))) !== 0;
    },
    coarse: surface(metres(k.dm), k.cols, k.rows, k.x0 + def.dx, k.z0 + def.dz, k.cell),
    loaded: new Map(),
    everyTree: raw.trees === 1,
    beyond: {
      grid: { i0, j0, cols, rows },
      skyline: raw.skyline ? `${DATA}${def.id}/skyline.json` : null,
      town: raw.town ? { url: `${DATA}${def.id}/town.bin`, count: raw.town } : null,
      woods: raw.woods ? { url: `${DATA}${def.id}/woods.bin`, count: raw.woods } : null,
      // (whichever way round its outline was drawn, from here on it faces out: edgeOf, city.ts)
      icons: Object.fromEntries(Object.entries(raw.icons ?? {}).map(([n, i]) => [n, { y: i.y, h: i.h, ring: facingOut(i.p) }])),
      horizon: raw.horizon ? { ...raw.horizon, heights: new Int16Array(bytesOf(raw.horizon.m).buffer) } : null,
    },
    sea: raw.sea ?? null,
    aerial: raw.aerial ?? 0,
    overview: raw.overview ? { ...raw.overview, url: `${DATA}${def.id}/overview.png`, x0: raw.overview.x0 + def.dx, z0: raw.overview.z0 + def.dz } : null,
    land: { heights: metres(k.dm), cols: k.cols, rows: k.rows, x0: k.x0 + def.dx, z0: k.z0 + def.dz, cell: k.cell },
  };
}

/** A chunk from its file, in its world's place: its ground in, its
    buildings solid and its roads walkable from here on */
export function chunkFromRaw(key: string, raw: RawChunk, w: World): Chunk {
  const [i, j] = key.slice(key.indexOf('/') + 1).split('_').map(Number);
  const x0 = i * w.chunk + w.def.dx;
  const z0 = j * w.chunk + w.def.dz;
  const n = Math.round(w.chunk / w.coverCell);
  const cover = new Uint8Array(n * n);
  let at = 0;
  for (let k = 0; k + 1 < raw.c.length && at < cover.length; k += 2) {
    cover.fill(raw.c[k], at, Math.min(cover.length, at + raw.c[k + 1]));
    at += raw.c[k + 1];
  }
  const heights = metres(raw.h);
  const CELL = w.cell;
  if (heights.length !== (w.chunk / CELL + 3) ** 2) throw new Error(`${key}: ground size`);
  const chunk: Chunk = { key, world: w, i, j, x0, z0, size: w.chunk, heights, cover, n, water: raw.wl ?? null, buildings: [], strips: [], trusses: [], trees: [], treeSizes: null, rails: [], ground: null, features: [], aerial: null };
  // (the file holds decimetres from the chunk's own corner)
  const place = (flat: number[]) => flat.map((v, k) => v + (k % 2 ? z0 : x0) * 10);
  onChunk(chunk, () => {
    // (a roof's wing is [kind, four corners, eaves, ridge]: only the corners are places)
    chunk.buildings = addBuildings((raw.b ?? []).map((b) => ({ ...b, ...(w.def.bay && b.k === 'pier' && !b.n ? afloat(place(b.p), w.sea ?? 0) : {}), p: place(b.p), q: b.q?.map(place), ...(b.z ? { z: b.z.map(([x, z, k, n]): [number, number, number, string] => [...(place([x, z]) as [number, number]), k, n]) } : {}), r: b.r?.map((wing) => [wing[0], ...place(wing.slice(1, 9)), ...wing.slice(9)]) })));
    // a bridge's ends that sit on the ground meet the ground as it is here,
    // where that's this chunk's to say (near the campus it's eased into the campus's)
    const mine = (x: number, z: number) => x >= x0 - CELL && x <= x0 + w.chunk + CELL && z >= z0 - CELL && z <= z0 + w.chunk + CELL;
    const paths = (raw.p ?? []).map((p) => {
      const pts = place(p.p);
      // (a measured deck lies as it was measured, on the streets at its ends)
      if (p.v) return { ...p, p: pts, flush: true, exact: true, one: p.o === 1, hung: p.np === 1 };
      if (!p.g || !p.y) return { ...p, p: pts, ...(p.o ? { one: true } : {}), ...(w.def.bay && p.k === 'road' && p.w >= 6.4 ? { kerb: p.w >= 15.5 ? 4.4 : 3.4 } : {}) };
      const end = (k: 0 | 1) => {
        const [x, z] = k ? [pts[pts.length - 2] / 10, pts[pts.length - 1] / 10] : [pts[0] / 10, pts[1] / 10];
        return p.g![k] && mine(x, z) ? groundAt(x, z) : p.y![k];
      };
      return { ...p, p: pts, y: [end(0), end(1)] as [number, number] };
    });
    // (a road that ends on the chunk's edge was cut there: the next chunk has the rest of it)
    const cut = (x: number, z: number) => x <= x0 + 0.15 || x >= x0 + w.chunk - 0.15 || z <= z0 + 0.15 || z >= z0 + w.chunk - 0.15;
    const strips = addPaths(paths, cut);
    chunk.strips = strips.flat();
    chunk.trusses = strips.filter((_, k) => paths[k].t === 1);
  });
  chunk.trees = place(raw.t ?? []).map((v) => v / 10);
  chunk.treeSizes = raw.tr ? raw.tr.map((v) => v / 10) : null;
  chunk.rails = (raw.l ?? []).map((l) => {
    const flat = place(l.p);
    const line: [number, number][] = [];
    for (let k = 0; k + 1 < flat.length; k += 2) line.push([flat[k] / 10, flat[k + 1] / 10]);
    return { kind: l.k, line };
  });
  chunk.features = (raw.f ?? []).map((f) => {
    const flat = place(f.p);
    const ring: [number, number][] = [];
    for (let k = 0; k + 1 < flat.length; k += 2) ring.push([flat[k] / 10, flat[k + 1] / 10]);
    return { kind: f.k, sport: f.s, name: f.n, ring };
  });
  chunk.ground = raw.g ? `${DATA}${w.def.id}/ground/${i}_${j}.png` : null;
  if (w.aerial) {
    const per = Math.round(w.aerial / w.chunk);
    const [I, J] = [Math.floor(i / per), Math.floor(j / per)];
    chunk.aerial = { url: `${DATA}${w.def.id}/aerial/${I}_${J}.jpg`, x0: I * w.aerial + w.def.dx, z0: J * w.aerial + w.def.dz, size: w.aerial };
  }
  w.loaded.set(slot(i, j), chunk);
  outskirts.chunks.set(key, chunk);
  return chunk;
}

/** Let a chunk go: its buildings and roads out of the world, its ground with them */
export function unloadChunk(key: string) {
  const c = outskirts.chunks.get(key);
  loading.delete(key);
  if (!c) return;
  removeBuildings(c.buildings);
  removePaths(c.strips);
  c.world.loaded.delete(slot(c.i, c.j));
  outskirts.chunks.delete(key);
}

/* --- Loading --------------------------------------------------------------------- */

async function json<T>(world: string, path: string): Promise<T> {
  const res = await fetch(`${DATA}${world}/${path}`);
  if (!res.ok) throw new Error(`${world}/${path}: ${res.status}`);
  return (await res.json()) as T;
}

/** A chunk as it's filed, not made part of the world: for the maps */
export const rawChunk = (world: string, i: number, j: number) => json<RawChunk>(world, `chunks/${i}_${j}.json`);

const listeners = new Set<() => void>();
export function subscribeOutskirts(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export type PlaceGroup = { world: string; menu: string; places: Place[]; /** its credit line */ credit: string };
let groups: PlaceGroup[] = [];
/** The places worth going to out there, a group a world (none until they're in) */
export const outskirtPlaces = () => groups;

let active = false;
const apply = () => {
  const bay = active && outskirts.worlds.find((w) => w.def.bay && w.sea !== null);
  setSea(bay ? (x, z) => (x >= bay.bounds.minX && x <= bay.bounds.maxX && z >= bay.bounds.minZ && z <= bay.bounds.maxZ ? bay.sea! : -Infinity) : null);
  if (active && outskirts.worlds.length)
    setOuterGround(
      faceted(easedInto(rawGround, CORE, groundAt)),
      outskirts.worlds.map((w) => ({ ...w.bounds, name: w.def.label, climate: w.def.climate })),
    );
  else setOuterGround(null);
};

/** Take these as the worlds that are in (also for tests, which read the
    files themselves), and whether the world's ground reaches out to them */
export function setWorlds(worlds: World[], on = true) {
  outskirts.worlds = worlds;
  groups = worlds.filter((w) => w.places.length).map((w) => ({ world: w.def.id, menu: w.def.menu, places: w.places, credit: w.credit }));
  active = on;
  apply();
  for (const fn of listeners) fn();
}

/** Open the world past the campus, or close it again. The campus's scene
    holds it open while it's up; closed, the world ends at the campus's edge
    as it always did (for the derby, which races on the campus alone). */
export function setOutskirtsActive(on: boolean) {
  active = on;
  apply();
}

let starting: Promise<boolean> | null = null;

/** Fetch every world's manifest (once) and, while the outskirts are open,
    give the world its ground beyond the campus. False if none can be had. */
export function loadOutskirts(): Promise<boolean> {
  starting ??= (async () => {
    const loaded = await Promise.all(
      WORLDS.map(async (def) => {
        try {
          return worldFromManifest(await json<RawManifest>(def.id, 'manifest.json'), def);
        } catch (err) {
          console.warn(`campus: no world "${def.id}";`, err);
          return null;
        }
      }),
    );
    setWorlds(loaded.filter((w): w is World => !!w), active);
    return outskirts.worlds.length > 0;
  })();
  return starting;
}

/** The world a link's name means (its id, or another name it goes by) */
export const worldNamed = (name: string) => WORLDS.find((w) => w.id === name || w.also?.includes(name))?.id ?? null;

/** The chunk a point is in, as "<world>/<i>_<j>", if it's in a world that has one there */
export function chunkKeyAt(x: number, z: number): string | null {
  const w = worldAt(x, z);
  if (!w) return null;
  const [i, j] = [Math.floor((x - w.def.dx) / w.chunk), Math.floor((z - w.def.dz) / w.chunk)];
  return w.has(i, j) ? `${w.def.id}/${i}_${j}` : null;
}

const loading = new Map<string, Promise<Chunk | null>>();

/** A chunk, fetched once: its buildings solid and its roads walkable from
    the moment this resolves. Null where its world has none. */
export function loadChunk(key: string): Promise<Chunk | null> {
  const [id, file] = key.split('/');
  const w = outskirts.worlds.find((o) => o.def.id === id);
  const [i, j] = (file ?? '').split('_').map(Number);
  if (!w || !w.has(i, j)) return Promise.resolve(null);
  let p = loading.get(key);
  if (!p) {
    p = (async () => {
      try {
        const raw = await json<RawChunk>(id, `chunks/${file}.json`);
        // (let go while it was on its way)
        if (loading.get(key) !== p) return null;
        return chunkFromRaw(key, raw, w);
      } catch (err) {
        console.warn(`campus: chunk ${key} stays empty;`, err);
        return null;
      }
    })();
    loading.set(key, p);
  }
  return p;
}

/** Everything a point needs to be stood on: the worlds, and the chunk it's
    in with its buildings solid (so nobody is set down inside one) */
export async function readyAt(x: number, z: number): Promise<boolean> {
  if (!(await loadOutskirts())) return false;
  const key = chunkKeyAt(x, z);
  if (key) await loadChunk(key);
  return true;
}

/** The chunks within `reach` metres of a point, nearest first */
export function chunksNear(x: number, z: number, reach: number): string[] {
  const out: { key: string; d: number }[] = [];
  for (const w of outskirts.worlds) {
    if (outside(w.bounds, x, z) > reach) continue;
    const { dx, dz } = w.def;
    for (let i = Math.floor((x - dx - reach) / w.chunk); i <= Math.floor((x - dx + reach) / w.chunk); i++) {
      for (let j = Math.floor((z - dz - reach) / w.chunk); j <= Math.floor((z - dz + reach) / w.chunk); j++) {
        if (!w.has(i, j)) continue;
        // from the point to the chunk's nearest edge
        const d = Math.hypot(x - clamp(x, i * w.chunk + dx, (i + 1) * w.chunk + dx), z - clamp(z, j * w.chunk + dz, (j + 1) * w.chunk + dz));
        if (d <= reach) out.push({ key: `${w.def.id}/${i}_${j}`, d });
      }
    }
  }
  return out.sort((a, b) => a.d - b.d).map((c) => c.key);
}

/** (for tests) Forget everything fetched, and the ground with it */
export function resetOutskirts() {
  starting = null;
  for (const key of [...outskirts.chunks.keys()]) unloadChunk(key);
  loading.clear();
  outskirts.drawn.clear();
  setWorlds([], false);
}
