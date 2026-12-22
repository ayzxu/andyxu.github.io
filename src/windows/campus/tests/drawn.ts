/* Where a person's hands, racket and feet are as Crowd.tsx draws them (the
   simple figure, made of parts): posed by crowdPose.ts exactly as the
   scene poses them, then put together joint by joint the way the scene
   does. For the contact tests: how far a ball is from what's meant to be
   touching it. */
import * as THREE from 'three';
import type { Person } from '../crowdSim';
import { FORE, HIP, SHIN, SHOULDER, THIGH, UPPER, finishPlayer, limb, poseOf, type Limb, type Pose } from '../crowdPose';
import { RACKET_REACH, SIMPLE_LEGS, WAIST } from '../contact';
import type { Arms } from '../npcMotion';

/** The palm past the wrist (as npcMotion's reach counts it) */
const PALM = 0.07;

const blankPose = (): Pose => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });

export type Drawn = {
  /** the middle of the head */
  head: THREE.Vector3;
  /** the left and right palms, the right hand's racket face (its middle,
      and its frame, to measure against the face itself) */
  palm: [THREE.Vector3, THREE.Vector3];
  elbow: [THREE.Vector3, THREE.Vector3];
  face: THREE.Vector3;
  hand: [THREE.Matrix4, THREE.Matrix4];
  /** each foot's frame (at the ankle, the shoe along +z) */
  foot: [THREE.Matrix4, THREE.Matrix4];
  pose: Pose;
};

const e = new THREE.Euler();
const j = new THREE.Matrix4();
const q = new THREE.Quaternion();

function joint(out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  e.set(rx, ry, rz, 'XYZ');
  j.makeRotationFromEuler(e).setPosition(x, y, z);
  return out.multiplyMatrices(parent, j);
}

/**
 * `w` as drawn this frame: posed (poseOf at game time `t`, then the
 * player's finishing touches, `dt` on from the last), and its parts put
 * where the scene puts them. Call once a frame (after stepHoopers'
 * tickMotion), as the scene does.
 */
export function drawn(w: Person, t: number, dt: number): Drawn {
  const pose = poseOf(w, t, blankPose());
  const size = w.look.size;
  const arms: Arms = { sx: SHOULDER[0] * (0.85 + 0.15 * w.look.girth), sy: SHOULDER[1], sz: 0, upper: UPPER, fore: FORE };
  const at = { gx: 0, gz: 0 };
  if (w.play) finishPlayer(w, pose, dt, size, arms, SIMPLE_LEGS, at);
  const f = w.fall * w.fall * (3 - 2 * w.fall);
  e.set(pose.lean - f * w.fallBack * (Math.PI / 2), w.yaw + w.spin, pose.roll ?? 0, 'YXZ');
  q.setFromEuler(e);
  const base = new THREE.Matrix4().compose(new THREE.Vector3(w.x + at.gx, w.y + w.hop + (pose.lift * (1 - f) + 0.12 * f) * size, w.z + at.gz), q, new THREE.Vector3(size, size, size));
  // (the trunk, bent and turned on the hips: the volleyball's)
  e.set(pose.bend ?? 0, pose.twist ?? 0, pose.side ?? 0, 'YXZ');
  const trunk = base
    .clone()
    .multiply(new THREE.Matrix4().makeRotationFromEuler(e).setPosition(0, HIP[1] + WAIST, 0))
    .multiply(new THREE.Matrix4().makeTranslation(0, -HIP[1] - WAIST, 0));
  const out: Drawn = {
    head: new THREE.Vector3(0, 1.6, 0.02).applyMatrix4(trunk),
    palm: [new THREE.Vector3(), new THREE.Vector3()],
    elbow: [new THREE.Vector3(), new THREE.Vector3()],
    face: new THREE.Vector3(),
    hand: [new THREE.Matrix4(), new THREE.Matrix4()],
    foot: [new THREE.Matrix4(), new THREE.Matrix4()],
    pose,
  };
  const a = new THREE.Matrix4();
  const b = new THREE.Matrix4();
  for (let side = 0; side < 2; side++) {
    const l: Limb = side ? pose.armR : pose.armL;
    joint(a, trunk, side ? -arms.sx : arms.sx, SHOULDER[1], 0, l.rx, 0, l.rz);
    joint(b, a, 0, -UPPER, 0, l.bend, 0, l.end);
    out.elbow[side].setFromMatrixPosition(b);
    joint(out.hand[side], b, 0, -FORE, 0, 0, 0, 0);
    out.palm[side].set(0, -PALM, 0).applyMatrix4(out.hand[side]);
  }
  out.face.set(0, -PALM - RACKET_REACH, 0).applyMatrix4(out.hand[1]);
  for (let side = 0; side < 2; side++) {
    const l: Limb = side ? pose.legR : pose.legL;
    joint(a, base, side ? -HIP[0] : HIP[0], HIP[1], 0, l.rx, 0, l.rz);
    joint(b, a, 0, -THIGH, 0, l.bend, 0, 0);
    joint(out.foot[side], b, 0, -SHIN, 0, l.end, 0, 0);
  }
  return out;
}

const tmp = new THREE.Vector3();
const inv = new THREE.Matrix4();

/** How far a ball (centre c, radius r) is off a palm: 0 just touching (less than 0 pressed into it) */
export const palmGap = (d: Drawn, side: 0 | 1, c: THREE.Vector3, r: number) => d.palm[side].distanceTo(c) - r;

/** How far a ball is off the racket's strings (the face, an oval 0.21 × 0.27 m) */
export function faceGap(d: Drawn, c: THREE.Vector3, r: number): number {
  // into the hand's frame (scaled with the figure: measured back in metres)
  const s = new THREE.Vector3().setFromMatrixScale(d.hand[1]).x;
  tmp.copy(c).applyMatrix4(inv.copy(d.hand[1]).invert());
  // the face lies in the hand's y–z plane, its middle PALM + RACKET_REACH down
  const y = tmp.y + PALM + RACKET_REACH;
  const z = tmp.z;
  const ry = 0.137;
  const rz = 0.105;
  const k = Math.hypot(y / ry, z / rz);
  const cy = k > 1 ? y / k : y;
  const cz = k > 1 ? z / k : z;
  return Math.hypot(tmp.x, y - cy, z - cz) * s - r;
}

/** How far a ball is off a shoe (a box 0.1 × 0.075 × 0.26 m, as Crowd.tsx's) */
export function footGap(d: Drawn, side: 0 | 1, c: THREE.Vector3, r: number): number {
  const s = new THREE.Vector3().setFromMatrixScale(d.foot[side]).x;
  tmp.copy(c).applyMatrix4(inv.copy(d.foot[side]).invert());
  const dx = Math.max(0, Math.abs(tmp.x) - 0.05);
  const dy = Math.max(0, Math.abs(tmp.y + 0.028) - 0.0375);
  const dz = Math.max(0, Math.abs(tmp.z - 0.05) - 0.13);
  return Math.hypot(dx, dy, dz) * s - r;
}

/** How far a ball is off the nearer forearm (elbow to wrist, 4 cm thick) */
export function forearmGap(d: Drawn, c: THREE.Vector3, r: number): number {
  let best = Infinity;
  const seg = new THREE.Line3();
  const near = new THREE.Vector3();
  for (const side of [0, 1] as const) {
    seg.set(d.elbow[side], new THREE.Vector3().setFromMatrixPosition(d.hand[side]));
    seg.closestPointToPoint(c, true, near);
    best = Math.min(best, near.distanceTo(c) - r - 0.042);
  }
  return best;
}
