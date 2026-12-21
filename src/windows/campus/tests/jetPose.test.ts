/* Up on the jetpack you hang from it: legs loose and trailing, arms out low,
   the knees coming up as you drop. */

import { describe, expect, it } from 'vitest';
import { buildRunner, poseJet } from '../runner';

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

  it('hovering: arms out low to either side, knees soft, toes down', () => {
    const rig = buildRunner();
    poseJet(rig, 1, 0, 0, 0, 0.4);
    // (z is out from the body: + for the left arm, − for the right)
    expect(rig.shoulder[0].rotation.z).toBeGreaterThan(0.35);
    expect(rig.shoulder[1].rotation.z).toBeLessThan(-0.35);
    for (let i = 0; i < 2; i++) {
      expect(rig.knee[i].rotation.x).toBeGreaterThan(0.2);
      expect(rig.knee[i].rotation.x).toBeLessThan(0.6);
      expect(rig.ankle[i].rotation.x).toBeGreaterThan(0.3);
    }
    // the two legs aren't stamped from one mould
    expect(Math.abs(rig.hip[0].rotation.x - rig.hip[1].rotation.x)).toBeGreaterThan(0.1);
  });

  it('flying forward the legs and arms trail behind; dropping, the knees come up', () => {
    const hover = buildRunner();
    const going = buildRunner();
    const dropping = buildRunner();
    poseJet(hover, 1, 0, 0, 0, 0.4);
    poseJet(going, 1, 1, 0, 0, 0.4);
    poseJet(dropping, 1, 0, 0, -9, 0.4);
    for (let i = 0; i < 2; i++) {
      // (+x is back, for a hip and a shoulder)
      expect(going.hip[i].rotation.x).toBeGreaterThan(hover.hip[i].rotation.x + 0.3);
      expect(going.shoulder[i].rotation.x).toBeGreaterThan(hover.shoulder[i].rotation.x + 0.25);
      expect(dropping.knee[i].rotation.x).toBeGreaterThan(hover.knee[i].rotation.x + 0.5);
      expect(dropping.hip[i].rotation.x).toBeLessThan(hover.hip[i].rotation.x - 0.3);
    }
    // the head stays level as the body tips forward
    expect(going.neck.rotation.x).toBeLessThan(-0.3);
  });
});
