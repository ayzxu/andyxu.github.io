import { describe, expect, it } from 'vitest';
import { ACTIVITIES, activityFor, hoopsCourt, kickField, tennisCourt } from '../activities';
import { CHESS_TABLE, FENCE_CENTRE, LANDMARKS, isFree } from '../world';
import { courtNear, JOIN_RANGE } from '../hoopsGame';
import { tennisCourtNear } from '../tennisGame';
import { JOIN_RANGE_VOLLEY } from '../volleyGame';
import { inPatch, lawnCourts, SPIKE } from '../lawn';
import { fieldAt } from '../kicking';
import { onTrack } from '../toppleGame';
import { nearWheel } from '../ferris';
import { ENCLOSURES } from '../venues';
import { pitchLocal } from '../pitches';

const at = (id: string) => {
  const v = activityFor(id)!.arrive();
  expect(v, id).not.toBeNull();
  return v!;
};

describe('Go to… for the things to do', () => {
  it('has somewhere clear to stand for every one of them', () => {
    for (const a of ACTIVITIES) {
      const v = a.arrive();
      expect(v, a.label).not.toBeNull();
      expect(isFree(v!.x, v!.z), a.label).toBe(true);
      expect(Number.isFinite(v!.yaw + v!.pitch), a.label).toBe(true);
    }
  });

  it("doesn't share a name with a landmark, or with another", () => {
    const names = [...LANDMARKS.map((l) => l.n), ...ACTIVITIES.map((a) => a.id)];
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(ACTIVITIES.map((a) => a.label)).size).toBe(ACTIVITIES.length);
  });

  it('sets you down where each one can be started', () => {
    const hoops = at('__hoops');
    expect(courtNear(hoops.x, hoops.z)?.court).toBe(hoopsCourt());
    expect(JOIN_RANGE).toBeGreaterThan(0);

    const tennis = at('__tennis');
    expect(tennisCourtNear(tennis.x, tennis.z)).toBe(tennisCourt());
    // (inside the fence round the courts, not looking in through it)
    const cage = ENCLOSURES.find((e) => {
      const [u, v] = pitchLocal(e, tennisCourt()!.x, tennisCourt()!.z);
      return Math.abs(u) < e.hu && Math.abs(v) < e.hv;
    });
    if (cage) {
      const [u, v] = pitchLocal(cage, tennis.x, tennis.z);
      expect(Math.abs(u)).toBeLessThan(cage.hu);
      expect(Math.abs(v)).toBeLessThan(cage.hv);
    }

    const volley = at('__volley');
    expect(inPatch(lawnCourts().volley!, volley.x, volley.z, JOIN_RANGE_VOLLEY)).toBe(true);

    const spike = at('__spike');
    const net = lawnCourts().spike!;
    expect(Math.hypot(spike.x - net.x, spike.z - net.z)).toBeLessThan(SPIKE.room + 8);

    const kick = at('__kick');
    expect(fieldAt(kick.x, kick.z)).toBe(kickField());

    const topple = at('__topple');
    expect(onTrack(topple.x, topple.z)).toBe(true);

    const ferris = at('__ferris');
    expect(nearWheel(ferris.x, ferris.z)).toBe(true);

    const fence = at('__fence');
    expect(Math.hypot(fence.x - FENCE_CENTRE![0], fence.z - FENCE_CENTRE![1])).toBeLessThan(16);

    const chess = at('__chess');
    expect(Math.hypot(chess.x - CHESS_TABLE!.x, chess.z - CHESS_TABLE!.z)).toBeLessThan(2.8);
  });
});
