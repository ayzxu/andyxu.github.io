/* lawnBody — the bodies on the volleyball court, everyone's and yours, from
   the pose they're meant to be in to the one that's drawn.

   crowdPose.ts and fieldPlay.ts (runner.ts for you) say what the arms and
   the trunk are doing this frame. Here that becomes someone doing it:

   - one move runs into the next still going the way it was (footwork.ts
     Carry), so nothing stops dead and starts again;
   - the feet are in the world (footwork.ts): put down and left there, the
     legs bent to reach them, the hips as low as that and the pose ask, sunk
     into a landing and up out of it;
   - the weight goes with it: tipped into a start, back against a stop, over
     into a cut to one side;
   - the eyes are on the ball;
   - and the hands (or the forearms) are on it as it's played (contact.ts).

   Nothing here is allocated a frame. */

import * as THREE from 'three';
import { Act, type Person } from './crowdSim';
import { ROOM, applyTouch, footTo, holdIn, notePalms, fromBody, reachRig, toBody, toTorso, touchOf, type Legs } from './contact';
import type { Pose } from './crowdPose';
import { SPIKE_HIT } from './lawnMoves';
import { heldBy, motionClock, palmOf, reach, type Arms } from './npcMotion';
import { SPRAWL_REACH, makeSprawl, offFeet, sprawl } from './sprawl';
import { ANKLE, CROUCH, Carry, bob, makeFeet, stepFeet, type Feet, type Stand } from './footwork';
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

/** Limbs (16), then nod, turn, lean, lift, bend, twist, side, roll */
const N = 24;

/** From the hips to the shoulders (m) */
const WAISTED = 0.46;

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
  /** how far the hips are held down for the legs to reach */
  low: number;
  /** how much of a run it is (0 … 1), and how fast that's changing */
  run: number;
  runV: number;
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
const at = [0, 0, 0];
/** a dive, this frame's */
const dive = makeSprawl();
const stand: Stand = { x: 0, z: 0, yaw: 0, size: 1, half: HALF, air: false };

function bodyOf(w: Person): Body {
  let b = bodies.get(w);
  if (!b) bodies.set(w, (b = { frame: -10, feet: makeFeet(), carry: new Carry(N), arms: new Carry(8), move: '', react: Act.None, fly: 9, t: 0, look: { t: 0, tv: 0, n: 0, nv: 0 }, dip: 0, dipV: 0, fall: 0, was: 0, air: false, low: 0, run: 0, runV: 0, stoop: 0, stoopV: 0, rise: 0, riseV: 0, lx: 0, lz: 0, lvx: 0, lvz: 0, hold: 0 }));
  return b;
}

/** Where someone's feet are (for the tests, and the grass they kick up) */
export const feetOf = (w: Person): Feet | undefined => bodies.get(w)?.feet;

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
    b.look.t = b.look.n = b.look.tv = b.look.nv = 0;
    b.dip = b.dipV = b.low = b.runV = b.stoop = b.stoopV = b.rise = b.riseV = b.lx = b.lz = b.lvx = b.lvz = 0;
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
  b.carry.step(told, dt, began, 0.05 + 6 * dt, 16, 0.015 + 1.5 * dt);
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
    b.dip = b.dipV = b.low = 0;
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
      const go = (clamp(d - mix(ROOM[tch.kind], SPRAWL_REACH, dive.flat) * size, 0, 0.55 * size) * clamp(tch.w, 0, 1)) / (d || 1);
      wx = dx * go;
      wz = dz * go;
      if (tch.kind === 'wall') {
        // (along the net, not into it)
        const along = clamp(dx * cos - dz * sin, -0.5, 0.5) * clamp(tch.w, 0, 1);
        wx = cos * along;
        wz = -sin * along;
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
  stepFeet(f, stand, dt);
  // (the arms swing with them: crowdPose's, by this)
  w.phase = Math.PI * 2 * (f.phase + 0.25);
  const pace = Math.hypot(f.vx, f.vz);
  // (out of the stance and into a run over a few steps' worth, not at once)
  const go = smooth(2.1, 3.8, f.vx * sin + f.vz * cos) * (pace > 0.1 ? 1 : 0);
  if (fresh || dt <= 0) b.run = go;
  else {
    const e = Math.exp(-11 * dt);
    const d = b.run - go;
    const j = b.runV + 11 * d;
    b.run = go + (d + j * dt) * e;
    b.runV = (b.runV - j * 11 * dt) * e;
  }
  p.run = clamp(b.run, 0, 1);

  /* the hips: as low as they're asked, sunk into a landing, and low enough
     for the legs to get to where the feet are */
  o.lift += jump + b.dip * stood + bob(f, size) * f.w;
  const len = legs.thigh + legs.shin;
  const g0 = w.y + w.hop;
  const hipsUp = (legs.hy * Math.cos(o.lean) + o.lift) * size + g0;
  let need = 0;
  if (f.w > 0) {
    for (let i = 0; i < 2; i++) {
      const s = (i === 0 ? legs.hx : -legs.hx) * size;
      const hx = w.x + drawAt.gx + cos * s + sin * Math.sin(o.lean) * legs.hy * size;
      const hz = w.z + drawAt.gz - sin * s + cos * Math.sin(o.lean) * legs.hy * size;
      const gy = groundAt(f.ankle[i * 3], f.ankle[i * 3 + 2]);
      need = Math.max(need, reachDown(hipsUp - gy, len * size, f.ankle[i * 3] - hx, f.ankle[i * 3 + 2] - hz, f.ankle[i * 3 + 1]));
    }
  }
  need = Math.min(need, 0.3 * size);
  if (fresh || dt <= 0) b.low = need;
  else b.low += (need - b.low) * (1 - Math.exp(-dt * (need > b.low ? 38 : 9)));
  o.lift -= (b.low / size) * f.w;

  /* down for a low one: the knees, not just the arms */
  let more = 0;
  let over = 0;
  if (tch && tch.kind !== 'foot' && !diving) {
    toBody(w, o, size, tch.x, tch.y, tch.z, at, drawAt.gx, drawAt.gz);
    if (!air) more = clamp(0.78 - at[1], 0, 0.36) * clamp(tch.w, 0, 1);
    else if (tch.kind === 'palm' || tch.kind === 'wall') {
      // (to where the palm goes, up behind the ball: the further out in front
      // that is, the less of the arm's length is left to go up with)
      toTorso(o, legs, at);
      const r = tch.kind === 'palm' ? tch.r / size : 0;
      const out = tch.kind === 'palm' ? Math.hypot(at[0] + arms.sx, at[2] - 0.6 * r - arms.sz) : 0;
      const arm = (arms.upper + arms.fore + 0.07) * 0.97 + 0.5 * r;
      // (asked for a little ahead of the arm, for the body to be there as it is)
      over = clamp(at[1] + 0.4 * r - arms.sy - Math.sqrt(Math.max(0.09, arm * arm - out * out)), 0, 0.3) * clamp(tch.w * 1.5, 0, 1);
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

  /* the eyes on the ball */
  const eyes = p.eyes;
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
  b.arms.step(reached, dt, false, diving ? 0.1 + 6 * dt : 0.16 + 9 * dt);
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
  // (in the air: gathered under them for a spike, trailing a little otherwise)
  const tuck = p.move === 'spike' ? smooth(0, 0.2, p.t) * (1 - smooth(0.42, SPIKE_AIR, p.t)) : 0.25;
  for (let i = 0; i < 2; i++) {
    const l = i === 0 ? o.legL : o.legR;
    const s = i === 0 ? 1 : -1;
    // (or out behind them, in a dive)
    const k = dive.flat;
    l.rx = mix(-0.1 - 0.2 * tuck + s * 0.08 * (0.4 + tuck) - 0.4 * Math.max(0, o.lean), l.rx, k);
    l.rz = mix(s * 0.08, l.rz, k);
    l.bend = Math.max(0, mix(0.22 + 1.05 * tuck + (i === 0 ? 0 : 0.15 * tuck), l.bend, k));
    l.end = mix(0.5, l.end, k);
    if (f.w <= 0) continue;
    const x = f.ankle[i * 3];
    const z = f.ankle[i * 3 + 2];
    toBody(w, o, size, x, groundAt(x, z) + f.ankle[i * 3 + 1], z, at, drawAt.gx, drawAt.gz);
    const end = l.end;
    footTo(l, s as 1 | -1, legs, at[0], at[1], at[2], f.w, o.lean);
    // (the sole as the step has it: flat on the ground, or tipped about the toe)
    l.end = mix(end, f.tip[i] - (l.rx + l.bend + o.lean), f.w);
  }
  notePalms(w, o, size, arms, drawAt.gx, drawAt.gz, legs);
}

/** Whether a spike's swing has them off the ground, `t` into the move */
export const inSpike = (t: number) => t > 0 && t < SPIKE_AIR;
export { SPIKE_HIT, ANKLE };

/* --- You ------------------------------------------------------------------------------------------- */

/** The joints of the scene's figure this needs (runner.ts Rig) */
type RigLegs = {
  root: THREE.Object3D;
  body: THREE.Object3D;
  spine: THREE.Object3D;
  neck: THREE.Object3D;
  hip: THREE.Object3D[];
  knee: THREE.Object3D[];
  ankle: THREE.Object3D[];
  shoulder: THREE.Object3D[];
  elbow: THREE.Object3D[];
  hands: THREE.Object3D[];
};

export type YourBody = { feet: Feet; look: Look; low: number; lean: number; roll: number; on: boolean; /** how much of a dive you're in (0 … 1), and where it had got to */ down: number; downT: number };
export const makeYourBody = (): YourBody => ({ feet: makeFeet(), look: { t: 0, tv: 0, n: 0, nv: 0 }, low: 0, lean: 0, roll: 0, on: false, down: 0, downT: 0 });

/** Off the court: your legs are the scene's again */
export function offSteps(rig: RigLegs, y: YourBody) {
  y.on = false;
  y.down = 0;
  rig.body.rotation.x = 0;
  rig.neck.rotation.order = 'XYZ';
}

const v = new THREE.Vector3();
const yourLegs: Legs = { hx: 0, hy: 0, hz: 0, thigh: 0, shin: 0 };
const leg = { rx: 0, rz: 0, bend: 0, end: 0 };

/**
 * Your legs (after the scene has posed you for the game, runner.ts and
 * poseFlow.ts): your feet put down and left there, whichever way you're
 * going and whatever way you face; the weight into it; your eyes on
 * `eyes`. `facing` is the scene's; `crouch` how low the pose has you (0 … 1);
 * `diving` how far into a dive you are (s from its touch), or null.
 */
export function yourLegsTo(rig: RigLegs, y: YourBody, x: number, z: number, facing: number, airborne: boolean, crouch: number, eyes: readonly number[] | null, diving: number | null, dt: number, floor: (x: number, z: number) => number) {
  const f = y.feet;
  const fresh = !y.on;
  if (fresh) {
    f.live = false;
    y.low = y.lean = y.roll = y.down = 0;
    y.look.t = rig.neck.rotation.y;
    y.look.n = rig.neck.rotation.x;
    y.look.tv = y.look.nv = 0;
    y.on = true;
  }
  const yaw = facing + Math.PI;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  stand.x = x;
  stand.z = z;
  stand.yaw = yaw;
  stand.size = 1;
  stand.half = HALF + 0.085 * crouch;
  stand.air = airborne || (diving !== null && offFeet(diving));
  stepFeet(f, stand, dt);

  // a dive: the whole body over about the hips, out flat, and up again
  if (diving !== null) y.downT = diving;
  y.down = clamp(y.down + (diving !== null ? dt / 0.13 : -dt / 0.22), 0, 1);
  const over = smooth(0, 1, y.down);
  const hipAt = rig.hip[0].position.y;
  dive.flat = dive.push = 0;
  if (over > 0) {
    sprawl(y.downT, dive);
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
  rig.body.position.y += bob(f, 1) * f.w * 0.5;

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

  if (f.w <= 0) return;
  yourLegs.thigh = -rig.knee[0].position.y;
  yourLegs.shin = -rig.ankle[0].position.y;
  yourLegs.hx = Math.abs(rig.hip[0].position.x);
  yourLegs.hy = rig.hip[0].position.y;
  yourLegs.hz = rig.hip[0].position.z;
  // the hips low enough for both to get there
  rig.root.updateMatrixWorld(true);
  let need = 0;
  for (let i = 0; i < 2; i++) {
    rig.hip[i].getWorldPosition(v);
    const ax = f.ankle[i * 3];
    const az = f.ankle[i * 3 + 2];
    need = Math.max(need, reachDown(v.y - floor(ax, az), yourLegs.thigh + yourLegs.shin, ax - v.x, az - v.z, f.ankle[i * 3 + 1]));
  }
  need = Math.min(need, 0.3);
  y.low = fresh || dt <= 0 ? need : y.low + (need - y.low) * (1 - Math.exp(-dt * (need > y.low ? 38 : 9)));
  rig.body.position.y -= y.low * f.w;
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < 2; i++) {
    const hip = rig.hip[i];
    const ax = f.ankle[i * 3];
    const az = f.ankle[i * 3 + 2];
    hip.parent!.worldToLocal(v.set(ax, floor(ax, az) + f.ankle[i * 3 + 1], az));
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
