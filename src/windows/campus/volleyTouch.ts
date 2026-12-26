/* volleyTouch — the instant a volleyball's in somebody's hands.

   A touch used to be a moment with no length: the ball came down one way
   and the next frame was going off another, wherever the hands had got to.
   Here it's something that happens to a ball and a pair of hands:

   - it's seen coming. A press picks the moment the ball's best met, a
     little ahead (`whenToMeet`), so your hands and the step you take to it
     can be there for it, on time, instead of after it;
   - it gives. The ball sinks into the hands as far as it was going, and is
     pushed out the way it's sent (`SoftBall`): it never changes its mind
     from one frame to the next. A set's cushioned, a pass a little, a spike
     hardly at all;
   - and the hands go with it, for as long as it's on them (`onBall`,
     `goWith`), and then on through.

   How the ball flies, and who gets to it, is volleyGame.ts's: this is only
   when, and how it looks. Plain numbers, nothing allocated a frame. */

import { ease } from './contact';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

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
} as const;

/** One pair of hands to another (picked up, tossed, dropped): how quickly it's all theirs (per second), and the most of its speed it's carried on at (m/s) */
const OVER = 17;
const FLUNG = 9;
/** and the fastest it crosses to them (m/s) */
const FASTEST = 24;

/**
 * Where the ball's drawn: where it is, and as far off that as it still has
 * to go from how it was going before (a critically damped spring, so it's
 * neither jerked nor bounced about).
 */
export class SoftBall {
  /** how far off (m), and how fast that's changing */
  private readonly o = [0, 0, 0];
  private readonly v = [0, 0, 0];
  private quick = OVER;
  /** where it was drawn, and how fast that was going */
  private readonly was = [0, 0, 0];
  private readonly going = [0, 0, 0];
  /** and where it was, whoever's it is */
  private readonly own = [0, 0, 0];
  private live = false;
  private handed = false;
  /** (and how fast that's going isn't known till the frame after) */
  private meeting = false;
  private still = false;
  /** (and it's a moment before whoever it's going to has it: how long since it was said, s) */
  private since = 9;

  /** Nothing drawn yet: it starts where it is */
  reset() {
    this.live = this.handed = this.meeting = this.still = false;
    this.o.fill(0);
    this.v.fill(0);
    this.going.fill(0);
  }

  /** It's somebody else's from this frame, wherever that puts it: eased over, still going as it was */
  hand() {
    this.handed = true;
    this.still = false;
    this.since = 0;
  }

  /** It's struck, where it is: `d` how much its speed's just been changed by (m/s, old less new) */
  struck(dx: number, dy: number, dz: number, [quick, most]: readonly [number, number]) {
    if (!this.live) return;
    this.meeting = false;
    this.v[0] += dx;
    this.v[1] += dy;
    this.v[2] += dz;
    // (sent off at v, a spring this quick's furthest out at v / (e × quick))
    this.quick = Math.max(quick, Math.hypot(this.v[0], this.v[1], this.v[2]) / (Math.E * most));
    // (and this frame's the moment itself: it's right there, in the hands)
    this.still = true;
  }

  /** The ball where it is, `b`, moved to where it's drawn */
  draw(b: { x: number; y: number; z: number }, dt: number) {
    const { o, v, was, going, own } = this;
    now[0] = b.x;
    now[1] = b.y;
    now[2] = b.z;
    this.since += dt;
    if (this.live && !this.handed && this.since < 0.12 && Math.hypot(now[0] - own[0], now[1] - own[1], now[2] - own[2]) > 0.08 + 12 * dt) this.handed = true;
    if (this.meeting && !this.handed && dt > 0) {
      // (still going as it was, against how it's being taken)
      this.meeting = false;
      for (let i = 0; i < 3; i++) v[i] = clamp(going[i] - (now[i] - own[i]) / dt, -FLUNG, FLUNG);
    }
    if (!this.live) {
      this.live = true;
      this.handed = this.still = false;
      going.fill(0);
    } else if (this.handed) {
      this.handed = false;
      this.meeting = true;
      for (let i = 0; i < 3; i++) {
        o[i] = was[i] + going[i] * dt - now[i];
        v[i] = 0;
      }
      // (a long way off, it's thrown, not shot: a spring from rest is quickest at the way there is to go × quick / e)
      this.quick = Math.min(OVER, (FASTEST * Math.E) / Math.max(1e-3, this.off));
    } else if (this.still) this.still = false;
    else if (dt > 0) {
      const e = Math.exp(-this.quick * dt);
      for (let i = 0; i < 3; i++) {
        const j = v[i] + this.quick * o[i];
        o[i] = (o[i] + j * dt) * e;
        v[i] = (v[i] - j * this.quick * dt) * e;
      }
    }
    own[0] = now[0];
    own[1] = now[1];
    own[2] = now[2];
    b.x += o[0];
    b.y += o[1];
    b.z += o[2];
    if (dt > 0) {
      going[0] = (b.x - was[0]) / dt;
      going[1] = (b.y - was[1]) / dt;
      going[2] = (b.z - was[2]) / dt;
    }
    was[0] = b.x;
    was[1] = b.y;
    was[2] = b.z;
  }

  /** Where it is turns out to be somewhere else, this same frame: `b`, moved to where it's drawn */
  settle(b: { x: number; y: number; z: number }) {
    this.own[0] = b.x;
    this.own[1] = b.y;
    this.own[2] = b.z;
    b.x += this.o[0];
    b.y += this.o[1];
    b.z += this.o[2];
    this.was[0] = b.x;
    this.was[1] = b.y;
    this.was[2] = b.z;
  }

  /** How far off where it is it's drawn (m) */
  get off(): number {
    return Math.hypot(this.o[0], this.o[1], this.o[2]);
  }
}

const now = [0, 0, 0];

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

/**
 * How long from now (s) to play a ball you've pressed for: as near as it
 * comes to `meet` over your feet and `room` in front of them, which is where
 * the hands want it, but not before they can be there (`need` seconds) and
 * not later than `most`. A ball that only gets further away is played as soon
 * as you can get to it: `soonest`. (`clock`: the ball's own. It's looked at at
 * the same moments of it each frame, so the answer doesn't flicker.)
 */
export function whenToMeet(at: (t: number, out: Off) => void, meet: number, room: number, need: number, most: number, soonest = SOONEST, clock = 0): number {
  let best = soonest;
  let bs = Infinity;
  const first = Math.ceil((clock + soonest) / LOOK - 1e-6) * LOOK - clock;
  for (let t = soonest, k = 0; t <= Math.max(soonest, most) + 1e-9; t = Math.max(t, first + LOOK * k++)) {
    at(t, seen);
    if (!seen.ok) continue;
    const s = Math.abs(seen.rel - meet) + 1.1 * Math.max(0, seen.dist - room - 0.1) + 0.5 * Math.max(0, room - 0.2 - seen.dist) + 14 * Math.max(0, need - t) + 0.2 * t;
    if (s < bs) {
      bs = s;
      best = t;
    }
  }
  return best;
}
const seen: Off = { dist: 0, rel: 0, ok: false };
