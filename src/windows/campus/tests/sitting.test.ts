import { describe, expect, it } from 'vitest';
import { blank } from '../crowdSim';
import { HIP, SHIN, THIGH, limb, poseOf, type Pose } from '../crowdPose';

const blankPose = (): Pose => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });

/** The figures' legs differ: this simple one's, a tall one's, a short one's */
const SIZES = [
  { hip: HIP[1], thigh: THIGH, shin: SHIN },
  { hip: 0.99, thigh: 0.455, shin: 0.455 },
  { hip: 0.87, thigh: 0.4, shin: 0.4 },
];

describe('sitting on the ground', () => {
  it('has both feet on it, not in it, however they sit and whatever their size', () => {
    for (const size of SIZES)
      for (let k = 0; k < 26; k++) {
        const w = blank('sit');
        w.seed = (k + 0.5) / 26;
        const out = poseOf(w, k * 0.7, blankPose(), size.hip, size);
        const hips = out.lift + size.hip * Math.cos(out.lean);
        const ankle = size.hip - size.thigh - size.shin;
        for (const leg of [out.legL, out.legR]) {
          const at = leg.rx + out.lean;
          const y = hips - size.thigh * Math.cos(at) - size.shin * Math.cos(at + leg.bend);
          expect(y, 'ankle').toBeGreaterThan(ankle - 1e-6);
          expect(y, 'ankle').toBeLessThan(ankle + 0.06);
          // (the toes above the heel, or level with it: never pointed into the grass)
          expect(at + leg.bend + leg.end, 'toes').toBeLessThan(0.01);
        }
      }
  });

  it('stays sat, looking about, while it waves', async () => {
    const { Act } = await import('../crowdSim');
    const w = blank('sit');
    const sat = poseOf(w, 1, blankPose());
    w.react = Act.Wave;
    const waving = poseOf(w, 1, blankPose());
    expect(waving.lift).toBeCloseTo(sat.lift, 6);
    expect(waving.legL.rx).toBeCloseTo(sat.legL.rx, 6);
    expect(waving.turn).toBeCloseTo(sat.turn, 6);
    expect(waving.armR.rz).toBeLessThan(-1);
  });
});
