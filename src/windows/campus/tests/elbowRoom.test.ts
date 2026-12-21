import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { people, populate } from '../crowdSim';
import { roomToChat } from '../elbowRoom';
import { lifeSpots } from '../campusLife';
import { buskSpots } from '../busking';
import { inPatch, lawnCourts } from '../lawn';
import { pitchLocal } from '../pitches';
import { CHESS_TABLE, PITCHES, floorAt, groundAt } from '../world';
import { mulberry } from './seeded';

const real = Math.random;
beforeEach(() => {
  Math.random = mulberry(7);
});
afterAll(() => {
  Math.random = real;
  people.length = 0;
});

const groups = () => people.filter((w) => w.kind === 'stand' || w.kind === 'sit');

describe('where people stop to chat', () => {
  it("isn't in the middle of anything", () => {
    for (const s of lifeSpots()) expect(roomToChat(s.x, s.z, 1.2), s.kind).toBe(false);
    for (const p of PITCHES) expect(roomToChat(p.x, p.z, 1.2), p.kind).toBe(false);
    for (const s of buskSpots()) expect(roomToChat(s.x + 2, s.z, 1.2), s.kind).toBe(false);
    expect(roomToChat(lawnCourts().volley!.x, lawnCourts().volley!.z, 1.2)).toBe(false);
    if (CHESS_TABLE) expect(roomToChat(CHESS_TABLE.x + 1, CHESS_TABLE.z, 1.2)).toBe(false);
  });

  it('is where the crowd puts them, and there are still plenty', () => {
    for (let turn = 0; turn < 3; turn++) {
      populate(0, -14, -4, roomToChat);
      const all = groups();
      expect(all.length).toBeGreaterThan(30);
      for (const w of all) {
        for (const s of lifeSpots()) expect(inPatch(s, w.x, w.z), s.kind).toBe(false);
        for (const p of PITCHES) {
          const [u, v] = pitchLocal(p, w.x, w.z);
          expect(Math.abs(u) < p.len / 2 && Math.abs(v) < p.wid / 2, p.kind).toBe(false);
        }
        // on the ground, not in a bench or on a step
        expect(floorAt(w.x, w.z).y - groundAt(w.x, w.z)).toBeLessThan(0.05);
      }
    }
  });

  it("doesn't put one group on top of another", () => {
    populate(0, -14, -4, roomToChat);
    const all = groups();
    for (const [i, a] of all.entries()) {
      for (const b of all.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.35);
    }
  });
});
