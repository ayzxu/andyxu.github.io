import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WORLDS, chunkFromRaw, resetOutskirts, setWorlds, worldFromManifest, type Chunk, type World } from '../outskirts';
import { floorAt, groundAt, standAt, type Strip } from '../world';
import { planChunk } from '../city';
import { chunkTerrain } from '../outskirtsGeometry';
import { newSheets, raise } from '../bayCity';
import { bayIcons } from '../bayIcons';
import { drawn, pavements, streetsOf } from '../bayStreets';
import { berthsAt, edges, hullOf, inside, type Berth } from '../bayBerths';
import { COURSES, fixOf } from '../bayBoats';
import { CAR_LINES, carAt } from '../bayCars';
import { COURTS, newRally, stepRally } from '../bayCourts';
import { bayLight, fogAt, hazeToward } from '../bayAir';
import { streetLights } from '../bayLamps';
import { SHOP_KINDS, layOut, shareOut } from '../bayShops';
import { BAY_PROPS, standing, type BayProp, type Stand } from '../bayProps';
import { seaAt } from '../baySea';
import * as THREE from 'three';
import { WATER_LABEL, getCampusGraphics, lightingFor } from '../graphics';

const fixtures = join(process.cwd(), 'src', 'windows', 'campus', 'tests', 'fixtures', 'worlds');
const DX = 32768;
const open = (): { world: World; chunks: Chunk[] } => {
  setWorlds(WORLDS.map((d) => worldFromManifest(JSON.parse(readFileSync(join(fixtures, d.id, 'manifest.json'), 'utf8')), d)));
  const def = WORLDS.find((d) => d.id === 'sanfrancisco')!;
  const world = worldFromManifest(JSON.parse(readFileSync(join(fixtures, def.id, 'manifest.json'), 'utf8')), def);
  setWorlds([world]);
  const dir = join(fixtures, def.id, 'chunks');
  return { world, chunks: readdirSync(dir).map((f) => chunkFromRaw(`${def.id}/${f.replace('.json', '')}`, JSON.parse(readFileSync(join(dir, f), 'utf8')), world)) };
};

afterEach(() => resetOutskirts());

describe('San Francisco', () => {
  it('is on the sea, with its landmarks, its far hills and everything mapped', () => {
    const { world } = open();
    expect(world.sea).toBeCloseTo(1, 1);
    expect(world.everyTree).toBe(true);
    expect(world.beyond.horizon).not.toBeNull();
    expect(world.beyond.town!.count.length).toBe(world.beyond.grid.cols * world.beyond.grid.rows);
    expect(world.places.map((p) => p.n)).toEqual(expect.arrayContaining(['Golden Gate Bridge', 'Lombard Street', 'Pier 39', 'Oracle Park']));
    // its hills are where they are: Twin Peaks well over 250 m, the Marina a few metres
    const peak = world.places.find((p) => p.n === 'Twin Peaks')!;
    expect(groundAt(peak.x, peak.z)).toBeGreaterThan(200);
  });

  it('keeps you up to your chest in the bay, and on your feet ashore', () => {
    const { world, chunks } = open();
    // (off the end of Pier 39's docks, and well out past them)
    const c = chunks.find((c) => c.key.endsWith('2_-14'))!;
    for (const [x, z] of [[c.x0 + 40, c.z0 + 20], [2400 - DX, -5200], [-9000 - DX, 0]]) {
      expect(groundAt(x, z)).toBeLessThan(world.sea!);
      expect(standAt(x, z).y).toBeLessThan(world.sea! - 0.6);
      expect(standAt(x, z).y).toBeGreaterThan(world.sea! - 1.3);
    }
    const s = world.spawn!;
    expect(standAt(s.x, s.z).y).toBeGreaterThan(20);
  });

  it('ties boats up at most of Pier 39\'s fingers, and none of them through a dock', () => {
    const { world, chunks } = open();
    const docks = chunks.find((k) => k.key.endsWith('2_-14'))!.buildings.filter((b) => b.kind === 'pier');
    const wet = (x: number, z: number) => groundAt(x, z) < world.sea! - 0.6 && !docks.some((d) => inside(d.ring, x, z));
    const boats: Berth[] = [];
    for (const d of docks) if (d.top - world.sea! < 3.4) boats.push(...berthsAt(d, wet, false, boats));
    // (a finger has a boat beside it, or its neighbour's; a few slips are empty, and the short floats are the sea lions')
    const fingers = docks.filter((d) => {
      const sides: number[] = [];
      edges(d, (_x, _z, _ux, _uz, _nx, _nz, len) => sides.push(len));
      return d.ring.length === 4 && Math.max(...sides) > 8 && Math.max(...sides) < 24;
    });
    const used = fingers.filter((d) => boats.some((b) => Math.hypot(b.x - d.centre[0], b.z - d.centre[1]) < 5));
    expect(fingers.length).toBeGreaterThan(10);
    expect(used.length / fingers.length).toBeGreaterThan(0.6);
    for (const b of boats) {
      expect(hullOf(b).every(([x, z]) => wet(x, z))).toBe(true);
      expect(boats.every((o) => o === b || Math.hypot(o.x - b.x, o.z - b.z) >= 3.6)).toBe(true);
    }
  });

  it('draws one pavement along a street, not the map\'s over its own', () => {
    const street = { road: true, half: 4, kerb: 3.4, ax: 0, az: 0, bx: 40, bz: 0, ya: 0, yb: 0, bridge: false, at: 0, rail: 0 } as Strip;
    const walk = (ax: number, az: number, bx: number, bz: number) => ({ ...street, road: false, half: 1, kerb: undefined, ax, az, bx, bz }) as Strip;
    const [beside, across, away] = [walk(2, 5.8, 30, 5.8), walk(20, 5, 20, 30), walk(2, 14, 30, 14)];
    const kept = drawn([street, beside, across, away]);
    expect(kept).toContain(across);
    expect(kept).toContain(away);
    expect(kept).not.toContain(beside);
  });

  it('gives each shop its own windows, in order along the wall', () => {
    // three shops on six bays: each at its own door, spread into what's empty beside it
    expect(shareOut([2, 14, 25], 6, 4.6)).toEqual([0, 0, -1, 1, 1, 2]);
    // more shops than bays: as many as fit
    expect(shareOut([1, 2, 3, 4], 2, 3)).toEqual([0, 1]);
    // one on a long wall doesn't take all of it
    expect(shareOut([10], 8, 4.6).filter((i) => i === 0)).toHaveLength(2);
    expect(shareOut([], 3, 4)).toEqual([-1, -1, -1]);
  });

  it('writes real names over real doors, and nothing where nobody\'s known', () => {
    const { chunks } = open();
    let [written, known] = [0, 0];
    for (const c of chunks) {
      const names = new Set(c.buildings.flatMap((b) => (b.shops ?? []).map((s) => s.name)));
      known += names.size;
      for (const b of c.buildings)
        for (const s of b.shops ?? []) {
          expect(SHOP_KINDS[s.kind]).toBeDefined();
          // (its door's on one of the building's walls)
          let near = Infinity;
          edges(b, (x, z, ux, uz, _nx, _nz, len) => {
            const d = Math.max(0, Math.min(len, (s.x - x) * ux + (s.z - z) * uz));
            near = Math.min(near, Math.hypot(x + ux * d - s.x, z + uz * d - s.z));
          });
          expect(near).toBeLessThan(0.5);
        }
      const S = newSheets([c.x0, c.z0], false);
      for (const p of planChunk(c.buildings, c.strips, true)) raise({ S, near: true, tile: null }, p, bayIcons());
      for (const s of S.signs) expect(names.has(s.words)).toBe(true);
      written += new Set(S.signs.map((s) => s.words)).size;
      const { cells, high } = layOut(S.signs, 52, 1024);
      for (const q of cells.values()) expect(q.x + q.w <= 1024 && q.y + q.h <= high).toBe(true);
    }
    expect(known).toBeGreaterThan(3);
    expect(written).toBeGreaterThan(known * 0.5);
  });

  it('draws no seabed near enough the top for a wave to bare it, and all of the shore', () => {
    const { world, chunks } = open();
    const c = chunks.find((k) => k.key.endsWith('2_-14'))!;
    const pos = chunkTerrain(c)!.getAttribute('position');
    let [ashore, wet] = [0, 0];
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = [pos.getX(i) + c.x0, pos.getY(i), pos.getZ(i) + c.z0];
      if (y > world.sea! + 0.5) ashore++;
      // (off the shore, that is: at the water's edge it slopes)
      const open = [-24, 0, 24].every((i) => [-24, 0, 24].every((j) => groundAt(x + i, z + j) < world.sea! - 0.8));
      if (open) wet++;
      if (open) expect(y).toBeLessThan(world.sea! - 3);
      // (it's only as drawn: you stand where you did)
      expect(standAt(x, z).y).toBeGreaterThan(world.sea! - 1.3);
    }
    expect(ashore).toBeGreaterThan(5);
    expect(wet).toBeGreaterThan(20);
  });

  it('has the haze gold toward the evening sun and dim with your back to it', () => {
    const l = bayLight(lightingFor('golden', 'summer'), 'golden');
    // (high enough to reach into the streets)
    expect(l.light.y).toBeGreaterThan(0.2);
    const look = (x: number, z: number) => {
      const camera = new THREE.PerspectiveCamera();
      camera.lookAt(x, 0, z);
      camera.updateMatrixWorld();
      const fog = l.fog.clone();
      hazeToward(fog, camera, l.skySun);
      return fog;
    };
    const [west, east] = [look(l.skySun.x, l.skySun.z), look(-l.skySun.x, -l.skySun.z)];
    expect(west.r).toBeCloseTo(l.fog.r, 3);
    expect(east.r).toBeLessThan(west.r * 0.4);
    // (and bluer)
    expect(east.b / east.r).toBeGreaterThan(west.b / west.r);
  });

  it('lights a lamp over the road, and a pool under it that lies on the hill', () => {
    const { chunks } = open();
    const c = chunks.find((k) => /_-10$/.test(k.key))!;
    const { stands } = standing(c, planChunk(c.buildings, c.strips, false), streetsOf(c), [], c.world.def.dx, c.world.def.dz);
    const lamps = (['lamp', 'gold', 'dragon'] as const).reduce((n, k) => n + stands[k].length, 0);
    expect(lamps).toBeGreaterThan(20);
    // (Russian Hill: some of its streets climb one in four)
    expect(Math.max(...stands.lamp.map((s) => Math.abs(s.grade ?? 0)))).toBeGreaterThan(0.15);
    const material = new THREE.MeshBasicMaterial();
    const lights = streetLights(stands, [c.x0, c.z0], material, material)!;
    const pools = lights.things[0] as THREE.InstancedMesh;
    expect(pools.count).toBe(lamps);
    // up the street from a lamp and down it, its pool keeps to the ground
    const m = new THREE.Matrix4();
    const off: number[] = [];
    for (let i = 0; i < pools.count; i++) {
      pools.getMatrixAt(i, m);
      for (const along of [-0.4, 0.4]) {
        const p = new THREE.Vector3(0, 0, along).applyMatrix4(m);
        off.push(Math.abs(p.y - floorAt(p.x + c.x0, p.z + c.z0).y));
      }
    }
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(0.35);
    const none = Object.fromEntries(BAY_PROPS.map((k) => [k, []])) as unknown as Record<BayProp, Stand[]>;
    expect(streetLights(none, [0, 0], material, material)).toBeNull();
  });

  it('builds a chunk from the ground up, every wall where its house is', () => {
    const { chunks } = open();
    const lombard = chunks.filter((c) => /_-10$/.test(c.key));
    expect(lombard).toHaveLength(2);
    const icons = bayIcons();
    for (const near of [true, false])
      for (const c of lombard) {
        const S = newSheets([c.x0, c.z0], false);
        const ctx = { S, near, tile: null };
        const plan = planChunk(c.buildings, c.strips, true);
        for (const p of plan) raise(ctx, p, icons);
        pavements(S, c, streetsOf(c), near);
        icons.about(ctx, c);
        expect(plan.length).toBeGreaterThan(60);
        for (const sheet of [S.walls, S.kit]) {
          expect(sheet.triangles, `${c.key} ${near}`).toBeGreaterThan(200);
          const g = sheet.geometry()!;
          const at = g.getAttribute('position').array;
          for (let i = 0; i < at.length; i += 3) {
            if (!(at[i] > -60 && at[i] < 316 && at[i + 2] > -60 && at[i + 2] < 316 && at[i + 1] > -20 && at[i + 1] < 220)) throw new Error(`${c.key}: a corner at ${at[i]}, ${at[i + 1]}, ${at[i + 2]}`);
          }
          g.dispose();
        }
      }
  });

  it('keeps your feet on its steepest streets', () => {
    const { chunks } = open();
    let steep = 0;
    for (const c of chunks)
      for (const s of c.strips) {
        const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
        if (!s.road || s.bridge || len < 3 || Math.abs(s.yb - s.ya) / len < 0.14) continue;
        const [x, z] = [(s.ax + s.bx) / 2, (s.az + s.bz) / 2];
        // (another street, or the pavement of one, may cross it a little higher)
        if (c.strips.some((o) => o !== s && Math.hypot((o.ax + o.bx) / 2 - x, (o.az + o.bz) / 2 - z) < o.half + 9 && Math.abs((o.bx - o.ax) * (s.bz - s.az) - (o.bz - o.az) * (s.bx - s.ax)) > 0.3 * len * Math.hypot(o.bx - o.ax, o.bz - o.az))) continue;
        steep++;
        expect(Math.abs(floorAt(x, z).y - (s.ya + s.yb) / 2)).toBeLessThan(0.3);
      }
    expect(steep).toBeGreaterThan(20);
  });

  it("winds Lombard's crooked block down one lane, in brick", () => {
    const { chunks } = open();
    const narrow = chunks.flatMap((c) => c.strips).filter((s) => s.road && s.one && !s.bridge && Math.abs(s.half - 2.3) < 0.01);
    const lanes = narrow.filter((s) => s.az < -2000);
    expect(lanes.length).toBeGreaterThan(20);
    for (const s of lanes) {
      expect(s.ax + DX).toBeGreaterThan(-40);
      expect(s.ax + DX).toBeLessThan(125);
    }
    // (the asphalt leaves it alone, and no other lane, however narrow)
    expect(drawn(lanes)).toHaveLength(0);
    const others = narrow.filter((s) => s.az >= -2000);
    expect(others.length).toBeGreaterThan(0);
    expect(drawn(others)).toHaveLength(others.length);
  });

  it("floats Pier 39's docks on the water, for the sea lions", () => {
    const { world, chunks } = open();
    const docks = chunks.flatMap((c) => c.buildings).filter((b) => b.kind === 'pier' && Math.abs(b.top - world.sea! - 0.55) < 0.01);
    expect(docks.filter((b) => Math.hypot(b.centre[0] + DX - 681, b.centre[1] + 3464) < 48).length).toBeGreaterThan(8);
  });
});

describe('on the water', () => {
  it('no boat runs aground, or jumps', () => {
    const { bounds } = open().world;
    const fix = { x: 0, z: 0, yaw: 0, speed: 0, turn: 0 };
    COURSES.forEach((course, i) => {
      let last: [number, number] | null = null;
      for (let t = 0; t < 5400; t += 3) {
        fixOf(course, t, fix);
        const mapped = fix.x - DX > bounds.minX && fix.z > bounds.minZ;
        if (mapped && groundAt(fix.x - DX, fix.z) > 0.6) throw new Error(`${i} ${course.kind} aground at ${fix.x}, ${fix.z}`);
        if (last && Math.hypot(fix.x - last[0], fix.z - last[1]) > 3 * 20) throw new Error(`${i} ${course.kind} jumps at ${t}`);
        last = [fix.x, fix.z];
      }
    });
  });

  it('the ocean runs higher than the bay', () => {
    const most = (x: number) => Math.max(...Array.from({ length: 400 }, (_, i) => Math.abs(seaAt(x - DX + i * 3, -1000, i * 0.7, -DX))));
    expect(most(-8600)).toBeGreaterThan(most(2600) * 2);
    expect(most(2600)).toBeLessThan(0.6);
  });

  it('has a setting of its own', () => {
    expect(Object.keys(WATER_LABEL)).toEqual(['simple', 'waves', 'reflections', 'physics']);
    expect(WATER_LABEL[getCampusGraphics().water]).toBeTruthy();
    expect(getCampusGraphics().seaFog).toBe(true);
  });

  it('the fog comes in from the ocean, and stays low', () => {
    const at = (x: number, y: number, z: number) => fogAt(x - DX, y, z, 100, 'morning', -DX);
    expect(at(-8800, 10, 0)).toBeGreaterThan(at(1500, 10, -800));
    expect(at(-8800, 600, 0)).toBe(0);
  });
});

describe('the cable cars', () => {
  it('stay on their lines, at a cable\'s pace, ring as they set off and never spin round', () => {
    const at = { x: 0, z: 0, yaw: 0, speed: 0, off: false };
    CAR_LINES.forEach((line, n) => {
      let bells = 0;
      let was: typeof at | null = null;
      for (let t = 0; t < 1500; t += 0.1) {
        carAt(line, 0, t, at);
        if (was) {
          expect(Math.hypot(at.x - was.x, at.z - was.z)).toBeLessThan(0.1 * 9);
          let turn = at.yaw - was.yaw;
          turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
          // (California Street's have an end at both ends: they just go back the other way)
          if (n) expect(Math.abs(turn)).toBeLessThan(0.14);
          if (at.off && !was.off) bells++;
        }
        was = { ...at };
      }
      expect(bells).toBeGreaterThan(3);
    });
  });
});

describe('a game on the courts', () => {
  for (const sport of ['pickleball', 'tennis'] as const)
    it(`of ${sport}: rallies, points, and everybody stays about the court`, () => {
      const g = newRally(sport, 7);
      const c = COURTS[sport];
      expect(c).toBeTruthy();
      let [hits, longest, points] = [0, 0, 0];
      let score = '0,0';
      for (let t = 0; t < 600; t += 1 / 30) {
        stepRally(g, 1 / 30);
        hits += g.heard.filter((h) => h.kind === 'hit').length;
        longest = Math.max(longest, g.shots);
        if (`${g.score}` !== score) points++;
        score = `${g.score}`;
        if (![g.ball.u, g.ball.v, g.ball.h].every(Number.isFinite) || g.ball.h < -0.2 || g.ball.h > 14) throw new Error(`the ball at ${g.ball.u}, ${g.ball.v}, ${g.ball.h}`);
      }
      expect(hits).toBeGreaterThan(100);
      expect(longest).toBeGreaterThan(4);
      expect(points).toBeGreaterThan(10);
    });
});
