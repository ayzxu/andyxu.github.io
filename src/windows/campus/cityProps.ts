/* cityProps — the things that stand about a city, so its streets and parks
   aren't bare: cars on drives, in car parks and at the kerb; street lamps;
   shrubs under front windows; trees down every street (palms among them out
   west); goals on the soccer pitches, nets across the tennis courts, hoops
   over the basketball courts, a swing and a slide in each playground.

   Where each goes is worked out from what the chunk already holds (its
   roads, its buildings' plans, its pitches and car parks) and from the
   place itself, so they're the same every time. This file is the placing
   and the shapes; OutskirtsScene.tsx draws each kind as one instanced mesh
   a chunk. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Chunk } from './outskirts';
import type { Planned } from './city';
import { LOT, rectRound } from './cityGround';

export const PROPS = ['car', 'lamp', 'shrub', 'palm', 'goal', 'net', 'hoop', 'play', 'bench'] as const;
export type Prop = (typeof PROPS)[number];

/** One of them: where, which way it faces (radians about y, 0 along +x),
    how big, and its colour */
export type Placed = { x: number; z: number; yaw: number; scale: number; colour: string };
export type Tree = { x: number; z: number; scale: number; id: number };

type V2 = [number, number];

function hashOf(x: number, z: number, k = 0): number {
  let h = (Math.round(x * 10) * 374761393 + Math.round(z * 10) * 668265263 + Math.imul(k + 1, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 16)) >>> 0;
}
const share = (x: number, z: number, k = 0) => hashOf(x, z, k) / 4294967296;

function inRing(x: number, z: number, ring: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const CARS = ['#f2f2f0', '#d9dbdc', '#b9bcbf', '#8d9195', '#3a3d41', '#1f2124', '#2f4a73', '#7a1f1f', '#a8a08a', '#3f5f4c', '#c9c4b8', '#5a6f8a'];
const SHRUBS = ['#4f7a3a', '#5d8a44', '#456b37', '#6a8f4a', '#3f6634'];

/** Everything to stand in a chunk. Only what lies in the chunk itself is
    placed (a car park or a street that crosses its edge is each chunk's to
    fill on its own side). */
export function placeProps(chunk: Chunk, plan: Planned[], west: boolean, /** its streets, its fronts and its trees are seen to elsewhere (bayProps.ts, and measured) */ bare = false): { props: Record<Prop, Placed[]>; trees: Tree[] } {
  const props = Object.fromEntries(PROPS.map((p) => [p, [] as Placed[]])) as Record<Prop, Placed[]>;
  const trees: Tree[] = [];
  const mine = (x: number, z: number) => x >= chunk.x0 && x < chunk.x0 + chunk.size && z >= chunk.z0 && z < chunk.z0 + chunk.size;

  // what's built, by 16 m square, so a tree or a lamp can ask whether it's in a wall
  const cell = 16;
  const built = new Map<number, Planned[]>();
  const key = (gx: number, gz: number) => gx * 65536 + gz;
  for (const p of plan) {
    const [x0, z0, x1, z1] = p.b.box;
    for (let gx = Math.floor((x0 - 2) / cell); gx <= Math.floor((x1 + 2) / cell); gx++)
      for (let gz = Math.floor((z0 - 2) / cell); gz <= Math.floor((z1 + 2) / cell); gz++) {
        const list = built.get(key(gx, gz));
        if (list) list.push(p);
        else built.set(key(gx, gz), [p]);
      }
  }
  const drives = plan.filter((p) => p.drive).map((p) => p.drive!);
  /** In a building, or within `room` of one's wall */
  const walled = (x: number, z: number, room: number) => {
    for (const p of built.get(key(Math.floor(x / cell), Math.floor(z / cell))) ?? []) {
      const [x0, z0, x1, z1] = p.b.box;
      if (x < x0 - room || x > x1 + room || z < z0 - room || z > z1 + room) continue;
      for (const [dx, dz] of [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]]) if (inRing(x + dx, z + dz, p.b.ring)) return true;
    }
    return false;
  };
  const clear = (x: number, z: number, room: number) => !walled(x, z, room) && !drives.some((d) => inRing(x, z, d));
  const car = (x: number, z: number, yaw: number) => {
    if (!walled(x, z, 0.9)) props.car.push({ x, z, yaw, scale: 0.94 + 0.14 * share(x, z, 3), colour: CARS[hashOf(x, z, 4) % CARS.length] });
  };
  const roads = chunk.strips.filter((s) => s.road && !s.bridge);
  const decks = chunk.strips.filter((s) => s.bridge);
  /** Under a bridge, or close enough beside one for a crown to come up through its deck */
  const underDeck = (x: number, z: number) =>
    decks.some((s) => {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z) < s.half + 3.5;
    });
  /** Not in the roadway of any street (a side street's mouth, say) */
  const offRoad = (x: number, z: number, room: number) =>
    !roads.some((s) => {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z) < s.half + room;
    });

  /** Near where another street comes in (one running another way, close by) */
  const crossing = (x: number, z: number, tx: number, tz: number) =>
    roads.some((s) => {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len = Math.hypot(dx, dz) || 1;
      if (Math.abs((dx * tx + dz * tz) / len) > 0.92) return false;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (len * len)));
      return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z) < s.half + 9;
    });

  // a car on most drives, nose to the garage
  for (const p of bare ? [] : plan) {
    if (!p.drive || share(p.b.centre[0], p.b.centre[1], 1) > 0.62) continue;
    const [a, b, c, d] = p.drive;
    const out: V2 = [(d[0] - a[0] + c[0] - b[0]) / 2, (d[1] - a[1] + c[1] - b[1]) / 2];
    const len = Math.hypot(out[0], out[1]);
    if (len < 6) continue;
    const side = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 > 16 ? (share(p.b.centre[0], p.b.centre[1], 2) < 0.5 ? 0.28 : 0.72) : 0.5;
    const x = a[0] + (b[0] - a[0]) * side + (out[0] / len) * 3.4;
    const z = a[1] + (b[1] - a[1]) * side + (out[1] / len) * 3.4;
    if (mine(x, z)) car(x, z, Math.atan2(out[1], -out[0]));
  }

  // down each street: lamps, trees behind the pavement, a car at the kerb now and then
  for (const s of bare ? [] : roads) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len = Math.hypot(dx, dz);
    if (len < 0.5 || s.half < 2.6 || s.half > 9) continue;
    const [tx, tz] = [dx / len, dz / len];
    const [nx, nz] = [-tz, tx];
    const yaw = Math.atan2(-tz, tx);
    const homes = s.half <= 5.2;
    // (a street comes as short strips that follow the hill: each metre of each is asked)
    for (let d = 0.5; d < len; d += 1) {
      const cx = s.ax + tx * d;
      const cz = s.az + tz * d;
      // (every metre asks its own question, by where it is: so a street cut
      // in two at a chunk's edge is planted the same from either side)
      for (const side of [1, -1]) {
        const r = share(cx * side, cz, 5);
        const at = (off: number): V2 => [cx + nx * side * off, cz + nz * side * off];
        if (r < 0.028) {
          const [x, z] = at(s.half + 0.9);
          if (mine(x, z) && clear(x, z, 0.4) && offRoad(x, z, 0.2)) props.lamp.push({ x, z, yaw: Math.atan2(nz * side, -nx * side), scale: 1, colour: '#ffffff' });
        } else if (r < 0.028 + (homes ? 0.075 : 0.045)) {
          const [x, z] = at(s.half + 3.3);
          if (mine(x, z) && clear(x, z, 1.6) && offRoad(x, z, 1.5)) {
            const id = hashOf(x, z, 6);
            if (underDeck(x, z)) continue;
            if (west && id % 9 === 0) props.palm.push({ x, z, yaw: (id % 628) / 100, scale: 0.85 + 0.5 * share(x, z, 7), colour: '#ffffff' });
            else trees.push({ x, z, scale: 0.75 + 0.75 * share(x, z, 7), id });
          }
        } else if (homes && r > 0.985) {
          const [x, z] = at(s.half - 1.15);
          if (mine(x, z) && !crossing(x, z, tx, tz)) car(x, z, yaw + (side > 0 ? 0 : Math.PI));
        }
      }
    }
  }

  // shrubs along the front of a house, clear of its garage and its door
  for (const p of bare ? [] : plan) {
    if (p.kind !== 'home' || p.front < 0) continue;
    const [ax, az] = p.b.ring[p.front];
    const [bx, bz] = p.b.ring[(p.front + 1) % p.b.ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 5) continue;
    const [tx, tz] = [(bx - ax) / len, (bz - az) / len];
    const [nx, nz] = [tz, -tx];
    for (let d = 0.9; d < len - 0.6; d += 1.35) {
      if (p.garage && Math.abs(d - p.garage.at) < p.garage.wide / 2 + 1.6) continue;
      const x = ax + tx * d + nx * 0.85;
      const z = az + tz * d + nz * 0.85;
      if (share(x, z, 8) > 0.55 || !mine(x, z) || walled(x, z, 0.3)) continue;
      props.shrub.push({ x, z, yaw: share(x, z, 9) * 6.28, scale: 0.7 + 0.7 * share(x, z, 10), colour: SHRUBS[hashOf(x, z, 11) % SHRUBS.length] });
    }
  }

  // a park: trees in loose stands across its grass (clear of its pitches,
  // its paths and its playground), and a bench here and there beside a path
  const taken = chunk.features.filter((f) => f.kind !== 'park' && f.kind !== 'school');
  const walks = chunk.strips.filter((s) => !s.road && !s.bridge);
  for (const f of chunk.features) {
    if (f.kind !== 'park' || f.ring.length < 3) continue;
    const xs = f.ring.map((p) => p[0]);
    const zs = f.ring.map((p) => p[1]);
    const step = 9;
    if (!bare) for (let gx = Math.floor(Math.max(chunk.x0, Math.min(...xs)) / step); gx * step < Math.min(chunk.x0 + chunk.size, Math.max(...xs)); gx++)
      for (let gz = Math.floor(Math.max(chunk.z0, Math.min(...zs)) / step); gz * step < Math.min(chunk.z0 + chunk.size, Math.max(...zs)); gz++) {
        // (stands, not a grid: whole patches are left open)
        if (share(Math.floor(gx / 4) * 4, Math.floor(gz / 4) * 4, 13) < 0.35 || share(gx, gz, 14) > 0.5) continue;
        const x = (gx + 0.15 + 0.7 * share(gx, gz, 15)) * step;
        const z = (gz + 0.15 + 0.7 * share(gx, gz, 16)) * step;
        if (!mine(x, z) || !inRing(x, z, f.ring) || taken.some((t) => inRing(x, z, t.ring)) || !clear(x, z, 2) || !offRoad(x, z, 2) || underDeck(x, z)) continue;
        if (walks.some((s) => Math.abs((x - s.ax) * (s.bz - s.az) - (z - s.az) * (s.bx - s.ax)) / (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1) < s.half + 1.5 && (x - s.ax) * (x - s.bx) + (z - s.az) * (z - s.bz) < 4)) continue;
        trees.push({ x, z, scale: 0.9 + 0.9 * share(x, z, 7), id: hashOf(x, z, 6) });
      }
    for (const s of walks) {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (len < 4) continue;
      const mx = (s.ax + s.bx) / 2;
      const mz = (s.az + s.bz) / 2;
      if (share(mx, mz, 17) > 0.1 || !inRing(mx, mz, f.ring)) continue;
      const [nx, nz] = [-(s.bz - s.az) / len, (s.bx - s.ax) / len];
      const x = mx + nx * (s.half + 0.7);
      const z = mz + nz * (s.half + 0.7);
      if (mine(x, z) && clear(x, z, 1) && offRoad(x, z, 0.5)) props.bench.push({ x, z, yaw: Math.atan2(nz, -nx), scale: 1, colour: '#ffffff' });
    }
  }

  for (const f of chunk.features) {
    if (f.ring.length < 3 || f.kind === 'park' || f.kind === 'school' || f.kind === 'stadium' || f.kind === 'fountain') continue;
    const r = rectRound(f.ring);
    const at = (u: number, v: number): V2 => [r.x + r.ux * u - r.uz * v, r.z + r.uz * u + r.ux * v];
    const along = Math.atan2(-r.uz, r.ux);
    if (f.kind === 'lot') {
      // a car in about a third of the stalls, nose in
      const pitch = LOT.deep * 2 + LOT.aisle;
      for (let v = -Math.ceil(r.wid / 2 / pitch) * pitch; v < r.wid / 2; v += pitch)
        for (let u = -r.len / 2 + LOT.stall / 2; u < r.len / 2; u += LOT.stall)
          for (const side of [1, -1]) {
            const [x, z] = at(u, v + side * LOT.deep * 0.5);
            if (!mine(x, z) || share(x, z, 12) > 0.34 || props.car.length > 420) continue;
            const corners = [at(u - 1, v + side * 0.4), at(u + 1, v + side * 0.4), at(u - 1, v + side * (LOT.deep - 0.3)), at(u + 1, v + side * (LOT.deep - 0.3))];
            if (corners.every(([cx, cz]) => inRing(cx, cz, f.ring)) && clear(x, z, 1.2)) car(x, z, along + (side > 0 ? -Math.PI / 2 : Math.PI / 2));
          }
    } else if (walled(r.x, r.z, 1)) {
      // (a court on a roof: nothing of ours to stand on it)
    } else if (f.kind === 'play') {
      if (mine(r.x, r.z)) props.play.push({ x: r.x, z: r.z, yaw: along, scale: Math.min(1.25, Math.max(0.7, r.wid / 9)), colour: '#ffffff' });
    } else if (f.kind === 'pitch' && mine(r.x, r.z)) {
      const sport = f.sport ?? '';
      /** One at each end, `inset` from it, facing the middle */
      const ends = (into: Placed[], inset: number, room: number) => {
        for (const e of [1, -1]) {
          const [x, z] = at(e * (r.len / 2 - inset), 0);
          if (!walled(x, z, room)) into.push({ x, z, yaw: along + (e > 0 ? Math.PI : 0), scale: 1, colour: '#ffffff' });
        }
      };
      if (sport === 'soccer' && r.len > 30) ends(props.goal, 1.5, 1);
      else if (sport === 'basketball' && r.len > 12) ends(props.hoop, 0.4, 0.5);
      else if (['tennis', 'pickleball', 'padel', 'badminton'].includes(sport)) {
        const n = Math.max(1, Math.round(r.wid / 17));
        for (let i = 0; i < n; i++) {
          const [x, z] = at(0, -r.wid / 2 + (r.wid / n) * (i + 0.5));
          if (!walled(x, z, 0.5)) props.net.push({ x, z, yaw: along, scale: Math.min(1, r.wid / n / 13), colour: '#ffffff' });
        }
      }
    }
  }
  return { props, trees };
}

/* --- Their shapes -------------------------------------------------------------------- */

export const paint = (g: THREE.BufferGeometry, hex: string) => {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.index ? g.toNonIndexed() : g;
};
export const boxAt = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
/** A tube from a to b */
export function rod(a: [number, number, number], b: [number, number, number], r: number, hex: string, sides = 5) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, from.distanceTo(to), sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return paint(g, hex);
}
export const join = (list: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(list)!;
  for (const each of list) each.dispose();
  g.computeVertexNormals();
  return g;
};

/** One of each, at the origin, facing along +x; white where it takes its own colour */
export function propShapes(): Record<Prop, THREE.BufferGeometry> {
  const glass = '#232b33';
  const tyre = '#1b1b1c';
  const wheels = [-1.35, 1.35].flatMap((x) => [-0.82, 0.82].map((z) => paint(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8).rotateX(Math.PI / 2).translate(x, 0.33, z), tyre)));
  const car = join([boxAt(4.35, 0.62, 1.78, 0, 0.62, 0, '#ffffff'), boxAt(2.25, 0.5, 1.6, -0.25, 1.17, 0, glass), boxAt(2.05, 0.07, 1.52, -0.25, 1.45, 0, '#ffffff'), boxAt(0.06, 0.16, 1.5, 2.18, 0.7, 0, '#f4ecc9'), boxAt(0.06, 0.14, 1.5, -2.18, 0.72, 0, '#8a1f1f'), ...wheels]);

  const steel = '#3b3f43';
  const lamp = join([rod([0, -0.4, 0], [0, 7, 0], 0.08, steel), rod([0, 7, 0], [1.5, 7.3, 0], 0.05, steel), boxAt(0.6, 0.12, 0.28, 1.6, 7.26, 0, '#efe9d2')]);

  const shrub = paint(new THREE.IcosahedronGeometry(0.62, 0).scale(1, 0.78, 1).translate(0, 0.42, 0), '#ffffff');
  shrub.computeVertexNormals();

  // a fan palm: a ringed trunk, and fronds that arch out and droop
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const g = new THREE.ConeGeometry(0.42, 3.4, 4, 1).rotateZ(-Math.PI / 2 - 0.35 - (i % 2) * 0.3).translate(1.5, 9.2 - (i % 2) * 0.35, 0).rotateY(a);
    fronds.push(paint(g, i % 2 ? '#4f7f3a' : '#5d8f42'));
  }
  const palm = join([paint(new THREE.CylinderGeometry(0.17, 0.26, 9.4, 6).translate(0, 4.5, 0), '#8a745a'), paint(new THREE.IcosahedronGeometry(0.5, 0).translate(0, 9.3, 0), '#6b5a43'), ...fronds]);

  const white = '#f1f1ee';
  const [gw, gh, gd] = [3.66, 2.44, 1.6];
  const goal = join([
    rod([0, 0, -gw], [0, gh, -gw], 0.06, white),
    rod([0, 0, gw], [0, gh, gw], 0.06, white),
    rod([0, gh, -gw], [0, gh, gw], 0.06, white),
    rod([0, gh, -gw], [-gd, 0, -gw], 0.035, white),
    rod([0, gh, gw], [-gd, 0, gw], 0.035, white),
    rod([-gd, 0, -gw], [-gd, 0, gw], 0.035, white),
  ]);

  const net = join([boxAt(0.04, 0.86, 12.8, 0, 0.48, 0, '#2c3833'), boxAt(0.06, 0.07, 12.8, 0, 0.94, 0, white), rod([0, 0, -6.4], [0, 1.07, -6.4], 0.05, steel), rod([0, 0, 6.4], [0, 1.07, 6.4], 0.05, steel)]);

  const hoop = join([
    rod([0, 0, 0], [0, 3.3, 0], 0.09, steel),
    rod([0, 3.3, 0], [1.1, 3.5, 0], 0.07, steel),
    boxAt(0.05, 1.05, 1.8, 1.15, 3.45, 0, white),
    paint(new THREE.TorusGeometry(0.23, 0.025, 5, 12).rotateX(Math.PI / 2).translate(1.42, 3.05, 0), '#d9622b'),
  ]);

  // a playground: a swing's frame, and a slide off a platform
  const [red, yellow, blue] = ['#c9402f', '#e3b63a', '#2f6fb0'];
  const play = join([
    rod([-2.6, 0, -1], [-2.6, 2.3, 0], 0.06, blue),
    rod([-2.6, 0, 1], [-2.6, 2.3, 0], 0.06, blue),
    rod([-0.2, 0, -1], [-0.2, 2.3, 0], 0.06, blue),
    rod([-0.2, 0, 1], [-0.2, 2.3, 0], 0.06, blue),
    rod([-2.6, 2.3, 0], [-0.2, 2.3, 0], 0.06, blue),
    rod([-1.9, 2.3, 0], [-1.9, 0.5, 0], 0.015, steel, 3),
    rod([-0.9, 2.3, 0], [-0.9, 0.5, 0], 0.015, steel, 3),
    boxAt(0.45, 0.05, 0.2, -1.9, 0.5, 0, tyre),
    boxAt(0.45, 0.05, 0.2, -0.9, 0.5, 0, tyre),
    boxAt(1.3, 0.1, 1.3, 2, 1.5, 0, yellow),
    ...[-0.6, 0.6].flatMap((x) => [-0.6, 0.6].map((z) => rod([2 + x, 0, z], [2 + x, 2.5, z], 0.05, red))),
    paint(new THREE.BoxGeometry(2.6, 0.08, 0.7).rotateZ(-0.56).translate(3.7, 0.82, 0), yellow),
    paint(new THREE.ConeGeometry(1.15, 0.7, 4).rotateY(Math.PI / 4).translate(2, 2.85, 0), red),
  ]);
  // a park bench: slats on two iron ends, its back to whatever's behind it
  const wood = '#8a6a48';
  const bench = join([
    boxAt(0.5, 0.05, 1.7, 0.1, 0.45, 0, wood),
    paint(new THREE.BoxGeometry(0.05, 0.45, 1.7).rotateZ(0.2).translate(-0.2, 0.72, 0), wood),
    boxAt(0.5, 0.45, 0.06, 0.1, 0.22, -0.75, steel),
    boxAt(0.5, 0.45, 0.06, 0.1, 0.22, 0.75, steel),
  ]);
  return { car, lamp, shrub, palm, goal, net, hoop, play, bench };
}
