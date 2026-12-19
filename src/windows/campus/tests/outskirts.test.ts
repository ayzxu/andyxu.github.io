import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CORE, addBuildings, addPaths, clearOfBuildings, floorAt, groundAt, isFree, setOuterGround } from '../world';
import { COVER, WORLD_ID, chunksNear, outerGroundFrom, outskirts, resetOutskirts, type Manifest } from '../outskirts';
import { chunkTerrain, chunkTrees, chunkWater, trussGeometry } from '../outskirtsGeometry';
import * as THREE from 'three';

const dir = join(process.cwd(), 'public', 'worlds', WORLD_ID);
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const chunkFile = (key: string) => JSON.parse(readFileSync(join(dir, 'chunks', `${key}.json`), 'utf8'));

afterEach(() => resetOutskirts());

/** The region's ground: a slope of 1 in 10 to the south, a few metres off
    the campus's own where the two meet */
const slope = (x: number, z: number) => groundAt(0, CORE.maxZ) + 4 + (z - CORE.maxZ) / 10 + x * 0;
const grid = { cols: 64, rows: 64, x0: -3200, z0: -3200, cell: 100 };
const heights = Float32Array.from({ length: grid.cols * grid.rows }, (_, i) => slope(0, grid.z0 + Math.floor(i / grid.cols) * grid.cell));

describe('the ground beyond the campus', () => {
  it("is the campus's own at its edge, the region's further out, and never jumps between", () => {
    const outer = outerGroundFrom(grid, heights, CORE, groundAt);
    const x = 0;
    expect(outer(x, CORE.maxZ)).toBeCloseTo(groundAt(x, CORE.maxZ), 5);
    expect(outer(x, CORE.maxZ + 400)).toBeCloseTo(slope(x, CORE.maxZ + 400), 3);
    let last = outer(x, CORE.maxZ);
    for (let d = 1; d <= 200; d++) {
      const h = outer(x, CORE.maxZ + d);
      expect(Math.abs(h - last)).toBeLessThan(0.5);
      last = h;
    }
  });

  it('opens the world past the campus only once there is ground there', () => {
    const [x, z] = [(CORE.minX + CORE.maxX) / 2, CORE.maxZ + 300];
    expect(clearOfBuildings(x, z, 0.4, groundAt(x, z))).toBe(false);
    setOuterGround(outerGroundFrom(grid, heights, CORE, groundAt), { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 });
    expect(groundAt(x, z)).toBeCloseTo(slope(x, z), 3);
    expect(clearOfBuildings(x, z, 0.4, groundAt(x, z))).toBe(true);
    // the campus's own ground is untouched
    const inside = groundAt(0, 0);
    setOuterGround(null);
    expect(groundAt(0, 0)).toBe(inside);
    expect(clearOfBuildings(x, z, 0.4, groundAt(x, z))).toBe(false);
  });

  it('makes a chunk’s buildings solid and its roads walkable', () => {
    setOuterGround(outerGroundFrom(grid, heights, CORE, groundAt), { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 });
    const [x, z] = [CORE.minX - 500, CORE.maxZ + 500];
    const dm = (v: number) => Math.round(v * 10);
    expect(isFree(x, z)).toBe(true);
    const [b] = addBuildings([{ h: 9, s: 'house', p: [dm(x - 5), dm(z - 5), dm(x - 5), dm(z + 5), dm(x + 5), dm(z + 5), dm(x + 5), dm(z - 5)] }]);
    expect(isFree(x, z)).toBe(false);
    // stood on the lowest ground under its walls
    expect(b.base).toBeCloseTo(slope(x, z - 5), 0);
    expect(b.top).toBeCloseTo(b.base + 9, 5);
    const [strips] = addPaths([{ k: 'road', w: 8, p: [dm(x + 30), dm(z - 40), dm(x + 30), dm(z + 40)] }]);
    expect(strips.length).toBeGreaterThan(10);
    expect(floorAt(x + 30, z).y).toBeGreaterThan(groundAt(x + 30, z));
  });
});

describe(`the built world (${WORLD_ID})`, () => {
  it('meets the campus where the campus ends', () => {
    expect(manifest.exclude).not.toBeNull();
    for (const k of ['minX', 'minZ', 'maxX', 'maxZ'] as const) expect(Math.abs(manifest.exclude[k] - CORE[k])).toBeLessThan(10);
    expect(manifest.bounds.maxZ).toBeGreaterThan(CORE.maxZ + 1000);
  });

  it('has a file for every chunk it lists, each with a whole grid of land cover', () => {
    const files = readdirSync(join(dir, 'chunks')).map((f) => f.replace('.json', '')).sort();
    expect(files).toEqual([...manifest.chunks].sort());
    const n = manifest.chunk / manifest.coverCell;
    let wet = 0;
    for (const key of manifest.chunks) {
      const c = chunkFile(key);
      let cells = 0;
      for (let i = 1; i < c.c.length; i += 2) cells += c.c[i];
      expect(cells, key).toBe(n * n);
      if (c.wl !== undefined) wet++;
    }
    expect(wet).toBeGreaterThan(5);
  });

  it('has the river, and a truss bridge standing clear of it', () => {
    const spans: { y: number[]; key: string }[] = [];
    for (const key of manifest.chunks) for (const p of chunkFile(key).p ?? []) if (p.b && p.t) spans.push({ y: p.y, key });
    expect(spans.length).toBeGreaterThan(0);
    for (const s of spans) {
      const water = chunkFile(s.key).wl;
      expect(water).toBeLessThan(0);
      expect(s.y[0]).toBe(s.y[1]);
      expect(s.y[0] - water).toBeGreaterThan(8);
    }
  });

  it('names places to go that are out there', () => {
    expect(manifest.places.length).toBeGreaterThan(0);
    for (const p of manifest.places) {
      expect(p.x >= manifest.bounds.minX && p.x <= manifest.bounds.maxX && p.z >= manifest.bounds.minZ && p.z <= manifest.bounds.maxZ, p.n).toBe(true);
      expect(p.x > CORE.minX && p.x < CORE.maxX && p.z > CORE.minZ && p.z < CORE.maxZ, p.n).toBe(false);
    }
  });
});

describe('chunks', () => {
  const asManifest = (): Manifest => ({ ...manifest, chunks: new Set<string>(manifest.chunks) });

  it('are asked for nearest first, within reach', () => {
    outskirts.manifest = asManifest();
    expect(chunksNear(0, 0, 100)).toEqual([]);
    const near = chunksNear(-1400, 1500, 600);
    expect(near.length).toBeGreaterThan(8);
    expect(near[0]).toBe(`${Math.floor(-1400 / manifest.chunk)}_${Math.floor(1500 / manifest.chunk)}`);
    expect(new Set(near).size).toBe(near.length);
  });

  it('mesh into ground, water, trees and steel', () => {
    const key = [...manifest.chunks].find((k: string) => chunkFile(k).wl !== undefined && (chunkFile(k).c as number[]).some((v, i) => i % 2 === 0 && v === COVER.wood))!;
    const raw = chunkFile(key);
    const [i, j] = key.split('_').map(Number);
    const n = manifest.chunk / manifest.coverCell;
    const cover = new Uint8Array(n * n);
    let at = 0;
    for (let k = 0; k < raw.c.length; k += 2) {
      cover.fill(raw.c[k], at, at + raw.c[k + 1]);
      at += raw.c[k + 1];
    }
    const chunk = { key, x0: i * manifest.chunk, z0: j * manifest.chunk, size: manifest.chunk, cover, n, water: raw.wl as number, buildings: [], strips: [], trusses: [], trees: [] };
    const c = new THREE.Color();
    const ground = chunkTerrain(chunk, manifest.bounds, { built: c, grass: c, wood: c, parking: c, bed: c })!;
    expect(ground.getIndex()!.count % 6).toBe(0);
    expect(ground.getAttribute('position').count).toBe((n / 2 + 1) ** 2);
    const water = chunkWater(chunk)!;
    const y = water.getAttribute('position');
    for (let k = 0; k < y.count; k++) expect(y.getY(k)).toBe(raw.wl);
    const trees = chunkTrees(chunk);
    expect(trees.length).toBeGreaterThan(0);
    expect(chunkTrees(chunk)).toEqual(trees);
    const span = [{ ax: 0, az: 0, bx: 5, bz: 0, half: 6, ya: 10, yb: 10, bridge: true, road: true, at: 0 }, { ax: 5, az: 0, bx: 10, bz: 0, half: 6, ya: 10, yb: 10, bridge: true, road: true, at: 5 }];
    const steel = trussGeometry([span])!;
    steel.computeBoundingBox();
    expect(steel.boundingBox!.max.y).toBeGreaterThan(18);
    expect(trussGeometry([])).toBeNull();
  });
});
