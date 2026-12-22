/* skateEyes — riding a skateboard in first person: the view from the
   skater's own head, wherever a trick takes it. The head's where they've
   been posed with it (skatePose.ts), so it goes down with a crouch, forward
   flat out for a superman, in with a tuck; and it's turned with the whole
   of them: leaning back up a ramp, round with a spin, right over with a
   flip. Which way you look (the mouse, or a thumb) is on top of all that,
   from the way you're going.

   A spin that lands facing the way you came leaves the view facing it too:
   it goes on round, the way it was turning, till you're looking where
   you're going again. */

import * as THREE from 'three';
import type { RideState } from './drive';
import type { Rig } from './runner';
import { BIGS, curled, offIt } from './skateAir';
import { bodyTurn, spunBy, travelTurn } from './skatePose';
import { TRICKS } from './skate';

/** How much of the board's tilt the view takes (all of it, and a ramp's a wall of sky) */
const TILT = 0.82;
/** …and of the lean into a turn */
const LEAN = 0.4;
/** From the bottom of the neck to between the eyes: up the neck, and ahead
    the way they look, metres; and how much further ahead bent over their own
    shoulder, for it not to be all there is to see */
const EYES_UP = 0.17;
const EYES_ON = 0.12;
const EYES_OUT = 0.16;
/** How quickly the view follows the head about, 1/s; and how quickly it comes round after a spin */
const FOLLOW = 22;
const ROUND = 8.5;
/** …and with a flip or a spin, which start and stop dead, for it not to, 1/s */
const EASE = 30;
/** Further than this in a frame, and they've been put there, metres */
const PUT = 3;
/** Looking down for these, radians: at a hand on the board, at it turning over under you, at the ground from flat out */
const AT_GRAB = -0.95;
const AT_BOARD = -0.34;
const AT_GROUND = -0.3;
/** …at your own feet, with nothing under them */
const AT_FEET = -0.8;
/** …and the head going first into a flip */
const FIRST = 0.3;

const TAU = Math.PI * 2;
const wrap = (a: number) => a - TAU * Math.round(a / TAU);

export type SkateEyes = {
  /** seeing with them, this frame and the last */
  on: boolean;
  /** the way you're going, over whatever tilt there is, last frame */
  way: number;
  /** the spin there was last frame, and how fast; and what's left to come
      round of ones that have landed, and how fast that is */
  spun: number;
  rate: number;
  rest: number;
  v: number;
  /** how far down (or up) it's looking for a trick */
  glance: number;
  /** where the head is, in the space of the skater as they're turned:
      where it was posed, and that followed */
  posed: THREE.Vector3;
  head: THREE.Vector3;
  known: boolean;
  /** how the whole of them's turned, eased; and where they were */
  body: THREE.Quaternion;
  x: number;
  z: number;
};
export const newEyes = (): SkateEyes => ({ on: false, way: 0, spun: 0, rate: 0, rest: 0, v: 0, glance: 0, posed: new THREE.Vector3(0, 1.5, 0), head: new THREE.Vector3(0, 1.5, 0), known: false, body: new THREE.Quaternion(), x: 0, z: 0 });
/** The player's own */
export const skateEyes = newEyes();

const q = new THREE.Quaternion();
const turnQ = new THREE.Quaternion();
const look = new THREE.Quaternion();
const tilt = new THREE.Quaternion();
const over = new THREE.Quaternion();
const undo = new THREE.Quaternion();
const none = new THREE.Quaternion();
const shift = new THREE.Vector3();
const up = new THREE.Vector3();
const at = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const euler = new THREE.Euler();

/** Once they're posed: where that's put their head */
export function noteHead(e: SkateEyes, rig: Rig, r: RideState) {
  bodyTurn(r, q, shift);
  rig.root.updateMatrixWorld(true);
  rig.neck.localToWorld(at.set(0, EYES_UP, 0));
  e.posed.set(at.x - r.x - shift.x, at.y - r.y - shift.y, at.z - r.z - shift.z).applyQuaternion(q.invert());
  if (!e.known) e.head.copy(e.posed);
  e.known = true;
}

/** The way they're going, from over the top of whatever tilt the board's at
    (going up a wall it's still the way they came at it); the tilt's left in `tilt` */
function wayOf(r: RideState): number {
  travelTurn(r, q);
  const a = r.skate.air;
  const upright = offIt(a) * BIGS[a.big].upright;
  up.set(0, 1, 0).applyQuaternion(q);
  tilt.setFromUnitVectors(UP, up);
  // (which way it'd face, stood up straight)
  at.set(0, 0, 1).applyQuaternion(q).applyQuaternion(over.copy(tilt).invert());
  tilt.slerp(none, upright);
  return Math.atan2(-at.x, -at.z);
}

/** A way on round that's the same as `a`, but for whole turns: on the way
    `on` was going, unless it's as good as there */
const onRound = (a: number, on: number) => {
  const left = wrap(a);
  return Math.abs(left) > 0.6 && Math.sign(left) === Math.sign(on) ? left - Math.sign(on) * TAU : left;
};

/** The board's called something else round (its front's its back): their
    head's where it was, by a turn of `by` from there in what it's called now */
function recall(e: SkateEyes, by: number) {
  e.head.applyAxisAngle(UP, by);
  e.posed.applyAxisAngle(UP, by);
}

/** How far round the view is for a spin: with it in the air, and home again after */
export function stepTurn(e: SkateEyes, r: RideState, dt: number) {
  const spun = r.airborne ? spunBy(r) : 0;
  if (!r.airborne && e.spun) {
    recall(e, e.spun);
    // down: whole turns are no turn, and the rest it goes on round for, as fast as it was
    e.rest = onRound(e.spun + e.rest, e.spun);
    e.v = e.rate;
  }
  // (a spring that doesn't go past)
  const f = Math.exp(-ROUND * dt);
  const c = e.v + ROUND * e.rest;
  e.rest = (e.rest + c * dt) * f;
  e.v = (e.v - ROUND * c * dt) * f;
  if (Math.abs(e.rest) < 1e-3 && Math.abs(e.v) < 1e-2) e.rest = e.v = 0;
  e.rate = r.airborne && dt > 0 ? (spun - e.spun) / dt : 0;
  e.spun = spun;
}

/** How near to their eyes there's anything to see, metres: an arm, when
    there's one across the view (always, and the far off would shimmer) */
export function nearArm(r: RideState): number {
  return r.airborne || r.skate.grab > 0 || r.skate.air.bigK > 0 ? 0.16 : 0.25;
}

/** What there is to see just now, up or down from the way ahead */
function glanceFor(r: RideState): number {
  const sk = r.skate;
  const a = sk.air;
  const off = offIt(a);
  const curl = curled(a);
  const tr = sk.trick;
  const turning = tr ? Math.sin(Math.PI * Math.min(1, tr.t / TRICKS[tr.kind].T)) : 0;
  return AT_GRAB * sk.grab + AT_BOARD * turning * (1 - sk.grab) + (a.big === 'superman' ? AT_GROUND : a.big === 'rocket' ? AT_GRAB * 0.8 : AT_FEET) * off + (a.goal > 0 ? FIRST : -FIRST) * curl;
}

/** The camera, at their eyes. `s.yaw` goes round with the board, so what you
    were looking at off to one side stays off to that side; `home` is how
    much of the way back to straight ahead it comes this frame. */
export function throughEyes(e: SkateEyes, cam: THREE.Object3D, s: { yaw: number }, pitch: number, r: RideState, home: number, dt: number) {
  const way = wayOf(r);
  // (only now looking through them, or put down somewhere else: from how things are)
  const fresh = !e.on || Math.hypot(r.x - e.x, r.z - e.z) > PUT;
  if (fresh) {
    Object.assign(e, { on: true, spun: r.airborne ? spunBy(r) : 0, rate: 0, rest: 0, v: 0, glance: 0 });
    if (!e.known) e.head.copy(e.posed);
    s.yaw += wrap(way - s.yaw);
  } else {
    const by = wrap(way - e.way);
    s.yaw += by;
    // (come down backwards, it's the other end that's its front now: they
    // haven't turned, the board's only called the other way round)
    if (Math.abs(by) > 1) {
      e.rest = onRound(e.rest - by, e.v || -by);
      recall(e, -by);
    }
  }
  e.way = way;
  e.x = r.x;
  e.z = r.z;
  s.yaw += wrap(way + r.slide * 0.3 - s.yaw) * home;
  stepTurn(e, r, dt);
  e.glance += (glanceFor(r) - e.glance) * Math.min(1, dt * 11);
  e.head.lerp(e.posed, Math.min(1, dt * FOLLOW));

  // how the whole of them's turned: tilted, spun, and over, about the way
  // they're facing across the board
  const a = r.skate.air;
  turnQ.copy(tilt).slerp(none, 1 - TILT).multiply(look.setFromAxisAngle(UP, way + e.spun + e.rest));
  bodyTurn(r, q, shift);
  if (a.over) {
    // (`q` has it in already: which is the same axis)
    over.setFromAxisAngle(X, -a.over);
    turnQ.premultiply(undo.copy(q).invert()).premultiply(over).premultiply(q);
  }
  if (fresh) e.body.copy(turnQ);
  else e.body.slerp(turnQ, 1 - Math.exp(-EASE * dt));
  // …and which way they're looking, from there: that's at once
  euler.set(pitch + e.glance, s.yaw - way, (r.skate.board?.lean ?? r.lean) * LEAN, 'YXZ');
  cam.quaternion.copy(e.body).multiply(look.setFromEuler(euler));
  at.copy(e.head);
  cam.position.set(r.x, r.y, r.z).add(shift).add(at.applyQuaternion(q));
  const stoop = Math.max(r.skate.grab, a.big === 'rocket' ? offIt(a) : 0);
  cam.position.add(at.set(0, 0.3 * EYES_OUT * stoop, -EYES_ON - EYES_OUT * stoop).applyQuaternion(cam.quaternion));
}
