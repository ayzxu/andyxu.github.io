/* fetch-world — downloads what a location is built from into
   tools/world/cache/<id> (gitignored):

   - osm/<row>_<col>.json: buildings, roads, land use, water and trees from
     OpenStreetMap via the Overpass API, a tile of the region at a time (a
     city is far too much for one query). © OpenStreetMap contributors, ODbL.
   - terrain/<z>-<x>-<y>.png: elevation from the AWS Terrain Tiles open
     dataset (Terrarium encoding).
   - imagery/<I>_<J>.png, where the location asks for it: aerial photography
     from the USGS's imagery base map (USDA NAIP and USGS orthoimagery, public domain), one coarse picture
     (about 4 m a pixel) for every block of 8 × 8 chunks. Only its colours
     are used, to colour the ground and the roofs; no photo is shipped.

     node tools/world/fetch-world.mjs <id>          # skips what's cached
     node tools/world/fetch-world.mjs <id> --force

   It can be stopped and run again: it carries on from what it has.
   Then: node tools/world/build-world.mjs <id> */

import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { here, imageryBlocks, osmTiles, readLocation, tileRange } from './geo.mjs';

const loc = readLocation(process.argv[2]);
const force = process.argv.includes('--force');
const cache = join(here, 'cache', loc.id);
for (const d of ['terrain', 'osm']) mkdirSync(join(cache, d), { recursive: true });

const UA = 'world-builder/1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* --- OpenStreetMap --------------------------------------------------------------- */

const query = ({ south, west, north, east }) => {
  const b = `${south},${west},${north},${east}`;
  return `[out:json][timeout:240][maxsize:1073741824];
(
  way["building"](${b});
  relation["building"](${b});
  way["highway"](${b});
  way["landuse"](${b});
  relation["landuse"](${b});
  way["leisure"](${b});
  relation["leisure"](${b});
  way["natural"](${b});
  relation["natural"](${b});
  way["waterway"="riverbank"](${b});
  relation["waterway"="riverbank"](${b});
  way["amenity"~"^(parking|school|university|college|library)$"](${b});
  relation["amenity"~"^(school|university|college)$"](${b});
  node["natural"="tree"](${b});
);
out body;
>;
out skel qt;`;
};

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function fetchOsm() {
  const tiles = osmTiles(loc);
  let got = 0;
  for (const [n, t] of tiles.entries()) {
    const out = join(cache, 'osm', `${t.key}.json`);
    if (existsSync(out) && !force) continue;
    let done = false;
    for (let attempt = 0; attempt < 7 && !done; attempt++) {
      for (const url of ENDPOINTS) {
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ data: query(t) }),
          });
          const text = await res.text();
          // (a tile of open water is a short answer, but still an answer)
          if (res.ok && text.trimStart().startsWith('{') && text.includes('"elements"') && !text.includes('"remark": "runtime error')) {
            writeFileSync(out, text);
            got++;
            done = true;
            console.log(`osm ${n + 1}/${tiles.length} (${(text.length / 1e6).toFixed(1)} MB)`);
            break;
          }
          console.log(`  ${new URL(url).host}: ${res.status}, ${text.length} bytes; trying another`);
        } catch (err) {
          console.log(`  ${new URL(url).host}: ${err.message}`);
        }
      }
      if (!done) {
        const wait = Math.min(240_000, 15_000 * 2 ** attempt);
        console.log(`  both busy; again in ${wait / 1000}s`);
        await sleep(wait);
      }
    }
    if (!done) throw new Error('Overpass unavailable; run this again later (it carries on from here)');
    // (kind to a shared service)
    await sleep(4000);
  }
  console.log(`osm: ${tiles.length} tiles, ${got} fetched`);
}

/* --- Terrain ---------------------------------------------------------------------- */

async function fetchTerrain(z = loc.terrainZoom, box = loc.bbox) {
  const { x0, x1, y0, y1 } = tileRange(box, z);
  const count = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (count > 600) throw new Error(`${count} terrain tiles: lower "terrainZoom" (now ${z}) or shrink the bbox`);
  let got = 0;
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const out = join(cache, 'terrain', `${z}-${x}-${y}.png`);
      if (existsSync(out) && !force) continue;
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      writeFileSync(out, Buffer.from(await res.arrayBuffer()));
      got++;
    }
  }
  console.log(`terrain: ${count} tiles at zoom ${z}, ${got} fetched`);
}

/* --- Aerial imagery ----------------------------------------------------------------
   A block is a rectangle in degrees; the service keeps its pixels square in
   degrees, so the picture is asked for in that shape and covers the block
   exactly (and it's checked that it did). */

// (the USGS's imagery base map: the same USDA/USGS orthoimagery as its NAIP
// image service, from a tile cache, so it answers in a second rather than a minute)
const NAIP = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export';

async function fetchImagery() {
  if (!loc.imagery) return;
  if (loc.imagery !== 'naip') throw new Error(`imagery "${loc.imagery}": only "naip" is known`);
  const dir = join(cache, 'imagery');
  mkdirSync(dir, { recursive: true });
  const blocks = imageryBlocks(loc);
  const todo = blocks.filter((b) => force || !existsSync(join(dir, `${b.key}.png`)));
  let got = 0;
  // (the service can take a minute a picture: four are asked for at a time)
  const worker = async () => {
    for (let b = todo.shift(); b; b = todo.shift()) {
      const q = new URLSearchParams({
        bbox: `${b.west},${b.south},${b.east},${b.north}`,
        bboxSR: '4326',
        imageSR: '4326',
        size: `${b.width},${b.height}`,
        format: 'png24',
        transparent: 'false',
        f: 'json',
      });
      let ok = false;
      for (let attempt = 0; attempt < 6 && !ok; attempt++) {
        try {
          const info = await (await fetch(`${NAIP}?${q}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(240_000) })).json();
          const e = info.extent;
          // (it must be the box that was asked for, or the colours won't sit on the map)
          const off = e ? Math.max(Math.abs(e.xmin - b.west), Math.abs(e.xmax - b.east), Math.abs(e.ymin - b.south), Math.abs(e.ymax - b.north)) : Infinity;
          if (!info.href || off > 3e-5) throw new Error(JSON.stringify(info).slice(0, 160));
          const img = await fetch(info.href, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(240_000) });
          if (!img.ok) throw new Error(`${img.status}`);
          writeFileSync(join(dir, `${b.key}.png`), Buffer.from(await img.arrayBuffer()));
          ok = true;
          got++;
          if (got % 10 === 0) console.log(`imagery ${got}/${got + todo.length}…`);
        } catch (err) {
          console.log(`  imagery ${b.key}: ${err.message}; again in ${5 * (attempt + 1)}s`);
          await sleep(5000 * (attempt + 1));
        }
      }
      if (!ok) throw new Error(`imagery ${b.key} failed; run this again later (it carries on from here)`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`imagery: ${blocks.length} blocks, ${got} fetched`);
}

await fetchTerrain();
// (and, coarsely, what stands on the horizon)
if (loc.horizon) {
  const { origin } = loc;
  const lat = loc.horizon.reach / 110.54;
  const lon = lat / Math.cos((origin.lat * Math.PI) / 180);
  await fetchTerrain(loc.horizon.zoom, { south: origin.lat - lat, north: origin.lat + lat, west: origin.lon - lon, east: origin.lon + lon });
}
await fetchImagery();
// (--no-osm: the map comes from an extract instead, by extract-osm.mjs)
if (!process.argv.includes('--no-osm')) await fetchOsm();
console.log(`done; now: node tools/world/build-world.mjs ${loc.id}`);
