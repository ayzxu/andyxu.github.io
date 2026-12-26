/* campusMap — what the map (M) knows, apart from drawing it: which names go
   on it and which of them matter most, where each street's name can lie
   along it, how the view turns metres into pixels and back, and what's
   under a click. CampusMap.tsx draws it.

   North is up, as on any map; the world's −z is north and +x east. */

import { ACTIVITIES, type ActivityId } from './activities';
import { AREAS, BUILDINGS, LANDMARKS, ROUTE_LINES, type Building } from './world';

/** The view: the point in the middle of it, and pixels a metre */
export type MapView = { x: number; z: number; k: number };
/** As far out as it goes (the whole of a city), and as close */
export const ZOOM = { min: 0.02, max: 6, start: 1.15 };

export const clampZoom = (k: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, k));
/** A place on the view, from the middle of a canvas `w` by `h` */
export const toScreen = (v: MapView, w: number, h: number, x: number, z: number): [number, number] => [w / 2 + (x - v.x) * v.k, h / 2 + (z - v.z) * v.k];
export const toWorld = (v: MapView, w: number, h: number, px: number, py: number): [number, number] => [v.x + (px - w / 2) / v.k, v.z + (py - h / 2) / v.k];
/** Zoomed by `by` with whatever's under (px, py) kept there; no further out than `least` */
export function zoomAt(v: MapView, w: number, h: number, px: number, py: number, by: number, least = ZOOM.min): MapView {
  const k = Math.max(least, clampZoom(v.k * by));
  const [x, z] = toWorld(v, w, h, px, py);
  return { k, x: x - (px - w / 2) / k, z: z - (py - h / 2) / k };
}

/* --- Names --------------------------------------------------------------------------- */

/** play: something to do there (it has a pin); sight: one of the campus's
    landmarks; hall: a building with a name; green: a lawn, a field or a
    square; far: a place out in a city */
export type PlaceKind = 'play' | 'sight' | 'hall' | 'green' | 'far';
export type MapPlace = {
  /** what Go to… calls it, or for a building its name */
  id: string;
  n: string;
  x: number;
  z: number;
  kind: PlaceKind;
  /** how much it matters: the most first, where two won't both fit */
  rank: number;
  /** zoomed further out than this (pixels a metre), it isn't named */
  from: number;
  pin?: string;
};

const PINS: Record<ActivityId, string> = {
  __hoops: '🏀',
  __dunk: '🏆',
  __tennis: '🎾',
  __volley: '🏐',
  __spike: '🟡',
  __chess: '♟️',
  __penalty: '⚽',
  __kick: '🏈',
  __topple: '🏃',
  __skate: '🛹',
  __ferris: '🎡',
  __fence: '🎨',
  __carnival: '🎪',
};

/** The middle of a building: of its outline's area, not of its corners */
export function middleOf(ring: [number, number][]): { x: number; z: number; area: number } {
  let a = 0;
  let x = 0;
  let z = 0;
  const [ox, oz] = ring[0];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = [ring[i][0] - ox, ring[i][1] - oz];
    const [bx, bz] = [ring[(i + 1) % ring.length][0] - ox, ring[(i + 1) % ring.length][1] - oz];
    const c = ax * bz - bx * az;
    a += c;
    x += (ax + bx) * c;
    z += (az + bz) * c;
  }
  return Math.abs(a) < 1e-6 ? { x: ox, z: oz, area: 0 } : { x: ox + x / (3 * a), z: oz + z / (3 * a), area: Math.abs(a) / 2 };
}

export function within(ring: [number, number][], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** Buildings by name: one entry each, the biggest where a few share it */
export function halls(list: Building[], taken: (b: Building) => boolean = () => false): MapPlace[] {
  const by = new Map<string, MapPlace & { area: number }>();
  for (const b of list) {
    if (!b.name || taken(b)) continue;
    const m = middleOf(b.ring);
    const had = by.get(b.name);
    if (had && had.area >= m.area) continue;
    // (the campus's own before the town's, and then the big before the small)
    const own = b.style !== 'house' && b.style !== 'plain' && b.style !== 'stone' && b.style !== 'stucco';
    const side = Math.sqrt(m.area);
    by.set(b.name, { id: b.name, n: b.name, x: m.x, z: m.z, kind: 'hall', rank: (own ? 200 : 100) + Math.min(99, side), from: Math.min(1.7, (own ? 34 : 46) / Math.max(10, side)), area: m.area });
  }
  return [...by.values()];
}

/** Lawns, fields and squares with a name (car parks go without) */
function greens(taken: (n: string) => boolean): MapPlace[] {
  const by = new Map<string, MapPlace & { area: number }>();
  for (const a of AREAS) {
    if (!a.name || a.kind === 'parking' || taken(a.name)) continue;
    const m = middleOf(a.ring);
    const had = by.get(a.name);
    if (had && had.area >= m.area) continue;
    const side = Math.sqrt(m.area);
    by.set(a.name, { id: a.name, n: a.name, x: m.x, z: m.z, kind: 'green', rank: 150 + Math.min(49, side / 4), from: Math.min(1.7, 60 / Math.max(12, side)), area: m.area });
  }
  return [...by.values()];
}

let named: MapPlace[] | null = null;
/** Everything on campus with a name: things to do, landmarks, buildings */
export function campusPlaces(): MapPlace[] {
  if (named) return named;
  const out: MapPlace[] = [];
  for (const a of ACTIVITIES) {
    const at = a.arrive();
    if (at) out.push({ id: a.id, n: a.label, x: at.x, z: at.z, kind: 'play', rank: 400, from: 0.42, pin: PINS[a.id] });
  }
  for (const l of LANDMARKS) {
    // (the Fence has its pin already)
    if (l.n === 'The Fence') continue;
    out.push({ id: l.n, n: l.n, x: l.x, z: l.z, kind: 'sight', rank: 300, from: 0.22 });
  }
  const sights = out.filter((p) => p.kind === 'sight');
  // (by name, not by piece: a hall's drawn in several, and a landmark stands on only one)
  const under = new Set(BUILDINGS.filter((b) => b.name && sights.some((l) => l.n === b.name || within(b.ring, l.x, l.z))).map((b) => b.name));
  const known = halls(BUILDINGS, (b) => under.has(b.name));
  const said = new Set([...out, ...known].map((p) => p.n));
  named = out.concat(known, greens((n) => said.has(n))).sort((a, b) => b.rank - a.rank);
  return named;
}

/** A name as a map writes it */
export const shortName = (n: string) =>
  n
    .replace(/\bAvenue\b/g, 'Ave')
    .replace(/\bStreet\b/g, 'St')
    .replace(/\bBoulevard\b/g, 'Blvd')
    .replace(/\bDrive\b/g, 'Dr')
    .replace(/\bRoad\b/g, 'Rd')
    .replace(/\bCarnegie Library of Pittsburgh - Main \(Oakland\)/, 'Carnegie Library');

/* --- Streets --------------------------------------------------------------------------- */

/** A stretch of street its name can lie along */
export type StreetLine = { n: string; half: number; pts: [number, number][]; len: number };

const lengthOf = (pts: [number, number][]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

/** The map has a street in pieces, cut wherever something crosses it: end
    to end again, as far as they run on from each other */
export function joined(pieces: [number, number][][]): [number, number][][] {
  const left = pieces.map((p) => p.slice());
  const out: [number, number][][] = [];
  const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.6;
  /** (on from one into the other, not doubled back: a divided road's two sides meet at its ends) */
  const onward = (a: [number, number][], b: [number, number][]) => {
    const [p, q] = [a[a.length - 2], a[a.length - 1]];
    const [r, s] = [b[0], b[1]];
    return (q[0] - p[0]) * (s[0] - r[0]) + (q[1] - p[1]) * (s[1] - r[1]) > 0;
  };
  while (left.length) {
    let line = left.pop()!;
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < left.length; i++) {
        const o = left[i];
        for (const way of [o, o.slice().reverse()]) {
          if (near(line[line.length - 1], way[0]) && onward(line, way)) line = line.concat(way.slice(1));
          else if (near(way[way.length - 1], line[0]) && onward(way, line)) line = way.concat(line.slice(1));
          else continue;
          left.splice(i, 1);
          again = true;
          break;
        }
        if (again) break;
      }
    }
    out.push(line);
  }
  return out;
}

let streets: StreetLine[] | null = null;
export function streetLines(): StreetLine[] {
  if (streets) return streets;
  const by = new Map<string, { half: number; pieces: [number, number][][] }>();
  for (const r of ROUTE_LINES) {
    if (!r.name || !r.road || /drive-through/i.test(r.name) || r.pts.length < 2) continue;
    const s = by.get(r.name) ?? { half: 0, pieces: [] };
    s.half = Math.max(s.half, r.half);
    s.pieces.push(r.pts);
    by.set(r.name, s);
  }
  streets = [...by].flatMap(([n, s]) => joined(s.pieces).map((pts) => ({ n: shortName(n), half: s.half, pts, len: lengthOf(pts) }))).sort((a, b) => b.half - a.half || b.len - a.len);
  return streets;
}

/** Where to write a name `wide` metres long on it, one every `every`
    metres: its middle and the angle it lies at, right way up. Only where
    the street's near enough straight for that long. */
export function nameSpots(line: StreetLine, wide: number, every: number): { x: number; z: number; a: number }[] {
  if (line.len < wide * 1.15) return [];
  const at = (d: number): [number, number] => {
    let left = d;
    for (let i = 1; i < line.pts.length; i++) {
      const [ax, az] = line.pts[i - 1];
      const [bx, bz] = line.pts[i];
      const l = Math.hypot(bx - ax, bz - az);
      if (left <= l || i === line.pts.length - 1) {
        const t = l ? Math.min(1, left / l) : 0;
        return [ax + (bx - ax) * t, az + (bz - az) * t];
      }
      left -= l;
    }
    return line.pts[0];
  };
  const out: { x: number; z: number; a: number }[] = [];
  const n = Math.max(1, Math.floor(line.len / every));
  for (let k = 0; k < n; k++) {
    // (from the middle of its share, trying either side for a straight bit)
    const share = line.len / n;
    for (const off of [0, 0.15, -0.15, 0.3, -0.3]) {
      const d = share * (k + 0.5 + off);
      if (d < wide / 2 || d > line.len - wide / 2) continue;
      const [ax, az] = at(d - wide / 2);
      const [bx, bz] = at(d + wide / 2);
      const [mx, mz] = at(d);
      const chord = Math.hypot(bx - ax, bz - az);
      if (chord < wide * 0.985 || Math.hypot((ax + bx) / 2 - mx, (az + bz) / 2 - mz) > line.half * 0.6 + 1) continue;
      let a = Math.atan2(bz - az, bx - ax);
      if (a > Math.PI / 2) a -= Math.PI;
      else if (a <= -Math.PI / 2) a += Math.PI;
      out.push({ x: (ax + bx) / 2, z: (az + bz) / 2, a });
      break;
    }
  }
  return out;
}

/* --- Fitting them in --------------------------------------------------------------------- */

export type Box = [number, number, number, number];
/** Boxes taken so far, for the names: first come, first served */
export class Taken {
  private readonly boxes: Box[] = [];
  /** Take it if it's clear of the rest */
  take(b: Box, pad = 2): boolean {
    for (const o of this.boxes) if (b[0] < o[2] + pad && b[2] > o[0] - pad && b[1] < o[3] + pad && b[3] > o[1] - pad) return false;
    this.boxes.push(b);
    return true;
  }
  /** Take it whatever's there */
  hold(b: Box) {
    this.boxes.push(b);
  }
}

/* --- Where you are, and what's under a click ------------------------------------------------ */

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Which way (tx, tz) is from (x, z), and how far, in words */
export function wayTo(x: number, z: number, tx: number, tz: number): string {
  const d = Math.hypot(tx - x, tz - z);
  if (d < 15) return 'You’re here';
  const wind = WINDS[Math.round((Math.atan2(tx - x, -(tz - z)) / (Math.PI * 2)) * 8 + 8) % 8];
  return `${d >= 950 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`} ${wind} of you`;
}

/** What the maps can't tell from you alone: everyone else on campus just now
    (Visitors.tsx keeps that, while there's a map open to want it), and which
    way the camera's looking (CampusScene.tsx; radians, as `facing`) */
export const mapBlips = { open: 0, others: [] as { x: number; z: number }[], next: [] as { x: number; z: number }[], look: 0 };

/* --- The one in the corner ------------------------------------------------------------- */

/** You're this far down it: there's more to see ahead than behind */
export const RADAR_DOWN = 0.64;
/** Pixels a metre on one 200 wide, on foot and flat out, and the speeds
    (m/s) that's between: the faster, the further ahead */
export const RADAR_NEAR = 1;
export const RADAR_FAR = 0.5;
const RADAR_SLOW = 7;
const RADAR_FAST = 50;
export function radarZoom(speed: number): number {
  const t = Math.min(1, Math.max(0, (speed - RADAR_SLOW) / (RADAR_FAST - RADAR_SLOW)));
  return RADAR_NEAR + (RADAR_FAR - RADAR_NEAR) * t * (2 - t);
}

/** Where (dx, dz) metres from you is on it, in pixels from where you are:
    whichever way you're looking is up */
export const onRadar = (dx: number, dz: number, look: number, k: number): [number, number] => {
  const [c, s] = [Math.cos(look), Math.sin(look)];
  return [(dx * c - dz * s) * k, (dx * s + dz * c) * k];
};

/** Pulled in along the line to you till it's inside a radar `w` by `h`, `pad` from its edge */
export function onEdge(x: number, y: number, w: number, h: number, pad: number): [number, number] {
  const across = w / 2 - pad;
  const room = y < 0 ? h * RADAR_DOWN - pad : h * (1 - RADAR_DOWN) - pad;
  const f = Math.min(1, across / Math.max(1e-6, Math.abs(x)), room / Math.max(1e-6, Math.abs(y)));
  return [x * f, y * f];
}
