/* SkateparkScene — the Tartan Skatepark, drawn: its concrete, its steel, its
   sign, and the light on it after dark. skateparkMesh.ts builds and paints
   it; here it's put where it goes (skatepark.ts), and lit. The lights'
   poles and the benches are Stadium.tsx's, with the pitches' (venues.ts). */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Lighting } from './graphics';
import { snowPatch } from './materials';
import { PARK, PARK_SIGN, SLAB } from './skatepark';
import { paintMural, paintSide, paintSign, paintTop, parkConcrete, parkSteel } from './skateparkMesh';

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const g = mergeGeometries(flat)!;
  for (const p of new Set([...parts, ...flat])) p.dispose();
  return g;
}

export function Skatepark({ modern, light }: { modern: boolean; light: React.RefObject<Lighting> }) {
  const built = useMemo(() => {
    const root = new THREE.Group();
    // (u is x turned by the park's own angle; and v is z)
    root.position.set(PARK.x, PARK.y, PARK.z);
    root.rotation.y = -Math.atan2(PARK.uz, PARK.ux);
    const gone: { dispose(): void }[] = [];
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      m.receiveShadow = true;
      gone.push(geo, mat);
      root.add(m);
      return m;
    };
    const { top, side, mural } = parkConcrete();
    const topMap = paintTop();
    const sideMap = paintSide();
    const muralMap = paintMural();
    const signMap = paintSign();
    gone.push(topMap, sideMap, muralMap, signMap);

    const topMat = new THREE.MeshStandardMaterial({ map: topMap, roughness: 0.82 });
    snowPatch(topMat, 'campus-skate-top');
    add(top, topMat);
    const sideMat = new THREE.MeshStandardMaterial({ map: sideMap, roughness: 0.9 });
    snowPatch(sideMat, 'campus-skate-side');
    add(side, sideMat);
    add(mural, new THREE.MeshStandardMaterial({ map: muralMap, roughness: 0.75 }));

    const { bright, dark } = parkSteel();
    add(merged(bright), new THREE.MeshStandardMaterial({ color: '#c3c8cc', roughness: 0.28, metalness: 0.85 }));
    add(merged(dark), new THREE.MeshStandardMaterial({ color: '#26292e', roughness: 0.55, metalness: 0.5 }));

    // the sign: a steel sheet between two posts, painted on both sides
    const board = new THREE.Group();
    const signMat = new THREE.MeshStandardMaterial({ map: signMap, roughness: 0.6, emissive: '#ffffff', emissiveMap: signMap, emissiveIntensity: 0 });
    const plate = new THREE.PlaneGeometry(PARK_SIGN.half * 2, PARK_SIGN.half / 2);
    for (const turn of [0, Math.PI]) {
      const m = new THREE.Mesh(plate, signMat);
      m.rotation.y = turn;
      m.position.z = turn ? -0.07 : 0.07;
      m.receiveShadow = true;
      board.add(m);
    }
    const slab = new THREE.Mesh(new THREE.BoxGeometry(PARK_SIGN.half * 2 + 0.04, PARK_SIGN.half / 2 + 0.04, 0.12), new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.6, metalness: 0.4 }));
    slab.castShadow = true;
    board.add(slab);
    board.position.set(PARK_SIGN.u, 1.95 - SLAB, PARK_SIGN.v);
    root.add(board);
    gone.push(plate, signMat, slab.geometry, slab.material as THREE.Material);

    // after dark, the lit concrete: what's there, brightened several times
    // over (as Stadium.tsx lights a pitch), laid over the very same faces
    const sheet = { transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const glow = pool();
    const poolMat = new THREE.MeshBasicMaterial({ ...sheet, map: glow, color: '#000000', blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor });
    gone.push(glow, poolMat);
    const lit = new THREE.Group();
    for (const g of [top, side]) {
      const m = new THREE.Mesh(g, poolMat);
      m.renderOrder = 2;
      m.userData.noAO = true;
      lit.add(m);
    }
    // (the walls' own picture is a tile: a flat share of the light will do)
    const wallMat = poolMat.clone();
    wallMat.map = null;
    gone.push(wallMat);
    (lit.children[1] as THREE.Mesh).material = wallMat;
    const paint = new THREE.Mesh(mural, wallMat);
    paint.renderOrder = 2;
    paint.userData.noAO = true;
    lit.add(paint);
    root.add(lit);
    root.updateMatrixWorld(true);
    return { root, lit, poolMat, wallMat, signMat, dispose: () => gone.forEach((d) => d.dispose()) };
  }, []);
  useEffect(() => () => built.dispose(), [built]);

  useFrame(() => {
    const night = modern ? (light.current?.night ?? 0) : 0;
    built.poolMat.color.setRGB(1, 0.92, 0.78).multiplyScalar(night * 6.5);
    built.wallMat.color.setRGB(1, 0.92, 0.78).multiplyScalar(night * 3.6);
    built.lit.visible = night > 0.03;
    built.signMat.emissiveIntensity = night * 0.5;
  });

  return <primitive object={built.root} />;
}

/** Light from four corners, fading at the edges of the slab */
function pool(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#7a7a7a';
  g.fillRect(0, 0, 192, 128);
  g.globalCompositeOperation = 'lighter';
  for (const [x, y] of [
    [46, 36],
    [146, 36],
    [146, 92],
    [46, 92],
  ]) {
    const r = g.createRadialGradient(x, y, 0, x, y, 74);
    r.addColorStop(0, 'rgba(255,255,255,0.42)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 192, 128);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
