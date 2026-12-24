import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { carFromRide, carSpec, carToTake, jack, leaveCar, resetJack, stepLeft, syncJack, takeCar, REACH, TAKE_SPEED } from '../carjack';
import { BUS, CAR_TYPES, carAt, cars, driveCars, newCar, placeCar, type Car } from '../trafficSim';
import { Act, people, populate } from '../crowdSim';
import { along, stepRide } from '../drive';
import { initialPlayer, type PlayerState } from '../runner';
import { network, pointOn } from '../routes';
import { clearOfBuildings, groundAt, isFree } from '../world';
import { restoreRandom, seedRandom } from './seeded';

const DT = 1 / 60;
const go = { throttle: 1, brake: 0, steer: 0, drift: false };

/** A long, straight, open stretch of road: where it starts and the way along it */
function straightRoad(): { x: number; z: number; ux: number; uz: number } {
  const net = network(true);
  for (const r of net.routes) {
    if (r.half < 4 || r.bridge) continue;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, az] = r.pts[i];
      const [bx, bz] = r.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 70) continue;
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      let open = true;
      for (let d = 0; d <= len && open; d += 2) {
        const px = ax + ux * d;
        const pz = az + uz * d;
        open = isFree(px, pz, 2.4, groundAt(px, pz), 1.4);
      }
      if (open) return { x: ax + ux * 8, z: az + uz * 8, ux, uz };
    }
  }
  throw new Error('no straight road');
}

/** A car stopped on that road, facing along it, alone on the roads */
function carOnRoad(type = 0): Car {
  const road = straightRoad();
  const net = network(true);
  const c = newCar();
  placeCar(c, net, 0, 0);
  Object.assign(c, { type, x: road.x, z: road.z, yaw: Math.atan2(road.ux, road.uz), speed: 0, pitch: 0 });
  cars.push(c);
  return c;
}

/** You on foot, standing beside a car's driver's door */
function besideDoor(c: Car, gap = 0.6): PlayerState {
  const s = initialPlayer();
  const t = CAR_TYPES[c.type];
  const left = { x: Math.cos(c.yaw), z: -Math.sin(c.yaw) };
  s.x = c.x + left.x * (t.wid / 2 + gap);
  s.z = c.z + left.z * (t.wid / 2 + gap);
  s.y = c.y;
  return s;
}

beforeEach(() => {
  cars.length = 0;
  resetJack();
});
afterEach(() => {
  cars.length = 0;
  people.length = 0;
  resetJack();
  restoreRandom();
});

describe('how a taken car drives', () => {
  it('is covered nose to tail by its footprint, for every type', () => {
    for (let type = 0; type < CAR_TYPES.length; type++) {
      const t = CAR_TYPES[type];
      const spec = carSpec(type);
      const [noseA, noseR] = spec.footprint[0];
      const [tailA, tailR] = spec.footprint[spec.footprint.length - 1];
      expect(noseA + noseR).toBeCloseTo(t.len / 2, 5);
      expect(tailA - tailR).toBeCloseTo(-t.len / 2, 5);
      // no gaps between the circles
      for (let i = 1; i < spec.footprint.length; i++) expect(spec.footprint[i - 1][0] - spec.footprint[i][0]).toBeLessThanOrEqual(2 * t.wid / 2 + 1e-9);
      expect(spec.radius).toBeCloseTo(t.wid / 2, 5);
    }
  });

  it('makes a bus slower to get going and wider in its turns than a hatchback', () => {
    const bus = carSpec(BUS);
    const hatch = carSpec(1);
    expect(bus.maxSpeed).toBeLessThan(hatch.maxSpeed);
    expect(bus.accel).toBeLessThan(hatch.accel);
    expect(bus.turn).toBeLessThan(hatch.turn);
  });
});

describe('which car you can take', () => {
  it('takes a stopped car you are standing beside', () => {
    const c = carOnRoad();
    expect(carToTake(besideDoor(c))).toBe(c);
  });

  it('not one out of reach, or going too fast, or already yours', () => {
    const c = carOnRoad();
    expect(carToTake(besideDoor(c, REACH + 0.5))).toBeNull();
    c.speed = TAKE_SPEED + 1;
    expect(carToTake(besideDoor(c))).toBeNull();
    c.speed = 0;
    c.driven = true;
    expect(carToTake(besideDoor(c))).toBeNull();
  });
});

describe('taking a car', () => {
  it('throws its driver out in a tumble, and puts you at the wheel', () => {
    const c = carOnRoad();
    const s = besideDoor(c);
    populate(40, s.x, s.z);
    const bike = s.ride;
    takeCar(s, c);
    expect(s.mode).toBe('ride');
    expect(jack.car).toBe(c);
    expect(jack.bike).toBe(bike);
    expect(c.driven).toBe(true);
    // the ride is the car: where it is, pointing the way it does
    const f = along(s.ride.heading);
    expect(f.x).toBeCloseTo(Math.sin(c.yaw), 5);
    expect(f.z).toBeCloseTo(Math.cos(c.yaw), 5);
    expect(Math.hypot(s.ride.x - c.x, s.ride.z - c.z)).toBeLessThan(1e-6);
    // somebody is flying away from the driver's door, spinning
    const thrown = people.filter((w) => w.react === Act.Knocked);
    expect(thrown.length).toBe(1);
    const w = thrown[0];
    expect(Math.hypot(w.x - c.x, w.z - c.z)).toBeLessThan(CAR_TYPES[c.type].len);
    expect(w.hop).toBeGreaterThan(0);
    expect(w.vy).toBeGreaterThan(0);
    expect(Math.abs(w.spinRate)).toBeGreaterThan(3);
    const left = { x: Math.cos(c.yaw), z: -Math.sin(c.yaw) };
    expect(w.vx * left.x + w.vz * left.z).toBeGreaterThan(3);
  });

  it('drives off under the throttle, without bumping into itself, and the traffic leaves it alone', () => {
    const c = carOnRoad();
    const s = besideDoor(c);
    takeCar(s, c);
    const start = { x: c.x, z: c.z };
    for (let i = 0; i < 120; i++) {
      stepRide(s.ride, jack.spec!, go, DT, jack.car);
      syncJack(s, DT);
      driveCars(DT, []);
    }
    expect(s.ride.speed).toBeGreaterThan(8);
    expect(Math.hypot(c.x - start.x, c.z - start.z)).toBeGreaterThan(8);
    expect(c.x).toBe(s.ride.x);
    expect(c.z).toBe(s.ride.z);
    // others still run into it
    expect(carAt(c.x, c.z, 0.3, c.y)).toBe(c);
    expect(carAt(c.x, c.z, 0.3, c.y, c)).toBeNull();
  });

  it('drives off even if it was knocked up against a wall, or into one', () => {
    const net = network(true);
    seedRandom(3);
    let [against, inside] = [0, 0];
    for (let k = 0; k < 4000 && (against < 5 || inside < 5); k++) {
      cars.length = 0;
      resetJack();
      const c = newCar();
      const route = Math.floor(Math.random() * net.routes.length);
      placeCar(c, net, route, Math.random() * net.routes[route].cum[net.routes[route].cum.length - 1]);
      const half = CAR_TYPES[c.type].wid / 2;
      const [lx, lz] = [Math.cos(c.yaw), -Math.sin(c.yaw)];
      const clear = (r: number) => clearOfBuildings(c.x, c.z, r, c.y);
      if (!clear(half + 0.4)) continue;
      // over to a wall beside the road, if there's one near: just into it (as a shunt can leave one), or well in
      const deep = k % 2 === 1;
      let d = 0;
      for (; d < 7 && clear(half); d += 0.1) Object.assign(c, { x: c.x + lx * 0.1, z: c.z + lz * 0.1 });
      if (d >= 7) continue;
      const you = [c.x - lx * (half + 0.6), c.z - lz * (half + 0.6)];
      if (!isFree(you[0], you[1], 0.38, c.y, 0.26)) continue;
      if (deep) Object.assign(c, { x: c.x + lx * (half + 0.3), z: c.z + lz * (half + 0.3) });
      if (deep && clear(0)) continue;
      if (deep) inside++;
      else against++;
      Object.assign(c, { speed: 0, parked: true });
      cars.push(c);
      const s = initialPlayer();
      Object.assign(s, { x: you[0], z: you[1], y: c.y });
      const [x, z] = [c.x, c.z];
      takeCar(s, c);
      // out of it, and no further than it has to be
      expect(clearOfBuildings(s.ride.x, s.ride.z, half, s.ride.y), `car ${k}`).toBe(true);
      expect(Math.hypot(s.ride.x - x, s.ride.z - z)).toBeLessThan(deep ? 8 : 2.5);
      // and one way or the other, it goes
      let far = 0;
      for (const way of [1, 0]) {
        const from = [s.ride.x, s.ride.z];
        for (let t = 0; t < 2.5; t += DT) {
          stepRide(s.ride, jack.spec!, { ...go, throttle: way, brake: 1 - way }, DT, jack.car);
          far = Math.max(far, Math.hypot(s.ride.x - from[0], s.ride.z - from[1]));
        }
      }
      expect(far, `car ${k}`).toBeGreaterThan(2);
    }
    expect(against).toBeGreaterThanOrEqual(5);
    expect(inside).toBeGreaterThanOrEqual(5);
  });

  it('lets you get out beside it, with your ride back, and the car rolls to a stop and stays put', () => {
    const c = carOnRoad();
    const s = besideDoor(c);
    const bike = s.ride;
    takeCar(s, c);
    for (let i = 0; i < 90; i++) {
      stepRide(s.ride, jack.spec!, go, DT, jack.car);
      syncJack(s, DT);
    }
    leaveCar(s);
    expect(s.mode).toBe('walk');
    expect(s.ride).toBe(bike);
    expect(jack.car).toBeNull();
    expect(c.driven).toBe(false);
    expect(c.parked).toBe(true);
    // you're outside it
    expect(carAt(s.x, s.z, 0.3, s.y)).not.toBe(c);
    // it rolls on a bit, then stops, and the traffic doesn't drive it away
    for (let i = 0; i < 300; i++) {
      stepLeft(DT);
      syncJack(s, DT);
      driveCars(DT, []);
    }
    expect(c.speed).toBe(0);
    const at = { x: c.x, z: c.z };
    for (let i = 0; i < 60; i++) driveCars(DT, []);
    expect(c.x).toBe(at.x);
    expect(c.z).toBe(at.z);
    // and you can walk up to it and get back in (nobody's at the wheel to throw out)
    const there = besideDoor(c);
    Object.assign(s, { x: there.x, z: there.z, y: there.y });
    populate(20, s.x, s.z);
    expect(carToTake(s)).toBe(c);
    takeCar(s, c);
    expect(people.some((w) => w.react === Act.Knocked)).toBe(false);
    expect(jack.car).toBe(c);
  });

  it('goes back to the traffic when moved off and recycled', () => {
    const c = carOnRoad();
    const s = besideDoor(c);
    takeCar(s, c);
    leaveCar(s);
    // brought back somewhere else as an ordinary car
    const net = network(true);
    placeCar(c, net, 0, 10);
    expect(c.parked).toBe(false);
    expect(c.driven).toBe(false);
    syncJack(s, DT);
    expect(jack.left).toBeNull();
  });
});

describe('copying the ride to the car', () => {
  it('turns the body with the drift, and leans it out of the turn', () => {
    const c = carOnRoad();
    const spec = carSpec(0);
    const s = besideDoor(c);
    takeCar(s, c);
    const r = s.ride;
    r.slide = 0.3;
    r.lean = 0.05;
    carFromRide(c, r, spec, DT);
    expect(c.yaw).toBeCloseTo(r.heading + 0.3 + Math.PI, 6);
    expect(c.lean).toBeCloseTo(-0.05, 6);
    // a point on the route, to make sure the network's still sane after
    expect(pointOn(network(true).routes[0], 0)).toBeTruthy();
  });
});
