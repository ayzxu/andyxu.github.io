/* geo — what the world tools share: reading a location, the local metric
   frame, slippy-map tile maths and decoding the elevation tiles. */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

export const here = dirname(fileURLToPath(import.meta.url));
export const repo = join(here, '..', '..');

/** Metres across one side of a chunk, and of one cell of its land cover */
export const CHUNK = 256;
export const COVER_CELL = 4;
export const COVER_N = CHUNK / COVER_CELL;

/** A location file (tools/world/locations/<id>.json), checked */
export function readLocation(id) {
  if (!/^[a-z0-9-]+$/.test(id ?? '')) throw new Error('usage: <location id>, as in tools/world/locations/<id>.json (a–z, 0–9, -)');
  const loc = JSON.parse(readFileSync(join(here, 'locations', `${id}.json`), 'utf8'));
  if (loc.id !== id) throw new Error(`locations/${id}.json: its "id" must be "${id}"`);
  const box = (b, what) => {
    for (const k of ['south', 'west', 'north', 'east']) if (!Number.isFinite(b?.[k])) throw new Error(`${what}.${k} must be a number`);
    if (b.south >= b.north || b.west >= b.east) throw new Error(`${what}: south < north and west < east`);
  };
  box(loc.bbox, 'bbox');
  if (loc.exclude) box(loc.exclude, 'exclude');
  loc.origin ??= { lat: (loc.bbox.south + loc.bbox.north) / 2, lon: (loc.bbox.west + loc.bbox.east) / 2 };
  loc.terrainZoom ??= 14;
  loc.cell ??= 16;
  return loc;
}

/** The local frame: metres east (x) and south (z) of the origin, y up */
export function frame(origin) {
  const mLat = 110_540;
  const mLon = 111_320 * Math.cos((origin.lat * Math.PI) / 180);
  return {
    project: (lat, lon) => [(lon - origin.lon) * mLon, -(lat - origin.lat) * mLat],
    unproject: (x, z) => [origin.lat - z / mLat, origin.lon + x / mLon],
  };
}

export const lonToTileX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
export function latToTileY(lat, z) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}
export function tileRange(bbox, z) {
  return {
    x0: Math.floor(lonToTileX(bbox.west, z)),
    x1: Math.floor(lonToTileX(bbox.east, z)),
    y0: Math.floor(latToTileY(bbox.north, z)),
    y1: Math.floor(latToTileY(bbox.south, z)),
  };
}

/** An 8-bit RGB(A) PNG's pixels */
export function decodePng(buf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('only 8-bit, non-interlaced PNGs');
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!bpp) throw new Error(`unsupported PNG colour type ${colorType}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[y * stride + i - bpp] : 0;
      const b = y > 0 ? px[(y - 1) * stride + i] : 0;
      const c = y > 0 && i >= bpp ? px[(y - 1) * stride + i - bpp] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + i] = v & 0xff;
    }
  }
  return { width, height, bpp, px };
}

/** The chunks a location covers: their indices on the lattice (which starts
    at the origin), and each one's box in degrees */
export function chunksOf(loc) {
  const { project, unproject } = frame(loc.origin);
  const [west, south] = project(loc.bbox.south, loc.bbox.west);
  const [east, north] = project(loc.bbox.north, loc.bbox.east);
  const out = [];
  for (let i = Math.floor(west / CHUNK); i <= Math.floor(east / CHUNK); i++) {
    for (let j = Math.floor(north / CHUNK); j <= Math.floor(south / CHUNK); j++) {
      const [n, w] = unproject(i * CHUNK, j * CHUNK);
      const [s, e] = unproject((i + 1) * CHUNK, (j + 1) * CHUNK);
      out.push({ key: `${i}_${j}`, i, j, west: w, south: s, east: e, north: n });
    }
  }
  return out;
}

/** The region cut into tiles small enough for one OpenStreetMap query each */
export function osmTiles(loc) {
  const dLat = loc.osmTile ?? 0.04;
  const dLon = dLat * 1.25;
  const { south, west, north, east } = loc.bbox;
  const rows = Math.max(1, Math.ceil((north - south) / dLat - 1e-9));
  const cols = Math.max(1, Math.ceil((east - west) / dLon - 1e-9));
  const out = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      out.push({
        key: `${r}_${c}`,
        south: south + ((north - south) * r) / rows,
        north: south + ((north - south) * (r + 1)) / rows,
        west: west + ((east - west) * c) / cols,
        east: west + ((east - west) * (c + 1)) / cols,
      });
  return out;
}

/** Chunks to a side of an imagery block, and pixels across one (a pixel a land-cover cell) */
export const BLOCK = 8;
export const BLOCK_PX = (BLOCK * CHUNK) / COVER_CELL;

/** The blocks of BLOCK × BLOCK chunks that cover a location, each with its
    box in degrees and the size to ask for it in (pixels square in degrees) */
export function imageryBlocks(loc) {
  const { project, unproject } = frame(loc.origin);
  const [west, south] = project(loc.bbox.south, loc.bbox.west);
  const [east, north] = project(loc.bbox.north, loc.bbox.east);
  const side = BLOCK * CHUNK;
  const out = [];
  for (let I = Math.floor(west / side); I <= Math.floor(east / side); I++) {
    for (let J = Math.floor(north / side); J <= Math.floor(south / side); J++) {
      const [n, w] = unproject(I * side, J * side);
      const [s, e] = unproject((I + 1) * side, (J + 1) * side);
      out.push({ key: `${I}_${J}`, I, J, west: w, south: s, east: e, north: n, width: BLOCK_PX, height: Math.round((BLOCK_PX * (n - s)) / (e - w)) });
    }
  }
  return out;
}

/** The ground from the air: tiles this many metres square (2 × 2 chunks), a
    metre a pixel across */
export const AERIAL_TILE = 2 * CHUNK;
export const AERIAL_PX = 512;

/** The aerial tiles that cover a location, each with its box in degrees
    and the size to ask for it in (the service keeps pixels square in degrees) */
export function aerialTiles(loc) {
  const { unproject } = frame(loc.origin);
  const seen = new Map();
  for (const c of chunksOf(loc)) {
    const I = Math.floor(c.i / 2);
    const J = Math.floor(c.j / 2);
    const key = `${I}_${J}`;
    if (seen.has(key)) continue;
    const [n, w] = unproject(I * AERIAL_TILE, J * AERIAL_TILE);
    const [s, e] = unproject((I + 1) * AERIAL_TILE, (J + 1) * AERIAL_TILE);
    seen.set(key, { key, I, J, west: w, south: s, east: e, north: n, width: AERIAL_PX, height: Math.round((AERIAL_PX * (n - s)) / (e - w)) });
  }
  return [...seen.values()];
}

/* --- Writing a small indexed PNG (the ground's colours, a chunk at a time) -------- */

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** An 8-bit indexed PNG: `indices` row by row, `palette` as [r, g, b] triples */
export function encodeIndexedPng(width, height, indices, palette) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = 3;
  const raw = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y++) Buffer.from(indices.buffer, indices.byteOffset + y * width, width).copy(raw, y * (width + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', head),
    pngChunk('PLTE', Buffer.from(palette.flat())),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A palette of `count` colours for a sample of pixels (median cut): the
    sample is flat r, g, b bytes */
export function medianCut(sample, count) {
  let boxes = [Array.from({ length: sample.length / 3 }, (_, i) => i)];
  const range = (box, ch) => {
    let lo = 255;
    let hi = 0;
    for (const i of box) {
      const v = sample[i * 3 + ch];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return hi - lo;
  };
  while (boxes.length < count) {
    // split the box with the widest spread, weighted by how many pixels are in it
    let best = -1;
    let bestScore = 0;
    let bestCh = 0;
    boxes.forEach((box, k) => {
      if (box.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        const score = range(box, ch) * Math.sqrt(box.length);
        if (score > bestScore) [best, bestScore, bestCh] = [k, score, ch];
      }
    });
    if (best < 0) break;
    const box = boxes[best].sort((a, b) => sample[a * 3 + bestCh] - sample[b * 3 + bestCh]);
    const mid = box.length >> 1;
    boxes.splice(best, 1, box.slice(0, mid), box.slice(mid));
  }
  return boxes.map((box) => {
    const sum = [0, 0, 0];
    for (const i of box) for (let ch = 0; ch < 3; ch++) sum[ch] += sample[i * 3 + ch];
    return sum.map((v) => Math.round(v / Math.max(1, box.length)));
  });
}
