/* volleyShow — what makes the volleyball feel hit, for whoever draws it
   (VolleyFx.tsx, Ballgames.tsx, the camera): the net shaken by a ball into
   it, the ball squashed as it's struck and springing back, the streak
   behind a fast one, the grass thrown up where something lands on it, the
   mark on their side where yours would go, the camera pushed in for an instant.

   None of it's played with: volleyGame.ts says what happened, and here is
   how it looks a moment later, in plain numbers, so it can be worked out
   (and tested) without a picture. */

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/* --- The net -------------------------------------------------------------------------------------- */

/** The net, hit: where along it (m from its middle), which way it was
    pushed (−1 or 1 along the court), how far at most (m), how near the tape
    (0 in the middle of the net … 1 on the tape), and how long ago (s) */
export type NetHit = { v: number; dir: number; amp: number; high: number; t: number };

/** how fast a shake runs along it (m/s), how fast it swings (rad/s), how soon it dies away (per second) */
const WAVE = 9;
const SWING = 10.5;
const DIES = 2.6;
/** and when there's nothing left of it to see (s) */
export const NET_STILL = 2.4;

/**
 * How far out of its plane the net is (m, along the court), `v` along it
 * and `q` down it (0 the tape … 1 the cord along the bottom), hung between
 * poles `span` either side of its middle: pushed out where it was hit, then
 * swinging back and through, less each time, the shake running out along it
 * to the poles, where it's tied.
 */
export function netShake(n: NetHit, v: number, q: number, span: number): number {
  if (n.amp <= 0 || n.t >= NET_STILL) return 0;
  const far = Math.abs(v - n.v);
  const t = n.t - far / WAVE;
  if (t <= 0) return 0;
  const tied = 1 - Math.pow(Math.min(1, Math.abs(v) / span), 4);
  // (the tape's strung tight and the net under it bags; hit on the tape it's the tape that goes)
  const bag = 0.16 + 0.84 * Math.sin(Math.PI * clamp(0.05 + 0.8 * q, 0, 1));
  const give = mix(bag, 1 - 0.65 * q, n.high);
  // (and down to nothing at all, not cut off)
  const end = clamp((NET_STILL - n.t) / 0.5, 0, 1);
  return n.dir * n.amp * 1.25 * give * tied * end * Math.exp(-0.5 * far - DIES * t) * Math.sin(SWING * t);
}

/** The net in the breeze, always (m) */
export const netBreeze = (time: number, v: number, q: number, span: number) =>
  (0.012 * Math.sin(time * 0.9 + v * 0.8) + 0.006 * Math.sin(time * 2.3 - v * 1.7)) * Math.sin(Math.PI * clamp(q * 0.62, 0, 1)) * (1 - Math.pow(Math.min(1, Math.abs(v) / span), 4));

/* --- The ball ------------------------------------------------------------------------------------- */

/** How flat it is along the way it was struck (1 / its width along that; −: drawn out), `t` s after a blow of `amp` */
export const squashAt = (amp: number, t: number) => (t < 0 || t > 0.35 ? 0 : amp * Math.exp(-13 * t) * Math.cos(36 * t));

/* --- All of it ------------------------------------------------------------------------------------- */

/** Something thrown up off the grass: where, how many bits, how hard (m/s
    up), and which way they were sent (m/s); or, a match won, confetti */
export type Burst = { x: number; y: number; z: number; n: number; up: number; dx: number; dz: number; paper: boolean };

export const show = {
  net: { v: 0, dir: 1, amp: 0, high: 0, t: 99 } as NetHit,
  /** the ball's last blow: how hard (0 … about .35), how long ago, and which way (world, a unit) */
  blow: { amp: 0, t: 9, x: 0, y: 1, z: 0 },
  /** how much of a streak it leaves (0 … 1) */
  fast: 0,
  /** where what you're about to hit would go (world), and how plain the mark is (0 … 1) */
  aim: { x: 0, y: 0, z: 0, k: 0 },
  /** waiting to be drawn (emptied by whoever draws them) */
  bursts: [] as Burst[],
  /** the camera pushed in by this much (m), and how fast that's changing */
  punch: 0,
  punchV: 0,
};

/** Back to nothing happening */
export function clearShow() {
  show.net.t = 99;
  show.net.amp = 0;
  show.blow.t = 9;
  show.fast = 0;
  show.aim.k = 0;
  show.bursts.length = 0;
  show.punch = show.punchV = 0;
}

/** A ball into the net at `speed` (m/s) */
export function hitNet(v: number, dir: number, speed: number, high: number) {
  const n = show.net;
  n.v = v;
  n.dir = dir < 0 ? -1 : 1;
  n.amp = clamp(0.03 + speed * 0.017, 0.04, 0.3);
  n.high = high;
  n.t = 0;
}

/** The ball struck, sent off (vx, vy, vz), this hard (0 … 1) */
export function hitBall(vx: number, vy: number, vz: number, hard: number) {
  const b = show.blow;
  const s = Math.hypot(vx, vy, vz) || 1;
  b.x = vx / s;
  b.y = vy / s;
  b.z = vz / s;
  b.amp = clamp(0.07 + 0.27 * hard, 0, 0.34);
  b.t = 0;
}

/** Bits of grass (or, `paper`, confetti) thrown up */
export function throwUp(x: number, y: number, z: number, n: number, up: number, dx = 0, dz = 0, paper = false) {
  if (show.bursts.length < 12) show.bursts.push({ x, y, z, n: Math.round(n), up, dx, dz, paper });
}

/** The camera pushed in by `by` metres, at most, and let back out */
export function punchIn(by: number) {
  show.punchV += by * PUNCH_W * Math.E;
}
const PUNCH_W = 15;

/** All of it on by dt (`real`: the camera's jolt goes by real seconds, however slowed the world is) */
export function stepShow(dt: number, real = dt) {
  show.net.t += dt;
  show.blow.t += dt;
  const j = show.punchV + PUNCH_W * show.punch;
  const e = Math.exp(-PUNCH_W * real);
  show.punch = (show.punch + j * real) * e;
  show.punchV = (show.punchV - j * PUNCH_W * real) * e;
}

/* --- How well you met it ----------------------------------------------------------------------------- */

export type Timing = { how: 'perfect' | 'great' | 'good' | 'early' | 'late'; /** how much of its usual error the touch keeps */ err: number };

/**
 * A pass, a set or a ball put over, judged: `wait` how long (s) before it was
 * met you pressed, `off` how high it was over where it's best met (m, −
 * under), `stretch` how far you had to reach for it (0 … 1).
 */
export function timed(wait: number, off: number, stretch: number): Timing {
  if (wait <= 0.13 && Math.abs(off) < 0.24 && stretch < 0.3) return { how: 'perfect', err: 0.3 };
  if (wait <= 0.22 && Math.abs(off) < 0.42 && stretch < 0.6) return { how: 'great', err: 0.65 };
  if (off < -0.42) return { how: 'late', err: 1 };
  if (wait > 0.26 || off > 0.6) return { how: 'early', err: 1 };
  return { how: 'good', err: 0.9 };
}
