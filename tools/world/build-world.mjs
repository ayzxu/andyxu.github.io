/* build-world — turns a location's cache (fetch-world.mjs) into the files
   the world engine streams, a chunk (256 m square) at a time:

     node --max-old-space-size=8192 tools/world/build-world.mjs <id> [--out <dir>]

   The files go to <dir>/<id> (by default ../world-data/<id>, beside this
   repo: a city is too big to keep in the site's own).

   Everything is in metres round the location's origin (x east, z south, y
   up from `base`), on a chunk lattice that starts at the origin. Inside a
   chunk's file, places are decimetres from the chunk's own north-west corner.

   manifest.json
     bounds     the region, in metres
     exclude    a rectangle left to someone else (the hand-built campus), or null
     grid       which chunks there are: i0, j0, cols, rows and a bitmask
     coarse     the whole region's ground at 128 m, for wherever no chunk is in
     places     named spots worth going to: where to stand and where to look
     spawn      the first of them

   chunks/<i>_<j>.json
     h    the ground: 19 × 19 heights at 16 m (one ring beyond the chunk each
          side), Int16 decimetres above `base`, base64; dug out under water
          and graded under roads
     c    land cover, 64 × 64 cells of 4 m, run-length encoded [kind, count, …]
          (0 built-up, 1 grass, 2 woods, 3 water, 4 car park, 5 tree crowns)
     g    1 where there's ground/<i>_<j>.png: the ground's real colour, a
          pixel a cell (from aerial photography, never the photo itself)
     wl   the water's level in this chunk, if it has any
     b    buildings: h height, y the ground under it, s style, p outline, q
          holes, m where a raised part starts, n name, c its roof's colour
          (0xRRGGBB); a house has e (its eaves) and r (its roof: [1 hipped,
          four corners, eaves, ridge])
     p    roads and paths, cut at the chunk's edges: k road|walk, w width, p
          points; b 1 for a bridge (kept whole), with y its deck's height at
          either end (g: which ends sit on the ground), t 1 for a truss
     t    trees the map marks */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AERIAL_TILE, BLOCK, BLOCK_PX, CHUNK, COVER_CELL, COVER_N, decodePng, encodeIndexedPng, frame, here, imageryBlocks, latToTileY, lonToTileX, medianCut, osmTiles, readLocation, repo } from './geo.mjs';

const loc = readLocation(process.argv[2]);
const outArg = process.argv.indexOf('--out');
const outRoot = resolve(outArg > 0 ? process.argv[outArg + 1] : (process.env.WORLD_DATA_DIR ?? join(repo, '..', 'world-data')));
const outDir = join(outRoot, loc.id);
const cache = join(here, 'cache', loc.id);
const { project, unproject } = frame(loc.origin);
const t0 = Date.now();
const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`);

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
/** The elevation data as it comes, in metres above sea level (set below,
    once the region is known: past the edge of what was fetched it's the
    edge's) */
let rawGround = (x, z) => elevationAt(...unproject(x, z));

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
{
  const plain = rawGround;
  rawGround = (x, z) => {
    const h = plain(x, z);
    return Number.isFinite(h) ? h : plain(Math.min(bounds.maxX, Math.max(bounds.minX, x)), Math.min(bounds.maxZ, Math.max(bounds.minZ, z)));
  };
}
const inRegion = (x, z) => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
const inExclude = (x, z) => !!exclude && x >= exclude.minX && x <= exclude.maxX && z >= exclude.minZ && z <= exclude.maxZ;
const wanted = (x, z) => inRegion(x, z) && !inExclude(x, z);
/** How far a point is from the excluded rectangle (∞ if there's none) */
const fromExclude = (x, z) =>
  exclude ? Math.hypot(x - Math.min(exclude.maxX, Math.max(exclude.minX, x)), z - Math.min(exclude.maxZ, Math.max(exclude.minZ, z))) : Infinity;

const ci0 = Math.floor(bounds.minX / CHUNK);
const cj0 = Math.floor(bounds.minZ / CHUNK);
const ci1 = Math.floor(bounds.maxX / CHUNK);
const cj1 = Math.floor(bounds.maxZ / CHUNK);
const chunkKey = (x, z) => `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;

const gridX0 = ci0 * CHUNK;
const gridZ0 = cj0 * CHUNK;
const gridW = (ci1 - ci0 + 1) * COVER_N;
const gridH = (cj1 - cj0 + 1) * COVER_N;
const cellOf = (x, z) => {
  const c = Math.floor((x - gridX0) / COVER_CELL);
  const r = Math.floor((z - gridZ0) / COVER_CELL);
  return c < 0 || r < 0 || c >= gridW || r >= gridH ? -1 : r * gridW + c;
};

/* --- Land cover: a 4 m raster of the whole region ------------------------------ */

const COVER = { built: 0, grass: 1, wood: 2, water: 3, parking: 4, canopy: 5 };
/** which kind wins where two overlap: a pond in a wood in a park */
const RANK = [0, 2, 4, 5, 3, 1];
const cover = new Uint8Array(gridW * gridH);
/** cells that are house lots; that a building stands on; that a road or a pitch covers */
const yards = new Uint8Array(gridW * gridH);
const built = new Uint8Array(gridW * gridH);
/** what the land is for, where the map says: 1 homes, 2 shops and offices, 3 industry, 4 a school's grounds */
const zone = new Uint8Array(gridW * gridH);
const paved = new Uint8Array(gridW * gridH);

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

/** Things on the ground with a shape of their own (the engine's cityGround.ts
    paints each): a pitch and its sport, a running track, a pool, a
    playground, sand, a car park */
const features = [];
function featureKind(t) {
  if (!t) return null;
  if (t.leisure === 'pitch') return { k: 'pitch', s: (t.sport ?? '').split(';')[0] || undefined };
  if (t.leisure === 'track' && (!t.sport || /running|athletics/.test(t.sport))) return { k: 'track' };
  if (t.leisure === 'swimming_pool') return { k: 'pool' };
  if (t.leisure === 'playground') return { k: 'play' };
  if (t.natural === 'sand' || t.natural === 'beach' || t.golf === 'bunker') return { k: 'sand' };
  if (t.golf === 'green') return { k: 'green' };
  if (t.amenity === 'parking' && t.parking !== 'underground' && t.parking !== 'multi-storey' && !t.building) return { k: 'lot' };
  if (t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'dog_park') return { k: 'park' };
  // (with their names: the engine builds some of these its own way, cityLandmarks.ts)
  if (t.leisure === 'stadium' && !t.building && t.name) return { k: 'stadium', n: t.name };
  if (['school', 'college', 'university'].includes(t.amenity) && t.name) return { k: 'school', n: t.name };
  if (t.amenity === 'fountain') return { k: 'fountain' };
  return null;
}
function addFeature(t, ring) {
  const f = featureKind(t);
  if (!f) return;
  ring = cleanRing(ring);
  if (ring.length < 3) return;
  const area = Math.abs(signedArea(ring));
  if (area < 12 || area > (f.k === 'park' || f.k === 'school' ? 3e6 : f.k === 'stadium' ? 4e5 : 120000)) return;
  const [cx, cz] = centre(ring);
  if (!wanted(cx, cz)) return;
  features.push({ ...f, ring });
}

function zoneKind(t) {
  if (!t) return 0;
  if (['school', 'college', 'university', 'kindergarten'].includes(t.amenity) || t.landuse === 'education') return 4;
  if (t.landuse === 'industrial' || t.landuse === 'railway') return 3;
  if (t.landuse === 'commercial' || t.landuse === 'retail') return 2;
  if (t.landuse === 'residential') return 1;
  return 0;
}

/** Fill a polygon (its rings, even-odd, so holes stay clear) into a raster;
    into the land cover, only over what ranks lower */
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
      for (let c = c0; c <= c1; c++) {
        const at = r * gridW + c;
        // (a school's grounds inside a neighbourhood stay a school's: the higher zone wins)
        if (into === zone ? value > zone[at] : into !== cover || RANK[value] >= RANK[cover[at]]) into[at] = value;
      }
    }
  }
}

/* --- Shapes ----------------------------------------------------------------------- */

const dm = (v) => Math.round(v * 10);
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

/* --- Buildings: what they are ----------------------------------------------------- */

const HOMES = ['house', 'detached', 'residential', 'semidetached_house', 'terrace', 'bungalow', 'static_caravan', 'cabin', 'farm'];
const MINOR = ['garage', 'garages', 'shed', 'carport', 'roof', 'hut', 'greenhouse', 'shelter', 'kiosk', 'toilets', 'container'];
const SHOPS = ['restaurant', 'fast_food', 'cafe', 'bank', 'fuel', 'bar', 'pub', 'pharmacy', 'car_wash', 'cinema', 'marketplace'];
const CIVIC = ['place_of_worship', 'townhall', 'hospital', 'fire_station', 'police', 'community_centre', 'courthouse', 'post_office', 'theatre', 'arts_centre', 'clinic'];

/** What kind of thing a building is (the engine's city.ts draws each kind
    its own way): from its tags; failing those, from what the land round it
    is for and from its size */
function kindOf(b) {
  const t = b.tags;
  const kind = t.building;
  const area = Math.abs(signedArea(b.ring));
  const at = cellOf(b.cx, b.cz);
  const z = at < 0 ? 0 : zone[at];
  if (MINOR.includes(kind) || area < 28) return 'minor';
  if (t.amenity === 'parking' || kind === 'parking') return 'parking';
  if (['school', 'kindergarten', 'college', 'university'].includes(kind) || ['school', 'kindergarten', 'college', 'university', 'childcare', 'library'].includes(t.amenity)) return 'school';
  if (['church', 'cathedral', 'chapel', 'mosque', 'temple', 'synagogue', 'civic', 'public', 'government', 'hospital', 'museum', 'fire_station', 'train_station'].includes(kind) || CIVIC.includes(t.amenity) || t.tourism === 'museum') return 'civic';
  if (['apartments', 'dormitory', 'hotel'].includes(kind) || t.tourism === 'hotel' || t.tourism === 'motel') return 'flats';
  if (['retail', 'supermarket'].includes(kind) || t.shop || SHOPS.includes(t.amenity)) return 'shop';
  if (kind === 'office' || t.office) return 'office';
  if (['industrial', 'warehouse', 'manufacture', 'hangar', 'service', 'storage_tank', 'silo'].includes(kind) || t.man_made) return 'works';
  if (kind === 'commercial') return 'office';
  if (HOMES.includes(kind)) return area > 900 ? 'flats' : 'home';
  // nothing said: a school's grounds, a street of houses, a shed of a shop
  if (z === 4) return 'school';
  if (z === 3) return 'works';
  if (z === 2) return area > 2600 ? 'shop' : 'office';
  if (area <= (z === 1 ? 520 : 330)) return 'home';
  if (z === 1) return 'flats';
  return area > 2600 ? 'works' : 'shop';
}

/** How tall a kind of building is where the map doesn't say: a town's own
    (its location's `heights`), or these */
const DEFAULT_HEIGHT = { home: 8.4, flats: 12, shop: 7, office: 13, works: 9, school: 11, civic: 13, parking: 11, minor: 3.2 };

function heightOf(b, kind) {
  const t = b.tags;
  const h = parseFloat(t.height);
  if (h > 0) return h;
  const lv = parseFloat(t['building:levels']);
  if (lv > 0) return lv * (kind === 'home' || kind === 'flats' ? 3 : 3.6) + (parseFloat(t['roof:levels']) || 0) * 2.5 + 1;
  const base = loc.heights?.[kind] ?? DEFAULT_HEIGHT[kind] ?? 9;
  // (no two quite the same: a tenth either way, by which building it is)
  return base * (0.9 + 0.2 * (((b.id * 2654435761) >>> 0) % 1000) / 1000);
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

/** A house's roof, where the location asks for houses: for a small building
    of no stated kind (or a house, a garage) that is nearly a rectangle, a
    hipped roof over the rectangle round it, its ridge at the building's
    height and its eaves a storey up at least */
function houseRoof(ring, height) {
  const box = boxRound(ring);
  if (!box || box.area > 700 || box.short < 4 || box.fill < 0.58) return null;
  const rise = Math.min(2.4, Math.max(0.8, box.short * 0.22));
  const eave = Math.max(2.4, height - rise);
  return { corners: box.corners, eave: Math.round(eave * 10) / 10, ridge: Math.round((eave + rise) * 10) / 10 };
}

/* --- Reading OpenStreetMap, a tile at a time ----------------------------------------
   A city's map is far too much to hold at once, so each tile is read, what
   it has that hasn't been seen in an earlier tile is taken, and it's let go. */

const ROAD_WIDTH = {
  motorway: 16, trunk: 14, primary: 14, secondary: 12, tertiary: 10, residential: 8, unclassified: 7,
  service: 5, living_street: 6, pedestrian: 7, footway: 2.6, path: 2.2, cycleway: 2.8, steps: 2.4, track: 3,
};
const WALKS = new Set(['footway', 'path', 'cycleway', 'steps', 'track', 'pedestrian']);

const seen = { way: new Set(), relation: new Set(), node: new Set() };
const buildings = [];
const footprints = new Set();
const roads = [];
const trees = [];
/** named grounds worth going to: schools, parks, libraries, stadiums… */
const named = [];

const osmDir = join(cache, 'osm');
const osmFiles = existsSync(osmDir) ? osmTiles(loc).map((t) => join(osmDir, `${t.key}.json`)) : [];
if (!osmFiles.length || !osmFiles.every(existsSync)) throw new Error(`OpenStreetMap tiles missing: run fetch-world.mjs ${loc.id}`);

for (const [n, file] of osmFiles.entries()) {
  const osm = JSON.parse(readFileSync(file, 'utf8'));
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
      const p = nodes.get(id);
      if (p) pts.push(project(p.lat, p.lon));
    }
    return pts;
  };
  /** A relation's member ways by role, following relations nested in it */
  const memberWays = (r, inner, done = new Set()) => {
    if (done.has(r.id)) return [];
    done.add(r.id);
    return r.members.flatMap((m) => {
      if (m.type === 'relation') return relations.has(m.ref) ? memberWays(relations.get(m.ref), inner, done) : [];
      const w = m.type === 'way' && (m.role === 'inner') === inner ? ways.get(m.ref) : null;
      return w ? [w] : [];
    });
  };

  const addBuilding = (tags, id, outer, holes = []) => {
    let ring = cleanRing(outer);
    if (ring.length < 3 || Math.abs(signedArea(ring)) < 12) return;
    const [cx, cz] = centre(ring);
    if (!wanted(cx, cz)) return;
    ring = orient(ring, true);
    const key = ring.map((p) => `${dm(p[0])},${dm(p[1])}`).sort().join(';');
    if (footprints.has(key)) return;
    footprints.add(key);
    const inner = holes.map(cleanRing).filter((h) => h.length >= 3).map((h) => orient(h, false));
    const min = parseFloat(tags.min_height) || (parseFloat(tags['building:min_level']) || 0) * 3.5;
    // (what it is, how tall and under what roof wait until every tile is
    // read: the land round it has a say, and that may be in a later tile)
    const b = { id, tags, ring, holes: inner, cx, cz, min };
    if (tags.name) b.n = tags.name;
    buildings.push(b);
    paint([ring], 1, built);
  };

  // grounds with names: parks, schools and libraries are offered by themselves
  // (`autoPlaces`); anything else named, a location can ask for by name (`find`)
  const auto = (t) => t.leisure === 'park' || ['school', 'university', 'college', 'library'].includes(t.amenity);
  const worth = (t) => t?.name && (auto(t) || t.leisure || t.building || t.landuse || t.amenity || t.tourism);
  const addNamed = (t, ring) => {
    if (ring.length < 4) return;
    const [cx, cz] = centre(ring);
    if (wanted(cx, cz)) named.push({ n: t.name, ring, cx, cz, area: Math.abs(signedArea(ring)), auto: auto(t) });
  };

  for (const w of ways.values()) {
    const t = w.tags;
    if (!t || seen.way.has(w.id)) continue;
    seen.way.add(w.id);
    const closed = w.nodes[0] === w.nodes[w.nodes.length - 1];
    if (closed) {
      const zk = zoneKind(t);
      if (zk) {
        const ring = toLocal(w.nodes);
        if (ring.length >= 4) paint([ring], zk, zone);
      }
      const k = coverKind(t);
      if (k) {
        const ring = toLocal(w.nodes);
        if (ring.length >= 4) {
          paint([ring], COVER[k === 'yard' ? 'grass' : k]);
          if (k === 'yard') paint([ring], 1, yards);
          // (a pitch or a running track is kept clear of trees)
          if (['pitch', 'track'].includes(t.leisure)) paint([ring], 1, paved);
        }
      }
      addFeature(t, toLocal(w.nodes));
      if (t.building && t.building !== 'no') addBuilding(t, w.id, toLocal(w.nodes));
      if (worth(t)) addNamed(t, toLocal(w.nodes));
    }
    if (t.natural === 'tree_row') {
      const pts = toLocal(w.nodes);
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1];
        const [bx, bz] = pts[i];
        const len = Math.hypot(bx - ax, bz - az);
        for (let d = 0; d < len; d += 8) trees.push([ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len]);
      }
    }
    if (t.highway && t.area !== 'yes') {
      if (t.tunnel && t.tunnel !== 'no') continue;
      // pavements beside a road, zebra crossings, drives and parking aisles: clutter at this scale
      if (t.footway === 'sidewalk' || t.footway === 'crossing') continue;
      if (t.highway === 'service' && t.service && t.service !== 'alley') continue;
      const width = ROAD_WIDTH[t.highway] ?? (t.highway.endsWith('_link') ? 8 : null);
      if (!width) continue;
      const pts = toLocal(w.nodes);
      if (pts.length < 2 || pts.length !== w.nodes.length) continue;
      if (!pts.some((p) => inRegion(...p))) continue;
      roads.push({
        pts,
        ends: [w.nodes[0], w.nodes[w.nodes.length - 1]],
        width,
        kind: WALKS.has(t.highway) ? 'walk' : 'road',
        bridge: !!t.bridge && t.bridge !== 'no',
        truss: t['bridge:structure'] === 'truss',
        name: t.name,
      });
    }
  }
  for (const r of relations.values()) {
    if (!r.tags || seen.relation.has(r.id)) continue;
    seen.relation.add(r.id);
    const outers = () => assembleRings(memberWays(r, false)).map(toLocal);
    const inners = () => assembleRings(memberWays(r, true)).map(toLocal);
    const zk = zoneKind(r.tags);
    if (zk) {
      const rings = [...outers(), ...inners()].filter((g) => g.length >= 4);
      if (rings.length) paint(rings, zk, zone);
    }
    const k = coverKind(r.tags);
    if (k) {
      const rings = [...outers(), ...inners()].filter((g) => g.length >= 4);
      if (rings.length) {
        paint(rings, COVER[k === 'yard' ? 'grass' : k]);
        if (k === 'yard') paint(rings, 1, yards);
      }
    }
    if (featureKind(r.tags)) for (const o of outers()) addFeature(r.tags, o);
    if (r.tags.building) for (const o of outers()) addBuilding(r.tags, r.id, o, inners());
    if (worth(r.tags)) for (const o of outers()) addNamed(r.tags, o);
  }
  for (const p of nodes.values()) {
    if (p.tags?.natural !== 'tree' || seen.node.has(p.id)) continue;
    seen.node.add(p.id);
    trees.push(project(p.lat, p.lon));
  }
  if (osmFiles.length > 1) log(`map tile ${n + 1}/${osmFiles.length}: ${buildings.length} buildings, ${roads.length} roads so far`);
}
const coverAt = (x, z) => {
  const k = cellOf(x, z);
  return k < 0 ? 0 : cover[k];
};

/* --- Terrain: the whole region at 16 m, dug out under water, graded under roads ---- */

const CELL = 16;
/** a ring beyond the chunks each side, for the chunks' own aprons */
const tx0 = gridX0 - CELL;
const tz0 = gridZ0 - CELL;
const cols = ((ci1 - ci0 + 1) * CHUNK) / CELL + 3;
const rows = ((cj1 - cj0 + 1) * CHUNK) / CELL + 3;
/** How far the bed is dug below the water's surface (m): enough to wade in
    up to the waist, with your eyes still above it */
const WATER_DEPTH = 1;
const heights = new Float32Array(cols * rows);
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
log(`terrain ${cols}×${rows}`);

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
// to the decimetre, as it's stored, so what's worked out here is what's drawn
for (let k = 0; k < heights.length; k++) heights[k] = Math.round((heights[k] - base) * 10) / 10;

/** The ground as it's drawn (m above `base`): the 16 m grid, on the two
    triangles a cell that the engine uses */
function groundAt(x, z) {
  const gx = Math.min(cols - 1.001, Math.max(0, (x - tx0) / CELL));
  const gz = Math.min(rows - 1.001, Math.max(0, (z - tz0) / CELL));
  const c = Math.floor(gx);
  const r = Math.floor(gz);
  const fx = gx - c;
  const fz = gz - r;
  const i = r * cols + c;
  const a = heights[i];
  const b = heights[i + 1];
  const d = heights[i + cols];
  if (fx + fz <= 1) return a + (b - a) * fx + (d - a) * fz;
  const e = heights[i + cols + 1];
  return e + (d - e) * (1 - fx) + (b - e) * (1 - fz);
}
/** …and before any digging or grading, for a bridge's banks and the water's level */
const bankAt = (x, z) => rawGround(x, z) - base;

/* --- Roads, paths and bridges --------------------------------------------------- */

const chunks = new Map();
const chunk = (key) => {
  let c = chunks.get(key);
  if (!c) chunks.set(key, (c = { b: [], p: [], t: [], f: [] }));
  return c;
};
/** points as decimetres from a chunk's corner */
const local = (pts, key) => {
  const [i, j] = key.split('_').map(Number);
  return pts.flatMap(([x, z]) => [dm(x - i * CHUNK), dm(z - j * CHUNK)]);
};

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
const round1 = (v) => Math.round(v * 10) / 10;

/* A long bridge is mapped as several ways end to end, and one of them may
   end in mid-river. The deck's height is worked out for the whole run: a
   straight line between the ground at its two ends, or level with the higher
   end where that would be steeper than a real ramp. */
const bridgePlaces = [];
let pathCount = 0;
{
  const bridges = roads.filter((r) => r.bridge);
  const ends = new Map(); // end node → the bridge ways that end there
  for (const r of bridges) for (const n of r.ends) ends.set(n, [...(ends.get(n) ?? []), r]);
  const same = (a, b) => a.kind === b.kind && (a.name ?? '') === (b.name ?? '');
  const done = new Set();
  for (const first of bridges) {
    if (done.has(first)) continue;
    // walk back to one end of the run, then forward along it
    const step = (r, node) => (ends.get(node) ?? []).find((o) => o !== r && !done.has(o) && same(o, r));
    let start = first;
    let startNode = first.ends[0];
    const back = new Set([first]);
    for (let prev = step(start, startNode); prev && !back.has(prev); prev = step(start, startNode)) {
      back.add(prev);
      startNode = prev.ends[0] === startNode ? prev.ends[1] : prev.ends[0];
      start = prev;
    }
    const run = [];
    let node = startNode;
    for (let r = start; r && !done.has(r); ) {
      done.add(r);
      const forward = r.ends[0] === node;
      run.push({ r, forward });
      node = forward ? r.ends[1] : r.ends[0];
      r = step(r, node);
    }
    const total = run.reduce((a, { r }) => a + lengthOf(r.pts), 0);
    // the whole run as one line, from its first end to its last
    const line = [];
    for (const { r, forward } of run) for (const p of forward ? r.pts : r.pts.slice().reverse()) if (!line.length || p !== line[line.length - 1]) line.push(p);
    const a = line[0];
    const b = line[line.length - 1];
    const mid = pointAlong(line, total / 2);
    if (!wanted(...mid)) continue;
    const key = chunkKey(...mid);
    const base = { k: run[0].r.kind, w: run[0].r.width };
    const name = run[0].r.name;
    if (name && /bridge/i.test(name) && total > 120) bridgePlaces.push({ n: name, x: a[0], z: a[1], tx: mid[0], tz: mid[1], length: total });
    // where its ends meet the ground: as the ground is drawn there
    const ground = [groundAt(...a), groundAt(...b)];
    const bank = [bankAt(...a), bankAt(...b)];

    // over water: the elevation data has the banks too low for a deck (it
    // smooths them into the river), so the deck climbs from the ground at
    // each end to a level span well clear of the water
    let water = Infinity;
    for (let d = 0; d <= total; d += 6) {
      const [x, z] = pointAlong(line, d);
      if (coverAt(x, z) === COVER.water) water = Math.min(water, bankAt(x, z));
    }
    if (Number.isFinite(water) && total > 60) {
      const top = Math.max(bank[0], bank[1], water + CLEARANCE);
      const ramp = Math.min(70, total * 0.22);
      const truss = run.some(({ r }) => r.truss);
      // (g: which ends sit on the ground)
      for (const [d0, d1, y0, y1, t, g] of [
        [0, ramp, ground[0], top, false, [1, 0]],
        [ramp, total - ramp, top, top, truss, null],
        [total - ramp, total, top, ground[1], false, [0, 1]],
      ]) {
        const p = { ...base, p: local(cut(line, d0, d1), key), b: 1, y: [round1(y0), round1(y1)] };
        if (t) p.t = 1;
        if (g) p.g = g;
        if (name) p.n = name;
        chunk(key).p.push(p);
        pathCount++;
      }
      continue;
    }
    const level = Math.abs(bank[0] - bank[1]) > 0.06 * Math.max(total, 1);
    const high = Math.max(...bank);
    const [ya, yb] = level ? [high, high] : ground;
    // the run's own two ends sit on the ground, unless held level above it
    const g = [!level || bank[0] >= high - 0.05 ? 1 : 0, !level || bank[1] >= high - 0.05 ? 1 : 0];
    const p = { ...base, p: local(line, key), b: 1, y: [round1(g[0] ? ground[0] : ya), round1(g[1] ? ground[1] : yb)] };
    if (g[0] || g[1]) p.g = g;
    chunk(key).p.push(p);
    pathCount++;
  }
}

/* Everything else is cut where it crosses from one chunk into the next, so
   each chunk's roads lie wholly on its own ground and meet their
   continuations exactly on the line between. */
function cutAtChunks(pts) {
  const pieces = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const ts = [0, 1];
    for (const [a, b] of [[ax, bx], [az, bz]]) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let line = Math.ceil(lo / CHUNK) * CHUNK; line < hi; line += CHUNK) if (line > lo) ts.push((line - a) / (b - a));
    }
    ts.sort((p, q) => p - q);
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - ts[k - 1] < 1e-9) continue;
      const at = (t) => [ax + (bx - ax) * t, az + (bz - az) * t];
      pieces.push([at(ts[k - 1]), at(ts[k])]);
    }
  }
  return pieces;
}
for (const r of roads) {
  if (r.bridge) continue;
  let run = [];
  let key = null;
  const flush = () => {
    if (run.length > 1) {
      chunk(key).p.push({ k: r.kind, w: r.width, p: local(run, key) });
      pathCount++;
    }
    run = [];
  };
  for (const [a, b] of cutAtChunks(r.pts)) {
    // a stretch counts if either end is ours, so it meets the excluded map's own roads
    if (!(wanted(...a) || wanted(...b))) {
      flush();
      key = null;
      continue;
    }
    const k = chunkKey((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    if (k !== key) {
      flush();
      key = k;
      run = [a];
    }
    run.push(b);
  }
  flush();
}
// where roads and paths run: nothing grows there
for (const r of roads) {
  const half = r.width / 2 + 1;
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
          const at = cellOf(x + dx, z + dz);
          if (at >= 0) paved[at] = 1;
        }
    }
  }
}
log(`${pathCount} roads and paths`);

/* --- Colours from the air ---------------------------------------------------------
   Where the location has aerial imagery: the colour of every 4 m cell of
   ground, and from those each roof's colour and where the trees are. Only
   the colours are kept (a cell is a block of one colour, out of a palette of
   64 for the whole world): the place as it is, drawn, not photographed. */

const imageryDir = join(cache, 'imagery');
const hasImagery = !!loc.imagery && existsSync(imageryDir);
if (loc.imagery && !hasImagery) console.warn(`no imagery fetched: run fetch-world.mjs ${loc.id}`);
/** each cell's colour, r g b (zeros where there's no picture) */
const colour = hasImagery ? new Uint8Array(gridW * gridH * 3) : null;
const coloured = hasImagery ? new Uint8Array(gridW * gridH) : null;
if (hasImagery) {
  /** A tree's crown, at 4 m a pixel: dark and green, which lawns and roofs aren't */
  const crown = (r, g, b) => {
    const lum = 0.3 * r + 0.59 * g + 0.11 * b;
    return g > r + 5 && g > b + 8 && lum < 112 && lum > 22;
  };
  let crowns = 0;
  for (const blk of imageryBlocks(loc)) {
    const file = join(imageryDir, `${blk.key}.png`);
    if (!existsSync(file)) continue;
    const img = decodePng(readFileSync(file));
    const side = BLOCK * CHUNK;
    for (let q = 0; q < BLOCK_PX; q++) {
      for (let p = 0; p < BLOCK_PX; p++) {
        const at = cellOf(blk.I * side + (p + 0.5) * COVER_CELL, blk.J * side + (q + 0.5) * COVER_CELL);
        if (at < 0) continue;
        const o = (Math.min(img.height - 1, Math.floor(((q + 0.5) / BLOCK_PX) * img.height)) * img.width + Math.min(img.width - 1, Math.floor(((p + 0.5) / BLOCK_PX) * img.width))) * img.bpp;
        const [r, g, b] = [img.px[o], img.px[o + 1], img.px[o + 2]];
        // (outside what was photographed the service sends black)
        if (r + g + b < 12) continue;
        colour[at * 3] = r;
        colour[at * 3 + 1] = g;
        colour[at * 3 + 2] = b;
        coloured[at] = 1;
        // trees stand where the picture shows crowns, off the buildings, roads, pitches and water
        if (crown(r, g, b) && !built[at] && !paved[at] && cover[at] !== COVER.water && cover[at] !== COVER.wood) {
          cover[at] = COVER.canopy;
          crowns++;
        }
      }
    }
  }
  log(`colours from the air; ${crowns} cells of tree crown`);
}

/** A palette for the whole world, and the nearest entry to any colour */
let palette = null;
let nearest = null;
if (hasImagery) {
  const every = Math.max(1, Math.floor((gridW * gridH) / 250_000));
  const sample = [];
  for (let at = 0; at < gridW * gridH; at += every) if (coloured[at]) sample.push(colour[at * 3], colour[at * 3 + 1], colour[at * 3 + 2]);
  palette = medianCut(Uint8Array.from(sample), 64);
  // (by the top five bits of each channel: 32,768 answers worked out once)
  const table = new Uint8Array(32 * 32 * 32);
  for (let r = 0; r < 32; r++)
    for (let g = 0; g < 32; g++)
      for (let b = 0; b < 32; b++) {
        let best = 0;
        let bd = Infinity;
        palette.forEach(([pr, pg, pb], k) => {
          const d = (pr - r * 8 - 4) ** 2 * 0.3 + (pg - g * 8 - 4) ** 2 * 0.59 + (pb - b * 8 - 4) ** 2 * 0.11;
          if (d < bd) [best, bd] = [k, d];
        });
        table[(r << 10) | (g << 5) | b] = best;
      }
  nearest = (r, g, b) => table[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
}

/* --- Buildings into chunks: the ground under each, and its roof's colour ----------- */

/** The lowest ground along a ring's walls, a few metres apart */
function lowestAlong(ring) {
  let low = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
    for (let k = 0; k < n; k++) low = Math.min(low, groundAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n));
  }
  return low;
}

/** A roof's colour: the picture's, over the cells the building stands on */
function roofColour(b) {
  if (!colour) return null;
  let r = 0, g = 0, bl = 0, n = 0;
  const xs = b.ring.map((p) => p[0]);
  const zs = b.ring.map((p) => p[1]);
  const inside = (x, z) => {
    let hit = false;
    for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) {
      const [xi, zi] = b.ring[i];
      const [xj, zj] = b.ring[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
  };
  const take = (x, z) => {
    const at = cellOf(x, z);
    if (at < 0 || !coloured[at]) return;
    r += colour[at * 3];
    g += colour[at * 3 + 1];
    bl += colour[at * 3 + 2];
    n++;
  };
  for (let x = Math.floor(Math.min(...xs) / COVER_CELL) * COVER_CELL + COVER_CELL / 2; x < Math.max(...xs); x += COVER_CELL)
    for (let z = Math.floor(Math.min(...zs) / COVER_CELL) * COVER_CELL + COVER_CELL / 2; z < Math.max(...zs); z += COVER_CELL) if (inside(x, z)) take(x, z);
  if (!n) take(b.cx, b.cz);
  return n ? (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(bl / n) : null;
}

const kinds = {};
for (const b of buildings) {
  const kind = kindOf(b);
  kinds[kind] = (kinds[kind] ?? 0) + 1;
  const h = heightOf(b, kind);
  b.k = kind;
  b.h = Math.round(h * 10) / 10;
  // (`s` is what an older engine draws it in; a newer one goes by `k`)
  b.s = kind === 'home' ? (loc.houses?.style ?? 'house') : styleOf(b.tags, b.id, h);
  if (b.min > 0 && b.min < h) b.m = Math.round(b.min * 10) / 10;
  const home = kind === 'home' && houseRoof(b.ring, h);
  if (home) {
    // a house: under a pitched roof, its ridge at the building's height
    b.h = home.ridge;
    b.e = home.eave;
    b.roof = home;
  }
}
log(`kinds: ${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')}`);

for (const b of buildings) {
  const key = chunkKey(b.cx, b.cz);
  const out = { h: b.h, s: b.s, k: b.k, p: local(b.ring, key) };
  // (right by the excluded map its ground is eased into that map's: the engine finds it there)
  if (fromExclude(b.cx, b.cz) > 120) out.y = round1(lowestAlong(b.ring));
  if (b.holes.length) out.q = b.holes.map((h) => local(h, key));
  if (b.m) out.m = b.m;
  if (b.n) out.n = b.n;
  if (b.roof) {
    out.e = b.e;
    out.r = [[1, ...local(b.roof.corners, key), dm(b.roof.eave), dm(b.roof.ridge)]];
  }
  const c = roofColour(b);
  if (c !== null) out.c = c;
  chunk(key).b.push(out);
}
log(`${buildings.length} buildings`);

// a feature goes in every chunk it reaches into (each paints its own part of it)
for (const f of features) {
  const xs = f.ring.map((p) => p[0]);
  const zs = f.ring.map((p) => p[1]);
  for (let i = Math.floor(Math.min(...xs) / CHUNK); i <= Math.floor(Math.max(...xs) / CHUNK); i++)
    for (let j = Math.floor(Math.min(...zs) / CHUNK); j <= Math.floor(Math.max(...zs) / CHUNK); j++) {
      const key = `${i}_${j}`;
      const out = { k: f.k, p: local(f.ring, key) };
      if (f.s) out.s = f.s;
      if (f.n) out.n = f.n;
      chunk(key).f.push(out);
    }
}
log(`${features.length} pitches, pools, playgrounds and car parks`);

/* --- Trees the map marks; and, with no picture to find them in, scattered ---------- */

let treeCount = 0;
const plant = ([x, z]) => {
  if (!wanted(x, z)) return;
  const key = chunkKey(x, z);
  chunk(key).t.push(...local([[x, z]], key));
  treeCount++;
};
for (const t of trees) plant(t);
if (!hasImagery && loc.scatterTrees > 0) {
  const hash = (a, b) => {
    let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  };
  for (let r = 0; r < gridH; r++) {
    for (let c = 0; c < gridW; c++) {
      const k = r * gridW + c;
      if (cover[k] !== COVER.grass || built[k] || paved[k]) continue;
      const h = hash(c + Math.round(gridX0 / COVER_CELL), r + Math.round(gridZ0 / COVER_CELL));
      const every = yards[k] ? Math.max(1, Math.round(loc.scatterTrees / 3)) : loc.scatterTrees;
      if (h % every) continue;
      plant([gridX0 + (c + 0.2 + ((h >>> 4) % 60) / 100) * COVER_CELL, gridZ0 + (r + 0.2 + ((h >>> 12) % 60) / 100) * COVER_CELL]);
    }
  }
}

/* --- Places ------------------------------------------------------------------------- */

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

/** How far a point is from the nearest road (filed by 200 m square, so a
    city's worth can be searched) */
const roadDistance = (() => {
  const cells = new Map();
  for (const r of roads) {
    if (r.kind !== 'road') continue;
    for (const p of r.pts) {
      const k = `${Math.floor(p[0] / 200)},${Math.floor(p[1] / 200)}`;
      const list = cells.get(k);
      if (list) list.push(p);
      else cells.set(k, [p]);
    }
  }
  return (x, z) => {
    let d = Infinity;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const [rx, rz] of cells.get(`${Math.floor(x / 200) + a},${Math.floor(z / 200) + b}`) ?? []) d = Math.min(d, Math.hypot(rx - x, rz - z));
    return d;
  };
})();
/** Where to stand at somewhere with grounds: the corner of them nearest a road, looking in */
function standAt(site) {
  let best = null;
  for (const [x, z] of site.ring) {
    if (!wanted(x, z)) continue;
    const d = roadDistance(x, z);
    if (!best || d < best.d) best = { d, x, z };
  }
  return best && { n: site.n, x: round1(best.x), z: round1(best.z), tx: round1(site.cx), tz: round1(site.cz) };
}

const places = [];
const add = (p) => p && !places.some((q) => q.n === p.n) && places.push(p);
for (const p of loc.places ?? []) {
  if (p.find) {
    // (a place by its name on the map: the biggest thing called that)
    const site = named.filter((s) => s.n === p.find).sort((a, b) => b.area - a.area)[0];
    const at = site && standAt(site);
    if (at) add({ ...at, n: p.n ?? p.find });
    else console.warn(`not on the map: ${p.find}`);
    continue;
  }
  let [x, z] = project(p.lat, p.lon);
  let [tx, tz] = p.look ? project(...p.look) : [x, z - 20];
  if (p.shore) {
    const s = shoreNear(x, z);
    if (s) ({ x, z, tx, tz } = s);
    else console.warn(`no shore near: ${p.n}`);
  }
  if (wanted(x, z)) add({ n: p.n, x: round1(x), z: round1(z), tx: round1(tx), tz: round1(tz) });
  else console.warn(`place outside the region (or in the excluded part): ${p.n}`);
}
if (loc.autoPlaces) {
  // schools, parks and libraries with names, the biggest first
  const first = loc.autoPlaces.first;
  const max = (loc.autoPlaces.max ?? 8) + places.length;
  for (const site of named.filter((s) => s.auto).sort((a, b) => Number(b.n === first) - Number(a.n === first) || b.area - a.area)) {
    if (places.length >= max) break;
    add(standAt(site));
  }
}
// the longest bridges, unless the location already names one there
for (const b of bridgePlaces.sort((a, c) => c.length - a.length).slice(0, 4)) {
  if (places.some((p) => Math.hypot(p.x - b.tx, p.z - b.tz) < 400 || p.n === b.n)) continue;
  places.push({ n: b.n, x: round1(b.x), z: round1(b.z), tx: round1(b.tx), tz: round1(b.tz) });
}
const spawn = (loc.spawn && places.find((p) => p.n === loc.spawn)) ||
  places[0] || {
    n: loc.name ?? loc.id,
    x: round1((bounds.minX + bounds.maxX) / 2),
    z: round1((bounds.minZ + bounds.maxZ) / 2),
    tx: round1((bounds.minX + bounds.maxX) / 2),
    tz: round1(bounds.minZ),
  };

/* --- Write ----------------------------------------------------------------------- */

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, 'chunks'), { recursive: true });
if (hasImagery) mkdirSync(join(outDir, 'ground'), { recursive: true });

const gridCols = ci1 - ci0 + 1;
const gridRows = cj1 - cj0 + 1;
const bits = new Uint8Array(Math.ceil((gridCols * gridRows) / 8));
let chunkTotal = 0;
let bytes = 0;
let groundBytes = 0;
const apron = CHUNK / CELL + 3;
for (let i = ci0; i <= ci1; i++) {
  for (let j = cj0; j <= cj1; j++) {
    const x0 = i * CHUNK;
    const z0 = j * CHUNK;
    // nothing of ours in it: wholly outside the region, or wholly excluded
    if (x0 + CHUNK <= bounds.minX || x0 >= bounds.maxX || z0 + CHUNK <= bounds.minZ || z0 >= bounds.maxZ) continue;
    if (exclude && x0 >= exclude.minX && x0 + CHUNK <= exclude.maxX && z0 >= exclude.minZ && z0 + CHUNK <= exclude.maxZ) continue;
    const key = `${i}_${j}`;
    const c = chunks.get(key) ?? { b: [], p: [], t: [] };
    // its ground, with a ring beyond each side
    const h = new Int16Array(apron * apron);
    const c00 = (x0 - tx0) / CELL - 1;
    const r00 = (z0 - tz0) / CELL - 1;
    for (let r = 0; r < apron; r++) for (let q = 0; q < apron; q++) h[r * apron + q] = Math.round(heights[(r00 + r) * cols + c00 + q] * 10);
    const runs = [];
    const wet = [];
    const index = hasImagery ? new Uint8Array(COVER_N * COVER_N) : null;
    let pictured = 0;
    for (let r = 0; r < COVER_N; r++) {
      for (let q = 0; q < COVER_N; q++) {
        const at = ((j - cj0) * COVER_N + r) * gridW + (i - ci0) * COVER_N + q;
        const v = cover[at];
        if (runs.length && runs[runs.length - 2] === v) runs[runs.length - 1]++;
        else runs.push(v, 1);
        if (v === COVER.water) wet.push(bankAt(x0 + (q + 0.5) * COVER_CELL, z0 + (r + 0.5) * COVER_CELL));
        if (index && coloured[at]) {
          index[r * COVER_N + q] = nearest(colour[at * 3], colour[at * 3 + 1], colour[at * 3 + 2]);
          pictured++;
        }
      }
    }
    const out = { h: Buffer.from(h.buffer).toString('base64'), c: runs };
    if (wet.length) {
      // the water's own surface, as the elevation data has it (the median, so
      // a bank caught in a cell doesn't lift it)
      wet.sort((a, b) => a - b);
      out.wl = round1(wet[Math.floor(wet.length / 2)]);
    }
    if (index && pictured > index.length * 0.98) {
      const png = encodeIndexedPng(COVER_N, COVER_N, index, palette);
      writeFileSync(join(outDir, 'ground', `${key}.png`), png);
      groundBytes += png.length;
      out.g = 1;
    }
    if (c.b.length) out.b = c.b;
    if (c.p.length) out.p = c.p;
    if (c.t.length) out.t = c.t;
    if (c.f?.length) out.f = c.f;
    const json = JSON.stringify(out);
    writeFileSync(join(outDir, 'chunks', `${key}.json`), json);
    bytes += json.length;
    chunkTotal++;
    const n = (j - cj0) * gridCols + (i - ci0);
    bits[n >> 3] |= 1 << (n & 7);
  }
}

// the whole region's ground, coarsely: what stands in wherever no chunk has arrived
const COARSE = 128;
const coarseCols = Math.ceil((gridCols * CHUNK) / COARSE) + 1;
const coarseRows = Math.ceil((gridRows * CHUNK) / COARSE) + 1;
const coarse = new Int16Array(coarseCols * coarseRows);
for (let r = 0; r < coarseRows; r++) for (let c = 0; c < coarseCols; c++) coarse[r * coarseCols + c] = Math.round(groundAt(gridX0 + c * COARSE, gridZ0 + r * COARSE) * 10);

const credit = `© OpenStreetMap contributors · Terrain: AWS Terrain Tiles${hasImagery ? ' · Aerial imagery: USDA NAIP and USGS' : ''}`;
const rect = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round1(v)]));
/* --- The ground from the air, and the whole place at a glance ---------------------
   Aerial tiles (fetch-aerial.mjs) are copied as they came, byte for byte.
   The overview is one small picture of the whole world, 8 m a pixel, for
   the land beyond what's drawn in full: the engine drapes it over the
   coarse ground out to the horizon. */
const aerialDir = join(here, 'cache', loc.id, 'aerial');
let aerialCount = 0;
let aerialBytes = 0;
if (existsSync(aerialDir)) {
  mkdirSync(join(outDir, 'aerial'), { recursive: true });
  const wantTile = new Set();
  for (let i = ci0; i <= ci1; i++) for (let j = cj0; j <= cj1; j++) if (bits[((j - cj0) * gridCols + (i - ci0)) >> 3] & (1 << (((j - cj0) * gridCols + (i - ci0)) & 7))) wantTile.add(`${Math.floor(i / 2)}_${Math.floor(j / 2)}`);
  for (const key of wantTile) {
    const from = join(aerialDir, `${key}.jpg`);
    if (!existsSync(from)) continue;
    copyFileSync(from, join(outDir, 'aerial', `${key}.jpg`));
    aerialBytes += statSync(from).size;
    aerialCount++;
  }
  log(`${aerialCount} aerial tiles, ${(aerialBytes / 1e6).toFixed(0)} MB`);
}
const OVER = 2;
let overview = null;
if (hasImagery) {
  const w = Math.floor(gridW / OVER);
  const h = Math.floor(gridH / OVER);
  const rgb = new Uint8Array(w * h * 3);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      let n = 0, R = 0, G = 0, B = 0;
      for (let dr = 0; dr < OVER; dr++)
        for (let dc = 0; dc < OVER; dc++) {
          const at = (r * OVER + dr) * gridW + c * OVER + dc;
          if (!coloured[at]) continue;
          R += colour[at * 3]; G += colour[at * 3 + 1]; B += colour[at * 3 + 2];
          n++;
        }
      // (where there's no picture: a quiet green-grey, not black)
      rgb.set(n ? [R / n, G / n, B / n] : [96, 108, 92], (r * w + c) * 3);
    }
  const sample = [];
  for (let k = 0; k < w * h; k += 7) sample.push(rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]);
  const pal = medianCut(Uint8Array.from(sample), 256);
  // nearest palette entry, remembered by colour (15 bits)
  const memo = new Int16Array(32768).fill(-1);
  const index = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) {
    const key = ((rgb[k * 3] >> 3) << 10) | ((rgb[k * 3 + 1] >> 3) << 5) | (rgb[k * 3 + 2] >> 3);
    if (memo[key] < 0) {
      let best = 0, bestD = Infinity;
      pal.forEach(([pr, pg, pb], q) => {
        const d = (pr - rgb[k * 3]) ** 2 + (pg - rgb[k * 3 + 1]) ** 2 + (pb - rgb[k * 3 + 2]) ** 2;
        if (d < bestD) { bestD = d; best = q; }
      });
      memo[key] = best;
    }
    index[k] = memo[key];
  }
  const png = encodeIndexedPng(w, h, index, pal);
  writeFileSync(join(outDir, 'overview.png'), png);
  overview = { x0: gridX0, z0: gridZ0, w, h, cell: COVER_CELL * OVER };
  log(`overview ${w} × ${h}, ${(png.length / 1e6).toFixed(1)} MB`);
}

const manifest = {
  v: 2,
  id: loc.id,
  name: loc.name ?? loc.id,
  spawn,
  origin: [loc.origin.lat, loc.origin.lon],
  generated: new Date().toISOString().slice(0, 10),
  credit,
  chunk: CHUNK,
  cell: CELL,
  coverCell: COVER_CELL,
  base,
  bounds: rect(bounds),
  exclude: exclude && rect(exclude),
  grid: { i0: ci0, j0: cj0, cols: gridCols, rows: gridRows, bits: Buffer.from(bits.buffer).toString('base64') },
  coarse: { x0: gridX0, z0: gridZ0, cols: coarseCols, rows: coarseRows, cell: COARSE, dm: Buffer.from(coarse.buffer).toString('base64') },
  places,
  // (2 × 2 chunks a tile, in aerial/<I>_<J>.jpg; and the one picture of the whole place)
  aerial: aerialCount ? AERIAL_TILE : undefined,
  overview: overview ?? undefined,
};
const manifestJson = JSON.stringify(manifest);
writeFileSync(join(outDir, 'manifest.json'), manifestJson);

let low = Infinity;
let high = -Infinity;
for (const v of heights) {
  if (v < low) low = v;
  if (v > high) high = v;
}
const km = ((bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ)) / 1e6;
log(
  `${loc.id}: ${km.toFixed(1)} km², ${chunkTotal} chunks (${(bytes / 1e6).toFixed(1)} MB${hasImagery ? `, ground colours ${(groundBytes / 1e6).toFixed(1)} MB` : ''}), ` +
    `manifest ${(manifestJson.length / 1024).toFixed(0)} KB; ${buildings.length} buildings, ${pathCount} roads and paths, ${treeCount} mapped trees, ${places.length} places; ` +
    `ground ${Math.round(base + low)}–${Math.round(base + high)} m; in ${outDir}`,
);
console.log(`places: ${places.map((p) => p.n).join(', ')}`);
