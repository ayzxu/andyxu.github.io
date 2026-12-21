import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cityGeometry, planChunk, type Planned } from '../city';
import { landmarks } from '../cityLandmarks';
import { WORLDS, chunkFromRaw, resetOutskirts, setWorlds, worldFromManifest, type Chunk, type Feature } from '../outskirts';
import { addBuildings, removeBuildings, type Building } from '../world';

const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');
const open = (id: string): Chunk[] => {
  const worlds = WORLDS.map((d) => worldFromManifest(JSON.parse(readFileSync(join(fixtures, d.id, 'manifest.json'), 'utf8')), d));
  setWorlds(worlds);
  const world = worlds.find((w) => w.def.id === id)!;
  return readdirSync(join(fixtures, id, 'chunks')).map((f) => chunkFromRaw(`${id}/${f.replace('.json', '')}`, JSON.parse(readFileSync(join(fixtures, id, 'chunks', f), 'utf8')), world));
};
const everywhere = () => true;
const count = (meshes: ReturnType<typeof cityGeometry>) => Object.values(meshes).reduce((a, g) => a + g.getAttribute('position').count, 0);
const sound = (meshes: ReturnType<typeof cityGeometry>) => {
  for (const g of Object.values(meshes)) {
    const pos = g.getAttribute('position');
    expect(pos.count % 3).toBe(0);
    for (const a of ['normal', 'uv', 'color', 'glow']) expect(g.getAttribute(a).count).toBe(pos.count);
    expect(Array.from(pos.array).every(Number.isFinite)).toBe(true);
    expect(Array.from(g.getAttribute('normal').array).every(Number.isFinite)).toBe(true);
  }
};
/** A building of our own making: a 60 m square (or a ring), `high` tall, called `name` */
const made = (name: string, high: number, hole = false): Planned[] => {
  const [b] = addBuildings([{ h: high, s: 'plain', k: 'office', n: name, p: [0, 0, 600, 0, 600, 600, 0, 600], q: hole ? [[200, 200, 200, 400, 400, 400, 400, 200]] : undefined }]);
  placed.push(b);
  return planChunk([b], [], true);
};

const placed: Building[] = [];
afterEach(() => {
  removeBuildings(placed.splice(0));
  resetOutskirts();
});

describe('the buildings everyone knows', () => {
  it('builds Lynbrook High School its own way: dark metal roofs over brick and glass', () => {
    const chunks = open('sanjose');
    const grounds = chunks.flatMap((c) => c.features).find((f) => f.kind === 'school' && f.name === 'Lynbrook High School');
    expect(grounds).toBeTruthy();
    let schools = 0;
    for (const c of chunks) {
      const plan = planChunk(c.buildings, c.strips, true).filter((p) => p.kind === 'school');
      if (!plan.length) continue;
      schools += plan.length;
      const own = cityGeometry(plan, [c.x0, c.z0], true, false, landmarks(c.features, everywhere, true));
      sound(own);
      // (the roofs are ribbed metal, the bases brick: city.ts builds a school with no brick in it)
      expect(own.metal && own.brick && own.ribbon).toBeTruthy();
      const plain = cityGeometry(plan, [c.x0, c.z0], true);
      expect(plain.brick).toBeUndefined();
    }
    expect(schools).toBeGreaterThan(10);
  });

  it('builds each named one from its outline, taller or rounder than a box', () => {
    for (const [name, high, hole] of [
      ['Apple Park', 30, true],
      ['SAP Center', 28, false],
      ['Janet Gray Hayes Rotunda', 33, false],
      ['Bank of Italy Building', 80, false],
      ['Winchester Mystery House', 10, true],
      ['U.S. Steel Tower', 256, false],
      ['One PPG Place', 166, false],
      ['Gulf Tower', 177, false],
      ['Koppers Tower', 145, false],
      ['Fifth Avenue Place', 188, false],
      ['Levi’s Stadium', 59, true],
    ] as [string, number, boolean][]) {
      const plan = made(name, high, hole);
      const own = cityGeometry(plan, [0, 0], true, false, landmarks([], everywhere, true));
      sound(own);
      const box = cityGeometry(made('Nobody', high, hole), [0, 0], true, false, landmarks([], everywhere, true));
      expect(count(own), name).not.toBe(count(box));
      // nothing far outside its own outline, nothing under the ground
      for (const g of Object.values(own)) {
        g.computeBoundingBox();
        expect(g.boundingBox!.min.x, name).toBeGreaterThan(-12);
        expect(g.boundingBox!.max.x, name).toBeLessThan(72);
        expect(g.boundingBox!.max.y, name).toBeLessThan(plan[0].b.base + high + 60);
      }
    }
  });

  it('gives a spire to a tower that has one', () => {
    const top = (name: string) => {
      const plan = made(name, 150);
      const own = cityGeometry(plan, [0, 0], false, false, landmarks([], everywhere, false));
      let y = -Infinity;
      for (const g of Object.values(own)) {
        g.computeBoundingBox();
        y = Math.max(y, g.boundingBox!.max.y);
      }
      return y - plan[0].b.base;
    };
    expect(top('Fifth Avenue Place')).toBeGreaterThan(190);
    expect(top('One PPG Place')).toBeGreaterThan(160);
    expect(top('U.S. Steel Tower')).toBeCloseTo(150, 0);
  });

  it('raises the stadiums the map only outlines, once each, with seats in their colours', () => {
    const ring: [number, number][] = [];
    for (let i = 0; i < 24; i++) ring.push([Math.cos((i / 24) * Math.PI * 2) * 110, Math.sin((i / 24) * Math.PI * 2) * 90]);
    const ground: Feature = { kind: 'stadium', name: 'Acrisure Stadium', ring };
    const here = cityGeometry([], [0, 0], false, false, landmarks([ground], everywhere, false));
    sound(here);
    expect(here.siding).toBeTruthy();
    const col = here.siding!.getAttribute('color').array;
    // yellow: more red and green than blue
    expect(col[0]).toBeGreaterThan(col[2] * 2);
    here.siding!.computeBoundingBox();
    expect(here.siding!.boundingBox!.max.y).toBeGreaterThan(20);
    // a chunk its middle isn't in leaves it to the one it is
    expect(count(cityGeometry([], [0, 0], false, false, landmarks([ground], () => false, false)))).toBe(0);
    // a school's field, called a stadium on the map, gets no stands
    expect(count(cityGeometry([], [0, 0], false, false, landmarks([{ ...ground, name: 'Some High School Field' }], everywhere, false)))).toBe(0);
  });
});
