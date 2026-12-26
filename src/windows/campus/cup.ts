/* cup — what there is to win: held up at the end of a penalty shootout
   (PenaltyFx.tsx) or a dunk contest (DunkCast.tsx). */

import * as THREE from 'three';

/** The cup: a bowl on a stem on a plinth, with two handles, 0.42 m high */
export function cupMesh() {
  const gold = new THREE.MeshStandardMaterial({ color: '#f2c14a', metalness: 0.85, roughness: 0.24, emissive: '#6b4a08', emissiveIntensity: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1d1b1a', roughness: 0.5 });
  const g = new THREE.Group();
  const profile = [
    [0.001, 0.075],
    [0.055, 0.08],
    [0.028, 0.105],
    [0.022, 0.15],
    [0.045, 0.175],
    [0.1, 0.23],
    [0.125, 0.3],
    [0.13, 0.4],
    [0.139, 0.42],
    [0.118, 0.405],
    [0.11, 0.31],
    [0.06, 0.22],
    [0.001, 0.2],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), gold);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.082, 0.08, 24), dark);
  plinth.position.y = 0.04;
  g.add(bowl, plinth);
  for (const side of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 8, 20, Math.PI), gold);
    h.position.set(side * 0.118, 0.315, 0);
    h.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    g.add(h);
  }
  g.traverse((o) => (o.castShadow = true));
  return { g, dispose: () => { g.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); gold.dispose(); dark.dispose(); } };
}
