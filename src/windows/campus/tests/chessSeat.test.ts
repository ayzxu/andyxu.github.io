/* Whoever's sat at the chess table is out of the table: it's stone. */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TOP } from '../chessPlay';
import { poseAtTable, seated } from '../chessSeat';
import { buildRunner, SEAT_HIPS } from '../runner';
import { CHESS_SEAT, CHESS_TABLE, CHESS_TOP, groundAt } from '../world';

const table = CHESS_TABLE!;

/** A rig at a seat, as the scene puts it: yours (+1) or the one across (−1) */
function sit(side: 1 | -1) {
  const rig = buildRunner();
  const x = table.x + Math.sin(table.yaw) * CHESS_SEAT * side;
  const z = table.z + Math.cos(table.yaw) * CHESS_SEAT * side;
  rig.root.position.set(x, groundAt(x, z) + SEAT_HIPS, z);
  rig.root.rotation.set(0, table.yaw + (side === 1 ? Math.PI : 0), 0);
  return rig;
}

describe('sat at the chess table', () => {
  it('thinking, pleased, rattled, beaten or winning, nothing of them is in the table top', () => {
    const v = new THREE.Vector3();
    const top = groundAt(table.x, table.z) + TOP;
    /** over the table top, and neither clear above it nor clear below its 7 cm of stone */
    const inStone = (p: THREE.Vector3) => Math.hypot(p.x - table.x, p.z - table.z) < CHESS_TOP + 0.02 && p.y < top + 0.02 && p.y > top - 0.07 - 0.03;
    for (const side of [1, -1] as const) {
      const who = side === 1 ? 'user' : 'andy';
      const rig = sit(side);
      const anim = { phase: 0, time: 0, air: 0, bank: 0 };
      const moods = [seated(), { ...seated(), rattled: 1 }, { ...seated(), pleased: 1 }, { ...seated(), won: 1 }, { ...seated(), beaten: 1 }];
      for (const think of [0, 1]) {
        for (const mood of moods) {
          poseAtTable(rig, anim, 0, who, think, { ...mood });
          rig.root.updateMatrixWorld(true);
          const what = `${who} think ${think} ${JSON.stringify(mood)}`;
          for (const i of [0, 1]) {
            const hand = rig.hands[i].getWorldPosition(new THREE.Vector3());
            const elbow = rig.elbow[i].getWorldPosition(new THREE.Vector3());
            expect(inStone(hand), `${what} hand ${i}`).toBe(false);
            expect(inStone(elbow), `${what} elbow ${i}`).toBe(false);
            // the forearm between them, too: along its length
            for (const k of [0.25, 0.5, 0.75]) expect(inStone(v.copy(elbow).lerp(hand, k)), `${what} forearm ${i} at ${k}`).toBe(false);
            expect(inStone(rig.knee[i].getWorldPosition(v)), `${what} knee ${i}`).toBe(false);
            expect(Math.hypot(rig.hip[i].getWorldPosition(v).x - table.x, v.z - table.z), `${what} hip ${i}`).toBeGreaterThan(CHESS_TOP + 0.08);
          }
        }
      }
      // at rest, their hands are in their lap: on the thigh, clear of the table's edge
      poseAtTable(rig, anim, 0, who, 0, seated());
      rig.root.updateMatrixWorld(true);
      for (const i of [0, 1]) {
        const knee = rig.knee[i].getWorldPosition(new THREE.Vector3());
        const hip = rig.hip[i].getWorldPosition(new THREE.Vector3());
        const hand = rig.hands[i].getWorldPosition(v);
        expect(hand.distanceTo(hip.clone().lerp(knee, 0.58))).toBeLessThan(0.13);
        expect(hand.y).toBeGreaterThan(knee.y + 0.03);
        expect(Math.hypot(hand.x - table.x, hand.z - table.z)).toBeGreaterThan(CHESS_TOP);
      }
      rig.dispose();
    }
  });
});
