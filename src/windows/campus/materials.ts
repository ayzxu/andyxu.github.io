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
  stucco: { base: [112, 100, 90], spread: 14, rows: 18, cols: 12, barrel: false },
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
  stucco: '#8d8479',
};

/* --- Trees ------------------------------------------------------------------- */

/* The trees' shapes and shading are in trees.ts; their colours are here. */

/** The season on campus, set by the scene: the leaves (and the debris of a
    crown knocked flying) take their colours from it */
export const SEASON: { now: Season } = { now: 'summer' };

/** Leaf colours for each season (winter's are the bare twigs'), and a few
    trees ahead or behind it */
const LEAVES: Record<Season, { common: string[]; rare: string[]; share: number }> = {
  spring: { common: ['#79ac46', '#6a9f3d', '#88b852', '#71a548'], rare: ['#f0c3d3', '#f3e9ee', '#e7a9c0'], share: 0.13 },
  summer: { common: ['#5a8a36', '#4b7a2f', '#668f3f', '#537a33', '#729638'], rare: ['#c58a2a', '#b35a24', '#d2a43a'], share: 0.14 },
  autumn: { common: ['#c8862c', '#b5542a', '#d6a23a', '#a8462a', '#c9703a', '#8f9a3c'], rare: ['#5f8f3a', '#6e7f34'], share: 0.18 },
  winter: { common: ['#6f6259', '#675b53', '#76695e', '#6b5f58'], rare: [], share: 0 },
};
/** The spruces and pines: dark blue-green all year, fresher in spring */
const NEEDLES: Record<Season, string[]> = {
  spring: ['#3b5e3a', '#33553a', '#41653f'],
  summer: ['#30503a', '#2b4833', '#36583c'],
  autumn: ['#2f4d37', '#2a4632', '#355439'],
  winter: ['#2c4934', '#27412f', '#325139'],
};
export const LEAF_CLASSIC = ['#6a6a6a', '#5a5a5a', '#747474', '#626262'];
const BARE_CLASSIC = ['#8a8a8a', '#808080', '#909090'];

const treeHash = (i: number) => ((i * 2654435761) >>> 0) % 1000;
/** Tree i is a conifer, green all year (about one in eleven) */
export const isConifer = (i: number) => treeHash(i) >= 910;

/** The leaf colour of tree i this season: mostly the season's colour, a few
    trees ahead or behind it (turning early in summer, still green in autumn,
    in blossom in spring); the conifers green, the rest bare in winter */
export function leafColour(i: number, modern: boolean, season: Season = SEASON.now): string {
  const h = treeHash(i);
  const conifer = isConifer(i);
  if (!modern) return season === 'winter' && !conifer ? BARE_CLASSIC[h % BARE_CLASSIC.length] : LEAF_CLASSIC[h % LEAF_CLASSIC.length];
  if (conifer) return NEEDLES[season][h % NEEDLES[season].length];
  const set = LEAVES[season];
  return h < set.share * 1000 ? set.rare[h % set.rare.length] : set.common[h % set.common.length];
}

/** Bark: mostly grey-brown, the London planes (about one in four broadleaves)
    pale and mottled, the conifers redder */
const BARK = ['#5b5047', '#544a42', '#62564b', '#4f463f'];
const PLANE = ['#9a9380', '#a19a85', '#928b78'];
export function barkColour(i: number, modern: boolean): string {
  if (!modern) return '#4b3d31';
  const h = treeHash(i);
  if (isConifer(i)) return '#5a4436';
  return h % 4 === 1 ? PLANE[h % PLANE.length] : BARK[h % BARK.length];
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

/* Colours the modern ground, paths and lots reach for beyond their palette
   (linear, as THREE.Color keeps them): worn turf at path edges, soil at a
   tree's foot, wet concrete and asphalt under a thaw, slush, brick pavers,
   paint. */
const SURFACE = {
  worn: new THREE.Color('#7a7458'),
  soil: new THREE.Color('#5a4a38'),
  dormant: new THREE.Color('#8a8a5c'),
  wetConcrete: new THREE.Color('#8e8a84'),
  slush: new THREE.Color('#b9bcbe'),
  wetAsphalt: new THREE.Color('#33353a'),
  brick: new THREE.Color('#8f5a45'),
  kerb: new THREE.Color('#a9a49b'),
  lineWhite: new THREE.Color('#d8d6cf'),
  lineYellow: new THREE.Color('#c9a640'),
  /** what the sky's light does to snow in shade: cold, and brighter than it
      would be on grass, for all the light snow scatters about */
  snowShade: new THREE.Vector3(0.88, 0.98, 1.2).multiplyScalar(1.95),
};

/** The lie of the snow (and, gently, of the turf): long low drifts, in
    metres, with their slope from the noise's own derivative, so a normal can
    lean with them without sampling the noise again */
const DRIFTS = /* glsl */ `
  vec3 gNoiseD(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 du = 6.0 * f * (1.0 - f);
    float a = gHash(i);
    float b = gHash(i + vec2(1.0, 0.0));
    float c = gHash(i + vec2(0.0, 1.0));
    float d = gHash(i + vec2(1.0, 1.0));
    float k = a - b - c + d;
    return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * vec2(b - a + k * u.y, c - a + k * u.x));
  }
  /* height (x) and slope (yz) */
  vec3 drifts(vec2 p) {
    vec3 n = gNoiseD(p * 0.05) * vec3(1.0, 0.05, 0.05) * 1.15;
    // (the second turned a little, so the two grids never line up)
    vec3 m = gNoiseD(mat2(0.8, -0.6, 0.6, 0.8) * p * 0.16 + 3.1) * vec3(1.0, 0.16, 0.16) * 0.32;
    n += vec3(m.x, mat2(0.8, 0.6, -0.6, 0.8) * m.yz);
    #ifdef GROUND_FINE
      n += gNoiseD(p * 0.6 + 7.7) * vec3(1.0, 0.6, 0.6) * 0.045;
    #endif
    return n;
  }
`;

/** Teach a ground material to colour itself from the mask, with mottling
    so a lawn isn't a flat sheet of green. The modern look adds the rest:
    mowing stripes and lusher patches, turf worn thin beside the paths, and
    in winter snow that lies in drifts, banks up along the paths, thins at
    the foot of trees and walls, glints in the sun and goes cold blue in
    shade. `fine` adds the smallest ripple of the drifts. */
export function patchGroundMaterial(material: THREE.MeshStandardMaterial, colours: GroundColours, modern = false, fine = true) {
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
    shader.uniforms.uWorn = { value: SURFACE.worn };
    shader.uniforms.uSoil = { value: SURFACE.soil };
    shader.uniforms.uDormant = { value: SURFACE.dormant };
    shader.uniforms.uSlush = { value: SURFACE.slush };
    shader.uniforms.uSnowShade = { value: SURFACE.snowShade };
    if (modern) shader.defines = { ...shader.defines, GROUND_MODERN: '' };
    if (modern && fine) shader.defines = { ...shader.defines, GROUND_FINE: '' };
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
        uniform vec3 uWorn;
        uniform vec3 uSoil;
        uniform vec3 uDormant;
        uniform vec3 uSlush;
        uniform vec3 uSnowShade;
        ${NOISE}
        #ifdef GROUND_MODERN
          ${DRIFTS}
          /* the mask's A: above a half, beside a path or lot; below, a foot */
          float gBeside(vec2 p) { return texture2D(uMask, (p - uMaskOrigin) / uMaskSize).a; }
        #endif`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 groundMask = texture2D(uMask, (vGround - uMaskOrigin) / uMaskSize);
        float broad = gFbm(vGround * 0.045);
        float fine = gNoise(vGround * 0.9);
        #ifdef GROUND_MODERN
          float gNear = 1.0 - smoothstep(50.0, 260.0, length(vViewPosition));
          float edge = clamp((groundMask.a - 0.502) * 2.0, 0.0, 1.0);
          float foot = clamp((0.502 - groundMask.a) * 2.0, 0.0, 1.0);
          vec3 drift = drifts(vGround);
          // lawns: dry and lush patches, a finer mottle, stripes from the
          // mower along the Cut's axis (faded out before they'd shimmer)
          vec3 lawn = mix(uLawn, uLawnDry, smoothstep(0.35, 0.8, broad));
          lawn *= 1.0 - 0.13 * smoothstep(0.5, 0.85, gNoise(vGround * 0.23 + 11.0));
          lawn *= 0.91 + 0.16 * mix(0.5, fine, gNear);
          float mow = dot(vGround, vec2(0.956, -0.294)) / 2.4;
          float mowW = fwidth(mow);
          float stripe = smoothstep(-0.25 - mowW, 0.25 + mowW, sin(mow * 3.14159));
          lawn *= 1.0 + (stripe - 0.5) * 0.11 * (1.0 - smoothstep(0.12, 0.4, mowW)) * groundMask.g;
          lawn = mix(lawn, lawn * vec3(1.06, 1.04, 0.9), stripe * 0.4 * groundMask.g);
          // worn thin where people cut the corner off a path, shaded and
          // mulched at a tree's foot
          float wear = smoothstep(0.45, 1.0, edge) * smoothstep(0.25, 0.75, gNoise(vGround * 0.6 + 2.0));
          lawn = mix(lawn, uWorn, wear * 0.5);
          lawn = mix(lawn * (1.0 - 0.18 * foot), uSoil, smoothstep(0.75, 1.0, foot) * 0.5);
          vec3 pave = uPave * (0.93 + 0.12 * gNoise(vGround * 0.35));
          pave = mix(pave, pave * 0.82, foot * 0.6);
          vec3 woods = uWoods * (0.8 + 0.35 * broad);
          // snow: whole on the lawns (thin at the feet of trees and walls,
          // where the dormant turf shows), thinner in the woods, patchy on
          // bare ground; banked up beside the paths, grey where the plough
          // threw the slush
          float lie = smoothstep(0.25, 0.75, drift.x);
          float thin = smoothstep(0.3, 0.85, foot) * (0.6 + 0.4 * gNoise(vGround * 1.3));
          float lawnCover = uSnow * (1.0 - 0.92 * thin);
          float woodsCover = uSnow * (0.62 + 0.3 * lie);
          float paveCover = uSnow * clamp(0.3 + 0.5 * lie + 0.6 * edge, 0.0, 1.0);
          // (whiter than white: snow throws back nearly all of the low winter light)
          vec3 snowy = uSnowColour * 1.28 * (0.97 + 0.03 * fine + 0.04 * gNear * (gNoise(vGround * 3.1) - 0.5)) * mix(vec3(0.93, 0.96, 1.0), vec3(1.0), lie);
          vec3 banked = mix(uSnowColour * 1.34, uSlush, smoothstep(0.85, 1.0, edge) * (0.2 + 0.3 * fine));
          snowy = mix(snowy, banked, smoothstep(0.3, 0.9, edge));
          lawn = mix(mix(lawn, uDormant, uSnow * thin), snowy, lawnCover);
          woods = mix(woods, snowy * 0.92, woodsCover);
          pave = mix(pave, snowy, paveCover);
          vec3 ground = mix(pave, lawn, groundMask.g);
          ground = mix(ground, woods, groundMask.b * (1.0 - groundMask.g));
          float gSnowy = mix(mix(paveCover, lawnCover, groundMask.g), woodsCover, groundMask.b * (1.0 - groundMask.g));
          diffuseColor.rgb = ground;
          // the slope the shading leans with: drifts and banks under snow,
          // a gentle roll to the turf
          float b0 = smoothstep(0.15, 0.95, edge);
          vec2 bank = vec2(smoothstep(0.15, 0.95, clamp((gBeside(vGround + vec2(0.8, 0.0)) - 0.502) * 2.0, 0.0, 1.0)) - b0,
                           smoothstep(0.15, 0.95, clamp((gBeside(vGround + vec2(0.0, 0.8)) - 0.502) * 2.0, 0.0, 1.0)) - b0) / 0.8;
          vec2 gSlope = drift.yz * mix(0.35, 1.0, gSnowy) * (0.5 + 0.5 * gNear) + bank * 0.45 * gSnowy;
        #else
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
          diffuseColor.rgb = ground;
        #endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        #ifdef GROUND_MODERN
          normal = normalize(normal - (viewMatrix * vec4(gSlope.x, 0.0, gSlope.y, 0.0)).xyz);
        #endif`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        #ifdef GROUND_MODERN
          // snow in shade: the sky's light, cold and doubled back on itself
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), uSnowShade, gSnowy);
          #if NUM_DIR_LIGHTS > 0
            // glints: here and there a facet of ice turned to throw the sun
            // into your eye; they come and go as you move
            vec2 sparkCell = floor(vGround * 3.5);
            vec2 sparkAt = fract(vGround * 3.5) - 0.5 - (vec2(gHash(sparkCell + 3.3), gHash(sparkCell + 7.1)) - 0.5) * 0.6;
            float spark = step(0.84, gHash(sparkCell)) * (1.0 - smoothstep(0.03, 0.09, length(sparkAt))) * gSnowy * gNear;
            if (spark > 0.0) {
              vec3 facet = normalize(geometryNormal + (vec3(gHash(sparkCell + 1.7), gHash(sparkCell + 5.3), gHash(sparkCell + 9.1)) - 0.5) * 0.7);
              float glint = pow(max(dot(facet, normalize(directLight.direction + geometryViewDir)), 0.0), 120.0);
              reflectedLight.directSpecular += directLight.color * glint * spark * 6.0;
            }
          #endif
        #endif`,
      );
  };
  material.customProgramCacheKey = () => `campus-ground-${modern ? (fine ? 'fine' : 'modern') : 'classic'}`;
  material.needsUpdate = true;
}

/** A wet, glossy finish where the thaw lies (patched into roughness) */
const WET_ROUGH = /* glsl */ `
  #include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.42, gWet);
`;

/** Roads, walks and bridge decks (modern): concrete scored into slabs with a
    darker kerb, wide walks edged in brick pavers; asphalt grained and worn
    along the wheel tracks, with faded paint. In winter the walks are
    shovelled to wet concrete, slush at their sides and snow banked at their
    edges; the roads wet and salted, slush in the gutters. */
export function patchPathMaterial(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    for (const [k, v] of Object.entries(SURFACE)) shader.uniforms[`u_${k}`] = { value: v };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPath;\nattribute vec2 aRoad;\nvarying vec4 vPath;\nvarying vec2 vRoad;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPath = aPath;\nvRoad = aRoad;\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vPath;
        varying vec2 vRoad;
        varying vec2 vGround;
        uniform float uSnow;
        uniform vec3 uSnowColour;
        uniform vec3 u_wetConcrete;
        uniform vec3 u_slush;
        uniform vec3 u_wetAsphalt;
        uniform vec3 u_brick;
        uniform vec3 u_kerb;
        uniform vec3 u_lineWhite;
        uniform vec3 u_lineYellow;
        ${NOISE}
        /* a line of paint or a joint, w wide, at distance d, antialiased over aa
           (the fwidth of the smooth coordinate d is measured in) */
        float gLine(float d, float w, float aa) { aa += 0.001; return 1.0 - smoothstep(w * 0.5 - aa * 0.5, w * 0.5 + aa, abs(d)); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float across = vPath.x;
        float along = vPath.y;
        float halfW = abs(vPath.z);
        float kerbFace = step(vPath.z, 0.0);
        float kind = floor(vPath.w + 0.01);
        float down = vPath.w - kind;
        float side = abs(across);
        // (derivatives taken here, outside the branches)
        float aW = fwidth(across);
        float lW = fwidth(along);
        float gNear = 1.0 - smoothstep(40.0, 200.0, length(vViewPosition));
        float grain = mix(0.5, gNoise(vGround * 7.0), gNear);
        float blot = gNoise(vGround * 0.4 + 5.0);
        vec3 c = diffuseColor.rgb;
        float gWet = 0.0;
        if (kind < 0.5 || kind > 1.5) {
          // concrete: slabs about as long as they are wide, each a shade off
          float n = max(1.0, floor(halfW * 2.0 / 1.5 + 0.5));
          float slab = halfW * 2.0 / n;
          vec2 sl = vec2((across + halfW) / slab, along / slab);
          c *= 0.94 + 0.08 * gHash(floor(sl) + kind * 17.0) + 0.06 * (grain - 0.5) - 0.05 * smoothstep(0.6, 0.9, blot);
          vec2 slW = vec2(aW, lW) / slab;
          float joint = max(gLine(fract(sl.x + 0.5) - 0.5, 0.025 / slab, slW.x), gLine(fract(sl.y + 0.5) - 0.5, 0.025 / slab, slW.y));
          joint *= 1.0 - smoothstep(0.05, 0.2, slW.y);
          c *= 1.0 - 0.28 * joint * (1.0 - kerbFace);
          // a wide walk wears a band of brick pavers along each side
          if (halfW > 2.5) {
            float band = step(halfW - 0.95, side) * step(side, halfW - 0.18);
            vec2 bk = vec2(along / 0.2, (side - halfW) / 0.1);
            bk.x += 0.5 * mod(floor(bk.y), 2.0);
            vec2 bkW = vec2(lW / 0.2, aW / 0.1);
            float fade = 1.0 - smoothstep(0.15, 0.45, bkW.x);
            vec3 brick = u_brick * (0.88 + 0.24 * gHash(floor(bk)));
            float mortar = max(gLine(fract(bk.x + 0.5) - 0.5, 0.1, bkW.x), gLine(fract(bk.y + 0.5) - 0.5, 0.16, bkW.y)) * fade;
            c = mix(c, mix(mix(u_brick, brick, fade), u_kerb, mortar * 0.6), band);
          }
          // the kerb: a granite-grey edge, darker down its face
          c = mix(c, u_kerb * 0.82, smoothstep(halfW - 0.16, halfW - 0.1, side) * (1.0 - kerbFace));
          c = mix(c, u_kerb * (0.78 - 0.3 * down), kerbFace);
          // winter: shovelled to wet concrete with a bloom of salt, slush to
          // the sides, a bank of snow along each edge
          float clear = side / halfW;
          vec3 wet = u_wetConcrete * (0.9 + 0.2 * grain) * (c / max(diffuseColor.rgb, vec3(0.01)));
          wet = mix(wet, u_slush * 0.95, smoothstep(0.62, 0.95, gNoise(vGround * 1.7 + 9.0)) * 0.6);
          float slushy = smoothstep(0.45, 0.85, clear + 0.25 * (blot - 0.5));
          float banked = smoothstep(0.78, 0.92, clear + 0.18 * (gNoise(vGround * 1.1) - 0.5)) + kerbFace * (1.0 - down * 0.5);
          vec3 winter = mix(wet, u_slush, slushy * 0.75);
          winter = mix(winter, uSnowColour * (0.94 + 0.06 * grain), clamp(banked, 0.0, 1.0));
          c = mix(c, winter, uSnow);
          gWet = uSnow * (1.0 - slushy) * (1.0 - clamp(banked, 0.0, 1.0));
        } else {
          // asphalt: an aggregate grain, patches, the wheels' tracks polished
          // lighter with a dark drip of oil between them, faded paint
          c *= 0.93 + 0.12 * (grain - 0.5) + 0.12 * (gNoise(vGround * 0.15) - 0.5) - 0.06 * smoothstep(0.62, 0.8, blot);
          float lanes = halfW >= 6.0 ? 2.0 : 1.0;
          float laneW = halfW / lanes;
          float inLane = fract(side / laneW) - 0.5;
          float sideW = aW;
          float tracks = gLine(abs(inLane) * laneW - 0.85, 0.5, sideW);
          float drip = gLine(inLane * laneW, 0.45, sideW);
          c *= 1.0 + 0.09 * tracks - 0.1 * drip * (0.5 + 0.5 * blot);
          float worn = 0.55 + 0.45 * smoothstep(0.3, 0.7, gNoise(vGround * 0.8 + 1.0));
          // (no paint or gutter across a crossing: where another road joins, plain asphalt, with a
          // stop line a little short of it)
          float open = smoothstep(0.0, 0.6, vRoad.x);
          float oneWay = step(0.5, mod(vRoad.y, 2.0));
          float stops = step(1.5, vRoad.y);
          // (which way the crossing lies: the lane running toward it is the one that stops)
          float toward = -sign(dFdx(vRoad.x) * dFdx(along) + dFdy(vRoad.x) * dFdy(along));
          if (halfW >= 4.0 || oneWay > 0.5) {
            float white = gLine(side - (halfW - 0.4), 0.12, sideW);
            float yellow = 0.0;
            float dash = 0.0;
            if (oneWay > 0.5) {
              // one carriageway: lanes right across it, white dashes between them, a yellow edge on the left
              float n = max(1.0, floor((halfW * 2.0 - 0.8) / 3.5 + 0.5));
              float w = (halfW * 2.0 - 0.8) / n;
              float inW = (across + halfW - 0.4) / w;
              dash = n > 1.5 ? gLine((fract(inW + 0.5) - 0.5) * w, 0.1, sideW) * step(0.5, inW) * step(inW, n - 0.5) * step(fract(along / 9.0), 0.33) : 0.0;
            } else {
              yellow = gLine(side - 0.11, 0.1, sideW);
              dash = lanes > 1.5 ? gLine(side - laneW, 0.1, sideW) * step(fract(along / 9.0), 0.33) : 0.0;
            }
            float stop = stops * (1.0 - oneWay) * gLine(vRoad.x - 1.2, 0.4, lW) * step(0.0, across * toward) * step(side, halfW - 0.4);
            c = mix(c, u_lineYellow, yellow * 0.8 * worn * open);
            c = mix(c, u_lineWhite, max(max(white, dash) * open, stop) * 0.75 * worn);
          }
          // the gutter and the kerb
          c = mix(c, u_kerb * 0.9, smoothstep(halfW - 0.32, halfW - 0.26, side) * (1.0 - kerbFace) * open);
          c = mix(c, u_kerb * (0.85 - 0.35 * down), kerbFace);
          // winter: wet, salted, slush heaped in the gutters
          float clear = side / halfW;
          vec3 wet = u_wetAsphalt * (0.92 + 0.16 * grain) * (1.0 + 0.25 * tracks);
          wet = mix(wet, u_slush * 0.6, (0.12 + 0.2 * smoothstep(0.4, 0.8, blot)) * (1.0 - tracks));
          float slushy = smoothstep(0.78, 0.9, clear + 0.12 * (gNoise(vGround * 0.9) - 0.5));
          vec3 winter = mix(wet, mix(u_slush, uSnowColour, 0.5 + 0.3 * grain), slushy);
          c = mix(c, mix(winter, uSnowColour, kerbFace * 0.8), uSnow);
          gWet = uSnow * (1.0 - slushy) * (1.0 - kerbFace);
        }
        diffuseColor.rgb = c;`,
      )
      .replace('#include <roughnessmap_fragment>', WET_ROUGH);
  };
  material.customProgramCacheKey = () => 'campus-paths';
  material.needsUpdate = true;
}

/** Car parks and plazas (modern): plazas in scored concrete or brick
    pavers laid along the plaza's long side; car parks in asphalt with oil
    in the bays and faded bay lines. In winter the plazas are cleared but
    for patches of packed snow, the car parks ploughed into heaps. */
export function patchLotMaterial(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    for (const [k, v] of Object.entries(SURFACE)) shader.uniforms[`u_${k}`] = { value: v };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aLot;\nvarying vec4 vLot;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLot = aLot;\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vLot;
        varying vec2 vGround;
        uniform float uSnow;
        uniform vec3 uSnowColour;
        uniform vec3 u_wetConcrete;
        uniform vec3 u_slush;
        uniform vec3 u_wetAsphalt;
        uniform vec3 u_brick;
        uniform vec3 u_kerb;
        uniform vec3 u_lineWhite;
        ${NOISE}
        float gLine(float d, float w, float aa) { aa += 0.001; return 1.0 - smoothstep(w * 0.5 - aa * 0.5, w * 0.5 + aa, abs(d)); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 dir = normalize(vLot.zw);
        vec2 uv = vec2(dot(vGround, dir), dot(vGround, vec2(-dir.y, dir.x)));
        vec2 uvW = fwidth(uv);
        float gNear = 1.0 - smoothstep(40.0, 200.0, length(vViewPosition));
        float grain = mix(0.5, gNoise(vGround * 7.0), gNear);
        float blot = gNoise(vGround * 0.4 + 5.0);
        float heap = smoothstep(0.58, 0.78, gNoise(vGround * 0.09 + 3.0) * 0.7 + gNoise(vGround * 0.31) * 0.3);
        vec3 c = diffuseColor.rgb;
        float gWet = 0.0;
        if (vLot.x > 0.5) {
          if (vLot.y > 0.5) {
            // brick pavers in running bond
            vec2 bk = uv / vec2(0.2, 0.1);
            bk.x += 0.5 * mod(floor(bk.y), 2.0);
            vec2 bkW = uvW / vec2(0.2, 0.1);
            float fade = 1.0 - smoothstep(0.15, 0.45, bkW.x);
            c = u_brick * mix(1.0, 0.86 + 0.28 * gHash(floor(bk)), fade);
            float mortar = max(gLine(fract(bk.x + 0.5) - 0.5, 0.1, bkW.x), gLine(fract(bk.y + 0.5) - 0.5, 0.16, bkW.y)) * fade;
            c = mix(c, u_kerb, mortar * 0.55);
            c *= 0.95 + 0.1 * (grain - 0.5) - 0.06 * smoothstep(0.6, 0.85, blot);
          } else {
            // concrete in 1.5 m squares
            vec2 sl = uv / 1.5;
            c *= 0.94 + 0.08 * gHash(floor(sl)) + 0.06 * (grain - 0.5) - 0.05 * smoothstep(0.6, 0.9, blot);
            vec2 slW = uvW / 1.5;
            float joint = max(gLine(fract(sl.x + 0.5) - 0.5, 0.018, slW.x), gLine(fract(sl.y + 0.5) - 0.5, 0.018, slW.y));
            c *= 1.0 - 0.26 * joint * (1.0 - smoothstep(0.05, 0.2, slW.x));
          }
          vec3 wet = mix(u_wetConcrete * (c / max(diffuseColor.rgb, vec3(0.01))), u_brick * 0.6, step(0.5, vLot.y));
          vec3 winter = mix(wet, u_slush, smoothstep(0.5, 0.8, gNoise(vGround * 0.5 + 2.0)) * 0.5);
          float packed = smoothstep(0.55, 0.72, gNoise(vGround * 0.25 + 1.0) * 0.75 + 0.25 * gNoise(vGround * 0.9) + 0.1 * grain);
          winter = mix(winter, uSnowColour * 0.95, max(packed, heap));
          c = mix(c, winter, uSnow);
          gWet = uSnow * (1.0 - max(packed, heap));
        } else {
          // asphalt with bays: two rows of 5 m bays either side of a 6.4 m aisle
          c *= 0.93 + 0.12 * (grain - 0.5) + 0.1 * (gNoise(vGround * 0.15) - 0.5);
          float row = mod(uv.y, 16.4);
          float bay = step(row, 5.0) + step(11.4, row);
          float bayW = uvW.x / 2.6;
          float line = gLine(fract(uv.x / 2.6 + 0.5) - 0.5, 0.1 / 2.6, bayW) * bay;
          line *= 0.5 + 0.5 * smoothstep(0.3, 0.7, gNoise(vGround * 0.8));
          c *= 1.0 - 0.12 * bay * smoothstep(0.45, 0.8, gNoise(vGround * 0.7 + 4.0));
          c = mix(c, u_lineWhite, line * 0.6 * (1.0 - smoothstep(0.1, 0.3, bayW)));
          vec3 winter = u_wetAsphalt * (0.92 + 0.16 * grain);
          winter = mix(winter, u_slush * 0.65, 0.15 + 0.25 * smoothstep(0.4, 0.8, blot));
          winter = mix(winter, uSnowColour * (0.92 + 0.08 * grain), heap);
          c = mix(c, winter, uSnow);
          gWet = uSnow * (1.0 - heap);
        }
        diffuseColor.rgb = c;`,
      )
      .replace('#include <roughnessmap_fragment>', WET_ROUGH);
  };
  material.customProgramCacheKey = () => 'campus-lots';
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

/** Where grass may grow and how the ground lies, for grass that isn't the
    campus's own: a mask (R: grass grows) over `maskSize` metres from
    `maskOrigin`, and heights on a grid. The vectors are read every frame,
    so whoever owns them can move the window. */
export type GrassField = {
  mask: THREE.Texture;
  maskOrigin: THREE.Vector2;
  maskSize: THREE.Vector2;
  heights: THREE.Texture;
  gridOrigin: THREE.Vector2;
  gridCell: number;
  gridSize: THREE.Vector2;
};

/** Something flat lying on it (campusLife.ts Flat) */
type Flat = { x: number; z: number; yaw: number; wide: number; long: number };
/** At most this many of them are near enough at once to matter */
const FLATS = 8;

export function createGrass(count: number, colours: { base: THREE.Color; tip: THREE.Color }, field?: GrassField, flats: Flat[] = []): Grass {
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

  const m = field ? { texture: field.mask, origin: field.maskOrigin, size: field.maskSize } : groundMask();
  const t = field ? { texture: field.heights, origin: field.gridOrigin, cell: field.gridCell, size: field.gridSize } : terrainTexture();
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
    // what's lying on it near by: the middle and which way it goes; half its size
    uFlats: { value: 0 },
    uFlatAt: { value: Array.from({ length: FLATS }, () => new THREE.Vector4()) },
    uFlatHalf: { value: Array.from({ length: FLATS }, () => new THREE.Vector2()) },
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
        uniform int uFlats;
        uniform vec4 uFlatAt[${FLATS}];
        uniform vec2 uFlatHalf[${FLATS}];
        varying float vTip;
        varying float vTone;
        // 0 under anything lying there, 1 a hand's width off it (a blade leans
        // over what's beside it, so those by its edge are short)
        float clearOfFlats(vec2 p) {
          float c = 1.0;
          for (int i = 0; i < uFlats; i++) {
            vec2 d = p - uFlatAt[i].xy;
            vec2 way = uFlatAt[i].zw;
            vec2 off = abs(vec2(d.x * way.y - d.y * way.x, dot(d, way))) - uFlatHalf[i];
            c = min(c, smoothstep(0.02, 0.2, max(off.x, off.y)));
          }
          return c;
        }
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
      .replace(
        '#include <beginnormal_vertex>',
        'vec3 objectNormal = vec3(0.0, 1.0, 0.0);',
      )
      .replace(
        '#include <begin_vertex>',
        `vec2 spot = uCentre + (fract(aBlade.xy - uCentre / uTile) - 0.5) * uTile;
        vec2 on = (spot - uMaskOrigin) / uMaskSize;
        // (past the edge of the map there's no knowing: its last row went on
        // out over the city at the height of the edge, up in the air)
        float known = on.x > 0.0 && on.y > 0.0 && on.x < 1.0 && on.y < 1.0 ? 1.0 : 0.0;
        vec4 here = texture2D(uMask, on);
        float away = length(spot - uCentre);
        float grow = known * smoothstep(0.45, 0.75, here.r) * smoothstep(uTile * 0.5, uTile * 0.18, away) * clearOfFlats(spot);
        float tall = aBlade.z * grow;
        float turn = aBlade.w * 6.2831853;
        // (narrower as it shortens, too: not a wide stub at the edge of the lawn)
        vec3 blade = vec3(position.x * (0.028 + 0.02 * fract(aBlade.w * 7.13)) * (0.3 + 0.7 * grow), position.y * tall, 0.0);
        vec3 transformed = vec3(blade.x * cos(turn), blade.y, blade.x * sin(turn));
        float gust = sin(uTime * 1.6 + spot.x * 0.21 + spot.y * 0.13) * 0.6 + sin(uTime * 3.1 + spot.x * 0.83 - spot.y * 0.41) * 0.25;
        float bend = (0.32 + 0.28 * gust) * position.y * position.y * tall;
        transformed.xz += vec2(0.83, 0.45) * bend + vec2(cos(turn * 3.0), sin(turn * 3.0)) * 0.12 * tall * position.y;
        transformed.y -= bend * 0.35;
        transformed += vec3(spot.x, groundHeight(spot) + 0.015, spot.y);
        vTip = position.y;
        vTone = fract(aBlade.w * 13.7);`,
      )
      // where none grows, none's drawn: folded flat to nothing they still
      // caught a pixel here and there, specks all over the paths and courts
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nif (grow < 0.06) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      // (lit as the lawn under it is, from above and on both sides: with no
      // normals of its own three lights a blade flat, by the way it's turned,
      // and most came out as black ticks on a bright lawn)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;')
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
      let n = 0;
      for (const f of flats) {
        if (n >= FLATS || Math.hypot(f.x - cx, f.z - cz) > tile / 2 + 1.5) continue;
        uniforms.uFlatAt.value[n].set(f.x, f.z, Math.sin(f.yaw), Math.cos(f.yaw));
        uniforms.uFlatHalf.value[n].set(f.wide, f.long);
        n++;
      }
      uniforms.uFlats.value = n;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
