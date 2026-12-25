/* You, as everyone else is told you are (yourself.ts), and your ride, as a
   ghost's (ghostRide.ts): every one there is, and an ordinary car as well. */

import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../venues';
import { jack, carSpec } from '../carjack';
import { DEFAULT_CLOSET } from '../closet';
import { initialRide } from '../drive';
import { GhostRide } from '../ghostRide';
import { apart, CAR, HAS, JOINT_COUNT, newPose, packPose, readPose, RIDE } from '../pose';
import { buildRunner, initialPlayer, poseBoarding, poseRider, type RunnerAnim } from '../runner';
import { cleanWear } from '../onlineProtocol';
import { endTennis, startTennisNet, tennis } from '../tennisGame';
import { CAR_TYPES, newCar } from '../trafficSim';
import { buildVehicle, GARAGE_BODIES, type Body } from '../vehicle';
import { PITCHES } from '../world';
import { BODIES, jointsOf, leftStanding, readWear, readYou, wearOf, yourself } from '../yourself';

const anim = (): RunnerAnim => ({ phase: 0, time: 0, air: 0, bank: 0 });
afterEach(() => {
  yourself.rig = yourself.ride = null;
  yourself.jumped = false;
  jack.car = jack.spec = null;
});

describe('at the wheel, or in the saddle', () => {
  it('there’s a way to sit on everything there is: an ordinary car too (there wasn’t, and the first frame of driving one stopped the campus dead)', () => {
    const rig = buildRunner();
    const bodies = [...BODIES, ...CAR_TYPES.map((_, i) => carSpec(i).body)];
    for (const body of bodies) {
      poseBoarding(rig, anim(), body, 0.5, 1 / 60);
      poseRider(rig, anim(), body, 0.3, 0, 12, 1 / 60, { speed: 12, bump: 0, drift: 0, boost: false, airborne: false });
      for (const o of jointsOf(rig)) expect([...o.quaternion.toArray(), ...o.position.toArray()].every(Number.isFinite), body).toBe(true);
    }
    rig.dispose();
  });
});

describe('you, for everyone else', () => {
  it('are every joint of your rig, just as it is', () => {
    const rig = (yourself.rig = buildRunner());
    const s = initialPlayer();
    rig.root.position.set(10, 50, -20);
    rig.root.rotation.set(0.3, 2, -0.4, 'YXZ');
    rig.body.position.set(0.1, 0.8, 0.05);
    jointsOf(rig).forEach((o, i) => o.rotation.set(0.1 * i, -0.05 * i, 0.03 * i));
    const p = newPose();
    expect(readYou(s, 4, p)).toBe(true);
    const q = newPose();
    expect(readPose(packPose(p), q)).toBe(true);
    // on another page's rig: every joint's in the same place
    const other = buildRunner();
    other.root.position.set(q.x, q.y, q.z);
    other.root.quaternion.fromArray(q.q);
    other.body.position.set(...q.body);
    const joints = jointsOf(other);
    expect(joints).toHaveLength(JOINT_COUNT);
    joints.forEach((o, j) => o.quaternion.fromArray(q.joints, j * 4));
    rig.root.updateMatrixWorld(true);
    other.root.updateMatrixWorld(true);
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    for (const k of [0, 1]) {
      for (const [x, y] of [[rig.hands[k], other.hands[k]], [rig.soles[k * 2], other.soles[k * 2]], [rig.head, other.head]]) expect(x.getWorldPosition(a).distanceTo(y.getWorldPosition(b))).toBeLessThan(0.012);
    }
    rig.dispose();
    other.dispose();
  });

  it('say so when you’ve been put somewhere, and not for going there, however fast', () => {
    const rig = (yourself.rig = buildRunner());
    const s = initialPlayer();
    const p = newPose();
    const at = (x: number, t: number) => {
      rig.root.position.set(x, 50, 0);
      readYou(s, t, p);
      return (p.flags & HAS.jump) !== 0;
    };
    at(0, 10);
    yourself.jumped = false;
    s.mode = 'ride';
    s.ride.speed = 80;
    expect(at(1.4, 10.0167)).toBe(false);
    s.mode = 'walk';
    expect(at(1.6, 10.033)).toBe(false);
    expect(at(8, 10.05)).toBe(true);
    // (till somebody's been told)
    expect(at(8, 10.067)).toBe(true);
    yourself.jumped = false;
    expect(at(8, 10.083)).toBe(false);
    rig.dispose();
  });

  it('are left stood where you were when nobody’s looking: not in the middle of a stride, nor still going', () => {
    const stood = newPose();
    stood.at = 5;
    stood.body = [0, 0.9, 0];
    stood.joints.set([0.1, 0, 0, 0.995], 40);
    const p = newPose();
    Object.assign(p, { at: 9, x: 4, y: 50, z: 6, flags: HAS.pack | HAS.typing | HAS.thrown });
    p.q.set([0.2, 0.6, 0.1, 0.768]);
    p.joints.set([0.6, 0, 0, 0.8], 16);
    const run = leftStanding(p, true, stood, 10);
    expect([run.x, run.y, run.z, run.at, run.flags]).toEqual([4, 50, 6, 10, HAS.pack]);
    expect([...run.joints]).toEqual([...stood.joints]);
    expect(run.body).toEqual(stood.body);
    // (bolt upright, facing as they were)
    expect(run.q[0]).toBe(0);
    expect(Math.hypot(...run.q)).toBeCloseTo(1, 5);
    // sat at a board, or flat out: as they are
    for (let j = 0; j < JOINT_COUNT; j++) expect(apart(leftStanding(p, false, stood, 10).joints, p.joints, j * 4)).toBeLessThan(2e-3);
    // on a ride: on it still, and it's stopped
    p.flags = HAS.ride;
    Object.assign(p.ride, { kind: 4, speed: 30, drift: 1, tier: 2, flags: RIDE.boost | RIDE.airborne });
    const ride = leftStanding(p, false, stood, 10);
    expect(ride.flags).toBe(HAS.ride);
    expect(ride.ride).toMatchObject({ kind: 4, speed: 0, drift: 0, tier: 0, flags: RIDE.airborne });
    expect(p.ride.speed).toBe(30);
  });

  it('have the ball with them in a game; but with other people in it, only whoever’s running it does, or there’d be one each', () => {
    const rig = (yourself.rig = buildRunner());
    const c = PITCHES.find((p) => p.kind === 'tennis')!;
    const p = newPose();
    const sent = (me: number, host: number) => {
      startTennisNet(c, { who: me ? ['them', 'cpu', 'you', 'cpu'] : ['you', 'cpu', 'them', 'cpu'], me, host, runs: me === host, lag: 0.05, trip: () => 0.05, names: ['', '', '', ''], seed: 1, say: () => {} }, 0);
      rig.root.position.set(tennis.ball!.x, tennis.ball!.y, tennis.ball!.z);
      readYou(initialPlayer(), 4, p);
      endTennis();
      return (p.flags & HAS.ball) !== 0;
    };
    expect([sent(0, 0), sent(2, 0), sent(2, 2)]).toEqual([true, false, true]);
    rig.dispose();
  });

  it('have on what you’ve got on', () => {
    const w = wearOf(DEFAULT_CLOSET, { body: 'sport', wheels: 'neon', paint: 'gold' });
    expect(cleanWear(w)).toEqual(w);
    expect(readWear(w)).toEqual({ fit: 'jacket', skin: 0xc8977a, hair: 0x1c1613, top: 0xa01b2e, bottom: 0x2e4164, wheels: 'neon', paint: 'gold' });
    // (whatever comes, it's something)
    expect(readWear([31, 0, 0, 0, 0, 15, 31])).toMatchObject({ fit: 'jacket', wheels: 'standard', paint: 'cmu' });
  });
});

describe('a ghost’s ride', () => {
  it('is any there is, and goes where yours goes: the bars, the wheels, the doors, the board', () => {
    // (every one the garage has has a number of its own)
    for (const b of GARAGE_BODIES) expect(BODIES, b).toContain(b);
    for (const body of BODIES as readonly Body[]) {
      const rig = buildVehicle({ body, wheels: 'monster', paint: 'green' });
      const s = initialPlayer();
      yourself.rig = buildRunner();
      yourself.ride = rig;
      rig.root.userData.body = body;
      rig.root.position.set(5, 50, 6);
      rig.root.rotation.set(0.1, 1.2, -0.2, 'YXZ');
      for (const g of rig.steer) g.rotation.y = 0.4;
      if (rig.deck) rig.deck.rotation.set(0.5, 0, 2);
      if (rig.car) rig.car.open[0] = 1;
      s.mode = 'ride';
      s.ride = initialRide(5, 6, 0);
      s.ride.speed = 10;
      yourself.rig.root.position.set(5, 51, 6);
      const p = newPose();
      readYou(s, 1, p);
      expect(p.flags & HAS.ride, body).toBeTruthy();
      const q = newPose();
      expect(readPose(packPose(p), q)).toBe(true);
      const g = GhostRide.make(q.ride.kind, 'monster', 'green', 1)!;
      expect(g, body).not.toBeNull();
      for (let i = 0; i < 30; i++) g.put(q.ride, 1 / 60);
      g.root.updateMatrixWorld(true);
      rig.root.updateMatrixWorld(true);
      // the same size, in the same place (but for its glass, and its wheels' turning)
      const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
      const [a, b] = [box(rig.root), box(g.root)];
      expect(a.min.distanceTo(b.min), `${body} min`).toBeLessThan(0.25);
      expect(a.max.distanceTo(b.max), `${body} max`).toBeLessThan(0.25);
      // where its tyres meet the road
      const [v, w] = [new THREE.Vector3(), new THREE.Vector3()];
      rig.rear.forEach((o, i) => expect(o.getWorldPosition(v).distanceTo(g.rear[i].getWorldPosition(w))).toBeLessThan(0.02));
      // and it's few enough to draw
      let drawn = 0;
      g.root.traverse((o) => void (drawn += o instanceof THREE.Mesh ? 1 : 0));
      expect(drawn).toBeLessThanOrEqual(24);
      rig.dispose();
      yourself.rig.dispose();
    }
  });

  it('is a car off the road, too', () => {
    CAR_TYPES.forEach((t, type) => {
      const g = GhostRide.make(CAR + type, 'standard', 'cmu', 0)!;
      expect(g).not.toBeNull();
      const p = newPose().ride;
      p.kind = CAR + type;
      p.flags = RIDE.car;
      for (let i = 0; i < 30; i++) g.put(p, 1 / 60);
      const size = new THREE.Box3().setFromObject(g.root).getSize(new THREE.Vector3());
      expect(size.z).toBeGreaterThan(t.len * 0.9);
      expect(size.z).toBeLessThan(t.len * 1.12);
    });
    expect(GhostRide.make(CAR + 90, 'standard', 'cmu', 0)).toBeNull();
    expect(GhostRide.make(20, 'standard', 'cmu', 0)).toBeNull();
    // and you're in it, driving
    yourself.rig = buildRunner();
    const c = newCar();
    Object.assign(c, { type: 0, x: 3, y: 50, z: 4, yaw: 1, pitch: 0, steer: 0.2, dive: 0.01, lean: 0 });
    jack.car = c;
    jack.spec = carSpec(0);
    const s = initialPlayer();
    s.mode = 'ride';
    yourself.rig.root.position.set(3, 51, 4);
    const p = newPose();
    readYou(s, 1, p);
    expect(p.ride.kind).toBe(CAR);
    expect([p.ride.x, p.ride.z]).toEqual([3, 4]);
  });
});
