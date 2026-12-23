/* keepOff — the ground a game you're playing takes up (a court, a lawn
   court, the field you're kicking on), for as long as it's on. Everyone
   else on campus keeps off it: walkers turn back rather than walk onto it,
   anyone stood or sat on it when it starts walks off to its edge, and the
   pickup players and onlookers wait outside it. When the game ends the
   ground is given back, and they drift back to where they were.

   The games (hoopsGame.ts, tennisGame.ts, volleyGame.ts, spikeballGame.ts,
   kicking.ts) say what they take and who's playing on it; crowdSim.ts keeps
   everyone else off. No THREE here, so it stays testable. */

import type { Person } from './crowdSim';

/** A patch of ground: a box (centre, the unit vector along it, half its
    length and width) or, with `round`, a circle of radius `hu` */
export type PlayArea = { x: number; z: number; ux: number; uz: number; hu: number; hv: number; round?: boolean };

type Claim = { area: PlayArea; players: () => Iterable<Person | null | undefined>; clear: boolean };

const claims = new Map<string, Claim>();

/** A game takes this ground (again, if it already had some: the new area
    replaces it). `clear`: with a cut to it, so nobody's seen walking off:
    whoever's on it still isn't drawn there (a shootout, in its stadium) */
export function claimArea(game: string, area: PlayArea, players: () => Iterable<Person | null | undefined>, clear = false) {
  claims.set(game, { area, players, clear });
}

/** Whether what's at (x, z), if it isn't a game's own, is out of sight for now: on ground a game's cleared */
export function clearedAt(x: number, z: number): boolean {
  for (const c of claims.values()) if (c.clear && inArea(c.area, x, z)) return true;
  return false;
}

/** The game's over: its ground is anyone's again */
export function releaseArea(game: string) {
  claims.delete(game);
}

/** The ground taken now */
export function playAreas(): PlayArea[] {
  return [...claims.values()].map((c) => c.area);
}

/** Whether any ground is taken now */
export const anyClaimed = () => claims.size > 0;

/** Everyone playing on taken ground now (they're allowed on it) */
export function playersOnAreas(out: Set<Person>): Set<Person> {
  out.clear();
  for (const c of claims.values()) for (const w of c.players()) if (w) out.add(w);
  return out;
}

/** Whether (x, z) is on an area, or within `pad` metres of it */
export function inArea(a: PlayArea, x: number, z: number, pad = 0): boolean {
  const dx = x - a.x;
  const dz = z - a.z;
  if (a.round) return dx * dx + dz * dz < (a.hu + pad) * (a.hu + pad);
  const u = dx * a.ux + dz * a.uz;
  const v = -dx * a.uz + dz * a.ux;
  return Math.abs(u) < a.hu + pad && Math.abs(v) < a.hv + pad;
}

/** Whether (x, z) is on any taken ground (or within `pad` of it) */
export function onTaken(x: number, z: number, pad = 0): boolean {
  for (const c of claims.values()) if (inArea(c.area, x, z, pad)) return true;
  return false;
}

/** The nearest point off an area, `pad` metres past its edge, from a point on
    it; written into `out` (false, and `out` left alone, if it isn't on it) */
export function offArea(a: PlayArea, x: number, z: number, pad: number, out: [number, number]): boolean {
  const dx = x - a.x;
  const dz = z - a.z;
  if (a.round) {
    const r = a.hu + pad;
    const d = Math.hypot(dx, dz);
    if (d >= r) return false;
    // (right on the centre: out along the area's own way)
    const ux = d > 1e-6 ? dx / d : a.ux;
    const uz = d > 1e-6 ? dz / d : a.uz;
    out[0] = a.x + ux * r;
    out[1] = a.z + uz * r;
    return true;
  }
  let u = dx * a.ux + dz * a.uz;
  let v = -dx * a.uz + dz * a.ux;
  const hu = a.hu + pad;
  const hv = a.hv + pad;
  if (Math.abs(u) >= hu || Math.abs(v) >= hv) return false;
  // out across the nearer edge
  if (hu - Math.abs(u) < hv - Math.abs(v)) u = (u < 0 ? -1 : 1) * hu;
  else v = (v < 0 ? -1 : 1) * hv;
  out[0] = a.x + a.ux * u - a.uz * v;
  out[1] = a.z + a.uz * u + a.ux * v;
  return true;
}

/** The nearest point off all the taken ground from (x, z), into `out`; false
    if it's on none of it (two areas side by side: off one, then the other) */
export function offTaken(x: number, z: number, pad: number, out: [number, number]): boolean {
  let moved = false;
  for (let i = 0; i < 3; i++) {
    let any = false;
    for (const c of claims.values()) {
      if (offArea(c.area, x, z, pad, out)) {
        x = out[0];
        z = out[1];
        any = moved = true;
      }
    }
    if (!any) break;
  }
  if (moved) {
    out[0] = x;
    out[1] = z;
  }
  return moved;
}

/**
 * Whether your ride's drawn where it stands at (x, z). Not while a sprint's
 * on (it would stand between the runner and the camera), nor parked on
 * ground a game has taken: left on the court, it isn't stood in the middle
 * of the 2-on-2. Ridden, it's always drawn.
 */
export function rideShown(sprinting: boolean, parked: boolean, x: number, z: number): boolean {
  if (sprinting) return false;
  return !parked || !onTaken(x, z, 0.8);
}
