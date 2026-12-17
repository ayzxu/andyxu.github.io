/* aoMask — what the ambient occlusion pass (Effects.tsx) leaves out. */

import type * as THREE from 'three';

/** Whether the occlusion pass should leave this out. The pass draws the
    scene again with one plain material that ignores each thing's own
    texture, blending and facing, so a sprite (a name tag, the ball's glow)
    turns into a solid square that isn't even turned to the camera, and a
    see-through fence into a wall: either darkens a square or a band round
    itself. Only solid things should shade their neighbours, and the grass,
    placed by its own shader, is marked userData.noAO. */
export function leftOutOfAO(o: THREE.Object3D): boolean {
  if (o.userData.noAO || (o as THREE.Sprite).isSprite) return true;
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!m) return false;
  const all = Array.isArray(m) ? m : [m];
  return all.length > 0 && all.every((x) => x.transparent && !x.depthWrite);
}
