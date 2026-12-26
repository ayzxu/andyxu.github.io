/* volleyTouch — the instant a volleyball's in somebody's hands.

   A touch used to be a moment with no length: the ball came down one way
   and the next frame was going off another, wherever the hands had got to.
   Here it's something that happens to a ball and a pair of hands:

   - it's seen coming. A press picks the moment the ball's best met, a
     little ahead (`whenToMeet`), so your hands and the step you take to it
     can be there for it, on time, instead of after it;
   - it gives. The ball sinks into the hands as far as it was going, and is
     pushed out the way it's sent (softBall.ts): it never changes its mind
     from one frame to the next. A set's cushioned, a pass a little, a spike
     hardly at all;
   - and the hands go with it, for as long as it's on them (`onBall`,
     `goWith`), and then on through.

   How the ball flies, and who gets to it, is volleyGame.ts's: this is only
   when, and how it looks. Plain numbers, nothing allocated a frame. */

import { ease } from './contact';
import type { GiveOf } from './softBall';


/* --- The ball, giving ------------------------------------------------------------------------------- */

/** How each touch gives: how quickly the ball's off again (per second), and
    the furthest it sinks in on the way (m) */
export const GIVE = {
  set: [20, 0.11],
  pass: [34, 0.065],
  over: [30, 0.08],
  tip: [26, 0.08],
  serve: [60, 0.05],
  spike: [70, 0.06],
  block: [70, 0.05],
} satisfies Record<string, GiveOf>;

/* --- Being there on time ------------------------------------------------------------------------------ */

/**
 * Something at `x`, going at `v`, brought to `to` to be there, and stopped,
 * `left` seconds from now: on by dt, into `out` (where, how fast). It sets off
 * easily and pulls up as easily (a smooth curve from here to there, taken
 * again each frame from wherever it's got to, so `to` may change its mind).
 */
export function arrive(x: number, v: number, to: number, left: number, dt: number, out: number[]) {
  if (left <= dt) {
    out[0] = to;
    out[1] = 0;
    return;
  }
  const s = dt / left;
  const s2 = s * s;
  const s3 = s2 * s;
  out[0] = (2 * s3 - 3 * s2 + 1) * x + (s3 - 2 * s2 + s) * left * v + (3 * s2 - 2 * s3) * to;
  out[1] = ((6 * s2 - 6 * s) / left) * (x - to) + (3 * s2 - 4 * s + 1) * v;
}

/**
 * One frame of a step, `by` (x, z), kept to what legs can do: no faster than
 * `most` (m/s) however late it's asked for, and no quicker off the mark or
 * to a stop than `acc` (m/s²). `was`: how fast the last one went (x, z), and
 * then how fast this one does. Left to `arrive`, somebody with a thirtieth of
 * a second to go a metre goes a metre in a thirtieth of a second.
 */
export function legsOnly(by: number[], was: number[], most: number, acc: number, dt: number) {
  let vx = by[0] / dt;
  let vz = by[1] / dt;
  const v = Math.hypot(vx, vz);
  if (v > most) {
    vx *= most / v;
    vz *= most / v;
  }
  const ax = vx - was[0];
  const az = vz - was[1];
  const a = Math.hypot(ax, az);
  if (a > acc * dt) {
    vx = was[0] + (ax / a) * acc * dt;
    vz = was[1] + (az / a) * acc * dt;
  }
  was[0] = vx;
  was[1] = vz;
  by[0] = vx * dt;
  by[1] = vz * dt;
}

/* --- Your hands on it ------------------------------------------------------------------------------- */

/** How your hands meet it: the platform, the fingers, or the open palm */
export type Hold = 'bump' | 'set' | 'palm';

/** How long each has it (s), how long it takes to let go of it after, and how far the hands go with it (m) */
const HAS: Record<Hold, [on: number, off: number, far: number]> = { bump: [0.05, 0.17, 0.15], set: [0.07, 0.17, 0.3], palm: [0.02, 0.09, 0.16] };

/** How much your hands are on it, `t` seconds after the touch */
export const onBall = (how: Hold, t: number) => (t < 0 ? 0 : 1 - ease((t - HAS[how][0]) / HAS[how][1]));

/** and where: with it from `from`, as far as they go, into `out` */
export function goWith(how: Hold, from: readonly number[], b: { x: number; y: number; z: number }, out: number[]) {
  const dx = b.x - from[0];
  const dy = b.y - from[1];
  const dz = b.z - from[2];
  const d = Math.hypot(dx, dy, dz);
  // (slower and slower as they run out of arm, not stopped short)
  const far = HAS[how][2];
  const k = d > 1e-6 ? (far * (1 - Math.exp(-d / far))) / d : 0;
  out[0] = from[0] + dx * k;
  out[1] = from[1] + dy * k;
  out[2] = from[2] + dz * k;
}

/* --- When to meet it --------------------------------------------------------------------------------- */

/** The ball against you, some time from now: how far off (m, on the level), how high over your feet, and whether it could be played there at all */
export type Off = { dist: number; rel: number; ok: boolean };

/** The least time between a press and the touch (s): your arms are out already, they've only to go through it */
export const SOONEST = 0.035;
const LOOK = 1 / 120;
/** how fast you step to it, setting off and pulling up and all (m/s) */
const STEP = 3;

/**
 * How long from now (s) to play a ball you've pressed for: as near as it
 * comes to `meet` over your feet and `room` in front of them, which is where
 * the hands want it, but not before they can be there (`need` seconds) and
 * not later than `most`. A ball that only gets further away is played as soon
 * as you can get to it: `soonest`. (`clock`: the ball's own. It's looked at at
 * the same moments of it each frame, so the answer doesn't flicker. `had`: how
 * much of a step to it you've taken already, m: the rest of it takes time too.)
 */
export function whenToMeet(at: (t: number, out: Off) => void, meet: number, room: number, need: number, most: number, soonest = SOONEST, clock = 0, had = 9): number {
  let best = soonest;
  let bs = Infinity;
  const first = Math.ceil((clock + soonest) / LOOK - 1e-6) * LOOK - clock;
  for (let t = soonest, k = 0; t <= Math.max(soonest, most) + 1e-9; t = Math.max(t, first + LOOK * k++)) {
    at(t, seen);
    if (!seen.ok) continue;
    const s = Math.abs(seen.rel - meet) + 1.1 * Math.max(0, seen.dist - room - 0.1) + 0.5 * Math.max(0, room - 0.2 - seen.dist) + 14 * Math.max(0, need - t) + 2.5 * Math.max(0, seen.dist - room - had - STEP * t) + 0.2 * t;
    if (s < bs) {
      bs = s;
      best = t;
    }
  }
  return best;
}
const seen: Off = { dist: 0, rel: 0, ok: false };
