/* build-map — a city drawn small, for the map (M): what CampusMap.tsx shows of
   it before you're close enough in for its buildings one by one.

     node tools/world/build-map.mjs <world's directory> …

   Made from the world's own chunks, once build-world.mjs has written them, and
   put beside its manifest:

   - map.png: its ground, 8 m a pixel, in the map's colours (mapPaint.ts, INK):
     grass, woods, water, car parks, and how much of each pixel is built on;
   - map.json: every road in it as a line, the pieces the chunks cut it into
     joined up again and smoothed to the metre, with how much each matters; and
     its parks and schools by name.

   A world without them is shown as its picture from the air, as before. */

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeIndexedPng, medianCut } from './geo.mjs';

const COLOURS = { land: '#2d353c', grass: '#3d5941', wood: '#30493a', water: '#3f7fb0', parking: '#3a434b', hall: '#5c6771' };
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** by the chunks' numbers for what covers the ground (outskirts.ts, COVER): built on, grass, wood, water, car park, trees over it */
const COVER = [COLOURS.land, COLOURS.grass, COLOURS.wood, COLOURS.water, COLOURS.parking, COLOURS.land].map(rgbOf);
const HALL = rgbOf(COLOURS.hall);
/** a pixel is 2 × 2 of the cells a chunk's cover is in */
const OVER = 2;
/** a line's points are this near where they were (m) */
const SMOOTH = 0.8;
/** roads are filed by squares this big (m), for the map to skip what's out of view; and none is longer in one piece */
const FILE = 2048;
const LONGEST = 1600;

/** Lines without the points that hardly matter (Douglas and Peucker's) */
function smooth(pts, by) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = pts[a];
    const [dx, dz] = [pts[b][0] - ax, pts[b][1] - az];
    const len2 = dx * dx + dz * dz;
    let [worst, at] = [by * by, -1];
    for (let i = a + 1; i < b; i++) {
      const t = len2 ? Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - az) * dz) / len2)) : 0;
      const d = (ax + dx * t - pts[i][0]) ** 2 + (az + dz * t - pts[i][1]) ** 2;
      if (d > worst) [worst, at] = [d, i];
    }
    if (at < 0) continue;
    keep[at] = 1;
    stack.push([a, at], [at, b]);
  }
  return pts.filter((_, i) => keep[i]);
}

/** Pieces of road end to end again: whole streets, each running on across its junctions into whatever goes straightest ahead.
    How much a street matters is by its width all along and how far it goes, not a block at a time */
function streets(pieces) {
  const key = (p) => p[0] * 1e6 + p[1];
  const ends = new Map();
  const add = (k, e) => (ends.get(k) ?? ends.set(k, []).get(k)).push(e);
  /** which way a piece sets off from its end, a little way along it */
  const way = (pts) => {
    let [k, long] = [0, 0];
    while (k + 1 < pts.length && long < 120) long += Math.hypot(pts[k + 1][0] - pts[k][0], pts[++k][1] - pts[k - 1][1]);
    const d = Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]) || 1;
    return [(pts[k][0] - pts[0][0]) / d, (pts[k][1] - pts[0][1]) / d];
  };
  for (const p of pieces) {
    p.on = [null, null];
    add(key(p.pts[0]), { p, end: 0, way: way(p.pts) });
    add(key(p.pts[p.pts.length - 1]), { p, end: 1, way: way(p.pts.slice().reverse()) });
  }
  // at each junction: the straightest pair runs on, then the next straightest
  for (const all of ends.values()) {
    const pairs = [];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      const straight = -(a.way[0] * b.way[0] + a.way[1] * b.way[1]);
      const alike = Math.min(a.p.w, b.p.w) / Math.max(a.p.w, b.p.w);
      if (a.p !== b.p && (straight > 0.82 || all.length === 2) && alike > 0.42) pairs.push([straight + alike * 0.3, a, b]);
    }));
    pairs.sort((a, b) => b[0] - a[0]);
    for (const [, a, b] of pairs) {
      if (a.p.on[a.end] || b.p.on[b.end]) continue;
      a.p.on[a.end] = b;
      b.p.on[b.end] = a;
    }
  }
  const used = new Set();
  const out = [];
  for (const first of pieces) {
    if (used.has(first)) continue;
    used.add(first);
    const run = [{ p: first, back: false }];
    for (const end of [1, 0]) {
      let [at, out2] = [first, end];
      for (;;) {
        const next = at.on[out2];
        if (!next || used.has(next.p)) break;
        used.add(next.p);
        if (end) run.push({ p: next.p, back: next.end === 1 });
        else run.unshift({ p: next.p, back: next.end === 0 });
        [at, out2] = [next.p, 1 - next.end];
      }
    }
    const len = run.reduce((t, r) => t + r.p.len, 0);
    const w = run.reduce((t, r) => t + r.p.w * r.p.len, 0) / Math.max(len, 1e-6);
    out.push({ run, len, w, score: w * Math.min(1, Math.max(0.35, len / 2500)) ** 0.45 });
  }
  return out;
}

function areaOf(ring) {
  let [a, x, z] = [0, 0, 0];
  const [ox, oz] = ring[0];
  ring.forEach(([px, pz], i) => {
    const [qx, qz] = ring[(i + 1) % ring.length];
    const c = (px - ox) * (qz - oz) - (qx - ox) * (pz - oz);
    a += c;
    x += (px + qx - 2 * ox) * c;
    z += (pz + qz - 2 * oz) * c;
  });
  return Math.abs(a) < 1e-6 ? { area: 0, x: ox, z: oz } : { area: Math.abs(a) / 2, x: ox + x / (3 * a), z: oz + z / (3 * a) };
}

for (const dir of process.argv.slice(2)) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const { chunk: CHUNK, coverCell: CELL, grid } = manifest;
  const n = CHUNK / CELL;
  const [x0, z0] = [grid.i0 * CHUNK, grid.j0 * CHUNK];
  const [w, h] = [(grid.cols * n) / OVER, (grid.rows * n) / OVER];
  const rgb = new Float32Array(w * h * 3).fill(-1);
  const built = new Float32Array(w * h);
  const pieces = [];
  const named = new Map();
  let files = 0;
  for (const file of readdirSync(join(dir, 'chunks'))) {
    const [i, j] = file.replace('.json', '').split('_').map(Number);
    if (!Number.isInteger(i) || !Number.isInteger(j)) continue;
    files++;
    const raw = JSON.parse(readFileSync(join(dir, 'chunks', file), 'utf8'));
    const [cx, cz] = [i * CHUNK, j * CHUNK];
    // its ground
    const cover = new Uint8Array(n * n);
    for (let k = 0, at = 0; k < raw.c.length; k += 2) {
      cover.fill(raw.c[k], at, at + raw.c[k + 1]);
      at += raw.c[k + 1];
    }
    const px = ((i - grid.i0) * n) / OVER;
    const pz = ((j - grid.j0) * n) / OVER;
    for (let r = 0; r < n / OVER; r++)
      for (let c = 0; c < n / OVER; c++) {
        const sum = [0, 0, 0];
        for (let dr = 0; dr < OVER; dr++) for (let dc = 0; dc < OVER; dc++) COVER[cover[(r * OVER + dr) * n + c * OVER + dc]].forEach((v, k) => (sum[k] += v / (OVER * OVER)));
        rgb.set(sum, ((pz + r) * w + px + c) * 3);
      }
    // how much of it is built on, by 2 m steps across each building
    const PX = CELL * OVER;
    for (const b of raw.b ?? []) {
      const ring = [];
      for (let k = 0; k + 1 < b.p.length; k += 2) ring.push([b.p[k] / 10 + cx - x0, b.p[k + 1] / 10 + cz - z0]);
      const zs = ring.map((q) => q[1]);
      for (let z = Math.ceil(Math.min(...zs) / 2 - 0.5) * 2 + 1; z < Math.max(...zs); z += 2) {
        const cuts = [];
        ring.forEach(([ax, az], k) => {
          const [bx, bz] = ring[(k + 1) % ring.length];
          if (az > z !== bz > z) cuts.push(ax + ((bx - ax) * (z - az)) / (bz - az));
        });
        cuts.sort((a, b) => a - b);
        const row = Math.floor(z / PX);
        if (row < 0 || row >= h) continue;
        for (let k = 0; k + 1 < cuts.length; k += 2)
          for (let x = cuts[k]; x < cuts[k + 1]; ) {
            const col = Math.floor(x / PX);
            const to = Math.min(cuts[k + 1], (col + 1) * PX);
            if (col >= 0 && col < w) built[row * w + col] += ((to - x) * 2) / (PX * PX);
            x = Math.max(to, x + 1e-6);
          }
      }
    }
    // its roads, in the world's own decimetres
    for (const p of raw.p ?? []) {
      if (p.k !== 'road') continue;
      const pts = [];
      for (let k = 0; k + 1 < p.p.length; k += 2) {
        const q = [p.p[k] + cx * 10, p.p[k + 1] + cz * 10];
        const last = pts[pts.length - 1];
        if (!last || last[0] !== q[0] || last[1] !== q[1]) pts.push(q);
      }
      if (pts.length > 1) pieces.push({ w: p.w, pts, len: pts.reduce((s, q, k) => (k ? s + Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1]) / 10 : 0), 0) });
    }
    // and what in it has a name: its parks and its schools (nobody's house)
    for (const f of raw.f ?? []) {
      if (!f.n || (f.k !== 'park' && f.k !== 'school')) continue;
      const ring = [];
      for (let k = 0; k + 1 < f.p.length; k += 2) ring.push([f.p[k] / 10 + cx, f.p[k + 1] / 10 + cz]);
      if (ring.length < 3) continue;
      const m = areaOf(ring);
      const id = `${f.k}|${f.n}`;
      const had = named.get(id);
      // (cut at the chunks' edges it comes in pieces: the middle of them all; but another of the same name across the city is another)
      if (had && Math.hypot(had.x / had.area - m.x, had.z / had.area - m.z) < 2500) {
        had.area += m.area;
        had.x += m.x * m.area;
        had.z += m.z * m.area;
      } else if (!had) named.set(id, { kind: f.k, n: f.n, area: Math.max(1, m.area), x: m.x * Math.max(1, m.area), z: m.z * Math.max(1, m.area) });
    }
  }

  // the picture: the ground, and over it what's built, as much as there is in each pixel
  const land = rgbOf(COLOURS.land);
  const out = new Uint8Array(w * h * 3);
  for (let k = 0; k < w * h; k++) {
    const b = Math.min(1, built[k]);
    for (let c = 0; c < 3; c++) {
      const under = rgb[k * 3] < 0 ? land[c] : rgb[k * 3 + c];
      out[k * 3 + c] = Math.round(under + (HALL[c] - under) * b);
    }
  }
  const sample = [];
  for (let k = 0; k < w * h; k += 5) sample.push(out[k * 3], out[k * 3 + 1], out[k * 3 + 2]);
  const palette = medianCut(Uint8Array.from(sample), 200).concat(COVER, [HALL]).slice(0, 256);
  const memo = new Map();
  const index = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) {
    const [r, g, b] = [out[k * 3], out[k * 3 + 1], out[k * 3 + 2]];
    const key = (r << 16) | (g << 8) | b;
    let best = memo.get(key);
    if (best === undefined) {
      let bestD = Infinity;
      palette.forEach(([pr, pg, pb], q) => {
        const d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
        if (d < bestD) [bestD, best] = [d, q];
      });
      memo.set(key, best);
    }
    index[k] = best;
  }
  writeFileSync(join(dir, 'map.png'), encodeIndexedPng(w, h, index, palette));

  // the roads: how much each street matters, beside the rest of the city's
  const total = pieces.reduce((t, p) => t + p.len, 0);
  const all = streets(pieces).sort((a, b) => b.score - a.score);
  let sum = 0;
  for (const st of all) {
    st.rank = sum < total * 0.1 && st.len > 500 ? 0 : sum < total * 0.27 && st.len > 250 ? 1 : st.w >= 7.5 ? 2 : 3;
    if (st.rank < 2) sum += st.len;
  }
  const filed = new Map();
  let points = 0;
  const STEP = 2; // (its points are in half metres)
  for (const st of all) {
    // (its width changes along it: a line for each stretch as wide)
    const stretches = [];
    for (const { p, back } of st.run) {
      const pts = back ? p.pts.slice().reverse() : p.pts;
      const last = stretches[stretches.length - 1];
      if (last && Math.abs(last.w - p.w) < 1.6 && last.len < LONGEST) {
        last.pts.push(...pts.slice(1));
        last.len += p.len;
      } else stretches.push({ w: p.w, len: p.len, pts: pts.slice() });
    }
    for (const q of stretches) {
      const pts = smooth(q.pts.map(([x, z]) => [x / 10, z / 10]), SMOOTH).map(([x, z]) => [Math.round(x * STEP), Math.round(z * STEP)]);
      if (pts.length < 2 || q.len < 2) continue;
      const mid = pts[pts.length >> 1];
      const key = `${Math.floor(mid[0] / STEP / FILE)}_${Math.floor(mid[1] / STEP / FILE)}`;
      const flat = [st.rank, Math.round(q.w), ...pts[0]];
      for (let k = 1; k < pts.length; k++) flat.push(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      (filed.get(key) ?? filed.set(key, []).get(key)).push(flat);
      points += pts.length;
    }
  }
  const names = [...named.values()]
    .map((p) => [p.kind === 'park' ? 0 : 1, p.n, Math.round(p.x / p.area), Math.round(p.z / p.area), Math.round(Math.sqrt(p.area))])
    .filter((p) => p[4] >= 25)
    .sort((a, b) => b[4] - a[4]);
  const map = { v: 1, picture: { x0, z0, w, h, cell: CELL * OVER }, step: 1 / STEP, roads: Object.fromEntries(filed), names };
  writeFileSync(join(dir, 'map.json'), JSON.stringify(map));
  const size = (f) => `${(statSync(join(dir, f)).size / 1e6).toFixed(2)} MB`;
  console.log(`${manifest.name}: ${files} chunks, ${Math.round(total / 1000)} km of road (${[0, 1].map((k) => Math.round(all.reduce((t, q) => t + (q.rank === k ? q.len : 0), 0) / 1000)).join(' and ')} km that matters most) in ${points} points, ${names.length} names; map.png ${w} × ${h}, ${size('map.png')}; map.json ${size('map.json')}`);
}
