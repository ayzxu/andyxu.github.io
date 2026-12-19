import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILDINGS, CORE, addBuildings, addPaths, clearOfBuildings, floorAt, groundAt, isFree, placeNear, regionAt, setOuterGround } from '../world';
import { COVER, WORLDS, chunkFromRaw, chunksNear, outerGroundFrom, outskirts, resetOutskirts, setWorlds, worldFromManifest } from '../outskirts';
import { chunkTerrain, chunkTrees, chunkWater, trussGeometry } from '../outskirtsGeometry';
import * as THREE from 'three';
import { BOUND } from '../onlineProtocol';
import { lightingFor, seasonIn } from '../graphics';

const WORLD_ID = 'pittsburgh';
const worldDir = (id: string) => join(process.cwd(), 'public', 'worlds', id);
const readManifest = (id: string) => JSON.parse(readFileSync(join(worldDir(id), 'manifest.json'), 'utf8'));
const readChunk = (id: string, key: string) => JSON.parse(readFileSync(join(worldDir(id), 'chunks', `${key}.json`), 'utf8'));
const def = (id: string) => WORLDS.find((w) => w.id === id)!;
const dir = worldDir(WORLD_ID);
const manifest = readManifest(WORLD_ID);
const chunkFile = (key: string) => readChunk(WORLD_ID, key);
/** The world round the campus, as it's loaded */
const pittsburgh = () => worldFromManifest(manifest, def(WORLD_ID));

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
    setOuterGround(outerGroundFrom(grid, heights, CORE, groundAt), [{ minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }]);
    expect(groundAt(x, z)).toBeCloseTo(slope(x, z), 3);
    expect(clearOfBuildings(x, z, 0.4, groundAt(x, z))).toBe(true);
    // the campus's own ground is untouched
    const inside = groundAt(0, 0);
    setOuterGround(null);
    expect(groundAt(0, 0)).toBe(inside);
    expect(clearOfBuildings(x, z, 0.4, groundAt(x, z))).toBe(false);
  });

  it('makes a chunk’s buildings solid and its roads walkable', () => {
    setOuterGround(outerGroundFrom(grid, heights, CORE, groundAt), [{ minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }]);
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
  it('are asked for nearest first, within reach', () => {
    setWorlds([pittsburgh()]);
    expect(chunksNear(0, 0, 100)).toEqual([]);
    const near = chunksNear(-1400, 1500, 600);
    expect(near.length).toBeGreaterThan(8);
    expect(near[0]).toBe(`${WORLD_ID}/${Math.floor(-1400 / manifest.chunk)}_${Math.floor(1500 / manifest.chunk)}`);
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
    const chunk = { key, x0: i * manifest.chunk, z0: j * manifest.chunk, size: manifest.chunk, region: manifest.bounds, cover, n, water: raw.wl as number, buildings: [], strips: [], trusses: [], trees: [], photo: null };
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

describe('on foot, out to the river', () => {
  /** The real world round the campus, with the chunks round a point in */
  const open = (x: number, z: number, rings = 1) => {
    const world = pittsburgh();
    setWorlds([world]);
    const [ci, cj] = [Math.floor(x / manifest.chunk), Math.floor(z / manifest.chunk)];
    for (let i = ci - rings; i <= ci + rings; i++)
      for (let j = cj - rings; j <= cj + rings; j++) {
        const key = `${i}_${j}`;
        if (manifest.chunks.includes(key) && !outskirts.chunks.has(key)) outskirts.chunks.set(key, chunkFromRaw(`${WORLD_ID}/${key}`, chunkFile(key), world));
      }
  };

  it('the ground runs from the campus down to the water without a cliff at the seam', () => {
    setWorlds([pittsburgh()]);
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
    const bank = manifest.places.find((p: { n: string }) => /river/i.test(p.n));
    expect(groundAt(bank.x, bank.z)).toBeLessThan(groundAt(0, 0) - 30);
  });

  it('a truss bridge can be walked from one bank to the other', () => {
    const key = [...manifest.chunks].find((k: string) => (chunkFile(k).p ?? []).some((p: { t?: number; k: string }) => p.t && p.k === 'road'))!;
    const spans = (chunkFile(key).p as { b?: number; k: string; n?: string; p: number[]; t?: number }[]).filter((p) => p.b && p.k === 'road');
    const name = spans.find((p) => p.t)!.n;
    // its ramp, its level span and its other ramp, end to end
    const line: [number, number][] = [];
    for (const p of spans.filter((q) => q.n === name)) for (let i = 0; i < p.p.length; i += 2) line.push([p.p[i] / 10, p.p[i + 1] / 10]);
    open(line[0][0], line[0][1], 2);
    // a little of the road before it and after it
    const extend = (a: [number, number], b: [number, number], by: number): [number, number] => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [a[0] + ((a[0] - b[0]) / l) * by, a[1] + ((a[1] - b[1]) / l) * by];
    };
    const route = [extend(line[0], line[1], 15), ...line, extend(line[line.length - 1], line[line.length - 2], 15)];
    let [x, z] = route[0];
    let y = floorAt(x, z).y;
    let onDeck = 0;
    let highest = -Infinity;
    let worst = 0;
    for (let i = 1; i < route.length; i++) {
      const [bx, bz] = route[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - x, bz - z) / 0.5));
      const [ax, az] = [x, z];
      for (let k = 1; k <= steps; k++) {
        x = ax + ((bx - ax) * k) / steps;
        z = az + ((bz - az) * k) / steps;
        const f = floorAt(x, z, y);
        // on the bridge and at its two ends nothing is more than a step; the
        // streets it lands on are steep, and feet simply follow them
        const onBridge = i > 1 && i < route.length - 1;
        if (onBridge) worst = Math.max(worst, Math.abs(f.y - y));
        expect(Math.abs(f.y - y), `a step of ${(f.y - y).toFixed(2)} m at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(onBridge ? 0.7 : 1.5);
        y = f.y;
        if (f.deck) onDeck++;
        highest = Math.max(highest, y - groundAt(x, z));
        expect(clearOfBuildings(x, z, 0.4, y)).toBe(true);
      }
    }
    // most of the way was on the deck, high over the river's bed
    expect(onDeck).toBeGreaterThan(200);
    expect(highest).toBeGreaterThan(10);
    expect(worst).toBeLessThan(0.7);
  });
});

describe('a world of its own (lynbrook)', () => {
  const id = 'lynbrook';
  const raw = readManifest(id);
  const both = () => {
    const worlds = [pittsburgh(), worldFromManifest(raw, def(id))];
    setWorlds(worlds);
    return worlds[1];
  };

  it('is set down well clear of the campus and of what lies round it, on whole chunks', () => {
    const w = both();
    expect(Math.abs(def(id).dx % raw.chunk)).toBe(0);
    expect(Math.abs(def(id).dz % raw.chunk)).toBe(0);
    const round = pittsburgh().bounds;
    // further off than the haze and the camera reach (3.2 km), edge to nearest edge
    const gap = Math.hypot(Math.max(0, round.minX - w.bounds.maxX, w.bounds.minX - round.maxX), Math.max(0, round.minZ - w.bounds.maxZ, w.bounds.minZ - round.maxZ));
    expect(gap).toBeGreaterThan(3300);
    // and inside what the online room will carry, so nobody there is shown at its edge
    for (const v of Object.values(w.bounds)) expect(Math.abs(v)).toBeLessThan(BOUND);
  });

  it('has a file for every chunk, and the school to go to first', () => {
    const files = readdirSync(join(worldDir(id), 'chunks')).map((f) => f.replace('.json', '')).sort();
    expect(files).toEqual([...raw.chunks].sort());
    const w = both();
    expect(w.places[0].n).toBe('Lynbrook High School');
    expect(w.spawn?.n).toBe('Lynbrook High School');
    for (const p of w.places) expect(regionAt(p.x, p.z)?.name, p.n).toBe('Lynbrook, San Jose');
    expect(placeNear(w.bounds.minX + 40, w.bounds.minZ + 40)).toBe('Lynbrook, San Jose');
  });

  it('can be stood on, with only its own buildings in the way', () => {
    const w = both();
    const { x, z } = w.spawn!;
    // no campus building reaches it, and with its chunk not yet in, nothing does
    for (const b of BUILDINGS) expect(Math.hypot(Math.max(0, w.bounds.minX - b.box[2]), Math.max(0, b.box[1] - w.bounds.maxZ))).toBeGreaterThan(3000);
    const y = groundAt(x, z);
    expect(Number.isFinite(y)).toBe(true);
    expect(clearOfBuildings(x, z, 0.4, y)).toBe(true);
    // the same spot in its own frame is open ground near the campus's frame too: nothing was filed there
    const key = `${Math.floor((x - def(id).dx) / raw.chunk)}_${Math.floor((z - def(id).dz) / raw.chunk)}`;
    const chunk = chunkFromRaw(`${id}/${key}`, readChunk(id, key), w);
    expect(chunk.buildings.length).toBeGreaterThan(0);
    // every one of them stands in the world's own place, and they're solid
    for (const b of chunk.buildings) expect(b.centre[1]).toBeLessThan(w.bounds.maxZ + 60);
    expect(chunk.buildings.some((b) => !clearOfBuildings(b.centre[0], b.centre[1], 0.4, groundAt(b.centre[0], b.centre[1])))).toBe(true);
    // its trees are there, on its ground
    const trees = chunkTrees(chunk);
    expect(trees.length).toBeGreaterThan(10);
    for (const t of trees.slice(0, 20)) expect(Math.abs(t.z - z)).toBeLessThan(600);
  });

  it('has an aerial photo for every chunk, and houses under hipped roofs', () => {
    const photos = readdirSync(join(worldDir(id), 'ground')).map((f) => f.replace('.jpg', '')).sort();
    expect(photos).toEqual([...raw.chunks].sort());
    let houses = 0;
    let all = 0;
    for (const key of raw.chunks) {
      const c = readChunk(id, key);
      expect(c.ph, key).toBe(1);
      for (const b of c.b ?? []) {
        all++;
        if (!b.r) continue;
        houses++;
        // one hipped wing: its eaves a storey up at least, its ridge above them and at the building's top
        expect(b.s).toBe('stucco');
        expect(b.r.length).toBe(1);
        expect(b.r[0].length).toBe(11);
        expect(b.r[0][0]).toBe(1);
        expect(b.e).toBeGreaterThanOrEqual(2.4);
        expect(b.r[0][10] / 10).toBeGreaterThan(b.e);
        expect(b.h).toBeCloseTo(b.r[0][10] / 10, 5);
      }
    }
    expect(houses / all).toBeGreaterThan(0.6);
    // the world round the campus has neither, and is drawn as it was
    expect(readManifest(WORLD_ID).credit).not.toMatch(/imagery/i);
    expect(raw.credit).toMatch(/NAIP/);
    // a house's roof moves with its walls when the world is set down
    const w = both();
    const key = raw.chunks.find((k: string) => (readChunk(id, k).b ?? []).some((b: { r?: number[][] }) => b.r))!;
    const chunk = chunkFromRaw(`${id}/${key}`, readChunk(id, key), w);
    expect(chunk.photo).toMatch(new RegExp(`worlds/${id}/ground/${key}\\.jpg$`));
    const roofed = chunk.buildings.find((b) => b.roofs.length)!;
    expect(Math.hypot(roofed.roofs[0].cx - roofed.centre[0], roofed.roofs[0].cz - roofed.centre[1])).toBeLessThan(6);
    expect(roofed.eave).toBeLessThan(roofed.top);
  });

  it('has its own weather: no winter there, whatever the campus is having', () => {
    const w = both();
    expect(regionAt(w.spawn!.x, w.spawn!.z)?.climate).toBe('mild');
    expect(regionAt(-1400, 1500)?.climate).toBeUndefined();
    expect(seasonIn('winter', 'mild')).toBe('spring');
    expect(seasonIn('winter')).toBe('winter');
    for (const season of ['spring', 'summer', 'autumn'] as const) expect(seasonIn(season, 'mild')).toBe(season);
    // and so no snow settles there
    expect(lightingFor('afternoon', seasonIn('winter', 'mild')).snow).toBe(0);
    expect(lightingFor('afternoon', 'winter').snow).toBeGreaterThan(0);
  });

  it('closes again with the rest', () => {
    const w = both();
    resetOutskirts();
    expect(clearOfBuildings(w.spawn!.x, w.spawn!.z, 0.4, 0)).toBe(false);
    expect(regionAt(w.spawn!.x, w.spawn!.z)).toBeNull();
  });
});
