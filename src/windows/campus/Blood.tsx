/* Blood — the drops, stretched along the way they're flying, and the splats
   they leave (blood.ts), wet and dark red, drying to brown. Nothing's drawn,
   or worked out, with the setting off. */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DROPS, SHAPES, SPLATS, blood, drops, mopUp, splatNow, splats, stepBlood } from './blood';
import { sim } from './sim';

/** The shapes a splat comes in, side by side: a blot with a ragged edge, and what flew off it */
function splatTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S * SHAPES;
  c.height = S;
  const g = c.getContext('2d')!;
  // (the same ones every time)
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  g.fillStyle = '#fff';
  for (let k = 0; k < SHAPES; k++) {
    const cx = S * (k + 0.5);
    const cy = S / 2;
    const at = (a: number, r: number) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const;
    const n = 26;
    const edge = Array.from({ length: n }, (_, i) => S * (0.27 + 0.035 * Math.sin(i * 1.7 + k) + 0.05 * rnd() * (i % 2)));
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const b = ((i + 1) / n) * Math.PI * 2;
      const p = at(a, edge[i % n]);
      const q = at(b, edge[(i + 1) % n]);
      if (i === 0) g.moveTo((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      else g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    }
    g.fill();
    // fingers of it, and beads off the end of them
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2;
      const far = S * (0.33 + 0.12 * rnd());
      const wide = S * (0.012 + 0.02 * rnd());
      const [x, y] = at(a, far);
      g.lineWidth = wide * 1.5;
      g.lineCap = 'round';
      g.strokeStyle = '#fff';
      if (rnd() < 0.6) {
        g.beginPath();
        g.moveTo(...at(a, S * 0.22));
        g.lineTo(x, y);
        g.stroke();
      }
      g.beginPath();
      g.arc(x, y, wide * 1.4, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const WET = new THREE.Color('#8e0709');
const DRY = new THREE.Color('#3f0d0a');

export function Blood({ on }: { on: boolean }) {
  const kit = useMemo(() => {
    const dropGeo = new THREE.IcosahedronGeometry(1, 1);
    const dropMat = new THREE.MeshStandardMaterial({ color: '#9b0a0c', roughness: 0.3 });
    const flying = new THREE.InstancedMesh(dropGeo, dropMat, DROPS);
    const map = splatTexture();
    // (one of the shapes each: the texture's strip moved along by it)
    const splatGeo = new THREE.PlaneGeometry(1, 1);
    const shape = new THREE.InstancedBufferAttribute(new Float32Array(SPLATS), 1);
    splatGeo.setAttribute('aShape', shape);
    const splatMat = new THREE.MeshStandardMaterial({ map, roughness: 0.42, transparent: true, opacity: 0.93, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    splatMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aShape;').replace('#include <uv_vertex>', `#include <uv_vertex>\n  vMapUv = vec2((uv.x + aShape) / ${SHAPES.toFixed(1)}, uv.y);`);
    };
    const lying = new THREE.InstancedMesh(splatGeo, splatMat, SPLATS);
    lying.receiveShadow = true;
    lying.renderOrder = 2;
    lying.userData.noAO = true;
    flying.userData.noAO = true;
    for (const m of [flying, lying]) {
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
    }
    lying.setColorAt(0, WET);
    return { dropGeo, dropMat, flying, map, splatGeo, splatMat, lying, shape, o: new THREE.Object3D(), up: new THREE.Vector3(0, 0, 1), v: new THREE.Vector3(), q: new THREE.Quaternion(), m: new THREE.Matrix4(), colour: new THREE.Color(), busy: false };
  }, []);
  useEffect(
    () => () => {
      kit.dropGeo.dispose();
      kit.dropMat.dispose();
      kit.map.dispose();
      kit.splatGeo.dispose();
      kit.splatMat.dispose();
    },
    [kit],
  );
  useEffect(() => {
    blood.on = on;
    if (!on) mopUp();
    return () => {
      blood.on = false;
      mopUp();
    };
  }, [on]);

  useFrame((_, delta) => {
    const { flying, lying, o, v, up, colour } = kit;
    if (!on && !kit.busy) return;
    if (sim.paused) return;
    kit.busy = stepBlood(Math.min(delta, 0.05));
    let n = 0;
    for (const d of drops) {
      if (d.life <= 0) continue;
      const speed = Math.hypot(d.vx, d.vy, d.vz);
      o.position.set(d.x, d.y, d.z);
      o.quaternion.setFromUnitVectors(up, v.set(d.vx, d.vy, d.vz).divideScalar(speed || 1));
      // (long and thin the faster it goes)
      const long = 1 + Math.min(3.2, speed * 0.32);
      o.scale.set(d.r / Math.sqrt(long), d.r / Math.sqrt(long), d.r * long);
      o.updateMatrix();
      flying.setMatrixAt(n++, o.matrix);
    }
    flying.count = n;
    flying.visible = n > 0;
    flying.instanceMatrix.needsUpdate = n > 0;
    n = 0;
    for (const s of splats) {
      if (s.age < 0) continue;
      const { k, dry } = splatNow(s);
      if (k <= 0.01) continue;
      // flat on what it's on, its long way the way it was going (down a wall)
      v.set(s.nx, s.ny, s.nz);
      o.position.set(s.x, s.y, s.z);
      const wall = s.ny < 0.3;
      if (wall) {
        o.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(s.nx, s.nz));
        o.position.y -= (s.long - 1) * s.size * 0.4 * k;
      } else {
        o.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, v);
        o.quaternion.multiply(kit.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.spin));
        o.quaternion.multiply(kit.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP.clone().set(1, 0, 0), -Math.PI / 2));
      }
      // (the shape's drawn in the middle three fifths of its square)
      const w = s.size * 1.65 * k;
      o.scale.set(w, w * s.long, 1);
      o.updateMatrix();
      lying.setMatrixAt(n, o.matrix);
      lying.setColorAt(n, colour.copy(WET).lerp(DRY, dry));
      kit.shape.setX(n, s.shape);
      n++;
    }
    lying.count = n;
    lying.visible = n > 0;
    if (n > 0) {
      lying.instanceMatrix.needsUpdate = true;
      lying.instanceColor!.needsUpdate = true;
      kit.shape.needsUpdate = true;
    }
  });

  return (
    <>
      <primitive object={kit.flying} />
      <primitive object={kit.lying} />
    </>
  );
}
