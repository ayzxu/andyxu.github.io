/* build-world — turns a location's cache (fetch-world.mjs) into the files
   the world engine streams: public/worlds/<id>/manifest.json and one file
   per 256 m chunk in public/worlds/<id>/chunks.

     node tools/world/build-world.mjs <id>

   Everything is in metres around the location's origin (x east, z south, y
   up from `base`), on a chunk lattice that starts at the origin, so any two
   locations that share an origin line up.

   manifest.json
     bounds     the region, in metres
     exclude    a rectangle left to someone else (the hand-built campus), or null
     terrain    the whole region's ground: an Int16 grid of decimetres above
                `base`, base64, already dug out under water
     chunks     the chunk files there are, as "i_j"
     places     named spots worth going to: where to stand and where to look

   chunks/<i>_<j>.json
     c    land cover, 64 × 64 cells of 4 m, run-length encoded [kind, count, …]
          (0 built-up, 1 grass, 2 woods, 3 water, 4 car park)
     wl   the water's level in this chunk, if it has any
     b    buildings: h height, s style, p outline (decimetres), q holes,
          m where a raised part starts, n name; a house has e (its eaves'
          height) and r (its roof: [1 hipped, four corners, eaves, ridge])
     ph   1 where there's an aerial photo of the chunk (ground/<i>_<j>.jpg)
     p    roads and paths: k road|walk, w width, p points; b 1 for a bridge,
          with y its deck's height at either end (g: which ends sit on the
          ground, wherever that is when it's drawn), t 1 for a truss
     t    trees, as decimetre pairs */

import { copyFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { CHUNK, COVER_CELL, COVER_N, decodePng, frame, here, latToTileY, lonToTileX, readLocation, repo } from './geo.mjs';

const loc = readLocation(process.argv[2]);
const cache = join(here, 'cache', loc.id);
const outDir = join(repo, 'public', 'worlds', loc.id);
const { project, unproject } = frame(loc.origin);

/* --- Elevation ---------------------------------------------------------------- */

const tiles = new Map();
for (const f of readdirSync(join(cache, 'terrain'))) {
  const [z, x, y] = f.replace('.png', '').split('-').map(Number);
  if (z === loc.terrainZoom) tiles.set(`${x},${y}`, decodePng(readFileSync(join(cache, 'terrain', f))));
}
if (!tiles.size) throw new Error(`no terrain tiles at zoom ${loc.terrainZoom}: run fetch-world.mjs ${loc.id}`);

/** Metres above sea level at a point, bilinear over the tiles' pixels */
function elevationAt(lat, lon) {
  const gx = lonToTileX(lon, loc.terrainZoom) * 256 - 0.5;
  const gy = latToTileY(lat, loc.terrainZoom) * 256 - 0.5;
  const sample = (px, py) => {
    const t = tiles.get(`${Math.floor(px / 256)},${Math.floor(py / 256)}`);
    if (!t) return NaN;
    const o = ((((py % 256) + 256) % 256) * t.width + (((px % 256) + 256) % 256)) * t.bpp;
    return t.px[o] * 256 + t.px[o + 1] + t.px[o + 2] / 256 - 32768;
  };
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const h = [sample(x0, y0), sample(x0 + 1, y0), sample(x0, y0 + 1), sample(x0 + 1, y0 + 1)];
  // (at the very edge of what was fetched, the pixels there are stand in)
  const known = h.filter(Number.isFinite);
  if (!known.length) return NaN;
  const [a, b, c, d] = h.map((v) => (Number.isFinite(v) ? v : known[0]));
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
const rawGround = (x, z) => elevationAt(...unproject(x, z));

/* --- The region, on the chunk lattice ----------------------------------------- */

const [west, south] = project(loc.bbox.south, loc.bbox.west);
const [east, north] = project(loc.bbox.north, loc.bbox.east);
const bounds = { minX: west, minZ: north, maxX: east, maxZ: south };
const exclude = loc.exclude
  ? (() => {
      const [x0, z1] = project(loc.exclude.south, loc.exclude.west);
      const [x1, z0] = project(loc.exclude.north, loc.exclude.east);
      return { minX: x0, minZ: z0, maxX: x1, maxZ: z1 };
    })()
  : null;
const inRegion = (x, z) => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
const inExclude = (x, z) => !!exclude && x >= exclude.minX && x <= exclude.maxX && z >= exclude.minZ && z <= exclude.maxZ;
const wanted = (x, z) => inRegion(x, z) && !inExclude(x, z);

const ci0 = Math.floor(bounds.minX / CHUNK);
const cj0 = Math.floor(bounds.minZ / CHUNK);
const ci1 = Math.floor(bounds.maxX / CHUNK);
const cj1 = Math.floor(bounds.maxZ / CHUNK);
const chunkOf = (x, z) => `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;

/* --- OpenStreetMap ------------------------------------------------------------ */

const osm = JSON.parse(readFileSync(join(cache, 'osm.json'), 'utf8'));
const nodes = new Map();
const ways = new Map();
const relations = new Map();
// Overpass repeats an element it both matched and recursed into; the repeat
// carries no tags, so it must never replace the tagged one
for (const e of osm.elements) {
  const into = { node: nodes, way: ways, relation: relations }[e.type];
  if (into && !(into.get(e.id)?.tags && !e.tags)) into.set(e.id, e);
}

const toLocal = (ids) => {
  const pts = [];
  for (const id of ids) {
    const n = nodes.get(id);
    if (n) pts.push(project(n.lat, n.lon));
  }
  return pts;
};
const dm = (v) => Math.round(v * 10);
const flat = (pts) => pts.flatMap(([x, z]) => [dm(x), dm(z)]);
const centre = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

/** Drop repeated and nearly-collinear points; closed rings are opened */
function cleanRing(pts) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.3) out.push(p);
  }
  if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.3) out.pop();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const p = out[(i + out.length - 1) % out.length];
      const q = out[i];
      const r = out[(i + 1) % out.length];
      const cross = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      if (Math.abs(cross) / (Math.hypot(r[0] - p[0], r[1] - p[1]) || 1) < 0.15) {
        out.splice(i, 1);
        changed = true;
        i--;
      }
    }
  }
  return out;
}

const signedArea = (pts) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
};
const orient = (pts, ccw) => (signedArea(pts) > 0 === ccw ? pts : pts.slice().reverse());

/** Stitch a multipolygon's member ways into closed rings (of node ids) */
function assembleRings(memberWays) {
  const segs = memberWays.map((w) => w.nodes.slice()).filter((s) => s.length > 1);
  const rings = [];
  while (segs.length) {
    let ring = segs.shift();
    let grew = true;
    while (ring[0] !== ring[ring.length - 1] && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const end = ring[ring.length - 1];
        if (s[0] === end) ring = ring.concat(s.slice(1));
        else if (s[s.length - 1] === end) ring = ring.concat(s.slice(0, -1).reverse());
        else continue;
        segs.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring[0] === ring[ring.length - 1]) rings.push(ring);
  }
  return rings;
}

/** A relation's member ways by role, following relations nested in it */
function memberWays(r, inner, seen = new Set()) {
  if (seen.has(r.id)) return [];
  seen.add(r.id);
  return r.members.flatMap((m) => {
    if (m.type === 'relation') return relations.has(m.ref) ? memberWays(relations.get(m.ref), inner, seen) : [];
    const w = m.type === 'way' && (m.role === 'inner') === inner ? ways.get(m.ref) : null;
    return w ? [w] : [];
  });
}

/* --- Land cover: a 4 m raster of the whole region ------------------------------ */

const COVER = { built: 0, grass: 1, wood: 2, water: 3, parking: 4 };

function coverKind(t) {
  if (!t) return null;
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin') return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub') return 'wood';
  if (t.amenity === 'parking' || t.landuse === 'garages') return 'parking';
  if (
    ['grass', 'meadow', 'recreation_ground', 'village_green', 'cemetery', 'farmland', 'orchard', 'allotments'].includes(t.landuse) ||
    ['park', 'garden', 'common', 'golf_course', 'pitch', 'playground', 'nature_reserve', 'dog_park'].includes(t.leisure) ||
    ['grassland', 'heath', 'wetland'].includes(t.natural)
  )
    return 'grass';
  // a suburb's house lots are lawn and garden between the houses, where the location says so
  if (loc.yards && t.landuse === 'residential') return 'yard';
  return null;
}

const gridX0 = ci0 * CHUNK;
const gridZ0 = cj0 * CHUNK;
const gridW = (ci1 - ci0 + 1) * COVER_N;
const gridH = (cj1 - cj0 + 1) * COVER_N;
const cover = new Uint8Array(gridW * gridH);
/** cells that are house lots; and cells a building or a road stands on */
const yards = new Uint8Array(gridW * gridH);
const taken = new Uint8Array(gridW * gridH);

/** Fill a polygon (its rings, even-odd, so holes stay clear) into the raster */
function paint(rings, value, into = cover) {
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const r of rings) for (const [, z] of r) {
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const r0 = Math.max(0, Math.floor((z0 - gridZ0) / COVER_CELL));
  const r1 = Math.min(gridH - 1, Math.floor((z1 - gridZ0) / COVER_CELL));
  for (let r = r0; r <= r1; r++) {
    const z = gridZ0 + (r + 0.5) * COVER_CELL;
    const xs = [];
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i];
        const [xj, zj] = ring[j];
        if (zi > z !== zj > z) xs.push(((xj - xi) * (z - zi)) / (zj - zi) + xi);
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - gridX0) / COVER_CELL - 0.5));
      const c1 = Math.min(gridW - 1, Math.floor((xs[k + 1] - gridX0) / COVER_CELL - 0.5));
      for (let c = c0; c <= c1; c++) into[r * gridW + c] = value;
    }
  }
}

{
  const shapes = { yard: [], grass: [], parking: [], wood: [], water: [] };
  for (const w of ways.values()) {
    const k = coverKind(w.tags);
    if (!k || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
    const ring = toLocal(w.nodes);
    if (ring.length < 4) continue;
    shapes[k].push([ring]);
    // (a pitch or a running track is kept clear of scattered trees)
    if (['pitch', 'track'].includes(w.tags.leisure)) paint([ring], 1, taken);
  }
  for (const r of relations.values()) {
    const k = coverKind(r.tags);
    if (!k) continue;
    const rings = [...assembleRings(memberWays(r, false)), ...assembleRings(memberWays(r, true))].map(toLocal).filter((g) => g.length >= 4);
    if (rings.length) shapes[k].push(rings);
  }
  // later kinds win where they overlap: a pond in a wood in a park
  for (const k of ['yard', 'grass', 'parking', 'wood', 'water']) for (const rings of shapes[k]) paint(rings, COVER[k === 'yard' ? 'grass' : k]);
  // (which grass is house lots, for scattering their trees more thickly than a park's)
  for (const rings of shapes.yard) paint(rings, 1, yards);
}
const coverAt = (x, z) => {
  const c = Math.floor((x - gridX0) / COVER_CELL);
  const r = Math.floor((z - gridZ0) / COVER_CELL);
  return c < 0 || r < 0 || c >= gridW || r >= gridH ? 0 : cover[r * gridW + c];
};

/* --- Terrain: the whole region, dug out under water ---------------------------- */

const CELL = loc.cell;
const tx0 = Math.floor(bounds.minX / CELL) * CELL;
const tz0 = Math.floor(bounds.minZ / CELL) * CELL;
const cols = Math.ceil((bounds.maxX - tx0) / CELL) + 1;
const rows = Math.ceil((bounds.maxZ - tz0) / CELL) + 1;
/** How far the bed is dug below the water's surface (m): enough to wade in
    up to the waist, with your eyes still above it */
const WATER_DEPTH = 1;
const heights = new Float64Array(cols * rows);
let lowest = Infinity;
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    const x = tx0 + c * CELL;
    const z = tz0 + r * CELL;
    let h = rawGround(x, z);
    if (!Number.isFinite(h)) throw new Error(`no elevation at ${x}, ${z}: fetch again`);
    // how much of the ground round this point is under water
    let wet = 0;
    let n = 0;
    for (let dx = -CELL / 2 + COVER_CELL / 2; dx < CELL / 2; dx += COVER_CELL)
      for (let dz = -CELL / 2 + COVER_CELL / 2; dz < CELL / 2; dz += COVER_CELL) {
        n++;
        if (coverAt(x + dx, z + dz) === COVER.water) wet++;
      }
    h -= WATER_DEPTH * (wet / n);
    heights[r * cols + c] = h;
    lowest = Math.min(lowest, h);
  }
}
const base = loc.base ?? Math.floor(lowest);
/** Ground (m above `base`) before any digging, for standing things on */
const groundAt = (x, z) => rawGround(x, z) - base;

/* --- Buildings ------------------------------------------------------------------ */

const KIND_HEIGHT = {
  house: 9, detached: 9, semidetached_house: 9, terrace: 9, residential: 11, apartments: 15, dormitory: 16,
  garage: 4, garages: 4, shed: 3, roof: 5, church: 18, cathedral: 22, chapel: 12, commercial: 12, retail: 8,
  industrial: 10, warehouse: 10, university: 15, college: 15, school: 12, hospital: 20, office: 16, hotel: 20,
  parking: 12, civic: 12, public: 12, yes: 9,
};

function heightOf(tags) {
  const h = parseFloat(tags.height);
  if (h > 0) return h;
  const lv = parseFloat(tags['building:levels']);
  if (lv > 0) return lv * 3.5 + (parseFloat(tags['roof:levels']) || 0) * 2.5 + 1;
  return KIND_HEIGHT[tags.building] ?? 9;
}

/** The facade a building wears, from what it is (and, for the plain ones,
    one of three by its id, so a street isn't all one render) */
function styleOf(tags, id, height) {
  const kind = tags.building;
  if (['house', 'detached', 'residential', 'apartments', 'terrace', 'semidetached_house', 'garage', 'garages', 'shed', 'dormitory'].includes(kind)) return 'house';
  if (['church', 'cathedral', 'chapel', 'civic', 'museum', 'public', 'university', 'college', 'school'].includes(kind) || tags.amenity === 'place_of_worship')
    return 'stone';
  if (height > 40) return 'glass';
  return ['plain', 'concrete', 'limestone'][id % 3];
}

/** The smallest rectangle round a ring (one side along one of its edges):
    its four corners in order, its sides, and how much of it the ring fills */
function boxRound(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.5) continue;
    const ux = (bx - ax) / l;
    const uz = (bz - az) / l;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of ring) {
      const u = (x - ax) * ux + (z - az) * uz;
      const v = -(x - ax) * uz + (z - az) * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (best && area >= best.area) continue;
    const at = (u, v) => [ax + ux * u - uz * v, az + uz * u + ux * v];
    best = { area, long: Math.max(u1 - u0, v1 - v0), short: Math.min(u1 - u0, v1 - v0), corners: [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)] };
  }
  return best && { ...best, fill: Math.abs(signedArea(ring)) / best.area };
}

/** A house's roof, where the location asks for houses: for a small building
    of no stated kind (or a house, a garage) that is nearly a rectangle, a
    hipped roof over the rectangle round it, its ridge at the building's
    height and its eaves a storey up at least */
function houseRoof(tags, ring, height) {
  if (!['yes', 'house', 'detached', 'residential', 'semidetached_house', 'terrace', 'garage'].includes(tags.building)) return null;
  const box = boxRound(ring);
  if (!box || box.area > 520 || box.short < 4 || box.fill < 0.72) return null;
  const rise = Math.min(2.4, Math.max(0.8, box.short * 0.22));
  const eave = Math.max(2.4, height - rise);
  return { corners: box.corners, eave: Math.round(eave * 10) / 10, ridge: Math.round((eave + rise) * 10) / 10 };
}

const chunks = new Map();
const chunk = (key) => {
  let c = chunks.get(key);
  if (!c) chunks.set(key, (c = { b: [], p: [], t: [] }));
  return c;
};

let buildingCount = 0;
const footprints = new Set();
function addBuilding(tags, id, outer, holes = []) {
  let ring = cleanRing(outer);
  if (ring.length < 3 || Math.abs(signedArea(ring)) < 12) return;
  const [cx, cz] = centre(ring);
  if (!wanted(cx, cz)) return;
  ring = orient(ring, true);
  const inner = holes.map(cleanRing).filter((h) => h.length >= 3).map((h) => orient(h, false));
  const h = heightOf(tags);
  const min = parseFloat(tags.min_height) || (parseFloat(tags['building:min_level']) || 0) * 3.5;
  const b = { h: Math.round(h * 10) / 10, s: styleOf(tags, id, h), p: flat(ring) };
  const home = loc.houses && houseRoof(tags, ring, h);
  if (home) {
    // a house: stucco, under a hipped roof
    b.s = 'stucco';
    b.h = home.ridge;
    b.e = home.eave;
    b.r = [[1, ...flat(home.corners), dm(home.eave), dm(home.ridge)]];
  }
  if (inner.length) b.q = inner.map(flat);
  if (min > 0 && min < h) b.m = Math.round(min * 10) / 10;
  if (tags.name) b.n = tags.name;
  const key = [...b.p].sort((a, c) => a - c).join(',');
  if (footprints.has(key)) return;
  footprints.add(key);
  chunk(chunkOf(cx, cz)).b.push(b);
  buildingCount++;
  paint([ring], 1, taken);
}
for (const w of ways.values()) {
  const t = w.tags;
  if (!t?.building || t.building === 'no' || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
  addBuilding(t, w.id, toLocal(w.nodes));
}
for (const r of relations.values()) {
  if (!r.tags?.building) continue;
  const inners = assembleRings(memberWays(r, true)).map(toLocal);
  for (const o of assembleRings(memberWays(r, false))) addBuilding(r.tags, r.id, toLocal(o), inners);
}

/* --- Roads, paths and bridges --------------------------------------------------- */

const ROAD_WIDTH = {
  motorway: 16, trunk: 14, primary: 14, secondary: 12, tertiary: 10, residential: 8, unclassified: 7,
  service: 5, living_street: 6, pedestrian: 7, footway: 2.6, path: 2.2, cycleway: 2.8, steps: 2.4, track: 3,
};
const WALKS = new Set(['footway', 'path', 'cycleway', 'steps', 'track', 'pedestrian']);

const roads = [];
for (const w of ways.values()) {
  const t = w.tags;
  if (!t?.highway || t.area === 'yes') continue;
  if (t.tunnel && t.tunnel !== 'no') continue;
  // pavements beside a road, zebra crossings, drives and parking aisles: clutter at this scale
  if (t.footway === 'sidewalk' || t.footway === 'crossing') continue;
  if (t.highway === 'service' && t.service && t.service !== 'alley') continue;
  const width = ROAD_WIDTH[t.highway] ?? (t.highway.endsWith('_link') ? 8 : null);
  if (!width) continue;
  const pts = toLocal(w.nodes);
  if (pts.length < 2 || pts.length !== w.nodes.length) continue;
  roads.push({ w, t, pts, width, kind: WALKS.has(t.highway) ? 'walk' : 'road', bridge: !!t.bridge && t.bridge !== 'no' });
}

const lengthOf = (pts) => {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
};

/** The point `d` metres along a line */
function pointAlong(line, d) {
  for (let i = 1; i < line.length; i++) {
    const len = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (d <= len || i === line.length - 1) {
      const t = len ? Math.min(1, Math.max(0, d / len)) : 0;
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    }
    d -= len;
  }
  return line[0];
}

/** The stretch of a line from `d0` to `d1` metres along it */
function cut(line, d0, d1) {
  const out = [pointAlong(line, d0)];
  let at = 0;
  for (let i = 1; i < line.length; i++) {
    at += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (at > d0 + 0.5 && at < d1 - 0.5) out.push(line[i]);
  }
  out.push(pointAlong(line, d1));
  return out;
}

/** How far a bridge's level span stands above the water it crosses (m) */
const CLEARANCE = 13;

/* A long bridge is mapped as several ways end to end, and one of them may
   end in mid-river. The deck's height is worked out for the whole run: a
   straight line between the ground at its two ends, or level with the higher
   end where that would be steeper than a real ramp. */
const bridgePlaces = [];
{
  const bridges = roads.filter((r) => r.bridge);
  const ends = new Map(); // end node → the bridge ways that end there
  for (const r of bridges) for (const n of [r.w.nodes[0], r.w.nodes[r.w.nodes.length - 1]]) ends.set(n, [...(ends.get(n) ?? []), r]);
  const same = (a, b) => a.kind === b.kind && (a.t.name ?? '') === (b.t.name ?? '');
  const done = new Set();
  for (const first of bridges) {
    if (done.has(first)) continue;
    // walk back to one end of the run, then forward along it
    const step = (r, node) => (ends.get(node) ?? []).find((o) => o !== r && !done.has(o) && same(o, r));
    let start = first;
    let startNode = first.w.nodes[0];
    const seen = new Set([first]);
    for (let prev = step(start, startNode); prev && !seen.has(prev); prev = step(start, startNode)) {
      seen.add(prev);
      startNode = prev.w.nodes[0] === startNode ? prev.w.nodes[prev.w.nodes.length - 1] : prev.w.nodes[0];
      start = prev;
    }
    const run = [];
    let node = startNode;
    for (let r = start; r && !done.has(r); ) {
      done.add(r);
      const forward = r.w.nodes[0] === node;
      run.push({ r, forward });
      node = forward ? r.w.nodes[r.w.nodes.length - 1] : r.w.nodes[0];
      r = step(r, node);
    }
    const total = run.reduce((a, { r }) => a + lengthOf(r.pts), 0);
    // the whole run as one line, from its first end to its last
    const line = [];
    for (const { r, forward } of run) for (const p of forward ? r.pts : r.pts.slice().reverse()) if (!line.length || p !== line[line.length - 1]) line.push(p);
    const a = line[0];
    const b = line[line.length - 1];
    const mid = pointAlong(line, total / 2);
    const ground = [groundAt(...a), groundAt(...b)];
    const name = run[0].r.t.name;
    if (name && /bridge/i.test(name) && total > 120 && wanted(...mid)) bridgePlaces.push({ n: name, x: a[0], z: a[1], tx: mid[0], tz: mid[1], length: total });

    // over water: the elevation data has the banks too low for a deck (it
    // smooths them into the river), so the deck climbs from the ground at
    // each end to a level span well clear of the water
    let water = Infinity;
    for (let d = 0; d <= total; d += 6) {
      const [x, z] = pointAlong(line, d);
      if (coverAt(x, z) === COVER.water) water = Math.min(water, groundAt(x, z));
    }
    if (Number.isFinite(water) && total > 60) {
      const top = Math.max(ground[0], ground[1], water + CLEARANCE);
      const ramp = Math.min(70, total * 0.22);
      const truss = run.some(({ r }) => r.t['bridge:structure'] === 'truss');
      // (g: which ends sit on the ground, to be set on the ground as it is when drawn)
      const spans = [
        [0, ramp, ground[0], top, false, [1, 0]],
        [ramp, total - ramp, top, top, truss, null],
        [total - ramp, total, top, ground[1], false, [0, 1]],
      ];
      for (const { r } of run) r.spans = [];
      run[0].r.spans = spans.map(([d0, d1, y0, y1, t, g]) => ({ pts: cut(line, d0, d1), y: [y0, y1].map((v) => Math.round(v * 10) / 10), t, g }));
      run[0].r.spanChunk = chunkOf(...mid);
      continue;
    }
    const level = Math.abs(ground[0] - ground[1]) > 0.06 * Math.max(total, 1);
    const [ya, yb] = level ? [Math.max(...ground), Math.max(...ground)] : ground;
    let at = 0;
    run.forEach(({ r, forward }, k) => {
      const len = lengthOf(r.pts);
      const y0 = ya + ((yb - ya) * at) / (total || 1);
      const y1 = ya + ((yb - ya) * (at + len)) / (total || 1);
      at += len;
      r.deck = (forward ? [y0, y1] : [y1, y0]).map((v) => Math.round(v * 10) / 10);
      // the run's own two ends sit on the ground, unless held level above it
      const g = [k === 0 && ya <= ground[0] + 0.05 ? 1 : 0, k === run.length - 1 && yb <= ground[1] + 0.05 ? 1 : 0];
      if (g[0] || g[1]) r.deckGround = forward ? g : [g[1], g[0]];
    });
  }
}

/* Roads are graded into the hillside, as real ones are: the ground under and
   beside a road is levelled across to the height of its centre line, easing
   back to the slope over a few metres. Without it a road along a slope is a
   flat ribbon with the hill poking through its uphill edge. */
{
  const FALL = 14;
  const weight = new Float32Array(heights.length);
  const target = new Float32Array(heights.length);
  for (const r of roads) {
    if (r.kind !== 'road' || r.bridge) continue;
    const half = r.width / 2;
    const reach = half + FALL;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1];
      const [bx, bz] = r.pts[i];
      const dx = bx - ax;
      const dz = bz - az;
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - tx0) / CELL));
      const c1 = Math.min(cols - 1, Math.ceil((Math.max(ax, bx) + reach - tx0) / CELL));
      const r0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - tz0) / CELL));
      const r1 = Math.min(rows - 1, Math.ceil((Math.max(az, bz) + reach - tz0) / CELL));
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          const x = tx0 + col * CELL;
          const z = tz0 + row * CELL;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          const px = ax + dx * t;
          const pz = az + dz * t;
          const d = Math.hypot(x - px, z - pz);
          if (d >= reach) continue;
          const w = d <= half ? 1 : 1 - (d - half) / FALL;
          const k = row * cols + col;
          if (w <= weight[k]) continue;
          weight[k] = w;
          target[k] = rawGround(px, pz);
        }
      }
    }
  }
  for (let k = 0; k < heights.length; k++) {
    if (!weight[k]) continue;
    const x = tx0 + (k % cols) * CELL;
    const z = tz0 + Math.floor(k / cols) * CELL;
    // (not the river's bed, nor the excluded map's own edge)
    if (coverAt(x, z) === COVER.water || inExclude(x, z)) continue;
    heights[k] += (target[k] - heights[k]) * weight[k];
  }
}
const terrainDm = new Int16Array(heights.length);
for (let i = 0; i < heights.length; i++) terrainDm[i] = Math.round((heights[i] - base) * 10);

let pathCount = 0;
for (const r of roads) {
  const base = { k: r.kind, w: r.width };
  if (r.t.name) base.n = r.t.name;
  if (r.spans) {
    // a bridge over water: its ramps and its level span, all in one chunk
    for (const span of r.spans) {
      const p = { ...base, p: flat(span.pts), b: 1, y: span.y };
      if (span.t) p.t = 1;
      if (span.g) p.g = span.g;
      chunk(r.spanChunk).p.push(p);
      pathCount++;
    }
    continue;
  }
  if (r.bridge) {
    // a bridge stays whole, in the chunk its middle is over
    const [mx, mz] = r.pts[Math.floor(r.pts.length / 2)];
    if (!wanted(mx, mz)) continue;
    const p = { ...base, p: flat(r.pts), b: 1, y: r.deck };
    if (r.deckGround) p.g = r.deckGround;
    chunk(chunkOf(mx, mz)).p.push(p);
    pathCount++;
    continue;
  }
  // everything else is cut where it crosses into another chunk; a stretch
  // counts if either end is ours, so it meets the excluded map's own roads
  let run = [];
  let key = null;
  const flush = () => {
    if (run.length > 1) {
      chunk(key).p.push({ ...base, p: flat(run) });
      pathCount++;
    }
    run = [];
  };
  for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1];
    const b = r.pts[i];
    if (!(wanted(...a) || wanted(...b)) || !(inRegion(...a) || inRegion(...b))) {
      flush();
      continue;
    }
    const k = chunkOf((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    if (k !== key) {
      flush();
      key = k;
      run = [a];
    }
    run.push(b);
  }
  flush();
}

/* --- Trees ----------------------------------------------------------------------- */

let treeCount = 0;
const plant = ([x, z]) => {
  if (!wanted(x, z)) return;
  chunk(chunkOf(x, z)).t.push(dm(x), dm(z));
  treeCount++;
};
for (const n of nodes.values()) if (n.tags?.natural === 'tree') plant(project(n.lat, n.lon));
for (const w of ways.values()) {
  if (w.tags?.natural !== 'tree_row') continue;
  const pts = toLocal(w.nodes);
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < len; d += 8) plant([ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len]);
  }
}

/* Where the map marks no trees (most suburbs), a location can ask for them:
   `scatterTrees` is how many 4 m cells of lawn there are to a tree in a
   park; house lots get one in a third as many. They keep off buildings and
   roads, and are the same every build. */
const imageryDir = join(cache, 'imagery');
const hasImagery = !!loc.imagery && existsSync(imageryDir);
if (loc.imagery && !hasImagery) console.warn(`no imagery fetched: run fetch-world.mjs ${loc.id}`);

/* With an aerial photo on the ground, the trees stand where the photo shows
   them: wherever a 6 m patch of it is mostly tree crown (dark and green,
   which summer lawns and roofs aren't), a tree, as big as the crown is
   solid. Never on a building. */
if (hasImagery) {
  const crown = (r, g, b) => {
    const lum = 0.3 * r + 0.59 * g + 0.11 * b;
    return g > r + 6 && g > b + 10 && lum < 105 && lum > 25;
  };
  const STEP = 6;
  for (let i = ci0; i <= ci1; i++) {
    for (let j = cj0; j <= cj1; j++) {
      const file = join(imageryDir, `${i}_${j}.png`);
      if (!existsSync(file)) continue;
      const img = decodePng(readFileSync(file));
      const sx = img.width / CHUNK;
      const sy = img.height / CHUNK;
      for (let a = 0; a < CHUNK; a += STEP) {
        for (let b = 0; b < CHUNK; b += STEP) {
          let hit = 0;
          let n = 0;
          for (let py = Math.floor(b * sy); py < Math.floor((b + STEP) * sy); py++)
            for (let px = Math.floor(a * sx); px < Math.floor((a + STEP) * sx); px++) {
              const o = (py * img.width + px) * img.bpp;
              n++;
              if (crown(img.px[o], img.px[o + 1], img.px[o + 2])) hit++;
            }
          if (hit < n * 0.42) continue;
          const x = i * CHUNK + a + STEP / 2;
          const z = j * CHUNK + b + STEP / 2;
          const c = Math.floor((x - gridX0) / COVER_CELL);
          const q = Math.floor((z - gridZ0) / COVER_CELL);
          if (c < 0 || q < 0 || c >= gridW || q >= gridH || taken[q * gridW + c]) continue;
          plant([x, z]);
        }
      }
    }
  }
} else if (loc.scatterTrees > 0) {
  // roads and paths, a little wider than they are, as cells nothing grows on
  for (const r of roads) {
    const half = r.width / 2 + 1.5;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1];
      const [bx, bz] = r.pts[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k <= steps; k++) {
        const x = ax + ((bx - ax) * k) / steps;
        const z = az + ((bz - az) * k) / steps;
        for (let dx = -half; dx <= half; dx += COVER_CELL / 2)
          for (let dz = -half; dz <= half; dz += COVER_CELL / 2) {
            if (dx * dx + dz * dz > half * half) continue;
            const c = Math.floor((x + dx - gridX0) / COVER_CELL);
            const q = Math.floor((z + dz - gridZ0) / COVER_CELL);
            if (c >= 0 && q >= 0 && c < gridW && q < gridH) taken[q * gridW + c] = 1;
          }
      }
    }
  }
  const hash = (a, b) => {
    let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  };
  for (let r = 0; r < gridH; r++) {
    for (let c = 0; c < gridW; c++) {
      const k = r * gridW + c;
      if (cover[k] !== COVER.grass || taken[k]) continue;
      const h = hash(c + Math.round(gridX0 / COVER_CELL), r + Math.round(gridZ0 / COVER_CELL));
      const every = yards[k] ? Math.max(1, Math.round(loc.scatterTrees / 3)) : loc.scatterTrees;
      if (h % every) continue;
      plant([gridX0 + (c + 0.2 + ((h >>> 4) % 60) / 100) * COVER_CELL, gridZ0 + (r + 0.2 + ((h >>> 12) % 60) / 100) * COVER_CELL]);
    }
  }
}

/* Schools, parks and libraries with names are places worth going to, where a
   location asks for them (`autoPlaces`): the biggest first, each stood at
   the corner of its grounds nearest a road, looking in. */
const autoPlaces = [];
if (loc.autoPlaces) {
  const worth = (t) => t?.name && (t.leisure === 'park' || ['school', 'university', 'college', 'library'].includes(t.amenity));
  const roadPoints = roads.filter((r) => r.kind === 'road').flatMap((r) => r.pts);
  const add = (t, ring) => {
    if (ring.length < 4) return;
    const [cx, cz] = centre(ring);
    if (!wanted(cx, cz)) return;
    let best = null;
    for (const [x, z] of ring) {
      if (!wanted(x, z)) continue;
      let d = Infinity;
      for (const [rx, rz] of roadPoints) d = Math.min(d, Math.hypot(rx - x, rz - z));
      if (!best || d < best.d) best = { d, x, z };
    }
    if (best) autoPlaces.push({ n: t.name, x: best.x, z: best.z, tx: cx, tz: cz, area: Math.abs(signedArea(ring)) });
  };
  for (const w of ways.values()) if (worth(w.tags) && w.nodes[0] === w.nodes[w.nodes.length - 1]) add(w.tags, toLocal(w.nodes));
  for (const r of relations.values()) if (worth(r.tags)) for (const o of assembleRings(memberWays(r, false))) add(r.tags, toLocal(o));
  const first = loc.autoPlaces.first;
  autoPlaces.sort((a, b) => Number(b.n === first) - Number(a.n === first) || b.area - a.area);
}

/* --- Write ----------------------------------------------------------------------- */

rmSync(join(outDir, 'chunks'), { recursive: true, force: true });
mkdirSync(join(outDir, 'chunks'), { recursive: true });

rmSync(join(outDir, 'ground'), { recursive: true, force: true });
if (hasImagery) mkdirSync(join(outDir, 'ground'), { recursive: true });
let photoBytes = 0;
const keys = [];
let bytes = 0;
for (let i = ci0; i <= ci1; i++) {
  for (let j = cj0; j <= cj1; j++) {
    const x0 = i * CHUNK;
    const z0 = j * CHUNK;
    // nothing of ours in it: wholly outside the region, or wholly excluded
    if (x0 + CHUNK <= bounds.minX || x0 >= bounds.maxX || z0 + CHUNK <= bounds.minZ || z0 >= bounds.maxZ) continue;
    if (exclude && x0 >= exclude.minX && x0 + CHUNK <= exclude.maxX && z0 >= exclude.minZ && z0 + CHUNK <= exclude.maxZ) continue;
    const key = `${i}_${j}`;
    const c = chunks.get(key) ?? { b: [], p: [], t: [] };
    const runs = [];
    const wet = [];
    for (let r = 0; r < COVER_N; r++) {
      for (let q = 0; q < COVER_N; q++) {
        const v = cover[((j - cj0) * COVER_N + r) * gridW + (i - ci0) * COVER_N + q];
        if (runs.length && runs[runs.length - 2] === v) runs[runs.length - 1]++;
        else runs.push(v, 1);
        if (v === COVER.water) wet.push(groundAt(x0 + (q + 0.5) * COVER_CELL, z0 + (r + 0.5) * COVER_CELL));
      }
    }
    const out = { c: runs };
    if (wet.length) {
      // the water's own surface, as the elevation data has it (the median, so
      // a bank caught in a cell doesn't lift it)
      wet.sort((a, b) => a - b);
      out.wl = Math.round(wet[Math.floor(wet.length / 2)] * 10) / 10;
    }
    if (c.b.length) out.b = c.b;
    if (c.p.length) out.p = c.p;
    if (c.t.length) out.t = c.t;
    if (hasImagery && existsSync(join(imageryDir, `${key}.jpg`))) {
      // ph: this chunk has an aerial photo for its ground and roofs (ground/<key>.jpg)
      out.ph = 1;
      copyFileSync(join(imageryDir, `${key}.jpg`), join(outDir, 'ground', `${key}.jpg`));
      photoBytes += statSync(join(imageryDir, `${key}.jpg`)).size;
    }
    const json = JSON.stringify(out);
    writeFileSync(join(outDir, 'chunks', `${key}.json`), json);
    bytes += json.length;
    keys.push(key);
  }
}

const round = (v) => Math.round(v * 10) / 10;
const places = [];
/** The dry cell nearest a point that has water within a few metres of it,
    and the middle of the water near that: somewhere to stand on a bank */
function shoreNear(x, z, reach = 500) {
  const c0 = Math.floor((x - gridX0) / COVER_CELL);
  const r0 = Math.floor((z - gridZ0) / COVER_CELL);
  const span = Math.ceil(reach / COVER_CELL);
  const at = (c, r) => (c < 0 || r < 0 || c >= gridW || r >= gridH ? -1 : cover[r * gridW + c]);
  let best = null;
  for (let r = r0 - span; r <= r0 + span; r++) {
    for (let c = c0 - span; c <= c0 + span; c++) {
      const v = at(c, r);
      if (v < 0 || v === COVER.water) continue;
      const d = Math.hypot(c - c0, r - r0);
      if (best && d >= best.d) continue;
      // dry for a few cells behind it, wet within three in front
      if (![[3, 0], [-3, 0], [0, 3], [0, -3]].some(([dc, dr]) => at(c + dc, r + dr) === COVER.water && at(c - dc, r - dr) !== COVER.water)) continue;
      const px = gridX0 + (c + 0.5) * COVER_CELL;
      const pz = gridZ0 + (r + 0.5) * COVER_CELL;
      if (!wanted(px, pz)) continue;
      best = { d, c, r, x: px, z: pz };
    }
  }
  if (!best) return null;
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (let r = best.r - 15; r <= best.r + 15; r++)
    for (let c = best.c - 15; c <= best.c + 15; c++)
      if (at(c, r) === COVER.water) {
        sx += gridX0 + (c + 0.5) * COVER_CELL;
        sz += gridZ0 + (r + 0.5) * COVER_CELL;
        n++;
      }
  return { x: best.x, z: best.z, tx: sx / n, tz: sz / n };
}

for (const p of loc.places ?? []) {
  let [x, z] = project(p.lat, p.lon);
  let [tx, tz] = p.look ? project(...p.look) : [x, z - 20];
  if (p.shore) {
    const s = shoreNear(x, z);
    if (s) ({ x, z, tx, tz } = s);
    else console.warn(`no shore near: ${p.n}`);
  }
  if (wanted(x, z)) places.push({ n: p.n, x: round(x), z: round(z), tx: round(tx), tz: round(tz) });
  else console.warn(`place outside the region (or in the excluded part): ${p.n}`);
}
for (const a of autoPlaces) {
  if (places.length >= (loc.autoPlaces.max ?? 8)) break;
  if (places.some((p) => p.n === a.n)) continue;
  places.push({ n: a.n, x: round(a.x), z: round(a.z), tx: round(a.tx), tz: round(a.tz) });
}
// the longest bridges, unless the location already names one there
for (const b of bridgePlaces.sort((a, c) => c.length - a.length).slice(0, 4)) {
  if (places.some((p) => Math.hypot(p.x - b.tx, p.z - b.tz) < 400 || p.n === b.n)) continue;
  places.push({ n: b.n, x: round(b.x), z: round(b.z), tx: round(b.tx), tz: round(b.tz) });
}

const manifest = {
  id: loc.id,
  name: loc.name ?? loc.id,
  // where it first sets you down: its first place, or the middle of it
  spawn: places[0] ?? { n: loc.name ?? loc.id, x: round((bounds.minX + bounds.maxX) / 2), z: round((bounds.minZ + bounds.maxZ) / 2), tx: round((bounds.minX + bounds.maxX) / 2), tz: round(bounds.minZ) },
  origin: [loc.origin.lat, loc.origin.lon],
  generated: new Date().toISOString().slice(0, 10),
  credit: `© OpenStreetMap contributors · Terrain: AWS Terrain Tiles${hasImagery ? ' · Aerial imagery: USDA NAIP' : ''}`,
  chunk: CHUNK,
  coverCell: COVER_CELL,
  base,
  bounds: Object.fromEntries(Object.entries(bounds).map(([k, v]) => [k, round(v)])),
  exclude: exclude && Object.fromEntries(Object.entries(exclude).map(([k, v]) => [k, round(v)])),
  terrain: { cols, rows, x0: tx0, z0: tz0, cell: CELL, dm: Buffer.from(terrainDm.buffer).toString('base64') },
  chunks: keys,
  places,
};
const manifestJson = JSON.stringify(manifest);
writeFileSync(join(outDir, 'manifest.json'), manifestJson);

const km = ((bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ)) / 1e6;
console.log(
  `${loc.id}: ${km.toFixed(1)} km², ${keys.length} chunks (${(bytes / 1024).toFixed(0)} KB), manifest ${(manifestJson.length / 1024).toFixed(0)} KB; ` +
    `${buildingCount} buildings, ${pathCount} roads and paths, ${treeCount} trees, ${places.length} places; ` +
    (hasImagery ? `aerial photos ${(photoBytes / 1e6).toFixed(1)} MB; ` : '') +
    `terrain ${cols}×${rows} @${CELL} m, ${Math.round(base + Math.min(...terrainDm) / 10)}–${Math.round(base + Math.max(...terrainDm) / 10)} m`,
);
console.log(`places: ${places.map((p) => p.n).join(', ')}`);
