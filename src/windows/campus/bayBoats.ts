/* bayBoats — what's afloat in San Francisco: the shapes of the boats, and
   where each one's going.

   A boat's course is a ring of places it goes round (or a line it goes up
   and down), worked out from the clock alone, so it's the same for anyone
   and costs nothing where nobody's looking. How it floats, and heels, is up
   to BayLife.tsx. City metres throughout. */

import * as THREE from 'three';
import { Parts } from './bayParts';

export type BoatKind = 'sloop' | 'dinghy' | 'ferry' | 'cutter' | 'ship' | 'crab' | 'skiff' | 'kayak' | 'moored' | 'cruiser' | 'kite';

type V3 = [number, number, number];

/* --- Hulls ------------------------------------------------------------------- */

/** A hull `long` by `wide`, `deep` under the water and `free` over it: a
    sheer line that rises to the bow, a stern `stern` of its width */
function hull(p: Parts, long: number, wide: number, deep: number, free: number, stern: number, sides: string, bottom: string, deck: string, sheer = 0.35, full = 1) {
  const n = 14;
  const at = (k: number) => {
    // (from the stern, 0, to the bow, 1)
    const beam = (k < 0.45 ? stern + (1 - stern) * Math.sin((k / 0.45) * (Math.PI / 2)) : Math.cos((((k - 0.45) / 0.55) ** (1.35 + full * 0.5)) * (Math.PI / 2)) ** 0.75) * (wide / 2);
    const top = free * (1 + sheer * ((k - 0.35) * 1.5) ** 2);
    const keel = -deep * Math.min(1, 1.15 * Math.sin(Math.min(1, 0.25 + k * 0.95) * Math.PI) ** 0.5);
    const z = (k - 0.5) * long;
    // (the bow leans ahead over the water)
    const rake = (y: number) => z + Math.max(0, k - 0.8) * long * 0.16 * (y / free);
    return { beam: Math.max(0.01, beam), top, keel, rake };
  };
  const rows = Array.from({ length: n + 1 }, (_, i) => at(i / n));
  const side = (s: 1 | -1) => (y0: (r: ReturnType<typeof at>) => number, y1: (r: ReturnType<typeof at>) => number, in0: number, in1: number) =>
    p.skin(rows.map((r) => {
      const [a, b] = [[s * r.beam * in0, y0(r), r.rake(y0(r))] as V3, [s * r.beam * in1, y1(r), r.rake(y1(r))] as V3];
      return s > 0 ? [a, b] : [b, a];
    }));
  for (const s of [1, -1] as const) {
    p.in(bottom);
    side(s)((r) => r.keel, (r) => r.keel * 0.35, 0.08, 0.72);
    side(s)((r) => r.keel * 0.35, () => 0.06, 0.72, 0.93);
    p.in(sides);
    side(s)(() => 0.06, (r) => r.top * 0.62, 0.93, 0.995);
    side(s)((r) => r.top * 0.62, (r) => r.top, 0.995, 1);
  }
  // the transom, and the deck
  const s0 = rows[0];
  const shut = (y0: number, y1: number, in0: number, in1: number) => p.quad([s0.beam * in0, y0, s0.rake(y0)], [-s0.beam * in0, y0, s0.rake(y0)], [-s0.beam * in1, y1, s0.rake(y1)], [s0.beam * in1, y1, s0.rake(y1)]);
  p.in(bottom);
  shut(s0.keel, s0.keel * 0.35, 0.08, 0.72);
  shut(s0.keel * 0.35, 0.06, 0.72, 0.93);
  p.in(sides);
  shut(0.06, s0.top * 0.62, 0.93, 0.995);
  shut(s0.top * 0.62, s0.top, 0.995, 1);
  p.in(deck);
  for (let i = 0; i < n; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    p.quad([a.beam, a.top, a.rake(a.top)], [-a.beam, a.top, a.rake(a.top)], [-b.beam, b.top, b.rake(b.top)], [b.beam, b.top, b.rake(b.top)]);
  }
  return rows;
}

/** A sail: from its foot's two ends (tack and clew) to its head, bellied out to +x by `belly`; a side each way, so it's lit on both (and no gap between the two: each is seen from its own side only) */
function sail(p: Parts, tack: V3, clew: V3, head: V3, belly: number, hex: string, roach = 0) {
  const [nu, nv] = [5, 9];
  const at = (u: number, v: number): V3 => {
    // up the luff from tack to head, and across to the leech
    const [ax, ay, az] = [tack[0] + (head[0] - tack[0]) * v, tack[1] + (head[1] - tack[1]) * v, tack[2] + (head[2] - tack[2]) * v];
    const out = 1 + roach * Math.sin(v * Math.PI);
    const [lx, ly, lz] = [clew[0] + (head[0] - clew[0]) * v, clew[1] + (head[1] - clew[1]) * v, clew[2] + (head[2] - clew[2]) * v];
    const b = belly * Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.02)) ** 0.8 * (1 - 0.75 * v) * 1.1;
    return [ax + (lx - ax) * u * out + b, ay + (ly - ay) * u, az + (lz - az) * u * out];
  };
  p.in(hex);
  for (const way of [1, -1]) {
    const rows = Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => at(way > 0 ? i / nu : 1 - i / nu, j / nv)));
    p.skin(rows);
  }
}

/** A row of windows down a side at ±x */
function panes(p: Parts, x: number, y: number, h: number, z0: number, z1: number, n: number, hex = '#1b2a33', gap = 0.22) {
  p.in(hex);
  const w = (z1 - z0) / n;
  for (let i = 0; i < n; i++) {
    const [a, b] = [z0 + w * (i + gap / 2), z0 + w * (i + 1 - gap / 2)];
    p.quad([x, y, b], [x, y, a], [x, y + h, a], [x, y + h, b]);
    p.quad([-x, y, a], [-x, y, b], [-x, y + h, b], [-x, y + h, a]);
  }
}

/** A keelboat under sail: 10.5 m, sails out to +x (so it's on starboard tack, and the other's its mirror) */
export function sloop(furled = false): Parts {
  const p = new Parts();
  const rows = hull(p, 10.5, 3.3, 0.6, 1.05, 0.72, '#f4f3ee', '#23344f', '#e6e0d0', 0.3);
  p.in('#23344f');
  // a boot stripe, the coachroof, its windows and the cockpit
  p.box(2.0, 0.42, 3.9, 0, rows[6].top + 0.18, 0.9, [0.82, 0.9]);
  p.in('#f7f6f1').box(1.98, 0.4, 3.86, 0, rows[6].top + 0.21, 0.9, [0.82, 0.9]);
  panes(p, 0.95, rows[6].top + 0.16, 0.16, -0.5, 2.2, 3, '#22303a');
  p.in('#c9b58d').box(1.9, 0.06, 2.6, 0, rows[3].top + 0.02, -2.6);
  p.in('#2c2f33').box(1.1, 0.08, 1.9, 0, rows[3].top + 0.04, -2.6);
  p.in('#b9bfc3').bar([0, rows[1].top + 0.3, -3.5], [0, rows[1].top + 0.42, -2.6], 0.025);
  // the mast, boom, stays and rails
  const foot: V3 = [0, 1.2, 1.35];
  const top = 14.2;
  p.in('#d6dadb').bar(foot, [0, top, 1.2], 0.085, 0.05, 6);
  const boom: V3 = furled ? [0, 2.15, -2.75] : [0.75, 2.15, -2.65];
  p.bar([0, 2.05, 1.3], boom, 0.06, 0.05, 5);
  p.in('#9aa3a8');
  p.bar([0, 1.35, 5.2], [0, top * 0.93, 1.25], 0.012, 0.012, 3).bar([0, 1.05, -5.1], [0, top, 1.2], 0.01, 0.01, 3);
  for (const s of [1, -1]) {
    p.bar([s * 1.5, 1.1, 1.0], [s * 0.7, 7.4, 1.25], 0.01, 0.01, 3).bar([s * 0.7, 7.4, 1.25], [0, top, 1.2], 0.01, 0.01, 3).bar([0, 7.4, 1.25], [s * 0.7, 7.4, 1.25], 0.02, 0.02, 4);
    for (const i of [1, 3, 6, 9, 12]) p.bar([s * rows[i].beam * 0.96, rows[i].top, rows[i].rake(1)], [s * rows[i].beam * 0.94, rows[i].top + 0.6, rows[i].rake(1)], 0.014, 0.014, 4);
    for (const [i, j] of [[1, 3], [3, 6], [6, 9], [9, 12]]) p.bar([s * rows[i].beam * 0.94, rows[i].top + 0.6, rows[i].rake(1)], [s * rows[j].beam * 0.94, rows[j].top + 0.6, rows[j].rake(1)], 0.007, 0.007, 3);
  }
  if (furled) {
    // the main under its cover along the boom, the jib rolled up on its stay
    p.in('#2b4a6d').bar([0, 2.3, 1.2], [0, 2.28, -2.6], 0.17, 0.1, 7);
    p.in('#e9e6db').bar([0, 1.6, 5.1], [0, top * 0.88, 1.5], 0.07, 0.03, 5);
  } else {
    sail(p, [0, 2.25, 1.22], [boom[0], 2.27, boom[2]], [0, top - 0.25, 1.14], 0.62, '#f6f3ea', 0.12);
    sail(p, [0, 1.6, 5.05], [1.15, 1.75, 0.55], [0, top * 0.9, 1.38], 0.55, '#f1eee4');
  }
  return p;
}

/** A little boat with one sail, for the lee of the shore */
export function dinghy(): Parts {
  const p = new Parts();
  hull(p, 4.2, 1.5, 0.15, 0.42, 0.75, '#f2efe6', '#f2efe6', '#d8d2c2', 0.25);
  p.in('#c3c9cb').bar([0, 0.4, 0.8], [0, 6.1, 0.55], 0.035, 0.02, 5).bar([0, 0.95, 0.8], [0.45, 0.95, -1.6], 0.028, 0.02, 5);
  sail(p, [0, 1.02, 0.78], [0.45, 1.02, -1.55], [0, 6, 0.55], 0.3, '#f6f2e6', 0.1);
  return p;
}

/** A bay ferry: a catamaran, two decks and a wheelhouse */
export function ferry(): Parts {
  const p = new Parts();
  const L = 41;
  for (const s of [1, -1]) {
    const one = new Parts();
    hull(one, L, 2.7, 1.2, 2.3, 0.85, '#f3f4f3', '#27343d', '#dfe2e0', 0.1, 1.6);
    p.add(one, matrixAt(s * 4.4, 0, 0));
  }
  // over them, the main deck: white, a blue band, windows all along
  const deck = (y: number, h: number, w: number, z0: number, z1: number, nose: number, hex = '#f5f6f4') => {
    p.in(hex).slab([[-w / 2, z0], [w / 2, z0], [w / 2, z1 - nose], [w * 0.28, z1], [-w * 0.28, z1], [-w / 2, z1 - nose]], y, y + h);
  };
  deck(1.5, 1.0, 11.4, -19.6, 18.4, 7, '#1f4e79');
  deck(2.5, 2.7, 11.2, -17.5, 15.6, 6);
  panes(p, 5.62, 3.35, 1.25, -15.5, 9, 14);
  deck(5.2, 0.18, 11.6, -19.2, 16.2, 6);
  deck(5.38, 2.5, 10, -9.5, 11.6, 4.6);
  panes(p, 5.02, 6.1, 1.15, -8.2, 6.4, 9);
  deck(7.88, 0.16, 10.4, -12.5, 12.2, 4.6);
  // the wheelhouse, looking out all round
  deck(8.04, 2.3, 6.2, 2.8, 9.4, 2.2);
  p.in('#16242c').slab([[-3.13, 4.4], [3.13, 4.4], [3.13, 7.25], [1.8, 9.46], [-1.8, 9.46], [-3.13, 7.25]], 8.9, 9.85);
  deck(10.34, 0.14, 6.6, 2.4, 9.8, 2.2);
  // funnels, the mast, rails round the open deck and its benches
  for (const s of [1, -1]) {
    p.in('#1f4e79').box(1.5, 2.3, 2.8, s * 3.6, 9.1, -8.2, [0.8, 0.8]);
    p.in('#22282c').box(0.7, 0.35, 1.2, s * 3.6, 10.4, -8.3);
    p.in('#e8eae8');
    for (let z = -18.8; z < -9; z += 1.4) p.bar([s * 5.6, 5.38, z], [s * 5.6, 6.45, z], 0.025, 0.025, 4);
    for (const y of [5.9, 6.45]) p.bar([s * 5.6, y, -18.8], [s * 5.6, y, -9.6], 0.022, 0.022, 4);
  }
  p.in('#3f6f98');
  for (let z = -17.6; z < -10.5; z += 1.5) p.box(8.6, 0.42, 0.45, 0, 5.62, z);
  p.in('#f0f1ef').bar([0, 10.4, 4], [0, 15, 3.4], 0.12, 0.06).box(2.4, 0.16, 0.3, 0, 12.6, 3.7);
  return p;
}

/** A ship full of boxes, in from the ocean for Oakland: 290 m */
export function ship(): Parts {
  const p = new Parts();
  const [L, W] = [290, 40];
  const rows = hull(p, L, W, 7, 15.5, 0.86, '#1d3557', '#7c2d24', '#7b4a3c', 0.12, 2.6);
  p.in('#e9e7e0');
  // the name of the line would be here: a white band
  p.box(W * 1.002, 0.5, L * 0.7, 0, 13.9, -10);
  // the house, aft, and its funnel
  p.in('#efeee8').box(W * 0.86, 27, 13, 0, 29, -88);
  p.in('#1c272e');
  for (let k = 0; k < 8; k++) p.box(W * 0.8, 1.1, 13.12, 0, 20 + k * 2.9, -88);
  p.in('#efeee8').box(W * 1.04, 3.2, 8, 0, 43.4, -87).in('#1c272e').box(W * 0.98, 1.4, 8.1, 0, 43.6, -87);
  p.in('#1d3557').box(9, 15, 9, 0, 36, -108, [0.85, 0.85]).in('#22262a').box(5, 1.4, 5, 0, 44, -108);
  p.in('#e9e7e0').bar([0, 45, -84], [0, 57, -84], 0.5, 0.25);
  p.bar([0, rows[13].top, 136], [0, rows[13].top + 13, 136], 0.35, 0.2);
  // and the boxes, in bays, each stack as high as it happens to be
  const paint = ['#8e2f2a', '#26527a', '#b8b4a8', '#2f6b4a', '#c56a2c', '#3f5b8a', '#7a2f38', '#d3cfc4', '#205d73', '#9a5a30'];
  let seed = 11;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let z = -140; z < 118; z += 13.6) {
    if (z > -120 && z < -72) continue;
    const across = z > 96 ? 9 : z > 80 ? 12 : 15;
    const tall = 4 + Math.floor(random() * 4);
    for (let i = 0; i < across; i++) {
      const high = Math.max(2, tall - Math.floor(random() * 2.4));
      for (let k = 0; k < high; k++) p.in(paint[Math.floor(random() * paint.length)]).box(2.4, 2.52, 12.6, (i - (across - 1) / 2) * 2.52, 16.4 + k * 2.62, z);
    }
  }
  return p;
}

/** A crab boat out of Fisherman's Wharf: a double-ender, its little house forward */
export function crab(): Parts {
  const p = new Parts();
  const rows = hull(p, 10.2, 3.2, 0.7, 1.15, 0.5, '#f1efe6', '#7c2d24', '#8d9a86', 0.85);
  p.in('#2f6f8f');
  for (const s of [1, -1]) for (let i = 0; i < 14; i++) p.bar([s * rows[i].beam, rows[i].top, rows[i].rake(1)], [s * rows[i + 1].beam, rows[i + 1].top, rows[i + 1].rake(1)], 0.06, 0.06, 4);
  p.in('#f6f5ef').box(1.7, 1.9, 2.0, 0, 2.05, 1.3);
  p.in('#1d2a32').box(1.72, 0.5, 1.5, 0, 2.5, 1.3).box(1.4, 0.5, 2.02, 0, 2.5, 1.3);
  p.in('#2f6f8f').box(1.95, 0.1, 2.4, 0, 3.05, 1.35);
  p.in('#c8ccc9').bar([0, 3.1, 0.8], [0, 6.4, 0.7], 0.05, 0.03);
  // the poles, up, and the pots on the deck behind
  for (const s of [1, -1]) p.in('#d9c9a0').bar([s * 0.9, 1.4, 0.3], [s * 1.5, 7.6, -0.6], 0.04, 0.02, 4);
  p.in('#c4662e');
  for (const [x, y, z] of [[-0.6, 0, -1.4], [0.5, 0, -1.5], [-0.5, 0.36, -1.5], [0.55, 0, -2.5], [-0.55, 0, -2.6], [0, 0.36, -2.5]]) p.bar([x, 1.15 + y, z], [x, 1.48 + y, z], 0.46, 0.46, 9);
  p.in('#d9d5c8').box(0.8, 0.5, 0.5, 0, 1.4, -3.4);
  return p;
}

/** An open boat with an outboard */
export function skiff(): Parts {
  const p = new Parts();
  hull(p, 5.6, 2.1, 0.25, 0.75, 0.9, '#e9ecec', '#3a4a55', '#c9ccc6', 0.35);
  p.in('#f3f4f2').box(0.8, 0.75, 0.6, 0, 1.0, 0.2).in('#24323b').box(0.78, 0.32, 0.05, 0, 1.5, 0.42);
  p.in('#23282b').box(0.42, 0.62, 0.5, 0, 1.05, -2.95).box(0.18, 0.7, 0.22, 0, 0.4, -2.95);
  p.in('#8b8f8c').box(1.7, 0.08, 0.36, 0, 0.72, -1.0);
  return p;
}

/** A motor yacht at its berth */
export function cruiser(): Parts {
  const p = new Parts();
  const rows = hull(p, 11.5, 3.8, 0.5, 1.45, 0.92, '#f7f7f4', '#22344a', '#ded8c8', 0.3);
  p.in('#fafaf7').box(2.9, 1.25, 5.2, 0, rows[6].top + 0.55, -0.2, [0.86, 0.72]);
  p.in('#1a262e').box(2.72, 0.5, 4.5, 0, rows[6].top + 0.75, -0.15, [0.93, 0.92]);
  p.in('#fafaf7').box(2.5, 0.12, 3.6, 0, rows[6].top + 1.22, -0.5).box(2.2, 0.55, 1.4, 0, rows[6].top + 1.5, 0.1, [0.9, 0.7]);
  p.in('#c9cdce').bar([0, rows[6].top + 1.3, -1.6], [0, rows[6].top + 3, -1.9], 0.05, 0.03);
  for (const s of [1, -1]) for (const [i, j] of [[8, 10], [10, 12]]) p.bar([s * rows[i].beam * 0.94, rows[i].top + 0.55, rows[i].rake(1)], [s * rows[j].beam * 0.94, rows[j].top + 0.55, rows[j].rake(1)], 0.018, 0.018, 4);
  return p;
}

/** A kayak, and its paddler's hole */
export function kayak(): Parts {
  const p = new Parts();
  hull(p, 4.3, 0.68, 0.1, 0.24, 0.25, '#e4572e', '#e4572e', '#ef7a3d', 0.5);
  p.in('#1c1d1f').bar([0, 0.2, -0.25], [0, 0.26, -0.25], 0.26, 0.24, 10);
  return p;
}

/** A coast guard boat, 14 m: orange tube and white house (it's moored) */
export function cutter(): Parts {
  const p = new Parts();
  const rows = hull(p, 14, 4.4, 0.7, 1.6, 0.92, '#b9bfc2', '#2a333a', '#9aa1a4', 0.35);
  // the orange fender, all the way round at the deck's edge
  p.in('#d8552b');
  const rim = (r: (typeof rows)[number], s: number): V3 => [s * r.beam, r.top - 0.06, r.rake(r.top)];
  for (const s of [1, -1]) for (let i = 0; i + 1 < rows.length; i++) p.bar(rim(rows[i], s), rim(rows[i + 1], s), 0.24, 0.24, 8);
  p.bar(rim(rows[0], 1), rim(rows[0], -1), 0.24, 0.24, 8);
  p.in('#e9ebea').box(2.9, 2.4, 4, 0, 2.9, 0.4, [0.88, 0.8]).in('#1a262e').box(2.75, 0.8, 3.75, 0, 3.35, 0.4, [0.94, 0.92]);
  p.in('#d6d9d8').bar([0, 4, -0.6], [0, 6.6, -0.8], 0.08, 0.04).box(1.5, 0.12, 0.3, 0, 5.4, -0.7);
  return p;
}

/** A board, for a surfer or whoever's on the end of a kite */
export function board(long = 2.3): Parts {
  const p = new Parts();
  const w = 0.26;
  const ring: [number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * Math.PI * 2;
    ring.push([Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.8 * w, Math.sin(t) * (long / 2)]);
  }
  return p.in('#f4f1e6').slab(ring, 0, 0.055).in('#d8492f').box(0.05, 0.008, long * 0.86, 0, 0.058, 0);
}

/** A kite for pulling somebody along the water: an arc 9 m across, its span over x, flying at +z */
export function wing(): Parts {
  const p = new Parts();
  const n = 12;
  const rows = () =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = ((i / n - 0.5) * Math.PI) / 1.25;
      const chord = 1.7 * Math.cos(a * 0.95) ** 0.5 + 0.25;
      return [0, 0.35, 0.7, 1].map((k): V3 => [Math.sin(a) * 4.4, Math.cos(a) * 3 - 3 + 0.18 * Math.sin(k * Math.PI), (0.5 - k) * chord]);
    });
  p.in('#e6402f').skin(rows().map((r) => [...r].reverse()));
  p.in('#f2c230').skin(rows());
  p.in('#23272b');
  const edge = rows();
  for (let i = 0; i < n; i++) p.bar(edge[i][0], edge[i + 1][0], 0.1, 0.1, 5);
  return p;
}

const matrixAt = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

/* --- Where they go -------------------------------------------------------------------- */

export type Course = {
  kind: BoatKind;
  /** the places it goes round (closed), or up and down between (open) */
  way: [number, number][];
  closed: boolean;
  /** m/s, and where on its way it starts (s) */
  speed: number;
  start: number;
  /** how long it waits at each end of an open course (s) */
  rest?: number;
  /** its size against the shape's, and a colour over it */
  scale?: number;
  tint?: string;
};

export type Fix = { x: number; z: number; /** the way it's heading: ahead is (sin, cos) */ yaw: number; speed: number; /** how hard it's turning, −1…1 */ turn: number };

type Line = { at: Float32Array; long: number; n: number };
const lines = new WeakMap<Course, Line>();
/** A course smoothed into a curve, a point every few metres */
function lineOf(c: Course): Line {
  let l = lines.get(c);
  if (l) return l;
  const curve = new THREE.CatmullRomCurve3(c.way.map(([x, z]) => new THREE.Vector3(x, 0, z)), c.closed, 'centripetal');
  const long = curve.getLength();
  const n = Math.max(16, Math.min(1200, Math.ceil(long / 8)));
  const at = new Float32Array((n + 1) * 2);
  curve.getSpacedPoints(n).forEach((p, i) => {
    at[i * 2] = p.x;
    at[i * 2 + 1] = p.z;
  });
  l = { at, long, n };
  lines.set(c, l);
  return l;
}

/** Where a boat is, at a moment */
export function fixOf(c: Course, time: number, out: Fix): Fix {
  const { at, long, n } = lineOf(c);
  const go = (d: number) => {
    const t = Math.max(0, Math.min(n - 1e-4, (d / long) * n));
    const i = Math.floor(t);
    const k = t - i;
    return [at[i * 2] + (at[i * 2 + 2] - at[i * 2]) * k, at[i * 2 + 1] + (at[i * 2 + 3] - at[i * 2 + 1]) * k];
  };
  const wrap = (d: number) => (c.closed ? ((d % long) + long) % long : Math.max(0, Math.min(long, d)));
  let d = 0;
  let way = 1;
  let speed = c.speed;
  if (c.closed) d = (((time + c.start) * c.speed) % long + long) % long;
  else {
    // out, a stop, back, a stop; slowing into each
    const rest = c.rest ?? 40;
    const T = (long / c.speed) * 1.12;
    const t = (((time + c.start) % (2 * (T + rest))) + 2 * (T + rest)) % (2 * (T + rest));
    const back = t > T + rest;
    const u = Math.min(1, (back ? t - T - rest : t) / T);
    const e = 0.107;
    // (an even run with a slow start and finish)
    const f = (v: number) => (v < e ? (v * v) / (2 * e) : v > 1 - e ? 1 - e - (1 - v) ** 2 / (2 * e) : v - e / 2) / (1 - e);
    d = (back ? 1 - f(u) : f(u)) * long;
    way = back ? -1 : 1;
    speed = u >= 1 ? 0 : c.speed * Math.min(1, u / e, (1 - u) / e);
  }
  const [x, z] = go(d);
  const span = c.kind === 'ship' ? 90 : 7;
  const [ax, az] = go(wrap(d - span));
  const [bx, bz] = go(wrap(d + span));
  const [px, pz] = go(wrap(d + span * 3));
  let yaw = Math.atan2(bx - ax, bz - az);
  let next = Math.atan2(px - x, pz - z);
  if (way < 0) {
    yaw += Math.PI;
    next = yaw;
  }
  let da = next - yaw;
  da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2;
  out.x = x;
  out.z = z;
  out.yaw = yaw;
  out.speed = speed;
  out.turn = Math.max(-1, Math.min(1, da * 1.5));
  return out;
}

const seeded = (seed: number) => {
  let s = seed;
  return () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
};

/** Every boat that's under way */
export const COURSES: Course[] = (() => {
  const out: Course[] = [];
  const random = seeded(4127);
  // the bay's sailboats: up to windward toward the Gate in tacks, and a run back
  const waters: [number, number, number, number, number][] = [
    // middle x, z; how far each way; how many
    [-3300, -4350, 1100, 520, 9],
    [-1700, -4200, 900, 480, 7],
    [700, -4500, 900, 520, 6],
    [2700, -3300, 700, 600, 5],
    [4000, 700, 420, 900, 5],
    [-6500, -3950, 700, 400, 3],
  ];
  for (const [x, z, w, h, n] of waters)
    for (let i = 0; i < n; i++) {
      const [cx, cz] = [x + (random() - 0.5) * w * 1.1, z + (random() - 0.5) * h * 0.9];
      const [r, q] = [w * (0.32 + random() * 0.35), h * (0.3 + random() * 0.3)];
      const legs = 2 + Math.floor(random() * 2);
      const way: [number, number][] = [];
      for (let k = 0; k <= legs; k++) way.push([cx + r - (2 * r * k) / legs, cz + (k % 2 ? q : -q) * (0.7 + random() * 0.3)]);
      way.push([cx - r * 0.2, cz + q * 1.35]);
      out.push({ kind: random() < 0.86 ? 'sloop' : 'dinghy', way, closed: true, speed: 2.6 + random() * 1.5, start: random() * 4000, scale: 0.85 + random() * 0.45, tint: ['#ffffff', '#ffffff', '#fdf3df', '#f4f8ff'][Math.floor(random() * 4)] });
    }
  // the ferries: Sausalito, Alcatraz, Oakland and Alameda, Larkspur, and the one that goes round under the bridge
  out.push(
    { kind: 'ferry', way: [[2440, -1840], [2560, -2350], [2150, -3250], [900, -3950], [-1500, -5000], [-4000, -6900], [-5200, -8300]], closed: false, speed: 13, start: 100, rest: 60 },
    { kind: 'ferry', way: [[2470, -1890], [2700, -2700], [2000, -4200], [600, -6600], [-600, -9000]], closed: false, speed: 15, start: 700, rest: 60 },
    { kind: 'ferry', way: [[1290, -3330], [1250, -3650], [700, -4400], [150, -5000], [-20, -5130]], closed: false, speed: 8, start: 30, rest: 90, scale: 0.8, tint: '#fbf6ec' },
    { kind: 'ferry', way: [[1290, -3330], [1250, -3650], [700, -4400], [150, -5000], [-20, -5130]], closed: false, speed: 8, start: 420, rest: 90, scale: 0.8, tint: '#fbf6ec' },
    { kind: 'ferry', way: [[2480, -1700], [3000, -1350], [4100, -1000], [5600, -700], [8800, -400]], closed: false, speed: 13, start: 260, rest: 60 },
    { kind: 'ferry', way: [[-60, -3640], [-700, -3900], [-2600, -4150], [-5000, -4350], [-6050, -4550], [-5700, -4900], [-3600, -5000], [-1600, -5650], [-500, -5900], [420, -5500], [500, -4500]], closed: true, speed: 6.5, start: 50, scale: 0.75, tint: '#ffe9e4' },
  );
  // a ship in from sea, and one out
  out.push(
    { kind: 'ship', way: [[-16000, -3300], [-9500, -4200], [-5250, -4480], [-2600, -4560], [600, -4650], [2350, -3900], [3300, -2700], [3680, -2090], [4300, -1100], [6200, 300]], closed: false, speed: 5.5, start: 1650, rest: 400 },
    { kind: 'ship', way: [[-15000, -3900], [-9400, -3750], [-5230, -4680], [-2600, -4760], [500, -4900], [2650, -4100], [3560, -2700], [3800, -2250], [4500, -1200], [6000, 0]], closed: false, speed: 5.2, start: 5200, rest: 700, tint: '#d9cfc4' },
  );
  // crab boats home to the wharf, and small boats about
  out.push(
    { kind: 'crab', way: [[-20, -3620], [-900, -4000], [-3200, -4300], [-6200, -4400], [-8700, -4200], [-7600, -3900], [-3600, -3950], [-900, -3720]], closed: true, speed: 4.2, start: 300 },
    { kind: 'crab', way: [[-40, -3650], [-1200, -3900], [-4300, -4150], [-7200, -4400], [-5200, -4250], [-1800, -3800]], closed: true, speed: 4, start: 1800 },
    { kind: 'skiff', way: [[2300, -2600], [1700, -3300], [900, -3900], [1500, -3700], [2400, -3000]], closed: true, speed: 7, start: 0 },
    { kind: 'skiff', way: [[3250, 200], [3400, 700], [3300, 1200], [3600, 800], [3500, 200]], closed: true, speed: 6, start: 90 },
  );
  // kayaks in McCovey Cove, waiting for a home run
  for (let i = 0; i < 5; i++) out.push({ kind: 'kayak', way: [[2650 + i * 31, 224 + (i % 2) * 14], [2676 + i * 31, 240 + (i % 3) * 8], [2662 + i * 31, 262]], closed: true, speed: 0.5 + 0.1 * i, start: i * 31, tint: ['#ffffff', '#ffd27a', '#8fd0ff', '#b9ffa8', '#ffffff'][i] });
  // kiteboarders off Crissy Field, back and forth on the one tack and the other
  for (let i = 0; i < 6; i++) {
    const z = -3560 - i * 62;
    out.push({ kind: 'kite', way: [[-3300 + i * 45, z], [-3650, z - 70], [-4060 - i * 30, z + 10], [-3700, z + 60]], closed: true, speed: 8.5 + (i % 3), start: i * 43 });
  }
  return out;
})();
