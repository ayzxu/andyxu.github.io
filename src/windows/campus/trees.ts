/* trees — what the campus's trees are made of, built once and drawn as
   instances. A broadleaf crown is a clump of leafy lobes (the faces buried
   inside another lobe thrown away), its normals bent outward from the
   crown's middle so it shades as one soft mass, darker inside and
   underneath. In winter the broadleaves are bare: a real branching
   skeleton, limbs forking into twigs that thin toward the crown's edge.
   The conifers (spruces, the odd pine) are tiers of drooping skirts and
   stay green all year. The shader adds the leaves: clumps of light and
   shade, a ragged edge where the crown meets the sky (on the better
   settings), and the glow of sunlight through the leaves when you look
   toward the sun. Trunks taper and bend a little, flare at the root and
   fork into four limbs; their bark is furrowed, and the London planes
   are mottled cream and olive. */

import * as THREE from 'three';
import type { Quality } from './graphics';

/* --- Detail per graphics setting ---------------------------------------------- */

export type TreeDetail = {
  /** lobes in a broadleaf crown */
  lobes: number;
  /** how many times a bare tree's limbs fork */
  forks: number;
  /** a ragged, see-through edge to the leaves (a discard in the shader) */
  ragged: boolean;
  /** a second, finer octave of leaf clumps */
  fine: boolean;
  /** bare winter branches cast shadows */
  branchShadows: boolean;
};

export const TREE_DETAIL: Record<Quality, TreeDetail> = {
  balanced: { lobes: 11, forks: 3, ragged: false, fine: false, branchShadows: false },
  high: { lobes: 16, forks: 3, ragged: true, fine: true, branchShadows: true },
  ultra: { lobes: 18, forks: 4, ragged: true, fine: true, branchShadows: true },
  uber: { lobes: 24, forks: 4, ragged: true, fine: true, branchShadows: true },
};

/* --- Shapes ------------------------------------------------------------------- */

export type CrownShape = { seed: number; scale: [number, number, number] };

/** The broadleaves' crowns: a crown is about 1 unit in radius, scaled by
    3.1 × the tree's size, its middle 5.4 × size above the ground */
export const CROWN_SHAPES: CrownShape[] = [
  { seed: 1, scale: [1, 0.92, 1] }, // round: maples, lindens
  { seed: 2, scale: [0.82, 1.18, 0.82] }, // tall: planes, pin oaks
  { seed: 3, scale: [1.2, 0.78, 1.15] }, // spreading: oaks, honey locusts
];

/** Crown meshes: one per broadleaf shape, then the conifers */
export const CONIFER = CROWN_SHAPES.length;
export const CROWN_KINDS = CROWN_SHAPES.length + 1;

function rng(seed: number) {
  let s = seed * 7919 + 13;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Smooth 3D value noise, enough for lumps */
function noise3(x: number, y: number, z: number, seed: number): number {
  const h = (i: number, j: number, k: number) => {
    const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + seed * 13.3) * 43758.5453;
    return n - Math.floor(n);
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - xi);
  const v = f(y - yi);
  const w = f(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

/** Arrays a geometry is assembled from: position, normal, colour (a grey
    shade the tree's own colour multiplies), `leaf` (1 foliage, 0 wood) and
    `lobe`, the normal of the clump of leaves itself (the shader frays its
    edge) where `normal` is bent to the whole crown's */
class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  leaf: number[] = [];
  lobe: number[] = [];
  index: number[] = [];
  vertex(p: THREE.Vector3, n: THREE.Vector3, c: [number, number, number], leaf: number, lobe = n) {
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    this.col.push(c[0], c[1], c[2]);
    this.leaf.push(leaf);
    this.lobe.push(lobe.x, lobe.y, lobe.z);
    return this.pos.length / 3 - 1;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('leaf', new THREE.Float32BufferAttribute(this.leaf, 1));
    g.setAttribute('lobe', new THREE.Float32BufferAttribute(this.lobe, 3));
    if (this.index.length) g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/* --- Leafy crowns --------------------------------------------------------------- */

/** A broadleaf crown in leaf: a clump of noisy lobes */
export function leafyCrown(shape: CrownShape, lobes: number): THREE.BufferGeometry {
  const rand = rng(shape.seed * 31 + lobes);
  const [sx, sy, sz] = shape.scale;
  type Lobe = { c: THREE.Vector3; r: number; tint: number };
  const list: Lobe[] = [{ c: new THREE.Vector3(0, 0.02 * sy, 0), r: 0.6, tint: 0 }];
  // the rest spread over the crown, more of them around the top and sides,
  // fewer underneath, where a crown is flatter
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let k = 0; k < lobes - 1; k++) {
    const t = (k + 0.5) / (lobes - 1);
    const y = 1 - t * 1.55; // +1 … -0.55
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const a = k * golden + rand() * 0.6;
    const d = 0.5 + rand() * 0.14;
    const dir = new THREE.Vector3(Math.cos(a) * ring, y < 0 ? y * 0.7 : y, Math.sin(a) * ring).normalize();
    list.push({
      c: new THREE.Vector3(dir.x * d * sx, dir.y * d * sy, dir.z * d * sz),
      r: (0.34 + rand() * 0.14) * Math.cbrt((sx * sy * sz * 12) / lobes),
      tint: rand() * 2 - 1,
    });
  }

  const out = new Builder();
  const ico = new THREE.IcosahedronGeometry(1, 1); // 80 faces, not indexed
  const unit = ico.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const p = new THREE.Vector3();
  const nl = new THREE.Vector3();
  const nr = new THREE.Vector3();
  const nb = new THREE.Vector3();
  const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const centroid = new THREE.Vector3();
  list.forEach((lobe, li) => {
    for (let f = 0; f < unit.count; f += 3) {
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(unit, f + k);
        // lumpy, as a clump of leaves is
        const bump = 0.84 + 0.32 * noise3(v.x * 1.9 + li * 3.1, v.y * 1.9, v.z * 1.9, shape.seed);
        tri[k].copy(v).multiplyScalar(lobe.r * bump).add(lobe.c);
      }
      // a face buried inside another lobe is never seen
      centroid.copy(tri[0]).add(tri[1]).add(tri[2]).divideScalar(3);
      const buried = list.some((o, oi) => oi !== li && centroid.distanceTo(o.c) < o.r * 0.8);
      if (buried) continue;
      for (let k = 0; k < 3; k++) {
        p.copy(tri[k]);
        nl.copy(p).sub(lobe.c).normalize();
        // the crown's own outward normal (of its ellipsoid), so the whole
        // crown shades as one soft mass and the lobes don't look faceted
        nr.set(p.x / (sx * sx), p.y / (sy * sy), p.z / (sz * sz)).normalize();
        const n = nb.copy(nl).multiplyScalar(0.4).addScaledVector(nr, 0.6).normalize();
        // light: darker deep inside and underneath, lighter at the sunny
        // top, each clump darker on its own underside
        const depth = Math.hypot(p.x / sx, p.y / sy, p.z / sz);
        let shade = 0.4 + 0.38 * THREE.MathUtils.smoothstep(depth, 0.35, 1.05) + 0.13 * n.y + 0.15 * nl.y;
        // and in the creases where one clump meets the next
        let crease = Infinity;
        list.forEach((o, oi) => {
          if (oi !== li) crease = Math.min(crease, p.distanceTo(o.c) / o.r);
        });
        shade *= 0.7 + 0.3 * THREE.MathUtils.smoothstep(crease, 0.95, 1.35);
        shade = THREE.MathUtils.clamp(shade, 0.26, 1.08);
        // each lobe a shade warmer or cooler than the next
        const t = lobe.tint * 0.06;
        out.vertex(p, n, [shade * (1 + t), shade, shade * (1 - t * 1.4)], 1, nl);
      }
    }
  });
  ico.dispose();
  return out.build();
}

/* --- Bare crowns ---------------------------------------------------------------- */

/** A broadleaf crown in winter: limbs forking into twigs, thinning toward
    the edge of the crown it would have in leaf */
export function bareCrown(shape: CrownShape, forks: number): THREE.BufferGeometry {
  const rand = rng(shape.seed * 101 + forks);
  const [sx, sy, sz] = shape.scale;
  const out = new Builder();
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3(1, 0, 0);
  /** how far out of the crown a point is: below 1 inside */
  const reach = (q: THREE.Vector3) => Math.hypot(q.x / (sx * 1.02), (q.y - 0.05) / (sy * (q.y < 0 ? 0.8 : 1.02)), q.z / (sz * 1.02));

  const ax = new THREE.Vector3();
  const ay = new THREE.Vector3();
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  /** a tapered limb from a to b, `sides` round */
  const limb = (a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, ca: number, cb: number) => {
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    ax.crossVectors(dir, Math.abs(dir.y) > 0.95 ? side : up).normalize();
    ay.crossVectors(dir, ax).normalize();
    const base = out.pos.length / 3;
    for (const [c, r, shade] of [
      [a, ra, ca],
      [b, rb, cb],
    ] as const) {
      for (let s = 0; s < sides; s++) {
        const t = (s / sides) * Math.PI * 2;
        n.copy(ax).multiplyScalar(Math.cos(t)).addScaledVector(ay, Math.sin(t));
        p.copy(c).addScaledVector(n, r);
        out.vertex(p, n, [shade, shade * 0.97, shade * 0.95], 0);
      }
    }
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      out.index.push(base + s, base + s1, base + sides + s, base + s1, base + sides + s1, base + sides + s);
    }
  };

  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    // bend a little as it goes, upward and outward
    const to = from.clone().addScaledVector(dir, len);
    for (let k = 0; k < 6 && reach(to) > 0.98; k++) to.lerp(from, 0.2);
    const rEnd = r * (depth >= forks ? 0.35 : 0.7);
    const sides = depth === 0 ? 5 : depth === 1 ? 4 : 3;
    // the wood darkens toward the trunk, the twigs a little paler and warmer
    const shade = (d: number) => 0.78 + 0.28 * (d / forks);
    if (depth < 2) {
      // the big limbs crook once along the way
      const kink = from.clone().lerp(to, 0.45 + rand() * 0.15);
      kink.x += (rand() - 0.5) * len * 0.22;
      kink.y += rand() * len * 0.08;
      kink.z += (rand() - 0.5) * len * 0.22;
      const rKink = (r + rEnd) / 2;
      limb(from, kink, r, rKink, sides, shade(depth), shade(depth + 0.5));
      limb(kink, to, rKink, rEnd, sides, shade(depth + 0.5), shade(depth + 1));
    } else limb(from, to, r, rEnd, sides, shade(depth), shade(depth + 1));
    if (depth >= forks) return;
    const kids = depth === 0 ? 3 : depth === 1 && rand() < 0.4 ? 3 : 2;
    const outward = new THREE.Vector3(to.x, 0, to.z);
    if (outward.lengthSq() > 1e-6) outward.normalize();
    for (let k = 0; k < kids; k++) {
      // the first carries on about the way the limb was going, the others fork off
      const spread = k === 0 ? 0.25 + rand() * 0.2 : 0.55 + rand() * 0.45;
      const axis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(dir).normalize();
      const d = dir
        .clone()
        .applyAxisAngle(axis, spread)
        .addScaledVector(up, 0.18)
        .addScaledVector(outward, 0.16)
        .normalize();
      grow(to, d, len * (0.64 + rand() * 0.16), rEnd * (k === 0 ? 1 : 0.85), depth + 1);
    }
  };

  // the trunk carries on up into the crown, then splits into the main limbs
  const base = new THREE.Vector3(0, -0.66, 0);
  const top = new THREE.Vector3((rand() - 0.5) * 0.06, -0.22 * sy, (rand() - 0.5) * 0.06);
  limb(base, top, 0.05, 0.04, 6, 0.7, 0.74);
  const mains = 4 + Math.floor(rand() * 2);
  for (let k = 0; k < mains; k++) {
    const a = (k / mains) * Math.PI * 2 + rand() * 0.7;
    const rise = 0.6 + rand() * 0.45 + (sy - 1) * 0.8; // tall crowns climb steeper
    const d = new THREE.Vector3(Math.cos(a) * sx, rise, Math.sin(a) * sz).normalize();
    const from = top.clone().addScaledVector(up, (rand() - 0.3) * 0.12);
    grow(from, d, 0.42 + rand() * 0.12, 0.034, 0);
  }
  // a leader up the middle
  grow(top, new THREE.Vector3(0.1, 1, -0.05).normalize(), 0.46 * sy, 0.032, 1);
  return out.build();
}

/* --- Conifers ------------------------------------------------------------------- */

/** A spruce: tiers of drooping, ragged skirts around a spire */
export function coniferCrown(): THREE.BufferGeometry {
  const rand = rng(77);
  const out = new Builder();
  const tiers = 6;
  const sides = 11;
  const bottom = -0.95;
  const top = 1.5;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nr = new THREE.Vector3();
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const y0 = bottom + (top - bottom) * t * 0.92;
    const h = ((top - bottom) / tiers) * 1.55;
    const R = 0.92 * Math.pow(1 - t, 0.85) + 0.1;
    const twist = rand() * Math.PI;
    const apex = out.vertex(p.set(0, y0 + h, 0), n.set(0, 1, 0), [1.04, 1.04, 1.04], 1);
    const mid: number[] = [];
    const rim: number[] = [];
    const hem: number[] = [];
    const under: number[] = [];
    for (let s = 0; s < sides; s++) {
      const a = twist + (s / sides) * Math.PI * 2;
      const jag = s % 2 ? 0.78 : 1.06 + rand() * 0.12;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      // halfway up the skirt
      p.set(cx * R * 0.55 * (0.9 + 0.2 * rand()), y0 + h * 0.42, cz * R * 0.55);
      nr.set(cx, 0.9, cz).normalize();
      mid.push(out.vertex(p, nr, [0.92, 0.92, 0.92], 1));
      // the rim droops at its tips
      p.set(cx * R * jag, y0 - (jag > 1 ? 0.07 : 0), cz * R * jag);
      n.set(cx, 0.45, cz).normalize();
      rim.push(out.vertex(p, n, [0.78 + 0.1 * (jag - 0.8), 0.8, 0.8], 1));
      // underneath, in shade: from just inside the rim, and solid (wood, to the leaf shader:
      // its ragged edge would cut the whole of it away, looked at from the side)
      p.set(cx * R * jag * 0.86, y0 + 0.02, cz * R * jag * 0.86);
      n.set(cx * 0.4, -1, cz * 0.4).normalize();
      hem.push(out.vertex(p, n, [0.34, 0.36, 0.34], 0));
      p.set(cx * R * 0.3, y0 + h * 0.12, cz * R * 0.3);
      n.set(cx * 0.4, -1, cz * 0.4).normalize();
      under.push(out.vertex(p, n, [0.27, 0.29, 0.27], 0));
    }
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      out.index.push(apex, mid[s1], mid[s]);
      out.index.push(mid[s], mid[s1], rim[s], mid[s1], rim[s1], rim[s]);
      out.index.push(hem[s], hem[s1], under[s], hem[s1], under[s1], under[s]);
    }
    const centre = out.vertex(p.set(0, y0 + h * 0.2, 0), n.set(0, -1, 0), [0.22, 0.24, 0.22], 0);
    for (let s = 0; s < sides; s++) out.index.push(under[s], under[(s + 1) % sides], centre);
  }
  return out.build();
}

/* --- Trunks --------------------------------------------------------------------- */

/** A trunk 3.6 units of scale tall to the crown (world.ts trunkRadius is
    its radius a metre up: it tapers from 0.27 to 0.15 as before), flared at
    the root, bending a little, forking into four limbs and a leader */
export function trunkGeometry(): THREE.BufferGeometry {
  const out = new Builder();
  const rand = rng(5);
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3(1, 0, 0);
  const ax = new THREE.Vector3();
  const ay = new THREE.Vector3();
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  /** a tube through the points, radii along it */
  const tube = (pts: THREE.Vector3[], radii: number[], sides: number, lumpy: number) => {
    const base = out.pos.length / 3;
    pts.forEach((c, i) => {
      const dir = (i < pts.length - 1 ? new THREE.Vector3().subVectors(pts[i + 1], c) : new THREE.Vector3().subVectors(c, pts[i - 1])).normalize();
      ax.crossVectors(dir, Math.abs(dir.y) > 0.95 ? side : up).normalize();
      ay.crossVectors(dir, ax).normalize();
      for (let s = 0; s <= sides; s++) {
        const t = (s / sides) * Math.PI * 2;
        n.copy(ax).multiplyScalar(Math.cos(t)).addScaledVector(ay, Math.sin(t));
        // buttresses at the root, gentle ridges up the bark
        const lump = 1 + lumpy * (0.5 + 0.5 * Math.cos(t * 3 + i)) * (i === 0 ? 1 : 0.3);
        p.copy(c).addScaledVector(n, radii[i] * lump);
        out.vertex(p, n, [1, 1, 1], 0);
      }
    });
    for (let i = 0; i < pts.length - 1; i++) {
      for (let s = 0; s < sides; s++) {
        const a = base + i * (sides + 1) + s;
        const b = a + sides + 1;
        out.index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  };
  // the trunk: same taper as before (0.27 → 0.15 over 3.6), a flare at the
  // root, a slight lean and bend
  const hs = [0, 0.3, 1.1, 2.2, 3.6];
  const bend = (h: number) => new THREE.Vector3(0.06 * Math.sin(h * 0.9), h, 0.04 * Math.sin(h * 1.3 + 1));
  tube(
    hs.map(bend),
    hs.map((h) => 0.27 - 0.12 * (h / 3.6) + 0.1 * Math.max(0, 1 - h / 0.45) ** 2),
    8,
    0.12,
  );
  // a leader on up into the crown
  const top = bend(3.6);
  tube([top.clone().setY(3.3), top.clone().add(new THREE.Vector3(-0.05, 0.8, 0.04)), top.clone().add(new THREE.Vector3(-0.02, 1.6, 0.1))], [0.16, 0.11, 0.06], 6, 0);
  // four limbs, curving up and out
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4 + rand() * 0.6;
    const h = 2.6 + rand() * 0.7;
    const out1 = 0.55 + rand() * 0.25;
    const from = bend(h);
    const d1 = new THREE.Vector3(Math.cos(a) * out1, 0.75, Math.sin(a) * out1).normalize();
    const mid = from.clone().addScaledVector(d1, 1.05);
    const d2 = new THREE.Vector3(Math.cos(a) * out1 * 0.6, 1, Math.sin(a) * out1 * 0.6).normalize();
    const end = mid.clone().addScaledVector(d2, 1.0);
    tube([from, mid, end], [0.12, 0.08, 0.035], 5, 0);
  }
  return out.build();
}

/* --- Shading ---------------------------------------------------------------------- */

const LEAF_NOISE = /* glsl */ `
  float lHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float lNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(lHash(i), lHash(i + vec3(1, 0, 0)), u.x), mix(lHash(i + vec3(0, 1, 0)), lHash(i + vec3(1, 1, 0)), u.x), u.y),
      mix(mix(lHash(i + vec3(0, 0, 1)), lHash(i + vec3(1, 0, 1)), u.x), mix(lHash(i + vec3(0, 1, 1)), lHash(i + vec3(1, 1, 1)), u.x), u.y),
      u.z);
  }
`;

/** Teach a crown material its leaves: clumps of light and shade, a ragged
    edge where the crown meets the sky (`ragged`), and sunlight glowing
    through the leaves when you look toward the sun. Wood (leaf 0) is left
    alone. Keeps any patch the material already has. */
export function foliagePatch(material: THREE.Material, detail: TreeDetail) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float leaf;\nattribute vec3 lobe;\nvarying float vLeaf;\nvarying vec3 vLeafAt;\nvarying vec3 vLobe;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLeaf = leaf;
        vLeafAt = position;
        vec3 lobeN = lobe;
        #ifdef USE_INSTANCING
          // (as a normal goes: a tree drawn out tall would have its top's all but lying down, and the
          // ragged edge would cut the whole of the top away)
          mat3 lobeM = mat3(instanceMatrix);
          lobeN /= vec3(dot(lobeM[0], lobeM[0]), dot(lobeM[1], lobeM[1]), dot(lobeM[2], lobeM[2]));
          lobeN = lobeM * lobeN;
        #endif
        vLobe = normalMatrix * lobeN;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vLeaf;\nvarying vec3 vLeafAt;\nvarying vec3 vLobe;\n${LEAF_NOISE}`)
      .replace(
        '#include <color_fragment>',
        `float leafN = 0.5;
        // each finer scale fades out before it is smaller than a pixel or two,
        // so a crown far off doesn't shimmer
        float leafPx = length(fwidth(vLeafAt));
        if (vLeaf > 0.5) {
          // clumps of leaves, lit and shaded
          leafN = mix(0.5, lNoise(vLeafAt * 9.0), 1.0 - smoothstep(0.3, 0.8, leafPx * 9.0));
          ${
            detail.fine
              ? `leafN = mix(leafN, leafN * 0.55 + lNoise(vLeafAt * 24.0 + 4.0) * 0.45, 1.0 - smoothstep(0.3, 0.8, leafPx * 24.0));
          // and single leaves catching the light
          leafN = mix(leafN, leafN * 0.7 + lNoise(vLeafAt * 58.0 + 9.0) * 0.3, 1.0 - smoothstep(0.3, 0.8, leafPx * 58.0));`
              : ''
          }
          diffuseColor.rgb *= 0.58 + 0.62 * smoothstep(0.25, 0.75, leafN);
        }
        #include <color_fragment>`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        ${
          detail.ragged
            ? `if (vLeaf > 0.5) {
          // a ragged edge: toward each clump's outline (the outer third or so
          // of it) the gaps between the leaves open up, more and more
          float facing = abs(dot(normalize(vLobe), normalize(vViewPosition)));
          float near = 1.0 - smoothstep(0.3, 0.8, leafPx * 30.0);
          float gaps = mix(0.5, lNoise(vLeafAt * 30.0 + 2.0), near);
          // (far off, where the gaps are too small to see, only the very rim)
          if (0.5 * (leafN + gaps) < 1.25 - 1.6 * facing - 0.35 * (1.0 - near)) discard;
        }`
            : ''
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#if NUM_DIR_LIGHTS > 0
        if (vLeaf > 0.5) {
          // the sun through the leaves, looking toward it, brightest at the edge
          vec3 toEye = normalize(vViewPosition);
          float back = pow(saturate(dot(-toEye, directionalLights[0].direction)), 3.0);
          float rim = 1.0 - saturate(dot(normal, toEye));
          outgoingLight += diffuseColor.rgb * directionalLights[0].color * back * (0.12 + 0.4 * rim * rim) * (0.6 + 0.6 * leafN);
        }
        #endif
        #include <opaque_fragment>`,
      );
  };
}

/** Furrowed bark, and the London planes' (the paler trunks) cream and olive
    mottling */
export function barkPatch(material: THREE.Material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBarkAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBarkAt;\n${LEAF_NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float furrow = lNoise(vBarkAt * vec3(16.0, 1.8, 16.0));
        float patches = lNoise(vBarkAt * vec3(3.2, 1.6, 3.2) + 7.0);
        #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
          float plane = smoothstep(0.2, 0.3, dot(vColor.rgb, vec3(0.333)));
        #else
          float plane = 0.0;
        #endif
        diffuseColor.rgb *= mix(0.72 + 0.4 * furrow, 1.0, plane * 0.6);
        // planes shed their bark in plates: pale cream where it's fresh, olive-grey where old
        diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.72, 0.74, 0.62), vec3(1.25, 1.2, 1.05), smoothstep(0.45, 0.55, patches)), plane);
        // darker at the root, where the rain splashes
        diffuseColor.rgb *= 0.8 + 0.2 * smoothstep(0.0, 0.8, vBarkAt.y);`,
      );
  };
  material.customProgramCacheKey = () => 'campus-bark';
  material.needsUpdate = true;
}
