import { afterEach, describe, expect, it } from 'vitest';
import { BOARD_TIME, boardingAt, dismount, mount, popScale, startBoarding } from '../drive';
import { jack, leaveCar, resetJack, takeCar } from '../carjack';
import { CAR_TYPES, carAt, newCar } from '../trafficSim';
import { initialPlayer } from '../runner';
import { specFor, type Garage } from '../vehicle';
import { PITCHES, groundAt } from '../world';

const SPORT: Garage = { body: 'sport', wheels: 'standard', paint: 'cmu' };

/** Stood in the middle of Gesling's gridiron: level, nothing in the way */
function onTheField() {
  const g = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - 213.8, p.z - 1.4) < 2)!;
  const s = initialPlayer();
  Object.assign(s, { x: g.x, z: g.z, y: groundAt(g.x, g.z), facing: 0.7 });
  return s;
}

afterEach(() => resetJack());

describe('getting on the ride', () => {
  it('calls the ride up under you when it is not beside you, and hops you onto it', () => {
    const s = onTheField();
    Object.assign(s.ride, { x: s.x + 40, z: s.z });
    const from = [s.x, s.y, s.z];
    mount(s, specFor(SPORT));
    expect(s.mode).toBe('ride');
    expect(Math.hypot(s.ride.x - from[0], s.ride.z - from[2])).toBeLessThan(2.5);
    expect(s.ride.heading).toBe(0.7);
    expect(s.boarding).toMatchObject({ t: 0, T: BOARD_TIME, from, facing: 0.7, spawned: true });
  });

  it('hops onto a ride stood right beside you where it is', () => {
    const s = onTheField();
    Object.assign(s.ride, { x: s.x + 1.5, z: s.z, y: s.y });
    mount(s, specFor(SPORT));
    expect(s.ride.x).toBe(s.boarding!.from[0] + 1.5);
    expect(s.boarding!.spawned).toBe(false);
  });

  it('carries the hips from standing height, up over the line, down onto the seat', () => {
    const s = onTheField();
    const b = startBoarding(s, true);
    const seat = [s.x + 1, s.y + 0.8, s.z - 0.5] as const;
    expect(boardingAt(b, ...seat)).toEqual([s.x, s.y + 0.95, s.z, 0]);
    b.t = b.T / 2;
    const [, y, , k] = boardingAt(b, ...seat);
    expect(k).toBeCloseTo(0.5);
    expect(y).toBeGreaterThan(s.y + 0.95 + 0.3);
    b.t = b.T * 3;
    const end = boardingAt(b, ...seat);
    expect(end[0]).toBeCloseTo(seat[0]);
    expect(end[1]).toBeCloseTo(seat[1]);
    expect(end[2]).toBeCloseTo(seat[2]);
    expect(end[3]).toBe(1);
  });

  it('pops the ride up from nothing, past full size, and back to it', () => {
    expect(popScale(0)).toBeCloseTo(0);
    let peak = 0;
    for (let t = 0; t <= 0.4; t += 0.01) peak = Math.max(peak, popScale(t));
    expect(peak).toBeGreaterThan(1.03);
    expect(peak).toBeLessThan(1.2);
    expect(popScale(0.4)).toBe(1);
    expect(popScale(9)).toBe(1);
  });
});

describe('getting off the ride', () => {
  it('jumps you off to the side, in the air, with some of its speed', () => {
    const s = onTheField();
    mount(s, specFor(SPORT));
    const r = s.ride;
    r.speed = 10;
    dismount(s, true);
    expect(s.mode).toBe('walk');
    expect(s.boarding).toBeNull();
    expect(s.airborne).toBe(true);
    expect(s.vy).toBeGreaterThan(4);
    expect([s.x, s.z]).toEqual([r.x, r.z]);
    // out to the left of the way it points, and along with it
    const left = { x: -Math.cos(r.heading), z: Math.sin(r.heading) };
    const ahead = { x: -Math.sin(r.heading), z: -Math.cos(r.heading) };
    expect(s.vx * left.x + s.vz * left.z).toBeCloseTo(3.4);
    expect(s.vx * ahead.x + s.vz * ahead.z).toBeCloseTo(3.5);
    expect(r.held).toBe(false);
  });

  it('stands you beside it at once when not asked to jump (the garage, a tour)', () => {
    const s = onTheField();
    mount(s, specFor(SPORT));
    dismount(s);
    expect(s.airborne).toBe(false);
    expect(s.vy).toBe(0);
    expect(Math.hypot(s.x - s.ride.x, s.z - s.ride.z)).toBeGreaterThan(0.9);
    expect(s.boarding).toBeNull();
  });
});

describe('a car you took', () => {
  const parkedBeside = (s: ReturnType<typeof onTheField>) => {
    const c = newCar();
    Object.assign(c, { x: s.x + CAR_TYPES[c.type].wid / 2 + 0.8, z: s.z, y: s.y, yaw: 0, speed: 0, parked: true });
    return c;
  };

  it('is got into with a hop from where you stood', () => {
    const s = onTheField();
    const from = [s.x, s.y, s.z];
    takeCar(s, parkedBeside(s));
    expect(s.boarding).toMatchObject({ from, spawned: false });
  });

  it('is jumped out of: clear of it, in the air, moving away', () => {
    const s = onTheField();
    const c = parkedBeside(s);
    takeCar(s, c);
    leaveCar(s, true);
    expect(s.mode).toBe('walk');
    expect(jack.car).toBeNull();
    expect(s.boarding).toBeNull();
    expect(s.airborne).toBe(true);
    expect(s.vy).toBeGreaterThan(4);
    expect(carAt(s.x, s.z, 0.3, s.y)).not.toBe(c);
    expect(s.vx * (s.x - c.x) + s.vz * (s.z - c.z)).toBeGreaterThan(0);
  });
});
