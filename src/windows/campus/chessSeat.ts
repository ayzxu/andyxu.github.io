/* chessSeat — whoever's sat at the chess table, posed: breathing and
   thinking as ever, taking the game as it goes (rattled, pleased, beaten,
   a fist up at mate), and, when the move is theirs, leaning in over the
   board with their hand on the piece from the moment it's taken hold of
   to the moment it's set down (chessPlay.ts says where that is). */

import * as THREE from 'three';
import { chessLive } from '../../lib/chessLive';
import { TOP, handAt, squareAt, tablePlay, type Spot, type Timeline } from './chessPlay';
import { reachRig } from './contact';
import { leanSeated, poseSeated, poseTableMood, type Rig, type RunnerAnim } from './runner';
import { CHESS_SEAT, CHESS_TABLE, CHESS_TOP, groundAt } from './world';

/** A point of the table's own space, in the world */
export function tableWorld(l: Spot, out: THREE.Vector3): THREE.Vector3 {
  const t = CHESS_TABLE ?? { x: 0, z: 0, yaw: 0 };
  const c = Math.cos(t.yaw);
  const s = Math.sin(t.yaw);
  return out.set(t.x + l.x * c + l.z * s, groundAt(t.x, t.z) + l.y, t.z - l.x * s + l.z * c);
}

/** How far in over the board a reach to a point of the table (its own
    space) brings whoever's at a seat (`side`: +1 yours, −1 across from you): 0 … 1 */
export function leanFor(l: Spot, side: 1 | -1): number {
  const d = Math.hypot(l.x, l.z - side * CHESS_SEAT);
  return Math.max(0, Math.min(1, (d - 0.42) / 0.6));
}

export type Seated = { rattled: number; pleased: number; won: number; beaten: number };
export const seated = (): Seated => ({ rattled: 0, pleased: 0, won: 0, beaten: 0 });

const hand = { x: 0, y: 0, z: 0, w: 0 };
const at = new THREE.Vector3();

const axis = new THREE.Vector3();
const arm = new THREE.Vector3();
const want = new THREE.Vector3();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const turn = new THREE.Quaternion();
const parentQ = new THREE.Quaternion();

/**
 * An arm that's been put on something (reachRig), turned about the line
 * from its shoulder to its hand so the elbow's up and out rather than
 * hanging: the forearm then comes down onto what the hand's on (a piece
 * taken by its head, from above) instead of up at it from the table.
 * `side`: 1 the left arm, −1 the right; `w`: how much of the turn.
 */
export function elbowUp(rig: Rig, i: number, w: number) {
  if (w <= 0.001) return;
  const shoulder = rig.shoulder[i];
  rig.root.updateMatrixWorld(true);
  shoulder.getWorldPosition(a);
  rig.elbow[i].getWorldPosition(b);
  rig.hands[i].getWorldPosition(c);
  axis.subVectors(c, a);
  if (axis.lengthSq() < 1e-6) return;
  axis.normalize();
  // where the elbow is off that line, and where it would be highest (and a little out to its own side)
  arm.subVectors(b, a).addScaledVector(axis, -arm.subVectors(b, a).dot(axis));
  rig.root.getWorldQuaternion(parentQ);
  want.set(i === 0 ? -0.45 : 0.45, 1, 0).applyQuaternion(parentQ);
  want.addScaledVector(axis, -want.dot(axis));
  if (arm.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
  arm.normalize();
  want.normalize();
  const angle = Math.atan2(axis.dot(c.crossVectors(arm, want)), arm.dot(want)) * w;
  // about that line, in the space the shoulder turns in
  shoulder.parent!.getWorldQuaternion(parentQ);
  axis.applyQuaternion(parentQ.invert());
  shoulder.quaternion.premultiply(turn.setFromAxisAngle(axis, angle));
}

/**
 * Pose `rig` (its root put at the seat's hips, facing the table) for this
 * frame. `who`: you, or whoever you're playing; `think`: 0 … 1, their chin
 * down on their hand. The table must have been stepped this frame.
 */
export function poseAtTable(rig: Rig, anim: RunnerAnim, dt: number, who: 'user' | 'andy', think: number, st: Seated) {
  const moving = tablePlay.anim && tablePlay.mover === who ? tablePlay.anim : null;
  const thinking = moving ? 0 : think;
  poseSeated(rig, anim, dt, 1, thinking);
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
  for (const k of Object.keys(mood) as (keyof Seated)[]) st[k] += (mood[k] - st[k]) * Math.min(1, dt * (moving ? 12 : 4.5));
  poseTableMood(rig, st, anim.time);
  const side = who === 'user' ? 1 : -1;
  if (who === 'user') tablePlay.lean = 0;

  // the move: in over the board, a hand on the piece (whichever is on the piece's side of the board)
  let lean = 0;
  let lefty = false;
  if (moving) {
    handAt(moving, moving.t, hand);
    // (your left is the table's −x; theirs, across from you, its +x)
    const left = Math.max(-1, Math.min(1, (-hand.x * side) / 0.25));
    lefty = leftHanded(moving, side);
    lean = leanFor(hand, side) * hand.w;
    if (who === 'user') tablePlay.lean = lean;
    leanSeated(rig, lean, lefty ? -left : left, lefty);
    // (the eyes on what the hand's doing)
    rig.neck.rotation.y += 0.25 * hand.w * left;
  }
  // their hands, whenever they're not up at something, are on the table by
  // its edge: not hung in the air over it, and not through it
  const busy = [Math.max(thinking, st.rattled, st.pleased, st.beaten), Math.max(st.pleased, st.won, st.beaten)];
  for (let i = 0; i < 2; i++) {
    const w = 1 - busy[i];
    if (w <= 0.001) continue;
    // (each on its own side of the board: the table's −x is your left)
    rest.x = (i === 0 ? -1 : 1) * side * REST_WIDE;
    rest.y = TOP + REST_OVER;
    rest.z = side * (CHESS_TOP - REST_IN);
    rig.root.updateMatrixWorld(true);
    reachRig(rig.shoulder[i], rig.elbow[i], i === 0 ? 1 : -1, -rig.hands[i].position.y, tableWorld(rest, at), w);
  }
  if (!moving) return;
  const i = lefty ? 0 : 1;
  rig.root.updateMatrixWorld(true);
  reachRig(rig.shoulder[i], rig.elbow[i], lefty ? 1 : -1, -rig.hands[i].position.y, tableWorld(hand, at), hand.w);
  elbowUp(rig, i, hand.w);
}

/** Where a hand rests on the table: this far to its own side of the middle, in from the edge, and over the stone (m) */
const REST_WIDE = 0.17;
const REST_IN = 0.09;
const REST_OVER = 0.045;
const rest = { x: 0, y: 0, z: 0 };

const sq = { x: 0, y: 0, z: 0 };
/** Whether a move is made with the left hand: the further of the squares its piece leaves and lands on (the harder reach) is to the mover's left */
export function leftHanded(tl: Timeline, side: 1 | -1): boolean {
  const h = tl.move.hops[0];
  const a = squareAt(h.from, tl.userWhite, { x: 0, y: 0, z: 0 });
  const b = squareAt(h.to, tl.userWhite, sq);
  const far = leanFor(a, side) > leanFor(b, side) ? a : b;
  return -far.x * side > 0.01;
}
