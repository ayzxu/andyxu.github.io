/* extract-osm — cuts a location's map out of an OpenStreetMap extract (a
   .osm.pbf file, as Geofabrik publishes for every region) into the same
   per-tile files fetch-world.mjs gets from the Overpass API:

     node --max-old-space-size=12000 tools/world/extract-osm.mjs <id> <file.osm.pbf>

   For a city this is the way: the Overpass API is a shared service that
   can't always answer sixty heavy queries, and an extract is one download.
   It writes tools/world/cache/<id>/osm/<row>_<col>.json; build-world.mjs
   reads those, wherever they came from. © OpenStreetMap contributors, ODbL.

   The file is read three times: once for every node (their places, kept in
   flat arrays: tens of millions of them) and the relations worth having;
   once to see which of those relations reach into the region; once for the
   ways. Nothing but Node is needed: the format is read by hand here. */

import { closeSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { here, osmTiles, readLocation } from './geo.mjs';

const loc = readLocation(process.argv[2]);
const file = process.argv[3];
if (!file) throw new Error('usage: extract-osm.mjs <id> <file.osm.pbf>');
const out = join(here, 'cache', loc.id, 'osm');
mkdirSync(out, { recursive: true });
const t0 = Date.now();
const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`);

/* --- Protocol buffers, read by hand ------------------------------------------------ */

/** A varint at `p`, as a number (ids run past 32 bits, so no bit operators) */
function varint(buf, p) {
  let v = 0;
  let m = 1;
  for (;;) {
    const b = buf[p++];
    v += (b & 0x7f) * m;
    if (b < 0x80) return [v, p];
    m *= 128;
  }
}
const zigzag = (n) => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);

/** Every field of a message: fn(number, value) with a number for a varint
    and the bytes for anything length-delimited */
function fields(buf, fn) {
  let p = 0;
  while (p < buf.length) {
    let key;
    [key, p] = varint(buf, p);
    const wire = key % 8;
    const no = Math.floor(key / 8);
    if (wire === 0) {
      let v;
      [v, p] = varint(buf, p);
      fn(no, v);
    } else if (wire === 2) {
      let len;
      [len, p] = varint(buf, p);
      fn(no, buf.subarray(p, p + len));
      p += len;
    } else if (wire === 5) p += 4;
    else if (wire === 1) p += 8;
    else throw new Error(`wire type ${wire}`);
  }
}
/** A packed run of varints (signed ones zigzagged) */
function packed(buf, signed = false) {
  const outv = [];
  let p = 0;
  while (p < buf.length) {
    let v;
    [v, p] = varint(buf, p);
    outv.push(signed ? zigzag(v) : v);
  }
  return outv;
}

/** Every data block of the file, unpacked: fn(block bytes) */
function blocks(fn) {
  const fd = openSync(file, 'r');
  const size = statSync(file).size;
  const four = Buffer.alloc(4);
  let at = 0;
  while (at < size) {
    readSync(fd, four, 0, 4, at);
    const headLen = four.readUInt32BE(0);
    const head = Buffer.alloc(headLen);
    readSync(fd, head, 0, headLen, at + 4);
    let type = '';
    let dataLen = 0;
    fields(head, (no, v) => {
      if (no === 1) type = v.toString();
      else if (no === 3) dataLen = v;
    });
    if (type === 'OSMData') {
      const blob = Buffer.alloc(dataLen);
      readSync(fd, blob, 0, dataLen, at + 4 + headLen);
      let raw = null;
      fields(blob, (no, v) => {
        if (no === 1) raw = v;
        else if (no === 3) raw = inflateSync(v);
      });
      if (!raw) throw new Error('a block packed in a way this reader does not know');
      fn(raw);
    }
    at += 4 + headLen + dataLen;
  }
  closeSync(fd);
}

/** A block's strings, its groups, and how its coordinates are scaled */
function readBlock(raw) {
  const strings = [];
  const groups = [];
  let granularity = 100;
  let latOffset = 0;
  let lonOffset = 0;
  fields(raw, (no, v) => {
    if (no === 1) fields(v, (n, s) => n === 1 && strings.push(s.toString()));
    else if (no === 2) groups.push(v);
    else if (no === 17) granularity = v;
    else if (no === 19) latOffset = v;
    else if (no === 20) lonOffset = v;
  });
  return { strings, groups, granularity, latOffset, lonOffset };
}

/* --- What's worth having -------------------------------------------------------------- */

const { south, west, north, east } = loc.bbox;
/** (a little past the edge, so what straddles it is whole) */
const PAD = 0.004;
const box = { s: Math.round((south - PAD) * 1e7), n: Math.round((north + PAD) * 1e7), w: Math.round((west - PAD) * 1e7), e: Math.round((east + PAD) * 1e7) };

const wayWorth = (t) =>
  t.building || t.highway || t.landuse || t.leisure || t.natural || t.waterway === 'riverbank' || /^(parking|school|university|college|library)$/.test(t.amenity ?? '');
const relationWorth = (t) => t.building || t.landuse || t.leisure || t.natural || t.waterway === 'riverbank' || /^(school|university|college)$/.test(t.amenity ?? '');

const tagsOf = (keys, vals, strings) => {
  const t = {};
  for (let i = 0; i < keys.length; i++) t[strings[keys[i]]] = strings[vals[i]];
  return t;
};

/* --- Pass 1: every node's place, the trees, and the relations worth having ------------- */

let cap = 1 << 24;
let ids = new Float64Array(cap);
let lats = new Int32Array(cap);
let lons = new Int32Array(cap);
let count = 0;
let sorted = true;
const treeNodes = [];
const relations = [];
blocks((raw) => {
  const b = readBlock(raw);
  for (const g of b.groups) {
    fields(g, (no, v) => {
      if (no === 2) {
        // dense nodes: ids and coordinates as running differences
        let idBuf, latBuf, lonBuf, kvBuf;
        fields(v, (n, w) => {
          if (n === 1) idBuf = w;
          else if (n === 8) latBuf = w;
          else if (n === 9) lonBuf = w;
          else if (n === 10) kvBuf = w;
        });
        const di = packed(idBuf, true);
        const dla = packed(latBuf, true);
        const dlo = packed(lonBuf, true);
        const kv = kvBuf ? packed(kvBuf) : null;
        let id = 0;
        let la = 0;
        let lo = 0;
        let k = 0;
        for (let i = 0; i < di.length; i++) {
          id += di[i];
          la += dla[i];
          lo += dlo[i];
          // to 1e-7 of a degree, as whole numbers
          const lat = Math.round((b.latOffset + b.granularity * la) / 100);
          const lon = Math.round((b.lonOffset + b.granularity * lo) / 100);
          if (count === cap) {
            cap *= 2;
            const grow = (a, T) => {
              const nw = new T(cap);
              nw.set(a);
              return nw;
            };
            ids = grow(ids, Float64Array);
            lats = grow(lats, Int32Array);
            lons = grow(lons, Int32Array);
          }
          if (count && id < ids[count - 1]) sorted = false;
          ids[count] = id;
          lats[count] = lat;
          lons[count] = lon;
          count++;
          if (kv) {
            // its tags: key, value, … then a zero
            let tree = false;
            while (kv[k]) {
              if (b.strings[kv[k]] === 'natural' && b.strings[kv[k + 1]] === 'tree') tree = true;
              k += 2;
            }
            k++;
            if (tree && lat >= box.s && lat <= box.n && lon >= box.w && lon <= box.e) treeNodes.push({ type: 'node', id, lat: lat / 1e7, lon: lon / 1e7, tags: { natural: 'tree' } });
          }
        }
      } else if (no === 4) {
        let id = 0;
        let keys = [];
        let vals = [];
        let roles = [];
        let mem = [];
        let types = [];
        fields(v, (n, w) => {
          if (n === 1) id = w;
          else if (n === 2) keys = packed(w);
          else if (n === 3) vals = packed(w);
          else if (n === 8) roles = packed(w);
          else if (n === 9) mem = packed(w, true);
          else if (n === 10) types = packed(w);
        });
        const tags = tagsOf(keys, vals, b.strings);
        if (!relationWorth(tags)) return;
        let ref = 0;
        const members = mem.map((d, i) => ({ type: ['node', 'way', 'relation'][types[i]], ref: (ref += d), role: b.strings[roles[i]] }));
        relations.push({ type: 'relation', id, tags, members, hit: false });
      }
    });
  }
});
if (!sorted) throw new Error('this extract is not sorted by id; sort it first (osmium sort)');
log(`${count} nodes, ${relations.length} relations worth a look, ${treeNodes.length} trees in the region`);

/** A node's place in the arrays (they're in id order), or -1 */
function find(id) {
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ids[mid] < id) lo = mid + 1;
    else if (ids[mid] > id) hi = mid - 1;
    else return mid;
  }
  return -1;
}

/** The box round a way's nodes (1e-7 degrees), or null if none are known */
function reach(refs) {
  let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
  for (const r of refs) {
    const k = find(r);
    if (k < 0) continue;
    if (lats[k] < s) s = lats[k];
    if (lats[k] > n) n = lats[k];
    if (lons[k] < w) w = lons[k];
    if (lons[k] > e) e = lons[k];
  }
  return s === Infinity ? null : { s, n, w, e };
}
const inRegion = (r) => r && r.n >= box.s && r.s <= box.n && r.e >= box.w && r.w <= box.e;

/** Every way of the file: fn(id, tags, refs) */
function ways(fn) {
  blocks((raw) => {
    const b = readBlock(raw);
    for (const g of b.groups) {
      fields(g, (no, v) => {
        if (no !== 3) return;
        let id = 0;
        let keys = [];
        let vals = [];
        let refs = [];
        fields(v, (n, w) => {
          if (n === 1) id = w;
          else if (n === 2) keys = packed(w);
          else if (n === 3) vals = packed(w);
          else if (n === 8) refs = packed(w, true);
        });
        let ref = 0;
        for (let i = 0; i < refs.length; i++) refs[i] = ref += refs[i];
        fn(id, () => tagsOf(keys, vals, b.strings), refs);
      });
    }
  });
}

/* --- Pass 2: which relations reach into the region ------------------------------------- */

const memberOf = new Map(); // way → the relations it's part of
for (const r of relations) for (const m of r.members) if (m.type === 'way') memberOf.set(m.ref, [...(memberOf.get(m.ref) ?? []), r]);
ways((id, _tags, refs) => {
  const rs = memberOf.get(id);
  if (rs && inRegion(reach(refs))) for (const r of rs) r.hit = true;
});
// (a relation of relations comes with whatever it holds that's in)
for (let pass = 0; pass < 3; pass++) for (const r of relations) if (!r.hit && r.members.some((m) => m.type === 'relation' && relations.find((o) => o.id === m.ref)?.hit)) r.hit = true;
const kept = relations.filter((r) => r.hit);
const wantedWays = new Set(kept.flatMap((r) => r.members.filter((m) => m.type === 'way').map((m) => m.ref)));
log(`${kept.length} relations reach into the region`);

/* --- Pass 3: the ways ---------------------------------------------------------------------- */

const keptWays = new Map(); // id → { el, box }
ways((id, tags, refs) => {
  const member = wantedWays.has(id);
  const t = tags();
  const worth = wayWorth(t);
  if (!member && !worth) return;
  const r = reach(refs);
  if (!member && !inRegion(r)) return;
  const el = { type: 'way', id, nodes: refs };
  if (worth) el.tags = t;
  keptWays.set(id, { el, box: r });
});
log(`${keptWays.size} ways`);

/* --- Write: a file a tile, each with all it needs --------------------------------------- */

const tiles = osmTiles(loc);
let bytes = 0;
for (const t of tiles) {
  const tb = { s: Math.round(t.south * 1e7), n: Math.round(t.north * 1e7), w: Math.round(t.west * 1e7), e: Math.round(t.east * 1e7) };
  const touches = (r) => r && r.n >= tb.s && r.s <= tb.n && r.e >= tb.w && r.w <= tb.e;
  const wayIds = new Set();
  const rels = [];
  for (const [id, w] of keptWays) if (w.el.tags && touches(w.box)) wayIds.add(id);
  for (const r of kept) {
    const mine = r.members.filter((m) => m.type === 'way' && keptWays.has(m.ref));
    if (!mine.some((m) => touches(keptWays.get(m.ref).box))) continue;
    rels.push({ type: 'relation', id: r.id, tags: r.tags, members: r.members });
    for (const m of mine) wayIds.add(m.ref);
  }
  const nodeIds = new Set();
  const elements = [];
  for (const id of wayIds) {
    const el = keptWays.get(id).el;
    elements.push(el);
    for (const n of el.nodes) nodeIds.add(n);
  }
  for (const n of nodeIds) {
    const k = find(n);
    if (k >= 0) elements.push({ type: 'node', id: n, lat: lats[k] / 1e7, lon: lons[k] / 1e7 });
  }
  for (const n of treeNodes) if (n.lat >= t.south && n.lat <= t.north && n.lon >= t.west && n.lon <= t.east) elements.push(n);
  elements.push(...rels);
  const json = JSON.stringify({ elements });
  writeFileSync(join(out, `${t.key}.json`), json);
  bytes += json.length;
}
log(`${tiles.length} tiles, ${(bytes / 1e6).toFixed(0)} MB, in ${out}`);
