/* A crash on two wheels throws you off: through the air tumbling, down,
   then up. And nobody lying on the ground has a limb in it. */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { along, initialRide, stepRide, type RideState } from '../drive';
import { specFor, type Garage } from '../vehicle';
import { buildRunner, initialPlayer, poseThrown } from '../runner';
import { GET_UP, LIE, LYING, THROW_SPEED, stepThrown, throwOff, thrownBody, lieAlong } from '../thrown';
import { propHands } from '../contact';
import { HIP, LYING as LAID, SHIN, THIGH, fallenTilt, floorLimbs, limb, rise, type Pose } from '../crowdPose';

const DT = 1 / 60;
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

  it('off a wall: up and back the way you came, tumbling; down on your back; then on your feet', () => {
    const s = initialPlayer();
    Object.assign(s.ride, { x: s.x, z: s.z, y: s.y, heading: 0, speed: -4 });
    s.mode = 'ride';
    throwOff(s, 15, 0, -1, 'wall');
    expect(s.mode).toBe('walk');
    expect(s.airborne).toBe(true);
    expect(s.vy).toBeGreaterThan(5);
    // (it was going −z: you come back +z)
    expect(s.vz).toBeGreaterThan(3);
    const th = s.thrown!;
    expect(th.phase).toBe('air');
    for (let k = 0; k < 30; k++) stepThrown(s, DT);
    // heels over head
    expect(th.spin).toBeLessThan(-2);
    expect(thrownBody(th).hips).toBeCloseTo(0.95, 5);
    // the ground
    s.airborne = false;
    s.vx = s.vz = 0;
    expect(stepThrown(s, DT)).toBe('landed');
    expect(th.phase).toBe('down');
    for (let k = 0; k < 20; k++) stepThrown(s, DT);
    const lying = thrownBody(th);
    expect(lying.tilt).toBeCloseTo(-Math.PI / 2, 2);
    expect(lying.hips).toBeCloseTo(LYING, 2);
    // lying a while, then up, then yours again
    for (let k = 0; k < (LIE + 0.1) / DT; k++) stepThrown(s, DT);
    expect(th.phase).toBe('up');
    const upRig = buildRunner();
    let up = false;
    for (let k = 0; k < (GET_UP + 0.2) / DT && !up; k++) {
      up = stepThrown(s, DT) === 'up';
      if (up) break;
      // getting up, the hips are never lower than the legs under them reach
      // (folded in a crouch at the most): the feet stay out of the ground
      const b = thrownBody(th);
      expect(b.hips).toBeGreaterThanOrEqual(LYING - 1e-9);
      // the legs folded to fit under the hips: thigh forward and shin back
      // by the same angle, so the foot's straight under the hip, on the ground
      poseThrown(upRig, th, 0.5);
      if (b.up < 0.8 && b.up > 0.35) {
        for (let i = 0; i < 2; i++) {
          const thigh = b.tilt + upRig.hip[i].rotation.x;
          const shin = thigh + upRig.knee[i].rotation.x;
          const footDown = 0.42 * Math.cos(thigh) + 0.44 * Math.cos(shin) + 0.09;
          expect(Math.abs(footDown - b.hips), `feet ${footDown.toFixed(2)} under hips ${b.hips.toFixed(2)} up`).toBeLessThan(0.12);
          expect(Math.abs(0.42 * Math.sin(thigh) + 0.44 * Math.sin(shin))).toBeLessThan(0.1);
        }
      }
    }
    expect(up).toBe(true);
    expect(s.thrown).toBeNull();
  });

  it('a bail carries you on, head first, onto your front', () => {
    const s = initialPlayer();
    Object.assign(s.ride, { x: s.x, z: s.z, y: s.y, heading: 0, speed: 3 });
    s.mode = 'ride';
    throwOff(s, 12, 0, -1, 'bail');
    expect(s.vz).toBeLessThan(-5);
    const th = s.thrown!;
    for (let k = 0; k < 20; k++) stepThrown(s, DT);
    expect(th.spin).toBeGreaterThan(1.5);
    s.airborne = false;
    stepThrown(s, DT);
    for (let k = 0; k < 20; k++) stepThrown(s, DT);
    expect(thrownBody(th).tilt).toBeCloseTo(Math.PI / 2, 2);
  });

  it('sprawled, no limb points into the ground; in the air they all go their own way', () => {
    for (const how of ['wall', 'bail'] as const) {
      const s = initialPlayer();
      s.mode = 'ride';
      throwOff(s, 14, 0, -1, how);
      const th = s.thrown!;
      const rig = buildRunner();
      // in the air: the two arms (and the two legs) aren't in step
      th.seed = 0.3;
      let arms = 0;
      let legs = 0;
      for (let t = 0; t < 0.6; t += 0.05) {
        poseThrown(rig, th, t);
        arms = Math.max(arms, Math.abs(rig.shoulder[0].rotation.x - rig.shoulder[1].rotation.x));
        legs = Math.max(legs, Math.abs(rig.hip[0].rotation.x - rig.hip[1].rotation.x));
      }
      expect(arms).toBeGreaterThan(1);
      expect(legs).toBeGreaterThan(0.7);
      s.airborne = false;
      s.vx = s.vz = 0;
      stepThrown(s, DT);
      for (let k = 0; k < 20; k++) stepThrown(s, DT);
      poseThrown(rig, th, 0.9);
      for (let i = 0; i < 2; i++) {
        const sh = rig.shoulder[i].rotation.x;
        const hip = rig.hip[i].rotation.x;
        const shin = hip + rig.knee[i].rotation.x;
        if (how === 'bail') {
          // on your front, the ground's before you: the arms lie out past the head (all but in line with the body), the legs straight or behind
          expect(sh).toBeLessThan(-2.8);
          expect(hip).toBeGreaterThanOrEqual(0);
          expect(shin).toBeGreaterThanOrEqual(0);
        } else {
          // on your back, it's behind you: nothing back of the body
          expect(sh).toBeLessThanOrEqual(0);
          expect(hip).toBeLessThanOrEqual(0);
          expect(shin).toBeLessThanOrEqual(0.02);
        }
      }
    }
  });
});

describe('thrown: nothing of you in the ground', () => {
  it('lying there and getting up, your feet, hands and head stay out of it', () => {
    for (const how of ['wall', 'bail'] as const) {
      const s = initialPlayer();
      s.mode = 'ride';
      Object.assign(s.ride, { x: 0, z: 0, y: 0 });
      throwOff(s, 12, 0, -1, how);
      Object.assign(s, { x: 0, y: 0, z: 0, airborne: false, vx: 0, vz: 0 });
      const th = s.thrown!;
      th.seed = 0.3;
      for (let k = 0; k < 8; k++) stepThrown(s, DT);
      expect(th.phase).toBe('down');
      const rig = buildRunner();
      const v = new THREE.Vector3();
      let lowest = 9;
      let lowestAt = '';
      let stood = 0;
      let handsUp = 0;
      for (let k = 0; k < 200 && s.thrown; k++) {
        stepThrown(s, DT);
        if (!s.thrown) break;
        // (once it's settled onto the ground: the first moments it's still coming down)
        if (th.phase === 'down' && th.t < 0.25) continue;
        poseThrown(rig, th, k * DT);
        // as the scene places it: the root at the hips, tipped over
        const b = thrownBody(th);
        rig.root.rotation.set(b.tilt, Math.PI, 0, 'YXZ');
        rig.root.position.set(0, b.hips, 0);
        // (and as the scene does, getting up: the hands put on the ground)
        if (th.phase === 'up') propHands(rig, b.tilt, 0, b.up, 0, 0, 0);
        rig.root.updateMatrixWorld(true);
        if (th.phase === 'up' && b.up > 0.1 && b.up < 0.2) {
          for (const h of rig.hands) handsUp = Math.max(handsUp, h.getWorldPosition(v).y);
        }
        const parts: [string, THREE.Object3D][] = [['ankle', rig.ankle[0]], ['ankle', rig.ankle[1]], ['hand', rig.hands[0]], ['hand', rig.hands[1]], ['knee', rig.knee[0]], ['knee', rig.knee[1]], ['elbow', rig.elbow[0]], ['elbow', rig.elbow[1]], ['neck', rig.neck]];
        for (const [name, part] of parts) {
          const y = part.getWorldPosition(v).y;
          if (y < lowest) {
            lowest = y;
            lowestAt = `${name} ${th.phase} ${th.t.toFixed(2)} tilt ${b.tilt.toFixed(2)} hips ${b.hips.toFixed(2)}`;
          }
        }
        if (th.phase === 'up') stood = Math.max(stood, rig.neck.getWorldPosition(v).y);
      }
      // (joints, not skin: a hand or a heel's a few centimetres thick about them)
      expect(lowest, `${how}: ${lowestAt}`).toBeGreaterThan(-0.02);
      // and by the end you're stood at your full height
      expect(stood, how).toBeGreaterThan(1.35);
      // pushing off the ground, their palms are on it: not held in the air over it
      expect(handsUp, how).toBeLessThan(0.13);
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
  it('you lie along it: the head end up with the ground, on your front or your back, and level again as you stand', () => {
    const slope = 0.24;
    // on your front the head's the way you face: tipped that much less than flat
    expect(lieAlong(Math.PI / 2, 1, slope, 1)).toBeCloseTo(Math.PI / 2 - slope, 9);
    // on your back it's behind you: the same, the other way
    expect(lieAlong(-Math.PI / 2, -1, slope, 1)).toBeCloseTo(-Math.PI / 2 + slope, 9);
    // either way the head's end is `slope` above level: 1.6 m of body rises as the ground does
    for (const face of [1, -1] as const) {
      const tilt = lieAlong((face * Math.PI) / 2, face, slope, 1);
      // (the body's axis, feet to head, against level: up toward the head)
      expect(Math.PI / 2 - Math.abs(tilt)).toBeCloseTo(slope, 9);
    }
    // in the air, and stood, the slope's nothing to do with it
    expect(lieAlong(1.1, 1, slope, 0)).toBe(1.1);
  });
});
