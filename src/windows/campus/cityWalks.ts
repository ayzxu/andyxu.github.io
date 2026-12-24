/* cityWalks — where people walk in a city: down both sides of its streets
   (on the raised pavement, where it has one), over the crossings at the
   corners, along its park paths, its promenades and its piers. crowdSim.ts
   walks people along it as it does along the campus's own paths
   (routes.ts); it's the same kind of network, but one that comes and goes a
   chunk at a time as you go about.

   Each chunk's paths are worked out once, from its streets: a line down each
   side of each, cut where it goes through a wall or into the water, and
   marked where it goes over another street's roadway. Lines that cross, or
   whose ends touch, can be turned from one to the other. A line that stops
   at the chunk's edge picks up again in the next. */

import { streetsOf, doubled, inRoadway, type Streets } from './bayStreets';
import { wallsOf } from './bayProps';
import { COVER, chunksNear, outskirts, worldAt, type Chunk } from './outskirts';
import { pointOn, type Join, type Network, type Route, type Spot } from './routes';
import { floorAt, groundAt, standAt, type Strip } from './world';

/** A line people walk in a city */
export type CityRoute = Route & {
  /** over a street's roadway, from kerb to kerb */
  cross: boolean;
  /** how many shops there are along it, 0 (none) … 1 (one after another) */
  busy: number;
  /** a park's path, a promenade: somewhere to jog */
  park: boolean;
  /** out over the water, on a pier: what's underfoot isn't the ground */
  pier: boolean;
};

type Line = { pts: [number, number][]; half: number; bridge: boolean; cross: boolean; park: boolean };
/** A chunk's lines, joined among themselves: `joins` in each are to others of the same chunk */
export type ChunkWalks = { routes: CityRoute[]; /** ends at the chunk's edge, to be joined to the next's: which line, which of its points */ gates: { route: number; vertex: number }[] };

/** How far off the kerb the middle of the way along a pavement is (m), and along a street that has none */
const FROM_KERB = 2.05;
const FROM_ROAD = 1.3;
/** The narrowest street that has people along it (half of it, m): not an alley, nor a drive */
const STREET = 2.6;
/** A crossing's never longer than this (m) */
const CROSSING = 32;
/** Ends this near each other are one place (m); and a path's end this near a line comes out onto it */
const TOUCH = 1.3;
const ONTO = 4.5;

const cellKey = (i: number, j: number) => (i & 0xffff) * 65536 + (j & 0xffff);

/** Strips in the order they're listed, as the paths they were cut from */
export function pathsOf(strips: Strip[]): Strip[][] {
  const out: Strip[][] = [];
  let last: Strip | null = null;
  for (const s of strips) {
    if (last && s.at > 0.01 && last.bridge === s.bridge && last.road === s.road && Math.abs(last.bx - s.ax) < 0.01 && Math.abs(last.bz - s.az) < 0.01) out[out.length - 1].push(s);
    else out.push([s]);
    last = s;
  }
  return out;
}

/** Half a line that's only just clear of the walls (m) */
const CLEAR = 0.7;

type Kind = 'walk' | 'cross' | 'no';
/** Cut a line where what it's on changes, a metre at a time */
function* cutUp(pts: [number, number][], what: (x: number, z: number) => Kind, half: number, bridge: boolean, park: boolean): Generator<undefined, Line[], undefined> {
  let far = 0;
  const out: Line[] = [];
  let now: [number, number][] = [];
  let kind: Kind = 'no';
  const close = () => {
    if (now.length > 1 && kind !== 'no') out.push({ pts: now, half: kind === 'cross' ? Math.min(half, 1.1) : half, bridge, cross: kind === 'cross', park });
    now = [];
  };
  const [x0, z0] = pts[0];
  kind = what(x0, z0);
  now = [[x0, z0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len));
    for (let k = 1; k <= n; k++) {
      const p: [number, number] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
      if (++far % 24 === 0) yield;
      const next = what(p[0], p[1]);
      if (next !== kind) {
        // (halfway between the two, and it's where one line ends and the next begins; or the last
        // of what's clear, or the first)
        const back = next === 'no' ? 1 : kind === 'no' ? 0 : 0.5;
        const m: [number, number] = [ax + ((bx - ax) * (k - back)) / n, az + ((bz - az) * (k - back)) / n];
        now.push(m);
        close();
        kind = next;
        now = [m];
      }
    }
    now.push([bx, bz]);
  }
  close();
  return out;
}

const cumOf = (pts: [number, number][]) => {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return cum;
};

type Walled = (x: number, z: number) => boolean;
const wallsIn = new WeakMap<Chunk, Walled>();
const wallsAt = (chunk: Chunk): Walled => {
  let w = wallsIn.get(chunk);
  if (!w) wallsIn.set(chunk, (w = wallsOf(chunk.buildings)));
  return w;
};
/** Whether there's a wall at (x, z): the chunk's own, or, a step or two over its edge, next door's */
function wallsAbout(chunk: Chunk): Walled {
  const own = wallsAt(chunk);
  const [world, at] = chunk.key.split('/');
  const [ci, cj] = at.split('_').map(Number);
  return (x, z) => {
    const [a, b] = [Math.floor((x - chunk.x0) / chunk.size), Math.floor((z - chunk.z0) / chunk.size)];
    if (!a && !b) return own(x, z);
    const next = outskirts.chunks.get(`${world}/${ci + a}_${cj + b}`);
    return own(x, z) || (!!next && wallsAt(next)(x, z));
  };
}
/** How far out from the middle of a line people keep (crowdSim's lanes), of its `half` */
const LANES = 0.75;
/** A line as wide as there's room for: `half`, or no more than what's clear either side of any of them */
function roomFor(l: Line, walled: Walled): Line {
  if (l.half <= CLEAR || l.bridge) return l;
  const o = l.half * LANES + 0.15;
  for (let i = 1; i < l.pts.length; i++) {
    const [[ax, az], [bx, bz]] = [l.pts[i - 1], l.pts[i]];
    const len = Math.hypot(bx - ax, bz - az);
    if (!len) continue;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    for (let d = 0; d <= len; d += Math.min(1, len)) {
      const [x, z] = [ax + ux * d, az + uz * d];
      if (walled(x - uz * o, z + ux * o) || walled(x + uz * o, z - ux * o)) return { ...l, half: CLEAR };
    }
  }
  return l;
}

/** Work out a chunk's walks, all in one go */
export function walksOf(chunk: Chunk): ChunkWalks {
  const work = tracing(chunk);
  for (;;) {
    const at = work.next();
    if (at.done) return at.value;
  }
}

/** …or a little at a time: each step's a fraction of a millisecond, and a chunk of a busy street takes a couple of hundred of them */
function* tracing(chunk: Chunk): Generator<undefined, ChunkWalks, undefined> {
  const streets: Streets = streetsOf(chunk);
  const walled = wallsAbout(chunk);
  const sea = chunk.world.sea;
  // (a pond's level is the pond's alone: down the hill from it isn't under water)
  const step = chunk.size / chunk.n;
  const pond = (x: number, z: number) => chunk.water !== null && chunk.cover[Math.floor((z - chunk.z0) / step) * chunk.n + Math.floor((x - chunk.x0) / step)] === COVER.water && groundAt(x, z) < chunk.water - 0.3;
  const wet = (x: number, z: number) => (sea !== null && sea !== undefined && groundAt(x, z) < sea - 0.2) || pond(x, z);
  const R = 0.55;
  const tight = (x: number, z: number) => walled(x, z) || walled(x + R, z) || walled(x - R, z) || walled(x, z + R) || walled(x, z - R);
  const lines: Line[] = [];
  yield;
  const twice = doubled(chunk.strips);
  yield;
  const paths = pathsOf(chunk.strips);
  yield;
  for (const path of paths) {
    const s = path[0];
    if (!s.ma || path.some((q) => !q.ma || !q.mb)) continue;
    if (s.road) {
      if (s.bridge || s.half < STREET) continue;
      const off = s.half + (s.kerb ? Math.min(s.kerb * 0.62, FROM_KERB) : FROM_ROAD);
      for (const side of [1, -1]) {
        // (in by the kerb, where something stands out over the pavement)
        const at = (x: number, z: number, m: readonly [number, number]): [number, number] => {
          for (const o of [off, s.half + 1.25, s.half + 0.7]) {
            const [px, pz] = [x + m[0] * o * side, z + m[1] * o * side];
            if (!tight(px, pz)) return [px, pz];
          }
          return [x + m[0] * off * side, z + m[1] * off * side];
        };
        const pts: [number, number][] = [at(s.ax, s.az, s.ma)];
        for (const q of path) {
          const half = [(q.ma![0] + q.mb![0]) / 2, (q.ma![1] + q.mb![1]) / 2] as const;
          if (Math.hypot(q.bx - q.ax, q.bz - q.az) > 2.5) pts.push(at((q.ax + q.bx) / 2, (q.az + q.bz) / 2, half));
          pts.push(at(q.bx, q.bz, q.mb!));
        }
        lines.push(...(yield* cutUp(pts, (x, z) => (tight(x, z) || wet(x, z) ? 'no' : inRoadway(streets, x, z, 0.3, s) ? 'cross' : 'walk'), s.kerb ? CLEAR : 0.6, false, false)));
        yield;
      }
    } else {
      const own = path.filter((q) => !twice.has(q));
      if (!own.length) continue;
      // (what's left of it, in runs)
      for (const run of pathsOf(own.map((q, i) => (i && own[i - 1].bx === q.ax && own[i - 1].bz === q.az ? q : { ...q, at: 0 })))) {
        const pts: [number, number][] = [[run[0].ax, run[0].az], ...run.map((q): [number, number] => [q.bx, q.bz])];
        const deck = run[0].bridge;
        const cut = yield* cutUp(pts, (x, z) => (deck ? 'walk' : tight(x, z) || wet(x, z) ? 'no' : inRoadway(streets, x, z, 0) ? 'cross' : 'walk'), Math.max(0.5, Math.min(run[0].half * 0.7, 2.4)), deck, true);
        for (const l of cut) {
          yield;
          lines.push(roomFor(l, walled));
        }
      }
    }
  }
  return yield* join(chunk, lines);
}

/** Lines into routes: joined where they cross and where their ends meet */
function* join(chunk: Chunk, all: Line[]): Generator<undefined, ChunkWalks, undefined> {
  const sea = chunk.world.sea;
  const overWater = (pts: [number, number][]) => sea !== null && sea !== undefined && pts.some(([x, z]) => groundAt(x, z) < sea + 1);
  const edge = ([x, z]: [number, number]) => x < chunk.x0 + 0.6 || x > chunk.x0 + chunk.size - 0.6 || z < chunk.z0 + 0.6 || z > chunk.z0 + chunk.size - 0.6;
  const lengths = all.map((l) => cumOf(l.pts));
  let lines = all.filter((l, i) => {
    const len = lengths[i][lengths[i].length - 1];
    return l.cross ? len > 0.5 && len < CROSSING : len > 0.4;
  });

  // a crossing goes from one side to the other: where a street ends in the middle of another there's
  // a loose end out in the road, unless the street that carries on from it has one there too
  for (let again = 0; again < 3; again++) {
    const ends = new Map<number, [number, number, number][]>();
    lines.forEach((l, i) => {
      for (const [x, z] of [l.pts[0], l.pts[l.pts.length - 1]]) {
        const k = cellKey(Math.floor(x / 4), Math.floor(z / 4));
        const list = ends.get(k);
        if (list) list.push([x, z, i]);
        else ends.set(k, [[x, z, i]]);
      }
    });
    const met = ([x, z]: [number, number], me: number, room: number) => {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [ex, ez, i] of ends.get(cellKey(Math.floor(x / 4) + a, Math.floor(z / 4) + b)) ?? []) if (i !== me && Math.hypot(ex - x, ez - z) < room) return true;
      return false;
    };
    const kept = lines.filter((l, i) => !l.cross || [l.pts[0], l.pts[l.pts.length - 1]].every((p) => edge(p) || met(p, i, 2.2)));
    yield;
    if (kept.length === lines.length) break;
    lines = kept;
  }

  const cums = lines.map((l) => cumOf(l.pts));
  /** where along each line it's joined to another, and what to */
  const meets: { a: number; da: number; b: number; db: number }[] = [];
  // every piece of every line that isn't a crossing, by 8 m square
  type Seg = { line: number; i: number; ax: number; az: number; bx: number; bz: number };
  const cell = 8;
  const grid = new Map<number, Seg[]>();
  lines.forEach((l, line) => {
    if (l.cross) return;
    for (let i = 1; i < l.pts.length; i++) {
      const [[ax, az], [bx, bz]] = [l.pts[i - 1], l.pts[i]];
      const s: Seg = { line, i, ax, az, bx, bz };
      for (let x = Math.floor((Math.min(ax, bx) - 0.01) / cell); x <= Math.floor((Math.max(ax, bx) + 0.01) / cell); x++)
        for (let z = Math.floor((Math.min(az, bz) - 0.01) / cell); z <= Math.floor((Math.max(az, bz) + 0.01) / cell); z++) {
          const list = grid.get(cellKey(x, z));
          if (list) list.push(s);
          else grid.set(cellKey(x, z), [s]);
        }
    }
  });
  yield;
  const done = new Set<string>();
  let count = 0;
  for (const list of grid.values()) {
    if (++count % 40 === 0) yield;
    for (let p = 0; p < list.length; p++)
      for (let q = p + 1; q < list.length; q++) {
        const [s, o] = [list[p], list[q]];
        if (s.line === o.line) continue;
        const [rx, rz, tx, tz] = [s.bx - s.ax, s.bz - s.az, o.bx - o.ax, o.bz - o.az];
        const det = rx * tz - rz * tx;
        if (Math.abs(det) < 1e-6) continue;
        const [wx, wz] = [o.ax - s.ax, o.az - s.az];
        const [u, v] = [(wx * tz - wz * tx) / det, (wx * rz - wz * rx) / det];
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const id = `${s.line},${s.i},${o.line},${o.i}`;
        if (done.has(id)) continue;
        done.add(id);
        const da = cums[s.line][s.i - 1] + u * Math.hypot(rx, rz);
        const db = cums[o.line][o.i - 1] + v * Math.hypot(tx, tz);
        meets.push({ a: s.line, da, b: o.line, db });
      }
  }

  // ends that touch, and ends that come out near a line
  const ends: { line: number; d: number; x: number; z: number }[] = lines.flatMap((l, line) => [0, l.pts.length - 1].map((v) => ({ line, d: cums[line][v], x: l.pts[v][0], z: l.pts[v][1] })));
  const byCell = new Map<number, typeof ends>();
  for (const e of ends) {
    const k = cellKey(Math.floor(e.x / 4), Math.floor(e.z / 4));
    const list = byCell.get(k);
    if (list) list.push(e);
    else byCell.set(k, [e]);
  }
  const order = new Map(ends.map((e, i) => [e, i]));
  yield;
  for (const [n, e] of ends.entries()) {
    if (n % 60 === 59) yield;
    let touched = false;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const o of byCell.get(cellKey(Math.floor(e.x / 4) + a, Math.floor(e.z / 4) + b)) ?? []) {
          // (two crossings meet out in the road, where one street carries on as another)
          const room = lines[e.line].cross && lines[o.line].cross ? 2.2 : TOUCH;
          if (o === e || o.line === e.line || Math.hypot(o.x - e.x, o.z - e.z) > room) continue;
          touched = true;
          if (order.get(o)! > n) meets.push({ a: e.line, da: e.d, b: o.line, db: o.d });
        }
    if (touched || lines[e.line].cross || edge([e.x, e.z])) continue;
    let best: { line: number; d: number; far: number } | null = null;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const s of grid.get(cellKey(Math.floor(e.x / cell) + a, Math.floor(e.z / cell) + b)) ?? []) {
          if (s.line === e.line) continue;
          const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
          const len = Math.hypot(dx, dz) || 1;
          const t = Math.max(0, Math.min(1, ((e.x - s.ax) * dx + (e.z - s.az) * dz) / (len * len)));
          const far = Math.hypot(s.ax + dx * t - e.x, s.az + dz * t - e.z);
          if (far < (best?.far ?? ONTO)) best = { line: s.line, d: cums[s.line][s.i - 1] + t * len, far };
        }
    if (best) meets.push({ a: e.line, da: e.d, b: best.line, db: best.d });
  }

  // each line with a point wherever it's joined
  const stops: number[][] = lines.map((_, i) => [...cums[i]]);
  const stopAt = (line: number, d: number) => {
    const near = stops[line].find((q) => Math.abs(q - d) < 0.25);
    if (near === undefined) stops[line].push(d);
    return near ?? d;
  };
  yield;
  const fixed = meets.map((m) => ({ ...m, da: stopAt(m.a, m.da), db: stopAt(m.b, m.db) }));
  const shops = chunk.buildings.flatMap((b) => b.shops ?? []);
  yield;
  const routes: CityRoute[] = [];
  for (const [i, l] of lines.entries()) {
    if (i % 25 === 24) yield;
    const whole: Route = { pts: l.pts, cum: cums[i], len: cums[i][cums[i].length - 1], half: l.half, bridge: l.bridge, joins: [] };
    const cum = stops[i].sort((a, b) => a - b);
    const pts = cum.map((d): [number, number] => {
      const p = pointOn(whole, d);
      return [p.x, p.z];
    });
    let near = 0;
    if (!l.cross && shops.length)
      for (const s of shops) {
        for (let k = 0; k < pts.length; k++)
          if (Math.abs(pts[k][0] - s.x) < 7 && Math.abs(pts[k][1] - s.z) < 7) {
            near++;
            break;
          }
      }
    routes.push({ ...whole, pts, cum, joins: pts.map(() => [] as Join[]), cross: l.cross, park: l.park, pier: overWater(l.pts), busy: Math.min(1, near / Math.max(1.5, whole.len / 11)) });
  }
  for (const m of fixed) {
    const [va, vb] = [routes[m.a].cum.indexOf(m.da), routes[m.b].cum.indexOf(m.db)];
    if (va < 0 || vb < 0) continue;
    routes[m.a].joins[va].push({ route: m.b, vertex: vb });
    routes[m.b].joins[vb].push({ route: m.a, vertex: va });
  }
  const gates = routes.flatMap((r, route) => [0, r.pts.length - 1].filter((v) => edge(r.pts[v])).map((vertex) => ({ route, vertex })));
  return { routes, gates };
}

/* --- What's in --------------------------------------------------------------------------- */

/** How near a chunk has to be for its walks to be wanted, and how far for them to go (m) */
const IN = 250;
const OUT = 430;
const SPACING = 12;
const SPOT_CELL = 60;

type CityNetwork = Network & { routes: CityRoute[]; /** one for every chunk that's come or gone */ version: number };
/** The city's walks round about you. (`routes` by number: a number isn't used again, and one that's gone is gone from here) */
export const cityWalks: CityNetwork = { routes: [], spots: new Map(), version: 0 };
type Held = { ids: number[]; gates: { id: number; vertex: number; x: number; z: number }[] };
const held = new Map<string, { chunk: Chunk; is: Held }>();
const gateCell = (x: number, z: number) => cellKey(Math.floor(x / 3), Math.floor(z / 3));
const gates = new Map<number, Held['gates']>();
let nextId = 0;

const spotKey = (x: number, z: number) => `${Math.floor(x / SPOT_CELL)},${Math.floor(z / SPOT_CELL)}`;

/** How many people there'd be along a line, against a street of shops */
export const wantOf = (r: CityRoute) => (r.cross ? 0 : r.park ? 0.3 + 0.7 * r.busy : 0.1 + 0.9 * r.busy);

/** Take a chunk's walks in */
export function addWalks(key: string, chunk: Chunk, w: ChunkWalks) {
  const ids = w.routes.map(() => nextId++);
  w.routes.forEach((r, i) => {
    cityWalks.routes[ids[i]] = { ...r, joins: r.joins.map((list) => list.map((j) => ({ route: ids[j.route], vertex: j.vertex }))) };
    if (r.cross || r.len < 4) return;
    for (let d = Math.min(SPACING / 2, r.len / 2); d < r.len; d += SPACING) {
      const p = pointOn(r, d);
      const spot: Spot = { route: ids[i], d, x: p.x, z: p.z };
      const k = spotKey(p.x, p.z);
      const list = cityWalks.spots.get(k);
      if (list) list.push(spot);
      else cityWalks.spots.set(k, [spot]);
    }
  });
  // through to the next chunk's, where both come to the same place on the edge between them
  const mine: Held['gates'] = w.gates.map((g) => {
    const [x, z] = w.routes[g.route].pts[g.vertex];
    return { id: ids[g.route], vertex: g.vertex, x, z };
  });
  for (const g of mine)
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const o of gates.get(cellKey(Math.floor(g.x / 3) + a, Math.floor(g.z / 3) + b)) ?? []) {
          if (Math.hypot(o.x - g.x, o.z - g.z) > TOUCH) continue;
          cityWalks.routes[g.id].joins[g.vertex].push({ route: o.id, vertex: o.vertex });
          cityWalks.routes[o.id].joins[o.vertex].push({ route: g.id, vertex: g.vertex });
        }
  for (const g of mine) {
    const list = gates.get(gateCell(g.x, g.z));
    if (list) list.push(g);
    else gates.set(gateCell(g.x, g.z), [g]);
  }
  held.set(key, { chunk, is: { ids, gates: mine } });
  cityWalks.version++;
}

/** …and out again */
export function dropWalks(key: string) {
  const h = held.get(key);
  if (!h) return;
  held.delete(key);
  const gone = new Set(h.is.ids);
  for (const id of h.is.ids) delete cityWalks.routes[id];
  for (const [k, list] of cityWalks.spots) {
    const left = list.filter((s) => !gone.has(s.route));
    if (left.length === list.length) continue;
    if (left.length) cityWalks.spots.set(k, left);
    else cityWalks.spots.delete(k);
  }
  for (const g of h.is.gates) {
    const k = gateCell(g.x, g.z);
    const left = (gates.get(k) ?? []).filter((o) => o !== g);
    if (left.length) gates.set(k, left);
    else gates.delete(k);
    // (nobody next door walks on into what isn't there)
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const o of gates.get(cellKey(Math.floor(g.x / 3) + a, Math.floor(g.z / 3) + b)) ?? []) {
          const r = cityWalks.routes[o.id];
          if (r) r.joins[o.vertex] = r.joins[o.vertex].filter((j) => !gone.has(j.route));
        }
  }
  cityWalks.version++;
}

export function resetWalks() {
  tracingNow = null;
  patience = 0;
  for (const key of [...held.keys()]) dropWalks(key);
}

/** Keep the walks round (x, z) in, the nearest first: called every frame, and
    `steps` of the work done each time, or as many as there's time for (ms) */
export function keepWalks(x: number, z: number, steps = 6, time = 2.5) {
  const from = performance.now();
  for (const [key, h] of held) {
    // (a chunk that's been let go of and come back is another)
    const now = outskirts.chunks.get(key);
    if (now === h.chunk && Math.hypot(h.chunk.x0 + h.chunk.size / 2 - x, h.chunk.z0 + h.chunk.size / 2 - z) < OUT) continue;
    dropWalks(key);
  }
  // (the chunk that was being worked on has gone)
  if (tracingNow && outskirts.chunks.get(tracingNow.key) !== tracingNow.chunk) tracingNow = null;
  for (let left = steps; left > 0 && (left === steps || performance.now() - from < time); left--) {
    if (!tracingNow) {
      const wanted = chunksNear(x, z, IN).filter((k) => !held.has(k) && outskirts.chunks.has(k));
      // (its neighbours' walls and streets count along its edges: they're given a moment to come in)
      const key = wanted.find(surrounded) ?? (wanted.length && ++patience > PATIENCE ? wanted[0] : undefined);
      if (!key) return;
      patience = 0;
      const chunk = outskirts.chunks.get(key)!;
      tracingNow = { key, chunk, work: tracing(chunk) };
    }
    const at = tracingNow.work.next();
    if (!at.done) continue;
    addWalks(tracingNow.key, tracingNow.chunk, at.value);
    tracingNow = null;
    return;
  }
}
const PATIENCE = 60;
let patience = 0;
const surrounded = (key: string) => {
  const c = outskirts.chunks.get(key)!;
  const [world, at] = key.split('/');
  const [i, j] = at.split('_').map(Number);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (c.world.has(i + a, j + b) && !outskirts.chunks.has(`${world}/${i + a}_${j + b}`)) return false;
  return true;
};
/** The chunk that's part way through being worked out */
let tracingNow: { key: string; chunk: Chunk; work: ReturnType<typeof tracing> } | null = null;

/** What's under somebody's feet at (x, z), about as high up as `y`: the pavement, a deck, or a pier with the water under it */
export function underfoot(x: number, z: number, y: number, route: CityRoute | undefined): number {
  if (!route?.pier) return floorAt(x, z, y + 0.6).y;
  const at = standAt(x, z, y + 0.6).y;
  // (between one deck and the next there's a crack, and the bay's bed at the bottom of it)
  const sea = worldAt(x, z)?.sea;
  return sea !== null && sea !== undefined && at < sea + 0.4 ? standAt(x, z).y : at;
}

/** The chunks whose walks are in */
export const walkedChunks = (): Chunk[] => [...held.values()].map((h) => h.chunk);
