import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { along, dismount, initialRide, mount, stepRide, type RideInput, type RideState } from '../drive';
import { carTurn, initialCar, stepEngine } from '../carDrive';
import { inPark } from '../skatepark';
import { CAR_BODIES, CAR_SIZE, flatOut, sportsSpec, type CarBody } from '../sportsCars';
import { ENTER_TIME, carSpot, enterCar, fits, sideOf } from '../carPark';
import { DEFAULT_GARAGE, WHEEL_LABEL, barsFor, specFor, type Garage, type Spec, type Wheels } from '../vehicle';
import { CAR_TYPES, RARE, SPORTS, carAt, cars, driveCars, newCar, placeCar, sportsBody, type Car } from '../trafficSim';
import { carSpec, carToTake, jack, leaveCar, resetJack, stepLeft, syncJack, takeCar } from '../carjack';
import { Act, blank, people, populate } from '../crowdSim';
import { LAMPS, LANDMARKS, PITCHES, clearOfBuildings, groundAt, isFree, postAt } from '../world';
import { initialPlayer, parkBeside } from '../runner';
import { network, pointOn } from '../routes';
import { leaveTrial, pointAt, sectionAt, startTrial, stepTrial, trial, trialInput } from '../trialState';
import { BUGGY } from '../vehicle';

/* The sports cars: as fast as they say and different from each other, held
   to what their tyres can do, never through anything however fast or
   however slowly the screen's drawn, got into and out of, kept in the
   garage and off the buggies' course. */

const go: RideInput = { throttle: 1, brake: 0, steer: 0, drift: false };
const boost: RideInput = { ...go, turbo: true };
const FPS = [20, 30, 60, 120];

/** Gesling's gridiron: level, and nothing on it */
const field = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - 213.8, p.z - 1.4) < 2)!;
const fieldWay = Math.atan2(-field.ux, -field.uz);

function onField(spec: Spec, back = 40, speed = 0): RideState {
  const r = initialRide(field.x - field.ux * back, field.z - field.uz * back, fieldWay);
  r.car = initialCar();
  r.speed = speed;
  // (in the gear it would be in)
  stepEngine(r, r.car, spec, 0, false, false, false, 1e-4);
  while (r.car.gear < spec.car!.gears.length - 1 && speed > spec.car!.gears[r.car.gear] * spec.maxSpeed) r.car.gear++;
  r.speed = speed;
  return r;
}

/** The engine alone, foot flat down for `t` seconds from standing */
function pull(b: CarBody, t: number, turbo: boolean, fps = 60): number {
  const spec = sportsSpec(b);
  const r = initialRide(0, 0, 0);
  const c = (r.car = initialCar());
  for (let i = 0; i < t * fps; i++) {
    if (turbo) c.turbo.meter = 1;
    stepEngine(r, c, spec, 1, false, turbo, true, 1 / fps);
  }
  return r.speed;
}

beforeEach(() => {
  cars.length = 0;
  people.length = 0;
  resetJack();
});
afterEach(() => {
  cars.length = 0;
  people.length = 0;
  resetJack();
  vi.unstubAllGlobals();
});

describe('how fast they go', () => {
  it('leaves everything else on campus standing, and the Peregrine leaves the rest of them', () => {
    const bike = specFor({ body: 'sport', wheels: 'slick', paint: 'gold' }).maxSpeed;
    for (const b of CAR_BODIES) {
      const top = pull(b, 45, false);
      const flat = pull(b, 45, true);
      expect(top).toBeGreaterThan(sportsSpec(b).maxSpeed * 0.985);
      expect(top).toBeLessThanOrEqual(sportsSpec(b).maxSpeed + 0.01);
      expect(flat).toBeGreaterThan(flatOut(b) * 0.985);
      expect(top).toBeGreaterThan(bike * 1.8);
    }
    const tops = CAR_BODIES.map(flatOut);
    expect(Math.max(...tops)).toBe(flatOut('peregrine'));
    expect(new Set(tops).size).toBe(4);
  });

  it('pulls hard from the line, harder with the turbo, each its own way', () => {
    const to100 = (b: CarBody, turbo: boolean) => {
      let t = 0.5;
      while (pull(b, t, turbo) < 100 / 3.6 && t < 9) t += 0.05;
      return t;
    };
    for (const b of CAR_BODIES) {
      const plain = to100(b, false);
      expect(plain).toBeLessThan(3);
      expect(plain).toBeGreaterThan(1.2);
      expect(to100(b, true)).toBeLessThan(plain - 0.2);
    }
    // the Tanuki's turbo gives it the most over what it had
    const gain = (b: CarBody) => pull(b, 5, true) / pull(b, 5, false);
    for (const b of ['bessemer', 'razorbill', 'peregrine'] as const) expect(gain('tanuki')).toBeGreaterThan(gain(b));
  });

  it('goes up through the gears, letting go for a moment at each', () => {
    const spec = sportsSpec('bessemer');
    const r = initialRide(0, 0, 0);
    const c = (r.car = initialCar());
    const seen = [0];
    let least = 99;
    for (let i = 0; i < 60 * 25; i++) {
      const was = r.speed;
      stepEngine(r, c, spec, 1, false, false, true, 1 / 60);
      if (c.gear !== seen[seen.length - 1]) seen.push(c.gear);
      if (c.shift > 0.05 && r.speed < 40) least = Math.min(least, (r.speed - was) * 60);
    }
    expect(seen).toEqual([0, 1, 2, 3]);
    expect(least).toBeLessThan(2.5);
    expect(c.pops).toBe(3);
  });

  it('is the same at any frame rate', () => {
    for (const b of CAR_BODIES)
      for (const turbo of [false, true]) {
        const at = [30, 60, 120].map((fps) => pull(b, 6, turbo, fps));
        for (const v of at) expect(Math.abs(v - at[2]) / at[2]).toBeLessThan(0.02);
      }
    // and over the ground, turning and drifting
    const spec = sportsSpec('razorbill');
    const ends = [30, 60, 120].map((fps) => {
      const r = onField(spec, 40, 14);
      for (let i = 0; i < 2 * fps; i++) stepRide(r, spec, { ...go, steer: i < fps ? 0.4 : -0.6 }, 1 / fps);
      return r;
    });
    for (const r of ends) expect(Math.hypot(r.x - ends[2].x, r.z - ends[2].z)).toBeLessThan(1.6);
  });

  it('stops from flat out in a few seconds, and backs up', () => {
    for (const b of CAR_BODIES) {
      const spec = sportsSpec(b);
      expect(flatOut(b) / spec.car!.brakes).toBeLessThan(3.2);
      const r = onField(spec);
      for (let i = 0; i < 90; i++) stepRide(r, spec, { throttle: 0, brake: 1, steer: 0, drift: false }, 1 / 60);
      expect(r.speed).toBeLessThan(-3);
      expect(r.car!.gear).toBe(-1);
    }
  });
});

describe('how they handle', () => {
  it('turns wider the faster it goes, never harder than the tyres hold', () => {
    for (const b of CAR_BODIES) {
      const spec = sportsSpec(b);
      let was = 9;
      for (let v = 14; v <= flatOut(b); v += 4) {
        const w = carTurn(spec, v);
        expect(w).toBeLessThanOrEqual(was);
        expect(w * v).toBeLessThanOrEqual(spec.car!.grip[0] + spec.car!.grip[1] * v + 1e-6);
        // (never so little there's nothing to steer with)
        expect(w).toBeGreaterThan(0.3);
        was = w;
      }
    }
    expect(carTurn(sportsSpec('tanuki'), 24)).toBeGreaterThan(carTurn(sportsSpec('bessemer'), 24) * 1.15);
    // slicks hold better, knobbly tyres worse
    expect(carTurn(sportsSpec('razorbill', 'slick'), 40)).toBeGreaterThan(carTurn(sportsSpec('razorbill'), 40));
    expect(carTurn(sportsSpec('razorbill', 'monster'), 40)).toBeLessThan(carTurn(sportsSpec('razorbill'), 40));
  });

  it('holds a drift: the tail out, the nose in, charging, and it comes back straight', () => {
    for (const b of CAR_BODIES) {
      const spec = sportsSpec(b);
      const r = onField(spec, 20, 16);
      // (stood in the middle of the field, going round)
      let least = 9;
      let most = 0;
      for (let i = 0; i < 60 * 2; i++) {
        stepRide(r, spec, { ...go, throttle: 0.5, steer: 0.6, drift: true }, 1 / 60);
        if (i > 40) {
          least = Math.min(least, Math.abs(r.slide));
          most = Math.max(most, Math.abs(r.slide));
        }
      }
      expect(r.drift).toBe(1);
      expect(r.tier).toBeGreaterThanOrEqual(1);
      expect(least).toBeGreaterThan(0.2);
      expect(most).toBeLessThan(0.85);
      expect(r.speed).toBeGreaterThan(9);
      const meter = (r.car!.turbo.meter = 0.3);
      stepRide(r, spec, { ...go, steer: 0 }, 1 / 60);
      expect(r.boost).toBeGreaterThan(0);
      expect(r.car!.turbo.meter).toBeGreaterThan(meter + 0.1);
      for (let i = 0; i < 40; i++) stepRide(r, spec, { ...coast }, 1 / 60);
      expect(Math.abs(r.slide)).toBeLessThan(0.03);
    }
  });

  it('squats as it goes, dives as it stops, rolls out of a turn, and settles', () => {
    const spec = sportsSpec('bessemer');
    const r = onField(spec);
    for (let i = 0; i < 30; i++) stepRide(r, spec, go, 1 / 60);
    expect(r.car!.squat).toBeGreaterThan(0.02);
    for (let i = 0; i < 20; i++) stepRide(r, spec, { ...go, throttle: 0, brake: 1 }, 1 / 60);
    expect(r.car!.squat).toBeLessThan(-0.02);
    const t = onField(spec, 40, 18);
    for (let i = 0; i < 40; i++) stepRide(t, spec, { ...go, throttle: 0.4, steer: 1 }, 1 / 60);
    // turning left, it leans to the right
    expect(t.yawRate).toBeGreaterThan(0.4);
    expect(t.car!.roll).toBeGreaterThan(0.02);
    for (let i = 0; i < 300; i++) stepRide(t, spec, { throttle: 0, brake: t.speed > 0.5 ? 1 : 0, steer: 0, drift: false }, 1 / 60);
    expect(Math.abs(t.car!.roll)).toBeLessThan(0.002);
    expect(Math.abs(t.car!.squat)).toBeLessThan(0.002);
  });

  it('never hops: the drift button is a drift, or nothing', () => {
    const spec = sportsSpec('tanuki');
    const r = onField(spec, 30, 12);
    r.held = false;
    for (let i = 0; i < 30; i++) {
      stepRide(r, spec, { ...go, throttle: 0.2, drift: true }, 1 / 60);
      expect(r.airborne).toBe(false);
    }
  });
});

const coast: RideInput = { throttle: 0, brake: 0, steer: 0, drift: false };

/** Straight runs at a building, a good way off with nothing before it */
const walls = (() => {
  const out: { x: number; z: number; h: number; d: number }[] = [];
  for (const l of LANDMARKS) {
    for (let k = 0; k < 8 && out.length < 14; k++) {
      const h = (k / 8) * Math.PI * 2 + 0.2;
      const f = along(h);
      // back from the landmark to open ground, then forward to the wall
      for (let back = 40; back < 110; back += 6) {
        const x = l.x - f.x * back;
        const z = l.z - f.z * back;
        // (narrower than the car: what stops this stops it)
        const clear = (d: number) => clearOfBuildings(x + f.x * d, z + f.z * d, 0.6, groundAt(x + f.x * d, z + f.z * d));
        if (!isFree(x, z, 2.6)) continue;
        let d = 0;
        while (d < 90 && clear(d)) d += 0.5;
        // (nor the skate park's ledges and ramps: those a car goes up and over)
        if (inPark(x + f.x * d, z + f.z * d, 2)) continue;
        if (d > 24 && d < 90 && Math.abs(groundAt(x + f.x * d, z + f.z * d) - groundAt(x, z)) < 2.5) {
          out.push({ x, z, h, d });
          break;
        }
      }
    }
  }
  return out;
})();

describe('nothing gives way that should not, at any speed or frame rate', () => {
  it('has walls to try', () => {
    expect(walls.length).toBeGreaterThan(8);
  });

  it.each(FPS)('never goes into a building flat out, at %i frames a second', (fps) => {
    const spec = sportsSpec('peregrine');
    let hit = 0;
    for (const w of walls) {
      const r = initialRide(w.x, w.z, w.h);
      r.car = initialCar();
      r.speed = flatOut('peregrine');
      r.car.gear = 6;
      const f = along(w.h);
      let was = r.speed;
      let furthest = 0;
      for (let i = 0; i < 1.6 * fps; i++) {
        r.car.turbo.meter = 1;
        r.car.turbo.spool = 1;
        stepRide(r, spec, boost, 1 / fps);
        const b = along(r.heading + r.slide);
        for (const [a, rad] of spec.footprint) expect(clearOfBuildings(r.x + b.x * a, r.z + b.z * a, rad - 0.1, r.y)).toBe(true);
        if (was > 20 && r.speed < 0) hit++;
        was = r.speed;
        furthest = Math.max(furthest, (r.x - w.x) * f.x + (r.z - w.z) * f.z);
      }
      // (a tree may have had it first, or turned it to one side of the corner of a building)
      if (Math.abs(r.heading - w.h) < 0.05 && Math.abs((r.x - w.x) * f.z - (r.z - w.z) * f.x) < 1) expect(furthest).toBeLessThan(w.d + 1);
    }
    expect(hit).toBeGreaterThan(5);
  });

  it.each(FPS)('hits a car in the road rather than going through it, at %i frames a second', (fps) => {
    for (const type of [0, SPORTS + 2]) {
      const spec = sportsSpec('peregrine');
      cars.length = 0;
      const c = newCar();
      Object.assign(c, { type, x: field.x, z: field.z, y: groundAt(field.x, field.z), yaw: fieldWay + Math.PI / 2 });
      cars.push(c);
      const r = onField(spec, 38, flatOut('peregrine'));
      r.car!.turbo.spool = 1;
      let through = -99;
      let slowest = 99;
      for (let i = 0; i < 0.8 * fps; i++) {
        stepRide(r, spec, boost, 1 / fps);
        slowest = Math.min(slowest, r.speed);
        through = Math.max(through, (r.x - c.x) * field.ux + (r.z - c.z) * field.uz);
      }
      // (all but stopped by it: what it had, the other one has some of)
      expect(slowest).toBeLessThan(12);
      expect(c.hazard).toBeGreaterThan(0);
      // its nose never got past the near side of it
      expect(through + CAR_SIZE.peregrine.len / 2).toBeLessThan(-CAR_TYPES[type].wid / 2 + 0.35);
      // and it's shoved, not fired into orbit
      expect(Math.hypot(c.kx, c.kz)).toBeGreaterThan(5);
      expect(Math.hypot(c.kx, c.kz)).toBeLessThan(26);
    }
  });

  it.each(FPS)('meets anyone in the way, at %i frames a second', (fps) => {
    const spec = sportsSpec('razorbill');
    for (const side of [-0.7, 0, 0.7]) {
      people.length = 0;
      const w = blank('stand');
      Object.assign(w, { x: field.x - field.uz * side, z: field.z + field.ux * side, y: groundAt(field.x, field.z), far: 0 });
      people.push(w);
      const r = onField(spec, 40, flatOut('razorbill'));
      for (let i = 0; i < 0.9 * fps; i++) stepRide(r, spec, boost, 1 / fps);
      expect(w.react).toBe(Act.Knocked);
      expect(Math.hypot(w.vx, w.vz)).toBeLessThan(30);
    }
  });

  it.each(FPS)('knocks down a lamp in the way, or is stopped by it, at %i frames a second', (fps) => {
    const spec = sportsSpec('tanuki');
    let met = 0;
    let tried = 0;
    for (let k = 0; k < LAMPS.length && tried < 8; k++) {
      const p = postAt(LAMPS[k][0], LAMPS[k][1], 0.05, groundAt(...LAMPS[k]));
      if (!p || p.broken) continue;
      const h = k * 1.3;
      const f = along(h);
      // a clear run at it
      if (![22, 18, 14, 10, 6].every((d) => isFree(p.x - f.x * d, p.z - f.z * d, 1.3))) continue;
      tried++;
      const r = initialRide(p.x - f.x * 20, p.z - f.z * 20, h);
      r.car = initialCar();
      r.speed = 60;
      let passed = false;
      let stopped = false;
      for (let i = 0; i < 0.6 * fps; i++) {
        stepRide(r, spec, coast, 1 / fps);
        if (r.speed < 0) stopped = true;
        if ((r.x - p.x) * f.x + (r.z - p.z) * f.z > 3) passed = true;
      }
      if (p.broken || stopped || !passed) met++;
    }
    expect(tried).toBeGreaterThan(3);
    expect(met).toBe(tried);
  });

  it('stays on the road over the whole length of a street, up hill and down, flat out', () => {
    const net = network(true);
    const spec = sportsSpec('peregrine');
    // the longest there is, driven down the middle by hand
    const route = net.routes.filter((r) => r.half >= 5).sort((a, b) => b.cum[b.cum.length - 1] - a.cum[a.cum.length - 1])[0];
    const at = { x: 0, z: 0, ux: 0, uz: 0, seg: 0 };
    for (const fps of [30, 120]) {
      pointOn(route, 10, at);
      const r = initialRide(at.x, at.z, Math.atan2(-at.ux, -at.uz));
      let d = 10;
      let air = 0;
      let sunk = 0;
      let high = 0;
      let fastest = 0;
      for (let i = 0; i < 12 * fps; i++) {
        pointOn(route, d + 8 + r.speed * 0.45, at);
        let want = Math.atan2(-(at.x - r.x), -(at.z - r.z)) - r.heading;
        want -= Math.round(want / (Math.PI * 2)) * Math.PI * 2;
        stepRide(r, spec, { ...boost, throttle: r.speed > 48 ? 0 : 1, steer: Math.max(-1, Math.min(1, want * 5)) }, 1 / fps);
        d += r.speed / fps;
        if (d > route.cum[route.cum.length - 1] - 60) break;
        fastest = Math.max(fastest, r.speed);
        const g = groundAt(r.x, r.z);
        sunk = Math.min(sunk, r.y - g);
        if (!r.onDeck) high = Math.max(high, r.y - g);
        if (r.airborne) air += 1 / fps;
      }
      expect(fastest).toBeGreaterThan(40);
      expect(sunk).toBeGreaterThan(-0.35);
      expect(high).toBeLessThan(3);
      expect(air).toBeLessThan(3);
    }
  });
});

describe('getting in and out', () => {
  const stood = () => {
    const s = initialPlayer();
    Object.assign(s, { x: field.x, z: field.z, y: groundAt(field.x, field.z), facing: 0.7 });
    return s;
  };

  it.each(CAR_BODIES)('calls the %s up beside you, its door by you, with room for all of it', (body) => {
    const spec = sportsSpec(body);
    const s = stood();
    Object.assign(s.ride, { x: s.x + 60, z: s.z });
    const from = [s.x, s.y, s.z];
    mount(s, spec);
    const r = s.ride;
    expect(s.mode).toBe('ride');
    expect(s.boarding).toMatchObject({ T: ENTER_TIME, spawned: true, from });
    expect(fits(r.x, r.z, r.y, r.heading, spec)).toBe(true);
    // you're on the driver's side, outside it, a step from the door
    expect(sideOf(r.x, r.z, r.heading, from[0], from[2])).toBe(1);
    const out = (from[0] - r.x) * -Math.cos(r.heading) + (from[2] - r.z) * Math.sin(r.heading);
    expect(out).toBeGreaterThan(spec.radius + 0.4);
    expect(out).toBeLessThan(spec.radius + 1.2);
  });

  it('goes in at the door and under the roof, from either side', () => {
    for (const body of CAR_BODIES) {
      const { wid, height, seat } = CAR_SIZE[body];
      const half = wid / 2;
      for (const side of [1, -1]) {
        const h = 0.4;
        const left = { x: -Math.cos(h), z: Math.sin(h) };
        const at = (x: number) => [left.x * x, left.z * x] as const;
        const from = [...at(side * (half + 1))];
        const [sx, sz] = at(seat[0]);
        for (let k = 0; k <= 1.0001; k += 0.02) {
          const [x, y, z] = enterCar([from[0], 0, from[1]], k, sx, seat[1], sz, h, half, seat[0]);
          const across = Math.abs(x * left.x + z * left.z);
          // once inside the bodywork, sat down low enough for the roof (0.8 m from hips to crown, leaning back)
          if (across < half - 0.15) expect(y + 0.72).toBeLessThan(height + 0.12);
          if (k === 0) expect(y).toBeCloseTo(0.95);
        }
        const end = enterCar([from[0], 0, from[1]], 1, sx, seat[1], sz, h, half, seat[0]);
        expect(end[0]).toBeCloseTo(sx);
        expect(end[1]).toBeCloseTo(seat[1]);
        expect(end[2]).toBeCloseTo(sz);
      }
    }
  });

  it('gets you out beside it, not in it, at once or in a jump', () => {
    for (const jump of [false, true]) {
      const spec = sportsSpec('bessemer');
      const s = stood();
      mount(s, spec);
      s.boarding = null;
      s.ride.speed = 12;
      dismount(s, jump, spec);
      expect(s.mode).toBe('walk');
      const r = s.ride;
      const out = Math.abs((s.x - r.x) * -Math.cos(r.heading) + (s.z - r.z) * Math.sin(r.heading));
      expect(out).toBeGreaterThan(spec.radius + 0.3);
      expect(s.airborne).toBe(jump);
      // and left going, it pulls itself up
      for (let i = 0; i < 240; i++) stepRide(r, spec, null, 1 / 60);
      expect(r.speed).toBe(0);
    }
  });

  it('parks where it fits, and finds somewhere else where it does not', () => {
    const spec = sportsSpec('peregrine');
    const s = stood();
    const r = parkBeside(s.x, s.z, s.facing, spec);
    expect(fits(r.x, r.z, undefined, r.heading, spec)).toBe(true);
    // hard up against a wall
    const w = walls[0];
    const f = along(w.h);
    const x = w.x + f.x * (w.d - 0.6);
    const z = w.z + f.z * (w.d - 0.6);
    const spot = carSpot(x, z, undefined, w.h, spec);
    expect(spot).not.toBeNull();
    expect(fits(spot!.x, spot!.z, undefined, spot!.heading, spec)).toBe(true);
    expect(Math.hypot(spot!.x - x, spot!.z - z)).toBeLessThan(17);
  });
});

describe('in the traffic', () => {
  it('are there now and then, the Peregrine least of all, and never in beige', () => {
    const net = network(true);
    const wide = net.routes.findIndex((r) => r.half >= 5 && r.cum[r.cum.length - 1] > 80);
    const seen = new Map<number, number>();
    const c = newCar();
    for (let i = 0; i < 6000; i++) {
      placeCar(c, net, wide, 30);
      seen.set(c.type, (seen.get(c.type) ?? 0) + 1);
    }
    const sports = [0, 1, 2, 3].map((k) => seen.get(SPORTS + k) ?? 0);
    const share = sports.reduce((a, b) => a + b) / 6000;
    expect(share).toBeGreaterThan(RARE * 0.6);
    expect(share).toBeLessThan(RARE * 1.5);
    expect(Math.min(...sports)).toBeGreaterThan(0);
    expect(sports[3]).toBeLessThan(sports[0]);
    // the ordinary ones are all still there
    for (let t = 0; t < SPORTS; t++) expect(seen.get(t)).toBeGreaterThan(100);
  });

  /** One stopped on the field with someone at the wheel, and you by its door */
  const one = (body: CarBody): { c: Car; s: ReturnType<typeof initialPlayer> } => {
    const c = newCar();
    Object.assign(c, { type: SPORTS + CAR_BODIES.indexOf(body), x: field.x - field.ux * 30, z: field.z - field.uz * 30, y: groundAt(field.x, field.z), yaw: fieldWay + Math.PI, speed: 0 });
    cars.push(c);
    const s = initialPlayer();
    const out = CAR_SIZE[body].wid / 2 + 0.6;
    Object.assign(s, { x: c.x + Math.cos(c.yaw) * out, z: c.z - Math.sin(c.yaw) * out, y: c.y });
    return { c, s };
  };

  it.each(CAR_BODIES)('a %s is taken like any other car, and drives as the garage’s does', (body) => {
    const { c, s } = one(body);
    populate(12, s.x + 60, s.z + 60);
    expect(sportsBody(c.type)).toBe(body);
    expect(carToTake(s)).toBe(c);
    const mine = s.ride;
    takeCar(s, c);
    expect(jack.spec!.car).toEqual(sportsSpec(body).car);
    expect(carSpec(c.type).maxSpeed).toBe(sportsSpec(body).maxSpeed);
    expect(s.boarding!.T).toBe(ENTER_TIME);
    expect(jack.bike).toBe(mine);
    for (let i = 0; i < 60; i++) {
      stepRide(s.ride, jack.spec!, boost, 1 / 60, c);
      syncJack(s, 1 / 60);
    }
    expect(s.ride.speed).toBeGreaterThan(11);
    expect(c.speed).toBeCloseTo(s.ride.speed, 3);
    // its springs are its own: tipped back as it goes
    expect(c.dive).toBeCloseTo(-s.ride.car!.squat, 6);
    expect(c.dive).toBeLessThan(0);
    // and out again, beside it, the car left to stop
    leaveCar(s, true);
    expect(carAt(s.x, s.z, 0.2, s.y)).toBeNull();
    expect(s.ride).toBe(mine);
    for (let i = 0; i < 300; i++) stepLeft(1 / 60);
    // stopped, and level again: not left with its nose down
    expect(jack.left!.ride.speed).toBeLessThan(0.01);
    expect(Math.abs(jack.left!.ride.car!.squat)).toBeLessThan(0.003);
  });

  it('pulls over for you when you come at it far too fast, and carries on after', () => {
    const net = network(true);
    const i = net.routes.findIndex((r) => r.half >= 4 && !r.bridge && r.cum[r.cum.length - 1] > 260);
    const c = newCar();
    placeCar(c, net, i, 120);
    c.type = 0;
    cars.push(c);
    const f = { x: Math.sin(c.yaw), z: Math.cos(c.yaw) };
    const speed = c.speed;
    // coming the other way down the middle
    const you = { x: c.x + f.x * 110, z: c.z + f.z * 110, you: true, vx: -f.x * 70, vz: -f.z * 70 };
    for (let k = 0; k < 60; k++) {
      driveCars(1 / 60, [you]);
      you.x += you.vx / 60;
      you.z += you.vz / 60;
    }
    expect(c.shy).toBeGreaterThan(0.8);
    expect(c.speed).toBeLessThan(speed + 0.1);
    for (let k = 0; k < 360; k++) driveCars(1 / 60, []);
    expect(c.shy).toBeLessThan(0.05);
  });

  it('is shoved no harder than it could be, by the fastest of them', () => {
    const shoved = (speed: number) => {
      const spec = sportsSpec('peregrine');
      cars.length = 0;
      const c = newCar();
      Object.assign(c, { x: field.x, z: field.z, y: groundAt(field.x, field.z), yaw: fieldWay });
      cars.push(c);
      const r = onField(spec, 5.5, speed);
      for (let i = 0; i < 60 && !c.loose; i++) stepRide(r, spec, null, 1 / 120);
      return Math.hypot(c.kx, c.kz);
    };
    expect(shoved(92)).toBeCloseTo(shoved(40), 1);
    // (and by less, below that)
    expect(shoved(12)).toBeLessThan(shoved(40) * 0.65);
    expect(shoved(12)).toBeGreaterThan(5);
  });
});

describe('in the garage', () => {
  const keep = (g: unknown) => {
    const kept = new Map([['andyos-campus-garage-v1', JSON.stringify(g)]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  };

  it('is remembered, whichever car and wheels, and so is anything chosen before there were any', async () => {
    const { loadGarage, saveGarage } = await import('../vehicle');
    for (const body of CAR_BODIES)
      for (const wheels of Object.keys(WHEEL_LABEL) as Wheels[]) {
        keep(DEFAULT_GARAGE);
        const g: Garage = { body, wheels, paint: 'tartan' };
        saveGarage(g);
        expect(loadGarage()).toEqual(g);
      }
    for (const old of [
      { body: 'sport', wheels: 'neon', paint: 'gold' },
      { body: 'scooter', wheels: 'slick', paint: 'pearl' },
      { body: 'kart', wheels: 'monster', paint: 'carbon' },
      { body: 'skate', wheels: 'standard', paint: 'cmu' },
    ]) {
      keep(old);
      expect(loadGarage()).toEqual(old);
    }
  });

  it('has bars that say what each really does', () => {
    const all: Garage[] = [...CAR_BODIES, 'sport' as const, 'scooter' as const, 'kart' as const, 'skate' as const].map((body) => ({ body, wheels: 'standard', paint: 'cmu' }));
    const flat = (g: Garage) => {
      const s = specFor(g);
      return s.maxSpeed + (s.car?.turbo.top ?? 0);
    };
    for (const a of all)
      for (const b of all) {
        const [p, q] = [barsFor(a), barsFor(b)];
        if (flat(a) > flat(b)) expect(p.speed).toBeGreaterThan(q.speed);
        if (specFor(a).accel > specFor(b).accel) expect(p.accel).toBeGreaterThanOrEqual(q.accel);
        if (specFor(a).driftCharge > specFor(b).driftCharge) expect(p.drift).toBeGreaterThanOrEqual(q.drift);
        for (const v of Object.values(p)) {
          expect(v).toBeGreaterThanOrEqual(0.5);
          expect(v).toBeLessThanOrEqual(6);
        }
      }
    expect(barsFor(all[3]).speed).toBe(6);
  });
});

describe('the buggy race', () => {
  /** Run the race down the course's line, the turbo's key held or not */
  const race = (turbo: boolean, before?: RideState) => {
    const s = initialPlayer();
    if (before) s.ride = before;
    startTrial(s);
    const spec = specFor(BUGGY);
    let t = 0;
    while (trial.phase !== 'done' && t < 200) {
      const r = s.ride;
      const look = pointAt(trial.progress + 6 + r.speed * 0.9);
      let want = Math.atan2(-(look.x - r.x), -(look.z - r.z)) - r.heading;
      want -= Math.round(want / (Math.PI * 2)) * Math.PI * 2;
      const inp = { throttle: 1, brake: sectionAt(trial.progress).name === 'The Chute' && r.speed > 13 ? 1 : 0, steer: Math.max(-1, Math.min(1, want * 4)), drift: false, turbo };
      stepRide(r, spec, trialInput(inp, r), 1 / 60);
      stepTrial(s, 1 / 60);
      expect(r.car).toBeUndefined();
      t += 1 / 60;
    }
    const time = trial.result?.time ?? trial.clock;
    const done = trial.phase === 'done';
    leaveTrial();
    return { time, done };
  };

  it('is the same race with the turbo held, and after getting out of a sports car', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    const plain = race(false);
    expect(plain.done).toBe(true);
    const held = race(true);
    expect(held.time).toBe(plain.time);
    // straight out of a Peregrine with its turbo screaming
    const r = initialRide(0, 0, 0);
    r.car = initialCar();
    Object.assign(r.car.turbo, { on: true, spool: 1 });
    r.speed = 90;
    r.boost = 1;
    expect(race(true, r).time).toBe(plain.time);
  });

  it('has only ever a buggy in it', () => {
    expect(specFor(BUGGY).car).toBeUndefined();
    expect(BUGGY.body).toBe('buggy');
  });
});
