/* lawn — where the lawn games are set out: a grass volleyball court (a
   net between two poles and rope lines pegged into the grass) and a
   spikeball set, both on the Cut, and a finder for other level patches of
   open lawn that the people out on the grass (campusLife.ts) use too.

   Pure layout: no meshes. A patch is a rectangle in its own frame (as a
   pitch is: u along its length, v across, pitches.ts's pitchLocal and
   pitchWorld work on it), on level grass with no path, building, tree,
   pitch, carnival booth, busker or other lawn game in it or close by.
   LawnProps.tsx draws the nets and lines; the games (volleyGame.ts,
   spikeballGame.ts) and the people (campusLife.ts) play on them. */

import { CHESS_TABLE, LANDMARKS, PITCHES, TREES, addPost, floorAt, groundAt, isFree, onGrass } from './world';
import { onMidway } from './carnival';
import { pitchLocal, pitchWorld } from './pitches';
import { buskSpots } from './busking';

/** A patch of lawn: its centre (and the ground there), the unit vector
    along its length, and half its length and width (the lines, or the
    space that's needed; `pad` more round it is clear too) */
export type Patch = { x: number; z: number; y: number; ux: number; uz: number; hu: number; hv: number; pad: number };

export type LawnCourt = Patch & { kind: 'volley' | 'spike' };

/** Grass doubles (2-on-2) volleyball: a 16 × 8 m court, the net 2.43 m */
export const VOLLEY = { hu: 8, hv: 4, net: 2.43, netDepth: 1, poleOut: 0.9, pad: 3 };
/** A spikeball (roundnet) set: the net's rim 0.46 m across (radius), 0.23 m
    up; the no-serve circle round it 1.83 m; room to play out to about 5 m */
export const SPIKE = { rim: 0.46, high: 0.23, noServe: 1.83, room: 5.2, pad: 1.5 };

/** Lawn here: level grass, not a path, a lot or a step (nor open paving,
    which is as flat and as empty: a yoga class was out on the concrete) */
export function lawn(x: number, z: number, g: number, tilt = 0.35) {
  return onGrass(x, z) && floorAt(x, z).y - groundAt(x, z) < 0.02 && Math.abs(groundAt(x, z) - g) < tilt;
}

function nearPitch(x: number, z: number, pad: number) {
  return PITCHES.some((p) => {
    const [u, v] = pitchLocal(p, x, z);
    return Math.abs(u) < p.len / 2 + p.run[0] + pad && Math.abs(v) < p.wid / 2 + p.run[1] + pad;
  });
}

/** Whether a point is inside a patch (with `pad` more round it) */
export function inPatch(p: Patch, x: number, z: number, pad = 0): boolean {
  const [u, v] = pitchLocal(p, x, z);
  return Math.abs(u) < p.hu + pad && Math.abs(v) < p.hv + pad;
}

/** Patches already given out (games first, then the people on the grass) */
export const taken: Patch[] = [];

const overlaps = (a: Patch, x: number, z: number, hu: number, hv: number, pad: number) =>
  Math.hypot(a.x - x, a.z - z) < Math.hypot(a.hu + a.pad, a.hv + a.pad) + Math.hypot(hu + pad, hv + pad) + 2;

/** How the rectangle (centre x, z; along ux, uz; half sizes hu, hv) sits:
    null if it can't go there, else how much more lawn there is round it */
function fits(x: number, z: number, ux: number, uz: number, hu: number, hv: number, pad: number, tilt: number): number | null {
  const g = groundAt(x, z);
  const fu = hu + pad;
  const fv = hv + pad;
  // the corners and edges, and a grid inside, every ~2.5 m
  const nu = Math.max(2, Math.ceil((2 * fu) / 2.5));
  const nv = Math.max(2, Math.ceil((2 * fv) / 2.5));
  const p = { x, z, ux, uz };
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const [px, pz] = pitchWorld(p, -fu + (2 * fu * i) / nu, -fv + (2 * fv * j) / nv);
      if (!lawn(px, pz, g, tilt)) return null;
      if (!isFree(px, pz, 1.2, groundAt(px, pz))) return null;
      if (onMidway(px, pz, 4) || nearPitch(px, pz, 3)) return null;
    }
  // trees: no trunk near (a crown hangs over ~3 m)
  for (const [tx, tz] of TREES) {
    if (Math.abs(tx - x) > fu + fv + 6 || Math.abs(tz - z) > fu + fv + 6) continue;
    const [u, v] = pitchLocal(p, tx, tz);
    if (Math.abs(u) < fu + 3.5 && Math.abs(v) < fv + 3.5) return null;
  }
  // more lawn beyond the pad is better (the ball goes out sometimes)
  let more = 0;
  for (const d of [2, 4]) {
    for (const [su, sv] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const [px, pz] = pitchWorld(p, su * (fu + d), sv * (fv + d));
      if (lawn(px, pz, g, tilt + 0.15)) more++;
    }
  }
  return more;
}

/**
 * A level patch of open lawn (half sizes hu × hv, `pad` clear round it)
 * between `from` and `to` metres from (cx, cz), turned whichever way fits
 * best, and clear of everything given out already (`taken`). Puts it in
 * `taken` and returns it, or null. `step` is how finely it looks.
 */
export function findLawn(cx: number, cz: number, hu: number, hv: number, pad: number, from: number, to: number, opts: { tilt?: number; step?: number; turns?: number; keep?: boolean } = {}): Patch | null {
  const { tilt = 0.35, step = 2, turns = 12, keep = true } = opts;
  const busk = buskSpots();
  type Fit = { x: number; z: number; ux: number; uz: number; score: number };
  let best = null as Fit | null;
  for (let r = from; r <= to; r += step) {
    const around = Math.max(1, Math.round((2 * Math.PI * r) / (step * 2)));
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2 + r * 0.37;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (taken.some((t) => overlaps(t, x, z, hu, hv, pad))) continue;
      if (busk.some((s) => Math.hypot(s.x - x, s.z - z) < Math.hypot(hu + pad, hv + pad) + 9)) continue;
      if (CHESS_TABLE && Math.hypot(CHESS_TABLE.x - x, CHESS_TABLE.z - z) < Math.hypot(hu + pad, hv + pad) + 6) continue;
      if (!isFree(x, z, 1)) continue;
      for (let t = 0; t < turns; t++) {
        const yaw = (t / turns) * Math.PI;
        const ux = Math.cos(yaw);
        const uz = Math.sin(yaw);
        const more = fits(x, z, ux, uz, hu, hv, pad, tilt);
        if (more === null) continue;
        // a little nearer the centre is a little better
        const score = more - r * 0.01;
        if (!best || score > best.score) best = { x, z, ux, uz, score };
      }
    }
    // the nearest ring with a fit that has room round it all the way wins
    if (best && best.score > 15) break;
  }
  if (!best) return null;
  const patch: Patch = { x: best.x, z: best.z, y: groundAt(best.x, best.z), ux: best.ux, uz: best.uz, hu, hv, pad };
  if (keep) taken.push(patch);
  return patch;
}

let courts: { volley: LawnCourt | null; spike: LawnCourt | null } | null = null;

/** The volleyball court and the spikeball set, on the Cut (worked out once;
    the volleyball poles and the spikeball frame are solid) */
export function lawnCourts(): { volley: LawnCourt | null; spike: LawnCourt | null } {
  if (courts) return courts;
  const cut = LANDMARKS.find((l) => l.n === 'The Cut') ?? { x: 0, z: 0 };
  const v = findLawn(cut.x, cut.z, VOLLEY.hu, VOLLEY.hv, VOLLEY.pad, 0, 90);
  const s = findLawn(v ? v.x : cut.x, v ? v.z : cut.z, SPIKE.room, SPIKE.room, SPIKE.pad, v ? 18 : 0, 80);
  courts = { volley: v ? { ...v, kind: 'volley' } : null, spike: s ? { ...s, kind: 'spike' } : null };
  if (v) for (const t of [-1, 1]) {
    const [x, z] = pitchWorld(v, 0, t * (VOLLEY.hv + VOLLEY.poleOut));
    addPost(x, z, 0.05, VOLLEY.net, 'pier');
  }
  if (s) addPost(s.x, s.z, SPIKE.rim, SPIKE.high, 'pier');
  return courts;
}

/** Volleyball's net's height at a point across it (it sags a touch in the middle) */
export const volleyNetAt = (v: number) => VOLLEY.net - 0.04 * Math.max(0, 1 - Math.abs(v) / (VOLLEY.hv + VOLLEY.poleOut));

/** The lawn games' second button, pressed this frame: Q, a right click or the
    touch Set / Smash button (CampusWindow sets it, Ballgames passes it on) */
export const lawnInput = { alt: false };
