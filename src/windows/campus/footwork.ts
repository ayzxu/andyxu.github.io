/* footwork — where two feet are put down as a body moves about, whichever
   way it's facing.

   gait.ts is a stride straight ahead. A volleyball player hardly takes one:
   they shuffle across still facing the ball, back-pedal off the net, turn
   on the spot, take one short step to square up and stand. So here a foot
   is a thing in the world. Put down, it stays exactly where it was put,
   whatever the body does over it, till it's its turn to step; then it's
   carried over in an arc and put down where the body's going to need it: a
   little ahead of the hips, the way they're moving, a stance's width out to
   its own side. Which steps when goes by one clock (half a step apart, so
   it's left, right), quicker for a shuffle than for a run; stood still with
   both feet about where they belong the clock stops, and one that isn't
   (turned on the spot, or pulled up short) steps back under them.

   A foot in the air belongs to the body: it's carried along with it, from
   where it was behind the hips to where it's wanted ahead of them, so however
   suddenly the body goes the other way no leg is left stretched out after
   it. And one still down that the leg can't get to is let go of.

   Going forwards at more than a jog it's a run, and `run` says how much of
   one: the clock goes at gait.ts's pace, foot for foot, and lawnBody.ts has
   the legs over to its stride, which is how a leg swings through.

   The legs are then bent to reach (contact.ts footTo), so no foot slides.

   Plain numbers, nothing allocated a frame. Yaw is the crowd's: ahead is
   (sin, cos), left (cos, −sin). */

import { cadenceAt } from './gait';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const frac = (x: number) => x - Math.floor(x);

/** The ankle over the sole, the toe ahead of it and the heel behind (m, size 1) */
export const ANKLE = 0.065;
const TOE = 0.15;
const HEEL = 0.07;

/** How much lower the hips are in a full crouch than stood (m, size 1) */
export const CROUCH = 0.27;

/** The body the feet are under, this frame */
export type Stand = {
  x: number;
  z: number;
  /** the way it's facing (the crowd's yaw) */
  yaw: number;
  size: number;
  /** half the width it's stood at (m, size 1) */
  half: number;
  /** off the ground: the feet go with the body */
  air: boolean;
};

export type Feet = {
  live: boolean;
  /** the body, last frame; its speed over the ground, eased, and how that's changing */
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  ax: number;
  az: number;
  /** (that, half eased) */
  bx: number;
  bz: number;
  turn: number;
  /** the clock (in strides: two steps), whether it's stopped, how fast it goes, and the share of it a foot's down for */
  phase: number;
  rest: boolean;
  cad: number;
  duty: number;
  /** how much of a run it is (0 a shuffle, a back-pedal, a stance … 1 gait.ts's stride), and how fast that's changing */
  run: number;
  runV: number;
  /** each foot (0 left, 1 right): down, or how far through its step (0 … 1), and how much of the clock the step takes */
  down: [boolean, boolean];
  u: Float64Array;
  long: Float64Array;
  /** where each is (world x, z), how high off the ground it's carried, how it's tipped (+ toe down) */
  px: Float64Array;
  pz: Float64Array;
  up: Float64Array;
  tip: Float64Array;
  /** as it left the ground: where, from the body, and how it was tipped */
  fx: Float64Array;
  fz: Float64Array;
  ft: Float64Array;
  /** how fast each is going, off the ground (m/s) */
  gx: Float64Array;
  gz: Float64Array;
  /** where each ankle is: world x and z, and its height over the ground there */
  ankle: Float64Array;
  /** how much the legs are the feet's (0 in the air … 1 stood on them) */
  w: number;
  /** each foot just put down, this frame (for its sound, and the grass) */
  landed: [boolean, boolean];
};

export function makeFeet(): Feet {
  return {
    live: false,
    x: 0,
    z: 0,
    yaw: 0,
    vx: 0,
    vz: 0,
    ax: 0,
    az: 0,
    bx: 0,
    bz: 0,
    turn: 0,
    phase: 0,
    rest: true,
    cad: 1.6,
    duty: 0.62,
    run: 0,
    runV: 0,
    down: [true, true],
    u: new Float64Array(2),
    long: new Float64Array(2),
    px: new Float64Array(2),
    pz: new Float64Array(2),
    up: new Float64Array(2),
    tip: new Float64Array(2),
    fx: new Float64Array(2),
    fz: new Float64Array(2),
    ft: new Float64Array(2),
    gx: new Float64Array(2),
    gz: new Float64Array(2),
    ankle: new Float64Array(6),
    w: 1,
    landed: [false, false],
  };
}

/** Both feet put down under the body, as if it had been stood there */
function plant(f: Feet, b: Stand, half: number) {
  for (let i = 0; i < 2; i++) {
    const s = (i === 0 ? half : -half) * b.size;
    f.px[i] = b.x + Math.cos(b.yaw) * s;
    f.pz[i] = b.z - Math.sin(b.yaw) * s;
    f.up[i] = 0;
    f.tip[i] = 0;
    f.down[i] = true;
  }
  f.rest = true;
}

/** A foot this far from where it's wanted (m, size 1) is left behind */
const LAG = 0.3;
/** and this far, the leg can't stay with it: it's let go of, whoever's turn it is */
const LET_GO = 0.5;
/** The most strides a second anyone's feet go at: quick feet, but feet */
const QUICKEST = 2.5;
/** How far (m) a foot runs on with the ground as it leaves it, and as it comes down to it */
const ALONG = 0.4;
/** The furthest ahead of the hips one's put down (m, size 1) */
const AHEAD = 0.36;

/** How quickly it's a run, or stops being one (per second) */
const RUN_IN = 12;

/** As much of a run as `go` (0 … 1), eased */
function toRun(f: Feet, go: number, dt: number) {
  const e = Math.exp(-RUN_IN * dt);
  const d = f.run - go;
  const j = f.runV + RUN_IN * d;
  f.run = clamp(go + (d + j * dt) * e, 0, 1);
  f.runV = (f.runV - j * RUN_IN * dt) * e;
}

/** Further than this in a frame (m) isn't a step: they've been put somewhere */
const PUT = 0.6;

/**
 * The feet, `dt` on, under a body that's now at `b`.
 */
export function stepFeet(f: Feet, b: Stand, dt: number) {
  f.landed[0] = f.landed[1] = false;
  if (!f.live || Math.hypot(b.x - f.x, b.z - f.z) > PUT) {
    f.live = true;
    f.x = b.x;
    f.z = b.z;
    f.yaw = b.yaw;
    f.vx = f.vz = f.ax = f.az = f.bx = f.bz = f.turn = f.run = f.runV = 0;
    f.w = b.air ? 0 : 1;
    plant(f, b, b.half);
    place(f, b);
    return;
  }
  if (dt <= 0) return;

  /* how the body's moving */
  const k = 1 - Math.exp(-dt * 16);
  const wasX = f.vx;
  const wasZ = f.vz;
  f.vx += ((b.x - f.x) / dt - f.vx) * k;
  f.vz += ((b.z - f.z) / dt - f.vz) * k;
  // (eased twice over: a stumble in how they're moved about is no lurch)
  const ka = 1 - Math.exp(-dt * 14);
  f.bx += ((f.vx - wasX) / dt - f.bx) * ka;
  f.bz += ((f.vz - wasZ) / dt - f.bz) * ka;
  f.ax += (f.bx - f.ax) * ka;
  f.az += (f.bz - f.az) * ka;
  f.turn += (clamp(wrap(b.yaw - f.yaw) / dt, -12, 12) - f.turn) * k;
  f.x = b.x;
  f.z = b.z;
  f.yaw = b.yaw;
  const sp = Math.hypot(f.vx, f.vz);
  const sin = Math.sin(b.yaw);
  const cos = Math.cos(b.yaw);
  const ahead = sp > 0.05 ? (f.vx * sin + f.vz * cos) / sp : 0;
  const across = Math.sqrt(Math.max(0, 1 - ahead * ahead)) * (sp > 0.05 ? 1 : 0);
  const v = sp / b.size;

  /* off the ground: they go with the body, and come down under it */
  if (b.air) {
    // (and it's no run: they land on both, and run on from there)
    toRun(f, 0, dt);
    // (pushing off from where they were, till the legs have let go of the ground)
    if (f.w > 0) f.w = Math.max(0, f.w - dt / 0.12);
    // (one that was on its way through still is)
    for (let i = 0; i < 2; i++) {
      if (f.down[i]) continue;
      const e = 1 - Math.exp(-dt * 14);
      f.gx[i] += (f.vx - f.gx[i]) * e;
      f.gz[i] += (f.vz - f.gz[i]) * e;
      f.px[i] += f.gx[i] * dt;
      f.pz[i] += f.gz[i] * dt;
    }
    if (f.w <= 0) {
      plant(f, b, b.half * 0.8);
      // (a little ahead, the way it's flying: to be landed on)
      for (let i = 0; i < 2; i++) {
        f.px[i] += f.vx * 0.05;
        f.pz[i] += f.vz * 0.05;
      }
    }
    place(f, b);
    return;
  }
  if (f.w <= 0.3) f.landed[0] = f.landed[1] = true;
  f.w = Math.min(1, f.w + dt / 0.1);

  /* a run, or not: forwards, and faster than they'd shuffle (into it and
     out of it over a step or so) */
  const go = smooth(1.9, 3.6, v * ahead) * smooth(0.5, 0.85, ahead);
  toRun(f, go, dt);
  const run = f.run;

  /* the clock: quick little steps for a shuffle, longer ones for a run */
  // (going back they're short ones too: a foot left out in front's no use)
  const back = clamp(-ahead, 0, 1) * smooth(0.4, 1.4, v);
  const aside = Math.min(1, across * across + 0.8 * back);
  const want = mix(mix(Math.min(2.1, 1.3 + 0.24 * v), Math.min(QUICKEST, 1.6 + 0.3 * v), aside), cadenceAt(v), run);
  const kc = 1 - Math.exp(-dt * 10);
  // (quick off the mark: the first steps are the short, fast ones)
  const goal = Math.min(QUICKEST, Math.max(want, 1.9 * smooth(0.6, 0, v)) + 0.5 * smooth(6, 20, Math.hypot(f.bx, f.bz) / b.size) * (1 - run));
  f.cad += (goal - f.cad) * (goal > f.cad ? 1 - Math.exp(-dt * 24) : kc);
  // (on the ground as long as the leg can stay with it)
  const over = v / f.cad;
  const span = mix(mix(mix(0.72, 0.56, across), 0.5, back), 0.84, run);
  f.duty += (clamp(over > 0.01 ? span / over : 1, mix(0.33, 0.2, run), 0.62) - f.duty) * kc;
  // (the feet come in under the middle, running)
  const half = mix(b.half, 0.075, run);
  const off = (i: number) => (i === 0 ? half : -half) * b.size;
  const homeX = (i: number) => b.x + cos * off(i);
  const homeZ = (i: number) => b.z - sin * off(i);
  // (how far ahead of the hips one's put down, for the time it'll be on the
  // ground; further out against a stop, further back pushing off into a start)
  const share = Math.min((f.duty / f.cad) * mix(0.42 + 0.1 * back, 0.33, run), (AHEAD * b.size) / Math.max(sp, 0.01));
  const brace = 0.005 * Math.min(1, 24 / Math.max(1, Math.hypot(f.ax, f.az)));
  const toX = f.vx * share - f.ax * brace;
  const toZ = f.vz * share - f.az * brace;
  let worst = 0;
  let far = 0;
  for (let i = 0; i < 2; i++) {
    const e = Math.hypot(homeX(i) + f.vx * 0.2 - f.px[i], homeZ(i) + f.vz * 0.2 - f.pz[i]);
    if (e > far) {
      far = e;
      worst = i;
    }
  }
  if (f.rest) {
    if (sp > 0.28 || far > 0.12 * b.size) {
      // off again: with the foot that's furthest from where it's wanted
      f.rest = false;
      f.phase = frac(f.duty + 1e-4 - worst * 0.5);
    }
  } else if (sp < 0.2 && f.down[0] && f.down[1] && far < 0.09 * b.size) f.rest = true;
  // (pulled up short, or turned back the other way: the one left behind goes
  // at once, whoever's turn it was)
  else if (run < 0.3 && f.down[0] && f.down[1] && far > LAG * b.size && frac(f.phase + worst * 0.5) < f.duty) f.phase = frac(f.duty + 1e-4 - worst * 0.5);
  const step = f.rest ? 0 : f.cad * dt;
  f.phase = frac(f.phase + step);

  const push = 0.75 * clamp(ahead, 0, 1) * smooth(0.5, 2.4, v);
  const strike = -0.2 * clamp(ahead, 0, 1) * smooth(0.6, 2, v) * (1 - 0.7 * run);
  for (let i = 0; i < 2; i++) {
    const c = frac(f.phase + i * 0.5);
    let tip = 0;
    let quick = 26;
    const wasPx = f.px[i];
    const wasPz = f.pz[i];
    if (f.down[i]) {
      if (f.rest) tip = 0;
      else if (c < f.duty) {
        // on it: the heel down first, then flat, then up onto the toe to go
        const q = c / f.duty;
        tip = strike * (1 - smooth(0, 0.2, q)) + push * smooth(0.55, 1, q);
      }
      const e = Math.hypot(homeX(i) - f.px[i], homeZ(i) - f.pz[i]);
      // (the further it's left behind, the further up on its toe; or out in front, back on its heel)
      const infront = e > 0 ? ((f.px[i] - homeX(i)) * sin + (f.pz[i] - homeZ(i)) * cos) / e : 0;
      const letGo = LET_GO - 0.12 * back + 0.12 * run;
      const left = smooth(0.26, LET_GO, e / b.size) * (1 - run);
      tip = infront > 0.35 ? Math.min(tip, -0.3 * left) : Math.max(tip, 0.7 * left);
      // (its turn, unless there's nowhere to go; or left right behind, whoever's turn it is)
      const turn = !f.rest && c >= f.duty && c < f.duty + (1 - f.duty) * 0.5 && (sp > 0.2 || e > 0.05 * b.size);
      if (turn || e > letGo * b.size) {
        f.down[i] = false;
        f.u[i] = 0;
        f.long[i] = turn ? 1 - c : 1 - f.duty;
        f.fx[i] = f.px[i] - b.x;
        f.fz[i] = f.pz[i] - b.z;
        f.ft[i] = f.tip[i];
        f.rest = false;
      }
      f.up[i] *= Math.exp(-dt * 40);
    }
    if (!f.down[i]) {
      f.u[i] += step / f.long[i];
      if (f.u[i] >= 1) {
        // (down where it's got to)
        f.down[i] = true;
        f.up[i] = 0;
        f.landed[i] = true;
        tip = strike;
        quick = 60;
      } else {
        // carried along with the body, from where it was to where it's wanted,
        // leaving the ground, and meeting it, at something like the ground's own pace
        const u = f.u[i];
        const T = f.long[i] / f.cad;
        const on = Math.min(T, (ALONG * (1 - 0.75 * back) * b.size) / Math.max(sp, 0.01));
        const yaw = b.yaw + clamp(f.turn * (1 - u) * T, -0.6, 0.6);
        const tx = Math.cos(yaw) * off(i) + toX;
        const tz = -Math.sin(yaw) * off(i) + toZ;
        const s = u * u * (3 - 2 * u);
        const m = u * (1 - u) * (1 - 2 * u) * on;
        f.px[i] = b.x + f.fx[i] + (tx - f.fx[i]) * s - f.vx * m;
        f.pz[i] = b.z + f.fz[i] + (tz - f.fz[i]) * s - f.vz * m;
        // up and over: higher the faster
        const w = Math.pow(u, mix(0.92, 0.78, run));
        const arc = 16 * w * w * (1 - w) * (1 - w);
        f.up[i] = arc * (0.045 + 0.025 * Math.min(v, 3) + 0.12 * run);
        tip = mix(f.ft[i], strike, smooth(0.1, 0.95, u)) + 0.55 * run * Math.sin(Math.PI * Math.min(1, u * 1.25)) * (u < 0.8 ? 1 : 0);
      }
    }
    f.tip[i] += (tip - f.tip[i]) * (1 - Math.exp(-dt * quick));
    f.gx[i] = (f.px[i] - wasPx) / dt;
    f.gz[i] = (f.pz[i] - wasPz) / dt;
  }
  place(f, b);
}

/** Each ankle, over a foot tipped about its toe or its heel */
function place(f: Feet, b: Stand) {
  const sin = Math.sin(b.yaw);
  const cos = Math.cos(b.yaw);
  for (let i = 0; i < 2; i++) {
    const t = f.tip[i];
    const s = Math.sin(t);
    const c = Math.cos(t);
    const up = t >= 0 ? TOE * s + ANKLE * c : -HEEL * s + ANKLE * c;
    const on = t >= 0 ? TOE * (1 - c) + ANKLE * s : -HEEL * (1 - c) + ANKLE * s;
    f.ankle[i * 3] = f.px[i] + sin * on * b.size;
    f.ankle[i * 3 + 1] = (up + f.up[i]) * b.size;
    f.ankle[i * 3 + 2] = f.pz[i] + cos * on * b.size;
  }
}

/** How the hips ride over the steps (m, size 1): sunk onto each foot in a
    run and thrown up off it, hardly at all in a shuffle */
export function bob(f: Feet, size: number): number {
  if (f.rest) return 0;
  const v = Math.hypot(f.vx, f.vz) / size;
  return -(0.006 * smooth(0.3, 1.2, v) + 0.028 * smooth(2, 5, v)) * Math.cos(2 * TAU * (f.phase - f.duty / 2));
}

/** The arms swing against the legs: the left arm back as the left foot
    comes down (−1 forward … 1 back; the right's the other way) */
export const armSwing = (f: Feet) => Math.cos(TAU * f.phase);

/* --- One way of moving into the next ------------------------------------------------------------ */

/** The most of its speed an angle keeps when it's told to be somewhere else (rad/s) */
const FLING = 7;

/**
 * A set of numbers (a pose's angles) that follow what they're told without
 * ever jumping: when what they're told changes all at once, the difference
 * is carried over, still moving as fast as it was, and let run out like a
 * door on a closer. So a swing begun out of a run starts from the arm's own
 * swing, not from a stop. Told the same thing as before (however it moves)
 * they're exactly it.
 */
export class Carry {
  readonly shown: Float64Array;
  private readonly told: Float64Array;
  private readonly rate: Float64Array;
  /** (and the frame before) */
  private readonly prev: Float64Array;
  private readonly off: Float64Array;
  private readonly offV: Float64Array;
  private live = false;
  /** how quickly it runs out (per second: about 4.7 over it, in seconds) */
  quick = 18;
  readonly n: number;

  constructor(n: number) {
    this.n = n;
    this.shown = new Float64Array(n);
    this.told = new Float64Array(n);
    this.rate = new Float64Array(n);
    this.prev = new Float64Array(n);
    this.off = new Float64Array(n);
    this.offV = new Float64Array(n);
  }

  /** Start afresh: whatever's told next is shown */
  reset() {
    this.live = false;
  }

  /** What's told this frame (`to`), `fresh` if it's a new thing being done;
      `flick`: the most any one changes its speed by in a frame of its own
      accord (rad), over which it's carried too, and `steady` that of the
      ones from `trunk` on (a trunk's slower to change its mind than an
      arm). What's shown is in `shown`. */
  step(to: Float64Array, dt: number, fresh: boolean, flick = 0.09, trunk = this.n, steady = flick) {
    const { n, shown, told, rate, prev, off, offV } = this;
    if (!this.live || dt <= 0) {
      if (!this.live) {
        off.fill(0);
        offV.fill(0);
        rate.fill(0);
        prev.fill(0);
      }
      this.live = true;
      for (let i = 0; i < n; i++) {
        told[i] = to[i];
        shown[i] = to[i] + off[i];
      }
      return;
    }
    const w = this.quick;
    const e = Math.exp(-w * dt);
    for (let i = 0; i < n; i++) {
      const next = told[i] + rate[i] * dt;
      if (fresh || Math.abs(to[i] - next) > (i < trunk ? flick : steady)) {
        // (as it was going, from where it had got to: over the last two
        // frames, so a small jump just before a big one isn't taken for speed)
        const a = rate[i];
        const c = prev[i];
        const r = a * c <= 0 ? 0 : Math.abs(a) < Math.abs(c) ? a : c;
        off[i] += told[i] + r * dt - to[i];
        // (a limb's still going, not flung)
        offV[i] += clamp(r, -FLING, FLING);
        rate[i] = prev[i] = 0;
        // (an offset that's grown a whole turn is no offset)
        if (Math.abs(off[i]) > Math.PI) off[i] = wrap(off[i]);
      } else {
        prev[i] = rate[i];
        rate[i] = (to[i] - told[i]) / dt;
      }
      told[i] = to[i];
      const j = offV[i] + off[i] * w;
      off[i] = e * (off[i] + j * dt);
      offV[i] = e * (offV[i] - j * w * dt);
      shown[i] = to[i] + off[i];
    }
  }
}
