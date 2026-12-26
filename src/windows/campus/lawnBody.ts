/* lawnBody — the bodies on the volleyball court, everyone's and yours, from
   the pose they're meant to be in to the one that's drawn.

   crowdPose.ts and fieldPlay.ts (runner.ts for you) say what the arms and
   the trunk are doing this frame. Here that becomes someone doing it:

   - one move runs into the next still going the way it was (footwork.ts
     Carry), so nothing stops dead and starts again;
   - the feet are in the world (footwork.ts): put down and left there, the
     legs bent to reach them, the hips as low as that and the pose ask, sunk
     into a landing and up out of it. Running, the legs are gait.ts's
     stride, foot for foot with the ones in the world, and the hips ride as
     high as it has them: up out of the stance, and down into it again;
   - the weight goes with it: tipped into a start, back against a stop, over
     into a cut to one side;
   - the eyes are on the ball;
   - and the hands (or the forearms) are on it as it's played (contact.ts).

   Nothing here is allocated a frame but a run's stride. */

import * as THREE from 'three';
import { Act, type Person } from './crowdSim';
import { ROOM, applyTouch, footTo, holdIn, notePalms, fromBody, reachRig, toBody, toTorso, touchOf, type Legs } from './contact';
import type { Limb, Pose } from './crowdPose';
import { CHANNELS, Ch, SPIKE_HIT, lawnFrame, swingLeg } from './lawnMoves';
import { heldBy, motionClock, palmOf, reach, type Arms } from './npcMotion';
import { SPRAWL_REACH, floored, floorless, makeSprawl, offFeet, sprawl } from './sprawl';
import { CROUCH, Carry, bob, makeFeet, stepFeet, type Feet, type Stand } from './footwork';
import { groundAt } from './world';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** How long an NPC's spike has them off the ground (s), and how high (m) */
export const SPIKE_AIR = 0.74;
export const SPIKE_UP = 0.8;

/** How far off the ground their jump for a spike has them, `t` seconds after they take off */
export const spikeLift = (t: number) => (t <= 0 || t >= SPIKE_AIR ? 0 : (4 * SPIKE_UP * t * (SPIKE_AIR - t)) / (SPIKE_AIR * SPIKE_AIR));

/** Half the width a body's stood at, by how low it is (m) */
const HALF = 0.125;

/** Limbs (16), the hitting forearm's roll and wrist, then nod, turn, lean, lift, bend, twist, side, roll */
const N = 26;
const TRUNK = 18;

/** From the hips to the shoulders (m) */
const WAISTED = 0.46;

/** and up onto the toes for a high one, off the grass or not (m) */
const TOES = 0.07;

/** how quickly they lean to a ball (per second) */
const LEAN_IN = 17;
/** and how fast up to a ball that's a little over their reach, off the ground */
const RISE_IN = 24;

/** How far they're tipped by speeding up at `a` (m/s²): into it, never far */
const tilt = (a: number) => 0.14 * Math.tanh((a * 0.013) / 0.14);

type Look = { t: number; tv: number; n: number; nv: number };

type Body = {
  frame: number;
  feet: Feet;
  carry: Carry;
  /** the arms again, once they're on what they're touching: taking hold and letting go run on too */
  arms: Carry;
  /** and the legs, once they're to their feet: pushed off, landed on, a foot let go of */
  legs: Carry;
  move: string;
  react: Act;
  /** since they took off for a spike (s; more than SPIKE_AIR: they're down) */
  fly: number;
  /** when the move last started (its clock going back) */
  t: number;
  look: Look;
  /** a landing: how far down into it the hips are, and how fast that's changing */
  dip: number;
  dipV: number;
  /** how fast they were coming down */
  fall: number;
  was: number;
  air: boolean;
  /** how far the hips are held down for the legs to reach, and how fast that's changing */
  low: number;
  lowV: number;
  /** how far the trunk's turned to the ball on the run, and how fast that's changing */
  turned: number;
  turnedV: number;
  /** down for a low ball (m), and how fast that's changing */
  stoop: number;
  stoopV: number;
  /** and up for one a little over the reach of the arm, in the air */
  rise: number;
  riseV: number;
  /** leant toward what they're touching (m, world), and how fast that's changing */
  lx: number;
  lz: number;
  lvx: number;
  lvz: number;
  /** how much both hands are on the ball they've got (0 … 1) */
  hold: number;
};

const bodies = new WeakMap<Person, Body>();
const told = new Float64Array(N);
const reached = new Float64Array(8);
const stepped = new Float64Array(8);
/** How quickly a leg that's been asked to be somewhere else is there (footwork.ts Carry's `quick`), and the most it
    changes in a frame without that being so. (Well past anything a run does, however few frames there are to do it in:
    a swing taken for a jolt is carried off somewhere of its own. It's for a pose cut short.) */
const LEGS_QUICK = 22;
const legFlick = (dt: number) => 0.2 + 36 * dt;
const at = [0, 0, 0];
/** a spike's frame, this one's */
const swing = new Float32Array(CHANNELS);
/** a dive, this frame's */
const dive = makeSprawl();
const stand: Stand = { x: 0, z: 0, yaw: 0, size: 1, half: HALF, air: false };

function bodyOf(w: Person): Body {
  let b = bodies.get(w);
  if (!b) bodies.set(w, (b = { frame: -10, feet: makeFeet(), carry: new Carry(N), arms: new Carry(8), legs: new Carry(8), move: '', react: Act.None, fly: 9, t: 0, look: { t: 0, tv: 0, n: 0, nv: 0 }, dip: 0, dipV: 0, fall: 0, was: 0, air: false, low: 0, lowV: 0, turned: 0, turnedV: 0, stoop: 0, stoopV: 0, rise: 0, riseV: 0, lx: 0, lz: 0, lvx: 0, lvz: 0, hold: 0 }));
  return b;
}

const LIMBS = ['legL', 'legR', 'armL', 'armR'] as const;
function read(o: Pose, v: Float64Array) {
  let j = 0;
  for (const k of LIMBS) {
    const l = o[k];
    v[j++] = l.rx;
    v[j++] = l.rz;
    v[j++] = l.bend;
    v[j++] = l.end;
  }
  v[j++] = o.armR.roll ?? 0;
  v[j++] = o.armR.wrist ?? 0;
  v[j++] = o.nod;
  v[j++] = o.turn;
  v[j++] = o.lean;
  v[j++] = o.lift;
  v[j++] = o.bend ?? 0;
  v[j++] = o.twist ?? 0;
  v[j++] = o.side ?? 0;
  v[j] = o.roll ?? 0;
}
function write(o: Pose, v: Float64Array) {
  let j = 0;
  for (const k of LIMBS) {
    const l = o[k];
    l.rx = v[j++];
    l.rz = v[j++];
    l.bend = v[j++];
    l.end = v[j++];
  }
  // (no elbow or knee the wrong way, however fast it was going)
  o.armL.bend = Math.min(0, o.armL.bend);
  o.armR.bend = Math.min(0, o.armR.bend);
  o.armR.roll = v[j++];
  o.armR.wrist = v[j++];
  o.nod = v[j++];
  o.turn = v[j++];
  o.lean = v[j++];
  o.lift = v[j++];
  o.bend = v[j++];
  o.twist = v[j++];
  o.side = v[j++];
  o.roll = v[j];
}

/** How quickly a move takes over from the last (footwork.ts Carry's `quick`) */
function quickFor(move: string): number {
  switch (move) {
    case 'spike':
    case 'block':
      return 24;
    case 'dive':
      return 26;
    case 'bump':
    case 'set':
    case 'serve':
    case 'underhand':
    case 'floater':
      return 20;
    case 'cheer':
    case 'pump':
    case 'clap':
      return 13;
    case 'slump':
    case 'rue':
      return 9;
    default:
      // (easing back to a stance, there's no hurry)
      return 12;
  }
}

/** The trunk brought some of the way round to the ball, `way` off (rad, + to
    the left), as far as it's a run; or nearly square to it (`square`, 0 … 1), to pass it */
function turnTo(b: { turned: number; turnedV: number }, way: number, run: number, dt: number, square = 0) {
  // (one that's right behind them they look round for, but don't run wrung round to it)
  const some = clamp(TO_BALL * way, -TO_BALL_MOST, TO_BALL_MOST) * (1 - 0.7 * smooth(1.9, 2.9, Math.abs(way))) * run;
  const to = mix(some, clamp(way, -SQUARE_MOST, SQUARE_MOST) * (1 - smooth(1.9, 2.9, Math.abs(way))), square);
  if (dt <= 0) return;
  const w = mix(9, 34, square);
  const e = Math.exp(-w * dt);
  const d = b.turned - to;
  const j = b.turnedV + w * d;
  b.turned = to + (d + j * dt) * e;
  b.turnedV = (b.turnedV - j * w * dt) * e;
}

/** The eyes brought to where they're wanted, without a jerk */
function turnEyes(l: Look, turn: number, nod: number, dt: number, w = 15) {
  const e = Math.exp(-w * dt);
  let d = l.t - turn;
  let j = l.tv + w * d;
  l.t = turn + (d + j * dt) * e;
  l.tv = (l.tv - j * w * dt) * e;
  d = l.n - nod;
  j = l.nv + w * d;
  l.n = nod + (d + j * dt) * e;
  l.nv = (l.nv - j * w * dt) * e;
}

/** A hand flat out on the grass, or skimming it, is on top of it: brought up out of it, if that's where the arm has it */
function offGrass(w: Person, o: Pose, i: number, size: number, arms: Arms, legs: Legs, drawAt: { gx: number; gz: number }) {
  const s = i === 0 ? 1 : -1;
  const l = i === 0 ? o.armL : o.armR;
  palmOf(l, s, arms, at);
  fromBody(w, o, size, legs, at[0], at[1], at[2], palm, 0, drawAt.gx, drawAt.gz, false);
  const floor = groundAt(palm[0], palm[2]) + 0.045 * size;
  if (palm[1] >= floor) return;
  toTorso(o, legs, toBody(w, o, size, palm[0], floor, palm[2], at, drawAt.gx, drawAt.gz));
  reach(l, s, arms, at[0], at[1], at[2], 1);
}
const palm = new Float64Array(3);

/** How far down the hips have to be for both legs to get to their feet:
    under `hips` (over the ground there), each leg `len` long, each ankle (dx, dz) off
    from under its hip and `up` over the ground */
function reachDown(hips: number, len: number, dx: number, dz: number, up: number): number {
  const h = dx * dx + dz * dz;
  const L = len * 0.985;
  const top = up + Math.sqrt(Math.max(0.12, L * L - h));
  return Math.max(0, hips - top);
}

/** The most the hips come down for a leg to get to its foot (m, size 1): past it, the foot's let go of (footwork.ts) */
const LOWEST = 0.05;
/** how quickly they do (per second): no foot has them bobbing down after it */
const LOWER = 9;

/** The least there is from the hip down to an ankle (m), and the furthest out
    to the side a leg goes for its foot, as a share of how far down it is */
const FOLDED = 0.36;
const SPLAY = 0.5;
/** and the furthest out to the side the thigh goes (rad), and where it starts to give: folded up, a little way across for the foot is a long way out for the knee */
const THIGH_OUT = 0.6;
const THIGH_GIVES = 0.36;
/** A leg eases out to its full length from this much of it, and never quite
    gets there: dead straight, a knee snaps */
const EASES = 0.88;
const FULL = 0.98;

/** An ankle at (x, y, z) on the body, brought to where a leg goes: no
    further out to the side, nor folded up under the hip, nor stretched out
    after it (a knee's never up by the ear) */
function within(p: { x: number; y: number; z: number }, side: number, legs: Legs) {
  const y = Math.min(p.y - legs.hy, -FOLDED);
  let x = clamp(p.x - side * legs.hx, SPLAY * y, -SPLAY * y);
  const z = p.z - legs.hz;
  // (how far down the thigh and the shin have the foot from the hip, bent that much: contact.ts footTo)
  const down = Math.max(0.2, (x * x + y * y + z * z + legs.thigh * legs.thigh - legs.shin * legs.shin) / (2 * legs.thigh));
  const out = Math.abs(x) / down;
  if (out > THIGH_GIVES) x = Math.sign(x) * down * (THIGH_GIVES + (Math.sin(THIGH_OUT) - THIGH_GIVES) * Math.tanh((out - THIGH_GIVES) / (Math.sin(THIGH_OUT) - THIGH_GIVES)));
  const d = Math.hypot(x, y, z);
  const len = legs.thigh + legs.shin;
  const near = EASES * len;
  const k = d <= near ? 1 : (near + (FULL - EASES) * len * (1 - Math.exp(-(d - near) / ((FULL - EASES) * len)))) / d;
  p.x = side * legs.hx + x * k;
  p.y = legs.hy + y * k;
  p.z = legs.hz + z * k;
}
const goal = { x: 0, y: 0, z: 0 };

/** How far round to the ball the trunk goes on the run, of the way there is to go, and at most (rad) */
const TO_BALL = 0.38;
const TO_BALL_MOST = 0.45;
/** and to pass it */
const SQUARE_MOST = 1.05;

/**
 * One of them, as they're to be drawn: `pose` as poseOf left it, in and out
 * (the angles), `at` where they're drawn from their spot.
 */
export function finishLawn(w: Person, o: Pose, dt: number, size: number, arms: Arms, legs: Legs, drawAt: { gx: number; gz: number }) {
  const b = bodyOf(w);
  const p = w.play!;
  const f = b.feet;
  const fresh = b.frame < motionClock.frame - 1;
  if (fresh) {
    f.live = false;
    b.carry.reset();
    b.arms.reset();
    b.legs.reset();
    b.look.t = b.look.n = b.look.tv = b.look.nv = 0;
    b.dip = b.dipV = b.low = b.lowV = b.turned = b.turnedV = b.stoop = b.stoopV = b.rise = b.riseV = b.lx = b.lz = b.lvx = b.lvz = 0;
    b.hold = heldBy.has(w) ? 1 : 0;
    b.fly = 9;
    b.air = false;
  }
  const upright = w.react === Act.None && w.fall === 0;

  /* what they're doing, taken over from what they were */
  // (a dive's the whole body's, tipped over about the hips)
  const diving = p.move === 'dive' && upright;
  if (diving) {
    sprawl(p.t, dive);
    o.lean = dive.tip;
    o.lift = dive.hips - legs.hy * Math.cos(dive.tip);
    o.bend = dive.bend;
    o.twist = 0;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const a = i === 0 ? o.armL : o.armR;
      a.rx = dive.armX;
      a.rz = s * dive.armZ;
      a.bend = dive.elbow;
      a.end = 0;
      const l = i === 0 ? o.legL : o.legR;
      l.rx = dive.leg - 0.04 * s;
      l.rz = s * 0.07;
      l.bend = i === 0 ? dive.kneeL : dive.kneeR;
      l.end = dive.toe;
    }
  } else dive.flat = dive.push = 0;
  read(o, told);
  const began = p.move !== b.move || w.react !== b.react || p.t < b.t - 1e-3;
  if (began) b.carry.quick = w.react !== Act.None ? 22 : quickFor(p.move);
  // (a swing's whip is meant: it isn't smoothed away)
  const whip = p.move === 'spike' ? 0.4 : 0;
  b.carry.step(told, dt, began, 0.05 + 6 * dt + whip, TRUNK, 0.015 + 1.5 * dt + 0.3 * whip);
  // (down into it before a hop for joy)
  if (began && p.move === 'cheer' && dt > 0) b.dipV -= 2.3;
  b.move = p.move;
  b.react = w.react;
  b.t = p.t;
  write(o, b.carry.shown);
  b.frame = motionClock.frame;
  if (!upright) {
    // (knocked over: a heap, the reaction's own)
    f.live = false;
    b.dip = b.dipV = b.low = b.lowV = b.turned = b.turnedV = 0;
    o.bend = o.twist = o.side = o.roll = 0;
    return;
  }

  /* off the ground, and back on it */
  // (once they've jumped they come down in their own time, whatever they do next)
  b.fly = p.move === 'spike' && p.t >= 0 ? p.t : b.fly + dt;
  const jump = spikeLift(b.fly);
  const up = w.hop + jump;
  const air = up > 0.015;
  if (dt > 0) {
    const v = (up - b.was) / dt;
    if (air) b.fall = v;
    else if (b.air) b.dipV -= Math.min(3.4, Math.max(0, -b.fall) * 0.85);
    b.dipV += (-110 * b.dip - 20 * b.dipV) * dt;
    b.dip = clamp(b.dip + b.dipV * dt, -0.24, 0.02);
  }
  b.was = up;
  b.air = air;

  /* the weight: into a start, back against a stop, over into a cut */
  const yaw = w.yaw + w.spin;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const fwd = f.live ? f.ax * sin + f.az * cos : 0;
  const left = f.live ? f.ax * cos - f.az * sin : 0;
  // (how much they're stood on their feet: it comes on as they land, not at once)
  const stood = f.live ? f.w : 1;
  const on = mix(0.3, 1, stood);
  o.lean += tilt(fwd) * on * (1 - dive.flat);
  o.roll = (o.roll ?? 0) - tilt(left) * on * (1 - dive.flat);

  /* bent at the waist, the hips go back to keep the weight over the feet */
  // (in a dive they stay right where they were: the body goes over about them)
  const back = (Math.sin(Math.max(0, o.lean)) * legs.hy * (diving ? 1 : 0.75) + 0.2 * Math.sin(clamp(o.bend ?? 0, 0, 1.2)) + (-0.05 * Math.min(0, o.bend ?? 0))) * size * mix(0.4, 1, stood);
  drawAt.gx = -sin * back;
  drawAt.gz = -cos * back;
  // leaning (a lunge, a drift in the air) to one a little further off than the arms go
  const tch = touchOf(w);
  let wx = 0;
  let wz = 0;
  if (tch) {
    const dx = tch.x - w.x;
    const dz = tch.z - w.z;
    const d = Math.hypot(dx, dz);
    if (d < 2.4 * size) {
      // (and a step back from one that's right on top of them: a pass is made out in front.
      // Toward it, or the way they face if it's over their feet)
      const room = mix(ROOM[tch.kind], SPRAWL_REACH, dive.flat) * size;
      const back = tch.kind === 'forearms' && !diving && !air ? 0.2 * size : 9;
      const go = (d > room ? Math.min(d - room, 0.55 * size) : Math.min(0, d - room + back)) * clamp(tch.w, 0, 1);
      const ex = dx + sin * 0.15;
      const ez = dz + cos * 0.15;
      const el = Math.hypot(ex, ez) || 1;
      wx = (ex / el) * go;
      wz = (ez / el) * go;
      if (tch.kind === 'wall') {
        // (along the net, and hardly into it: it's the arms that go over)
        const along = clamp(dx * cos - dz * sin, -0.5, 0.5) * clamp(tch.w, 0, 1);
        const into = clamp(dx * sin + dz * cos - 0.36 * size, 0, 0.14) * clamp(tch.w, 0, 1);
        wx = cos * along + sin * into;
        wz = -sin * along + cos * into;
      }
    }
  }
  if (dt > 0) {
    const e = Math.exp(-LEAN_IN * dt);
    let d = b.lx - wx;
    let j = b.lvx + LEAN_IN * d;
    b.lx = wx + (d + j * dt) * e;
    b.lvx = (b.lvx - j * LEAN_IN * dt) * e;
    d = b.lz - wz;
    j = b.lvz + LEAN_IN * d;
    b.lz = wz + (d + j * dt) * e;
    b.lvz = (b.lvz - j * LEAN_IN * dt) * e;
  }
  drawAt.gx += b.lx;
  drawAt.gz += b.lz;

  /* the feet */
  const drop = clamp(-o.lift / CROUCH, 0, 1.2);
  stand.x = w.x + b.lx;
  stand.z = w.z + b.lz;
  stand.yaw = yaw;
  stand.size = size;
  stand.half = HALF + 0.085 * drop + (legs.hx - 0.09) * 0.5;
  stand.air = air || (diving && offFeet(p.t));
  const behind = back - Math.sin(o.lean) * legs.hy * size;
  stand.hipX = stand.x - sin * behind;
  stand.hipZ = stand.z - cos * behind;
  stand.thigh = legs.thigh;
  stand.shin = legs.shin;
  stepFeet(f, stand, dt);
  // (the arms swing with them: crowdPose's, by this)
  w.phase = Math.PI * 2 * (f.phase + 0.25);
  p.run = f.run;

  /* the hips: as low as they're asked, sunk into a landing, and low enough
     for the legs to get to where the feet are */
  o.lift = mix(o.lift + bob(f, size) * f.w, f.hips - legs.hy * Math.cos(o.lean), f.run * f.w);
  o.lift += jump + b.dip * stood;
  const len = legs.thigh + legs.shin;
  const g0 = w.y + w.hop;
  const hipsUp = (legs.hy * Math.cos(o.lean) + o.lift) * size + g0;
  let need = 0;
  if (f.w > 0) {
    for (let i = 0; i < 2; i++) {
      // (one on its way through needn't be got to yet)
      if (!f.down[i]) continue;
      const s = (i === 0 ? legs.hx : -legs.hx) * size;
      const hx = w.x + drawAt.gx + cos * s + sin * Math.sin(o.lean) * legs.hy * size;
      const hz = w.z + drawAt.gz - sin * s + cos * Math.sin(o.lean) * legs.hy * size;
      const gy = groundAt(f.ankle[i * 3], f.ankle[i * 3 + 2]);
      need = Math.max(need, reachDown(hipsUp - gy, len * size, f.ankle[i * 3] - hx, f.ankle[i * 3 + 2] - hz, f.ankle[i * 3 + 1]));
    }
  }
  need = Math.min(need, LOWEST * size) * (1 - f.run);
  if (fresh || dt <= 0) b.low = need;
  else {
    const e = Math.exp(-LOWER * dt);
    const d = b.low - need;
    const j = b.lowV + LOWER * d;
    b.low = need + (d + j * dt) * e;
    b.lowV = (b.lowV - j * LOWER * dt) * e;
  }
  o.lift -= (b.low / size) * f.w;

  /* down for a low one: the knees, not just the arms */
  let more = 0;
  let over = 0;
  if (tch && tch.kind !== 'foot' && !diving) {
    toBody(w, o, size, tch.x, tch.y, tch.z, at, drawAt.gx, drawAt.gz);
    if (!air) more = clamp(0.78 - at[1], 0, 0.36) * clamp(tch.w, 0, 1);
    if (air ? tch.kind === 'palm' || tch.kind === 'wall' : tch.kind === 'fingers') {
      // (to where the palm goes, up behind the ball: the further out in front
      // that is, the less of the arm's length is left to go up with)
      toTorso(o, legs, at);
      const r = tch.kind === 'palm' ? tch.r / size : 0;
      const out = tch.kind === 'palm' ? Math.hypot(at[0] + arms.sx, at[2] - 0.6 * r - arms.sz) : 0;
      const arm = (arms.upper + arms.fore + 0.07) * 0.97 + 0.5 * r;
      // (asked for a little ahead of the arm, for the body to be there as it is)
      if (air) over = clamp(at[1] + 0.4 * r - arms.sy - Math.sqrt(Math.max(0.09, arm * arm - out * out)), 0, 0.3) * clamp(tch.w * 1.5, 0, 1);
      else {
        // (on the grass, that's up out of the knees, and onto the toes: no further. A hand either side of it, a little behind)
        const [x, z] = [arms.sx - 0.09, at[2] - 0.04 - arms.sz];
        const long = (arms.upper + arms.fore + 0.07) * 0.98;
        over = clamp(at[1] - 0.02 - arms.sy - Math.sqrt(Math.max(0.09, long * long - x * x - z * z)), 0, Math.max(0, -o.lift) + TOES) * clamp(tch.w * 1.7, 0, 1);
      }
    }
  }
  if (dt > 0) {
    let e = Math.exp(-16 * dt);
    let d = b.stoop - more;
    let j = b.stoopV + 16 * d;
    b.stoop = more + (d + j * dt) * e;
    b.stoopV = (b.stoopV - j * 16 * dt) * e;
    e = Math.exp(-RISE_IN * dt);
    d = b.rise - over;
    j = b.riseV + RISE_IN * d;
    b.rise = over + (d + j * dt) * e;
    b.riseV = (b.riseV - j * RISE_IN * dt) * e;
  }
  o.lift += b.rise;
  if (b.stoop > 0) {
    // (as much further as the move hasn't them down already)
    o.lift -= b.stoop * (1 - 0.6 * smooth(0.15, 0.4, -o.lift));
    o.bend = (o.bend ?? 0) + 0.7 * b.stoop;
  }

  /* the eyes on the ball, and on the run the shoulders some of the way round to it */
  const eyes = p.eyes;
  const toBall = eyes && f.run > 0 && !diving ? wrap(Math.atan2(eyes[0] - w.x, eyes[2] - w.z) - yaw) : 0;
  turnTo(b, toBall, f.run, dt);
  o.twist = (o.twist ?? 0) + b.turned;
  let turn = 0;
  let nod = 0;
  let see = 0;
  if (eyes) {
    toBody(w, o, size, eyes[0], eyes[1], eyes[2], at, drawAt.gx, drawAt.gz);
    toTorso(o, legs, at);
    const dx = at[0];
    const dy = at[1] - 1.58;
    const dz = at[2] - 0.03;
    const way = Math.atan2(dx, dz);
    // (behind them, they don't crane for it: they look ahead till they've turned)
    see = 0.9 * (1 - smooth(1.5, 2.3, Math.abs(way)));
    turn = clamp(way, -1.15, 1.15);
    nod = clamp(-Math.atan2(dy, Math.max(0.25, Math.hypot(dx, dz))), -0.95, 0.6);
  }
  turnEyes(b.look, mix(o.turn, turn, see), mix(o.nod, nod, see), fresh || dt <= 0 ? 1 : dt);
  o.turn = b.look.t;
  o.nod = b.look.n;

  /* the ball in both hands, or whatever they're touching */
  const held = heldBy.get(w);
  const has = !!held && Math.hypot(held.x - w.x, held.z - w.z) < 1.2 * size;
  b.hold = clamp(b.hold + (has ? dt : -dt) / 0.22, 0, 1);
  if (has) holdIn(w, o, size, arms, legs, held, drawAt, b.hold * b.hold * (3 - 2 * b.hold));
  applyTouch(w, o, size, arms, legs, drawAt, false);
  // (up off the grass: the hands put down either side of the shoulders, and pushed on)
  if (dive.push > 0) {
    const on = (WAISTED * Math.sin(o.lean + (o.bend ?? 0)) + 0.06) * size;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const x = w.x + b.lx + sin * on + cos * s * 0.27 * size;
      const z = w.z + b.lz + cos * on - sin * s * 0.27 * size;
      toTorso(o, legs, toBody(w, o, size, x, groundAt(x, z) + 0.035 * size, z, at, drawAt.gx, drawAt.gz));
      reach(i === 0 ? o.armL : o.armR, s as 1 | -1, arms, at[0], at[1], at[2], dive.push);
    }
  }
  let j = 0;
  for (const l of [o.armL, o.armR]) {
    reached[j++] = l.rx;
    reached[j++] = l.rz;
    reached[j++] = l.bend;
    reached[j++] = l.end;
  }
  b.arms.quick = 26;
  // (let go of, or taken hold of, on its own terms: a reach eased in is just followed)
  // (a dive's arms come through in no time: any flick of theirs is carried over sooner)
  // (and with their hands on it, that's where they are: nothing's smoothed off the end of a reach)
  b.arms.step(reached, dt, false, (diving ? 0.1 + 6 * dt : 0.16 + 9 * dt) + 1.5 * whip + (tch ? 0.6 * smooth(0, 0.2, tch.w) : 0));
  j = 0;
  for (const l of [o.armL, o.armR]) {
    l.rx = b.arms.shown[j++];
    l.rz = b.arms.shown[j++];
    l.bend = Math.min(0, b.arms.shown[j++]);
    l.end = b.arms.shown[j++];
  }

  // (and no hand through the grass)
  if (diving) for (let i = 0; i < 2; i++) offGrass(w, o, i, size, arms, legs, drawAt);

  /* the legs, to the feet */
  // (in the air: trailing a little; and in a spike the heels kicked up behind, then snapped through in front)
  const tuck = 0.25;
  const swinging = p.move === 'spike';
  if (swinging) lawnFrame('spike', p.t - SPIKE_HIT, swing);
  for (let i = 0; i < 2; i++) {
    const l = i === 0 ? o.legL : o.legR;
    const s = i === 0 ? 1 : -1;
    // (or out behind them, in a dive)
    const k = dive.flat;
    const j = i * 4;
    l.rx = mix(-0.1 - 0.2 * tuck + s * 0.08 * (0.4 + tuck) - 0.4 * Math.max(0, o.lean), l.rx, k);
    l.rz = mix(s * 0.08, l.rz, k);
    l.bend = Math.max(0, mix(0.22 + 1.05 * tuck + (i === 0 ? 0 : 0.15 * tuck), l.bend, k));
    l.end = mix(0.5, l.end, k);
    if (swinging) {
      const w = swingLeg(swing[Ch.Kick], swing[Ch.Pike], i, leg);
      l.rx = mix(l.rx, leg.rx - o.lean, w);
      l.bend = mix(l.bend, leg.bend, w);
      l.end = mix(l.end, leg.end, w);
    }
    if (f.w > 0) footOn(w, o, l, i, f, size, legs, drawAt);
    stepped[j] = l.rx;
    stepped[j + 1] = l.rz;
    stepped[j + 2] = l.bend;
    stepped[j + 3] = l.end;
  }
  // (and one that has to be somewhere else, all of a sudden, goes there: no knee snaps)
  b.legs.quick = LEGS_QUICK;
  b.legs.step(stepped, dt, false, legFlick(dt));
  const ls = b.legs.shown;
  for (let i = 0; i < 2; i++) {
    const l = i === 0 ? o.legL : o.legR;
    const j = i * 4;
    l.rx = ls[j];
    l.rz = ls[j + 1];
    l.bend = Math.max(0, ls[j + 2]);
    l.end = ls[j + 3];
  }
  notePalms(w, o, size, arms, drawAt.gx, drawAt.gz, legs);
}

/** Their leg `i`, `l`, bent to put its foot where it is, as far as they're stood on it */
function footOn(w: Person, o: Pose, l: Limb, i: number, f: Feet, size: number, legs: Legs, drawAt: { gx: number; gz: number }) {
  const s = i === 0 ? 1 : -1;
  const ax = f.ankle[i * 3];
  const az = f.ankle[i * 3 + 2];
  toBody(w, o, size, ax, groundAt(ax, az) + f.ankle[i * 3 + 1], az, at, drawAt.gx, drawAt.gz);
  goal.x = at[0];
  goal.y = at[1];
  goal.z = at[2];
  within(goal, s, legs);
  const end = l.end;
  footTo(l, s as 1 | -1, legs, goal.x, goal.y, goal.z, f.w, o.lean);
  // (the sole as the step has it: flat on the ground, or tipped about the toe)
  l.end = mix(end, f.tip[i] - (l.rx + l.bend + o.lean), f.w);
}

export { SPIKE_HIT };

/* --- You ------------------------------------------------------------------------------------------- */

/** The joints of the scene's figure this needs (runner.ts Rig) */
type RigLegs = {
  root: THREE.Object3D;
  body: THREE.Object3D;
  /** (the legs hang from it: turned, they turn with it, under a trunk that doesn't) */
  pelvis: THREE.Object3D;
  spine: THREE.Object3D;
  neck: THREE.Object3D;
  hip: THREE.Object3D[];
  knee: THREE.Object3D[];
  ankle: THREE.Object3D[];
  shoulder: THREE.Object3D[];
  elbow: THREE.Object3D[];
  hands: THREE.Object3D[];
};

export type YourBody = { /** how far round your hips are from your chest (rad, + to the left), how fast that's changing, and whether they're turned to where you're going (or, back-pedalling, away from it) */ open: number; openV: number; fore: boolean; /** how far your hips are behind your feet's middle (m), last frame; how high you were, how fast that's changing, and whether you were off the ground */ back: number; high: number; rise: number; up: boolean; feet: Feet; legs: Carry; look: Look; low: number; lowV: number; /** how high the pose has your hips, eased (m over your feet), and how fast that's changing */ hips: number; hipsV: number; turned: number; turnedV: number; lean: number; roll: number; on: boolean; /** how much of a dive you're in (0 … 1), and where it had got to; and whether it's onto your back */ down: number; downT: number; onBack: boolean };
export const makeYourBody = (): YourBody => ({ open: 0, openV: 0, fore: true, back: 0, high: 0, rise: 0, up: false, feet: makeFeet(), legs: new Carry(8), look: { t: 0, tv: 0, n: 0, nv: 0 }, low: 0, lowV: 0, hips: 0, hipsV: 0, turned: 0, turnedV: 0, lean: 0, roll: 0, on: false, down: 0, downT: 0, onBack: false });

/** Off the court: your legs are the scene's again */
export function offSteps(rig: RigLegs, y: YourBody) {
  y.on = false;
  y.down = 0;
  rig.body.rotation.x = 0;
  rig.neck.rotation.order = 'XYZ';
}

/** how quickly your hips go where the pose has them (per second) */
const HIPS = 16;

/** The most your hips turn from under your chest (rad), going forwards and going back, and how quickly they do (per second) */
const OPENS = 1.3;
const OPENS_BACK = 0.9;
const OPENING = 21;

/** Your hips opened up to the way you're going, under a chest that's still on
    the ball: so the legs run there from the first step, one past the other,
    where square to the net they'd be crossed over, thrown wide and brought
    together again, step after step. (Straight back they're square, and it's a
    back-pedal, till you've turned to run.) */
function openHips(y: YourBody, f: Feet, sin: number, cos: number, off: boolean, dt: number) {
  if (dt <= 0) return;
  const v = Math.hypot(f.vx, f.vz);
  let to = 0;
  if (!off && v > 0.05) {
    const way = Math.atan2(f.vx * cos - f.vz * sin, f.vx * sin + f.vz * cos);
    // (which it is only changes well past the side, or going straight across it'd be one and then the other)
    if (Math.abs(way) < 2) y.fore = true;
    else if (Math.abs(way) > 2.45) y.fore = false;
    to = (y.fore ? clamp(way, -OPENS, OPENS) : clamp(wrap(way + Math.PI), -OPENS_BACK, OPENS_BACK)) * smooth(0.7, 1.9, v);
  }
  const e = Math.exp(-OPENING * dt);
  const d = y.open - to;
  const j = y.openV + OPENING * d;
  y.open = to + (d + j * dt) * e;
  y.openV = (y.openV - j * OPENING * dt) * e;
}

const v = new THREE.Vector3();
const yourLegs: Legs = { hx: 0, hy: 0, hz: 0, thigh: 0, shin: 0 };
const leg = { rx: 0, rz: 0, bend: 0, end: 0 };

/**
 * Your legs (after the scene has posed you for the game, runner.ts and
 * poseFlow.ts): your feet put down and left there, whichever way you're
 * going and whatever way you face; the weight into it; your eyes on
 * `eyes`. `facing` is the scene's; `crouch` how low the pose has you (0 … 1);
 * `diving` how far into a dive you are (s from its touch), or null; and
 * `hitting` the same of a spike; `stoop` how much further down for a low
 * ball, or (less than 0) up for a high one (m); `square` how much of the way
 * round to the ball your shoulders are, to pass it (0 … 1); `back`: not a
 * dive but over the other way, onto your back.
 */
export function yourLegsTo(rig: RigLegs, y: YourBody, x: number, z: number, facing: number, airborne: boolean, crouch: number, eyes: readonly number[] | null, diving: number | null, hitting: number | null, dt: number, floor: (x: number, z: number) => number, stoop = 0, square = 0, back = false) {
  const f = y.feet;
  const fresh = !y.on;
  if (fresh) {
    f.live = false;
    y.low = y.lowV = y.lean = y.roll = y.down = y.turned = y.turnedV = y.back = y.rise = y.open = y.openV = 0;
    y.fore = true;
    y.high = rig.root.position.y;
    y.up = airborne;
    y.legs.reset();
    y.hips = rig.body.position.y;
    y.hipsV = 0;
    y.look.t = rig.neck.rotation.y;
    y.look.n = rig.neck.rotation.x;
    y.look.tv = y.look.nv = 0;
    y.on = true;
  }
  const yaw = facing + Math.PI;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  openHips(y, f, sin, cos, airborne || diving !== null, dt);
  stand.x = x;
  stand.z = z;
  stand.yaw = yaw + y.open;
  stand.size = 1;
  stand.half = HALF + 0.085 * crouch;
  stand.air = airborne || (diving !== null && (back ? floorless(diving) : offFeet(diving)));
  yourLegs.thigh = -rig.knee[0].position.y;
  yourLegs.shin = -rig.ankle[0].position.y;
  stand.hipX = x - sin * y.back;
  stand.hipZ = z - cos * y.back;
  stand.thigh = yourLegs.thigh;
  stand.shin = yourLegs.shin;
  stepFeet(f, stand, dt);
  yourLegs.hx = Math.abs(rig.hip[0].position.x);
  yourLegs.hy = rig.hip[0].position.y;
  yourLegs.hz = rig.hip[0].position.z;

  // (down off a jump: the feet stop, and the rest of you goes on down into the knees)
  if (y.up && !airborne && diving === null) y.hipsV += clamp(y.rise, -9, 0) * 0.7;

  /* the hips: as high as the pose has them (told by legs that aren't these,
     on another clock: only as it changes, not as it bounces), or running,
     as the stride does */
  if (dt > 0) {
    const e = Math.exp(-HIPS * dt);
    const d = y.hips - rig.body.position.y;
    const j = y.hipsV + HIPS * d;
    y.hips = rig.body.position.y + (d + j * dt) * e;
    y.hipsV = (y.hipsV - j * HIPS * dt) * e;
  }
  rig.body.position.y = mix(y.hips + bob(f, 1) * f.w, f.hips - yourLegs.hy, f.run * f.w);

  // a dive: the whole body over about the hips, out flat, and up again
  if (diving !== null) {
    y.downT = diving;
    y.onBack = back;
  }
  y.down = clamp(y.down + (diving !== null ? dt / 0.13 : -dt / 0.22), 0, 1);
  const over = smooth(0, 1, y.down);
  const hipAt = rig.hip[0].position.y;
  dive.flat = dive.push = 0;
  if (over > 0) {
    (y.onBack ? floored : sprawl)(y.downT, dive);
    const tip = dive.tip * over;
    rig.body.rotation.x = tip;
    rig.body.position.y = mix(rig.body.position.y, dive.hips - hipAt * Math.cos(tip), over);
    rig.body.position.z = mix(rig.body.position.z, -hipAt * Math.sin(tip), over);
    rig.spine.rotation.x = mix(rig.spine.rotation.x, dive.bend, over);
    rig.spine.rotation.y *= 1 - over;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const arm = rig.shoulder[i].rotation;
      arm.x += wrap(dive.armX - arm.x) * over;
      arm.z = mix(arm.z, s * dive.armZ, over);
      rig.elbow[i].rotation.x = mix(rig.elbow[i].rotation.x, dive.elbow, over);
      const k = over * dive.flat;
      rig.hip[i].rotation.x = mix(rig.hip[i].rotation.x, dive.leg - 0.04 * s, k);
      rig.hip[i].rotation.z = mix(rig.hip[i].rotation.z, s * 0.07, k);
      rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, i === 0 ? dive.kneeL : dive.kneeR, k);
      rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, dive.toe, k);
    }
  } else rig.body.rotation.x = 0;
  rig.pelvis.rotation.y = y.open * (1 - over);

  // the weight into it (the trunk, over hips that stay where they are)
  const fwd = f.ax * sin + f.az * cos;
  const left = f.ax * cos - f.az * sin;
  const on = mix(0.3, 1, f.w);
  y.lean = tilt(fwd) * on * (1 - over);
  y.roll = -tilt(left) * on * (1 - over);
  rig.spine.rotation.x += y.lean;
  rig.spine.rotation.z += y.roll;
  // bent over, the hips go back (and a little against the lean)
  rig.body.position.z -= 0.17 * Math.sin(clamp(rig.spine.rotation.x, 0, 1.1)) * mix(0.4, 1, f.w) * (1 - over);
  // (into the knees, and over it a little: not just the arms. Or up, for a high one)
  rig.body.position.y -= stoop * (1 - over);
  if (stoop > 0) rig.spine.rotation.x += 0.6 * stoop * (1 - over);
  // (and on the run, the shoulders some of the way round to the ball)
  turnTo(y, eyes && (f.run > 0 || square > 0) && over <= 0 ? wrap(Math.atan2(eyes[0] - x, eyes[2] - z) - yaw) : 0, f.run, dt, square);
  rig.spine.rotation.y += y.turned;

  // the eyes
  if (eyes) {
    rig.root.updateMatrixWorld(true);
    rig.spine.worldToLocal(v.set(eyes[0], eyes[1], eyes[2])).sub(rig.neck.position);
    const way = Math.atan2(v.x, v.z);
    const see = 0.85 * (1 - smooth(1.5, 2.3, Math.abs(way)));
    const nod = clamp(-Math.atan2(v.y - 0.1, Math.max(0.25, Math.hypot(v.x, v.z))), -0.95, 0.6);
    turnEyes(y.look, mix(rig.neck.rotation.y, clamp(way, -1.15, 1.15), see), mix(rig.neck.rotation.x, nod, see), dt);
  } else turnEyes(y.look, rig.neck.rotation.y, rig.neck.rotation.x, dt);
  rig.neck.rotation.order = 'YXZ';
  rig.neck.rotation.y = y.look.t;
  rig.neck.rotation.x = y.look.n;

  // (pushing up off the grass, the hands on it)
  if (dive.push * over > 0) {
    const ahead = WAISTED * Math.sin(rig.body.rotation.x + rig.spine.rotation.x) + 0.06;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      rig.root.updateMatrixWorld(true);
      const hx = x + sin * ahead + cos * s * 0.27;
      const hz = z + cos * ahead - sin * s * 0.27;
      reachRig(rig.shoulder[i], rig.elbow[i], s as 1 | -1, -rig.hands[i].position.y, v.set(hx, floor(hx, hz) + 0.04, hz), dive.push * over);
    }
  }

  y.back = -rig.body.position.z;
  // off the ground, the legs are a jump's (not a dive's)
  const high = rig.root.position.y;
  if (!fresh && dt > 0) y.rise += ((airborne ? clamp((high - y.high) / dt, -9, 9) : 0) - y.rise) * (1 - Math.exp(-dt * 20));
  y.high = high;
  if (airborne && !y.up) y.rise = 7;
  y.up = airborne;
  const free = (1 - f.w) * (1 - over);
  if (free > 0) {
    if (hitting !== null) lawnFrame('spike', hitting, swing);
    for (let i = 0; i < 2; i++) {
      inTheAir(y.rise, i, leg);
      if (hitting !== null) {
        const { rx, bend, end } = leg;
        const w = swingLeg(swing[Ch.Kick], swing[Ch.Pike], i, leg);
        leg.rx = mix(rx, leg.rx, w);
        leg.bend = mix(bend, leg.bend, w);
        leg.end = mix(end, leg.end, w);
      }
      const hip = rig.hip[i].rotation;
      hip.x = mix(hip.x, leg.rx, free);
      hip.z = mix(hip.z, leg.rz, free);
      rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, leg.bend, free);
      rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, leg.end, free);
    }
  }
  if (f.w > 0) standOn(rig, y, fresh, dt, floor);
  // (and one that has to be somewhere else, all of a sudden, goes there: no knee snaps)
  for (let i = 0; i < 2; i++) {
    const j = i * 4;
    stepped[j] = rig.hip[i].rotation.x;
    stepped[j + 1] = rig.hip[i].rotation.z;
    stepped[j + 2] = rig.knee[i].rotation.x;
    stepped[j + 3] = rig.ankle[i].rotation.x;
  }
  y.legs.quick = LEGS_QUICK;
  y.legs.step(stepped, dt, false, legFlick(dt));
  const ls = y.legs.shown;
  for (let i = 0; i < 2; i++) {
    const j = i * 4;
    rig.hip[i].rotation.set(ls[j], rig.hip[i].rotation.y, ls[j + 1]);
    rig.knee[i].rotation.x = Math.max(0, ls[j + 2]);
    rig.ankle[i].rotation.x = ls[j + 3];
  }
}

/** Off the ground: pushed off straight, the heels up behind at the top of it,
    and the legs down in front to land on. `rise`: how fast up you're going (m/s, − down) */
function inTheAir(rise: number, i: number, out: { rx: number; rz: number; bend: number; end: number }) {
  const a = clamp(rise / 7, -1, 1);
  const top = Math.exp(-(a - 0.05) * (a - 0.05) * 5);
  const down = smooth(0.05, 0.85, -a);
  const s = i === 0 ? 1 : -1;
  out.rx = 0.1 - 0.02 * s - (0.18 + 0.1 * s) * top - 0.3 * down;
  out.rz = s * (0.06 + 0.03 * top);
  out.bend = 0.3 + (0.85 - 0.12 * s) * top;
  out.end = 0.45 - 0.35 * down;
}

/** Your hips let down as far as your legs need, and your legs bent to put your feet where they are */
function standOn(rig: RigLegs, y: YourBody, fresh: boolean, dt: number, floor: (x: number, z: number) => number) {
  const f = y.feet;
  // the hips low enough for both to get there
  rig.root.updateMatrixWorld(true);
  let need = 0;
  for (let i = 0; i < 2; i++) {
    if (!f.down[i]) continue;
    rig.hip[i].getWorldPosition(v);
    const ax = f.ankle[i * 3];
    const az = f.ankle[i * 3 + 2];
    need = Math.max(need, reachDown(v.y - floor(ax, az), yourLegs.thigh + yourLegs.shin, ax - v.x, az - v.z, f.ankle[i * 3 + 1]));
  }
  need = Math.min(need, LOWEST) * (1 - f.run);
  if (fresh || dt <= 0) y.low = need;
  else {
    const e = Math.exp(-LOWER * dt);
    const d = y.low - need;
    const j = y.lowV + LOWER * d;
    y.low = need + (d + j * dt) * e;
    y.lowV = (y.lowV - j * LOWER * dt) * e;
  }
  rig.body.position.y -= y.low * f.w;
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < 2; i++) {
    const hip = rig.hip[i];
    const ax = f.ankle[i * 3];
    const az = f.ankle[i * 3 + 2];
    hip.parent!.worldToLocal(v.set(ax, floor(ax, az) + f.ankle[i * 3 + 1], az));
    within(v, i === 0 ? 1 : -1, yourLegs);
    leg.rx = hip.rotation.x;
    leg.rz = hip.rotation.z;
    leg.bend = rig.knee[i].rotation.x;
    leg.end = rig.ankle[i].rotation.x;
    const end = leg.end;
    const lean = rig.body.rotation.x;
    footTo(leg, i === 0 ? 1 : -1, yourLegs, v.x, v.y, v.z, f.w, lean);
    hip.rotation.set(leg.rx, hip.rotation.y, leg.rz);
    rig.knee[i].rotation.x = leg.bend;
    rig.ankle[i].rotation.x = mix(end, f.tip[i] - (leg.rx + leg.bend + lean), f.w);
  }
}
