import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { laid, standing } from '../bayProps';
import { streetsOf } from '../bayStreets';
import { planChunk } from '../city';
import { addRoads, cityRoads, clearOfTracks, dropRoads, followOn, junctionOf, lanesOf, lightAt, resetRoads, roadsOf, walkSign, type Junction } from '../cityRoads';
import { bringToTown, carComing, cityCars, cityExtra, lanePoint, stepCityCars } from '../cityTraffic';
import { WORLDS, chunkFromRaw, outskirts, resetOutskirts, setOutskirtsActive, setWorlds, worldFromManifest, type Chunk } from '../outskirts';
import { network } from '../routes';
import { sim } from '../sim';
import { BUS, CAR_TYPES, SPORTS, cars, driveCars, newCar, placeCar, type Car } from '../trafficSim';
import { TAKE_SPEED, carToTake, jack, leaveCar, resetJack, stepLeft, syncJack, takeCar } from '../carjack';
import { town } from '../cityCrowd';
import { resetWalks } from '../cityWalks';
import { Act, people, populate, stepCrowd } from '../crowdSim';
import { stepRide } from '../drive';
import { initialPlayer } from '../runner';

/* Driving in San Francisco, on the few chunks of it kept here: Lombard Street,
   Pier 39 and a block of the Castro. */
const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds', 'sanfrancisco');
const def = WORLDS.find((d) => d.id === 'sanfrancisco')!;
const DT = 1 / 30;
const open = (): Chunk[] => {
  setWorlds([worldFromManifest(JSON.parse(readFileSync(join(fixtures, 'manifest.json'), 'utf8')), def)]);
  setOutskirtsActive(true);
  return readdirSync(join(fixtures, 'chunks')).map((f) => {
    const c = chunkFromRaw(`${def.id}/${f.replace('.json', '')}`, JSON.parse(readFileSync(join(fixtures, 'chunks', f), 'utf8')), outskirts.worlds[0]);
    outskirts.chunks.set(c.key, c);
    return c;
  });
};
const castroOf = (chunks: Chunk[]) => chunks.find((c) => c.key.endsWith('/-6_7'))!;
const signalsUp = (c: Chunk) => {
  const { stands } = standing(c, planChunk(c.buildings, c.strips, true), streetsOf(c), [], def.dx, def.dz);
  laid.set(c.key, { table: stands.table, shelter: stands.shelter, signal: stands.signal, all: [] });
  return stands;
};
const routes = () => Object.values(cityRoads.routes);

type Box = { x: number; z: number; yaw: number; l: number; w: number };
const boxOf = (c: Car): Box => ({ x: c.x, z: c.z, yaw: c.yaw, l: CAR_TYPES[c.type].len, w: CAR_TYPES[c.type].wid });
/** Whether two boxes on the ground are in each other (by more than `slack`) */
const overlap = (a: Box, b: Box, slack = 0.15) => {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  if (Math.hypot(dx, dz) > (a.l + b.l) / 2 + 1) return false;
  return [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2].every((y) => {
    const [ux, uz] = [Math.sin(y), Math.cos(y)];
    const half = (c: Box) => (Math.abs(Math.sin(c.yaw) * ux + Math.cos(c.yaw) * uz) * c.l + Math.abs(Math.cos(c.yaw) * ux - Math.sin(c.yaw) * uz) * c.w) / 2;
    return half(a) + half(b) - slack > Math.abs(dx * ux + dz * uz);
  });
};

let seed = 11;
/** The same minute of traffic every time (whatever runs these takes numbers of its own between one thing and the next, so it's said again once a test's begun) */
const again = (n = 11) => {
  seed = n;
  sim.time = 0;
};
beforeEach(() => {
  again();
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
});
afterEach(() => {
  vi.restoreAllMocks();
  resetJack();
  resetWalks();
  people.length = 0;
  cars.length = 0;
  resetRoads();
  laid.clear();
  resetOutskirts();
});

describe('the lanes of a street', () => {
  it('are where the paint has them, inside the parked cars', () => {
    for (let half = 2.3; half < 14; half += 0.1)
      for (const one of [true, false])
        for (const parked of [true, false]) {
          if (parked && half < 4.3) continue;
          const lanes = lanesOf(half, one, parked);
          expect(lanes.length).toBeGreaterThan(0);
          for (const o of lanes) {
            // a car's width, clear of the kerb, or of what's stood at it (which takes 2 m)
            expect(Math.abs(o) + 0.95).toBeLessThanOrEqual(half - (parked ? 2 : 0) + 0.12);
            // two ways: on its own side of the middle
            if (!one) expect(o).toBeGreaterThan(0.99);
          }
          for (let i = 1; i < lanes.length; i++) expect(lanes[i] - lanes[i - 1]).toBeGreaterThan(2.4);
        }
  });

  it('keep clear of the tracks, or there are none', () => {
    // (a cable car down each side of the middle of a street with nowhere else to go)
    expect(clearOfTracks([1.7], 6.1, true, [1.5, -1.5])).toEqual([]);
    // room beside them on a wider one, up by the parked cars
    const [by] = clearOfTracks([2.1], 8.4, true, [1.5, -1.5]);
    expect(by - 1.5).toBeGreaterThan(2.3);
    expect(by + 0.95).toBeLessThan(8.4 - 2.05);
    expect(clearOfTracks([1.75, 5.25], 7, false, [1.6])).toEqual([5.25]);
    expect(clearOfTracks([1.75], 6, true, [])).toEqual([1.75]);
  });
});

describe('a city’s streets, to drive', () => {
  it('are whole from end to end, however they come in, and gone without trace', () => {
    const chunks = open();
    for (const c of chunks) addRoads(c.key, c, roadsOf(c));
    const lengths = routes().map((r) => Math.round(r.len)).sort((a, b) => a - b);
    expect(lengths.length).toBeGreaterThan(20);
    for (const r of routes()) {
      expect(r.cum).toHaveLength(r.pts.length);
      expect(r.side).toHaveLength(r.pts.length);
      expect(r.ys).toHaveLength(r.pts.length);
      if (r.one) expect(r.back).toHaveLength(0);
      for (const [x, z] of r.side) expect(Math.hypot(x, z)).toBeLessThan(1.7);
    }
    // every place knows its streets, and they know it
    for (const p of cityRoads.places.values())
      for (const { route, vertex } of p.at) {
        const [x, z] = cityRoads.routes[route].pts[vertex];
        expect(Math.hypot(x - p.x, z - p.z)).toBeLessThan(0.2);
      }
    resetRoads();
    for (const c of [...chunks].reverse()) addRoads(c.key, c, roadsOf(c));
    expect(routes().map((r) => Math.round(r.len)).sort((a, b) => a - b)).toEqual(lengths);
    for (const c of chunks) dropRoads(c.key);
    expect(routes()).toHaveLength(0);
    expect(cityRoads.places.size).toBe(0);
    expect(cityRoads.spots.size).toBe(0);
  });

  it('tell whoever was on one where they are, when the next chunk makes it longer', () => {
    const chunks = open();
    // two chunks side by side
    const pair = chunks.flatMap((a) => chunks.filter((b) => b !== a && Math.abs(a.x0 - b.x0) + Math.abs(a.z0 - b.z0) === a.size).map((b) => [a, b] as const))[0];
    expect(pair).toBeDefined();
    const [a, b] = pair;
    addRoads(a.key, a, roadsOf(a));
    const were = Object.entries(cityRoads.routes).flatMap(([id, r]) => [0.2, 0.7].map((t) => ({ route: Number(id), d: r.len * t, at: lanePoint(r, r.len * t, 1, 0, { x: 0, z: 0, ux: 1, uz: 0, seg: 0 }) })));
    addRoads(b.key, b, roadsOf(b));
    let moved = 0;
    for (const w of were) {
      const now = followOn(w.route, w.d, 1)!;
      expect(now).not.toBeNull();
      if (now.route !== w.route) moved++;
      const p = lanePoint(cityRoads.routes[now.route], now.d, 1, 0, { x: 0, z: 0, ux: 1, uz: 0, seg: 0 });
      expect(Math.hypot(p.x - w.at.x, p.z - w.at.z)).toBeLessThan(0.3);
      // (and still going the same way)
      expect((p.ux * w.at.ux + p.uz * w.at.uz) * now.dir).toBeGreaterThan(0.9);
    }
    expect(moved).toBeGreaterThan(0);
    dropRoads(a.key);
    dropRoads(b.key);
    expect(followOn(were[0].route, were[0].d, 1)).toBeNull();
  });

  it('have Lombard’s crooked block going one way, down the hill, and slowly', () => {
    for (const c of open()) addRoads(c.key, c, roadsOf(c));
    const crooked = routes().find((r) => r.one && r.half < 2.5 && r.bend.filter((v) => v < 4).length > 8);
    expect(crooked).toBeDefined();
    expect(crooked!.ys[0] - crooked!.ys[crooked!.ys.length - 1]).toBeGreaterThan(8);
    expect(crooked!.lanes).toHaveLength(1);
    expect(crooked!.want).toBeGreaterThan(0.5);
    expect(Math.min(...crooked!.bend)).toBeLessThan(3.7);
  });
});

describe('the lights', () => {
  const j = { key: 'a', x: 0, z: 0, lights: true, ux: 1, uz: 0, offset: 0, members: [] } as Junction;
  it('never let both ways go at once, and give both a turn', () => {
    const seen = { main: 0, across: 0 };
    for (let t = -40; t < 80; t += 0.1) {
      const main = lightAt(j, 1, 0, t);
      const across = lightAt(j, 0, 1, t);
      expect(main.light !== 'red' && across.light !== 'red').toBe(false);
      expect(lightAt(j, -1, 0, t)).toEqual(main);
      expect(main.left).toBeGreaterThan(0);
      if (main.light === 'green') seen.main++;
      if (across.light === 'green') seen.across++;
    }
    expect(seen.main).toBeGreaterThan(300);
    expect(seen.across).toBeGreaterThan(250);
  });

  it('are at the corners with signals on them, and people cross by them', () => {
    const castro = castroOf(open());
    const { signal } = signalsUp(castro);
    expect(signal.length).toBeGreaterThan(0);
    addRoads(castro.key, castro, roadsOf(castro));
    const lit = [...new Set([...cityRoads.places.values()].map(junctionOf).filter((q): q is Junction => !!q?.lights))];
    expect(lit.length).toBeGreaterThan(0);
    for (const s of signal.filter((q) => q.x > castro.x0 + 40 && q.x < castro.x0 + 216 && q.z > castro.z0 + 40 && q.z < castro.z0 + 216)) expect(Math.min(...lit.flatMap((q) => q.members).map((m) => Math.hypot(m.x - s.x, m.z - s.z)))).toBeLessThan(26);
    const q = lit[0];
    let [walk, wait] = [0, 0];
    for (let t = 0; t < 40; t += 0.5) {
      const sign = walkSign(q.members[0].x, q.members[0].z, q.ux, q.uz, t);
      const { light } = lightAt(q, q.ux, q.uz, t);
      if (sign) expect(light).toBe('green');
      if (sign) walk++;
      else wait++;
    }
    expect(walk).toBeGreaterThan(10);
    expect(wait).toBeGreaterThan(10);
    expect(walkSign(0, 0, 1, 0, 0)).toBeNull();
  });
});

describe('driving in town', () => {
  /** Some of the Castro's traffic, `each` frame of it (till that says it's seen enough) */
  const drive = (seconds: number, each: (t: number) => boolean | void, you: { x: number; z: number }[] = []) => {
    again();
    const castro = castroOf(open());
    const stands = signalsUp(castro);
    const [x, z] = [castro.x0 + 128, castro.z0 + 128];
    for (let t = 0; t < seconds; t += DT) {
      sim.time += DT;
      stepCityCars(DT, x, z, 0, 0, false, 24);
      while (cars.length < cityCars.want) {
        const c = cityExtra();
        if (!bringToTown(c, x, z, true, () => true)) break;
        cars.push(c);
      }
      for (const c of cars) {
        c.far = Math.hypot(c.x - x, c.z - z);
        if (c.far > 400 || c.town!.lost) bringToTown(c, x, z, false, () => true);
      }
      driveCars(DT, you);
      if (each(t)) break;
    }
    return { castro, stands };
  };

  it('gets along: nobody through anybody else, the wrong way, off the road or into what’s parked', () => {
    let [checks, hits, moving, crossed] = [0, 0, 0, 0];
    const reds: number[] = [];
    const was = new Map<Car, number>();
    const at = new Map<Car, [number, number, unknown]>();
    const spots: Box[] = [];
    const { stands } = drive(75, (t) => {
      for (const c of cars) {
        const n = c.town!;
        const before = was.get(c) ?? -1;
        const j = n.move?.junction;
        if (n.on >= 0 && before < 0) {
          crossed++;
          // (over the line on amber, it can be red by the time it's at the corner: not for long, though)
          if (j?.lights && lightAt(j, n.move!.ux, n.move!.uz, sim.time).light === 'red' && lightAt(j, n.move!.ux, n.move!.uz, sim.time - 3.5).light === 'red') reds.push(t);
        }
        was.set(c, n.on);
        const p = at.get(c);
        // (no jumping, but for being brought back from somewhere else)
        if (p && p[2] === n) expect(Math.hypot(c.x - p[0], c.z - p[1])).toBeLessThan(Math.max(0.6, c.speed * DT * 3));
        at.set(c, [c.x, c.z, n]);
        expect(Number.isFinite(c.x + c.y + c.z + c.yaw + c.pitch)).toBe(true);
        const r = cityRoads.routes[c.route];
        if (r?.one && n.on < 0) expect(c.dir).toBe(1);
      }
      if (Math.round(t / DT) % 6) return;
      cars.forEach((c, i) => {
        checks++;
        if (c.speed > 0.5) moving++;
        for (const o of cars.slice(i + 1)) if (Math.abs(o.y - c.y) < 3 && overlap(boxOf(c), boxOf(o))) hits++;
        spots.push(boxOf(c));
      });
    });
    expect(checks).toBeGreaterThan(2000);
    expect(moving / checks).toBeGreaterThan(0.5);
    expect(crossed).toBeGreaterThan(25);
    expect(hits / checks).toBeLessThan(0.004);
    expect(reds.length / crossed).toBeLessThan(0.06);
    const parked = (['sedan', 'hatch', 'suv'] as const).flatMap((k) => stands[k]).map((s): Box => ({ x: s.x, z: s.z, yaw: s.yaw + Math.PI / 2, l: 4.4, w: 1.8 }));
    // (the kerbs are lined with them)
    expect(parked.length).toBeGreaterThan(80);
    expect(spots.filter((b) => parked.some((q) => overlap(b, q, 0.2))).length / checks).toBeLessThan(0.004);
  });

  it('stops for somebody in the road', () => {
    // one that's going straight on for a while yet, with nobody near it
    let c!: Car;
    drive(60, (t) => {
      const next = cars.find((q) => q.far < 140 && q.speed > 4 && q.speed < 9.5 && q.town!.on < 0 && (!q.town!.move || (q.town!.move.from - q.d) * q.dir > 30) && Math.abs(q.yawRate) < 0.02 && !cars.some((o) => o !== q && Math.hypot(o.x - q.x, o.z - q.z) < 20));
      if (next) c = next;
      return t > 5 && !!next;
    });
    expect(c).toBeDefined();
    const you = { x: c.x + Math.sin(c.yaw) * 17, z: c.z + Math.cos(c.yaw) * 17, you: true };
    // (somebody at the kerb, about to step out where it'll be in two seconds; and in ten)
    const kerb = (s: number) => carComing(c.x + Math.sin(c.yaw) * c.speed * s - Math.cos(c.yaw) * 4, c.z + Math.cos(c.yaw) * c.speed * s + Math.sin(c.yaw) * 4, Math.cos(c.yaw), -Math.sin(c.yaw));
    expect(kerb(2)).toBe(true);
    cars.splice(0, cars.length, c);
    expect(kerb(10)).toBe(false);
    for (let t = 0; t < 6; t += DT) {
      sim.time += DT;
      driveCars(DT, [you]);
    }
    expect(c.speed).toBeLessThan(0.7);
    expect(Math.hypot(c.x - you.x, c.z - you.z)).toBeGreaterThan(CAR_TYPES[c.type].len / 2 + 0.8);
  });

  it('finds its way back to its lane after a knock', () => {
    drive(6, () => {});
    const c = cars.find((q) => q.speed > 3 && q.town!.on < 0)!;
    Object.assign(c, { loose: true, kx: Math.cos(c.yaw) * 2.5, kz: -Math.sin(c.yaw) * 2.5, kw: 0.6, hazard: 3 });
    for (let t = 0; t < 25 && (c.loose || c.back < 1); t += DT) {
      sim.time += DT;
      driveCars(DT, []);
    }
    expect(c.loose).toBe(false);
    expect(c.back === 1 || c.parked).toBe(true);
    expect(Number.isFinite(c.x + c.z)).toBe(true);
  });

  it('can be taken, driven off, left in the road, and is the traffic’s again after', () => {
    const { castro } = drive(8, () => {});
    const c = cars.find((q) => q.type < SPORTS && q.type !== BUS && q.speed < TAKE_SPEED && q.far < 120 && q.town!.on < 0)!;
    expect(c).toBeDefined();
    const s = initialPlayer();
    const side = CAR_TYPES[c.type].wid / 2 + 0.6;
    Object.assign(s, { x: c.x + Math.cos(c.yaw) * side, z: c.z - Math.sin(c.yaw) * side, y: c.y });
    populate(30, 0, 0);
    // (with the pavements in, for whoever's thrown out of it to walk off along)
    for (let t = 0; t < 10; t += DT) stepCrowd(DT, s, () => true);
    expect(town.here).toBe(true);
    Object.assign(s, { x: c.x + Math.cos(c.yaw) * side, z: c.z - Math.sin(c.yaw) * side, y: c.y });
    expect(carToTake(s)).toBe(c);
    takeCar(s, c);
    const thrown = people.filter((w) => w.react === Act.Knocked && Math.hypot(w.x - c.x, w.z - c.z) < 4);
    expect(thrown).toHaveLength(1);
    expect(thrown[0].city).toBe(true);
    expect(jack.car).toBe(c);
    const from = { x: c.x, z: c.z };
    const others = () => {
      for (const o of cars) o.far = Math.hypot(o.x - s.ride.x, o.z - s.ride.z);
      driveCars(DT, [{ x: s.ride.x, z: s.ride.z, you: true }]);
    };
    let furthest = 0;
    for (let t = 0; t < 4; t += DT) {
      sim.time += DT;
      stepRide(s.ride, jack.spec!, { throttle: 1, brake: 0, steer: 0, drift: false }, DT, jack.car);
      syncJack(s, DT);
      others();
      // it goes where you do, and nowhere of its own
      expect(Math.hypot(c.x - s.ride.x, c.z - s.ride.z)).toBeLessThan(0.01);
      furthest = Math.max(furthest, Math.hypot(c.x - from.x, c.z - from.z));
    }
    expect(furthest).toBeGreaterThan(3);
    leaveCar(s);
    expect(c.parked).toBe(true);
    for (let t = 0; t < 8; t += DT) {
      sim.time += DT;
      stepLeft(DT);
      syncJack(s, DT);
      others();
    }
    // (stopped, as near as makes no difference)
    expect(c.speed).toBeLessThan(0.02);
    expect(Number.isFinite(c.x + c.y + c.z)).toBe(true);
    // whoever was in it is somewhere sensible, too
    for (const w of people) expect(Number.isFinite(w.x + w.y + w.z)).toBe(true);
    expect(bringToTown(c, castro.x0 + 128, castro.z0 + 128, true, () => true)).toBe(true);
    expect(c.parked || c.driven).toBe(false);
    for (let t = 0; t < 3; t += DT) {
      sim.time += DT;
      driveCars(DT, []);
    }
    expect(cityRoads.routes[c.route]).toBeDefined();
  });

  it('is a campus car again when it’s brought home', () => {
    drive(3, () => {});
    const c = cars[0];
    expect(c.town).toBeTruthy();
    const net = network(true);
    placeCar(c, net, 0, 1);
    expect(c.town).toBeNull();
    cars.length = 0;
    cars.push(c, newCar());
    cars.pop();
    for (let t = 0; t < 3; t += DT) driveCars(DT, []);
    expect(net.routes[c.route]).toBeDefined();
  });
});
