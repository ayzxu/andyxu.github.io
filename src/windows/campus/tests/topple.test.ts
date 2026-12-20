import { describe, expect, it } from 'vitest';
import { J, P, RACE, distance, jointAngle, newRunner, pinGap, stepRunner, type Keys, type Runner } from '../topple';
import { LANE, LANE_PATH, laneAt, leaveTopple, onTrack, restartTopple, startTopple, stepTopple, topple } from '../toppleGame';
import { pitchLocal, pitchWorld } from '../pitches';
import { TRACK } from '../world';

const keys = (s: string): Keys => ({ a: s.includes('a'), s: s.includes('s'), k: s.includes('k'), l: s.includes('l') });
const NONE = keys('');

/** Run a rhythm of key sets, each held `beat` seconds, at 60 frames a second */
function run(r: Runner, rhythm: string[], beat: number, seconds: number) {
  let t = 0;
  let furthest = 0;
  while (t < seconds && (r.phase === 'ready' || r.phase === 'run')) {
    stepRunner(r, keys(rhythm[Math.floor(t / beat) % rhythm.length]), 1 / 60);
    t += 1 / 60;
    furthest = Math.max(furthest, distance(r));
  }
  return { t, furthest };
}

/** A little random number source, so the mashing's the same every run */
function rand(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

describe('the runner', () => {
  it('stands set and still on the line until the first key', () => {
    const r = newRunner();
    const before = r.bodies.map((b) => [b.x, b.y, b.a]);
    for (let i = 0; i < 300; i++) stepRunner(r, NONE, 1 / 60);
    expect(r.phase).toBe('ready');
    expect(r.time).toBe(0);
    expect(r.bodies.map((b) => [b.x, b.y, b.a])).toEqual(before);
    // feet on the track, nothing under it
    for (const b of r.bodies) expect(b.y - b.r).toBeGreaterThan(-0.01);
  });

  it('starts the clock on the first key', () => {
    const r = newRunner();
    stepRunner(r, keys('a'), 1 / 60);
    expect(r.phase).toBe('run');
    for (let i = 0; i < 59; i++) stepRunner(r, keys('a'), 1 / 60);
    expect(r.time).toBeGreaterThan(0.9);
  });

  it('swings a joint slowly while a key is down, and holds it there when let go', () => {
    const r = newRunner();
    const hip0 = jointAngle(r, J.HipR);
    for (let i = 0; i < 12; i++) stepRunner(r, keys('a'), 1 / 60);
    const hip = jointAngle(r, J.HipR);
    // a fifth of a second: on its way, nowhere near a split
    expect(hip - hip0).toBeGreaterThan(0.25);
    expect(hip - hip0).toBeLessThan(1);
    for (let i = 0; i < 60; i++) stepRunner(r, NONE, 1 / 60);
    expect(Math.abs(jointAngle(r, J.HipR) - hip)).toBeLessThan(0.3);
  });

  it('stays up when let go, and stands still (no creeping along the track)', () => {
    const r = newRunner();
    stepRunner(r, keys('k'), 1 / 60);
    for (let i = 0; i < 60 * 4; i++) stepRunner(r, NONE, 1 / 60);
    expect(r.phase).toBe('run');
    expect(r.bodies[P.Torso].y).toBeGreaterThan(0.85);
    const x = distance(r);
    let fast = 0;
    for (let i = 0; i < 60 * 6; i++) {
      stepRunner(r, NONE, 1 / 60);
      for (const b of r.bodies) fast = Math.max(fast, Math.hypot(b.vx, b.vy));
    }
    // it sags and settles a little, but goes nowhere
    expect(fast).toBeLessThan(0.3);
    expect(Math.abs(distance(r) - x)).toBeLessThan(0.2);
  });

  it('keeps its joints together, however hard the keys are mashed', () => {
    const next = rand(7);
    for (let n = 0; n < 6; n++) {
      const r = newRunner();
      let worst = 0;
      for (let i = 0; i < 60 * 10 && r.phase !== 'won'; i++) {
        const k = { a: next() < 0.5, s: next() < 0.5, k: next() < 0.5, l: next() < 0.5 };
        stepRunner(r, k, 1 / 60);
        for (let j = 0; j < r.joints.length; j++) worst = Math.max(worst, pinGap(r, j as J));
        for (const b of r.bodies) expect(Number.isFinite(b.x + b.y + b.a)).toBe(true);
      }
      expect(worst).toBeLessThan(0.1);
    }
  });

  it('falls on its face when mashed, a few metres from the start at most', () => {
    const next = rand(42);
    let fell = 0;
    for (let n = 0; n < 8; n++) {
      const r = newRunner();
      // a new handful of keys about eight times a second
      let k = keys('a');
      for (let i = 0; i < 60 * 20 && r.phase !== 'down'; i++) {
        if (i % 8 === 0) k = { a: next() < 0.5, s: next() < 0.5, k: next() < 0.5, l: next() < 0.5 };
        stepRunner(r, k, 1 / 60);
      }
      if (r.phase === 'down') {
        fell++;
        expect(r.fell).toMatch(/head|hands/);
        expect(distance(r)).toBeLessThan(10);
      }
    }
    expect(fell).toBeGreaterThanOrEqual(6);
  });

  it('gets hardly anywhere on the thighs alone', () => {
    const r = newRunner();
    const { furthest } = run(r, ['a', 's'], 0.3, 20);
    expect(furthest).toBeLessThan(2);
  });

  it('shuffles a long way, for someone who has the timing', () => {
    // two key sets, about a quarter second each, found by searching for a rhythm that keeps going
    const r = newRunner();
    stepRunner(r, keys('a'), 0);
    let t = 0;
    let set = 0;
    let left = 7 / 30;
    while (t < 40 && r.phase === 'run') {
      stepRunner(r, keys(set ? 'al' : 'sk'), 1 / 30);
      t += 1 / 30;
      left -= 1 / 30;
      if (left <= 0) {
        set = 1 - set;
        left += 7 / 30;
      }
    }
    expect(r.phase).toBe('run');
    expect(distance(r)).toBeGreaterThan(20);
  });

  it('goes limp once down', () => {
    const r = newRunner();
    run(r, ['ak', 'sl'], 0.4, 10);
    expect(r.phase).toBe('down');
    const t = r.time;
    for (let i = 0; i < 120; i++) stepRunner(r, keys('ak'), 1 / 60);
    expect(r.time).toBe(t);
    expect(r.phase).toBe('down');
  });

  it('wins at 100 m', () => {
    const r = newRunner();
    stepRunner(r, keys('a'), 1 / 60);
    // carried over the line (the engine works in tenths of a metre)
    for (const b of r.parts) b.setPosition({ x: b.getPosition().x + (RACE + 0.5) * 10, y: b.getPosition().y });
    stepRunner(r, NONE, 1 / 30);
    expect(r.phase).toBe('won');
  });
});

describe('the track', () => {
  it('runs the 100 m in lane 4 to the real finish line', () => {
    expect(TRACK && LANE_PATH).toBeTruthy();
    const t = TRACK!;
    const end = laneAt(LANE_PATH!, RACE);
    const [u, v] = pitchLocal(t, end.x, end.z);
    expect(u).toBeCloseTo(t.straight / 2, 0);
    expect(v).toBeCloseTo(t.radius + (LANE - 0.5) * t.lane, 0);
    // a straight last stretch, along the near straight
    const before = laneAt(LANE_PATH!, RACE - 40);
    const [u2, v2] = pitchLocal(t, before.x, before.z);
    expect(u2).toBeCloseTo(t.straight / 2 - 40, 0);
    expect(v2).toBeCloseTo(v, 1);
    // the start is 100 m back round the bend: still in lane 4
    const start = laneAt(LANE_PATH!, 0);
    const [us, vs] = pitchLocal(t, start.x, start.z);
    const half = t.straight / 2;
    expect(Math.hypot(us - Math.max(-half, Math.min(half, us)), vs)).toBeCloseTo(t.radius + (LANE - 0.5) * t.lane, 0);
  });

  it('knows the track from the field and the stands', () => {
    const t = TRACK!;
    const [x, z] = pitchWorld(t, 0, t.radius + 2 * t.lane);
    expect(onTrack(x, z)).toBe(true);
    const [fx, fz] = pitchWorld(t, 0, 0);
    expect(onTrack(fx, fz)).toBe(false);
    const [sx, sz] = pitchWorld(t, 0, t.radius + t.lanes * t.lane + 12);
    expect(onTrack(sx, sz)).toBe(false);
  });
});

describe('a run', () => {
  it('starts, keeps a best, restarts and leaves', () => {
    expect(startTopple()).toBe(true);
    expect(topple.on).toBe(true);
    expect(topple.runner.phase).toBe('ready');
    // down a few metres on
    stepTopple(keys('a'), 1 / 60);
    for (const b of topple.runner.parts) b.setPosition({ x: b.getPosition().x + 60, y: b.getPosition().y });
    let i = 0;
    while (topple.runner.phase === 'run' && i++ < 60 * 20) stepTopple(keys(i % 30 < 15 ? 'k' : 'l'), 1 / 60);
    expect(topple.runner.phase).toBe('down');
    expect(topple.result?.kind).toBe('down');
    expect(topple.result?.best).toBe(true);
    expect(topple.record.best).toBeGreaterThan(5);
    const best = topple.record.best;
    restartTopple();
    expect(topple.result).toBeNull();
    expect(topple.runner.phase).toBe('ready');
    expect(topple.record.best).toBe(best);
    leaveTopple();
    expect(topple.on).toBe(false);
  });
});
