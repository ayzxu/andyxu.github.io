/* CampusMap — the map (M): the whole campus from above with its names on,
   you as an arrow pointing the way you face, your ride where you left it,
   and a pin for everything there is to do. It opens on where you are and
   keeps up with you until you move it. Drag to look about, scroll or pinch
   to zoom; click a name, a building or bare ground and it says what that is
   and how far, and Go there takes you.

   Two canvases: the map itself, drawn again only when the view of it moves,
   and over it what moves on its own. The shapes are paths in metres, made
   once, so a frame of zooming is only filling them. campusMap.ts knows the
   names; the cities beyond come from outskirts.ts as they're loaded. */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { TOUCH_MAP_HINT, MAP_HINT } from './controls';
import { Taken, ZOOM, campusPlaces, halls, mapBlips, nameSpots, shortName, streetLines, toScreen, toWorld, wayTo, zoomAt, type MapPlace, type MapView } from './campusMap';
import { COVER, outskirts, type Chunk, type World } from './outskirts';
import { AREAS, BUILDINGS, CORE, PITCHES, ROUTE_LINES, TRACK, buildingAt, regionAt, type Building } from './world';
import { PARK } from './skatepark';
import { promptsOf } from './prompts';
import type { PlayerState } from './runner';

/** What's been clicked: one of the places, or anywhere at all */
export type Picked = { n: string; x: number; z: number; place?: MapPlace };

const INK = {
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

let campus: Shapes | null = null;
function campusShapes(): Shapes {
  if (campus) return campus;
  const kinds = Object.fromEntries((['parking', 'plaza', 'grass', 'field', 'wood', 'water'] as const).map((k) => [k, new Path2D()])) as Record<(typeof AREAS)[number]['kind'], Path2D>;
  for (const a of AREAS) ringInto(kinds[a.kind], a.ring);
  const walks = byWidth();
  const roads = byWidth();
  for (const r of ROUTE_LINES) if (r.pts.length > 1) lineInto((r.road ? roads : walks).at(Math.round(r.half * 2)), r.pts);
  const own = new Path2D();
  const others = new Path2D();
  for (const b of BUILDINGS) housesInto(isOwn(b) ? own : others, b);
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
  return (campus = {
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
  });
}

const chunkShapes = new WeakMap<Chunk, Shapes & { names: MapPlace[] }>();
function shapesOf(c: Chunk) {
  const had = chunkShapes.get(c);
  if (had) return had;
  const grounds = { [COVER.grass]: new Path2D(), [COVER.wood]: new Path2D(), [COVER.water]: new Path2D(), [COVER.parking]: new Path2D() } as Record<number, Path2D>;
  // (what covers the ground is a grid: a run of cells of a kind is one rectangle)
  const cell = c.size / c.n;
  for (let r = 0; r < c.n; r++)
    for (let k = 0; k < c.n; ) {
      const kind = c.cover[r * c.n + k];
      let to = k + 1;
      while (to < c.n && c.cover[r * c.n + to] === kind) to++;
      grounds[kind]?.rect(c.x0 + k * cell, c.z0 + r * cell, (to - k) * cell, cell);
      k = to;
    }
  const walks = byWidth();
  const roads = byWidth();
  for (const s of c.strips) lineInto((s.road ? roads : walks).at(Math.round(s.half * 2)), [[s.ax, s.az], [s.bx, s.bz]]);
  const others = new Path2D();
  for (const b of c.buildings) housesInto(others, b);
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
    names: halls(c.buildings),
  };
  chunkShapes.set(c, made);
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

type Put = { box: [number, number, number, number]; place: MapPlace };

const widths = new Map<string, number>();
function widthOf(g: CanvasRenderingContext2D, text: string): number {
  const key = `${g.font}|${text}`;
  let w = widths.get(key);
  if (w === undefined) widths.set(key, (w = g.measureText(text).width));
  return w;
}

function drawShapes(g: CanvasRenderingContext2D, s: Shapes, k: number) {
  for (const [ink, path] of s.fills) {
    g.fillStyle = ink;
    g.fill(path);
  }
  if (k > 0.3) {
    g.strokeStyle = INK.walk;
    g.globalAlpha = Math.min(1, (k - 0.3) * 3);
    for (const l of s.walks) {
      g.lineWidth = Math.max(l.width, 1 / k);
      g.stroke(l.path);
    }
    g.globalAlpha = 1;
  }
  // roads: their edges first, so they open into each other where they meet
  g.strokeStyle = INK.edge;
  for (const l of s.roads) {
    g.lineWidth = Math.max(l.width, 1.4 / k) + 2 / k;
    g.stroke(l.path);
  }
  for (const l of s.roads) {
    g.strokeStyle = l.width >= 12 ? INK.avenue : INK.road;
    g.lineWidth = Math.max(l.width, (l.width >= 12 ? 2 : 1.2) / k);
    g.stroke(l.path);
  }
  g.lineWidth = 1 / k;
  g.fillStyle = INK.hall;
  g.strokeStyle = INK.hallEdge;
  g.fill(s.halls, 'evenodd');
  if (k > 0.4) g.stroke(s.halls);
  g.fillStyle = INK.own;
  g.strokeStyle = INK.ownEdge;
  g.fill(s.own, 'evenodd');
  if (k > 0.4) g.stroke(s.own);
}

/** The map as `v` has it on a canvas `w` by `h`; the names that went on, for clicks */
function drawMap(g: CanvasRenderingContext2D, v: MapView, w: number, h: number, dpr: number, font: string, far: MapPlace[], again: () => void): Put[] {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = INK.beyond;
  g.fillRect(0, 0, w, h);
  g.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * (w / 2 - v.x * v.k), dpr * (h / 2 - v.z * v.k));
  g.lineJoin = g.lineCap = 'round';
  const [x0, z0] = toWorld(v, w, h, 0, 0);
  const [x1, z1] = toWorld(v, w, h, w, h);
  const seen = (r: { minX: number; minZ: number; maxX: number; maxZ: number }) => r.minX < x1 && r.maxX > x0 && r.minZ < z1 && r.maxZ > z0;
  const names: MapPlace[] = [];
  for (const o of outskirts.worlds) {
    if (!seen(o.bounds)) continue;
    g.fillStyle = INK.land;
    g.fillRect(o.bounds.minX, o.bounds.minZ, o.bounds.maxX - o.bounds.minX, o.bounds.maxZ - o.bounds.minZ);
    const img = pictureOf(o, again);
    const ov = o.overview;
    if (!img || !ov) continue;
    g.globalAlpha = 0.6;
    g.drawImage(img, ov.x0, ov.z0, ov.w * ov.cell, ov.h * ov.cell);
    g.globalAlpha = 1;
  }
  for (const c of outskirts.chunks.values()) {
    if (v.k < 0.12 || !seen({ minX: c.x0, minZ: c.z0, maxX: c.x0 + c.size, maxZ: c.z0 + c.size })) continue;
    g.fillStyle = INK.land;
    g.fillRect(c.x0, c.z0, c.size, c.size);
    const s = shapesOf(c);
    drawShapes(g, s, v.k);
    names.push(...s.names);
  }
  if (seen(CORE)) {
    g.save();
    g.beginPath();
    g.rect(CORE.minX, CORE.minZ, CORE.maxX - CORE.minX, CORE.maxZ - CORE.minZ);
    g.clip();
    g.fillStyle = INK.land;
    g.fill();
    drawShapes(g, campusShapes(), v.k);
    g.restore();
  }

  /* the names: pins first, then what matters most, each only where it fits */
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.lineJoin = 'round';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeStyle = INK.halo;
  const taken = new Taken();
  const put: Put[] = [];
  const inView = (x: number, y: number) => x > -80 && x < w + 80 && y > -20 && y < h + 20;
  // (a wood that runs on off the map can have its middle out there too)
  const within = (p: MapPlace) => outskirts.worlds.length > 0 || (p.x > CORE.minX && p.x < CORE.maxX && p.z > CORE.minZ && p.z < CORE.maxZ);
  const places = [...campusPlaces().filter(within), ...far, ...names];
  const say = (text: string, x: number, y: number, size: number, ink: string) => {
    g.lineWidth = Math.max(3, size / 4);
    g.strokeText(text, x, y);
    g.fillStyle = ink;
    g.fillText(text, x, y);
  };
  // (where every pin is, before any name: a name goes round them)
  for (const p of places) {
    if (!p.pin || v.k < p.from) continue;
    const [x, y] = toScreen(v, w, h, p.x, p.z);
    if (!inView(x, y) || !taken.take([x - 13, y - 13, x + 13, y + 13], -4)) continue;
    put.push({ box: [x - 14, y - 14, x + 14, y + 14], place: p });
    g.beginPath();
    g.arc(x, y, 12.5, 0, Math.PI * 2);
    g.fillStyle = '#ffffff';
    g.shadowColor = 'rgba(0, 0, 0, 0.55)';
    g.shadowBlur = 5 * dpr;
    g.shadowOffsetY = 1.5 * dpr;
    g.fill();
    g.shadowColor = 'transparent';
    g.shadowBlur = g.shadowOffsetY = 0;
    g.font = `14px ${font}`;
    g.fillStyle = '#000000';
    g.fillText(p.pin, x, y + 1);
  }
  const pinned = new Set(put.map((p) => p.place));
  for (const p of places) {
    if (v.k < (p.pin ? p.from * 1.5 : p.from) || (p.pin && !pinned.has(p))) continue;
    const [x, y] = toScreen(v, w, h, p.x, p.z);
    if (!inView(x, y)) continue;
    const big = p.kind === 'sight' || p.kind === 'far';
    const size = big ? 14 : p.kind === 'play' ? 12.5 : p.rank >= 200 ? 12.5 : 11.5;
    g.font = `${p.kind === 'green' ? 'italic ' : ''}${p.kind === 'hall' && p.rank < 200 ? 500 : 650} ${size}px ${font}`;
    const lines = wrapped(g, shortName(p.n), big || p.pin ? 180 : 112);
    const wide = Math.max(...lines.map((t) => widthOf(g, t)));
    const tall = lines.length * size * 1.12;
    // (a pin's name is under it, clear of it)
    const top = p.pin ? y + 17 : y - tall / 2;
    const box: Put['box'] = [x - wide / 2, top, x + wide / 2, top + tall];
    if (!taken.take(box, 3)) continue;
    put.push({ box: [box[0] - 4, box[1] - 4, box[2] + 4, box[3] + 4], place: p });
    lines.forEach((t, i) => say(t, x, top + (i + 0.5) * size * 1.12, size, p.kind === 'green' ? INK.green : INK.name));
  }
  // the streets, along themselves
  if (v.k > 0.28) {
    for (const s of streetLines()) {
      const size = s.half >= 6 ? 12 : 10.5;
      if (s.half * 2 * v.k < (s.half >= 6 ? 4 : 7)) continue;
      g.font = `600 ${size}px ${font}`;
      const wide = widthOf(g, s.n);
      for (const at of nameSpots(s, wide / v.k, 460 / v.k)) {
        const [x, y] = toScreen(v, w, h, at.x, at.z);
        if (!inView(x, y)) continue;
        const [c, d] = [Math.abs(Math.cos(at.a)), Math.abs(Math.sin(at.a))];
        const [hw, hh] = [(wide * c + size * d) / 2, (wide * d + size * c) / 2];
        if (!taken.take([x - hw, y - hh, x + hw, y + hh], 1)) continue;
        g.save();
        g.translate(x, y);
        g.rotate(at.a);
        say(s.n, 0, 0, size, INK.street);
        g.restore();
      }
    }
  }
  return put;
}

/** On as few lines as `most` pixels allows, as evenly as they come */
function wrapped(g: CanvasRenderingContext2D, text: string, most: number): string[] {
  if (widthOf(g, text) <= most) return [text];
  const words = text.split(' ');
  if (words.length < 2) return [text];
  let best = [text];
  let bestWide = Infinity;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const wide = Math.max(widthOf(g, two[0]), widthOf(g, two[1]));
    if (wide < bestWide) [best, bestWide] = [two, wide];
  }
  return best;
}

/** What moves: you, your ride, whoever else is here, and what's picked */
function drawBlips(g: CanvasRenderingContext2D, v: MapView, w: number, h: number, dpr: number, s: PlayerState, picked: Picked | null, t: number) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const dot = (x: number, z: number, r: number, ink: string) => {
    const [px, py] = toScreen(v, w, h, x, z);
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI * 2);
    g.fillStyle = ink;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#101418';
    g.stroke();
  };
  for (const o of mapBlips.others) dot(o.x, o.z, 5.5, '#5cc8ff');
  if (s.mode !== 'ride') {
    dot(s.ride.x, s.ride.z, 6.5, '#ffffff');
    const [px, py] = toScreen(v, w, h, s.ride.x, s.ride.z);
    g.fillStyle = '#101418';
    g.fillRect(px - 3, py - 1, 6, 2);
  }
  if (picked) {
    const [px, py] = toScreen(v, w, h, picked.x, picked.z);
    const bob = Math.sin(t * 4) * 1.5;
    g.beginPath();
    g.moveTo(px, py);
    g.bezierCurveTo(px - 4, py - 9, px - 10, py - 13, px - 10, py - 20 + bob);
    g.arc(px, py - 20 + bob, 10, Math.PI, 0);
    g.bezierCurveTo(px + 10, py - 13, px + 4, py - 9, px, py);
    g.fillStyle = '#e8384f';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.beginPath();
    g.arc(px, py - 20 + bob, 3.6, 0, Math.PI * 2);
    g.fillStyle = '#ffffff';
    g.fill();
  }
  // you: an arrow the way you face, a ring going out from it; off the edge
  // of the view, at the edge, pointing to where you are
  let [px, py] = toScreen(v, w, h, s.x, s.z);
  const away = px < 16 || py < 16 || px > w - 16 || py > h - 16;
  let turn = -s.facing;
  if (away) {
    const [dx, dy] = [px - w / 2, py - h / 2];
    const f = Math.min((w / 2 - 24) / Math.max(1e-6, Math.abs(dx)), (h / 2 - 24) / Math.max(1e-6, Math.abs(dy)));
    [px, py] = [w / 2 + dx * f, h / 2 + dy * f];
    turn = Math.atan2(dx, -dy);
  } else {
    const beat = (t * 0.7) % 1;
    g.beginPath();
    g.arc(px, py, 12 + beat * 20, 0, Math.PI * 2);
    g.strokeStyle = INK.you;
    g.globalAlpha = (1 - beat) * 0.8;
    g.lineWidth = 2;
    g.stroke();
    g.globalAlpha = 1;
  }
  g.save();
  g.translate(px, py);
  g.rotate(turn);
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

/* --- The map, open ------------------------------------------------------------------------- */

const PAN_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1],
  KeyS: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};
/** Pixels a second, with a key held */
const PAN_SPEED = 720;
/** The zoom you left it at, for next time */
let lastZoom = ZOOM.start;

const WHAT: Record<MapPlace['kind'], string> = { play: 'Something to do', sight: 'Landmark', hall: 'Building', green: 'Outdoors', far: 'Out in the city' };

export function CampusMap({
  player,
  far,
  touch,
  still,
  goto,
  onGo,
  onClose,
}: {
  player: RefObject<PlayerState>;
  /** the places out beyond the campus, for their names */
  far: MapPlace[];
  touch: boolean;
  /** less motion, please */
  still: boolean;
  /** the Go to… list */
  goto: ReactNode;
  onGo: (to: Picked) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  /** (what the drawing loop reads: kept up with the state) */
  const live = useRef({ picked, far, still });
  useEffect(() => {
    live.current = { picked, far, still };
  });

  /** where the view's going, which it eases to; and whether it goes with you */
  const goal = useRef<MapView>({ x: 0, z: 0, k: lastZoom });
  const view = useRef<MapView>({ x: 0, z: 0, k: lastZoom });
  const follow = useRef(true);
  const size = useRef<[number, number]>([1, 1]);
  const put = useRef<Put[]>([]);
  const dirty = useRef(true);
  const held = useRef(new Set<string>());

  useEffect(() => {
    const el = box.current!;
    const s = player.current!;
    goal.current = { x: s.x, z: s.z, k: lastZoom };
    view.current = { ...goal.current, k: lastZoom * (live.current.still ? 1 : 0.86) };
    mapBlips.open = true;
    el.focus({ preventScroll: true });
    const font = getComputedStyle(under.current ?? el).fontFamily || 'sans-serif';
    let dpr = 1;
    const fit = () => {
      const r = el.getBoundingClientRect();
      // (in the window's own pixels: it may be drawn scaled)
      size.current = [Math.max(1, el.clientWidth || r.width), Math.max(1, el.clientHeight || r.height)];
      dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const c of [under.current!, over.current!]) {
        c.width = Math.round(size.current[0] * dpr);
        c.height = Math.round(size.current[1] * dpr);
      }
      dirty.current = true;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    const again = () => (dirty.current = true);
    let chunks = -1;
    let frame = 0;
    let was = performance.now();
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - was) / 1000);
      was = now;
      const [w, h] = size.current;
      const to = goal.current;
      const v = view.current;
      let [dx, dy] = [0, 0];
      for (const code of held.current) {
        const p = PAN_KEYS[code];
        if (p) [dx, dy] = [dx + p[0], dy + p[1]];
      }
      if (dx || dy) {
        follow.current = false;
        const d = Math.hypot(dx, dy);
        goal.current = { ...to, x: to.x + (dx / d) * (PAN_SPEED / to.k) * dt, z: to.z + (dy / d) * (PAN_SPEED / to.k) * dt };
      } else if (follow.current && player.current) goal.current = { ...to, x: player.current.x, z: player.current.z };
      const g = goal.current;
      if (g.x !== v.x || g.z !== v.z || g.k !== v.k) {
        const e = live.current.still ? 1 : 1 - Math.exp(-dt * 16);
        // (the zoom by ratio, so it's as quick in as out)
        const k = v.k * Math.pow(g.k / v.k, e);
        const next = { x: v.x + (g.x - v.x) * e, z: v.z + (g.z - v.z) * e, k };
        const there = Math.abs(g.x - next.x) * k < 0.05 && Math.abs(g.z - next.z) * k < 0.05 && Math.abs(g.k / k - 1) < 0.0005;
        view.current = there ? { ...g } : next;
        dirty.current = true;
      }
      // (more of the city's arrived, or gone)
      if (outskirts.chunks.size !== chunks) {
        chunks = outskirts.chunks.size;
        dirty.current = true;
      }
      if (dirty.current) {
        dirty.current = false;
        const c = under.current!.getContext('2d');
        if (c) put.current = drawMap(c, view.current, w, h, dpr, font, live.current.far, again);
      }
      const c = over.current!.getContext('2d');
      if (c && player.current) drawBlips(c, view.current, w, h, dpr, player.current, live.current.picked, live.current.still ? 0 : now / 1000);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      mapBlips.open = false;
      mapBlips.others.length = 0;
      lastZoom = goal.current.k;
    };
  }, [player]);

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    const f = r.width ? size.current[0] / r.width : 1;
    return [(e.clientX - r.left) * f, (e.clientY - r.top) * f];
  };
  /** As far out as there's anything to see: the cities once they're in, the campus till then */
  const least = () => (outskirts.worlds.length ? ZOOM.min : 0.8 * Math.min(size.current[0] / (CORE.maxX - CORE.minX), size.current[1] / (CORE.maxZ - CORE.minZ)));
  const zoom = (by: number, px = size.current[0] / 2, py = size.current[1] / 2) => {
    // (going with you, it's you that stays put)
    goal.current = follow.current ? { ...goal.current, k: zoomAt(goal.current, 0, 0, 0, 0, by, least()).k } : zoomAt(goal.current, ...size.current, px, py, by, least());
  };
  const centre = () => {
    follow.current = true;
    if (goal.current.k < 0.5) goal.current = { ...goal.current, k: ZOOM.start };
  };
  const pick = (px: number, py: number) => {
    const hit = put.current.find((p) => px >= p.box[0] && px <= p.box[2] && py >= p.box[1] && py <= p.box[3]);
    if (hit) {
      const p = hit.place;
      setPicked({ n: p.n, x: p.x, z: p.z, place: p });
      return;
    }
    const [x, z] = toWorld(view.current, ...size.current, px, py);
    const b = buildingAt(x, z);
    const place = b?.name ? campusPlaces().find((p) => p.n === b.name) : undefined;
    setPicked(place ? { n: place.n, x: place.x, z: place.z, place } : { n: b?.name ?? 'This spot', x, z });
  };

  /* --- Fingers and the mouse: one drags, two pinch, and a tap picks */
  const down = useRef(new Map<number, [number, number]>());
  const moved = useRef(0);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!down.current.size) moved.current = 0;
    down.current.set(e.pointerId, at(e));
  };
  const onMove = (e: React.PointerEvent) => {
    const was = down.current.get(e.pointerId);
    if (!was) return;
    const now = at(e);
    const other = [...down.current].find(([id]) => id !== e.pointerId)?.[1];
    const [dx, dy] = [now[0] - was[0], now[1] - was[1]];
    moved.current += Math.hypot(dx, dy);
    if (moved.current < 5 && !other) return;
    follow.current = false;
    const g = goal.current;
    if (other) {
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]) || 1;
      const after = Math.hypot(now[0] - other[0], now[1] - other[1]) || 1;
      goal.current = zoomAt({ ...g, x: g.x - dx / 2 / g.k, z: g.z - dy / 2 / g.k }, ...size.current, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2, after / before, least());
    } else goal.current = { ...g, x: g.x - dx / g.k, z: g.z - dy / g.k };
    // (under the finger, not after it)
    view.current = { ...goal.current };
    dirty.current = true;
    down.current.set(e.pointerId, now);
  };
  const onUp = (e: React.PointerEvent) => {
    if (!down.current.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && moved.current < 5) pick(...at(e));
  };
  // (React's own wheel listener can't stop the page from scrolling)
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    wheel.current = (e) => {
      e.preventDefault();
      e.stopPropagation();
      zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1))) * (e.ctrlKey ? 0.01 : 0.0022)), ...at(e));
    };
  });
  useEffect(() => {
    const el = over.current!;
    const onWheel = (e: WheelEvent) => wheel.current(e);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const canGo = !!picked && ((picked.x > CORE.minX && picked.x < CORE.maxX && picked.z > CORE.minZ && picked.z < CORE.maxZ) || picked.place?.kind === 'far' || !!regionAt(picked.x, picked.z));
  const go = () => picked && canGo && onGo(picked);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const own = e.target === e.currentTarget;
    if (e.code === 'KeyM') {
      if (!e.repeat) onClose();
    } else if (!own) return;
    else if (PAN_KEYS[e.code]) held.current.add(e.code);
    else if (e.key === '+' || e.key === '=') zoom(1.35);
    else if (e.key === '-' || e.key === '_') zoom(1 / 1.35);
    else if (e.code === 'KeyC') centre();
    else if (e.code === 'Enter') go();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const me = player.current;
  return (
    <div
      ref={box}
      className="campus-map"
      id="campus-map"
      role="dialog"
      aria-label="Map of the campus"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => held.current.delete(e.code)}
      onBlur={() => held.current.clear()}
      // (none of it's a click into the view behind)
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <canvas ref={under} aria-hidden />
      <canvas ref={over} role="img" aria-label="The campus from above, with you on it" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
      <div className="campus-map-top">
        <p className="campus-map-title">Map</p>
        {goto}
        <button type="button" className="mac-button" aria-label="Close the map" title="Close (M)" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="campus-map-zoom">
        <button type="button" className="mac-button campus-icon-button" aria-label="Zoom in" onClick={() => zoom(1.6)}>
          +
        </button>
        <button type="button" className="mac-button campus-icon-button" aria-label="Zoom out" onClick={() => zoom(1 / 1.6)}>
          −
        </button>
        <button type="button" className="mac-button campus-icon-button" aria-label="Centre on me" title="Centre on me (C)" onClick={centre}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M8 1.5 13 14 8 11.2 3 14Z" fill="currentColor" />
          </svg>
        </button>
      </div>
      {picked && (
        <div className="campus-map-card" role="group" aria-label={picked.n} aria-live="polite" style={{ '--pin': picked.place?.pin ? 1 : 0 } as CSSProperties}>
          <p className="campus-map-name">
            {picked.place?.pin && <span aria-hidden>{picked.place.pin} </span>}
            {picked.n}
          </p>
          <p className="campus-map-far">
            {picked.place ? `${WHAT[picked.place.kind]} · ` : ''}
            {me ? wayTo(me.x, me.z, picked.x, picked.z) : ''}
          </p>
          <div className="campus-map-buttons">
            <button type="button" className="mac-button" onClick={() => setPicked(null)}>
              Clear
            </button>
            {canGo && (
              <button type="button" className="mac-button default" onClick={go}>
                Go there
              </button>
            )}
          </div>
        </div>
      )}
      <p className="campus-map-credit">
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap contributors
        </a>
      </p>
      {!picked && (
        <p className="campus-hint campus-map-hint">
          {promptsOf(touch ? TOUCH_MAP_HINT : MAP_HINT).map((p, i) => (
            <span key={i}>
              {p.key && <kbd>{p.key}</kbd>}
              {p.text}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
