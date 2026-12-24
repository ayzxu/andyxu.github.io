import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import * as boats from '../bayBoats';
import { newSheets, raise } from '../bayCity';
import { carShapes } from '../bayCars';
import { bayIcons } from '../bayIcons';
import { seaLion, things } from '../bayLife';
import { lid, type V2 } from '../bayMesh';
import { BAY_PROPS, bayShapes, standing, wallsOf } from '../bayProps';
import { inRoadway, streetsOf } from '../bayStreets';
import { planChunk } from '../city';
import { DogPack, SORTS } from '../dogs';
import { WORLDS, chunkFromRaw, resetOutskirts, setWorlds, worldFromManifest } from '../outskirts';
import { chunkTrees, trussGeometry } from '../outskirtsGeometry';
import { BELOW, ROUND, seenInto } from './solid';

/* Nothing's drawn from behind, so a shape wound the wrong way, or missing a
   side, is one you can see into and out of the other end of. */
describe('things are solid', () => {
  it('the check itself knows a box from one with a side missing, and from one inside out', () => {
    const box = new THREE.BoxGeometry(2, 1, 4);
    expect(seenInto(box)).toBe(0);
    const open = box.clone();
    open.setIndex([...(box.index!.array as Uint16Array)].slice(6));
    expect(seenInto(open)).toBeGreaterThan(0.5);
    const inOut = box.clone();
    inOut.setIndex([...(box.index!.array as Uint16Array)].reverse());
    expect(seenInto(inOut)).toBeGreaterThan(0.5);
  });

  it('cars, cable cars, streetcars and everything along a street', () => {
    for (const [name, g] of Object.entries({ ...bayShapes(), ...carShapes() })) expect(seenInto(g), name).toBeLessThan(0.03);
  });

  it('boats, sea lions and what people hold', () => {
    const { sloop, dinghy, ferry, ship, crab, skiff, cruiser, kayak, cutter, board, wing } = boats;
    for (const [name, p] of Object.entries({ sloop: sloop(), moored: sloop(true), dinghy: dinghy(), ferry: ferry(), ship: ship(), crab: crab(), skiff: skiff(), cruiser: cruiser(), kayak: kayak(), cutter: cutter(), board: board(), wing: wing(), ...things(), ...seaLion() }))
      expect(seenInto(p.geometry()), name).toBeLessThan(0.03);
  });

  it('dogs, all of each', () => {
    SORTS.forEach((d, i) => expect(seenInto(d.build().geometry()), `dog ${i}`).toBeLessThan(0.03));
    const pack = new DogPack(new THREE.MeshBasicMaterial());
    pack.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) expect(seenInto(o.geometry)).toBeLessThan(0.03);
    });
    pack.dispose();
  });

  it('the steel over a bridge', () => {
    const strip = (at: number) => ({ road: true, half: 4, ax: at, az: 0, bx: at + 5, bz: 0, ya: 10, yb: 10 });
    const g = trussGeometry([[0, 5, 10, 15, 20, 25].map(strip)] as never)!;
    expect(seenInto(g, { thin: 0.05 })).toBeLessThan(0.03);
  });
});

const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds', 'sanfrancisco');
const open = () => {
  const def = WORLDS.find((d) => d.id === 'sanfrancisco')!;
  const world = worldFromManifest(JSON.parse(readFileSync(join(fixtures, 'manifest.json'), 'utf8')), def);
  setWorlds([world]);
  return readdirSync(join(fixtures, 'chunks')).map((f) => chunkFromRaw(`${def.id}/${f.replace('.json', '')}`, JSON.parse(readFileSync(join(fixtures, 'chunks', f), 'utf8')), world));
};
afterEach(() => resetOutskirts());

describe('San Francisco holds together', () => {
  it('every building is closed, seen from the street or from the air', () => {
    const own = bayIcons();
    for (const chunk of open())
      for (const p of planChunk(chunk.buildings, chunk.strips, true)) {
        if (p.b.kind === 'pier' || p.b.kind === 'rocks') continue;
        const S = newSheets([chunk.x0, chunk.z0], false);
        raise({ S, near: true, tile: null }, p, own);
        // (a landmark made by hand is drawn on its own)
        if (S.walls.empty) continue;
        // (it stands on the ground, which nobody sees under)
        for (const up of [true, false]) lid(S, p.b.ring, [], (p.b.bottom > p.b.base + 0.5 ? p.b.bottom : p.b.foot) + 0.02, up, 'smooth', [90, 90, 90]);
        expect(seenInto(S.walls.geometry()!, { across: 90, from: [...ROUND.slice(4), ...BELOW] }), `${chunk.key} ${p.kind} ${p.b.name ?? ''} at ${p.b.centre.map((v) => v.toFixed(0))}`).toBeLessThan(0.035);
      }
  });

  it('nothing in its streets stands in a wall, in the road or in anything else', () => {
    for (const chunk of open()) {
      const plan = planChunk(chunk.buildings, chunk.strips, true);
      const cuts: V2[] = [];
      const S = newSheets([chunk.x0, chunk.z0], false);
      for (const p of plan) raise({ S, near: true, tile: null, cuts }, p, bayIcons());
      const streets = streetsOf(chunk);
      const walled = wallsOf(chunk.buildings);
      const trees = chunkTrees(chunk).map((t) => ({ x: t.x + chunk.x0, z: t.z + chunk.z0 }));
      for (const t of trees) expect(walled(t.x, t.z)).toBe(false);
      const { stands } = standing(chunk, plan, streets, cuts, chunk.world.def.dx, chunk.world.def.dz, trees);
      const all = BAY_PROPS.flatMap((kind) => stands[kind].map((s) => ({ kind, ...s })));
      for (const [i, a] of all.entries()) {
        expect(walled(a.x, a.z), a.kind).toBe(false);
        const car = ['sedan', 'hatch', 'suv', 'van'].includes(a.kind);
        if (!car) expect(inRoadway(streets, a.x, a.z, -0.2), a.kind).toBe(false);
        for (const b of all.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.kind} and ${b.kind}`).toBeGreaterThan(0.25);
      }
    }
  });
});
