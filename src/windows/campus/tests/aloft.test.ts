import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WHEEL, wheelPoint } from '../carnival';
import { limb, poseOf, type Pose } from '../crowdPose';
import { people } from '../crowdSim';
import { BENCH_BACK, CAR_FLOOR, CAR_HIPS, leaveFerris, pinOf, resetWheel, startFerris, stepWheel, wheel } from '../ferris';
import { restOnKnees, type KneeRest, type Sitter } from '../kneeRest';
import { buildRunner, poseAloft, SEAT_HIPS, type RunnerAnim } from '../runner';
import { ASIDE, boardRiders, carry, offRiders, RIDER_ROOM, riders } from '../wheelRiders';

/* In a car of the Ferris wheel, you or anyone else: feet on its floor (they
   came out underneath), a hand on each knee (yours were held out in the air
   as if over a table), and nobody in the car the wheel brings you. */

const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

describe('sat with a hand on each knee', () => {
  it('has the feet on the floor and the palms on the thighs, whatever their build', () => {
    const out: KneeRest = { hip: 0, knee: 0, ankle: 0, shoulder: 0, elbow: 0 };
    for (const k of [0.86, 0.95, 1, 1.08])
      for (const lean of [-0.08, 0, 0.1]) {
        const s: Sitter = { thigh: 0.44 * k, shin: 0.43 * k, ankle: 0.07, up: 0.485 * k, ahead: -0.02, upper: 0.28 * k, fore: 0.33 * k };
        restOnKnees(s, 0.53, lean, out);
        // (y up, z ahead, from the hips; a limb hangs down −y, turned about x)
        const go = (from: number[], a: number, l: number) => [from[0] - Math.cos(a) * l, from[1] - Math.sin(a) * l];
        const knee = go([0, 0], out.hip, s.thigh);
        const ankle = go(knee, out.hip + out.knee, s.shin);
        // (a short leg can hang; a long one's never through)
        expect(ankle[0] - s.ankle).toBeGreaterThan(-0.53 - 1e-6);
        expect(out.hip + out.knee + out.ankle).toBeCloseTo(0, 6);
        const shoulder = [s.up * Math.cos(lean) - s.ahead * Math.sin(lean), s.ahead * Math.cos(lean) + s.up * Math.sin(lean)];
        const elbow = go(shoulder, out.shoulder + lean, s.upper);
        const palm = go(elbow, out.shoulder + lean + out.elbow, s.fore);
        const over = palm[0] - (knee[0] * palm[1]) / knee[1];
        expect(over).toBeGreaterThan(0.08);
        expect(over).toBeLessThan(0.15);
        expect(palm[1]).toBeGreaterThan(knee[1] * 0.7);
        expect(palm[1]).toBeLessThan(knee[1]);
        // the elbow bends the way an elbow does
        expect(out.elbow).toBeLessThan(0);
      }
  });
});

describe('you, riding the wheel', () => {
  it('keep a hand on each knee and your feet on the floor, whichever way you look', () => {
    const rig = buildRunner();
    const a = { time: 0 } as RunnerAnim;
    let left = 0;
    let right = 0;
    for (let k = 0; k < 1200; k++) {
      poseAloft(rig, a, 1 / 30);
      rig.root.updateMatrixWorld(true);
      for (const sole of rig.soles) expect(at(sole).y).toBeCloseTo(-SEAT_HIPS, 1);
      for (let i = 0; i < 2; i++) {
        const thigh = new THREE.Line3(at(rig.hip[i]), at(rig.knee[i]));
        const hand = at(rig.hands[i]);
        const near = thigh.closestPointToPoint(hand, true, new THREE.Vector3());
        // on top of the leg, clear of it by its own thickness and no more
        expect(hand.y - near.y).toBeGreaterThan(0.07);
        expect(hand.distanceTo(near)).toBeLessThan(0.14);
        expect(hand.z).toBeGreaterThan(thigh.start.z + 0.25);
      }
      const turn = rig.neck.rotation.y;
      left = Math.max(left, turn);
      right = Math.min(right, turn);
      // (no further round than a neck goes)
      expect(Math.abs(turn)).toBeLessThan(1);
    }
    expect(left).toBeGreaterThan(0.5);
    expect(right).toBeLessThan(-0.5);
    rig.dispose();
  });
});

describe('the other cars', () => {
  beforeEach(() => {
    resetWheel();
    boardRiders();
  });
  afterEach(() => {
    offRiders();
    resetWheel();
  });

  it('have people in some, and leave plenty empty', () => {
    expect(riders.length).toBe(RIDER_ROOM);
    expect(wheel.taken.size).toBeGreaterThan(3);
    expect(wheel.taken.size).toBeLessThan(WHEEL.cars / 2);
    // (they aren't of the crowd: nothing on the ground can get at them)
    for (const w of riders) expect(people).not.toContain(w);
    offRiders();
    expect(riders.length).toBe(0);
    expect(wheel.taken.size).toBe(0);
  });

  it('are never the one brought down for you', () => {
    const [x, z] = wheelPoint(4.5, 0.8);
    for (let k = 0; k < 40; k++) {
      expect(startFerris(x, z)).toBe(true);
      const r = wheel.ride!;
      expect(wheel.taken.has(r.car)).toBe(false);
      // and not much of a wait for it: three cars' worth at the most
      expect(r.base - wheel.angle).toBeLessThan(((Math.PI * 2) / WHEEL.cars) * 3 + 0.2);
      leaveFerris();
      for (let i = 0; i < 97; i++) stepWheel(1 / 60);
    }
  });

  it('carry them round sat in their seats, two a car clear of each other', () => {
    for (let k = 0; k < 600; k++) {
      stepWheel(1 / 10);
      for (const w of riders) {
        carry(w);
        const pin = pinOf(w.aloft!.car);
        // (their figure's origin is at their feet were they standing)
        expect(Math.hypot(w.x - pin.x, w.z - pin.z)).toBeLessThan(0.86);
        expect(pin.y - w.y).toBeGreaterThan(CAR_HIPS);
      }
    }
    // knees going past each other's, not into them
    expect(ASIDE * 2 - 0.4).toBeGreaterThan(0.06);
    for (const w of riders) {
      const other = riders.find((q) => q !== w && q.aloft!.car === w.aloft!.car);
      if (!other) continue;
      expect(other.aloft!.side).toBe(-w.aloft!.side);
      expect(Math.abs(other.aloft!.along - w.aloft!.along)).toBeCloseTo(ASIDE * 2, 6);
    }
  });

  it('have their feet on the floor and their heads and hands under the roof', () => {
    const pose: Pose = { legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 };
    const drop = CAR_FLOOR - 0.02 - CAR_HIPS;
    for (const w of riders)
      for (let t = 0; t < 120; t += 0.5) {
        poseOf(w, t, pose);
        for (const l of [pose.legL, pose.legR]) {
          const ankle = -Math.cos(l.rx) * 0.44 - Math.cos(l.rx + l.bend) * 0.43;
          expect((ankle - 0.065) * w.look.size).toBeGreaterThan(-drop - 0.005);
          expect(l.rx + l.bend + l.end).toBeCloseTo(0, 6);
        }
        expect(Math.abs(pose.turn)).toBeLessThan(1.2);
        // an arm up waving: its hand isn't through the roof
        const l = pose.armL;
        const hand = (1.42 - 0.935) - Math.cos(l.rz) * 0.28 - Math.cos(l.rz + l.end) * Math.cos(l.bend) * 0.4;
        expect(-CAR_HIPS + hand * w.look.size).toBeLessThan(-0.3);
      }
    expect(BENCH_BACK).toBeLessThan(0.45);
  });
});
