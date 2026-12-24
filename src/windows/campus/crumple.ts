/* crumple — a car's shape, pushed in: its front and back ends concertina,
   its sides cave, and the bonnet buckles up. The same bend twice: as numbers
   for a car drawn whole (its corners are moved, crumpleRig), and in a shader
   for the ones drawn many at a time (Traffic.tsx, sportsTraffic.ts), each
   by its own harm (harm.ts). In the car's own space: +z ahead, +x its left,
   y up from the road. */

import * as THREE from 'three';
import type { Harm } from './harm';
import type { VehicleRig } from './vehicle';

type Crush = Harm['crush'];

/** A point of a car `L` and `W` from its middle to its end and its side, bent by `c`, into `p` */
export function crumple(p: THREE.Vector3, c: Crush, L: number, W: number) {
  const { x, y, z } = p;
  const f = Math.min(1, Math.max(0, z / L)) ** 2;
  const b = Math.min(1, Math.max(0, -z / L)) ** 2;
  const l = Math.min(1, Math.max(0, x / W)) ** 2;
  const r = Math.min(1, Math.max(0, -x / W)) ** 2;
  const n = Math.sin(x * 5.1 + y * 7.3) * 0.5 + Math.sin(x * 11.7 - y * 9.1 + 1.7) * 0.3;
  const m = Math.sin(z * 4.3 + y * 6.1) * 0.5 + Math.sin(z * 9.7 - y * 11.3 + 0.9) * 0.3;
  const mid = 1 - 0.6 * Math.min(1, Math.abs(z / L));
  p.z += L * (-c[0] * f * (0.27 + 0.12 * n) + c[1] * b * (0.25 + 0.11 * n));
  p.x += W * (-c[2] * l * (0.24 + 0.17 * m) + c[3] * r * (0.24 + 0.17 * m)) * mid;
  p.y += (c[0] * 4 * f * (1 - f) + c[1] * 4 * b * (1 - b) * 0.6) * (0.1 + 0.05 * n) * Math.min(1, Math.max(0, (y - 0.35) / 0.35)) - 0.05 * (c[0] * f + c[1] * b);
}

export const CRUMPLE_GLSL = /* glsl */ `
  vec3 crumple(vec3 p, vec4 c, float L, float W) {
    float f = clamp(p.z / L, 0.0, 1.0); f *= f;
    float b = clamp(-p.z / L, 0.0, 1.0); b *= b;
    float l = clamp(p.x / W, 0.0, 1.0); l *= l;
    float r = clamp(-p.x / W, 0.0, 1.0); r *= r;
    float n = sin(p.x * 5.1 + p.y * 7.3) * 0.5 + sin(p.x * 11.7 - p.y * 9.1 + 1.7) * 0.3;
    float m = sin(p.z * 4.3 + p.y * 6.1) * 0.5 + sin(p.z * 9.7 - p.y * 11.3 + 0.9) * 0.3;
    float mid = 1.0 - 0.6 * min(1.0, abs(p.z / L));
    return p + vec3(
      W * (-c.z * l * (0.24 + 0.17 * m) + c.w * r * (0.24 + 0.17 * m)) * mid,
      (c.x * 4.0 * f * (1.0 - f) + c.y * 4.0 * b * (1.0 - b) * 0.6) * (0.1 + 0.05 * n) * clamp((p.y - 0.35) / 0.35, 0.0, 1.0) - 0.05 * (c.x * f + c.y * b),
      L * (-c.x * f * (0.27 + 0.12 * n) + c.y * b * (0.25 + 0.11 * n)));
  }
`;

/** What each car drawn many at a time brings with it: how far in it is, and
    where in the car this part of it sits (its y and z, the car's half
    length and half width; no length: leave it alone) */
const HEAD = `
  attribute vec4 aCrush;
  attribute vec4 aSeat;
  ${CRUMPLE_GLSL}
  bool isBent() { return aSeat.z > 0.0 && dot(aCrush, vec4(1.0)) > 0.001; }
  vec3 bigOf() { return vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); }
`;
const BEND = `
  #include <begin_vertex>
  #ifdef USE_INSTANCING
  if (isBent()) {
    vec3 big = bigOf();
    vec3 at = vec3(0.0, aSeat.x, aSeat.y);
    transformed = (crumple(transformed * big + at, aCrush, aSeat.z, aSeat.w) - at) / big;
  }
  #endif
`;
/* (which way it faces now: two short steps along the surface, both bent) */
const TURN = `
  #include <beginnormal_vertex>
  #ifdef USE_INSTANCING
  if (isBent()) {
    vec3 big = bigOf();
    vec3 at = position * big + vec3(0.0, aSeat.x, aSeat.y);
    vec3 n0 = normalize(objectNormal / big);
    vec3 t1 = normalize(abs(n0.y) < 0.9 ? cross(vec3(0.0, 1.0, 0.0), n0) : cross(vec3(1.0, 0.0, 0.0), n0));
    vec3 t2 = cross(n0, t1);
    vec3 here = crumple(at, aCrush, aSeat.z, aSeat.w);
    vec3 e1 = crumple(at + t1 * 0.02, aCrush, aSeat.z, aSeat.w) - here;
    vec3 e2 = crumple(at + t2 * 0.02, aCrush, aSeat.z, aSeat.w) - here;
    objectNormal = normalize(cross(e1, e2)) * big;
  }
  #endif
`;

/** A material's vertex shader made to bend what it draws (called from its onBeforeCompile) */
export function bends(shader: { vertexShader: string }) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n#ifdef USE_INSTANCING\n${HEAD}\n#endif`)
    .replace('#include <beginnormal_vertex>', TURN)
    .replace('#include <begin_vertex>', BEND);
}
/** What draws its shadow: bent the same, or the dent's in the shade of where it used to be */
export function bentShadow(): THREE.MeshDepthMaterial {
  return bending(new THREE.MeshDepthMaterial());
}
/** … or one with nothing else done to it */
export function bending<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = bends;
  m.customProgramCacheKey = () => 'campus-bends';
  return m;
}

/** A shape cut up fine enough to show a dent, by the same grid all over it (every `step` m along, up and
    across), so that what's set into its skin (its glass, its lamps, a wheel arch) is cut where the skin
    under it is, and the two bend as one. What isn't its paint (white) is stood a little further out of it. */
export function cutFine(g: THREE.BufferGeometry, step = 0.32, proud = 0.014): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const [P, N, C] = (['position', 'normal', 'color'] as const).map((k) => flat.getAttribute(k));
  type Corner = number[]; // x y z, nx ny nz, r g b
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  /** the pieces of a polygon between the planes `step` apart along one axis */
  const slices = (poly: Corner[], axis: number): Corner[][] => {
    const at = poly.map((c) => c[axis]);
    const [lo, hi] = [Math.floor(Math.min(...at) / step + 1e-6), Math.ceil(Math.max(...at) / step - 1e-6)];
    if (hi - lo <= 1) return [poly];
    const out: Corner[][] = [];
    let rest = poly;
    for (let k = lo + 1; k < hi; k++) {
      const plane = k * step;
      const [below, above]: Corner[][] = [[], []];
      rest.forEach((a, i) => {
        const b = rest[(i + 1) % rest.length];
        const [da, db] = [a[axis] - plane, b[axis] - plane];
        if (da <= 0) below.push(a);
        if (da >= 0) above.push(a);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
          // (worked out from the same end either way about: a neighbour's cut is in the very same place)
          const [p, q, t] = da < 0 ? [a, b, da / (da - db)] : [b, a, db / (db - da)];
          const cut = p.map((v, j) => v + (q[j] - v) * t);
          below.push(cut);
          above.push(cut);
        }
      });
      if (below.length > 2) out.push(below);
      rest = above;
      if (rest.length < 3) break;
    }
    if (rest.length > 2) out.push(rest);
    return out;
  };
  for (let i = 0; i < P.count; i += 3) {
    const paint = [0, 1, 2].every((k) => Math.min(C.getX(i + k), C.getY(i + k), C.getZ(i + k)) > 0.99);
    const tri = [0, 1, 2].map((k): Corner => [P.getX(i + k), P.getY(i + k), P.getZ(i + k), N.getX(i + k), N.getY(i + k), N.getZ(i + k), C.getX(i + k), C.getY(i + k), C.getZ(i + k)]);
    for (const a of slices(tri, 2))
      for (const b of slices(a, 1))
        for (const c of slices(b, 0))
          for (let k = 1; k + 1 < c.length; k++)
            for (const v of [c[0], c[k], c[k + 1]]) {
              const out = paint ? 0 : proud;
              pos.push(v[0] + v[3] * out, v[1] + v[4] * out, v[2] + v[5] * out);
              nor.push(v[3], v[4], v[5]);
              col.push(v[6], v[7], v[8]);
            }
  }
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  made.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  made.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return made;
}

export type Bent = { crush: THREE.InstancedBufferAttribute; seat: THREE.InstancedBufferAttribute; dirty: boolean };
/** The attributes it reads, on a geometry drawn up to `n` at a time */
export function bendable(g: THREE.BufferGeometry, n: number): Bent {
  const crush = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const seat = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aCrush', crush);
  g.setAttribute('aSeat', seat);
  return { crush, seat, dirty: false };
}
/** The i-th of them bent by `c`, a part that sits at (y, z) in its car */
export function bendAt(b: Bent, i: number, c: Crush | null, y: number, z: number, L: number, W: number) {
  if (!c) {
    // (nothing to say unless there was something there before)
    if (b.seat.getZ(i) === 0) return;
    b.seat.setXYZW(i, 0, 0, 0, 0);
    b.crush.setXYZW(i, 0, 0, 0, 0);
  } else {
    b.crush.setXYZW(i, c[0], c[1], c[2], c[3]);
    b.seat.setXYZW(i, y, z, L, W);
  }
  b.dirty = true;
}
export function bent(b: Bent) {
  if (!b.dirty) return;
  b.crush.needsUpdate = b.seat.needsUpdate = true;
  b.dirty = false;
}

/* --- A car drawn whole --------------------------------------------------------------- */

type Part = { mesh: THREE.Mesh; own: THREE.BufferGeometry; was: Float32Array; faced: Float32Array | null; to: THREE.Matrix4; from: THREE.Matrix4 };
type Dented = { seen: Harm | null; version: number; parts: Part[] | null };
const rigs = new WeakMap<VehicleRig, Dented>();
const v = new THREE.Vector3();
const n0 = new THREE.Vector3();
const t1 = new THREE.Vector3();
const t2 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ASIDE = new THREE.Vector3(1, 0, 0);

/** A car's rig as crumpled as its harm says (none: as new). Does nothing till that changes. */
export function crumpleRig(rig: VehicleRig, harm: Harm | null | undefined, L: number, W: number) {
  const h = harm && harm.version > 0 ? harm : null;
  let d = rigs.get(rig);
  if (!d) {
    if (!h) return;
    rigs.set(rig, (d = { seen: null, version: 0, parts: null }));
  }
  if (d.seen === h && d.version === (h?.version ?? 0)) return;
  d.seen = h;
  d.version = h?.version ?? 0;
  d.parts ??= partsOf(rig);
  for (const p of d.parts) {
    const pos = p.own.getAttribute('position') as THREE.BufferAttribute;
    const nor = p.own.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const out = pos.array as Float32Array;
    const face = nor?.array as Float32Array | undefined;
    if (!h) {
      out.set(p.was);
      if (face && p.faced) face.set(p.faced);
    } else
      for (let i = 0; i < out.length; i += 3) {
        v.set(p.was[i], p.was[i + 1], p.was[i + 2]).applyMatrix4(p.to);
        const { x, y, z } = v;
        crumple(v, h.crush, L, W);
        const { x: bx, y: by, z: bz } = v;
        v.applyMatrix4(p.from);
        out[i] = v.x;
        out[i + 1] = v.y;
        out[i + 2] = v.z;
        // (nowhere near the dent, it faces as it did)
        if (!face || !p.faced) continue;
        n0.set(p.faced[i], p.faced[i + 1], p.faced[i + 2]);
        if (Math.abs(bx - x) + Math.abs(by - y) + Math.abs(bz - z) > 0.004) {
          n0.transformDirection(p.to);
          t1.crossVectors(Math.abs(n0.y) < 0.9 ? UP : ASIDE, n0).normalize();
          t2.crossVectors(n0, t1);
          t1.multiplyScalar(0.02);
          t2.multiplyScalar(0.02);
          v.set(x + t1.x, y + t1.y, z + t1.z);
          crumple(v, h.crush, L, W);
          t1.set(v.x - bx, v.y - by, v.z - bz);
          v.set(x + t2.x, y + t2.y, z + t2.z);
          crumple(v, h.crush, L, W);
          t2.set(v.x - bx, v.y - by, v.z - bz);
          n0.crossVectors(t1, t2).normalize().transformDirection(p.from);
        }
        face[i] = n0.x;
        face[i + 1] = n0.y;
        face[i + 2] = n0.z;
      }
    pos.needsUpdate = true;
    if (nor) nor.needsUpdate = true;
  }
}

/** Every piece of a car's body: its own copy of it, from now on (the shapes are shared with every other of its kind) */
function partsOf(rig: VehicleRig): Part[] {
  const parts: Part[] = [];
  rig.root.updateMatrixWorld(true);
  const inv = rig.root.matrixWorld.clone().invert();
  const leave = new Set<THREE.Object3D>([...rig.steer, ...rig.wheels.map((w) => w.group), ...(rig.steeringWheel ? [rig.steeringWheel] : [])]);
  const walk = (o: THREE.Object3D) => {
    if (leave.has(o)) return;
    if (o instanceof THREE.Mesh && o.geometry.getAttribute('position')?.array instanceof Float32Array) {
      const own = o.geometry.clone() as THREE.BufferGeometry;
      const to = inv.clone().multiply(o.matrixWorld);
      const nor = own.getAttribute('normal');
      parts.push({ mesh: o, own, was: (own.getAttribute('position').array as Float32Array).slice(), faced: nor?.array instanceof Float32Array ? nor.array.slice() : null, to, from: to.clone().invert() });
      o.geometry = own;
    }
    o.children.forEach(walk);
  };
  walk(rig.root);
  return parts;
}
/** Its own shapes let go of with it */
export function uncrumple(rig: VehicleRig) {
  rigs.get(rig)?.parts?.forEach((p) => p.own.dispose());
  rigs.delete(rig);
}
