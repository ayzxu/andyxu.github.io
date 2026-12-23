/* FarLand — the land beyond what's drawn in full. The chunks round the
   camera stop a kilometre out; past them there was nothing, and the world
   ended in a straight edge against the sky. Here each world's whole ground
   is drawn once, coarsely (a height every 128 m), wearing one small picture
   of the whole place from the air (16 m a pixel): hills, rivers and the far
   side of town, out to where the haze takes them.

   It's one mesh a world, made when the world's known. Near the camera,
   where the chunks are, it's cut away (and sunk a little round the cut, so
   it never pokes up through them); under the campus too. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { outskirts, subscribeOutskirts, type World } from './outskirts';
import { LAND, landPatch, type LandUniforms as Uniforms } from './landPatch';

/** Sunk this far where it nears the cut (m): the coarse ground is only
    roughly the real one, and must stay under it there */
const SINK = 14;

function landGeometry(w: World): THREE.BufferGeometry {
  const { heights, cols, rows, x0, z0, cell } = w.land;
  const ov = w.overview!;
  const pos = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      // (measured from the world's own corner: the mesh is placed there, so its numbers stay small)
      pos[i * 3] = c * cell;
      pos[i * 3 + 1] = heights[i];
      pos[i * 3 + 2] = r * cell;
      uv[i * 2] = (x0 + c * cell - ov.x0) / (ov.w * ov.cell);
      uv[i * 2 + 1] = (z0 + r * cell - ov.z0) / (ov.h * ov.cell);
    }
  const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r + 1 < rows; r++)
    for (let c = 0; c + 1 < cols; c++) {
      const a = r * cols + c;
      index.set([a, a + cols, a + 1, a + 1, a + cols, a + cols + 1], k);
      k += 6;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals();
  return g;
}

function landMaterial(map: THREE.Texture, uniforms: Uniforms, under: number, close: boolean) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  // (where the middle distance's tiles are laid over it, it lies well under them as far as they
  // go: theirs is another, finer ground, and the two would cut through each other on a slope)
  // (San Francisco's is on a closer grid, so it needn't lie so low; and its shore's at the sea's own level)
  const sink = close ? (under ? 11 : 6) : under ? SINK + 20 : SINK + 8;
  landPatch(m, `city-far-land-${under}-${sink}`, sink, uniforms, under);
  return m;
}

export function FarLand({ hole, under = 0 }: { hole: number; /** how far out something finer is laid over it (m), if anything is */ under?: number }) {
  const [worlds, setWorlds] = useState<World[]>(() => outskirts.worlds.filter((w) => w.overview));
  useEffect(() => subscribeOutskirts(() => setWorlds(outskirts.worlds.filter((w) => w.overview))), []);
  const uniforms = LAND;
  const made = useMemo(
    () =>
      worlds.map((w) => {
        const map = new THREE.TextureLoader().load(w.overview!.url);
        map.colorSpace = THREE.SRGBColorSpace;
        // (its first row is the north edge)
        map.flipY = false;
        map.anisotropy = 4;
        const material = landMaterial(map, uniforms, under, w.land.cell < 100);
        const mesh = new THREE.Mesh(landGeometry(w), material);
        mesh.position.set(w.land.x0, 0, w.land.z0);
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = false;
        // (drawn after the near ground: most of it is behind something)
        mesh.renderOrder = 1;
        return { mesh, map, material };
      }),
    [worlds, uniforms, under],
  );
  useEffect(
    () => () => {
      for (const m of made) {
        m.mesh.geometry.dispose();
        m.material.dispose();
        m.map.dispose();
      }
    },
    [made],
  );
  const holeRef = useRef(hole);
  holeRef.current = hole;
  useFrame(({ camera }) => {
    uniforms.uEye.value.set(camera.position.x, camera.position.z);
    uniforms.uHole.value = holeRef.current;
  });
  return (
    <>
      {made.map((m, i) => (
        <primitive key={i} object={m.mesh} />
      ))}
    </>
  );
}
