import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inRoadway, streetsOf } from '../bayStreets';
import { laid, standing, wallsOf } from '../bayProps';
import { planChunk } from '../city';
import { town, tramNear } from '../cityCrowd';
import { STAY_ROOM, clearStays, keepStays, roomForAll, staysOf } from '../cityStay';
import { addWalks, cityWalks, dropWalks, resetWalks, walksOf, wantOf } from '../cityWalks';
import { CAR_LINES, carAt } from '../bayCars';
import { Act, blank, people, populate, stepCrowd } from '../crowdSim';
import { poseOf, limb, type Pose } from '../crowdPose';
import { newDog, stepDogs } from '../dogs';
import { WORLDS, chunkFromRaw, outskirts, resetOutskirts, setOutskirtsActive, setWorlds, worldFromManifest, type Chunk } from '../outskirts';
import { initialPlayer } from '../runner';
import { sim } from '../sim';
import { groundAt, standAt } from '../world';

/* San Francisco's people, on the few chunks of it kept here: Lombard Street,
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
/** you, stood in the middle of a street there */
const you = (c: Chunk) => {
  const s = initialPlayer();
  const street = c.strips.filter((q) => q.road && q.kerb).reduce((a, q) => {
    const far = (o: typeof q) => Math.hypot(o.ax - c.x0 - c.size / 2, o.az - c.z0 - c.size / 2);
    return far(q) < far(a) ? q : a;
  });
  Object.assign(s, { x: street.ax, z: street.az, y: groundAt(street.ax, street.az), mode: 'walk' });
  return s;
};
const lay = (c: Chunk) => {
  const { stands } = standing(c, planChunk(c.buildings, c.strips, true), streetsOf(c), [], def.dx, def.dz);
  laid.set(c.key, { table: stands.table, shelter: stands.shelter, signal: stands.signal, all: Object.values(stands).flat() });
};

beforeEach(() => {
  let s = 7;
  vi.spyOn(Math, 'random').mockImplementation(() => (s = (s * 16807) % 2147483647) / 2147483647);
});
afterEach(() => {
  vi.restoreAllMocks();
  clearStays();
  resetWalks();
  laid.clear();
  people.length = 0;
  resetOutskirts();
});

describe('where people walk in a city', () => {
  it('keeps to the pavements and the crossings, clear of the walls', () => {
    for (const c of open()) {
      const { routes } = walksOf(c);
      const walled = wallsOf(c.buildings);
      const streets = streetsOf(c);
      expect(routes.length).toBeGreaterThan(10);
      for (const r of routes) {
        expect(r.len).toBeGreaterThan(0);
        if (r.bridge) continue;
        for (const [x, z] of r.pts) {
          expect(walled(x, z)).toBe(false);
          // (out in the road only to cross it, and then no further than across)
          if (!r.cross) expect(inRoadway(streets, x, z, -0.5)).toBe(false);
        }
        if (r.cross) expect(r.len).toBeLessThan(32);
      }
    }
  });

  it('joins up: every join is both ways, and to somewhere within a step or two', () => {
    for (const c of open()) {
      const { routes } = walksOf(c);
      let joined = 0;
      routes.forEach((r, i) =>
        r.joins.forEach((list, v) =>
          list.forEach((j) => {
            joined++;
            const o = routes[j.route];
            expect(Math.hypot(o.pts[j.vertex][0] - r.pts[v][0], o.pts[j.vertex][1] - r.pts[v][1])).toBeLessThan(5);
            expect(o.joins[j.vertex].some((b) => b.route === i && b.vertex === v)).toBe(true);
          }),
        ),
      );
      expect(joined).toBeGreaterThan(routes.length);
    }
  });

  it('is busier where the shops are', () => {
    const { routes } = walksOf(castroOf(open()));
    const busy = routes.filter((r) => r.busy > 0.5 && !r.cross);
    const quiet = routes.filter((r) => r.busy === 0 && !r.cross && !r.park);
    expect(busy.length).toBeGreaterThan(3);
    expect(quiet.length).toBeGreaterThan(3);
    expect(Math.min(...busy.map(wantOf))).toBeGreaterThan(4 * Math.max(...quiet.map(wantOf)));
  });

  it('goes again with its chunk, and leaves nobody a way into where it was', () => {
    const chunks = open();
    for (const c of chunks) addWalks(c.key, c, walksOf(c));
    const all = Object.keys(cityWalks.routes).length;
    dropWalks(chunks[0].key);
    const left = Object.values(cityWalks.routes);
    expect(left.length).toBeLessThan(all);
    for (const r of left) for (const list of r.joins) for (const j of list) expect(cityWalks.routes[j.route]).toBeDefined();
    for (const list of cityWalks.spots.values()) for (const s of list) expect(cityWalks.routes[s.route]).toBeDefined();
    for (const c of chunks) dropWalks(c.key);
    expect(Object.keys(cityWalks.routes)).toHaveLength(0);
    expect(cityWalks.spots.size).toBe(0);
  });
});

describe('the crowd, out in a city', () => {
  it('is there soon after you are, walks its pavements, and goes home when you do', () => {
    const castro = castroOf(open());
    const s = you(castro);
    populate(120, 0, 0);
    const walled = wallsOf(castro.buildings);
    let [seen, walls, crossed, waited] = [0, 0, 0, 0];
    for (let t = 0; t < 40; t += DT) {
      stepCrowd(DT, s, (x) => x < s.x);
      if (t < 8) continue;
      for (const w of people) {
        if (!w.city) continue;
        seen++;
        if (walled(w.x, w.z)) walls++;
        if (cityWalks.routes[w.route].cross) crossed++;
        if (w.wait) waited++;
        expect(Number.isFinite(w.x + w.y + w.z)).toBe(true);
      }
    }
    const about = people.filter((w) => w.city);
    expect(about.length).toBeGreaterThan(20);
    expect(about.length).toBeLessThanOrEqual(Math.max(town.want * 1.2 + 5, 5));
    expect(walls / seen).toBeLessThan(0.02);
    expect(crossed).toBeGreaterThan(0);
    expect(waited).toBeGreaterThan(0);
    for (const w of about) if (w.far < 50) expect(Math.abs(w.y - standAt(w.x, w.z).y)).toBeLessThan(1.2);
    // back on campus
    Object.assign(s, { x: 0, z: 20, y: groundAt(0, 20) });
    for (let t = 0; t < 4; t += DT) stepCrowd(DT, s, () => true);
    expect(people.some((w) => w.city)).toBe(false);
    expect(Object.keys(cityWalks.routes)).toHaveLength(0);
  });

  it('thins out after dark, and where there are no shops', () => {
    const chunks = open();
    const s = you(castroOf(chunks));
    populate(60, 0, 0);
    for (let t = 0; t < 12; t += DT) stepCrowd(DT, s, () => true);
    const busy = town.want;
    expect(busy).toBeGreaterThan(20);
    const lombard = you(chunks.find((c) => c.key.includes('/0_') || c.key.includes('/-1_'))!);
    for (let t = 0; t < 12; t += DT) stepCrowd(DT, lombard, () => true);
    expect(town.want).toBeLessThan(busy);
  });

  it('is there by the time you come down out of the sky, and never turns up close in front of you', () => {
    const s = you(castroOf(open()));
    populate(120, 0, 0);
    const floor = s.y;
    Object.assign(s, { mode: 'fly', y: floor + 400 });
    const inSight = () => false;
    // (the first few seconds of being anywhere, nobody's seen it empty)
    for (let t = 0; t < 9; t += DT) stepCrowd(DT, s, inSight);
    expect(people.filter((w) => w.city)).toHaveLength(0);
    for (let y = 400; y > 0; y -= 30 * DT) {
      s.y = floor + y;
      const were = new Set(people.filter((w) => w.city));
      stepCrowd(DT, s, inSight);
      if (!town.arriving) for (const w of people) if (w.city && !were.has(w)) expect(Math.hypot(w.x - s.x, w.z - s.z, y)).toBeGreaterThan(80);
    }
    expect(people.filter((w) => w.city).length).toBeGreaterThan(0.6 * Math.min(120, town.want));
  });

  it("doesn't step out in front of a streetcar", () => {
    open();
    const at = carAt(CAR_LINES[3], 0, sim.time, { x: 0, z: 0, yaw: 0, speed: 0, off: false });
    expect(tramNear(at.x + def.dx, at.z + def.dz, 10)).toBe(true);
    expect(tramNear(at.x + def.dx + 5000, at.z + def.dz, 10)).toBe(false);
  });
});

describe('dogs', () => {
  it('keep up with whoever has them, on the same ground, and stand when they do', () => {
    const s = you(castroOf(open()));
    populate(80, 0, 0);
    for (let t = 0; t < 8; t += DT) stepCrowd(DT, s, () => true);
    const out = people.filter((w) => w.city && !w.look.sporty).slice(0, 12);
    expect(out).toHaveLength(12);
    for (const w of out) w.dog = newDog();
    let strides = 0;
    for (let t = 0; t < 25; t += DT) {
      sim.time += DT;
      stepCrowd(DT, s, () => true);
      stepDogs(people, DT, sim.time);
      for (const w of people) {
        if (!w.dog || !w.city) continue;
        const d = w.dog;
        expect(Math.hypot(d.x - w.x, d.z - w.z)).toBeLessThan(3.2);
        // (on what's under its own feet: in the Castro that can be a step up from theirs, which it takes a moment over)
        if (w.far < 100 && t > 5) expect(Math.abs(d.y - standAt(d.x, d.z, d.y + 0.6).y)).toBeLessThan(0.8);
        expect(Math.abs(d.pitch)).toBeLessThanOrEqual(0.5);
        if (d.pace > 0.5) strides++;
      }
    }
    expect(strides).toBeGreaterThan(200);
    // nobody going anywhere: nor's the dog
    const w = out.find((p) => p.city && p.dog)!;
    const held = { ...w, pace: 0 };
    Object.assign(held.dog!, { x: w.x + 0.8, z: w.z });
    for (let t = 0; t < 2; t += DT) stepDogs([held], DT, t);
    expect(held.dog!.pace).toBeLessThan(0.01);
    expect(held.dog!.x).toBeCloseTo(w.x + 0.8, 5);
  });

  it("aren't on campus", () => {
    populate(150, 0, 0);
    expect(people.some((w) => w.dog)).toBe(false);
  });
});

describe('those who stay put', () => {
  it('sit at the tables and stand about where there is room, and come and go with the chunk', () => {
    const castro = castroOf(open());
    lay(castro);
    const s = you(castro);
    populate(10, 0, 0);
    const before = people.length;
    for (let t = 0; t < 8; t += DT) {
      stepCrowd(DT, s, () => true);
      keepStays(DT, s.x, s.z, false);
    }
    const staying = people.slice(before).filter((w) => w.kind !== 'walk');
    expect(staying.length).toBeGreaterThan(8);
    expect(staying.length).toBeLessThanOrEqual(STAY_ROOM);
    const walled = wallsOf(castro.buildings);
    const tables = laid.get(castro.key)!.table;
    for (const w of staying) {
      expect(walled(w.home[0], w.home[1])).toBe(false);
      if (w.seat && tables.length && w.seat < 0.48) expect(Math.min(...tables.map((q) => Math.hypot(q.x - w.home[0], q.z - w.home[1])))).toBeCloseTo(0.57, 1);
    }
    for (const [i, a] of staying.entries()) for (const b of staying.slice(i + 1)) expect(Math.hypot(a.home[0] - b.home[0], a.home[1] - b.home[1])).toBeGreaterThan(0.35);
    // gone with it, and nobody else with them
    keepStays(1, s.x + 5000, s.z, false);
    expect(people).toHaveLength(before);
  });

  it('are never left talking to themselves', () => {
    const castro = castroOf(open());
    lay(castro);
    const { routes } = walksOf(castro);
    const all = staysOf(castro, routes, laid.get(castro.key)!);
    const size = (list: typeof all) => list.reduce((m, p) => (p.party ? m.set(p.party, (m.get(p.party) ?? 0) + 1) : m), new Map<number, number>());
    const whole = size(all);
    expect([...whole.values()].some((n) => n > 1)).toBe(true);
    for (let room = 0; room <= all.length; room++) {
      const kept = roomForAll(all, room);
      expect(kept.length).toBeLessThanOrEqual(room);
      for (const [party, n] of size(kept)) expect(n).toBe(whole.get(party));
    }
    expect(roomForAll(all, all.length)).toHaveLength(all.length);
    // (each of a pair or three stood talking has somebody in front of them)
    for (const p of all) {
      if (p.kind !== 'stand' || !p.party || whole.get(p.party)! < 2) continue;
      const near = Math.min(...all.filter((q) => q !== p && q.party === p.party).map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
      expect(near).toBeLessThan(1.8);
    }
  });

  it('sit on a chair, not on the ground or through it', () => {
    const w = blank('sit');
    w.seat = 0.465;
    const pose = { legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 } as Pose;
    for (const seed of [0.05, 0.4, 0.8])
      for (let t = 0; t < 40; t += 0.7) {
        w.seed = seed;
        poseOf(w, t, pose);
        const hips = pose.lift + 0.935 * Math.cos(pose.lean);
        expect(hips).toBeGreaterThan(0.5);
        expect(hips).toBeLessThan(0.65);
        // the feet on the floor, near enough
        for (const l of [pose.legL, pose.legR]) {
          const at = l.rx + pose.lean;
          const ankle = hips - 0.44 * Math.cos(at) - 0.43 * Math.cos(at + l.bend);
          expect(ankle).toBeGreaterThan(0.02);
          expect(ankle).toBeLessThan(0.22);
        }
      }
    w.react = Act.Wave;
    expect(() => poseOf(w, 1, pose)).not.toThrow();
  });
});
