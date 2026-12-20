/* cityGround — a chunk's ground, painted: not the aerial picture itself (a
   patchwork of shadows and washed-out roofs' neighbours), but what the
   picture and the land cover say is there, in the game's own colours. Each
   4 m cell is lawn (green where the picture is green, straw where it's
   dry), woodland floor, a car park, bare earth or paving; those are blended
   soft, and then the things with edges are drawn over them sharp: a
   pavement down each side of every street, and each house's drive.

   The scene's shader mottles the result so no lawn is a flat sheet. */

import * as THREE from 'three';
import { COVER, type Chunk } from './outskirts';
import type { Planned } from './city';

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ramp = (lo: number, hi: number, v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));

const LUSH = hex('#5c8a3f');
const LAWN = hex('#7a9a4f');
const STRAW = hex('#ad9f68');
const WOOD = hex('#4c6b38');
const ASPHALT = hex('#77787a');
const PAVING = hex('#bcb7ab');
const EARTH = hex('#b29d7d');
const DARK = hex('#8f8d88');
const BED = hex('#3f5a66');
export const SIDEWALK = '#c8c3b7';
const DRIVE = '#bdb8ad';

/** A cell's colour: what the land cover says it is, in the shade of it the
    picture shows (r, g, b there, or null where there's no picture) */
function cellColour(cover: number, r: number, g: number, b: number, known: boolean): RGB {
  const light = known ? (r * 0.3 + g * 0.6 + b * 0.1) / 255 : 0.5;
  const green = known ? g - (r + b) / 2 : 12;
  const warm = known ? r - b : 10;
  switch (cover) {
    case COVER.grass:
    case COVER.canopy: {
      // green in the picture: watered; yellow or grey: gone to straw
      const wet = ramp(-2, 16, green);
      const c = mix(STRAW, mix(LAWN, LUSH, ramp(8, 26, green)), wet);
      return mix([c[0] * 1.06, c[1] * 1.06, c[2] * 1.06], [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8], ramp(0.62, 0.24, light));
    }
    case COVER.wood:
      return mix(WOOD, LUSH, 0.15 * ramp(4, 24, green));
    case COVER.parking:
      return mix(ASPHALT, PAVING, 0.5 * ramp(0.5, 0.8, light));
    case COVER.water:
      return BED;
    default: {
      // paving, pale or dark; earth where the picture is brown; a lawn the map missed
      let c = mix(DARK, PAVING, ramp(0.34, 0.62, light));
      c = mix(c, EARTH, ramp(18, 44, warm) * ramp(0.3, 0.5, light));
      return mix(c, LAWN, ramp(10, 24, green));
    }
  }
}

/** The ground of a chunk as a canvas, `size` pixels a side, north up (row 0)
    and west left. `picture`: its aerial colours, a pixel a cell, if they came. */
export function paintGround(chunk: Chunk, plan: Planned[], picture: CanvasImageSource | null, size: number): HTMLCanvasElement {
  const n = chunk.n;
  const small = document.createElement('canvas');
  small.width = small.height = n;
  const sc = small.getContext('2d', { willReadFrequently: true })!;
  let seen: Uint8ClampedArray | null = null;
  if (picture) {
    try {
      sc.drawImage(picture, 0, 0, n, n);
      seen = sc.getImageData(0, 0, n, n).data;
    } catch {
      seen = null;
    }
  }
  const out = sc.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const c = cellColour(chunk.cover[i], seen?.[i * 4] ?? 0, seen?.[i * 4 + 1] ?? 0, seen?.[i * 4 + 2] ?? 0, !!seen);
    out.data[i * 4] = c[0];
    out.data[i * 4 + 1] = c[1];
    out.data[i * 4 + 2] = c[2];
    out.data[i * 4 + 3] = 255;
  }
  sc.putImageData(out, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  // (half a cell out all round, so the blend runs off the edge rather than stopping at it)
  c.drawImage(small, 0, 0, size, size);

  const k = size / chunk.size;
  const px = (x: number) => (x - chunk.x0) * k;
  const pz = (z: number) => (z - chunk.z0) * k;
  // round every house, its garden, whatever the map made of the block
  c.lineJoin = 'round';
  c.strokeStyle = c.fillStyle = `rgb(${LAWN.map((v) => Math.round(v * 0.97)).join(',')})`;
  c.lineWidth = 11 * k;
  for (const p of plan) {
    if (p.kind !== 'home') continue;
    c.beginPath();
    p.b.ring.forEach(([x, z], i) => (i ? c.lineTo(px(x), pz(z)) : c.moveTo(px(x), pz(z))));
    c.closePath();
    c.stroke();
    c.fill();
  }
  // a pavement each side of a street (the street itself is drawn over the middle)
  c.strokeStyle = SIDEWALK;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const s of chunk.strips) {
    if (!s.road || s.bridge || s.half < 2.6 || s.half > 7.5) continue;
    c.lineWidth = (s.half * 2 + 3.6) * k;
    c.beginPath();
    c.moveTo(px(s.ax), pz(s.az));
    c.lineTo(px(s.bx), pz(s.bz));
    c.stroke();
  }
  // each house's drive
  c.fillStyle = DRIVE;
  for (const p of plan) {
    if (!p.drive) continue;
    c.beginPath();
    p.drive.forEach(([x, z], i) => (i ? c.lineTo(px(x), pz(z)) : c.moveTo(px(x), pz(z))));
    c.closePath();
    c.fill();
  }
  return canvas;
}

export function groundTexture(canvas: HTMLCanvasElement, aniso: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  // (the terrain's uvs have north at v = 0, as the canvas does)
  t.flipY = false;
  t.anisotropy = aniso;
  return t;
}

/** Mottle a painted ground by where it is in the world, so a lawn or a car
    park isn't one flat colour, finer close to */
export function mottlePatch(material: THREE.MeshStandardMaterial, key: string) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCityAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCityAt = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vCityAt;
        float mHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float mNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float mNear = 1.0 - smoothstep(40.0, 220.0, length(vViewPosition));
        float mBroad = mNoise(vCityAt * 0.035) * 0.6 + mNoise(vCityAt * 0.11 + 7.3) * 0.4;
        float mFine = mNoise(vCityAt * 1.3) * 0.6 + mNoise(vCityAt * 4.1 + 3.1) * 0.4;
        // (greener things mottle more: turf, not concrete)
        float mTurf = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 6.0, 0.0, 1.0);
        diffuseColor.rgb *= mix(0.95, 0.9, mTurf) + mix(0.1, 0.18, mTurf) * mBroad;
        diffuseColor.rgb *= 1.0 + (mFine - 0.5) * mix(0.07, 0.24, mTurf) * mNear;`,
      );
  };
  material.customProgramCacheKey = () => key;
}
