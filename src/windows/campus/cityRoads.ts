/* cityRoads — a city's streets as a network to drive (cityTraffic.ts), made
   from each chunk's own streets as it comes in and gone again with it, as
   its pavements are for the people (cityWalks.ts).

   A street's lanes are where its paint has them (materials.ts), inside the
   cars parked along it (bayProps.ts) and clear of any tracks down it: where
   the cable cars take up the whole of a street, nobody else drives along it.
   One-way streets go the way the map says. Streets meet at the points they
   share, which are the same in the next chunk: that's how the two join up.

   A street comes in pieces: the map cuts it where its name changes, and at
   the edge of every chunk. They're sewn back into one as they come in (and
   unpicked as they go), so that whoever's driving down it sees the corner
   coming. Somebody on a street that's been sewn up differently is told where
   on the new one they are (`followOn`).

   Where three ways or more come together is a junction: with lights where
   two big streets cross (the same ones that have signals on the corners),
   or stop signs. Those of a divided street's two halves work as one. */

import { pathsOf } from './cityWalks';
import { laid } from './bayProps';
import { chunksNear, outskirts, type Chunk } from './outskirts';
import { pointOn, type Route, type Spot } from './routes';

/** Streets narrower than this, half across, are alleys: only driven if they're one-way */
const ALLEY = 2.6;
/** A car parked at the kerb takes this much of the street's side (m), on streets as wide as this, half across */
const PARKED = 2.15;
const [PARK_FROM, PARK_TO] = [4.3, 13];
/** How far a lane's middle has to be from a track's for a car to clear a cable car on it (m) */
const TRACK_ROOM = 2.35;
/** Side acceleration in a bend that's comfortable (m/s²), and the slowest anybody takes one */
const SWAY = 2.4;
const CRAWL = 1.9;

/** Somewhere streets come together (a place two chunks share is one place) */
export type Place = {
  key: string;
  x: number;
  z: number;
  /** the streets through it, and which of their points it is */
  at: { route: number; vertex: number }[];
  /** the ways off it; `reach`: how far the streets across each one's way spread from the middle */
  legs: Leg[];
  /** set once it's asked for (see `junctionOf`) */
  junction: Junction | null | undefined;
};
export type Leg = { route: number; vertex: number; dir: 1 | -1; /** the way off, from the place */ ux: number; uz: number; half: number; /** may be driven away along; toward */ out: boolean; in: boolean; reach: number; /** the widest street across it */ across: number };
export type Junction = { key: string; x: number; z: number; lights: boolean; /** which way its first green runs */ ux: number; uz: number; /** 0…1 */ offset: number; members: Place[] };

/** A stretch of street as its chunk has it */
type Piece = { chunk: string; bay: boolean; bridge: boolean; half: number; one: boolean; pts: [number, number][]; ys: number[]; len: number; lanes: number[]; back: number[]; /** the street it's been made part of */ street: number };
/** …and where it is in that: from so far along it, and whether it runs the other way there */
type Part = { piece: Piece; at: number; flip: boolean };

export type RoadRoute = Route & {
  parts: Part[];
  one: boolean;
  /** across it at each point, to the right of the way it runs (mitred: a lane keeps its width round a bend) */
  side: [number, number][];
  /** the road's height at each point */
  ys: number[];
  /** its lanes, metres right of its middle as you drive: along it, and back (none, if it's one-way) */
  lanes: number[];
  back: number[];
  /** how fast each point can be taken (m/s), and the whole of it */
  bend: number[];
  limit: number;
  /** how much traffic belongs on it, beside others (0: none) */
  want: number;
  places: (Place | null)[];
};

export const cityRoads: { routes: RoadRoute[]; spots: Map<string, Spot[]>; places: Map<string, Place>; version: number } = { routes: [], spots: new Map(), places: new Map(), version: 0 };
let nextRoute = 0;
const held = new Map<string, { chunk: Chunk; pieces: Piece[]; laid: boolean }>();
/** the pieces through each point */
const pieceAt = new Map<string, { piece: Piece; vertex: number }[]>();
/** what streets that are gone were made of */
const past = new Map<number, Part[]>();
const SPACING = 12;
const SPOT_CELL = 60;

/** The lanes of a street `half` across each side, for one way along it, inside what's parked there */
export function lanesOf(half: number, one: boolean, parked: boolean): number[] {
  if (one) {
    const n = Math.max(1, Math.floor((half * 2 - 0.8) / 3.5 + 0.5));
    const w = (half * 2 - 0.8) / n;
    const all = Array.from({ length: n }, (_, k) => -half + 0.4 + (k + 0.5) * w);
    if (!parked) return all;
    return n > 2 ? all.slice(1, -1) : [0];
  }
  if (!parked) return half >= 6 ? [half / 4, half * 0.75] : [half / 2];
  if (half < 6) return [Math.max(1.05, (half - PARKED) / 2)];
  return half - PARKED - half / 2 > 2.5 ? [half / 4, (half * 1.5 - PARKED) / 2] : [half / 4];
}

/** …and of those, the ones clear of the tracks (`rails`: how far right of the middle each runs); or squeezed up beside the parked cars, if that's clear of them */
export function clearOfTracks(lanes: number[], half: number, parked: boolean, rails: number[]): number[] {
  const ok = (o: number) => rails.every((r) => Math.abs(r - o) >= TRACK_ROOM);
  const left = lanes.filter(ok);
  if (left.length || !lanes.length) return left;
  const by = half - (parked ? PARKED + 1.35 : 1.5);
  return by > 0 && ok(by) ? [by] : [];
}

/** How far to the right of a street its tracks run, where any run along it */
function tracksAlong(pts: [number, number][], half: number, rails: [number, number][][]): number[] {
  const found = new Map<number, { sum: number; n: number }>();
  let steps = 0;
  for (let i = 1; i < pts.length; i++) {
    const [[ax, az], [bx, bz]] = [pts[i - 1], pts[i]];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const n = Math.max(1, Math.round(len / 6));
    for (let k = 0; k < n; k++) {
      steps++;
      const [x, z] = [ax + (bx - ax) * ((k + 0.5) / n), az + (bz - az) * ((k + 0.5) / n)];
      for (const line of rails)
        for (let j = 1; j < line.length; j++) {
          const [[px, pz], [qx, qz]] = [line[j - 1], line[j]];
          if (Math.min(px, qx) > x + half + 2 || Math.max(px, qx) < x - half - 2 || Math.min(pz, qz) > z + half + 2 || Math.max(pz, qz) < z - half - 2) continue;
          const l = Math.hypot(qx - px, qz - pz) || 1;
          const [vx, vz] = [(qx - px) / l, (qz - pz) / l];
          if (Math.abs(vx * ux + vz * uz) < 0.94) continue;
          const t = (x - px) * vx + (z - pz) * vz;
          if (t < 0 || t > l) continue;
          const off = (px + vx * t - x) * -uz + (pz + vz * t - z) * ux;
          if (Math.abs(off) > half + 1) continue;
          const at = Math.round(off);
          const f = found.get(at) ?? { sum: 0, n: 0 };
          f.sum += off;
          f.n++;
          found.set(at, f);
        }
    }
  }
  return [...found.values()].filter((f) => f.n > Math.max(1, steps * 0.12)).map((f) => f.sum / f.n);
}

const keyOf = (x: number, z: number) => `${Math.round(x * 10)},${Math.round(z * 10)}`;

/** Work out a chunk's roads */
export function roadsOf(chunk: Chunk): Piece[] {
  const out: Piece[] = [];
  const rails = chunk.rails.filter((r) => r.kind === 'tram' && r.line.length > 1).map((r) => r.line);
  const bay = !!chunk.world.def.bay;
  for (const path of pathsOf(chunk.strips)) {
    const s = path[0];
    if (!s.road) continue;
    const one = !!s.one;
    if (s.half < ALLEY && !(one && bay)) continue;
    const strips = path.filter((q) => Math.hypot(q.bx - q.ax, q.bz - q.az) > 0.02);
    if (!strips.length) continue;
    const pts: [number, number][] = [[strips[0].ax, strips[0].az], ...strips.map((q): [number, number] => [q.bx, q.bz])];
    const len = pts.reduce((l, q, i) => (i ? l + Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0), 0);
    if (len < 0.3) continue;
    const parked = bay && !s.bridge && s.half >= PARK_FROM && s.half < PARK_TO;
    const tracks = rails.length ? tracksAlong(pts, s.half, rails) : [];
    out.push({
      chunk: chunk.key,
      bay,
      bridge: s.bridge,
      half: s.half,
      one,
      pts,
      ys: [strips[0].ya, ...strips.map((q) => q.yb)],
      len,
      lanes: clearOfTracks(lanesOf(s.half, one, parked), s.half, parked, tracks),
      back: one ? [] : clearOfTracks(lanesOf(s.half, false, parked), s.half, parked, tracks.map((r) => -r)),
      street: -1,
    });
  }
  return out;
}

/** One street of its pieces, end to end */
function sew(line: { piece: Piece; flip: boolean }[]): RoadRoute {
  const pts: [number, number][] = [];
  const ys: number[] = [];
  const parts: Part[] = [];
  const cum: number[] = [];
  for (const { piece, flip } of line) {
    const [qs, hs] = flip ? [[...piece.pts].reverse(), [...piece.ys].reverse()] : [piece.pts, piece.ys];
    parts.push({ piece, at: cum.length ? cum[cum.length - 1] : 0, flip });
    qs.forEach((q, i) => {
      if (!pts.length) cum.push(0);
      else if (i) cum.push(cum[cum.length - 1] + Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]));
      else return;
      pts.push(q);
      ys.push(hs[i]);
    });
  }
  // across it at each point: square to it at the ends, mitred between
  const square = (i: number, k: number): [number, number] => {
    const [dx, dz] = [pts[k][0] - pts[i][0], pts[k][1] - pts[i][1]];
    const l = Math.hypot(dx, dz) || 1;
    return [-dz / l, dx / l];
  };
  const side = pts.map((_, i): [number, number] => {
    if (!i) return square(0, 1);
    const a = square(i - 1, i);
    if (i === pts.length - 1) return a;
    const b = square(i, i + 1);
    const [mx, mz] = [a[0] + b[0], a[1] + b[1]];
    const l = Math.hypot(mx, mz) || 1;
    const k = 1 / Math.max(0.6, (mx * a[0] + mz * a[1]) / l) / l;
    return [mx * k, mz * k];
  });
  // (as wide as most of it is; with a lane only where every piece has one)
  const main = line.reduce((a, b) => (b.piece.len > a.piece.len ? b : a));
  const open = (dir: 1 | -1) => line.every(({ piece, flip }) => (dir > 0 !== flip ? piece.lanes : piece.back).length > 0);
  const [on, back] = main.flip ? [main.piece.back, main.piece.lanes] : [main.piece.lanes, main.piece.back];
  // (up the outside, if any of it has tracks)
  const most = (dir: 1 | -1, all: number[]) => line.reduce((l, { piece, flip }) => { const q = dir > 0 !== flip ? piece.lanes : piece.back; return q.length < l.length || (q.length === 1 && l.length === 1 && q[0] > l[0]) ? q : l; }, all);
  const { half, one, bridge } = main.piece;
  const lanes = open(1) ? most(1, on) : [];
  const other = open(-1) ? most(-1, back) : [];
  const len = cum[cum.length - 1];
  const bend = bendsOf(pts, cum);
  // (the crookedest street in the world: everybody wants to drive down that)
  const crooked = half < ALLEY && bend.filter((v) => v < 4).length > 8;
  return {
    pts,
    cum,
    len,
    half,
    bridge,
    joins: [],
    parts,
    one,
    side,
    ys,
    lanes,
    back: other,
    bend,
    // (a wide one-way deck is a freeway; a lane is a lane)
    limit: bridge && one && half >= 5.5 ? 23 : half < ALLEY ? 5 : half < 4.3 ? 7.5 : half < 6 ? 9.5 : half < 8 ? 11.5 : 13,
    want: !lanes.length && !other.length ? 0 : crooked ? 0.9 : half < ALLEY ? 0.05 : half < 4.3 ? 0.12 : half < 5.6 ? 0.2 : half < 6.2 ? 0.3 : half < 6.9 ? 0.45 : half < 8 ? 0.75 : 1.1,
    places: [],
  };
}

/** How fast each point of a line can be taken: by how much it turns in the few metres either side */
function bendsOf(pts: [number, number][], cum: number[]): number[] {
  const turn = pts.map((p, i) => {
    if (!i || i === pts.length - 1) return 0;
    const [ax, az] = [p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]];
    const [bx, bz] = [pts[i + 1][0] - p[0], pts[i + 1][1] - p[1]];
    return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  });
  return pts.map((_, i) => {
    let sum = 0;
    for (let k = i; k >= 0 && cum[i] - cum[k] < 5; k--) sum += turn[k];
    for (let k = i + 1; k < pts.length && cum[k] - cum[i] < 5; k++) sum += turn[k];
    const t = Math.abs(sum);
    return t < 0.06 ? Infinity : Math.max(CRAWL, Math.sqrt((SWAY * 9) / t));
  });
}

/** What leads off a place, once everything through it is in */
function legsOf(p: Place): Leg[] {
  const legs: Leg[] = [];
  for (const { route, vertex } of p.at) {
    const r = cityRoads.routes[route];
    for (const dir of [1, -1] as const) {
      if (vertex + dir < 0 || vertex + dir >= r.pts.length) continue;
      // (the way it's going a few metres off, whatever the first of them do)
      let v = vertex + dir;
      while (v + dir >= 0 && v + dir < r.pts.length && Math.abs(r.cum[v] - r.cum[vertex]) < 7) v += dir;
      const [dx, dz] = [r.pts[v][0] - p.x, r.pts[v][1] - p.z];
      const l = Math.hypot(dx, dz) || 1;
      const out = (dir > 0 ? r.lanes : r.back).length > 0;
      const back = (dir > 0 ? r.back : r.lanes).length > 0;
      legs.push({ route, vertex, dir, ux: dx / l, uz: dz / l, half: r.half, out, in: back, reach: 0, across: 0 });
    }
  }
  for (const a of legs) {
    for (const b of legs) if (b !== a && Math.abs(a.ux * b.ux + a.uz * b.uz) < 0.85) a.across = Math.max(a.across, b.half);
    a.reach = a.across ? a.across + 0.8 : 0;
  }
  return legs;
}

/** The piece that carries on from one end of another (its first point, or its last), if that's all that happens there */
function onFrom(p: Piece, last: boolean): { piece: Piece; vertex: number } | null {
  const v = last ? p.pts.length - 1 : 0;
  const at = pieceAt.get(keyOf(...p.pts[v]))!;
  if (at.length !== 2) return null;
  const o = at[0].piece === p ? at[1] : at[0];
  const q = o.piece;
  if (q === p || (o.vertex !== 0 && o.vertex !== q.pts.length - 1)) return null;
  if (q.one !== p.one || q.bridge !== p.bridge || Math.abs(q.half - p.half) > 1.3) return null;
  // (one-way, the one has to run on into the other)
  if (p.one && (o.vertex === 0) !== last) return null;
  return o;
}

/** The whole street a piece is of */
function streetOf(p: Piece): { piece: Piece; flip: boolean }[] {
  const line = [{ piece: p, flip: false }];
  const seen = new Set([p]);
  for (const forward of [true, false])
    for (;;) {
      const end = forward ? line[line.length - 1] : line[0];
      const next = onFrom(end.piece, forward !== end.flip);
      if (!next || seen.has(next.piece) || line.length > 60) break;
      seen.add(next.piece);
      // (met at its first point going forward, it runs the same way; and the other way about)
      const part = { piece: next.piece, flip: (next.vertex === 0) !== forward };
      if (forward) line.push(part);
      else line.unshift(part);
    }
  return line;
}

const unsettled = new Set<string>();
/** Whatever a chunk coming or going has changed, put right */
function settle() {
  for (const key of unsettled) {
    const p = cityRoads.places.get(key);
    if (!p) continue;
    p.legs = legsOf(p);
    for (const { route, vertex } of p.at) {
      const r = cityRoads.routes[route];
      r.joins[vertex] = p.at.filter((o) => o.route !== route);
      r.places[vertex] = p.at.length > 1 || p.legs.length > 2 ? p : null;
    }
    // (junctions near it are looked at again: two halves of one may have just come together)
    p.junction = undefined;
    for (const o of placesNear(p.x, p.z, TOGETHER + 4)) for (const m of o.junction?.members ?? [o]) m.junction = undefined;
  }
  unsettled.clear();
  cityRoads.version++;
}

function putUp(line: { piece: Piece; flip: boolean }[]) {
  const id = nextRoute++;
  const r = sew(line);
  cityRoads.routes[id] = r;
  for (const { piece } of line) piece.street = id;
  r.joins = r.pts.map(() => []);
  r.places = r.pts.map(() => null);
  r.pts.forEach(([x, z], vertex) => {
    const k = keyOf(x, z);
    let p = cityRoads.places.get(k);
    if (!p) {
      cityRoads.places.set(k, (p = { key: k, x, z, at: [], legs: [], junction: undefined }));
      file(p);
    }
    p.at.push({ route: id, vertex });
    if (p.at.length > 1) unsettled.add(k);
  });
  if (!r.want || r.len < 14) return;
  for (let d = Math.min(SPACING / 2, r.len / 2); d < r.len; d += SPACING) {
    const q = pointOn(r, d);
    const k = `${Math.floor(q.x / SPOT_CELL)},${Math.floor(q.z / SPOT_CELL)}`;
    const spot = { route: id, d, x: q.x, z: q.z };
    const list = cityRoads.spots.get(k);
    if (list) list.push(spot);
    else cityRoads.spots.set(k, [spot]);
  }
}

function takeDown(id: number) {
  const r = cityRoads.routes[id];
  if (!r) return;
  delete cityRoads.routes[id];
  past.set(id, r.parts);
  if (past.size > 600) past.delete(past.keys().next().value!);
  const cells = new Set<string>();
  for (const [x, z] of r.pts) {
    const k = keyOf(x, z);
    const p = cityRoads.places.get(k);
    if (!p) continue;
    p.at = p.at.filter((a) => a.route !== id);
    if (p.at.length) unsettled.add(k);
    else {
      cityRoads.places.delete(k);
      unfile(p);
    }
  }
  for (let d = Math.min(SPACING / 2, r.len / 2); d < r.len; d += SPACING) {
    const q = pointOn(r, d);
    cells.add(`${Math.floor(q.x / SPOT_CELL)},${Math.floor(q.z / SPOT_CELL)}`);
  }
  for (const k of cells) {
    const left = (cityRoads.spots.get(k) ?? []).filter((s) => s.route !== id);
    if (left.length) cityRoads.spots.set(k, left);
    else cityRoads.spots.delete(k);
  }
}

/** Sew up the streets of some pieces again: `loose` ones, and all of whatever they were in */
function resew(loose: Set<Piece>) {
  const all = new Set(loose);
  for (const p of loose) for (const { piece } of cityRoads.routes[p.street]?.parts ?? []) all.add(piece);
  for (const p of all) takeDown(p.street);
  const done = new Set<Piece>();
  for (const p of all) {
    if (done.has(p) || !held.has(p.chunk)) continue;
    const line = streetOf(p);
    // (what it runs on into may be part of a street that isn't being looked at: that comes too)
    for (const { piece } of line) {
      if (cityRoads.routes[piece.street]) takeDown(piece.street);
      done.add(piece);
    }
    putUp(line);
  }
  settle();
}

export function addRoads(key: string, chunk: Chunk, pieces: Piece[]) {
  held.set(key, { chunk, pieces, laid: laid.has(key) });
  const loose = new Set(pieces);
  for (const piece of pieces)
    piece.pts.forEach(([x, z], vertex) => {
      const k = keyOf(x, z);
      const at = pieceAt.get(k);
      if (!at) pieceAt.set(k, [{ piece, vertex }]);
      else {
        // (what was sewn together here has somebody else at the seam now)
        for (const o of at) loose.add(o.piece);
        at.push({ piece, vertex });
      }
    });
  resew(loose);
}

export function dropRoads(key: string) {
  const h = held.get(key);
  if (!h) return;
  held.delete(key);
  const loose = new Set(h.pieces);
  for (const piece of h.pieces)
    for (const [x, z] of piece.pts) {
      const k = keyOf(x, z);
      const left = (pieceAt.get(k) ?? []).filter((o) => o.piece.chunk !== key);
      if (left.length) pieceAt.set(k, left);
      else pieceAt.delete(k);
      for (const o of left) loose.add(o.piece);
    }
  resew(loose);
}

export function resetRoads() {
  for (const h of held.values()) for (const p of h.pieces) p.street = -1;
  held.clear();
  pieceAt.clear();
  past.clear();
  cityRoads.spots.clear();
  cityRoads.places.clear();
  placeCells.clear();
  unsettled.clear();
  // (never the same number twice: somebody may still be on one)
  cityRoads.routes = [];
  cityRoads.version++;
}

/** Where somebody so far along a street that's been sewn up differently since is now, or null if it's gone */
export function followOn(route: number, d: number, dir: 1 | -1): { route: number; d: number; dir: 1 | -1 } | null {
  for (let guard = 0; guard < 40; guard++) {
    if (cityRoads.routes[route]) return { route, d, dir };
    const parts = past.get(route);
    if (!parts) return null;
    const was = parts.reduce((a, b) => (b.at <= d ? b : a));
    const { piece, flip, at } = was;
    if (!held.has(piece.chunk) || !cityRoads.routes[piece.street]) return null;
    const into = Math.min(piece.len, Math.max(0, d - at));
    const mine = flip ? piece.len - into : into;
    const now = cityRoads.routes[piece.street].parts.find((q) => q.piece === piece)!;
    return { route: piece.street, d: now.at + (now.flip ? piece.len - mine : mine), dir: now.flip === flip ? dir : dir > 0 ? -1 : 1 };
  }
  return null;
}

/** How near a chunk's edge has to be for its roads to be in, and how far its middle for them to go (m) */
const IN = 430;
const OUT = 700;
/** Keep the roads round (x, z) in: a chunk's worth a call, the nearest first */
export function keepRoads(x: number, z: number) {
  for (const [key, h] of held) {
    if (outskirts.chunks.get(key) !== h.chunk || Math.hypot(h.chunk.x0 + h.chunk.size / 2 - x, h.chunk.z0 + h.chunk.size / 2 - z) > OUT) dropRoads(key);
    // (its signals have gone up, or come down with the rest of its street: see which corners have them)
    else if (h.laid !== laid.has(key)) {
      h.laid = !h.laid;
      for (const { street } of h.pieces) for (const p of cityRoads.routes[street]?.places ?? []) if (p) for (const m of p.junction?.members ?? [p]) m.junction = undefined;
    }
  }
  for (const key of chunksNear(x, z, IN)) {
    if (held.has(key)) continue;
    const chunk = outskirts.chunks.get(key);
    if (!chunk) continue;
    addRoads(key, chunk, roadsOf(chunk));
    return;
  }
}

/* --- Junctions ------------------------------------------------------------------------------- */

const placeCells = new Map<string, Set<Place>>();
const CELL = 32;
const file = (p: Place) => {
  const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
  const set = placeCells.get(k);
  if (set) set.add(p);
  else placeCells.set(k, new Set([p]));
};
const unfile = (p: Place) => {
  const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
  const set = placeCells.get(k);
  set?.delete(p);
  if (set && !set.size) placeCells.delete(k);
};
/** The junctions' places within `r` of somewhere */
export function placesNear(x: number, z: number, r: number): Place[] {
  const out: Place[] = [];
  for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
    for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) for (const p of placeCells.get(`${i},${j}`) ?? []) if (p.legs.length > 2 && Math.hypot(p.x - x, p.z - z) <= r) out.push(p);
  return out;
}

/** Two halves of a divided street, crossed: this near, one set of lights does for both (m) */
const TOGETHER = 27;
/** …and two corners this near are one, lights or no lights: there's nowhere between them to wait (m) */
const NEXT_TO = 17;
/** Two streets as wide as this between them have lights where they cross (half of each: bayProps.ts puts the signals up by the same rule) */
const LIGHTS = 13.4;

const crossing = (p: Place) => p.legs.some((l) => l.across > 0);
function litHere(p: Place): boolean {
  if (p.legs.some((l) => l.across > 3.6 && l.half + l.across > LIGHTS && l.half < 12)) return true;
  const reach = Math.max(...p.legs.map((l) => l.half));
  // (downtown they're at every corner: there's one up here)
  for (const { piece } of pieceAt.get(p.key) ?? []) {
    const things = laid.get(piece.chunk);
    if (things?.signal.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < reach * 1.5 + 6)) return true;
  }
  return false;
}
const share = (key: string) => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/** The junction a place is (part of), or null where streets only run on, or come together side by side */
export function junctionOf(p: Place): Junction | null {
  if (p.junction !== undefined) return p.junction;
  if (p.legs.length < 3 || !crossing(p)) return (p.junction = null);
  const lights = litHere(p);
  const members = [p];
  for (let i = 0; i < members.length && members.length < 9; i++)
    for (const o of placesNear(members[i].x, members[i].z, TOGETHER)) {
      if (members.includes(o) || !crossing(o)) continue;
      const near = members[i];
      if (!(lights && litHere(o)) && Math.hypot(o.x - near.x, o.z - near.z) > NEXT_TO) continue;
      // (a street straight from the one to the other)
      if (near.at.some((a) => o.at.some((b) => a.route === b.route && Math.abs(cityRoads.routes[a.route].cum[a.vertex] - cityRoads.routes[a.route].cum[b.vertex]) < TOGETHER + 4))) members.push(o);
    }
  const first = members.reduce((a, b) => (a.key < b.key ? a : b));
  const main = members.flatMap((m) => m.legs).reduce((a, b) => (b.half > a.half + 0.01 ? b : a));
  const j: Junction = { key: first.key, x: members.reduce((a, m) => a + m.x, 0) / members.length, z: members.reduce((a, m) => a + m.z, 0) / members.length, lights: members.some(litHere), ux: main.ux, uz: main.uz, offset: share(first.key), members };
  for (const m of members) m.junction = j;
  return j;
}

/* --- Lights ---------------------------------------------------------------------------------- */

export type Light = 'green' | 'amber' | 'red';
const AMBER = 3;
const ALL_RED = 1.6;
/** Seconds of green for the main street, and for the one across it */
const GREENS = [15, 12];
const ROUND = GREENS[0] + GREENS[1] + 2 * (AMBER + ALL_RED);

/** What the lights show somebody coming to a junction going (ux, uz), and for how much longer (s) */
export function lightAt(j: Junction, ux: number, uz: number, time: number): { light: Light; left: number } {
  const main = Math.abs(ux * j.ux + uz * j.uz) > 0.7071;
  let t = (time + j.offset * ROUND) % ROUND;
  if (t < 0) t += ROUND;
  const start = main ? 0 : GREENS[0] + AMBER + ALL_RED;
  const green = GREENS[main ? 0 : 1];
  t = (t - start + ROUND) % ROUND;
  if (t < green) return { light: 'green', left: green - t };
  if (t < green + AMBER) return { light: 'amber', left: green + AMBER - t };
  return { light: 'red', left: ROUND - t };
}

/** For somebody on foot about to cross at (x, z) going (ux, uz): whether there's time to, or null where there are no lights */
export function walkSign(x: number, z: number, ux: number, uz: number, time: number, far = 24): boolean | null {
  let best: Junction | null = null;
  let near = far;
  for (const p of placesNear(x, z, far)) {
    const j = junctionOf(p);
    const d = Math.hypot(p.x - x, p.z - z);
    if (j?.lights && d < near) [best, near] = [j, d];
  }
  if (!best) return null;
  const { light, left } = lightAt(best, ux, uz, time);
  return light === 'green' && left > 5;
}
