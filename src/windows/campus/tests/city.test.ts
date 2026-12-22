import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CITY_MATERIALS, KIT, KIT_SIZE, cityGeometry, floorsOf, kindOf, planChunk, roofColour } from '../city';
import { WORLDS, chunkFromRaw, resetOutskirts, setWorlds, worldFromManifest, type Chunk, type World } from '../outskirts';

const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');
const manifestOf = (id: string) => JSON.parse(readFileSync(join(fixtures, id, 'manifest.json'), 'utf8'));
const open = (id: string): { world: World; chunks: Chunk[] } => {
  const worlds = WORLDS.map((d) => worldFromManifest(manifestOf(d.id), d));
  setWorlds(worlds);
  const world = worlds.find((w) => w.def.id === id)!;
  const chunks = readdirSync(join(fixtures, id, 'chunks')).map((f) => {
    return chunkFromRaw(`${id}/${f.replace('.json', '')}`, JSON.parse(readFileSync(join(fixtures, id, 'chunks', f), 'utf8')), world);
  });
  return { world, chunks };
};

afterEach(() => resetOutskirts());

describe('the city, building by building', () => {
  it('knows what each building is', () => {
    const { chunks } = open('sanjose');
    const kinds = new Map<string, number>();
    for (const c of chunks) for (const b of c.buildings) kinds.set(kindOf(b), (kinds.get(kindOf(b)) ?? 0) + 1);
    // a suburb round a school: mostly houses, and the school's own buildings
    expect(kinds.get('home')!).toBeGreaterThan(200);
    expect(kinds.get('school')!).toBeGreaterThan(5);
    // (a single-storey Californian school, not a block of offices)
    const school = chunks.flatMap((c) => c.buildings).filter((b) => kindOf(b) === 'school');
    const heights = school.map((b) => b.top - b.base).sort((a, b) => a - b);
    expect(heights[heights.length >> 1]).toBeLessThan(9);
  });

  it('guesses, for a building the map says nothing about', () => {
    const { chunks } = open('pittsburgh');
    const b = chunks.flatMap((c) => c.buildings).find((b) => b.roofs.length)!;
    expect(kindOf({ ...b, kind: undefined })).toBe('home');
    expect(kindOf({ ...b, kind: undefined, roofs: [], top: b.base + 60 })).toBe('tower');
  });

  it('faces houses to their street and gives western ones a garage and a drive', () => {
    const { chunks } = open('sanjose');
    let homes = 0;
    let fronted = 0;
    let garages = 0;
    let drives = 0;
    for (const c of chunks) {
      for (const p of planChunk(c.buildings, c.strips, true)) {
        if (p.kind !== 'home') continue;
        homes++;
        if (p.front >= 0) fronted++;
        if (p.garage) {
          garages++;
          // on its front wall, and within it
          expect(p.garage.edge).toBe(p.front);
          const [ax, az] = p.b.ring[p.front];
          const [bx, bz] = p.b.ring[(p.front + 1) % p.b.ring.length];
          const len = Math.hypot(bx - ax, bz - az);
          expect(p.garage.at - p.garage.wide / 2).toBeGreaterThan(0);
          expect(p.garage.at + p.garage.wide / 2).toBeLessThan(len);
        }
        if (p.drive) {
          drives++;
          expect(p.drive.length).toBe(4);
          expect(p.drive.flat().every(Number.isFinite)).toBe(true);
        }
      }
    }
    expect(fronted / homes).toBeGreaterThan(0.9);
    expect(garages / homes).toBeGreaterThan(0.4);
    expect(drives / garages).toBeGreaterThan(0.5);
    // out east there are none
    const east = open('pittsburgh');
    expect(east.chunks.flatMap((c) => planChunk(c.buildings, c.strips, false)).some((p) => p.garage)).toBe(false);
  });

  it('cuts a wall into whole floors', () => {
    expect(floorsOf(4, 4.3, 3.6)).toEqual({ ground: 4, upper: 0 });
    const tall = floorsOf(40, 5, 3.9);
    expect(tall.upper).toBe(9);
    expect(tall.ground + tall.upper * ((40 - tall.ground) / tall.upper)).toBeCloseTo(40);
    expect(tall.ground).toBeGreaterThan(4);
  });

  it('meshes every chunk into whole triangles in its own materials', () => {
    for (const id of ['sanjose', 'pittsburgh']) {
      const { world, chunks } = open(id);
      let triangles = 0;
      for (const c of chunks) {
        const meshes = cityGeometry(planChunk(c.buildings, c.strips, !!world.def.west), [c.x0, c.z0], !!world.def.west);
        for (const [name, g] of Object.entries(meshes)) {
          expect(CITY_MATERIALS).toContain(name);
          const pos = g.getAttribute('position');
          expect(pos.count % 3).toBe(0);
          for (const a of ['normal', 'uv', 'color', 'glow']) expect(g.getAttribute(a).count).toBe(pos.count);
          expect(Array.from(pos.array).every(Number.isFinite)).toBe(true);
          expect(Array.from(g.getAttribute('uv').array).every(Number.isFinite)).toBe(true);
          // measured from the chunk's corner: nothing far off it
          g.computeBoundingBox();
          expect(g.boundingBox!.min.x).toBeGreaterThan(-120);
          expect(g.boundingBox!.max.x).toBeLessThan(c.size + 120);
          triangles += pos.count / 3;
          g.dispose();
        }
        if (c.buildings.some((b) => kindOf(b) === 'home')) expect(meshes.kit && meshes.shingle).toBeTruthy();
      }
      expect(triangles).toBeGreaterThan(1000);
    }
  });

  it('gives the same building the same look every time, and its neighbour another', () => {
    const { chunks } = open('sanjose');
    const c = chunks.find((c) => c.buildings.length > 20)!;
    const once = cityGeometry(planChunk(c.buildings, c.strips, true), [c.x0, c.z0], true);
    const again = cityGeometry(planChunk(c.buildings, c.strips, true), [c.x0, c.z0], true);
    expect(Array.from(once.plaster!.getAttribute('color').array)).toEqual(Array.from(again.plaster!.getAttribute('color').array));
    const seeds = new Set(planChunk(c.buildings, c.strips, true).map((p) => p.seed));
    expect(seeds.size).toBeGreaterThan(c.buildings.length * 0.95);
    // the 1-bit look: greys only
    const mono = cityGeometry(planChunk(c.buildings, c.strips, true), [c.x0, c.z0], true, true);
    const col = mono.plaster!.getAttribute('color').array;
    for (let i = 0; i < col.length; i += 3) expect(col[i] === col[i + 1] && col[i + 1] === col[i + 2]).toBe(true);
  });

  it('keeps the kit inside its atlas and roofs out of the green', () => {
    for (const k of Object.values(KIT)) expect(k.x >= 0 && k.y >= 0 && k.x + k.w <= KIT_SIZE && k.y + k.h <= KIT_SIZE).toBe(true);
    const parts = Object.values(KIT);
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++) {
        const [a, b] = [parts[i], parts[j]];
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
    // an olive cast from the air comes out a grey roof, a terracotta one stays warm
    const [r, g, b] = roofColour(0x6b7a55, 1, true);
    expect(g).toBeLessThanOrEqual(r * 1.05);
    const [r2, , b2] = roofColour(0xa8553a, 1, true);
    expect(r2).toBeGreaterThan(b2 * 1.4);
    expect(b).toBeGreaterThan(0);
  });

  it('hands low flat roofs over to the aerial photograph, by where they lie in it, and keeps tall ones', () => {
    const { chunks } = open('sanjose');
    const c = chunks.find((c) => c.buildings.length > 20 && c.aerial)!;
    expect(c.aerial).toMatchObject({ size: 512 });
    // the tile is the 2 × 2 chunks this one is among
    expect(c.x0).toBeGreaterThanOrEqual(c.aerial!.x0);
    expect(c.x0 + c.size).toBeLessThanOrEqual(c.aerial!.x0 + c.aerial!.size);
    expect(c.aerial!.url).toMatch(/world-data\/sanjose\/aerial\/-?\d+_-?\d+\.jpg$/);
    const plan = planChunk(c.buildings, c.strips, true);
    const plain = cityGeometry(plan, [c.x0, c.z0], true);
    const photo = cityGeometry(plan, [c.x0, c.z0], true, false, undefined, { ...c.aerial!, under: 14 });
    expect(plain.roof).toBeUndefined();
    expect(photo.roof).toBeTruthy();
    // every roof vertex's place in the picture is inside it (or, for a house
    // that straddles the tile's edge, just over: the picture's edge is held there)
    const uv = Array.from(photo.roof!.getAttribute('uv').array);
    expect(uv.every((v) => v > -0.15 && v < 1.15)).toBe(true);
    expect(uv.filter((v) => v >= 0 && v <= 1).length / uv.length).toBeGreaterThan(0.9);
    // the flat roofs went to it and the shingles stayed (a slope is a smear in the photograph); nothing was lost
    const count = (m: typeof plain) => Object.values(m).reduce((a, g) => a + g.getAttribute('position').count, 0);
    expect(count(photo)).toBe(count(plain));
    expect(photo.shingle!.getAttribute('position').count).toBe(plain.shingle!.getAttribute('position').count);
    expect(photo.flat?.getAttribute('position').count ?? 0).toBeLessThan(plain.flat!.getAttribute('position').count);
    // nothing under 14 m: no photographed roofs at all
    expect(cityGeometry(plan, [c.x0, c.z0], true, false, undefined, { ...c.aerial!, under: 0 }).roof).toBeUndefined();
    // and the 1-bit look keeps its greys
    expect(cityGeometry(plan, [c.x0, c.z0], true, true, undefined, { ...c.aerial!, under: 14 }).roof).toBeUndefined();
  });
});
