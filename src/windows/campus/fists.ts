/* fists — hands, closed. The figures' hands are all of a piece, fingers
   out, and nobody punches like that: so while anybody has their hands up
   (brawlPose.ts, scrap.ts) it's these that are drawn on the ends of their arms. The back of a hand, four
   fingers folded over in front and back in under it, and a thumb across them. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rig } from './runner';

/** How far apart the fingers are across the knuckles, how thick each is, and how far the knuckles are down from the wrist (m) */
const APART = 0.0205;
const THICK = 0.0125;
const KNUCKLES = 0.082;

/** One, in the forearm's frame: the wrist at 0, the knuckles down −y, the
    thumb's side to the front (+z); `palm`: which way across (x) the palm faces */
function fistOf(palm: 1 | -1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bone = (r: number, from: [number, number, number], to: [number, number, number]) => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const d = b.clone().sub(a);
    const g = new THREE.CapsuleGeometry(r, d.length(), 5, 12);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(g);
  };
  const back = -palm * 0.013;
  const front = palm * 0.021;
  // the wrist, and the back of the hand widening to the knuckles
  const wrist = new THREE.SphereGeometry(0.029, 16, 12);
  wrist.scale(0.85, 1.1, 1.05);
  parts.push(wrist);
  const hand = new THREE.SphereGeometry(1, 20, 16);
  hand.scale(0.026, 0.05, 0.044);
  hand.translate(palm * 0.001, -0.046, 0);
  parts.push(hand);
  for (let i = 0; i < 4; i++) {
    const z = (1.5 - i) * APART;
    // (the middle one's knuckle stands furthest out, the little one's furthest back)
    const y = -KNUCKLES + [0.004, 0, 0.004, 0.011][i];
    const r = THICK * [1, 1.04, 1, 0.9][i];
    // along the back, over the front, and in under
    bone(r * 0.92, [back, -0.03, z * 0.8], [back, y + 0.004, z]);
    bone(r, [back, y, z], [front, y - 0.002, z]);
    bone(r * 0.95, [front, y, z], [front + palm * 0.003, y + 0.034, z]);
  }
  // the thumb, across the front two
  bone(0.0135, [palm * 0.004, -0.03, 0.036], [palm * 0.026, -0.052, 0.041]);
  bone(0.0125, [palm * 0.027, -0.053, 0.04], [palm * 0.036, -0.062, 0.008]);
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Everybody else's: as many as there are people fighting */
export class CrowdFists {
  readonly root = new THREE.Group();
  private readonly skin = new THREE.MeshStandardMaterial({ roughness: 0.62 });
  private readonly sides: THREE.InstancedMesh[];

  constructor(private readonly most = 12) {
    this.sides = ([-1, 1] as const).map((palm) => {
      const m = new THREE.InstancedMesh(fistOf(palm), this.skin, most);
      m.frustumCulled = false;
      m.castShadow = true;
      m.count = 0;
      m.setColorAt(0, new THREE.Color());
      this.root.add(m);
      return m;
    });
  }

  begin() {
    for (const m of this.sides) m.count = 0;
  }

  /** The left (0) or the right, where the hand is */
  put(side: number, hand: THREE.Matrix4, skin: THREE.Color) {
    const m = this.sides[side];
    if (m.count >= this.most) return;
    m.setMatrixAt(m.count, hand);
    m.setColorAt(m.count, skin);
    m.count++;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.sides.forEach((m) => {
      m.geometry.dispose();
      m.dispose();
    });
    this.skin.dispose();
  }
}

const at = new THREE.Matrix4();

export class Fists {
  readonly root = new THREE.Group();
  private readonly skin = new THREE.MeshStandardMaterial({ roughness: 0.62 });
  private readonly hands: THREE.Mesh[];

  constructor() {
    // (left, right: the palms face each other)
    this.hands = ([-1, 1] as const).map((palm) => {
      const m = new THREE.Mesh(fistOf(palm), this.skin);
      m.matrixAutoUpdate = false;
      m.castShadow = true;
      m.visible = false;
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    });
  }

  colour(skin: string) {
    this.skin.color.set(skin);
  }

  /** On the ends of `rig`'s arms (its matrices up to date), `fore` down from the elbow: when they're closed, and you're to be seen */
  draw(rig: Rig, fore: number, seen: boolean) {
    this.hands.forEach((m, i) => {
      m.visible = seen && rig.fist[i] > 0;
      if (!m.visible) return;
      at.makeRotationX(-rig.wrist[i]).setPosition(0, -fore, 0);
      m.matrix.multiplyMatrices(rig.elbow[i].matrixWorld, at);
      m.matrixWorldNeedsUpdate = true;
    });
  }

  dispose() {
    this.hands.forEach((m) => m.geometry.dispose());
    this.skin.dispose();
  }
}
