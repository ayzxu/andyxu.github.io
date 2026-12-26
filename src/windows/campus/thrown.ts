/* thrown — a crash on two wheels, or a bail off the board, and you're off it.

   You're let go of as you were on it, and from there you're a ragdoll
   (ragdoll.ts): off a board, the board stops and your feet with it and the
   rest of you doesn't; into a wall, over the bars and into it. Then
   whatever's there: down a ramp, off a kerb, along the grass. Once you've
   stopped, or as soon as you're down and you want to be up (any of the keys
   you walk with), you get up from however you ended up, and the legs are
   yours again.

   Pure numbers: the scene says how you were sitting and what's round you,
   and draws you (fallRig.ts). */

import { Part, letGo, lyingOf, push, spotAt, stance, stanceOf, stepRagdoll, tumble, type Around, type Build, type Ragdoll, type Stance } from './ragdoll';
import type { PlayerState } from './runner';

/** A crash this fast (m/s) throws you: into a wall, and off a bail */
export const THROW_SPEED = 8;
export const BAIL_THROW = 3.5;
/** How long you lie there once you've stopped (less, if you want to be up), and how long getting up takes (s) */
export const LIE = 0.55;
const LIE_LEAST = 0.12;
export const GET_UP = 0.85;
/** Wanting to be up, you needn't have quite stopped: down this long, and no faster than this */
const DOWN_LEAST = 0.55;
const SLOW_ENOUGH = 1.6;

export type Thrown = {
  phase: 'air' | 'down' | 'up';
  /** seconds into the phase */
  t: number;
  /** your body, once it's known how it was held (the first frame it's drawn), and how it's lying */
  doll: Ragdoll | null;
  now: Stance;
  /** how long you've lain still (s) */
  lain: number;
  /** how you came off: how fast, which way (a unit vector), off what */
  speed: number;
  dx: number;
  dz: number;
  how: 'wall' | 'bail' | 'blast';
  /** blown up: how fast that sent you up (m/s) */
  up: number;
  /** and from where, if not from where you were sat (up out of the roof of a car) */
  at: [number, number, number] | null;
  /** getting up: off your front (1) or your back (−1), the way you'll face,
      and from where to where (there's not always room to stand where you lay) */
  face: 1 | -1;
  facing: number;
  from: [number, number];
  to: [number, number];
  /** each tumble its own (0 … 1) */
  seed: number;
};

/** Off the ride, now: thrown from where it is, at `speed` along (dx, dz) */
export function throwOff(s: PlayerState, speed: number, dx: number, dz: number, how: Thrown['how']) {
  const r = s.ride;
  const sp = Math.min(Math.abs(speed), 26);
  const facing = Math.atan2(-dx, -dz);
  Object.assign(s, { mode: 'walk', x: r.x, z: r.z, y: r.y, onDeck: r.onDeck, vx: dx * sp, vz: dz * sp, vy: 0, speed: sp, airborne: true, jump: false, facing, boarding: null });
  s.thrown = { phase: 'air', t: 0, doll: null, now: stance(), lain: 0, speed: sp, dx, dz, how, up: 0, at: null, face: 1, facing, from: [s.x, s.z], to: [s.x, s.z], seed: Math.random() };
  Object.assign(r, { drift: 0, tier: 0, driftTime: 0, boost: 0, held: false, thrown: 0 });
}

/** Kicked off your feet: from where you're stood, at `speed` along (dx, dz) and `up` */
export function knockOff(s: PlayerState, speed: number, dx: number, dz: number, up: number) {
  const facing = s.facing;
  Object.assign(s, { vx: dx * speed, vz: dz * speed, vy: 0, speed, airborne: true, jump: false });
  s.thrown = { phase: 'air', t: 0, doll: null, now: stance(), lain: 0, speed, dx, dz, how: 'blast', up, at: null, face: 1, facing, from: [s.x, s.z], to: [s.x, s.z], seed: Math.random() };
}

const smooth = (a: number, b: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** Your body, let go of as it was held (`from`), thrown the way you came off */
export function comeOff(th: Thrown, build: Build, from: Stance, floor: number) {
  const { speed, dx, dz } = th;
  if (th.at) [from.x, from.y, from.z] = th.at;
  const doll = letGo(build, 1, from, 0, 0, 0, th.seed);
  const wall = th.how === 'wall';
  const side = th.seed < 0.5 ? -1 : 1;
  if (th.how === 'blast') {
    // blown up: every bit of you at once, the nearest of it most, and over you go
    for (let i = 0; i < doll.bodies.length; i++) {
      const h = smooth(0.1, 1.5, doll.bodies[i].y - floor);
      push(doll, i, dx * speed * (1.1 - 0.25 * h) - dz * side * 0.4, th.up * (0.9 + 0.2 * h), dz * speed * (1.1 - 0.25 * h) + dx * side * 0.4);
    }
    tumble(doll, dz * 3.2 * side, side * 1.5, -dx * 3.2 * side);
    th.doll = doll;
    stanceOf(doll, th.now);
    return;
  }
  for (let i = 0; i < doll.bodies.length; i++) {
    // off a board, it's the feet that stop; over the bars, they catch on them
    const h = smooth(0.1, wall ? 1.2 : 1.45, doll.bodies[i].y - floor);
    const k = wall ? 0.6 + 0.35 * h : 0.4 + 0.55 * h;
    push(doll, i, dx * speed * k - dz * side * 0.35, (wall ? 2.2 : 1.5) + speed * (wall ? 0.1 : 0.07), dz * speed * k + dx * side * 0.35);
  }
  // and never dead straight
  tumble(doll, 0, side * (0.5 + speed * 0.07), 0);
  th.doll = doll;
  stanceOf(doll, th.now);
}

/** Someone stood there, for when nobody's drawn you to say how you were held */
const STOOD: Build = { hip: [0.093, 0.94, 0], thigh: 0.42, shin: 0.44, waist: 0.095, shoulder: [0.19, 1.4, 0], upper: 0.27, fore: 0.235, neck: [0, 1.47, 0] };
export function stood(s: PlayerState): Stance {
  const st = stance();
  st.x = s.x;
  st.y = s.y + 0.98;
  st.z = s.z;
  st.turns[1] = Math.sin((s.facing + Math.PI) / 2);
  st.turns[3] = Math.cos((s.facing + Math.PI) / 2);
  return st;
}

/** Your hips over your feet, stood (m) */
const HIPS = 0.95;

/**
 * On by dt. `around` (x, z, how far): what's there; `free`: whether there's
 * room to stand somewhere; `eager`: you're asking to be up. Returns
 * 'landed' the frame you hit the ground, 'up' the frame you're on your feet.
 */
export function stepThrown(s: PlayerState, dt: number, around: (x: number, z: number, reach: number) => Around, free: (x: number, z: number, y: number) => boolean, eager = false): 'landed' | 'up' | null {
  const th = s.thrown;
  if (!th || dt <= 0) return null;
  th.t += dt;
  if (!th.doll) {
    // (it's drawn a frame after it happens: past that, nobody's going to)
    if (th.t < 0.04) return null;
    comeOff(th, STOOD, stood(s), s.y);
  }
  const doll = th.doll!;
  if (th.phase === 'up') {
    const k = smooth(0.1, 0.8, th.t / GET_UP);
    s.x = th.from[0] + (th.to[0] - th.from[0]) * k;
    s.z = th.from[1] + (th.to[1] - th.from[1]) * k;
    s.vx = s.vz = s.vy = 0;
    if (th.t < GET_UP) return null;
    s.thrown = null;
    return 'up';
  }
  const h = doll.bodies[0];
  const world = around(h.x, h.z, 1.6 + Math.hypot(h.vx, h.vz) * dt);
  stepRagdoll(doll, dt, world);
  stanceOf(doll, th.now);
  const { x, y, z } = th.now;
  s.x = x;
  s.z = z;
  // where your feet would be: on the ground under you, or under your hips if they're higher than you stand
  s.y = Math.max(world.floor(x, z, y - 0.3), y - HIPS);
  s.vx = h.vx;
  s.vy = 0;
  s.vz = h.vz;
  const slow = Math.hypot(h.vx, h.vy, h.vz);
  if (th.phase === 'air') {
    s.airborne = true;
    if (doll.grounded <= 0) return null;
    th.phase = 'down';
    th.t = 0;
    s.airborne = false;
    return 'landed';
  }
  s.airborne = false;
  th.lain = doll.settled ? th.lain + dt : 0;
  const up = doll.settled ? th.lain > (eager ? LIE_LEAST : LIE) : eager && doll.grounded > DOWN_LEAST && slow < SLOW_ENOUGH && y - s.y < 0.35;
  if (!up) return null;
  const { hx, hz, back } = lyingOf(doll);
  th.phase = 'up';
  th.t = 0;
  th.face = back > 0 ? -1 : 1;
  // (on your back your head's behind you)
  th.facing = Math.atan2(hx * back, hz * back);
  s.facing = th.facing;
  th.from = [x, z];
  th.to = roomBy(x, z, s.y, free);
  return null;
}

/** The nearest place to (x, z) there's room to stand */
function roomBy(x: number, z: number, y: number, free: (x: number, z: number, y: number) => boolean): [number, number] {
  if (free(x, z, y)) return [x, z];
  for (let r = 0.15; r <= 1.8; r += 0.15) {
    for (let k = 0; k < 12; k++) {
      const px = x + Math.cos((k * Math.PI) / 6) * r;
      const pz = z + Math.sin((k * Math.PI) / 6) * r;
      if (free(px, pz, y)) return [px, pz];
    }
  }
  return [x, z];
}

/** How much of how you're drawn is still the heap you lay in, getting up (1 … 0) */
export const heap = (th: Thrown) => (th.phase === 'up' ? 1 - smooth(0, 0.55, th.t / GET_UP) : 1);

/** Where your eyes are, tumbling: your head's place, and which way it's turned (x y z w, looking along +z) */
export function headOf(th: Thrown): { at: [number, number, number, number]; q: [number, number, number, number] } | null {
  if (!th.doll) return null;
  const b = th.doll.bodies[Part.Head];
  return { at: spotAt(th.doll, 5), q: [b.qx, b.qy, b.qz, b.qw] };
}

const ease = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};

/**
 * How the body goes, getting up: tipped over by `tilt` (rad, + head first)
 * about the hips, the hips `hips` metres over where you stand (a body's
 * thickness off the ground, lying; standing height, up); `down`: how far
 * flat you are (1 lying … 0); `up`: how far through it.
 */
export function thrownBody(th: Thrown): { tilt: number; hips: number; down: number; up: number } {
  const flat = (th.face * Math.PI) / 2;
  // up: the body comes upright as the hips come up into a squat, the feet
  // under them; then stood. (The legs are folded to fit under the hips at
  // whatever height they are, runner.ts poseThrown: the feet stay on the
  // ground, not in it)
  const u = th.phase === 'up' ? Math.max(0, Math.min(1, th.t / GET_UP)) : 0;
  const tilt = flat * (1 - ease(u / 0.55));
  const hips = u < 0.45 ? LYING + (SQUAT - LYING) * ease(u / 0.45) : SQUAT + (HIPS - SQUAT) * ease((u - 0.45) / 0.55);
  return { tilt, hips, down: 1 - ease(u / 0.3), up: u };
}

/** how high the hips are in the squat you come up through (m) */
const SQUAT = 0.5;

/** How high the hips are off the ground lying flat (m): half a body's depth, so nothing's in it */
export const LYING = 0.17;
