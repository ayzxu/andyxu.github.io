import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { rebound, wayOut, type Rolling } from '../rebound';
import { FUSE, costOf, knock, newHarm, stepHarm } from '../harm';
import { crumple } from '../crumple';
import { BUS, CAR_TYPES, SPORTS, cars, driveCars, newCar, placeCar, type Car } from '../trafficSim';
import { initialRide, mount, stepRide, type RideInput, type RideState } from '../drive';
import { initialCar } from '../carDrive';
import { sportsSpec } from '../sportsCars';
import { carSpec, jack, resetJack, stepLeft, syncJack, takeCar } from '../carjack';
import { blasts, resetBlasts, stepBlasts } from '../blasts';
import { people, blank, Act } from '../crowdSim';
import { stepThrown } from '../thrown';
import { lookAround } from '../falls';
import { initialPlayer } from '../runner';
import { PITCHES, clearOfBuildings, groundAt, isFree } from '../world';
import { network, pointOn } from '../routes';
import { restoreRandom, seedRandom } from './seeded';

/* Cars running into things: what they do to each other (a bounce, shared
   out by weight), what it does to them, and what happens when there's
   nothing left of one. */

const field = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - 213.8, p.z - 1.4) < 2)!;
const way = Math.atan2(-field.ux, -field.uz);
const go: RideInput = { throttle: 1, brake: 0, steer: 0, drift: false };
const nothing: RideInput = { throttle: 0, brake: 0, steer: 0, drift: false };

/** One stood in the middle of the pitch (parked: otherwise it's off to find a road) */
const car = (o: Partial<Car> = {}): Car => {
  const c = newCar();
  Object.assign(c, { x: field.x, z: field.z, y: groundAt(field.x, field.z), yaw: way + Math.PI, parked: true }, o);
  cars.push(c);
  return c;
};
const ride = (back: number, speed: number, aside = 0): RideState => {
  const r = initialRide(field.x - field.ux * back - field.uz * aside, field.z - field.uz * back + field.ux * aside, way);
  r.car = initialCar();
  r.speed = speed;
  return r;
};
const v = (r: RideState) => ({ x: -Math.sin(r.heading) * r.speed + r.kx, z: -Math.cos(r.heading) * r.speed + r.kz });
const on = (p: { x: number; z: number }) => p.x * field.ux + p.z * field.uz;

// (the same traffic every run; SEED=n for another lot)
beforeEach(() => {
  seedRandom(Number(process.env.SEED ?? 1));
  cars.length = people.length = 0;
  resetJack();
  resetBlasts();
});
afterEach(() => {
  restoreRandom();
  cars.length = people.length = 0;
  resetJack();
  resetBlasts();
});

describe('two cars running into each other', () => {
  const roll = (o: Partial<Rolling>): Rolling => ({ x: 0, z: 0, vx: 0, vz: 0, w: 0, mass: 1400, len: 4.6, wid: 1.8, ...o });

  it('bounce off, and what one gains the other loses', () => {
    const a = roll({ z: 0, vz: 15 });
    const b = roll({ z: 4.6, mass: 2000 });
    const before = a.vz * a.mass;
    const hit = rebound(a, b, 0, -1, 0, 2.3)!;
    expect(a.vz * a.mass + b.vz * b.mass).toBeCloseTo(before, 6);
    // (parting, at about half the speed they met)
    expect(b.vz - a.vz).toBeGreaterThan(6);
    expect(b.vz - a.vz).toBeLessThan(10);
    expect(hit[0]).toBeGreaterThan(hit[1]);
  });

  it('spring apart from a head-on, both of them backwards', () => {
    const a = roll({ vz: 14 });
    const b = roll({ z: 4.6, vz: -14 });
    rebound(a, b, 0, -1, 0, 2.3);
    expect(a.vz).toBeLessThan(-4);
    expect(b.vz).toBeGreaterThan(4);
  });

  it('hardly bounce at a touch, and not at all going their own ways', () => {
    const a = roll({ vz: 0.8 });
    const b = roll({ z: 4.6 });
    rebound(a, b, 0, -1, 0, 2.3);
    expect(b.vz - a.vz).toBeLessThan(0.05);
    expect(rebound(a, b, 0, -1, 0, 2.3)).toBeNull();
  });

  it('spin, hit off to one side: the one that is hit round its middle', () => {
    const a = roll({ x: 0.9, vz: 15 });
    const b = roll({ z: 4.6 });
    rebound(a, b, 0, -1, 0.7, 2.3);
    // (shoved from behind on its left, its tail goes forward there: it turns to its right)
    expect(b.w).toBeLessThan(-0.3);
  });

  it('never gain energy, however they meet', () => {
    // (they're about twice as hard to turn as they would be on ice: TWIST)
    const e = (r: Rolling) => 0.5 * r.mass * (r.vx ** 2 + r.vz ** 2) + 0.5 * ((r.mass * (r.len ** 2 + r.wid ** 2)) / 12 / 0.55) * r.w ** 2;
    let n = 0;
    for (let k = 0; k < 400; k++) {
      const q = (i: number) => Math.sin(k * 12.9898 + i * 78.233) * 0.5 + Math.sin(k * 3.7 + i * 1.3) * 0.5;
      const a = roll({ vx: q(1) * 25, vz: q(2) * 25, w: q(3) * 2 });
      const b = roll({ x: q(4) * 2, z: 3 + q(5), vx: q(6) * 25, vz: q(7) * 25, w: q(8) * 2, mass: 1000 + Math.abs(q(9)) * 9000 });
      const yaw = q(10) * 6;
      const [px, pz] = [b.x * 0.5 + q(11), b.z * 0.5 + q(12) * 0.4];
      const [nx, nz] = wayOut(b.x, b.z, yaw, b.len, b.wid, px, pz);
      expect(Math.hypot(nx, nz)).toBeCloseTo(1, 6);
      const was = e(a) + e(b);
      if (!rebound(a, b, nx, nz, px, pz)) continue;
      n++;
      expect(e(a) + e(b)).toBeLessThan(was * 1.02 + 1);
    }
    expect(n).toBeGreaterThan(100);
  });
});

describe('driving into one', () => {
  it.each([30, 60, 144])('shunts it down the road and loses most of its own speed, at %i frames a second', (fps) => {
    const c = car();
    const r = ride(12, 20);
    const spec = sportsSpec('tanuki');
    let hit = false;
    const at = { x: c.x, z: c.z };
    for (let i = 0; i < 3 * fps; i++) {
      stepRide(r, spec, nothing, 1 / fps);
      driveCars(1 / fps, []);
      if (!hit && c.loose) {
        hit = true;
        expect(on(v(r))).toBeLessThan(8);
        expect(on({ x: c.kx, z: c.kz })).toBeGreaterThan(9);
      }
    }
    expect(hit).toBe(true);
    const gone = on({ x: c.x - at.x, z: c.z - at.z });
    expect(gone).toBeGreaterThan(6);
    expect(gone).toBeLessThan(30);
  });

  it('jumps back off a bus', () => {
    car({ type: BUS });
    const r = ride(18, 18);
    let back = 0;
    for (let i = 0; i < 90; i++) {
      stepRide(r, sportsSpec('tanuki'), nothing, 1 / 60);
      back = Math.min(back, on(v(r)));
    }
    expect(back).toBeLessThan(-4);
  });

  it('sends a parked one off too, and one you left rolling', () => {
    const c = car();
    const r = ride(9, 18);
    for (let i = 0; i < 60; i++) {
      stepRide(r, sportsSpec('tanuki'), nothing, 1 / 60);
      driveCars(1 / 60, []);
    }
    expect(on({ x: c.x - field.x, z: c.z - field.z })).toBeGreaterThan(3);
    // yours, left with its handbrake on
    cars.length = 0;
    const mine = car({ parked: true });
    const left = initialRide(mine.x, mine.z, mine.yaw + Math.PI);
    jack.left = { car: mine, ride: left, spec: carSpec(0) };
    const s = initialPlayer();
    const r2 = ride(9, 18);
    for (let i = 0; i < 60; i++) {
      stepRide(r2, sportsSpec('tanuki'), nothing, 1 / 60);
      stepLeft(1 / 60);
      syncJack(s, 1 / 60);
      driveCars(1 / 60, []);
    }
    expect(on({ x: mine.x - field.x, z: mine.z - field.z })).toBeGreaterThan(3);
    expect(left.x).toBeCloseTo(mine.x, 1);
  });

  it('knocks the next one on, and the one after hears of it', () => {
    const a = car();
    const b = car({ x: field.x + field.ux * 7, z: field.z + field.uz * 7 });
    a.loose = true;
    a.kx = field.ux * 14;
    a.kz = field.uz * 14;
    let shoved = 0;
    for (let i = 0; i < 90; i++) {
      driveCars(1 / 60, []);
      shoved = Math.max(shoved, on({ x: b.kx, z: b.kz }));
    }
    expect(shoved).toBeGreaterThan(3);
    expect(a.harm!.hp).toBeLessThan(1);
    expect(b.harm!.hp).toBeLessThan(1);
  });

  it('stays out of the buildings, however it is knocked about, and settles', () => {
    const net = network(true);
    let tried = 0;
    for (let k = 0; k < 24; k++) {
      cars.length = 0;
      const c = newCar();
      placeCar(c, net, (k * 7) % net.routes.length, 5);
      c.far = 0;
      const t = CAR_TYPES[c.type];
      const ends = [t.len / 2 - t.wid / 2, 0, t.wid / 2 - t.len / 2];
      const inside = () => ends.some((a) => !clearOfBuildings(c.x + Math.sin(c.yaw) * a, c.z + Math.cos(c.yaw) * a, t.wid * 0.25, c.y));
      if (inside()) continue;
      tried++;
      cars.push(c);
      Object.assign(c, { loose: true, speed: 0, kx: Math.cos(k * 2.4) * 18, kz: Math.sin(k * 2.4) * 18, kw: Math.sin(k) * 4 });
      let still = -1;
      for (let i = 0; i < 480 && still < 0; i++) {
        driveCars(1 / 60, []);
        expect(inside(), `car ${k} in a wall at ${i}`).toBe(false);
        if (!c.loose) still = i / 60;
      }
      expect(still).toBeGreaterThan(0.5);
      expect(still).toBeLessThan(6);
    }
    expect(tried).toBeGreaterThan(10);
  });

  it('knocked when it is already a bit into a wall, goes no further in', () => {
    const net = network(true);
    let tried = 0;
    for (let k = 0; k < 3000 && tried < 12; k++) {
      cars.length = 0;
      const c = newCar();
      const route = Math.floor(Math.random() * net.routes.length);
      placeCar(c, net, route, Math.random() * net.routes[route].cum[net.routes[route].cum.length - 1]);
      c.far = 0;
      const t = CAR_TYPES[c.type];
      const half = t.wid / 2;
      const ends = [t.len / 2 - half, 0, half - t.len / 2];
      const at = (r: number) => ends.every((a) => clearOfBuildings(c.x + Math.sin(c.yaw) * a, c.z + Math.cos(c.yaw) * a, r, c.y));
      if (!at(half + 0.4)) continue;
      const [lx, lz] = [Math.cos(c.yaw), -Math.sin(c.yaw)];
      let d = 0;
      for (; d < 7 && at(half - 0.45); d += 0.1) Object.assign(c, { x: c.x + lx * 0.1, z: c.z + lz * 0.1 });
      if (d >= 7 || !at(0)) continue;
      tried++;
      cars.push(c);
      Object.assign(c, { loose: true, speed: 0, kx: lx * 9, kz: lz * 9, kw: 0 });
      for (let i = 0; i < 300 && c.loose; i++) {
        driveCars(1 / 60, []);
        expect(at(0), `car ${k} in the building at ${i}`).toBe(true);
      }
      expect(c.loose).toBe(false);
    }
    expect(tried).toBeGreaterThanOrEqual(12);
  });

  it('gets back in its lane afterwards, driving there rather than sliding across', () => {
    const net = network(true);
    // (this lot has three knocked round to face the wall beside the road: they back up and pull out)
    seedRandom(2);
    let gaveUp = 0;
    for (let n = 0; n < 16; n++) {
      const c = newCar();
      cars.length = 0;
      let k = -1;
      // (a good long stretch of road)
      for (let i = 0; i < net.routes.length && k < 0; i++) if (net.routes[i].cum[net.routes[i].cum.length - 1] > 160 && net.routes[i].half >= 3.5) k = i;
      placeCar(c, net, k, 60);
      Object.assign(c, { type: 0, far: 0 });
      cars.push(c);
      const lx = Math.cos(c.yaw);
      const lz = -Math.sin(c.yaw);
      Object.assign(c, { loose: true, speed: 0, kx: lx * (n % 2 ? 7 : -7), kz: lz * (n % 2 ? 7 : -7), kw: 4 * Math.sin(n), hazard: 4 });
      let sideways = 0;
      let back = false;
      for (let i = 0; i < 60 * 25 && !back; i++) {
        const { x, z } = c;
        const yaw = c.yaw;
        driveCars(1 / 60, []);
        if (!c.loose) {
          const dx = (c.x - x) * 60;
          const dz = (c.z - z) * 60;
          sideways = Math.max(sideways, Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)));
        }
        if (c.parked) break;
        back = !c.loose && c.back >= 1;
      }
      if (!c.parked) expect(back).toBe(true);
      else gaveUp++;
      // (going where it's pointing, as a car does, but for the last of it as it's eased onto its line)
      expect(sideways).toBeLessThan(2.2);
      const p = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 };
      pointOn(net.routes[c.route], c.d, p);
      if (back) expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeLessThan(net.routes[c.route].half + 2);
    }
    expect(gaveUp).toBe(0);
  });
});

describe('what it does to them', () => {
  it('costs more the harder it was, nothing at a touch, and less to a bus', () => {
    expect(costOf(1.5)).toBe(0);
    expect(costOf(8)).toBeLessThan(0.08);
    expect(costOf(20)).toBeGreaterThan(costOf(10) * 2);
    expect(costOf(20, 2.6)).toBeLessThan(costOf(20) / 2);
  });

  it('goes in where it was hit', () => {
    const h = newHarm('0');
    knock(h, 15, 1, 0.1);
    expect(h.crush[0]).toBeGreaterThan(0.2);
    expect(h.crush[1]).toBe(0);
    expect(h.crush[2]).toBeLessThan(0.02);
    knock(h, 15, 0, -1);
    expect(h.crush[3]).toBeGreaterThan(0.2);
  });

  it('a few good crashes and it is alight, and then it goes up, once', () => {
    const h = newHarm('0');
    let n = 0;
    while (h.fuse < 0 && n < 50) {
      knock(h, 18, 1, 0);
      n++;
    }
    expect(n).toBeGreaterThan(3);
    expect(n).toBeLessThan(9);
    let t = 0;
    let bangs = 0;
    for (; t < 12; t += 1 / 60) if (stepHarm(h, 1 / 60)) bangs += t > FUSE - 0.1 && t < FUSE + 0.1 ? 1 : 10;
    expect(bangs).toBe(1);
    expect(h.dead).toBe(true);
  });

  it('counts every wall you drive into', () => {
    const spec = sportsSpec('razorbill');
    // the walls there's a run at from the open
    let tried = 0;
    let worst = 1;
    let front = 0;
    for (let k = 0; k < 600 && tried < 12; k++) {
      const x = -260 + ((k * 37) % 520);
      const z = -200 + ((k * 61) % 420);
      const h = k;
      const fx = -Math.sin(h);
      const fz = -Math.cos(h);
      if (![0, 6, 12, 18].every((d) => isFree(x + fx * d, z + fz * d, 1.6))) continue;
      if (clearOfBuildings(x + fx * 27, z + fz * 27, 0.2, groundAt(x, z))) continue;
      const r = initialRide(x, z, h);
      r.car = initialCar();
      r.speed = 24;
      tried++;
      for (let i = 0; i < 100; i++) stepRide(r, spec, go, 1 / 60);
      worst = Math.min(worst, r.harm!.hp);
      front = Math.max(front, r.harm!.crush[0]);
    }
    expect(tried).toBeGreaterThan(5);
    expect(worst).toBeLessThan(0.75);
    expect(worst).toBeGreaterThan(0.2);
    expect(front).toBeGreaterThan(0.25);
  });

  it('is only for cars, and a different one starts as new', () => {
    const r = ride(20, 10);
    stepRide(r, sportsSpec('tanuki'), nothing, 1 / 60);
    r.harm!.hp = 0.4;
    stepRide(r, sportsSpec('tanuki'), nothing, 1 / 60);
    expect(r.harm!.hp).toBe(0.4);
    stepRide(r, sportsSpec('peregrine'), nothing, 1 / 60);
    expect(r.harm!.hp).toBe(1);
  });

  it('bends the metal in, never out past where it was, and leaves the rest alone', () => {
    const p = new THREE.Vector3();
    for (const crush of [
      [1, 0, 0, 0],
      [0.5, 0.5, 1, 0.3],
    ] as [number, number, number, number][])
      for (let i = 0; i < 600; i++) {
        const x = Math.sin(i * 1.1) * 0.95;
        const y = 0.2 + (i % 13) * 0.1;
        const z = Math.sin(i * 0.37) * 2.3;
        p.set(x, y, z);
        crumple(p, crush, 2.3, 0.95);
        expect(Math.abs(p.z)).toBeLessThan(Math.abs(z) + 1e-9);
        expect(Math.abs(p.x)).toBeLessThan(Math.abs(x) + 1e-9);
        // (the front's gone in by no more than a bonnet's length)
        expect(Math.abs(p.z - z)).toBeLessThan(1.1);
      }
    p.set(0.3, 0.8, -1.5);
    crumple(p, [1, 0, 0, 0], 2.3, 0.95);
    expect(p.toArray()).toEqual([0.3, 0.8, -1.5]);
  });
});

describe('when it goes up', () => {
  const spec = sportsSpec('tanuki');
  const aboard = () => {
    const s = initialPlayer();
    s.mode = 'ride';
    s.ride = ride(20, 0);
    s.x = s.ride.x;
    s.z = s.ride.z;
    s.y = s.ride.y;
    return s;
  };

  it('throws you out of your own car, leaves a wreck, and the next one is as new', () => {
    const s = aboard();
    stepRide(s.ride, spec, nothing, 1 / 60);
    s.ride.harm!.hp = 0;
    s.ride.harm!.fuse = 0.05;
    let out = false;
    let high = -99;
    const y0 = s.y;
    for (let i = 0; i < 60 * 9; i++) {
      stepRide(s.ride, spec, s.mode === 'ride' ? nothing : null, 1 / 60);
      out ||= stepBlasts(s, spec, 1 / 60);
      stepThrown(s, 1 / 60, (x, z, reach) => lookAround(x, z, reach, s), () => true);
      driveCars(1 / 60, []);
      if (s.thrown?.doll) high = Math.max(high, s.thrown.doll.bodies[0].y - y0);
    }
    expect(out).toBe(true);
    expect(blasts.length).toBe(1);
    expect(s.mode).toBe('walk');
    // up in the air, and down in one piece, on your feet again
    expect(high).toBeGreaterThan(2.5);
    expect(high).toBeLessThan(9);
    expect(s.thrown).toBeNull();
    expect(s.y - groundAt(s.x, s.z)).toBeLessThan(1.6);
    expect(s.ride.gone).toBe(true);
    const w = cars[0];
    expect(w.harm!.dead).toBe(true);
    expect(w.type).toBeGreaterThanOrEqual(SPORTS);
    expect(w.loose).toBe(false);
    expect(Math.abs(w.y - groundAt(w.x, w.z))).toBeLessThan(0.3);
    // sent for again
    mount(s, spec);
    expect(s.ride.gone).toBe(false);
    stepRide(s.ride, spec, nothing, 1 / 60);
    expect(s.ride.harm!.hp).toBe(1);
  });

  it('throws you out of one you took, and your own ride is still where you left it', () => {
    const s = initialPlayer();
    const c = car();
    Object.assign(s, { x: c.x + 1.8, z: c.z, y: c.y });
    const mine = s.ride;
    takeCar(s, c);
    stepRide(s.ride, jack.spec!, nothing, 1 / 60, jack.car);
    c.harm!.hp = 0;
    c.harm!.fuse = 0.02;
    for (let i = 0; i < 5; i++) stepBlasts(s, spec, 1 / 60);
    expect(s.mode).toBe('walk');
    expect(s.thrown).not.toBeNull();
    expect(s.ride).toBe(mine);
    expect(jack.car).toBeNull();
    expect(c.harm!.dead).toBe(true);
    expect(c.driven).toBe(false);
  });

  it('blows whoever is near off their feet, you too, and leaves those further off standing', () => {
    const s = initialPlayer();
    Object.assign(s, { mode: 'walk', x: field.x + 4, z: field.z, y: groundAt(field.x + 4, field.z) });
    const near = Object.assign(blank('stand'), { x: field.x - 3, z: field.z + 1, y: s.y });
    const far = Object.assign(blank('stand'), { x: field.x - 24, z: field.z, y: s.y });
    people.push(near, far);
    const c = car({ parked: true, harm: { ...newHarm('0'), hp: 0, fuse: 0.01 } });
    expect(stepBlasts(s, spec, 1 / 60)).toBe(true);
    expect(c.harm!.dead).toBe(true);
    expect(s.thrown!.how).toBe('blast');
    expect(near.react).toBe(Act.Knocked);
    expect(near.vx).toBeLessThan(0);
    expect(far.react).not.toBe(Act.Knocked);
  });

  it('sets off a car right beside it, and only shoves one across the road', () => {
    const s = initialPlayer();
    s.mode = 'fly';
    car({ parked: true, harm: { ...newHarm('0'), hp: 0, fuse: 0.01 } });
    const side = { x: field.uz, z: -field.ux };
    const beside = car({ x: field.x + side.x * 2.4, z: field.z + side.z * 2.4 });
    const across = car({ x: field.x - side.x * 9, z: field.z - side.z * 9 });
    let bangs = 0;
    for (let i = 0; i < 60 * 8; i++) {
      stepBlasts(s, spec, 1 / 60);
      driveCars(1 / 60, []);
      bangs = Math.max(bangs, blasts.length);
    }
    expect(beside.harm!.dead).toBe(true);
    expect(bangs).toBe(2);
    expect(across.harm!.dead).toBe(false);
    expect(across.harm!.hp).toBeGreaterThan(0.3);
  });

  it('gives whoever is driving it time to get out first', () => {
    people.push(Object.assign(blank('walk'), { far: 500 }));
    const s = initialPlayer();
    s.mode = 'fly';
    const c = car({ speed: 8, parked: false });
    c.harm = { ...newHarm('0'), hp: 0, fuse: FUSE };
    stepBlasts(s, spec, 1 / 60);
    expect(c.parked).toBe(true);
    expect(c.harm.dead).toBe(false);
  });
});
