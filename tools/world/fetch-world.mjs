/* fetch-world — downloads what a location is built from into
   tools/world/cache/<id> (gitignored):

   - osm.json: buildings, roads, land use, water and trees from OpenStreetMap
     via the Overpass API. © OpenStreetMap contributors, ODbL.
   - terrain/<z>-<x>-<y>.png: elevation from the AWS Terrain Tiles open
     dataset (Terrarium encoding).

     node tools/world/fetch-world.mjs <id>          # skips what's cached
     node tools/world/fetch-world.mjs <id> --force

   Then: node tools/world/build-world.mjs <id> */

import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { here, readLocation, tileRange } from './geo.mjs';

const loc = readLocation(process.argv[2]);
const force = process.argv.includes('--force');
const cache = join(here, 'cache', loc.id);
mkdirSync(join(cache, 'terrain'), { recursive: true });

const UA = 'world-builder/1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { south, west, north, east } = loc.bbox;
const b = `${south},${west},${north},${east}`;
const QUERY = `[out:json][timeout:180];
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

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function fetchOsm() {
  const out = join(cache, 'osm.json');
  if (existsSync(out) && !force) return console.log('osm.json cached');
  for (let attempt = 0; attempt < 4; attempt++) {
    for (const url of ENDPOINTS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ data: QUERY }),
        });
        const text = await res.text();
        if (res.ok && text.length > 10_000 && text.trimStart().startsWith('{')) {
          writeFileSync(out, text);
          return console.log(`osm.json from ${url} (${(text.length / 1e6).toFixed(1)} MB)`);
        }
        console.log(`  ${url}: ${res.status}, ${text.length} bytes; trying another`);
      } catch (err) {
        console.log(`  ${url}: ${err.message}`);
      }
    }
    const wait = 10_000 * 2 ** attempt;
    console.log(`  all busy; retrying in ${wait / 1000}s`);
    await sleep(wait);
  }
  throw new Error('Overpass unavailable; try again later');
}

async function fetchTerrain() {
  const z = loc.terrainZoom;
  const { x0, x1, y0, y1 } = tileRange(loc.bbox, z);
  const count = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (count > 400) throw new Error(`${count} terrain tiles: lower "terrainZoom" (now ${z}) or shrink the bbox`);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const out = join(cache, 'terrain', `${z}-${x}-${y}.png`);
      if (existsSync(out) && !force) continue;
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    }
  }
  console.log(`terrain: ${count} tiles at zoom ${z}`);
}

await fetchOsm();
await fetchTerrain();
console.log(`done; now: node tools/world/build-world.mjs ${loc.id}`);
