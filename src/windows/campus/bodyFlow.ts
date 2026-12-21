/* bodyFlow — your body, from one thing you're doing into the next.

   What you're doing has a pose of its own, worked out afresh each frame:
   walking, sat on a ride, getting on it, sat at the chess table, thrown off
   and picking yourself up. None of them knows about the others, so going
   from one to the next used to be a jump cut of the whole body. This comes
   after them all. When what you're doing changes, whatever the last frame's
   body was off by from the new pose, every joint, the hips and the way
   they're turned, is carried over and let go of in a fifth of a second or
   so, while the new pose goes on underneath.

   A jump from place to place is still a jump: nobody slides across the
   campus. (In a game on a court, poseFlow.ts does this from pose to pose;
   here a game's only one more thing to be doing.) */

import * as THREE from 'three';
import type { Rig } from './runner';

export type BodyFlow = {
  key: string;
  joints: THREE.Object3D[];
  /** as last drawn: each joint, the root, and where the hips were */
  last: THREE.Quaternion[];
  lastRoot: THREE.Quaternion;
  lastHips: THREE.Vector3;
  /** what's being let go of */
  off: THREE.Quaternion[];
  offRoot: THREE.Quaternion;
  offHips: THREE.Vector3;
  on: boolean;
  t: number;
  T: number;
  /** each joint as it was posed, before what's being let go of was added; and
      whether it has been, this last frame */
  posed: THREE.Euler[];
  mixed: boolean;
};

export function makeBodyFlow(rig: Rig): BodyFlow {
  const joints: THREE.Object3D[] = [rig.pelvis, rig.spine, rig.neck, ...rig.hip, ...rig.knee, ...rig.ankle, ...rig.shoulder, ...rig.elbow];
  const quats = () => joints.map(() => new THREE.Quaternion());
  return {
    key: '',
    joints,
    last: quats(),
    lastRoot: new THREE.Quaternion(),
    lastHips: new THREE.Vector3(),
    off: quats(),
    offRoot: new THREE.Quaternion(),
    offHips: new THREE.Vector3(),
    on: false,
    t: 0,
    T: 0.2,
    posed: joints.map(() => new THREE.Euler()),
    mixed: false,
  };
}

/** Further than this in a frame (m), the hips have been put somewhere else */
const ELSEWHERE = 2.6;
const NONE = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const hips = new THREE.Vector3();
const moved = new THREE.Vector3();

/** out = a · b⁻¹, the short way round */
function apart(a: THREE.Quaternion, b: THREE.Quaternion, out: THREE.Quaternion) {
  out.copy(b).invert().premultiply(a);
  if (out.w < 0) out.set(-out.x, -out.y, -out.z, -out.w);
}

/** Where the body hangs from: the rig's body group, in the world */
function hipsOf(rig: Rig, out: THREE.Vector3) {
  return out.copy(rig.body.position).applyQuaternion(rig.root.quaternion).add(rig.root.position);
}

/**
 * Before anything poses the rig: its joints as they were last posed, not as
 * they were drawn. A pose sets the turns it needs of a joint and trusts the
 * rest are nothing; a hand-over leaves a little of every one, and an elbow
 * left twisted held the handlebars a hand's length off them from then on.
 */
export function freshBody(f: BodyFlow) {
  if (!f.mixed) return;
  f.joints.forEach((o, i) => o.rotation.copy(f.posed[i]));
  f.mixed = false;
}

/**
 * The rig's been posed for `key`: if the last frame was for something else,
 * ease over from it, in `T` seconds. Call it every frame the body's posed,
 * after everything else that poses it (and freshBody before). `cut`: straight there, and start
 * again from here (nobody could see the last frame's).
 */
export function flowBody(rig: Rig, f: BodyFlow, key: string, dt: number, T = 0.22, cut = false) {
  if (cut || f.key === '') f.on = false;
  else if (key !== f.key) {
    hipsOf(rig, hips);
    f.offHips.copy(f.lastHips).sub(hips);
    f.on = f.offHips.length() < ELSEWHERE;
    f.t = 0;
    f.T = T;
    if (f.on) {
      f.joints.forEach((o, i) => apart(f.last[i], o.quaternion, f.off[i]));
      apart(f.lastRoot, rig.root.quaternion, f.offRoot);
    }
  }
  f.key = key;
  if (f.on) {
    f.t += dt;
    if (f.t >= f.T) f.on = false;
  }
  if (f.on) {
    // (away gently, and let go of gently: it's a hand-over, not a flick)
    const k = f.t / f.T;
    const w = 1 - k * k * (3 - 2 * k);
    hipsOf(rig, hips).addScaledVector(f.offHips, w);
    f.joints.forEach((o, i) => f.posed[i].copy(o.rotation));
    f.mixed = true;
    f.joints.forEach((o, i) => o.quaternion.premultiply(turn.slerpQuaternions(NONE, f.off[i], w)));
    rig.root.quaternion.premultiply(turn.slerpQuaternions(NONE, f.offRoot, w));
    // (turned about the hips, and they're where they should be)
    rig.root.position.copy(hips).sub(moved.copy(rig.body.position).applyQuaternion(rig.root.quaternion));
  }
  noteBody(rig, f);
}

/** The body as it is now is how it's drawn (after anything done to it since flowBody) */
export function noteBody(rig: Rig, f: BodyFlow) {
  f.joints.forEach((o, i) => f.last[i].copy(o.quaternion));
  f.lastRoot.copy(rig.root.quaternion);
  hipsOf(rig, f.lastHips);
}
