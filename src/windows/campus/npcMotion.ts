/* npcMotion — the other players in a game of basketball (your teammate, the
   two against you, and the pickup games round the courts) moving like
   people, not puppets. On top of the pose fieldPlay.ts's sportPose gives
   their move, each frame:

   - a change of move (a dribble into a pass, a stance into a swipe, a run
     into a stop, a dunk into the landing) crossfades from what was shown
     into the new pose over a short eased moment: quick for a swipe or a
     shove, slower for settling back into a stance;
   - a stance flickered between (stood ready, on the move, in the defensive
     crouch) only shows once it's held a moment;
   - their turn is quick but not instant, and a small nudge of their spot
     (put somewhere by the game) glides there instead of popping;
   - the hands go where the ball is: riding the top of each bounce of a
     dribble, passing it hand to hand on a crossover, both on it holding or
     gathering a shot, reaching out for a pass coming to them, and giving
     with it as they catch it;
   - the knees take a landing (a jumper, a block, a dunk, dropping off the
     rim), and a shove sends them stumbling back, elbows up for balance.

   All of it is a little state per player (no allocation per frame). Off
   screen (not posed) it starts afresh. Crowd.tsx calls trackMotion for
   every player once a frame (hoopers.ts), and finishPose for those it
   draws. */

import { Act, type Person } from './crowdSim';
import type { Ball } from './ballPhysics';
import type { Move } from './fieldPlay';
import { armsAt, byRim, GRAB, NPC_DUNK, slamAt } from './dunks';
import { HOOPS } from './venues';

export type Limb = {
  rx: number;
  rz: number;
  bend: number;
  end: number;
  /** an arm's: the forearm rolled over about its own length, and the wrist
      (+ snapped over, − laid back). Only a volleyball player's hitting arm
      (lawnBody.ts) uses them */
  roll?: number;
  wrist?: number;
};
export type PoseLike = {
  legL: Limb;
  legR: Limb;
  armL: Limb;
  armR: Limb;
  nod: number;
  turn: number;
  lean: number;
  lift: number;
  /** the trunk on the hips: bent forward (+) at the waist, turned (+ the
      right shoulder forward) and tipped to one side; and the whole body
      tipped over sideways (+ to its right). Only a body that has a waist
      (lawnBody.ts) uses them: nothing, for everyone else */
  bend?: number;
  twist?: number;
  side?: number;
  roll?: number;
  /** all of them, turned further round than they're facing (+ to the left): in the middle of a kick (scrap.ts) */
  yaw?: number;
};
/** where a figure's shoulders are and how long its arms (metres, for a
    1.75 m body; +x its left) */
export type Arms = { sx: number; sy: number; sz: number; upper: number; fore: number };

/** quickest turn, radians a second (a half turn in under a third of a second) */
export const TURN = 11;
/** a spot moved further than this in a frame is a cut, not a nudge */
const GLIDE_MAX = 4;
/** how fast a nudge closes (per second) */
const GLIDE_RATE = 9;
/** a stance has to be asked for this long before it shows */
const STANCE_HOLD = 0.14;
/** a landing taken in the knees, and a catch given with */
export const LAND_T = 0.38;
const GIVE_T = 0.26;
/** the palm, past the wrist */
const PALM = 0.07;
/** the legs (Crowd.tsx's simple figure; the real ones are within a few cm) */
const THIGH = 0.44;
const SHIN = 0.43;
const HIPS = 0.935;

/** stood straight: stand() with the legs hanging */
const STAND0 = THIGH + SHIN - HIPS;

const STANCES: ReadonlySet<Move> = new Set<Move>(['none', 'ready', 'defend']);
const QUICK: ReadonlySet<Move> = new Set<Move>(['swipe', 'shove', 'pass', 'block']);

export type Motion = {
  /** the frame it was last tracked, and last posed */
  frame: number;
  posed: number;
  /** last frame's facing and spot; the nudge still being glided out; how
      fast they're going over the ground */
  yaw: number;
  x: number;
  z: number;
  ox: number;
  oz: number;
  vx: number;
  vz: number;
  /** the move shown, the one before it, and one asked for but not shown yet */
  move: Move;
  prev: Move;
  want: Move;
  wantT: number;
  /** the crossfade: what it's from, what's shown, how far, over how long */
  from: Float64Array;
  shown: Float64Array;
  k: number;
  dur: number;
  kMove: Move;
  kReact: number;
  /** the rest of what was shown: the gait (bits 0-1), in the air (2),
      holding the ball (3), the dribbling hand (4), mid-crossover (5) */
  kFlags: number;
  /** the landing: last frame's height off the floor, the highest it got
      this time up, seconds since touching down (−1: not), how hard */
  hop: number;
  peak: number;
  land: number;
  impact: number;
  /** turned to run where they're going (fieldPlay.ts's steer), not facing
      where they look */
  runFace: boolean;
  /** the ball they hold, the pass coming to them; seconds since a catch (−1: none) */
  ball: Ball | null;
  incoming: Ball | null;
  had: boolean;
  give: number;
  /** each hand (left, right): how much it's on a ball (0 … 1), where that is
      (on the body) and where on it the hand is */
  on: [OnBall, OnBall];
};
type OnBall = { w: number; c: number[]; o: number[]; asked: number; to: number[] };
const offBall = (): OnBall => ({ w: 0, c: [0, 0, 0], o: [0, 0, 0], asked: -1, to: [0, 0, 0] });

const states = new WeakMap<Person, Motion>();
export const motionClock = { frame: 0 };

/** a new frame: call once before tracking anyone */
export function tickMotion() {
  motionClock.frame++;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** How far an arm swings (forward and up −) from `a` to `b`: the short way, but never up behind their back (a shoulder doesn't) */
function swingTo(a: number, b: number): number {
  const from = wrap(a) > 2.4 ? wrap(a) - Math.PI * 2 : wrap(a);
  const by = wrap(b - a);
  return from + by > 2.4 ? by - Math.PI * 2 : by;
}
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (k: number) => {
  const c = clamp(k, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Their motion state, if it's being kept up (tracked this frame or the last) */
export function motionOf(w: Person): Motion | undefined {
  const st = states.get(w);
  return st && st.frame >= motionClock.frame - 1 ? st : undefined;
}

function fresh(w: Person, st: Motion) {
  const p = w.play!;
  st.yaw = w.yaw;
  st.x = w.x;
  st.z = w.z;
  st.ox = st.oz = st.vx = st.vz = 0;
  st.move = st.prev = st.want = p.move;
  st.wantT = 0;
  st.posed = -10;
  st.k = 1;
  st.hop = w.hop;
  st.peak = w.hop;
  st.land = -1;
  st.give = -1;
}

/**
 * Once a frame, after the crowd's step, for each player: their turn held to
 * a quick one, a nudge of their spot glided out, the move to show, a
 * landing or a catch noticed. `held` is the ball they've got (if any),
 * `incoming` a pass on its way to them.
 */
export function trackMotion(w: Person, dt: number, held: Ball | null, incoming: Ball | null): Motion {
  const p = w.play!;
  let st = states.get(w);
  if (!st) {
    st = {
      frame: -10,
      posed: -10,
      yaw: 0,
      x: 0,
      z: 0,
      ox: 0,
      oz: 0,
      vx: 0,
      vz: 0,
      move: p.move,
      prev: p.move,
      want: p.move,
      wantT: 0,
      from: new Float64Array(20),
      shown: new Float64Array(20),
      k: 1,
      dur: 0.2,
      kMove: p.move,
      kReact: 0,
      kFlags: 0,
      hop: 0,
      peak: 0,
      land: -1,
      impact: 0,
      runFace: false,
      ball: null,
      incoming: null,
      on: [offBall(), offBall()],
      had: false,
      give: -1,
    };
    states.set(w, st);
  }
  if (st.frame !== motionClock.frame - 1) fresh(w, st);
  else {
    // a quick turn, not an instant one (a knock's spin is its own)
    if (dt > 0 && w.react === Act.None && w.fall === 0 && !w.spinRate) {
      const d = wrap(w.yaw - st.yaw);
      const lim = TURN * dt;
      if (Math.abs(d) > lim) w.yaw = st.yaw + Math.sign(d) * lim;
    }
    // put somewhere: a cut snaps, a nudge glides
    const jx = w.x - st.x;
    const jz = w.z - st.z;
    const jump = Math.hypot(jx, jz);
    if (jump > GLIDE_MAX) {
      st.ox = st.oz = st.vx = st.vz = 0;
      st.posed = -10;
    } else if (jump > 0.3 + 14 * dt) {
      st.ox -= jx;
      st.oz -= jz;
    } else if (dt > 0) {
      const k = Math.min(1, dt * 10);
      st.vx += (jx / dt - st.vx) * k;
      st.vz += (jz / dt - st.vz) * k;
    }
    const f = Math.exp(-dt * GLIDE_RATE);
    st.ox *= f;
    st.oz *= f;
    if (Math.abs(st.ox) + Math.abs(st.oz) < 1e-4) st.ox = st.oz = 0;

    // touching down: as hard as from as high as they went
    if (w.hop > 0) st.peak = Math.max(st.peak, w.hop);
    if (st.hop > 0 && w.hop <= 0) {
      if (st.peak > 0.08 && w.fall === 0) {
        st.land = 0;
        st.impact = clamp(Math.sqrt(2 * 9.81 * st.peak) / 4.5, 0.3, 1);
      }
      st.peak = 0;
    } else if (st.land >= 0) {
      st.land += dt;
      if (st.land > LAND_T || w.hop > 0.03) st.land = -1;
    }

    // the move to show: a stance only once it's been asked for a moment
    const want = p.move;
    if (want === st.move) {
      st.want = want;
      st.wantT = 0;
    } else {
      if (want !== st.want) {
        st.want = want;
        st.wantT = 0;
      }
      st.wantT += dt;
      if (!(STANCES.has(st.move) && STANCES.has(want)) || st.wantT >= STANCE_HOLD) {
        st.prev = st.move;
        st.move = want;
        st.wantT = 0;
      }
    }

    // caught it: give with it
    if (held && !st.had && p.move !== 'dunk' && p.move !== 'hang') st.give = 0;
    else if (st.give >= 0) {
      st.give += dt;
      if (st.give > GIVE_T) st.give = -1;
    }
  }
  st.x = w.x;
  st.z = w.z;
  st.yaw = w.yaw;
  st.hop = w.hop;
  st.ball = held;
  st.incoming = incoming;
  st.had = !!held;
  st.frame = motionClock.frame;
  return st;
}

/* --- The pose -------------------------------------------------------------------------------- */

function limbOut(l: Limb, a: Float64Array, i: number) {
  a[i] = l.rx;
  a[i + 1] = l.rz;
  a[i + 2] = l.bend;
  a[i + 3] = l.end;
}
function limbIn(l: Limb, a: Float64Array, i: number) {
  l.rx = a[i];
  l.rz = a[i + 1];
  l.bend = a[i + 2];
  l.end = a[i + 3];
}
function save(o: PoseLike, a: Float64Array) {
  limbOut(o.armL, a, 0);
  limbOut(o.armR, a, 4);
  limbOut(o.legL, a, 8);
  limbOut(o.legR, a, 12);
  a[16] = o.nod;
  a[17] = o.turn;
  a[18] = o.lean;
  a[19] = o.lift;
}
function load(o: PoseLike, a: Float64Array) {
  limbIn(o.armL, a, 0);
  limbIn(o.armR, a, 4);
  limbIn(o.legL, a, 8);
  limbIn(o.legR, a, 12);
  o.nod = a[16];
  o.turn = a[17];
  o.lean = a[18];
  o.lift = a[19];
}
const target = new Float64Array(20);

const gaitOf = (w: Person) => (w.gait > 2.6 ? 2 : w.gait > 0.15 ? 1 : 0);
function flagsOf(w: Person, st: Motion): number {
  const p = w.play!;
  return gaitOf(w) | (w.hop > 0.02 ? 4 : 0) | (st.ball ? 8 : 0) | (p.hand === -1 ? 16 : 0) | ((p.cross ?? -1) >= 0 ? 32 : 0);
}

/** How long to crossfade into what's shown now from what was */
function durFor(st: Motion, move: Move, flags: number, react: number): number {
  if (react !== st.kReact) return react === Act.None ? 0.24 : 0.07;
  if (move !== st.kMove) {
    if (QUICK.has(move)) return 0.08;
    if (move === 'dunk' || move === 'hang') return 0.1;
    if (st.kMove === 'dunk' || st.kMove === 'hang') return 0.18;
    if (move === 'shoot') return 0.1;
    if (move === 'dribble' || st.kMove === 'dribble') return 0.14;
    if (QUICK.has(st.kMove)) return 0.2;
    return 0.22;
  }
  const was = st.kFlags;
  if ((flags ^ was) & (4 | 8)) return 0.1;
  if ((flags ^ was) & (16 | 32)) return 0.12;
  return (flags & 3) === 0 || (was & 3) === 0 ? 0.2 : 0.16;
}

/**
 * Where the palm of an arm ends up, on the body (metres for a 1.75 m body,
 * +x its left, +z ahead, feet at 0 before the body's lean and lift), for
 * the left arm (side 1) or the right (−1). Into `out`.
 */
export function palmOf(l: Limb, side: 1 | -1, arms: Arms, out: number[]): number[] {
  const U = arms.upper;
  const F = arms.fore + PALM;
  // the hand in the upper arm's frame: the forearm turned (bend, then end)
  const ce = Math.cos(l.end);
  let x = F * Math.sin(l.end);
  let y = -U - F * ce * Math.cos(l.bend);
  let z = -F * ce * Math.sin(l.bend);
  // turned out at the shoulder (rz), then swung (rx)
  const cz = Math.cos(l.rz);
  const sz = Math.sin(l.rz);
  const x1 = x * cz - y * sz;
  const y1 = x * sz + y * cz;
  x = x1;
  y = y1;
  const cx = Math.cos(l.rx);
  const sx = Math.sin(l.rx);
  const y2 = y * cx - z * sx;
  z = y * sx + z * cx;
  y = y2;
  out[0] = side * arms.sx + x;
  out[1] = arms.sy + y;
  out[2] = arms.sz + z;
  return out;
}

/**
 * The arm (left, side 1, or right, −1) that puts its palm at (tx, ty, tz) on
 * the body, or as near as it reaches, the elbow down, out and back a little
 * as elbows go: mixed in `weight` of the way from the arm it had (the short
 * way round, `over` the back if that's it: a dunk's wind-up).
 */
export function reach(l: Limb, side: 1 | -1, arms: Arms, tx: number, ty: number, tz: number, weight = 1, ahead = 0, over = false) {
  if (weight <= 0) return;
  const U = arms.upper;
  const F = arms.fore + PALM;
  // shoulder to palm, no further than the arm goes
  let vx = tx - side * arms.sx;
  let vy = ty - arms.sy;
  let vz = tz - arms.sz;
  const len = Math.hypot(vx, vy, vz) || 1e-6;
  const d = clamp(len, Math.abs(U - F) + 0.04, (U + F) * 0.999);
  vx /= len;
  vy /= len;
  vz /= len;
  // the elbow: on the circle of places it could be, the one nearest down,
  // out and back
  const a = (U * U - F * F + d * d) / (2 * d);
  const rho = Math.sqrt(Math.max(0, U * U - a * a));
  let px = side * 0.55;
  let py = -1;
  let pz = -0.35 + ahead;
  let dot = px * vx + py * vy + pz * vz;
  px -= dot * vx;
  py -= dot * vy;
  pz -= dot * vz;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-3) {
    // (reaching straight down or up: out to the side, then)
    px = side;
    py = 0;
    pz = 0;
    dot = px * vx;
    px -= dot * vx;
    py -= dot * vy;
    pz -= dot * vz;
    pl = Math.hypot(px, py, pz) || 1;
  }
  const ex = vx * a + (px / pl) * rho;
  const ey = vy * a + (py / pl) * rho;
  const ez = vz * a + (pz / pl) * rho;
  // the upper arm, (sin rz, −cos rz cos rx, −cos rz sin rx) along it
  const rz = Math.asin(clamp(ex / U, -1, 1));
  const rx = Math.atan2(-ez, -ey);
  // the forearm, back in the upper arm's own frame (undo rx, then rz)
  let fx = vx * d - ex;
  let fy = vy * d - ey;
  let fz = vz * d - ez;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const fy1 = fy * cx + fz * sx;
  fz = -fy * sx + fz * cx;
  fy = fy1;
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const fx1 = fx * cz + fy * sz;
  fy = -fx * sz + fy * cz;
  fx = fx1;
  // (sin end, −cos end cos bend, −cos end sin bend) along it
  const end = Math.asin(clamp(fx / F, -1, 1));
  const bend = Math.atan2(-fz, -fy);
  const k = clamp(weight, 0, 1);
  // (round to the new swing the way a shoulder goes: up past the front of them, never over the back)
  l.rx += (over ? wrap(rx - l.rx) : swingTo(l.rx, rx)) * k;
  l.rz += (rz - l.rz) * k;
  l.bend += wrap(bend - l.bend) * k;
  l.end += (end - l.end) * k;
}

/** A point in the world, on their body as it's drawn (see palmOf), into `out` */
function onBody(w: Person, st: Motion, o: PoseLike, size: number, x: number, y: number, z: number, out: number[]): number[] {
  const yaw = w.yaw + w.spin;
  const dx = (x - (w.x + st.ox)) / size;
  const dy = (y - (w.y + w.hop + o.lift * size)) / size;
  const dz = (z - (w.z + st.oz)) / size;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const cl = Math.cos(o.lean);
  const sl = Math.sin(o.lean);
  out[0] = lx;
  out[1] = dy * cl + lz * sl;
  out[2] = -dy * sl + lz * cl;
  return out;
}

/** how far the hips sit above the lower foot, less the body's own height (for keeping feet on the floor) */
function stand(o: PoseLike): number {
  const v = (l: Limb) => THIGH * Math.cos(o.lean + l.rx) + SHIN * Math.cos(o.lean + l.rx + l.bend);
  return Math.max(v(o.legL), v(o.legR)) - HIPS * Math.cos(o.lean);
}

function bendLeg(l: Limb, a: number) {
  l.rx -= 0.45 * a;
  l.bend += 0.95 * a;
  l.end -= 0.7 * a;
}

/** Sink into the knees by `a` (0 … about 1), feet staying put */
function sink(o: PoseLike, a: number) {
  if (a <= 0) return;
  const before = stand(o);
  bendLeg(o.legL, a);
  bendLeg(o.legR, a);
  o.lean += 0.2 * a;
  o.armL.bend -= 0.25 * a;
  o.armR.bend -= 0.25 * a;
  o.nod += 0.1 * a;
  o.lift += stand(o) - before;
}

/** Shoved: stumbling the way they were sent, the elbows up for balance */
function stagger(w: Person, o: PoseLike) {
  const t = w.reactT;
  const k = ease(t / 0.08) * (1 - ease((t - 0.3) / 0.3));
  const yaw = w.yaw + w.spin;
  const sp = Math.hypot(w.vx, w.vz);
  // the way they're sent, ahead (+) or back (−), as a share of it
  const ahead = sp > 0.2 ? (w.vx * Math.sin(yaw) + w.vz * Math.cos(yaw)) / sp : -1;
  // the elbows up and a little out to catch it, and back down as they do
  // (eased with the stumble, not held wide)
  const wave = 0.08 * Math.sin(t * 9);
  for (const [arm, side] of [
    [o.armL, 1],
    [o.armR, -1],
  ] as const) {
    arm.rx += (-0.3 - side * wave - arm.rx) * k;
    arm.rz += (side * 0.5 + wave - arm.rz) * k;
    arm.bend += (-0.9 - arm.bend) * k;
    arm.end *= 1 - k;
  }
  // the top of the body left behind, a foot back (or ahead) to catch it
  o.lean = 0.32 * k * ahead;
  const step = Math.sin(Math.PI * clamp(t / 0.5, 0, 1));
  o.legL.rx = -0.4 * step * ahead;
  o.legL.bend = 0.25 + 0.35 * step;
  o.legR.rx = 0.2 * step * ahead;
  o.legR.bend = 0.3;
  o.legL.rz = 0.08;
  o.legR.rz = -0.08;
  o.legL.end = -(o.legL.rx + o.legL.bend + o.lean);
  o.legR.end = -(o.legR.rx + o.legR.bend + o.lean);
  o.nod = -0.15 * k;
  o.turn = 0;
  o.lift = Math.min(o.lift, stand(o) - STAND0);
}
const at: number[] = [0, 0, 0];

/** Both hands on a ball at (bx, by, bz) on the body, radius r: either
    side of it, a little behind; for a shot, the shooting hand under and
    behind it */
function holdBall(o: PoseLike, arms: Arms, bx: number, by: number, bz: number, r: number, shot: boolean) {
  const s = r * 0.95 + 0.01;
  reach(o.armL, 1, arms, bx + s, by + (shot ? 0.02 : 0), bz - r * 0.25, 1);
  if (shot) reach(o.armR, -1, arms, bx - r * 0.3, by - r * 0.75, bz - r * 0.6, 1);
  else reach(o.armR, -1, arms, bx - s, by, bz - r * 0.25, 1);
}

/** Balls held by people the motion here doesn't track (the lawn games):
    whoever's in here gets both hands put on theirs as they're drawn */
export const heldBy = new Map<Person, Ball>();

/**
 * Both hands on the ball someone's holding (heldBy), for a player this
 * module isn't tracking: their pose as drawn, the arms reached to either
 * side of it. True if it did.
 */
export function holdHeld(w: Person, o: PoseLike, size: number, arms: Arms): boolean {
  const b = heldBy.get(w);
  // (a ball that's somehow left them isn't reached for)
  if (!b || w.react !== Act.None || w.fall > 0 || Math.hypot(b.x - w.x, b.z - w.z) > 1.2 * size) return false;
  const yaw = w.yaw + w.spin;
  const dx = (b.x - w.x) / size;
  const dy = (b.y - (w.y + w.hop + o.lift * size)) / size;
  const dz = (b.z - w.z) / size;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const cl = Math.cos(o.lean);
  const sl = Math.sin(o.lean);
  holdBall(o, arms, lx, dy * cl + lz * sl, -dy * sl + lz * cl, b.r / size, false);
  return true;
}

/** Whose hands are being put where (handsOnBall), and the middle of what they're going to (on the body) */
let of: Motion;
const mid = [0, 0, 0];
/** a hand (left 1, right −1) asked to be at (x, y, z), `k` of the way */
function ask(side: 1 | -1, x: number, y: number, z: number, k: number) {
  const h = of.on[side === 1 ? 0 : 1];
  h.asked = k;
  h.to[0] = x - mid[0];
  h.to[1] = y - mid[1];
  h.to[2] = z - mid[2];
}
/** both, on a ball in them: as holdBall, but asked */
function askBoth(bx: number, by: number, bz: number, r: number, shot: boolean) {
  const s = r * 0.95 + 0.01;
  ask(1, bx + s, by + (shot ? 0.02 : 0), bz - r * 0.25, 1);
  if (shot) ask(-1, bx - r * 0.3, by - r * 0.75, bz - r * 0.6, 1);
  else ask(-1, bx - s, by, bz - r * 0.25, 1);
}
/** how long a hand takes to be on it, and off it (s); how quickly it moves round it (per second) */
const HAND_ON = 0.1;
const HAND_OFF = 0.13;
const ROUND = 20;

/**
 * The hands on the ball (or out for it). Which hand's on it, and where on it,
 * changes in an instant (a dribble picked up, a shot gathered); a hand
 * doesn't: it goes there, and round it, and comes off it, in a tenth of a second.
 */
function handsOnBall(w: Person, st: Motion, o: PoseLike, size: number, arms: Arms, dt: number, again = false, snap = false) {
  of = st;
  st.on[0].asked = st.on[1].asked = -1;
  mid.fill(0);
  handsFor(w, st, o, size, arms, again);
  for (const side of [1, -1] as const) {
    const h = st.on[side === 1 ? 0 : 1];
    const asked = h.asked >= 0;
    if (!again) {
      const want = asked ? h.asked : 0;
      if (snap) h.w = want;
      const go = h.w > 0 && !snap ? 1 - Math.exp(-ROUND * dt) : 1;
      h.w = h.w < want ? Math.min(want, h.w + dt / HAND_ON) : Math.max(want, h.w - dt / HAND_OFF);
      if (asked) for (let i = 0; i < 3; i++) h.o[i] += (h.to[i] - h.o[i]) * go;
    }
    if (asked || mid.some((q) => q !== 0)) for (let i = 0; i < 3; i++) h.c[i] = mid[i];
    // (one behind them's reached for beside them, or overhead: a shoulder doesn't go back there. A dunk's wind-up does its own)
    const z = h.c[2] + h.o[2];
    if (h.w > 0) reach(side === 1 ? o.armL : o.armR, side, arms, h.c[0] + h.o[0], h.c[1] + h.o[1], st.move === 'dunk' ? z : Math.max(z, arms.sz - 0.1), ease(h.w), 0, st.move === 'dunk' && w.play!.t > 0.2);
  }
}

/** the middle of it, for the hands to go with */
function keep(c: number[]) {
  mid[0] = c[0];
  mid[1] = c[1];
  mid[2] = c[2];
}

/** Where they ought to be */
function handsFor(w: Person, st: Motion, o: PoseLike, size: number, arms: Arms, again: boolean) {
  const p = w.play!;
  const move = st.move;
  if (move === 'hang') return;
  const b = st.ball;
  if (move === 'dunk' && !b) {
    // thrown down: the hands on to the front of the rim, and off it again
    const k = Math.min(1, p.t / NPC_DUNK);
    const s = slamAt(k);
    const h = HOOPS.find((r) => Math.hypot(r.x - w.x, r.z - w.z) < 1.2);
    if (!h || s.w <= 0) return;
    const l = Math.hypot(w.x - h.x, w.z - h.z) || 1;
    const ax = (w.x - h.x) / l;
    const az = (w.z - h.z) / l;
    const [px, py, pz] = byRim([h.x, h.y, h.z], ax, az, s.palm);
    const has = armsAt(p.style ?? 'power', k).ball;
    onBody(w, st, o, size, px, py, pz, at);
    const [bx, by, bz] = at;
    keep(at);
    if (has !== 'right') ask(1, bx + (has === 'both' ? GRAB.apart : 0), by, bz, s.w);
    if (has !== 'left') ask(-1, bx - (has === 'both' ? GRAB.apart : 0), by, bz, s.w);
    return;
  }
  if (b) {
    onBody(w, st, o, size, b.x + (b.shift?.[0] ?? 0), b.y + (b.shift?.[1] ?? 0), b.z + (b.shift?.[2] ?? 0), at);
    const [bx, by, bz] = at;
    keep(at);
    const r = b.r / size;
    if (move === 'dunk') {
      // the dunk's own swing of the arms, with the hand (or both) that has
      // the ball put on it as it goes: on the end of the arm, then on top of
      // it as it's thrown down
      const k = Math.min(1, p.t / NPC_DUNK);
      const has = armsAt(p.style ?? 'power', k).ball;
      const { over } = slamAt(k);
      if (has === 'both') return askBoth(bx, by + r * 0.5 * over, bz, r, false);
      const side = has === 'left' ? 1 : -1;
      const sx = side * arms.sx - bx;
      const sy = arms.sy - by;
      const sz = arms.sz - bz;
      const l = Math.hypot(sx, sy, sz) || 1;
      const under = (r * 0.95 * (1 - over)) / l;
      ask(side, bx + sx * under, by + sy * under + r * 0.85 * over, bz + sz * under, 1);
      return;
    }
    // (up in the air with it, a board taken up high, say: in both hands)
    if (move === 'dribble' && w.hop > 0.05) return askBoth(bx, by, bz, r, false);
    if (move === 'dribble') {
      // the hand rides the top of each bounce (and waits for it, no lower
      // than the hip, the rest of the way)
      const floor = -o.lift - w.hop / size;
      const low = floor + 0.66;
      const c = p.cross ?? -1;
      const hand = p.hand ?? 1;
      // (right hand: the arm on the −x side)
      const side: 1 | -1 = hand === 1 ? -1 : 1;
      const top = by + r + 0.015;
      if (c >= 0) {
        // across in front: the old hand pushes it off, the new one takes it
        const u = Math.min(1, c);
        ask(side, bx, Math.max(top, low - 0.12), bz, 1 - ease(u / 0.45));
        ask(-side as 1 | -1, bx, Math.max(top, low - 0.12), bz, ease((u - 0.4) / 0.45));
      } else ask(side, bx, Math.max(top, low), bz - 0.02, 1);
      return;
    }
    if (move === 'pass' && p.t > 0.12) return;
    // in both hands: either side of it, a little behind; gathering a shot,
    // the shooting hand under and behind it (stretched up to it, off the
    // toes, if it's put out of reach overhead)
    const shot = move === 'shoot';
    const over = by - (arms.sy + (arms.upper + arms.fore) * 0.85);
    if (shot && over > 0) {
      if (!again) o.lift += Math.min(0.14, over);
      onBody(w, st, o, size, b.x + (b.shift?.[0] ?? 0), b.y + (b.shift?.[1] ?? 0), b.z + (b.shift?.[2] ?? 0), at);
      keep(at);
      return askBoth(at[0], at[1], at[2], r, true);
    }
    // (one still down by the floor's waited for, not stretched for)
    const low = 0.68 - o.lift - w.hop / size;
    askBoth(bx, Math.max(by, low), bz, r, shot);
    return;
  }
  const inc = st.incoming;
  if (inc) {
    // a pass on its way: both hands out to meet it, the nearer it gets
    onBody(w, st, o, size, inc.x + (inc.shift?.[0] ?? 0), inc.y + (inc.shift?.[1] ?? 0), inc.z + (inc.shift?.[2] ?? 0), at);
    const [bx, by, bz] = at;
    const d = Math.hypot(bx, by - 1.2, bz - 0.2);
    const wgt = ease((4.4 - d) / 2.8) * clamp((bz + 0.3) / 0.6, 0, 1);
    if (wgt <= 0) return;
    // (held out in front of the chest, toward where it's coming from)
    const l = Math.hypot(bx, by - 1.25, bz) || 1;
    const out = Math.min(0.55, l);
    const cx = (bx / l) * out;
    const cy = 1.25 + ((by - 1.25) / l) * out;
    const cz = Math.max(0.2, (bz / l) * out);
    mid[0] = cx;
    mid[1] = cy;
    mid[2] = cz;
    ask(1, cx + 0.13, cy, cz, wgt);
    ask(-1, cx - 0.13, cy, cz, wgt);
  }
}

/**
 * The last of a player's pose, after Crowd.tsx's poseOf (and sportPose and
 * any reaction): a stumble for a shove, the knees taking a landing, the
 * give of a catch, the hands on the ball; then the crossfade from what was
 * shown. `size` is the figure's drawn scale, `arms` its shoulders and arm
 * lengths. Returns their motion (for the nudge to draw them at), or
 * undefined if they're not being tracked.
 */
export function finishPose(w: Person, o: PoseLike, dt: number, size: number, arms: Arms): Motion | undefined {
  const st = states.get(w);
  if (!st || st.frame !== motionClock.frame || !w.play) return undefined;
  const snap = st.posed !== motionClock.frame - 1;
  st.posed = motionClock.frame;

  if (w.react === Act.Stagger) stagger(w, o);
  const upright = w.react === Act.None && w.fall === 0;
  if (upright) {
    if (st.land >= 0) {
      const t = st.land;
      const a = st.impact * (1 - (1 - clamp(t / 0.07, 0, 1)) ** 2) * (1 - ease((t - 0.07) / (LAND_T - 0.07)));
      sink(o, a * (w.gait > 0.15 ? 0.45 : 1));
    }
    if (st.give >= 0) sink(o, 0.3 * Math.sin(Math.PI * clamp(st.give / GIVE_T, 0, 1)));
    handsOnBall(w, st, o, size, arms, dt, false, snap);
  }

  // the crossfade
  const flags = flagsOf(w, st);
  const react = w.react as number;
  save(o, target);
  if (snap) {
    st.from.set(target);
    st.k = 1;
  } else if (st.move !== st.kMove || flags !== st.kFlags || react !== st.kReact) {
    st.dur = durFor(st, st.move, flags, react);
    st.from.set(st.shown);
    st.k = 0;
  }
  st.kMove = st.move;
  st.kFlags = flags;
  st.kReact = react;
  if (st.k < 1) {
    st.k = Math.min(1, st.k + dt / st.dur);
    const e = ease(st.k);
    for (let i = 0; i < 20; i++) st.shown[i] = st.from[i] + (target[i] - st.from[i]) * e;
    load(o, st.shown);
    // (the ball in their hands all through it: the arms put back on it,
    // not left half way between the old pose and the new)
    if (upright && st.ball) handsOnBall(w, st, o, size, arms, dt, true);
  } else st.shown.set(target);
  return st;
}
