import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BUILDINGS, CORE, addBuildings, addPaths, buildingGeometry, clearOfBuildings, floorAt, groundAt, isFree, placeNear, regionAt, removeBuildings, removePaths, setOuterGround } from '../world';
import { COVER, WORLDS, chunkFromRaw, chunkKeyAt, chunksNear, easedInto, groundDrawn, onChunk, outskirts, resetOutskirts, setWorlds, unloadChunk, worldFromManifest, worldNamed, type Chunk, type World } from '../outskirts';
import { chunkTerrain, chunkTrees, chunkWater, coverTexture, trussGeometry } from '../outskirtsGeometry';
import { BOUND } from '../pose';
import { levelAt } from '../water';
import { lightingFor, seasonIn } from '../graphics';
import { readSharedView } from '../photo';

/* The built worlds live in a repo of their own; a few chunks of each are
   kept here (tools/world/make-fixtures.mjs) so these run anywhere. */
const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');
const manifestOf = (id: string) => JSON.parse(readFileSync(join(fixtures, id, 'manifest.json'), 'utf8'));
const chunkFile = (id: string, key: string) => JSON.parse(readFileSync(join(fixtures, id, 'chunks', `${key}.json`), 'utf8'));
const have = (id: string) => readdirSync(join(fixtures, id, 'chunks')).map((f) => f.replace('.json', ''));
const def = (id: string) => WORLDS.find((w) => w.id === id)!;

/** All the worlds, as they're loaded */
const open = () => {
  const worlds = WORLDS.map((d) => worldFromManifest(manifestOf(d.id), d));
  setWorlds(worlds);
  return Object.fromEntries(worlds.map((w) => [w.def.id, w])) as Record<string, World>;
};
/** …with the fixture chunks that touch a box (in the world's own metres) in */
const load = (w: World, box?: [number, number, number, number]): Chunk[] => {
  const out: Chunk[] = [];
  for (const key of have(w.def.id)) {
    const [i, j] = key.split('_').map(Number);
    if (box && (i * w.chunk > box[2] || (i + 1) * w.chunk < box[0] || j * w.chunk > box[3] || (j + 1) * w.chunk < box[1])) continue;
    const id = `${w.def.id}/${key}`;
    out.push(outskirts.chunks.get(id) ?? chunkFromRaw(id, chunkFile(w.def.id, key), w));
  }
  return out;
};

afterEach(() => resetOutskirts());

describe('the ground beyond the campus', () => {
  /** A region's ground: a slope of 1 in 10 to the south, a few metres off the campus's own where the two meet */
  const slope = (_x: number, z: number) => groundAt(0, CORE.maxZ) + 4 + (z - CORE.maxZ) / 10;

  it("is the campus's own at its edge, the region's further out, and never jumps between", () => {
    const outer = easedInto(slope, CORE, groundAt);
    expect(outer(0, CORE.maxZ)).toBeCloseTo(groundAt(0, CORE.maxZ), 5);
    expect(outer(0, CORE.maxZ + 400)).toBeCloseTo(slope(0, CORE.maxZ + 400), 5);
    let last = outer(0, CORE.maxZ);
    for (let d = 1; d <= 200; d++) {
      const h = outer(0, CORE.maxZ + d);
      expect(Math.abs(h - last)).toBeLessThan(0.5);
      last = h;
    }
  });

  it("is drawn where it's stood on, right up to the campus (the grass and the houses floated a metre over it)", () => {
    const w = open();
    let near = 0;
    for (const chunk of load(w.pittsburgh)) {
      const g = chunkTerrain(chunk);
      if (!g) continue;
      const p = g.getAttribute('position');
      const ix = g.index!.array;
      onChunk(chunk, () => {
        for (let i = 0; i < ix.length; i += 3) {
          // somewhere in the middle of each triangle
          const at = (get: (k: number) => number) => 0.4 * get(ix[i]) + 0.35 * get(ix[i + 1]) + 0.25 * get(ix[i + 2]);
          const x = chunk.x0 + at((k) => p.getX(k));
          const z = chunk.z0 + at((k) => p.getZ(k));
          const out = Math.max(CORE.minX - x, x - CORE.maxX, CORE.minZ - z, z - CORE.maxZ);
          // none of it over (or under) the campus's own
          expect(out).toBeGreaterThan(-0.61);
          if (out < 0) continue;
          if (out < 84) near++;
          // (out in a river its bed's drawn lower than the map has it, with nothing but water over it: never under a bank)
          const level = levelAt(x, z);
          if (level !== null) {
            expect(at((k) => p.getY(k))).toBeLessThan(groundAt(x, z) + 0.01);
            continue;
          }
          // (the last four metres have the campus's edge to meet as well)
          expect(Math.abs(at((k) => p.getY(k)) - groundAt(x, z))).toBeLessThan(out > 4 ? 0.01 : 0.25);
        }
      });
    }
    expect(near).toBeGreaterThan(5000);
  });

  it('opens the world past the campus only where there is ground, and closes it again', () => {
    const [x, z] = [0, CORE.maxZ + 300];
    expect(clearOfBuildings(x, z, 0.4, 0)).toBe(false);
    setOuterGround(easedInto(slope, CORE, groundAt), [{ minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000, name: 'Out there' }]);
    expect(groundAt(x, z)).toBeCloseTo(slope(x, z), 3);
    expect(clearOfBuildings(x, z, 0.4, groundAt(x, z))).toBe(true);
    // a region is a rectangle of its own, not a wider edge: between two there's no standing
    expect(clearOfBuildings(8000, 0, 0.4, 0)).toBe(false);
    expect(regionAt(x, z)?.name).toBe('Out there');
    expect(regionAt(0, 0)).toBeNull();
    const inside = groundAt(0, 0);
    setOuterGround(null);
    expect(groundAt(0, 0)).toBe(inside);
    expect(clearOfBuildings(x, z, 0.4, 0)).toBe(false);
  });

  it("stands a chunk's buildings and roads in the world, and takes them out again", () => {
    setOuterGround(easedInto(slope, CORE, groundAt), [{ minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }]);
    const [x, z] = [CORE.minX - 500, CORE.maxZ + 500];
    const dm = (v: number) => Math.round(v * 10);
    expect(isFree(x, z)).toBe(true);
    const ring = [dm(x - 5), dm(z - 5), dm(x - 5), dm(z + 5), dm(x + 5), dm(z + 5), dm(x + 5), dm(z - 5)];
    const made = addBuildings([{ h: 9, s: 'house', p: ring }, { h: 6, y: 12.5, s: 'stucco', p: ring.map((v, k) => v + (k % 2 ? 0 : 400)), c: 0x804020 }]);
    expect(isFree(x, z)).toBe(false);
    // stood on the lowest ground under its walls, or where its file says
    expect(made[0].base).toBeCloseTo(slope(x, z - 5), 0);
    expect(made[1].base).toBe(12.5);
    expect(made[1].tint).toBe(0x804020);
    // meshed from its chunk's corner, its roof in its own colour
    const mesh = buildingGeometry(made, [x - 100, z - 100]);
    const at = mesh.house.walls.getAttribute('position');
    for (let k = 0; k < at.count; k++) expect(Math.abs(at.getX(k) - 100)).toBeLessThan(10);
    const roof = mesh.stucco.roofs.getAttribute('color');
    expect(roof.getX(0)).toBeGreaterThan(roof.getZ(0));
    const [strips] = addPaths([{ k: 'road', w: 8, p: [dm(x + 30), dm(z - 40), dm(x + 30), dm(z + 40)] }]);
    expect(floorAt(x + 30, z).y).toBeGreaterThan(groundAt(x + 30, z));
    removeBuildings(made);
    removePaths(strips);
    expect(isFree(x, z)).toBe(true);
    expect(floorAt(x + 30, z).y).toBe(groundAt(x + 30, z));
  });
});

describe('the built worlds', () => {
  it('are set down clear of each other, on whole chunks, within what links and the online room carry', () => {
    const w = open();
    for (const d of WORLDS) {
      expect(Math.abs(d.dx % w[d.id].chunk)).toBe(0);
      expect(Math.abs(d.dz % w[d.id].chunk)).toBe(0);
      for (const v of Object.values(w[d.id].bounds)) expect(Math.abs(v)).toBeLessThan(BOUND);
    }
    const all = Object.values(w).map((x) => x.bounds);
    // further apart than the haze and the camera reach, edge to nearest edge
    all.forEach((a, i) =>
      all.slice(i + 1).forEach((b) => expect(Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ))).toBeGreaterThan(3300))
    );
    // a shared view from the far side of any of them opens
    for (const far of all)
      for (const x of [far.minX, far.maxX]) expect(readSharedView(new URLSearchParams(`at=${x.toFixed(1)},50.0,${far.minZ.toFixed(1)},0.000,0.000`))).not.toBeNull();
    expect(worldNamed('sf')).toBe('sanfrancisco');
    expect(worldNamed('lynbrook')).toBe('sanjose');
    expect(worldNamed('pittsburgh')).toBe('pittsburgh');
    expect(worldNamed('nowhere')).toBeNull();
  });

  it('know which chunks they have, and ask for the near ones first', () => {
    const w = open();
    for (const id of ['pittsburgh', 'sanjose', 'sanfrancisco']) {
      for (const key of have(id)) {
        const [i, j] = key.split('_').map(Number);
        expect(w[id].has(i, j), `${id}/${key}`).toBe(true);
      }
      expect(w[id].has(9999, 9999)).toBe(false);
    }
    // the campus's own rectangle is left to the campus
    expect(chunkKeyAt(0, 0)).toBeNull();
    expect(chunksNear(0, 0, 100)).toEqual([]);
    const near = chunksNear(-1400, 1500, 600);
    expect(near.length).toBeGreaterThan(8);
    expect(near[0]).toBe(`pittsburgh/${Math.floor(-1400 / 256)}_${Math.floor(1500 / 256)}`);
    expect(new Set(near).size).toBe(near.length);
    const s = w.sanjose.spawn!;
    expect(chunksNear(s.x, s.z, 300)[0]).toBe(chunkKeyAt(s.x, s.z));
    expect(chunkKeyAt(s.x, s.z)).toMatch(/^sanjose\//);
  });

  it('name places to go, each out there, the school first in San Jose', () => {
    const w = open();
    expect(w.sanjose.spawn?.n).toBe('Lynbrook High School');
    expect(w.sanjose.places[0].n).toBe('Lynbrook High School');
    expect(w.pittsburgh.places.map((p) => p.n)).toContain('Hot Metal Bridge');
    for (const world of Object.values(w))
      for (const p of world.places) {
        expect(regionAt(p.x, p.z)?.name, p.n).toBe(world.def.label);
        expect(p.x > CORE.minX && p.x < CORE.maxX && p.z > CORE.minZ && p.z < CORE.maxZ, p.n).toBe(false);
      }
  });

  it('have the ground coarsely everywhere, and exactly where a chunk is in', () => {
    const w = open();
    const s = w.sanjose.spawn!;
    const coarse = groundAt(s.x, s.z);
    expect(Number.isFinite(coarse)).toBe(true);
    const [chunk] = load(w.sanjose, [s.x - def('sanjose').dx, s.z, s.x - def('sanjose').dx, s.z]);
    const fine = groundAt(s.x, s.z);
    // (flat country: the two agree to a metre or two)
    expect(Math.abs(fine - coarse)).toBeLessThan(3);
    // while a chunk is being stood on or meshed, its own ground answers out to its apron:
    // a point on its edge is the same height from either side
    onChunk(chunk, () => expect(groundAt(chunk.x0 + chunk.size, chunk.z0 + 100)).toBeCloseTo(groundAt(chunk.x0 + chunk.size - 1e-6, chunk.z0 + 100), 3));
    unloadChunk(chunk.key);
    expect(groundAt(s.x, s.z)).toBe(coarse);
  });
});

describe('a chunk', () => {
  it("is solid while it's in and gone when it's let go", () => {
    const w = open();
    const s = w.sanjose.spawn!;
    // no campus building is anywhere near, and with no chunk in nothing is in the way
    for (const b of BUILDINGS) expect(Math.abs(b.centre[0] - s.x)).toBeGreaterThan(5000);
    expect(clearOfBuildings(s.x, s.z, 0.4, groundAt(s.x, s.z))).toBe(true);
    const [chunk] = load(w.sanjose, [s.x - def('sanjose').dx, s.z, s.x - def('sanjose').dx, s.z]);
    expect(chunk.buildings.length).toBeGreaterThan(5);
    // every one of them stands inside (or just over the edge of) its chunk, on the ground there
    for (const b of chunk.buildings) {
      expect(b.centre[0]).toBeGreaterThan(chunk.x0 - 1);
      expect(b.centre[0]).toBeLessThan(chunk.x0 + chunk.size + 1);
      expect(Math.abs(b.base - groundAt(b.centre[0], b.centre[1]))).toBeLessThan(3);
    }
    const blocked = chunk.buildings.find((b) => !clearOfBuildings(b.centre[0], b.centre[1], 0.4, groundAt(b.centre[0], b.centre[1])))!;
    expect(blocked).toBeDefined();
    unloadChunk(chunk.key);
    expect(outskirts.chunks.has(chunk.key)).toBe(false);
    expect(clearOfBuildings(blocked.centre[0], blocked.centre[1], 0.4, groundAt(blocked.centre[0], blocked.centre[1]))).toBe(true);
  });

  it('has houses under hipped roofs, in their own colours', () => {
    const w = open();
    const chunks = load(w.sanjose);
    const all = chunks.flatMap((c) => c.buildings);
    const houses = all.filter((b) => b.roofs.length);
    expect(houses.length / all.length).toBeGreaterThan(0.5);
    for (const b of houses.slice(0, 200)) {
      expect(b.style).toBe('stucco');
      expect(b.roofs[0].kind).toBe(1);
      expect(b.eave).toBeGreaterThanOrEqual(b.base + 2.4);
      expect(b.top).toBeGreaterThan(b.eave);
      // its roof sits over its walls
      expect(Math.hypot(b.roofs[0].cx - b.centre[0], b.roofs[0].cz - b.centre[1])).toBeLessThan(8);
    }
    expect(all.filter((b) => b.tint !== undefined).length / all.length).toBeGreaterThan(0.9);
    // Pittsburgh's houses are brick, as they are
    const brick = load(w.pittsburgh).flatMap((c) => c.buildings).filter((b) => b.roofs.length);
    expect(brick.length).toBeGreaterThan(50);
    for (const b of brick.slice(0, 50)) expect(b.style).toBe('house');
  });

  it('meshes from its own corner: ground, water, trees and steel', () => {
    const w = open();
    const wet = load(w.pittsburgh).find((c) => c.water !== null && c.cover.includes(COVER.canopy))!;
    expect(wet).toBeDefined();
    const ground = chunkTerrain(wet)!;
    const at = ground.getAttribute('position');
    // (every 16 m, and closer together where it eases into the campus's)
    expect(at.count).toBeGreaterThanOrEqual(17 * 17);
    onChunk(wet, () => {
      for (let k = 0; k < at.count; k++) {
        expect(at.getX(k)).toBeGreaterThanOrEqual(0);
        expect(at.getX(k)).toBeLessThanOrEqual(wet.size);
        // (and what's drawn is what's stood on; where it laps in under the campus's edge, a hair beneath it)
        const [x, z] = [wet.x0 + at.getX(k), wet.z0 + at.getZ(k)];
        const under = x > CORE.minX && x < CORE.maxX && z > CORE.minZ && z < CORE.maxZ;
        if (under) expect(Math.abs(at.getY(k) - groundAt(x, z))).toBeLessThan(0.05);
        else if (levelAt(x, z) !== null && groundAt(x, z) < wet.water! - 0.4) expect(at.getY(k)).toBeLessThan(groundAt(x, z) + 0.001);
        else expect(at.getY(k)).toBeCloseTo(groundAt(x, z), 3);
      }
    });
    const water = chunkWater(wet)!;
    const y = water.getAttribute('position');
    for (let k = 0; k < y.count; k++) expect(y.getY(k)).toBeCloseTo(wet.water!, 4);
    const trees = chunkTrees(wet);
    expect(trees.length).toBeGreaterThan(0);
    expect(chunkTrees(wet)).toEqual(trees);
    for (const t of trees) expect(t.x >= 0 && t.x <= wet.size && t.z >= 0 && t.z <= wet.size).toBe(true);
    const c = new THREE.Color('#808080');
    const picture = coverTexture(wet, { built: c, grass: c, wood: c, parking: c, bed: c });
    expect(picture.image.width).toBe(wet.n);
    expect(wet.ground).toMatch(new RegExp(`world-data/pittsburgh/ground/${wet.i}_${wet.j}\\.png$`));
    const span = [
      { ax: 1000, az: 0, bx: 1005, bz: 0, half: 6, ya: 10, yb: 10, bridge: true, road: true, at: 0 },
      { ax: 1005, az: 0, bx: 1010, bz: 0, half: 6, ya: 10, yb: 10, bridge: true, road: true, at: 5 },
    ];
    const steel = trussGeometry([span], [1000, 0])!;
    steel.computeBoundingBox();
    expect(steel.boundingBox!.max.y).toBeGreaterThan(18);
    expect(steel.boundingBox!.max.x).toBeLessThan(12);
    expect(trussGeometry([])).toBeNull();
  });
});

describe('on foot in Pittsburgh', () => {
  it('the ground runs from the campus down to the river without a cliff at the seam', () => {
    const w = open();
    load(w.pittsburgh, [-1100, 420, 420, 800]);
    for (const x of [-900, -600, -300, 0, 300]) {
      let last = groundAt(x, CORE.maxZ - 40);
      for (let z = CORE.maxZ - 40; z <= CORE.maxZ + 160; z += 0.5) {
        const h = groundAt(x, z);
        // (Panther Hollow is steep, but nothing a step can't take)
        expect(Math.abs(h - last), `x ${x}, z ${z}`).toBeLessThan(0.7);
        last = h;
      }
    }
    // and the river is down there: well below the campus
    const bank = w.pittsburgh.places.find((p) => /river/i.test(p.n))!;
    expect(groundAt(bank.x, bank.z)).toBeLessThan(groundAt(0, 0) - 30);
  });

  it('a truss bridge can be walked from one bank to the other', () => {
    const w = open();
    const chunks = load(w.pittsburgh, [-2100, 1100, -900, 2100]);
    const home = chunks.find((c) => c.trusses.some((t) => t[0]?.road))!;
    expect(home).toBeDefined();
    // its ramp, its level span and its other ramp are that chunk's bridge strips for the road, end to end
    const strips = home.strips.filter((s) => s.bridge && s.road && s.half === home.trusses.find((t) => t[0]?.road)![0].half);
    const line: [number, number][] = [[strips[0].ax, strips[0].az], ...strips.map((s): [number, number] => [s.bx, s.bz])];
    let [x, z] = line[0];
    let y = floorAt(x, z).y;
    let onDeck = 0;
    let highest = -Infinity;
    for (let i = 1; i < line.length; i++) {
      const [bx, bz] = line[i];
      // (strips of other bridges in the chunk aren't part of this walk)
      if (Math.hypot(bx - x, bz - z) > 8) break;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - x, bz - z) / 0.5));
      const [ax, az] = [x, z];
      for (let k = 1; k <= steps; k++) {
        x = ax + ((bx - ax) * k) / steps;
        z = az + ((bz - az) * k) / steps;
        const f = floorAt(x, z, y);
        expect(Math.abs(f.y - y), `a step of ${(f.y - y).toFixed(2)} m at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(0.7);
        y = f.y;
        if (f.deck) onDeck++;
        highest = Math.max(highest, y - groundAt(x, z));
        expect(clearOfBuildings(x, z, 0.4, y)).toBe(true);
      }
    }
    // most of the way was on the deck, high over the river's bed
    expect(onDeck).toBeGreaterThan(200);
    expect(highest).toBeGreaterThan(10);
  });
});

describe('weather of its own', () => {
  it('San Jose has no winter, whatever the campus is having, nor San Francisco', () => {
    expect(seasonIn('winter', 'bay')).not.toBe('winter');
    const w = open();
    const s = w.sanjose.spawn!;
    expect(regionAt(s.x, s.z)?.climate).toBe('mild');
    expect(regionAt(-1400, 1500)?.climate).toBeUndefined();
    expect(placeNear(w.sanjose.bounds.minX + 40, w.sanjose.bounds.minZ + 40)).toBe('San Jose');
    expect(seasonIn('winter', 'mild')).toBe('spring');
    expect(seasonIn('winter')).toBe('winter');
    for (const season of ['spring', 'summer', 'autumn'] as const) expect(seasonIn(season, 'mild')).toBe(season);
    expect(lightingFor('afternoon', seasonIn('winter', 'mild')).snow).toBe(0);
    expect(lightingFor('afternoon', 'winter').snow).toBeGreaterThan(0);
  });
});

describe('the fixtures', () => {
  it('are whole', () => {
    for (const d of WORLDS) {
      expect(existsSync(join(fixtures, d.id, 'manifest.json')), d.id).toBe(true);
      // (San Francisco's are three: Lombard Street's two and Pier 39's)
      expect(have(d.id).length).toBeGreaterThan(d.id === 'sanfrancisco' ? 2 : 10);
    }
  });

  it('knows whether there\'s ground drawn under a place out in a world', () => {
    // (nothing's known of any world yet: not that there is)
    expect(groundDrawn(-34000, 300)).toBe(false);
    const { sanfrancisco: w } = open();
    const { x, z } = w.spawn!;
    expect(groundDrawn(x, z)).toBe(false);
    outskirts.drawn.add(chunkKeyAt(x, z)!);
    expect(groundDrawn(x, z)).toBe(true);
    // (where no world has a chunk there's nothing to wait for)
    expect(groundDrawn(9e5, 9e5)).toBe(true);
    resetOutskirts();
    expect(outskirts.drawn.size).toBe(0);
  });
});
