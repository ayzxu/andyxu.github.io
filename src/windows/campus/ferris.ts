/* ferris — the Ferris wheel on the CFA lawn as something you can ride. The
   wheel's own motion lives here (CarnivalScene.tsx only draws it): it turns a
   lap a minute on its own, and when you walk up to its deck and ask for a
   ride it brings the next car down, stops it at the deck, lets you step in,
   then takes you up to the top and holds you there a while for the view,
   round once more past the deck, and back down to stop where you got on.
   Every car hangs from its pin and rocks as the wheel starts and stops.

   Asked to get off early, it takes your car down the short way round, a
   bit quicker. Pure state, no Three.js: the scene (CampusScene.tsx) steps
   it each frame and puts you and the camera in your car. */

import { WHEEL, WHEEL_DECK, wheelPoint } from './carnival';
import { groundAt } from './world';

const TAU = Math.PI * 2;

/** The wheel's pace on its own (a lap a minute), riding, and taking you
    down early (rad/s), and how hard it speeds up and slows (rad/s²) */
export const IDLE_SPEED = TAU / 60;
export const RIDE_SPEED = TAU / 30;
export const HURRY_SPEED = TAU / 14;
export const ACCEL = 0.07;
/** How long it holds you at the top, and stepping in or out (s) */
export const TOP_HOLD = 7;
export const STEP_TIME = 1.3;
/** How far round the ride goes from the deck: to the top (half a lap),
    then on round past the deck and the top again, and down: two laps */
export const TO_TOP = Math.PI;
export const WHOLE_RIDE = 2 * TAU;

/** A car: its floor below the pin it hangs from, the hips of someone sat on
    its bench, and their eyes (m) */
export const CAR_FLOOR = 1.9;
export const CAR_HIPS = 1.35;
export const CAR_EYES = 0.72;
/** the bench's back from the car's middle, toward the side you got in */
export const BENCH_BACK = 0.36;
/** the pin to the car's weight, for its rocking (m) */
const HANG = 1.25;
/** how quickly the rocking dies away (1/s), and how far a car may swing */
const DAMP = 0.55;
const MAX_SWING = 0.4;
const GRAVITY = 9.81;

/** Close enough to the wheel to ask for a ride (m from its middle) */
export const NEAR_WHEEL = 6.5;
/** Where you stand on the deck to step in: out from the car's middle along
    the axle, on the side you came from */
export const STAND_OUT = 1.75;

export type FerrisPhase =
  /** the wheel bringing your car down to the deck; you walking onto it */
  | 'call'
  /** stepping into the car */
  | 'board'
  /** riding (stage 0: up to the top; stage 1: round once more and down) */
  | 'ride'
  /** held at the top */
  | 'top'
  /** asked to get off: taken down the short way */
  | 'down'
  /** stopped at the deck, stepping out */
  | 'leave';

export type FerrisRide = {
  car: number;
  /** which side of the wheel you came from, and face (+1 or −1 along the axle) */
  side: 1 | -1;
  phase: FerrisPhase;
  stage: 0 | 1;
  /** seconds in this phase */
  t: number;
  /** the wheel's angle with your car at the deck when you got in */
  base: number;
  /** where the wheel's headed now (its angle), or null to just turn */
  target: number | null;
  /** you've walked onto the deck (the wheel won't let you in till then) */
  ready: boolean;
  /** how far your car's been round, for the card (0…1 of the whole ride) */
  done: number;
};

export const wheel = {
  /** how far it's turned (rad, ever growing; a car at k·2π/N − angle) */
  angle: 0,
  speed: IDLE_SPEED,
  /** each car's swing from hanging straight (rad, toward +z in the wheel's
      own frame) and how fast it's swinging */
  swing: new Float64Array(WHEEL.cars),
  swingV: new Float64Array(WHEEL.cars),
  ride: null as FerrisRide | null,
  /** cars with other people in them (wheelRiders.ts) */
  taken: new Set<number>(),
  /** bumped whenever the ride starts, ends or changes phase */
  version: 0,
};

const listeners = new Set<() => void>();
export function subscribeFerris(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function changed() {
  wheel.version++;
  for (const fn of listeners) fn();
}

/** Back to the wheel turning on its own, nobody on it (the campus closing) */
export function resetWheel() {
  wheel.ride = null;
  wheel.speed = IDLE_SPEED;
  wheel.swing.fill(0);
  wheel.swingV.fill(0);
  changed();
}

const STEP = TAU / WHEEL.cars;
const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Where on the wheel car k is now (rad: −π/2 at the bottom, π/2 at the top) */
export const carAngle = (k: number, angle = wheel.angle) => k * STEP - angle;

/** The wheel's angle (mod 2π) that puts car k at the bottom, by the deck */
export const bottomAngle = (k: number) => mod(k * STEP + Math.PI / 2, TAU);

let axleY: number | null = null;
/** The axle's height (lazily: the ground needs the terrain) */
export function axleHeight(): number {
  if (axleY === null) axleY = groundAt(WHEEL.x, WHEEL.z) + WHEEL.axle;
  return axleY;
}

/** A world point in the wheel's own frame: along the axle (x), and across
    it in the wheel's plane (z) */
export function wheelLocal(x: number, z: number): [number, number] {
  const c = Math.cos(WHEEL.yaw);
  const s = Math.sin(WHEEL.yaw);
  const dx = x - WHEEL.x;
  const dz = z - WHEEL.z;
  return [dx * c - dz * s, dx * s + dz * c];
}

/** Where car k's pin is, in the world */
export function pinOf(k: number, angle = wheel.angle): { x: number; y: number; z: number } {
  const a = carAngle(k, angle);
  const [x, z] = wheelPoint(0, Math.cos(a) * WHEEL.radius);
  return { x, y: axleHeight() + Math.sin(a) * WHEEL.radius, z };
}

/** The point `down` below car k's pin and `out` along the axle, swung with
    the car (its swing turns about a line along the axle) */
export function inCar(k: number, out: number, down: number, across = 0) {
  const p = pinOf(k);
  const sw = wheel.swing[k];
  // swung toward +z: the car's "down" leans that way
  const ly = -down * Math.cos(sw) + across * Math.sin(sw);
  const lz = down * Math.sin(sw) + across * Math.cos(sw);
  const c = Math.cos(WHEEL.yaw);
  const s = Math.sin(WHEEL.yaw);
  return { x: p.x + out * c + lz * s, y: p.y + ly, z: p.z - out * s + lz * c };
}

/** The way you face sat in a car (and stand to step in): out along the
    axle, toward the side you came from. 0 is north (−z), positive west. */
export function facingFor(side: 1 | -1): number {
  // the axle's +x in the world is (cos yaw, −sin yaw)
  const fx = Math.cos(WHEEL.yaw) * side;
  const fz = -Math.sin(WHEEL.yaw) * side;
  return Math.atan2(-fx, -fz);
}

/** Where you stand on the deck to step in, and out again */
export function standSpot(side: 1 | -1): { x: number; z: number } {
  const [x, z] = wheelPoint(side * STAND_OUT, 0);
  return { x, z };
}

export function nearWheel(x: number, z: number): boolean {
  return Math.hypot(x - WHEEL.x, z - WHEEL.z) < NEAR_WHEEL;
}

/** On the wheel at all (from asking for a ride to stepping off) */
export const aboard = () => wheel.ride !== null;
/** Sat in the car (stepping in and out included) */
export const seated = () => !!wheel.ride && wheel.ride.phase !== 'call';

/** How far the wheel needs to stop from the speed it's going */
const stopping = (v: number) => (v * v) / (2 * ACCEL);

/**
 * Ask for a ride from where you're standing: the next empty car round that
 * the wheel can stop at the deck without lurching is yours. False if you're
 * not by the wheel or someone (you) is on it.
 */
export function startFerris(x: number, z: number): boolean {
  if (wheel.ride || !nearWheel(x, z)) return false;
  const [lx] = wheelLocal(x, z);
  const side: 1 | -1 = lx >= 0 ? 1 : -1;
  const need = stopping(Math.max(0, wheel.speed)) + 0.01;
  let best = -1;
  let ahead = Infinity;
  for (let k = 0; k < WHEEL.cars; k++) {
    if (wheel.taken.has(k)) continue;
    let d = mod(bottomAngle(k) - wheel.angle, TAU);
    if (d < need) d += TAU;
    if (d < ahead) {
      ahead = d;
      best = k;
    }
  }
  const base = wheel.angle + ahead;
  wheel.ride = { car: best, side, phase: 'call', stage: 0, t: 0, base, target: base, ready: false, done: 0 };
  changed();
  return true;
}

/**
 * Get off: before you're in, you just walk away; stepping in, you step back
 * out; riding, the wheel takes your car down the short way and stops it at
 * the deck (whichever way round is shorter). Nothing once it's on its way.
 */
export function leaveFerris() {
  const r = wheel.ride;
  if (!r) return;
  if (r.phase === 'call') {
    wheel.ride = null;
    changed();
  } else if (r.phase === 'board') {
    setPhase(r, 'leave');
  } else if (r.phase === 'ride' || r.phase === 'top') {
    const n = Math.round((wheel.angle - r.base) / TAU);
    r.target = r.base + n * TAU;
    setPhase(r, 'down');
  }
}

/** Off at once, wherever the car is (gone across campus, a race, the
    flyover): the wheel carries on by itself */
export function endFerris() {
  if (!wheel.ride) return;
  wheel.ride = null;
  changed();
}

function setPhase(r: FerrisRide, p: FerrisPhase) {
  r.phase = p;
  r.t = 0;
  changed();
}

/**
 * Turn the wheel toward an angle at up to `top` rad/s: speeding up and
 * slowing at ACCEL, so it comes to rest there. True once it has.
 */
function driveTo(target: number, top: number, dt: number): boolean {
  const d = target - wheel.angle;
  // (a little gentler than it can brake, so it keeps to the curve)
  const want = Math.sign(d) * Math.min(top, Math.sqrt(2 * ACCEL * 0.92 * Math.abs(d)));
  const dv = clamp(want - wheel.speed, -ACCEL * dt, ACCEL * dt);
  wheel.speed += dv;
  const step = wheel.speed * dt;
  if (Math.abs(d) < 1e-5 || (Math.sign(step) === Math.sign(d) && Math.abs(step) >= Math.abs(d))) {
    // there (or it would pass it this frame): stop on it
    wheel.angle = target;
    wheel.speed = 0;
    return true;
  }
  wheel.angle += step;
  return false;
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Each car rocking on its pin, pushed about by the wheel speeding up,
    slowing and carrying it round */
function rock(acc: number, dt: number) {
  const R = WHEEL.radius;
  const w = wheel.speed;
  for (let k = 0; k < WHEEL.cars; k++) {
    const a = carAngle(k);
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    // the pin's acceleration in the wheel's plane (across, up)
    const az = -R * ca * w * w + R * sa * acc;
    const ay = -R * sa * w * w - R * ca * acc;
    const p = wheel.swing[k];
    let v = wheel.swingV[k];
    v += ((-az * Math.cos(p) - (GRAVITY + ay) * Math.sin(p)) / HANG - DAMP * v) * dt;
    let np = p + v * dt;
    if (Math.abs(np) > MAX_SWING) {
      np = Math.sign(np) * MAX_SWING;
      v = 0;
    }
    wheel.swing[k] = np;
    wheel.swingV[k] = v;
  }
}

/** A frame of the wheel (and of your ride on it) */
export function stepWheel(dt: number) {
  if (dt <= 0) return;
  // (in small steps, so a slow frame doesn't throw the cars about)
  const n = Math.max(1, Math.ceil(dt / (1 / 60)));
  const h = dt / n;
  for (let i = 0; i < n; i++) stepOnce(h);
}

function stepOnce(dt: number) {
  const before = wheel.speed;
  const r = wheel.ride;
  if (!r) {
    const dv = clamp(IDLE_SPEED - wheel.speed, -ACCEL * dt, ACCEL * dt);
    wheel.speed += dv;
    wheel.angle += wheel.speed * dt;
  } else {
    r.t += dt;
    switch (r.phase) {
      case 'call':
        // stopped with your car at the deck, and you on the deck: in you get
        if (driveTo(r.base, IDLE_SPEED * 1.6, dt) && r.ready) setPhase(r, 'board');
        break;
      case 'board':
        wheel.speed = 0;
        if (r.t >= STEP_TIME) {
          r.stage = 0;
          r.target = r.base + TO_TOP;
          setPhase(r, 'ride');
        }
        break;
      case 'ride':
        if (driveTo(r.target!, RIDE_SPEED, dt)) {
          if (r.stage === 0) setPhase(r, 'top');
          else setPhase(r, 'leave');
        }
        break;
      case 'top':
        wheel.speed = 0;
        if (r.t >= TOP_HOLD) {
          r.stage = 1;
          r.target = r.base + WHOLE_RIDE;
          setPhase(r, 'ride');
        }
        break;
      case 'down':
        if (driveTo(r.target!, HURRY_SPEED, dt)) setPhase(r, 'leave');
        break;
      case 'leave':
        wheel.speed = 0;
        if (r.t >= STEP_TIME) {
          wheel.ride = null;
          changed();
        }
        break;
    }
    if (wheel.ride) r.done = clamp((wheel.angle - r.base) / WHOLE_RIDE, 0, 1);
  }
  rock((wheel.speed - before) / dt, dt);
}

/** How your ride's going, in a few words (for the card) */
export function rideWords(r: FerrisRide): string {
  switch (r.phase) {
    case 'call':
      return 'Your car’s coming round';
    case 'board':
      return 'In you get';
    case 'ride':
      if (r.stage === 0) return 'Going up';
      return wheel.angle - r.base > WHOLE_RIDE - Math.PI ? 'Coming back down' : 'Round once more';
    case 'top':
      return 'The view from the top';
    case 'down':
      return 'Taking you down';
    case 'leave':
      return 'Mind the step';
  }
}

/** How high your eyes are over the lawn the wheel stands on (m) */
export function eyeHeight(r: FerrisRide): number {
  const e = inCar(r.car, -r.side * (BENCH_BACK - 0.08), CAR_EYES);
  return e.y - (axleHeight() - WHEEL.axle);
}

/* --- You, in it ---------------------------------------------------------------- */

/** Where you stand on the deck */
export function deckHeight(): number {
  return axleHeight() - WHEEL.axle + WHEEL_DECK.height;
}

export type RiderPose = {
  /** your feet (walking) or your hips (sat), in the world */
  x: number;
  y: number;
  z: number;
  sitting: boolean;
  /** the way you face (0 north, positive west), and how fast you're walking */
  facing: number;
  gait: number;
  /** the car's swing, which you swing with (about the axle) */
  swing: number;
  /** your eyes */
  eye: { x: number; y: number; z: number };
};

/** The part of stepping in that's walking in (the rest is sitting down),
    and of stepping out that's getting up (the rest is walking out) */
const WALK_IN = 0.55;
const GET_UP = 0.45;
/** your eyes over your feet, standing */
const STAND_EYES = 1.66;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/**
 * Where you are and how you're posed once your car's at the deck: walking
 * in across it and sitting down on the far bench, facing back out the way
 * you came; sat, riding; getting up and walking back out onto the deck.
 * Null before then (you're walking to the deck yourself).
 */
export function riderPose(r: FerrisRide): RiderPose | null {
  if (r.phase === 'call') return null;
  const side = r.side;
  const seat = inCar(r.car, -side * BENCH_BACK, CAR_HIPS);
  const sat = inCar(r.car, -side * (BENCH_BACK - 0.08), CAR_EYES);
  const floor = inCar(r.car, -side * BENCH_BACK, CAR_FLOOR).y;
  const stand = standSpot(side);
  const deck = deckHeight();
  const out = facingFor(side);
  const k = clamp(r.t / STEP_TIME, 0, 1);
  const swing = wheel.swing[r.car];
  // walking between the deck and the car (u: 0 on the deck, 1 in the car)
  const walking = (u: number, facing: number, gait: number): RiderPose => {
    const x = mix(stand.x, seat.x, u);
    const z = mix(stand.z, seat.z, u);
    // (a step up over the car's rim)
    const y = mix(deck, floor, u) + Math.sin(Math.PI * u) * 0.18;
    return { x, y, z, sitting: false, facing, gait, swing: 0, eye: { x, y: y + STAND_EYES, z } };
  };
  // sitting down onto the bench (u: 0 stood in the car, 1 sat)
  const sitting = (u: number, facing: number): RiderPose => {
    const y = mix(floor + 0.95, seat.y, u);
    const eye = { x: mix(seat.x, sat.x, u), y: mix(floor + STAND_EYES, sat.y, u), z: mix(seat.z, sat.z, u) };
    return { x: seat.x, y, z: seat.z, sitting: true, facing, gait: 0, swing: swing * u, eye };
  };
  const across = Math.hypot(seat.x - stand.x, seat.z - stand.z);
  if (r.phase === 'board') {
    if (k < WALK_IN) return walking(smooth(k / WALK_IN), out + Math.PI, across / (WALK_IN * STEP_TIME));
    // turning round to sit
    const u = smoother((k - WALK_IN) / (1 - WALK_IN));
    return sitting(u, out + Math.PI * (1 + u));
  }
  if (r.phase === 'leave') {
    if (k < GET_UP) return sitting(1 - smoother(k / GET_UP), out);
    return walking(1 - smooth((k - GET_UP) / (1 - GET_UP)), out, across / ((1 - GET_UP) * STEP_TIME));
  }
  return { x: seat.x, y: seat.y, z: seat.z, sitting: true, facing: out, gait: 0, swing, eye: sat };
}

/**
 * The wheel's solid parts, for the camera to keep out of: the other cars,
 * the hub, the rims and the A-frames' tops. (Your own car's open: the
 * camera may look in over its side.)
 */
export function wheelSolid(x: number, y: number, z: number, mine = -1): boolean {
  const [lx, lz] = wheelLocal(x, z);
  if (Math.abs(lx) > WHEEL.width + 1) return false;
  const ly = y - axleHeight();
  const r = Math.hypot(ly, lz);
  if (r > WHEEL.radius + CAR_FLOOR + 1.2) return false;
  // the hub and axle
  if (r < 0.95 && Math.abs(lx) < WHEEL.width / 2 + 0.6) return true;
  // the rims and their inner rings
  const rim = Math.abs(Math.abs(lx) - WHEEL.width / 2);
  if (rim < 0.2 && (Math.abs(r - WHEEL.radius) < 0.2 || Math.abs(r - WHEEL.radius * 0.62) < 0.15)) return true;
  // the cars (round the middle of each, hung straight down)
  if (Math.abs(lx) < 1.25) {
    for (let k = 0; k < WHEEL.cars; k++) {
      if (k === mine) continue;
      const a = carAngle(k);
      const cz = Math.cos(a) * WHEEL.radius;
      const cy = Math.sin(a) * WHEEL.radius - 1.2;
      if (Math.hypot(lz - cz, ly - cy) < 1.2) return true;
    }
  }
  return false;
}
