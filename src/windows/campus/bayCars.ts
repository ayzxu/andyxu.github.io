/* bayCars — San Francisco's cable cars and the old streetcars of the F line:
   their shapes, and where each is on its track (bayTracks.ts) at a moment.
   They keep to the clock, as the boats do: so many metres, a stop, and on. */

import * as THREE from 'three';
import { Parts } from './bayParts';
import { TRACKS } from './bayTracks';

/** A cable car. `double`: California Street's, open at both ends; else
    Powell Street's, open in front with a closed saloon behind */
export function cableCar(double: boolean): Parts {
  const p = new Parts();
  const L = double ? 9.1 : 8.4;
  const [body, trim, roof] = double ? ['#7a1f24', '#e8dcc0', '#d9d2bf'] : ['#7d1f28', '#e9dfc6', '#cfc8b5'];
  const W = 2.05;
  const h = L / 2;
  // the frame, the running boards, the wheels under it
  p.in('#2a2522').box(1.5, 0.35, L - 1.6, 0, 0.42, 0);
  for (const z of [-h + 1.9, h - 1.9]) for (const x of [-0.53, 0.53]) for (const d of [-0.55, 0.55]) p.in('#3a3634').bar([x - 0.05, 0.3, z + d], [x + 0.05, 0.3, z + d], 0.29, 0.29, 10);
  p.in('#6d4a2c');
  for (const s of [1, -1]) p.box(0.34, 0.06, L - 1.1, s * 1.18, 0.42, 0);
  p.in(body).box(W, 0.14, L - 0.3, 0, 0.72, 0);
  // the floor's edge in cream, the dashes at either end, rounded
  p.in(trim).box(W + 0.03, 0.05, L - 0.25, 0, 0.81, 0);
  for (const e of [1, -1]) {
    const dash = [0, 1].map((k) => Array.from({ length: 9 }, (_, i): [number, number, number] => {
      const a = ((i / 8 - 0.5) * Math.PI) * 0.9 * e;
      return [Math.sin(a) * (W / 2) * (e > 0 ? 1 : -1) * e, 0.72 + k * 0.95, e * (h - 0.45 + Math.cos(a) * 0.4)];
    }));
    // (it's a wall you can see over: an outside, and an inside)
    p.in(body).skin(dash).in('#8a5a30').skin(dash.map((r) => [...r].reverse()));
    p.in(trim).box(1.15, 0.2, 0.03, 0, 1.38, e * (h - 0.03));
    p.in('#f7efcf').ball(0, 1.72, e * (h - 0.02), 0.13, 0.13, 0.09, 10, 6);
    p.in('#caa24a').bar([0, 1.72, e * (h - 0.12)], [0, 1.72, e * (h - 0.02)], 0.16, 0.16, 12);
  }
  // the closed saloon: panels below, glass, and arched heads over it
  const [s0, s1] = double ? [-1.45, 1.45] : [-h + 1.0, 0.1];
  const cabin = (z0: number, z1: number) => {
    p.in(body).box(W, 0.75, z1 - z0, 0, 1.15, (z0 + z1) / 2);
    p.in('#c9a24a');
    for (const s of [1, -1]) p.box(0.012, 0.16, (z1 - z0) * 0.8, s * (W / 2 + 0.005), 1.22, (z0 + z1) / 2);
    p.in(trim).box(W + 0.02, 0.07, z1 - z0 + 0.02, 0, 1.55, (z0 + z1) / 2).box(W + 0.01, 0.24, z1 - z0 + 0.01, 0, 2.42, (z0 + z1) / 2);
    const n = Math.round((z1 - z0) / 0.62);
    for (let i = 0; i <= n; i++) for (const s of [1, -1]) p.in(trim).box(0.07, 0.8, 0.08, s * (W / 2 - 0.03), 1.95, z0 + ((z1 - z0) * i) / n);
    p.in('#39454a').box(W - 0.12, 0.74, z1 - z0 - 0.06, 0, 1.94, (z0 + z1) / 2);
  };
  cabin(s0, s1);
  // the open ends: benches along the middle facing out, a pole at every seat
  const open: [number, number][] = double ? [[s1, h - 0.75], [-h + 0.75, s0]] : [[s1, h - 0.7]];
  for (const [a, b] of open) {
    const m = (a + b) / 2;
    p.in('#8a5a30').box(1.42, 0.08, b - a - 0.5, 0, 1.18, m).box(0.62, 0.3, b - a - 0.6, 0, 0.97, m).box(0.5, 0.62, b - a - 0.6, 0, 1.5, m, [0.55, 1]);
    p.in('#d9c896');
    const n = 4;
    for (let i = 0; i <= n; i++) for (const s of [1, -1]) p.bar([s * 0.98, 0.8, a + 0.12 + ((b - a - 0.24) * i) / n], [s * 0.98, 2.5, a + 0.12 + ((b - a - 0.24) * i) / n], 0.022, 0.022, 5);
    // the grip and the brakes
    p.in('#2d2b29').bar([0.12, 0.8, m + 0.4], [0.12, 2.0, m + 0.25], 0.03, 0.02, 5).bar([-0.14, 0.8, m + 0.5], [-0.14, 1.75, m + 0.45], 0.022, 0.022, 5);
  }
  if (!double) {
    // the back platform
    p.in('#d9c896');
    for (const s of [1, -1]) p.bar([s * 0.95, 0.8, -h + 0.45], [s * 0.95, 2.5, -h + 0.45], 0.024, 0.024, 5);
  }
  // the roof, bowed, and the clerestory along it
  const bow = (w: number, y: number, rise: number, z0: number, z1: number) =>
    p.skin([z1, z0].map((z) => Array.from({ length: 9 }, (_, i): [number, number, number] => [(i / 8 - 0.5) * w, y + rise * Math.cos((i / 8 - 0.5) * Math.PI), z])));
  p.in(roof);
  bow(W + 0.42, 2.54, 0.15, -h + 0.05, h - 0.05);
  p.in(trim).box(W + 0.4, 0.05, L - 0.12, 0, 2.52, 0);
  p.in(body).box(1.02, 0.2, L - 1.9, 0, 2.77, 0).in('#5a6a6c').box(1.04, 0.11, L - 2.2, 0, 2.79, 0);
  p.in(roof);
  bow(1.22, 2.87, 0.12, -h + 0.85, h - 0.85);
  // its bell
  p.in('#c9a24a').ball(0, 3.1, h - 1.7, 0.13, 0.12, 0.13, 8, 5);
  return p;
}

/** A streetcar of the forties: the PCC, in one city or another's colours */
export function streetcar(low: string, band: string, high: string): Parts {
  const p = new Parts();
  const [L, W] = [14.1, 2.55];
  const h = L / 2;
  // rounded all over: sections from tail to nose
  const at = (z: number): number => {
    const e = Math.max(0, (Math.abs(z) - (h - 1.3)) / 1.3);
    return 1 - 0.34 * e * e;
  };
  const rows = (y0: number, y1: number, in0: number, in1: number) => {
    const zs = [-h, -h + 0.12, -h + 0.45, -h + 0.9, -h + 1.4, 0, h - 1.4, h - 0.9, h - 0.45, h - 0.12, h];
    for (const s of [1, -1]) {
      const strip = zs.map((z) => {
        const w = (W / 2) * at(z);
        const [a, b]: [number, number, number][] = [[s * w * in0, y0, z], [s * w * in1, y1, z * (in1 < 0.999 ? 0.985 : 1)]];
        return s > 0 ? [a, b] : [b, a];
      });
      p.skin(strip);
    }
    for (const e of [1, -1]) {
      const w = (W / 2) * at(h);
      const [a, b, c, d]: [number, number, number][] = [[-w * in0 * e, y0, e * h], [w * in0 * e, y0, e * h], [w * in1 * e, y1, e * h * (in1 < 0.999 ? 0.985 : 1)], [-w * in1 * e, y1, e * h * (in1 < 0.999 ? 0.985 : 1)]];
      p.quad(a, b, c, d);
    }
  };
  p.in('#25282a').box(1.9, 0.4, L - 3, 0, 0.42, 0);
  for (const z of [-3.9, 3.9]) for (const d of [-0.95, 0.95]) for (const x of [-0.72, 0.72]) p.bar([x - 0.06, 0.34, z + d], [x + 0.06, 0.34, z + d], 0.33, 0.33, 10);
  p.in(low);
  rows(0.42, 1.5, 0.96, 1);
  p.in(band);
  rows(1.5, 1.66, 1.004, 1.004);
  p.in(high);
  rows(1.66, 2.62, 0.995, 0.93);
  rows(2.62, 2.95, 0.93, 0.7);
  // (its roof, over everything the sides lean in to)
  const roof = [-h, -h + 0.12, -h + 0.45, -h + 0.9, -h + 1.4, 0, h - 1.4, h - 0.9, h - 0.45, h - 0.12, h].map((z): [number, number] => [(W / 2) * at(z) * 0.7, z * 0.985]);
  for (let i = 0; i + 1 < roof.length; i++) {
    const [[a, za], [b, zb]] = [roof[i], roof[i + 1]];
    p.quad([a, 2.95, za], [-a, 2.95, za], [-b, 2.95, zb], [b, 2.95, zb]);
  }
  // glass: a window to each seat, doors front and middle on the right, the windscreen in two
  p.in('#25323a');
  for (let i = 0; i < 13; i++) {
    const z = -5.3 + i * 0.86;
    for (const s of [1, -1]) {
      const x = s * (W / 2) * 0.985;
      const [a, b] = [z - 0.31, z + 0.31];
      const lean = s * (W / 2) * 0.94 + s * 0.012;
      const q: [number, number, number][] = [[x + s * 0.012, 1.8, a], [x + s * 0.012, 1.8, b], [lean, 2.48, b], [lean, 2.48, a]];
      if (s > 0) p.quad(q[1], q[0], q[3], q[2]);
      else p.quad(q[0], q[1], q[2], q[3]);
    }
  }
  for (const e of [1, -1])
    for (const s of [1, -1]) {
      const [x0, x1] = [s * 0.05, s * 0.76];
      const z = e * (h + 0.012);
      const q: [number, number, number][] = [[x0, 1.75, z], [x1, 1.75, z - e * 0.02], [x1 * 0.95, 2.5, e * (h * 0.988 + 0.012)], [x0, 2.5, e * (h * 0.988 + 0.012)]];
      if (s * e > 0) p.quad(q[0], q[1], q[2], q[3]);
      else p.quad(q[1], q[0], q[3], q[2]);
    }
  p.in('#1b2226');
  for (const z of [5.35, 0.35]) p.box(0.02, 1.85, 1.35, -(W / 2) * 1.0, 1.5, z);
  p.in('#fbf4d8').ball(0, 1.18, h - 0.01, 0.17, 0.17, 0.08, 10, 6);
  p.in('#b3262a').ball(0.55, 1.1, -h + 0.01, 0.08, 0.08, 0.05, 8, 5).ball(-0.55, 1.1, -h + 0.01, 0.08, 0.08, 0.05, 8, 5);
  // the pole up to the wire
  p.in('#3a3d3f').box(0.5, 0.18, 0.9, 0, 3.05, -1.2).bar([0, 3.12, -1.2], [0, 5.55, -5.6], 0.035, 0.022, 5);
  return p;
}

/* --- Where they are ------------------------------------------------------------------- */

export type CarKind = 'powell' | 'california' | 'green' | 'cream' | 'orange';
type Line = {
  /** the whole round: out on one track and back on the other, x, z pairs (m), and how far along each point is */
  x: Float32Array; z: Float32Array; d: Float32Array;
  /** how far to the far end, and all the way round */
  out: number; long: number;
  /** m/s, metres from stop to stop, how long it waits at one, and at either end */
  speed: number; hop: number; wait: number; rest: number;
  cars: { kind: CarKind; start: number }[];
};

function lineFrom([out, back]: [number[], number[]], speed: number, hop: number, wait: number, rest: number, kinds: CarKind[]): Line {
  const flat = [...out, ...back];
  const n = flat.length / 2;
  const [x, z, d] = [new Float32Array(n + 1), new Float32Array(n + 1), new Float32Array(n + 1)];
  let far = 0;
  for (let i = 0; i <= n; i++) {
    const k = i % n;
    x[i] = flat[k * 2] / 10;
    z[i] = flat[k * 2 + 1] / 10;
    if (i) d[i] = d[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    if (i === out.length / 2) far = d[i];
  }
  const line: Line = { x, z, d, out: far, long: d[n], speed, hop, wait, rest, cars: [] };
  const round = roundOf(line);
  line.cars = kinds.map((kind, i) => ({ kind, start: (round * i) / kinds.length }));
  return line;
}

/** How long a run of `long` metres takes, stops and all */
const runTime = (l: Line, long: number) => long / l.speed + Math.floor(long / l.hop) * l.wait;
/** …and the whole round, with the rests at either end */
const roundOf = (l: Line) => runTime(l, l.out) + runTime(l, l.long - l.out) + 2 * l.rest;

export const CAR_LINES: Line[] = [
  lineFrom(TRACKS.california, 4.25, 124, 8, 25, Array<CarKind>(5).fill('california')),
  lineFrom(TRACKS.hyde, 4.25, 118, 8, 40, Array<CarKind>(7).fill('powell')),
  lineFrom(TRACKS.mason, 4.25, 118, 8, 40, Array<CarKind>(5).fill('powell')),
  lineFrom(TRACKS.f, 6.8, 260, 14, 60, ['green', 'cream', 'orange', 'green', 'cream', 'green', 'orange', 'cream', 'green']),
];

export type CarAt = {
  x: number; z: number;
  /** the way it's going: ahead is (sin, cos) */
  yaw: number;
  speed: number;
  /** setting off from a stop: true for the moment its bell goes */
  off: boolean;
};

/** A place so far round a line, and the way it runs there */
function placeOn(l: Line, at: number, out: { x: number; z: number }) {
  const d = ((at % l.long) + l.long) % l.long;
  let [lo, hi] = [0, l.d.length - 1];
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (l.d[m] <= d) lo = m;
    else hi = m;
  }
  const k = (d - l.d[lo]) / (l.d[hi] - l.d[lo] || 1);
  out.x = l.x[lo] + (l.x[hi] - l.x[lo]) * k;
  out.z = l.z[lo] + (l.z[hi] - l.z[lo]) * k;
}
const a0 = { x: 0, z: 0 };
const a1 = { x: 0, z: 0 };

/** Where a line's `i`th car is */
export function carAt(l: Line, i: number, time: number, out: CarAt): CarAt {
  const round = roundOf(l);
  let t = (((time + l.cars[i].start) % round) + round) % round;
  const legs: [number, number][] = [[0, l.out], [l.out, l.long - l.out]];
  let at = 0;
  let still = false;
  let turn = 0;
  out.off = false;
  for (const [from, long] of legs) {
    const T = runTime(l, long);
    if (t < T) {
      const hop = l.hop / l.speed + l.wait;
      const n = Math.floor(t / hop);
      const u = t - n * hop;
      const last = (n + 1) * l.hop > long;
      const run = last ? long - n * l.hop : l.hop;
      const go = run / l.speed;
      // (into its speed and out of it over a couple of seconds)
      const e = Math.min(0.24, 2.2 / go);
      const v = Math.min(1, u / go);
      const s = v < e ? (v * v) / (2 * e) : v > 1 - e ? 1 - e - (1 - v) ** 2 / (2 * e) : v - e / 2;
      at = from + n * l.hop + (s / (1 - e)) * run;
      still = v >= 1;
      out.speed = still ? 0 : l.speed * Math.min(1, v / e, (1 - v) / e);
      out.off = !last && u > go + l.wait - 1.6;
      t = -1;
      break;
    }
    t -= T;
    if (t < l.rest) {
      // at the end of the line: turned about on the turntable
      at = from + long;
      turn = Math.max(0, Math.min(1, (t - l.rest * 0.25) / (l.rest * 0.5)));
      // (California Street's are the same at both ends, and just set off the other way)
      if (l.cars[i].kind === 'california') turn = Math.round(turn);
      out.speed = 0;
      t = -2;
      break;
    }
    t -= l.rest;
  }
  if (t >= 0) at = 0;
  placeOn(l, at, out);
  const yawAt = (d: number, back: number, ahead: number) => {
    placeOn(l, d - back, a0);
    placeOn(l, d + ahead, a1);
    return Math.atan2(a1.x - a0.x, a1.z - a0.z);
  };
  if (t === -2) {
    const [come, go] = [yawAt(at, 2.8, 0), yawAt(at, 0, 2.8)];
    let da = go - come;
    da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2;
    out.yaw = come + da * turn * turn * (3 - 2 * turn);
  } else {
    const [lo, hi] = at < l.out ? [0, l.out] : [l.out, l.long];
    out.yaw = yawAt(at, Math.min(2.8, at - lo), Math.min(2.8, hi - at));
  }
  return out;
}

export type CarShapes = Record<CarKind, THREE.BufferGeometry>;
export const carShapes = (): CarShapes => ({
  powell: cableCar(false).geometry(),
  california: cableCar(true).geometry(),
  green: streetcar('#2f6b52', '#f0e6c8', '#efe5c6').geometry(),
  cream: streetcar('#a8322c', '#e9dcb8', '#efe6cd').geometry(),
  orange: streetcar('#e08a2c', '#f3ead2', '#e9942f').geometry(),
});
