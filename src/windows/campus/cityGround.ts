/* cityGround — a chunk's ground, painted: not the aerial picture itself (a
   patchwork of shadows and washed-out roofs' neighbours), but what the
   picture and the land cover say is there, in the game's own colours. Each
   4 m cell is lawn (green where the picture is green, straw where it's
   dry), woodland floor, a car park, bare earth or paving; those are blended
   soft, and then the things with edges are drawn over them sharp: a
   pavement down each side of every street, and each house's drive.

   The scene's shader mottles the result so no lawn is a flat sheet. */

import * as THREE from 'three';
import { COVER, type Chunk, type Feature } from './outskirts';
import { inRing, type Planned } from './city';

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ramp = (lo: number, hi: number, v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));

const LUSH = hex('#5c8a3f');
const LAWN = hex('#7a9a4f');
const STRAW = hex('#ad9f68');
const WOOD = hex('#4c6b38');
const ASPHALT = hex('#77787a');
const PAVING = hex('#aeaa9f');
const EARTH = hex('#b29d7d');
const DARK = hex('#8f8d88');
const BED = hex('#3f5a66');
export const SIDEWALK = '#c8c3b7';
const DRIVE = '#bdb8ad';

/** A cell's colour: what the land cover says it is, in the shade of it the
    picture shows (r, g, b there, or null where there's no picture) */
function cellColour(cover: number, r: number, g: number, b: number, known: boolean, paved = false): RGB {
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
      // (downtown, what's green from above is the trees of a paved square)
      return paved ? c : mix(c, LAWN, ramp(6, 18, green));
    }
  }
}

/* --- Things with a shape: pitches, pools, playgrounds, car parks ------------------- */

type V2 = [number, number];
export type Rect = { x: number; z: number; ux: number; uz: number; len: number; wid: number };

/** The smallest rectangle round a ring: its middle, the way its length runs, its sides */
export function rectRound(ring: V2[]): Rect {
  let best: Rect & { area: number } = { area: Infinity, x: 0, z: 0, ux: 1, uz: 0, len: 0, wid: 0 };
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.3) continue;
    const c = (bx - ax) / l;
    const s = (bz - az) / l;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of ring) {
      const u = x * c + z * s;
      const v = -x * s + z * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area >= best.area) continue;
    const cu = (u0 + u1) / 2;
    const cv = (v0 + v1) / 2;
    const long = u1 - u0 >= v1 - v0;
    best = { area, x: cu * c - cv * s, z: cu * s + cv * c, ux: long ? c : -s, uz: long ? s : c, len: Math.max(u1 - u0, v1 - v0), wid: Math.min(u1 - u0, v1 - v0) };
  }
  return best;
}

/** How a car park is laid out: rows of stalls back to back, an aisle
    between each pair (m, across the park from its middle) */
export const LOT = { stall: 2.7, deep: 5.4, aisle: 7 };

const COURTS = ['tennis', 'pickleball', 'padel', 'badminton'];
const HARD = ['basketball', 'handball', 'american_handball', 'four_square', 'tetherball', 'funnel_ball', 'multi', 'volleyball', 'skateboard', 'sock_out', 'hockey', 'netball', 'futsal'];
const SANDY = ['beachvolleyball', 'boules', 'horseshoes', 'long_jump'];
const DIAMONDS = ['baseball', 'softball'];

type Ctx = CanvasRenderingContext2D;

/** Paint the things with shapes. `to`: metres to pixels; `first`: the car
    parks only (they go under the pavements), else the rest. */
function paintFeatures(c: Ctx, features: Feature[], px: (x: number) => number, pz: (z: number) => number, k: number, first: boolean) {
  const trace = (ring: V2[]) => {
    c.beginPath();
    ring.forEach(([x, z], i) => (i ? c.lineTo(px(x), pz(z)) : c.moveTo(px(x), pz(z))));
    c.closePath();
  };
  /** draw in a rectangle's own frame: u along its length, v across, in metres from its middle */
  const within = (ring: V2[], r: Rect, draw: () => void) => {
    c.save();
    trace(ring);
    c.clip();
    c.transform(r.ux * k, r.uz * k, -r.uz * k, r.ux * k, px(r.x), pz(r.z));
    draw();
    c.restore();
  };
  const line = (w: number) => Math.max(1.2 / k, w);
  /** A diamond whose dirt is on the map: the grass mown in stripes, and the
      dirt where it is, with the infield's own grass inside the bases */
  const mappedInfield = (f: Feature, all: Feature[]): boolean => {
    const dirt = all.filter((o) => o.kind === 'sand' && o.ring.length > 2 && inRing(o.ring[0][0], o.ring[0][1], f.ring) && inRing(rectRound(o.ring).x, rectRound(o.ring).z, f.ring));
    const main = dirt.reduce<Feature | null>((a, b) => (!a || rectRound(b.ring).len > rectRound(a.ring).len ? b : a), null);
    if (!main || rectRound(main.ring).len < 24) return false;
    // its two longest straight edges are the baselines; they meet at home
    const edges = main.ring
      .map(([ax, az], i) => {
        const [bx, bz] = main.ring[(i + 1) % main.ring.length];
        const l = Math.hypot(bx - ax, bz - az) || 1;
        return { ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, l };
      })
      .sort((a, b) => b.l - a.l);
    const [p, q] = edges;
    const cross = p.ux * q.uz - p.uz * q.ux;
    if (q.l < 12 || Math.abs(cross) < 0.94) return false;
    const t = ((q.ax - p.ax) * q.uz - (q.az - p.az) * q.ux) / cross;
    const [hx, hz] = [p.ax + p.ux * t, p.az + p.uz * t];
    const out = (e: typeof p): V2 => {
      const s = (e.ax + (e.ux * e.l) / 2 - hx) * e.ux + (e.az + (e.uz * e.l) / 2 - hz) * e.uz > 0 ? 1 : -1;
      return [e.ux * s, e.uz * s];
    };
    const [u, v] = [out(p), out(q)];
    const on = (a: number, b: number): V2 => [hx + u[0] * a + v[0] * b, hz + u[1] * a + v[1] * b];
    const shape = (ring: V2[], fill: string) => {
      trace(ring);
      c.fillStyle = fill;
      c.fill();
    };
    c.save();
    trace(f.ring);
    c.clip();
    for (let i = -12; i < 13; i++) for (let j = -12; j < 13; j++) if ((i + j) & 1) shape([on(i * 9, j * 9), on(i * 9 + 9, j * 9), on(i * 9 + 9, j * 9 + 9), on(i * 9, j * 9 + 9)], '#78a852');
    c.restore();
    // the warning track, round the edge
    c.strokeStyle = '#a9764e';
    trace(f.ring);
    c.lineWidth = 6 * k;
    c.save();
    trace(f.ring);
    c.clip();
    c.stroke();
    c.restore();
    for (const d of dirt) shape(d.ring, '#a9764e');
    shape([on(2.6, 2.6), on(25, 2.6), on(25, 25), on(2.6, 25)], '#6fa04c');
    // home's circle, and the mound
    for (const [[x, z], r] of [[on(0, 0), 3.9], [on(13, 13), 2.7]] as [V2, number][]) {
      c.beginPath();
      c.arc(px(x), pz(z), r * k, 0, Math.PI * 2);
      c.fillStyle = '#a9764e';
      c.fill();
    }
    return true;
  };
  const order = ['lot', 'sand', 'green', 'pitch', 'track', 'pool', 'play'];
  for (const f of [...features].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
    if ((f.kind === 'lot') !== first || f.ring.length < 3 || !order.includes(f.kind)) continue;
    const r = rectRound(f.ring);
    // (too small to line: just its colour)
    if (f.kind === 'pitch' && (r.wid < 4 || r.len < 6)) {
      trace(f.ring);
      c.fillStyle = '#96938d';
      c.fill();
      continue;
    }
    switch (f.kind) {
      case 'lot':
        trace(f.ring);
        c.fillStyle = '#77787b';
        c.fill();
        // the stalls' lines, row by row
        within(f.ring, r, () => {
          c.strokeStyle = 'rgba(236,234,226,0.7)';
          c.lineWidth = line(0.14);
          const pitch = LOT.deep * 2 + LOT.aisle;
          c.beginPath();
          for (let v = -Math.ceil(r.wid / 2 / pitch) * pitch; v < r.wid / 2; v += pitch) {
            c.moveTo(-r.len / 2, v);
            c.lineTo(r.len / 2, v);
            for (let u = -r.len / 2; u <= r.len / 2; u += LOT.stall) {
              c.moveTo(u, v - LOT.deep);
              c.lineTo(u, v + LOT.deep);
            }
          }
          c.stroke();
        });
        break;
      case 'sand':
      case 'green':
        trace(f.ring);
        c.fillStyle = f.kind === 'sand' ? '#dccb9e' : '#74b356';
        c.fill();
        break;
      case 'pool':
        trace(f.ring);
        c.fillStyle = '#57b7dc';
        c.fill();
        c.strokeStyle = '#e4e0d6';
        c.lineWidth = 1.3 * k;
        c.stroke();
        break;
      case 'play':
        trace(f.ring);
        c.fillStyle = '#c8a46e';
        c.fill();
        c.strokeStyle = '#a98a5c';
        c.lineWidth = 0.6 * k;
        c.stroke();
        break;
      case 'track':
        trace(f.ring);
        c.strokeStyle = '#b4573f';
        c.lineWidth = 9.8 * k;
        c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.55)';
        c.lineWidth = Math.max(1, 0.2 * k);
        c.stroke();
        break;
      case 'pitch': {
        const sport = f.sport ?? '';
        const white = 'rgba(245,245,240,0.9)';
        if (SANDY.includes(sport)) {
          trace(f.ring);
          c.fillStyle = '#dccb9e';
          c.fill();
        } else if (COURTS.includes(sport)) {
          trace(f.ring);
          c.fillStyle = '#3f7d5a';
          c.fill();
          within(f.ring, r, () => {
            // (several courts side by side in one outline: as many as fit)
            const n = Math.max(1, Math.round(r.wid / 17));
            const each = r.wid / n;
            const [l, w] = [Math.min(23.8, r.len * 0.68), Math.min(10.97, each * 0.62)];
            c.lineWidth = line(0.12);
            c.strokeStyle = white;
            for (let i = 0; i < n; i++) {
              const v = -r.wid / 2 + each * (i + 0.5);
              c.fillStyle = '#3d6fa3';
              c.fillRect(-l / 2, v - w / 2, l, w);
              c.strokeRect(-l / 2, v - w / 2, l, w);
              c.beginPath();
              c.moveTo(0, v - w / 2 - 0.9);
              c.lineTo(0, v + w / 2 + 0.9);
              c.moveTo(-l * 0.27, v - w * 0.37);
              c.lineTo(-l * 0.27, v + w * 0.37);
              c.moveTo(l * 0.27, v - w * 0.37);
              c.lineTo(l * 0.27, v + w * 0.37);
              c.moveTo(-l * 0.27, v);
              c.lineTo(l * 0.27, v);
              c.stroke();
            }
          });
        } else if (HARD.includes(sport) || (r.len < 40 && !DIAMONDS.includes(sport) && sport !== 'soccer')) {
          trace(f.ring);
          c.fillStyle = sport === 'basketball' ? '#8d8a86' : '#96938d';
          c.fill();
          within(f.ring, r, () => {
            c.lineWidth = line(0.1);
            c.strokeStyle = white;
            c.strokeRect(-r.len / 2 + 0.6, -r.wid / 2 + 0.6, r.len - 1.2, r.wid - 1.2);
            if (sport === 'basketball' || sport === 'multi') {
              c.beginPath();
              c.moveTo(0, -r.wid / 2 + 0.6);
              c.lineTo(0, r.wid / 2 - 0.6);
              c.moveTo(1.8, 0);
              c.arc(0, 0, 1.8, 0, Math.PI * 2);
              for (const e of [-1, 1]) {
                c.moveTo(e * (r.len / 2 - 0.6), -2.45);
                c.lineTo(e * (r.len / 2 - 6.4), -2.45);
                c.lineTo(e * (r.len / 2 - 6.4), 2.45);
                c.lineTo(e * (r.len / 2 - 0.6), 2.45);
              }
              c.stroke();
            }
          });
        } else if (DIAMONDS.includes(sport)) {
          trace(f.ring);
          c.fillStyle = '#6a9a48';
          c.fill();
          if (mappedInfield(f, features)) break;
          // home plate is at the sharpest corner: the infield's dirt fans out from it
          let home = 0;
          let sharp = Infinity;
          const n = f.ring.length;
          for (let i = 0; i < n; i++) {
            const [ax, az] = f.ring[(i + n - 1) % n];
            const [bx, bz] = f.ring[i];
            const [dx, dz] = f.ring[(i + 1) % n];
            const [l1, l2] = [Math.hypot(ax - bx, az - bz), Math.hypot(dx - bx, dz - bz)];
            if (l1 < 8 || l2 < 8) continue;
            const cos = ((ax - bx) * (dx - bx) + (az - bz) * (dz - bz)) / (l1 * l2);
            if (cos > -0.2 && Math.acos(Math.max(-1, Math.min(1, cos))) < sharp) {
              sharp = Math.acos(Math.max(-1, Math.min(1, cos)));
              home = i;
            }
          }
          const [hx, hz] = f.ring[home];
          const toward = Math.atan2(pz(r.z) - pz(hz), px(r.x) - px(hx));
          const reach = Math.min(29, Math.sqrt(r.len * r.wid) * 0.36);
          c.save();
          trace(f.ring);
          c.clip();
          c.fillStyle = '#c49a6c';
          c.beginPath();
          c.moveTo(px(hx), pz(hz));
          c.arc(px(hx), pz(hz), reach * k, toward - Math.PI / 4, toward + Math.PI / 4);
          c.closePath();
          c.fill();
          // the infield's grass: a square on its point
          c.fillStyle = '#6a9a48';
          c.translate(px(hx) + Math.cos(toward) * reach * 0.52 * k, pz(hz) + Math.sin(toward) * reach * 0.52 * k);
          c.rotate(toward + Math.PI / 4);
          c.fillRect(-reach * 0.27 * k, -reach * 0.27 * k, reach * 0.54 * k, reach * 0.54 * k);
          c.restore();
        } else {
          // turf: mown in bands, lined
          trace(f.ring);
          c.fillStyle = '#5f9443';
          c.fill();
          within(f.ring, r, () => {
            c.fillStyle = 'rgba(255,255,255,0.07)';
            for (let u = -r.len / 2, i = 0; u < r.len / 2; u += 5.5, i++) if (i % 2) c.fillRect(u, -r.wid / 2, 5.5, r.wid);
            c.lineWidth = line(0.14);
            c.strokeStyle = white;
            const [l, w] = [r.len - 3, r.wid - 3];
            c.strokeRect(-l / 2, -w / 2, l, w);
            c.beginPath();
            if (sport === 'american_football')
              for (let u = -l / 2 + 9.14; u < l / 2 - 1; u += 9.14) {
                c.moveTo(u, -w / 2);
                c.lineTo(u, w / 2);
              }
            else {
              c.moveTo(0, -w / 2);
              c.lineTo(0, w / 2);
              c.moveTo(Math.min(9.15, w * 0.2), 0);
              c.arc(0, 0, Math.min(9.15, w * 0.2), 0, Math.PI * 2);
              for (const e of [-1, 1]) c.rect(e > 0 ? l / 2 - Math.min(16.5, l * 0.16) : -l / 2, -Math.min(20, w * 0.3), Math.min(16.5, l * 0.16), Math.min(40, w * 0.6));
            }
            c.stroke();
          });
        }
        break;
      }
    }
  }
}

/** The ground of a chunk as a canvas, `size` pixels a side, north up (row 0)
    and west left. `picture`: its aerial colours, a pixel a cell, if they came. */
export function paintGround(
  chunk: Chunk,
  plan: Planned[],
  picture: CanvasImageSource | null,
  size: number,
  /** the picture is a bigger one (an aerial tile) that the chunk is only part of: its corner and side */
  within?: { x0: number; z0: number; size: number },
): HTMLCanvasElement {
  const n = chunk.n;
  const small = document.createElement('canvas');
  small.width = small.height = n;
  const sc = small.getContext('2d', { willReadFrequently: true })!;
  let seen: Uint8ClampedArray | null = null;
  if (picture) {
    try {
      if (within) {
        const w = (picture as { width: number }).width;
        const h = (picture as { height: number }).height;
        const k = chunk.size / within.size;
        sc.drawImage(picture, ((chunk.x0 - within.x0) / within.size) * w, ((chunk.z0 - within.z0) / within.size) * h, w * k, h * k, 0, 0, n, n);
      } else sc.drawImage(picture, 0, 0, n, n);
      seen = sc.getImageData(0, 0, n, n).data;
    } catch {
      seen = null;
    }
  }
  const bay = !!chunk.world.def.bay;
  const paved = bay && plan.filter((p) => 'tfcwb'.includes(p.b.quarter || '-')).length > plan.length * 0.4;
  const out = sc.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const c = cellColour(chunk.cover[i], seen?.[i * 4] ?? 0, seen?.[i * 4 + 1] ?? 0, seen?.[i * 4 + 2] ?? 0, !!seen, paved);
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
  paintFeatures(c, chunk.features, px, pz, k, true);
  // round every house, its garden, whatever the map made of the block
  c.lineJoin = 'round';
  c.strokeStyle = c.fillStyle = `rgb(${LAWN.map((v) => Math.round(v * 0.97)).join(',')})`;
  c.lineWidth = 11 * k;
  for (const p of plan) {
    // (San Francisco's stand wall to wall on the pavement: only its few detached ones have gardens round them)
    if (p.kind !== 'home' || (bay && p.b.quarter !== 'h' && p.b.quarter !== 'p')) continue;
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
    if (!s.road || s.bridge || s.half < 2.6 || (s.half > 7.5 && !s.kerb)) continue;
    c.lineWidth = (s.half * 2 + (s.kerb ? s.kerb * 2 + 1.6 : 3.6)) * k;
    c.beginPath();
    c.moveTo(px(s.ax), pz(s.az));
    c.lineTo(px(s.bx), pz(s.bz));
    c.stroke();
  }
  paintFeatures(c, chunk.features, px, pz, k, false);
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
      .replace('#include <common>', '#include <common>\nvarying vec2 vCityAt;\nvarying float vCityUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 pWorld = modelMatrix * vec4(transformed, 1.0);\nvCityAt = pWorld.xz;\nvCityUp = pWorld.y;');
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

/** A ground that wears an aerial photograph. From the air the photograph
    is the place itself; underfoot, at a metre a pixel, it's a blur. So near
    the camera the chunk's painted ground (paintGround: crisp pavements,
    lawns, pitch lines) comes through instead, tinted toward the photograph
    so the two agree, and the photograph takes over by 220 m from the
    air (660 m from the street, where it would lie on the road as a blur). The
    photograph is sharpened a little (each pixel pushed away from its
    neighbours' average) and its flat midday light lifted, as the eye would. */
export function photoPatch(material: THREE.MeshStandardMaterial, key: string, paint: { texture: THREE.Texture; x0: number; z0: number; size: number }, sand = '') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaint = { value: paint.texture };
    shader.uniforms.uChunk = { value: new THREE.Vector3(paint.x0, paint.z0, paint.size) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCityAt;\nvarying float vCityUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 pWorld = modelMatrix * vec4(transformed, 1.0);\nvCityAt = pWorld.xz;\nvCityUp = pWorld.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vCityAt;
        varying float vCityUp;
        uniform sampler2D uPaint;
        uniform vec3 uChunk;
        float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), u.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float pDist = length(vViewPosition);
        #ifdef USE_MAP
          vec2 pTexel = 1.0 / vec2(textureSize(map, 0));
          vec3 pAround = (texture2D(map, vMapUv + vec2(pTexel.x, 0.0)).rgb + texture2D(map, vMapUv - vec2(pTexel.x, 0.0)).rgb + texture2D(map, vMapUv + vec2(0.0, pTexel.y)).rgb + texture2D(map, vMapUv - vec2(0.0, pTexel.y)).rgb) * 0.25;
          diffuseColor.rgb = max(vec3(0.0), diffuseColor.rgb + (diffuseColor.rgb - pAround) * 0.9 * (1.0 - smoothstep(150.0, 700.0, pDist)));
        #endif
        // (a little more light and colour than the camera in the aeroplane caught, in its shadows and
        // mid-tones: its concrete and pale roofs are bright enough, and lifted too they burn out white)
        float pLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(vec3(pLum), diffuseColor.rgb, 1.18) * mix(1.12, 0.66, smoothstep(0.22, 0.75, pLum));
        // (between the painted ground underfoot and the far view, a metre a pixel is soft: a fine
        // grain over it, as film has, gives the eye the detail the picture hasn't)
        float pGrain = pNoise(vCityAt * 2.3) * 0.5 + pNoise(vCityAt * 6.7 + 9.2) * 0.5;
        diffuseColor.rgb *= 1.0 + (pGrain - 0.5) * 0.16 * (1.0 - smoothstep(180.0, 520.0, pDist));
        // underfoot: the painted ground, pulled a third of the way to the photograph's own colour
        // (from the street the photograph is trees' crowns laid flat over the road: the painted
        // ground holds three times as far for a camera at eye height as for one in the air)
        float pReach = mix(3.0, 1.0, smoothstep(12.0, 110.0, cameraPosition.y - vCityUp));
        float pNear = 1.0 - smoothstep(70.0 * pReach, 220.0 * pReach, pDist);
        if (pNear > 0.0) {
          vec3 pPainted = texture2D(uPaint, (vCityAt - uChunk.xy) / uChunk.z).rgb;
          float pTurf = clamp((pPainted.g - max(pPainted.r, pPainted.b)) * 6.0, 0.0, 1.0);
          float pFine = pNoise(vCityAt * 1.3) * 0.6 + pNoise(vCityAt * 4.1 + 3.1) * 0.4;
          pPainted *= 1.0 + (pFine - 0.5) * mix(0.07, 0.24, pTurf) * (1.0 - smoothstep(40.0, 200.0, pDist));
          // (grass takes the photograph's own green; paving keeps its own colour, whatever hangs over it)
          pPainted = mix(pPainted, diffuseColor.rgb, 0.08 + 0.26 * pTurf);
          diffuseColor.rgb = mix(diffuseColor.rgb, pPainted, pNear);
        }
        ${sand}`,
      );
  };
  material.customProgramCacheKey = () => key;
}

/** Poured concrete, for what holds the bridges up: the grey of it mottled,
    the boards of its formwork showing as faint courses up its faces, a joint
    between pours every few metres along, and the streaks the rain leaves
    down from the deck's edge. From where a fragment is in the world: the
    geometry needs nothing for it. */
export function concretePatch(material: THREE.MeshStandardMaterial, key: string) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vConAt;\nvarying vec3 vConUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvConAt = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvConUp = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vConAt;
        varying vec3 vConUp;
        float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float cNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), u.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float cNear = 1.0 - smoothstep(60.0, 260.0, length(vViewPosition));
          float cWall = 1.0 - abs(vConUp.y);
          // (how far along a face: whichever of x and z the face runs along)
          float cRun = abs(vConUp.x) > abs(vConUp.z) ? vConAt.z : vConAt.x;
          vec2 cAt = vec2(cRun, vConAt.y);
          float cBlot = cNoise(cAt * 0.35 + 7.0) * 0.6 + cNoise(vConAt.xz * 0.9) * 0.4;
          float cFine = cNoise(cAt * 9.0) * 0.5 + cNoise(vConAt.xz * 23.0 + cAt.y * 11.0) * 0.5;
          vec3 cCol = diffuseColor.rgb * (0.9 + 0.2 * cBlot);
          cCol *= 1.0 + (cFine - 0.5) * 0.14 * cNear;
          // the formwork's boards, 30 cm a course, and a pour joint every 4.8 m
          float cBoard = 1.0 - smoothstep(0.0, 0.04 + fwidth(cAt.y / 0.3), abs(fract(cAt.y / 0.3 + 0.5) - 0.5));
          float cJoint = 1.0 - smoothstep(0.0, 0.006 + fwidth(cRun / 4.8), abs(fract(cRun / 4.8 + 0.5) - 0.5));
          cCol *= 1.0 - cWall * cNear * (0.07 * cBoard + 0.2 * cJoint);
          // rain streaks down the faces: narrow, each its own length
          float cStreak = smoothstep(0.62, 0.9, cNoise(vec2(cRun * 2.6, 3.0))) * smoothstep(0.0, 1.0, cNoise(vec2(cRun * 2.6, cAt.y * 0.35)));
          cCol *= 1.0 - 0.22 * cWall * cStreak;
          diffuseColor.rgb = cCol;
        }`,
      );
  };
  material.customProgramCacheKey = () => key;
}

/** Streets that give way to the aerial photograph with distance, exactly as
    the ground they lie on does (photoPatch): drawn underfoot, with their
    lines and kerbs; from the air the street the aeroplane saw, its cars,
    its crossings, the trees that hang over it. Laid over a material that
    patchPathMaterial has already taught (it has `vGround`, where on the
    ground a fragment is). Not under snow: a ploughed street is as it's drawn. */
export function roadPhotoPatch(material: THREE.MeshStandardMaterial, key: string, air: { texture: THREE.Texture; x0: number; z0: number; size: number }, snow: { value: number }) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uAir = { value: air.texture };
    shader.uniforms.uAirAt = { value: new THREE.Vector3(air.x0, air.z0, air.size) };
    shader.uniforms.uAirSnow = snow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRoadUp;')
      .replace('#include <project_vertex>', 'vRoadUp = (modelMatrix * vec4(transformed, 1.0)).y;\n#include <project_vertex>');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRoadUp;\nuniform sampler2D uAir;\nuniform vec3 uAirAt;\nuniform float uAirSnow;')
      .replace(
        '#include <roughnessmap_fragment>',
        `{
          float rdDist = length(vViewPosition);
          float rdReach = mix(3.0, 1.0, smoothstep(12.0, 110.0, cameraPosition.y - vRoadUp));
          float rdFar = smoothstep(70.0 * rdReach, 220.0 * rdReach, rdDist) * (1.0 - uAirSnow);
          if (rdFar > 0.0) {
            vec3 rdSeen = texture2D(uAir, (vGround - uAirAt.xy) / uAirAt.z).rgb;
            float rdLum = dot(rdSeen, vec3(0.2126, 0.7152, 0.0722));
            rdSeen = mix(vec3(rdLum), rdSeen, 1.18) * mix(1.12, 0.66, smoothstep(0.22, 0.75, rdLum));
            diffuseColor.rgb = mix(diffuseColor.rgb, rdSeen, rdFar);
          }
        }
        #include <roughnessmap_fragment>`,
      );
  };
  material.customProgramCacheKey = () => key;
}

/** A roof that wears the aerial photograph where it lies in it. From the
    air that's the roof itself: its vents, its panels, its real colour. Up
    close a metre a pixel is a smear, so there it's the photograph's own
    colour for that roof, smoothed, under a grain and (on a pitched roof)
    the lines of its courses, which follow the slope's contours. */
export function roofPhotoPatch(material: THREE.MeshStandardMaterial, key: string) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoofAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoofAt;
        float rHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), u.x), mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float rDist = length(vViewPosition);
        float rNear = 1.0 - smoothstep(60.0, 230.0, rDist);
        #ifdef USE_MAP
          if (rNear > 0.0) {
            vec3 rSmooth = textureLod(map, vMapUv, 2.0).rgb;
            // (a roof is darker than the washed-out noon the photograph caught it in)
            rSmooth *= 0.86;
            float rGrain = rNoise(vRoofAt.xz * 5.0) * 0.6 + rNoise(vRoofAt.xz * 17.0 + 4.0) * 0.4;
            // a course every 22 cm up the slope (none on a flat roof: its height doesn't change)
            float rUp = vRoofAt.y / 0.085;
            float rCourse = smoothstep(0.0, 0.18, fract(rUp)) * (1.0 - smoothstep(0.86, 1.0, fract(rUp)));
            float rSlope = clamp(fwidth(vRoofAt.y) * 60.0, 0.0, 1.0);
            rSmooth *= (0.9 + 0.2 * rGrain) * mix(1.0, 0.82 + 0.18 * rCourse, rSlope * (1.0 - smoothstep(25.0, 110.0, rDist)));
            // a flat roof up close: sheets of membrane lapped every two metres, ponding stains, a scatter of gravel
            float rFlat = (1.0 - rSlope) * (1.0 - smoothstep(30.0, 120.0, rDist));
            vec2 rSheet = vRoofAt.xz / vec2(2.0, 9.0);
            vec2 rSeamW = fwidth(rSheet);
            float rSeam = max(1.0 - smoothstep(0.0, 0.012 + rSeamW.x, abs(fract(rSheet.x + 0.5) - 0.5)), 1.0 - smoothstep(0.0, 0.004 + rSeamW.y, abs(fract(rSheet.y + 0.37 * floor(rSheet.x) + 0.5) - 0.5)));
            float rPond = smoothstep(0.55, 0.8, rNoise(vRoofAt.xz * 0.21 + 3.0));
            float rGravel = rHash(floor(vRoofAt.xz * 38.0));
            rSmooth *= 1.0 - rFlat * (0.1 * rSeam + 0.1 * rPond - 0.1 * (rGravel - 0.5));
            diffuseColor.rgb = mix(diffuseColor.rgb, rSmooth, rNear);
          }
        #endif
        float rLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(vec3(rLum), diffuseColor.rgb, 1.18) * mix(1.12, 0.66, smoothstep(0.22, 0.75, rLum));`,
      );
  };
  material.customProgramCacheKey = () => key;
}

/** Water that looks like water: its surface rippled (two sets of small
    waves crossing, moving with `time`), so the sky it mirrors breaks up and
    the sun glints off it; darker and clearer looked straight down into,
    brighter toward the horizon. */
export function waterPatch(material: THREE.MeshStandardMaterial, time: { value: number }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWaterAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterAt = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vWaterAt;
        uniform float uWaterTime;
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        /* a noise's height and its slope */
        vec3 wNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          vec2 du = 6.0 * f * (1.0 - f);
          float a = wHash(i);
          float b = wHash(i + vec2(1.0, 0.0));
          float c = wHash(i + vec2(0.0, 1.0));
          float d = wHash(i + vec2(1.0, 1.0));
          float k = a - b - c + d;
          return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * vec2(b - a + k * u.y, c - a + k * u.x));
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float wFar = 1.0 - smoothstep(120.0, 900.0, length(vViewPosition));
        vec2 wSlope = wNoise(vWaterAt * 0.22 + vec2(uWaterTime * 0.16, uWaterTime * 0.1)).yz * 0.3
                    + wNoise(vWaterAt * 0.7 - vec2(uWaterTime * 0.24, -uWaterTime * 0.15)).yz * 0.12 * wFar
                    + wNoise(vWaterAt * 0.045 + vec2(uWaterTime * 0.04, 0.0)).yz * 0.5;
        normal = normalize(normal - (viewMatrix * vec4(wSlope.x, 0.0, wSlope.y, 0.0)).xyz * (0.05 + 0.13 * wFar));`,
      );
  };
  material.customProgramCacheKey = () => 'city-water';
}
