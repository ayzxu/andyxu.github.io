/* water — the water in the cities, for whatever goes in it: where there is
   any, how deep, and how high its surface stands this moment. The bay, the
   ocean and its surf, the rivers, creeks, lakes and ponds.

   What's drawn (baySea.ts, and the rivers' own sheets) and what floats
   (swim.ts, craft.ts, the boats of bayLife.ts) both go by the same height:
   the swell, the surf (surf.ts), and the ripples whatever's in it has made
   (ripples.ts). */

import { COVER, outskirts, type Chunk, type World } from './outskirts';
import { groundAt, setSea } from './world';
import { seaAt } from './baySea';
import { lapAt } from './lap';
import { offBeach, surfAt, WAVE } from './surf';
import type { Floating, Ripples } from './ripples';

export const water = {
  /** the clock its waves run on (s), and whether they do (the plain setting's is flat) */
  time: 0,
  moves: 1,
  /** the ripples round you, if the setting has them */
  ripples: null as Ripples | null,
  /** the whole of what the 'physics' setting does: every hull and stroke, felt by everything else afloat */
  real: false,
  /** what's in it this frame: anything afloat says so, and it's emptied once they've been worked out */
  floats: [] as Floating[],
};

export type Water = {
  /** where its surface is with nothing moving it, and its bed under here (m, both as heights) */
  level: number;
  bed: number;
  sea: boolean;
};

let last: Chunk | undefined;
const chunkAt = (x: number, z: number): Chunk | undefined => {
  if (last && x >= last.x0 && z >= last.z0 && x < last.x0 + last.size && z < last.z0 + last.size && outskirts.chunks.get(last.key) === last) return last;
  for (const w of outskirts.worlds) {
    if (x < w.bounds.minX || x > w.bounds.maxX || z < w.bounds.minZ || z > w.bounds.maxZ) continue;
    const c = outskirts.chunks.get(`${w.def.id}/${Math.floor((x - w.def.dx) / w.chunk)}_${Math.floor((z - w.def.dz) / w.chunk)}`);
    if (c) return (last = c);
  }
  return undefined;
};
const wetCell = (c: Chunk, x: number, z: number) => {
  const i = Math.min(c.n - 1, Math.floor(((x - c.x0) / c.size) * c.n));
  const j = Math.min(c.n - 1, Math.floor(((z - c.z0) / c.size) * c.n));
  return c.cover[j * c.n + i] === COVER.water;
};
/** The world on the sea that a place is in, if it's in one */
const coast = (x: number, z: number): World | undefined => outskirts.worlds.find((w) => w.sea !== null && x >= w.bounds.minX && x <= w.bounds.maxX && z >= w.bounds.minZ && z <= w.bounds.maxZ);
/** (past what's loaded, the sea's there all the same) */
const openSea = (x: number, z: number): number | null => {
  const w = coast(x, z);
  return w && w.sea !== null && w.coarse(x - w.def.dx, z - w.def.dz) < w.sea - 0.3 && groundAt(x, z) < w.sea ? w.sea : null;
};
/** Whether the map has water at a place */
const mapped = (x: number, z: number) => {
  const c = chunkAt(x, z);
  return c ? c.water !== null && wetCell(c, x, z) : openSea(x, z) !== null;
};

/** The level of the water at a place, or null where it's dry */
export function levelAt(x: number, z: number): number | null {
  const c = chunkAt(x, z);
  if (!c) return openSea(x, z);
  const level = c.water ?? c.world.sea;
  if (level === null) return null;
  if (c.water !== null && wetCell(c, x, z)) return level;
  // (its edge goes in steps, a cell at a time: just past it the water's as far as the ground's below it)
  if (groundAt(x, z) > level - 0.04) return null;
  for (const [i, j] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) if (mapped(x + i, z + j)) return level;
  return null;
}
export const wetAt = (x: number, z: number) => levelAt(x, z) !== null;

const ROUND = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
const OUT = [3, 6, 10, 15, 21, 28];
/** How far it is to dry land, more or less (m, as far as 28) */
function offShore(x: number, z: number): number {
  for (const r of OUT) for (const [i, j] of ROUND) if (!mapped(x + i * r, z + j * r)) return r;
  return OUT[OUT.length - 1] + 6;
}

/** The water at a place, or null where it's dry. The map only has its bed a
    metre down; it's as deep as you'd think, the further out the deeper. */
export function waterAt(x: number, z: number): Water | null {
  const level = levelAt(x, z);
  if (level === null) return null;
  const world = chunkAt(x, z)?.world ?? coast(x, z);
  const sea = world?.sea !== null && world?.sea !== undefined && Math.abs(level - world.sea) < 0.5;
  const shallow = Math.max(0.05, level - groundAt(x, z));
  const further = Math.min(1, Math.max(0, (shallow - 0.75) / 0.25));
  let deep = shallow;
  if (further > 0) {
    const u = sea && world ? offBeach(x - world.def.dx, z) : Infinity;
    // (Ocean Beach shelves; everywhere else drops off)
    deep += further * (u < 420 && u > 0 ? u * 0.026 : Math.min(6, offShore(x, z) * 0.26));
  }
  return { level, bed: level - deep, sea };
}

const bayOf = (x: number): World | undefined => outskirts.worlds.find((w) => w.sea !== null && x >= w.bounds.minX && x <= w.bounds.maxX);

/** How far over its level the water stands at a place this moment, swell and surf and ripples (m) */
export function swellAt(x: number, z: number, sea: boolean): number {
  let y = 0;
  if (water.moves) {
    const w = sea ? bayOf(x) : undefined;
    y = w ? seaAt(x, z, water.time, w.def.dx) + surfAt(x - w.def.dx, z, water.time).y : lapAt(x, z, water.time);
  }
  // (only where what's afloat really makes them: otherwise they're only for show)
  return water.ripples && water.real ? y + water.ripples.at(x, z) : y;
}

/** The height of the water's surface at a place this moment, or null where it's dry */
export function surfaceAt(x: number, z: number): number | null {
  const level = levelAt(x, z);
  if (level === null) return null;
  const sea = chunkAt(x, z)?.world.sea ?? bayOf(x)?.sea ?? null;
  return level + swellAt(x, z, sea !== null && Math.abs(level - sea) < 0.5);
}

/** The surf there, if it's off Ocean Beach */
export function breakersAt(x: number, z: number) {
  const w = water.moves ? bayOf(x) : undefined;
  return w ? surfAt(x - w.def.dx, z, water.time) : null;
}

/** Which way the water itself is going at a place (m/s): the white water of a broken wave takes you in with it */
export function flowAt(x: number, z: number): [number, number] {
  const s = breakersAt(x, z);
  if (!s || s.height < 0.2) return [0, 0];
  const push = s.broken * Math.min(1, s.height) * WAVE.speed * 0.62 * Math.exp(-(((s.ahead - 1) / 5) ** 2));
  return [push * 0.9948, -push * 0.102];
}

/** Whether there's any water about, within `reach` of a place (m), more or less, and where: looked for quickly */
export function anyWater(x: number, z: number, reach: number): { x: number; z: number } | null {
  for (const r of [0, 6, 14, 26, 40, 56, 74]) {
    if (r > reach) break;
    for (let i = 0, n = Math.max(1, Math.min(18, Math.round(r * 0.8))); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r;
      const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
      if (levelAt(px, pz) !== null) return { x: px, z: pz };
    }
  }
  return null;
}

/** The nearest water to a place that's at least so deep, within `reach` (m) */
export function nearestWater(x: number, z: number, reach: number, deep = 1.1): { x: number; z: number } | null {
  for (let r = 0; r <= reach; r += r < 12 ? 2 : 5)
    for (let i = 0, n = Math.max(1, Math.round(r * 0.9)); i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
      const w = waterAt(px, pz);
      if (w && w.level - w.bed >= deep) return { x: px, z: pz };
    }
  return null;
}

// (what's under your feet out in it is its bed: world.ts asks)
setSea((x, z) => {
  const w = waterAt(x, z);
  return w ? w.bed : null;
});
