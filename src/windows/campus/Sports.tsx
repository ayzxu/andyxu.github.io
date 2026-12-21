/* Sports — the playing fields, painted and furnished: Gesling Stadium's
   gridiron (Tartan-red end zones) inside its 400 m track, the other
   gridirons and the soccer pitch striped by the mower, the tennis courts
   with their nets, the basketball courts with their hoops, the sand
   volleyball court, and the ball diamond's dirt and bases. Each is a sheet
   laid on the (levelled) ground with its markings painted on a canvas;
   goals, posts, hoops and nets stand on top. In winter, snow lies over
   them in drifts, the lines still showing through where it's thin. */

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundAt, PITCHES, terrainTriangles, TRACK } from './world';
import { NET_FOOT, NET_TOP } from './goal';
import { meshTexture } from './netTexture';
import { GOAL, TENNIS_POST, UPRIGHTS, baseFor, pitchLocal, pitchPosts, pitchWorld, type Pitch, type Track } from './pitches';
import { SNOW } from './materials';

/** Painted surfaces sit a hair over the ground (and are pulled toward the
    eye a little more), so feet and tyres stand on them, under the paths */
const LIFT = 0.012;

const TURF = ['#3f7d35', '#4a8a3d'];
const CMU_RED = '#a6192e';

/* --- Painting ---------------------------------------------------------------------- */

type Paint = { g: CanvasRenderingContext2D; hu: number; hv: number };

/** A canvas for a pitch at `ppm` pixels a metre, drawn in metres from its
    centre: x down its length, y across */
function canvasFor(p: Pitch, ppm: number, draw: (c: Paint) => void): THREE.CanvasTexture {
  const hu = p.len / 2 + p.run[0];
  const hv = p.wid / 2 + p.run[1];
  const scale = Math.min(ppm, 2048 / (2 * hu), 2048 / (2 * hv));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(2 * hu * scale);
  canvas.height = Math.ceil(2 * hv * scale);
  const g = canvas.getContext('2d')!;
  g.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
  draw({ g, hu, hv });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const line = (g: CanvasRenderingContext2D, w: number, pts: [number, number][], colour = '#f4f4ef') => {
  g.strokeStyle = colour;
  g.lineWidth = w;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
};
const box = (g: CanvasRenderingContext2D, w: number, x0: number, y0: number, x1: number, y1: number, colour?: string) =>
  line(
    g,
    w,
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
    colour,
  );
const arc = (g: CanvasRenderingContext2D, w: number, x: number, y: number, r: number, a0 = 0, a1 = Math.PI * 2, colour = '#f4f4ef') => {
  g.strokeStyle = colour;
  g.lineWidth = w;
  g.beginPath();
  g.arc(x, y, r, a0, a1);
  g.stroke();
};

/** Mown grass: bands across the length, a little grain on top */
function mown(c: Paint, band: number) {
  const { g, hu, hv } = c;
  g.fillStyle = TURF[0];
  g.fillRect(-hu, -hv, 2 * hu, 2 * hv);
  g.fillStyle = TURF[1];
  for (let x = -Math.round(hu / band) * band, k = 0; x < hu; x += band, k++) if (k % 2) g.fillRect(x, -hv, band, 2 * hv);
  grain(c, 'rgba(20,40,10,0.07)', 0.25);
}

/** Speckle, so a big flat colour doesn't look like plastic up close */
function grain({ g, hu, hv }: Paint, colour: string, size: number) {
  g.fillStyle = colour;
  const n = Math.min(40000, (hu * hv * 4) / (size * size * 6));
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) g.fillRect(-hu + rnd() * 2 * hu, -hv + rnd() * 2 * hv, size, size);
}

function football(p: Pitch, stadium: boolean, track: Track | null): THREE.CanvasTexture {
  return canvasFor(p, 12, (c) => {
    const { g } = c;
    if (track) {
      // the whole infield is turf, to the inside of the track
      g.save();
      g.beginPath();
      const half = track.straight / 2;
      g.arc(half, 0, track.radius, -Math.PI / 2, Math.PI / 2);
      g.arc(-half, 0, track.radius, Math.PI / 2, (Math.PI * 3) / 2);
      g.closePath();
      g.clip();
    }
    const L = p.len / 2;
    const W = p.wid / 2;
    const yard = 0.9144;
    const goal = L - 10 * yard;
    mown(c, 5 * yard);
    // end zones
    if (stadium) {
      g.fillStyle = CMU_RED;
      g.fillRect(-L, -W, 10 * yard, 2 * W);
      g.fillRect(goal, -W, 10 * yard, 2 * W);
      g.fillStyle = '#f4f4ef';
      g.font = `bold ${(5.2).toFixed(1)}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const side of [-1, 1]) {
        g.save();
        g.translate(side * (goal + 5 * yard), 0);
        g.rotate((side * Math.PI) / 2);
        g.fillText('CARNEGIE MELLON', 0, 0, 2 * W - 6);
        g.restore();
      }
    }
    // the border, goal lines, a line every five yards, a tick every yard
    g.lineCap = 'butt';
    box(g, 0.25, -L, -W, L, W);
    for (let k = -10; k <= 10; k++) line(g, k % 10 === 0 ? 0.2 : 0.13, [[k * 5 * yard, -W], [k * 5 * yard, W]]);
    for (let k = -50; k <= 50; k++) {
      if (k % 5 === 0) continue;
      const x = k * yard;
      for (const y of [-W, W - 0.6, -6.17 / 2 - 0.3, 6.17 / 2 - 0.3]) line(g, 0.1, [[x, y], [x, y + 0.6]]);
    }
    // the numbers, upright from each sideline
    g.fillStyle = '#f4f4ef';
    g.font = 'bold 1.8px Helvetica, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let k = -4; k <= 4; k++) {
      const n = String(50 - Math.abs(k) * 10);
      for (const side of [-1, 1]) {
        g.save();
        g.translate(k * 10 * yard, side * (W - 9 * yard - 0.9));
        g.rotate(side > 0 ? 0 : Math.PI);
        g.fillText(n.split('').join(' '), 0, 0);
        g.restore();
      }
    }
    if (stadium) {
      // midfield: a tartan square
      g.fillStyle = CMU_RED;
      g.fillRect(-3, -3, 6, 6);
      g.strokeStyle = '#f4f4ef';
      g.lineWidth = 0.25;
      g.strokeRect(-3, -3, 6, 6);
      g.fillStyle = '#f4f4ef';
      g.font = 'bold 3px Georgia, serif';
      g.fillText('CMU', 0, 0.1);
    }
    if (track) g.restore();
  });
}

function soccer(p: Pitch): THREE.CanvasTexture {
  return canvasFor(p, 11, (c) => {
    const { g } = c;
    const L = p.len / 2;
    const W = p.wid / 2;
    mown(c, p.len / 18);
    const w = 0.14;
    box(g, w, -L, -W, L, W);
    line(g, w, [[0, -W], [0, W]]);
    arc(g, w, 0, 0, 9.15);
    for (const s of [-1, 1]) {
      const e = s * L;
      box(g, w, e, -20.16, e - s * 16.5, 20.16);
      box(g, w, e, -9.16, e - s * 5.5, 9.16);
      // the arc outside the box, 9.15 m from the spot
      const spot = e - s * 11;
      const a = Math.acos(5.5 / 9.15);
      arc(g, w, spot, 0, 9.15, s > 0 ? Math.PI - a : -a, s > 0 ? Math.PI + a : a);
      g.fillStyle = '#f4f4ef';
      g.beginPath();
      g.arc(spot, 0, 0.15, 0, Math.PI * 2);
      g.fill();
      for (const t of [-1, 1]) arc(g, w, e, t * W, 1, 0, Math.PI * 2);
    }
    g.fillStyle = '#f4f4ef';
    g.beginPath();
    g.arc(0, 0, 0.15, 0, Math.PI * 2);
    g.fill();
    // the corners' arcs ran off the pitch: cover what's outside with turf again
    g.fillStyle = TURF[0];
    g.fillRect(-c.hu, -c.hv, c.hu - L, 2 * c.hv);
    g.fillRect(L, -c.hv, c.hu - L, 2 * c.hv);
    g.fillRect(-c.hu, -c.hv, 2 * c.hu, c.hv - W);
    g.fillRect(-c.hu, W, 2 * c.hu, c.hv - W);
    box(g, w, -L, -W, L, W);
  });
}

function tennis(p: Pitch): THREE.CanvasTexture {
  return canvasFor(p, 30, (c) => {
    const { g, hu, hv } = c;
    g.fillStyle = '#3f7656';
    g.fillRect(-hu, -hv, 2 * hu, 2 * hv);
    const L = 23.77 / 2;
    const W = 10.97 / 2;
    const S = 8.23 / 2;
    g.fillStyle = '#35618d';
    g.fillRect(-L, -W, 2 * L, 2 * W);
    grain(c, 'rgba(255,255,255,0.05)', 0.06);
    const w = 0.07;
    box(g, w, -L, -W, L, W);
    line(g, w, [[-L, -S], [L, -S]]);
    line(g, w, [[-L, S], [L, S]]);
    line(g, w, [[-6.4, -S], [-6.4, S]]);
    line(g, w, [[6.4, -S], [6.4, S]]);
    line(g, w, [[-6.4, 0], [6.4, 0]]);
    line(g, w, [[-L, 0], [-L + 0.2, 0]]);
    line(g, w, [[L, 0], [L - 0.2, 0]]);
  });
}

/** where a basket's rim is, in from its baseline, and the three-point line */
const basketFor = (p: Pitch) => ({ rim: 1.575, three: Math.min(6.75, p.wid / 2 - 0.9) });

function basketball(p: Pitch): THREE.CanvasTexture {
  return canvasFor(p, 26, (c) => {
    const { g, hu, hv } = c;
    g.fillStyle = '#3d6c4f';
    g.fillRect(-hu, -hv, 2 * hu, 2 * hv);
    const L = p.len / 2;
    const W = p.wid / 2;
    g.fillStyle = '#2f5c8c';
    g.fillRect(-L, -W, 2 * L, 2 * W);
    const { rim, three } = basketFor(p);
    const key = Math.min(5.8, L * 0.4);
    g.fillStyle = '#a63d32';
    for (const s of [-1, 1]) g.fillRect(s > 0 ? L - key : -L, -2.45, key, 4.9);
    g.beginPath();
    g.arc(0, 0, 1.8, 0, Math.PI * 2);
    g.fill();
    grain(c, 'rgba(255,255,255,0.05)', 0.06);
    const w = 0.08;
    box(g, w, -L, -W, L, W);
    line(g, w, [[0, -W], [0, W]]);
    arc(g, w, 0, 0, 1.8);
    for (const s of [-1, 1]) {
      const e = s * L;
      box(g, w, e, -2.45, e - s * key, 2.45);
      arc(g, w, e - s * key, 0, 1.8, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? (Math.PI * 3) / 2 : Math.PI / 2);
      // the three-point line: straight off the baseline, then round the rim
      const side = W - 0.9;
      const bx = e - s * rim;
      const reach = Math.sqrt(Math.max(0, three * three - side * side));
      const a = Math.atan2(side, -s * reach);
      if (three >= side) {
        line(g, w, [[e, -side], [bx - s * reach, -side]]);
        line(g, w, [[e, side], [bx - s * reach, side]]);
        arc(g, w, bx, 0, three, s > 0 ? a : -a, s > 0 ? -a : a);
      } else arc(g, w, bx, 0, three, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? (Math.PI * 3) / 2 : Math.PI / 2);
    }
  });
}

function volleyball(p: Pitch): THREE.CanvasTexture {
  return canvasFor(p, 24, (c) => {
    const { g, hu, hv } = c;
    g.fillStyle = '#d8c18e';
    g.fillRect(-hu, -hv, 2 * hu, 2 * hv);
    grain(c, 'rgba(120,95,55,0.16)', 0.05);
    grain(c, 'rgba(255,250,235,0.18)', 0.05);
    box(g, 0.06, -p.len / 2, -p.wid / 2, p.len / 2, p.wid / 2, '#2d62b8');
  });
}

function diamond(p: Pitch): THREE.CanvasTexture {
  return canvasFor(p, 14, (c) => {
    const { g } = c;
    const base = baseFor(p);
    const home = -p.len / 2 + 6;
    const mound = home + base * 0.7;
    const dirt = '#a8774d';
    const d = base / Math.SQRT2;
    // the infield's dirt: a fan out past the bases, and round home plate
    g.fillStyle = dirt;
    g.beginPath();
    g.moveTo(home, 0);
    g.arc(mound, 0, base * 1.05, -Math.PI * 0.62, Math.PI * 0.62);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(home, 0, 4, 0, Math.PI * 2);
    g.fill();
    grain(c, 'rgba(70,45,25,0.14)', 0.08);
    // the grass inside the base paths is the ground's own
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    const inset = 1.6;
    g.beginPath();
    g.moveTo(home + inset * 1.6, 0);
    g.lineTo(home + d, -d + inset);
    g.lineTo(home + 2 * d - inset * 1.6, 0);
    g.lineTo(home + d, d - inset);
    g.closePath();
    g.fill();
    g.restore();
    g.fillStyle = dirt;
    g.beginPath();
    g.arc(mound, 0, 2.7, 0, Math.PI * 2);
    g.fill();
    // foul lines out to the field's edge; bases and plate
    const far = p.len;
    line(g, 0.1, [[home + far, -far], [home, 0], [home + far, far]]);
    g.fillStyle = '#f4f4ef';
    for (const [x, y] of [
      [home + d, -d],
      [home + 2 * d, 0],
      [home + d, d],
    ])
      g.fillRect(x - 0.2, y - 0.2, 0.4, 0.4);
    g.fillRect(mound - 0.1, -0.3, 0.2, 0.6);
    g.beginPath();
    g.moveTo(home - 0.25, -0.22);
    g.lineTo(home + 0.05, -0.22);
    g.lineTo(home + 0.22, 0);
    g.lineTo(home + 0.05, 0.22);
    g.lineTo(home - 0.25, 0.22);
    g.fill();
    for (const s of [-1, 1]) box(g, 0.07, home - 0.9, s * 0.4, home + 0.9, s * 1.6);
  });
}

/* --- Sheets laid on the ground ------------------------------------------------------- */

/** The ground's own triangles under the rectangle u0…u1 × v0…v1 of a
    frame, cut to it: a sheet that lies exactly on the ground, however the
    ground folds */
function cutSheet(frame: { x: number; z: number; ux: number; uz: number }, u0: number, u1: number, v0: number, v1: number): THREE.BufferGeometry {
  const corners = [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1],
  ].map(([u, v]) => pitchWorld(frame, u, v));
  const xs = corners.map((c) => c[0]);
  const zs = corners.map((c) => c[1]);
  const tris = terrainTriangles(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  const pos: number[] = [];
  const uv: number[] = [];
  const normal: number[] = [];
  type P = [u: number, v: number, y: number];
  const clip = (poly: P[], keep: (p: P) => number): P[] => {
    const out: P[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ka = keep(a);
      const kb = keep(b);
      if (ka >= 0) out.push(a);
      if (ka >= 0 !== kb >= 0) {
        const t = ka / (ka - kb);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      }
    }
    return out;
  };
  const emit = ([u, v, y]: P) => {
    const [x, z] = pitchWorld(frame, u, v);
    pos.push(x, y + LIFT, z);
    uv.push((u - u0) / (u1 - u0), 1 - (v - v0) / (v1 - v0));
    // the ground's slope, smoothed over a couple of metres like its shading
    const dx = groundAt(x + 2, z) - groundAt(x - 2, z);
    const dz = groundAt(x, z + 2) - groundAt(x, z - 2);
    const n = Math.hypot(dx, 4, dz);
    normal.push(-dx / n, 4 / n, -dz / n);
  };
  for (let k = 0; k < tris.length; k += 9) {
    let poly: P[] = [0, 3, 6].map((o) => [...pitchLocal(frame, tris[k + o], tris[k + o + 2]), tris[k + o + 1]] as P);
    poly = clip(poly, (p) => p[0] - u0);
    poly = clip(poly, (p) => u1 - p[0]);
    poly = clip(poly, (p) => p[1] - v0);
    poly = clip(poly, (p) => v1 - p[1]);
    if (poly.length < 3) continue;
    // fan it, wound to face up
    for (let i = 1; i < poly.length - 1; i++) {
      const [a, b, c] = [poly[0], poly[i], poly[i + 1]];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(cross) < 1e-9) continue;
      // u, v is a turn of x, z, so up is the side where (u, v) runs clockwise
      if (cross < 0) [a, b, c].forEach(emit);
      else [a, c, b].forEach(emit);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return g;
}

/** A sheet over the rectangle u0…u1 × v0…v1 of a frame, following the
    ground, every `step` metres */
function sheet(frame: { x: number; z: number; ux: number; uz: number }, u0: number, u1: number, v0: number, v1: number, step = 2): THREE.BufferGeometry {
  const nu = Math.max(1, Math.ceil((u1 - u0) / step));
  const nv = Math.max(1, Math.ceil((v1 - v0) / step));
  const pos: number[] = [];
  const uv: number[] = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const u = u0 + ((u1 - u0) * i) / nu;
      const v = v0 + ((v1 - v0) * j) / nv;
      const [x, z] = pitchWorld(frame, u, v);
      pos.push(x, groundAt(x, z) + LIFT, z);
      // the canvas's top row is v0
      uv.push(i / nu, 1 - j / nv);
    }
  const index: number[] = [];
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + 1;
      const c = a + nu + 1;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // wound the other way if the frame's v runs to its left
  if (g.attributes.normal.getY(0) < 0) {
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]];
    g.setIndex(index);
    g.computeVertexNormals();
  }
  return g;
}

/** The track's surface: a ribbon round the oval, u along it, v across */
function trackGeometry(t: Track, d0: number, d1: number): THREE.BufferGeometry {
  const half = t.straight / 2;
  const R = t.radius;
  // the inside edge, and which way is out, all the way round
  const rows: [number, number, number, number][] = [];
  const n = 40;
  const m = 60;
  for (let i = 0; i < n; i++) rows.push([-half + (t.straight * i) / n, R, 0, 1]);
  for (let i = 0; i < m; i++) {
    const a = Math.PI / 2 - (Math.PI * i) / m;
    rows.push([half + Math.cos(a) * R, Math.sin(a) * R, Math.cos(a), Math.sin(a)]);
  }
  for (let i = 0; i < n; i++) rows.push([half - (t.straight * i) / n, -R, 0, -1]);
  for (let i = 0; i <= m; i++) {
    const a = -Math.PI / 2 - (Math.PI * i) / m;
    rows.push([-half + Math.cos(a) * R, Math.sin(a) * R, Math.cos(a), Math.sin(a)]);
  }
  const across = 6;
  const pos: number[] = [];
  const uv: number[] = [];
  let s = 0;
  rows.forEach(([u, v, nu, nv], i) => {
    if (i) s += Math.hypot(u - rows[i - 1][0], v - rows[i - 1][1]);
    for (let k = 0; k <= across; k++) {
      const d = d0 + ((d1 - d0) * k) / across;
      const [x, z] = pitchWorld(t, u + nu * d, v + nv * d);
      pos.push(x, groundAt(x, z) + LIFT, z);
      uv.push(s / 4, k / across);
    }
  });
  const index: number[] = [];
  for (let i = 0; i < rows.length - 1; i++)
    for (let k = 0; k < across; k++) {
      const a = i * (across + 1) + k;
      index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) {
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]];
    g.setIndex(index);
    g.computeVertexNormals();
  }
  return g;
}

/** The lanes, painted across a short length of track that repeats */
function trackTexture(t: Track, d0: number, d1: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#b4513c';
  g.fillRect(0, 0, 64, 512);
  const px = (d: number) => ((d - d0) / (d1 - d0)) * 512;
  for (let i = 0; i < 900; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(90,25,15,0.25)' : 'rgba(230,140,110,0.2)';
    g.fillRect(Math.random() * 64, Math.random() * 512, 1, 1);
  }
  // the kerb inside, and the lines between the lanes
  g.fillStyle = '#e8e8e2';
  g.fillRect(0, 0, 64, px(0));
  for (let k = 0; k <= t.lanes; k++) g.fillRect(0, px(k * t.lane) - 1.5, 64, 3);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Snow over a pitch: whiter where it's drifted, the paint showing through
    where it's thin */
function snowy(m: THREE.MeshStandardMaterial, key: string) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPitchAt;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPitchAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnow;
        uniform vec3 uSnowColour;
        varying vec3 vPitchAt;
        float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1, 0)), u.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float drift = pNoise(vPitchAt.xz * 0.08) * 0.6 + pNoise(vPitchAt.xz * 0.5) * 0.4;
        diffuseColor.rgb = mix(diffuseColor.rgb, uSnowColour, uSnow * (0.22 + 0.42 * drift));`,
      );
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/* --- What stands on them ---------------------------------------------------------- */

type Kit = { yellow: THREE.BufferGeometry[]; white: THREE.BufferGeometry[]; dark: THREE.BufferGeometry[]; orange: THREE.BufferGeometry[]; net: THREE.BufferGeometry[] };

/** A rod from a to b (world points), r thick */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 8): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, sides, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g.toNonIndexed();
}

/** A point on a pitch, `h` over the ground */
function on(p: { x: number; z: number; ux: number; uz: number }, u: number, v: number, h: number, ground?: number) {
  const [x, z] = pitchWorld(p, u, v);
  return new THREE.Vector3(x, (ground ?? groundAt(x, z)) + h, z);
}

/** A flat panel (a backboard, a net) between four points */
function panel(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, uRepeat = 1, vRepeat = 1): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, uRepeat, 0, uRepeat, vRepeat, 0, 0, uRepeat, vRepeat, 0, vRepeat], 2));
  g.computeVertexNormals();
  return g;
}

function furnish(p: Pitch, kit: Kit) {
  const W = p.wid / 2;
  const g0 = groundAt(p.x, p.z);
  // the posts stand where pitchPosts says (world.ts makes the same ones solid)
  const posts = pitchPosts(p);
  if (p.kind === 'football') {
    // goalposts on the end lines: a gooseneck up from behind, in its pad,
    // the crossbar, and the uprights
    const { half, bar, top } = UPRIGHTS;
    for (const neck of posts) {
      const s = Math.sign(neck.u);
      const e = neck.u - s * UPRIGHTS.back;
      const g = groundAt(...pitchWorld(p, e, 0));
      kit.yellow.push(rod(on(p, neck.u, 0, 0, g), on(p, neck.u, 0, bar, g), 0.13));
      kit.yellow.push(rod(on(p, neck.u, 0, bar, g), on(p, e, 0, bar, g), 0.1));
      kit.yellow.push(rod(on(p, e, -half, bar, g), on(p, e, half, bar, g), 0.07));
      for (const t of [-1, 1]) kit.yellow.push(rod(on(p, e, t * half, bar, g), on(p, e, t * half, top, g), 0.055));
      kit.white.push(rod(on(p, neck.u, 0, 0, g), on(p, neck.u, 0, 1.9, g), neck.r, 10));
    }
  } else if (p.kind === 'soccer') {
    // (the frame and its stays; the net's hung on it by GoalNets.tsx)
    const H = GOAL.height;
    const D = NET_FOOT;
    const T = NET_TOP;
    for (const post of posts) {
      const s = Math.sign(post.u);
      const e = post.u;
      const v = post.v;
      const g = groundAt(...pitchWorld(p, e, 0));
      kit.white.push(rod(on(p, e, v, 0, g), on(p, e, v, H, g), post.r));
      kit.white.push(rod(on(p, e + s * D, v, 0, g), on(p, e + s * T, v, H, g), 0.03));
      kit.white.push(rod(on(p, e, v, H, g), on(p, e + s * T, v, H, g), 0.03));
      if (v > 0) continue;
      // once a goal: the crossbar, and the rail along the net's foot
      const G = GOAL.half;
      kit.white.push(rod(on(p, e, -G, H, g), on(p, e, G, H, g), 0.06));
      kit.white.push(rod(on(p, e + s * D, -G, 0.03, g), on(p, e + s * D, G, 0.03, g), 0.03));
    }
  } else if (p.kind === 'basketball') {
    const { rim } = basketFor(p);
    for (const post of posts) {
      const s = Math.sign(post.u);
      const e = s * (p.len / 2);
      const g = groundAt(...pitchWorld(p, e, 0));
      const pole = post.u;
      const board = e - s * (rim - 0.375);
      kit.dark.push(rod(on(p, pole, 0, 0, g), on(p, pole, 0, post.height, g), post.r));
      kit.dark.push(rod(on(p, pole, 0, post.height, g), on(p, board + s * 0.1, 0, 3.4, g), 0.06));
      kit.white.push(panel(on(p, board, -0.9, 2.9, g), on(p, board, 0.9, 2.9, g), on(p, board, 0.9, 3.95, g), on(p, board, -0.9, 3.95, g)));
      // the rim, a ring of short rods
      const c = e - s * rim;
      for (let k = 0; k < 12; k++) {
        const a0 = (k / 12) * Math.PI * 2;
        const a1 = ((k + 1) / 12) * Math.PI * 2;
        kit.orange.push(rod(on(p, c + Math.cos(a0) * 0.23, Math.sin(a0) * 0.23, 3.05, g), on(p, c + Math.cos(a1) * 0.23, Math.sin(a1) * 0.23, 3.05, g), 0.012, 5));
        kit.net.push(
          panel(
            on(p, c + Math.cos(a0) * 0.23, Math.sin(a0) * 0.23, 3.05, g),
            on(p, c + Math.cos(a1) * 0.23, Math.sin(a1) * 0.23, 3.05, g),
            on(p, c + Math.cos(a1) * 0.14, Math.sin(a1) * 0.14, 2.65, g),
            on(p, c + Math.cos(a0) * 0.14, Math.sin(a0) * 0.14, 2.65, g),
            1.5,
            4,
          ),
        );
      }
    }
  } else if (p.kind === 'tennis') {
    const post = TENNIS_POST;
    for (const q of posts) kit.dark.push(rod(on(p, 0, q.v, 0, g0), on(p, 0, q.v, q.height, g0), q.r));
    kit.net.push(panel(on(p, 0, -post, 0.05, g0), on(p, 0, post, 0.05, g0), on(p, 0, post, 1.0, g0), on(p, 0, -post, 1.0, g0), 160, 20));
    kit.white.push(rod(on(p, 0, -post, 1.04, g0), on(p, 0, 0, 0.9, g0), 0.035, 5));
    kit.white.push(rod(on(p, 0, 0, 0.9, g0), on(p, 0, post, 1.04, g0), 0.035, 5));
  } else if (p.kind === 'volleyball') {
    const post = W + 1;
    for (const q of posts) kit.dark.push(rod(on(p, 0, q.v, 0, g0), on(p, 0, q.v, q.height, g0), q.r));
    kit.net.push(panel(on(p, 0, -W - 0.5, 1.43, g0), on(p, 0, W + 0.5, 1.43, g0), on(p, 0, W + 0.5, 2.38, g0), on(p, 0, -W - 0.5, 2.38, g0), 90, 10));
    kit.white.push(rod(on(p, 0, -post, 2.41, g0), on(p, 0, post, 2.41, g0), 0.03, 5));
  }
}

/* --- The component ------------------------------------------------------------------ */

export function Sports() {
  const built = useMemo(() => {
    const disposables: { dispose(): void }[] = [];
    const sheets: THREE.Mesh[] = [];
    const cache = new Map<string, THREE.Texture>();
    const material = (map: THREE.Texture, key: string, cut = false) => {
      const m = snowy(
        new THREE.MeshStandardMaterial({
          map,
          roughness: 0.92,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
          alphaTest: cut ? 0.5 : 0,
        }),
        key,
      );
      disposables.push(m, map);
      return m;
    };
    for (const p of PITCHES) {
      const inTrack = !!TRACK && Math.hypot(TRACK.x - p.x, TRACK.z - p.z) < 1;
      const shared = `${p.kind}:${p.len.toFixed(0)}x${p.wid.toFixed(0)}`;
      let map = p.kind === 'tennis' ? cache.get(shared) : undefined;
      if (!map) {
        map =
          p.kind === 'football'
            ? football(p, inTrack, inTrack ? TRACK : null)
            : p.kind === 'soccer'
              ? soccer(p)
              : p.kind === 'tennis'
                ? tennis(p)
                : p.kind === 'basketball'
                  ? basketball(p)
                  : p.kind === 'volleyball'
                    ? volleyball(p)
                    : diamond(p);
        cache.set(shared, map);
      }
      const hu = p.len / 2 + p.run[0];
      const hv = p.wid / 2 + p.run[1];
      const mesh = new THREE.Mesh(cutSheet(p, -hu, hu, -hv, hv), material(map, 'campus-pitch', p.kind === 'baseball' || inTrack));
      mesh.receiveShadow = true;
      disposables.push(mesh.geometry);
      sheets.push(mesh);
    }
    if (TRACK) {
      const d0 = -0.15;
      const d1 = TRACK.lanes * TRACK.lane + 0.35;
      const mesh = new THREE.Mesh(trackGeometry(TRACK, d0, d1), material(trackTexture(TRACK, d0, d1), 'campus-pitch'));
      mesh.receiveShadow = true;
      disposables.push(mesh.geometry);
      sheets.push(mesh);
      // the finish line, across the end of the home straight
      const end = TRACK.straight / 2;
      const finish = new THREE.Mesh(
        sheet(TRACK, end - 0.05, end + 0.05, TRACK.radius, TRACK.radius + TRACK.lanes * TRACK.lane, 0.5),
        new THREE.MeshStandardMaterial({ color: '#f4f4ef', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      finish.receiveShadow = true;
      disposables.push(finish.geometry, finish.material as THREE.Material);
      sheets.push(finish);
    }

    const kit: Kit = { yellow: [], white: [], dark: [], orange: [], net: [] };
    for (const p of PITCHES) furnish(p, kit);
    const net = meshTexture();
    const mats = {
      yellow: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.5, metalness: 0.2 }),
      white: new THREE.MeshStandardMaterial({ color: '#f1f1ec', roughness: 0.6, side: THREE.DoubleSide }),
      dark: new THREE.MeshStandardMaterial({ color: '#2b3135', roughness: 0.5, metalness: 0.4 }),
      orange: new THREE.MeshStandardMaterial({ color: '#e0581f', roughness: 0.5, metalness: 0.3 }),
      net: new THREE.MeshStandardMaterial({ map: net, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }),
    };
    disposables.push(net, ...Object.values(mats));
    const props: THREE.Mesh[] = [];
    for (const k of Object.keys(kit) as (keyof Kit)[]) {
      if (!kit[k].length) continue;
      const geo = mergeGeometries(kit[k].map((g) => (g.index ? g.toNonIndexed() : g)));
      for (const g of kit[k]) g.dispose();
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mats[k]);
      mesh.castShadow = k !== 'net';
      mesh.receiveShadow = true;
      disposables.push(geo);
      props.push(mesh);
    }
    return { sheets, props, dispose: () => disposables.forEach((d) => d.dispose()) };
  }, []);
  useEffect(() => () => built.dispose(), [built]);

  return (
    <>
      {built.sheets.map((m, i) => (
        <primitive key={`s${i}`} object={m} />
      ))}
      {built.props.map((m, i) => (
        <primitive key={`p${i}`} object={m} />
      ))}
    </>
  );
}
