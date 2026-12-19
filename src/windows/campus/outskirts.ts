/* outskirts — the worlds beyond the campus, streamed in chunks.

   The campus (world.ts) is one hand-finished map, whole from the start.
   Everything else is whatever the world engine built (tools/world): for each
   world a manifest with its whole region's ground, and a file per 256 m
   chunk with its land cover, buildings, roads and trees. This file fetches
   them, gives the world its ground out there, and makes each chunk's
   buildings solid and its roads walkable as it arrives. OutskirtsScene.tsx
   draws them.

   WORLDS lists the built worlds and where each is set down. They all live
   in the campus's one frame of metres, so a world that isn't round the
   campus is moved well clear of it (further than the haze reaches): an
   island of its own, reached by Go to… or a link, never by walking. */

import { CORE, addBuildings, addPaths, groundAt, setOuterGround, type Building, type Rect, type Strip } from './world';

export type WorldDef = {
  /** public/worlds/<id> */
  id: string;
  /** how far its own origin is moved, in metres (whole chunks) */
  dx: number;
  dz: number;
  /** its heading in the Go to… menu */
  menu: string;
  /** what the place line calls it when you're nowhere in particular there */
  label?: string;
  /** its weather, where that isn't Pittsburgh's (graphics.ts) */
  climate?: 'mild';
};

export const WORLDS: WorldDef[] = [
  // round the campus: it shares the campus's origin, and leaves the campus's own rectangle out
  { id: 'pittsburgh', dx: 0, dz: 0, menu: 'Further out' },
  // an island to the north-east: 3.8 km from the nearest of the above, and
  // inside what the online room will carry (onlineProtocol.ts's BOUND)
  { id: 'lynbrook', dx: 4352, dz: -4352, menu: 'Lynbrook, San Jose', label: 'Lynbrook, San Jose', climate: 'mild' },
];

/** Land cover kinds, as the builder numbers them */
export const COVER = { built: 0, grass: 1, wood: 2, water: 3, parking: 4 } as const;

export type Place = { n: string; x: number; z: number; tx: number; tz: number };

export type RawManifest = {
  id: string;
  name: string;
  credit: string;
  chunk: number;
  coverCell: number;
  bounds: Rect;
  exclude: Rect | null;
  terrain: { cols: number; rows: number; x0: number; z0: number; cell: number; dm: string };
  chunks: string[];
  places: Place[];
  spawn?: Place;
};

/** A world as loaded: everything in the campus's frame (moved by dx, dz) */
export type World = {
  def: WorldDef;
  name: string;
  credit: string;
  chunk: number;
  coverCell: number;
  bounds: Rect;
  /** its chunk files, as "i_j" in its own frame */
  chunks: Set<string>;
  places: Place[];
  spawn: Place | null;
  ground: (x: number, z: number) => number;
};

export type RawChunk = {
  c: number[];
  wl?: number;
  b?: Parameters<typeof addBuildings>[0];
  /** t: a truss; g: which ends of a bridge's deck sit on the ground */
  p?: (Parameters<typeof addPaths>[0][number] & { t?: 1; g?: [number, number] })[];
  t?: number[];
  /** 1: there's an aerial photo of the chunk (ground/<i>_<j>.jpg) */
  ph?: 1;
};

export type Chunk = {
  /** "<world>/<i>_<j>" */
  key: string;
  /** its corner, and its side (m) */
  x0: number;
  z0: number;
  size: number;
  /** the region it's part of: nothing of it is drawn outside this */
  region: Rect;
  /** land cover, `n` × `n` cells, row by row from the north */
  cover: Uint8Array;
  n: number;
  /** the water's level here, if there's any */
  water: number | null;
  buildings: Building[];
  strips: Strip[];
  /** the level spans of truss bridges, to put the steel on */
  trusses: Strip[][];
  /** trees the map marks, as x, z pairs (the woods' own are grown from the cover) */
  trees: number[];
  /** an aerial photo of the chunk, north up, for its ground and its roofs */
  photo: string | null;
};

/* --- The ground out there -------------------------------------------------------- */

/** Metres over which the outer ground eases into the campus's at its edge
    (the two come from the same elevation data, but the campus's is smoothed
    and levelled under its pitches) */
const BLEND = 72;
/** …starting this far out, so what the campus built right on its edge
    stands on the ground it was made for */
const BLEND_FROM = 12;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const shift = (r: Rect, dx: number, dz: number): Rect => ({ minX: r.minX + dx, minZ: r.minZ + dz, maxX: r.maxX + dx, maxZ: r.maxZ + dz });
const moved = (p: Place, dx: number, dz: number): Place => ({ n: p.n, x: p.x + dx, z: p.z + dz, tx: p.tx + dx, tz: p.tz + dz });
/** How far a point is outside a rectangle (0 inside it) */
const outside = (r: Rect, x: number, z: number) => Math.hypot(x - clamp(x, r.minX, r.maxX), z - clamp(z, r.minZ, r.maxZ));

/** A region's ground as a function: the builder's grid, on the same two
    triangles a cell as the campus uses, eased into the campus at its edge */
export function outerGroundFrom(t: { cols: number; rows: number; x0: number; z0: number; cell: number }, heights: Float32Array, core: Rect, coreGround: (x: number, z: number) => number) {
  const sample = (x: number, z: number) => {
    const gx = clamp((x - t.x0) / t.cell, 0, t.cols - 1.001);
    const gz = clamp((z - t.z0) / t.cell, 0, t.rows - 1.001);
    const c = Math.floor(gx);
    const r = Math.floor(gz);
    const fx = gx - c;
    const fz = gz - r;
    const i = r * t.cols + c;
    const a = heights[i];
    const b = heights[i + 1];
    const d = heights[i + t.cols];
    if (fx + fz <= 1) return a + (b - a) * fx + (d - a) * fz;
    const e = heights[i + t.cols + 1];
    return e + (d - e) * (1 - fx) + (b - e) * (1 - fz);
  };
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

/** A world from its manifest as stored, set down where its definition says */
export function worldFromManifest(raw: RawManifest, def: WorldDef): World {
  const bin = atob(raw.terrain.dm);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const heights = Float32Array.from(new Int16Array(bytes.buffer), (v) => v / 10);
  if (heights.length !== raw.terrain.cols * raw.terrain.rows) throw new Error('terrain size');
  const t = { ...raw.terrain, x0: raw.terrain.x0 + def.dx, z0: raw.terrain.z0 + def.dz };
  const places = raw.places.map((p) => moved(p, def.dx, def.dz));
  return {
    def,
    name: raw.name,
    credit: raw.credit,
    chunk: raw.chunk,
    coverCell: raw.coverCell,
    bounds: shift(raw.bounds, def.dx, def.dz),
    chunks: new Set(raw.chunks),
    places,
    spawn: raw.spawn ? moved(raw.spawn, def.dx, def.dz) : (places[0] ?? null),
    // (the campus's own ground, asked for inside its rectangle, never comes back here)
    ground: outerGroundFrom(t, heights, CORE, groundAt),
  };
}

/** The ground beyond the campus, over every world that's in: the world a
    point is in, or the nearest one to it */
export function groundOver(worlds: World[]): (x: number, z: number) => number {
  return (x, z) => {
    let best: World | null = null;
    let near = Infinity;
    for (const w of worlds) {
      const d = outside(w.bounds, x, z);
      if (d < near) {
        near = d;
        best = w;
      }
    }
    return best ? best.ground(x, z) : 0;
  };
}

/** A chunk from its file, in its world's place: its buildings solid and its
    roads walkable from here on */
export function chunkFromRaw(key: string, raw: RawChunk, w: World): Chunk {
  const [i, j] = key.slice(key.indexOf('/') + 1).split('_').map(Number);
  const { dx, dz } = w.def;
  const n = Math.round(w.chunk / w.coverCell);
  const cover = new Uint8Array(n * n);
  let at = 0;
  for (let k = 0; k + 1 < raw.c.length && at < cover.length; k += 2) {
    cover.fill(raw.c[k], at, Math.min(cover.length, at + raw.c[k + 1]));
    at += raw.c[k + 1];
  }
  // (the files hold decimetre pairs in the world's own frame)
  const place = (flat: number[]) => (dx || dz ? flat.map((v, k) => v + (k % 2 ? dz : dx) * 10) : flat);
  // (a roof's wing is [kind, four corners, eaves, ridge]: only the corners move)
  const buildings = (raw.b ?? []).map((b) => ({ ...b, p: place(b.p), q: b.q?.map(place), r: b.r?.map((w) => [w[0], ...place(w.slice(1, 9)), ...w.slice(9)]) }));
  // a bridge's ends that sit on the ground meet the ground as it is here
  // (the builder's own figure is from the raw elevation, before any grading)
  const paths = (raw.p ?? []).map((p) => {
    const pts = place(p.p);
    if (!p.g || !p.y) return { ...p, p: pts };
    const y: [number, number] = [p.g[0] ? groundAt(pts[0] / 10, pts[1] / 10) : p.y[0], p.g[1] ? groundAt(pts[pts.length - 2] / 10, pts[pts.length - 1] / 10) : p.y[1]];
    return { ...p, p: pts, y };
  });
  const strips = addPaths(paths);
  return {
    key,
    x0: i * w.chunk + dx,
    z0: j * w.chunk + dz,
    size: w.chunk,
    region: w.bounds,
    cover,
    n,
    water: raw.wl ?? null,
    buildings: addBuildings(buildings),
    strips: strips.flat(),
    trusses: strips.filter((_, k) => paths[k].t === 1),
    trees: place(raw.t ?? []).map((v) => v / 10),
    photo: raw.ph ? `${import.meta.env.BASE_URL}worlds/${w.def.id}/ground/${i}_${j}.jpg` : null,
  };
}

/* --- Loading --------------------------------------------------------------------- */

async function json<T>(world: string, path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}worlds/${world}/${path}`);
  if (!res.ok) throw new Error(`${world}/${path}: ${res.status}`);
  return (await res.json()) as T;
}

export const outskirts: { worlds: World[]; chunks: Map<string, Chunk> } = { worlds: [], chunks: new Map() };

const listeners = new Set<() => void>();
export function subscribeOutskirts(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export type PlaceGroup = { world: string; menu: string; places: Place[]; /** its ground is an aerial photo (to credit) */ imagery: boolean };
let groups: PlaceGroup[] = [];
/** The places worth going to out there, a group a world (none until they're in) */
export const outskirtPlaces = () => groups;

let active = false;
const apply = () => {
  if (active && outskirts.worlds.length) setOuterGround(groundOver(outskirts.worlds), outskirts.worlds.map((w) => ({ ...w.bounds, name: w.def.label, climate: w.def.climate })));
  else setOuterGround(null);
};

/** Take these as the worlds that are in (also for tests, which read the
    files themselves), and whether the world's ground reaches out to them */
export function setWorlds(worlds: World[], on = true) {
  outskirts.worlds = worlds;
  groups = worlds.filter((w) => w.places.length).map((w) => ({ world: w.def.id, menu: w.def.menu, places: w.places, imagery: /imagery/i.test(w.credit) }));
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

const worldAt = (x: number, z: number) => outskirts.worlds.find((w) => outside(w.bounds, x, z) === 0) ?? null;

/** The chunk a point is in, as "<world>/<i>_<j>", if it's in a world */
export function chunkKeyAt(x: number, z: number): string | null {
  const w = worldAt(x, z);
  return w && `${w.def.id}/${Math.floor((x - w.def.dx) / w.chunk)}_${Math.floor((z - w.def.dz) / w.chunk)}`;
}

const loading = new Map<string, Promise<Chunk | null>>();

/** A chunk, fetched once: its buildings solid and its roads walkable from
    the moment this resolves. Null where its world has none. */
export function loadChunk(key: string): Promise<Chunk | null> {
  const [id, file] = key.split('/');
  const w = outskirts.worlds.find((o) => o.def.id === id);
  if (!w || !w.chunks.has(file)) return Promise.resolve(null);
  let p = loading.get(key);
  if (!p) {
    p = (async () => {
      try {
        const chunk = chunkFromRaw(key, await json<RawChunk>(id, `chunks/${file}.json`), w);
        outskirts.chunks.set(key, chunk);
        return chunk;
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
        if (!w.chunks.has(`${i}_${j}`)) continue;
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
  loading.clear();
  outskirts.chunks.clear();
  setWorlds([], false);
}
