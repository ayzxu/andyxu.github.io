/* bayLamps — San Francisco's lamps after dark: the glow of each lamp's head,
   which from the hills is all there is of a street, and the pool of light on
   the road below it, tilted to the slope. None of them is a light the
   renderer knows about: a pool brightens what's already drawn under it. */

import * as THREE from 'three';
import type { BayProp, Stand } from './bayProps';

/** How much of the lamps shows (0 by day, 1 at night), and how many pixels a metre is a metre away (bayFar.ts keeps them up to date) */
export const LAMP_LIGHT = { uNight: { value: 0 }, uHeight: { value: 900 } };

/** Lamps, far or near: a glow that's never smaller than a pixel or two, lit by night */
export function lampMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: LAMP_LIGHT,
    vertexShader: `
      attribute vec3 color; uniform float uHeight; varying vec3 vC; varying float vFade;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.0);
        float away = length(at.xyz);
        gl_Position = projectionMatrix * at;
        float px = 2.6 * uHeight / max(1.0, away);
        gl_PointSize = clamp(px, 2.4, 160.0);
        vFade = min(1.0, px / 2.4 + 0.45) * (1.0 - smoothstep(7000.0, 13000.0, away));
        vC = color;
      }`,
    fragmentShader: `
      uniform float uNight; varying vec3 vC; varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 1.8) * vFade * uNight;
        if (a < 0.004) discard;
        // (a hard bright middle and a soft halo)
        gl_FragColor = vec4(vC * a * (1.6 + 3.0 * smoothstep(0.75, 1.0, 1.0 - d)), a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** How many times brighter the ground is right under a lamp */
const POOL = 30;
/** How strong to make a lamp's pool with others this near it (m), for all of them together to come to one lamp's:
    each brightens what the last one did, and three at a corner would be 30 × 30 × 30 */
export function poolShare(others: number[], reach: number): number {
  const n = 1 + others.reduce((sum, d) => sum + Math.max(0, 1 - d / reach) ** 2, 0);
  return ((1 + POOL) ** (1 / n) - 1) / POOL;
}

/** A pool of light on the ground: what's there already, several times over and warmer */
export function poolMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: LAMP_LIGHT,
    vertexShader: `
      varying vec2 vAt; varying float vFade;
      void main() {
        vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vAt = uv * 2.0 - 1.0;
        vFade = 1.0 - smoothstep(700.0, 1800.0, length(at.xyz));
        #ifdef USE_INSTANCING_COLOR
          vFade *= instanceColor.r;
        #endif
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      uniform float uNight; varying vec2 vAt; varying float vFade;
      void main() {
        float d = dot(vAt, vAt);
        if (d > 1.0 || uNight < 0.01) discard;
        // (as light falls from a lamp: brightest beneath it, and gone at the edge)
        float a = pow(1.0 + 5.0 * d, -1.5) * (1.0 - d) * (1.0 - d);
        gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * ${POOL.toFixed(1)} * a * vFade * uNight * uNight, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -8,
  });
}

/** Where a lamp's light is on it: out from the pole over the road, up, along the street, and its colour */
const HEADS: Partial<Record<BayProp, { out: number; up: number; along: number; colour: [number, number, number]; pool: number }>> = {
  lamp: { out: 2.2, up: 8.8, along: 0, colour: [1, 0.74, 0.46], pool: 15 },
  gold: { out: 0, up: 9.1, along: 0, colour: [1, 0.8, 0.52], pool: 14 },
  dragon: { out: 0, up: 5.4, along: 0, colour: [1, 0.62, 0.32], pool: 10 },
};
const PLANE = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const share = new THREE.Color();

/** The lights of a chunk's lamps, from its corner; null if it has none */
export function streetLights(stands: Record<BayProp, Stand[]>, corner: [number, number], glow: THREE.Material, pool: THREE.Material): { things: THREE.Object3D[]; own: { dispose(): void }[] } | null {
  const lit = (Object.keys(HEADS) as BayProp[]).flatMap((kind) => stands[kind].map((s) => ({ s, h: HEADS[kind]! })));
  if (!lit.length) return null;
  const pos = new Float32Array(lit.length * 3);
  const col = new Float32Array(lit.length * 3);
  const pools = new THREE.InstancedMesh(PLANE, pool, lit.length);
  const m = new THREE.Matrix4();
  const [X, Y, Z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  lit.forEach(({ s, h }, i) => {
    const [cx, cz] = [Math.cos(s.yaw), -Math.sin(s.yaw)];
    const [x, z] = [s.x - corner[0] + cx * h.out, s.z - corner[1] + cz * h.out];
    pos.set([x, s.y + h.up, z], i * 3);
    col.set(h.colour, i * 3);
    // (out over the road, level; along it, as steep as it is)
    X.set(cx, 0, cz).multiplyScalar(h.pool);
    Z.set(-cz, s.grade ?? 0, cx).multiplyScalar(h.pool);
    m.makeBasis(X, Y.set(0, 1, 0), Z).setPosition(x, s.y + 0.12, z);
    pools.setMatrixAt(i, m);
    pools.setColorAt(i, share.setScalar(poolShare(lit.filter((o) => o.s !== s).map((o) => Math.hypot(o.s.x - s.x, o.s.z - s.z)).filter((d) => d < h.pool), h.pool)));
  });
  pools.computeBoundingSphere();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const glows = new THREE.Points(g, glow);
  pools.renderOrder = 2;
  glows.renderOrder = 4;
  for (const o of [pools, glows]) {
    o.matrixAutoUpdate = false;
    o.userData.noAO = true;
  }
  return { things: [pools, glows], own: [g, pools] };
}
