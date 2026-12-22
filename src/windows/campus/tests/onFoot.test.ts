/* On foot, out on campus: you have some weight. Nothing about how you start,
   stop or turn happens in a frame, but it's quick to do as it's asked. */

import { describe, expect, it } from 'vitest';
import { footing, stepBody, stepFeet } from '../onFoot';
import { animateRunner, buildRunner, type RunnerAnim } from '../runner';

const DT = 1 / 60;
const RUN = 6.4;
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/** You, with keys: where each is asked for (rad, or null for none), a speed, and what came of it */
function runs(plan: [secs: number, way: number | null, top?: number][], dt = DT) {
  const f = footing();
  const now = { vx: 0, vz: 0, facing: 0, rate: 0, x: 0, z: 0 };
  const seen: { t: number; v: number; facing: number; rate: number; a: number; x: number; z: number; spin: number }[] = [];
  let t = 0;
  for (const [secs, way, top = RUN] of plan) {
    const tx = way === null ? 0 : -Math.sin(way) * top;
    const tz = way === null ? 0 : -Math.cos(way) * top;
    for (let k = 0; k < Math.round(secs / dt); k++) {
      const [vx, vz] = stepFeet(f, now.vx, now.vz, tx, tz, now.facing, dt);
      const a = Math.hypot(vx - now.vx, vz - now.vz) / dt;
      now.vx = vx;
      now.vz = vz;
      const rate = stepBody(now.facing, now.rate, vx, vz, tx, tz, dt);
      const spin = Math.abs(rate - now.rate) / dt;
      now.rate = rate;
      now.facing = wrap(now.facing + rate * dt);
      now.x += vx * dt;
      now.z += vz * dt;
      t += dt;
      seen.push({ t, v: Math.hypot(vx, vz), facing: now.facing, rate, a, x: now.x, z: now.z, spin });
    }
  }
  return seen;
}

describe('running about', () => {
  it('gets up to a jog in about half a second, a sprint in a bit more, and is never past it', () => {
    const jog = runs([[2, 0]]);
    const by = jog.find((s) => s.v > RUN * 0.95)!.t;
    expect(by).toBeGreaterThan(0.3);
    expect(by).toBeLessThan(0.6);
    expect(Math.max(...jog.map((s) => s.v))).toBeLessThan(RUN + 0.01);
    const flat = runs([[3, 0, 12.5]]);
    const fast = flat.find((s) => s.v > 12)!.t;
    expect(fast).toBeGreaterThan(0.8);
    expect(fast).toBeLessThan(1.5);
  });

  it('pulls up in a couple of strides, and stands still', () => {
    const s = runs([
      [2, 0],
      [1, null],
    ]);
    const still = s.find((k) => k.t > 2 && k.v === 0)!;
    expect(still.t - 2).toBeGreaterThan(0.2);
    expect(still.t - 2).toBeLessThan(0.6);
    expect(s[s.length - 1].v).toBe(0);
    expect(still.z - s[119].z).toBeGreaterThan(-1.8);
  });

  it('takes a corner at a run: round it, not to a stop and off again', () => {
    const s = runs([
      [1.5, 0],
      [1.2, Math.PI / 2],
    ]).filter((k) => k.t > 1.5);
    expect(Math.min(...s.map((k) => k.v))).toBeGreaterThan(RUN * 0.75);
    // and it's done soon enough to feel like you're the one doing it
    const round = s.find((k) => Math.abs(wrap(k.facing - Math.PI / 2)) < 0.15)!;
    expect(round.t - 1.5).toBeLessThan(0.75);
  });

  it('asked to go back: brakes, turns, and pushes off again', () => {
    const s = runs([
      [1.5, 0],
      [1.6, Math.PI],
    ]).filter((k) => k.t > 1.5);
    expect(Math.min(...s.map((k) => k.v))).toBeLessThan(0.6);
    expect(s[s.length - 1].v).toBeGreaterThan(RUN * 0.95);
    expect(Math.abs(wrap(s[s.length - 1].facing - Math.PI))).toBeLessThan(0.05);
  });

  it('nothing happens in a frame, however the keys are mashed', () => {
    const mash: [number, number | null][] = [];
    for (let k = 0; k < 40; k++) mash.push([0.04 + 0.21 * Math.abs(Math.sin(k * 7.3)), k % 7 === 6 ? null : (Math.floor(Math.abs(Math.sin(k * 3.1)) * 8) * Math.PI) / 4]);
    for (const dt of [1 / 144, 1 / 60, 1 / 30]) {
      const s = runs(mash, dt);
      expect(Math.max(...s.map((k) => k.a)), `${dt}`).toBeLessThan(45);
      expect(Math.max(...s.map((k) => Math.abs(k.rate))), `${dt}`).toBeLessThan(9.1);
      if (dt < 0.02) expect(Math.max(...s.map((k) => k.spin)), `${dt}`).toBeLessThan(260);
      expect(Math.max(...s.map((k) => k.v)), `${dt}`).toBeLessThan(RUN + 0.01);
    }
  });

  it('stood still facing the other way, turns first and then goes', () => {
    const s = runs([[1.2, Math.PI]]);
    const at = s.find((k) => k.t > 0.12)!;
    expect(at.v).toBeLessThan(1);
    expect(s[s.length - 1].v).toBeGreaterThan(RUN * 0.9);
  });
});

describe('the body, running', () => {
  /** A figure run along, its joints read each frame */
  function run(speed: (t: number) => number, turn: (t: number) => number, secs: number) {
    const rig = buildRunner();
    const a = { phase: 0, time: 0, air: 0, bank: 0, loose: true } as RunnerAnim;
    const seen: { t: number; bank: number; lean: number; arms: number[]; elbows: number[]; twist: number; hips: number }[] = [];
    for (let t = 0; t < secs; t += DT) {
      animateRunner(rig, a, speed(t), false, turn(t), DT, () => 0);
      seen.push({ t, bank: rig.root.rotation.z, lean: rig.spine.rotation.x, arms: rig.shoulder.map((o) => o.rotation.x), elbows: rig.elbow.map((o) => o.rotation.x), twist: rig.spine.rotation.y, hips: rig.pelvis.rotation.y });
    }
    rig.dispose();
    return seen;
  }

  it('drives the elbows back past the ribs, not both hands out in front', () => {
    const s = run(() => RUN, () => 0, 3).filter((k) => k.t > 1);
    for (const i of [0, 1]) {
      expect(Math.max(...s.map((k) => k.arms[i]))).toBeGreaterThan(0.7);
      expect(Math.min(...s.map((k) => k.arms[i]))).toBeLessThan(-0.1);
      expect(Math.max(...s.map((k) => k.elbows[i]))).toBeLessThan(-0.9);
    }
    // the shoulders turning one way as the hips turn the other
    expect(Math.max(...s.map((k) => k.twist))).toBeGreaterThan(0.12);
    for (const k of s) if (Math.abs(k.twist) > 0.1) expect(Math.sign(k.hips)).toBe(-Math.sign(k.twist));
  });

  it('leans into getting going, and back to pull up', () => {
    const s = run((t) => (t < 0.5 ? t * 12.8 : t < 2 ? RUN : Math.max(0, RUN - (t - 2) * 20)), () => 0, 2.6);
    const mean = (a: number, b: number) => {
      const w = s.filter((k) => k.t > a && k.t < b);
      return w.reduce((n, k) => n + k.lean, 0) / w.length;
    };
    expect(mean(0.3, 0.55)).toBeGreaterThan(mean(1.3, 1.9) + 0.06);
    expect(mean(2.15, 2.35)).toBeLessThan(mean(1.3, 1.9) - 0.08);
  });

  it('flicked left and right, the lean follows: it never flips over in a frame', () => {
    const s = run(() => RUN, (t) => (Math.floor(t / 0.2) % 2 ? 4 : -4), 3);
    let most = 0;
    for (let i = 1; i < s.length; i++) most = Math.max(most, Math.abs(s[i].bank - s[i - 1].bank));
    expect(most).toBeLessThan(0.03);
    expect(Math.max(...s.map((k) => Math.abs(k.bank)))).toBeLessThan(0.28);
  });
});
