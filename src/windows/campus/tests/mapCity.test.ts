/// <reference types="node" />
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { cityMap, fileOf, namesOf, pointsOf, rankOf, squaresIn, type RawCityMap } from '../mapCity';
import { WORLDS, resetOutskirts, setWorlds, worldFromManifest, type RawChunk } from '../outskirts';
import { filed } from '../mapPaint';

const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');
const jsonOf = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = (id: string) => worldFromManifest(jsonOf(join(fixtures, id, 'manifest.json')), WORLDS.find((w) => w.id === id)!);
const [id, dir] = ['sanfrancisco', mkdtempSync(join(tmpdir(), 'map-'))];
const chunks = readdirSync(join(fixtures, id, 'chunks'));
let map: RawCityMap;

beforeAll(() => {
  cpSync(join(fixtures, id), dir, { recursive: true });
  execFileSync(process.execPath, [join(process.cwd(), 'tools', 'world', 'build-map.mjs'), dir], { stdio: 'pipe' });
  map = jsonOf(join(dir, 'map.json'));
}, 60000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => {
  resetOutskirts();
  vi.unstubAllGlobals();
});

/** How far it is from a point to a line of them */
const off = (x: number, z: number, pts: [number, number][]) => {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [[ax, az], [bx, bz]] = [pts[i], pts[i + 1]];
    const d2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / d2));
    best = Math.min(best, Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z));
  }
  return best;
};

describe('a city drawn small, by the builder', () => {
  it('has every road that is in it, where it is, and a picture the size of the city', () => {
    const lines = Object.values(map.roads).flat().map((l) => pointsOf(l, map.step, 0, 0));
    let roads = 0;
    for (const file of chunks.slice(0, 12)) {
      const [i, j] = file.replace('.json', '').split('_').map(Number);
      for (const p of (jsonOf(join(fixtures, id, 'chunks', file)) as RawChunk).p ?? []) {
        if (p.k !== 'road' || p.p.length < 4 || Math.hypot(p.p[2] - p.p[0], p.p[3] - p.p[1]) < 30) continue;
        roads++;
        const [x, z] = [(p.p[0] + p.p[2]) / 20 + i * 256, (p.p[1] + p.p[3]) / 20 + j * 256];
        expect(Math.min(...lines.map((l) => off(x, z, l))), `${file} ${x},${z}`).toBeLessThan(1.7);
      }
    }
    expect(roads).toBeGreaterThan(20);
    const { grid } = jsonOf(join(fixtures, id, 'manifest.json'));
    expect(map.picture).toMatchObject({ x0: grid.i0 * 256, z0: grid.j0 * 256, w: grid.cols * 32, h: grid.rows * 32, cell: 8 });
    const png = readFileSync(join(dir, 'map.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([map.picture.w, map.picture.h]);
    expect(existsSync(join(dir, 'map.png'))).toBe(true);
  });

  it('says how much each matters, the most the least of them, and files each near where it is', () => {
    const all = Object.entries(map.roads).flatMap(([key, ls]) => ls.map((l) => ({ key, l })));
    const long = [0, 0, 0, 0];
    for (const { key, l } of all) {
      expect([0, 1, 2, 3]).toContain(l[0]);
      const pts = pointsOf(l, map.step, 0, 0);
      const len = pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
      long[l[0]] += len;
      const [i, j] = key.split('_').map(Number);
      expect(off((i + 0.5) * 2048, (j + 0.5) * 2048, pts)).toBeLessThan(1500);
    }
    expect(long[0]).toBeLessThan((long[0] + long[1] + long[2] + long[3]) * 0.25);
    expect([4, 8, 11, 20].map(rankOf)).toEqual([3, 2, 1, 0]);
  });

  it('names only parks and schools, the biggest from the furthest out', () => {
    const raw: RawCityMap = { ...map, names: [[0, 'A Big Park', 100, 200, 900], [1, 'A School', 5, 6, 60]] };
    const [park, school] = namesOf(raw, 1000, 0);
    expect(park).toMatchObject({ n: 'A Big Park', x: 1100, z: 200, kind: 'green' });
    expect(school.kind).toBe('hall');
    expect(park.from).toBeLessThan(school.from);
    for (const [kind] of map.names) expect([0, 1]).toContain(kind);
  });
});

describe('the map anywhere, not only where you are', () => {
  it('knows every square of a city in view, with none of it loaded, the middle first', () => {
    const w = world(id);
    setWorlds([w]);
    const { dx, dz } = w.def;
    const view = { minX: dx - 600, maxX: dx + 700, minZ: dz - 500, maxZ: dz + 500 };
    const squares = squaresIn(view);
    for (let x = view.minX + 10; x < view.maxX; x += 90)
      for (let z = view.minZ + 10; z < view.maxZ; z += 90) {
        const inside = squares.some((q) => x >= q.x0 && x <= q.x0 + q.size && z >= q.z0 && z <= q.z0 + q.size);
        expect(inside, `${x - dx},${z - dz}`).toBe(w.has(Math.floor((x - dx) / 256), Math.floor((z - dz) / 256)));
      }
    const far = squares.map((q) => Math.hypot(q.x0 + 128 - dx - 50, q.z0 + 128 - dz));
    expect(far).toEqual(far.slice().sort((a, b) => a - b));
  });

  it('reads one from its file: its ground, streets and buildings, where they go', () => {
    const w = world(id);
    const file = chunks.map((f) => ({ f, raw: jsonOf(join(fixtures, id, 'chunks', f)) as RawChunk })).find(({ raw }) => (raw.b?.length ?? 0) > 5 && (raw.p?.length ?? 0) > 2)!;
    const [i, j] = file.f.replace('.json', '').split('_').map(Number);
    const at = { x0: i * 256 + w.def.dx, z0: j * 256 + w.def.dz, size: 256 };
    const q = filed(file.raw, at, 64);
    expect(q.cover.length).toBe(64 * 64);
    expect(q.buildings.length).toBe(file.raw.b!.length);
    for (const [x, z] of q.lines.flatMap((l) => l.pts)) {
      expect(x).toBeGreaterThan(at.x0 - 1);
      expect(x).toBeLessThan(at.x0 + 257);
      expect(z).toBeGreaterThan(at.z0 - 1);
      expect(z).toBeLessThan(at.z0 + 257);
    }
  });

  it('asks for a few files at a time, once each, and says when one comes', async () => {
    const w = world(id);
    setWorlds([w]);
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ c: [0, 4096], b: [], p: [] }) });
    });
    const squares = squaresIn({ minX: w.def.dx - 900, maxX: w.def.dx + 900, minZ: w.def.dz - 900, maxZ: w.def.dz + 900 });
    let came = 0;
    for (let k = 0; k < 3; k++) for (const q of squares) expect(fileOf(q, () => came++)).toBeNull();
    expect(asked.length).toBeGreaterThan(2);
    expect(asked.length).toBeLessThanOrEqual(8);
    expect(new Set(asked).size).toBe(asked.length);
    await vi.waitFor(() => expect(came).toBe(asked.length));
    expect(fileOf(squares[0], () => {})).not.toBeNull();
  });

  it('says a city has none when it has none, so it is shown from the air as before', async () => {
    const w = world('pittsburgh');
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: false, status: 404 }));
    vi.stubGlobal('Image', class { onerror?: () => void; set src(_: string) { setTimeout(() => this.onerror?.(), 0); } });
    const told = vi.fn();
    expect(cityMap(w, told)).toBeNull();
    await vi.waitFor(() => expect(told).toHaveBeenCalledOnce());
    expect(cityMap(w, told)).toBe('none');
  });
});
