import { afterEach, describe, expect, it } from 'vitest';
import { BOARD_TIME, DROP_TIME, RUN_DROP, along, boardingAt, dismount, mount, popScale, startBoarding, stepRide } from '../drive';
import { jack, leaveCar, resetJack, takeCar } from '../carjack';
import { CAR_TYPES, carAt, newCar } from '../trafficSim';
import { initialPlayer } from '../runner';
import { specFor, type Garage } from '../vehicle';
import { PITCHES, groundAt } from '../world';

const SPORT: Garage = { body: 'sport', wheels: 'standard', paint: 'cmu' };
const SKATE: Garage = { body: 'skate', wheels: 'standard', paint: 'cmu' };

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

describe('dropping the skateboard at a run', () => {
  it('throws it down under you and keeps your speed and your direction', () => {
    const s = onTheField();
    // running north-east at 6 m/s, looking somewhere else
    const dir = along(-0.8);
    Object.assign(s, { vx: dir.x * 6, vz: dir.z * 6, facing: 2 });
    const from = [s.x, s.y, s.z];
    mount(s, specFor(SKATE));
    expect(s.mode).toBe('ride');
    expect([s.ride.x, s.ride.z]).toEqual([from[0], from[2]]);
    expect(s.ride.heading).toBeCloseTo(-0.8);
    expect(s.ride.speed).toBeCloseTo(6);
    expect(s.ride.airborne).toBe(false);
    // on it in half the time of a hop, and the board appears under you
    expect(s.boarding).toMatchObject({ T: DROP_TIME, spawned: true });
    expect(DROP_TIME).toBeLessThan(BOARD_TIME * 0.6);
    // …and it rolls on, hands off, the way you were running
    const spec = specFor(SKATE);
    for (let t = 0; t < 1; t += 1 / 60) stepRide(s.ride, spec, { throttle: 0, brake: 0, steer: 0, drift: false }, 1 / 60);
    const gone = [s.ride.x - from[0], s.ride.z - from[2]];
    expect(Math.hypot(gone[0], gone[1])).toBeGreaterThan(4.5);
    expect((gone[0] * dir.x + gone[1] * dir.z) / Math.hypot(gone[0], gone[1])).toBeGreaterThan(0.98);
  });

  it('never rolls faster than the board can', () => {
    const s = onTheField();
    Object.assign(s, { vx: 0, vz: -40 });
    mount(s, specFor(SKATE));
    expect(s.ride.speed).toBe(specFor(SKATE).maxSpeed);
  });

  it('gets on the ordinary way from a standstill or a stroll, and on anything that is not a skateboard', () => {
    const still = onTheField();
    mount(still, specFor(SKATE));
    expect(still.ride.speed).toBe(0);
    expect(still.boarding!.T).toBe(BOARD_TIME);
    const stroll = onTheField();
    Object.assign(stroll, { vx: RUN_DROP * 0.9, vz: 0 });
    mount(stroll, specFor(SKATE));
    expect(stroll.ride.speed).toBe(0);
    const bike = onTheField();
    Object.assign(bike, { vx: 6, vz: 0 });
    mount(bike, specFor(SPORT));
    expect(bike.ride.speed).toBe(0);
    expect(bike.boarding!.T).toBe(BOARD_TIME);
  });

  it('drops it under you in the air too: you come down on it and roll away', () => {
    const s = onTheField();
    const ground = s.y;
    Object.assign(s, { y: ground + 1.2, vy: 2, airborne: true, vx: 5, vz: 0 });
    mount(s, specFor(SKATE));
    expect(s.ride.airborne).toBe(true);
    expect(s.ride.y).toBeCloseTo(ground + 1.2);
    expect(s.ride.vy).toBe(2);
    const spec = specFor(SKATE);
    let landed = false;
    for (let t = 0; t < 2 && !landed; t += 1 / 60) {
      stepRide(s.ride, spec, { throttle: 0, brake: 0, steer: 0, drift: false }, 1 / 60);
      landed = !s.ride.airborne;
    }
    expect(landed).toBe(true);
    expect(s.ride.y).toBeLessThan(ground + 0.3);
    // on its wheels and still rolling: not a bail
    expect(s.ride.skate.call?.bail ?? false).toBe(false);
    expect(s.ride.speed).toBeGreaterThan(3.5);
  });
});
