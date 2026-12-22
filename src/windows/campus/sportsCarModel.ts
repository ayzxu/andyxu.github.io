/* sportsCarModel — the shapes of the four sports cars (sportsCars.ts says
   what they are and how they drive). Each is described by its lines (see
   carKit.ts): the body's, nose to tail, and the outline of the glass, and
   then dressed in what makes it itself: lamps, intakes, wings, pipes.
   What's the same for all of them is built the same way: arches cut round
   the wheels with a rolled lip, a cabin you can see into (seats, dash,
   belts) through a hole cut in the body just where the glass sits, doors
   that open, a flat floor.

   Everything faces +z with the origin on the road between the wheels, and
   the driver sits on the left (+x). Built the first time each is wanted,
   and kept: the garage's car, the one you're in and every one in the
   traffic share the same few geometries. */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Stock, blade, curve, downTo, joined, loft, outward, plate, stations, steps, type Band, type Hole, type Knots, type Line, type P3, type Shade, type Side, type Skin, type Stuff } from './carKit';
import { CAR_SIZE, type CarBody } from './sportsCars';
import { caliper, plainWheel } from './carWheels';

/* --- What a car is drawn from --------------------------------------------------- */

/** A point of an outline seen from above, and how high it is */
type Spot = { x: number; z: number; y: number };

type Shape = {
  /** the ends of the body */
  nose: number;
  tail: number;
  /** the body's lines, from the middle of the top round to the bottom
      edge: middle, bonnet, crest of the wings, shoulder, waist, hip, sill */
  lines: Line[];
  /** how far the nose and the tail are swept back at the sides (metres per m² across), and over how long */
  bow: { nose: [number, number]; tail: [number, number] };
  /** how far the middle of the nose and tail faces stand out */
  bulge: [number, number];
  /** intakes and grilles: holes in the skin of the body, the nose, the tail */
  holes?: { body?: Hole[]; nose?: Hole[]; rear?: Hole[] };
  /** stripes and the like: parts of the skins that aren't in the car's paint */
  bands?: { body?: Band[]; nose?: Band[]; roof?: Band[] };
  /** gap between tyre and arch */
  gap: number;
  /** the bottom of the glass: where its corners are (a at the windscreen
      pillar, c at the back) and its middle front and back; and the same
      for the roof's edge */
  glass: { front: number; a: [number, number]; c: [number, number]; back: number; side: number };
  roof: { front: Spot; a: Spot; c: Spot; back: Spot; crown: number; side: number };
  /** how much the panes bow out: windscreen, sides, back */
  bow3: [number, number, number];
  /** pillars, as a part of each run of glass: windscreen's edge, front of
      the side glass, where the door's glass ends, back of the side glass, back window's edge */
  pillars: { screen: number; front: number; door: number; rear: number; back: number };
  pillar: Stuff;
  pillarShade?: Shade;
  roofStuff: Stuff;
  roofShade?: Shade;
  /** the back window: glass, or none (its panels are the dressing's) */
  backGlass: boolean;
  /** the door: from and to, along the car, and how low it reaches */
  door: { back: number; front: number; low: number };
  /** cabin floor, front bulkhead and back bulkhead */
  cabin: { floor: number; dash: number; bulkhead: number; seatColour: string; accent: string; brakes?: string };
  dress(c: Car): void;
};

/** The car on the bench: its stock of parts, and the skins to put them on */
type Car = {
  k: Stock;
  shape: Shape;
  body: Skin;
  nose: Skin;
  rear: Skin;
  /** the glass all round: [0…1 round the back, …2 the side to the windscreen pillar, …3 the windscreen; 0 roof … 1 bottom] */
  wall: Skin;
  /** the roof: [0 back … 1 front, 0 middle … 1 side] */
  roof: Skin;
  /** the body skin's height over a point on the ground, by the cabin */
  top(x: number, z: number): number;
  /** the ends of the exhausts, in the car's space (left ones; mirrored unless on the middle) */
  pipes: P3[];
};

const BLACK = '#0b0c0e';
const COAL = '#17181b';
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/* --- Putting one together --------------------------------------------------------- */

const rounded = (w: number, h: number, d: number, r = 0.03, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

function assemble(id: CarBody, shape: Shape, coarse = false): Car {
  const k = new Stock(coarse);
  const size = CAR_SIZE[id];
  const [NB, NL] = shape.bow.nose;
  const [TB, TL] = shape.bow.tail;
  const ramp = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const body = loft(shape.lines, (p) => {
    const z = p[2];
    const x2 = p[0] * p[0];
    p[2] -= NB * x2 * ramp((z - (shape.nose - NL)) / NL);
    p[2] += TB * x2 * ramp((shape.tail + TL - z) / TL);
  });
  const last = shape.lines.length - 1;

  /* the faces of the nose and the tail: stretched over the end of the body,
     [0 middle … 1 side, 0 bottom … 1 top] */
  const face = (z: number, bulge: number): Skin => {
    const t0 = body(z, 0);
    const b1 = body(z, last);
    const b0: P3 = [0, b1[1], z];
    return (x, y) => {
      const ct = body(z, 3 * x);
      const cr = body(z, last - (last - 3) * y);
      const c3 = body(z, 3);
      const cb: P3 = [b1[0] * x, b1[1], mix(b0[2], b1[2], x * x)];
      const cl: P3 = [0, mix(b0[1], t0[1], y), z];
      const p: P3 = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        const corners = (1 - x) * (1 - y) * b0[i] + x * (1 - y) * b1[i] + (1 - x) * y * t0[i] + x * y * c3[i];
        p[i] = (1 - y) * cb[i] + y * ct[i] + (1 - x) * cl[i] + x * cr[i] - corners;
      }
      p[2] += bulge * (1 - x ** 4) * 4 * y * (1 - y);
      return p;
    };
  };
  const nose = face(shape.nose, shape.bulge[0]);
  const rear = face(shape.tail, -shape.bulge[1]);
  rear.flipped = true;

  /* the glass round the cabin, and the roof on it */
  const g = shape.glass;
  const r = shape.roof;
  const top = (x: number, z: number) => {
    let lo = 0;
    let hi = 3.4;
    if (x <= 0) return body(z, 0)[1];
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      if (body(z, m)[0] < x) lo = m;
      else hi = m;
    }
    return body(z, (lo + hi) / 2)[1];
  };
  const low = (u: number): P3 => {
    if (u <= 1) {
      const t = u;
      const z = mix(g.back, g.c[1], t * t);
      return [g.c[0] * t, 0, z];
    }
    if (u <= 2) {
      const t = u - 1;
      return [mix(g.c[0], g.a[0], t) + g.side * 4 * t * (1 - t), 0, mix(g.c[1], g.a[1], t)];
    }
    const t = 3 - u;
    return [g.a[0] * t, 0, mix(g.front, g.a[1], t * t)];
  };
  const high = (u: number): P3 => {
    if (u <= 1) {
      const t = u;
      return [r.c.x * t, mix(r.back.y, r.c.y, t * t), mix(r.back.z, r.c.z, t * t)];
    }
    if (u <= 2) {
      const t = u - 1;
      const b = 4 * t * (1 - t);
      return [mix(r.c.x, r.a.x, t) + r.side * b, mix(r.c.y, r.a.y, t) + r.crown * 0.8 * b, mix(r.c.z, r.a.z, t)];
    }
    const t = 3 - u;
    return [r.a.x * t, mix(r.front.y, r.a.y, t * t), mix(r.front.z, r.a.z, t * t)];
  };
  // (the bottom edge's heights are asked for over and over: kept)
  const heights = new Map<number, number>();
  const wall: Skin = (u, v) => {
    const b = low(u);
    let y = heights.get(u);
    if (y === undefined) {
      if (heights.size > 4000) heights.clear();
      heights.set(u, (y = top(b[0], b[2]) - 0.02));
    }
    const h = high(u);
    const e = 1e-3;
    const seg = u <= 1 ? 0 : u <= 2 ? 1 : 2;
    const a = low(Math.max(seg, u - e));
    const c = low(Math.min(seg + 1, u + e));
    const l = Math.hypot(c[0] - a[0], c[2] - a[2]) || 1;
    const t = u - seg;
    const edge = seg === 0 ? 1 - t ** 4 : seg === 1 ? 1 - (2 * t - 1) ** 4 : 1 - (1 - t) ** 4;
    const out = [shape.bow3[2], shape.bow3[1], shape.bow3[0]][seg] * edge * 4 * v * (1 - v);
    return [mix(h[0], b[0], v) + ((c[2] - a[2]) / l) * out, mix(h[1], y, v), mix(h[2], b[2], v) - ((c[0] - a[0]) / l) * out];
  };
  const mid = (p: number): P3 => [0, mix(r.back.y, r.front.y, p) + r.crown * 4 * p * (1 - p), mix(r.back.z, r.front.z, p)];
  const roof: Skin = (p, q) => {
    const back = high(q);
    const front = high(3 - q);
    const side = high(1 + p);
    const m = mid(p);
    const c0 = high(0);
    const c1 = high(1);
    const f0 = high(3);
    const f1 = high(2);
    const out: P3 = [0, 0, 0];
    for (let i = 0; i < 3; i++)
      out[i] = (1 - p) * back[i] + p * front[i] + (1 - q) * m[i] + q * side[i] - ((1 - p) * (1 - q) * c0[i] + (1 - p) * q * c1[i] + p * (1 - q) * f0[i] + p * q * f1[i]);
    return out;
  };

  const car: Car = { k, shape, body, nose, rear, wall, roof, top, pipes: [] };

  /* the body: arches cut round the wheels, the cabin's hole, the doors' */
  const wheels = [
    { z: size.wheelbase / 2, r: size.wheelR[0], x: size.track[0] },
    { z: -size.wheelbase / 2, r: size.wheelR[1], x: size.track[1] },
  ];
  const arch = (w: (typeof wheels)[number]) => w.r + shape.gap;
  const archCut = (z: number) => {
    for (const w of wheels) {
      const R = arch(w);
      const d = z - w.z;
      if (Math.abs(d) < R - 1e-4) return downTo(body, z, w.r + Math.sqrt(R * R - d * d), 2, last);
    }
    return last;
  };
  /** half as wide as the hole in the body is at z */
  const hole = (z: number) => {
    if (z >= g.front || z <= g.back) return -1;
    let x: number;
    if (z > g.a[1]) x = g.a[0] * Math.sqrt((g.front - z) / (g.front - g.a[1]));
    else if (z < g.c[1]) x = g.c[0] * Math.sqrt((z - g.back) / (g.c[1] - g.back));
    else {
      const t = (z - g.c[1]) / (g.a[1] - g.c[1]);
      x = mix(g.c[0], g.a[0], t) + g.side * 4 * t * (1 - t);
    }
    return x - 0.028;
  };
  const roundTo = (z: number, x: number) => {
    let lo = 0;
    let hi = 3.4;
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      if (body(z, m)[0] < x) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  };
  const cabinCut = (z: number) => {
    const x = hole(z);
    return x <= 0 ? 0 : roundTo(z, x);
  };
  const doorLow = (z: number) => downTo(body, z, shape.door.low, 3, last);
  const { door } = shape;
  // how many steps round an arch
  const round = coarse ? 9 : 22;
  const zs = stations(
    steps(shape.tail, shape.nose, coarse ? 14 : 46),
    (coarse ? [0.02] : [0.004, 0.012, 0.025, 0.045, 0.075]).flatMap((d) => [shape.nose - d, shape.tail + d]),
    wheels.flatMap((w) => {
      const R = arch(w);
      return [...steps(0, Math.PI, round).map((a) => w.z - Math.cos(a) * (R - 0.0004)), w.z - R, w.z + R];
    }),
    steps(0, 1, coarse ? 4 : 8).flatMap((t) => [mix(g.front, g.a[1], t * t), mix(g.back, g.c[1], t * t)]),
    [door.back, door.front],
  );
  const ss = coarse ? steps(0, last, last * 2) : stations(steps(0, 1, 4), steps(1, 2, 5), steps(2, 3, 6), steps(3, last, 4 * (last - 3)));
  // (the shut lines round the doors: a gap you can just see into)
  const cut = shape.holes?.body ?? [];
  const inDoor = (z: number) => z > door.back - 1e-6 && z < door.front + 1e-6;
  for (const [from, to] of [
    [shape.tail, door.back],
    [door.back, door.front],
    [door.front, shape.nose],
  ]) {
    const run = zs.filter((z) => z >= from - 1e-9 && z <= to + 1e-9);
    const isDoor = from === door.back;
    k.skin('paint', body, run, ss, { from: isDoor ? doorLow : cabinCut, to: archCut, holes: cut, bands: shape.bands?.body });
  }
  k.skin('paint', nose, steps(0, 1, coarse ? 5 : 14), steps(0, 1, coarse ? 4 : 9), { holes: shape.holes?.nose, bands: shape.bands?.nose });
  k.skin('paint', rear, steps(0, 1, coarse ? 5 : 14), steps(0, 1, coarse ? 4 : 9), { holes: shape.holes?.rear });

  /* the arches: a rolled lip, the well behind it, and the floor */
  const deep = 0.5;
  /** how far in the well can go at a point, and still be under the skin (a
      low bonnet between high wings) */
  const under = (y: number, z: number) => {
    let x = deep;
    while (x < 0.8 && top(x, z) < y + 0.015) x += 0.02;
    return x;
  };
  for (const w of wheels) {
    const R = arch(w);
    const ring = steps(0, Math.PI, round).map((a) => {
      const z = w.z - Math.cos(a) * (R - 0.0004);
      const p = body(z, archCut(z));
      return { p, d: under(p[1], p[2]), n: [0, -Math.sin(a), Math.cos(a)] as P3 };
    });
    for (let i = 0; i + 1 < ring.length; i++) {
      const [a, b] = [ring[i], ring[i + 1]];
      const inTo = (p: P3, x: number): P3 => [x < 0 ? p[0] + x : x, p[1], p[2]];
      k.bend('paint', [a.p, b.p, inTo(b.p, -0.025), inTo(a.p, -0.025)], [a.n, b.n, b.n, a.n]);
      k.bend('trim', [inTo(a.p, -0.025), inTo(b.p, -0.025), inTo(b.p, b.d), inTo(a.p, a.d)], [a.n, b.n, b.n, a.n], COAL);
      // the well's inside
      k.face('trim', [inTo(a.p, a.d), inTo(b.p, b.d), [b.d, 0.14, b.p[2]], [a.d, 0.14, a.p[2]]], [1, 0, 0], COAL);
    }
    // and down from the axle to the sill, in front and behind
    for (const s of [1, -1]) {
      const z = w.z + s * (R - 0.0004);
      const at = s > 0 ? z + 0.0008 : z - 0.0008;
      const from = downTo(body, at, w.r, 2, last);
      const edge = steps(from, last, 5).map((q) => body(at, q));
      for (let i = 0; i + 1 < edge.length; i++) {
        const [a, b] = [edge[i], edge[i + 1]];
        k.face('trim', [a, b, [deep, b[1], b[2]], [deep, a[1], a[2]]], [0, 0, -s], COAL);
      }
    }
  }
  const floors = stations(
    [shape.tail, shape.nose, 0],
    wheels.flatMap((w) => [w.z - arch(w), w.z + arch(w), w.z - arch(w) + 1e-3, w.z + arch(w) - 1e-3]),
  );
  for (let i = 0; i + 1 < floors.length; i++) {
    const [a, b] = [floors[i], floors[i + 1]];
    const m = (a + b) / 2;
    const inside = wheels.some((w) => Math.abs(m - w.z) < arch(w));
    const pa = body(a, last);
    const pb = body(b, last);
    k.face('trim', [[0, pa[1], a], [inside ? deep : pa[0], pa[1], pa[2]], [inside ? deep : pb[0], pb[1], pb[2]], [0, pb[1], b]], [0, -1, 0], COAL);
  }

  /* the roof and the pillars, outside and (dark) inside */
  const inner = -0.022;
  const lining = '#1b1c20';
  const PS = shape.pillars;
  const pillar = (u0: number, u1: number, part = 'body', side: Side = 0, stuff: Stuff = shape.pillar, shade = shape.pillarShade, v0 = 0, v1 = 1) => {
    const keep = k.part;
    k.part = part;
    const us = stations(steps(u0, u1, Math.max(2, Math.ceil((u1 - u0) * (coarse ? 4 : 12)))), [1, 2].filter((u) => u > u0 && u < u1));
    k.skin(stuff, wall, us, steps(v0, v1, v1 - v0 < 0.3 ? 1 : coarse ? 3 : 8), { shade, side });
    if (!coarse) k.skin('trim', wall, us, steps(v0, v1, 4), { off: inner, inside: true, shade: lining, side });
    k.part = keep;
  };
  k.skin(shape.roofStuff, roof, steps(0, 1, coarse ? 4 : 9), steps(0, 1, coarse ? 3 : 7), { shade: shape.roofShade, bands: shape.bands?.roof });
  if (!coarse) k.skin('trim', roof, steps(0, 1, 5), steps(0, 1, 4), { off: inner, inside: true, shade: lining });
  const uDoor = 1 + PS.door;
  pillar(2 - PS.front, 2 + PS.screen);
  if (PS.rear > 0 || PS.back > 0) pillar(1 - PS.back, 1 + PS.rear);
  // rails along the top and the bottom of the glass
  const RAIL = 0.055;
  pillar(1 + PS.rear, 2 - PS.front, 'body', 0, shape.pillar, shape.pillarShade, 0, RAIL);
  pillar(2 + PS.screen, 3, 'body', 0, 'gloss', BLACK, 0, 0.05);
  pillar(2 + PS.screen, 3, 'body', 0, 'gloss', BLACK, 0.95, 1);

  /* the glass */
  const pane = (u0: number, u1: number, v0: number, v1: number, shade: Shade, side: Side = 0) => {
    // (from far off it's simply black: there's nothing drawn behind it)
    if (coarse) k.skin('gloss', wall, steps(u0, u1, 3), steps(v0, v1, 2), { shade: '#12171b', side });
    else k.skin('glass', wall, steps(u0, u1, Math.max(3, Math.ceil((u1 - u0) * 14))), steps(v0, v1, 6), { shade, off: -0.006, side });
  };
  pane(2 + PS.screen, 3, 0.05, 0.95, ['#10181d', 0.34]);
  if (shape.backGlass) {
    pillar(0, 1 - PS.back, 'body', 0, 'gloss', BLACK, 0, 0.06);
    pillar(0, 1 - PS.back, 'body', 0, 'gloss', BLACK, 0.93, 1);
    pane(0, 1 - PS.back, 0.06, 0.93, ['#0a0f12', 0.62]);
  }
  if (uDoor - 0.03 > 1 + PS.rear + 0.02) {
    pane(1 + PS.rear, uDoor - 0.03, RAIL, 1, ['#0b1114', 0.55]);
    pillar(uDoor - 0.03, uDoor, 'body', 0, 'gloss', BLACK, RAIL, 1);
  }

  /* the doors: skin, lining and glass, each its own part, to open */
  const lid: [string, Side][] = [
    ['left', 1],
    ['right', -1],
  ];
  const run = zs.filter(inDoor);
  for (const [part, side] of lid) {
    k.part = part;
    k.skin('paint', body, run, ss, { from: cabinCut, to: doorLow, holes: cut, bands: shape.bands?.body, side });
    pane(uDoor, 2 - PS.front, RAIL, 1, ['#0b1114', 0.5], side);
    if (coarse) continue;
    // inside: a lining set in from the skin, and the edges all round
    const thick = -0.075;
    k.skin('trim', body, stations(steps(door.back + 0.012, door.front - 0.012, 8)), steps(2, last, 14), { from: (z) => cabinCut(z) + 0.03, to: (z) => doorLow(z) - 0.03, off: thick, inside: true, shade: '#1f2024', side });
    for (const z of [door.back, door.front]) {
      const a = cabinCut(z);
      const b = doorLow(z);
      const sgn = z === door.front ? 1 : -1;
      const line = steps(a, b, 8).map((q) => ({ o: body(z, q), n: outward(body, z, q, -sgn, q > 0.1 ? -1 : 1) }));
      for (let i = 0; i + 1 < line.length; i++) {
        const [p, q] = [line[i], line[i + 1]];
        const back = (e: typeof p): P3 => [e.o[0] + e.n[0] * thick, e.o[1] + e.n[1] * thick, e.o[2]];
        k.face('trim', [p.o, q.o, back(q), back(p)], [0, 0, sgn], COAL, side);
      }
    }
    for (const [at, up] of [
      [cabinCut, 1],
      [doorLow, -1],
    ] as const) {
      for (let i = 0; i + 1 < run.length; i++) {
        const [a, b] = [run[i], run[i + 1]].map((z) => {
          const s = at(z);
          const n = outward(body, z, s, 1, s > 0.1 ? -1 : 1);
          const o = body(z, s);
          return { o, i: [o[0] + n[0] * thick, o[1] + n[1] * thick, o[2]] as P3 };
        });
        k.face('trim', [a.o, b.o, b.i, a.i], [0, up, 0], COAL, side);
      }
    }
  }
  k.part = 'body';
  // the hole they leave: its sill and its jambs
  if (!coarse) {
    for (let i = 0; i + 1 < run.length; i++) {
      const [a, b] = [run[i], run[i + 1]].map((z) => body(z, doorLow(z)));
      k.face('trim', [a, b, [0.6, b[1] - 0.01, b[2]], [0.6, a[1] - 0.01, a[2]]], [0, 1, 0], '#26272b');
    }
    for (const z of [door.back, door.front]) {
      const line = steps(cabinCut(z), doorLow(z), 8).map((q) => body(z, q));
      const sgn = z === door.front ? -1 : 1;
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]];
        k.face('trim', [a, b, [Math.min(b[0], 0.62), b[1], b[2]], [Math.min(a[0], 0.62), a[1], a[2]]], [0, 0, sgn], COAL);
      }
    }
  }
  // and the fine dark line round them
  const shut: [number, number][] = [
    ...steps(cabinCut(door.back) + 0.02, doorLow(door.back), 7).map((s): [number, number] => [door.back, s]),
    ...steps(door.back, door.front, 6).slice(1).map((z): [number, number] => [z, doorLow(z)]),
    ...steps(doorLow(door.front), cabinCut(door.front) + 0.02, 7).slice(1).map((s): [number, number] => [door.front, s]),
  ];
  k.band('trim', body, shut, 0.007, { steps: 2, shade: '#050506' });

  if (!coarse) cockpit(car);
  shape.dress(car);
  return car;
}

/** The cabin: floor, tunnel, dash with its screens, bulkhead, two seats and
    their belts */
function cockpit({ k, shape, top }: Car) {
  const { floor, dash, bulkhead, seatColour, accent } = shape.cabin;
  const side = 0.7;
  const belt = Math.min(top(0.74, bulkhead + 0.1), top(0.74, dash - 0.1)) - 0.03;
  // (room for the driver's feet under the bonnet)
  const front = Math.min(dash + 0.6, shape.glass.front + 0.02);
  k.face('trim', [[-side, floor, bulkhead], [side, floor, bulkhead], [side, floor, front], [-side, floor, front]], [0, 1, 0], '#151619', 1);
  k.face('trim', [[side, floor - 0.05, bulkhead], [side, floor - 0.05, front], [side, shape.door.low, front], [side, shape.door.low, bulkhead]], [-1, 0, 0], '#1b1c20');
  // ahead of the door and behind it, the sides go right up
  for (const [a, b] of [
    [bulkhead, shape.door.back],
    [shape.door.front, front],
  ])
    if (b - a > 0.02) k.face('trim', [[side, shape.door.low, a], [side, shape.door.low, b], [side, belt, b], [side, belt, a]], [-1, 0, 0], '#1b1c20');
  k.face('trim', [[-side, floor - 0.05, front], [side, floor - 0.05, front], [side, belt, front], [-side, belt, front]], [0, 0, -1], '#101114', 1);
  k.face('trim', [[-side, floor - 0.05, bulkhead], [side, floor - 0.05, bulkhead], [side, belt + 0.06, bulkhead], [-side, belt + 0.06, bulkhead]], [0, 0, 1], '#17181b', 1);

  // the dash: a deep roll across the car, a hood over the dials, a screen in the middle
  const dy = top(0, dash + 0.16) - 0.05;
  const section = new THREE.Shape();
  const far = front - dash;
  // (its top falls away under the bonnet)
  const end = Math.min(0.13, Math.min(...steps(0, side, 6).map((x) => Math.min(top(x, front), top(x, (front + dash) / 2 + 0.1)))) - 0.05 - (dy - 0.13));
  section.moveTo(0, 0);
  section.bezierCurveTo(-0.03, 0.02, -0.03, 0.1, 0.03, 0.13);
  section.lineTo(far, end);
  section.lineTo(far, -0.24);
  section.lineTo(0.2, -0.24);
  section.lineTo(0, 0);
  const roll = new THREE.ExtrudeGeometry(section, { depth: side * 2, bevelEnabled: false, curveSegments: 6 });
  // (drawn in z and y, pushed out across the car)
  roll.rotateY(-Math.PI / 2);
  k.add('trim', roll, { at: [side, dy - 0.13, dash], shade: '#1d1e22' });
  k.add('trim', rounded(0.34, 0.09, 0.16, 0.035), { at: [SEAT_X, dy + 0.025, dash + 0.07], shade: '#141518' });
  // the dials: a rev counter's arc with its red end, a needle, a bar each side
  const dial = (g: THREE.BufferGeometry, x: number, y: number, shade: Shade, turn = 0) => k.add('glow', g.rotateZ(turn).rotateY(Math.PI), { at: [SEAT_X - x, dy + 0.024 + y, dash - 0.0125], shade });
  k.add('gloss', new THREE.PlaneGeometry(0.29, 0.085), { at: [SEAT_X, dy + 0.024, dash - 0.0115], turn: [0, Math.PI, 0], shade: '#060608' });
  dial(new THREE.RingGeometry(0.031, 0.036, 26, 1, 0.9, 3.2), 0, -0.004, ['#dfe9f2', 0.75]);
  dial(new THREE.RingGeometry(0.031, 0.036, 8, 1, 0, 0.85), 0, -0.004, ['#ff3a24', 1]);
  dial(new THREE.PlaneGeometry(0.028, 0.0025).translate(0.014, 0, 0), 0, -0.004, [accent, 1.1], 2.5);
  for (const s of [1, -1]) {
    for (let i = 0; i < 5; i++) dial(new THREE.PlaneGeometry(0.04 + i * 0.006, 0.004), s * 0.09, -0.024 + i * 0.011, i < 3 ? [accent, 0.75] : ['#6f7f8c', 0.4]);
  }
  // the screen in the middle: a map
  const screen = (g: THREE.BufferGeometry, x: number, y: number, shade: Shade, stuff: Stuff = 'glow', up = 0) => k.add(stuff, g.rotateY(Math.PI).translate(-x, y, -0.0115 - up), { at: [0, dy - 0.02, dash - 0.03], turn: [0.25, 0, 0], shade });
  k.add('gloss', rounded(0.27, 0.17, 0.02, 0.01), { at: [0, dy - 0.02, dash - 0.03], turn: [0.25, 0, 0], shade: BLACK });
  screen(new THREE.PlaneGeometry(0.235, 0.135), 0, 0, ['#17313d', 0.5]);
  for (const [w, h, x, y, a, c] of [
    [0.2, 0.004, 0, 0.02, 0.18, '#7f98a6'],
    [0.21, 0.004, -0.005, -0.03, -0.1, '#7f98a6'],
    [0.12, 0.004, 0.05, 0, 1.4, '#7f98a6'],
    [0.12, 0.005, -0.045, 0, 1.75, accent],
    [0.07, 0.005, -0.02, 0.026, 0.18, accent],
  ] as [number, number, number, number, number, string][]) screen(new THREE.PlaneGeometry(w, h).rotateZ(a), x, y, [c, 0.8], 'glow', 0.0006);
  k.add('trim', rounded(side * 1.8, 0.018, 0.02, 0.008), { at: [0, dy - 0.055, dash - 0.02], shade: accent });
  // the tunnel between the seats, and its lever
  k.add('trim', rounded(0.17, 0.2, dash - bulkhead + 0.1, 0.05), { at: [0, floor + 0.09, (dash + bulkhead) / 2], shade: '#202126' });
  k.add('metal', new THREE.CylinderGeometry(0.008, 0.01, 0.1, 8), { at: [0, floor + 0.23, (dash + bulkhead) / 2 + 0.12], turn: [-0.2, 0, 0], shade: '#9a9da2' });
  k.add('gloss', new THREE.SphereGeometry(0.024, 12, 8), { at: [0, floor + 0.285, (dash + bulkhead) / 2 + 0.11], shade: accent });

  // the seats: low buckets, laid back, a headrest in one with them
  const lean = 0.42;
  for (const s of [1, -1]) {
    const x = s * SEAT_X;
    const z = bulkhead + SEAT_AHEAD;
    k.add('trim', rounded(0.46, 0.11, 0.5, 0.045), { at: [x, floor + 0.075, z + 0.17], turn: [-0.12, 0, 0], shade: seatColour });
    for (const b of [1, -1]) k.add('trim', rounded(0.085, 0.13, 0.44, 0.04), { at: [x + b * 0.21, floor + 0.12, z + 0.17], turn: [-0.12, 0, 0], shade: '#141518' });
    const up = (h: number, out = 0): P3 => [0, floor + 0.09 + h * Math.cos(lean) + out * Math.sin(lean), z - 0.05 - h * Math.sin(lean) + out * Math.cos(lean)];
    const at = (dx: number, h: number, out = 0): P3 => {
      const p = up(h, out);
      return [x + dx, p[1], p[2]];
    };
    k.add('trim', rounded(0.44, 0.52, 0.1, 0.045), { at: at(0, 0.27), turn: [-lean, 0, 0], shade: seatColour });
    for (const b of [1, -1]) k.add('trim', rounded(0.075, 0.44, 0.13, 0.035), { at: at(b * 0.205, 0.27, 0.045), turn: [-lean, 0, 0], shade: '#141518' });
    k.add('trim', rounded(0.27, 0.16, 0.085, 0.04), { at: at(0, 0.6), turn: [-lean, 0, 0], shade: '#141518' });
    for (const b of [1, -1]) k.add('matt', rounded(0.035, 0.44, 0.008, 0.003, 1), { at: at(b * 0.075, 0.3, 0.054), turn: [-lean, 0, 0], shade: accent });
  }
}

/** Where the seats are: out from the middle (as sportsCars.ts has the driver), and ahead of the bulkhead */
const SEAT_X = 0.36;
const SEAT_AHEAD = 0.36;

/* --- Bits that go on them --------------------------------------------------------- */

/** An exhaust's end: a tube, polished outside, sooty inside, square to the car's tail */
function pipe(c: Car, x: number, y: number, z: number, r: number, o: { stretch?: number; sides?: number; stuff?: Stuff; shade?: Shade; long?: number } = {}) {
  const { stretch = 1, sides = 20, long = 0.14 } = o;
  const smooth = sides > 8;
  const turn = sides === 6 ? Math.PI / 6 : sides === 4 ? Math.PI / 4 : 0;
  const tube = new THREE.CylinderGeometry(r, r, long, sides, 1, true).rotateY(turn);
  const inside = new THREE.CylinderGeometry(r * 0.84, r * 0.7, long, sides, 1, true).rotateY(turn);
  inside.scale(-1, 1, 1); // (seen from within)
  const lip = new THREE.RingGeometry(r * 0.84, r, sides).rotateZ(turn).rotateX(Math.PI / 2);
  const end = new THREE.CircleGeometry(r * 0.72, sides).rotateX(Math.PI / 2);
  for (const q of smooth ? [] : [tube, inside]) q.computeVertexNormals();
  const place = { at: [x, y, z] as P3, turn: [Math.PI / 2, 0, 0] as P3, scale: [stretch, 1, 1] as P3, side: (x === 0 ? 1 : 0) as Side };
  // (the open end is −y before it's laid down, facing back)
  lip.translate(0, -long / 2, 0);
  end.translate(0, long / 2 - 0.02, 0);
  c.k.add(o.stuff ?? 'chrome', tube, { ...place, shade: o.shade ?? '#d8dade' });
  c.k.add('trim', inside, { ...place, shade: '#0c0c0d' });
  c.k.add(o.stuff ?? 'chrome', lip, { ...place, shade: o.shade ?? '#eceef0' });
  c.k.add('trim', end, { ...place, shade: '#050505' });
  c.pipes.push([x, y, z - long / 2]);
}

/** A door mirror: a pod on a stalk, its glass facing back; on the doors */
function mirror(c: Car, x: number, y: number, z: number, o: { w?: number; h?: number; from?: P3; stuff?: Stuff; shade?: Shade } = {}) {
  const { w = 0.2, h = 0.11 } = o;
  const from = o.from ?? [x - 0.16, y - 0.09, z + 0.04];
  for (const [part, s] of [
    ['left', 1],
    ['right', -1],
  ] as const) {
    c.k.part = part;
    const pod = new THREE.SphereGeometry(1, 16, 10);
    const pos = pod.getAttribute('position') as THREE.BufferAttribute;
    // (blunt behind, where the glass is)
    for (let i = 0; i < pos.count; i++) {
      const pz = pos.getZ(i);
      const q = Math.sqrt(Math.max(0, 1 - pz * pz)) || 1;
      if (pz < 0) pos.setXYZ(i, (pos.getX(i) / q) * Math.min(1, q * 2.2), (pos.getY(i) / q) * Math.min(1, q * 2.2), pz * 0.3);
    }
    pod.scale(w / 2, h / 2, 0.1);
    pod.computeVertexNormals();
    c.k.add(o.stuff ?? 'paint', pod, { at: [s * x, y, z], turn: [0, s * -0.12, 0], shade: o.shade });
    c.k.add('chrome', rounded(w * 0.82, h * 0.72, 0.006, 0.003, 1), { at: [s * x, y, z - 0.031], shade: '#aebfcb' });
    c.k.add('gloss', rod([s * from[0], from[1], from[2]], [s * (x - w * 0.2), y - h * 0.32, z + 0.02], 0.013), { shade: BLACK });
    c.k.part = 'body';
  }
}

function rod(a: P3, b: P3, r: number, r2 = r, sides = 8): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r2, r, va.distanceTo(vb), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** Upright fins under the tail, and the ramp they stand on */
function diffuser(c: Car, o: { y0: number; y1: number; z0: number; z1: number; half: number; fins: number; shade?: Shade; fin?: number }) {
  const { y0, y1, z0, z1, half, fins } = o;
  c.k.face('trim', [[-half, y0, z0], [half, y0, z0], [half * 0.94, y1, z1], [-half * 0.94, y1, z1]], [0, -0.9, -0.4], COAL, 1);
  c.k.face('trim', [[-half, y0 + 0.012, z0], [half, y0 + 0.012, z0], [half * 0.94, y1 + 0.012, z1], [-half * 0.94, y1 + 0.012, z1]], [0, 1, 0], COAL, 1);
  for (let i = 0; i < fins; i++) {
    const x = fins === 1 ? 0 : mix(-half * 0.92, half * 0.92, i / (fins - 1));
    const t = 0.007;
    const low = y0 - (o.fin ?? 0.03);
    const s: [number, number][] = [
      [z0, y0],
      [z1, y1],
      [z1 - 0.02, y1 - 0.02],
      [z1 + 0.03, mix(low, y1, 0.42)],
      [mix(z0, z1, 0.55), low],
      [z0, low],
    ];
    for (const d of [t, -t]) {
      for (let j = 1; j + 1 < s.length; j++) c.k.face('trim', [[x + d, s[0][1], s[0][0]], [x + d, s[j][1], s[j][0]], [x + d, s[j + 1][1], s[j + 1][0]], [x + d, s[j + 1][1], s[j + 1][0]]], [Math.sign(d), 0, 0], o.shade ?? '#1c1d21', 1);
    }
    c.k.face('trim', [[x - t, s[1][1], s[1][0]], [x + t, s[1][1], s[1][0]], [x + t, s[3][1], s[3][0]], [x - t, s[3][1], s[3][0]]], [0, 0, -1], o.shade ?? '#1c1d21', 1);
    c.k.face('trim', [[x - t, low, z0], [x + t, low, z0], [x + t, low, mix(z0, z1, 0.55)], [x - t, low, mix(z0, z1, 0.55)]], [0, -1, 0], o.shade ?? '#1c1d21', 1);
  }
}

/** An upright plate cut to a side-on outline ([z, y] points), `t` thick, at x (both sides) */
function fin(c: Car, stuff: Stuff, x: number, t: number, outline: [number, number][], shade?: Shade, tilt = 0) {
  const s = new THREE.Shape();
  outline.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
  g.translate(0, 0, -t / 2);
  g.rotateY(-Math.PI / 2);
  if (tilt) {
    const [z0, y0] = outline[0];
    g.translate(0, -y0, -z0);
    g.rotateZ(tilt);
    g.translate(0, y0, z0);
  }
  c.k.add(stuff, g, { at: [x, 0, 0], shade, side: x === 0 ? 1 : 0 });
}

/** A splitter or a side blade: a thin plate seen from above */
const slab = (c: Car, stuff: Stuff, outline: [number, number][], y: number, thick: number, shade?: Shade) => c.k.add(stuff, plate(outline, y, thick), { shade });
/** one on each side of the car, given the left one's outline */
function sideSlab(c: Car, stuff: Stuff, outline: [number, number][], y: number, thick: number, shade?: Shade) {
  const s = new THREE.Shape();
  outline.forEach(([x, z], i) => (i ? s.lineTo(x, z) : s.moveTo(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  c.k.add(stuff, g, { at: [0, y, 0], shade, side: 0 });
}

const line = (x: Knots, y: Knots, sharp = 0): Line => ({ x: curve(x), y: curve(y), sharp });

/* --- The cars ---------------------------------------------------------------------- */

/** The Razorbill: a wedge, all one line from its nose over the screen, the
    engine behind you under slats, between two fins. Doors that swing up. */
const RAZORBILL: Shape = {
  nose: 2.25,
  tail: -2.28,
  lines: [
    line([[0, 0]], [[-2.28, 0.885], [-2.1, 0.855], [-1.5, 0.89], [-1.2, 0.9], [0, 0.9], [0.6, 0.84], [1.1, 0.745], [1.5, 0.645], [2, 0.505], [2.25, 0.425]]),
    line([[-2.28, 0.42], [1, 0.38], [2.25, 0.36]], [[-2.28, 0.885], [-2.1, 0.855], [-1.5, 0.885], [-1.2, 0.895], [0, 0.88], [0.6, 0.82], [1.1, 0.725], [1.5, 0.63], [2, 0.5], [2.25, 0.425]], 0.55),
    line([[-2.28, 0.72], [-1.33, 0.75], [-0.4, 0.76], [0.6, 0.76], [1.33, 0.74], [2, 0.66], [2.25, 0.6]], [[-2.28, 0.905], [-2.1, 0.89], [-1.6, 0.95], [-1.1, 0.965], [-0.6, 0.9], [0.3, 0.805], [1, 0.775], [1.4, 0.75], [1.9, 0.585], [2.25, 0.43]], 0.75),
    line([[-2.28, 0.9], [-1.9, 0.955], [-1.33, 0.99], [-0.6, 0.965], [0.2, 0.935], [0.8, 0.94], [1.33, 0.985], [1.8, 0.945], [2.1, 0.87], [2.25, 0.82]], [[-2.28, 0.76], [-1.33, 0.78], [-0.5, 0.715], [0.4, 0.655], [1.33, 0.645], [1.9, 0.5], [2.25, 0.4]], 0.85),
    line([[-2.28, 0.9], [-1.33, 0.975], [-0.6, 0.885], [0.2, 0.865], [0.8, 0.885], [1.33, 0.98], [1.9, 0.92], [2.25, 0.82]], [[-2.28, 0.6], [-1.33, 0.54], [0, 0.46], [1.33, 0.46], [2.25, 0.33]], 0.3),
    line([[-2.28, 0.86], [-1.33, 0.985], [-0.7, 0.96], [0, 0.945], [0.8, 0.955], [1.33, 0.985], [1.9, 0.95], [2.25, 0.86]], [[-2.28, 0.46], [-1.33, 0.29], [1.33, 0.26], [2.25, 0.24]], 0.8),
    line([[-2.28, 0.78], [-1.7, 0.9], [-1.33, 0.93], [0, 0.9], [1.33, 0.93], [2.25, 0.84]], [[-2.28, 0.38], [-1.8, 0.2], [-1.33, 0.14], [1.33, 0.13], [2.25, 0.15]]),
  ],
  bow: { nose: [0.36, 0.52], tail: [0.1, 0.4] },
  bulge: [0.02, 0],
  holes: {
    nose: [[0, 0.5, 0.14, 0.62], [0.58, 0.93, 0.14, 0.72]],
    rear: [[0, 0.93, 0.3, 0.88]],
    body: [[-0.88, -0.5, 3.18, 4.86]],
  },
  gap: 0.035,
  glass: { front: 1.14, a: [0.8, 0.52], c: [0.735, -0.72], back: -1.25, side: 0.02 },
  roof: { front: { x: 0, z: 0.16, y: 1.12 }, a: { x: 0.52, z: 0.02, y: 1.08 }, c: { x: 0.5, z: -0.5, y: 1.07 }, back: { x: 0, z: -0.62, y: 1.105 }, crown: 0.012, side: 0.01 },
  bow3: [0.03, 0.02, 0],
  pillars: { screen: 0.09, front: 0.05, door: 0.32, rear: 0.12, back: 0.2 },
  pillar: 'gloss',
  pillarShade: BLACK,
  roofStuff: 'paint',
  backGlass: true,
  door: { back: -0.42, front: 0.62, low: 0.24 },
  cabin: { floor: 0.15, dash: 0.5, bulkhead: -0.6, seatColour: '#26272b', accent: '#e8503a' },
  dress(c) {
    const { k, body, nose, rear, wall } = c;
    // the nose: a wide mouth and one at each corner, a splitter under them
    k.hollow(nose, [0, 0.5, 0.14, 0.62], 0.16, { shade: BLACK, way: [0, 0, -1] });
    k.hollow(nose, [0.58, 0.93, 0.14, 0.72], 0.14, { shade: BLACK, way: [0, 0, -1] });
    for (const y of [0.27, 0.39, 0.51]) k.patch('gloss', nose, [[0, y], [0.49, y]], [[0, y + 0.018], [0.49, y + 0.018]], { off: -0.03, shade: '#26282d', m: 1 });
    for (const y of [0.34, 0.54]) k.patch('gloss', nose, [[0.59, y], [0.92, y]], [[0.59, y + 0.02], [0.92, y + 0.02]], { off: -0.03, shade: '#26282d', m: 1 });
    slab(c, 'gloss', [[0, 2.3], [0.4, 2.25], [0.7, 2.13], [0.88, 1.98], [0.93, 1.78], [0.8, 1.74], [0, 1.74]], 0.15, 0.022, BLACK);
    // lamps: a black blade along the front of each wing, two bright lines in it
    k.patch('gloss', body, [[2.2, 2.02], [1.74, 2.14]], [[2.15, 2.92], [1.8, 2.7]], { shade: BLACK, off: 0.003, n: 12, m: 5 });
    k.band('head', body, [[2.17, 2.14], [1.8, 2.24]], 0.014, { off: 0.007, shade: ['#f2f7ff', 2.4], round: 2 });
    k.band('head', body, [[2.14, 2.78], [1.88, 2.6], [1.8, 2.34]], 0.014, { off: 0.007, shade: ['#f2f7ff', 2.4], round: 2 });
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.band(lamp, body, [[2.13, 2.46], [1.94, 2.44]], 0.012, { off: 0.007, shade: ['#ff9a1f', 2], side: s, round: 2 });
    // nostrils in the bonnet
    k.patch('gloss', body, [[1.72, 0.5], [1.36, 0.55]], [[1.66, 1.42], [1.42, 1.5]], { shade: BLACK, off: 0.003, m: 4 });
    for (const z of [1.46, 1.54, 1.62]) k.band('paint', body, [[z, 0.62], [z - 0.02, 1.38]], 0.022, { off: 0.012 });
    // the scoops behind the doors, a blade standing in each
    k.hollow(body, [-0.88, -0.5, 3.18, 4.86], 0.16, { shade: BLACK, way: [-0.85, 0, -0.52] });
    k.band('paint', body, [[-0.88, 3.75], [-0.5, 3.6]], 0.05, { off: 0.01 });
    // under the doors, a blade
    sideSlab(c, 'gloss', [[0.84, 0.92], [0.93, 0.9], [1, 0.2], [1.01, -0.6], [0.99, -0.9], [0.84, -0.92]], 0.15, 0.02, BLACK);
    // slats over the engine
    for (let i = 0; i < 6; i++) {
      const v = 0.08 + i * 0.145;
      k.patch('gloss', wall, [[0, v], [0.79, v]], [[0, v + 0.115], [0.79, v + 0.115]], { off: 0.022, shade: '#131417', m: 2 });
      k.patch('trim', wall, [[0, v + 0.115], [0.79, v + 0.115]], [[0, v + 0.145], [0.79, v + 0.145]], { off: 0.004, shade: '#050506', m: 1 });
    }
    for (let i = 0; i < 5; i++) k.patch('gloss', body, [[-1.4 - i * 0.12, 0], [-1.4 - i * 0.12, 1.3]], [[-1.46 - i * 0.12, 0], [-1.46 - i * 0.12, 1.3]], { off: 0.003, shade: BLACK, m: 1 });
    // the tail: all black, one line of light across it, the pipes in the middle
    k.hollow(rear, [0, 0.93, 0.3, 0.88], 0.06, { shade: '#101114', way: [0, 0, 1] });
    k.patch('tail', rear, [[0, 0.755], [0.9, 0.735]], [[0, 0.795], [0.9, 0.795]], { off: -0.03, shade: ['#ff1c12', 2.2], n: 16, m: 1 });
    k.patch('tail', rear, [[0.78, 0.6], [0.9, 0.735]], [[0.75, 0.62], [0.865, 0.735]], { off: -0.03, shade: ['#ff1c12', 2.2], n: 6, m: 1 });
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.patch(lamp, rear, [[0.6, 0.665], [0.76, 0.665]], [[0.6, 0.7], [0.76, 0.7]], { off: -0.03, shade: ['#ff9a1f', 2], side: s, m: 1 });
    pipe(c, 0.105, 0.5, -2.27, 0.066, { sides: 6, stretch: 1.25, shade: '#8f8478', stuff: 'metal', long: 0.18 });
    diffuser(c, { y0: 0.15, y1: 0.4, z0: -1.72, z1: -2.24, half: 0.74, fins: 7 });
    // a dark edge along the lip of the tail
    k.band('gloss', body, [[-2.272, 0], [-2.272, 2.6]], 0.018, { off: 0.003, steps: 18, shade: BLACK });
    mirror(c, 0.97, 0.905, 0.42, { w: 0.23, h: 0.12, from: [0.8, 0.8, 0.46], stuff: 'gloss', shade: BLACK });
  },
};

/** The Bessemer: a long bonnet with the blower standing out of it, hips, a
    flat black face, and two stripes from end to end */
const BESSEMER: Shape = {
  nose: 2.42,
  tail: -2.38,
  lines: [
    line([[0, 0]], [[-2.38, 0.985], [-2.15, 0.95], [-1.6, 0.985], [0, 0.985], [0.8, 0.975], [1.5, 0.945], [2.1, 0.885], [2.36, 0.83], [2.42, 0.78]]),
    line([[-2.38, 0.42], [0.8, 0.4], [2.42, 0.36]], [[-2.38, 0.985], [-2.15, 0.95], [-1.6, 0.985], [0, 0.985], [0.8, 0.985], [1.5, 0.965], [2.1, 0.905], [2.36, 0.835], [2.42, 0.78]], 0.5),
    line([[-2.38, 0.76], [-1.4, 0.77], [0, 0.78], [1.4, 0.8], [2.42, 0.74]], [[-2.38, 0.975], [-2.15, 0.95], [-1.4, 0.995], [-0.7, 0.97], [0.3, 0.925], [1.4, 0.925], [2.1, 0.865], [2.36, 0.815], [2.42, 0.77]], 0.55),
    line([[-2.38, 0.9], [-1.95, 0.95], [-1.4, 0.985], [-0.55, 0.945], [0.3, 0.92], [1.4, 0.965], [2.1, 0.94], [2.42, 0.89]], [[-2.38, 0.87], [-1.4, 0.87], [-0.75, 0.835], [-0.2, 0.79], [0.6, 0.79], [1.4, 0.81], [2.42, 0.73]], 0.85),
    line([[-2.38, 0.89], [-1.4, 0.965], [-0.55, 0.905], [0.3, 0.89], [1.4, 0.945], [2.1, 0.925], [2.42, 0.89]], [[-2.38, 0.62], [-1.4, 0.6], [0.3, 0.55], [1.4, 0.57], [2.42, 0.52]]),
    line([[-2.38, 0.9], [-1.4, 0.985], [-0.55, 0.945], [0.3, 0.94], [1.4, 0.97], [2.1, 0.945], [2.42, 0.9]], [[-2.38, 0.42], [-1.4, 0.34], [1.4, 0.32], [2.42, 0.33]], 0.6),
    line([[-2.38, 0.84], [-1.4, 0.92], [0, 0.89], [1.4, 0.92], [2.42, 0.86]], [[-2.38, 0.32], [-1.9, 0.24], [-1.4, 0.18], [1.4, 0.17], [2.42, 0.2]]),
  ],
  bow: { nose: [0.13, 0.5], tail: [0.08, 0.5] },
  bulge: [0, 0.012],
  holes: {
    nose: [[0, 0.95, 0.46, 0.88], [0, 0.62, 0.1, 0.3]],
    rear: [[0, 0.93, 0.5, 0.84]],
  },
  bands: {
    // two stripes, over everything
    body: [[-3, 3, 0.25, 0.85, 'matt', '#efe8d6']],
    nose: [[0.083, 0.283, 0.88, 1, 'matt', '#efe8d6']],
    roof: [[0, 1, 0.175, 0.6, 'matt', '#efe8d6']],
  },
  gap: 0.045,
  glass: { front: 0.8, a: [0.8, 0.4], c: [0.75, -0.98], back: -1.78, side: 0.02 },
  roof: { front: { x: 0, z: 0.08, y: 1.33 }, a: { x: 0.57, z: -0.02, y: 1.285 }, c: { x: 0.54, z: -0.66, y: 1.28 }, back: { x: 0, z: -0.82, y: 1.315 }, crown: 0.012, side: 0.01 },
  bow3: [0.03, 0.028, 0.03],
  pillars: { screen: 0.075, front: 0.05, door: 0.42, rear: 0.24, back: 0.2 },
  pillar: 'paint',
  roofStuff: 'paint',
  backGlass: true,
  door: { back: -0.62, front: 0.6, low: 0.3 },
  cabin: { floor: 0.2, dash: 0.36, bulkhead: -0.78, seatColour: '#4a2f22', accent: '#e9e2d0', brakes: '#c63a25' },
  dress(c) {
    const { k, body, nose, rear, wall } = c;
    // the face: one black slot, four round lamps in it
    k.hollow(nose, [0, 0.95, 0.46, 0.88], 0.1, { shade: BLACK, way: [0, 0, -1] });
    for (let i = 0; i < 5; i++) k.patch('gloss', nose, [[0, 0.51 + i * 0.075], [0.94, 0.51 + i * 0.075]], [[0, 0.525 + i * 0.075], [0.94, 0.525 + i * 0.075]], { off: -0.055, shade: '#2c2e33', m: 1 });
    for (const [x, r] of [[0.735, 0.088], [0.535, 0.078]] as const) {
      const p = nose(x / 0.885, 0.66);
      const z = p[2] - 0.03;
      k.add('gloss', new THREE.CylinderGeometry(r, r * 0.9, 0.05, 28).rotateX(Math.PI / 2), { at: [x, p[1], z - 0.015], shade: BLACK, side: 0 });
      k.add('head', new THREE.RingGeometry(r * 0.76, r * 0.94, 30), { at: [x, p[1], z + 0.012], shade: ['#fff6e2', 1.7], side: 0 });
      k.add('chrome', new THREE.TorusGeometry(r, 0.007, 8, 30), { at: [x, p[1], z + 0.008], shade: '#dfe2e6', side: 0 });
      k.add('head', new THREE.CircleGeometry(r * 0.4, 20), { at: [x, p[1], z + 0.013], shade: ['#fff6e2', 1.1], side: 0 });
    }
    k.hollow(nose, [0, 0.62, 0.1, 0.3], 0.1, { shade: BLACK, way: [0, 0, -1] });
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.patch(lamp, nose, [[0.7, 0.18], [0.88, 0.18]], [[0.7, 0.24], [0.88, 0.24]], { off: 0.003, shade: ['#ff9a1f', 1.4], side: s, m: 1 });
    slab(c, 'trim', [[0, 2.47], [0.5, 2.44], [0.82, 2.36], [0.93, 2.24], [0.93, 2.0], [0.8, 1.95], [0, 1.95]], 0.205, 0.025, BLACK);
    // the blower: a ribbed block through the bonnet, a scoop on top with three flaps
    k.add('metal', rounded(0.34, 0.16, 0.5, 0.03), { at: [0, 0.985, 1.36], shade: '#7d8186' });
    for (let i = 0; i < 6; i++) k.add('metal', rounded(0.36, 0.014, 0.44, 0.005, 1), { at: [0, 0.96 + i * 0.018, 1.36], shade: '#a4a8ad' });
    k.add('trim', new THREE.TorusGeometry(0.2, 0.02, 8, 24).rotateX(Math.PI / 2).scale(1, 1, 1.42), { at: [0, 0.972, 1.36], shade: '#141416' });
    const scoop = new THREE.CylinderGeometry(0.1, 0.1, 0.42, 24, 1, false, 0, Math.PI * 2).rotateZ(Math.PI / 2);
    scoop.scale(1, 0.62, 1.7);
    k.add('metal', scoop, { at: [0, 1.105, 1.36], shade: '#b7bbc0' });
    for (const x of [-0.125, 0, 0.125]) {
      k.add('trim', new THREE.CylinderGeometry(0.052, 0.052, 0.03, 20).rotateX(Math.PI / 2), { at: [x, 1.108, 1.52], shade: '#0a0a0b' });
      k.add('matt', new THREE.CylinderGeometry(0.044, 0.044, 0.008, 20).rotateX(Math.PI / 2 - 0.5), { at: [x, 1.108, 1.538], shade: '#c63a25' });
      k.add('chrome', new THREE.TorusGeometry(0.052, 0.006, 6, 20), { at: [x, 1.108, 1.537], shade: '#e2e4e7' });
    }
    // pins at the front of the bonnet, a filler cap on the haunch
    for (const s of [1, -1]) k.add('chrome', new THREE.CylinderGeometry(0.018, 0.022, 0.014, 12), { at: [s * 0.52, body(2.1, 1.3)[1] + 0.006, 2.1], shade: '#dfe2e6' });
    k.add('chrome', new THREE.CylinderGeometry(0.055, 0.06, 0.02, 20), { at: [0.8, body(-1.62, 2.05)[1] + 0.004, -1.62], turn: [0, 0, -0.3], shade: '#cfd2d6' });
    // gills: behind the front wheels, and on the back pillars
    for (let i = 0; i < 3; i++) {
      k.patch('trim', body, [[0.92 - i * 0.085, 3.35], [0.92 - i * 0.085, 4.4]], [[0.875 - i * 0.085, 3.35], [0.875 - i * 0.085, 4.4]], { off: 0.003, shade: BLACK, m: 1, n: 5 });
      k.patch('trim', wall, [[1.17 - i * 0.045, 0.3], [1.17 - i * 0.045, 0.8]], [[1.145 - i * 0.045, 0.3], [1.145 - i * 0.045, 0.8]], { off: 0.003, shade: BLACK, m: 1, n: 5 });
    }
    // a bright line along the sill
    k.band('chrome', body, [[0.98, 5.35], [-0.98, 5.35]], 0.014, { off: 0.004, steps: 16, shade: '#cfd2d6' });
    // the tail: a black panel, a loop of light each side
    k.hollow(rear, [0, 0.93, 0.5, 0.84], 0.05, { shade: '#0d0e10', way: [0, 0, 1] });
    for (const [x0, x1, y0, y1] of [[0.24, 0.89, 0.77, 0.8], [0.24, 0.89, 0.55, 0.58], [0.24, 0.262, 0.55, 0.8], [0.868, 0.89, 0.55, 0.8], [0.32, 0.81, 0.655, 0.695]]) k.patch('tail', rear, [[x0, y0], [x1, y0]], [[x0, y1], [x1, y1]], { off: -0.025, shade: ['#ff1c12', 1.7], m: 1 });
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.patch(lamp, rear, [[0.62, 0.61], [0.81, 0.61]], [[0.62, 0.63], [0.81, 0.63]], { off: -0.025, shade: ['#ff9a1f', 1.8], side: s, m: 1 });
    k.patch('metal', rear, [[0, 0.58], [0.16, 0.58]], [[0, 0.76], [0.16, 0.76]], { off: -0.03, shade: '#d8d4c6', m: 1 });
    k.band('gloss', body, [[-2.372, 0], [-2.372, 2.75]], 0.02, { off: 0.003, steps: 18, shade: BLACK });
    slab(c, 'trim', [[0, -2.0], [0.8, -2.0], [0.8, -2.36], [0, -2.4]], 0.31, 0.03, COAL);
    pipe(c, 0.6, 0.27, -2.36, 0.052, { stretch: 1.5, long: 0.2 });
    mirror(c, 0.98, 1.02, 0.3, { w: 0.2, h: 0.13, from: [0.8, 0.92, 0.32] });
  },
};

/** The Tanuki: short, square-shouldered, everything bolted on: wide arches,
    a chin, a wing you could sit on. Stripped out inside, with a cage. */
const TANUKI: Shape = {
  nose: 2.16,
  tail: -2.2,
  lines: [
    line([[0, 0]], [[-2.2, 0.975], [-2.0, 0.965], [-1.5, 0.985], [0, 0.95], [0.9, 0.905], [1.4, 0.83], [1.85, 0.735], [2.08, 0.665], [2.16, 0.62]]),
    line([[-2.2, 0.42], [0.9, 0.42], [2.16, 0.36]], [[-2.2, 0.975], [-2.0, 0.965], [-1.5, 0.985], [0, 0.95], [0.9, 0.9], [1.4, 0.825], [1.85, 0.725], [2.08, 0.66], [2.16, 0.62]], 0.35),
    line([[-2.2, 0.7], [-1.28, 0.74], [0, 0.74], [1.28, 0.75], [2.16, 0.62]], [[-2.2, 0.965], [-1.28, 0.985], [-0.6, 0.955], [0.3, 0.9], [1.28, 0.835], [1.8, 0.735], [2.08, 0.655], [2.16, 0.61]], 0.55),
    line([[-2.2, 0.84], [-1.75, 0.9], [-1.28, 0.93], [-0.7, 0.895], [0.2, 0.875], [0.75, 0.88], [1.28, 0.925], [1.75, 0.89], [2.16, 0.78]], [[-2.2, 0.85], [-1.28, 0.84], [-0.5, 0.79], [0.5, 0.755], [1.28, 0.735], [1.8, 0.65], [2.16, 0.56]], 0.7),
    line([[-2.2, 0.85], [-1.28, 0.925], [-0.6, 0.865], [0.2, 0.855], [0.75, 0.862], [1.28, 0.92], [1.8, 0.885], [2.16, 0.79]], [[-2.2, 0.62], [-1.28, 0.58], [0.2, 0.52], [1.28, 0.5], [2.16, 0.42]]),
    line([[-2.2, 0.85], [-1.28, 0.93], [-0.6, 0.905], [0.2, 0.9], [1.28, 0.93], [1.8, 0.91], [2.16, 0.82]], [[-2.2, 0.4], [-1.28, 0.31], [1.28, 0.28], [2.16, 0.28]], 0.6),
    line([[-2.2, 0.78], [-1.28, 0.88], [0, 0.87], [1.28, 0.88], [2.16, 0.8]], [[-2.2, 0.34], [-1.75, 0.22], [-1.28, 0.16], [1.28, 0.15], [2.16, 0.17]]),
  ],
  bow: { nose: [0.26, 0.5], tail: [0.12, 0.4] },
  bulge: [0.02, 0.01],
  holes: {
    nose: [[0, 0.62, 0.14, 0.66], [0.7, 0.94, 0.16, 0.6]],
    rear: [[0.26, 0.93, 0.6, 0.86]],
  },
  gap: 0.03,
  glass: { front: 0.96, a: [0.77, 0.6], c: [0.71, -0.92], back: -1.62, side: 0.015 },
  roof: { front: { x: 0, z: 0.26, y: 1.25 }, a: { x: 0.55, z: 0.16, y: 1.21 }, c: { x: 0.52, z: -0.62, y: 1.2 }, back: { x: 0, z: -0.76, y: 1.235 }, crown: 0.014, side: 0.008 },
  bow3: [0.03, 0.022, 0.02],
  pillars: { screen: 0.075, front: 0.05, door: 0.34, rear: 0.13, back: 0.15 },
  pillar: 'paint',
  roofStuff: 'gloss',
  roofShade: '#16171a',
  backGlass: true,
  door: { back: -0.5, front: 0.68, low: 0.28 },
  cabin: { floor: 0.17, dash: 0.52, bulkhead: -0.62, seatColour: '#1d1f24', accent: '#37d0c0' },
  dress(c) {
    const { k, body, nose, rear } = c;
    const mint = c.shape.cabin.accent;
    // the mouth, with the intercooler in it, and a duct at each corner
    k.hollow(nose, [0, 0.62, 0.14, 0.66], 0.17, { shade: BLACK, way: [0, 0, -1] });
    k.add('metal', rounded(0.84, 0.17, 0.04, 0.01, 1), { at: [0, 0.35, 2.06], shade: '#a7abb0' });
    for (let i = 0; i < 6; i++) k.add('metal', rounded(0.8, 0.006, 0.046, 0.002, 1), { at: [0, 0.285 + i * 0.026, 2.062], shade: '#6a6e73' });
    k.hollow(nose, [0.7, 0.94, 0.16, 0.6], 0.12, { shade: BLACK, way: [0, 0, -1] });
    // a chin on two rods, and winglets on its corners
    slab(c, 'gloss', [[0, 2.27], [0.4, 2.24], [0.72, 2.13], [0.9, 1.96], [0.96, 1.72], [0.82, 1.68], [0, 1.68]], 0.155, 0.024, BLACK);
    for (const s of [1, -1]) k.add('metal', rod([s * 0.34, 0.15, 2.2], [s * 0.34, 0.27, 2.12], 0.007), { shade: '#c9ccd1' });
    for (const [y, out] of [[0.3, 0.13], [0.42, 0.1]] as const) {
      const s = new THREE.Shape();
      s.moveTo(0, 0.17);
      s.lineTo(out * 0.6, 0.06);
      s.lineTo(out, -0.15);
      s.lineTo(0, -0.13);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: false }).rotateX(Math.PI / 2 + 0.2);
      k.add('gloss', g, { at: [0.84, y, 1.88], turn: [0, -0.32, 0], shade: BLACK, side: 0 });
    }
    // lamps: black boxes across each corner, two squares of light in each
    k.patch('gloss', body, [[2.13, 1.62], [1.9, 1.62]], [[2.13, 2.96], [1.84, 2.96]], { off: 0.003, shade: BLACK, n: 5, m: 10 });
    for (const [s0, s1] of [[1.74, 2.14], [2.3, 2.84]]) {
      const [z0, z1] = [2.09, 1.92];
      const e = 0.018;
      const t = (s1 - s0) * 0.14;
      k.patch('head', body, [[z0, s0], [z0, s1]], [[z0 - e, s0], [z0 - e, s1]], { off: 0.007, shade: ['#eef6ff', 2.2], m: 1, n: 5 });
      k.patch('head', body, [[z1, s0], [z1, s1]], [[z1 + e, s0], [z1 + e, s1]], { off: 0.007, shade: ['#eef6ff', 2.2], m: 1, n: 5 });
      k.patch('head', body, [[z0, s0], [z1, s0]], [[z0, s0 + t], [z1, s0 + t]], { off: 0.007, shade: ['#eef6ff', 2.2], m: 1, n: 4 });
      k.patch('head', body, [[z0, s1 - t], [z1, s1 - t]], [[z0, s1], [z1, s1]], { off: 0.007, shade: ['#eef6ff', 2.2], m: 1, n: 4 });
    }
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.patch(lamp, body, [[2.03, 2.46], [2.03, 2.68]], [[1.98, 2.46], [1.98, 2.68]], { off: 0.007, shade: ['#ff9a1f', 1.8], side: s, m: 1, n: 3 });
    // vents in the bonnet, let in at a slant
    for (let i = 0; i < 4; i++) k.patch('trim', body, [[1.62 - i * 0.1, 0.35], [1.56 - i * 0.1, 1.45]], [[1.575 - i * 0.1, 0.35], [1.515 - i * 0.1, 1.45]], { off: 0.003, shade: BLACK, m: 1, n: 8 });
    for (const s of [1, -1]) k.add('metal', new THREE.CylinderGeometry(0.016, 0.02, 0.012, 12), { at: [s * 0.5, body(1.8, 1.25)[1] + 0.005, 1.8], turn: [0.2, 0, 0], shade: '#c9ccd1' });
    // wide arches, bolted on
    for (const end of [0, 1] as const) flare(c, end, 0.055, '#15161a');
    // a stripe swept up the flank, in two colours
    k.patch('matt', body, [[0.92, 5.7], [-0.9, 3.5]], [[0.92, 5.2], [-0.9, 3.15]], { off: 0.0045, shade: mint, n: 30, m: 4 });
    k.patch('matt', body, [[0.92, 5.1], [-0.9, 3.09]], [[0.92, 4.98], [-0.9, 3.0]], { off: 0.0045, shade: '#f2f2ee', n: 30, m: 1 });
    sideSlab(c, 'gloss', [[0.82, 0.9], [0.92, 0.88], [0.97, 0.2], [0.98, -0.6], [0.95, -0.9], [0.82, -0.92]], 0.165, 0.022, BLACK);
    // a scoop on the roof
    k.add('gloss', new THREE.CylinderGeometry(0.17, 0.2, 0.42, 20).rotateX(-Math.PI / 2).scale(1, 0.32, 1), { at: [0, 1.255, 0.02], shade: '#101114' });
    k.add('trim', new THREE.CircleGeometry(0.17, 20).scale(0.92, 0.3, 1), { at: [0, 1.255, 0.2325], shade: '#030304' });
    // the tail: five upright bars of light each side, a cannon of a pipe under each
    k.hollow(rear, [0.26, 0.93, 0.6, 0.86], 0.045, { shade: '#0d0e10', way: [0, 0, 1] });
    for (let i = 0; i < 5; i++) k.patch('tail', rear, [[0.33 + i * 0.112, 0.645], [0.395 + i * 0.112, 0.645]], [[0.36 + i * 0.112, 0.815], [0.425 + i * 0.112, 0.815]], { off: -0.022, shade: ['#ff1c12', 1.8], m: 3, n: 2 });
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.patch(lamp, rear, [[0.3, 0.615], [0.9, 0.615]], [[0.3, 0.632], [0.9, 0.632]], { off: -0.022, shade: ['#ff9a1f', 1.6], side: s, m: 1 });
    k.patch('trim', rear, [[0, 0.02], [0.92, 0.02]], [[0, 0.3], [0.9, 0.3]], { off: 0.003, shade: COAL, m: 2 });
    diffuser(c, { y0: 0.17, y1: 0.36, z0: -1.66, z1: -2.18, half: 0.7, fins: 6 });
    pipe(c, 0.46, 0.4, -2.2, 0.082, { long: 0.26, shade: '#c9b7a4', stuff: 'metal' });
    // the wing, on two necks reaching over it, with plates at its ends
    k.add('gloss', blade(1.74, 0.3, 0.032, { kick: 0.22 }), { at: [0, 1.4, -2.02], shade: '#121316' });
    k.add('gloss', blade(1.72, 0.1, 0.014, { kick: 0.35 }), { at: [0, 1.465, -2.19], turn: [0.35, 0, 0], shade: '#121316' });
    fin(c, 'gloss', 0.87, 0.012, [[-1.84, 1.5], [-2.28, 1.53], [-2.26, 1.27], [-1.9, 1.29]], '#121316');
    fin(c, 'matt', 0.878, 0.004, [[-1.9, 1.478], [-2.25, 1.502], [-2.246, 1.46], [-1.9, 1.44]], mint);
    fin(c, 'metal', 0.42, 0.014, [[-1.72, 0.95], [-1.86, 0.95], [-1.9, 1.2], [-1.92, 1.36], [-2.0, 1.43], [-2.06, 1.44], [-2.05, 1.47], [-1.96, 1.47], [-1.84, 1.4], [-1.8, 1.2]], '#3b3d42');
    // the cage inside
    const bar = (a: P3, b: P3) => k.add('metal', rod(a, b, 0.017), { shade: '#c4c8cd' });
    for (const s of [1, -1]) {
      bar([s * 0.6, 0.2, -0.66], [s * 0.47, 1.14, -0.64]);
      bar([s * 0.47, 1.14, -0.64], [s * 0.6, 0.72, -1.25]);
    }
    bar([-0.47, 1.14, -0.64], [0.47, 1.14, -0.64]);
    bar([-0.6, 0.3, -0.67], [0.47, 1.13, -0.65]);
    bar([0.6, 0.3, -0.67], [-0.47, 1.13, -0.65]);
    mirror(c, 0.93, 0.98, 0.5, { w: 0.19, h: 0.12, from: [0.77, 0.89, 0.54] });
  },
};

/** An arch bolted round a wheel: standing `out` from the body at the wheel,
    falling back to it all round, its bolts showing */
function flare({ k, body, shape }: Car, end: 0 | 1, out: number, shade: Shade) {
  const [size, sign] = [CAR_SIZE.tanuki, end ? -1 : 1];
  const r = size.wheelR[end];
  const cz = (sign * size.wheelbase) / 2;
  const R = r + shape.gap;
  const wide = 0.085;
  const on = (a: number, q: number): P3 => {
    const y = r + Math.sin(a) * q;
    const z = cz - Math.cos(a) * q;
    return [body(z, downTo(body, z, y, 1.9, 6))[0], y, z];
  };
  const n = 26;
  const row = steps(-0.42, Math.PI + 0.42, n).map((a) => {
    const [p, q] = [on(a, R), on(a, R + wide)];
    const x = Math.max(p[0], q[0]);
    const face: P3 = [0.9, Math.sin(a) * 0.43, -Math.cos(a) * 0.43];
    return {
      lip: [x + out * 0.15, p[1], p[2]] as P3,
      top: [x + out, p[1] + Math.sin(a) * 0.012, p[2] - Math.cos(a) * 0.012] as P3,
      mid: [x + out * 0.72, r + Math.sin(a) * (R + wide * 0.6), cz - Math.cos(a) * (R + wide * 0.6)] as P3,
      low: [q[0] - 0.006, q[1], q[2]] as P3,
      face,
      up: [0.45, Math.sin(a) * 0.89, -Math.cos(a) * 0.89] as P3,
      in: [0, -Math.sin(a), Math.cos(a)] as P3,
    };
  });
  for (let i = 0; i < n; i++) {
    const [a, b] = [row[i], row[i + 1]];
    k.bend('gloss', [a.lip, b.lip, b.top, a.top], [a.in, b.in, b.in, a.in], shade);
    k.bend('gloss', [a.top, b.top, b.mid, a.mid], [a.face, b.face, b.face, a.face], shade);
    k.bend('gloss', [a.mid, b.mid, b.low, a.low], [a.face, b.face, b.up, a.up], shade);
    if (i % 4 === 2) k.add('metal', new THREE.SphereGeometry(0.009, 8, 5), { at: [a.mid[0] + 0.001, a.mid[1], a.mid[2]], shade: '#c4c8cd', side: 0 });
  }
  for (const e of [row[0], row[n]]) k.face('gloss', [e.lip, e.top, e.mid, e.low], [0, -1, 0], shade);
}

/** The Peregrine: a drop of black glass between four high arches, open
    where the air goes through, a fin down its back and a wing that lifts */
const PEREGRINE: Shape = {
  nose: 2.32,
  tail: -2.38,
  lines: [
    line([[0, 0]], [[-2.38, 0.76], [-2, 0.79], [-1.4, 0.86], [0, 0.88], [0.8, 0.78], [1.25, 0.655], [1.8, 0.49], [2.2, 0.385], [2.32, 0.34]]),
    line([[-2.38, 0.4], [0.4, 0.44], [1.2, 0.42], [2.32, 0.36]], [[-2.38, 0.74], [-1.4, 0.77], [-0.6, 0.79], [0.4, 0.735], [0.9, 0.65], [1.3, 0.55], [1.8, 0.43], [2.2, 0.365], [2.32, 0.335]], 0.2),
    line([[-2.38, 0.8], [-1.37, 0.8], [-0.4, 0.74], [0.4, 0.72], [1.37, 0.8], [2, 0.74], [2.32, 0.66]], [[-2.38, 0.83], [-1.8, 0.905], [-1.37, 0.92], [-0.7, 0.815], [0, 0.72], [0.6, 0.715], [1.05, 0.775], [1.4, 0.785], [1.85, 0.62], [2.2, 0.42], [2.32, 0.345]], 0.4),
    line([[-2.38, 0.95], [-1.9, 1], [-1.37, 1.02], [-0.7, 0.96], [0.1, 0.875], [0.7, 0.93], [1.37, 1.015], [1.9, 0.965], [2.2, 0.9], [2.32, 0.84]], [[-2.38, 0.74], [-1.37, 0.78], [-0.6, 0.68], [0.2, 0.6], [0.8, 0.635], [1.37, 0.665], [1.9, 0.5], [2.32, 0.32]], 0.5),
    line([[-2.38, 0.95], [-1.37, 1.01], [-0.75, 0.86], [-0.2, 0.785], [0.4, 0.79], [0.9, 0.9], [1.37, 1.005], [1.9, 0.95], [2.32, 0.84]], [[-2.38, 0.56], [-1.37, 0.55], [-0.2, 0.46], [0.5, 0.45], [1.37, 0.47], [2.32, 0.27]]),
    line([[-2.38, 0.93], [-1.37, 1.01], [-0.75, 0.94], [0, 0.925], [0.8, 0.955], [1.37, 1.01], [1.9, 0.97], [2.32, 0.88]], [[-2.38, 0.4], [-1.37, 0.27], [0, 0.235], [1.37, 0.24], [2.32, 0.2]], 0.8),
    line([[-2.38, 0.82], [-1.37, 0.95], [0, 0.93], [1.37, 0.95], [2.32, 0.86]], [[-2.38, 0.35], [-1.8, 0.18], [-1.37, 0.13], [1.37, 0.115], [2.32, 0.135]]),
  ],
  bow: { nose: [0.34, 0.6], tail: [0.06, 0.4] },
  bulge: [0.03, 0],
  holes: {
    nose: [[0.36, 0.94, 0.16, 0.8]],
    rear: [[0, 0.95, 0.24, 0.9]],
    body: [[-0.93, -0.47, 3.12, 4.8]],
  },
  // (its lower edge in bare black)
  bands: { body: [[-1.6, 1.6, 5, 6, 'gloss', '#121317']] },
  gap: 0.03,
  glass: { front: 1.3, a: [0.7, 0.5], c: [0.63, -0.72], back: -1.85, side: 0.03 },
  roof: { front: { x: 0, z: 0.24, y: 1.07 }, a: { x: 0.5, z: 0.08, y: 1.025 }, c: { x: 0.47, z: -0.52, y: 1.015 }, back: { x: 0, z: -0.78, y: 1.045 }, crown: 0.015, side: 0.02 },
  bow3: [0.05, 0.035, 0.03],
  pillars: { screen: 0.06, front: 0.05, door: 0.26, rear: 0.1, back: 0.3 },
  pillar: 'gloss',
  pillarShade: '#0d0e11',
  roofStuff: 'gloss',
  roofShade: '#0d0e11',
  backGlass: true,
  door: { back: -0.4, front: 0.66, low: 0.22 },
  cabin: { floor: 0.13, dash: 0.54, bulkhead: -0.56, seatColour: '#2b2e35', accent: '#4aa8ff' },
  dress(c) {
    const { k, body, nose, rear, wall } = c;
    const ice = '#dfeeff';
    // the nose: a beak, and a deep opening either side of it
    k.hollow(nose, [0.36, 0.94, 0.16, 0.8], 0.22, { shade: BLACK, way: [0, 0, -1] });
    k.patch('gloss', nose, [[0.37, 0.46], [0.93, 0.42]], [[0.37, 0.5], [0.93, 0.46]], { off: -0.04, shade: '#26282d', m: 1 });
    k.patch('paint', nose, [[0.62, 0.16], [0.62, 0.8]], [[0.66, 0.16], [0.66, 0.8]], { off: -0.015, m: 1 });
    slab(c, 'gloss', [[0, 2.4], [0.36, 2.34], [0.66, 2.2], [0.88, 2.0], [0.97, 1.78], [0.8, 1.74], [0, 1.74]], 0.135, 0.02, BLACK);
    // the bonnet's two channels, black, letting the air out over the screen
    k.patch('gloss', body, [[1.95, 0.55], [1.12, 0.5]], [[1.86, 1.36], [1.18, 1.5]], { off: 0.003, shade: BLACK, n: 12, m: 5 });
    for (let i = 0; i < 4; i++) k.band('paint', body, [[1.78 - i * 0.16, 0.6], [1.74 - i * 0.16, 1.38]], 0.018, { off: 0.012 });
    // lamps: three claws of light over each wheel
    k.patch('gloss', body, [[2.2, 1.98], [1.78, 2.05]], [[2.16, 2.9], [1.86, 2.6]], { off: 0.003, shade: BLACK, n: 10, m: 5 });
    for (let i = 0; i < 3; i++) k.band('head', body, [[2.17 - i * 0.01, 2.12 + i * 0.27], [1.98 - i * 0.01, 2.14 + i * 0.2], [1.88, 2.16 + i * 0.14]], 0.02 - i * 0.003, { off: 0.007, shade: [ice, 2.6], round: 3 });
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.band(lamp, body, [[2.12, 2.82], [1.95, 2.62]], 0.01, { off: 0.007, shade: ['#ff9a1f', 1.8], side: s, round: 2 });
    // slots over the front wheels
    for (let i = 0; i < 4; i++) k.patch('trim', body, [[1.5 - i * 0.075, 1.78], [1.5 - i * 0.075, 2.2]], [[1.46 - i * 0.075, 1.78], [1.46 - i * 0.075, 2.2]], { off: 0.003, shade: BLACK, m: 1, n: 5 });
    // the flanks: scooped right out ahead of the back wheels, a blade across
    k.hollow(body, [-0.93, -0.47, 3.12, 4.8], 0.2, { shade: BLACK, way: [-0.75, 0, -0.66] });
    k.band('gloss', body, [[-0.93, 4.0], [-0.2, 4.1], [0.45, 4.15]], 0.045, { off: 0.018, steps: 8, shade: BLACK, round: 3 });
    k.band('glow', body, [[-0.9, 4.0], [-0.2, 4.1], [0.4, 4.15]], 0.007, { off: 0.02, steps: 8, shade: ['#4aa8ff', 1.4], round: 3 });
    sideSlab(c, 'gloss', [[0.84, 0.95], [0.95, 0.93], [1.03, 0.2], [1.04, -0.6], [1.0, -0.92], [0.84, -0.94]], 0.13, 0.018, BLACK);
    // slats either side of the spine
    for (let i = 0; i < 7; i++) {
      const v = 0.12 + i * 0.115;
      k.patch('gloss', wall, [[0.06, v], [0.68, v + 0.03]], [[0.06, v + 0.085], [0.68, v + 0.115]], { off: 0.014, shade: '#15161a', m: 2 });
    }
    // the fin
    fin(c, 'gloss', 0, 0.016, [[-0.62, 1.03], [-1.0, 1.1], [-2.12, 1.16], [-2.3, 1.12], [-2.34, 0.74], [-1.8, 0.78], [-1.2, 0.9]], '#0d0e11');
    fin(c, 'glow', 0, 0.018, [[-1.25, 1.095], [-2.06, 1.14], [-2.08, 1.13], [-1.25, 1.084]], ['#4aa8ff', 1.2]);
    // the tail: open right across, a hook of light at each side
    k.hollow(rear, [0, 0.95, 0.24, 0.9], 0.1, { shade: '#0b0c0e', way: [0, 0, 1] });
    for (let i = 0; i < 4; i++) k.patch('gloss', rear, [[0, 0.36 + i * 0.13], [0.7, 0.36 + i * 0.13]], [[0, 0.385 + i * 0.13], [0.7, 0.385 + i * 0.13]], { off: -0.07, shade: '#24262b', m: 1 });
    for (const [a, b] of [[[0.94, 0.86], [0.42, 0.8]], [[0.94, 0.86], [0.9, 0.4]], [[0.9, 0.4], [0.68, 0.33]]] as [number, number][][]) k.band('tail', rear, [a, b], 0.017, { off: -0.012, steps: 8, shade: ['#ff1c12', 2.1] });
    k.band('tail', rear, [[0.82, 0.72], [0.55, 0.69]], 0.012, { off: -0.012, steps: 6, shade: ['#ff1c12', 1.6], round: 2 });
    for (const [s, lamp] of [[1, 'left'], [-1, 'right']] as const) k.band(lamp, rear, [[0.83, 0.62], [0.6, 0.6]], 0.012, { off: -0.012, shade: ['#ff9a1f', 1.8], side: s, round: 2 });
    for (const [x, y] of [[0.075, 0.6], [0.2, 0.585]]) pipe(c, x, y, -2.36, 0.05, { long: 0.22, stuff: 'metal', shade: '#8a7f9c' });
    diffuser(c, { y0: 0.14, y1: 0.4, z0: -1.72, z1: -2.36, half: 0.78, fins: 8 });
    // the wing, on two blades
    k.add('gloss', blade(1.72, 0.26, 0.03, { drop: 0.05, sweep: 0.1, kick: 0.22 }), { at: [0, 1.13, -2.24], shade: '#111215' });
    k.band('paint', body, [[-2.37, 1.9], [-2.37, 3]], 0.02, { off: 0.002 });
    fin(c, 'gloss', 0.5, 0.014, [[-2.1, 0.76], [-2.3, 0.76], [-2.34, 1.12], [-2.2, 1.13]], '#1a1b1f');
    mirror(c, 0.93, 0.87, 0.5, { w: 0.22, h: 0.08, from: [0.72, 0.72, 0.55], stuff: 'gloss', shade: BLACK });
  },
};

const SHAPES: Record<CarBody, Shape> = { bessemer: BESSEMER, tanuki: TANUKI, razorbill: RAZORBILL, peregrine: PEREGRINE };

/* --- On the road ------------------------------------------------------------------- */

export type CarParts = {
  /** all of it but the doors, and its glass */
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry | null;
  doors: Record<'left' | 'right', { body: THREE.BufferGeometry; glass: THREE.BufferGeometry | null }>;
  /** where the doors hinge: the bottom of their front edge (the left's; the right's is its mirror image) */
  hinge: P3;
  steeringWheel: THREE.BufferGeometry;
  /** the middle of the steering wheel, and how far it's laid back */
  column: P3;
  calipers: [THREE.BufferGeometry, THREE.BufferGeometry];
  pipes: P3[];
};

const kept = new Map<CarBody, CarParts>();

/** A car's geometry (made the first time it's asked for) */
export function carParts(id: CarBody): CarParts {
  let p = kept.get(id);
  if (p) return p;
  const shape = SHAPES[id];
  const c = assemble(id, shape);
  const { k } = c;
  const brake = (end: 0 | 1) => {
    const s = new Stock();
    caliper(s, id, end, shape.cabin.brakes ?? shape.cabin.accent);
    return s.geometry('body')!;
  };
  const dy = c.top(0, shape.cabin.dash + 0.16) - 0.05;
  const wheel = new Stock();
  wheel.add('trim', new THREE.TorusGeometry(0.165, 0.016, 10, 32), { shade: '#1a1b1e' });
  wheel.add('gloss', rounded(0.09, 0.075, 0.03, 0.012), { at: [0, 0, 0.005], shade: '#101114' });
  for (const a of [0, Math.PI, -Math.PI / 2]) wheel.add('metal', rounded(0.13, 0.022, 0.012, 0.005, 1), { at: [Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0.004], turn: [0, 0, a], shade: '#3a3c41' });
  wheel.add('matt', rounded(0.012, 0.02, 0.036, 0.004, 1), { at: [0, 0.165, 0], shade: shape.cabin.accent });
  p = {
    body: k.geometry('body')!,
    glass: k.geometry('body', true),
    doors: { left: { body: k.geometry('left')!, glass: k.geometry('left', true) }, right: { body: k.geometry('right')!, glass: k.geometry('right', true) } },
    hinge: [0.86, 0.5, shape.door.front],
    steeringWheel: wheel.geometry('body')!,
    column: [SEAT_X, dy - 0.02, shape.cabin.dash - 0.16],
    calipers: [brake(0), brake(1)],
    pipes: c.pipes.flatMap(([x, y, z]): P3[] => (x === 0 ? [[x, y, z]] : [[x, y, z], [-x, y, z]])),
  };
  kept.set(id, p);
  return p;
}

/** Someone at the wheel, for the traffic: overalls, gloves and a helmet
    with a dark visor (you, when you take the car, are yourself) */
function driver(id: CarBody, parts: CarParts, colour: string): THREE.BufferGeometry {
  const k = new Stock();
  const [x, y, z] = CAR_SIZE[id].seat;
  const [cx, cy, cz] = parts.column;
  const lean = 0.36;
  const up = (h: number, out = 0): P3 => [x, y + h * Math.cos(lean) + out * Math.sin(lean), z - h * Math.sin(lean) + out * Math.cos(lean)];
  k.add('trim', new THREE.CapsuleGeometry(0.15, 0.28, 4, 12).scale(1.18, 1, 0.78), { at: up(0.26), turn: [-lean, 0, 0], shade: '#2a2c33' });
  k.add('trim', new THREE.CylinderGeometry(0.055, 0.065, 0.12, 10), { at: up(0.52), turn: [-lean, 0, 0], shade: '#1a1b1f' });
  const head = up(0.66, 0.04);
  k.add('gloss', new THREE.SphereGeometry(0.135, 18, 14).scale(0.92, 1.02, 1.08), { at: head, shade: colour });
  k.add('gloss', new THREE.SphereGeometry(0.139, 16, 8, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.36, Math.PI * 0.24).scale(0.92, 1.02, 1.08), { at: head, shade: '#0a0b0d' });
  for (const s of [1, -1]) {
    const shoulder = up(0.43);
    const from: P3 = [x + s * 0.19, shoulder[1], shoulder[2]];
    const hand: P3 = [cx + s * 0.155, cy + 0.03, cz - 0.02];
    const elbow: P3 = [(from[0] + hand[0]) / 2 + s * 0.07, (from[1] + hand[1]) / 2 - 0.09, (from[2] + hand[2]) / 2];
    k.add('trim', rod(from, elbow, 0.052, 0.045), { shade: '#2a2c33' });
    k.add('trim', rod(elbow, hand, 0.045, 0.036), { shade: '#2a2c33' });
    k.add('trim', new THREE.SphereGeometry(0.046, 10, 8), { at: elbow, shade: '#2a2c33' });
    k.add('trim', new THREE.SphereGeometry(0.046, 10, 8), { at: hand, shade: '#111214' });
    const hip: P3 = [x + s * 0.1, y + 0.02, z + 0.02];
    const knee: P3 = [x + s * 0.13, y + 0.16, z + 0.42];
    k.add('trim', rod(hip, knee, 0.085, 0.062), { shade: '#2a2c33' });
    k.add('trim', rod(knee, [x + s * 0.09, y - 0.07, z + 0.76], 0.062, 0.045), { shade: '#2a2c33' });
  }
  return k.geometry('body')!;
}

export type RoadCar = {
  /** close to: all of it that's solid but the wheels and whoever's driving; the glass; the driver */
  near: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  driver: THREE.BufferGeometry;
  /** from far off: the whole of it in one, a tenth the size (its glass is black) */
  far: THREE.BufferGeometry;
};

const onRoad = new Map<CarBody, RoadCar>();

/** A car as the traffic draws it: doors shut, in as few pieces as can be */
export function roadCar(id: CarBody): RoadCar {
  let r = onRoad.get(id);
  if (r) return r;
  const p = carParts(id);
  const size = CAR_SIZE[id];
  const put = (g: THREE.BufferGeometry, at: P3, turn = 0) => g.clone().rotateX(turn).translate(...at);
  const calipers = ([0, 1] as const).flatMap((end) =>
    [1, -1].map((s) => {
      const g = put(p.calipers[end], [0, 0, 0]);
      if (s < 0) g.rotateY(Math.PI).scale(1, 1, 1);
      return g.translate(s * size.track[end], size.wheelR[end], ((end ? -1 : 1) * size.wheelbase) / 2);
    }),
  );
  const wheel = put(p.steeringWheel, p.column, COLUMN_TILT);
  const near = joined([p.body, p.doors.left.body, p.doors.right.body, wheel, ...calipers])!;
  for (const g of [wheel, ...calipers]) g.dispose();
  const far = assemble(id, SHAPES[id], true).k;
  const wheels = new Stock();
  for (const end of [0, 1] as const) for (const s of [1, -1]) plainWheel(wheels, id, end, s * size.track[end], ((end ? -1 : 1) * size.wheelbase) / 2);
  r = {
    near,
    glass: joined([p.glass, p.doors.left.glass, p.doors.right.glass])!,
    driver: driver(id, p, { bessemer: '#c63a25', tanuki: '#f1f1ec', razorbill: '#e3b341', peregrine: '#4aa8ff' }[id]),
    far: joined([far.geometry('body'), far.geometry('left'), far.geometry('right'), wheels.geometry('body')])!,
  };
  onRoad.set(id, r);
  return r;
}

/** How far the steering column's laid back */
export const COLUMN_TILT = -0.35;
