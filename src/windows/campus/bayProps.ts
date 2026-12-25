/* bayProps — what stands along San Francisco's streets: cars parked nose to
   tail (with the garages left clear), hydrants, meters, bins, stop signs and
   signals at the corners, the lamps each quarter has (Market Street's gold
   ones, Chinatown's dragons), poles with their wires.

   `standing` says where; `bayShapes` makes one of each. Everything's placed
   by where it is, so a street is the same whichever side you come from. */

import * as THREE from 'three';
import { boxAt, join, paint, rod } from './cityProps';
import { chance, acrossAnother, inRoadway, type Streets } from './bayStreets';
import { groundAt, pavementTop, type Building } from './world';
import type { Chunk } from './outskirts';
import { EATS, SHOP_KINDS } from './bayShops';
import type { Planned } from './city';
import type { V2 } from './bayMesh';

export const BAY_PROPS = ['sedan', 'hatch', 'suv', 'van', 'block', 'lamp', 'gold', 'dragon', 'pole', 'hydrant', 'meter', 'bin', 'stop', 'signal', 'shelter', 'news', 'rack', 'planter', 'table', 'bench', 'tub'] as const;
export type BayProp = (typeof BAY_PROPS)[number];
export type Stand = { x: number; y: number; z: number; yaw: number; scale: number; colour: string; /** how far it leans up or down the hill (rad) */ tip?: number; /** a lamp: how steep its street is, to the left of its arm */ grade?: number };

/* --- Streets with something of their own (from the city's corner) ----------------------- */

const MARKET: V2[] = [[-1358, 1802], [-1026, 1469], [-220, 686], [772, -296], [2290, -1700]];
const GRANT: V2[] = [[1230, -1110], [1069, -2111]];
/** Where the palms are: down the middle of Dolores Street, along the
    Embarcadero, and up Market toward the Castro */
const PALMS: [V2[], number][] = [
  [[[-663, 1134], [-422, 4250]], 9],
  [[[2742, -273], [2781, -919], [2734, -1119], [2499, -1455], [2277, -1704], [2144, -1882], [1516, -2766], [1310, -2954], [1025, -3121]], 24],
  [[[-1726, 1951], [-1358, 1802], [-1026, 1469], [-560, 1010]], 13],
];
const off = (line: V2[], x: number, z: number) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    best = Math.min(best, Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z));
  }
  return best;
};
/** Whether a tree here is a palm (by where it is from the city's corner) */
export const palmHere = (x: number, z: number) => PALMS.some(([line, room]) => off(line, x, z) < room);

/* --- Where ------------------------------------------------------------------------------------ */

const PAINTS = ['#e9eaea', '#f1f1ef', '#d5d8da', '#b4b8bc', '#8a8f94', '#54585d', '#2b2d30', '#17181a', '#1e2f4d', '#31507a', '#7c1d1d', '#a32a22', '#5b6b58', '#b5a789', '#c9c6bd', '#3f6d86'];
const BINS = ['#1f5fa0', '#3a7a3c', '#2b2b2b'];

/** What's stood along the streets of each chunk that's drawn in full: the tables and shelters people are at (cityStay.ts), and where all of it is */
export const laid = new Map<string, { table: Stand[]; shelter: Stand[]; signal: Stand[]; all: { x: number; z: number }[] }>();

export type Standing = { stands: Record<BayProp, Stand[]>; /** overhead wires, end to end: x, y, z of each end */ wires: number[] };

/** How much room each takes up, from its middle (m): nothing's put where something else is, or through a wall */
const ROOM: Record<BayProp, number> = { sedan: 1.7, hatch: 1.6, suv: 1.7, van: 1.8, block: 1.7, lamp: 0.2, gold: 0.36, dragon: 0.28, pole: 0.2, hydrant: 0.2, meter: 0.12, bin: 0.35, stop: 0.12, signal: 0.2, shelter: 1.7, news: 0.75, rack: 0.4, planter: 0.65, table: 0.85, bench: 0.75, tub: 0.36 };

const within = (x: number, z: number, ring: V2[]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[a, b], [c, d]] = [ring[i], ring[j]];
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
};
/** Asks whether a place is in a building's walls, at the pavement */
export function wallsOf(buildings: Building[]): (x: number, z: number) => boolean {
  const cell = 16;
  const at = new Map<number, Building[]>();
  for (const b of buildings) {
    if (b.kind === 'pier' || b.kind === 'rocks' || b.bottom > b.base + 2.5) continue;
    for (let i = Math.floor(b.box[0] / cell); i <= Math.floor(b.box[2] / cell); i++)
      for (let j = Math.floor(b.box[1] / cell); j <= Math.floor(b.box[3] / cell); j++) {
        const k = (i & 0xffff) * 65536 + (j & 0xffff);
        const list = at.get(k);
        if (list) list.push(b);
        else at.set(k, [b]);
      }
  }
  return (x, z) => (at.get((Math.floor(x / cell) & 0xffff) * 65536 + (Math.floor(z / cell) & 0xffff)) ?? []).some((b) => x > b.box[0] && x < b.box[2] && z > b.box[1] && z < b.box[3] && within(x, z, b.ring) && !b.holes.some((h) => within(x, z, h)));
}

export function standing(chunk: Chunk, plan: Planned[], streets: Streets, cuts: V2[], dx: number, dz: number, /** where its trees' trunks are */ trunks: { x: number; z: number }[] = []): Standing {
  const stands = Object.fromEntries(BAY_PROPS.map((p) => [p, [] as Stand[]])) as Record<BayProp, Stand[]>;
  const wires: number[] = [];
  const mine = (x: number, z: number) => x >= chunk.x0 && x < chunk.x0 + chunk.size && z >= chunk.z0 && z < chunk.z0 + chunk.size;
  const walled = wallsOf(chunk.buildings);
  // (what's down already, by 4 m square: [x, z, room])
  const down = new Map<number, [number, number, number][]>();
  const cellOf = (x: number, z: number) => (Math.floor(x / 4) & 0xffff) * 65536 + (Math.floor(z / 4) & 0xffff);
  const claim = (x: number, z: number, room: number) => {
    const list = down.get(cellOf(x, z));
    if (list) list.push([x, z, room]);
    else down.set(cellOf(x, z), [[x, z, room]]);
  };
  for (const t of trunks) claim(t.x, t.z, 0.3);
  // (two cars, or a car and a bus shelter, are longer than they're wide)
  const free = (x: number, z: number, room: number) => {
    for (const [a, b] of [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]]) if (walled(x + a, z + b)) return false;
    for (let a = -4; a <= 4; a += 4) for (let b = -4; b <= 4; b += 4) for (const [ox, oz, or] of down.get(cellOf(x + a, z + b)) ?? []) if (Math.hypot(ox - x, oz - z) < (room > 1.5 && or > 1.5 ? 4.4 : room + or)) return false;
    return true;
  };

  // each garage's mouth, and which quarter the nearest building's in, by 8 m square
  const key = (i: number, j: number) => (i & 0xffff) * 65536 + (j & 0xffff);
  const mouths = new Map<number, V2[]>();
  for (const c of cuts) {
    const k = key(Math.floor(c[0] / 8), Math.floor(c[1] / 8));
    const list = mouths.get(k);
    if (list) list.push(c);
    else mouths.set(k, [c]);
  }
  const blocked = (x: number, z: number) => {
    const [i, j] = [Math.floor(x / 8), Math.floor(z / 8)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [cx, cz] of mouths.get(key(i + a, j + b)) ?? []) if (Math.hypot(cx - x, cz - z) < 3.7) return true;
    return false;
  };
  const quarters = new Map<number, string>();
  const shops = new Map<number, Planned>();
  for (const p of plan) {
    const k = key(Math.floor(p.b.centre[0] / 48), Math.floor(p.b.centre[1] / 48));
    if (!quarters.has(k)) quarters.set(k, p.b.quarter ?? '');
    if (p.b.shopfront) shops.set(k, p);
  }
  const quarter = (x: number, z: number) => {
    const [i, j] = [Math.floor(x / 48), Math.floor(z / 48)];
    return quarters.get(key(i, j)) ?? quarters.get(key(i + 1, j)) ?? quarters.get(key(i, j + 1)) ?? quarters.get(key(i - 1, j)) ?? quarters.get(key(i, j - 1));
  };
  // where there's something to eat, and so tables out
  const eats: V2[] = plan.flatMap((p) => (p.b.shops ?? []).filter((s) => EATS.has(SHOP_KINDS[s.kind])).map((s): V2 => [s.x, s.z]));
  const busy = (x: number, z: number) => shops.has(key(Math.floor(x / 48), Math.floor(z / 48)));

  let lastPole: { x: number; y: number; z: number; run: string } | null = null;
  for (const s of chunk.strips) {
    if (!s.road || s.bridge) continue;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 0.3 || s.half < 3.1) continue;
    const [tx, tz] = [(s.bx - s.ax) / len, (s.bz - s.az) / len];
    const [nx, nz] = [-tz, tx];
    const yaw = Math.atan2(-tz, tx);
    const tip = Math.atan2(s.yb - s.ya, len);
    const j = (d: number) => (s.ja ?? 99) + ((s.jb ?? 99) - (s.ja ?? 99)) * (d / len);
    const q = quarter(s.ax, s.az);
    if (q === undefined && s.half < 4.4) continue;
    /** the spots `every` metres along the path that fall in this strip */
    const spots = (every: number, phase: number, each: (d: number, n: number) => void) => {
      for (let n = Math.ceil((s.at - phase) / every); n * every + phase < s.at + len; n++) if (n * every + phase >= s.at) each(n * every + phase - s.at, n);
    };
    const at = (d: number, o: number): V2 => [s.ax + tx * d + nx * o, s.az + tz * d + nz * o];
    const roadTop = (d: number) => s.ya + ((s.yb - s.ya) * d) / len;
    const paved = (x: number, z: number, d: number, o: number) => (s.kerb ? pavementTop(roadTop(d), groundAt(x, z), (o - s.half) / s.kerb) : groundAt(x, z) + 0.02);
    const put = (what: BayProp, x: number, y: number, z: number, turn: number, scale = 1, colour = '#ffffff', lean?: number, grade?: number) => {
      if (!mine(x, z) || !free(x, z, ROOM[what])) return;
      claim(x, z, ROOM[what]);
      stands[what].push({ x, y, z, yaw: turn, scale, colour, ...(lean ? { tip: lean } : {}), ...(grade ? { grade } : {}) });
    };

    for (const side of [1, -1]) {
      // cars: nose to tail, most of the places taken, none across a garage, a corner or a crosswalk
      const lanes = s.half >= 4.3 && s.half < 13;
      if (lanes) {
        const full = q === 'f' ? 0.45 : q === 'p' ? 0.25 : 0.84;
        spots(5.7, side > 0 ? 1.4 : 3.9, (d) => {
          if (j(d) < 8.5) return;
          const [x, z] = at(d, side * (s.half - 1.12));
          const c = chance(x, z, 41);
          if (c > full || blocked(x + nx * side * 1.2, z + nz * side * 1.2) || acrossAnother(streets, x, z, 2.5, s)) return;
          const kind: BayProp = c < full * 0.36 ? 'hatch' : c < full * 0.64 ? 'sedan' : c < full * 0.95 ? 'suv' : 'van';
          const way = s.one || side > 0 ? 0 : Math.PI;
          const colour = kind === 'van' ? '#f0f0ee' : PAINTS[Math.floor(chance(x, z, 42) * PAINTS.length)];
          put(kind, x + tx * (chance(x, z, 43) - 0.5) * 0.5, roadTop(d) + 0.01, z + tz * (chance(x, z, 43) - 0.5) * 0.5, yaw + way + (chance(x, z, 44) - 0.5) * 0.04, 0.96 + 0.08 * chance(x, z, 45), colour, way ? -tip : tip);
        });
      }
      if (!s.kerb) continue;
      const clear = (x: number, z: number, d: number, room = 0.6) => j(d) > room && !inRoadway(streets, x, z, 0.4, s);
      const back = Math.atan2(nz * side, -nx * side);
      // lamps, turn about down the two sides
      spots(34, side > 0 ? 6 : 23, (d) => {
        const o = s.half + 0.55;
        const [x, z] = at(d, side * o);
        if (!clear(x, z, d, 2)) return;
        const [lx, lz] = [x - dx, z - dz];
        const kind: BayProp = off(MARKET, lx, lz) < 22 ? 'gold' : off(GRANT, lx, lz) < 14 ? 'dragon' : 'lamp';
        put(kind, x, paved(x, z, d, o), z, back, 1, '#ffffff', 0, (side * (s.yb - s.ya)) / len);
      });
      // hydrants (white here), bins, meters where there are shops
      spots(78, side > 0 ? 17 : 58, (d) => {
        const o = s.half + 0.6;
        const [x, z] = at(d, side * o);
        if (clear(x, z, d, 1) && !blocked(x, z)) put('hydrant', x, paved(x, z, d, o), z, back, 1, chance(x, z, 46) < 0.5 ? '#f3f2ec' : chance(x, z, 46) < 0.8 ? '#e8e6dc' : '#d9b441');
      });
      if (busy(s.ax + nx * side * 14, s.az + nz * side * 14)) {
        spots(5.7, side > 0 ? 4 : 1.2, (d) => {
          const o = s.half + 0.42;
          const [x, z] = at(d, side * o);
          if (lanes && clear(x, z, d, 8)) put('meter', x, paved(x, z, d, o), z, back);
        });
        spots(23, side > 0 ? 9 : 19, (d) => {
          const o = s.half + 0.95;
          const [x, z] = at(d, side * o);
          if (!clear(x, z, d, 1.5)) return;
          const c = chance(x, z, 47);
          put(c < 0.22 ? 'news' : c < 0.45 ? 'rack' : c < 0.7 ? 'tub' : 'planter', x, paved(x, z, d, o), z, back);
        });
        spots(4.1, 2, (d) => {
          const o = s.half + (s.kerb ?? 3.4) - 0.75;
          const [x, z] = at(d, side * o);
          if (eats.some(([ex, ez]) => Math.hypot(ex - x, ez - z) < 5 && chance(ex, ez, 48) < 0.5) && clear(x, z, d, 4)) put('table', x, paved(x, z, d, o), z, chance(x, z, 49) * 6.28, 1, ['#c9382c', '#2f6f4f', '#e8e2d2', '#24476e'][Math.floor(chance(Math.round(x / 18) * 18, Math.round(z / 18) * 18, 50) * 4)]);
        });
        spots(150, side > 0 ? 34 : 104, (d) => {
          const o = s.half + 1.25;
          const [x, z] = at(d, side * o);
          if (s.half > 5.5 && clear(x, z, d, 9)) put('shelter', x, paved(x, z, d, o), z, back);
        });
      } else {
        // collection day: wheelie bins out here and there
        spots(7.6, 3, (d) => {
          const o = s.half + (s.kerb ?? 3.4) - 0.5;
          const [x, z] = at(d, side * o);
          if (chance(x, z, 51) < 0.12 && clear(x, z, d, 3) && !blocked(x, z)) put('bin', x, paved(x, z, d, o), z, back, 1, BINS[Math.floor(chance(x, z, 52) * 3)]);
        });
      }
    }

    // wooden poles down one side of the older streets, and the wires from each to the next
    if ((q === '' || q === 's' || q === 'n' || q === 'w' || q === 'h') && s.half < 6.6 && s.kerb) {
      const run = `${Math.round(tx * 4)},${Math.round(tz * 4)}`;
      if (s.at < 0.01) lastPole = null;
      spots(36, 12, (d) => {
        const o = s.half + 0.35;
        const side = Math.abs(tx) > Math.abs(tz) ? 1 : -1;
        const [x, z] = at(d, side * o);
        if (inRoadway(streets, x, z, 0.4, s)) return;
        const y = groundAt(x, z);
        put('pole', x, y, z, yaw);
        if (lastPole && lastPole.run === run) {
          const span = Math.hypot(lastPole.x - x, lastPole.z - z);
          if (span < 60)
            for (const [h, e] of [[10.2, 0.75], [10.2, -0.75], [10.2, 0.25], [8.4, 0], [7.7, 0.05]] as const) {
              // (each sags: a few straight pieces)
              const p = (k: number): [number, number, number] => [lastPole!.x + (x - lastPole!.x) * k + nx * e, lastPole!.y + (y - lastPole!.y) * k + h - 4 * k * (1 - k) * span * 0.012, lastPole!.z + (z - lastPole!.z) * k + nz * e];
              for (let k = 0; k < 4; k++) wires.push(...p(k / 4), ...p((k + 1) / 4));
            }
        }
        lastPole = { x, y, z, run };
      });
    } else lastPole = null;

    // corners: a stop sign where a small street meets another, signals where two big ones do
    if (s.ja !== undefined && s.jb !== undefined && s.half < 12) {
      const want = 1.2;
      const [a, b] = [s.ja - want, s.jb - want];
      if (a !== b && a > 0 !== b > 0) {
        const t = a / (a - b);
        const way = a > b ? 1 : -1;
        const d = t * len;
        const [cx, cz] = at(d + way * (want + 3), 0);
        const cross = streets.near(cx, cz).find((o2) => {
          const l = Math.hypot(o2.bx - o2.ax, o2.bz - o2.az) || 1;
          return o2 !== s && Math.abs(((o2.bx - o2.ax) * tx + (o2.bz - o2.az) * tz) / l) < 0.85 && o2.half > 3.6 && Math.hypot(o2.ax - cx, o2.az - cz) < o2.half + 9;
        });
        if (cross) {
          const o = s.half + 0.5;
          const right = way; // (the right-hand side of whoever's coming to it)
          const [x, z] = at(d, right * o);
          if (!inRoadway(streets, x, z, 0.1, s)) put(cross.half + s.half > 13.4 || q === 'f' || q === 't' || q === 'c' ? 'signal' : 'stop', x, paved(x, z, d, o), z, yaw + (way > 0 ? Math.PI : 0));
        }
      }
    }
  }
  return { stands, wires };
}

/* --- One of each ------------------------------------------------------------------------------- */

type P3 = [number, number, number];

/** A shape from four-cornered faces, each a colour of its own */
function faces(list: [P3, P3, P3, P3, string][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  for (const [p, q, r, s, hex] of list) {
    pos.push(...p, ...q, ...r, ...p, ...r, ...s);
    c.set(hex);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

/** For a material: one's own colour goes on what's white in its shape, its paint, and leaves its glass, lamps and tyres be */
export const PAINTED = /* glsl */ `
  vColor = vec4(1.0);
  vColor.rgb *= color.rgb;
  #ifdef USE_INSTANCING_COLOR
    vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, step(0.99, min(color.r, min(color.g, color.b))));
  #endif
`;

type CarPlan = {
  /** down the body, nose (+x) to tail: x, height of its underside, of its shoulder, half its width at the shoulder */
  body: [number, number, number, number][];
  /** the cabin: where its foot runs from and to, where its roof does, the foot's height, the roof's, half-widths */
  cabin: { x0: number; x1: number; r0: number; r1: number; y0: number; y1: number; w0: number; w1: number; posts: number[] };
  wheels: [number, number];
  tyre: number;
};

/** A car, nose along +x: white where it takes its paint. (`parked`: with its wheels on) */
function carShape({ body, cabin, wheels, tyre }: CarPlan, parked = true): THREE.BufferGeometry {
  const W = '#ffffff';
  const GLASS = '#1c242b';
  const DARK = '#1a1b1c';
  const list: [P3, P3, P3, P3, string][] = [];
  const both = (a: P3, b: P3, c: P3, d: P3, hex: string) => {
    list.push([a, b, c, d, hex]);
    const m = (p: P3): P3 => [p[0], p[1], -p[2]];
    list.push([m(b), m(a), m(d), m(c), hex]);
  };
  // the body: a sill, a flank that swells to its shoulder, and its top deck
  for (let i = 0; i + 1 < body.length; i++) {
    const [x0, l0, h0, w0] = body[i];
    const [x1, l1, h1, w1] = body[i + 1];
    const mid0 = l0 + (h0 - l0) * 0.52;
    const mid1 = l1 + (h1 - l1) * 0.52;
    // (x0 is nearer the nose: seen from +z, the nose is at the right)
    both([x1, l1, w1 * 0.95], [x0, l0, w0 * 0.95], [x0, mid0, w0], [x1, mid1, w1], W);
    both([x1, mid1, w1], [x0, mid0, w0], [x0, h0, w0 * 0.93], [x1, h1, w1 * 0.93], W);
    both([x1, h1, w1 * 0.93], [x0, h0, w0 * 0.93], [x0, h0 + 0.03, 0], [x1, h1 + 0.03, 0], W);
    // (and its floor: from low down you'd see in)
    both([x1, l1, 0], [x0, l0, 0], [x0, l0, w0 * 0.95], [x1, l1, w1 * 0.95], DARK);
  }
  const [n, t] = [body[0], body[body.length - 1]];
  const mid = (b: [number, number, number, number]) => b[1] + (b[2] - b[1]) * 0.52;
  // the nose and the tail
  both([n[0], n[1], n[3] * 0.95], [n[0], n[1], 0], [n[0], mid(n), 0], [n[0], mid(n), n[3]], W);
  both([n[0], mid(n), n[3]], [n[0], mid(n), 0], [n[0], n[2] + 0.03, 0], [n[0], n[2], n[3] * 0.93], W);
  both([t[0], t[1], 0], [t[0], t[1], t[3] * 0.95], [t[0], mid(t), t[3]], [t[0], mid(t), 0], W);
  both([t[0], mid(t), 0], [t[0], mid(t), t[3]], [t[0], t[2], t[3] * 0.93], [t[0], t[2] + 0.03, 0], W);
  const e = 0.015;
  // grille, lamps, plates, the black along the sills
  both([n[0] + e, n[1] + 0.1, n[3] * 0.6], [n[0] + e, n[1] + 0.1, 0], [n[0] + e, mid(n), 0], [n[0] + e, mid(n), n[3] * 0.6], DARK);
  both([n[0] + e, mid(n) + 0.01, n[3] * 0.96], [n[0] + e, mid(n) + 0.01, n[3] * 0.62], [n[0] + e, mid(n) + 0.14, n[3] * 0.62], [n[0] + e, mid(n) + 0.12, n[3] * 0.92], '#eef2f4');
  both([t[0] - e, mid(t) + 0.02, t[3] * 0.55], [t[0] - e, mid(t) + 0.02, t[3] * 0.96], [t[0] - e, mid(t) + 0.19, t[3] * 0.92], [t[0] - e, mid(t) + 0.19, t[3] * 0.6], '#a3161a');
  both([t[0] - e, t[1] + 0.24, 0], [t[0] - e, t[1] + 0.24, 0.17], [t[0] - e, t[1] + 0.4, 0.17], [t[0] - e, t[1] + 0.4, 0], '#e8e8e4');
  // the cabin
  const { x0, x1, r0, r1, y0, y1, w0, w1, posts } = cabin;
  both([x1, y0, w0], [x0, y0, w0], [r0, y1, w1], [r1, y1, w1], W); // sides
  both([x0, y0, w0], [x0, y0, 0], [r0, y1 + 0.02, 0], [r0, y1, w1], W);
  both([x1, y0, 0], [x1, y0, w0], [r1, y1, w1], [r1, y1 + 0.02, 0], W);
  both([r1, y1, w1], [r0, y1, w1], [r0, y1 + 0.03, 0], [r1, y1 + 0.03, 0], W);
  // its glass, let into each face
  const face = (a: P3, b: P3, c: P3, d: P3, u0: number, u1: number, v0: number, v1: number, out: P3) => {
    const p = (u: number, v: number): P3 => [0, 1, 2].map((k) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v + out[k] * 0.012) as P3;
    both(p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1), GLASS);
  };
  const side: [P3, P3, P3, P3] = [[x1, y0, w0], [x0, y0, w0], [r0, y1, w1], [r1, y1, w1]];
  const cuts = [0.05, ...posts.flatMap((p) => [p - 0.013, p + 0.013]), 0.95];
  for (let k = 0; k < cuts.length; k += 2) face(...side, cuts[k], cuts[k + 1], 0.06, 0.87, [0, 0.3, 1]);
  const m: (p: P3) => P3 = (p) => [p[0], p[1], 0];
  face([x0, y0, w0], m([x0, y0, 0]), m([r0, y1 + 0.02, 0]), [r0, y1, w1], 0.08, 1, 0.05, 0.93, [1, 0.5, 0]);
  face(m([x1, y0, 0]), [x1, y0, w0], [r1, y1, w1], m([r1, y1 + 0.02, 0]), 0, 0.9, 0.12, 0.9, [-1, 0.5, 0]);
  const made = faces(list);
  const wheel = wheels.flatMap((x) =>
    [-1, 1].flatMap((k) => {
      const z = k * (body[2][3] - 0.1);
      // (the arch, then the tyre, then its hub)
      const arch = paint(new THREE.CircleGeometry(tyre + 0.075, 14, 0, Math.PI).rotateY(k < 0 ? Math.PI : 0).translate(x, tyre, k * (body[2][3] + 0.006)), DARK);
      if (!parked) return [arch];
      return [
        arch,
        paint(new THREE.CylinderGeometry(tyre, tyre, 0.2, 14).rotateX(Math.PI / 2).translate(x, tyre, z), '#161617'),
        paint(new THREE.CylinderGeometry(tyre * 0.62, tyre * 0.62, 0.215, 10).rotateX(Math.PI / 2).translate(x, tyre, z), '#9a9da0'),
      ];
    }),
  );
  const mirror = [-1, 1].map((k) => boxAt(0.12, 0.13, 0.22, x0 - 0.42, y0 + 0.1, k * (w0 + 0.05), '#ffffff'));
  return join([made, ...wheel, ...mirror]);
}

const SEDAN: CarPlan = {
  body: [[2.32, 0.24, 0.66, 0.74], [2.12, 0.2, 0.76, 0.87], [0.9, 0.2, 0.92, 0.91], [-1.4, 0.2, 0.96, 0.91], [-2.2, 0.24, 0.94, 0.84], [-2.34, 0.3, 0.86, 0.76]],
  cabin: { x0: 1, x1: -1.75, r0: 0.18, r1: -1.02, y0: 0.93, y1: 1.43, w0: 0.82, w1: 0.6, posts: [0.36, 0.66] },
  wheels: [1.42, -1.38],
  tyre: 0.33,
};
const HATCH: CarPlan = {
  body: [[2.02, 0.24, 0.72, 0.72], [1.86, 0.2, 0.82, 0.85], [0.95, 0.2, 0.98, 0.88], [-1.3, 0.2, 1.02, 0.88], [-1.92, 0.24, 1.02, 0.84], [-2.02, 0.3, 0.9, 0.78]],
  cabin: { x0: 1.12, x1: -1.95, r0: 0.2, r1: -1.45, y0: 0.99, y1: 1.52, w0: 0.8, w1: 0.6, posts: [0.38, 0.68] },
  wheels: [1.28, -1.28],
  tyre: 0.32,
};
const SUV: CarPlan = {
  body: [[2.32, 0.32, 0.86, 0.8], [2.16, 0.26, 0.98, 0.92], [1.1, 0.26, 1.1, 0.95], [-1.5, 0.26, 1.13, 0.95], [-2.22, 0.3, 1.12, 0.91], [-2.32, 0.38, 1, 0.86]],
  cabin: { x0: 1.18, x1: -2.24, r0: 0.38, r1: -1.86, y0: 1.1, y1: 1.7, w0: 0.88, w1: 0.68, posts: [0.3, 0.58, 0.79] },
  wheels: [1.45, -1.4],
  tyre: 0.37,
};

/** A city bus, nose along +x: glass all round over a skirt, two pairs of doors on its kerb side, where it's going over the windscreen */
function busShape(): THREE.BufferGeometry {
  const [W, GLASS, DARK, TRIM] = ['#ffffff', '#1c242b', '#1a1b1c', '#c9cbc9'];
  const g = [
    // (narrower at the shoulders than the hips, and drawn in at the nose)
    boxAt(11.7, 1.14, 2.5, -0.1, 0.93, 0, W),
    boxAt(11.94, 0.86, 2.3, 0, 0.93, 0, W),
    boxAt(11.6, 1.06, 2.42, -0.1, 2.03, 0, GLASS),
    boxAt(11.7, 0.5, 2.48, -0.1, 2.8, 0, W),
    boxAt(11.9, 0.42, 2.26, 0, 2.78, 0, W),
    boxAt(11.5, 0.08, 2.2, -0.1, 3.08, 0, TRIM),
    // what cools it, on the roof
    boxAt(2.6, 0.2, 1.7, -3.4, 3.2, 0, TRIM),
    boxAt(1.9, 0.16, 1.6, 1.6, 3.18, 0, TRIM),
    // the skirt and the bumpers
    boxAt(11.5, 0.12, 2.36, -0.1, 0.33, 0, DARK),
    boxAt(0.14, 0.26, 2.44, 5.98, 0.5, 0, DARK),
    boxAt(0.14, 0.26, 2.44, -5.98, 0.5, 0, DARK),
    // the windscreen, its wipers' panel, and the board over it
    boxAt(0.05, 1.26, 2.16, 5.9, 1.98, 0, GLASS),
    boxAt(0.06, 1.26, 0.05, 5.905, 1.98, 0, DARK),
    boxAt(0.05, 0.32, 1.9, 5.955, 2.8, 0, DARK),
    boxAt(0.05, 0.13, 1.3, 5.97, 2.8, 0, '#f5a623'),
    boxAt(0.05, 0.72, 1.7, -5.92, 2.1, 0, GLASS),
    boxAt(0.05, 0.42, 1.5, -5.98, 1.12, 0, '#3a3d40'),
  ];
  // pillars between the windows
  for (let x = -5.2; x < 5.4; x += 1.45) g.push(boxAt(0.09, 1.06, 2.45, x, 2.03, 0, W));
  // the doors, on the right: two leaves, glass nearly to the step
  for (const x of [4.75, -0.72]) {
    g.push(boxAt(1.3, 2.2, 0.03, x, 1.5, 1.245, DARK));
    for (const k of [-0.32, 0.32]) g.push(boxAt(0.54, 1.96, 0.03, x + k, 1.52, 1.256, GLASS), boxAt(0.03, 0.5, 0.03, x + k * 0.35, 1.35, 1.275, TRIM));
  }
  for (const s of [1, -1]) {
    for (const x of [BUS_WHEELS, -BUS_WHEELS]) g.push(paint(new THREE.CircleGeometry(0.66, 16, 0, Math.PI).rotateY(s < 0 ? Math.PI : 0).translate(x, 0.46, s * 1.262), DARK));
    // its mirrors, out in front on their arms
    g.push(boxAt(0.3, 0.05, 0.05, 6.02, 2.62, s * 1.16, DARK), boxAt(0.09, 0.42, 0.22, 6.16, 2.4, s * 1.2, DARK));
  }
  return join(g);
}
/** From a bus's middle to either axle (m) */
const BUS_WHEELS = 3.6;

/** A car to drive: the same shapes, nose along +z and without the wheels, sized to a car of the traffic's; and where its lamps and wheels go */
export type Driven = { shape: THREE.BufferGeometry; head: number; tail: number; /** how far apart its lamps are, beside a car's whole width */ lamps: number; wheels: [number, number]; /** cut up this fine (m), to show a dent (crumple.ts) */ fine: number };
export function drivenCars(sizes: { len: number; wid: number; high: number }[]): Driven[] {
  const mid = (b: [number, number, number, number]) => b[1] + (b[2] - b[1]) * 0.52;
  return sizes.map(({ len, high }, i): Driven => {
    // (a bus is made the size it is)
    if (i === 4) return { shape: busShape().rotateY(-Math.PI / 2), head: 0.86, tail: 1.02, lamps: 0.98, wheels: [BUS_WHEELS, -BUS_WHEELS], fine: 0.62 };
    const plan = [SEDAN, HATCH, SUV][i] as CarPlan | undefined;
    const g = (plan ? carShape(plan, false) : vanShape(false)).rotateY(-Math.PI / 2);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const [along, up] = [len / (max.z - min.z), high / max.y];
    g.translate(0, 0, -(max.z + min.z) / 2).scale(1, up, along);
    if (!plan) return { shape: g, head: 0.94 * up, tail: 0.9 * up, lamps: 0.86, wheels: [(1.72 - (max.z + min.z) / 2) * along, (-1.62 - (max.z + min.z) / 2) * along], fine: 0.36 };
    const [n, t] = [plan.body[0], plan.body[plan.body.length - 1]];
    return { shape: g, head: (mid(n) + 0.075) * up, tail: (mid(t) + 0.105) * up, lamps: (n[3] - 0.05) / (plan.body[2][3] + 0.01), wheels: [(plan.wheels[0] - (max.z + min.z) / 2) * along, (plan.wheels[1] - (max.z + min.z) / 2) * along], fine: 0.32 };
  });
}

/** A delivery van: a tall box, and a cab in front with a raked windscreen and a snub nose */
function vanShape(parked = true): THREE.BufferGeometry {
  const [W, GLASS, DARK] = ['#ffffff', '#1c242b', '#1a1b1c'];
  const list: [P3, P3, P3, P3, string][] = [];
  const both = (a: P3, b: P3, c: P3, d: P3, hex: string) => {
    list.push([a, b, c, d, hex]);
    const m = (p: P3): P3 => [p[0], p[1], -p[2]];
    list.push([m(b), m(a), m(d), m(c), hex]);
  };
  // down the front, from the roof: x, y, half its width
  const cab: P3[] = [[1.02, 2.22, 0.86], [1.42, 2.2, 0.86], [2.05, 1.42, 0.93], [2.5, 1.2, 0.92], [2.56, 0.46, 0.92]];
  for (let i = 0; i + 1 < cab.length; i++) {
    const [[x0, y0, w0], [x1, y1, w1]] = [cab[i], cab[i + 1]];
    both([x1, y1, w1], [x1, y1, 0], [x0, y0, 0], [x0, y0, w0], W);
    // its side below this stretch of it
    if (i + 2 < cab.length) both([x0, 0.46, 0.92], [x1, 0.46, 0.92], [x1, y1, w1], [x0, y0, w0], W);
    else both([x0, 0.46, 0.92], [x1, 0.46, 0.92], [x0, y0, w0], [x0, y0, w0], W);
  }
  both([1.02, 0.46, 0], [2.56, 0.46, 0], [2.56, 0.46, 0.92], [1.02, 0.46, 0.92], DARK);
  // the windscreen, let into its slope, and the doors' windows
  const e = 0.014;
  both([1.98 + e, 1.507 + e, 0.8], [1.98 + e, 1.507 + e, 0], [1.48 + e, 2.126 + e, 0], [1.48 + e, 2.126 + e, 0.76], GLASS);
  const out = (y: number) => 0.93 - (0.07 * Math.max(0, y - 1.42)) / 0.8 + e;
  both([1.16, 1.46, out(1.46)], [1.92, 1.46, out(1.46)], [1.44, 2.06, out(2.06)], [1.16, 2.06, out(2.06)], GLASS);
  // the grille, its lamps, the bumper
  both([2.545 + e, 0.66, 0.6], [2.545 + e, 0.66, 0], [2.515 + e, 1.02, 0], [2.515 + e, 1.02, 0.6], DARK);
  both([2.532 + e, 0.84, 0.88], [2.532 + e, 0.84, 0.64], [2.515 + e, 1.04, 0.64], [2.515 + e, 1.04, 0.88], '#eef2f4');
  const wheel = [-1.62, 1.72].flatMap((x) =>
    [-1, 1].flatMap((k) => [
      paint(new THREE.CircleGeometry(0.46, 14, 0, Math.PI).rotateY(k < 0 ? Math.PI : 0).translate(x, 0.38, k * 0.988), DARK),
      ...(parked ? [paint(new THREE.CylinderGeometry(0.37, 0.37, 0.24, 14).rotateX(Math.PI / 2).translate(x, 0.37, k * 0.885), '#161617'), paint(new THREE.CylinderGeometry(0.22, 0.22, 0.255, 10).rotateX(Math.PI / 2).translate(x, 0.37, k * 0.885), '#9a9da0')] : []),
    ]),
  );
  return join([
    faces(list),
    boxAt(3.66, 2.1, 1.96, -0.78, 1.51, 0, W),
    boxAt(3.4, 0.24, 1.985, -0.78, 1.62, 0, '#3f6fa8'),
    boxAt(3.6, 0.14, 1.8, -0.78, 0.42, 0, DARK),
    boxAt(0.12, 0.2, 2.02, 2.56, 0.5, 0, DARK),
    boxAt(0.05, 0.5, 0.12, -2.62, 1, 0.9, '#a3161a'),
    boxAt(0.05, 0.5, 0.12, -2.62, 1, -0.9, '#a3161a'),
    // the doors at the back: the line between them, and a handle
    boxAt(0.02, 1.8, 0.03, -2.615, 1.5, 0, '#b9bcbe'),
    boxAt(0.05, 0.05, 0.26, -2.62, 1.3, 0.18, '#7d8184'),
    ...[-1, 1].map((k) => boxAt(0.08, 0.3, 0.2, 1.86, 1.6, k * 1.02, DARK)),
    ...wheel,
  ]);
}

/** The letters of STOP, five squares high */
const STOP = ['.### ##### .###. ####.', '#... ..#.. #...# #...#', '.##. ..#.. #...# ####.', '...# ..#.. #...# #....', '###. ..#.. .###. #....'];

export function bayShapes(): Record<BayProp, THREE.BufferGeometry> {
  const steel = '#5b6064';
  const iron = '#2f3336';
  const wood = '#6a5747';
  const gold = '#b98f3c';
  const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, hex: string, n = 8) => paint(new THREE.CylinderGeometry(r0, r1, h, n).translate(x, y + h / 2, z), hex);
  const ball = (r: number, x: number, y: number, z: number, hex: string, n = 1) => paint(new THREE.IcosahedronGeometry(r, n).translate(x, y, z), hex);

  // a delivery van: a box behind a snub nose
  const van = vanShape();
  // any car, a long way off
  const block = join([boxAt(4.3, 0.6, 1.78, 0, 0.62, 0, '#ffffff'), boxAt(2.4, 0.5, 1.5, -0.25, 1.15, 0, '#1c242b'), boxAt(1.6, 0.05, 1.3, -0.3, 1.42, 0, '#ffffff')]);

  const lamp = join([cyl(0.075, 0.12, 8.4, 0, 0, 0, steel), rod([0, 8.3, 0], [2, 8.9, 0], 0.045, steel), boxAt(0.62, 0.13, 0.28, 2.2, 8.9, 0, '#c9ccce'), boxAt(0.4, 0.03, 0.2, 2.22, 8.82, 0, '#fff3cf'), cyl(0.17, 0.2, 0.5, 0, 0, 0, steel)]);
  // Market Street's: a gilt column, three teardrop lights
  const goldLamp = join([
    cyl(0.3, 0.36, 0.9, 0, 0, 0, gold, 10),
    cyl(0.11, 0.19, 7.6, 0, 0.9, 0, gold),
    cyl(0.2, 0.14, 0.4, 0, 8.4, 0, gold),
    rod([0, 8.3, -0.95], [0, 8.3, 0.95], 0.06, gold),
    ...[[-0.95, 8.4], [0.95, 8.4], [0, 8.9]].flatMap(([z, y]) => [cyl(0.13, 0.09, 0.16, 0, y, z, gold), paint(new THREE.SphereGeometry(0.27, 8, 6).scale(1, 1.35, 1).translate(0, y + 0.5, z), '#fff1c9'), cyl(0.02, 0.09, 0.18, 0, y + 0.82, z, gold)]),
  ]);
  // Grant Avenue's: a lantern like a little pagoda, two dragons up the pole
  const dragon = join([
    cyl(0.2, 0.28, 0.7, 0, 0, 0, '#1f5a3c'),
    cyl(0.09, 0.13, 4.4, 0, 0.6, 0, '#1f5a3c'),
    ...[1, -1].flatMap((k) => [0, 1, 2, 3, 4, 5].map((i) => rod([k * 0.2 * Math.cos(i * 1.2), 2.6 + i * 0.32, k * 0.2 * Math.sin(i * 1.2)], [k * 0.22 * Math.cos((i + 1) * 1.2), 2.6 + (i + 1) * 0.32, k * 0.22 * Math.sin((i + 1) * 1.2)], 0.055, gold, 5))),
    paint(new THREE.CylinderGeometry(0.34, 0.26, 0.75, 6).translate(0, 5.35, 0), '#fff1c9'),
    paint(new THREE.CylinderGeometry(0.1, 0.62, 0.34, 6).translate(0, 5.9, 0), '#b3271e'),
    paint(new THREE.CylinderGeometry(0.05, 0.4, 0.28, 6).translate(0, 6.22, 0), '#b3271e'),
    ball(0.07, 0, 6.44, 0, gold, 0),
  ]);
  const pole = join([cyl(0.13, 0.18, 10.9, 0, -0.4, 0, wood, 7), boxAt(0.1, 0.12, 2, 0, 10.1, 0, wood), boxAt(0.1, 0.1, 1, 0, 8.3, 0, wood), cyl(0.24, 0.24, 0.75, 0.32, 8.9, 0, '#8d9295'), ...[-0.75, 0.25, 0.75].map((z) => cyl(0.045, 0.045, 0.16, 0, 10.16, z, '#5b4a3e', 5))]);
  const hydrant = join([cyl(0.13, 0.15, 0.6, 0, 0, 0, '#ffffff'), cyl(0.17, 0.17, 0.05, 0, 0.02, 0, '#ffffff'), cyl(0.05, 0.16, 0.12, 0, 0.6, 0, '#ffffff'), paint(new THREE.CylinderGeometry(0.055, 0.055, 0.4, 6).rotateX(Math.PI / 2).translate(0, 0.44, 0), '#ffffff'), paint(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 6).rotateZ(Math.PI / 2).translate(0.13, 0.38, 0), '#ffffff')]);
  const meter = join([cyl(0.03, 0.03, 1.15, 0, 0, 0, steel, 6), boxAt(0.14, 0.32, 0.18, 0, 1.3, 0, iron), boxAt(0.02, 0.1, 0.12, -0.075, 1.36, 0, '#b9d4c4')]);
  const bin = join([paint(new THREE.CylinderGeometry(0.4, 0.31, 0.95, 4).rotateY(Math.PI / 4).translate(0, 0.55, 0), '#ffffff'), boxAt(0.62, 0.07, 0.62, 0.02, 1.05, 0, '#ffffff'), paint(new THREE.CylinderGeometry(0.1, 0.1, 0.56, 8).rotateX(Math.PI / 2).translate(-0.25, 0.1, 0), '#161617')]);
  // a stop sign: it faces +x
  const plate = (r: number, x: number, hex: string) => paint(new THREE.CylinderGeometry(r, r, 0.012, 8).rotateY(Math.PI / 8).rotateZ(Math.PI / 2).rotateX(0).translate(x, 2.35, 0), hex);
  const letters: THREE.BufferGeometry[] = [];
  const across = STOP[0].length;
  STOP.forEach((line, r) => [...line].forEach((ch, c) => ch === '#' && letters.push(boxAt(0.008, 0.043, 0.026, 0.033, 2.43 - r * 0.043, (across / 2 - c - 0.5) * 0.0265, '#ffffff'))));
  const stop = join([cyl(0.03, 0.03, 2.7, 0, 0, 0, steel, 6), plate(0.4, 0.016, '#f4f4f2'), plate(0.375, 0.022, '#b3161c'), ...letters]);
  // a signal: its head on a post, a walk signal beside it, facing +x (what's lit on it is citySignals.ts's)
  const signal = join([
    cyl(0.07, 0.1, 3.9, 0, 0, 0, '#3b4a44'),
    boxAt(0.26, 1.05, 0.36, 0.05, 3.5, 0, '#20302a'),
    ...([['#48130f', 3.84], ['#4a3a12', 3.5], ['#123a26', 3.16]] as const).map(([c, y]) => paint(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 10).rotateZ(Math.PI / 2).translate(0.19, y, 0), c)),
    boxAt(0.2, 0.42, 0.4, 0, 2.6, 0.26, '#20302a'),
    boxAt(0.02, 0.26, 0.26, 0.11, 2.6, 0.26, '#15100c'),
  ]);
  // Muni's shelter: glass, a red roof like a wave
  const shelter = join([
    ...[-1.9, 1.9].flatMap((z) => [-0.5, 0.45].map((x) => cyl(0.04, 0.04, 2.45, x, 0, z, '#8d9295', 6))),
    boxAt(0.03, 1.9, 3.7, -0.5, 1.25, 0, '#5d6d72'),
    ...[-1.6, -0.8, 0, 0.8, 1.6].map((z, i) => paint(new THREE.BoxGeometry(1.5, 0.05, 0.86).rotateX(i % 2 ? 0.2 : -0.2).translate(0, 2.55, z), '#c8372d')),
    boxAt(0.4, 0.05, 2.4, -0.22, 0.48, 0, '#8d9295'),
    boxAt(0.9, 1.7, 0.1, -0.02, 1.1, -1.95, '#d9d4c4'),
  ]);
  const news = join([[-0.62, '#c2322a'], [0, '#e0a824'], [0.62, '#2a64a4']].map(([z, c]) => boxAt(0.42, 0.95, 0.5, 0, 0.62, z as number, c as string)));
  const rack = join([rod([0, 0, -0.35], [0, 0.85, -0.35], 0.025, steel), rod([0, 0, 0.35], [0, 0.85, 0.35], 0.025, steel), rod([0, 0.85, -0.35], [0, 0.85, 0.35], 0.025, steel)]);
  const planter = join([boxAt(0.6, 0.5, 1.4, 0, 0.27, 0, '#8f8a80'), ...[-0.45, 0, 0.45].map((z, i) => paint(new THREE.IcosahedronGeometry(0.34, 1).scale(1, 0.85, 1).translate(0, 0.66, z), ['#4d7a3c', '#6a9146', '#3f6b38'][i])), ball(0.09, 0.2, 0.86, 0.3, '#d9486b', 0), ball(0.09, 0.15, 0.9, -0.35, '#e8b53a', 0)]);
  const table = join([
    cyl(0.36, 0.36, 0.03, 0, 0.72, 0, '#3a3d40', 10),
    cyl(0.03, 0.03, 2.3, 0, 0, 0, '#d8d4c8', 5),
    paint(new THREE.ConeGeometry(1.15, 0.5, 8, 1, true).translate(0, 2.35, 0), '#ffffff'),
    ...[0.6, -0.6].flatMap((x) => [boxAt(0.4, 0.03, 0.4, x, 0.45, 0, '#3a3d40'), boxAt(0.03, 0.45, 0.4, x * 1.32, 0.68, 0, '#3a3d40'), boxAt(0.36, 0.44, 0.03, x, 0.22, 0.17, '#3a3d40'), boxAt(0.36, 0.44, 0.03, x, 0.22, -0.17, '#3a3d40')]),
  ]);
  const bench = join([boxAt(0.46, 0.05, 1.7, 0.05, 0.45, 0, '#7d6348'), paint(new THREE.BoxGeometry(0.05, 0.42, 1.7).rotateZ(0.2).translate(-0.22, 0.72, 0), '#7d6348'), boxAt(0.46, 0.44, 0.05, 0.04, 0.22, -0.72, iron), boxAt(0.46, 0.44, 0.05, 0.04, 0.22, 0.72, iron)]);
  const tub = join([cyl(0.33, 0.29, 0.95, 0, 0, 0, '#2f4f43', 10), cyl(0.36, 0.36, 0.06, 0, 0.95, 0, '#24392f', 10), cyl(0.16, 0.16, 0.02, 0, 1.01, 0, '#111', 8)]);
  return { sedan: carShape(SEDAN), hatch: carShape(HATCH), suv: carShape(SUV), van, block, lamp, gold: goldLamp, dragon, pole, hydrant, meter, bin, stop, signal, shelter, news, rack, planter, table, bench, tub };
}
