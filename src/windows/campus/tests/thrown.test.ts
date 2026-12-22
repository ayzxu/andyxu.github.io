/* A crash on two wheels throws you off: a ragdoll, from however you were on
   it, till you're getting up. And nobody lying on the ground has a limb in
   it. */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { along, initialRide, stepRide, type RideState } from '../drive';
import { specFor, type Garage } from '../vehicle';
import { buildRunner, initialPlayer, poseThrown } from '../runner';
import { THROW_SPEED, comeOff, headOf, heap, stepThrown, throwOff, thrownBody } from '../thrown';
import { buildOfRig, keepOut, lieRig, stanceOfRig } from '../fallRig';
import { spotAt, type Around } from '../ragdoll';
import { propHands } from '../contact';
import { HIP, LYING as LAID, SHIN, THIGH, fallenTilt, floorLimbs, limb, rise, type Pose } from '../crowdPose';

const DT = 1 / 60;
/** open ground, level, at 0 */
const ground: Around = { floor: () => 0, wall: () => false, hulls: [], poles: [] };
const step = (s: ReturnType<typeof initialPlayer>, eager = false, room = () => true) => stepThrown(s, DT, () => ground, room, eager);
/** Thrown at 0, 0, going −z */
function off(speed: number, how: 'wall' | 'bail', seed = 0.3) {
  const s = initialPlayer();
  s.mode = 'ride';
  Object.assign(s.ride, { x: 0, z: 0, y: 0, heading: 0, speed: 3 });
  throwOff(s, speed, 0, -1, how);
  s.thrown!.seed = seed;
  return s;
}
const go = { throttle: 1, brake: 0, steer: 0, drift: false };
const garage = (body: Garage['body']): Garage => ({ body, wheels: 'standard', paint: 'cmu' });

/** Ridden flat out from where the campus starts you, each of eight ways, till something stops it: the crash that throws (or null) */
function crashes(body: Garage['body']): RideState[] {
  const spec = specFor(garage(body));
  const out: RideState[] = [];
  for (let k = 0; k < 8; k++) {
    const r = initialRide(-61.5, 167.4, (k * Math.PI) / 4);
    r.speed = 12;
    for (let t = 0; t < 14 && r.thrown === 0; t += DT) stepRide(r, spec, go, DT);
    if (r.thrown !== 0) out.push(r);
  }
  return out;
}

describe('thrown off the ride', () => {
  it('head on into a wall on two wheels throws you, the way you were going; in a kart it does not', () => {
    // (a skateboard turns along a wall and grinds: it's a bail at speed that throws you off that)
    expect(crashes('skate').length).toBe(0);
    for (const body of ['sport', 'scooter'] as const) {
      const hits = crashes(body);
      expect(hits.length, body).toBeGreaterThan(0);
      for (const r of hits) {
        // (a wall: kept positive; fast enough to throw)
        expect(r.thrown).toBeGreaterThan(THROW_SPEED);
        const f = along(r.heading);
        expect(r.thrownX * f.x + r.thrownZ * f.z).toBeGreaterThan(0.5);
        // and the ride itself bounced back off it
        expect(r.speed).toBeLessThan(0);
      }
    }
    expect(crashes('kart').length).toBe(0);
  });

  it('off a board: on you go the way you were going, down, and then on your feet', () => {
    const s = off(9, 'bail');
    expect(s.mode).toBe('walk');
    expect(s.airborne).toBe(true);
    const seen: string[] = [];
    let far = 0;
    let t = 0;
    for (; s.thrown && t < 9; t += DT) {
      const did = step(s);
      if (did) seen.push(did);
      far = Math.max(far, -s.z);
      expect(s.y).toBeGreaterThanOrEqual(0);
    }
    expect(seen).toEqual(['landed', 'up']);
    // carried on a few metres, not across the campus
    expect(far).toBeGreaterThan(3);
    expect(far).toBeLessThan(16);
    expect(t).toBeLessThan(5.5);
    expect(s.thrown).toBeNull();
    expect(Math.hypot(s.vx, s.vz)).toBe(0);
  });

  it('asking to be up gets you up sooner', () => {
    const time = (eager: boolean) => {
      const s = off(8, 'bail');
      let t = 0;
      for (; s.thrown && t < 9; t += DT) step(s, eager);
      return t;
    };
    expect(time(true)).toBeLessThan(time(false) - 0.4);
  });

  it('starts from how you were drawn on it, and is drawn as the ragdoll has it', () => {
    const rig = buildRunner();
    // sat on something, turned and leant
    rig.root.position.set(0.2, 0.1, -0.3);
    rig.root.rotation.set(0.1, 2, 0.2);
    rig.pelvis.rotation.y = 0.2;
    rig.spine.rotation.set(0.5, 0.1, -0.1);
    rig.hip[0].rotation.set(-1.2, 0, 0.2);
    rig.knee[0].rotation.x = 1.4;
    rig.shoulder[1].rotation.set(-1.1, 0.2, -0.3);
    rig.elbow[1].rotation.x = -0.5;
    const where = () => {
      rig.root.updateMatrixWorld(true);
      return [rig.ankle[0], rig.ankle[1], rig.hands[0], rig.hands[1], rig.head].map((o) => o.getWorldPosition(new THREE.Vector3()));
    };
    const before = where();
    const s = off(9, 'bail');
    comeOff(s.thrown!, buildOfRig(rig), stanceOfRig(rig), 0);
    lieRig(rig, s.thrown!.now, 1);
    where().forEach((p, i) => expect(p.distanceTo(before[i]), `part ${i}`).toBeLessThan(0.003));
    // and a frame on, everything's moved a frame's worth: no jump into another shape
    step(s);
    lieRig(rig, s.thrown!.now, 1);
    where().forEach((p, i) => expect(p.distanceTo(before[i]), `part ${i}`).toBeLessThan(0.4));
  });

  it('gets up where there is room to stand', () => {
    const s = off(8, 'bail');
    // (no room within half a metre of the line you go along)
    const room = (x: number) => x > 0.6;
    for (let t = 0; s.thrown && t < 9; t += DT) stepThrown(s, DT, () => ground, room);
    expect(s.thrown).toBeNull();
    expect(s.x).toBeGreaterThan(0.6);
    expect(s.x).toBeLessThan(2.6);
  });

  it('in your own eyes, they are in your head, over the ground', () => {
    const s = off(9, 'bail');
    let low = 9;
    for (let t = 0; s.thrown && t < 9; t += DT) {
      step(s);
      const h = s.thrown && headOf(s.thrown);
      if (h) low = Math.min(low, h.at[1]);
    }
    expect(low).toBeGreaterThan(0.05);
    expect(low).toBeLessThan(0.4);
  });
});

describe('getting up: nothing of you in the ground', () => {
  it('your feet, hands and head stay out of it, all the way up', () => {
    for (const how of ['wall', 'bail'] as const) {
      for (const seed of [0.12, 0.3, 0.55, 0.8]) {
        const s = off(10, how, seed);
        const th = s.thrown!;
        const rig = buildRunner();
        const v = new THREE.Vector3();
        let lowest = 9;
        let lowestAt = '';
        let stood = 0;
        let was = 9;
        let jolt = 0;
        for (let k = 0; k < 600 && s.thrown; k++) {
          step(s);
          if (!s.thrown || th.phase !== 'up') continue;
          rig.body.position.set(0, 0, 0);
          rig.pelvis.quaternion.identity();
          poseThrown(rig, th);
          // as the scene places it: the root at the hips, tipped over
          const b = thrownBody(th);
          rig.root.rotation.set(b.tilt, th.facing + Math.PI, 0, 'YXZ');
          rig.root.position.set(s.x, b.hips, s.z);
          propHands(rig, b.tilt, th.facing, b.up, s.x, 0, s.z);
          lieRig(rig, th.now, heap(th));
          keepOut(rig, () => 0);
          // (lifted by no more than a hop's worth, and smoothly)
          const over = rig.root.position.y;
          if (k && was < 9) jolt = Math.max(jolt, Math.abs(over - was));
          was = over;
          const parts: [string, THREE.Object3D][] = [['ankle', rig.ankle[0]], ['ankle', rig.ankle[1]], ['hand', rig.hands[0]], ['hand', rig.hands[1]], ['knee', rig.knee[0]], ['knee', rig.knee[1]], ['elbow', rig.elbow[0]], ['elbow', rig.elbow[1]], ['neck', rig.neck]];
          for (const [name, part] of parts) {
            const y = part.getWorldPosition(v).y;
            if (y < lowest) {
              lowest = y;
              lowestAt = `${name} ${th.t.toFixed(2)} tilt ${b.tilt.toFixed(2)} hips ${b.hips.toFixed(2)}`;
            }
          }
          stood = Math.max(stood, rig.neck.getWorldPosition(v).y);
        }
        // (joints, not skin: a hand or a heel's a few centimetres thick about them)
        expect(lowest, `${how} ${seed}: ${lowestAt}`).toBeGreaterThan(-0.03);
        // and by the end you're stood at your full height
        expect(stood, how).toBeGreaterThan(1.35);
        expect(jolt, `${how} ${seed}`).toBeLessThan(0.06);
      }
    }
  });
});

describe('someone knocked down', () => {
  const pose = (): Pose => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });

  it('on their back: no arm flung behind them, no shin through the ground', () => {
    const p = pose();
    p.armL.rx = 0.9;
    p.armR.rx = -0.4;
    p.legL.rx = 0.25;
    p.legL.bend = 0.4;
    p.legR.rx = -0.5;
    p.legR.bend = 0.9;
    floorLimbs(p, 1, 1);
    expect(p.armL.rx).toBeLessThanOrEqual(0);
    expect(p.armR.rx).toBeCloseTo(-0.4, 5);
    for (const leg of [p.legL, p.legR]) {
      expect(leg.rx).toBeLessThanOrEqual(0);
      // (the shin's angle off the body: the thigh's plus the knee's)
      expect(leg.rx + leg.bend).toBeLessThanOrEqual(1e-6);
    }
  });

  it('on their front: nothing reaching forward under them', () => {
    const p = pose();
    p.armL.rx = -1.2;
    p.armL.bend = -0.9;
    p.legL.rx = -0.6;
    floorLimbs(p, 1, -1);
    expect(p.armL.rx).toBeGreaterThanOrEqual(0);
    expect(p.armL.bend).toBeGreaterThanOrEqual(-0.12);
    expect(p.legL.rx).toBeGreaterThanOrEqual(0);
  });

  it('upright, they are left alone', () => {
    const p = pose();
    p.armL.rx = 0.9;
    p.legL.bend = 0.4;
    floorLimbs(p, 0, 1);
    expect(p.armL.rx).toBe(0.9);
    expect(p.legL.bend).toBe(0.4);
  });
});

describe('someone getting up', () => {
  const blank = (): Pose => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });
  /** where the joints are in the plane they face along (z forward, y up), from the feet they lay with */
  const drawn = (pose: Pose, at: { tilt: number; along: number; lift: number }) => {
    const hip = { z: at.along + Math.sin(at.tilt) * HIP[1], y: at.lift + Math.cos(at.tilt) * HIP[1] };
    const head = { z: at.along + Math.sin(at.tilt) * 1.62, y: at.lift + Math.cos(at.tilt) * 1.62 };
    const legs = [pose.legL, pose.legR].map((l) => {
      const thigh = at.tilt + l.rx;
      const knee = { z: hip.z - Math.sin(thigh) * THIGH, y: hip.y - Math.cos(thigh) * THIGH };
      const shin = thigh + l.bend;
      return { knee, ankle: { z: knee.z - Math.sin(shin) * SHIN, y: knee.y - Math.cos(shin) * SHIN }, foot: shin + l.end };
    });
    return { hip, head, legs };
  };

  it('starts as they lay and ends stood, feet where they were all the way: off the back and off the front', () => {
    for (const back of [1, -1]) {
      const pose = blank();
      // flat: the body as Crowd.tsx lays it (tipped right over about the feet, a body's depth up)
      let at = rise(pose, 0, back, 0.4);
      expect(at.tilt).toBeCloseTo((-back * Math.PI) / 2, 9);
      expect(at.along).toBeCloseTo(0, 9);
      expect(at.lift).toBeCloseTo(LAID, 9);
      let was = drawn(pose, at);
      let hips = was.hip.y;
      for (let u = 0; u <= 1.0001; u += 1 / 90) {
        at = rise(pose, Math.min(1, u), back, 0.4);
        const d = drawn(pose, at);
        const what = `${back > 0 ? 'back' : 'front'} at ${u.toFixed(2)}`;
        for (const l of d.legs) {
          // the feet stay where they lay (one a little ahead), on the ground: not in it, not off it
          expect(Math.abs(l.ankle.z), what).toBeLessThan(0.09);
          expect(l.ankle.y, what).toBeGreaterThan(0.06);
          expect(l.ankle.y, what).toBeLessThan(LAID + 0.01);
          // no knee through the ground (down on it, off the front, is the lowest it goes)
          expect(l.knee.y, what).toBeGreaterThan(0.035);
        }
        expect(d.head.y, what).toBeGreaterThan(0.1);
        expect(d.hip.y, what).toBeGreaterThan(LAID - 0.005);
        // the hips only ever come up, and nothing jumps
        expect(d.hip.y, what).toBeGreaterThan(hips - 1e-6);
        hips = d.hip.y;
        expect(Math.hypot(d.hip.z - was.hip.z, d.hip.y - was.hip.y), what).toBeLessThan(0.04);
        expect(Math.hypot(d.head.z - was.head.z, d.head.y - was.head.y), what).toBeLessThan(0.08);
        was = d;
      }
      // stood: upright over the feet, legs straight, soles flat
      expect(Math.abs(at.tilt) + Math.abs(at.along) + Math.abs(at.lift)).toBeLessThan(1e-9);
      for (const l of [pose.legL, pose.legR]) {
        expect(Math.abs(l.rx)).toBeLessThan(0.08);
        expect(l.bend).toBeLessThan(0.12);
        expect(Math.abs(l.rx + l.bend + l.end)).toBeLessThan(1e-6);
      }
    }
  });

  it('is never a plank swung up about its heels: the hips are over the feet before the body is upright', () => {
    for (const back of [1, -1]) {
      const pose = blank();
      const at = rise(pose, back > 0 ? 0.64 : 0.66, back, 0.4);
      const d = drawn(pose, at);
      // squatting: the hips low and nearly over the feet, the knees deep, the chest forward
      expect(Math.abs(d.hip.z)).toBeLessThan(0.15);
      expect(d.hip.y).toBeLessThan(0.55);
      expect(pose.legL.bend).toBeGreaterThan(1.6);
      expect(at.tilt).toBeGreaterThan(0.4);
    }
  });
});

describe('someone knocked flat', () => {
  it('lies along the ground however they stood: a player in their crouch does not end up head down through the court', () => {
    // (a ball player stands leant 0.22 forward; a runner, 0.2)
    for (const lean of [0, 0.22, -0.38]) {
      expect(fallenTilt(lean, 1, 1, 0)).toBeCloseTo(-Math.PI / 2, 9);
      expect(fallenTilt(lean, 1, -1, 0)).toBeCloseTo(Math.PI / 2, 9);
      // upright, they're as they stood
      expect(fallenTilt(lean, 0, 1, 0)).toBe(lean);
      // on a slope up toward the head, tipped that much less: along it
      expect(fallenTilt(lean, 1, 1, 0.2)).toBeCloseTo(-Math.PI / 2 + 0.2, 9);
      expect(fallenTilt(lean, 1, -1, 0.2)).toBeCloseTo(Math.PI / 2 - 0.2, 9);
    }
  });
});

describe('thrown onto a slope', () => {
  it('you lie along it, whichever way up you land: not level, not in it', () => {
    const slope = 0.24;
    const hill: Around = { ...ground, floor: (_x, z) => -z * Math.tan(slope) };
    for (const seed of [0.1, 0.35, 0.6, 0.9]) {
      const s = off(7, 'bail', seed);
      let off0 = 9;
      let low = 9;
      for (let t = 0; s.thrown && t < 9; t += DT) {
        stepThrown(s, DT, () => hill, () => true);
        const d = s.thrown?.doll;
        if (!d) continue;
        for (let i = 0; i < 22; i++) {
          const [x, y, z, r] = spotAt(d, i);
          low = Math.min(low, (y - hill.floor(x, z, y)) * Math.cos(slope) - r);
        }
        // (lain still: chest and hips as far off the slope as each other)
        const [h, c] = d.bodies;
        if (d.settled) off0 = Math.abs(h.y - hill.floor(h.x, h.z, h.y) - (c.y - hill.floor(c.x, c.z, c.y)));
      }
      expect(s.thrown, `seed ${seed}`).toBeNull();
      expect(off0, `seed ${seed}`).toBeLessThan(0.16);
      expect(low, `seed ${seed}`).toBeGreaterThan(-0.05);
      // and stood on it, where you got up
      expect(s.y).toBeCloseTo(hill.floor(s.x, s.z, s.y), 1);
    }
  });
});
