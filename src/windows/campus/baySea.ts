/* baySea — the bay and the ocean: one sheet of water, out to the horizon,
   that follows the camera. What it does with the card depends on the water
   setting (graphics.ts):

   - simple: a flat sheet, its ripples only drawn;
   - waves: it moves. Swell from the west, chop off the wind, gusts that
     darken it, white water where it breaks on the ocean side;
   - reflections: and it mirrors what stands beside it, drawn a second time
     upside down.

   `seaAt` is how high it is anywhere, for what floats. */

import * as THREE from 'three';
import type { WaterSetting } from './graphics';
import type { World } from './outskirts';
import { LAND } from './landPatch';

/** The swell: direction it runs (x, z), length (m), height of it in the bay and in the open ocean (m) */
const SWELL: [number, number, number, number, number][] = [
  [0.94, 0.34, 62, 0.05, 0.75],
  [0.99, -0.12, 34, 0.09, 0.3],
  [0.78, 0.62, 19, 0.09, 0.12],
  [0.86, -0.5, 11.5, 0.05, 0.06],
];
/** the city's own x where the ocean starts, and where it's all ocean */
const OCEAN = [-5600, -7400] as const;
const G = 9.8;

const speed = (length: number) => Math.sqrt((G * 2 * Math.PI) / length);
const sea01 = (x: number) => Math.min(1, Math.max(0, (x - OCEAN[0]) / (OCEAN[1] - OCEAN[0])));

/** How far above its level the water is at a place (the campus's frame, `dx` the city's own shift) */
export function seaAt(x: number, z: number, t: number, dx: number): number {
  const open = sea01(x - dx);
  let y = 0;
  for (const [ux, uz, length, bay, ocean] of SWELL) y += (bay + (ocean - bay) * open) * Math.sin(((ux * (x - dx) + uz * z) * 2 * Math.PI) / length - speed(length) * t);
  return y;
}

/** The same, in a shader: `swell(where, how open the sea is there, when)`, and how open that is */
const f = (v: number) => v.toFixed(5);
export const SWELL_GLSL = `
  float seaOpen(float x) { return clamp((x - ${f(OCEAN[0])}) / ${f(OCEAN[1] - OCEAN[0])}, 0.0, 1.0); }
  float swell(vec2 at, float open, float t) {
    return ${SWELL.map(([ux, uz, length, bay, ocean]) => `mix(${f(bay)}, ${f(ocean)}, open) * sin(dot(vec2(${f(ux)}, ${f(uz)}), at) * ${f((2 * Math.PI) / length)} - ${f(speed(length))} * t)`).join('\n      + ')};
  }`;

/** The chop, as a picture that repeats: slopes across and along in red and green, how high in blue */
function chop(): THREE.DataTexture {
  const n = 256;
  const waves: [number, number, number, number][] = [];
  let seed = 7;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 46; i++) {
    const k = 1.5 + 17 * random() ** 1.7;
    // (mostly off the west wind)
    const a = (random() + random() + random() - 1.5) * 1.5;
    const [kx, kz] = [Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k)];
    if (!kx && !kz) continue;
    waves.push([kx, kz, random() * 6.283, 0.9 / Math.hypot(kx, kz) ** 1.25]);
  }
  const h = new Float32Array(n * n);
  const [c, s] = [new Float32Array(n * waves.length), new Float32Array(n * waves.length)];
  waves.forEach(([, kz, p], w) => {
    for (let j = 0; j < n; j++) [c[w * n + j], s[w * n + j]] = [Math.cos((kz * j * 2 * Math.PI) / n + p), Math.sin((kz * j * 2 * Math.PI) / n + p)];
  });
  waves.forEach(([kx, , , a], w) => {
    for (let i = 0; i < n; i++) {
      const [ci, si] = [Math.cos((kx * i * 2 * Math.PI) / n) * a, Math.sin((kx * i * 2 * Math.PI) / n) * a];
      for (let j = 0; j < n; j++) h[j * n + i] += ci * c[w * n + j] - si * s[w * n + j];
    }
  });
  const data = new Uint8Array(n * n * 4);
  const at = (i: number, j: number) => {
    const v = h[((j + n) % n) * n + ((i + n) % n)];
    // (sharper at the crests than in the troughs)
    return v + 0.35 * v * v;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 4;
      data[o] = Math.max(0, Math.min(255, 128 + (at(i + 1, j) - at(i - 1, j)) * 330));
      data[o + 1] = Math.max(0, Math.min(255, 128 + (at(i, j + 1) - at(i, j - 1)) * 330));
      data[o + 2] = Math.max(0, Math.min(255, 128 + at(i, j) * 60));
      data[o + 3] = 255;
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** The shore: how high the land is over the sea (red: half is the shoreline)
    and how far off it is (green: 0 … 500 m), over the whole of the world */
const SHORE = 32;
function shoreOf(world: World, level: number): { texture: THREE.DataTexture; x0: number; z0: number; w: number; h: number } {
  const { land } = world;
  const cols = Math.floor(((land.cols - 1) * land.cell) / SHORE);
  const rows = Math.floor(((land.rows - 1) * land.cell) / SHORE);
  const data = new Uint8Array(cols * rows * 4);
  const far = new Float32Array(cols * rows).fill(1e6);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const y = world.coarse(land.x0 + (c + 0.5) * SHORE, land.z0 + (r + 0.5) * SHORE) - level;
      data[(r * cols + c) * 4] = Math.max(0, Math.min(255, 128 + y * 32));
      if (y > 0) far[r * cols + c] = 0;
    }
  // (how far to land: two sweeps, near enough round)
  const reach = (o: number, c: number, r: number, d: number) => {
    if (c >= 0 && r >= 0 && c < cols && r < rows) far[o] = Math.min(far[o], far[r * cols + c] + d);
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) for (const [i, j, d] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.41], [1, -1, 1.41]]) reach(r * cols + c, c + i, r + j, d);
  for (let r = rows - 1; r >= 0; r--) for (let c = cols - 1; c >= 0; c--) for (const [i, j, d] of [[1, 0, 1], [0, 1, 1], [1, 1, 1.41], [-1, 1, 1.41]]) reach(r * cols + c, c + i, r + j, d);
  for (let i = 0; i < far.length; i++) data[i * 4 + 1] = Math.min(255, (far[i] * SHORE * 255) / 500);
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, x0: land.x0, z0: land.z0, w: cols * SHORE, h: rows * SHORE };
}

/** A sheet of rings round the middle, closer together near it, out past the horizon */
function rings(simple: boolean): THREE.BufferGeometry {
  const around = simple ? 64 : 144;
  const radii = [0];
  for (let r = simple ? 40 : 2.5; r < 62000; r *= simple ? 1.9 : 1.105) radii.push(r);
  const pos: number[] = [];
  const index: number[] = [];
  radii.forEach((r, k) => {
    for (let i = 0; i < around; i++) {
      const a = ((i + (k % 2) / 2) / around) * Math.PI * 2;
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
    if (!k) return;
    const [p, q] = [(k - 1) * around, k * around];
    for (let i = 0; i < around; i++) {
      const j = (i + 1) % around;
      if (k > 1) index.push(p + i, p + j, q + i);
      index.push(q + i, k > 1 ? p + j : p, q + j);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  return g;
}

function seaMaterial(setting: WaterSetting, uniforms: Record<string, { value: unknown }>) {
  const m = new THREE.MeshStandardMaterial({ color: '#2a4d55', roughness: 0.12, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 3 });
  const moving = setting !== 'simple';
  const mirror = setting === 'reflections';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uEye: LAND.uEye, uHole: LAND.uHole });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform float uShift; uniform mat4 uMirrorAt;
        varying vec3 vSea; varying float vOpen; ${mirror ? 'varying vec4 vMirror;' : ''}
        ${SWELL_GLSL}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 sAt = (modelMatrix * vec4(position, 1.0)).xyz;
        sAt.x -= uShift;
        vOpen = seaOpen(sAt.x);
        ${
          moving
            ? 'transformed.y += (1.0 - smoothstep(260.0, 900.0, length(position.xz))) * swell(sAt.xz, vOpen, uTime);'
            : ''
        }
        vSea = vec3(sAt.x, transformed.y, sAt.z);
        ${mirror ? 'vMirror = uMirrorAt * vec4((modelMatrix * vec4(position, 1.0)).xyz, 1.0);' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform float uBright; uniform sampler2D uChop; uniform sampler2D uShore; uniform vec4 uShoreAt; uniform vec2 uEye; uniform float uHole; uniform float uShift;
        ${mirror ? 'uniform sampler2D uMirror; varying vec4 vMirror;' : ''}
        varying vec3 vSea; varying float vOpen;
        vec2 sSlope; float sFoam; float sGust;
        vec3 sTap(float size, vec2 drift) { return texture2D(uChop, (vSea.xz + drift * uTime) / size).rgb * 2.0 - 1.0; }
        // a whitecap: one to a cell at most, breaking, spreading and gone in a few seconds
        vec3 sHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
        float sCap(vec2 at, float cell, float chance, float ragged) {
          vec2 q = at / cell;
          vec2 i = floor(q);
          float beat = uTime * (0.16 + 0.1 * sHash(vec3(i, 3.0)).x) + sHash(vec3(i, 9.0)).y * 7.0;
          vec3 h = sHash(vec3(i, 20.0 + mod(floor(beat), 500.0)));
          float age = fract(beat);
          vec2 d = (fract(q) - 0.5 - (h.xy - 0.5) * 0.45) * cell;
          d = vec2(d.x + 0.25 * d.y * (h.x - 0.5), d.y);
          float reach = length(d / (cell * vec2(0.055 + 0.05 * age, 0.16 + 0.08 * h.y)));
          return step(h.z, chance) * (1.0 - smoothstep(0.35, 1.0, reach + ragged)) * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.3, 1.0, age));
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 sUv = (vSea.xz - uShoreAt.xy) / uShoreAt.zw;
        vec4 sShore = texture2D(uShore, clamp(sUv, 0.0, 1.0));
        float sEdge = max(max(-sUv.x, sUv.x - 1.0), max(-sUv.y, sUv.y - 1.0)) * uShoreAt.z;
        float sLand = sShore.r * 255.0 / 32.0 - 4.0;
        float sAway = distance(vSea.xz + vec2(uShift, 0.0), uEye);
        // (past the chunks the ground's sunk out of the way: the sea mustn't come in over it)
        if (sEdge < 0.0 && sAway > uHole - 40.0 && sLand > -0.9) discard;
        float sOff = sEdge > 0.0 ? 500.0 : sShore.g * 500.0;
        float sFar = smoothstep(60.0, 2600.0, sAway);
        sGust = texture2D(uChop, vSea.xz / 1370.0 + vec2(uTime * 0.0016, 0.0)).b * 0.6 + texture2D(uChop, vSea.zx / 530.0 - vec2(uTime * 0.0035, 0.0)).b * 0.4;
        vec3 sA = sTap(9.0, vec2(-0.95, 0.16));
        vec3 sB = sTap(31.0, vec2(-1.7, -0.5));
        vec3 sC = sTap(113.0, vec2(-3.1, 0.9));
        float sWind = mix(0.55, 1.35, smoothstep(0.36, 0.62, sGust)) * mix(0.8, 1.25, vOpen);
        float sNear = 1.0 - smoothstep(12.0, 110.0, sAway);
        vec3 sD = sTap(2.7, vec2(-0.5, 0.31));
        sSlope = (sD.xy * 0.2 * sNear + sA.xy * 0.24 * (1.0 - sFar) + sB.xy * 0.17 * (1.0 - 0.6 * sFar) + sC.xy * 0.12) * sWind;
        // green in the shallows, and grey-blue out in the deep
        vec3 sDeep = mix(vec3(0.020, 0.062, 0.074), vec3(0.012, 0.052, 0.078), vOpen);
        vec3 sShoal = mix(vec3(0.082, 0.150, 0.128), vec3(0.110, 0.200, 0.180), vOpen);
        diffuseColor.rgb = mix(sShoal, sDeep, smoothstep(4.0, mix(90.0, 260.0, vOpen), sOff));
        diffuseColor.rgb *= 0.86 + 0.3 * smoothstep(0.3, 0.7, sGust);
        sFoam = 0.0;
        ${
          moving
            ? `// white horses, where it blows
        vec3 sFine = texture2D(uChop, vec2(vSea.x * 0.7, vSea.z) / 3.1 + vec2(uTime * 0.05, 0.0)).rgb * 2.0 - 1.0;
        float sWeb = smoothstep(0.05, 0.42, abs(sFine.z) * 0.6 + sA.z * 0.5 + 0.12);
        // (few of them inside the Gate: only where a gust's on the water)
        float sBlow = smoothstep(0.46, 0.68, sGust + 0.12 * vOpen) * mix(0.24, 0.6, vOpen);
        float sRag = 0.55 * (0.5 - 0.5 * sFine.z) + 0.25 * sD.z;
        sFoam = max(sCap(vSea.xz + 3.7, 6.5, sBlow * 0.7, sRag), sCap(vSea.xz * vec2(0.93, 1.0), 15.0, sBlow, sRag)) * (1.0 - smoothstep(350.0, 1100.0, sAway)) * 0.85;
        // a line of it along the shore, and on the ocean side the breakers coming in
        float sLace = 0.5 + 0.5 * (sA.z * 0.6 + sB.z * 0.6);
        sFoam = max(sFoam, (1.0 - smoothstep(2.0, 11.0, sOff + sB.z * 5.0 + 2.0 * sin(uTime * 0.7 + vSea.z * 0.05))) * smoothstep(0.3, 0.75, sLace) * mix(0.35, 1.0, sWeb) * mix(0.0, 0.75, smoothstep(0.05, 0.5, vOpen)));
        float sSurf = smoothstep(0.55, 1.0, vOpen) * (1.0 - smoothstep(120.0, 230.0, sOff)) * step(1.0, sOff);
        if (sSurf > 0.0) {
          float sLine = sOff + 16.0 * sC.z + 7.0 * sin(vSea.z * 0.021 + 1.3) + uTime * 5.2;
          float sIn = fract(sLine / 52.0);
          float sBreak = smoothstep(0.0, 0.05, sIn) * (1.0 - smoothstep(0.08, mix(0.9, 0.38, smoothstep(20.0, 200.0, sOff)), sIn));
          sFoam = max(sFoam, sSurf * sBreak * smoothstep(0.12, 0.62, sLace + 0.25 * sBreak) * smoothstep(-0.55, 0.25, sin(vSea.z * 0.017 + floor(sLine / 52.0) * 2.4) + 0.5 * (1.0 - smoothstep(10.0, 90.0, sOff))));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.84), clamp(sFoam, 0.0, 1.0));`
            : ''
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.07, 0.3, sFar), 0.95, clamp(sFoam, 0.0, 1.0));')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 sUp = normalize(vec3(-sSlope.x, 1.0, -sSlope.y) * vec3(mix(1.0, 0.55, sFar), 1.0, mix(1.0, 0.55, sFar)));
        normal = normalize((viewMatrix * vec4(sUp, 0.0)).xyz);
        // (a wave's far side is hidden behind its near one: what you see, faces you)
        if (dot(normal, normalize(vViewPosition)) < 0.02) normal = normalize(normal + normalize(vViewPosition) * (0.04 - dot(normal, normalize(vViewPosition))));`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          #ifdef ENVMAP_TYPE_PMREM
            // what a rough sea gives back: never the ground, more of the sky overhead than of the pale edge of it, and no cloud's outline
            vec3 sBack = transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryNormal), viewMatrix);
            sBack = normalize(vec3(sBack.x, abs(sBack.y) + 0.16, sBack.z));
            radiance = textureLod(envMap, envMapRotation * sBack, roughnessToMip(max(material.roughness, 0.34))).rgb * envMapIntensity;
          #endif
          // (the bay's silty: it never quite gives back the sky's own blue)
          radiance = mix(radiance, dot(radiance, vec3(0.3, 0.55, 0.15)) * vec3(0.9, 1.02, 1.0), 0.38);
          radiance *= uBright * mix(1.0, 0.62, pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.0));
          ${
            mirror
              ? `// (all the little faces a pixel holds, each tipped its own way, draw what's mirrored out up and down)
          vec2 sBend = vec2(sSlope.x, sSlope.y * 0.6 - abs(sSlope.x) * 0.4) * mix(0.15, 0.05, sFar);
          vec3 sSeen = vec3(0.0);
          for (int i = -3; i <= 3; i++) {
            float k = float(i) / 3.0;
            vec2 sIn = vMirror.xy / vMirror.w + sBend * (1.0 + 0.5 * k) + vec2(0.012 * k, mix(0.1, 0.03, sFar) * k);
            sSeen += textureLod(uMirror, clamp(sIn, 0.01, 0.99), 2.2).rgb * (1.0 - 0.6 * abs(k));
          }
          sSeen /= 4.6;
          sSeen = mix(sSeen, dot(sSeen, vec3(0.3, 0.55, 0.15)) * vec3(0.9, 1.02, 1.0), 0.25);
          radiance = mix(sSeen, radiance, 0.28 + 0.42 * smoothstep(1500.0, 6000.0, sAway));`
              : ''
          }
        #endif`,
      )
      .replace(
        '#include <fog_fragment>',
        // (the sea's edge goes into the haze sooner than the hills do)
        '#ifdef USE_FOG\n gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar * 0.92, vFogDepth));\n#endif',
      );
  };
  m.customProgramCacheKey = () => `bay-sea-${setting}`;
  return m;
}

export type BaySea = {
  mesh: THREE.Mesh;
  update(camera: THREE.Camera, time: number, env: number): void;
  dispose(): void;
};

/** What's left out of the mirrored drawing: set on an object's userData */
export const NO_MIRROR = 'noMirror';

export function makeSea(world: World, setting: WaterSetting): BaySea {
  const level = world.sea ?? 0;
  const shore = shoreOf(world, level);
  const waves = chop();
  const uTime = { value: 0 };
  const uBright = { value: 6 };
  const uMirrorAt = { value: new THREE.Matrix4() };
  const uMirror = { value: null as THREE.Texture | null };
  const material = seaMaterial(setting, {
    uTime,
    uBright,
    uMirror,
    uMirrorAt,
    uShift: { value: world.def.dx },
    uChop: { value: waves },
    uShore: { value: shore.texture },
    uShoreAt: { value: new THREE.Vector4(shore.x0 - world.def.dx, shore.z0, shore.w, shore.h) },
  });
  const geometry = rings(setting === 'simple');
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = level;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;

  // the mirror: the whole scene again from under the water, at half size
  let target: THREE.WebGLRenderTarget | null = null;
  if (setting === 'reflections') {
    target = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, samples: 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    uMirror.value = target.texture;
    const eye = new THREE.PerspectiveCamera();
    const size = new THREE.Vector2();
    const plane = new THREE.Plane();
    const clip = new THREE.Vector4();
    const q = new THREE.Vector4();
    let last = -1;
    let busy = false;
    mesh.onBeforeRender = (gl, scene, camera) => {
      const cam = camera as THREE.PerspectiveCamera;
      if (busy || !cam.isPerspectiveCamera || cam.position.y < level + 0.3 || last === uTime.value) return;
      last = uTime.value;
      busy = true;
      gl.getDrawingBufferSize(size);
      const [w, h] = [Math.max(64, Math.min(1024, Math.round(size.x / 2))), Math.max(64, Math.min(1024, Math.round(size.y / 2)))];
      if (target!.width !== w || target!.height !== h) target!.setSize(w, h);
      // the same eye, as far below the water as this is above it
      cam.updateMatrixWorld();
      const flip = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, 2 * level, 0);
      eye.matrixAutoUpdate = false;
      eye.matrixWorld.multiplyMatrices(flip, cam.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1));
      eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
      eye.matrixWorldAutoUpdate = false;
      eye.projectionMatrix.copy(cam.projectionMatrix);
      eye.far = cam.far;
      uMirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
      // (nothing under the water: its near plane laid along the surface)
      plane.setComponents(0, 1, 0, -level + 0.05).applyMatrix4(eye.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = eye.projectionMatrix;
      q.set((Math.sign(clip.x) + p.elements[8]) / p.elements[0], (Math.sign(clip.y) + p.elements[9]) / p.elements[5], -1, (1 + p.elements[10]) / p.elements[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      [p.elements[2], p.elements[6], p.elements[10], p.elements[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
      eye.projectionMatrixInverse.copy(p).invert();
      const hidden: THREE.Object3D[] = [];
      scene.traverseVisible((o) => {
        if (o === mesh || o.userData[NO_MIRROR]) hidden.push(o);
      });
      for (const o of hidden) o.visible = false;
      const before = gl.getRenderTarget();
      const [shadows, tone, clear] = [gl.shadowMap.autoUpdate, gl.toneMapping, gl.autoClear];
      gl.shadowMap.autoUpdate = false;
      gl.toneMapping = THREE.NoToneMapping;
      gl.autoClear = true;
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(scene, eye);
      gl.setRenderTarget(before);
      [gl.shadowMap.autoUpdate, gl.toneMapping, gl.autoClear] = [shadows, tone, clear];
      for (const o of hidden) o.visible = true;
      busy = false;
    };
  }

  return {
    mesh,
    update(camera, time, env) {
      // (it's drawn round the eye, a whole number of metres at a time)
      mesh.position.set(Math.round(camera.position.x), level, Math.round(camera.position.z));
      uTime.value = time;
      // (the sky's own light in it, however low the scene keeps its reflections for everything else)
      uBright.value = Math.min(9, 0.86 / Math.max(0.05, env));
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      waves.dispose();
      shore.texture.dispose();
      target?.dispose();
    },
  };
}

/** Ocean Beach's back edge, by the Great Highway: no sand east of this (the city's own x) */
export const BEACH_EAST = -7990;
/** The ocean's sand, for the ground's shader (photoPatch, cityGround.ts):
    warm where it's dry, rippled by the wind, dark and smooth where the last
    wave left it wet */
export const beachSand = (dx: number, sea: number) => `
        float sBack = ${f(dx - 8166)} + (vCityAt.y - 400.0) * 0.068;
        float sDry = (1.0 - smoothstep(sBack - 16.0, sBack + 3.0 * pNoise(vCityAt * 0.2), vCityAt.x)) * smoothstep(-900.0, -700.0, vCityAt.y);
        if (sDry > 0.0) {
          float sHigh = vCityUp - ${f(sea)};
          float sRipple = sin(vCityAt.x * 5.2 + 3.0 * pNoise(vCityAt * 0.35) + vCityAt.y * 0.7) * 0.5 + 0.5;
          vec3 sSand = vec3(0.56, 0.455, 0.315) * (0.86 + 0.2 * pNoise(vCityAt * 0.045) + 0.1 * pNoise(vCityAt * 3.1) + 0.07 * sRipple * (1.0 - smoothstep(12.0, 45.0, pDist)));
          sSand = mix(sSand, vec3(0.225, 0.185, 0.14), 1.0 - smoothstep(0.35, 1.3, sHigh + 0.5 * pNoise(vCityAt * 0.06)));
          diffuseColor.rgb = mix(diffuseColor.rgb, sSand, sDry * 0.8);
        }`;
