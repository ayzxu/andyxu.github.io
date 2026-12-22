/* venues — what's built round the playing fields, as layout (no Three.js;
   Stadium.tsx draws it): Gesling Stadium's stands, tucked into the corners
   the map leaves between the track and the buildings, its scoreboard at
   the west end and a floodlight tower at each corner; chain-link fences
   round the tennis courts, with gates; light poles at the courts and the
   soccer pitch; benches along the sidelines; and where each basketball
   hoop is, for the balls. Everything solid is registered with the world
   here, as world.ts does the pitches' own posts (pitches.ts pitchPosts):
   the stands and benches as blocks you can climb (blocks.ts), the fences,
   poles and legs as posts. */

import raw from '../../data/campus.json';
import { addBlock } from './blocks';
import { addPost, clearOfBuildings, floorAt, groundAt, PITCHES, TRACK } from './world';
import { pitchLocal, pitchWorld, type Pitch } from './pitches';
import { GUARDS, GUARD_HIGH, PARK, PARK_BENCHES, PARK_LIGHTS, PARK_SIGN, RAILS, parkX, parkZ } from './skatepark';

type Frame = { x: number; z: number; ux: number; uz: number };

/** The stadium's outline on the map */
const STADIUM_RING: [number, number][] | null = (() => {
  const a = (raw as unknown as { areas: { p: number[]; n?: string }[] }).areas.find((r) => r.n === 'Gesling Stadium');
  if (!a) return null;
  const out: [number, number][] = [];
  for (let i = 0; i < a.p.length; i += 2) out.push([a.p[i] / 10, a.p[i + 1] / 10]);
  return out;
})();

function inRing(x: number, z: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Open ground: no building within `r`, no path or car park under it */
function open(x: number, z: number, r = 0.4) {
  const g = groundAt(x, z);
  return clearOfBuildings(x, z, r, g) && floorAt(x, z, g).y < g + 0.03;
}

/** The nearest open spot to (x, z), within `reach`, or null */
function nearestOpen(x: number, z: number, reach: number, ok: (x: number, z: number) => boolean = (a, b) => open(a, b, 1)): [number, number] | null {
  for (let d = 0; d <= reach; d += 0.75) {
    const n = d === 0 ? 1 : Math.ceil((2 * Math.PI * d) / 0.75);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (ok(px, pz)) return [px, pz];
    }
  }
  return null;
}

/* --- The stands ---------------------------------------------------------------- */

/** A run of bleachers: the middle of its front edge, its length axis and
    the axis back from the front (away from the field), how long, and its
    tiers */
export type Stand = { x: number; z: number; ux: number; uz: number; bx: number; bz: number; half: number; rows: number; depth: number; rise: number; base: number };

const TIER = 0.8;
const RISE = 0.42;

/**
 * A stand in the track's frame: its front edge at `front` (v, across the
 * track, or u if `end`), from `a` to `b` along it, `rows` deep, backing
 * away from the field. Shortened from either end, and with fewer rows, until
 * all of it is on open ground inside the stadium, clear of the track.
 */
function fitStand(t: Frame & { straight: number; radius: number; lanes: number; lane: number }, end: boolean, front: number, a: number, b: number, rows: number): Stand | null {
  const half = t.straight / 2;
  const outer = t.radius + t.lanes * t.lane + 0.6;
  const away = Math.sign(front);
  /** the stand's (s along, w back) to the track's (u, v) */
  const uv = (s: number, w: number): [number, number] => (end ? [front + away * w, s] : [s, front + away * w]);
  const clearOfTrack = (u: number, v: number) => Math.hypot(u - Math.max(-half, Math.min(half, u)), v) > outer;
  const good = (s: number, w: number) => {
    const [u, v] = uv(s, w);
    const [x, z] = pitchWorld(t, u, v);
    return clearOfTrack(u, v) && (!STADIUM_RING || inRing(x, z, STADIUM_RING)) && open(x, z, 0.5);
  };
  for (let n = rows; n >= 3; n--) {
    const deep = n * TIER;
    const columnOk = (s: number) => [0, deep / 2, deep].every((w) => good(s, w));
    // the longest run of good columns between a and b
    let best: [number, number] | null = null;
    let start: number | null = null;
    for (let s = a; s <= b + 1e-6; s += 1) {
      if (columnOk(s)) {
        start ??= s;
        if (!best || s - start > best[1] - best[0]) best = [start, s];
      } else start = null;
    }
    if (!best || best[1] - best[0] < 8) continue;
    const [s0, s1] = best;
    const [u, v] = uv((s0 + s1) / 2, 0);
    const [x, z] = pitchWorld(t, u, v);
    // along: the track's u (or v at an end); back: away from the field
    const [ax, az] = end ? [-t.uz, t.ux] : [t.ux, t.uz];
    const [bx, bz] = end ? [t.ux * away, t.uz * away] : [-t.uz * away, t.ux * away];
    let base = Infinity;
    for (const s of [s0, (s0 + s1) / 2, s1]) base = Math.min(base, groundAt(...pitchWorld(t, ...uv(s, 0))));
    return { x, z, ux: ax, uz: az, bx, bz, half: (s1 - s0) / 2, rows: n, depth: TIER, rise: RISE, base };
  }
  return null;
}

export const STANDS: Stand[] = [];
if (TRACK) {
  const outer = TRACK.radius + TRACK.lanes * TRACK.lane;
  const half = TRACK.straight / 2;
  // the corners the buildings leave: past both ends of each side, and the ends
  const tries: [boolean, number, number, number, number][] = [
    [false, outer + 0.8, -half - outer, -half + 2, 7],
    [false, outer + 0.8, half - 2, half + outer, 7],
    [false, -outer - 0.8, -half - outer, -half + 2, 7],
    [false, -outer - 0.8, half - 2, half + outer, 7],
    [true, -half - outer - 0.8, -outer * 0.8, outer * 0.8, 5],
    [true, half + outer + 0.8, -outer * 0.8, outer * 0.8, 5],
  ];
  for (const [end, front, a, b, rows] of tries) {
    const s = fitStand(TRACK, end, front, a, b, rows);
    if (s) STANDS.push(s);
  }
}

/* --- The scoreboard and the floodlight towers ------------------------------------- */

/** Where it stands (between its legs), which way it faces, its size */
export type Scoreboard = { x: number; z: number; fx: number; fz: number; ground: number; wide: number; high: number; lift: number };

export const SCOREBOARD: Scoreboard | null = (() => {
  if (!TRACK) return null;
  const outer = TRACK.radius + TRACK.lanes * TRACK.lane;
  for (const side of [1, -1]) {
    // behind the bend at one end, facing down the field
    const u = side * (TRACK.straight / 2 + outer + 2.6);
    const ok = (x: number, z: number) => open(x, z, 0.6) && !STANDS.some((s) => Math.hypot(s.x - x, s.z - z) < s.half + 4);
    const at = nearestOpen(...pitchWorld(TRACK, u, 0), 5, ok);
    if (!at) continue;
    return { x: at[0], z: at[1], fx: -TRACK.ux * side, fz: -TRACK.uz * side, ground: groundAt(at[0], at[1]), wide: 9, high: 4.6, lift: 5.2 };
  }
  return null;
})();

/** A floodlight on a pole: its foot, how high its lamps are, the point
    they're aimed at, and how many lamps (a big bank, or a court's pair) */
export type Tower = { x: number; z: number; ground: number; high: number; tx: number; tz: number; lamps: number; big: boolean };

/** Lit ground at night: a rectangle in a pitch-like frame */
export type Pool = Frame & { hu: number; hv: number };

export const TOWERS: Tower[] = [];
export const POOLS: Pool[] = [];

if (TRACK) {
  const outer = TRACK.radius + TRACK.lanes * TRACK.lane;
  const half = TRACK.straight / 2;
  for (const su of [-1, 1])
    for (const sv of [-1, 1]) {
      // out past the corner of the track, 45° round each bend
      const d = outer + 3.5;
      const [x, z] = pitchWorld(TRACK, su * (half + d * 0.7071), sv * d * 0.7071);
      const at = nearestOpen(x, z, 9, (px, pz) => open(px, pz, 1.2) && !STANDS.some((s) => standHas(s, px, pz, 1.5)));
      if (!at) continue;
      TOWERS.push({ x: at[0], z: at[1], ground: groundAt(at[0], at[1]), high: 24, tx: TRACK.x, tz: TRACK.z, lamps: 12, big: true });
    }
  POOLS.push({ x: TRACK.x, z: TRACK.z, ux: TRACK.ux, uz: TRACK.uz, hu: half + outer + 3, hv: outer + 3 });
}

/** Whether a point is on (or within `m` of) a stand's footprint */
export function standHas(s: Stand, x: number, z: number, m = 0) {
  const dx = x - s.x;
  const dz = z - s.z;
  const u = dx * s.ux + dz * s.uz;
  const w = dx * s.bx + dz * s.bz;
  return Math.abs(u) < s.half + m && w > -m && w < s.rows * s.depth + m;
}

/* --- The tennis courts' fences ---------------------------------------------------------- */

/** A fenced rectangle: its centre, axes, half sizes, and the gates in it
    (where along the side, which side) */
export type Enclosure = Frame & { hu: number; hv: number; high: number; gates: { side: 0 | 1 | 2 | 3; at: number }[] };

export const ENCLOSURES: Enclosure[] = [];

const tennis = PITCHES.filter((p) => p.kind === 'tennis');
{
  // courts side by side make a bank: one fence round each bank
  const seen = new Set<Pitch>();
  for (const p of tennis) {
    if (seen.has(p)) continue;
    const bank: Pitch[] = [];
    const queue = [p];
    while (queue.length) {
      const q = queue.pop()!;
      if (seen.has(q)) continue;
      seen.add(q);
      bank.push(q);
      for (const o of tennis) if (!seen.has(o) && Math.abs(pitchLocal(q, o.x, o.z)[0]) < 4 && Math.hypot(o.x - q.x, o.z - q.z) < q.wid + 2 * q.run[1] + 3) queue.push(o);
    }
    // the frame of the first, and everything's corners in it
    const f = { x: p.x, z: p.z, ux: p.ux, uz: p.uz };
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const q of bank) {
      const hu = q.len / 2 + q.run[0];
      const hv = q.wid / 2 + q.run[1];
      for (const su of [-1, 1])
        for (const sv of [-1, 1]) {
          const [x, z] = pitchWorld(q, su * hu, sv * hv);
          const [u, v] = pitchLocal(f, x, z);
          u0 = Math.min(u0, u);
          u1 = Math.max(u1, u);
          v0 = Math.min(v0, v);
          v1 = Math.max(v1, v);
        }
    }
    const [cx, cz] = pitchWorld(f, (u0 + u1) / 2, (v0 + v1) / 2);
    const hu = (u1 - u0) / 2 + 0.25;
    const hv = (v1 - v0) / 2 + 0.25;
    // a gate in each end, between the first two courts (or at the middle)
    const between = bank.length > 1 ? (pitchLocal(f, bank[0].x, bank[0].z)[1] + pitchLocal(f, bank[1].x, bank[1].z)[1]) / 2 - (v0 + v1) / 2 : 0;
    ENCLOSURES.push({ x: cx, z: cz, ux: f.ux, uz: f.uz, hu, hv, high: 3.05, gates: [{ side: 0, at: between }, { side: 2, at: between }] });
    POOLS.push({ x: cx, z: cz, ux: f.ux, uz: f.uz, hu: hu + 1, hv: hv + 1 });
  }
}

/** A gate's width */
export const GATE = 1.3;
/** Fence posts every this far */
export const FENCE_BAY = 3;

/** The sides of an enclosure as runs of fence: [ax, az, bx, bz], with the
    gates left out (and each gate's opening: hinge and far post) */
export function fenceRuns(e: Enclosure): { runs: [number, number, number, number][]; gates: [number, number, number, number][] } {
  const runs: [number, number, number, number][] = [];
  const gates: [number, number, number, number][] = [];
  // the four sides, anticlockwise: +u end, +v side, −u end, −v side
  const sides: [number, number, number, number][] = [
    [e.hu, -e.hv, e.hu, e.hv],
    [e.hu, e.hv, -e.hu, e.hv],
    [-e.hu, e.hv, -e.hu, -e.hv],
    [-e.hu, -e.hv, e.hu, -e.hv],
  ];
  sides.forEach(([au, av, bu, bv], k) => {
    const len = Math.hypot(bu - au, bv - av);
    const du = (bu - au) / len;
    const dv = (bv - av) / len;
    const cuts = e.gates
      .filter((g) => g.side === k)
      .map((g) => {
        // `at` is measured from the side's middle, along +v (or +u)
        const along = len / 2 + (k === 0 || k === 2 ? g.at * Math.sign(dv) : g.at * Math.sign(du));
        return [along - GATE / 2, along + GATE / 2] as [number, number];
      })
      .sort((a, b) => a[0] - b[0]);
    let from = 0;
    const at = (s: number) => pitchWorld(e, au + du * s, av + dv * s);
    for (const [c0, c1] of cuts) {
      if (c0 > from) runs.push([...at(from), ...at(c0)]);
      gates.push([...at(c0), ...at(c1)]);
      from = c1;
    }
    if (from < len) runs.push([...at(from), ...at(len)]);
  });
  return { runs, gates };
}

/** How far a gate stands swung open, outward (radians off closed) */
export const GATE_SWING = 1.25;

/** Each gate's leaf, standing open: its hinge (just inside the opening's
    first post) and its free end, swung outward, away from the middle */
export function gateLeaves(e: Enclosure): [number, number, number, number][] {
  return fenceRuns(e).gates.map(([ax, az, bx, bz]) => {
    const dx = (bx - ax) / GATE;
    const dz = (bz - az) / GATE;
    let ox = -dz;
    let oz = dx;
    if ((ax - e.x) * ox + (az - e.z) * oz < 0) {
      ox = -ox;
      oz = -oz;
    }
    const lx = dx * Math.cos(GATE_SWING) + ox * Math.sin(GATE_SWING);
    const lz = dz * Math.cos(GATE_SWING) + oz * Math.sin(GATE_SWING);
    const w = GATE - 0.08;
    const hx = ax + dx * 0.04;
    const hz = az + dz * 0.04;
    return [hx, hz, hx + lx * w, hz + lz * w];
  });
}

/* --- Benches ------------------------------------------------------------------------------ */

/** A bench: its middle, the way it faces, and its ground */
export type Bench = { x: number; z: number; fx: number; fz: number; ground: number };
export const BENCHES: Bench[] = [];
export const BENCH = { half: 1.0, depth: 0.42, seat: 0.45 };

function addBench(f: Frame, u: number, v: number, faceV: number) {
  const [x, z] = pitchWorld(f, u, v);
  // facing ±v in the frame
  const fx = -f.uz * faceV;
  const fz = f.ux * faceV;
  const fits = [-1, 0, 1].every((k) => open(x + f.ux * k * BENCH.half, z + f.uz * k * BENCH.half, 0.3));
  if (!fits || STANDS.some((s) => standHas(s, x, z, 1))) return;
  BENCHES.push({ x, z, fx, fz, ground: groundAt(x, z) });
}

if (TRACK) {
  // the teams' benches on Gesling's sidelines, inside the track
  const football = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - TRACK!.x, p.z - TRACK!.z) < 1);
  const side = (football ? football.wid / 2 : 24.4) + 5;
  for (const sv of [-1, 1]) for (const u of [-9, -4.5, 0, 4.5, 9]) addBench(TRACK, u, sv * side, -sv);
}
for (const p of PITCHES) {
  if (p.kind === 'basketball') {
    // beyond the run-off, and as far out again as a 2-on-2 may chase a ball
    // (hoopsGame.ts APRON): nearer, and players ran through them
    const v = p.wid / 2 + Math.max(p.run[1] + 0.6, 3.5);
    for (const sv of [-1, 1]) addBench(p, 0, sv * v, -sv);
  } else if (p.kind === 'soccer') {
    for (const u of [-6, 6]) addBench(p, u, p.wid / 2 + 2.2, -1);
  } else if (p.kind === 'tennis') {
    // by the net post, in the gap beside the court
    addBench(p, 2.2, p.wid / 2 + 0.95, -1);
  }
}

/* --- Floodlight poles at the courts and the soccer pitch ------------------------------------- */

for (const e of ENCLOSURES) {
  // on the fence: the corners and the middle of the long sides
  for (const [u, v] of [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
    [0, -1],
    [0, 1],
  ]) {
    const [x, z] = pitchWorld(e, u * (e.hu + 0.35), v * (e.hv + 0.35));
    TOWERS.push({ x, z, ground: groundAt(x, z), high: 11, tx: e.x + (x - e.x) * 0.35, tz: e.z + (z - e.z) * 0.35, lamps: 2, big: false });
  }
}
for (const p of PITCHES) {
  if (p.kind !== 'basketball' && p.kind !== 'soccer') continue;
  const soccer = p.kind === 'soccer';
  const hu = p.len / 2 + p.run[0];
  const hv = p.wid / 2 + p.run[1];
  for (const su of [-1, 1])
    for (const sv of [-1, 1]) {
      const [x, z] = pitchWorld(p, su * (soccer ? hu * 0.55 : hu * 0.5), sv * (hv + (soccer ? 2.5 : 0.8)));
      const at = nearestOpen(x, z, 3, (a, b) => open(a, b, 0.5));
      if (!at) continue;
      TOWERS.push({ x: at[0], z: at[1], ground: groundAt(at[0], at[1]), high: soccer ? 16 : 9, tx: p.x + (at[0] - p.x) * 0.2, tz: p.z + (at[1] - p.z) * 0.2, lamps: soccer ? 4 : 2, big: false });
    }
  POOLS.push({ x: p.x, z: p.z, ux: p.ux, uz: p.uz, hu: hu + 1, hv: hv + 1 });
}

/* --- The skate park's lights, benches, rails and sign (skatepark.ts) ------------------------ */

for (const [u, v] of PARK_LIGHTS) {
  const x = parkX(u, v);
  const z = parkZ(u, v);
  TOWERS.push({ x, z, ground: groundAt(x, z), high: 9, tx: parkX(u * 0.3, v * 0.2), tz: parkZ(u * 0.3, v * 0.2), lamps: 3, big: false });
}
for (const [u, v, face] of PARK_BENCHES) {
  const x = parkX(u, v);
  const z = parkZ(u, v);
  BENCHES.push({ x, z, fx: -PARK.uz * face, fz: PARK.ux * face, ground: groundAt(x, z) });
}
{
  // solid, to anyone on foot (a skateboard has its own rules for them: parkBoard.ts)
  const along = (a: [number, number], b: [number, number], high: (k: number) => number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.32));
    for (let i = 0; i <= n; i++) {
      const u = a[0] + ((b[0] - a[0]) * i) / n;
      const v = a[1] + ((b[1] - a[1]) * i) / n;
      addPost(parkX(u, v), parkZ(u, v), 0.05, high(i / n), 'pier');
    }
  };
  for (const r of RAILS) along([r.a[0], r.a[2]], [r.b[0], r.b[2]], (k) => r.a[1] + (r.b[1] - r.a[1]) * k);
  for (const g of GUARDS) along(g.a, g.b, () => g.h + GUARD_HIGH);
  for (const s of [-1, 1]) addPost(parkX(PARK_SIGN.u + s * (PARK_SIGN.half - 0.25), PARK_SIGN.v), parkZ(PARK_SIGN.u + s * (PARK_SIGN.half - 0.25), PARK_SIGN.v), 0.09, 2.6, 'pier');
}

/* --- Basketball hoops, for the balls ------------------------------------------------------- */

/** A hoop: the rim's centre (and its height), the way the board faces
    (toward the court), the board's middle and half-width, and the court */
export type Hoop = { x: number; y: number; z: number; nx: number; nz: number; bx: number; bz: number; court: Pitch; side: 1 | -1 };
export const RIM = 0.23;
export const BOARD = { half: 0.9, bottom: 2.9, top: 3.95 };

export const HOOPS: Hoop[] = [];
for (const p of PITCHES) {
  if (p.kind !== 'basketball') continue;
  for (const s of [-1, 1] as const) {
    const e = s * (p.len / 2);
    const g = groundAt(...pitchWorld(p, e, 0));
    // as Sports.tsx draws them: the rim 1.575 m in from the end line, the
    // board 0.375 behind its centre
    const [x, z] = pitchWorld(p, e - s * 1.575, 0);
    const [bx, bz] = pitchWorld(p, e - s * 1.2, 0);
    HOOPS.push({ x, y: g + 3.05, z, nx: -s * p.ux, nz: -s * p.uz, bx, bz, court: p, side: s });
  }
}

/** A body (a cylinder `r` round, `tall` high, feet at `feet`) against a
    backboard: the push (along the board's normal) that takes it clear, or
    null if it's clear. The board's a slab a few centimetres thick, 2.9 to
    3.95 m up: you can run under it, but not jump through it */
export function boardPush(x: number, z: number, r: number, feet: number, tall = 1.85): [number, number] | null {
  for (const h of HOOPS) {
    if (Math.abs(h.bx - x) > 3 || Math.abs(h.bz - z) > 3) continue;
    const ground = h.y - 3.05;
    if (feet >= ground + BOARD.top || feet + tall <= ground + BOARD.bottom) continue;
    const across = (x - h.bx) * -h.nz + (z - h.bz) * h.nx;
    if (Math.abs(across) >= BOARD.half + r * 0.6) continue;
    const d = (x - h.bx) * h.nx + (z - h.bz) * h.nz;
    const need = r + 0.03;
    if (Math.abs(d) >= need) continue;
    // out the side it's on (right in it: toward the court)
    const s = d >= 0 ? 1 : -1;
    const by = s * need - d;
    return [h.nx * by, h.nz * by];
  }
  return null;
}

/* --- What's solid ---------------------------------------------------------------------------- */

for (const s of STANDS) {
  addBlock({ x: s.x, z: s.z, ux: s.ux, uz: s.uz, bx: s.bx, bz: s.bz, half: s.half, depth: s.depth, rows: s.rows, rise: s.rise, base: s.base });
  // the railing along the back, so you can't walk off the top
  const back = s.rows * s.depth - 0.1;
  const n = Math.ceil((2 * s.half) / 0.4);
  for (let k = 0; k <= n; k++) {
    const a = -s.half + (2 * s.half * k) / n;
    const x = s.x + s.ux * a + s.bx * back;
    const z = s.z + s.uz * a + s.bz * back;
    addPost(x, z, 0.12, s.base + s.rows * s.rise + 1.05 - groundAt(x, z), 'pier');
  }
}
for (const b of BENCHES) {
  // a block one tier deep: you can step up and stand on it
  addBlock({ x: b.x + b.fx * (BENCH.depth / 2), z: b.z + b.fz * (BENCH.depth / 2), ux: -b.fz, uz: b.fx, bx: -b.fx, bz: -b.fz, half: BENCH.half, depth: BENCH.depth, rows: 1, rise: BENCH.seat, base: b.ground });
}
for (const e of ENCLOSURES) {
  for (const [ax, az, bx, bz] of fenceRuns(e).runs) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.35));
    for (let k = 0; k <= n; k++) addPost(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 0.1, e.high, 'pier');
  }
  // and the gates, open: solid where they're drawn, not walked through
  for (const [ax, az, bx, bz] of gateLeaves(e)) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3));
    for (let k = 1; k <= n; k++) addPost(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 0.08, 2.1, 'pier');
  }
}
for (const t of TOWERS) addPost(t.x, t.z, t.big ? 0.45 : 0.16, t.high, 'pier');
if (SCOREBOARD) {
  const b = SCOREBOARD;
  for (const s of [-1, 1]) addPost(b.x - b.fz * s * (b.wide / 2 - 1.2), b.z + b.fx * s * (b.wide / 2 - 1.2), 0.25, b.lift + b.high, 'pier');
}
