/* yourHands — your hands (or the racket in one) put on what a game says
   they're on (arena.touch), once the scene has posed you: the arms bent to it,
   whatever the pose had them doing.

   Two sorts. A thing your hand comes to and lets go of, in its own time (a
   ball held, a racket's strings at a ball): eased to over a few frames here.
   And a ball met exactly (`exact`: the volleyball): the game's worked out when
   and where, and how much of the way there your hands are, so they're put just
   there, just so: under it on the flat of both forearms, either side of it
   over your forehead, or with the palm behind it. */

import * as THREE from 'three';
import { arena, type ArenaFlight } from './arena';
import { ELBOWS_OUT, platform, reachRig } from './contact';
import { GRAB, armsAt, slamAt } from './dunks';

/** The joints of the scene's figure this needs (runner.ts Rig) */
type RigArms = { root: THREE.Object3D; shoulder: THREE.Object3D[]; elbow: THREE.Object3D[]; hands: THREE.Object3D[]; racket: THREE.Object3D };

/** What your hand was on, last frame: how much, which, where; and where you were */
export type Grip = { w: number; hand: 1 | -1 | 0; racket: boolean; how: typeof arena.touch.how; x: number; y: number; z: number; sx: number; sy: number; sz: number };
export const makeGrip = (): Grip => ({ w: 0, hand: -1, racket: false, how: null, x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0 });

const to = new THREE.Vector3();
const l = new THREE.Vector3();
const r = new THREE.Vector3();
const tip = [0, 0, 0];

/** how much room the other hand leaves a ball that's about to be hit (m: its own length, and a little air) */
const AIR = 0.12;

/** Your left hand off a ball your right's about to go through: pointing at it, not in it */
function keepClear(rig: RigArms) {
  const b = arena.clear;
  rig.root.updateMatrixWorld(true);
  rig.hands[0].getWorldPosition(to);
  l.set(to.x - b.x, to.y - b.y, to.z - b.z);
  const d = l.length();
  const room = b.r + AIR;
  if (d >= room) return;
  // (out the side it's on; and down, if it's right in the middle of it)
  l.y -= 0.02;
  l.setLength(room);
  to.set(b.x + l.x, b.y + l.y, b.z + l.z);
  reachRig(rig.shoulder[0], rig.elbow[0], 1, -rig.hands[0].position.y, to, 1, ELBOWS_OUT);
  rig.elbow[0].rotation.x = Math.min(0, rig.elbow[0].rotation.x);
}

/** `s`: you, this frame (the figure's posed there, facing `facing`) */
export function putHands(rig: RigArms, g: Grip, s: { x: number; y: number; z: number; facing: number }, dt: number) {
  const tch = arena.touch;
  arena.tall = rig.shoulder[0].position.y - rig.elbow[0].position.y - rig.hands[0].position.y;
  const on = tch.w > 0 && performance.now() - tch.at < 150;
  // (a palm comes to what it holds, and any hand lets go, over a few
  // frames; a racket's swing at a ball has its own time)
  const go = g.w <= 0 || (on && (tch.hand !== g.hand || tch.racket !== g.racket || tch.how !== g.how)) ? 0 : g.w;
  // (and a hand whipped through a ball is on it, and gone)
  const off = go - dt / (tch.quick ? 0.03 : 0.12);
  g.w = on ? (tch.racket || tch.quick || tch.exact ? Math.max(tch.w, off) : THREE.MathUtils.clamp(tch.w, off, go + dt / 0.12)) : Math.max(0, off);
  if (on) {
    g.hand = tch.hand;
    g.racket = tch.racket;
    g.how = tch.how;
    // (what's in your hand goes with you: asked for last frame, so as far on as you've come since)
    const [mx, my, mz] = tch.racket || arena.early ? [0, 0, 0] : [s.x - g.sx, s.y - g.sy, s.z - g.sz];
    const near = Math.hypot(mx, my, mz) < 0.6 ? 1 : 0;
    g.x = tch.x + mx * near;
    g.y = tch.y + my * near;
    g.z = tch.z + mz * near;
  } else {
    g.x += s.x - g.sx;
    g.y += s.y - g.sy;
    g.z += s.z - g.sz;
  }
  g.sx = s.x;
  g.sy = s.y;
  g.sz = s.z;
  if (arena.clear.r > 0) keepClear(rig);
  if (g.w <= 0) return;
  // (met exactly, how much is the game's say; otherwise it's eased here)
  const w = on && tch.exact ? g.w : g.w * g.w * (3 - 2 * g.w);
  rig.root.updateMatrixWorld(true);
  rig.shoulder[0].getWorldPosition(l);
  rig.shoulder[1].getWorldPosition(r);
  // across the shoulders, to the left
  let ax = -Math.cos(s.facing);
  let az = Math.sin(s.facing);
  if (tch.exact) {
    const d = Math.hypot(l.x - r.x, l.z - r.z);
    // (theirs, turned as they are, not the way you face)
    if (d > 0.05) {
      ax = (l.x - r.x) / d;
      az = (l.z - r.z) / d;
    }
  }
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    if (g.hand === -side) continue;
    const reaches = g.racket ? 0.31 - rig.racket.position.y : -rig.hands[i].position.y;
    if (g.how === 'forearms') {
      // under it, the arms straight out past it, side by side
      const len = -rig.elbow[i].position.y + reaches;
      platform((l.x + r.x) / 2, (l.y + r.y) / 2, (l.z + r.z) / 2, g.x, g.y, g.z, tch.r, len, tip);
      to.set(tip[0] + ax * side * 0.05, tip[1], tip[2] + az * side * 0.05);
    } else {
      // (both: a hand's width apart, either side of it)
      const apart = g.hand === 0 ? side * tch.apart : 0;
      to.set(g.x + ax * apart, g.y, g.z + az * apart);
    }
    reachRig(rig.shoulder[i], rig.elbow[i], side, reaches, to, w, tch.exact && g.how !== 'forearms' ? ELBOWS_OUT : 0);
    // (no elbow the wrong way)
    if (tch.exact) rig.elbow[i].rotation.x = Math.min(0, rig.elbow[i].rotation.x);
  }
}

/** A dunk: the hand (or both) carried over the rim with the ball and down
    through it, and on the rim after (the root's where the flight has it) */
export function dunkHands(rig: RigArms, f: ArenaFlight) {
  const { rim, ax, az } = f.dunk!;
  const at = slamAt(f.hang ? 0.92 : Math.min(f.dunk!.hold ? 0.92 : 1, f.t / f.T));
  if (at.w <= 0) return;
  const has = armsAt(arena.dunk, f.hang ? 1 : f.t / f.T).ball;
  // (hanging, the other hand comes up to it too)
  const two = f.hang ? THREE.MathUtils.smoothstep(f.t, 0, 0.2) : 0;
  rig.root.updateMatrixWorld(true);
  // (across the body, from the right shoulder to the left)
  rig.shoulder[0].getWorldPosition(l);
  rig.shoulder[1].getWorldPosition(r);
  const d = Math.hypot(l.x - r.x, l.z - r.z) || 1;
  const lx = (l.x - r.x) / d;
  const lz = (l.z - r.z) / d;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    const its = has === 'both' || (has === 'left') === (side === 1);
    if (!its && !two) continue;
    // (both: one either side of it)
    const apart = side * GRAB.apart * (has === 'both' || !its ? 1 : two);
    const out = at.palm[0];
    to.set(rim[0] + ax * out + lx * apart, rim[1] + at.palm[1] - (has === 'both' ? at.over * 0.06 : 0), rim[2] + az * out + lz * apart);
    reachRig(rig.shoulder[i], rig.elbow[i], side, -rig.hands[i].position.y, to, its ? at.w : two, 0, true);
  }
}

/** Where your hands are now, for the ball you're holding (dribble.ts): the palms, and the way each forearm points, out to it from the elbow */
export function sayHands(rig: Omit<RigArms, 'racket'>) {
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < 2; i++) {
    rig.hands[i].getWorldPosition(l);
    rig.elbow[i].getWorldPosition(r);
    l.toArray(arena.hands[i]);
    l.sub(r).normalize().toArray(arena.arms[i]);
  }
  arena.handsAt = performance.now();
}
