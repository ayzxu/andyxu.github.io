/* The stride (gait.ts): a planted foot stays planted, a swinging one clears
   the ground, and no joint ever jumps, from a stroll to a sprint. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cadenceAt, hipHeight, legAt, standing, standingHeight, strideAt, type Leg, type LegSize } from '../gait';
import { animateRunner, buildRunner, type RunnerAnim } from '../runner';

const LEG: LegSize = { thigh: 0.42, shin: 0.44, foot: 0.09, toe: 0.16, heel: 0.07 };
const SPEEDS = [0.3, 0.8, 1.4, 2, 2.6, 3.4, 4.5, 6.4, 9, 12.5];
const DT = 1 / 60;

/** Where the heel and toe are: ahead of the hip joints, and over the ground */
function shoe(leg: Leg, hips: number) {
  const f = leg.hip + leg.knee + leg.ankle;
  const y = hips - LEG.thigh * Math.cos(leg.hip) - LEG.shin * Math.cos(leg.hip + leg.knee);
  const z = -LEG.thigh * Math.sin(leg.hip) - LEG.shin * Math.sin(leg.hip + leg.knee);
  const at = (d: number) => ({ y: y - LEG.foot * Math.cos(f) - d * Math.sin(f), z: z - LEG.foot * Math.sin(f) + d * Math.cos(f) });
  return { heel: at(-LEG.heel), toe: at(LEG.toe) };
}

describe('a stride', () => {
  it('keeps a planted foot where it was put down, and on the ground', () => {
    for (const v of SPEEDS) {
      const s = strideAt(v, LEG);
      const leg: Leg = { hip: 0, knee: 0, ankle: 0 };
      let worst = 0;
      let flat: number | null = null;
      for (let k = 0.02; k < 1; k += 0.02) {
        const c = k * s.duty;
        const { heel, toe } = shoe(legAt(s, c, leg), hipHeight(s, c));
        // whichever end of the shoe is down is on the ground
        expect(Math.min(heel.y, toe.y), `${v} m/s: off the ground, or in it, at ${k.toFixed(2)}`).toBeGreaterThan(-0.004);
        expect(Math.min(heel.y, toe.y), `${v} m/s: off the ground, or in it, at ${k.toFixed(2)}`).toBeLessThan(0.02);
        // and flat on it, it's going back under the body exactly as fast as the body's going on
        if (heel.y < 0.002 && toe.y < 0.002) {
          const over = toe.z + (c / s.cadence) * v;
          if (flat !== null) worst = Math.max(worst, Math.abs(over - flat));
          flat ??= over;
        }
      }
      expect(worst, `${v} m/s: the planted foot slides`).toBeLessThan(0.012);
    }
  });

  it('clears the ground on the way through', () => {
    for (const v of SPEEDS) {
      const s = strideAt(v, LEG);
      const leg: Leg = { hip: 0, knee: 0, ankle: 0 };
      for (let u = 0.01; u < 1; u += 0.01) {
        const c = s.duty + (1 - s.duty) * u;
        const { heel, toe } = shoe(legAt(s, c, leg), hipHeight(s, c));
        expect(Math.min(heel.y, toe.y), `${v} m/s, ${u.toFixed(2)} through the swing`).toBeGreaterThan(-0.002);
      }
    }
  });

  it('never jumps: as many frames as it takes, each joint gets there by degrees', () => {
    for (const v of SPEEDS) {
      const s = strideAt(v, LEG);
      // (a hundredth of a stride at a time, a joint goes no further than it could)
      const was: Leg = { hip: 0, knee: 0, ankle: 0 };
      const now: Leg = { hip: 0, knee: 0, ankle: 0 };
      legAt(s, 0, was);
      for (let c = 0.001; c < 2; c += 0.001) {
        legAt(s, c, now);
        for (const j of ['hip', 'knee', 'ankle'] as const) expect(Math.abs(now[j] - was[j]), `${v} m/s: the ${j} at ${c.toFixed(3)}`).toBeLessThan(0.05);
        Object.assign(was, now);
      }
    }
  });

  it('has a foot down all through a walk, and flies between them at a run', () => {
    expect(strideAt(1.4, LEG).duty).toBeGreaterThan(0.5);
    expect(strideAt(6.4, LEG).duty).toBeLessThan(0.3);
    expect(strideAt(6.4, LEG).flight).toBeGreaterThan(0.02);
    expect(cadenceAt(0)).toBe(0);
  });

  it('stands with the feet flat, at whatever height each has the ground', () => {
    const leg: Leg = { hip: 0, knee: 0, ankle: 0 };
    for (const g of [0, 0.06, 0.15]) {
      const hips = standingHeight(LEG);
      const { heel, toe } = shoe(standing(LEG, hips - g - LEG.foot, leg), hips);
      expect(heel.y).toBeCloseTo(g, 2);
      expect(toe.y).toBeCloseTo(g, 2);
    }
  });
});

describe('the runner', () => {
  /** run for a while, over a floor, and say how the feet went */
  function run(speed: number, floor: (x: number, z: number) => number, seconds = 2) {
    const rig = buildRunner();
    const a: RunnerAnim = { phase: 0, time: 0, air: 0, bank: 0 };
    const v = new THREE.Vector3();
    let slid = 0;
    let deepest = 0;
    let highest = 0;
    let jump = 0;
    let was: THREE.Vector3[] | null = null;
    let joints: number[] | null = null;
    for (let i = 0; i * DT < seconds; i++) {
      const z = i * DT * speed;
      rig.root.position.set(0, floor(0, z), z);
      rig.root.rotation.set(0, 0, 0);
      animateRunner(rig, a, speed, false, 0, DT, floor);
      rig.root.updateMatrixWorld(true);
      const now = rig.soles.map((o) => o.getWorldPosition(v.clone()));
      const up = now.map((p) => p.y - floor(p.x, p.z));
      if (i > 30) {
        deepest = Math.min(deepest, ...up);
        highest = Math.max(highest, Math.min(...up));
        // (flat on the ground both this frame and the last, a foot hasn't moved)
        for (const f of [0, 2]) if (was && up[f] < 0.004 && up[f + 1] < 0.004 && was[f].y - floor(was[f].x, was[f].z) < 0.004 && was[f + 1].y - floor(was[f + 1].x, was[f + 1].z) < 0.004) slid = Math.max(slid, Math.hypot(now[f].x - was[f].x, now[f].z - was[f].z));
      }
      const j = [...rig.hip, ...rig.knee, ...rig.ankle, ...rig.shoulder, ...rig.elbow].map((o) => o.rotation.x);
      if (joints) j.forEach((q, k) => (jump = Math.max(jump, Math.abs(q - joints![k]))));
      joints = j;
      was = now;
    }
    rig.dispose();
    return { slid, deepest, highest, jump };
  }

  it('plants each foot, walking and running', () => {
    for (const v of [1.2, 3, 6.4, 12.5]) {
      const r = run(v, () => 0);
      expect(r.slid, `${v} m/s: metres a frame`).toBeLessThan(0.012);
      expect(r.deepest, `${v} m/s: a shoe in the ground`).toBeGreaterThan(-0.012);
      expect(r.highest, `${v} m/s: both feet off it`).toBeLessThan(v > 9 ? 0.2 : v > 2 ? 0.14 : 0.02);
      // (it used to be 1.4 at every step)
      expect(r.jump, `${v} m/s: rad in a frame`).toBeLessThan(0.55);
    }
  });

  it('finds the ground on a hill, up or down', () => {
    for (const k of [0.12, -0.12]) {
      const r = run(4, (_, z) => k * z);
      expect(r.deepest, `slope ${k}`).toBeGreaterThan(-0.05);
      expect(r.highest, `slope ${k}`).toBeLessThan(0.14);
    }
  });

  it('gives at the knees, coming down from a jump, and comes back up', () => {
    const rig = buildRunner();
    const a: RunnerAnim = { phase: 0, time: 0, air: 0, bank: 0 };
    const pose = (y: number, airborne: boolean) => {
      rig.root.position.set(0, y, 0);
      animateRunner(rig, a, 0, airborne, 0, DT, () => 0);
    };
    for (let i = 0; i < 30; i++) pose(0, false);
    const stood = rig.body.position.y;
    let vy = 7;
    let y = 0;
    do {
      vy -= 20 * DT;
      y = Math.max(0, y + vy * DT);
      pose(y, y > 0);
    } while (y > 0);
    let low = stood;
    for (let i = 0; i < 20; i++) {
      pose(0, false);
      low = Math.min(low, rig.body.position.y);
    }
    expect(stood - low).toBeGreaterThan(0.05);
    expect(stood - low).toBeLessThan(0.3);
    for (let i = 0; i < 60; i++) pose(0, false);
    expect(rig.body.position.y).toBeCloseTo(stood, 2);
    rig.dispose();
  });

  it('stops and starts without a snap', () => {
    const rig = buildRunner();
    const a: RunnerAnim = { phase: 0, time: 0, air: 0, bank: 0 };
    let was: number[] | null = null;
    let worst = 0;
    let z = 0;
    for (let i = 0; i < 400; i++) {
      // (from a stand to flat out in a frame, and dead again)
      const speed = Math.floor(i / 50) % 2 ? 12.5 : 0;
      z += speed * DT;
      rig.root.position.set(0, 0, z);
      animateRunner(rig, a, speed, false, 0, DT, () => 0);
      const j = [...rig.hip, ...rig.knee, ...rig.ankle, ...rig.shoulder, ...rig.elbow].map((o) => o.rotation.x);
      if (was) j.forEach((q, k) => (worst = Math.max(worst, Math.abs(q - was![k]))));
      was = j;
    }
    expect(worst).toBeLessThan(0.62);
    rig.dispose();
  });
});
