/* Your body from one thing you're doing into the next (bodyFlow.ts), and
   everyone else's (poseEase.ts): over by degrees, never in a frame. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { flowBody, freshBody, makeBodyFlow, noteBody } from '../bodyFlow';
import { animateRunner, buildRunner, poseRider, poseThrow, poseSeated, THROW_RELEASE, type RunnerAnim } from '../runner';
import { Act, blank, type Person } from '../crowdSim';
import { limb, poseOf, type Pose } from '../crowdPose';
import { easePose } from '../poseEase';
import { tickMotion } from '../npcMotion';

const DT = 1 / 60;

describe('your body', () => {
  const setup = () => {
    const rig = buildRunner();
    return { rig, a: { phase: 0, time: 0, air: 0, bank: 0 } as RunnerAnim, flow: makeBodyFlow(rig) };
  };
  const joints = (rig: ReturnType<typeof buildRunner>) => [...rig.hip, ...rig.knee, ...rig.shoulder, ...rig.elbow, rig.spine].map((o) => o.quaternion.clone());
  const hips = (rig: ReturnType<typeof buildRunner>) => {
    rig.root.updateMatrixWorld(true);
    return rig.body.getWorldPosition(new THREE.Vector3());
  };

  it('leaves no twist behind: each pose ends up as it would on a body that had done nothing else', () => {
    const { rig, a, flow } = setup();
    for (let i = 0; i < 40; i++) {
      freshBody(flow);
      rig.root.rotation.set(0, i / 40, 0);
      animateRunner(rig, a, 7, false, 0.5, DT, () => 0);
      // (a hand reached out for something: the forearm turned as well as bent)
      for (const e of rig.elbow) e.rotation.z = 0.7;
      flowBody(rig, flow, 'reach', DT);
    }
    const settled = (r: typeof rig, anim: RunnerAnim, f?: ReturnType<typeof makeBodyFlow>) => {
      for (let i = 0; i < 40; i++) {
        if (f) freshBody(f);
        poseRider(r, anim, 'sport', 0, 0, 0, DT);
        for (const e of r.elbow) e.rotation.z = 0;
        if (f) flowBody(r, f, 'ride', DT);
      }
      return joints(r);
    };
    const eased = settled(rig, a, flow);
    const other = setup();
    settled(other.rig, other.a).forEach((q, k) => expect(q.angleTo(eased[k]), `joint ${k}`).toBeLessThan(0.02));
    rig.dispose();
    other.rig.dispose();
  });

  it('gets up off a ride without a jump, and ends up stood exactly as it would', () => {
    const { rig, a, flow } = setup();
    const ride = () => {
      rig.root.position.set(1.2, 0.75, 0);
      rig.root.rotation.set(0, 1, 0);
      poseRider(rig, a, 'sport', 0, 0, 0, DT);
      flowBody(rig, flow, 'ride', DT);
    };
    const stand = (ease = true) => {
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, 0, 0);
      animateRunner(rig, a, 0, false, 0, DT, () => 0);
      if (ease) flowBody(rig, flow, 'walk', DT, 0.26);
    };
    for (let i = 0; i < 10; i++) ride();
    let was = joints(rig);
    let at = hips(rig);
    let worst = 0;
    let furthest = 0;
    for (let i = 0; i < 30; i++) {
      stand();
      const now = joints(rig);
      now.forEach((q, k) => (worst = Math.max(worst, q.angleTo(was[k]))));
      furthest = Math.max(furthest, hips(rig).distanceTo(at));
      was = now;
      at = hips(rig);
    }
    // (it was all there in one: 1.6 rad, and a metre and a quarter)
    expect(worst).toBeLessThan(0.25);
    expect(furthest).toBeLessThan(0.16);
    expect(flow.on).toBe(false);
    stand();
    const eased = joints(rig);
    stand(false);
    joints(rig).forEach((q, k) => expect(q.angleTo(eased[k])).toBeLessThan(0.01));
    rig.dispose();
  });

  it('is simply there, put somewhere else on the campus', () => {
    const { rig, a, flow } = setup();
    const at = (x: number, key: string) => {
      rig.root.position.set(x, 0, 0);
      rig.root.rotation.set(0, 0, 0);
      if (key === 'seat') poseSeated(rig, a, DT, 1, 0);
      else animateRunner(rig, a, 0, false, 0, DT, () => 0);
      flowBody(rig, flow, key, DT);
      return hips(rig).x;
    };
    at(0, 'walk');
    expect(at(80, 'seat')).toBeCloseTo(80, 5);
    expect(flow.on).toBe(false);
  });

  it('goes on from what was drawn, not what was worked out', () => {
    const { rig, a, flow } = setup();
    rig.root.position.set(0, 0, 0);
    animateRunner(rig, a, 0, false, 0, DT, () => 0);
    flowBody(rig, flow, 'ride', DT);
    // (the hands put on the grips after)
    rig.elbow[0].rotation.x = -1.4;
    noteBody(rig, flow);
    animateRunner(rig, a, 0, false, 0, DT, () => 0);
    flowBody(rig, flow, 'walk', DT);
    expect(rig.elbow[0].rotation.x).toBeLessThan(-1.2);
    rig.dispose();
  });

  it('winds up to throw, and lets go with the arm coming over', () => {
    const { rig, a } = setup();
    let was = 0;
    let worst = 0;
    for (let t = 0; t < 0.8; t += DT) {
      animateRunner(rig, a, 0, false, 0, DT, () => 0);
      poseThrow(rig, t);
      const now = rig.shoulder[1].rotation.x;
      if (t > 0) worst = Math.max(worst, Math.abs(now - was));
      was = now;
      if (Math.abs(t - THROW_RELEASE) < DT / 2) {
        // up over the shoulder and coming forward
        expect(now).toBeLessThan(-1.2);
        expect(now).toBeGreaterThan(-2.9);
      }
    }
    // (3 rad, all in the first frame, before)
    expect(worst).toBeLessThan(0.95);
    expect(Math.abs(was)).toBeLessThan(0.3);
    rig.dispose();
  });
});

describe('everyone else', () => {
  const N = ['legL', 'legR', 'armL', 'armR'] as const;
  const pose = (): Pose => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });
  /** pose someone through `script` (which changes them), eased or not: the furthest any joint goes in a frame */
  function worst(script: (w: Person, i: number) => void, ease: boolean, frames = 240) {
    const w = blank('walk');
    w.seed = 0.37;
    w.gaze = 0;
    const out = pose();
    let was: number[] | null = null;
    let most = 0;
    for (let i = 0; i < frames; i++) {
      script(w, i);
      tickMotion();
      w.phase += (2 * Math.PI * w.gait * DT) / (0.75 + 0.55 * w.gait);
      if (w.react) w.reactT += DT;
      poseOf(w, i * DT, out);
      if (ease) easePose(w, out, DT, w.fall);
      const now = [...N.flatMap((k) => [out[k].rx, out[k].rz, out[k].bend]), out.nod, out.turn, out.lean, out.lift];
      if (was) now.forEach((v, k) => (most = Math.max(most, Math.abs(v - was![k]))));
      was = now;
    }
    return most;
  }

  const stopAndGo = (w: Person, i: number) => {
    w.gait = Math.floor(i / 60) % 2 ? 0 : 1.4;
    w.pause = w.gait ? 0 : 1;
  };
  const waves = (w: Person, i: number) => {
    w.gait = 1.3;
    const r = Math.floor(i / 45) % 2 ? Act.Wave : Act.None;
    if (r !== w.react) w.reactT = 0;
    w.react = r;
  };

  it('stop to look at their phone, and set off again, by degrees', () => {
    expect(worst(stopAndGo, false)).toBeGreaterThan(1);
    expect(worst(stopAndGo, true)).toBeLessThan(0.3);
  });

  it('raise a hand to wave rather than have it up', () => {
    expect(worst(waves, false)).toBeGreaterThan(1);
    expect(worst(waves, true)).toBeLessThan(0.45);
  });

  it('go from a walk to a run with no change of legs', () => {
    expect(worst((w, i) => (w.gait = 1.2 + (i / 240) * 3.4), true)).toBeLessThan(0.34);
  });
});
