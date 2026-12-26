/* yourBall — your hands on the ball in the 2-on-2, and the ball in your hands.

   dribble.ts puts the ball where the hands you're posed with would have it.
   But you may only just have got it: caught out at arm's length, picked up
   off the floor, scooped up out of the dribble into a shot. So it's drawn on
   its way there from wherever it was, still going as it was (softBall.ts), and
   your hands are put on it there, wherever that is: they meet it, and bring
   it in. Bouncing it, the hand rides the ball down off the top of the bounce,
   waits over it, and meets it coming back up; on a crossover one hand sends it across
   and the other's there for it.

   The scene does this once a frame, once you're posed (CampusScene.tsx). */

import * as THREE from 'three';
import { arena } from './arena';
import type { Ball } from './ballPhysics';
import { ELBOWS_OUT, reachRig } from './contact';
import { dribbleState, placeHeldBall, scoop, softHeld, type Had, type Holder } from './dribble';
import { floorAt } from './world';
import { sayHands } from './yourHands';

type RigArms = { root: THREE.Object3D; shoulder: THREE.Object3D[]; elbow: THREE.Object3D[]; hands: THREE.Object3D[] };

/** How long a hand takes to be right on a ball you've just got (s: if it wasn't out for it already), and to come off it again; and how quickly it moves round it (per second) */
const TAKE = 0.1;
const LETS_GO = 0.13;
const ROUND = 20;
/** (on the end of an arm that's swinging it, it's there or it's nowhere) */
const SWUNG = 90;
/** and how quickly it's brought in (per second: a hard pass doesn't go on past you) */
const GRABS = 23;
/** Bouncing it, the hand goes down with it as far as this much of the way to the floor (0) from the top (1), and waits there */
const RIDES = 0.66;
const RIDES_CROSS = 0.5;

/** How you had it last frame; how much your hands are out for one that's coming (0 … 1), and how fast that's changing; and how big it is */
const on = { how: null as Had | null, side: 1, w: 0, v: 0, r: 0.12, at: [0, 0, 0] };
/** Each hand (left, right): how much it's on the ball (0 … 1), where on it (from its middle, world), and where that was, from you (to your right, up, ahead) */
const hand = [0, 1].map(() => ({ w: 0, o: [0, 0, 0], at: [0, 0, 0], elbows: 0, front: true, asked: false, k: 0 }));
const to = new THREE.Vector3();
const l = new THREE.Vector3();
const r = new THREE.Vector3();
const p = { x: 0, y: 0, z: 0 };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** and the other way: how far along that is */
const along = (v: number) => 0.5 - Math.sin(Math.asin(1 - 2 * Math.max(0, Math.min(1, v))) / 3);
/** The greater of the two, but with no corner where one takes over from the other */
const over = (a: number, b: number, s: number) => b + s * Math.log(1 + Math.exp(Math.min(40, (a - b) / s)));

/** A ball on its way to you: how sure it is that it's yours (0 … 1), and how near being in your hands */
export type Coming = { b: Ball; w: number };

/** how quickly your hands go out for one, and come back if it's not yours after all (per second) */
const OUT = 15;

/**
 * You haven't got it. If it's coming (`c`: a pass, a loose one you're nearly on), your hands
 * are out for it before it's there, on either side of where it is: as far as arms go.
 */
export function handsOut(rig: RigArms, c: Coming | null, s: Holder, dt: number) {
  if (on.how) scoop.on = false;
  on.how = null;
  const want = c ? c.w : 0;
  // (sprung, so they set off and pull up as arms do)
  const e = Math.exp(-OUT * dt);
  const x = on.w - want;
  const j = (on.v + OUT * x) * dt;
  on.v = (on.v - OUT * j) * e;
  on.w = Math.max(0, Math.min(1, want + (x + j) * e));
  if (c) {
    p.x = c.b.x + (c.b.shift?.[0] ?? 0);
    p.y = c.b.y + (c.b.shift?.[1] ?? 0);
    p.z = c.b.z + (c.b.shift?.[2] ?? 0);
    on.r = c.b.r;
    fromYou(s, p.x, p.y, p.z, on.at);
  } else [p.x, p.y, p.z] = toWorld(s, on.at);
  // (one that's just left them: they're let go where they were, not dropped)
  rig.root.updateMatrixWorld(true);
  for (const i of [0, 1] as const) {
    const h = hand[i];
    if (h.w <= 0) continue;
    h.w = Math.max(0, h.w - dt / LETS_GO);
    to.set(...toWorld(s, h.at));
    grab(rig, i, smooth(0, 1, h.w) * (1 - on.w), h.elbows);
  }
  if (on.w > 0.003) either(rig, s, on.w);
  sayHands(rig);
}

/** A place in the world as it is from you (to your right, up, ahead), into `out`; and back: so it turns with you */
function fromYou(s: Holder, x: number, y: number, z: number, out: number[]) {
  const [sn, cs] = [Math.sin(s.facing), Math.cos(s.facing)];
  out[0] = (x - s.x) * cs - (z - s.z) * sn;
  out[1] = y - s.y;
  out[2] = -(x - s.x) * sn - (z - s.z) * cs;
}
function toWorld(s: Holder, at: readonly number[]): [number, number, number] {
  const [sn, cs] = [Math.sin(s.facing), Math.cos(s.facing)];
  return [s.x + at[0] * cs - at[2] * sn, s.y + at[1], s.z - at[0] * sn - at[2] * cs];
}

/** A hand to `to`, `w` of the way (the elbow only ever bends the way it bends; and `facing`: one that's behind you
    is reached for beside you, or over your head: a shoulder doesn't go back there) */
function grab(rig: RigArms, i: 0 | 1, w: number, elbows = 0, facing = NaN) {
  if (w <= 0) return;
  if (facing === facing) {
    rig.shoulder[i].getWorldPosition(l);
    const fx = -Math.sin(facing);
    const fz = -Math.cos(facing);
    const by = BEHIND - (to.x - l.x) * fx - (to.z - l.z) * fz;
    if (by > 0) {
      to.x += fx * by;
      to.z += fz * by;
    }
  }
  reachRig(rig.shoulder[i], rig.elbow[i], i === 0 ? 1 : -1, -rig.hands[i].position.y, to, w, elbows);
  rig.elbow[i].rotation.x = Math.min(0, rig.elbow[i].rotation.x);
}

/** Both hands on the ball at p, a palm on either side of it, a little behind (`w` of the way) */
function either(rig: RigArms, s: Holder, w: number) {
  rig.root.updateMatrixWorld(true);
  rig.shoulder[0].getWorldPosition(l);
  rig.shoulder[1].getWorldPosition(r);
  const d = Math.hypot(l.x - r.x, l.z - r.z) || 1;
  // (either side of it as it comes: across the way to it, or across you if it's right on top of you)
  const mx = (l.x + r.x) / 2;
  const mz = (l.z + r.z) / 2;
  let fx = p.x - mx - Math.sin(s.facing) * 0.25;
  let fz = p.z - mz - Math.cos(s.facing) * 0.25;
  const f = Math.hypot(fx, fz) || 1;
  fx /= f;
  fz /= f;
  // (no further round than your shoulders let you)
  const across = (fz * (l.x - r.x) - fx * (l.z - r.z)) / d;
  if (across < 0.3) {
    fx = -Math.sin(s.facing);
    fz = -Math.cos(s.facing);
  }
  const y = Math.max(p.y, s.y + LOWEST);
  for (const i of [0, 1] as const) {
    const side = i === 0 ? 1 : -1;
    // (your left's along (fz, −fx))
    to.set(p.x + (fz * side * 0.95 - fx * 0.25) * on.r, y, p.z + (-fx * side * 0.95 - fz * 0.25) * on.r);
    grab(rig, i, w, 0, s.facing);
  }
}
/** Brought up from your hip to over your head, the ball at p comes up in front of you: never through you */
function roundYou(s: Holder) {
  fromYou(s, p.x, p.y, p.z, from);
  const w = smooth(0.4, 0.22, Math.abs(from[0])) * smooth(2.05, 1.8, from[1]);
  if (w <= 0 || from[2] >= CLEAR) return;
  from[2] += (CLEAR - from[2]) * w;
  [p.x, p.y, p.z] = toWorld(s, from);
}
const from = [0, 0, 0];
/** how far ahead of your middle the ball's clear of you (m) */
const CLEAR = 0.27;
/** how far behind your shoulder a hand goes (m) */
const BEHIND = -0.1;
/** how low your hands go for a ball with your back straight (m over your feet) */
const LOWEST = 0.62;

/**
 * The ball `b`, yours, `s` where you are and how you're moving: put in your
 * hands as you've just been posed, and your hands put on it as it's drawn.
 * (`shown`: it's a replay's, and it's where it is.)
 */
export function ballInYourHands(rig: RigArms, b: Ball, s: Holder, dt: number, shown = false) {
  sayHands(rig);
  if (shown) {
    // (a dunk's hands go where the dunk has them, and the ball was in them)
    if (arena.pose === 'dunk' || arena.pose === 'hang') return;
    dribbleState.how = hadIn(arena.pose, s.airborne);
    dribbleState.floor = floorAt(b.x, b.z, s.y + 0.5).y + b.r;
    dribbleState.top = dribbleState.floor + 0.75;
  } else {
    dribbleState.done = false;
    placeHeldBall(b, s, dt);
    dribbleState.done = dribbleState.eased = true;
  }
  const how = dribbleState.how;
  const sort = (h: Had) => (h === 'shot' ? 'both' : h);
  const fresh = on.how === null;
  const bounced = on.how === 'bounce' || on.how === 'cross';
  if (fresh) {
    const out = Math.max(on.w, arena.touch.w > 0 && performance.now() - arena.touch.at < 60 ? Math.min(1, arena.touch.w) : 0);
    for (const h of hand) h.w = along(out);
  }
  on.w = on.v = 0;
  p.x = b.x;
  p.y = b.y;
  p.z = b.z;
  if (!shown) {
    const top = Math.max(dribbleState.top, dribbleState.floor + 0.6, s.y + 0.75);
    const held = how !== 'bounce' && how !== 'cross';
    if (fresh || sort(on.how!) !== sort(how) || on.side !== arena.hand) {
      // (right in your hands already, it goes where they go)
      softHeld.hand(fresh ? GRABS : undefined, softHeld.from(p.x, p.y, p.z) < 0.25 ? 1.5 : undefined);
      // (out of a dribble: when it's back up off the floor. A pass wants it sooner)
      if (bounced && held) scoop.start(softHeld.height, softHeld.rising, dribbleState.floor, top, arena.pose === 'pass' || arena.pose === 'lob' ? 0.11 : 0.18);
    }
    if (!held) scoop.on = false;
    let y = NaN;
    if (scoop.on) {
      y = scoop.step(dt, dribbleState.floor, top);
      if (!scoop.on) {
        y = NaN;
        softHeld.hand();
      }
    }
    softHeld.draw(p, dt, y);
    if (how === 'both' || how === 'shot') roundYou(s);
    // (never through the floor on the way)
    p.y = Math.max(p.y, floorAt(p.x, p.z, s.y + 0.5).y + b.r);
    b.shift = [p.x - b.x, p.y - b.y, p.z - b.z];
  }
  on.how = how;
  on.side = arena.hand;

  // across the shoulders, to the left; and the way you face
  rig.shoulder[0].getWorldPosition(l);
  rig.shoulder[1].getWorldPosition(r);
  const d = Math.hypot(l.x - r.x, l.z - r.z) || 1;
  const ax = (l.x - r.x) / d;
  const az = (l.z - r.z) / d;
  const fx = -Math.sin(s.facing);
  const fz = -Math.cos(s.facing);
  const R = b.r;
  for (const h of hand) h.asked = false;
  /** a palm (`i`) at `to`, `k` of the way */
  const ask = (i: 0 | 1, k: number, elbows = 0, front = true) => {
    const h = hand[i];
    h.asked = true;
    h.front = front;
    h.k = k;
    h.elbows = elbows;
    // (round to there on it, from wherever on it it was)
    const go = h.w > 0 && (!fresh || h.o.some((q) => q !== 0)) ? 1 - Math.exp(-(front ? ROUND : SWUNG) * dt) : 1;
    h.o[0] += (to.x - p.x - h.o[0]) * go;
    h.o[1] += (to.y - p.y - h.o[1]) * go;
    h.o[2] += (to.z - p.z - h.o[2]) * go;
  };
  /** a palm `out` across from its middle (+ your left), `up` and `ahead` of it */
  const put = (i: 0 | 1, out: number, up: number, ahead: number, k: number, elbows = 0) => {
    to.set(p.x + ax * out + fx * ahead, p.y + up, p.z + az * out + fz * ahead);
    ask(i, k, elbows);
  };
  const ball: 0 | 1 = arena.hand === 1 ? 1 : 0;
  switch (how) {
    case 'both':
      // a palm on either side, a little behind it
      put(0, R * 0.95, 0, -R * 0.25, 1);
      put(1, -R * 0.95, 0, -R * 0.25, 1);
      break;
    case 'shot':
      // the shooting hand under it and behind, the other on its side
      put(0, R * 0.92, R * 0.15, -R * 0.2, 1, ELBOWS_OUT);
      put(1, -R * 0.15, -R * 0.62, -R * 0.72, 1, ELBOWS_OUT);
      break;
    case 'left':
    case 'right':
    case 'hip': {
      // (on the end of that arm, the way it points: wherever that's drawn, till it's there. Once it is, the arm's just the arm)
      const i = how === 'hip' ? ball : how === 'left' ? 0 : 1;
      const [hx, hy, hz] = arena.hands[i];
      to.set(hx + p.x - b.x, hy + p.y - b.y, hz + p.z - b.z);
      if (!shown) ask(i, smooth(0, 0.09, Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z)), 0, false);
      break;
    }
    case 'dunk':
      // (dunkRig.ts's: wherever it's got to on its way round, once this has said where it's drawn)
      break;
    case 'bounce': {
      // on top of it, down with it, and waiting over it for it to come back up
      const wait = dribbleState.floor + RIDES * (dribbleState.top - dribbleState.floor);
      put(ball, 0, over(p.y, wait, 0.045) - p.y + R * 0.97, -0.02, 1);
      break;
    }
    case 'cross': {
      const u = arena.cross < 0 ? 1 : arena.cross;
      const wait = dribbleState.floor + RIDES_CROSS * (dribbleState.top - dribbleState.floor);
      const y = over(p.y, wait, 0.045) - p.y + R * 0.8;
      // (from outside it, across; and there on the far side of it to take it)
      const way = ball === 1 ? 1 : -1;
      put(ball === 1 ? 0 : 1, way * R * 0.55, y, 0, 1 - smooth(0.12, 0.5, u));
      put(ball, -way * R * 0.35, y, 0, smooth(0.42, 0.8, u));
      break;
    }
  }
  for (const i of [0, 1] as const) {
    const h = hand[i];
    const want = h.asked ? along(h.k) : 0;
    h.w = h.w < want ? Math.min(want, h.w + dt / TAKE) : Math.max(want, h.w - dt / LETS_GO);
    to.set(p.x + h.o[0], Math.max(p.y + h.o[1], s.y + LOWEST), p.z + h.o[2]);
    fromYou(s, to.x, to.y, to.z, h.at);
    grab(rig, i, smooth(0, 1, h.w), h.elbows, h.front && arena.pose !== 'dunk' ? s.facing : NaN);
  }
  sayHands(rig);
}

/** How it's had in a pose (a replay's: nothing's bounced there but what's kept) */
function hadIn(pose: string, airborne: boolean): Had {
  switch (pose) {
    case 'ballUp':
      return 'shot';
    case 'release':
      return 'right';
    case 'dribble':
      return airborne ? 'hip' : arena.cross >= 0 ? 'cross' : 'bounce';
    default:
      return 'both';
  }
}
