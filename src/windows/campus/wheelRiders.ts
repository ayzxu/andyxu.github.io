/* wheelRiders — people riding the Ferris wheel: some of its cars have
   someone in them, or two friends facing each other, hands on their knees,
   looking out at the view, talking, and now and then waving down at you.

   They're drawn with the crowd (Crowd.tsx) but aren't of it: nobody walks
   round them, drives into them or gets a snowball up to them, they just go
   where their car goes. The cars they have are taken (ferris.ts), so the
   wheel brings you down an empty one. */

import { blank, type Person } from './crowdSim';
import type { Pose } from './crowdPose';
import { BENCH_BACK, CAR_FLOOR, CAR_HIPS, facingFor, inCar, wheel } from './ferris';
import type { Skeleton } from './humans';
import { restOnKnees, type KneeRest } from './kneeRest';

/** Which car they're in, which bench of it (they face the +1 or −1 side),
    and how far along the bench they sit (m) */
export type Aloft = { car: number; side: 1 | -1; along: number; sk: Skeleton | null; roll: number };

/** Two facing each other sit this far off the middle of the bench, each to
    their own right, so their knees go past each other's */
export const ASIDE = 0.24;

/** The cars with people in: one, or two */
const PARTIES: [car: number, how: 1 | 2][] = [
  [1, 2],
  [4, 1],
  [6, 2],
  [9, 2],
  [12, 1],
  [14, 2],
];
export const RIDER_ROOM = PARTIES.reduce((n, [, how]) => n + how, 0);

export const riders: Person[] = [];

/** Fill the wheel's cars */
export function boardRiders() {
  offRiders();
  PARTIES.forEach(([car, how], k) => {
    for (let n = 0; n < how; n++) {
      const w = blank('sit');
      const side = (k + n) % 2 ? 1 : -1;
      // (a bag's on the floor by their feet, not between them and the seat)
      w.look.pack = -1;
      w.aloft = { car, side, along: how === 2 ? ASIDE * side : 0, sk: null, roll: 0 };
      riders.push(w);
    }
    wheel.taken.add(car);
  });
}

/** The campus closing: everyone off, every car free */
export function offRiders() {
  riders.length = 0;
  wheel.taken.clear();
}

/** The simple figure made of parts (as crowdPose.ts has it) */
const PLAIN = { hips: 0.935, thigh: 0.44, shin: 0.43, shoulder: [0.2, 1.42, 0], upper: 0.28, fore: 0.26 };

/** How big they're drawn (the real figures are made at their own heights,
    so they're varied less) */
export const sizeOf = (w: Person) => (w.aloft?.sk ? 1 + (w.look.size - 1) * 0.6 : w.look.size);

/** Put someone where their car is: the point their figure stands on, which
    is under their hips by its hips' height, swung with the car */
export function carry(w: Person) {
  const a = w.aloft!;
  const under = (a.sk?.hip[1] ?? PLAIN.hips) * sizeOf(w);
  const p = inCar(a.car, -a.side * BENCH_BACK, CAR_HIPS + under, a.along);
  w.x = p.x;
  w.y = p.y;
  w.z = p.z;
  // (their yaw is from south, a car's facing from north)
  w.yaw = facingFor(a.side) + Math.PI;
  // the car swings about its axle, which is the way they face
  a.roll = -wheel.swing[a.car] * a.side;
}

const { max, min, sin, tanh } = Math;

const rest: KneeRest = { hip: 0, knee: 0, ankle: 0, shoulder: 0, elbow: 0 };
/** the wrist to the middle of the palm */
const PALM = 0.075;

/** How someone sits in their car: `hipY` the hips' height standing */
export function aloftPose(w: Person, t: number, out: Pose, hipY: number) {
  const size = sizeOf(w);
  const a = w.aloft!;
  const seed = w.seed * 50;
  const [, sy, sz] = a.sk?.shoulder ?? PLAIN.shoulder;
  const { thigh, shin, upper, fore } = a.sk ?? PLAIN;
  restOnKnees(
    // (rising a little as they breathe, the hands where they are)
    { thigh, shin, ankle: hipY - thigh - shin, up: sy - hipY + 0.004 * sin(t * 1.6 + seed), ahead: sz, upper, fore: fore + PALM },
    (CAR_FLOOR - 0.02 - CAR_HIPS) / size,
    0,
    rest,
  );
  out.lean = 0;
  out.lift = 0;
  for (const [leg, arm, side] of [
    [out.legL, out.armL, 1],
    [out.legR, out.armR, -1],
  ] as const) {
    leg.rx = rest.hip;
    leg.rz = side * 0.07;
    leg.bend = rest.knee;
    leg.end = rest.ankle;
    arm.rx = rest.shoulder;
    arm.rz = side * -0.1;
    arm.bend = rest.elbow;
    arm.end = 0;
  }
  // a long look one way, then the other; at whoever's opposite between
  const look = tanh(2.5 * sin(t * 0.27 + seed)) * (0.6 + 0.4 * sin(t * 0.61 + seed * 2));
  out.turn = look * 0.95;
  out.nod = 0.06 + 0.06 * sin(t * 0.43 + seed);
  // telling them about it, with a hand; or waving at whoever's looking up
  const talk = ease01(sin(t * 0.21 + seed * 3), 0.45, 0.7);
  if (talk > 0) {
    const r = out.armR;
    r.rx += (-0.5 + 0.1 * sin(t * 2.7 + seed) - r.rx) * talk;
    r.bend += (-1.5 + 0.22 * sin(t * 3.9 + seed) - r.bend) * talk;
    r.end = 0.25 * sin(t * 2.1) * talk;
  }
  const wave = ease01(sin(t * 0.17 + seed * 5), 0.8, 0.9);
  if (wave > 0) {
    const l = out.armL;
    l.rx += (0.1 - l.rx) * wave;
    l.rz += (1.15 - l.rz) * wave;
    l.bend += (0 - l.bend) * wave;
    l.end = (1.7 + 0.35 * sin(t * 11)) * wave;
    out.nod += 0.15 * wave;
  }
}

function ease01(x: number, from: number, to: number) {
  const k = max(0, min(1, (x - from) / (to - from)));
  return k * k * (3 - 2 * k);
}
