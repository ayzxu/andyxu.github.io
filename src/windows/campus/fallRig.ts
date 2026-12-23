/* fallRig — your body, handed over to being a ragdoll and back.

   When you're thrown off something, the rig's still as it was last drawn on
   it: that's read off it, joint by joint, for the ragdoll to start from
   (ragdoll.ts), so there's no jump from riding to falling. While you're
   tumbling the rig's hung from wherever the ragdoll's hips are, every joint
   turned as it has it; and getting up, it's part of one and part of the
   other. */

import * as THREE from 'three';
import { PARTS, Part, stance, type Build, type Stance } from './ragdoll';
import type { Rig } from './runner';

/** The rig's joints in the ragdoll's order (the hips are the whole rig's) */
const jointsOf = (rig: Rig): (THREE.Object3D | null)[] => [null, rig.spine, rig.neck, rig.hip[0], rig.hip[1], rig.knee[0], rig.knee[1], rig.ankle[0], rig.ankle[1], rig.shoulder[0], rig.shoulder[1], rig.elbow[0], rig.elbow[1]];

/** How high the body's middle is over its soles, stood (runner.ts's HIP_Y) */
const MIDDLE = 0.95;

/** The rig's measurements (they change with the figure it's fitted to) */
export function buildOfRig(rig: Rig): Build {
  const hip = rig.hip[0].position;
  const sh = rig.shoulder[0].position;
  const up = MIDDLE + rig.spine.position.y;
  return {
    hip: [Math.abs(hip.x), MIDDLE + hip.y, hip.z],
    thigh: -rig.knee[0].position.y,
    shin: -rig.ankle[0].position.y,
    waist: rig.spine.position.y - hip.y,
    shoulder: [Math.abs(sh.x), up + sh.y, sh.z],
    upper: -rig.elbow[0].position.y,
    fore: Math.max(0.2, -rig.hands[0].position.y - 0.07),
    neck: [0, up + rig.neck.position.y, rig.neck.position.z],
  };
}

const q = new THREE.Quaternion();
const hips = new THREE.Quaternion();
const v = new THREE.Vector3();
const place = new THREE.Vector3();

/** How the rig's held, as it was last drawn */
export function stanceOfRig(rig: Rig): Stance {
  const out = stance();
  // (the pelvis turns under the trunk, and the legs with it: the hips are its)
  hips.copy(rig.root.quaternion).multiply(rig.body.quaternion).multiply(rig.pelvis.quaternion);
  hips.toArray(out.turns, 0);
  place.copy(rig.body.position).applyQuaternion(rig.root.quaternion).add(rig.root.position);
  place.add(v.set(0, rig.hip[0].position.y, rig.hip[0].position.z).applyQuaternion(hips));
  out.x = place.x;
  out.y = place.y;
  out.z = place.z;
  const joints = jointsOf(rig);
  for (let i = 1; i < PARTS; i++) {
    q.copy(joints[i]!.quaternion);
    if (i === Part.Chest) q.premultiply(rig.pelvis.quaternion.clone().invert());
    q.toArray(out.turns, i * 4);
  }
  return out;
}

/**
 * The rig as the ragdoll has it, `k` of the way from however it's posed now
 * (1 all the way). It's left hung from its hips: the root's where they are.
 */
export function lieRig(rig: Rig, now: Stance, k: number) {
  if (k <= 0) return;
  const joints = jointsOf(rig);
  for (let i = 1; i < PARTS; i++) joints[i]!.quaternion.slerp(q.fromArray(now.turns, i * 4), k);
  rig.pelvis.quaternion.slerp(q.identity(), k);
  rig.body.position.x *= 1 - k;
  rig.body.position.y *= 1 - k;
  rig.body.position.z *= 1 - k;
  hips.fromArray(now.turns, 0);
  place.set(now.x, now.y, now.z).sub(v.set(0, rig.hip[0].position.y, rig.hip[0].position.z).applyQuaternion(hips));
  rig.root.position.lerp(place, k);
  rig.root.quaternion.slerp(hips, k);
}

/**
 * Half way from the heap to getting up, a foot or a hand can cut through the
 * ground on its way round: the whole of you's lifted by as much as the worst
 * of them would be in it. Leaves the rig's places worked out.
 */
export function keepOut(rig: Rig, floor: (x: number, z: number, y: number) => number) {
  rig.root.updateMatrixWorld(true);
  let deep = 0;
  for (let i = 0; i < 2; i++) {
    for (const [o, thick] of [[rig.ankle[i], 0.02], [rig.knee[i], 0.02], [rig.hands[i], 0], [rig.elbow[i], 0]] as const) {
      v.setFromMatrixPosition(o.matrixWorld);
      deep = Math.max(deep, floor(v.x, v.z, v.y) + thick - v.y);
    }
  }
  // (more than this isn't ground they're cutting through, it's a step beside them)
  if (deep <= 0 || deep > 0.35) return;
  rig.root.position.y += deep;
  rig.root.updateMatrixWorld(true);
}
