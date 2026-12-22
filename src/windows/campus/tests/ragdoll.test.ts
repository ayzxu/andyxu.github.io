/* A body with nobody holding it up: it holds together, bends only where a
   body bends, stays out of the ground, the walls and itself, and comes to
   rest lying like someone who's fallen over. And people run over are one,
   from how they were stood to how they get up. */

import { afterEach, describe, expect, it } from 'vitest';
import { Act, blank, bumpPeople, people, stepCrowd, type Person } from '../crowdSim';
import { clearFalls, stepFalls } from '../falls';
import { Part, PARTS, foldOf, gapAt, letGo, lyingOf, push, spotAt, stance, stanceOf, stepRagdoll, tumble, type Around, type Build, type Hull, type Ragdoll } from '../ragdoll';
import { initialPlayer } from '../runner';
import { floorAt, isFree } from '../world';

const DT = 1 / 60;
const B: Build = { hip: [0.09, 0.935, 0], thigh: 0.44, shin: 0.43, waist: 0.05, shoulder: [0.2, 1.42, 0], upper: 0.28, fore: 0.26, neck: [0, 1.47, 0] };
const flat = (o: Partial<Around> = {}): Around => ({ floor: () => 0, wall: () => false, hulls: [], poles: [], ...o });
const SPOTS = 22;

/** The same numbers every run, however many are asked for */
const roll = (n: number) => (k: number) => {
  const v = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** Someone stood on the ground, struck at `v` m/s the way `a` points: their feet first (`trip`) or last */
function struck(n: number, v: number, a: number, trip: boolean): Ragdoll {
  const rnd = roll(n);
  const s = stance();
  s.y = 0.935;
  const r = letGo(B, 1, s, 0, 0, 0, rnd(1));
  for (let i = 0; i < PARTS; i++) {
    const h = Math.max(0, Math.min(1, r.bodies[i].y / 1.45));
    const k = trip ? 0.9 - 0.6 * h : 0.4 + 0.55 * h;
    push(r, i, Math.sin(a) * v * k, 1.5 + v * 0.08, Math.cos(a) * v * k);
  }
  tumble(r, 0, (rnd(5) - 0.5) * 3, 0);
  return r;
}

/** which way a part's length goes, from the joint it hangs by */
const along = (r: Ragdoll, i: number) => {
  const { qx: x, qy: y, qz: z, qw: w } = r.bodies[i];
  return [-2 * (x * y - w * z), -(1 - 2 * (x * x + z * z)), -2 * (y * z + w * x)];
};
const between = (a: number[], b: number[]) => (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI;

describe('a ragdoll', () => {
  it('starts exactly as it was held', () => {
    const s = stance();
    Object.assign(s, { x: 3, y: 1.2, z: -4 });
    // (some turn or other for every joint)
    for (let i = 0; i < PARTS; i++) {
      const q = [Math.sin(i), Math.cos(i * 2), Math.sin(i * 3), 2];
      const l = Math.hypot(...q);
      s.turns.set(q.map((v) => v / l), i * 4);
    }
    const out = stanceOf(letGo(B, 1.1, s, 0, 0, 0, 0.5), stance());
    expect(Math.hypot(out.x - s.x, out.y - s.y, out.z - s.z)).toBeLessThan(1e-9);
    for (let i = 0; i < PARTS * 4; i++) expect(out.turns[i]).toBeCloseTo(s.turns[i], 9);
  });

  it('however it is thrown, holds together, bends as a body bends, and ends up lying there', () => {
    const pike: number[] = [];
    const split: number[] = [];
    const time: number[] = [];
    let gap = 0;
    // (how far in: the trunk and head, anything, and how many frames anything's in at all)
    let low = 1;
    let limb = 1;
    let deep = 0;
    let frames = 0;
    let knee = [9, -9];
    let elbow = [9, -9];
    for (let n = 0; n < 40; n++) {
      const rnd = roll(n);
      const r = struck(n, 3 + rnd(2) * 14, rnd(3) * Math.PI * 2, n % 2 === 0);
      let f = 0;
      for (; f < 600 && !r.settled; f++) {
        stepRagdoll(r, DT, flat());
        for (let i = 1; i < PARTS; i++) gap = Math.max(gap, gapAt(r, i));
        let worst = 1;
        for (let i = 0; i < SPOTS; i++) {
          const [, y, , q] = spotAt(r, i);
          worst = Math.min(worst, y - q);
          if (i < 6) low = Math.min(low, y - q);
        }
        limb = Math.min(limb, worst);
        frames++;
        if (worst < -0.02) deep++;
        if (f < 10) continue;
        const k = [foldOf(r, Part.ShinL), foldOf(r, Part.ShinR)];
        const e = [foldOf(r, Part.ForeL), foldOf(r, Part.ForeR)];
        knee = [Math.min(knee[0], ...k), Math.max(knee[1], ...k)];
        elbow = [Math.min(elbow[0], ...e), Math.max(elbow[1], ...e)];
      }
      expect(r.settled, `throw ${n}`).toBe(true);
      expect(r.bodies.every((b) => Number.isFinite(b.x + b.y + b.z + b.qw))).toBe(true);
      expect(r.bodies[0].y).toBeLessThan(0.4);
      const chest = along(r, Part.Chest);
      pike.push(Math.max(between(along(r, Part.ThighL), chest), between(along(r, Part.ThighR), chest)));
      split.push(between(along(r, Part.ThighL), along(r, Part.ThighR)));
      time.push(f * DT);
    }
    const most = (v: number[], k: number) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) * k)];
    console.log(`thrown: joints ${(gap * 1000).toFixed(0)} mm apart at worst, trunk ${(-low * 100).toFixed(1)} cm into the ground, a limb ${(-limb * 100).toFixed(1)} (${deep} of ${frames} frames over 2), knees ${knee.map((k) => k.toFixed(2))}, folded ${most(pike, 0.9).toFixed(0)}° at the hips, still after ${most(time, 0.5).toFixed(1)} s`);
    expect(gap).toBeLessThan(0.035);
    expect(low).toBeGreaterThan(-0.03);
    // (a hand slapped down goes in for a blink, never more)
    expect(limb).toBeGreaterThan(-0.08);
    expect(deep / frames).toBeLessThan(0.003);
    // a knee never bends forward, nor an elbow back
    expect(knee[0]).toBeGreaterThan(-0.15);
    expect(knee[1]).toBeLessThan(2.65);
    expect(elbow[1]).toBeLessThan(0.15);
    // nobody's left folded up with a foot by their ear
    expect(most(pike, 0.9)).toBeLessThan(45);
    expect(most(split, 0.9)).toBeLessThan(50);
    expect(most(time, 0.5)).toBeLessThan(3);
  });

  it('goes into a wall and no further', () => {
    const r = struck(3, 13, Math.PI / 2, false);
    let past = -9;
    for (let f = 0; f < 240 && !r.settled; f++) {
      stepRagdoll(r, DT, flat({ wall: (x) => x > 4 }));
      for (let i = 0; i < SPOTS; i++) past = Math.max(past, spotAt(r, i)[0]);
    }
    expect(past).toBeGreaterThan(3.6);
    expect(past).toBeLessThan(4.05);
  });

  it('hit low by a car, goes up over it and not under', () => {
    const car: Hull = { x: 0, y: 0, z: -2.9, fx: 0, fz: 1, vx: 0, vz: 13, reach: 2.7, sides: [[0.97, 0.243, 0, 0.97 * 2.3 + 0.243 * 0.42], [-1, 0, 0, 2.3], [0, 0, 1, 0.9], [0, 0, -1, 0.9], [0, 1, 0, 0.92], [0, -1, 0, -0.3]] };
    const r = struck(1, 1, 0, true);
    let top = 0;
    for (let f = 0; f < 60; f++) {
      car.z += car.vz * DT;
      stepRagdoll(r, DT, flat({ hulls: [car] }));
      top = Math.max(top, r.bodies[0].y);
    }
    expect(top).toBeGreaterThan(1.1);
    // carried along or thrown on ahead: not left standing there to be driven through
    expect(r.bodies[0].z).toBeGreaterThan(4);
  });
});

describe('someone run over', () => {
  afterEach(() => {
    clearFalls();
    people.length = 0;
  });

  /** Someone stood out on the grass, and you stood well off from them */
  function outThere(): { w: Person; s: ReturnType<typeof initialPlayer> } {
    const s = initialPlayer();
    let at: [number, number] = [s.x, s.z];
    for (let k = 0; k < 400; k++) {
      const x = s.x + Math.cos(k * 2.4) * k * 0.4;
      const z = s.z + Math.sin(k * 2.4) * k * 0.4;
      if ([0, 1, 2, 3, 4, 5, 6, 7].every((a) => isFree(x + Math.cos(a) * 9, z + Math.sin(a) * 9, 2) && Math.abs(floorAt(x + Math.cos(a) * 9, z + Math.sin(a) * 9).y - floorAt(x, z).y) < 0.8)) {
        at = [x, z];
        break;
      }
    }
    const w = blank('stand');
    Object.assign(w, { home: [...at, 0.4], rx: at[0], rz: at[1], x: at[0], z: at[1], y: floorAt(...at).y, yaw: 0.4, far: 5, seed: 0.37 });
    people.push(w);
    s.x = at[0] + 6;
    s.z = at[1];
    return { w, s };
  }
  const look = (w: Person) => ({ sk: null, size: w.look.size });

  it('is let go of as they stood, comes to rest, and gets up from there', () => {
    const { w, s } = outThere();
    expect(bumpPeople(w.x, w.z, 0.4, w.y, 9, 0, true)).toBe(1);
    expect(w.react).toBe(Act.Knocked);
    const from = w.x;
    let was: number[] | null = null;
    let jump = 0;
    let limp = 0;
    let up = 0;
    for (let f = 0; f < 60 * 9; f++) {
      stepCrowd(DT, s, () => true);
      stepFalls(DT, f * DT, s, look);
      if (w.limp) {
        limp++;
        const { x, y, z } = w.limp.now;
        if (was) jump = Math.max(jump, Math.hypot(x - was[0], y - was[1], z - was[2]));
        was = [x, y, z];
        // (their body's where they are, to everyone else)
        if (w.react === Act.Knocked) expect(Math.hypot(w.x - x, w.z - z)).toBeLessThan(1e-6);
      }
      if (w.react === Act.GetUp) up++;
      if (limp && !w.limp && w.react !== Act.GetUp && w.react !== Act.Knocked) break;
    }
    expect(limp).toBeGreaterThan(60);
    expect(up).toBeGreaterThan(30);
    expect(w.limp ?? null).toBeNull();
    expect(w.fall).toBe(0);
    expect(jump).toBeLessThan(0.3);
    // knocked the way they were hit, and up near where they lay
    expect(w.x - from).toBeGreaterThan(1.5);
    expect(Math.hypot(w.x - was![0], w.z - was![2])).toBeLessThan(1.6);
  });

  it('gets up the way they are lying: head and feet stay where they were', () => {
    const { w, s } = outThere();
    bumpPeople(w.x, w.z, 0.4, w.y, 0, 8, true);
    for (let f = 0; f < 60 * 9 && w.react !== Act.GetUp; f++) {
      stepCrowd(DT, s, () => true);
      stepFalls(DT, f * DT, s, look);
    }
    expect(w.react).toBe(Act.GetUp);
    const { hx, hz, back } = lyingOf(w.limp!.doll);
    // on their back they face away from their head, on their front toward it
    expect(Math.sin(w.yaw) * hx + Math.cos(w.yaw) * hz).toBeCloseTo(-back, 3);
    expect(w.fallBack).toBe(back);
  });

  it('only so many at once: past that, they go over the plain way and still get up', () => {
    const { w, s } = outThere();
    for (let k = 0; k < 20; k++) people.push({ ...w, seed: (k * 0.047 + 0.01) % 1, home: [...w.home], x: w.x + 0.001 * k });
    expect(bumpPeople(w.x, w.z, 0.4, w.y, 8, 0, true)).toBe(21);
    for (let f = 0; f < 3; f++) {
      stepCrowd(DT, s, () => true);
      stepFalls(DT, f * DT, s, look);
    }
    const limp = people.filter((p) => p.limp).length;
    expect(limp).toBeGreaterThan(5);
    expect(limp).toBeLessThanOrEqual(12);
    for (let f = 0; f < 60 * 10; f++) {
      stepCrowd(DT, s, () => true);
      stepFalls(DT, f * DT, s, look);
    }
    for (const p of people) expect([Act.Knocked, Act.Down, Act.GetUp]).not.toContain(p.react);
  }, 20000);
});
