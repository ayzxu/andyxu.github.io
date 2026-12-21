/* Up on the jetpack you hang from it: legs loose and trailing, arms out low,
   the knees coming up as you drop. */

import { describe, expect, it } from 'vitest';
import { buildRunner, JET_TIP, poseJet } from '../runner';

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
