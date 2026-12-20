/* make-fixtures — copies a few chunks of each built world into the repo, for
   the tests (which must run with no network and no checkout of the data):

     node tools/world/make-fixtures.mjs [<data dir>]

   Each world's manifest, and the chunks round the places the tests walk:
   the campus's southern edge and the Hot Metal Bridge in Pittsburgh, the
   school San Jose opens on. Run it again after rebuilding a world. */

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { repo } from './geo.mjs';

const data = resolve(process.argv[2] ?? process.env.WORLD_DATA_DIR ?? join(repo, '..', 'world-data'));
const out = join(repo, 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');

/** boxes in each world's own metres: [minX, minZ, maxX, maxZ] */
const WANT = {
  pittsburgh: [
    [-1100, 420, 420, 800], // just south of the campus
    [-2100, 1100, -900, 2100], // the Hot Metal Bridge and both its banks
  ],
  sanjose: [[-520, -640, 320, 200]], // round Lynbrook High School
};

rmSync(out, { recursive: true, force: true });
for (const [id, boxes] of Object.entries(WANT)) {
  const m = JSON.parse(readFileSync(join(data, id, 'manifest.json'), 'utf8'));
  mkdirSync(join(out, id, 'chunks'), { recursive: true });
  cpSync(join(data, id, 'manifest.json'), join(out, id, 'manifest.json'));
  let n = 0;
  for (const [x0, z0, x1, z1] of boxes)
    for (let i = Math.floor(x0 / m.chunk); i <= Math.floor(x1 / m.chunk); i++)
      for (let j = Math.floor(z0 / m.chunk); j <= Math.floor(z1 / m.chunk); j++) {
        const f = join(data, id, 'chunks', `${i}_${j}.json`);
        if (!existsSync(f)) continue;
        cpSync(f, join(out, id, 'chunks', `${i}_${j}.json`));
        n++;
      }
  console.log(`${id}: ${n} chunks`);
}
