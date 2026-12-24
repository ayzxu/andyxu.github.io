/* cityTraffic — driving in a city (cityRoads.ts has its streets): the same
   cars as the campus's traffic (trafficSim.ts), which are brought to
   wherever you are, but with a town's rules to drive by. They keep to their
   lanes and to one-way streets the right way; stop for red lights and at
   stop signs, and take turns there; wait behind the line till there's room
   on the far side and nobody's crossing their way; give way to whoever's
   coming before turning left; and keep clear of the cable cars.

   How one gets across a place where streets meet is worked out as it comes
   to it: which way it'll go, and the curve from its lane into the next one
   (a Move). Two whose curves come within a car of each other don't cross at
   the same time. */

import { CAR_LINES, carAt as tramAt, type CarAt } from './bayCars';
import { outInTown } from './cityCrowd';
import { cityRoads, followOn, junctionOf, keepRoads, lightAt, resetRoads, type Junction, type Leg, type Place, type RoadRoute } from './cityRoads';
import { WORLDS } from './outskirts';
import type { Point, Spot } from './routes';
import { sim } from './sim';
import { BUS, CAR_TYPES, SPORTS, cars, forPeople, freshCar, newCar, pickType, sit, type Car, type Hazard } from './trafficSim';
import { floorAt, groundAt } from './world';

type P2 = [number, number];
/** Across a place: from a lane into the next, along a curve */
export type Move = {
  place: Place;
  junction: Junction | null;
  /** where along the street it's on the place is, and where it leaves it; and where along the next (`to`) it comes in */
  here: number;
  from: number;
  to: Leg;
  at: number;
  lane: number;
  pts: P2[];
  cum: number[];
  len: number;
  /** how sharply it turns (rad, + to the right), and how fast that can be done (m/s) */
  turn: number;
  pace: number;
  /** the way it comes in to the place, and how far from its middle the front of a car waits */
  ux: number;
  uz: number;
  line: number;
  /** has to stop first, whatever's coming */
  sign: boolean;
  /** the road's height at either end of it */
  y0: number;
  y1: number;
  /** and where the same junction goes on (the other half of a divided street, a corner a few steps on): how it gets over that */
  then: Move | null;
};
/** What a way across starts from: a car, or a car as it'll be */
type From = { type: number; route: number; dir: 1 | -1; lane: number; d: number };

/** What a car driving in a city has on its mind */
export type InTown = {
  /** the way it'll take at the place coming up, once it's near enough to choose; and whether it has the go-ahead */
  move: Move | null;
  go: boolean;
  /** on its way across (metres along the move's curve), or not (−1) */
  on: number;
  /** the junctions it's in, or has the go-ahead for (by their keys), and how far it's gone since it got across each (−1: not yet) */
  boxes: { key: string; since: number }[];
  /** at a stop sign: when it had stopped (0: hasn't yet) */
  halted: number;
  /** seconds held up by no light and nobody on foot */
  stuck: number;
  /** past the line, and part way over a junction that's in more than one piece */
  over: boolean;
  /** nowhere to go from here: out of the way when nobody's looking */
  lost: boolean;
  /** how far off the street's own height it is where it's driving (felt for now and then, far off) */
  lift: number;
  /** what it does for a living */
  trade: Trade;
};
export type Trade = 'taxi' | 'robot' | 'muni' | null;

/** Comfortable braking (m/s²) */
const EASY = 2.3;
/** How far short of the edge of the street across a car's front stops: behind the line, that's behind the crossing (bayStreets.ts) */
const BEHIND = 5.3;
/** A lane's middle this near another's path is in its way (m) */
const APART = 2.35;
const share = Math.random;

const freshTown = (trade: Trade): InTown => ({ move: null, go: false, on: -1, boxes: [], halted: 0, stuck: 0, over: false, lost: false, lift: 0, trade });

/* --- Where a lane runs ------------------------------------------------------------------------- */

/** So far along a street, in a lane going `dir` along it: where, and which way the street runs there */
export function lanePoint(r: RoadRoute, d: number, dir: 1 | -1, lane: number, out: Point): Point {
  const at = Math.min(r.len, Math.max(0, d));
  let [lo, hi] = [0, r.cum.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (r.cum[mid] <= at) lo = mid;
    else hi = mid;
  }
  const seg = r.cum[hi] - r.cum[lo] || 1;
  const t = (at - r.cum[lo]) / seg;
  const [[ax, az], [bx, bz], [mx, mz], [nx, nz]] = [r.pts[lo], r.pts[hi], r.side[lo], r.side[hi]];
  const o = lane * dir;
  out.x = ax + (bx - ax) * t + (mx + (nx - mx) * t) * o;
  out.z = az + (bz - az) * t + (mz + (nz - mz) * t) * o;
  out.ux = (bx - ax) / seg;
  out.uz = (bz - az) / seg;
  out.seg = lo;
  return out;
}
/** The road's own height so far along it */
const heightAt = (r: RoadRoute, d: number) => {
  let i = 1;
  while (i < r.cum.length - 1 && r.cum[i] < d) i++;
  const t = Math.min(1, Math.max(0, (d - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1)));
  return r.ys[i - 1] + (r.ys[i] - r.ys[i - 1]) * t;
};

const p: Point = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 };
const q: Point = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 };

/** Where a car driving in town should be */
export function laneTarget(c: Car, out: Point): Point {
  const r = cityRoads.routes[c.route];
  if (!r) return Object.assign(out, { x: c.x, z: c.z, ux: Math.sin(c.yaw), uz: Math.cos(c.yaw) });
  // (pulled over, its near side to whatever's at the kerb)
  return lanePoint(r, c.d, c.dir, c.lane + c.shy * 0.55, out);
}
/** Back on its way after a knock: nudged on along its lane, but not over a junction */
export function nudge(c: Car, dist: number) {
  const r = cityRoads.routes[c.route];
  if (!r) return;
  const at = nextPlace(r, c.d, c.dir);
  c.d = c.dir > 0 ? Math.min(c.d + dist, at ? r.cum[at.vertex] - 1 : r.len) : Math.max(c.d - dist, at ? r.cum[at.vertex] + 1 : 0);
}
/** Knocked off its way: the nearest part of its street to go back to */
export function backToLane(c: Car) {
  const t = c.town!;
  if (t.on >= 0 && t.move) {
    const { to, at, lane } = t.move;
    if (t.on > t.move.len / 2) Object.assign(c, { route: to.route, dir: to.dir, d: at, lane });
  }
  Object.assign(t, freshTown(t.trade));
  const r = cityRoads.routes[c.route];
  if (!r) return;
  let best = Infinity;
  let d = c.d;
  for (let k = Math.max(0, c.d - 40); k <= Math.min(r.len, c.d + 40); k += 1) {
    lanePoint(r, k, c.dir, c.lane, q);
    const off = Math.hypot(q.x - c.x, q.z - c.z);
    if (off < best) [best, d] = [off, k];
  }
  c.d = d;
}

/* --- Across a place ----------------------------------------------------------------------------- */

/** The next place along a street where another meets it, or it ends */
function nextPlace(r: RoadRoute, d: number, dir: 1 | -1): { vertex: number; place: Place | null } | null {
  for (let v = dir > 0 ? 0 : r.pts.length - 1; v >= 0 && v < r.pts.length; v += dir) {
    if ((r.cum[v] - d) * dir <= 0.01) continue;
    const place = r.places[v];
    if (place || v === 0 || v === r.pts.length - 1) return { vertex: v, place };
  }
  return null;
}

/** Whether driving off along a street this way gets you anywhere: not a dead end */
function leadsOn(r: RoadRoute, vertex: number, dir: 1 | -1): boolean {
  for (let v = vertex + dir; v >= 0 && v < r.pts.length; v += dir) {
    const place = r.places[v];
    if (place && place.legs.some((l) => l.out && !(l.route === place.at.find((a) => cityRoads.routes[a.route] === r)?.route && l.dir === -dir))) return true;
    // (cut at the edge of what's in: it goes on from there)
    if ((v === 0 || v === r.pts.length - 1) && !place) return r.pts[v].some((k) => Math.abs(k / 256 - Math.round(k / 256)) < 0.002);
  }
  return false;
}

/** Which way on from a place: mostly straight, and mostly by the bigger streets */
function chooseLeg(c: From, place: Place, vertex: number): Leg | null {
  const r = cityRoads.routes[c.route];
  lanePoint(r, r.cum[vertex] - c.dir * 2, c.dir, 0, q);
  const [ux, uz] = [q.ux * c.dir, q.uz * c.dir];
  let sum = 0;
  const ways: { leg: Leg; w: number }[] = [];
  for (const leg of place.legs) {
    if (!leg.out || (leg.route === c.route && leg.vertex === vertex && leg.dir !== c.dir)) continue;
    const dot = leg.ux * ux + leg.uz * uz;
    if (dot < -0.55) continue;
    const to = cityRoads.routes[leg.route];
    // (a bus goes round no tight corners, and up no small streets)
    if (c.type === BUS && dot < 0.85 && (to.half < 6.2 || r.half < 6.2)) continue;
    const w = (dot > 0.85 ? 3.2 : 1) * (0.08 + to.want) * (leadsOn(to, leg.vertex, leg.dir) ? 1 : 0.0005);
    ways.push({ leg, w });
    sum += w;
  }
  let k = share() * sum;
  for (const { leg, w } of ways) if ((k -= w) <= 0) return leg;
  return ways[0]?.leg ?? null;
}

/** The lane to come out in: the nearest to the kerb turning right, to the middle turning left, or the one it's in */
function laneFor(to: RoadRoute, dir: 1 | -1, turn: number, lane: number): number {
  const lanes = dir > 0 ? to.lanes : to.back;
  if (lanes.length < 2) return lanes[0] ?? 0;
  if (turn > 0.5) return lanes[lanes.length - 1];
  if (turn < -0.5) return lanes[0];
  return lanes.reduce((a, b) => (Math.abs(b - lane) < Math.abs(a - lane) ? b : a));
}

/** How it'll cross the place at a point of the street it's on, taking `to` */
export function moveOver(c: From, vertex: number, place: Place, to: Leg, deep = 0): Move {
  const r = cityRoads.routes[c.route];
  const s = cityRoads.routes[to.route];
  const dir = c.dir;
  const here = r.cum[vertex];
  // the way in, a couple of metres short of it; and out
  lanePoint(r, here - dir * 3, dir, 0, p);
  const [ux, uz] = [p.ux * dir, p.uz * dir];
  lanePoint(s, s.cum[to.vertex] + to.dir * 3, to.dir, 0, p);
  const [vx, vz] = [p.ux * to.dir, p.uz * to.dir];
  const turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
  const lane = laneFor(s, to.dir, turn, c.lane);
  const own = place.legs.find((l) => l.route === c.route && l.vertex === vertex && l.dir === -dir) ?? place.legs[0];
  const reach = own?.reach ?? 0;
  // where the two lanes' middles cross, from the place, along each
  let [before, after] = [Math.min(reach, 5) + 1.5, Math.min(reach, 5) + 1.5];
  const sharp = Math.abs(turn);
  if (sharp > 0.3 && sharp < 2.6) {
    // (right of the way in is (−uz, ux))
    const [ax, az] = [place.x - uz * c.lane, place.z + ux * c.lane];
    const [bx, bz] = [place.x - vz * lane, place.z + vx * lane];
    const det = ux * vz - uz * vx;
    const t = ((bx - ax) * vz - (bz - az) * vx) / det;
    const w = ((bx - ax) * uz - (bz - az) * ux) / det;
    const round = (turn > 0 ? 4.6 : 7) * (c.type === BUS ? 1.9 : 1) * Math.min(1, sharp);
    before = Math.max(0.5, -t + round);
    after = Math.max(0.5, w + round);
  }
  // (no further back than half way to the last place, nor on than half way to the next)
  const back = (dir > 0 ? here : r.len - here) || 1;
  const on = (to.dir > 0 ? s.len - s.cum[to.vertex] : s.cum[to.vertex]) || 1;
  // (nor from behind where it's got to already)
  before = Math.min(before, roomTo(r, vertex, dir > 0 ? -1 : 1, back) * 0.48, Math.max(0.2, (here - c.d) * dir - 0.2));
  after = Math.min(after, roomTo(s, to.vertex, to.dir, on) * 0.48);
  const from = here - dir * before;
  const at = s.cum[to.vertex] + to.dir * after;
  lanePoint(r, from, dir, c.lane, p);
  lanePoint(s, at, to.dir, lane, q);
  const [x0, z0, x3, z3] = [p.x, p.z, q.x, q.z];
  const [hx, hz, kx, kz] = [p.ux * dir, p.uz * dir, q.ux * to.dir, q.uz * to.dir];
  const span = Math.hypot(x3 - x0, z3 - z0);
  let [a, b] = [span / 3, span / 3];
  const det = hx * kz - hz * kx;
  if (Math.abs(det) > 0.25) {
    const t = ((x3 - x0) * kz - (z3 - z0) * kx) / det;
    const w = ((x3 - x0) * hz - (z3 - z0) * hx) / det;
    if (t > 0 && w < 0) [a, b] = [Math.min(t, span) * 0.6, Math.min(-w, span) * 0.6];
  }
  const n = Math.max(3, Math.min(14, Math.ceil(span / 1.4)));
  const pts: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const m = 1 - t;
    const [w0, w1, w2, w3] = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
    pts.push([w0 * x0 + w1 * (x0 + hx * a) + w2 * (x3 - kx * b) + w3 * x3, w0 * z0 + w1 * (z0 + hz * a) + w2 * (z3 - kz * b) + w3 * z3]);
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  const junction = junctionOf(place);
  let then: Move | null = null;
  if (junction && junction.members.length > 1 && deep < 4) {
    const next = nextPlace(s, at, to.dir);
    if (next?.place && Math.abs(s.cum[next.vertex] - s.cum[to.vertex]) < 34 && junctionOf(next.place)?.key === junction.key) {
      const as: From = { type: c.type, route: to.route, dir: to.dir, lane, d: at };
      const on = chooseLeg(as, next.place, next.vertex);
      if (on) then = moveOver(as, next.vertex, next.place, on, deep + 1);
    }
  }
  return { then, place, junction, here, from, to, at, lane, pts, cum, len, turn, pace: sharp < 0.3 ? Infinity : Math.max(2.6, Math.sqrt((2.5 * len) / sharp)), ux, uz, line: reach + (reach ? BEHIND : 1), sign: !!junction && !junction.lights && (own?.across ?? 0) > 3.6, y0: heightAt(r, from), y1: heightAt(s, at) };
}
/** How far along a street from one of its places to the next (or its end, `most` off) */
function roomTo(r: RoadRoute, vertex: number, dir: 1 | -1, most: number): number {
  for (let v = vertex + dir; v >= 0 && v < r.pts.length; v += dir) if (r.places[v]) return Math.abs(r.cum[v] - r.cum[vertex]);
  return most;
}

/** Whether two ways across come within a car of each other, from so far along each */
function meet(first: Move, other: Move, onB: number, apart = APART): boolean {
  for (let b: Move | null = other; b; b = b.then) {
    for (let i = 0; i < b.pts.length; i++) {
      if (b === other && b.cum[i] < onB - 1) continue;
      const [x, z] = b.pts[i];
      for (let a: Move | null = first; a; a = a.then) for (const [u, w] of a.pts) if ((u - x) * (u - x) + (w - z) * (w - z) < apart * apart) return true;
    }
  }
  return false;
}
/** The last of a way across: where it comes out */
const lastOf = (m: Move) => {
  let l = m;
  while (l.then) l = l.then;
  return l;
};

/* --- Trams -------------------------------------------------------------------------------------- */

type Tram = { x: number; z: number; ux: number; uz: number; speed: number };
const trams: { time: number; at: Tram[] } = { time: -1, at: [] };
const BAY = WORLDS.find((w) => w.bay);
const tram: CarAt = { x: 0, z: 0, yaw: 0, speed: 0, off: false };
/** The cable cars and streetcars within `r` of somewhere */
function tramsBy(x: number, z: number, r: number): Tram[] {
  if (!BAY || Math.abs(x - BAY.dx) > 12000) return [];
  if (trams.time !== sim.time) {
    trams.time = sim.time;
    trams.at = CAR_LINES.flatMap((l) =>
      l.cars.map((_, i): Tram => {
        tramAt(l, i, sim.time, tram);
        return { x: tram.x + BAY.dx, z: tram.z + BAY.dz, ux: Math.sin(tram.yaw), uz: Math.cos(tram.yaw), speed: tram.speed };
      }),
    );
  }
  return trams.at.filter((t) => Math.abs(t.x - x) < r && Math.abs(t.z - z) < r);
}
/** Whether a tram's over a way across, or will be in the next few seconds */
function tramOver(m: Move): boolean {
  if (m.then && tramOver(m.then)) return true;
  for (const t of tramsBy(m.place.x, m.place.z, 60))
    for (let s = 0; s <= 6; s += 0.5)
      for (const e of [-3.2, 0, 3.2]) {
        const [x, z] = [t.x + t.ux * (t.speed * s + e), t.z + t.uz * (t.speed * s + e)];
        for (const [u, w] of m.pts) if ((u - x) * (u - x) + (w - z) * (w - z) < 7.5) return true;
      }
  return false;
}

/* --- Driving ------------------------------------------------------------------------------------ */

/** Everyone in or cleared for each junction, this frame */
const boxes = new Map<string, Car[]>();
/** frames, for what's done turn about */
let lookAt = 0;
/** …and everyone coming up to each, whose turn it isn't yet */
const coming = new Map<string, Car[]>();
const inBox = (t: InTown, j: Junction) => t.boxes.some((b) => b.key === j.key);
/** Before the frame's driving: who's at each junction */
export function lookRound() {
  lookAt++;
  boxes.clear();
  coming.clear();
  const add = (m: Map<string, Car[]>, key: string, c: Car) => {
    const list = m.get(key);
    if (list) list.push(c);
    else m.set(key, [c]);
  };
  for (const c of cars) {
    const t = c.town;
    if (!t || c.parked || c.driven || c.loose) continue;
    for (const b of t.boxes) add(boxes, b.key, c);
    const j = t.move?.junction;
    if (j && t.on < 0 && !inBox(t, j)) add(coming, j.key, c);
  }
}

/** How far a car has to go before its front is at the line */
const toLine = (c: Car, m: Move) => (m.here - c.d) * c.dir - m.line - CAR_TYPES[c.type].len / 2;

/** Room for it on the far side, so that it doesn't stop across the junction */
function roomBeyond(c: Car, first: Move): boolean {
  const m = lastOf(first);
  const need = CAR_TYPES[c.type].len + 2.5;
  for (const o of cars) {
    if (o === c || o.speed > 2 || o.route !== m.to.route || !o.town) continue;
    if (o.town.on >= 0 || o.dir !== m.to.dir || Math.abs(o.lane - m.lane) > 1.6) continue;
    const off = (o.d - m.at) * m.to.dir - CAR_TYPES[o.type].len / 2;
    if (off > -3 && off < need) return false;
  }
  return true;
}

/** May it go? Nobody in its way across, or about to be */
function clearAcross(c: Car, m: Move): boolean {
  const t = c.town!;
  const j = m.junction!;
  for (const o of boxes.get(j.key) ?? []) {
    if (o === c) continue;
    const other = o.town!.move ?? null;
    // (only what's still moving counts, once it's waited an age)
    if (t.stuck > 12 && o.speed < 0.4) continue;
    if (Math.abs(o.y - c.y) > 3) continue;
    if (!other || other.junction?.key !== j.key) {
      // across, and just pulling away
      if (Math.hypot(o.x - m.place.x, o.z - m.place.z) < 3) return false;
      continue;
    }
    // (off the same line, one behind the other)
    if (other.place === m.place && other.ux * m.ux + other.uz * m.uz > 0.95 && Math.abs(o.lane - c.lane) < 1 && o.route === c.route) continue;
    if (meet(m, other, Math.max(0, o.town!.on))) return false;
  }
  if (tramOver(m)) return false;
  if (!roomBeyond(c, m)) return false;
  // to the left: whoever's coming the other way first
  if (m.turn < -0.5)
    for (const o of coming.get(j.key) ?? []) {
      const other = o.town!.move!;
      if (o === c || other.turn < -0.5 || other.ux * m.ux + other.uz * m.uz > -0.7 || other.sign) continue;
      if (o.speed > 1.5 && toLine(o, other) < (t.stuck > 7 ? 7 : Math.max(20, o.speed * 4.5)) && meet(m, other, 0)) return false;
    }
  return true;
}

/** One car, one frame. `i`: which it is */
export function driveInTown(c: Car, i: number, dt: number, blockers: Hazard[]) {
  const t = c.town!;
  // (its street's been sewn up differently since: where it is on what it's part of now)
  const now = cityRoads.routes[c.route] ? null : followOn(c.route, c.d, c.dir);
  if (now) {
    Object.assign(c, now);
    if (t.on < 0) Object.assign(t, { move: null, go: false });
  }
  if (t.move && !cityRoads.routes[t.move.to.route]) {
    const on = followOn(t.move.to.route, t.move.at, t.move.to.dir);
    if (on) Object.assign(t.move, { at: on.d, to: { ...t.move.to, route: on.route, dir: on.dir } });
    else if (t.on >= 0) c.route = -1;
    else Object.assign(t, { move: null, go: false });
  }
  let r = cityRoads.routes[c.route];
  if (!r) {
    t.lost = true;
    c.speed = 0;
    return;
  }
  const type = CAR_TYPES[c.type];
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  let want = Math.min(c.cruise, r.limit * 1.15);
  /** down to nothing in `s` metres */
  const by = (s: number) => {
    want = Math.min(want, s < 0.25 ? 0 : Math.sqrt(2 * EASY * (s - 0.2)));
  };

  // the way on, chosen as it comes up
  const ahead = t.on < 0 ? nextPlace(r, c.d, c.dir) : null;
  if (t.on < 0 && !ahead) {
    // (at the very end of it)
    want = 0;
    t.lost = true;
  }
  if (t.on < 0 && ahead) {
    const off = (r.cum[ahead.vertex] - c.d) * c.dir;
    if (t.move && t.move.place !== ahead.place) Object.assign(t, { move: null, go: false, halted: 0, over: false });
    if (!t.move && off < 70) {
      const to = ahead.place && chooseLeg(c, ahead.place, ahead.vertex);
      if (to) {
        t.move = moveOver(c, ahead.vertex, ahead.place!, to);
        t.go = false;
        t.halted = 0;
      }
    }
    if (!t.move && off < 70) {
      // nowhere to go from here
      by(off - type.len / 2 - 1);
      if (off < type.len / 2 + 3 && c.speed < 0.4) t.lost = true;
    }
  }

  /* bends */
  if (t.on < 0) {
    for (let v = c.dir > 0 ? 0 : r.pts.length - 1; v >= 0 && v < r.pts.length; v += c.dir) {
      const off = (r.cum[v] - c.d) * c.dir;
      if (off < -4 || r.bend[v] > want) continue;
      if (off > 45) break;
      want = Math.min(want, Math.sqrt(r.bend[v] ** 2 + 2 * EASY * Math.max(0, off - 2)));
    }
  } else want = Math.min(want, t.move!.pace);

  /* the junction coming up */
  c.signal = 0;
  let waiting = false;
  const m = t.move;
  if (m && t.on < 0) {
    const off = (m.from - c.d) * c.dir;
    want = Math.min(want, Math.sqrt(Math.min(m.pace, 40) ** 2 + 2 * EASY * Math.max(0, off - 1)));
    if (Math.abs(m.turn) > 0.45 && off < 38) c.signal = m.turn > 0 ? 1 : -1;
    const j = m.junction;
    if (!j) t.go = true;
    // (part way over already: it had the go-ahead for all of it)
    else if (inBox(t, j)) t.go = true;
    // (the lights changed before it got to the line, for somebody in front of it; or there's somebody in its way after all)
    if (t.go && j && !t.over && t.boxes.length === 1 && inBox(t, j)) {
      const line = toLine(c, m);
      if (line > Math.max(0.6, (c.speed * c.speed) / 10) && ((j.lights && lightAt(j, m.ux, m.uz, sim.time).light === 'red') || (line < 12 && !clearAcross(c, m)))) Object.assign(t, { go: false, boxes: [] });
    }
    if (!t.go && j && !inBox(t, j)) {
      const line = toLine(c, m);
      const braking = (c.speed * c.speed) / (2 * 3.4);
      let may = true;
      if (j.lights) {
        const { light } = lightAt(j, m.ux, m.uz, sim.time);
        may = light === 'green' || (light === 'amber' && braking > line + 0.5);
        waiting = !may;
      } else if (m.sign) {
        if (!t.halted && c.speed < 0.5 && line < 1.6) t.halted = sim.time || 1e-6;
        may = t.halted > 0 && sim.time - t.halted > 0.5;
        // first come, first served
        if (may)
          for (const o of coming.get(j.key) ?? []) {
            const w = o.town!;
            if (o !== c && w.halted && (w.halted < t.halted || (w.halted === t.halted && cars.indexOf(o) < i)) && t.stuck < 9 && meet(m, w.move!, 0)) may = false;
          }
      }
      if (may && line < braking + 7) {
        if (clearAcross(c, m)) {
          t.go = true;
          t.boxes.push({ key: j.key, since: -1 });
          const list = boxes.get(j.key);
          if (list) list.push(c);
          else boxes.set(j.key, [c]);
        } else may = false;
      }
      if (!t.go && (!may || line < braking + 7)) by(Math.max(0, line));
    }
  } else if (m && Math.abs(m.turn) > 0.45 && t.on < m.len * 0.8) c.signal = m.turn > 0 ? 1 : -1;

  /* whoever's in front */
  const at = c.d * c.dir + Math.max(0, t.on);
  for (let k = 0; k < cars.length; k++) {
    if (k === i) continue;
    const o = cars[k];
    const dx = o.x - c.x;
    const dz = o.z - c.z;
    // (over it, or under it, on another street altogether)
    if (Math.abs(dx) > 45 || Math.abs(dz) > 45 || Math.abs(o.y - c.y) > 3.5 + (Math.abs(dx) + Math.abs(dz)) * 0.3) continue;
    const both = (type.len + CAR_TYPES[o.type].len) / 2;
    const w = o.town;
    const loose = !w || o.driven || o.held || o.parked || o.loose || o.back < 1;
    let gap = Infinity;
    if (!loose) {
      const its = o.d * o.dir + Math.max(0, w.on);
      const over = w.on >= 0 ? w.move : null;
      // down the same lane (till it turns off another way)
      if (o.route === c.route && o.dir === c.dir && Math.abs(o.lane - c.lane) < 1.7) {
        const d = its - at;
        if (d > 0 && !(over && m && over.to !== m.to && w.on > 4)) gap = d - both;
      }
      if (m && t.go) {
        // or the lane it's turning into: there already, or on the way there too
        const mine = m.at * m.to.dir - m.len + (t.on >= 0 ? t.on : (c.d - m.from) * c.dir);
        if (o.route === m.to.route && o.dir === m.to.dir && Math.abs(o.lane - m.lane) < 1.7 && its > mine) gap = Math.min(gap, its - mine - both);
        // (two coming together where nothing says who's first: whoever's nearer, and the other behind them)
        const theirs = w.move;
        if (!over && !m.junction && theirs && o.route !== c.route && theirs.to.route === m.to.route && theirs.to.dir === m.to.dir && Math.abs(theirs.lane - m.lane) < 1.7) {
          const d = theirs.at * theirs.to.dir - theirs.len - (theirs.from - o.d) * o.dir - mine;
          if (d > 0 || (d > -0.5 && k < i)) gap = Math.min(gap, d - both);
        }
        if (over && over.to.route === m.to.route && over.to.dir === m.to.dir && Math.abs(over.lane - m.lane) < 1.7) {
          const d = over.at * over.to.dir - over.len + w.on - mine;
          if (d > 0.5 || (d > -0.5 && k < i)) gap = Math.min(gap, d - both);
        }
      }
    }
    if (gap === Infinity) {
      const forward = dx * fx + dz * fz;
      if (forward <= 0 || forward > 26) continue;
      const side = Math.abs(dx * fz - dz * fx);
      const same = Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz;
      // something that isn't going by the rules: yours, or one left in the road, or knocked about
      if (loose) {
        if (side < (type.wid + CAR_TYPES[o.type].wid) / 2 + (same < -0.5 ? -0.1 : 0.25)) gap = forward - both;
      } else if (same > 0.5 && side < (same > 0.93 ? 1.95 : 1.5)) gap = forward - both;
      else if (Math.abs(same) < 0.7 && side < 1.6 && forward < both + 2.5 && k < i && t.stuck < 8) gap = forward - both;
    }
    if (gap < 40) want = Math.min(want, Math.max(0, o.speed * (loose ? 0.6 : 1) + (gap - 2.4) * 0.85));
  }
  for (const o of tramsBy(c.x, c.z, 30)) {
    const forward = (o.x - c.x) * fx + (o.z - c.z) * fz;
    const side = Math.abs((o.x - c.x) * fz - (o.z - c.z) * fx);
    if (forward > 0 && forward < 28 && side < 2.1 && o.ux * fx + o.uz * fz > 0.3) want = Math.min(want, Math.max(0, o.speed + (forward - 4.4 - type.len / 2 - 2.4) * 0.8));
  }
  const free = want;
  if (c.far < 260) want = forPeople(c, i, type, fx, fz, dt, blockers, want);
  t.stuck = c.speed < 0.3 && !waiting && want >= free - 0.01 ? t.stuck + dt : c.speed > 1.5 ? 0 : t.stuck;

  /* on its way */
  const before = c.speed;
  c.braking = want < c.speed - 0.3 || (c.speed < 0.2 && want < 0.3);
  c.speed = Math.max(0, c.speed + Math.max(-6.5 * dt, Math.min(2.3 * dt, want - c.speed)));
  c.dive += (Math.max(-0.035, Math.min(0.045, (-(c.speed - before) / dt) * 0.0065)) - c.dive) * Math.min(1, dt * 5);
  let step = c.speed * dt;
  c.rolled += step;
  c.hazard = Math.max(0, c.hazard - dt);
  // (over, and clear of it)
  if (t.boxes.length) {
    for (const b of t.boxes) if (b.since >= 0) b.since += step;
    t.boxes = t.boxes.filter((b) => b.since < type.len / 2 + 1.5);
  }
  for (let guard = 0; step > 0 && guard < 5; guard++) {
    if (t.on >= 0) {
      const mv = t.move!;
      const left = mv.len - t.on;
      if (step < left) {
        t.on += step;
        break;
      }
      step -= left;
      Object.assign(c, { route: mv.to.route, dir: mv.to.dir, d: mv.at, lane: mv.lane });
      const then = mv.then && cityRoads.routes[mv.then.to.route] ? mv.then : null;
      if (!then) for (const b of t.boxes) if (b.key === mv.junction?.key) b.since = 0;
      Object.assign(t, { move: then, go: !!then, on: -1, halted: 0, over: !!then });
      r = cityRoads.routes[c.route];
      c.cruise = cruiseOn(r, c.type);
      continue;
    }
    const left = t.move ? (t.move.from - c.d) * c.dir : Infinity;
    if (t.move && t.go && step >= left) {
      step -= Math.max(0, left);
      c.d = t.move.from;
      t.on = 0;
      continue;
    }
    c.d = Math.min(r.len, Math.max(0, c.d + c.dir * step));
    break;
  }

  /* where that is, facing the way it's gone */
  if (t.on >= 0) {
    const mv = t.move!;
    let k = 1;
    while (k < mv.cum.length - 1 && mv.cum[k] < t.on) k++;
    const f = (t.on - mv.cum[k - 1]) / (mv.cum[k] - mv.cum[k - 1] || 1);
    p.x = mv.pts[k - 1][0] + (mv.pts[k][0] - mv.pts[k - 1][0]) * f;
    p.z = mv.pts[k - 1][1] + (mv.pts[k][1] - mv.pts[k - 1][1]) * f;
    p.ux = mv.pts[k][0] - mv.pts[k - 1][0];
    p.uz = mv.pts[k][1] - mv.pts[k - 1][1];
  } else {
    laneTarget(c, p);
    p.ux *= c.dir;
    p.uz *= c.dir;
  }
  const [px, pz] = [c.x, c.z];
  // (what's left of a swerve, or of a knock, eases out)
  const ease = 1 - Math.exp(-dt * (Math.hypot(p.x - c.x, p.z - c.z) > c.speed * dt * 2 + 0.05 ? 3 : 14));
  c.x += (p.x - c.x) * ease;
  c.z += (p.z - c.z) * ease;
  // (facing along the lane, and a little across it while it's easing over)
  const along = Math.hypot(p.ux, p.uz) || 1;
  const across = Math.max(-0.35, Math.min(0.35, ((c.x - px) * -p.uz + (c.z - pz) * p.ux) / along / Math.max(0.05, c.speed * dt)));
  const yaw0 = c.yaw;
  if (c.speed > 0.15) {
    const yaw = Math.atan2(p.ux, p.uz) - across - c.yaw;
    c.yaw += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * Math.min(1, dt * 9);
  }
  c.yawRate += ((c.yaw - yaw0) / dt - c.yawRate) * Math.min(1, dt * 6);
  const steer = c.speed > 0.5 ? Math.atan((type.wheelbase * c.yawRate) / c.speed) : c.steer;
  c.steer += (Math.max(-0.6, Math.min(0.6, steer)) - c.steer) * Math.min(1, dt * 8);
  c.lean += (Math.max(-0.06, Math.min(0.06, c.speed * c.yawRate * (c.type >= SPORTS ? 0.003 : 0.009))) - c.lean) * Math.min(1, dt * 4);

  // on the road as it lies: felt for under its wheels near you, and taken from the street's own heights further off
  if (c.far < 110) sit(c, type, fx, fz, dt);
  else {
    // (across a hill the street's edge isn't at the height of its middle: felt for now and then)
    const mv = t.on >= 0 ? t.move! : null;
    const y = mv ? mv.y0 + ((mv.y1 - mv.y0) * t.on) / mv.len : heightAt(r, c.d);
    if ((lookAt + i) % (mv ? 4 : 8) === 0) t.lift = Math.max(-1.5, Math.min(4, floorAt(c.x, c.z, Math.max(c.y, y) + 1.2).y - y));
    const e = mv ? y + (mv.y1 - mv.y0) * (3 / mv.len) : heightAt(r, Math.min(r.len, Math.max(0, c.d + c.dir * 3)));
    c.y += (y + t.lift - c.y) * Math.min(1, dt * 8);
    c.pitch += (Math.atan2(e - y, 3) - c.pitch) * Math.min(1, dt * 5);
  }
}

const cruiseOn = (r: RoadRoute, type: number) => r.limit * (0.86 + share() * 0.24) * (type === BUS ? 0.85 : type >= SPORTS ? 1.12 : 1);

/** Whether a car's about to come through where somebody on foot would step out, going (ux, uz) over the next few metres */
export function carComing(x: number, z: number, ux: number, uz: number): boolean {
  for (const c of cars) {
    if (!c.town || c.speed < 1.5 || c.far > 160) continue;
    const [dx, dz] = [c.x - x, c.z - z];
    if (Math.abs(dx) > 45 || Math.abs(dz) > 45) continue;
    const [vx, vz] = [Math.sin(c.yaw) * c.speed, Math.cos(c.yaw) * c.speed];
    // (going across the way they are, and at their crossing in the next few seconds)
    const over = vx * -uz + vz * ux;
    if (Math.abs(over) < 1.2) continue;
    const t = -(dx * -uz + dz * ux) / over;
    if (t < -0.4 || t > 3.6) continue;
    const at = (dx + vx * t) * ux + (dz + vz * t) * uz;
    if (at > -2 && at < 13) return true;
  }
  return false;
}

/* --- How many, and where ------------------------------------------------------------------------ */

/** Cars keep within this of you (m); nearer, where there can't be as many as the streets would have */
const REACH = 370;
/** Too fast, or too high, to be worth bringing any along (m/s, m) */
const FAST = 70;
const HIGH = 420;
/** Cars to a spot (a dozen metres of street) of the busiest streets */
const TO_A_SPOT = 0.5;
const nearer = (d: number) => (d < 100 ? 1 : 1 - 0.8 * Math.min(1, (d - 100) / 220));
export const cityCars = { here: false, want: 0, arriving: false, /** further than this from you, one's brought back */ reach: REACH + 30 };
const state = { x: NaN, z: NaN, clock: 0, arriving: 0, high: 0 };

const spotsRound = (x: number, z: number, far: number, each: (s: Spot, r: RoadRoute, d: number) => void) => {
  for (let gx = Math.floor((x - far) / 60); gx <= Math.floor((x + far) / 60); gx++)
    for (let gz = Math.floor((z - far) / 60); gz <= Math.floor((z + far) / 60); gz++)
      for (const s of cityRoads.spots.get(`${gx},${gz}`) ?? []) {
        const d = Math.hypot(s.x - x, s.z - z);
        if (d <= far) each(s, cityRoads.routes[s.route], d);
      }
};

/** Once a frame: keep the streets round you in, and work out how many cars belong on them (`most`: as many as there can be) */
export function stepCityCars(dt: number, x: number, z: number, speed: number, high: number, night: boolean, most: number) {
  if (!(Math.hypot(x - state.x, z - state.z) < 150)) state.arriving = 7;
  state.x = x;
  state.z = z;
  state.high = high;
  cityCars.here = outInTown(x, z);
  if (!cityCars.here || cityRoads.spots.size || high > HIGH) state.arriving = Math.max(0, state.arriving - dt);
  cityCars.arriving = state.arriving > 0;
  state.clock -= dt;
  if (state.clock > 0) return;
  state.clock = cityCars.arriving ? 0.03 : 0.2;
  if (!cityCars.here) {
    if (cityRoads.places.size) resetRoads();
    cityCars.want = 0;
    return;
  }
  if (speed > FAST || high > HIGH) return;
  keepRoads(x, z);
  let sum = 0;
  spotsRound(x, z, REACH, (_s, r, d) => (sum += r.want * nearer(d)));
  const all = sum * TO_A_SPOT * (night ? 0.5 : 1);
  cityCars.want = Math.min(most, Math.round(all));
  cityCars.reach = (REACH + 30) * Math.max(0.6, Math.min(1, Math.sqrt(most / Math.max(1, all))));
}

/** Put a car down on a street near (x, z), where nobody'd see it turn up. False if there's no room just now. */
export function bringToTown(c: Car, x: number, z: number, short: boolean, unseen: (x: number, z: number) => boolean): boolean {
  const found: Spot[] = [];
  const upTo: number[] = [];
  let sum = 0;
  spotsRound(x, z, cityCars.reach - 30, (s, r, d) => {
    if (d < 16) return;
    sum += r.want * nearer(d);
    found.push(s);
    upTo.push(sum);
  });
  for (let tries = 0; tries < 10 && found.length; tries++) {
    const at = share() * sum;
    let [lo, hi] = [0, upTo.length - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (upTo[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    const s = found[lo];
    if (!(cityCars.arriving || unseen(s.x, s.z) || (short && Math.hypot(s.x - x, s.z - z, state.high) > 210))) continue;
    const r = cityRoads.routes[s.route];
    // (not in a junction, nor on somebody's tail)
    if (r.places.some((pl, v) => pl && Math.abs(r.cum[v] - s.d) < Math.max(9, (pl.legs.find((l) => l.route === s.route)?.reach ?? 0) + 9))) continue;
    if (cars.some((o) => o !== c && Math.hypot(o.x - s.x, o.z - s.z) < 15)) continue;
    if (!putDown(c, s.route, s.d)) continue;
    return true;
  }
  return false;
}

/** A car of whatever sort the street has, on its way along it (false if that gets it nowhere) */
export function putDown(c: Car, route: number, d: number): boolean {
  const r = cityRoads.routes[route];
  const ways = ([1, -1] as const).filter((dir) => (dir > 0 ? r.lanes : r.back).length && leadsOn(r, nearestTo(r, d, dir), dir));
  if (!ways.length) return false;
  freshCar(c);
  c.route = route;
  c.d = d;
  c.dir = ways[Math.floor(share() * ways.length)];
  const lanes = c.dir > 0 ? r.lanes : r.back;
  c.lane = lanes[Math.floor(share() * lanes.length)] ?? 0;
  pickType(c, r.half >= 6.2);
  // (Muni's everywhere)
  if (r.half >= 6.2 && share() < 0.06) Object.assign(c, { type: BUS, paint: 0 });
  const roll = share();
  c.town = freshTown(c.type === BUS ? 'muni' : c.type >= SPORTS || c.type === 3 ? null : roll < 0.1 ? 'taxi' : roll < 0.18 ? 'robot' : null);
  if (c.town.trade === 'robot') c.type = 2;
  else if (c.town.trade === 'taxi') c.type = 0;
  c.cruise = cruiseOn(r, c.type);
  c.speed = c.cruise * 0.6;
  laneTarget(c, p);
  c.x = p.x;
  c.z = p.z;
  const y = heightAt(r, d);
  c.y = r.bridge ? floorAt(c.x, c.z, y + 0.8).y : Math.max(y, floorAt(c.x, c.z, Math.max(y, groundAt(c.x, c.z)) + 0.5).y);
  c.yaw = Math.atan2(p.ux * c.dir, p.uz * c.dir);
  c.next = p.seg + (c.dir > 0 ? 1 : 0);
  return true;
}
/** The point of a street just behind somebody going `dir` along it */
function nearestTo(r: RoadRoute, d: number, dir: 1 | -1): number {
  let v = 0;
  while (v + 1 < r.cum.length && r.cum[v + 1] <= d) v++;
  return dir > 0 ? v : Math.min(r.cum.length - 1, v + 1);
}

/** Another car for the city, over and above the campus's */
export const cityExtra = (): Car => Object.assign(newCar(), { x: NaN, far: Infinity, town: freshTown(null) });
