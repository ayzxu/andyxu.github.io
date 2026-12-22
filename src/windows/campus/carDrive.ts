/* carDrive — what a sports car does that the other rides don't. drive.ts
   moves it (keeps it off walls, over crests, drifting) like everything else
   you ride; this is its engine and its chassis:

   - power through a gearbox. It pulls hardest in the low gears, each change
     lets go of the drive for a moment (you feel it, and hear it), and the
     air holds it back more and more, until at its top speed they balance.
   - a turbo (turbo.ts), which is more power and a higher top speed.
   - grip. How hard it can be turned depends on how fast it's going: the
     tyres only hold so much, so the faster, the wider, and some cars press
     themselves down onto the road at speed. Ask for more than the back
     tyres have, with your foot down, and the tail steps out a little by
     itself; the drift button holds it out.
   - weight. It sits back on its springs as it goes, noses down as it stops,
     and rolls out of a turn.

   No THREE here, and nothing made per frame. */

import type { RideState } from './drive';
import type { Spec } from './vehicle';
import { initialTurbo, stepTurbo, type Turbo, type TurboKit } from './turbo';
import { sfx } from './sfx';

export type CarKit = {
  /** the hardest its tyres can push it, m/s² */
  launch: number;
  /** engine power over its weight, m²/s³ (what's left of it at a speed: divided by the speed) */
  power: number;
  /** m/s² */
  brakes: number;
  /** each gear's top speed, as a part of the car's */
  gears: readonly number[];
  /** seconds a change of gear takes */
  shift: number;
  /** the sideways pull its tyres hold: m/s² standing, and more for each m/s */
  grip: [number, number];
  /** how far its tail steps out by itself under power, radians */
  loose: number;
  /** how far out it hangs in a drift, against the other rides' */
  angle: number;
  /** radians its body tips back per m/s² it gains, and rolls per g of turning */
  squat: number;
  roll: number;
  turbo: TurboKit;
};

export type CarState = {
  /** 0 first …, −1 reverse */
  gear: number;
  /** engine speed: 0 ticking over … 1 as fast as it goes */
  revs: number;
  /** seconds left of a gear change */
  shift: number;
  turbo: Turbo;
  /** the body on its springs: tipped back (+), rolled to the right (+), and how fast */
  squat: number;
  squatV: number;
  roll: number;
  rollV: number;
  /** speed gained a second, smoothed, m/s² */
  gain: number;
  /** wheels spinning up faster than the road, 0 … 1 */
  spin: number;
  /** the throttle, as it was */
  gas: number;
  /** counts up each time the exhaust pops (a change up, a lift off): flames read it */
  pops: number;
  /** seconds since the turbo last blew off */
  blown: number;
};

/** Whether its body's still moving on its springs (a car that's stopped is
    level again a moment after) */
export const swaying = (c: CarState) => Math.abs(c.squat) + Math.abs(c.roll) + Math.abs(c.squatV) + Math.abs(c.rollV) > 0.004;

export const initialCar = (): CarState => ({
  gear: 0,
  revs: 0,
  shift: 0,
  turbo: initialTurbo(),
  squat: 0,
  squatV: 0,
  roll: 0,
  rollV: 0,
  gain: 0,
  spin: 0,
  gas: 0,
  pops: 0,
  blown: 9,
});

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/** Changes down this far below the top of the gear beneath */
const DOWN = 0.82;
/** Off the throttle: the engine holding it back, m/s² (the air does the rest) */
const COAST = 2.4;
/** The most a crash can throw it back, m/s */
export const CAR_BOUNCE = 3.5;

/** A car's top speed as it is now: more with the turbo spooled up */
export const carTop = (c: CarState, spec: Spec) => spec.maxSpeed + (spec.car?.turbo.top ?? 0) * c.turbo.spool;

/** How hard the engine pushes at a speed in a gear, m/s², before the tyres
    or the air have their say: more in a low gear, falling off toward the top
    of each */
export function push(kit: CarKit, max: number, gear: number, v: number): number {
  const top = kit.gears[gear] * max;
  return (kit.power / top) * (1.3 - 0.3 * clamp(v / top, 0, 1));
}

/** What the air takes, m/s²: at top speed, all the engine has */
export const drag = (kit: CarKit, max: number, v: number) => (kit.power / max ** 3) * v * v;

/**
 * The engine, gearbox and turbo for a frame: changes the car's speed for
 * the throttle (the brakes, the boost of a drift and everything it hits are
 * drive.ts's). `gas` 0…1; `turbo` is the button; `drive` whether the wheels
 * are on the ground.
 */
export function stepEngine(r: RideState, c: CarState, spec: Spec, gas: number, braking: boolean, turbo: boolean, drive: boolean, dt: number) {
  const kit = spec.car!;
  const max = spec.maxSpeed;
  const v = Math.max(0, r.speed);

  const heard = stepTurbo(c.turbo, kit.turbo, turbo && gas > 0 && r.speed > -0.5, turbo, r.drift !== 0 && drive, dt);
  c.blown += dt;
  if (heard === 'spool') sfx('spool', r.x, r.y + 0.6, r.z, kit.turbo.lag);
  else if (heard === 'blow') {
    c.blown = 0;
    c.pops++;
    sfx('blowoff', r.x, r.y + 0.6, r.z, 0.6 + kit.turbo.power * 0.3);
  }

  /* the gearbox changes itself */
  const last = kit.gears.length - 1;
  c.shift = Math.max(0, c.shift - dt);
  if (r.speed < -0.3) c.gear = -1;
  else {
    if (c.gear < 0) c.gear = 0;
    if (c.shift <= 0) {
      if (c.gear < last && v > kit.gears[c.gear] * max * 0.985) {
        c.gear++;
        c.shift = kit.shift;
        if (gas > 0) {
          c.pops++;
          sfx('gear', r.x, r.y + 0.6, r.z, 1);
        }
      } else if (c.gear > 0 && v < kit.gears[c.gear - 1] * max * DOWN) {
        // (more than one at once, stopping hard)
        while (c.gear > 0 && v < kit.gears[c.gear - 1] * max * DOWN) c.gear--;
        if (braking) sfx('gear', r.x, r.y + 0.6, r.z, 0.5);
      }
    }
  }
  const gearTop = c.gear < 0 ? 7 : kit.gears[c.gear] * max;
  // (off the clutch it's free to spin: standing with your foot down, or in the air)
  const wheels = Math.abs(r.speed) / gearTop;
  const free = drive ? Math.max(0, 0.55 - wheels) * gas : 0.35 * gas;
  const target = c.shift > 0 ? wheels * 0.82 : Math.min(1.06, Math.max(0.06, wheels + free + c.spin * 0.25));
  c.revs += (target - c.revs) * ease(c.shift > 0 ? 26 : 13, dt);
  // lifting off with the engine singing: a pop from the pipes
  if (c.gas > 0.5 && gas < 0.1 && c.revs > 0.72 && v > 12) {
    c.pops++;
    sfx('backfire', r.x, r.y + 0.3, r.z, c.revs);
  }
  c.gas = gas;

  if (!drive) {
    c.spin *= 1 - ease(4, dt);
    return;
  }
  const boost = 1 + (kit.turbo.power - 1) * c.turbo.spool;
  if (gas > 0 && r.speed > -0.3) {
    const on = c.shift > 0 ? 0.12 : 1;
    const asked = push(kit, max, Math.max(0, c.gear), v) * boost * on;
    const hold = kit.launch * (1 + 0.35 * (boost - 1));
    c.spin += (clamp((asked / hold - 1) * 1.4, 0, 1) - c.spin) * ease(9, dt);
    // (with the turbo on there's more to push the air aside with)
    const top = carTop(c, spec);
    const air = (v / top) ** 2 * push(kit, max, last, max) * boost;
    const a = Math.min(asked, hold) * gas - air;
    if (r.speed < top || a < 0) r.speed = Math.min(Math.max(top, r.speed), r.speed + Math.max(a, r.speed > top ? -10 : 0) * dt);
  } else c.spin *= 1 - ease(8, dt);
  if (gas === 0 && !braking && r.boost <= 0) r.speed -= Math.sign(r.speed) * Math.min(Math.abs(r.speed), (COAST + drag(kit, max, v) * 0.55) * dt);
}

/** The most a car can be turned at a speed, rad/s: as the steering allows
    going slowly, as the tyres allow going fast */
export function carTurn(spec: Spec, v: number): number {
  const [g, more] = spec.car!.grip;
  return Math.min(spec.turn * Math.min(1, v / 5), (g + more * v) / Math.max(1, v));
}

/** How much tighter than the tyres would hold it a drift can go */
const DRIFT_HOLD = 1.22;

/** The yaw rate a car's steered to: `line` is a drift's (drive.ts), 0 when it isn't in one */
export function carYaw(r: RideState, c: CarState, spec: Spec, line: number): number {
  const v = Math.abs(r.speed);
  const most = carTurn(spec, v);
  if (r.drift) {
    const free = spec.turn * spec.driftTurn * line;
    return r.drift * Math.min(free, (most * DRIFT_HOLD * line) / 0.9);
  }
  // braking puts the weight on the front wheels, and it turns in; hard on
  // the throttle it pushes on a little, unless the tail's coming round
  const weight = 1 + clamp(-c.gain * 0.006, -0.05, 0.14) + 0.5 * Math.abs(r.slide);
  return r.steer * most * weight * (r.speed < 0 ? -1 : 1);
}

/** How far the tail hangs out: in a drift, as `drifting` (drive.ts) but by
    the car's own measure; otherwise by itself, turning hard under power */
export function carSlide(r: RideState, c: CarState, spec: Spec, drifting: number): number {
  const kit = spec.car!;
  if (r.drift) return drifting * kit.angle;
  const v = Math.abs(r.speed);
  if (v < 5 || r.speed < 0) return 0;
  // (hard on the brakes, it wags too)
  const greedy = Math.max(c.gas * (0.35 + 0.65 * Math.min(1, push(kit, spec.maxSpeed, Math.max(0, c.gear), v) / kit.launch) + 0.4 * c.turbo.spool), r.braking ? 0.55 : 0.15);
  return r.steer * Math.abs(r.steer) * kit.loose * Math.min(1.35, greedy) * Math.min(1, (v - 5) / 8);
}

/** The body on its springs for a frame, `was` its speed before */
export function stepSprings(r: RideState, c: CarState, spec: Spec, was: number, dt: number) {
  const kit = spec.car!;
  // (a crash isn't acceleration: it's a jolt, and `bump` shakes the camera)
  const gained = clamp((r.speed - was) / dt, -45, 30);
  c.gain += (gained - c.gain) * ease(14, dt);
  const back = r.airborne ? 0.02 : clamp(c.gain * kit.squat, -0.075, 0.06);
  const over = r.airborne ? 0 : clamp(((r.yawRate * r.speed) / 9.8) * kit.roll, -0.11, 0.11);
  // a spring and a damper each, a little under critical so it settles with one nod
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    c.squatV += ((back - c.squat) * 150 - c.squatV * 15) * h;
    c.squat += c.squatV * h;
    c.rollV += ((over - c.roll) * 130 - c.rollV * 14) * h;
    c.roll += c.rollV * h;
  }
}
