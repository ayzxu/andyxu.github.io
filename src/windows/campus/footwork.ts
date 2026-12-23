/* footwork — where two feet are put down as a body moves about, whichever
   way it's facing.

   gait.ts is a stride straight ahead. A volleyball player hardly takes one:
   they shuffle across still facing the ball, back-pedal off the net, turn
   on the spot, take one short step to square up and stand. So here a foot
   is a thing in the world. Put down, it stays exactly where it was put,
   whatever the body does over it, till it's its turn to step; then it goes
   over in one smooth arc from there to where the body's going to need it: a
   little ahead of the hips, the way they're moving, a stance's width out to
   its own side. It leaves the ground, and comes down to it, at the ground's
   own pace, and what it's making for only ever moves as smoothly as the
   body does, so there's nothing in it that can jump. Which steps when goes
   by one clock (half a step apart, so it's left, right), quicker for a
   shuffle than for a run; stood still with both feet about where they
   belong the clock stops.

   One left further behind than the leg goes (turned round on, or run away
   from) is dragged along at the end of it, on its toe, till its turn comes,
   which is all the sooner for it.

   Going forwards at more than a jog it's a run, and `run` says how much of
   one: the clock goes at gait.ts's pace, and the foot in the air goes the
   way that stride has it, from wherever it left the ground.

   The legs are then bent to reach (contact.ts footTo), so no foot slides.

   Plain numbers, nothing allocated a frame but a run's stride. Yaw is the
   crowd's: ahead is (sin, cos), left (cos, −sin). */

import { cadenceAt, hipHeight, legAt, strideAt, type Leg, type LegSize } from './gait';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const frac = (x: number) => x - Math.floor(x);
/** 0 … 1, starting and stopping with neither speed nor a jerk */
const glide = (t: number) => t * t * t * (10 + t * (6 * t - 15));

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
  /** how far behind (x, z) its hips are (m), and its legs (m, size 1): a run's stride is theirs */
  back?: number;
  thigh?: number;
  shin?: number;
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
  /** how much of a run it is (0 a shuffle, a back-pedal, a stance … 1 gait.ts's stride), how fast that's changing, and how high the stride has the hips (m, size 1) */
  run: number;
  runV: number;
  hips: number;
  /** each foot (0 left, 1 right): down, or how far through its step (0 … 1), and how much of the clock the step takes */
  down: [boolean, boolean];
  u: Float64Array;
  long: Float64Array;
  /** where each is (world x, z): put down, exactly there; how high off the ground it's carried, how it's tipped (+ toe down) */
  px: Float64Array;
  pz: Float64Array;
  up: Float64Array;
  tip: Float64Array;
  /** the hips, last frame */
  hx: number;
  hz: number;
  /** where the leg has it (dragged, if it's been left behind; settling, just put down) */
  sx: Float64Array;
  sz: Float64Array;
  /** where it left the ground, and how far off the stride's own it was then (NaN: it isn't in one) */
  fx: Float64Array;
  fz: Float64Array;
  cx: Float64Array;
  cz: Float64Array;
  /** how far it had to go, as it left (m, size 1): how high it's lifted */
  need: Float64Array;
  /** what's left of how fast it was still going as it was put down (m) */
  rx: Float64Array;
  rz: Float64Array;
  /** where each ankle is: world x and z, and its height over the ground there */
  ankle: Float64Array;
  /** how much the legs are the feet's (0 in the air … 1 stood on them), and that, uneased */
  w: number;
  on: number;
  /** each foot just put down, this frame (for its sound, and the grass) */
  landed: [boolean, boolean];
};

export function makeFeet(): Feet {
  const two = () => new Float64Array(2);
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
    hips: 0,
    hx: 0,
    hz: 0,
    down: [true, true],
    u: two(),
    long: two(),
    px: two(),
    pz: two(),
    up: two(),
    tip: two(),
    sx: two(),
    sz: two(),
    fx: two(),
    fz: two(),
    cx: two(),
    cz: two(),
    need: two(),
    rx: two(),
    rz: two(),
    ankle: new Float64Array(6),
    w: 1,
    on: 1,
    landed: [false, false],
  };
}

/** Both feet put down under the body, as if it had been stood there */
function plant(f: Feet, b: Stand, half: number) {
  for (let i = 0; i < 2; i++) {
    const s = (i === 0 ? half : -half) * b.size;
    f.px[i] = f.sx[i] = b.x + Math.cos(b.yaw) * s;
    f.pz[i] = f.sz[i] = b.z - Math.sin(b.yaw) * s;
    f.up[i] = f.tip[i] = f.rx[i] = f.rz[i] = 0;
    f.down[i] = true;
  }
  f.rest = true;
}

/** The most strides a second anyone's feet go at: quick feet, but feet */
const QUICKEST = 2.45;
/** The furthest one foot goes over the ground while it's down (m, size 1): ahead, going back, and across (any further and they'd cross) */
const FORWARD = 0.62;
const BACKWARD = 0.44;
/** How far a leg goes for its foot, from under the hips (m, size 1): out in front, behind, out to its own side and in across the middle; and how it gives at the end of that */
const FRONT = 0.4;
const BEHIND = 0.46;
const OUT = 0.32;
const IN = 0.02;
const GIVES = 0.07;

/** The least of a stride a step takes: with less of its turn left than that, a foot stays where it is till the next */
const LEAST = 0.1;

/** How fast a leg swings its foot through, stood still (m/s, size 1): faster, the faster they're going */
const SWING = 6;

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

/** How quickly a foot that's still going as it's put down has stopped (per second) */
const SETTLES = 45;

const within = (v: number, a: number, b: number) => (v > b ? b + GIVES * Math.tanh((v - b) / GIVES) : v < a ? a + GIVES * Math.tanh((v - a) / GIVES) : v);

/** Foot `i` (its sx, sz) brought to where the leg goes, from hips at (hx, hz) facing (sin, cos); `more`: that much further than a foot on the ground; `most`: how far it goes in the frame (m) */
function reined(f: Feet, i: number, x: number, z: number, hx: number, hz: number, sin: number, cos: number, size: number, more: number, most: number) {
  const wasX = f.sx[i];
  const wasZ = f.sz[i];
  const s = i === 0 ? 1 : -1;
  const dx = x - hx;
  const dz = z - hz;
  const a = within((dx * sin + dz * cos) / size, -BEHIND - 0.12 * f.run - more, FRONT - 0.1 * f.run + more * (1 - f.run * f.u[i]));
  const l = s * within((s * (dx * cos - dz * sin)) / size, -IN - 0.2 * f.run - more, OUT + more);
  f.sx[i] = hx + (sin * a + cos * l) * size;
  f.sz[i] = hz + (cos * a - sin * l) * size;
  // (and no quicker than a leg swings)
  const mx = f.sx[i] - hx - (wasX - f.hx);
  const mz = f.sz[i] - hz - (wasZ - f.hz);
  const m = Math.hypot(mx, mz);
  if (m > most) {
    f.sx[i] = hx + wasX - f.hx + (mx * most) / m;
    f.sz[i] = hz + wasZ - f.hz + (mz * most) / m;
  }
  return a;
}

const legs: LegSize = { thigh: 0, shin: 0, foot: ANKLE, toe: TOE, heel: HEEL };
const leg: Leg = { hip: 0, knee: 0, ankle: 0 };

/** With the foot tipped by `t` about its toe (+) or its heel (−): how far the ankle's gone forward, and how high over the ground it is */
const rollOn = (t: number) => (t >= 0 ? TOE * (1 - Math.cos(t)) + ANKLE * Math.sin(t) : -HEEL * (1 - Math.cos(t)) + ANKLE * Math.sin(t));
const rollUp = (t: number) => (t >= 0 ? TOE * Math.sin(t) : -HEEL * Math.sin(t)) + ANKLE * Math.cos(t);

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
    f.w = f.on = b.air ? 0 : 1;
    plant(f, b, b.half);
    f.hx = b.x - Math.sin(b.yaw) * (b.back ?? 0);
    f.hz = b.z - Math.cos(b.yaw) * (b.back ?? 0);
    place(f, b);
    return;
  }
  if (dt <= 0) return;

  /* how the body's moving */
  const dx = b.x - f.x;
  const dz = b.z - f.z;
  const dyaw = wrap(b.yaw - f.yaw);
  const k = 1 - Math.exp(-dt * 16);
  const wasX = f.vx;
  const wasZ = f.vz;
  f.vx += (dx / dt - f.vx) * k;
  f.vz += (dz / dt - f.vz) * k;
  // (eased twice over: a stumble in how they're moved about is no lurch)
  const ka = 1 - Math.exp(-dt * 14);
  f.bx += ((f.vx - wasX) / dt - f.bx) * ka;
  f.bz += ((f.vz - wasZ) / dt - f.bz) * ka;
  f.ax += (f.bx - f.ax) * ka;
  f.az += (f.bz - f.az) * ka;
  f.turn += (clamp(dyaw / dt, -12, 12) - f.turn) * k;
  f.x = b.x;
  f.z = b.z;
  f.yaw = b.yaw;
  const { size } = b;
  const sin = Math.sin(b.yaw);
  const cos = Math.cos(b.yaw);
  const sp = Math.hypot(f.vx, f.vz);
  const v = sp / size;
  /** (ahead and to the left, of one: which way it's going) */
  const ahead = sp > 1e-4 ? (f.vx * sin + f.vz * cos) / sp : 0;
  const aside = sp > 1e-4 ? (f.vx * cos - f.vz * sin) / sp : 0;

  /* off the ground: they go with the body, as they were, drawn in under it,
     and come down there */
  if (b.air) {
    // (and it's no run: they land on both, and run on from there)
    toRun(f, 0, dt);
    // (pushing off from where they were, till the legs have let go of the ground)
    f.on = Math.max(0, f.on - dt / 0.14);
    f.w = f.on * f.on * (3 - 2 * f.on);
    const e = 1 - Math.exp(-dt * 9);
    const c = Math.cos(dyaw);
    const s = Math.sin(dyaw);
    for (let i = 0; i < 2; i++) {
      // (turned with it, too)
      const ox = f.sx[i] - (b.x - dx);
      const oz = f.sz[i] - (b.z - dz);
      const side = (i === 0 ? 0.8 : -0.8) * b.half * size;
      const tx = cos * side + f.vx * 0.04;
      const tz = -sin * side + f.vz * 0.04;
      const x = ox * c + oz * s;
      const z = oz * c - ox * s;
      f.px[i] = f.sx[i] = b.x + x + (tx - x) * e;
      f.pz[i] = f.sz[i] = b.z + z + (tz - z) * e;
      f.up[i] *= 1 - e;
      f.tip[i] += (0.45 - f.tip[i]) * e;
      f.rx[i] = f.rz[i] = 0;
      f.down[i] = true;
    }
    f.rest = true;
    f.hx = b.x - sin * (b.back ?? 0);
    f.hz = b.z - cos * (b.back ?? 0);
    place(f, b);
    return;
  }
  if (f.on <= 0.3) f.landed[0] = f.landed[1] = true;
  f.on = Math.min(1, f.on + dt / 0.12);
  f.w = f.on * f.on * (3 - 2 * f.on);

  /* a run, or not: forwards, and faster than they'd shuffle (into it and
     out of it over a step or so) */
  toRun(f, smooth(1.9, 3.6, v * ahead) * smooth(0.5, 0.85, ahead), dt);
  const run = f.run;

  /* where each foot's wanted, stood here, and how far off it is */
  const half = b.half * size;
  let worst = 0;
  let far = 0;
  let most = 0;
  let left = 0;
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const hx = b.x + cos * s * half;
    const hz = b.z - sin * s * half;
    const e = Math.hypot(hx - f.sx[i], hz - f.sz[i]) / size;
    far = Math.max(far, e);
    // (off to one side, it's the foot on that side that goes first; else the one that's furthest behind)
    const go = Math.hypot(hx + f.vx * 0.12 - f.sx[i], hz + f.vz * 0.12 - f.sz[i]) / size + 0.08 * s * aside;
    if (i === 0 || go > most) {
      most = go;
      worst = i;
    }
    // (and one that's been left at the end of its leg)
    if (f.down[i]) left = Math.max(left, Math.hypot(f.px[i] - f.sx[i], f.pz[i] - f.sz[i]) / size);
  }

  /* the clock: quick little steps for a shuffle, longer ones for a run */
  const back = clamp(-ahead, 0, 1) * smooth(0.4, 1.4, v);
  const across = Math.min(1, aside * aside + 0.8 * back);
  const want = mix(mix(Math.min(2.1, 1.3 + 0.24 * v), Math.min(QUICKEST, 1.6 + 0.3 * v), across), cadenceAt(v), run);
  // (quick off the mark: the first steps are the short, fast ones; and quicker for a foot that's been left behind)
  const goal = Math.min(QUICKEST, Math.max(want, 1.9 * smooth(0.6, 0, v)) + (0.3 * smooth(6, 20, Math.hypot(f.bx, f.bz) / size) + 0.8 * smooth(0, 0.12, left)) * (1 - run));
  f.cad += (goal - f.cad) * (1 - Math.exp(-dt * (goal > f.cad ? 24 : 10)));
  // (on the ground as long as the leg can stay with it)
  const over = Math.max(0.01, v / f.cad);
  const long = ahead > 0 ? FORWARD : BACKWARD;
  const span = mix(1 / Math.hypot(ahead / long, aside / Math.max(0.3, 2 * b.half)), 0.84, run);
  f.duty += (clamp(v > 0.05 ? span / over : 1, 0.17, 0.62) - f.duty) * (1 - Math.exp(-dt * 12));
  if (f.rest) {
    // (off again: both are down, so whichever's to go first can)
    if (sp > 0.28 || far > 0.12) {
      f.rest = false;
      f.phase = frac(f.duty + 1e-4 - worst * 0.5);
    }
  } else if (sp < 0.2 && f.down[0] && f.down[1] && far < 0.09) f.rest = true;
  const step = f.rest ? 0 : f.cad * dt;
  f.phase = frac(f.phase + step);

  /* the stride they're in, if they're running at all */
  const stride = run > 0.001 ? strideOf(b, v, f.cad) : null;
  f.hips = stride ? hipHeight(stride, f.phase) : 0;
  // (along the way they're going, if they're not turned right to it yet; the hips only turn so far, and not at all to go back)
  const off = Math.atan2(aside, ahead);
  const way = b.yaw + clamp(off, -0.8, 0.8) * (1 - smooth(1.5, 2.6, Math.abs(off)));
  const wayX = Math.sin(way);
  const wayZ = Math.cos(way);

  /* the feet */
  // (further out against a stop, further back pushing off into a start)
  const brace = 0.004 * Math.min(1, 24 / Math.max(1, Math.hypot(f.ax, f.az)));
  const push = 0.7 * clamp(ahead, 0, 1) * smooth(0.5, 2.4, v);
  const strike = -0.2 * clamp(ahead, 0, 1) * smooth(0.6, 2, v);
  const hipX = b.x - sin * (b.back ?? 0);
  const hipZ = b.z - cos * (b.back ?? 0);
  /** the furthest a foot goes from under the hips this frame (m) */
  const swing = (SWING + 1.4 * v) * size * dt;
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const c = frac(f.phase + i * 0.5);
    const wasSx = f.sx[i];
    const wasSz = f.sz[i];
    // (its turn?)
    const goes = f.down[i] && !f.rest && c >= f.duty && c < 1 - LEAST;
    if (goes) {
      f.down[i] = false;
      f.u[i] = 0;
      f.long[i] = 1 - c;
    }
    if (!f.down[i]) f.u[i] = Math.min(1, f.u[i] + step / f.long[i]);
    // (how far through its time on the ground: just down, a hair before its turn's quite over, it's the start of it)
    const q = c > 1 - LEAST ? 0 : clamp(c / f.duty, 0, 1);
    /* where the stride has it: from under the hips, a hand's width in (as
       far through its time on the ground, or its swing, as it is through this one) */
    let strideX = 0;
    let strideZ = 0;
    let strideUp = 0;
    let strideTip = 0;
    if (stride) {
      legAt(stride, f.down[i] ? stride.duty * 0.999 * q : stride.duty + (1 - stride.duty) * Math.min(f.u[i], 0.9999), leg);
      strideTip = leg.hip + leg.knee + leg.ankle;
      const on = -(legs.thigh * Math.sin(leg.hip) + legs.shin * Math.sin(leg.hip + leg.knee)) - rollOn(strideTip);
      strideUp = Math.max(0, f.hips - legs.thigh * Math.cos(leg.hip) - legs.shin * Math.cos(leg.hip + leg.knee) - rollUp(strideTip));
      strideX = hipX + (wayX * on + cos * s * 0.07) * size;
      strideZ = hipZ + (wayZ * on - sin * s * 0.07) * size;
    }
    let tip = 0;
    if (goes) {
      f.fx[i] = f.sx[i];
      f.fz[i] = f.sz[i];
      f.cx[i] = f.cz[i] = NaN;
      f.need[i] = Math.hypot(b.x + cos * s * half - f.sx[i], b.z - sin * s * half - f.sz[i]) / size;
    }
    if (!f.down[i]) {
      const u = f.u[i];
      const T = f.long[i] / f.cad;
      const to = (1 - u) * T;
      // over to where the body will need it, by the time it's down: under it
      // then, and as far on again as it'll have gone by the middle of its time on the ground
      const yaw = b.yaw + clamp(f.turn * to, -0.6, 0.6);
      const on = to + (f.duty / f.cad) * (0.45 + 0.08 * back);
      const g = u * u * (3 - 2 * u);
      let x = f.fx[i] + (b.x + Math.cos(yaw) * s * half + f.vx * on - f.ax * brace - f.fx[i]) * g;
      let z = f.fz[i] + (b.z - Math.sin(yaw) * s * half + f.vz * on - f.az * brace - f.fz[i]) * g;
      // up and over: higher the faster (a shuffle's hardly off the grass), or the further it's got to go
      const lift = (0.034 + (0.008 + 0.014 * clamp(ahead, 0, 1)) * Math.min(v, 3.5)) * Math.max(smooth(0.1, 0.9, v), smooth(0.02, 0.16, f.need[i]));
      let up = lift * 16 * u * u * (1 - u) * (1 - u);
      tip = mix(push, strike, smooth(0.05, 0.95, u));
      if (stride) {
        // (as the stride has it, once it's made up what it was off that by when it left the ground, or since it's been a run)
        if (Number.isNaN(f.cx[i])) {
          f.cx[i] = x - strideX;
          f.cz[i] = z - strideZ;
        }
        const e = 1 - glide(Math.min(1, u * 1.15));
        x = mix(x, strideX + f.cx[i] * e, run);
        z = mix(z, strideZ + f.cz[i] * e, run);
        up = mix(up, strideUp, run);
        tip = mix(tip, strideTip, run);
      }
      // (as far as the leg goes, and no further: whipped round on, it's not left out to one side)
      reined(f, i, x, z, hipX, hipZ, sin, cos, size, GIVES, swing);
      f.px[i] = x = f.sx[i];
      f.pz[i] = z = f.sz[i];
      f.up[i] = up;
      if (u >= 1) {
        // down, where it's got to (and as near as it stops, if it's still going)
        const [gx, gz] = [clamp((x - wasSx) / dt, -4, 4) / SETTLES, clamp((z - wasSz) / dt, -4, 4) / SETTLES];
        f.down[i] = true;
        f.landed[i] = true;
        f.rx[i] = gx;
        f.rz[i] = gz;
        f.px[i] += gx;
        f.pz[i] += gz;
        f.up[i] = 0;
      }
    } else {
      f.up[i] *= Math.exp(-dt * 30);
      const e = Math.exp(-SETTLES * dt);
      f.rx[i] *= e;
      f.rz[i] *= e;
      // where it was put, or as near as the leg goes to it
      const a1 = reined(f, i, f.px[i] - f.rx[i], f.pz[i] - f.rz[i], hipX, hipZ, sin, cos, size, 0, swing);
      if (!f.rest) {
        // on it: the heel down first, then flat, then up onto the toe to go
        tip = mix(strike * (1 - smooth(0, 0.2, q)) + push * smooth(0.55, 1, q), strideTip, stride ? run : 0);
      }
      // (the further it's left behind, the further up on its toe; or out in front, back on its heel)
      const late = (1 - run) * smooth(0.24, 0.5, Math.abs(a1));
      if (late > 0) tip = a1 < 0 ? Math.max(tip, 0.7 * late) : Math.min(tip, -0.25 * late);
    }
    f.tip[i] += (tip - f.tip[i]) * (1 - Math.exp(-dt * (28 + 60 * run)));
  }
  f.hx = hipX;
  f.hz = hipZ;
  place(f, b);
}

/** gait.ts's stride for a body's legs, at `v` (m/s, size 1) */
function strideOf(b: Stand, v: number, cad: number) {
  legs.thigh = b.thigh ?? 0.44;
  legs.shin = b.shin ?? 0.42;
  return strideAt(v, legs, cad);
}

/** Each ankle, over a foot tipped about its toe or its heel */
function place(f: Feet, b: Stand) {
  const sin = Math.sin(b.yaw);
  const cos = Math.cos(b.yaw);
  for (let i = 0; i < 2; i++) {
    const t = f.tip[i];
    const on = rollOn(t);
    f.ankle[i * 3] = f.sx[i] + sin * on * b.size;
    f.ankle[i * 3 + 1] = (rollUp(t) + f.up[i]) * b.size;
    f.ankle[i * 3 + 2] = f.sz[i] + cos * on * b.size;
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
