/* mapCity — the cities on the maps, all of each of them: drawn small once by
   the builder (tools/world/build-map.mjs: its ground as a picture, its roads
   as lines, its parks' and schools' names), and, closer in, building by
   building, from the same files the world itself is made of, fetched for
   wherever you're looking on the map whether you've been there or not.

   Nothing's fetched till a map with a city on it is up. A world with no
   small map is shown from the air (its overview), as they used to be. */

import type { MapPlace } from './campusMap';
import { DATA, outskirts, rawChunk, type RawChunk, type World } from './outskirts';

type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };

/** Its file: `roads` by squares: [how much it matters (0 the most … 3), its width (m), x, z, then each point from the last …], in `step`s; `names`: [0 a park, 1 a school; its name; where; how big across (m)] */
export type RawCityMap = {
  v: number;
  picture: { x0: number; z0: number; w: number; h: number; cell: number };
  /** its roads' points are in steps this long (m) */
  step: number;
  roads: Record<string, number[][]>;
  names: [number, string, number, number, number][];
};

/** Roads that matter as much as each other, near each other: by how wide they are, in metres */
export type RoadLines = { rank: number; width: number; path: Path2D };
export type CityMap = {
  picture: { at: Rect; image: HTMLImageElement | null };
  squares: { box: Rect; lines: RoadLines[] }[];
  names: MapPlace[];
};

/** How much a road `w` metres wide matters, where that's all there is to go by (the campus's own) */
export const rankOf = (w: number) => (w >= 12 ? 0 : w >= 10 ? 1 : w >= 7.5 ? 2 : 3);

/** The lines of a square of the file, each as its points in the campus's frame */
export function pointsOf(line: number[], step: number, dx: number, dz: number): [number, number][] {
  let [x, z] = [line[2], line[3]];
  const out: [number, number][] = [[x * step + dx, z * step + dz]];
  for (let k = 4; k + 1 < line.length; k += 2) out.push([(x += line[k]) * step + dx, (z += line[k + 1]) * step + dz]);
  return out;
}

export function namesOf(raw: RawCityMap, dx: number, dz: number): MapPlace[] {
  return raw.names.map(([kind, n, x, z, side]) => ({
    id: n,
    n,
    x: x + dx,
    z: z + dz,
    kind: kind ? 'hall' : 'green',
    // (after the campus's own, and the bigger the sooner)
    rank: (kind ? 60 : 80) + Math.min(39, side / 25),
    from: Math.min(1.2, (kind ? 95 : 70) / Math.max(20, side)),
  }));
}

function made(raw: RawCityMap, w: World, image: HTMLImageElement): CityMap {
  const { dx, dz } = w.def;
  const { x0, z0, cell } = raw.picture;
  const squares = Object.values(raw.roads).map((lines) => {
    const box: Rect = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    const by = new Map<number, RoadLines>();
    for (const l of lines) {
      const id = l[0] * 100 + l[1];
      let to = by.get(id);
      if (!to) by.set(id, (to = { rank: l[0], width: l[1], path: new Path2D() }));
      pointsOf(l, raw.step, dx, dz).forEach(([x, z], i) => {
        if (i) to.path.lineTo(x, z);
        else to.path.moveTo(x, z);
        box.minX = Math.min(box.minX, x);
        box.maxX = Math.max(box.maxX, x);
        box.minZ = Math.min(box.minZ, z);
        box.maxZ = Math.max(box.maxZ, z);
      });
    }
    return { box, lines: [...by.values()] };
  });
  return {
    picture: { at: { minX: x0 + dx, minZ: z0 + dz, maxX: x0 + dx + raw.picture.w * cell, maxZ: z0 + dz + raw.picture.h * cell }, image },
    squares,
    names: namesOf(raw, dx, dz),
  };
}

const maps = new Map<string, CityMap | 'coming' | 'none'>();
const waiting = new Set<() => void>();
const tell = () => {
  const all = [...waiting];
  waiting.clear();
  for (const fn of all) fn();
};
/** A city drawn small, if it's in (`ready` is told when it is, or that there's none: 'none') */
export function cityMap(w: World, ready: () => void): CityMap | 'none' | null {
  const had = maps.get(w.def.id);
  if (had && had !== 'coming') return had;
  waiting.add(ready);
  if (!had) {
    maps.set(w.def.id, 'coming');
    const base = `${DATA}${w.def.id}/`;
    const image = new Image();
    const seen = new Promise<void>((ok, no) => {
      image.onload = () => ok();
      image.onerror = () => no(new Error('no picture'));
    });
    image.src = `${base}map.png`;
    void Promise.all([
      fetch(`${base}map.json`).then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<RawCityMap>;
      }),
      seen,
    ])
      .then(([raw]) => maps.set(w.def.id, raw.v === 1 ? made(raw, w, image) : 'none'))
      .catch(() => maps.set(w.def.id, 'none'))
      .then(tell);
  }
  return null;
}

/* --- Building by building ---------------------------------------------------------------- */

/** The most of a city's squares fetched at a time, and kept */
const AT_ONCE = 8;
const KEPT = 700;
export type Near = { key: string; world: World; i: number; j: number; x0: number; z0: number; size: number };
const files = new Map<string, RawChunk | null>();
const fetching = new Set<string>();

/** The squares of the cities in view, the middle of it first */
export function squaresIn(view: Rect): Near[] {
  const [x, z] = [(view.minX + view.maxX) / 2, (view.minZ + view.maxZ) / 2];
  const out: (Near & { d: number })[] = [];
  for (const w of outskirts.worlds) {
    const { dx, dz } = w.def;
    const at = (v: number, off: number) => Math.floor((v - off) / w.chunk);
    const b = w.bounds;
    if (b.minX > view.maxX || b.maxX < view.minX || b.minZ > view.maxZ || b.maxZ < view.minZ) continue;
    for (let i = at(Math.max(view.minX, b.minX), dx); i <= at(Math.min(view.maxX, b.maxX), dx); i++)
      for (let j = at(Math.max(view.minZ, b.minZ), dz); j <= at(Math.min(view.maxZ, b.maxZ), dz); j++) {
        if (!w.has(i, j)) continue;
        const [x0, z0] = [i * w.chunk + dx, j * w.chunk + dz];
        out.push({ key: `${w.def.id}/${i}_${j}`, world: w, i, j, x0, z0, size: w.chunk, d: Math.hypot(x0 + w.chunk / 2 - x, z0 + w.chunk / 2 - z) });
      }
  }
  return out.sort((a, b) => a.d - b.d);
}

/** One of them as it's filed, if it's here; else it's sent for (as many at a time as is fair), and `ready` told when it comes */
export function fileOf(s: Near, ready: () => void): RawChunk | null {
  const had = files.get(s.key);
  if (had !== undefined) {
    // (kept, the ones looked at last)
    files.delete(s.key);
    files.set(s.key, had);
    return had;
  }
  if (fetching.has(s.key) || fetching.size >= AT_ONCE) return null;
  fetching.add(s.key);
  void rawChunk(s.world.def.id, s.i, s.j)
    .catch(() => null)
    .then((raw) => {
      fetching.delete(s.key);
      files.set(s.key, raw);
      for (const key of files.keys()) {
        if (files.size <= KEPT) break;
        files.delete(key);
      }
      ready();
    });
  return null;
}
