/* outskirts — the world beyond the campus, streamed in chunks.

   The campus (world.ts) is one hand-finished map, whole from the start. Round
   it lies whatever the world engine built for this location (tools/world):
   a manifest with the whole region's ground, and a file per 256 m chunk with
   its land cover, buildings, roads and trees. This file fetches them, gives
   the world its ground out there, and makes each chunk's buildings solid and
   its roads walkable as it arrives. OutskirtsScene.tsx draws them.

   Nothing here is about Pittsburgh: point WORLD_ID at another location built
   by the same tools and it loads that instead. */

import { CORE, addBuildings, addPaths, groundAt, setOuterGround, type Building, type Rect, type Strip } from './world';

/** Which built world lies round the campus (public/worlds/<id>) */
export const WORLD_ID = 'pittsburgh';

/** Land cover kinds, as the builder numbers them */
export const COVER = { built: 0, grass: 1, wood: 2, water: 3, parking: 4 } as const;

export type Place = { n: string; x: number; z: number; tx: number; tz: number };

type RawManifest = {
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
};

export type Manifest = Omit<RawManifest, 'terrain' | 'chunks'> & { chunks: Set<string> };

type RawChunk = {
  c: number[];
  wl?: number;
  b?: Parameters<typeof addBuildings>[0];
  p?: (Parameters<typeof addPaths>[0][number] & { t?: 1 })[];
  t?: number[];
};

export type Chunk = {
  key: string;
  /** its corner, and its side (m) */
  x0: number;
  z0: number;
  size: number;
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

/** The region's ground as a function: the builder's grid, on the same two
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

/* --- Loading --------------------------------------------------------------------- */

const url = (path: string) => `${import.meta.env.BASE_URL}worlds/${WORLD_ID}/${path}`;

async function json<T>(path: string): Promise<T> {
  const res = await fetch(url(path));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

export const outskirts: { manifest: Manifest | null; chunks: Map<string, Chunk> } = { manifest: null, chunks: new Map() };

const listeners = new Set<() => void>();
export function subscribeOutskirts(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
/** The places worth going to out there (none until the manifest is in) */
const NO_PLACES: Place[] = [];
export const outskirtPlaces = () => outskirts.manifest?.places ?? NO_PLACES;

let starting: Promise<Manifest | null> | null = null;

/** Fetch the manifest (once) and give the world its ground beyond the campus.
    Null if this build has no world round it, or it can't be had. */
export function loadOutskirts(): Promise<Manifest | null> {
  starting ??= (async () => {
    try {
      const raw = await json<RawManifest>('manifest.json');
      const bin = atob(raw.terrain.dm);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const heights = Float32Array.from(new Int16Array(bytes.buffer), (v) => v / 10);
      if (heights.length !== raw.terrain.cols * raw.terrain.rows) throw new Error('terrain size');
      const { terrain: t, chunks, ...rest } = raw;
      // (the campus's own ground, asked for inside its rectangle, never comes back here)
      setOuterGround(outerGroundFrom(t, heights, CORE, groundAt), raw.bounds);
      outskirts.manifest = { ...rest, chunks: new Set(chunks) };
      for (const fn of listeners) fn();
      return outskirts.manifest;
    } catch (err) {
      console.warn('campus: no world beyond the campus;', err);
      return null;
    }
  })();
  return starting;
}

const loading = new Map<string, Promise<Chunk | null>>();

/** A chunk, fetched once: its buildings solid and its roads walkable from
    the moment this resolves. Null where the region has none. */
export function loadChunk(key: string): Promise<Chunk | null> {
  const m = outskirts.manifest;
  if (!m || !m.chunks.has(key)) return Promise.resolve(null);
  let p = loading.get(key);
  if (!p) {
    p = (async () => {
      try {
        const raw = await json<RawChunk>(`chunks/${key}.json`);
        const [i, j] = key.split('_').map(Number);
        const n = Math.round(m.chunk / m.coverCell);
        const cover = new Uint8Array(n * n);
        let at = 0;
        for (let k = 0; k + 1 < raw.c.length && at < cover.length; k += 2) {
          cover.fill(raw.c[k], at, Math.min(cover.length, at + raw.c[k + 1]));
          at += raw.c[k + 1];
        }
        const paths = raw.p ?? [];
        const strips = addPaths(paths);
        const chunk: Chunk = {
          key,
          x0: i * m.chunk,
          z0: j * m.chunk,
          size: m.chunk,
          cover,
          n,
          water: raw.wl ?? null,
          buildings: addBuildings(raw.b ?? []),
          strips: strips.flat(),
          trusses: strips.filter((_, k) => paths[k].t === 1),
          trees: (raw.t ?? []).map((v) => v / 10),
        };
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

/** The chunks within `reach` metres of a point, nearest first */
export function chunksNear(x: number, z: number, reach: number): string[] {
  const m = outskirts.manifest;
  if (!m) return [];
  const out: { key: string; d: number }[] = [];
  for (let i = Math.floor((x - reach) / m.chunk); i <= Math.floor((x + reach) / m.chunk); i++) {
    for (let j = Math.floor((z - reach) / m.chunk); j <= Math.floor((z + reach) / m.chunk); j++) {
      const key = `${i}_${j}`;
      if (!m.chunks.has(key)) continue;
      // from the point to the chunk's nearest edge
      const d = Math.hypot(x - clamp(x, i * m.chunk, (i + 1) * m.chunk), z - clamp(z, j * m.chunk, (j + 1) * m.chunk));
      if (d <= reach) out.push({ key, d });
    }
  }
  return out.sort((a, b) => a.d - b.d).map((c) => c.key);
}

/** (for tests) Forget everything fetched, and the ground with it */
export function resetOutskirts() {
  starting = null;
  loading.clear();
  outskirts.manifest = null;
  outskirts.chunks.clear();
  setOuterGround(null);
}
