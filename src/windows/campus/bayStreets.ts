/* bayStreets — San Francisco's streets, over the asphalt: a raised pavement
   down each side with its kerb, crosswalks at the corners, the cable cars'
   and streetcars' tracks, and what stands along them (bayProps.ts draws it):
   cars parked solid at the kerb, hydrants, meters, lamps, wires.

   A pavement stops where another street's roadway crosses it, so the corners
   come out right however the streets meet. */

import { floorAt, groundAt, KERB, pavementTop, type Strip } from './world';
import { LAYER, paint, type Paint, type Sheets, type V2, type V3 } from './bayMesh';
import { hashOf } from './city';
import { chunkKeyAt, outskirts, type Chunk } from './outskirts';

const PAVING = [paint('#c4bfb4'), paint('#bdb8ae'), paint('#c9c5bc'), paint('#b8b4ab')];
const KERBSTONE = paint('#a9a69e');
const RED = paint('#a8483d');
const LINE = paint('#ece9e0');
const YELLOW = paint('#e2b13c');
const STEEL = paint('#7c7e80');
const SLOT = paint('#2a2a2b');

/** A number 0…1 from a place (to the decimetre) and a question */
export const chance = (x: number, z: number, k = 0) => {
  let h = Math.imul(Math.round(x * 10) ^ (k * 7919), 374761393) + Math.imul(Math.round(z * 10), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** The streets of a chunk and of the ones round it that are in, by 32 m square */
export type Streets = { near(x: number, z: number): Strip[] };

export function streetsOf(chunk: Chunk): Streets {
  const cell = 32;
  const grid = new Map<number, Strip[]>();
  const key = (i: number, j: number) => (i & 0xffff) * 65536 + (j & 0xffff);
  const file = (s: Strip) => {
    if (!s.road || s.bridge) return;
    const r = s.half + 6;
    for (let i = Math.floor((Math.min(s.ax, s.bx) - r) / cell); i <= Math.floor((Math.max(s.ax, s.bx) + r) / cell); i++)
      for (let j = Math.floor((Math.min(s.az, s.bz) - r) / cell); j <= Math.floor((Math.max(s.az, s.bz) + r) / cell); j++) {
        const list = grid.get(key(i, j));
        if (list) list.push(s);
        else grid.set(key(i, j), [s]);
      }
  };
  chunk.strips.forEach(file);
  // (a street that runs along the next chunk's edge still has a say in this one's corners)
  for (const di of [-1, 0, 1])
    for (const dj of [-1, 0, 1]) {
      if (!di && !dj) continue;
      const k = chunkKeyAt(chunk.x0 + (di + 0.5) * chunk.size, chunk.z0 + (dj + 0.5) * chunk.size);
      for (const s of (k && outskirts.chunks.get(k)?.strips) || []) {
        if (Math.max(s.ax, s.bx) > chunk.x0 - 16 && Math.min(s.ax, s.bx) < chunk.x0 + chunk.size + 16 && Math.max(s.az, s.bz) > chunk.z0 - 16 && Math.min(s.az, s.bz) < chunk.z0 + chunk.size + 16) file(s);
      }
    }
  return { near: (x, z) => grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) ?? [] };
}

/** How far a point is into (less than 0) or out of a street's roadway (m) */
const clearOf = (s: Strip, x: number, z: number) => {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z) - s.half;
};

/** Another street than this one: running another way, or off its line */
const other = (s: Strip, o: Strip) => {
  if (o === s) return false;
  const a = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
  const b = Math.hypot(o.bx - o.ax, o.bz - o.az) || 1;
  const cos = Math.abs(((s.bx - s.ax) * (o.bx - o.ax) + (s.bz - s.az) * (o.bz - o.az)) / (a * b));
  return cos < 0.9;
};

/** The same street carrying on: running the same way, on the same line */
const onward = (s: Strip, o: Strip) => {
  if (other(s, o)) return false;
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
  const [nx, nz] = [-(s.bz - s.az) / len, (s.bx - s.ax) / len];
  const gap = (x: number, z: number) => Math.abs((x - s.ax) * nx + (z - s.az) * nz);
  return Math.min(gap(o.ax, o.az), gap(o.bx, o.bz)) < 2.5;
};

/** Whether a point is in some street's roadway, a street other than `but` (by `room` m). The same
    street carrying on doesn't count, for the little their edges overlap at a bend; well out into it
    does (where two halves of a divided street come together, each one's pavement would run on into the other) */
export const inRoadway = (streets: Streets, x: number, z: number, room = 0, but?: Strip) => streets.near(x, z).some((o) => o !== but && clearOf(o, x, z) < (but && onward(but, o) ? Math.min(room, -0.4) : room));

/** Whether somewhere in a street is in (or within `room` m of) another one's roadway: not the same street's a few metres on */
export const acrossAnother = (streets: Streets, x: number, z: number, room: number, but: Strip) => streets.near(x, z).some((o) => o !== but && !onward(but, o) && clearOf(o, x, z) < room);

/** The pavements and their kerbs, into the walls' sheet */
export function pavements(S: Sheets, chunk: Chunk, streets: Streets, near: boolean) {
  const W = LAYER.walk;
  for (const s of chunk.strips) {
    if (!s.kerb || s.bridge || !s.ma || !s.mb) continue;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 0.05) continue;
    const tone = PAVING[hashOf(Math.round(s.ax / 70), Math.round(s.az / 70)) % PAVING.length];
    // (two pavements meet at a corner: one lies a hair over the other, so neither flickers)
    const lift = Math.abs(s.bx - s.ax) > Math.abs(s.bz - s.az) ? 0.008 : 0;
    const steps = !near ? 1 : Math.min(s.ja ?? 99, s.jb ?? 99) < 9 ? Math.max(1, Math.round(len / 0.8)) : Math.max(1, Math.round(len / 2.5));
    for (const side of [1, -1]) {
      const at = (t: number, off: number): V2 => {
        const mx = s.ma![0] + (s.mb![0] - s.ma![0]) * t;
        const mz = s.ma![1] + (s.mb![1] - s.ma![1]) * t;
        const k = side * (s.half + off);
        return [s.ax + (s.bx - s.ax) * t + mx * k, s.az + (s.bz - s.az) * t + mz * k];
      };
      const high = (p: V2, t: number, k: number): V3 => [p[0], pavementTop(s.ya + (s.yb - s.ya) * t, groundAt(p[0], p[1]), k) + lift, p[1]];
      const row = (t: number) => {
        const [i, o] = [at(t, 0), at(t, s.kerb!)];
        const edge = high(i, t, 0);
        const back = high(o, t, 1);
        const lip: V3 = [i[0] + (o[0] - i[0]) * (0.16 / s.kerb!), edge[1], i[1] + (o[1] - i[1]) * (0.16 / s.kerb!)];
        return { edge, lip, back, open: !inRoadway(streets, i[0], i[1], 0.02, s), wide: !inRoadway(streets, o[0], o[1], 0.02, s) };
      };
      let a = row(0);
      for (let k = 1; k <= steps; k++) {
        const b = row(k / steps);
        const m0 = s.at + ((k - 1) / steps) * len;
        const m1 = s.at + (k / steps) * len;
        if (a.open && b.open) {
          const [p, q, r, u] = side > 0 ? [b.lip, a.lip, a.back, b.back] : [a.lip, b.lip, b.back, a.back];
          const [u0, u1] = side > 0 ? [m1, m0] : [m0, m1];
          if (a.wide && b.wide) S.marks.quad(p, q, r, u, u0 / W.wide, 0.05, u1 / W.wide, s.kerb! / W.high, tone, W.index);
          // the kerbstone, and its face down to the gutter
          const [e0, e1, l1, l0] = side > 0 ? [b.edge, a.edge, a.lip, b.lip] : [a.edge, b.edge, b.lip, a.lip];
          S.walls.quad(e0, e1, l1, l0, u0 / 4, 0, u1 / 4, 0.04, KERBSTONE, LAYER.smooth.index);
          const f0: V3 = [e0[0], e0[1] - KERB - 0.12, e0[2]];
          const f1: V3 = [e1[0], e1[1] - KERB - 0.12, e1[2]];
          // (now and then it's painted red: no stopping, by a hydrant or a bus stop)
          const no = Math.min(s.ja ?? 99, s.jb ?? 99) < 3.5 && chance(Math.round(s.ax / 40) * 40, Math.round(s.az / 40) * 40, side + 3) < 0.34;
          S.walls.quad(f0, f1, e1, e0, u0 / 4, 0, u1 / 4, 0.05, no ? RED : KERBSTONE, LAYER.smooth.index, 0, 0, 0.6);
        }
        a = b;
      }
      // where the street ends at nothing, its kerbs stop; where the pavement ends at a crossing, a plain face shows
    }
  }
}

/** A flat mark on a street: along (tx, tz) from its middle, `l` by `w`, on the ribbon */
function mark(S: Sheets, s: Strip, x: number, z: number, tx: number, tz: number, l: number, w: number, c: Paint, up = 0.012) {
  const [nx, nz] = [-tz, tx];
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const len2 = dx * dx + dz * dz || 1;
  const p = (a: number, b: number): V3 => {
    const [px, pz] = [x + tx * a + nx * b, z + tz * a + nz * b];
    const t = ((px - s.ax) * dx + (pz - s.az) * dz) / len2;
    return [px, Math.max(s.ya + (s.yb - s.ya) * t, groundAt(px, pz) + 0.1) + up, pz];
  };
  const L = LAYER.asphalt;
  // (wound to face up)
  S.marks.quad(p(-l / 2, w / 2), p(l / 2, w / 2), p(l / 2, -w / 2), p(-l / 2, -w / 2), 0, 0, l / L.wide, w / L.high, c, L.index);
}

/** Crosswalks and stop lines where streets cross. Most corners' are a ladder
    of white bars, some two plain lines, a school's yellow. */
export function crosswalks(S: Sheets, chunk: Chunk, streets: Streets) {
  for (const s of chunk.strips) {
    if (s.bridge || !s.road || s.half < 3.1 || s.ja === undefined || s.jb === undefined) continue;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 0.3) continue;
    const [tx, tz] = [(s.bx - s.ax) / len, (s.bz - s.az) / len];
    // where along this strip is it 2.2 m from the crossing's edge?
    for (const [want, what] of [[2.1, 'walk'], [4.7, 'stop']] as const) {
      const [a, b] = [s.ja - want, s.jb - want];
      if (a === b || a > 0 === b > 0) continue;
      const t = a / (a - b);
      const [x, z] = [s.ax + (s.bx - s.ax) * t, s.az + (s.bz - s.az) * t];
      // toward the crossing
      const way = a > b ? 1 : -1;
      // (only where a proper street crosses: an alley's mouth has none)
      const [qx, qz] = [x + tx * way * (want + 2.5), z + tz * way * (want + 2.5)];
      const cross = streets.near(qx, qz).find((o) => other(s, o) && o.half > 3.6 && clearOf(o, qx, qz) < 0);
      if (!cross) continue;
      const corner = chance(Math.round(qx / 24) * 24, Math.round(qz / 24) * 24, 1);
      if (corner > 0.86) continue;
      const wide = s.half * 2 - 0.5;
      if (what === 'walk') {
        if (corner < 0.66) {
          const c = corner < 0.07 ? YELLOW : LINE;
          const n = Math.max(3, Math.round(wide / 1.15));
          for (let k = 0; k < n; k++) {
            const off = -wide / 2 + (wide * (k + 0.5)) / n;
            mark(S, s, x - tz * off, z + tx * off, tx, tz, 3, 0.58, c);
          }
        } else for (const d of [-1.5, 1.5]) mark(S, s, x + tx * d, z + tz * d, -tz, tx, wide, 0.3, LINE);
      } else {
        // the lane that runs toward it (all of a one-way street)
        const w = s.one ? wide : wide / 2;
        const off = s.one ? 0 : (way * wide) / 4;
        mark(S, s, x - tz * off, z + tx * off, -tz, tx, w, 0.3, LINE);
      }
    }
  }
}

/** The tracks in the streets: two rails, and between a cable car's the slot
    its grip goes down */
export function tracks(S: Sheets, chunk: Chunk) {
  for (const { kind, line } of chunk.rails) {
    // (the cable cars run on three foot six; everything else on standard gauge)
    const cable = kind === 'tram' && cableHere(line[0]);
    const half = cable ? 0.533 : 0.7175;
    const strands: [number, number, Paint, number][] = [
      [-half, 0.075, STEEL, 0.03],
      [half, 0.075, STEEL, 0.03],
    ];
    if (cable) strands.push([0, 0.2, STEEL, 0.026], [0, 0.045, SLOT, 0.032]);
    for (let k = 0; k + 1 < line.length; k++) {
      const [a, b] = [line[k], line[k + 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) continue;
      const cut = Math.max(1, Math.ceil(len / 3));
      const n = (q: V2, r: V2): V2 => {
        const l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
        return [-(r[1] - q[1]) / l, (r[0] - q[0]) / l];
      };
      const here = n(a, b);
      const meet = (o: V2): V2 => {
        const m: V2 = [here[0] + o[0], here[1] + o[1]];
        const l = Math.hypot(m[0], m[1]) || 1;
        const cos = Math.max(0.7, (m[0] * here[0] + m[1] * here[1]) / l);
        return [m[0] / l / cos, m[1] / l / cos];
      };
      const na = k ? meet(n(line[k - 1], a)) : here;
      const nb = k + 2 < line.length ? meet(n(b, line[k + 2])) : here;
      for (let i = 0; i < cut; i++) {
        const [t0, t1] = [i / cut, (i + 1) / cut];
        for (const [off, w, c, up] of strands) {
          const p = (t: number, e: number): V3 => {
            const x = a[0] + (b[0] - a[0]) * t + (na[0] + (nb[0] - na[0]) * t) * (off + e);
            const z = a[1] + (b[1] - a[1]) * t + (na[1] + (nb[1] - na[1]) * t) * (off + e);
            return [x, streetTop(x, z) + up, z];
          };
          S.marks.quad(p(t0, w / 2), p(t1, w / 2), p(t1, -w / 2), p(t0, -w / 2), 0, 0, 0.1, 0.01, c, LAYER.smooth.index);
        }
      }
    }
  }
}

/** Where the cable cars are turned round by hand, from the city's corner: Powell at Market, Hyde at Beach, Taylor at Bay; and the way the track comes on to each */
const TURNS: { at: V2; from: V2; apron: Paint; /** how wide its paved ring is */ ring: number }[] = [
  { at: [1019.8, -600.6], from: [1002, -717], apron: paint('#9a6a58'), ring: 1.1 },
  { at: [-167.7, -3066.3], from: [-160, -3010], apron: paint('#b9b3a6'), ring: 3 },
  { at: [363.9, -2866.4], from: [375, -2775], apron: paint('#b9b3a6'), ring: 3 },
];
const DECK = ['#6d5644', '#7a6250', '#64503f', '#735b49'].map((c) => paint(c));

/** The turntables in a chunk: a round timber deck let into the ground, its rails and its slot, an iron rim, and a paved ring where people wait */
export function turntables(S: Sheets, chunk: Chunk) {
  const { dx, dz } = chunk.world.def;
  for (const { at, from, apron, ring } of TURNS) {
    const [x, z] = [at[0] + dx, at[1] + dz];
    if (x < chunk.x0 || x >= chunk.x0 + chunk.size || z < chunk.z0 || z >= chunk.z0 + chunk.size) continue;
    const R = 5.4;
    // (in line with the track that runs on to it, where that crosses the rim)
    let [ux, uz] = [at[0] - from[0], at[1] - from[1]];
    for (const { line } of chunk.rails)
      for (let k = 0; k + 1 < line.length; k++) {
        const [a, b] = [line[k], line[k + 1]];
        const [da, db] = [Math.hypot(a[0] - x, a[1] - z), Math.hypot(b[0] - x, b[1] - z)];
        if ((da - R - 1) * (db - R - 1) > 0) continue;
        const t = (R + 1 - da) / (db - da || 1);
        const [vx, vz] = [x - a[0] - (b[0] - a[0]) * t, z - a[1] - (b[1] - a[1]) * t];
        if (vx * ux + vz * uz > 0) [ux, uz] = [vx, vz];
      }
    const l = Math.hypot(ux, uz);
    [ux, uz] = [ux / l, uz / l];
    const y = floorAt(x, z).y + 0.05;
    /** a place so far along the way in, and so far across it */
    const p = (along: number, across: number, up: number): V3 => [x + ux * along - uz * across, y + up, z + uz * along + ux * across];
    const strip = (a: number, b: number, across: number, w: number, up: number, c: Paint, seed = 0, wood = false) => {
      const layer = wood ? LAYER.planks : LAYER.smooth;
      S.marks.quad(p(a, across + w / 2, up), p(b, across + w / 2, up), p(b, across - w / 2, up), p(a, across - w / 2, up), 0, 0, (b - a) / layer.wide, w / layer.high, c, layer.index, 0, seed);
    };
    // the ring round it, and its rim
    const n = 40;
    for (let i = 0; i < n; i++) {
      const [a, b] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
      const on = (t: number, r: number, lay: number | null): V3 => {
        const [px, pz] = [x + Math.cos(t) * r, z + Math.sin(t) * r];
        return [px, lay === null ? Math.max(y - 0.02, streetTop(px, pz) + 0.03) : y + lay, pz];
      };
      const brick = LAYER.brick;
      const arc = (r: number) => (((b - a) * r) / brick.wide);
      S.marks.quad(on(a, R, 0), on(b, R, 0), on(b, R + ring, null), on(a, R + ring, null), 0, 0, arc(R + ring / 2), ring / brick.high, apron, brick.index);
      S.marks.quad(on(a, R - 0.2, 0.02), on(b, R - 0.2, 0.02), on(b, R + 0.12, 0.02), on(a, R + 0.12, 0.02), 0, 0, 0.1, 0.1, STEEL, LAYER.smooth.index);
    }
    // the deck, a board at a time across the way in
    const wide = 0.45;
    for (let k = -Math.floor(R / wide); k <= Math.floor(R / wide); k++) {
      const across = k * wide;
      const half = Math.sqrt(Math.max(0, R * R - (Math.abs(across) + wide / 2) ** 2));
      if (half > 0.3) strip(-half, half, across, wide - 0.02, 0.01, DECK[(((k * 7) % 4) + 4) % 4], k + 40, true);
    }
    for (const [off, w, c] of [[-0.533, 0.075, STEEL], [0.533, 0.075, STEEL], [0, 0.05, SLOT]] as [number, number, Paint][]) strip(-R, R, off, w, 0.025, c);
  }
}

/** The road's surface under a track */
const streetTop = (x: number, z: number) => floorAt(x, z).y;

/** The cable cars' streets, roughly: north of Market, east of Van Ness (the streetcars keep to Market and the waterfront) */
export function cableHere([x, z]: V2, dx = 32768): boolean {
  const lx = x + dx;
  if (lx < -260 || lx > 2080 || z < -3420 || z > -520) return false;
  // north of Market's line
  return z < -520 - (lx - 960) * 0.93 + 40 && !(lx > 1960 && z < -1700);
}

const withoutDoubles = (strips: Strip[]) => {
  const twice = doubled(strips);
  return twice.size ? strips.filter((s) => !twice.has(s)) : strips;
};
/** Lombard Street's crooked block, by where it is (there's many another lane as narrow) */
const crookedBlock = (s: Strip, dx = 32768) => s.road && s.one && !s.bridge && Math.abs(s.half - 2.3) < 0.01 && s.ax + dx > -40 && s.ax + dx < 125 && s.az > -2550 && s.az < -2490;

/** The footpaths a map has beside a street that lie where its raised pavement
    does: the pavement's drawn, and two of them would cut through each other */
export function doubled(strips: Strip[]): Set<Strip> {
  const cell = 32;
  const key = (x: number, z: number) => (Math.floor(x / cell) & 0xffff) * 65536 + (Math.floor(z / cell) & 0xffff);
  const at = new Map<number, Strip[]>();
  for (const s of strips) {
    if (!s.road || s.bridge || !s.kerb) continue;
    const r = s.half + s.kerb + 2;
    for (let x = Math.floor((Math.min(s.ax, s.bx) - r) / cell); x <= Math.floor((Math.max(s.ax, s.bx) + r) / cell); x++)
      for (let z = Math.floor((Math.min(s.az, s.bz) - r) / cell); z <= Math.floor((Math.max(s.az, s.bz) + r) / cell); z++) {
        const k = (x & 0xffff) * 65536 + (z & 0xffff);
        const list = at.get(k);
        if (list) list.push(s);
        else at.set(k, [s]);
      }
  }
  const out = new Set<Strip>();
  for (const s of strips) {
    if (s.road || s.bridge) continue;
    // (all along it: its two ends and its middle on somebody's pavement, going the same way)
    const on = [0.05, 0.5, 0.95].every((t) => {
      const [x, z] = [s.ax + (s.bx - s.ax) * t, s.az + (s.bz - s.az) * t];
      return (at.get(key(x, z)) ?? []).some((o) => {
        const d = clearOf(o, x, z);
        return d > -0.6 && d < o.kerb! + 0.4 && !other(o, s);
      });
    });
    if (on) out.add(s);
  }
  return out;
}

/** A chunk's streets as they're drawn: this city's side streets have no
    paint down them (theirs is only at the corners, above), and the crooked
    one is brick (baySights.ts) */
export const drawn = (strips: Strip[]): Strip[] => withoutDoubles(strips).filter((s) => !crookedBlock(s)).map((s) => (s.road && !s.bridge && !s.one && s.half < 6.3 ? { ...s, ja: -1, jb: -1, stop: false } : s.stop ? { ...s, stop: false } : s));
