#!/usr/bin/env node
/* fetch-aerial — the campus from the air: one aerial photograph of the
   whole campus map (USDA NAIP / USGS orthoimagery by way of the USGS's
   imagery base map, public domain), saved as public/campus-aerial.jpg. The
   engine lays it over the ground and the roofs seen from a distance.

     node tools/campus/fetch-aerial.mjs */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const data = JSON.parse(readFileSync(join(repo, 'src', 'data', 'campus.json'), 'utf8'));
const [lat0, lon0] = data.meta.origin;
const t = data.terrain;
// the map's rectangle, as world.ts has it (x east, z south, metres from the origin)
const box = { minX: t.x0, minZ: t.z0, maxX: t.x0 + (t.cols - 1) * t.cell, maxZ: t.z0 + (t.rows - 1) * t.cell };
const mLat = 110_540;
const mLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
const west = lon0 + box.minX / mLon;
const east = lon0 + box.maxX / mLon;
const north = lat0 - box.minZ / mLat;
const south = lat0 - box.maxZ / mLat;
// 0.6 m a pixel, the photographs' own grain; pixels square in degrees
const width = Math.round((box.maxX - box.minX) / 0.6);
const height = Math.round((width * (north - south)) / (east - west));
const q = new URLSearchParams({ bbox: `${west},${south},${east},${north}`, bboxSR: '4326', imageSR: '4326', size: `${width},${height}`, format: 'jpg', f: 'json' });
const info = await (await fetch(`https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?${q}`, { headers: { 'User-Agent': 'world-builder/1.0' } })).json();
const e = info.extent;
const off = e ? Math.max(Math.abs(e.xmin - west), Math.abs(e.xmax - east), Math.abs(e.ymin - south), Math.abs(e.ymax - north)) : Infinity;
if (!info.href || off > 3e-5) throw new Error(`not the box asked for: ${JSON.stringify(info).slice(0, 200)}`);
const buf = Buffer.from(await (await fetch(info.href, { headers: { 'User-Agent': 'world-builder/1.0' } })).arrayBuffer());
if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('not a JPEG');
writeFileSync(join(repo, 'public', 'campus-aerial.jpg'), buf);
console.log(`public/campus-aerial.jpg: ${info.width} × ${info.height}, ${(buf.length / 1e6).toFixed(2)} MB, over ${JSON.stringify(box)}`);
