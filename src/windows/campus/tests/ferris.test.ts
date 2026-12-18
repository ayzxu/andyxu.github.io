import { beforeEach, describe, expect, it } from 'vitest';
import { WHEEL, wheelPoint } from '../carnival';
import {
  BENCH_BACK,
  CAR_EYES,
  CAR_HIPS,
  CAR_FLOOR,
  HURRY_SPEED,
  IDLE_SPEED,
  NEAR_WHEEL,
  RIDE_SPEED,
  STEP_TIME,
  TOP_HOLD,
  aboard,
  axleHeight,
  bottomAngle,
  carAngle,
  deckHeight,
  eyeHeight,
  facingFor,
  inCar,
  leaveFerris,
  nearWheel,
  pinOf,
  resetWheel,
  riderPose,
  rideWords,
  seated,
  standSpot,
  startFerris,
  stepWheel,
  wheel,
  wheelLocal,
  wheelSolid,
  type FerrisPhase,
} from '../ferris';
import { groundAt, isFree, postAt, standAt } from '../world';

const TAU = Math.PI * 2;
const DT = 1 / 60;
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const atBottom = (k: number) => near(Math.sin(carAngle(k)), -1, 1e-6);

/** Run the wheel (stepping onto the deck at once) until the phase is `p`,
    or `max` seconds go by; how long it took */
function until(p: FerrisPhase | 'off', max = 200, ready = true): number {
  let t = 0;
  while (t < max) {
    if (wheel.ride && ready) wheel.ride.ready = true;
    if ((p === 'off' && !wheel.ride) || wheel.ride?.phase === p) return t;
    stepWheel(DT);
    t += DT;
  }
  throw new Error(`never got to ${p} (at ${wheel.ride?.phase ?? 'off'})`);
}

/** Somewhere you could stand by the wheel, on side +1 or −1 */
const by = (side: 1 | -1) => wheelPoint(side * 4.5, 0.8);

beforeEach(() => {
  resetWheel();
  wheel.angle = 0.37;
});

describe('the Ferris wheel on its own', () => {
  it('turns a lap a minute, every car hanging under its pin', () => {
    const start = wheel.angle;
    for (let i = 0; i < 60 * 60; i++) stepWheel(DT);
    expect(wheel.angle - start).toBeCloseTo(TAU, 2);
    expect(wheel.speed).toBeCloseTo(IDLE_SPEED, 6);
    // (leaning out a hair as they go round, as a hung car does)
    for (const s of wheel.swing) expect(Math.abs(s)).toBeLessThan(0.02);
  });

  it('puts the cars on its rim, the lowest just over the deck', () => {
    const k = 3;
    wheel.angle = bottomAngle(k);
    const p = pinOf(k);
    const [x, z] = wheelPoint(0, 0);
    expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(1e-6);
    expect(p.y).toBeCloseTo(axleHeight() - WHEEL.radius, 6);
    // the car's floor a little above the lawn, at the deck (half a metre)
    const floor = p.y - CAR_FLOOR - groundAt(WHEEL.x, WHEEL.z);
    expect(floor).toBeGreaterThan(0.4);
    expect(floor).toBeLessThan(0.8);
  });
});

describe('riding it', () => {
  it('is for someone by the wheel, and one ride at a time', () => {
    expect(startFerris(WHEEL.x + NEAR_WHEEL + 1, WHEEL.z)).toBe(false);
    expect(nearWheel(...by(1))).toBe(true);
    expect(startFerris(...by(1))).toBe(true);
    expect(startFerris(...by(1))).toBe(false);
    expect(aboard()).toBe(true);
    expect(seated()).toBe(false);
  });

  it('brings the next car down to the deck without going back, and waits for you', () => {
    const was = wheel.angle;
    startFerris(...by(-1));
    const r = wheel.ride!;
    expect(r.side).toBe(-1);
    expect(r.base).toBeGreaterThan(was);
    // the next car round: never more than a car's gap and the braking away
    expect(r.base - was).toBeLessThan(TAU / WHEEL.cars + 0.2);
    // not on the deck yet: the car comes down and waits
    let lowest = was;
    for (let i = 0; i < 60 * 12; i++) {
      stepWheel(DT);
      lowest = Math.min(lowest, wheel.angle);
    }
    expect(atBottom(r.car)).toBe(true);
    expect(lowest).toBeGreaterThanOrEqual(was);
    expect(r.phase).toBe('call');
    expect(wheel.speed).toBe(0);
    r.ready = true;
    stepWheel(DT);
    expect(r.phase).toBe('board');
  });

  it('takes you to the top and holds you there, then round past the deck and back to it', () => {
    startFerris(...by(1));
    const r = wheel.ride!;
    until('ride');
    const up = until('top', 60);
    expect(near(Math.sin(carAngle(r.car)), 1, 1e-6)).toBe(true);
    // half a lap at the ride's pace, and speeding up and slowing
    expect(up).toBeGreaterThan(Math.PI / RIDE_SPEED);
    expect(up).toBeLessThan(Math.PI / RIDE_SPEED + 6);
    // held, the eyes some twenty metres over the lawn
    expect(eyeHeight(r)).toBeGreaterThan(19);
    expect(eyeHeight(r)).toBeLessThan(23);
    const held = until('ride', 30);
    expect(held).toBeCloseTo(TOP_HOLD, 1);
    // round past the deck without stopping, and back to it
    let passed = false;
    let t = 0;
    while (r.phase === 'ride') {
      stepWheel(DT);
      t += DT;
      if (Math.sin(carAngle(r.car)) < -0.999 && r.phase === 'ride') passed = true;
    }
    expect(passed).toBe(true);
    expect(r.phase).toBe('leave');
    expect(atBottom(r.car)).toBe(true);
    expect(wheel.angle - r.base).toBeCloseTo(2 * TAU, 6);
    expect(t).toBeLessThan((3 * Math.PI) / RIDE_SPEED + 8);
    // a moment to step out, then it's yours no more, and turning on its own again
    expect(until('off', 5)).toBeCloseTo(STEP_TIME, 1);
    for (let i = 0; i < 600; i++) stepWheel(DT);
    expect(wheel.speed).toBeCloseTo(IDLE_SPEED, 6);
  });

  it('never goes faster, or speeds up or slows harder, than it should', () => {
    startFerris(...by(1));
    let last = wheel.speed;
    let worst = 0;
    let fastest = 0;
    for (let t = 0; t < 120 && wheel.ride; t += DT) {
      wheel.ride.ready = true;
      stepWheel(DT);
      // (a stop on the mark drops the last crawl at once)
      if (wheel.speed !== 0) worst = Math.max(worst, Math.abs(wheel.speed - last) / DT);
      fastest = Math.max(fastest, Math.abs(wheel.speed));
      last = wheel.speed;
    }
    expect(fastest).toBeLessThanOrEqual(RIDE_SPEED + 1e-9);
    expect(worst).toBeLessThan(0.1);
  });

  it('rocks the cars when it stops, and they settle', () => {
    startFerris(...by(1));
    until('top', 60);
    let most = 0;
    for (let i = 0; i < 60 * 3; i++) {
      stepWheel(DT);
      most = Math.max(most, Math.abs(wheel.swing[wheel.ride!.car]));
    }
    expect(most).toBeGreaterThan(0.005);
    expect(most).toBeLessThan(0.4);
    for (let i = 0; i < 60 * 30; i++) stepWheel(DT);
    for (const s of wheel.swing) expect(Number.isFinite(s)).toBe(true);
  });

  it('takes you down the short way, quicker, if you ask to get off', () => {
    startFerris(...by(1));
    const r = wheel.ride!;
    until('ride');
    // a quarter of the way round: down the way you came
    while (wheel.angle - r.base < Math.PI / 2) stepWheel(DT);
    leaveFerris();
    expect(r.phase).toBe('down');
    expect(r.target).toBe(r.base);
    expect(rideWords(r)).toBe('Taking you down');
    let fastest = 0;
    let t = 0;
    while (r.phase === 'down') {
      stepWheel(DT);
      t += DT;
      fastest = Math.max(fastest, Math.abs(wheel.speed));
    }
    expect(fastest).toBeLessThanOrEqual(HURRY_SPEED + 1e-9);
    expect(t).toBeLessThan(15);
    expect(r.phase).toBe('leave');
    expect(atBottom(r.car)).toBe(true);
    // asking again changes nothing now
    leaveFerris();
    expect(r.phase).toBe('leave');
  });

  it('lets you walk away before you are in, or step back out', () => {
    startFerris(...by(1));
    leaveFerris();
    expect(aboard()).toBe(false);
    startFerris(...by(1));
    until('board');
    leaveFerris();
    expect(wheel.ride!.phase).toBe('leave');
    expect(until('off', 3)).toBeLessThanOrEqual(STEP_TIME + DT);
  });
});

describe('your seat', () => {
  it('faces out along the axle, the way you came', () => {
    for (const side of [1, -1] as const) {
      const f = facingFor(side);
      const [sx, sz] = wheelPoint(side * 5, 0);
      // facing f, ahead is (−sin f, −cos f)
      const ahead = [WHEEL.x - Math.sin(f) * 5, WHEEL.z - Math.cos(f) * 5];
      expect(Math.hypot(ahead[0] - sx, ahead[1] - sz)).toBeLessThan(1e-6);
    }
  });

  it('is inside the car, eyes clear of its roof and walls, as it swings', () => {
    wheel.angle = bottomAngle(5);
    for (const sw of [0, 0.3, -0.3]) {
      wheel.swing[5] = sw;
      const pin = pinOf(5);
      const eye = inCar(5, -0.2, CAR_EYES);
      const d = Math.hypot(eye.x - pin.x, eye.y - pin.y, eye.z - pin.z);
      expect(d).toBeCloseTo(Math.hypot(0.2, CAR_EYES), 6);
      // the swing tips the car across the wheel, never along the axle
      const [lx] = wheelLocal(eye.x, eye.z);
      const [px] = wheelLocal(pin.x, pin.z);
      expect(lx - px).toBeCloseTo(-0.2, 6);
    }
  });

  it('has room to stand on the deck by the car, either side, out of the legs', () => {
    for (const side of [1, -1] as const) {
      const { x, z } = standSpot(side);
      const [lx, lz] = wheelLocal(x, z);
      expect(Math.sign(lx)).toBe(side);
      expect(Math.abs(lz)).toBeLessThan(1e-6);
      // up on the deck, a step off the lawn
      const deck = deckHeight();
      expect(standAt(x, z, groundAt(x, z)).y).toBeCloseTo(deck, 6);
      expect(deck - groundAt(x, z)).toBeGreaterThan(0.3);
      expect(postAt(x, z, 0.38, deck)).toBeFalsy();
      expect(isFree(x, z, 0.38, deck)).toBe(true);
      expect(nearWheel(x, z)).toBe(true);
    }
  });

  it('walks you in, sits you down facing out, and walks you back out onto the deck', () => {
    startFerris(WHEEL.x + 2, WHEEL.z + 1);
    const r = wheel.ride!;
    r.ready = true;
    expect(riderPose(r)).toBeNull();
    until('board', 120);
    const spot = standSpot(r.side);
    const first = riderPose(r)!;
    expect(first.sitting).toBe(false);
    expect(Math.hypot(first.x - spot.x, first.z - spot.z)).toBeLessThan(0.05);
    expect(first.y).toBeCloseTo(deckHeight(), 1);
    // all the way in: on the bench, facing back out the way you came
    until('ride', 5);
    const sat = riderPose(r)!;
    expect(sat.sitting).toBe(true);
    const seat = inCar(r.car, -r.side * BENCH_BACK, CAR_HIPS);
    expect(Math.hypot(sat.x - seat.x, sat.y - seat.y, sat.z - seat.z)).toBeLessThan(0.05);
    expect(Math.abs(Math.atan2(Math.sin(sat.facing - facingFor(r.side)), Math.cos(sat.facing - facingFor(r.side))))).toBeLessThan(1e-6);
    // and your eyes over your hips, in the car
    expect(sat.eye.y - sat.y).toBeGreaterThan(0.6);
    expect(sat.eye.y).toBeLessThan(pinOf(r.car).y);
    // never further from the deck than the car is, getting in
    leaveFerris();
    until('leave', 30);
    let last = riderPose(r)!;
    while (wheel.ride) {
      last = riderPose(wheel.ride)!;
      stepWheel(DT);
    }
    expect(last.sitting).toBe(false);
    expect(Math.hypot(last.x - spot.x, last.z - spot.z)).toBeLessThan(0.1);
  });

  it('keeps the camera out of the other cars and the hub, but not out of your own car', () => {
    const k = 3;
    const pin = pinOf(k);
    const mid = inCar(k, 0, 1.2);
    expect(wheelSolid(mid.x, mid.y, mid.z)).toBe(true);
    expect(wheelSolid(mid.x, mid.y, mid.z, k)).toBe(false);
    expect(wheelSolid(WHEEL.x, axleHeight(), WHEEL.z)).toBe(true);
    // the open air between the spokes, and out beside the wheel
    const [ox, oz] = wheelPoint(6, 0);
    expect(wheelSolid(ox, pin.y, oz)).toBe(false);
    const [ix, iz] = wheelPoint(0, 4.5);
    expect(wheelSolid(ix, axleHeight() + 1, iz)).toBe(false);
  });
});
