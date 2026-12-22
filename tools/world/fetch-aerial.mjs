#!/usr/bin/env node
/* fetch-aerial — the ground from the air, for a location: aerial photography
   from the USGS's imagery base map (USDA NAIP and USGS orthoimagery, public
   domain), a metre a pixel, in tiles of 2 × 2 chunks.

     node tools/world/fetch-aerial.mjs <location id> [--force]

   Each tile is kept as the service sends it (cache/<id>/aerial/<I>_<J>.jpg),
   so building a world again copies the same bytes and the data's history
   doesn't grow. It carries on from where it stopped. */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { AERIAL_PX, AERIAL_TILE, aerialTiles, here, readLocation } from './geo.mjs';

const id = process.argv[2];
const force = process.argv.includes('--force');
const loc = readLocation(id);
const UA = 'world-builder/1.0';
const NAIP = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export';

const dir = join(here, 'cache', id, 'aerial');
mkdirSync(dir, { recursive: true });
const tiles = aerialTiles(loc);
const todo = tiles.filter((t) => force || !existsSync(join(dir, `${t.key}.jpg`)));
console.log(`${id}: ${tiles.length} tiles of ${AERIAL_TILE} m at ${AERIAL_PX} px, ${todo.length} to fetch`);
let got = 0;
let bytes = 0;
const worker = async () => {
  for (let t = todo.shift(); t; t = todo.shift()) {
    const q = new URLSearchParams({
      bbox: `${t.west},${t.south},${t.east},${t.north}`,
      bboxSR: '4326',
      imageSR: '4326',
      size: `${t.width},${t.height}`,
      format: 'jpg',
      f: 'json',
    });
    let ok = false;
    for (let attempt = 0; attempt < 6 && !ok; attempt++) {
      try {
        const info = await (await fetch(`${NAIP}?${q}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) })).json();
        const e = info.extent;
        // (it must be the box that was asked for, or the picture won't sit on the map)
        const off = e ? Math.max(Math.abs(e.xmin - t.west), Math.abs(e.xmax - t.east), Math.abs(e.ymin - t.south), Math.abs(e.ymax - t.north)) : Infinity;
        if (!info.href || off > 3e-5) throw new Error(JSON.stringify(info).slice(0, 160));
        const img = await fetch(info.href, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) });
        if (!img.ok) throw new Error(`${img.status}`);
        const buf = Buffer.from(await img.arrayBuffer());
        if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('not a JPEG');
        writeFileSync(join(dir, `${t.key}.jpg`), buf);
        ok = true;
        got++;
        bytes += buf.length;
        if (got % 100 === 0) console.log(`aerial ${got}/${got + todo.length}, ${(bytes / 1e6).toFixed(0)} MB…`);
      } catch (err) {
        await sleep(3000 * (attempt + 1));
        if (attempt === 5) console.log(`  aerial ${t.key}: ${err.message}`);
      }
    }
    if (!ok) throw new Error(`aerial ${t.key} failed; run this again later (it carries on from here)`);
  }
};
await Promise.all([worker(), worker(), worker(), worker()]);
console.log(`aerial: ${tiles.length} tiles, ${got} fetched, ${(bytes / 1e6).toFixed(0)} MB`);
