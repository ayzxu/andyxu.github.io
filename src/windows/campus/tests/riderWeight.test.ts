/* On a ride your weight answers it: forward onto your arms as it brakes,
   back as it pulls away, down into a jolt, up off the seat in the air, and
   off the inside of a drift. */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { reachRig } from '../contact';
import { buildRunner, poseRider, type RideFeel } from '../runner';
import { buildVehicle, specFor, type Garage } from '../vehicle';

const DT = 1 / 60;
const feel = (more: Partial<RideFeel> = {}): RideFeel => ({ speed: 10, bump: 0, drift: 0, boost: false, airborne: false, ...more });

/** A rider who's been cruising a second, then `frames` of what `at` says the ride does */
function ride(body: 'sport' | 'scooter' | 'kart', frames: number, at: (k: number) => RideFeel) {
  const rig = buildRunner();
  const a = { phase: 0, time: 0, air: 0, bank: 0 };
  for (let k = 0; k < 60; k++) poseRider(rig, a, body, 0, 0, 10, DT, feel());
  const rest = { spine: rig.spine.rotation.x, elbow: rig.elbow[0].rotation.x, neck: rig.neck.rotation.x, knee: rig.knee[0].rotation.x, hipZ: [rig.hip[0].rotation.z, rig.hip[1].rotation.z], y: rig.body.position.y };
  let most = -9;
  let least = 9;
  for (let k = 0; k < frames; k++) {
    const f = at(k);
    poseRider(rig, a, body, 0, 0, Math.abs(f.speed), DT, f);
    most = Math.max(most, rig.spine.rotation.x - rest.spine);
    least = Math.min(least, rig.spine.rotation.x - rest.spine);
  }
  return { rig, rest, most, least };
}

describe('a rider\'s weight', () => {
  it('is thrown forward onto the arms under braking, the head kept up: then settles back', () => {
    for (const body of ['sport', 'scooter', 'kart'] as const) {
      // 10 m/s to a stop at 15 m/s², then stood
      const stop = ride(body, 40, (k) => feel({ speed: Math.max(0, 10 - 15 * DT * (k + 1)) }));
      expect(stop.most, body).toBeGreaterThan(body === 'kart' ? 0.08 : 0.16);
      const held = ride(body, 20, (k) => feel({ speed: 10 - 15 * DT * (k + 1) }));
      // (the arms folded as the chest comes over the grips; the head still on the road)
      expect(held.rig.elbow[0].rotation.x, body).toBeLessThan(held.rest.elbow - 0.08);
      expect(held.rig.neck.rotation.x, body).toBeLessThan(held.rest.neck - 0.05);
      const after = ride(body, 200, (k) => feel({ speed: Math.max(0, 10 - 15 * DT * (k + 1)) }));
      expect(Math.abs(after.rig.spine.rotation.x - after.rest.spine), body).toBeLessThan(0.01);
      // and it came back past upright on the way: momentum, not an ease
      expect(after.least, body).toBeLessThan(-0.01);
    }
  });

  it('is thrown back as it pulls away, further still in a boost', () => {
    const go = ride('sport', 25, (k) => feel({ speed: 10 + 12 * DT * (k + 1) }));
    // (only as far as the arms let you: the hands stay on the grips)
    expect(go.least).toBeLessThan(-0.05);
    const boost = ride('sport', 25, (k) => feel({ speed: 10 + 12 * DT * (k + 1), boost: true }));
    expect(boost.least).toBeLessThan(go.least - 0.012);
  });

  it('sinks into a jolt and stands up off the seat in the air: not in a kart', () => {
    const jolt = ride('sport', 4, () => feel({ bump: 1 }));
    expect(jolt.rig.body.position.y).toBeLessThan(jolt.rest.y - 0.03);
    expect(jolt.rig.knee[0].rotation.x).toBeGreaterThan(jolt.rest.knee + 0.08);
    const air = ride('sport', 30, () => feel({ airborne: true }));
    expect(air.rig.body.position.y).toBeGreaterThan(air.rest.y + 0.05);
    expect(air.rig.knee[0].rotation.x).toBeLessThan(air.rest.knee - 0.15);
    const kart = ride('kart', 30, () => feel({ airborne: true }));
    expect(kart.rig.knee[0].rotation.x).toBeCloseTo(kart.rest.knee, 6);
  });

  it('takes a landing in the knees and elbows: down into the seat as the wheels touch, then back up', () => {
    // up for half a second, then down
    const land = ride('sport', 39, (k) => feel({ airborne: k < 30 }));
    expect(land.rig.body.position.y).toBeLessThan(land.rest.y - 0.025);
    expect(land.rig.knee[0].rotation.x).toBeGreaterThan(land.rest.knee + 0.08);
    expect(land.rig.elbow[0].rotation.x).toBeLessThan(land.rest.elbow - 0.1);
    // and settled again a second later
    const after = ride('sport', 100, (k) => feel({ airborne: k < 30 }));
    expect(Math.abs(after.rig.body.position.y - after.rest.y)).toBeLessThan(0.005);
    // a hop's less of a jolt than a drop
    const hop = ride('sport', 13, (k) => feel({ airborne: k < 4 }));
    expect(hop.rig.body.position.y).toBeGreaterThan(land.rig.body.position.y + 0.005);
  });

  it('hangs off the inside of a drift: that knee out, the head into the turn', () => {
    const left = ride('sport', 10, () => feel({ drift: 1 }));
    // (the left knee, on a drift to the left)
    expect(left.rig.hip[0].rotation.z).toBeGreaterThan(left.rest.hipZ[0] + 0.25);
    expect(Math.abs(left.rig.hip[1].rotation.z)).toBeLessThan(Math.abs(left.rest.hipZ[1]) + 0.001);
    expect(left.rig.neck.rotation.y).toBeGreaterThan(0.15);
    const right = ride('sport', 10, () => feel({ drift: -1 }));
    expect(right.rig.hip[1].rotation.z).toBeLessThan(right.rest.hipZ[1] - 0.25);
  });

  it('and with nothing said about the ride, sits as it always did', () => {
    const a = buildRunner();
    const b = buildRunner();
    poseRider(a, { phase: 0, time: 0, air: 0, bank: 0 }, 'sport', 0, 0.2, 8, DT);
    poseRider(b, { phase: 0, time: 0, air: 0, bank: 0 }, 'sport', 0, 0.2, 8, DT, feel({ speed: 8 }));
    expect(b.spine.rotation.x).toBeCloseTo(a.spine.rotation.x, 9);
    expect(b.elbow[0].rotation.x).toBeCloseTo(a.elbow[0].rotation.x, 9);
  });
});

describe('a rider\'s hands', () => {
  it('are on the grips: on every ride that has them, steering either way, braking hard and pulling away', () => {
    const v = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (const body of ['sport', 'scooter', 'kart'] as const) {
      const g: Garage = { body, wheels: 'standard', paint: 'cmu' };
      const ride = buildVehicle(g);
      const rig = buildRunner();
      const a = { phase: 0, time: 0, air: 0, bank: 0 };
      expect(ride.grips.length, body).toBe(2);
      for (const [steer, accel] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, -15],
        [0, 10],
      ]) {
        // the bars turned as Ride.tsx turns them, the ride pitched and leant a little
        const lock = specFor(g).steerAngle;
        for (const st of ride.steer) st.rotation.y = steer * lock;
        if (ride.steeringWheel) ride.steeringWheel.rotation.y = steer * lock * 2.6;
        ride.root.position.set(3, 1, -2);
        ride.root.rotation.set(0.05, 0.7, steer * 0.3, 'YXZ');
        ride.root.updateMatrixWorld(true);
        let speed = 10;
        let worst = 0;
        for (let k = 0; k < 30; k++) {
          speed = Math.max(0, speed + accel / 60);
          // sat on it, as the scene sits you
          ride.seat.getWorldPosition(rig.root.position);
          ride.seat.getWorldQuaternion(q);
          rig.root.quaternion.copy(q);
          poseRider(rig, a, body, steer, steer * 0.3, speed, 1 / 60, { speed, bump: 0, drift: 0, boost: false, airborne: false });
          for (let i = 0; i < 2; i++) {
            rig.root.updateMatrixWorld(true);
            reachRig(rig.shoulder[i], rig.elbow[i], i === 0 ? 1 : -1, -rig.hands[i].position.y, ride.grips[i].getWorldPosition(v), 1);
          }
          rig.root.updateMatrixWorld(true);
          if (k < 5) continue;
          for (let i = 0; i < 2; i++) {
            const grip = ride.grips[i].getWorldPosition(new THREE.Vector3());
            worst = Math.max(worst, rig.hands[i].getWorldPosition(v).distanceTo(grip));
          }
        }
        // (the middle of the hand, a palm's 3 cm off the bar's middle)
        expect(worst, `${body} steer ${steer} accel ${accel}`).toBeLessThan(0.045);
      }
      // the left grip's on the rider's left
      ride.root.position.set(0, 0, 0);
      ride.root.rotation.set(0, 0, 0);
      for (const st of ride.steer) st.rotation.y = 0;
      if (ride.steeringWheel) ride.steeringWheel.rotation.y = 0;
      ride.root.updateMatrixWorld(true);
      expect(ride.grips[0].getWorldPosition(v).x, body).toBeGreaterThan(0.1);
      expect(ride.grips[1].getWorldPosition(v).x, body).toBeLessThan(-0.1);
      ride.dispose();
      rig.dispose();
    }
    // nothing to hold on a skateboard or in a buggy
    for (const body of ['skate', 'buggy'] as const) {
      const ride = buildVehicle({ body, wheels: 'standard', paint: 'cmu' });
      expect(ride.grips.length, body).toBe(0);
      ride.dispose();
    }
  });
});
