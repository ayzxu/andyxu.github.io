/* materials — what the campus is made of (the facades and flat roofs are
   painted in facades.ts). Pitched roofs are tiled per style. The
   ground colours itself from the map's mask (world.ts): crisp lawn edges,
   mottled grass, woods. Blades of grass grow only on the lawns, in a tile
   that follows the camera, bent by the wind. Tree crowns are spheres pushed
   into lumps of foliage by noise, in three shapes, swaying a little. The
   seasons colour the leaves, and in winter snow settles on the lawns, the
   roofs and the tops of the trees, and the trees that drop their leaves go
   bare. */

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundMask, terrainTexture, type BuildingStyle } from './world';
import type { Season } from './graphics';

/** Deterministic noise, so the roofs are the same on every visit */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/* --- Pitched roofs ------------------------------------------------------------ */

type Tiling = { base: [number, number, number]; spread: number; rows: number; cols: number; barrel: boolean };

/* CMU's Hornbostel buildings wear red clay barrel tile; Oakland's stone
   churches and halls slate; the houses asphalt shingle */
const TILINGS: Record<BuildingStyle, Tiling> = {
  cmu: { base: [158, 78, 54], spread: 26, rows: 12, cols: 16, barrel: true },
  stone: { base: [86, 90, 98], spread: 12, rows: 16, cols: 10, barrel: false },
  house: { base: [88, 80, 76], spread: 14, rows: 18, cols: 12, barrel: false },
  plain: { base: [104, 102, 98], spread: 10, rows: 18, cols: 12, barrel: false },
  limestone: { base: [158, 78, 54], spread: 26, rows: 12, cols: 16, barrel: true },
  aluminium: { base: [120, 124, 128], spread: 8, rows: 18, cols: 12, barrel: false },
  zinc: { base: [60, 63, 66], spread: 8, rows: 18, cols: 12, barrel: false },
  glass: { base: [104, 102, 98], spread: 10, rows: 18, cols: 12, barrel: false },
  concrete: { base: [104, 102, 98], spread: 10, rows: 18, cols: 12, barrel: false },
};

const tileCache = new Map<BuildingStyle, THREE.CanvasTexture>();

/** A roof's covering, 4 m square: courses of tiles or shingles running
    along the eave (u), overlapping up the slope (v) */
export function roofTiles(style: BuildingStyle, maxAnisotropy = 8): THREE.CanvasTexture {
  const hit = tileCache.get(style);
  if (hit) return hit;
  const t = TILINGS[style];
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rand = rng(style.length * 104729 + 3);
  const [r, gr, b] = t.base;
  g.fillStyle = `rgb(${r * 0.55},${gr * 0.55},${b * 0.55})`;
  g.fillRect(0, 0, size, size);
  const rh = size / t.rows;
  const cw = size / t.cols;
  for (let row = 0; row < t.rows; row++) {
    const y = size - (row + 1) * rh; // courses from the eave up
    const off = t.barrel ? 0 : (row % 2) * cw * 0.5;
    for (let col = -1; col < t.cols; col++) {
      const x = col * cw + off;
      const d = (rand() - 0.5) * t.spread;
      const weathered = rand() < 0.08 ? -18 : 0;
      const c = (k: number, v: number) => Math.max(0, Math.min(255, Math.round((v + d + weathered) * k)));
      if (t.barrel) {
        // a half-round tile: lit along its crown, shaded at its sides
        const grad = g.createLinearGradient(x, 0, x + cw, 0);
        grad.addColorStop(0, `rgb(${c(0.62, r)},${c(0.62, gr)},${c(0.62, b)})`);
        grad.addColorStop(0.45, `rgb(${c(1.08, r)},${c(1.08, gr)},${c(1.08, b)})`);
        grad.addColorStop(1, `rgb(${c(0.58, r)},${c(0.58, gr)},${c(0.58, b)})`);
        g.fillStyle = grad;
        g.fillRect(x + 1, y, cw - 2, rh + 2);
      } else {
        g.fillStyle = `rgb(${c(1, r)},${c(1, gr)},${c(1, b)})`;
        g.fillRect(x + 0.5, y, cw - 1, rh);
      }
      // the shadow the course above casts on this one
      const sh = g.createLinearGradient(0, y, 0, y + rh * 0.35);
      sh.addColorStop(0, 'rgba(0,0,0,0.38)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh;
      g.fillRect(x, y, cw, rh * 0.35);
    }
  }
  // streaks of grime down the slope
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(30,26,20,${0.03 + rand() * 0.05})`;
    g.fillRect(rand() * size, rand() * size, 1 + rand() * 3, 20 + rand() * 60);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tileCache.set(style, tex);
  return tex;
}

/** Flat roofs: the colour their membrane (facades.ts roofMembrane) is
    tinted, light grey on the campus, tar on the houses, the Gates and
    Hillman Centers' green roofs */
export const ROOF_COLOURS: Record<BuildingStyle, string> = {
  cmu: '#b3b3ae',
  stone: '#a49e94',
  house: '#77706a',
  plain: '#b6b5af',
  limestone: '#b5b3ac',
  aluminium: '#b9bdc0',
  zinc: '#8e9a6c',
  glass: '#aeb2b4',
  concrete: '#aca69b',
};

/* --- Trees ------------------------------------------------------------------- */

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

export type CrownShape = { seed: number; scale: [number, number, number] };

export const CROWN_SHAPES: CrownShape[] = [
  { seed: 1, scale: [1, 0.92, 1] }, // round
  { seed: 2, scale: [0.82, 1.18, 0.82] }, // tall
  { seed: 3, scale: [1.2, 0.78, 1.15] }, // spreading
];

/** A unit-ish crown, centred on the origin, with vertex colours for shading */
export function crownGeometry(shape: CrownShape): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const colour = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const big = noise3(v.x * 1.6 + 5, v.y * 1.6, v.z * 1.6, shape.seed);
    const small = noise3(v.x * 4.2, v.y * 4.2 + 3, v.z * 4.2, shape.seed + 7);
    const r = 0.78 + 0.32 * big + 0.12 * small;
    // flatter underneath, as a crown is
    const y = v.y < 0 ? v.y * 0.72 : v.y;
    pos.setXYZ(i, v.x * r * shape.scale[0], y * r * shape.scale[1], v.z * r * shape.scale[2]);
    const shade = THREE.MathUtils.clamp(0.55 + 0.32 * (v.y * 0.5 + 0.5) + 0.35 * (r - 0.95), 0.35, 1.05);
    colour[i * 3] = colour[i * 3 + 1] = colour[i * 3 + 2] = shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  g.computeVertexNormals();
  return g;
}

/** A trunk 1 unit of scale tall to the crown, forking into three limbs */
export function trunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.15, 0.27, 3.6, 8, 1);
  trunk.translate(0, 1.8, 0);
  parts.push(trunk);
  for (const [a, lean] of [
    [0.3, 0.55],
    [2.4, 0.5],
    [4.3, 0.62],
  ]) {
    const limb = new THREE.CylinderGeometry(0.06, 0.12, 2.2, 6, 1);
    limb.translate(0, 1.1, 0);
    limb.rotateZ(lean);
    limb.rotateY(a);
    limb.translate(0, 3.1, 0);
    parts.push(limb);
  }
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** The season on campus, set by the scene: the leaves (and the debris of a
    crown knocked flying) take their colours from it */
export const SEASON: { now: Season } = { now: 'summer' };

/** Leaf colours for each season. The first `evergreen` of winter's are the
    pines and hollies that keep theirs; the rest are bare twigs. */
const LEAVES: Record<Season, { common: string[]; rare: string[]; share: number }> = {
  spring: { common: ['#79ac46', '#6a9f3d', '#88b852', '#71a548'], rare: ['#f0c3d3', '#f3e9ee', '#e7a9c0'], share: 0.13 },
  summer: { common: ['#5f8f3a', '#4f7f31', '#6e9a45', '#587f36', '#7a9d3f'], rare: ['#c58a2a', '#b35a24', '#d2a43a'], share: 0.14 },
  autumn: { common: ['#c8862c', '#b5542a', '#d6a23a', '#a8462a', '#c9703a', '#8f9a3c'], rare: ['#5f8f3a', '#6e7f34'], share: 0.18 },
  winter: { common: ['#8a7d71', '#958779', '#7f7268', '#8f8276'], rare: ['#2f4a30', '#36553a', '#2b4430'], share: 0.2 },
};
export const LEAF_CLASSIC = ['#6a6a6a', '#5a5a5a', '#747474', '#626262'];
const BARE_CLASSIC = ['#8a8a8a', '#808080', '#909090'];

/** The leaf colour of tree i this season: mostly the season's colour, a few
    trees ahead or behind it (turning early in summer, still green in autumn,
    in blossom in spring, evergreen in winter) */
export function leafColour(i: number, modern: boolean, season: Season = SEASON.now): string {
  const h = ((i * 2654435761) >>> 0) % 1000;
  const set = LEAVES[season];
  const rare = h < set.share * 1000;
  if (!modern) return season === 'winter' && !rare ? BARE_CLASSIC[h % BARE_CLASSIC.length] : LEAF_CLASSIC[h % LEAF_CLASSIC.length];
  return rare ? set.rare[h % set.rare.length] : set.common[h % set.common.length];
}

/** Sway a material's vertices with the wind, more the higher they are.
    `time` is shared and updated by the caller. */
export function windPatch(material: THREE.Material, time: { value: number }, amount: number, key: string) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 rootPos = instanceMatrix[3].xyz;
        #else
          vec3 rootPos = vec3(0.0);
        #endif
        float sway = sin(uWindTime * 1.15 + rootPos.x * 0.07 + rootPos.z * 0.05) * 0.6
                   + sin(uWindTime * 2.3 + rootPos.z * 0.11) * 0.3;
        float lift = max(0.0, transformed.y + 1.0);
        transformed.x += sway * ${amount.toFixed(3)} * lift;
        transformed.z += cos(uWindTime * 1.7 + rootPos.x * 0.09) * ${(amount * 0.6).toFixed(3)} * lift;`,
      );
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}

/* --- Snow ------------------------------------------------------------------------ */

/** How much snow lies on the campus, 0…1, and its colour. Shared by every
    material that can carry it; the scene eases the amount with the light. */
export const SNOW = { amount: { value: 0 }, colour: { value: new THREE.Color('#f2f5f9') } };

const SNOW_NOISE = /* glsl */ `
  float sHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float sNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(sHash(i), sHash(i + vec3(1, 0, 0)), u.x), mix(sHash(i + vec3(0, 1, 0)), sHash(i + vec3(1, 1, 0)), u.x), u.y),
      mix(mix(sHash(i + vec3(0, 0, 1)), sHash(i + vec3(1, 0, 1)), u.x), mix(sHash(i + vec3(0, 1, 1)), sHash(i + vec3(1, 1, 1)), u.x), u.y),
      u.z);
  }
`;

/** Let snow settle on whatever in a material faces up: flat roofs whole,
    pitched ones in drifts, the tops of tree crowns. With `bare` (a uniform,
    1 in winter) a crown thins to twigs unless it is an evergreen, told by its
    green. Keeps any patch the material already has (the wind's). */
export function snowPatch(material: THREE.Material, key: string, bare?: { value: number }) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    shader.uniforms.uBare = bare ?? { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowUp;\nvarying vec3 vSnowAt;\nvarying vec3 vSnowLocal;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 snowN = objectNormal;
        vec4 snowP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          snowN = mat3(instanceMatrix) * snowN;
          snowP = instanceMatrix * snowP;
        #endif
        vSnowUp = normalize(mat3(modelMatrix) * snowN).y;
        vSnowAt = (modelMatrix * snowP).xyz;
        vSnowLocal = transformed;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnow;
        uniform vec3 uSnowColour;
        uniform float uBare;
        varying float vSnowUp;
        varying vec3 vSnowAt;
        varying vec3 vSnowLocal;
        ${SNOW_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float bareTwig = 0.0;
        #ifdef USE_COLOR
          if (uBare > 0.5 && vColor.g < vColor.r * 1.15) {
            // twigs: a fine haze of them, thinning toward the crown's edge
            float twig = sNoise(vSnowLocal * 13.0) * 0.55 + sNoise(vSnowLocal * 37.0) * 0.45;
            if (twig < 0.57) discard;
            bareTwig = 1.0;
          }
        #endif
        float settle = smoothstep(0.42, 0.82, vSnowUp) * (0.72 + 0.28 * sNoise(vSnowAt * 0.6));
        // (bare twigs hold none of it)
        diffuseColor.rgb = mix(diffuseColor.rgb, uSnowColour, uSnow * settle * (1.0 - bareTwig));`,
      );
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}

/* --- The ground and the grass ---------------------------------------------------- */

const NOISE = /* glsl */ `
  float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float gNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float gFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * gNoise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

export type GroundColours = { pavement: THREE.Color; lawn: THREE.Color; lawnDry: THREE.Color; woods: THREE.Color };

/** Teach a ground material to colour itself from the mask, with mottling
    so a lawn isn't a flat sheet of green */
export function patchGroundMaterial(material: THREE.MeshStandardMaterial, colours: GroundColours) {
  const m = groundMask();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMask = { value: m.texture };
    shader.uniforms.uMaskOrigin = { value: m.origin };
    shader.uniforms.uMaskSize = { value: m.size };
    shader.uniforms.uPave = { value: colours.pavement };
    shader.uniforms.uLawn = { value: colours.lawn };
    shader.uniforms.uLawnDry = { value: colours.lawnDry };
    shader.uniforms.uWoods = { value: colours.woods };
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGround;
        uniform sampler2D uMask;
        uniform vec2 uMaskOrigin;
        uniform vec2 uMaskSize;
        uniform vec3 uPave;
        uniform vec3 uLawn;
        uniform vec3 uLawnDry;
        uniform vec3 uWoods;
        uniform float uSnow;
        uniform vec3 uSnowColour;
        ${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 groundMask = texture2D(uMask, (vGround - uMaskOrigin) / uMaskSize);
        float broad = gFbm(vGround * 0.045);
        float fine = gNoise(vGround * 0.9);
        vec3 lawn = mix(uLawn, uLawnDry, smoothstep(0.35, 0.8, broad)) * (0.9 + 0.18 * fine);
        vec3 pave = uPave * (0.93 + 0.12 * gNoise(vGround * 0.35));
        vec3 woods = uWoods * (0.8 + 0.35 * broad);
        // snow: whole on the lawns, thinner in the woods, a dusting on paving
        float drift = smoothstep(0.3, 0.65, gFbm(vGround * 0.12 + 7.0));
        vec3 snowy = uSnowColour * (0.93 + 0.07 * fine);
        lawn = mix(lawn, snowy, uSnow * (0.84 + 0.16 * drift));
        woods = mix(woods, snowy * 0.9, uSnow * (0.62 + 0.3 * drift));
        pave = mix(pave, snowy, uSnow * 0.18 * drift);
        vec3 ground = mix(pave, lawn, groundMask.g);
        ground = mix(ground, woods, groundMask.b * (1.0 - groundMask.g));
        diffuseColor.rgb = ground;`,
      );
  };
  material.customProgramCacheKey = () => 'campus-ground';
  material.needsUpdate = true;
}

/* --- The grass --------------------------------------------------------------- */

export type Grass = {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardMaterial>;
  /** call each frame with the time and the point the tile centres on */
  update(time: number, centreX: number, centreZ: number): void;
  dispose(): void;
};

/** About this many blades a square metre */
const DENSITY = 70;

export function createGrass(count: number, colours: { base: THREE.Color; tip: THREE.Color }): Grass {
  const tile = Math.sqrt(count / DENSITY);

  // one blade: a tapering strip in 4 segments, 0…1 tall, centred on x
  const levels = [0, 0.3, 0.58, 0.82, 1];
  const widths = [1, 0.86, 0.64, 0.36, 0];
  const pos: number[] = [];
  levels.forEach((y, i) => {
    if (widths[i] === 0) pos.push(0, y, 0);
    else pos.push(-0.5 * widths[i], y, 0, 0.5 * widths[i], y, 0);
  });
  const index: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  index.push(6, 7, 8);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  const seeds = new Float32Array(count * 4);
  let s = 1234567;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = rand();
    seeds[i * 4 + 1] = rand();
    seeds[i * 4 + 2] = 0.09 + rand() * rand() * 0.2; // height, mostly short
    seeds[i * 4 + 3] = rand();
  }
  geometry.setAttribute('aBlade', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;

  const m = groundMask();
  const t = terrainTexture();
  const uniforms = {
    uTime: { value: 0 },
    uCentre: { value: new THREE.Vector2() },
    uTile: { value: tile },
    uMask: { value: m.texture },
    uMaskOrigin: { value: m.origin },
    uMaskSize: { value: m.size },
    uHeights: { value: t.texture },
    uGridOrigin: { value: t.origin },
    uGridCell: { value: t.cell },
    uGridSize: { value: t.size },
    uBase: { value: colours.base },
    uTip: { value: colours.tip },
  };

  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aBlade;
        uniform float uTime;
        uniform vec2 uCentre;
        uniform float uTile;
        uniform sampler2D uMask;
        uniform vec2 uMaskOrigin;
        uniform vec2 uMaskSize;
        uniform sampler2D uHeights;
        uniform vec2 uGridOrigin;
        uniform float uGridCell;
        uniform vec2 uGridSize;
        varying float vTip;
        varying float vTone;
        float groundHeight(vec2 p) {
          vec2 g = (p - uGridOrigin) / uGridCell;
          vec2 c = clamp(floor(g), vec2(0.0), uGridSize - 2.0);
          vec2 f = clamp(g - c, 0.0, 1.0);
          ivec2 i = ivec2(c);
          float a = texelFetch(uHeights, i, 0).r;
          float b = texelFetch(uHeights, i + ivec2(1, 0), 0).r;
          float d = texelFetch(uHeights, i + ivec2(0, 1), 0).r;
          float e = texelFetch(uHeights, i + ivec2(1, 1), 0).r;
          // the same triangles as the terrain mesh, not bilinear
          return f.x + f.y <= 1.0 ? a + (b - a) * f.x + (d - a) * f.y : e + (d - e) * (1.0 - f.x) + (b - e) * (1.0 - f.y);
        }`,
      )
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace(
        '#include <begin_vertex>',
        `vec2 spot = uCentre + (fract(aBlade.xy - uCentre / uTile) - 0.5) * uTile;
        vec4 here = texture2D(uMask, (spot - uMaskOrigin) / uMaskSize);
        float away = length(spot - uCentre);
        float grow = smoothstep(0.45, 0.75, here.r) * smoothstep(uTile * 0.5, uTile * 0.18, away);
        float tall = aBlade.z * grow;
        float turn = aBlade.w * 6.2831853;
        vec3 blade = vec3(position.x * (0.028 + 0.02 * fract(aBlade.w * 7.13)), position.y * tall, 0.0);
        vec3 transformed = vec3(blade.x * cos(turn), blade.y, blade.x * sin(turn));
        float gust = sin(uTime * 1.6 + spot.x * 0.21 + spot.y * 0.13) * 0.6 + sin(uTime * 3.1 + spot.x * 0.83 - spot.y * 0.41) * 0.25;
        float bend = (0.32 + 0.28 * gust) * position.y * position.y * tall;
        transformed.xz += vec2(0.83, 0.45) * bend + vec2(cos(turn * 3.0), sin(turn * 3.0)) * 0.12 * tall * position.y;
        transformed.y -= bend * 0.35;
        transformed += vec3(spot.x, groundHeight(spot) + 0.015, spot.y);
        vTip = position.y;
        vTone = fract(aBlade.w * 13.7);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uBase;
        uniform vec3 uTip;
        varying float vTip;
        varying float vTone;`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( mix(uBase, uTip, vTip) * (0.86 + 0.24 * vTone), opacity );',
      );
  };
  material.customProgramCacheKey = () => 'campus-grass';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.userData.noAO = true;

  return {
    mesh,
    update(time, cx, cz) {
      uniforms.uTime.value = time;
      uniforms.uCentre.value.set(cx, cz);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
