/* chessSeat — whoever's sat at the chess table, posed: breathing and
   thinking as ever, their hands on their thighs between
   times, and taking the game as it goes (rattled, pleased, beaten, a fist
   up at mate). The pieces move themselves (chessPlay.ts): seen from
   overhead, a hand over the board is only in the way. */

import * as THREE from 'three';
import { chessLive } from '../../lib/chessLive';
import { tablePlay } from './chessPlay';
import { reachRig } from './contact';
import { poseSeated, poseTableMood, type Rig, type RunnerAnim } from './runner';

export type Seated = { rattled: number; pleased: number; won: number; beaten: number };
export const seated = (): Seated => ({ rattled: 0, pleased: 0, won: 0, beaten: 0 });

const at = new THREE.Vector3();
const knee = new THREE.Vector3();

/**
 * Pose `rig` (its root put at the seat's hips, facing the table) for this
 * frame. `who`: you, or whoever you're playing; `think`: 0 … 1, their chin
 * down on their hand. The table must have been stepped this frame.
 */
export function poseAtTable(rig: Rig, anim: RunnerAnim, dt: number, who: 'user' | 'andy', think: number, st: Seated) {
  poseSeated(rig, anim, dt, 1, think);
  // how they're taking it
  const s = chessLive.state;
  const lost = s.over !== null && s.over !== 'draw' && s.over !== who;
  const won = s.over === who;
  // (not till the piece is down: nobody throws their arms up at a move in the air)
  const settled = !tablePlay.anim && tablePlay.since > 0.5;
  const mood: Seated = {
    rattled: who === 'andy' && !s.over && settled && (s.mood === 'sweating' || s.mood === 'oops') ? 1 : 0,
    pleased: who === 'andy' && !s.over && settled && s.mood === 'smug' ? 1 : 0,
    won: won && settled && tablePlay.since < 4.5 ? 1 : 0,
    beaten: lost && settled ? 1 : 0,
  };
  for (const k of Object.keys(mood) as (keyof Seated)[]) st[k] += (mood[k] - st[k]) * Math.min(1, dt * 4.5);
  poseTableMood(rig, st, anim.time);
  // their hands, whenever they're not up at something, are in their lap:
  // clear of the table's edge, not through it
  const busy = [Math.max(think, st.rattled, st.pleased, st.beaten), Math.max(st.pleased, st.won, st.beaten)];
  for (let i = 0; i < 2; i++) {
    const w = 1 - busy[i];
    if (w <= 0.001) continue;
    rig.root.updateMatrixWorld(true);
    // (on the thigh, short of the knee: the knee's under the table's edge)
    rig.hip[i].getWorldPosition(at).lerp(rig.knee[i].getWorldPosition(knee), 0.58);
    at.y += KNEE_OVER;
    reachRig(rig.shoulder[i], rig.elbow[i], i === 0 ? 1 : -1, -rig.hands[i].position.y, at, w);
  }
}

/** How far over a thigh the palm resting on it is (m) */
const KNEE_OVER = 0.075;
