/* Whoever moves at the chess table has their hand on the piece: on any
   square of the board, from either seat. */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { chessLive, publishChess, START_POSITION } from '../../../lib/chessLive';
import { handAt, resetTable, squareAt, stepTable, tablePlay, timelineOf, TOP, type TableMove } from '../chessPlay';
import { leanFor, leftHanded, poseAtTable, seated, tableWorld } from '../chessSeat';
import { buildRunner, SEAT_HIPS } from '../runner';
import { CHESS_SEAT, CHESS_TABLE, CHESS_TOP, groundAt } from '../world';

const table = CHESS_TABLE!;
const DT = 1 / 60;

/** A rig at a seat, as the scene puts it: yours (+1) or the one across (−1) */
function sit(side: 1 | -1) {
  const rig = buildRunner();
  const x = table.x + Math.sin(table.yaw) * CHESS_SEAT * side;
  const z = table.z + Math.cos(table.yaw) * CHESS_SEAT * side;
  rig.root.position.set(x, groundAt(x, z) + SEAT_HIPS, z);
  rig.root.rotation.set(0, table.yaw + (side === 1 ? Math.PI : 0), 0);
  return rig;
}

describe('a move at the chess table', () => {
  it('has the mover\'s hand on the piece wherever it is: all 64 squares, from both seats, taken hold of and set down', () => {
    const v = new THREE.Vector3();
    const want = new THREE.Vector3();
    for (const side of [1, -1] as const) {
      const who = side === 1 ? 'user' : 'andy';
      const rig = sit(side);
      const anim = { phase: 0, time: 0, air: 0, bank: 0 };
      let worst = 0;
      let worstAt = '';
      for (let from = 0; from < 64; from++) {
        // a queen from here to the square opposite: every square is somebody's start and end
        const move: TableMove = { white: true, hops: [{ piece: 'Q', from, to: 63 - from }], captured: null, promote: null };
        const tl = timelineOf(move, true);
        tablePlay.anim = { ...tl, t: 0, sounded: false };
        tablePlay.mover = who;
        for (const t of [tl.grips[0].grasp, (tl.grips[0].grasp + tl.grips[0].land) / 2, tl.grips[0].land]) {
          tablePlay.anim.t = t;
          poseAtTable(rig, anim, DT, who, 0, seated());
          rig.root.updateMatrixWorld(true);
          const h = handAt(tl, t);
          expect(h.w).toBe(1);
          tableWorld(h, want);
          const off = rig.hands[leftHanded(tl, side) ? 0 : 1].getWorldPosition(v).distanceTo(want);
          if (off > worst) {
            worst = off;
            worstAt = `${who} ${from} at ${t.toFixed(2)}`;
          }
          // and nothing of them is in the table: it's stone
          const top = groundAt(table.x, table.z) + TOP;
          const over = (o: THREE.Object3D) => Math.hypot(o.getWorldPosition(v).x - table.x, v.z - table.z) < CHESS_TOP + 0.02;
          const what = `${who} ${from} at ${t.toFixed(2)}`;
          for (const i of [0, 1]) {
            // arms: elbows and hands over it are above it (a forearm's thickness)
            if (over(rig.elbow[i])) expect(rig.elbow[i].getWorldPosition(v).y, `${what} elbow ${i}`).toBeGreaterThan(top + 0.02);
            if (over(rig.hands[i])) expect(rig.hands[i].getWorldPosition(v).y, `${what} hand ${i}`).toBeGreaterThan(top + 0.02);
            // legs: knees under it are under it (the top's 7 cm thick, a knee half as much again)
            if (over(rig.knee[i])) expect(rig.knee[i].getWorldPosition(v).y, `${what} knee ${i}`).toBeLessThan(top - 0.07 - 0.05);
            // hips: never over it at all
            expect(over(rig.hip[i]), `${what} hip ${i}`).toBe(false);
          }
          // the chest and the head, leant in over it, clear it
          if (over(rig.spine)) expect(rig.spine.getWorldPosition(v).y, `${what} spine`).toBeGreaterThan(top + 0.1);
          if (over(rig.neck)) expect(rig.neck.getWorldPosition(v).y, `${what} neck`).toBeGreaterThan(top + 0.14);
          // the palm's over the piece's head, not in it
          expect(want.y - top, what).toBeGreaterThan(0.071 * 1.2);
        }
      }
      tablePlay.anim = null;
      tablePlay.mover = null;
      // (the middle of the hand, a palm's 3 cm of flesh off the point it holds)
      expect(worst, worstAt).toBeLessThan(0.045);
      rig.dispose();
    }
  });

  it('sat there between moves, thinking, pleased, rattled, beaten or winning, nothing of them is in the table either', () => {
    const v = new THREE.Vector3();
    const top = groundAt(table.x, table.z) + TOP;
    const over = (o: THREE.Object3D) => Math.hypot(o.getWorldPosition(v).x - table.x, v.z - table.z) < CHESS_TOP + 0.02;
    for (const side of [1, -1] as const) {
      const who = side === 1 ? 'user' : 'andy';
      const rig = sit(side);
      const anim = { phase: 0, time: 0, air: 0, bank: 0 };
      const moods = [seated(), { ...seated(), rattled: 1 }, { ...seated(), pleased: 1 }, { ...seated(), won: 1 }, { ...seated(), beaten: 1 }];
      for (const think of [0, 1]) {
        for (const mood of moods) {
          // (held: the mood's own weights, not eased toward anything)
          for (let k = 0; k < 3; k++) poseAtTable(rig, anim, 0, who, think, { ...mood });
          const st = { ...mood };
          poseAtTable(rig, anim, 0, who, think, st);
          rig.root.updateMatrixWorld(true);
          const what = `${who} think ${think} ${JSON.stringify(mood)}`;
          for (const i of [0, 1]) {
            if (over(rig.hands[i])) expect(rig.hands[i].getWorldPosition(v).y, `${what} hand ${i}`).toBeGreaterThan(top + 0.02);
            if (over(rig.elbow[i])) expect(rig.elbow[i].getWorldPosition(v).y, `${what} elbow ${i}`).toBeGreaterThan(top + 0.02);
            // the forearm between them, too: its middle
            const e = rig.elbow[i].getWorldPosition(new THREE.Vector3());
            const mid = rig.hands[i].getWorldPosition(new THREE.Vector3()).add(e).multiplyScalar(0.5);
            if (Math.hypot(mid.x - table.x, mid.z - table.z) < CHESS_TOP) expect(mid.y, `${what} forearm ${i}`).toBeGreaterThan(top + 0.02);
            expect(over(rig.hip[i]), `${what} hip ${i}`).toBe(false);
          }
        }
      }
      // hands at rest are on the table: a palm's thickness over the stone, not hung in the air
      poseAtTable(rig, anim, 0, who, 0, seated());
      rig.root.updateMatrixWorld(true);
      for (const i of [0, 1]) {
        expect(over(rig.hands[i])).toBe(true);
        expect(rig.hands[i].getWorldPosition(v).y - top).toBeLessThan(0.08);
      }
      rig.dispose();
    }
  });

  it('leans in only as far as the piece is away: sat back for the near rank, up off the seat for the far one', () => {
    const near = squareAt(60, true);
    const far = squareAt(4, true);
    expect(leanFor(near, 1)).toBeLessThan(0.45);
    expect(leanFor(far, 1)).toBeGreaterThan(0.9);
    // and the other way round from across the table
    expect(leanFor(near, -1)).toBeGreaterThan(0.9);
    expect(leanFor(far, -1)).toBeLessThan(0.45);
    const rig = sit(1);
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const hips = (to: number) => {
      const move: TableMove = { white: true, hops: [{ piece: 'P', from: to, to }], captured: null, promote: null };
      const tl = timelineOf(move, true);
      tablePlay.anim = { ...tl, t: tl.grips[0].grasp, sounded: false };
      tablePlay.mover = 'user';
      poseAtTable(rig, anim, DT, 'user', 0, seated());
      rig.root.updateMatrixWorld(true);
      const p = rig.pelvis.getWorldPosition(new THREE.Vector3());
      const feet = rig.ankle.map((a) => a.getWorldPosition(new THREE.Vector3()));
      return { y: p.y, feet };
    };
    const sat = hips(60);
    const up = hips(4);
    expect(up.y).toBeGreaterThan(sat.y + 0.15);
    // the feet stay where they were, on the ground
    for (let i = 0; i < 2; i++) expect(up.feet[i].distanceTo(sat.feet[i])).toBeLessThan(0.06);
    tablePlay.anim = null;
    tablePlay.mover = null;
    rig.dispose();
  });

  it('is the table\'s own space put in the world: the board\'s middle over the table, a table top high', () => {
    const c = tableWorld({ x: 0, y: TOP, z: 0 }, new THREE.Vector3());
    expect(c.x).toBeCloseTo(table.x, 9);
    expect(c.z).toBeCloseTo(table.z, 9);
    expect(c.y).toBeCloseTo(groundAt(table.x, table.z) + TOP, 9);
    // your side of the board is toward your seat
    const mine = tableWorld({ x: 0, y: TOP, z: 0.2 }, new THREE.Vector3());
    const seat = { x: table.x + Math.sin(table.yaw) * CHESS_SEAT, z: table.z + Math.cos(table.yaw) * CHESS_SEAT };
    expect(Math.hypot(mine.x - seat.x, mine.z - seat.z)).toBeLessThan(Math.hypot(c.x - seat.x, c.z - seat.z));
    // (and nothing left over for the next test)
    publishChess(START_POSITION, 'white');
    resetTable();
    stepTable(1, DT, false);
    expect(chessLive.fen).toBe(START_POSITION);
  });
});
