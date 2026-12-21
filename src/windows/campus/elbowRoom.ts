/* elbowRoom — where a few people can stop for a chat without being in the
   middle of something: not on a pitch or a court, not on somebody's picnic
   blanket or yoga mats or between two people throwing a football, not in
   among a busker's crowd, nor leaning over the chess table. crowdSim.ts sets
   its groups down by it (it can't look itself: everyone out on the lawns is
   made of its people). */

import { lifeSpots } from './campusLife';
import { inPatch, taken } from './lawn';
import { pitchLocal } from './pitches';
import { buskSpots } from './busking';
import { CHESS_TABLE, PITCHES } from './world';

/** Clear of a busker, and whoever's stood round listening (m) */
const BUSK_CLEAR = 6;
/** Clear of the chess table and its seats (m) */
const CHESS_CLEAR = 2.5;

/** Whether a group `r` metres across the middle has room at (x, z) */
export function roomToChat(x: number, z: number, r: number): boolean {
  // (worked out on first asking: the games' courts, then the people on the grass)
  lifeSpots();
  if (taken.some((p) => inPatch(p, x, z, r + 1))) return false;
  for (const p of PITCHES) {
    const [u, v] = pitchLocal(p, x, z);
    if (Math.abs(u) < p.len / 2 + p.run[0] + r && Math.abs(v) < p.wid / 2 + p.run[1] + r) return false;
  }
  if (buskSpots().some((s) => Math.hypot(s.x - x, s.z - z) < BUSK_CLEAR + r)) return false;
  return !(CHESS_TABLE && Math.hypot(CHESS_TABLE.x - x, CHESS_TABLE.z - z) < CHESS_CLEAR + r);
}
