/* cityLandmarks — the buildings everyone knows, built their own way.

   city.ts works a building out from its outline, its height and its kind,
   which does for a street of houses and not for Apple Park. These few are
   built from photographs instead: the map still gives where each stands and
   its outline, and what goes on that outline is said here, by name.

   San Jose: Apple Park's glass ring under its white canopies; the SAP
   Center's faceted metal roof; City Hall's white tower and the glass dome
   of its rotunda; the Bank of Italy's cupola and spire; the Winchester
   house's red roofs and turrets on yellow walls; The Tech's orange walls
   and blue dome; Levi's Stadium's red bowl; and Lynbrook High School, whose
   brick and stucco wings sit under low charcoal metal roofs (as every
   Californian school's now do here, in its own colours).

   Pittsburgh: the U.S. Steel Tower in its brown weathering steel; PPG
   Place's black glass and spires; BNY Mellon's mansard, Fifth Avenue
   Place's pyramid and mast, the Gulf Tower's stepped top, the Koppers
   Tower's green copper roof; and the stadiums the map gives only as an
   outline: PNC Park's blue seats in limestone, Acrisure's yellow, PayPal
   Park, PPG Paints Arena under its roof; the fountain at the Point. */

import { BAY, TILE, areaOf, cap, edgeOf, face, floorsOf, lin, quad, shade, share, type Acc, type Module, type Planned } from './city';
import { rectRound } from './cityGround';
import type { Feature } from './outskirts';
import { groundAt } from './world';

type V2 = [number, number];
type V3 = [number, number, number];
type RGB = [number, number, number];
type Plain = 'plaster' | 'brick' | 'siding' | 'metal';

/* --- Pieces ---------------------------------------------------------------------------- */

/** The middle of a ring (of its area, not of its corners) */
function centroid(ring: V2[]): V2 {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  return Math.abs(a) < 1e-6 ? ring[0] : [cx / (3 * a), cz / (3 * a)];
}

/** A ring drawn in toward a point (k < 1) or out from it */
const scaled = (ring: V2[], [cx, cz]: V2, k: number): V2[] => ring.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
/** A ring moved `d` metres in toward a point, each corner along its own line to it */
const inset = (ring: V2[], [cx, cz]: V2, d: number): V2[] =>
  ring.map(([x, z]) => {
    const l = Math.hypot(x - cx, z - cz) || 1;
    const k = Math.max(0, 1 - d / l);
    return [cx + (x - cx) * k, cz + (z - cz) * k];
  });

/** Walls round a ring in a plain material, y0 to y1 */
function plainWalls(acc: Acc, ring: V2[], y0: number, y1: number, material: Plain, colour: RGB, foot = 1) {
  const tile = TILE[material];
  let run = 0;
  for (let i = 0; i < ring.length; i++) {
    const e = edgeOf(ring, i);
    if (e.len < 0.05) continue;
    quad(acc[material], e.ax, e.az, e.bx, e.bz, y0, y1, e.nx, e.nz, run / tile, (run + e.len) / tile, y0 / tile, y1 / tile, colour, 0, 0, foot);
    run += e.len;
  }
}

/** Walls round a ring in a module, fitted: whole bays along each wall, `floors` up it */
function moduleWalls(acc: Acc, ring: V2[], y0: number, y1: number, module: Module, floors: number, colour: RGB, seed: number, bay = BAY[module]) {
  const start = seed % 23;
  for (let i = 0; i < ring.length; i++) {
    const e = edgeOf(ring, i);
    if (e.len < 0.05) continue;
    const bays = Math.max(1, Math.round(e.len / bay));
    quad(acc[module], e.ax, e.az, e.bx, e.bz, y0, y1, e.nx, e.nz, start, start + bays, start, start + Math.max(1, floors), colour, 1);
  }
}

/** The surface between two rings with as many corners (a mansard, a hip
    roof, a canopy, a bank of seats): `a` at ya, `b` at yb, facing out and up
    when b is inside a and higher */
function between(acc: Acc, a: V2[], ya: number, b: V2[], yb: number, material: Plain | 'shingle' | 'flat' | 'curtain', colour: RGB, tile = 4) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    const e = edgeOf(a, i);
    if (e.len < 0.02) continue;
    // (both ways round: these are seen from under and from inside as well)
    const pts: V3[] = [[a[i][0], ya, a[i][1]], [a[j][0], ya, a[j][1]], [b[j][0], yb, b[j][1]], [b[i][0], yb, b[i][1]]];
    // a point of a roof: three corners, not four
    const tri = Math.hypot(b[i][0] - b[j][0], b[i][1] - b[j][1]) < 1e-6 ? pts.slice(0, 3) : pts;
    face(acc[material], tri, e.tx, e.tz, tile, colour);
    face(acc[material], [...tri].reverse(), e.tx, e.tz, tile, colour);
  }
}

/** A flat lid over a ring */
function lid(acc: Acc, ring: V2[], y: number, material: 'flat' | 'metal' | 'shingle', colour: RGB, up = true) {
  cap(acc[material], { ring, holes: [] as V2[][] } as never, y, up, colour);
}

/** A dome: `rise` high over a circle of radius r, its foot at y0 */
function dome(acc: Acc, cx: number, cz: number, r: number, y0: number, rise: number, material: 'curtain' | 'flat' | 'metal', colour: RGB, around = 20, up = 6) {
  const at = (i: number, j: number): V3 => {
    const lat = (j / up) * (Math.PI / 2);
    const lon = (i / around) * Math.PI * 2;
    return [cx + Math.cos(lon) * Math.cos(lat) * r, y0 + Math.sin(lat) * rise, cz + Math.sin(lon) * Math.cos(lat) * r];
  };
  const p = acc[material];
  for (let j = 0; j < up; j++)
    for (let i = 0; i < around; i++) {
      const quadOf = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
      const [a, b, c] = quadOf;
      let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const n = Math.hypot(nx, ny, nz) || 1;
      nx /= n; ny /= n; nz /= n;
      const uv = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
      // (outward is away from the dome's own axis)
      const flip = nx * (a[0] - cx) + nz * (a[2] - cz) + ny < 0;
      const order = j === up - 1 ? [0, 1, 3] : [0, 1, 2, 0, 2, 3];
      for (const k of flip ? [...order].reverse() : order) {
        p.pos.push(...quadOf[k]);
        p.nor.push(flip ? -nx : nx, flip ? -ny : ny, flip ? -nz : nz);
        p.uv.push(uv[k][0], uv[k][1]);
        p.col.push(...colour);
        p.glow.push(material === 'curtain' ? 1 : 0);
      }
    }
}

/** A spire: a four-sided point on a square */
function spire(acc: Acc, x: number, z: number, half: number, y0: number, y1: number, material: 'curtain' | 'metal' | 'flat' | 'shingle', colour: RGB) {
  const ring: V2[] = [[x - half, z - half], [x - half, z + half], [x + half, z + half], [x + half, z - half]];
  if (areaSigned(ring) < 0) ring.reverse();
  between(acc, ring, y0, ring.map(() => [x, z] as V2), y1, material === 'curtain' ? 'curtain' : material, colour, 3);
}
const areaSigned = (ring: V2[]) => ring.reduce((a, [x, z], i) => a + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * z, 0);

/** A tower's body in one module from the ground up, and where its roof starts */
function tower(acc: Acc, p: Planned, module: Module, colour: RGB, fh: number, top = p.b.eave): number {
  const { b } = p;
  plainWalls(acc, b.ring, b.foot, b.base, 'plaster', shade(colour, 0.7));
  const floors = Math.max(1, Math.round((top - b.base) / fh));
  for (const ring of [b.ring, ...b.holes]) moduleWalls(acc, ring, b.base, top, module, floors, colour, p.seed);
  return top;
}

/* --- The buildings ------------------------------------------------------------------------ */

type Maker = (acc: Acc, p: Planned) => void;
const c = lin;

/** A crown on a tower: its walls end `under` below its top, and the rest is this */
const crowned =
  (module: Module, colour: string, fh: number, under: number, crown: (acc: Acc, p: Planned, y: number, mid: V2) => void): Maker =>
  (acc, p) => {
    const y = tower(acc, p, module, c(colour), fh, p.b.eave - Math.min(under, (p.b.eave - p.b.base) * 0.3));
    crown(acc, p, y, centroid(p.b.ring));
  };

const BUILT: Record<string, Maker> = {
  // a mile round: four floors of curved glass, a white canopy over each, the roof all solar panels
  'Apple Park'(acc, p) {
    const { b } = p;
    const mid = centroid(b.ring);
    const glass = c('#cfe2ec');
    const white = c('#f4f4f1');
    const floors = 4;
    const each = (b.eave - b.base) / floors;
    plainWalls(acc, b.ring, b.foot, b.base, 'plaster', shade(white, 0.8));
    for (const ring of [b.ring, ...b.holes]) {
      moduleWalls(acc, ring, b.base, b.eave, 'curtain', floors, glass, p.seed, 6);
      // (the hole's ring runs the other way: its canopies reach in, toward the middle)
      const out = ring === b.ring ? 3.2 : -3.2;
      for (let f = 1; f <= floors; f++) {
        const y = b.base + each * f - 0.5;
        const far = inset(ring, mid, -out);
        between(acc, far, y, ring, y + 0.02, 'flat', white, 12);
        between(acc, ring, y - 0.35, far, y - 0.33, 'flat', shade(white, 0.8), 12);
        between(acc, far, y - 0.34, far, y, 'flat', white, 12);
      }
    }
    cap(acc.flat, b, b.eave + 0.05, true, c('#3b4350'));
  },
  // the Shark Tank: steel and glass under a roof that climbs in facets to a flat top
  'SAP Center'(acc, p) {
    const { b } = p;
    const mid = centroid(b.ring);
    const steel = c('#c9cdd1');
    const eave = b.base + (b.eave - b.base) * 0.62;
    plainWalls(acc, b.ring, b.foot, b.base + 4.5, 'plaster', c('#b9b4aa'), 0.85);
    moduleWalls(acc, b.ring, b.base + 4.5, eave - 3, 'ribbon', 2, steel, p.seed, 5);
    plainWalls(acc, b.ring, eave - 3, eave, 'metal', steel);
    const step = scaled(b.ring, mid, 0.78);
    const topRing = scaled(b.ring, mid, 0.42);
    between(acc, b.ring, eave, step, eave + (b.eave - eave) * 0.45, 'metal', c('#d9dcdf'));
    between(acc, step, eave + (b.eave - eave) * 0.45, topRing, b.eave, 'metal', c('#e6e8ea'));
    lid(acc, topRing, b.eave, 'flat', c('#dfe1e3'));
  },
  // eighteen floors of white concrete and glass, shaded floor by floor
  'City Hall Tower'(acc, p) {
    tower(acc, p, 'ribbon', c('#f1efe9'), 4.6);
    cap(acc.flat, p.b, p.b.eave, true, c('#c9c7c0'));
  },
  // the rotunda: a glass drum, and a glass dome over it
  'Janet Gray Hayes Rotunda'(acc, p) {
    const { b } = p;
    const [cx, cz] = centroid(b.ring);
    const r = Math.sqrt(areaOf(b.ring) / Math.PI);
    const drum = b.base + (b.eave - b.base) * 0.42;
    const glass = c('#a9cfe0');
    plainWalls(acc, b.ring, b.foot, b.base, 'plaster', c('#bdb8ac'));
    moduleWalls(acc, b.ring, b.base, drum, 'curtain', 3, glass, p.seed, 3);
    dome(acc, cx, cz, r * 1.02, drum, b.eave - drum, 'curtain', glass, 24, 7);
  },
  // 1926: cream terracotta, a cupola, and a spire with a light on it
  'Bank of Italy Building': crowned('punched', '#e6dabb', 3.8, 18, (acc, p, y, mid) => {
    const cream = c('#e6dabb');
    const a = scaled(p.b.ring, mid, 0.62);
    lid(acc, p.b.ring, y, 'flat', c('#b9b2a2'));
    plainWalls(acc, a, y, y + 7, 'plaster', cream);
    const b2 = scaled(p.b.ring, mid, 0.34);
    between(acc, a, y + 7, b2, y + 11, 'flat', c('#8fa39a'));
    plainWalls(acc, b2, y + 11, y + 15, 'plaster', cream);
    spire(acc, mid[0], mid[1], 2.6, y + 15, y + 30, 'flat', c('#8fa39a'));
  }),
  // Sarah Winchester's house: yellow walls, red roofs at every height, turrets
  'Winchester Mystery House'(acc, p) {
    const { b, seed } = p;
    const mid = centroid(b.ring);
    const yellow = c('#e4cc7c');
    const red = c('#a63a2e');
    const eave = b.base + 7.2;
    plainWalls(acc, b.ring, b.foot, b.base, 'plaster', shade(yellow, 0.8));
    for (const ring of [b.ring, ...b.holes]) moduleWalls(acc, ring, b.base, eave, 'punched', 2, yellow, seed, 2.6);
    const out = inset(b.ring, mid, -0.6);
    const ridge = inset(b.ring, mid, 6.5);
    between(acc, out, eave - 0.2, ridge, eave + 4.2, 'shingle', red);
    lid(acc, ridge, eave + 4.2, 'shingle', shade(red, 0.9));
    // a turret wherever the walls turn sharply out, up to a handful
    let made = 0;
    for (let i = 0; i < b.ring.length && made < 7; i++) {
      const prev = edgeOf(b.ring, (i + b.ring.length - 1) % b.ring.length);
      const next = edgeOf(b.ring, i);
      if (prev.len < 4 || next.len < 4 || prev.tx * next.tz - prev.tz * next.tx > -0.5 || share(seed, i) < 0.35) continue;
      const [x, z] = inset([b.ring[i]], mid, 2.2)[0];
      const tall = 3 + 4 * share(seed, i + 40);
      const sq: V2[] = [[x - 1.7, z - 1.7], [x - 1.7, z + 1.7], [x + 1.7, z + 1.7], [x + 1.7, z - 1.7]];
      if (areaSigned(sq) < 0) sq.reverse();
      moduleWalls(acc, sq, eave - 0.5, eave + tall, 'punched', 1, yellow, seed + i, 3.4);
      spire(acc, x, z, 2.1, eave + tall, eave + tall + 4.4, 'shingle', red);
      made++;
    }
  },
  // The Tech: mango walls and an azure dome
  'The Tech Interactive'(acc, p) {
    const { b } = p;
    const [cx, cz] = centroid(b.ring);
    plainWalls(acc, b.ring, b.foot, b.eave, 'plaster', c('#e08a34'), 0.88);
    cap(acc.flat, b, b.eave, true, c('#c9c4b8'));
    const r = Math.min(13, Math.sqrt(areaOf(b.ring)) * 0.22);
    plainWalls(acc, circle(cx, cz, r, 18), b.eave, b.eave + 5, 'plaster', c('#2f6fb5'));
    dome(acc, cx, cz, r, b.eave + 5, r * 0.75, 'flat', c('#2f6fb5'), 18, 5);
  },
  // the mission-style cathedral: cream walls, a blue-grey dome between two towers
  'Cathedral Basilica of Saint Joseph'(acc, p) {
    const { b } = p;
    const [cx, cz] = centroid(b.ring);
    const cream = c('#e9e1cd');
    const wall = b.base + (b.eave - b.base) * 0.55;
    plainWalls(acc, b.ring, b.foot, b.base, 'plaster', shade(cream, 0.8));
    moduleWalls(acc, b.ring, b.base, wall, 'punched', 1, cream, p.seed, 5);
    cap(acc.flat, b, wall, true, c('#9a9f9d'));
    const r = Math.sqrt(areaOf(b.ring)) * 0.2;
    plainWalls(acc, circle(cx, cz, r, 16), wall, wall + 5, 'plaster', cream);
    dome(acc, cx, cz, r * 1.05, wall + 5, b.eave - wall - 5, 'metal', c('#8a9aa5'), 16, 5);
  },
  // weathering steel, sixty-four floors of it, three-sided
  'U.S. Steel Tower'(acc, p) {
    tower(acc, p, 'ribbon', c('#6d5444'), 4);
    cap(acc.flat, p.b, p.b.eave, true, c('#3d332d'));
  },
  'BNY Mellon Center': crowned('ribbon', '#aab3b8', 4, 26, (acc, p, y, mid) => {
    const top = scaled(p.b.ring, mid, 0.5);
    between(acc, p.b.ring, y, top, p.b.eave, 'metal', c('#8c979e'));
    lid(acc, top, p.b.eave, 'flat', c('#7f8990'));
  }),
  'Fifth Avenue Place': crowned('punched', '#c4b2a6', 3.9, 34, (acc, p, y, mid) => {
    const top = scaled(p.b.ring, mid, 0.12);
    between(acc, p.b.ring, y, top, p.b.eave, 'metal', c('#9aa0a2'));
    spire(acc, mid[0], mid[1], 1.2, p.b.eave - 2, p.b.eave + 48, 'metal', c('#c9cdd0'));
  }),
  // art deco: the top steps in like a pyramid, and a beacon on it
  'Gulf Tower': crowned('punched', '#d3c9b2', 3.9, 30, (acc, p, y, mid) => {
    const stone = c('#d3c9b2');
    let ring = p.b.ring;
    const rise = (p.b.eave - y) / 5;
    for (let i = 0; i < 5; i++) {
      const next = scaled(p.b.ring, mid, 0.82 - i * 0.16);
      lid(acc, ring, y + rise * i, 'flat', shade(stone, 0.85));
      plainWalls(acc, next, y + rise * i, y + rise * (i + 1), 'plaster', stone);
      ring = next;
    }
    spire(acc, mid[0], mid[1], Math.sqrt(areaOf(ring)) / 2, p.b.eave, p.b.eave + 9, 'flat', c('#e08a34'));
  }),
  // limestone under a chateau roof of green copper
  'Koppers Tower': crowned('punched', '#d6ccb6', 3.9, 22, (acc, p, y, mid) => {
    const top = scaled(p.b.ring, mid, 0.22);
    between(acc, p.b.ring, y, top, p.b.eave, 'metal', c('#5f9c88'));
    lid(acc, top, p.b.eave, 'flat', c('#4f8573'));
  }),
  // a bowl of red seats, and the field in the hole the map leaves in it
  'Levi’s Stadium'(acc, p) {
    const { b } = p;
    const inner = b.holes[0] ? [...b.holes[0]].reverse() : scaled(b.ring, centroid(b.ring), 0.5);
    bowl(acc, b.ring, inner, b.base, b.eave, c('#b3202a'), c('#c9cdd1'), 'ribbon', p.seed);
  },
};

/** PPG Place: black glass, and a spire on every corner */
const ppg: Maker = (acc, p) => {
  const { b } = p;
  const glass = c('#56636f');
  const y = tower(acc, p, 'curtain', glass, 3.9);
  cap(acc.flat, b, y, true, c('#2f363d'));
  const high = b.eave - b.base;
  const tall = Math.max(5, Math.min(26, high * 0.16));
  const half = Math.max(1.6, Math.min(4.5, Math.sqrt(areaOf(b.ring)) * 0.07));
  const mid = centroid(b.ring);
  for (let i = 0; i < b.ring.length; i++) {
    const prev = edgeOf(b.ring, (i + b.ring.length - 1) % b.ring.length);
    const next = edgeOf(b.ring, i);
    if (prev.len < 2 || next.len < 2 || Math.abs(prev.tx * next.tx + prev.tz * next.tz) > 0.5) continue;
    const [x, z] = inset([b.ring[i]], mid, half * 1.2)[0];
    spire(acc, x, z, half, y, y + tall, 'curtain', glass);
  }
  if (high > 100) spire(acc, mid[0], mid[1], half * 2.4, y, y + tall * 1.5, 'curtain', glass);
};
for (const n of ['One', 'Two', 'Three', 'Four', 'Five', 'Six']) BUILT[`${n} PPG Place`] = ppg;

function circle(cx: number, cz: number, r: number, n: number): V2[] {
  const ring: V2[] = [];
  for (let i = 0; i < n; i++) ring.push([cx + Math.cos((i / n) * Math.PI * 2) * r, cz + Math.sin((i / n) * Math.PI * 2) * r]);
  if (areaSigned(ring) < 0) ring.reverse();
  return ring;
}

/** A ring with `n` corners spaced evenly round another's outline */
function resample(ring: V2[], n: number): V2[] {
  const lens = ring.map((_, i) => edgeOf(ring, i).len);
  const total = lens.reduce((a, l) => a + l, 0);
  const out: V2[] = [];
  let i = 0;
  let run = 0;
  for (let k = 0; k < n; k++) {
    const d = (k / n) * total;
    while (i < ring.length - 1 && run + lens[i] < d) run += lens[i++];
    const t = lens[i] ? (d - run) / lens[i] : 0;
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
  }
  return out;
}

/** A stadium: its outside wall, and banks of seats down from the top of it
    to the edge of the field. `open`: the share of the way round (from the
    first corner) left without an upper tier, as a ballpark is toward its
    outfield. */
function bowl(acc: Acc, outer: V2[], field: V2[], base: number, top: number, seats: RGB, shell: RGB, module: Module, seed: number, open = 0) {
  const n = 48;
  let out = resample(outer, n);
  if (areaSigned(out) < 0) out = out.reverse();
  // each corner's place at the field's edge: on the line to the middle
  const r = rectRound(field);
  const reach = (x: number, z: number): V2 => {
    const u = (x - r.x) * r.ux + (z - r.z) * r.uz;
    const v = -(x - r.x) * r.uz + (z - r.z) * r.ux;
    const k = Math.min(1, 1 / Math.max(Math.abs(u) / (r.len / 2 + 6), Math.abs(v) / (r.wid / 2 + 6), 1e-6));
    return [r.x + (x - r.x) * k, r.z + (z - r.z) * k];
  };
  const foot = base - 2.5;
  const high = top - base;
  const inner = out.map(([x, z]) => reach(x, z));
  const rim = out.map((_, i) => {
    const low = open > 0 && i / n < open;
    return base + high * (low ? 0.34 : 1);
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const e = edgeOf(out, i);
    if (e.len < 0.05) continue;
    const y = Math.min(rim[i], rim[j]);
    // the wall outside, in two floors of glass under a band
    plainWalls(acc, [out[i], out[j]], foot, base, 'plaster', shade(shell, 0.75));
    const floors = Math.max(1, Math.round((y - base - 1.5) / 5));
    quad(acc[module], e.ax, e.az, e.bx, e.bz, base, y - 1.5, e.nx, e.nz, seed % 17, (seed % 17) + Math.max(1, Math.round(e.len / 5)), 0, floors, shell, 1);
    quad(acc.plaster, e.ax, e.az, e.bx, e.bz, y - 1.5, y + 1.1, e.nx, e.nz, 0, e.len / 4, 0, 0.6, shade(shell, 0.85));
    // the seats: down from the rim to the field, rows across them
    const a: V3 = [out[i][0], rim[i], out[i][1]];
    const b: V3 = [out[j][0], rim[j], out[j][1]];
    const d: V3 = [inner[i][0], base + 1.2, inner[i][1]];
    const f: V3 = [inner[j][0], base + 1.2, inner[j][1]];
    face(acc.siding, [a, b, f, d], e.tx, e.tz, 2.4, seats);
    face(acc.siding, [d, f, b, a], e.tx, e.tz, 2.4, seats);
    // the wall at the field's edge
    const wall: V3[] = [d, f, [f[0], foot, f[2]], [d[0], foot, d[2]]];
    face(acc.plaster, wall, e.tx, e.tz, 4, c('#3f6f4a'));
    face(acc.plaster, [...wall].reverse(), e.tx, e.tz, 4, c('#3f6f4a'));
  }
}

/** A stadium the map gives as an outline and a name */
const GROUNDS: Record<string, { seats: string; shell: string; module: Module; high: number; open?: number; roof?: boolean }> = {
  'PNC Park': { seats: '#2a4f8f', shell: '#dccfae', module: 'punched', high: 26, open: 0.42 },
  'Acrisure Stadium': { seats: '#e2b530', shell: '#b9bec2', module: 'ribbon', high: 38, open: 0.16 },
  'PayPal Park': { seats: '#1f56a8', shell: '#c9cdd1', module: 'ribbon', high: 20, open: 0.2 },
  'PPG Paints Arena': { seats: '#1b1b1c', shell: '#c9d6de', module: 'curtain', high: 30, roof: true },
};

/** The school whose grounds a building stands in, if the map names them */
function schoolOf(p: Planned, features: Feature[]): string | null {
  const [x, z] = p.b.centre;
  for (const f of features) {
    if (f.kind !== 'school' || !f.name) continue;
    let inside = false;
    for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) {
      const [xi, zi] = f.ring[i];
      const [xj, zj] = f.ring[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return f.name;
  }
  return null;
}

/** A Californian school's wing: a brick base under a band of windows, and a
    low metal roof that reaches well past the walls. `own`: its colours
    (brick, stucco, roof), where they're known. */
const SCHOOLS: Record<string, [string, string, string]> = {
  'Lynbrook High School': ['#9a4b3a', '#ece6d8', '#4b4f55'],
};
const SCHOOL_BRICK = ['#a8644a', '#8f5a48', '#b08a62', '#9a4b3a'];
const SCHOOL_ROOF = ['#565a5f', '#6b6f73', '#7a6a58', '#4f6a60', '#8a8f93'];

function school(acc: Acc, p: Planned, name: string | null) {
  const { b, seed } = p;
  const own = name ? SCHOOLS[name] : undefined;
  const brick = c(own?.[0] ?? SCHOOL_BRICK[Math.floor(share(seed, 60) * SCHOOL_BRICK.length)]);
  const stucco = c(own?.[1] ?? '#e9e2d0');
  const roof = c(own?.[2] ?? SCHOOL_ROOF[Math.floor(share(seed, 61) * SCHOOL_ROOF.length)]);
  const high = b.eave - b.base;
  const { ground, upper } = floorsOf(high, 3.9, 3.7);
  const sill = Math.min(1.1, ground * 0.3);
  const mid = centroid(b.ring);
  plainWalls(acc, b.ring, b.foot, b.base + sill, 'brick', brick, 0.85);
  for (const ring of [b.ring, ...b.holes]) {
    moduleWalls(acc, ring, b.base + sill, b.base + ground, 'ribbon', 1, stucco, seed, 4);
    if (upper) moduleWalls(acc, ring, b.base + ground, b.eave, 'ribbon', upper, stucco, seed + 7, 4);
  }
  // the roof: out past the walls, and up a little to a flat middle
  const area = areaOf(b.ring);
  const eaves = inset(b.ring, mid, -1.5);
  const rise = Math.min(2.6, Math.sqrt(area) * 0.06);
  const flatTop = inset(b.ring, mid, Math.min(Math.sqrt(area) * 0.3, 7));
  between(acc, eaves, b.eave, flatTop, b.eave + rise, 'metal', roof, 3);
  lid(acc, flatTop, b.eave + rise, 'metal', shade(roof, 0.92));
  // its underside, and the fascia along its edge
  between(acc, b.ring, b.eave - 0.02, eaves, b.eave - 0.02, 'plaster', shade(stucco, 0.75));
  between(acc, eaves, b.eave - 0.35, eaves, b.eave, 'plaster', shade(roof, 0.8));
  if (b.holes.length) cap(acc.flat, b, b.eave - 0.05, true, shade(roof, 0.9));
}

/** What city.ts is given: `building` builds one its own way if it's one of
    these (and says so); `extra` adds the stadiums and the fountain, which
    aren't buildings on the map at all. `west`: the town is a Californian one. */
export function landmarks(features: Feature[], inChunk: (x: number, z: number) => boolean, west: boolean) {
  return {
    building(acc: Acc, p: Planned): boolean {
      const { b } = p;
      if (b.ring.length < 3 || b.bottom > b.base + 0.5) return false;
      const make = b.name ? BUILT[b.name] : undefined;
      if (make) {
        make(acc, p);
        return true;
      }
      if (west && p.kind === 'school' && !b.roofs.length && areaOf(b.ring) > 60) {
        school(acc, p, schoolOf(p, features));
        return true;
      }
      return false;
    },
    extra(acc: Acc) {
      for (const f of features) {
        if (f.ring.length < 3) continue;
        const r = rectRound(f.ring);
        // (it reaches into several chunks: the one its middle is in builds it)
        if (!inChunk(r.x, r.z)) continue;
        if (f.kind === 'fountain' && r.len > 12) {
          const y = groundAt(r.x, r.z);
          const jet = circle(r.x, r.z, 1.1, 8);
          between(acc, jet, y, jet.map(() => [r.x, r.z] as V2), y + Math.min(45, r.len), 'flat', c('#eef6fb'), 2);
          dome(acc, r.x, r.z, Math.min(6, r.len * 0.12), y, 2.5, 'flat', c('#dcecf5'), 12, 3);
          continue;
        }
        if (f.kind !== 'stadium') continue;
        // (only the ones known from photographs: a school's field is called a stadium too)
        const g = f.name ? GROUNDS[f.name] : undefined;
        if (!g) continue;
        const base = groundAt(r.x, r.z);
        // the field: the pitch the map draws inside it, else the middle of its own outline
        const mid = centroid(f.ring);
        const pitch = features.find((o) => o.kind === 'pitch' && o !== f && Math.hypot(rectRound(o.ring).x - mid[0], rectRound(o.ring).z - mid[1]) < r.wid * 0.4 && areaOf(o.ring) > 2000);
        const field = pitch ? pitch.ring : scaled(f.ring, mid, 0.5);
        if (g.roof) {
          // an arena: glass walls, and a roof that rises a little to its middle
          plainWalls(acc, f.ring, base - 2.5, base, 'plaster', c('#a9a59b'));
          moduleWalls(acc, f.ring, base, base + g.high * 0.7, g.module, 4, c(g.shell), 3, 4);
          const top = scaled(f.ring, mid, 0.45);
          between(acc, inset(f.ring, mid, -1.5), base + g.high * 0.7, top, base + g.high, 'metal', c('#e3e6e8'));
          lid(acc, top, base + g.high, 'flat', c('#d6d9db'));
        } else bowl(acc, f.ring, field, base, base + g.high, c(g.seats), c(g.shell), g.module, 5, g.open ?? 0);
      }
    },
  };
}
