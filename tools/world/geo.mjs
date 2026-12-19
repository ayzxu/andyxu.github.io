/* geo — what the world tools share: reading a location, the local metric
   frame, slippy-map tile maths and decoding the elevation tiles. */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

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
