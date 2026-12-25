/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launch, leaveCraft, soak } from '../afloat';
import { FLIES, HULLS, IDLE, WATER_BODIES, initialCraft, isCraft, nextCraft, stepCraft, type CraftInput, type WaterBody } from '../craft';
import { QUALITY, forQuality } from '../graphics';
import { BODIES } from '../yourself';
import { initialRide, type RideState } from '../drive';
import { WORLDS, chunkFromRaw, resetOutskirts, setWorlds, worldFromManifest, type World } from '../outskirts';
import { initialPlayer, type PlayerState } from '../runner';
import { beachLine } from '../surf';
import { AFLOAT, BREATH, CRAWL, STROKE, outOfDepth, startSwim, stepSwim, wade, type SwimInput } from '../swim';
import { DEFAULT_GARAGE, GARAGE_BODIES, loadCraft, saveCraft, specFor, type Body } from '../vehicle';
import { breakersAt, nearestWater, surfaceAt, water, waterAt } from '../water';
import { groundAt, standAt } from '../world';

const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');
const load = (id: string): World =>
  worldFromManifest(JSON.parse(readFileSync(join(fixtures, id, 'manifest.json'), 'utf8')), WORLDS.find((d) => d.id === id)!);
let sf: World;
beforeEach(() => {
  const pit = load('pittsburgh');
  sf = load('sanfrancisco');
  setWorlds([pit, sf]);
  for (const w of [pit, sf]) for (const f of readdirSync(join(fixtures, w.def.id, 'chunks'))) chunkFromRaw(`${w.def.id}/${f.replace('.json', '')}`, JSON.parse(readFileSync(join(fixtures, w.def.id, 'chunks', f), 'utf8')), w);
  Object.assign(water, { time: 0, moves: 1, ripples: null, real: false });
});
afterEach(() => resetOutskirts());

const spec = (body: Body) => specFor({ ...DEFAULT_GARAGE, body });
/** the middle of the bay, and well off Ocean Beach */
const bay = (): [number, number] => [sf.def.dx - 1500, sf.def.dz - 4400];
const run = (seconds: number, frame: (dt: number) => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    water.time += 1 / 60;
    water.floats.length = 0;
    frame(1 / 60);
  }
};
const afloatOn = (x: number, z: number, heading = 0): RideState => ({ ...initialRide(x, z, heading), y: surfaceAt(x, z)!, craft: initialCraft() });

describe('the water', () => {
  it('is where the map has it, as deep as it should be, and its surface moves', () => {
    const [x, z] = bay();
    const w = waterAt(x, z)!;
    expect(w.sea).toBe(true);
    expect(w.level).toBe(sf.sea);
    expect(w.level - w.bed).toBeGreaterThan(4);
    const seen = new Set<number>();
    for (let t = 0; t < 10; t++) {
      water.time = t;
      seen.add(surfaceAt(x, z)!);
      expect(Math.abs(surfaceAt(x, z)! - w.level)).toBeLessThan(0.6);
    }
    expect(seen.size).toBeGreaterThan(5);
    // none on the hills, nor on the campus
    expect(waterAt(sf.def.dx - 1269, 329)).toBeNull();
    expect(waterAt(0, 0)).toBeNull();
    expect(standAt(x, z).y).toBeCloseTo(w.bed);
    water.moves = 0;
    expect(surfaceAt(x, z)).toBe(w.level);
  });
});

describe('swimming', () => {
  const still: SwimInput = { x: 0, z: 0, along: 0, pitch: 0, hard: false, up: false, down: false };
  const you = (x: number, z: number, y: number): PlayerState => ({ ...initialPlayer(), x, z, y, vx: 0, vz: 0, vy: 0 });

  it('starts when you fall in, takes you under from a height, and floats you back up to the surface', () => {
    const [x, z] = bay();
    const s = you(x, z, 4);
    expect(outOfDepth(s)).toBe(false);
    Object.assign(s, { y: surfaceAt(x, z)! - 1.3, vy: -14, airborne: true });
    expect(outOfDepth(s)).toBe(true);
    startSwim(s);
    expect(s.airborne).toBe(false);
    let deepest = 0;
    run(9, (dt) => {
      stepSwim(s, still, dt);
      deepest = Math.max(deepest, surfaceAt(s.x, s.z)! - s.y);
    });
    expect(deepest).toBeGreaterThan(AFLOAT + 0.6);
    expect(surfaceAt(s.x, s.z)! - s.y).toBeCloseTo(AFLOAT, 0);
    expect(s.swim!.under).toBe(false);
    expect(Math.hypot(s.x - x, s.z - z)).toBeLessThan(1);
  });

  it('goes faster at the crawl, whichever way you ask', () => {
    const [x, z] = bay();
    for (const [hard, speed] of [[false, STROKE], [true, CRAWL]] as const) {
      const s = you(x, z, surfaceAt(x, z)! - AFLOAT);
      startSwim(s);
      run(4, (dt) => stepSwim(s, { ...still, x: 0.6, z: -0.8, along: 1, hard }, dt));
      expect(s.speed).toBeGreaterThan(speed * 0.93);
      expect(s.speed).toBeLessThan(speed * 1.02);
      expect(Math.atan2(-(s.x - x), -(s.z - z))).toBeCloseTo(Math.atan2(-0.6, 0.8), 1);
      expect(s.facing).toBeCloseTo(Math.atan2(-0.6, 0.8), 1);
    }
  });

  it('dives, runs out of breath, and never goes through the bottom', () => {
    const [x, z] = bay();
    const s = you(x, z, surfaceAt(x, z)! - AFLOAT);
    startSwim(s);
    run(6, (dt) => stepSwim(s, { ...still, down: true }, dt));
    const w = waterAt(s.x, s.z)!;
    expect(s.swim!.under).toBe(true);
    expect(s.y).toBeLessThan(w.level - 3);
    expect(s.y).toBeGreaterThan(w.bed - 0.6);
    expect(s.swim!.breath).toBeCloseTo(1 - 6 / BREATH, 1);
    s.swim!.breath = 0;
    run(4, (dt) => stepSwim(s, still, dt));
    expect(s.swim!.under).toBe(false);
  });

  it('puts you back on your feet on the beach, slower the deeper you are in it', () => {
    const z = 1500;
    const x = sf.def.dx + beachLine(z) - 90;
    const s = you(x, z, surfaceAt(x, z)! - AFLOAT);
    water.moves = 0;
    expect(waterAt(x, z)!.level - waterAt(x, z)!.bed).toBeGreaterThan(1.6);
    startSwim(s);
    let out = 0;
    run(40, (dt) => {
      if (out) return;
      if (!stepSwim(s, { ...still, x: 1, z: 0, along: 1, hard: true }, dt)) out = surfaceAt(s.x, s.z)! - s.y;
    });
    expect(out).toBeGreaterThan(0.8);
    expect(out).toBeLessThan(1.4);
    expect(s.swim).toBeNull();
    const deep = wade(s, 1 / 60);
    expect(deep).toBeLessThan(0.6);
    const up = you(sf.def.dx + beachLine(z) + 60, z, 0);
    up.y = groundAt(up.x, up.z);
    expect(wade(up, 1 / 60)).toBe(1);
  });
});

describe('on the water', () => {
  const go: CraftInput = { ...IDLE, throttle: 1 };

  it('floats level where it is with nobody on it', () => {
    const [x, z] = bay();
    for (const body of WATER_BODIES) {
      const r = afloatOn(x, z);
      run(12, (dt) => stepCraft(r, spec(body), null, dt));
      expect(Math.abs(r.y - surfaceAt(r.x, r.z)!), body).toBeLessThan(0.12);
      expect(Math.abs(r.pitch), body).toBeLessThan(0.12);
      expect(Math.abs(r.lean), body).toBeLessThan(0.12);
      expect(Math.hypot(r.x - x, r.z - z), body).toBeLessThan(6);
    }
  });

  it('gets up to its speed, and no faster', () => {
    const [x, z] = bay();
    for (const body of ['jetski', 'foil', 'canoe'] as const) {
      const r = afloatOn(x, z, 1.2);
      run(14, (dt) => stepCraft(r, spec(body), { ...go, hard: true }, dt));
      expect(r.speed, body).toBeGreaterThan(HULLS[body].top * 0.72);
      expect(r.speed, body).toBeLessThan(HULLS[body].top * 1.12);
      // and stops again
      run(9, (dt) => stepCraft(r, spec(body), { ...IDLE, brake: body === 'canoe' ? 0 : 0.4 }, dt));
      expect(Math.abs(r.speed), body).toBeLessThan(HULLS[body].top * 0.3);
    }
  });

  it('turns the way it is steered, leaning in', () => {
    const [x, z] = bay();
    for (const body of ['jetski', 'foil', 'canoe'] as const)
      for (const steer of [1, -1]) {
        const r = afloatOn(x, z, 0);
        run(5, (dt) => stepCraft(r, spec(body), go, dt));
        const was = r.heading;
        run(1.6, (dt) => stepCraft(r, spec(body), { ...go, steer }, dt));
        expect((r.heading - was) * steer, `${body} ${steer}`).toBeGreaterThan(0.25);
        if (body !== 'canoe') expect(r.lean * steer, `${body} ${steer}`).toBeGreaterThan(0.12);
      }
  });

  it('the hydrofoil lifts clear of the water once it is going, and settles again as it slows', () => {
    const [x, z] = bay();
    const r = afloatOn(x, z);
    const over = () => r.y - surfaceAt(r.x, r.z)!;
    run(1, (dt) => stepCraft(r, spec('foil'), go, dt));
    expect(over()).toBeLessThan(0.25);
    run(8, (dt) => stepCraft(r, spec('foil'), go, dt));
    expect(over()).toBeGreaterThan(FLIES * 0.6);
    expect(over()).toBeLessThan(FLIES * 1.6);
    run(12, (dt) => stepCraft(r, spec('foil'), IDLE, dt));
    expect(over()).toBeLessThan(0.2);
  });

  it('the jet ski hops, leaves the water, and comes down on it again', () => {
    const [x, z] = bay();
    const r = afloatOn(x, z);
    run(5, (dt) => stepCraft(r, spec('jetski'), go, dt));
    let air = 0;
    let t = 0;
    run(3, (dt) => {
      t += dt;
      stepCraft(r, spec('jetski'), { ...go, hop: t > 0.1 && t < 0.3 }, dt);
      air = Math.max(air, r.craft!.air);
    });
    expect(air).toBeGreaterThan(0.35);
    expect(air).toBeLessThan(2);
    expect(r.airborne).toBe(false);
  });

  it('stays in the water: it runs aground on the beach rather than up it', () => {
    const z = 1500;
    const r = afloatOn(sf.def.dx + beachLine(z) - 60, z, -Math.PI / 2);
    run(10, (dt) => stepCraft(r, spec('jetski'), go, dt));
    expect(waterAt(r.x, r.z)).not.toBeNull();
    expect(r.x).toBeLessThan(sf.def.dx + beachLine(z) + 25);
  });

  it('a surfer paddles for a wave, is up on it, and rides it in, much faster than they could paddle', () => {
    let best = 0;
    let rides = 0;
    for (const z of [1210, 1390, 1505, 1640, 1777]) {
      const x = sf.def.dx + beachLine(z) - 118;
      water.time = 40;
      const r = afloatOn(x, z, -Math.PI / 2);
      let stood = 0;
      let top = 0;
      run(45, (dt) => {
        // lying there till one's coming, then paddling
        const s = [6, 12].map((d) => breakersAt(r.x - d, r.z)!);
        const coming = s.some((q) => q.height > 0.7 && q.ahead > 0 && q.ahead < 9) || r.craft!.stand > 0;
        stepCraft(r, spec('surf'), { ...IDLE, throttle: coming ? 1 : 0, hard: coming }, dt);
        if (r.craft!.stand > 0.9) stood += dt;
        top = Math.max(top, r.speed);
      });
      if (stood > 1.5) rides++;
      best = Math.max(best, top);
    }
    expect(rides).toBeGreaterThanOrEqual(3);
    expect(best).toBeGreaterThan(5.5);
    expect(best).toBeLessThan(HULLS.surf.top * 1.2);
  });

  it('comes through a frame with no time in it (a pause), and a very long one, with everything still a number', () => {
    const [x, z] = bay();
    for (const body of WATER_BODIES) {
      const r = afloatOn(x, z);
      const all = () => [r.x, r.y, r.z, r.vy, r.speed, r.heading, r.yawRate, r.pitch, r.lean, ...Object.values(r.craft!).map(Number)];
      stepCraft(r, spec(body), go, 0);
      run(1, (dt) => stepCraft(r, spec(body), { ...go, steer: 0.5 }, dt));
      const was = all();
      stepCraft(r, spec(body), go, 0);
      expect(all()).toEqual(was);
      for (let i = 0; i < 30; i++) stepCraft(r, spec(body), { ...go, hop: i % 7 === 0 }, 0.05);
      for (const v of all()) expect(Number.isNaN(v), body).toBe(false);
    }
    const s = { ...initialPlayer(), x, z, y: surfaceAt(x, z)! - AFLOAT, vx: 0, vz: 0, vy: 0 };
    startSwim(s);
    const still: SwimInput = { x: 1, z: 0, along: 1, pitch: 0, hard: true, up: false, down: false };
    for (const dt of [0, 0.016, 0, 0.05, 0.05]) stepSwim(s, still, dt);
    for (const v of [s.x, s.y, s.z, s.vx, s.vy, s.vz, s.speed, s.facing, s.turnRate, s.swim!.phase]) expect(Number.isFinite(v)).toBe(true);
  });

  it('is launched from the water or the bank, got back onto where it floats, and got off over the side', () => {
    const [x, z] = bay();
    const s = { ...initialPlayer(), x, z, y: surfaceAt(x, z)! - AFLOAT };
    startSwim(s);
    expect(launch(s)).toBe(true);
    expect(s.mode).toBe('ride');
    expect(s.swim).toBeNull();
    const at = [s.ride.x, s.ride.z];
    leaveCraft(s, spec('jetski'));
    expect(s.mode).toBe('walk');
    expect(s.swim).not.toBeNull();
    expect(launch(s)).toBe(true);
    expect([s.ride.x, s.ride.z]).toEqual(at);
    // no launching one on a hill
    const dry = { ...initialPlayer(), x: sf.def.dx - 1269, z: 329, y: groundAt(sf.def.dx - 1269, 329) };
    expect(launch(dry)).toBe(false);
    expect(dry.mode).toBe('walk');
  });
});

describe('something with wheels, in the water', () => {
  it('a car floats a little, then goes down, and puts you out before it does', () => {
    const [x, z] = bay();
    const r = { ...initialRide(x, z, 0), y: surfaceAt(x, z)! - 0.3, speed: 12 };
    let out = 0;
    run(12, (dt) => {
      r.y -= 2 * dt;
      if (soak(r, spec('tanuki'), dt, !out) && !out) out = water.time;
    });
    expect(out).toBeGreaterThan(2.5);
    expect(out).toBeLessThan(4.5);
    expect(r.y).toBeLessThan(surfaceAt(x, z)! - 1.8);
    expect(Math.abs(r.speed)).toBeLessThan(0.5);
  });

  it('a motorcycle drowns at once, and one on dry land is left alone', () => {
    const [x, z] = bay();
    const r = { ...initialRide(x, z, 0), y: surfaceAt(x, z)! - 1, speed: 10 };
    expect(soak(r, spec('sport'), 1 / 60, true)).toBe(true);
    const dry = initialRide(10, 10, 0);
    dry.speed = 10;
    expect(soak(dry, spec('sport'), 1 / 60, true)).toBe(false);
    expect(dry.speed).toBe(10);
  });

  it('finds the nearest water that is deep enough', () => {
    const [x, z] = bay();
    const at = nearestWater(x, z, 20)!;
    expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(3);
    expect(nearestWater(sf.def.dx - 1269, 329, 15)).toBeNull();
  });
});

describe('what you have for the water', () => {
  it('is kept for next time, apart from what is in the garage', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    expect(loadCraft()).toBe('jetski');
    saveCraft('surf');
    expect(loadCraft()).toBe('surf');
    kept.set('andyos-campus-craft-v1', 'submarine');
    expect(loadCraft()).toBe('jetski');
    vi.unstubAllGlobals();
    // (never one of the garage's, nor the other way round)
    expect(GARAGE_BODIES.some((b) => isCraft(b))).toBe(false);
    let b: WaterBody = 'jetski';
    for (let i = 0; i < WATER_BODIES.length; i++) b = nextCraft(b);
    expect(b).toBe('jetski');
  });

  it('can be seen by everyone else on campus: its number is its own, and the old ones have not moved', () => {
    expect(BODIES.slice(0, 9)).toEqual(['sport', 'scooter', 'kart', 'skate', 'buggy', 'bessemer', 'tanuki', 'razorbill', 'peregrine']);
    for (const b of WATER_BODIES) expect(BODIES.indexOf(b)).toBeGreaterThan(8);
  });
});

describe('Uber', () => {
  it('brings the water physics with it, and takes them away again; they can be had without it', () => {
    expect(forQuality('uber', { quality: 'high', water: 'waves' })).toEqual({ quality: 'uber', water: 'physics' });
    expect(forQuality('ultra', { quality: 'uber', water: 'physics' })).toEqual({ quality: 'ultra', water: 'reflections' });
    expect(forQuality('balanced', { quality: 'uber', water: 'physics' }).water).toBe('waves');
    // (nothing else changed under you)
    expect(forQuality('high', { quality: 'balanced', water: 'simple' })).toEqual({ quality: 'high' });
    expect(forQuality('high', { quality: 'balanced', water: 'physics' })).toEqual({ quality: 'high' });
    expect(QUALITY.uber.crowd).toBeGreaterThan(QUALITY.ultra.crowd);
  });
});
