/* mapPaint — the ground as the maps have it: grass, water, courts, roads and
   buildings, for the big map (CampusMap.tsx) and the one in the corner
   (MiniMap.tsx), and what marks you and your ride on both. The shapes are
   paths in metres, made once, so drawing it is only filling them; the cities
   beyond, all of each, come from mapCity.ts. How far in you are decides what's
   drawn, and it's the same on campus as off it: far out, the ground and the
   roads that matter; nearer, every road; nearer still, every building. */

import { halls, toWorld, type MapPlace, type MapView } from './campusMap';
import { COVER, outskirts, type Chunk, type RawChunk, type World } from './outskirts';
import { cityMap, fileOf, rankOf, squaresIn, type Near, type RoadLines } from './mapCity';
import { AREAS, BUILDINGS, CORE, PITCHES, ROUTE_LINES, TRACK, type Building } from './world';
import { PARK } from './skatepark';

export const INK = {
  beyond: '#1b2127',
  land: '#2d353c',
  grass: '#3d5941',
  wood: '#30493a',
  field: '#45704a',
  water: '#3f7fb0',
  parking: '#3a434b',
  plaza: '#58626b',
  court: '#8c5f4c',
  track: '#a4564a',
  slab: '#8d969e',
  walk: '#79848e',
  edge: '#14181c',
  road: '#b9c1c8',
  avenue: '#efe6cf',
  own: '#a93c4b',
  ownEdge: '#d9717d',
  hall: '#5c6771',
  hallEdge: '#7b8792',
  name: '#ffffff',
  green: '#bfe3b8',
  street: '#e7ecf0',
  halo: 'rgba(12, 15, 18, 0.9)',
  you: '#ffd23f',
};

/* --- The shapes, in metres ------------------------------------------------------------ */

const ringInto = (p: Path2D, ring: [number, number][]) => {
  p.moveTo(ring[0][0], ring[0][1]);
  for (let i = 1; i < ring.length; i++) p.lineTo(ring[i][0], ring[i][1]);
  p.closePath();
};
const lineInto = (p: Path2D, pts: [number, number][]) => {
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
};
/** A rectangle about (x, z), `hu` along (ux, uz) and `hv` across */
const slabInto = (p: Path2D, o: { x: number; z: number; ux: number; uz: number }, hu: number, hv: number) =>
  ringInto(
    p,
    ([[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]] as const).map(([u, v]) => [o.x + u * o.ux - v * o.uz, o.z + u * o.uz + v * o.ux]),
  );
const housesInto = (p: Path2D, b: Building) => {
  ringInto(p, b.ring);
  for (const h of b.holes) ringInto(p, h);
};
const isOwn = (b: Building) => b.style !== 'house' && b.style !== 'plain' && b.style !== 'stone' && b.style !== 'stucco';

type Lines = { width: number; path: Path2D };
type Shapes = { fills: [string, Path2D][]; walks: Lines[]; roads: Lines[]; own: Path2D; halls: Path2D };

const byWidth = () => {
  const m = new Map<number, Path2D>();
  return {
    at: (w: number) => {
      let p = m.get(w);
      if (!p) m.set(w, (p = new Path2D()));
      return p;
    },
    lines: () => [...m].map(([width, path]) => ({ width, path })).sort((a, b) => a.width - b.width),
  };
};

export type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };
const boxOf = (pts: [number, number][], by = 0): Rect => {
  const b = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const [x, z] of pts) {
    b.minX = Math.min(b.minX, x - by);
    b.maxX = Math.max(b.maxX, x + by);
    b.minZ = Math.min(b.minZ, z - by);
    b.maxZ = Math.max(b.maxZ, z + by);
  }
  return b;
};
export const meets = (a: Rect, b: Rect) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
let boxes: { areas: Rect[]; routes: Rect[]; buildings: Rect[] } | null = null;

let whole: Shapes | null = null;
/** The campus's shapes: all of them, made once; or only what's in a piece of it */
function campusShapes(piece?: Rect): Shapes {
  if (!piece) return (whole ??= shapesIn());
  // (a road's edge is drawn a little wider than it is)
  boxes ??= { areas: AREAS.map((a) => boxOf(a.ring)), routes: ROUTE_LINES.map((r) => boxOf(r.pts, r.half + 4)), buildings: BUILDINGS.map((b) => boxOf(b.ring, 1)) };
  return shapesIn(piece, boxes);
}
function shapesIn(piece?: Rect, by?: NonNullable<typeof boxes>): Shapes {
  const here = (list: Rect[] | undefined, i: number) => !piece || !list || meets(list[i], piece);
  const kinds = Object.fromEntries((['parking', 'plaza', 'grass', 'field', 'wood', 'water'] as const).map((k) => [k, new Path2D()])) as Record<(typeof AREAS)[number]['kind'], Path2D>;
  AREAS.forEach((a, i) => here(by?.areas, i) && ringInto(kinds[a.kind], a.ring));
  const walks = byWidth();
  const roads = byWidth();
  ROUTE_LINES.forEach((r, i) => r.pts.length > 1 && here(by?.routes, i) && lineInto((r.road ? roads : walks).at(Math.round(r.half * 2)), r.pts));
  const own = new Path2D();
  const others = new Path2D();
  BUILDINGS.forEach((b, i) => here(by?.buildings, i) && housesInto(isOwn(b) ? own : others, b));
  const courts = new Path2D();
  for (const p of PITCHES) slabInto(courts, p, p.len / 2, p.wid / 2);
  const track = new Path2D();
  if (TRACK) {
    // (the lanes as one band: outside it, then inside it the other way round)
    const oval = (r: number) => {
      const pts: [number, number][] = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const u = Math.cos(a) * r + (Math.cos(a) >= 0 ? 1 : -1) * (TRACK!.straight / 2);
        const v = Math.sin(a) * r;
        pts.push([TRACK!.x + u * TRACK!.ux - v * TRACK!.uz, TRACK!.z + u * TRACK!.uz + v * TRACK!.ux]);
      }
      return pts;
    };
    ringInto(track, oval(TRACK.radius + TRACK.lanes * TRACK.lane));
    ringInto(track, oval(TRACK.radius).reverse());
  }
  const slab = new Path2D();
  slabInto(slab, PARK, PARK.hu, PARK.hv);
  return {
    fills: [
      [INK.grass, kinds.grass],
      [INK.wood, kinds.wood],
      [INK.parking, kinds.parking],
      [INK.plaza, kinds.plaza],
      [INK.field, kinds.field],
      [INK.water, kinds.water],
      [INK.track, track],
      [INK.court, courts],
      [INK.slab, slab],
    ],
    walks: walks.lines(),
    roads: roads.lines(),
    own,
    halls: others,
  };
}

const chunkShapes = new WeakMap<object, Shapes & { names: MapPlace[] }>();
/** What a square of a city has in it: as it's loaded, or as it's filed (`raw`: one you're nowhere near) */
type Square = Pick<Chunk, 'x0' | 'z0' | 'size' | 'n' | 'cover'> & { lines: { road: boolean; half: number; pts: [number, number][] }[]; buildings: Pick<Building, 'name' | 'ring' | 'holes' | 'style'>[] };
const loaded = (c: Chunk): Square => ({ x0: c.x0, z0: c.z0, size: c.size, n: c.n, cover: c.cover, buildings: c.buildings, lines: c.strips.map((s) => ({ road: s.road, half: s.half, pts: [[s.ax, s.az], [s.bx, s.bz]] })) });
export function filed(raw: RawChunk, at: Pick<Near, 'x0' | 'z0' | 'size'>, n: number): Square {
  const { x0, z0, size } = at;
  const cover = new Uint8Array(n * n);
  for (let k = 0, i = 0; k < raw.c.length; k += 2) {
    cover.fill(raw.c[k], i, i + raw.c[k + 1]);
    i += raw.c[k + 1];
  }
  // (the file holds decimetres from the square's own corner)
  const ringOf = (flat: number[]) => {
    const out: [number, number][] = [];
    for (let k = 0; k + 1 < flat.length; k += 2) out.push([x0 + flat[k] / 10, z0 + flat[k + 1] / 10]);
    return out;
  };
  return {
    x0, z0, size, n, cover,
    buildings: (raw.b ?? []).filter((b) => b.p.length > 5).map((b) => ({ name: b.n, ring: ringOf(b.p), holes: (b.q ?? []).map(ringOf), style: 'plain' })),
    lines: (raw.p ?? []).filter((p) => p.p.length > 3).map((p) => ({ road: p.k === 'road', half: p.w / 2, pts: ringOf(p.p) })),
  };
}
function shapesOf(key: object, make: () => Square) {
  const had = chunkShapes.get(key);
  if (had) return had;
  const c = make();
  const grounds = { [COVER.grass]: new Path2D(), [COVER.wood]: new Path2D(), [COVER.water]: new Path2D(), [COVER.parking]: new Path2D() } as Record<number, Path2D>;
  // (what covers the ground is a grid: a run of cells of a kind is one rectangle)
  const cell = c.size / c.n;
  for (let r = 0; r < c.n; r++)
    for (let k = 0; k < c.n; ) {
      const kind = c.cover[r * c.n + k];
      let to = k + 1;
      while (to < c.n && c.cover[r * c.n + to] === kind) to++;
      // (a metre over the edge of the square, or there's a hair between it and the next one's)
      const [l, t] = [k ? 0 : 1, r ? 0 : 1];
      grounds[kind]?.rect(c.x0 + k * cell - l, c.z0 + r * cell - t, (to - k) * cell + l + (to === c.n ? 1 : 0), cell + t + (r === c.n - 1 ? 1 : 0));
      k = to;
    }
  const walks = byWidth();
  const roads = byWidth();
  for (const s of c.lines) lineInto((s.road ? roads : walks).at(Math.round(s.half * 2)), s.pts);
  const others = new Path2D();
  for (const b of c.buildings) housesInto(others, b as Building);
  const made = {
    fills: [
      [INK.grass, grounds[COVER.grass]],
      [INK.wood, grounds[COVER.wood]],
      [INK.parking, grounds[COVER.parking]],
      [INK.water, grounds[COVER.water]],
    ] as [string, Path2D][],
    walks: walks.lines(),
    roads: roads.lines(),
    own: new Path2D(),
    halls: others,
    names: halls(c.buildings as Building[]),
  };
  chunkShapes.set(key, made);
  return made;
}

/** A city's picture from the air, for the land beyond what's drawn in full */
const pictures = new Map<string, HTMLImageElement>();
function pictureOf(w: World, ready: () => void): HTMLImageElement | null {
  if (!w.overview) return null;
  let img = pictures.get(w.overview.url);
  if (!img) {
    img = new Image();
    img.src = w.overview.url;
    pictures.set(w.overview.url, img);
  }
  if (img.complete) return img.naturalWidth ? img : null;
  img.addEventListener('load', ready, { once: true });
  return null;
}

/* --- Drawing it ------------------------------------------------------------------------- */

/** From how far in roads are drawn, by how much they matter: where they start to show and where they're there (pixels a metre), and how thin they get (pixels) */
const SHOWN: [number, number, number][] = [[0, 0, 1.9], [0.035, 0.06, 1.25], [0.085, 0.15, 0.85], [0.2, 0.34, 0.8]];
/** Closer in than this, a city's drawn building by building */
export const CLOSE = 0.3;

/** Roads, the ones that matter most last; closer in with an edge to them, so they open into each other where they meet */
function drawRoads(g: CanvasRenderingContext2D, lines: RoadLines[], k: number) {
  const alphas = SHOWN.map(([from, there]) => (there ? Math.min(1, Math.max(0, (k - from) / (there - from))) : 1));
  const seen = lines.map((l) => ({ ...l, alpha: alphas[l.rank] })).filter((l) => l.alpha > 0.02);
  seen.sort((a, b) => b.rank - a.rank || a.width - b.width);
  const thin = (l: (typeof seen)[number]) => Math.max(l.width, SHOWN[l.rank][2] / k);
  // (far out they're too many, and too thin, for round ends to be worth it)
  [g.lineJoin, g.lineCap] = k < 0.25 ? ['bevel', 'butt'] : ['round', 'round'];
  if (k > 0.2) {
    g.strokeStyle = INK.edge;
    for (const l of seen) {
      g.globalAlpha = l.alpha * Math.min(1, (k - 0.2) * 6);
      g.lineWidth = thin(l) + 2 / k;
      g.stroke(l.path);
    }
  }
  for (const l of seen) {
    g.globalAlpha = l.alpha * (l.rank === 3 ? 0.75 : 1);
    g.strokeStyle = l.rank === 0 ? INK.avenue : INK.road;
    g.lineWidth = thin(l);
    g.stroke(l.path);
  }
  g.globalAlpha = 1;
  g.lineJoin = g.lineCap = 'round';
}

const ranked = (s: Shapes): RoadLines[] => s.roads.map((l) => ({ ...l, rank: rankOf(l.width) }));

/** Pieces of ground side by side, each with what's on it: a layer at a time right across them, so nothing's cut off at the edge of one by the next */
function drawShapes(g: CanvasRenderingContext2D, all: { s: Shapes; land?: { x0: number; z0: number; size: number } }[], roads: RoadLines[], k: number) {
  g.fillStyle = INK.land;
  for (const { land } of all) if (land) g.fillRect(land.x0 - 0.5, land.z0 - 0.5, land.size + 1, land.size + 1);
  for (const { s } of all) {
    for (const [ink, path] of s.fills) {
      g.fillStyle = ink;
      g.fill(path);
    }
  }
  if (k > 0.3) {
    g.strokeStyle = INK.walk;
    g.globalAlpha = Math.min(1, (k - 0.3) * 3);
    for (const { s } of all)
      for (const l of s.walks) {
        g.lineWidth = Math.max(l.width, 1 / k);
        g.stroke(l.path);
      }
    g.globalAlpha = 1;
  }
  drawRoads(g, roads, k);
  g.lineWidth = 1 / k;
  for (const [ink, edge, of] of [[INK.hall, INK.hallEdge, 'halls'], [INK.own, INK.ownEdge, 'own']] as const) {
    g.fillStyle = ink;
    g.strokeStyle = edge;
    for (const { s } of all) {
      g.fill(s[of], 'evenodd');
      if (k > 0.4) g.stroke(s[of]);
    }
  }
}

/** The ground as `v` has it, on a canvas `w` by `h`: everything but the names
    (which it gives back, of whatever's in the cities it drew). `again` when a
    picture it was waiting for comes in. `piece`: it's one small piece of it,
    so not to go through the whole campus for that. */
export function drawGround(g: CanvasRenderingContext2D, v: MapView, w: number, h: number, dpr: number, again: () => void, piece?: Rect): MapPlace[] {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = INK.beyond;
  g.fillRect(0, 0, w, h);
  g.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * (w / 2 - v.x * v.k), dpr * (h / 2 - v.z * v.k));
  g.lineJoin = g.lineCap = 'round';
  const [x0, z0] = toWorld(v, w, h, 0, 0);
  const [x1, z1] = toWorld(v, w, h, w, h);
  const view: Rect = { minX: x0, minZ: z0, maxX: x1, maxZ: z1 };
  const seen = (r: Rect) => meets(r, view);
  const names: MapPlace[] = [];
  /** the cities' roads, whole; and which cities they're the roads of */
  const roads: RoadLines[] = [];
  const mapped = new Set<World>();
  for (const o of outskirts.worlds) {
    if (!seen(o.bounds)) continue;
    g.fillStyle = INK.land;
    g.fillRect(o.bounds.minX, o.bounds.minZ, o.bounds.maxX - o.bounds.minX, o.bounds.maxZ - o.bounds.minZ);
    const map = cityMap(o, again);
    if (map && map !== 'none') {
      const { at, image } = map.picture;
      if (image) g.drawImage(image, at.minX, at.minZ, at.maxX - at.minX, at.maxZ - at.minZ);
      for (const q of map.squares) if (seen(q.box)) roads.push(...q.lines);
      mapped.add(o);
      if (!piece) names.push(...map.names);
      continue;
    }
    // (while it's coming, and where there's none: from the air)
    const img = map === 'none' ? pictureOf(o, again) : null;
    const ov = o.overview;
    if (!img || !ov) continue;
    g.globalAlpha = 0.6;
    g.drawImage(img, ov.x0, ov.z0, ov.w * ov.cell, ov.h * ov.cell);
    g.globalAlpha = 1;
  }
  // closer in, square by square: the ones that are loaded, and (on the big map) the rest from their files as they come
  const all: Parameters<typeof drawShapes>[1] = [];
  if (v.k >= CLOSE || piece) {
    const draw = (land: { x0: number; z0: number; size: number }, s: Shapes & { names: MapPlace[] }, w: World) => {
      all.push({ s, land });
      if (!mapped.has(w)) roads.push(...ranked(s));
      names.push(...s.names);
    };
    if (piece) {
      for (const c of outskirts.chunks.values()) if (seen({ minX: c.x0, minZ: c.z0, maxX: c.x0 + c.size, maxZ: c.z0 + c.size })) draw(c, shapesOf(c, () => loaded(c)), c.world);
    } else
      for (const q of squaresIn(view)) {
        const c = outskirts.chunks.get(q.key);
        if (c) draw(c, shapesOf(c, () => loaded(c)), c.world);
        else {
          const raw = fileOf(q, again);
          if (raw) draw(q, shapesOf(raw, () => filed(raw, q, q.world.chunk / q.world.coverCell)), q.world);
        }
      }
  }
  drawShapes(g, all, roads, v.k);
  if (seen(CORE)) {
    g.save();
    g.beginPath();
    g.rect(CORE.minX, CORE.minZ, CORE.maxX - CORE.minX, CORE.maxZ - CORE.minZ);
    g.clip();
    g.fillStyle = INK.land;
    g.fill();
    const own = campusShapes(piece);
    drawShapes(g, [{ s: own }], ranked(own), v.k);
    g.restore();
  }
  return names;
}

/** You: an arrow, `turn` round from straight up */
export function drawYou(g: CanvasRenderingContext2D, x: number, y: number, turn: number, size = 1) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.scale(size, size);
  g.beginPath();
  g.moveTo(0, -14);
  g.lineTo(9.5, 10.5);
  g.lineTo(0, 5.5);
  g.lineTo(-9.5, 10.5);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 5;
  g.strokeStyle = '#101418';
  g.stroke();
  g.fillStyle = INK.you;
  g.fill();
  g.restore();
}

/** Your ride, where you left it */
export function drawRide(g: CanvasRenderingContext2D, x: number, y: number) {
  g.beginPath();
  g.arc(x, y, 6.5, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = '#101418';
  g.stroke();
  g.fillStyle = '#101418';
  g.fillRect(x - 3, y - 1, 6, 2);
}
