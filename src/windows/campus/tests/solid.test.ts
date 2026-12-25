import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import * as boats from '../bayBoats';
import { HEADROOM, awningTo, newSheets, raise } from '../bayCity';
import { carShapes } from '../bayCars';
import { cutFine } from '../crumple';
import { bayIcons } from '../bayIcons';
import { seaLion, things } from '../bayLife';
import { lid, type V2 } from '../bayMesh';
import { BAY_PROPS, bayShapes, drivenCars, standing, wallsOf } from '../bayProps';
import { inRoadway, streetsOf } from '../bayStreets';
import { inRing, planChunk } from '../city';
import { DogPack, SORTS } from '../dogs';
import { CAR_TYPES } from '../trafficSim';
import { WORLDS, chunkFromRaw, resetOutskirts, setWorlds, worldFromManifest } from '../outskirts';
import { chunkTrees, trussGeometry } from '../outskirtsGeometry';
import { groundAt } from '../world';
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
    // (and to drive: without their wheels, as long and as high as they're meant to be, on wheels that are under them)
    const sizes = CAR_TYPES.slice(0, 5).map((t) => ({ len: t.len, wid: t.wid, high: t.clear + t.bodyH + t.cabinH }));
    drivenCars(sizes).forEach((d, i) => {
      expect(seenInto(d.shape), `driven ${i}`).toBeLessThan(0.03);
      d.shape.computeBoundingBox();
      const { min, max } = d.shape.boundingBox!;
      expect(Math.abs(max.z - min.z - sizes[i].len)).toBeLessThan(i === 4 ? 0.4 : 0.001);
      expect(Math.abs(max.y - sizes[i].high)).toBeLessThan(i === 4 ? 0.1 : 0.001);
      expect(max.x - min.x).toBeLessThan(sizes[i].wid + 0.45);
      expect(d.wheels[0]).toBeGreaterThan(0.9);
      expect(d.wheels[1]).toBeLessThan(-0.9);
      expect(d.head).toBeLessThan(d.tail + 0.2);
      // cut up fine, to be dented: the very same car, still with no way in, and no piece of it so big it can't bend
      const fine = cutFine(d.shape, d.fine);
      expect(seenInto(fine), `driven ${i}, cut fine`).toBeLessThan(0.03);
      fine.computeBoundingBox();
      for (const k of ['min', 'max'] as const) expect(fine.boundingBox![k].distanceTo(d.shape.boundingBox![k])).toBeLessThan(0.03);
      const area = (g: THREE.BufferGeometry, paint: boolean) => {
        const [at, col] = [g.getAttribute('position'), g.getAttribute('color')];
        const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        let sum = 0;
        for (let t = 0; t < at.count; t += 3) {
          if (Math.min(col.getX(t), col.getY(t), col.getZ(t)) > 0.99 !== paint) continue;
          sum += b.fromBufferAttribute(at, t + 1).sub(a.fromBufferAttribute(at, t)).cross(c.fromBufferAttribute(at, t + 2).sub(a)).length() / 2;
        }
        return sum;
      };
      // (as much paint as it had, and as much glass and black)
      expect(area(fine, true) / area(d.shape, true)).toBeCloseTo(1, 3);
      expect(area(fine, false) / area(d.shape, false)).toBeCloseTo(1, 1);
      const at = fine.getAttribute('position');
      let longest = 0;
      for (let t = 0; t < at.count; t += 3) for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) longest = Math.max(longest, Math.hypot(at.getX(t + p) - at.getX(t + q), at.getY(t + p) - at.getY(t + q), at.getZ(t + p) - at.getZ(t + q)));
      expect(longest).toBeLessThan(d.fine * 1.8);
      expect(at.count / 3).toBeLessThan(9000);
    });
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

  it("nothing over a shop's pavement hangs down to where people's heads are", () => {
    // the full way down, not so far where the ground's high, and not at all where it's higher
    expect(awningTo(13.1, 10)).toBeCloseTo(12.46);
    expect(awningTo(13.1, 10.4)! - 0.22).toBeCloseTo(10.4 + HEADROOM);
    expect(awningTo(13.1, 11)).toBeNull();
    const own = bayIcons();
    let [hung, low] = [0, 0];
    for (const chunk of open()) {
      const walled = wallsOf(chunk.buildings);
      const by = (x: number, z: number, r: number) => walled(x, z) || Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).some((a) => walled(x + Math.cos(a) * r, z + Math.sin(a) * r));
      const clear = (x: number, z: number) => !by(x, z, 0.75);
      for (const p of planChunk(chunk.buildings, chunk.strips, true)) {
        if (!p.b.shops?.length) continue;
        const S = newSheets([chunk.x0, chunk.z0], false);
        raise({ S, near: true, tile: null }, p, own);
        const g = S.walls.geometry();
        if (!g) continue;
        const [at, index] = [g.getAttribute('position'), g.index];
        const n = index ? index.count : at.count;
        for (let t = 0; t < n; t += 3) {
          const over = [0, 1, 2].map((k) => {
            const i = index ? index.getX(t + k) : t + k;
            const [x, z] = [at.getX(i) + chunk.x0, at.getZ(i) + chunk.z0];
            return { x, z, h: at.getY(i) - groundAt(x, z) };
          });
          // (what comes down to the ground is stood on it, and gone round; what's further out than anything hangs is a flight of steps; and what's on the building's own roof isn't over the pavement)
          if (over.some((v) => v.h < 1 || !by(v.x, v.z, 1.5) || inRing(v.x, v.z, p.b.ring)) || !over.some((v) => clear(v.x, v.z))) continue;
          hung++;
          if (over.some((v) => clear(v.x, v.z) && v.h < 1.7)) low++;
        }
      }
    }
    expect(hung).toBeGreaterThan(200);
    expect(low).toBe(0);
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
