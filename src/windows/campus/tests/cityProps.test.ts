import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { planChunk } from '../city';
import { rectRound } from '../cityGround';
import { PROPS, placeProps, propShapes } from '../cityProps';
import { WORLDS, chunkFromRaw, resetOutskirts, setWorlds, worldFromManifest, type Chunk } from '../outskirts';

const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');
const open = (id: string): Chunk[] => {
  const worlds = WORLDS.map((d) => worldFromManifest(JSON.parse(readFileSync(join(fixtures, d.id, 'manifest.json'), 'utf8')), d));
  setWorlds(worlds);
  const world = worlds.find((w) => w.def.id === id)!;
  return readdirSync(join(fixtures, id, 'chunks')).map((f) => chunkFromRaw(`${id}/${f.replace('.json', '')}`, JSON.parse(readFileSync(join(fixtures, id, 'chunks', f), 'utf8')), world));
};
const inRing = (x: number, z: number, ring: [number, number][]) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

afterEach(() => resetOutskirts());

describe('what stands about the city', () => {
  it('reads the pitches, pools, playgrounds and car parks round the school', () => {
    const chunks = open('sanjose');
    const kinds = new Set(chunks.flatMap((c) => c.features.map((f) => f.kind)));
    for (const k of ['pitch', 'track', 'pool', 'lot']) expect(kinds).toContain(k);
    const sports = new Set(chunks.flatMap((c) => c.features.map((f) => f.sport)));
    expect(sports).toContain('tennis');
    for (const f of chunks.flatMap((c) => c.features)) expect(f.ring.length).toBeGreaterThanOrEqual(3);
  });

  it('finds the rectangle round a court', () => {
    const r = rectRound([
      [0, 0],
      [20, 20],
      [10, 30],
      [-10, 10],
    ]);
    expect(r.len).toBeCloseTo(Math.hypot(20, 20));
    expect(r.wid).toBeCloseTo(Math.hypot(10, 10));
    expect(Math.abs(r.ux)).toBeCloseTo(Math.SQRT1_2);
    expect([r.x, r.z]).toEqual([expect.closeTo(5), expect.closeTo(15)]);
  });

  it('puts things in their own chunk, outside every wall, the same each time', () => {
    for (const id of ['sanjose', 'pittsburgh']) {
      const chunks = open(id);
      const west = id === 'sanjose';
      const total: Record<string, number> = {};
      for (const c of chunks) {
        const plan = planChunk(c.buildings, c.strips, west);
        const { props, trees } = placeProps(c, plan, west);
        expect(placeProps(c, plan, west)).toEqual({ props, trees });
        for (const kind of PROPS)
          for (const p of props[kind]) {
            total[kind] = (total[kind] ?? 0) + 1;
            expect(Number.isFinite(p.x + p.z + p.yaw + p.scale)).toBe(true);
            // (a goal stands at the end of a pitch whose middle is in the chunk)
            expect(p.x >= c.x0 - 70 && p.x < c.x0 + c.size + 70 && p.z >= c.z0 - 70 && p.z < c.z0 + c.size + 70).toBe(true);
            // (a car on a drive may be by the garage door, but never inside the house)
            expect(plan.some((q) => inRing(p.x, p.z, q.b.ring) && !q.b.holes.some((h) => inRing(p.x, p.z, h)) && q.b.bottom <= q.b.base + 0.5), `${id} ${kind} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBe(false);
          }
        for (const t of trees) {
          total.tree = (total.tree ?? 0) + 1;
          expect(plan.some((q) => inRing(t.x, t.z, q.b.ring))).toBe(false);
        }
      }
      expect(total.tree).toBeGreaterThan(50);
      expect(total.lamp).toBeGreaterThan(10);
      if (west) {
        // cars on drives and in the school's car parks, nets on its courts, palms on its streets
        expect(total.car).toBeGreaterThan(100);
        expect(total.net).toBeGreaterThan(2);
        expect(total.shrub).toBeGreaterThan(100);
        expect(total.palm).toBeGreaterThan(3);
      } else expect(total.palm ?? 0).toBe(0);
    }
  });

  it('plants nothing under a bridge, to come up through its deck, down a street or in a park', () => {
    let decks = 0;
    for (const id of ['sanjose', 'pittsburgh']) {
      const chunks = open(id);
      const bridges = chunks.flatMap((c) => c.strips.filter((s) => s.bridge));
      decks += bridges.length;
      for (const c of chunks)
        for (const t of [...placeProps(c, planChunk(c.buildings, c.strips, id === 'sanjose'), id === 'sanjose').trees])
          for (const s of bridges) {
            const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
            const k = Math.max(0, Math.min(1, ((t.x - s.ax) * dx + (t.z - s.az) * dz) / (dx * dx + dz * dz || 1)));
            expect(Math.hypot(s.ax + dx * k - t.x, s.az + dz * k - t.z), `${id} tree at ${t.x.toFixed(1)},${t.z.toFixed(1)}`).toBeGreaterThan(s.half + 1);
          }
    }
    expect(decks).toBeGreaterThan(20);
  });

  it('has a shape for each of them', () => {
    const shapes = propShapes();
    for (const kind of PROPS) {
      const g = shapes[kind];
      expect(g.getAttribute('position').count).toBeGreaterThan(10);
      expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
      expect(g.getAttribute('normal').count).toBe(g.getAttribute('position').count);
      g.computeBoundingBox();
      // standing on the ground, and no bigger than a tree
      expect(g.boundingBox!.min.y).toBeGreaterThan(-0.5);
      expect(g.boundingBox!.max.y).toBeLessThan(12);
      g.dispose();
    }
  });
});
