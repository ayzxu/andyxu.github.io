/* aoMask — what the ambient occlusion pass (Effects.tsx) leaves out. */

import type * as THREE from 'three';

/** Whether the occlusion pass should leave this out. The pass draws the
    scene again with one plain material that ignores each thing's own
    texture, blending and facing, so a sprite (a name tag, the ball's glow)
    turns into a solid square that isn't even turned to the camera, and a
    see-through fence into a wall: either darkens a square or a band round
    itself. Nor does it know of anything that's put where it goes by a shader
    of its own (a stadium's fans and flags, the people's bodies, points of
    light): it would draw the lot of them on top of each other where the
    first corner of their geometry is, one black box in the middle of it.
    Only solid things where they say they are should shade their neighbours;
    anything else that isn't can be marked userData.noAO. */
export function leftOutOfAO(o: THREE.Object3D): boolean {
  if (o.userData.noAO || (o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints) return true;
  if (((o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined)?.isInstancedBufferGeometry) return true;
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!m) return false;
  const all = Array.isArray(m) ? m : [m];
  return all.length > 0 && all.every((x) => (x.transparent && !x.depthWrite) || (x as THREE.ShaderMaterial).isShaderMaterial);
}
