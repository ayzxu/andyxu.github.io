/* bayBerths — where San Francisco's boats are tied up: beside every finger of
   its marinas, and bow out from a dock that has none, wherever there's room
   for the whole of a hull. */

import type { Building } from './world';

/** A share, 0…1, from a number, the same every time */
export const share = (seed: number, salt = 0) => {
  let h = Math.imul((seed | 0) ^ (salt * 0x9e3779b1), 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/** Whether a place is in a ring */
export const inside = (ring: [number, number][], x: number, z: number) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i];
    const [c, d] = ring[j];
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
};

/** Each side of a building: where it starts, the way it runs, the way out from it and how long it is */
export function edges(b: Building, fn: (x: number, z: number, ux: number, uz: number, nx: number, nz: number, len: number) => void) {
  let area = 0;
  const r = b.ring;
  r.forEach(([x, z], i) => {
    const [c, d] = r[(i + 1) % r.length];
    area += x * d - c * z;
  });
  const s = area > 0 ? 1 : -1;
  r.forEach(([x, z], i) => {
    const [c, d] = r[(i + 1) % r.length];
    const len = Math.hypot(c - x, d - z);
    if (len < 1) return;
    const [ux, uz] = [(c - x) / len, (d - z) / len];
    fn(x, z, ux, uz, s * uz, -s * ux, len);
  });
}

export type Berth = { x: number; z: number; yaw: number; kind: 'moored' | 'cruiser' | 'crab' | 'skiff'; seed: number; scale: number };
/** Two boats' middles are never nearer than this (m) */
export const APART = 3.6;

/** Points round a boat at its berth: bow to stern, and out to either side */
export const hullOf = (b: { x: number; z: number; yaw: number; scale: number }): [number, number][] => {
  const [nx, nz] = [Math.sin(b.yaw), Math.cos(b.yaw)];
  return [-5.6, -3, 0, 3, 5.6].flatMap((a) => [-1.6, 0, 1.6].map((o): [number, number] => [b.x + (nx * a - nz * o) * b.scale, b.z + (nz * a + nx * o) * b.scale]));
};

/** The boats at a dock. `wet` says where there's open water, `wharf` that it's the fishing fleet's, and `there` which are tied up already */
export function berthsAt(dock: Building, wet: (x: number, z: number) => boolean, wharf: boolean, there: Berth[]): Berth[] {
  const made: Berth[] = [];
  const moor = (x: number, z: number, hx: number, hz: number, room: number) => {
    const seed = Math.round(x * 3 + z * 5) & 0xffff;
    if (share(seed, 1) < 0.16) return;
    const r = share(seed, 2);
    const berth: Berth = {
      x,
      z,
      yaw: Math.atan2(hx, hz) + (share(seed, 3) < 0.7 ? 0 : Math.PI),
      kind: wharf && r < 0.7 ? 'crab' : r < 0.68 ? 'moored' : r < 0.9 ? 'cruiser' : 'skiff',
      seed,
      scale: Math.min(room, 0.78 + 0.28 * share(seed, 4)),
    };
    if ([...there, ...made].some((o) => Math.hypot(o.x - x, o.z - z) < APART)) return;
    // (a smaller boat for a narrower slip, down to six metres or so)
    for (; berth.scale > 0.55; berth.scale *= 0.86)
      if (hullOf(berth).every(([px, pz]) => wet(px, pz))) {
        made.push(berth);
        return;
      }
  };
  edges(dock, (x, z, ux, uz, nx, nz, len) => {
    // along a finger, or a long dock: beside it
    if (len > 7) {
      const n = Math.max(1, Math.floor(len / 13));
      for (let k = 0; k < n; k++) {
        const d = ((k + 0.5) / n) * len;
        for (const off of [1.85, 1.4]) moor(x + ux * d + nx * off, z + uz * d + nz * off, ux, uz, (Math.min(13, len) + 1.5) / 11.6);
      }
    }
    // and in the open, bow out from it
    if (len > 24) for (let d = 3.2; d < len - 2.4; d += 5.1) moor(x + ux * d + nx * 6.6, z + uz * d + nz * 6.6, nx, nz, 1);
  });
  return made;
}
