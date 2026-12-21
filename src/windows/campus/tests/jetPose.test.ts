/* Up on the jetpack you hang from it: legs loose and trailing, arms out low,
   the knees coming up as you drop. */

import { describe, expect, it } from 'vitest';
import { buildRunner, JET_TIP, jetSwing, poseJet, stepJetSwing } from '../runner';

const snapshot = (rig: ReturnType<typeof buildRunner>) => [0, 1].flatMap((i) => [rig.shoulder[i].rotation.x, rig.shoulder[i].rotation.z, rig.elbow[i].rotation.x, rig.hip[i].rotation.x, rig.knee[i].rotation.x, rig.ankle[i].rotation.x]);

describe('the jetpack hang', () => {
  it('does nothing at no weight, and all of it at full', () => {
    const rig = buildRunner();
    const before = snapshot(rig);
    poseJet(rig, 0, 1, 0, 0, 1);
    expect(snapshot(rig)).toEqual(before);
    poseJet(rig, 1, 0, 0, 0, 1);
    expect(snapshot(rig)).not.toEqual(before);
  });

  it('hovering: arms out low to either side, legs hanging straight, toes down', () => {
    const rig = buildRunner();
    poseJet(rig, 1, 0, 0, 0, 0.4);
    // (z is out from the body: + for the left arm, − for the right)
    expect(rig.shoulder[0].rotation.z).toBeGreaterThan(0.35);
    expect(rig.shoulder[1].rotation.z).toBeLessThan(-0.35);
    for (let i = 0; i < 2; i++) {
      // (all but straight: only a little give in the knee)
      expect(rig.knee[i].rotation.x).toBeGreaterThan(0.03);
      expect(rig.knee[i].rotation.x).toBeLessThan(0.2);
      expect(Math.abs(rig.hip[i].rotation.x)).toBeLessThan(0.12);
      expect(rig.ankle[i].rotation.x).toBeGreaterThan(0.15);
    }
    // the two legs aren't stamped from one mould
    expect(Math.abs(rig.hip[0].rotation.x - rig.hip[1].rotation.x)).toBeGreaterThan(0.03);
  });

  it('flying forward the legs stay hanging under you, not folded back: the hips undo the lean', () => {
    const hover = buildRunner();
    const going = buildRunner();
    const dropping = buildRunner();
    poseJet(hover, 1, 0, 0, 0, 0.4);
    poseJet(going, 1, 1, 0, 0, 0.4);
    poseJet(dropping, 1, 0, 0, -9, 0.4);
    for (let i = 0; i < 2; i++) {
      // the body tips forward JET_TIP; the hip swings the leg forward by
      // nearly as much, so against the world the leg is within a few
      // degrees of straight down (+x is back, for a hip)
      const world = JET_TIP + going.hip[i].rotation.x;
      expect(Math.abs(world)).toBeLessThan(0.14);
      // and the knee doesn't fold, going or dropping
      expect(going.knee[i].rotation.x).toBeLessThan(0.2);
      expect(dropping.knee[i].rotation.x).toBeLessThan(0.4);
      // (the arms do trail a little)
      expect(going.shoulder[i].rotation.x).toBeGreaterThan(hover.shoulder[i].rotation.x + 0.25);
    }
    // the head stays level as the body tips forward
    expect(going.neck.rotation.x).toBeLessThan(-0.3);
  });
});

describe('what hangs from the jetpack swings', () => {
  const DT = 1 / 60;

  it('trails behind a push, carries on past a stop, and settles: a weight on a string', () => {
    const sw = jetSwing();
    // a hard push forward for half a second: the legs go back
    let back = 0;
    for (let t = 0; t < 0.5; t += DT) {
      stepJetSwing(sw, 12, 0, 0, DT);
      back = Math.max(back, sw.x);
    }
    expect(back).toBeGreaterThan(0.3);
    // (past where a steady push would hold them: it overshoots)
    expect(back).toBeGreaterThan(12 * 0.03 + 0.02);
    // the push stops: they swing through, forward of straight down, before coming to rest
    let fore = 0;
    let frames = 0;
    for (let t = 0; t < 3; t += DT) {
      stepJetSwing(sw, 0, 0, 0, DT);
      fore = Math.min(fore, sw.x);
      frames++;
      if (frames === 2) expect(sw.x).toBeGreaterThan(0.2);
    }
    expect(fore).toBeLessThan(-0.06);
    expect(Math.abs(sw.x)).toBeLessThan(0.005);
    expect(Math.abs(sw.vx)).toBeLessThan(0.02);
  });

  it('never flails: however hard the shove, and on a long frame, it stays within a swing', () => {
    const sw = jetSwing();
    for (let k = 0; k < 200; k++) {
      stepJetSwing(sw, k % 7 < 3 ? 400 : -400, k % 5 < 2 ? 300 : -300, k % 3 ? 200 : -200, k % 11 === 0 ? 0.25 : DT);
      for (const v of [sw.x, sw.z, sw.y]) expect(Math.abs(v)).toBeLessThan(0.6);
    }
  });

  it('moves the body with it: legs forward as you pull up, hardly back at all in a push, arms floating up as you drop', () => {
    const still = buildRunner();
    const pushed = buildRunner();
    const pulled = buildRunner();
    const dropped = buildRunner();
    poseJet(still, 1, 0, 0, 0, 0.4, jetSwing());
    poseJet(pushed, 1, 0, 0, 0, 0.4, { ...jetSwing(), x: 0.3 });
    poseJet(pulled, 1, 0, 0, 0, 0.4, { ...jetSwing(), x: -0.3, vx: -1 });
    poseJet(dropped, 1, 0, 0, 0, 0.4, { ...jetSwing(), y: -0.3 });
    for (let i = 0; i < 2; i++) {
      // pulling up from a flight: the legs swing on forward, bending at the knee
      expect(pulled.hip[i].rotation.x).toBeLessThan(still.hip[i].rotation.x - 0.2);
      expect(pulled.knee[i].rotation.x).toBeGreaterThan(still.knee[i].rotation.x + 0.1);
      // pushing off: they stay hanging under you, not folded back behind (a tenth of a radian at most)
      expect(pushed.hip[i].rotation.x - still.hip[i].rotation.x).toBeGreaterThan(0.02);
      expect(pushed.hip[i].rotation.x - still.hip[i].rotation.x).toBeLessThan(0.1);
    }
    // the right leg's a beat behind the left: not two legs moving as one
    expect(still.hip[0].rotation.x - pulled.hip[0].rotation.x).toBeGreaterThan(still.hip[1].rotation.x - pulled.hip[1].rotation.x + 0.03);
    // the arms and chest do trail a push: the chest against it
    expect(pushed.shoulder[0].rotation.x).toBeGreaterThan(still.shoulder[0].rotation.x + 0.1);
    expect(pushed.spine.rotation.x).toBeLessThan(still.spine.rotation.x - 0.05);
    // let drop: the arms come up and out, the knees up
    expect(dropped.shoulder[0].rotation.z).toBeGreaterThan(still.shoulder[0].rotation.z + 0.15);
    expect(dropped.shoulder[1].rotation.z).toBeLessThan(still.shoulder[1].rotation.z - 0.15);
    expect(dropped.knee[0].rotation.x).toBeGreaterThan(still.knee[0].rotation.x + 0.1);
    // and no swing given, nothing changes from before
    const plain = buildRunner();
    poseJet(plain, 1, 0, 0, 0, 0.4);
    expect(plain.hip[0].rotation.x).toBeCloseTo(still.hip[0].rotation.x, 9);
  });
});
