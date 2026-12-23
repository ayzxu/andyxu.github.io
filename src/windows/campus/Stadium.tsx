/* Stadium — what venues.ts lays out round the playing fields, drawn: the
   stands' concrete tiers with their seats and railings, the scoreboard
   (your baskets against the pickup games', and the time), the floodlight
   towers and poles, the chain-link round the tennis courts, and the
   benches. At night the floodlights' lamps blaze, a glow hangs round each
   head, and the ground under them is brightened with a soft wash of light
   rather than real lights: a handful of draw calls in all. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { floorAt, groundAt } from './world';
import { pitchWorld } from './pitches';
import { stands } from './stands';
import { BENCH, BENCHES, ENCLOSURES, FENCE_BAY, fenceRuns, gateLeaves, POOLS, SCOREBOARD, STANDS, TOWERS, type Tower } from './venues';
import { snowPatch } from './materials';
import { tally } from './ballPhysics';
import type { Lighting } from './graphics';

const UP = new THREE.Vector3(0, 1, 0);

/* --- Geometry helpers ----------------------------------------------------------------- */

/** A box `a` long along (ax, az), `h` high, `b` deep along (bx, bz), its
    bottom's middle at (x, y, z) */
function box(x: number, y: number, z: number, ax: number, az: number, bx: number, bz: number, a: number, h: number, b: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(a, h, b).translate(0, h / 2, 0);
  const A = new THREE.Vector3(ax, 0, az);
  const B = new THREE.Vector3(bx, 0, bz);
  // keep the basis right-handed, so the faces stay outward
  if (A.clone().cross(UP).dot(B) < 0) A.negate();
  g.applyMatrix4(new THREE.Matrix4().makeBasis(A, UP, B).setPosition(x, y, z));
  return g.toNonIndexed();
}

/** A rod from a to b, r thick */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 6, r2 = r): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r2, r, len, sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()));
  const mid = a.clone().add(b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g.toNonIndexed();
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A flat quad a b c d, its UVs repeated */
function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, ur = 1, vr = 1): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, ur, 0, ur, vr, 0, 0, ur, vr, 0, vr], 2));
  g.computeVertexNormals();
  return g;
}

/** Give a geometry one vertex colour */
function paint(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

function merged(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!list.length) return null;
  const g = mergeGeometries(list.map((p) => (p.index ? p.toNonIndexed() : p)));
  list.forEach((p) => p.dispose());
  return g;
}

/* --- Textures ----------------------------------------------------------------------- */

function chainLink(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(196,201,206,1)';
  g.lineWidth = 2.2;
  const step = 128 / 9;
  for (let k = -9; k <= 18; k++) {
    g.beginPath();
    g.moveTo(k * step, 0);
    g.lineTo(k * step + 128, 128);
    g.moveTo(k * step, 128);
    g.lineTo(k * step + 128, 0);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function softRect(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      // brightest in the middle, fading off over the last fifth of each side
      const e = (t: number) => Math.min(1, Math.min(t, 1 - t) / 0.2);
      const k = e(x / 127) * e(y / 127);
      const v = Math.round(255 * k * k * (3 - 2 * k) * (0.85 + 0.15 * Math.cos(((x / 127 - 0.5) * Math.PI) / 1.2)));
      img.data.set([v, v, v, 255], (y * 128 + x) * 4);
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowDot(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,250,235,0.7)');
  grad.addColorStop(0.4, 'rgba(255,240,210,0.12)');
  grad.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The scoreboard's face: a Tartan banner, HOME (you) and GUEST (the
    pickup games), the period and the clock */
function drawScoreboard(g: CanvasRenderingContext2D, home: number, guest: number, clock: string) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  g.fillStyle = '#121416';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#a6192e';
  g.fillRect(0, 0, W, H * 0.24);
  g.fillStyle = '#f4f1ea';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${H * 0.13}px Georgia, serif`;
  g.fillText('CARNEGIE MELLON TARTANS', W / 2, H * 0.12, W * 0.92);
  g.font = `bold ${H * 0.085}px Helvetica, Arial, sans-serif`;
  g.fillStyle = '#e8e4da';
  g.fillText('HOME', W * 0.2, H * 0.34);
  g.fillText('GUEST', W * 0.8, H * 0.34);
  g.fillText('PERIOD', W * 0.5, H * 0.34);
  const digits = (text: string, x: number, y: number, size: number, colour: string) => {
    g.font = `bold ${size}px "Courier New", monospace`;
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillText('8'.repeat(text.length), x, y);
    g.fillStyle = colour;
    g.fillText(text, x, y);
  };
  digits(String(home % 100).padStart(2, '0'), W * 0.2, H * 0.56, H * 0.26, '#ffb22e');
  digits(String(guest % 100).padStart(2, '0'), W * 0.8, H * 0.56, H * 0.26, '#ffb22e');
  digits('4', W * 0.5, H * 0.53, H * 0.18, '#ff5040');
  digits(clock, W * 0.5, H * 0.84, H * 0.2, '#ffd75e');
  g.strokeStyle = '#3a3d40';
  g.lineWidth = H * 0.015;
  g.strokeRect(0, 0, W, H);
}

/* --- Building it all ------------------------------------------------------------------- */

const SEAT_RED = new THREE.Color('#a6192e');
const SEAT_GREY = new THREE.Color('#b9bdc1');

function buildStands(concrete: THREE.BufferGeometry[], seats: THREE.BufferGeometry[], metal: THREE.BufferGeometry[]) {
  for (const s of STANDS) {
    const top = (k: number) => s.base + s.rise * (k + 1);
    const at = (a: number, w: number, y: number) => v3(s.x + s.ux * a + s.bx * w, y, s.z + s.uz * a + s.bz * w);
    // how far the ground drops below the base anywhere under it
    let low = s.base;
    for (const a of [-s.half, 0, s.half]) for (const w of [0, s.rows * s.depth]) low = Math.min(low, groundAt(at(a, w, 0).x, at(a, w, 0).z));
    for (let k = 0; k < s.rows; k++) {
      const c = at(0, (k + 0.5) * s.depth, 0);
      concrete.push(box(c.x, low - 0.4, c.z, s.ux, s.uz, s.bx, s.bz, 2 * s.half, top(k) - low + 0.4, s.depth));
      // the seat: a plank along the back of the tier, level with the next one
      const sw = (k + 1) * s.depth - 0.2;
      const sections = Math.max(1, Math.round((2 * s.half) / 6));
      const len = (2 * s.half - 0.3) / sections;
      for (let j = 0; j < sections; j++) {
        const a = -s.half + 0.15 + len * (j + 0.5);
        const p = at(a, sw, 0);
        seats.push(paint(box(p.x, top(k) + 0.36, p.z, s.ux, s.uz, s.bx, s.bz, len - 0.08, 0.05, 0.32), (j + k) % 3 === 0 ? SEAT_GREY : SEAT_RED));
        // its brackets
        for (const e of [-0.45, 0.45]) {
          const q = at(a + e * (len - 0.3), sw, 0);
          concrete.push(box(q.x, top(k), q.z, s.ux, s.uz, s.bx, s.bz, 0.08, 0.36, 0.24));
        }
      }
    }
    // the railing along the back, and down each end
    const back = s.rows * s.depth - 0.1;
    const peak = top(s.rows - 1);
    const posts = Math.max(2, Math.round((2 * s.half) / 2));
    for (let k = 0; k <= posts; k++) {
      const a = -s.half + (2 * s.half * k) / posts;
      metal.push(rod(at(a, back, peak), at(a, back, peak + 1.05), 0.035));
    }
    for (const h of [0.55, 1.05]) metal.push(rod(at(-s.half, back, peak + h), at(s.half, back, peak + h), 0.03));
    for (const e of [-1, 1]) {
      const a = e * (s.half - 0.08);
      metal.push(rod(at(a, 0.15, top(0) + 0.95), at(a, back, peak + 1.05), 0.03));
      for (let k = 0; k < s.rows; k++) metal.push(rod(at(a, (k + 0.5) * s.depth, top(k)), at(a, (k + 0.5) * s.depth, top(k) + 1.0), 0.03));
    }
    // a handrail up the middle aisle
    metal.push(rod(at(0, 0.1, top(0) + 0.9), at(0, back - 0.3, peak + 0.9), 0.025));
  }
}

function buildScoreboard(metal: THREE.BufferGeometry[], dark: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const b = SCOREBOARD;
  if (!b) return null;
  const ax = -b.fz;
  const az = b.fx;
  for (const s of [-1, 1]) {
    const x = b.x + ax * s * (b.wide / 2 - 1.2);
    const z = b.z + az * s * (b.wide / 2 - 1.2);
    metal.push(rod(v3(x, groundAt(x, z) - 0.2, z), v3(x, b.ground + b.lift + b.high - 0.3, z), 0.22, 10));
  }
  // the cabinet, and the face just in front of it
  dark.push(box(b.x - b.fx * 0.3, b.ground + b.lift, b.z - b.fz * 0.3, ax, az, b.fx, b.fz, b.wide, b.high, 0.6));
  dark.push(box(b.x - b.fx * 0.3, b.ground + b.lift + b.high, b.z - b.fz * 0.3, ax, az, b.fx, b.fz, b.wide + 0.3, 0.12, 0.75));
  const y0 = b.ground + b.lift + 0.15;
  const y1 = b.ground + b.lift + b.high - 0.15;
  const h = b.wide / 2 - 0.15;
  const f = (s: number, y: number) => v3(b.x + b.fx * 0.02 + ax * s * h, y, b.z + b.fz * 0.02 + az * s * h);
  // seen from the front, +a is to the left
  return quad(f(1, y0), f(-1, y0), f(-1, y1), f(1, y1));
}

/** A tower's lamp head: the frame (metal) and the lamps' faces (lit) */
function buildTower(t: Tower, metal: THREE.BufferGeometry[], lamps: THREE.BufferGeometry[]): THREE.Vector3 {
  const top = t.ground + t.high;
  metal.push(rod(v3(t.x, t.ground - 0.2, t.z), v3(t.x, top - 0.3, t.z), t.big ? 0.45 : 0.15, 10, t.big ? 0.26 : 0.1));
  // aimed at the field, tipped down toward it
  const dx = t.tx - t.x;
  const dz = t.tz - t.z;
  const flat = Math.hypot(dx, dz) || 1;
  const tilt = Math.atan2(t.high - 1, Math.min(flat, t.big ? 90 : 25)) * 0.9;
  const fwd = v3((dx / flat) * Math.cos(tilt), -Math.sin(tilt), (dz / flat) * Math.cos(tilt));
  const side = v3(-dz / flat, 0, dx / flat);
  const up = side.clone().cross(fwd).normalize().negate();
  if (up.y < 0) up.negate();
  const centre = v3(t.x, top + (t.big ? 1.2 : 0.3), t.z).addScaledVector(fwd, t.big ? 0.6 : 0.4);
  const cols = t.big ? 4 : t.lamps;
  const rows = t.big ? Math.ceil(t.lamps / 4) : 1;
  const gap = t.big ? 1.15 : 0.75;
  const m = new THREE.Matrix4().makeBasis(side, up, fwd);
  // the frame: a crossbar for each row, and the stem up from the pole
  for (let r = 0; r < rows; r++) {
    const y = (r - (rows - 1) / 2) * gap;
    const p = centre.clone().addScaledVector(up, y).addScaledVector(fwd, -0.3);
    metal.push(rod(p.clone().addScaledVector(side, (-cols / 2) * gap), p.clone().addScaledVector(side, (cols / 2) * gap), t.big ? 0.07 : 0.05));
  }
  metal.push(rod(v3(t.x, top - 0.5, t.z), centre.clone().addScaledVector(fwd, -0.3).addScaledVector(up, (-(rows - 1) / 2) * gap), t.big ? 0.2 : 0.08));
  if (t.big) {
    // a catwalk under the lamps
    const p = centre.clone().addScaledVector(up, (-(rows - 1) / 2) * gap - 0.75).addScaledVector(fwd, -0.2);
    metal.push(box(p.x, p.y, p.z, side.x, side.z, fwd.x, fwd.z, cols * gap + 0.4, 0.06, 0.9));
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const p = centre
        .clone()
        .addScaledVector(side, (c - (cols - 1) / 2) * gap)
        .addScaledVector(up, (r - (rows - 1) / 2) * gap);
      const housing = new THREE.CylinderGeometry(t.big ? 0.42 : 0.26, t.big ? 0.3 : 0.2, t.big ? 0.45 : 0.3, 10, 1).rotateX(Math.PI / 2);
      housing.applyMatrix4(m.clone().setPosition(p.x, p.y, p.z));
      metal.push(housing.toNonIndexed());
      const face = new THREE.CircleGeometry(t.big ? 0.4 : 0.25, 12);
      const front = p.clone().addScaledVector(fwd, t.big ? 0.231 : 0.152);
      face.applyMatrix4(m.clone().setPosition(front.x, front.y, front.z));
      lamps.push(face.toNonIndexed());
    }
  return centre.addScaledVector(fwd, 0.6);
}

function buildFences(metal: THREE.BufferGeometry[], mesh: THREE.BufferGeometry[]) {
  const tile = 0.6;
  for (const e of ENCLOSURES) {
    const { runs, gates } = fenceRuns(e);
    const H = e.high;
    for (const [ax, az, bx, bz] of runs) {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const ga = groundAt(ax, az);
      const gb = groundAt(bx, bz);
      mesh.push(quad(v3(ax, ga + 0.04, az), v3(bx, gb + 0.04, bz), v3(bx, gb + H, bz), v3(ax, ga + H, az), len / tile, (H - 0.04) / tile));
      metal.push(rod(v3(ax, ga + H, az), v3(bx, gb + H, bz), 0.025));
      metal.push(rod(v3(ax, ga + 0.12, az), v3(bx, gb + 0.12, bz), 0.012, 4));
      const n = Math.max(1, Math.round(len / FENCE_BAY));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        const g = groundAt(x, z);
        metal.push(rod(v3(x, g - 0.1, z), v3(x, g + H + 0.06, z), k === 0 || k === n ? 0.045 : 0.032));
      }
    }
    for (const [ax, az, bx, bz] of gates) {
      // the top rail runs on over the gap; the gate stands open, swung out
      const g = groundAt(ax, az);
      metal.push(rod(v3(ax, g + H, az), v3(bx, g + H, bz), 0.025));
    }
    for (const [hx, hz, fx, fz] of gateLeaves(e)) {
      const g = groundAt(hx, hz);
      const w = Math.hypot(fx - hx, fz - hz);
      const top = 2.1;
      mesh.push(quad(v3(hx, g + 0.08, hz), v3(fx, g + 0.08, fz), v3(fx, g + top, fz), v3(hx, g + top, hz), w / tile, (top - 0.08) / tile));
      for (const y of [0.08, top]) metal.push(rod(v3(hx, g + y, hz), v3(fx, g + y, fz), 0.022));
      metal.push(rod(v3(fx, g + 0.08, fz), v3(fx, g + top, fz), 0.022));
      metal.push(rod(v3(hx, g + 0.08, hz), v3(hx, g + top, hz), 0.022));
    }
  }
}

function buildBenches(wood: THREE.BufferGeometry[], metal: THREE.BufferGeometry[]) {
  for (const b of BENCHES) {
    const ax = -b.fz;
    const az = b.fx;
    const at = (a: number, f: number, y: number) => v3(b.x + ax * a + b.fx * f, b.ground + y, b.z + az * a + b.fz * f);
    const L = BENCH.half * 2 - 0.05;
    // three slats to sit on, two to lean on
    for (const f of [-0.13, 0, 0.13]) {
      const p = at(0, f, 0);
      wood.push(box(p.x, BENCH.seat - 0.04 + b.ground, p.z, ax, az, b.fx, b.fz, L, 0.04, 0.11));
    }
    for (const y of [0.62, 0.78]) {
      const p = at(0, -0.2, 0);
      wood.push(box(p.x, b.ground + y, p.z, ax, az, b.fx, b.fz, L, 0.1, 0.035));
    }
    for (const a of [-BENCH.half + 0.2, BENCH.half - 0.2]) {
      metal.push(rod(at(a, 0.16, 0), at(a, 0.16, BENCH.seat - 0.04), 0.022, 5));
      metal.push(rod(at(a, -0.18, 0), at(a, -0.2, 0.86), 0.022, 5));
      metal.push(rod(at(a, 0.18, BENCH.seat - 0.05), at(a, -0.2, BENCH.seat - 0.05), 0.02, 5));
    }
  }
}

/** The floodlit ground: a sheet draped over each lit area, a little above it */
function buildPools(): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  for (const p of POOLS) {
    const nu = Math.max(2, Math.ceil(p.hu / 4));
    const nv = Math.max(2, Math.ceil(p.hv / 4));
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const u = -p.hu + (2 * p.hu * i) / nu;
        const v = -p.hv + (2 * p.hv * j) / nv;
        const [x, z] = pitchWorld(p, u, v);
        const g = groundAt(x, z);
        pos.push(x, floorAt(x, z, g + 0.3).y + 0.06, z);
        uv.push(i / nu, j / nv);
      }
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = i * (nv + 1) + j;
        const b = a + nv + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    parts.push(g.toNonIndexed());
    g.dispose();
  }
  return merged(parts);
}

/* --- The component ------------------------------------------------------------------------ */

export function Stadium({ modern, light }: { modern: boolean; light: React.RefObject<Lighting> }) {
  const built = useMemo(() => {
    const concrete: THREE.BufferGeometry[] = [];
    const seats: THREE.BufferGeometry[] = [];
    const metal: THREE.BufferGeometry[] = [];
    const dark: THREE.BufferGeometry[] = [];
    const lamps: THREE.BufferGeometry[] = [];
    const mesh: THREE.BufferGeometry[] = [];
    const wood: THREE.BufferGeometry[] = [];
    buildStands(concrete, seats, metal);
    const face = buildScoreboard(metal, dark);
    const heads = { big: [] as number[], small: [] as number[] };
    for (const t of TOWERS) {
      const c = buildTower(t, metal, lamps);
      (t.big ? heads.big : heads.small).push(c.x, c.y, c.z);
    }
    buildFences(metal, mesh);
    buildBenches(wood, metal);

    const disposables: { dispose(): void }[] = [];
    const meshes: THREE.Object3D[] = [];
    const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material, cast = true, receive = true) => {
      if (!geo) return null;
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      m.receiveShadow = receive;
      disposables.push(geo, mat);
      meshes.push(m);
      return m;
    };
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#a19d96', roughness: 0.92 });
    snowPatch(concreteMat, 'campus-stand-concrete');
    const seatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 });
    snowPatch(seatMat, 'campus-stand-seats');
    const woodMat = new THREE.MeshStandardMaterial({ color: '#8a5d39', roughness: 0.8 });
    snowPatch(woodMat, 'campus-bench-wood');
    add(merged(concrete), concreteMat);
    add(merged(seats), seatMat);
    add(merged(metal), new THREE.MeshStandardMaterial({ color: '#7d8388', roughness: 0.5, metalness: 0.6 }));
    add(merged(dark), new THREE.MeshStandardMaterial({ color: '#1d2023', roughness: 0.7, metalness: 0.3 }));
    add(merged(wood), woodMat);
    const lampMat = new THREE.MeshStandardMaterial({ color: '#d8dcdf', roughness: 0.25, metalness: 0.1, emissive: '#fff4dc', emissiveIntensity: 0 });
    add(merged(lamps), lampMat, false, false);
    const linkMap = chainLink();
    disposables.push(linkMap);
    add(
      merged(mesh),
      new THREE.MeshStandardMaterial({ map: linkMap, transparent: true, alphaTest: 0.02, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5 }),
      false,
      false,
    );

    // the scoreboard's face, redrawn when the score or the minute changes
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const faceMap = new THREE.CanvasTexture(canvas);
    faceMap.colorSpace = THREE.SRGBColorSpace;
    faceMap.anisotropy = 8;
    disposables.push(faceMap);
    const faceMat = new THREE.MeshStandardMaterial({ map: faceMap, emissiveMap: faceMap, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.6 });
    add(face, faceMat, false, false);

    // the lit ground: what's there brightened several times over (so turf
    // stays green and a court blue), plus a faint warm wash on top
    const poolMap = softRect();
    const sheet = { transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
    const poolMat = new THREE.MeshBasicMaterial({
      ...sheet,
      map: poolMap,
      color: '#000000',
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneFactor,
    });
    const washMat = new THREE.MeshBasicMaterial({ ...sheet, map: poolMap, color: '#ffe9c4', opacity: 0, blending: THREE.AdditiveBlending });
    disposables.push(poolMap);
    const poolGeo = buildPools();
    const pools = add(poolGeo, poolMat, false, false);
    const wash = poolGeo ? new THREE.Mesh(poolGeo, washMat) : null;
    disposables.push(washMat);
    for (const m of [pools, wash]) {
      if (!m) continue;
      m.renderOrder = 2;
      m.userData.noAO = true;
      if (m === wash) meshes.push(m);
    }
    const dot = glowDot();
    disposables.push(dot);
    const glows: THREE.Points[] = [];
    for (const [list, size] of [
      [heads.big, 7],
      [heads.small, 2.6],
    ] as const) {
      if (!list.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
      const mat = new THREE.PointsMaterial({ map: dot, size, color: '#fff1d8', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const pts = new THREE.Points(g, mat);
      pts.renderOrder = 3;
      pts.userData.noAO = true;
      disposables.push(g, mat);
      glows.push(pts);
      meshes.push(pts);
    }
    return { meshes, lampMat, poolMat, washMat, pools, wash, glows, faceMat, faceMap, canvas, dispose: () => disposables.forEach((d) => d.dispose()) };
  }, []);
  useEffect(() => () => built.dispose(), [built]);

  const shown = useRef({ home: -1, guest: -1, clock: '' });
  useFrame(() => {
    const night = modern ? (light.current?.night ?? 0) : 0;
    built.lampMat.emissiveIntensity = night * 14;
    built.poolMat.color.setRGB(1, 0.9, 0.74).multiplyScalar(night * 6);
    built.washMat.opacity = night * 0.05;
    // (not under a shootout's stadium, which has lights of its own)
    for (const m of [built.pools, built.wash]) if (m) m.visible = night > 0.03 && !stands.on;
    for (const p of built.glows) {
      (p.material as THREE.PointsMaterial).opacity = night * 0.9;
      p.visible = night > 0.03;
    }
    built.faceMat.emissiveIntensity = 0.5 + night * 0.9;
    const now = new Date();
    const clock = `${String(now.getHours() % 12 || 12).padStart(2, ' ')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const s = shown.current;
    if (s.home !== tally.home || s.guest !== tally.guest || s.clock !== clock) {
      s.home = tally.home;
      s.guest = tally.guest;
      s.clock = clock;
      drawScoreboard(built.canvas.getContext('2d')!, s.home, s.guest, clock);
      built.faceMap.needsUpdate = true;
    }
  });

  return (
    <>
      {built.meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </>
  );
}
