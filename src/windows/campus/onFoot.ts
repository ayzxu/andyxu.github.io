/* onFoot — how you get about on your own two feet: with some weight.

   You don't start, stop or turn in a frame. Legs push you up to a jog in
   about half a second and on to a sprint in another, and pull you up over a
   couple of strides. Going one way and asked to go another, you run round
   the corner, as tightly as the speed allows, without stopping to do it;
   asked to go back the way you came, you brake, turn and push off again.
   The body turns after it like a body does, gathering and slowing, a
   little ahead of where the feet have got to. Stood still, you turn first
   and then go.

   (In a game on a court or a lawn, the footwork's that game's own.)

   Pure numbers: the scene moves you, and runner.ts leans and swings you by
   what comes out of it. Angles are the scene's: ahead is (−sin, −cos). */

/** What carries over from frame to frame: how hard you're pushing (m/s²),
    how fast the way you're going is coming round, and the body with it (rad/s) */
export type Footing = { push: number; round: number };
export const footing = (): Footing => ({ push: 0, round: 0 });

/** Off the mark, and once you're into a jog, and from there to a sprint; and pulling up (m/s²) */
const OFF_MARK = 19;
const TO_JOG = 13;
const TO_SPRINT = 9.5;
const BRAKE = 21;
const JOG = 6.4;
/** The hardest you corner (m/s²), and the fastest you come round however slow you're going (rad/s) */
const CORNER = 27;
const ROUND = 7.5;
/** Further round than this isn't a corner: it's back the way you came (rad) */
const ABOUT = 2.15;
/** A slow walk (m/s): below it there's no way you're going to speak of, only the way you're asked to */
const SHUFFLE = 1.1;
/** How soon a push, or a turn, comes on and lets go (s) */
const LAG = 0.06;

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const out: [number, number] = [0, 0];

/**
 * The speed over the ground on by dt, from (vx, vz) toward the (tx, tz)
 * that's asked for, with the body facing `facing`.
 */
export function stepFeet(f: Footing, vx: number, vz: number, tx: number, tz: number, facing: number, dt: number): [number, number] {
  let v = Math.hypot(vx, vz);
  const want = Math.hypot(tx, tz);
  const ease = 1 - Math.exp(-dt / LAG);
  let way = v > 0.05 ? Math.atan2(-vx, -vz) : facing;
  let to = want;
  let round = 0;
  if (want > 0.05) {
    const there = Math.atan2(-tx, -tz);
    if (v < SHUFFLE && v > 0.22 && Math.abs(wrap(there - way)) > 0.7) {
      // (the last of the way you were going, first)
      to = 0;
    } else if (v < SHUFFLE) {
      // hardly moving: off whichever way it is, once you're facing something like it
      way = there;
      f.round = 0;
      to = want * (0.12 + 0.88 * smooth(-0.3, 0.75, Math.cos(there - facing)));
    } else {
      const off = wrap(there - way);
      if (Math.abs(off) > ABOUT) to = 0;
      else {
        round = clamp(off * 9, -1, 1) * Math.min(ROUND, CORNER / v, Math.abs(off) * 9);
        // (a tight corner's taken a bit slower)
        to = want * (1 - 0.26 * smooth(0.5, 1.9, Math.abs(off)));
      }
    }
  }
  f.round += (round - f.round) * ease;
  way += f.round * dt;
  // (hard off the mark, less to be had the faster you're already going)
  const most = v < JOG ? OFF_MARK + (TO_JOG - OFF_MARK) * (v / JOG) : TO_SPRINT;
  const push = clamp((to - v) * 10, -BRAKE, most);
  f.push += (push - f.push) * ease;
  // (never past what's asked for, nor backwards out of a stop)
  const next = v + f.push * dt;
  if (f.push > 0 && v <= to && next > to) {
    v = to;
    f.push = 0;
  } else v = Math.max(0, f.push < 0 && v >= to ? Math.max(next, to) : next);
  if (want <= 0.05 && v < 0.06) {
    v = 0;
    f.push = 0;
  }
  out[0] = -Math.sin(way) * v;
  out[1] = -Math.cos(way) * v;
  return out;
}

/** The body's turn: how quick to it (rad/s, its own frequency), and the fastest it goes, walking and flat out */
const KEEN = 13;
const SPIN = 9;
const SPIN_FAST = 6;
/** how quickly a turn gets going (rad/s²) */
const GATHER = 75;

/**
 * The body round toward the way you're going, or being asked to go: its
 * new turn rate (rad/s), given `rate` now.
 */
export function stepBody(facing: number, rate: number, vx: number, vz: number, tx: number, tz: number, dt: number): number {
  const v = Math.hypot(vx, vz);
  const want = Math.hypot(tx, tz);
  let to = facing;
  if (want > 0.05) {
    const there = Math.atan2(-tx, -tz);
    const way = Math.atan2(-vx, -vz);
    const off = wrap(there - way);
    // (into a corner the shoulders lead, a bit)
    to = v < SHUFFLE || Math.abs(off) > ABOUT ? there : way + clamp(off * 0.4, -0.45, 0.45);
  } else if (v > 0.5) to = Math.atan2(-vx, -vz);
  return turnToward(facing, rate, to, KEEN, SPIN + (SPIN_FAST - SPIN) * smooth(3, 10, v), dt);
}

/** A turn that gathers, and slows as it gets there: the new rate (rad/s) */
export function turnToward(facing: number, rate: number, to: number, keen: number, most: number, dt: number): number {
  // (small enough steps that a slow frame doesn't throw it about)
  const n = Math.max(1, Math.ceil(dt * keen * 3));
  const h = dt / n;
  let at = 0;
  const far = wrap(to - facing);
  let r = rate;
  for (let i = 0; i < n; i++) {
    let a = keen * keen * (far - at) - 2 * keen * r;
    // (it gathers: weight to get round, though it can always stop itself)
    if (a * r >= 0) a = clamp(a, -GATHER, GATHER);
    r += a * h;
    r = clamp(r, -most, most);
    at += r * h;
  }
  return dt > 0 ? at / dt : rate;
}
