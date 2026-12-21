/* thrown — a crash on two wheels throws you off.

   Head on into a wall on the motorcycle, the scooter or the skateboard, or
   a bail off the board at speed, and you leave the ride: through the air,
   tumbling, arms and legs going; down on the ground, sliding to a stop;
   a moment lying there; then up onto your feet, and the legs are yours
   again. Off a wall you go back the way you came, heels over head, and
   land on your back; off a bail you carry on the way you were going, head
   first, onto your front.

   Pure numbers: the scene moves you (its walking physics, with nothing you
   press counting till you're up) and draws the tumble (runner.ts
   poseThrown). */

import type { PlayerState } from './runner';

/** A crash this fast (m/s) throws you: into a wall, and off a bail */
export const THROW_SPEED = 8;
export const BAIL_THROW = 7;
/** How long you lie there once you've stopped, and how long getting up takes (s) */
export const LIE = 0.7;
export const GET_UP = 0.75;

export type Thrown = {
  phase: 'air' | 'down' | 'up';
  /** seconds into the phase */
  t: number;
  /** how far over you've turned (rad, + head first), and how fast */
  spin: number;
  rate: number;
  /** which way you land: on your front (1) or your back (−1); and the turn you were at as you hit the ground */
  face: 1 | -1;
  from: number;
  /** the way your body's pointed, held till you're up */
  facing: number;
  /** each tumble its own (0 … 1) */
  seed: number;
};

/**
 * Off the ride, now: thrown from where it is, at `speed` along (dx, dz).
 * `how`: a wall (back off it, onto your back) or a bail (on, the way you
 * were going, onto your front).
 */
export function throwOff(s: PlayerState, speed: number, dx: number, dz: number, how: 'wall' | 'bail') {
  const r = s.ride;
  const sp = Math.min(Math.abs(speed), 26);
  const wall = how === 'wall';
  // (off a wall: back the way you came, a third as fast; a bail: on, most of it kept)
  const keep = wall ? -0.32 : 0.6;
  const facing = Math.atan2(-dx, -dz);
  Object.assign(s, {
    mode: 'walk',
    x: r.x,
    z: r.z,
    y: r.y + 0.75,
    onDeck: r.onDeck,
    vx: dx * sp * keep,
    vz: dz * sp * keep,
    vy: 3.6 + sp * 0.17,
    speed: sp * Math.abs(keep),
    airborne: true,
    jump: false,
    facing,
    boarding: null,
  });
  s.thrown = { phase: 'air', t: 0, spin: 0, rate: (wall ? -1 : 1) * (5 + sp * 0.22), face: wall ? -1 : 1, from: 0, facing, seed: Math.random() };
  Object.assign(r, { drift: 0, tier: 0, driftTime: 0, boost: 0, held: false, thrown: 0 });
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** On by dt. Returns 'landed' the frame you hit the ground, 'up' the frame you're on your feet again */
export function stepThrown(s: PlayerState, dt: number): 'landed' | 'up' | null {
  const th = s.thrown;
  if (!th) return null;
  th.t += dt;
  if (th.phase === 'air') {
    th.spin += th.rate * dt;
    if (!s.airborne && th.t > 0.1) {
      th.phase = 'down';
      th.t = 0;
      // (settling onto your front or your back from wherever the tumble had got to: the short way)
      const flat = (th.face * Math.PI) / 2;
      th.from = flat + wrap(th.spin - flat);
      return 'landed';
    }
  } else if (th.phase === 'down') {
    if (th.t > LIE && Math.hypot(s.vx, s.vz) < 0.9) {
      th.phase = 'up';
      th.t = 0;
    }
  } else if (th.t > GET_UP) {
    s.thrown = null;
    return 'up';
  }
  return null;
}

const ease = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};

/**
 * How the body lies: tipped over by `tilt` (rad, + head first) about the
 * hips, the hips `hips` metres over where you stand (a body's thickness
 * off the ground, lying; standing height, up); `down`: how far flat you
 * are (0 tumbling or stood … 1 lying); `up`: how far through getting up.
 */
export function thrownBody(th: Thrown): { tilt: number; hips: number; down: number; up: number } {
  const flat = (th.face * Math.PI) / 2;
  if (th.phase === 'air') return { tilt: th.spin, hips: 0.95, down: 0, up: 0 };
  if (th.phase === 'down') {
    const k = ease(th.t / 0.2);
    return { tilt: th.from + (flat - th.from) * k, hips: 0.95 + (LYING - 0.95) * k, down: k, up: 0 };
  }
  // up: the body comes upright as the hips come up into a squat, the feet
  // under them; then stood. (The legs are folded to fit under the hips at
  // whatever height they are, runner.ts poseThrown: the feet stay on the
  // ground, not in it)
  const u = Math.max(0, Math.min(1, th.t / GET_UP));
  const tilt = flat * (1 - ease(u / 0.55));
  const hips = u < 0.45 ? LYING + (SQUAT - LYING) * ease(u / 0.45) : SQUAT + (0.95 - SQUAT) * ease((u - 0.45) / 0.55);
  return { tilt, hips, down: 1 - ease(u / 0.3), up: u };
}

/**
 * Lying on a slope, you lie along it, not level through it: the tip of the
 * body for ground that rises `slope` (radians) from your feet's end toward
 * your head's. `face`: onto your front (1, head the way you face) or your
 * back (−1); `down`: how far flat you are (thrownBody's).
 */
export const lieAlong = (tilt: number, face: 1 | -1, slope: number, down: number) => tilt - face * slope * down;

/** how high the hips are in the squat you come up through (m) */
const SQUAT = 0.5;

/** How high the hips are off the ground lying flat (m): half a body's depth, so nothing's in it */
export const LYING = 0.17;
