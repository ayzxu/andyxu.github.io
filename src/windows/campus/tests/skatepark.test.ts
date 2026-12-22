import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { initialRide, stepRide, type RideInput, type RideState } from '../drive';
import { BENCHES, TOWERS } from '../venues';
import { lifeSpots } from '../campusLife';
import { PITCHES, BUILDINGS, LAMPS, ROUTE_LINES, TREES, floorAt, groundAt, isFree, onGrass, placeNear, terrainGeometry } from '../world';
import { ACTIVITIES } from '../activities';
import {
  BOWL, BOXES, EAST, EDGES, FLAT_RAIL, FUNBOX, HANDRAIL, LOW_LEDGE, MANUAL_PAD, PARK, PARK_ARRIVE, PARK_BENCHES, PARK_LIGHTS, PARK_NAME, PLAZA, RAILS, SPINE_W, WEST,
  bowlRim, inPark, newSurf, parkTop, parkU, parkV, parkX, parkZ, surf,
} from '../skatepark';
import { parkConcrete } from '../skateparkMesh';
import { CHAIN_TIME, TRICKS, initialSkate, skateLine } from '../skate';
import { RUN_TIME, freshRun, startRun, stepRun } from '../skateRun';
import { deckPose, deckTurn, newDeck, feelOf, poseSkater } from '../skatePose';
import { followBoard, makeSkateLook } from '../skateLook';
import { buildRunner } from '../runner';
import { SKATE_HIPS, specFor } from '../vehicle';

const spec = specFor({ body: 'skate', wheels: 'standard', paint: 'cmu' });
const idle: RideInput = { throttle: 0, brake: 0, steer: 0, drift: false };
const go: RideInput = { ...idle, throttle: 1 };
const s = newSurf();

/** On a board at (u, v) in the park, going (du, dv) at `speed` */
function board(u: number, v: number, du: number, dv: number, speed: number): RideState {
  const x = parkX(u, v);
  const z = parkZ(u, v);
  const dx = du * PARK.ux - dv * PARK.uz;
  const dz = du * PARK.uz + dv * PARK.ux;
  const r = initialRide(x, z, Math.atan2(-dx, -dz));
  r.y = floorAt(x, z).y;
  r.speed = speed;
  return r;
}
const at = (r: RideState) => ({ u: parkU(r.x, r.z), v: parkV(r.x, r.z), y: r.y - PARK.y });

/** Ride for `T` seconds; `see` looks at it every frame (true: enough) */
function ride(r: RideState, input: (t: number) => RideInput, T: number, see: (t: number) => boolean | void = () => {}, dt = 1 / 60) {
  for (let t = 0; t < T; t += dt) {
    stepRide(r, spec, input(t), dt);
    if (see(t)) return;
  }
}

describe('the skate park, where it is', () => {
  it('stands on ground of its own: no building, path, pitch, tree or lamp on it, and level all round', () => {
    const spots: [number, number][] = [];
    for (let u = -PARK.hu; u <= PARK.hu; u += 1.5) for (let v = -PARK.hv; v <= PARK.hv; v += 1.5) spots.push([parkX(u, v), parkZ(u, v)]);
    for (const [x, z] of [...TREES, ...LAMPS]) expect(inPark(x, z, 1)).toBe(false);
    for (const b of BUILDINGS) for (const [x, z] of b.ring) expect(inPark(x, z, 1)).toBe(false);
    for (const p of PITCHES) expect(inPark(p.x, p.z, Math.min(p.len, p.wid) / 2)).toBe(false);
    // (but for the walk that comes to it: the last of that is the way in)
    const wayIn = ROUTE_LINES.filter((l) => l.pts.some(([x, z]) => inPark(x, z, 0.1)));
    expect(wayIn).toHaveLength(1);
    for (const line of ROUTE_LINES)
      for (let i = 1; i < line.pts.length - (line === wayIn[0] ? 1 : 0); i++) {
        const [a, b] = [line.pts[i - 1], line.pts[i]];
        const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
        for (let k = 0; k <= n; k++) if (inPark(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, line.half + 0.5)) expect.fail(`a path through it at ${a}`);
      }
    for (const [x, z] of spots) {
      // (never standing proud of its own slab, nor grass growing through it)
      expect(groundAt(x, z)).toBeLessThan(PARK.y - 0.01);
      expect(onGrass(x, z)).toBe(false);
    }
    for (const [u, v] of [[-24, -16], [24, -16], [24, 16], [-24, 16], [0, 16], [0, -16]]) expect(Math.abs(groundAt(parkX(u, v), parkZ(u, v)) - PARK.y)).toBeLessThan(0.12);
  });

  it('is in Donner Ditch, by the basketball court and level with it, and the walk from the courts leads onto it', () => {
    const court = PITCHES.filter((p) => p.kind === 'basketball').sort((a, b) => Math.hypot(a.x - PARK.x, a.z - PARK.z) - Math.hypot(b.x - PARK.x, b.z - PARK.z))[0];
    expect(Math.hypot(court.x - PARK.x, court.z - PARK.z)).toBeLessThan(45);
    expect(Math.abs(groundAt(court.x, court.z) - PARK.y)).toBeLessThan(0.15);
    // the walk: off the path by the court, onto the slab where there's nothing in the way, and no step up to it
    const walk = ROUTE_LINES.find((l) => l.pts.some(([x, z]) => inPark(x, z, 0.1)))!;
    const [x, z] = walk.pts[walk.pts.length - 1];
    expect(Math.abs(parkV(x, z))).toBeCloseTo(PARK.hv, 0);
    const [bx, bz] = walk.pts[walk.pts.length - 2];
    const d = Math.hypot(bx - x, bz - z);
    for (let k = -1; k <= 2; k += 0.1) expect(isFree(x - ((bx - x) / d) * k, z - ((bz - z) / d) * k, 0.4), `${k.toFixed(1)} m in`).toBe(true);
    expect(Math.abs(floorAt(x + ((bx - x) / d) * 0.4, z + ((bz - z) / d) * 0.4).y - PARK.y)).toBeLessThan(0.03);
    // it's a lawn that falls away: the banks round the park are ones you can walk up
    let steepest = 0;
    for (let u = -PARK.hu - 14; u <= PARK.hu + 14; u += 1)
      for (let v = -PARK.hv - 14; v <= PARK.hv + 14; v += 1) {
        const [px, pz] = [parkX(u, v), parkZ(u, v)];
        if (inPark(px, pz, 0.5)) continue;
        steepest = Math.max(steepest, Math.hypot(groundAt(px + 0.2, pz) - groundAt(px - 0.2, pz), groundAt(px, pz + 0.2) - groundAt(px, pz - 0.2)) / 0.4);
      }
    // (about 1 in 1 at the steepest, in the corner behind it)
    expect(steepest).toBeLessThan(1.15);
  });

  it('is clear of the life on the lawns, has its own lights and benches, and somewhere to arrive', () => {
    for (const p of lifeSpots()) expect(inPark(p.x, p.z, 2), p.kind).toBe(false);
    for (const [u, v] of PARK_LIGHTS) expect(TOWERS.some((t) => Math.hypot(t.x - parkX(u, v), t.z - parkZ(u, v)) < 0.01)).toBe(true);
    for (const [u, v] of PARK_BENCHES) expect(BENCHES.some((b) => Math.hypot(b.x - parkX(u, v), b.z - parkZ(u, v)) < 0.01)).toBe(true);
    const a = ACTIVITIES.find((x) => x.id === '__skate')!;
    const spot = a.arrive()!;
    expect(isFree(spot.x, spot.z)).toBe(true);
    expect(inPark(spot.x, spot.z, -2)).toBe(true);
    expect(placeNear(spot.x, spot.z)).toBe(PARK_NAME);
    expect(floorAt(spot.x, spot.z).y).toBeCloseTo(PARK.y, 3);
  });

  it('is cut out of the terrain, exactly: none of it left under the slab, none missing round it', () => {
    const g = terrainGeometry();
    const p = g.getAttribute('position');
    const idx = g.index!;
    let near = 0;
    let shown = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const t = [0, 1, 2].map((k) => idx.getX(i + k)).map((k) => [parkU(p.getX(k), p.getZ(k)), parkV(p.getX(k), p.getZ(k))]);
      const u = (t[0][0] + t[1][0] + t[2][0]) / 3;
      const v = (t[0][1] + t[1][1] + t[2][1]) / 3;
      expect(Math.abs(u) < PARK.hu - 0.4 && Math.abs(v) < PARK.hv - 0.4).toBe(false);
      if (Math.abs(u) > 90 || Math.abs(v) > 90) continue;
      near++;
      const area = Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
      if (t.every(([a, b]) => Math.abs(a) < 60 && Math.abs(b) < 60)) shown += area;
    }
    expect(near).toBeGreaterThan(50);
    expect(shown).toBeGreaterThan(1000);
  });
});

describe('the skate park, on foot and on other wheels', () => {
  it('holds you up everywhere: ramps, decks, steps, and the bowl to its floor', () => {
    const h = (u: number, v: number) => floorAt(parkX(u, v), parkZ(u, v)).y - PARK.y;
    expect(h(0, 10)).toBeCloseTo(0, 5);
    expect(h(FUNBOX.u, FUNBOX.v)).toBeCloseTo(FUNBOX.H, 5);
    expect(h(WEST.lip - 0.9, -4)).toBeCloseTo(WEST.H, 5);
    expect(h(EAST.lip + 0.9, 4)).toBeCloseTo(EAST.H, 5);
    expect(h(-13, 10)).toBeCloseTo(-BOWL.D, 5);
    expect(h(PLAZA.top + 1, -12)).toBeCloseTo(PLAZA.H, 5);
    expect(h(MANUAL_PAD.u0 + 1, MANUAL_PAD.v0 + 1)).toBeCloseTo(MANUAL_PAD.h, 5);
    for (const b of BOXES) expect(h((b.u0 + b.u1) / 2, (b.v0 + b.v1) / 2)).toBeCloseTo(b.base + b.h, 5);
    // never lower than what's drawn: every corner of the concrete is on it
    const top = parkConcrete().top.getAttribute('position');
    for (let i = 0; i < top.count; i += 7) {
      const [u, y, v] = [top.getX(i), top.getY(i), top.getZ(i)];
      // (either side of an edge there's a step: the nearest of the ground close by)
      const round = [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.02], [0, -0.02], [0.02, 0.02], [-0.02, -0.02], [0.02, -0.02], [-0.02, 0.02]].map(([a, b]) => surf(Math.min(PARK.hu, Math.max(-PARK.hu, u + a)), Math.min(PARK.hv, Math.max(-PARK.hv, v + b)), s).h);
      expect(Math.min(...round.map((k) => Math.abs(k - y))), `${u.toFixed(2)}, ${v.toFixed(2)}`).toBeLessThan(0.09);
    }
  });

  it('takes a kart, a scooter and a motorbike through the bowl and over the ramps, never under them and never for good', () => {
    for (const body of ['kart', 'scooter', 'sport'] as const) {
      const other = specFor({ body, wheels: 'standard', paint: 'cmu' });
      for (const [u, v, du, dv] of [[0, 10, -1, 0], [-13, -1, 0, 1], [-8, -4, -1, 0], [-10, -1, 1, 0], [-20, -10.6, 1, 0], [5, 10, 1, 0]]) {
        const r = board(u, v, du, dv, 8);
        let far = 0;
        for (let t = 0; t < 14; t += 1 / 60) {
          // driven on, and turned round whenever it's stuck, as anyone would
          const stuck = Math.abs(r.speed) < 0.6;
          stepRide(r, other, { ...idle, throttle: t % 3 > 2.2 && stuck ? 0 : 1, brake: t % 3 > 2.2 && stuck ? 1 : 0, steer: Math.sin(t * 0.9 + u) * 0.8 }, 1 / 60);
          if (inPark(r.x, r.z)) expect(r.y, `${body} at ${JSON.stringify(at(r))}`).toBeGreaterThan(parkTop(r.x, r.z) - 0.45);
          far = Math.max(far, Math.hypot(at(r).u - u, at(r).v - v));
        }
        expect(Number.isFinite(r.x + r.y + r.z)).toBe(true);
        expect(far, `${body} from ${u}, ${v}`).toBeGreaterThan(5);
      }
    }
  });
});

describe('riding the skate park', () => {
  it('goes up a quarter pipe held on, flies off its lip and drops back in, turned round and still rolling', () => {
    for (const [q, u] of [[WEST, -8], [EAST, 11]] as const) {
      const r = board(u, q === WEST ? -4.5 : 0, q.out, 0, 9);
      let top = 0;
      let flew = false;
      let down = 0;
      ride(r, () => go, 6, () => {
        top = Math.max(top, at(r).y);
        if (r.airborne) {
          flew = true;
          // (over the lip, or just inside it: never out over the deck)
          expect((at(r).u - q.lip) * q.out).toBeLessThan(0.05);
        } else if (flew) {
          down = r.speed;
          return true;
        }
      });
      expect(flew).toBe(true);
      expect(top).toBeGreaterThan(q.H + 0.8);
      expect(top).toBeLessThan(q.H + 4);
      expect(down).toBeGreaterThan(4);
      expect(r.skate.call).toMatchObject({ bail: false });
      expect(r.skate.call!.text).toMatch(/air/);
      // and away from it again
      ride(r, () => idle, 0.7);
      expect(Math.abs(at(r).u)).toBeLessThan(Math.abs(q.lip) - 1.5);
      expect(at(r).y).toBeLessThan(1);
      expect(r.speed).toBeGreaterThan(4);
    }
  });

  it('rolls back down a ramp it has not the speed for, no faster than it came', () => {
    const r = board(-14, -4.5, -1, 0, 4);
    let top = 0;
    ride(r, () => idle, 4, () => {
      top = Math.max(top, at(r).y);
      expect(r.airborne).toBe(false);
      expect(r.speed).toBeLessThan(4.05);
    });
    expect(top).toBeGreaterThan(0.3);
    expect(top).toBeLessThan(WEST.H);
    expect(at(r).u).toBeGreaterThan(-19);
    // (rolled back the other foot first)
    expect(r.skate.stance).toBe(-1);
  });

  it('gets faster by pumping the transitions, up to a point, and slower by not', () => {
    const pumped = board(-10, -4.5, -1, 0, 6.5);
    let best = 0;
    ride(pumped, () => go, 9, () => void (best = Math.max(best, pumped.speed)));
    expect(best).toBeGreaterThan(8.5);
    expect(best).toBeLessThan(14);
    const left = board(-10, -4.5, -1, 0, 6.5);
    ride(left, () => idle, 9);
    expect(left.speed).toBeLessThan(5);
  });

  it('drops in off a deck and into the bowl without leaving the wall', () => {
    for (const r of [board(WEST.lip - 1, -4, 1, 0, 2), board(-13, 3.5, 0, 1, 4)]) {
      let low = 9;
      let best = 0;
      ride(r, () => idle, 2.2, () => {
        expect(r.airborne).toBe(false);
        low = Math.min(low, at(r).y);
        best = Math.max(best, r.speed);
      });
      expect(best).toBeGreaterThan(4);
      expect(low).toBeLessThan(WEST.H - 1.5);
    }
  });

  it('goes the same at any frame rate', () => {
    const runs = [1 / 30, 1 / 60, 1 / 144].map((dt) => {
      const r = board(-9, -4.5, -1, 0.1, 9);
      let top = 0;
      let landed = 0;
      ride(r, () => go, 4, (t) => {
        top = Math.max(top, at(r).y);
        if (top > 2 && !r.airborne && !landed) landed = t;
      }, dt);
      const o = board(-2, -5.6, 1, 0, 7);
      let up = 0;
      ride(o, (t) => ({ ...idle, drift: t > 0.2 && t < 0.35 }), 1.4, () => void (up = Math.max(up, at(o).y)), dt);
      return { top, landed, up, u: at(o).u };
    });
    for (const x of runs) {
      expect(Math.abs(x.top - runs[1].top)).toBeLessThan(0.25);
      expect(Math.abs(x.landed - runs[1].landed)).toBeLessThan(0.12);
      expect(Math.abs(x.up - runs[1].up)).toBeLessThan(0.12);
      expect(Math.abs(x.u - runs[1].u)).toBeLessThan(0.35);
    }
  });

  it('grinds the flat rail end to end, the handrail down the steps, a ledge, and the coping', () => {
    const onto = (r: RideState, pop: number, hold: number, input = go) => {
      let d = 0;
      let name = '';
      let up = true;
      ride(r, (t) => ({ ...input, drift: t > pop && t < pop + hold }), 3.5, () => {
        const g = r.skate.board?.rail;
        if (!g) return;
        d = Math.max(d, g.d);
        name = g.name;
        const e = EDGES[g.edge];
        // on it, not in it
        const y = e.a[1] + ((e.b[1] - e.a[1]) * g.at) / e.L;
        if (g.d > 1.5) up &&= Math.abs(at(r).y - y) < 0.05;
      });
      return { d, name, up };
    };
    const flat = onto(board(-1.5, FLAT_RAIL.a[2], 1, 0, 7), 0.35, 1, idle);
    expect(flat).toMatchObject({ name: '50-50', up: true });
    expect(flat.d).toBeGreaterThan(4);
    const rail = onto(board(PLAZA.top + 0.8, HANDRAIL.a[2], 1, 0, 6.5), 0.3, 1);
    expect(rail).toMatchObject({ name: 'Nosegrind', up: true });
    expect(rail.d).toBeGreaterThan(1.8);
    const ledge = onto(board(-6, LOW_LEDGE.v0 - 0.35, 1, 0.04, 7), 0.45, 1, idle);
    expect(ledge.d).toBeGreaterThan(3);
    // up the quarter at a slant, slowing: along the lip
    const lip = board(-14, -8, -1, 1.1, 8);
    let pushes = 30;
    let d = 0;
    ride(lip, () => (pushes-- > 0 ? go : idle), 2.5, () => void (d = Math.max(d, lip.skate.board?.rail?.d ?? 0)));
    const coping = { d };
    expect(coping.d).toBeGreaterThan(2);
    ride(lip, () => idle, 1.5);
    expect(lip.skate.board?.mode).toBe('roll');
    expect(lip.skate.stumble).toBe(0);
  });

  it('is let go of by a pop, and joins what was done into a line that multiplies', () => {
    const r = board(-1.5, FLAT_RAIL.a[2], 1, 0, 7);
    let popped = false;
    ride(r, (t) => ({ ...idle, drift: (t > 0.35 && t < 0.9) || t > 1.25, trick: t > 1.42 ? 'kickflip' : null }), 3, () => {
      if (r.airborne && r.skate.line === null && r.skate.bonus.length) popped = true;
      return popped && !r.airborne;
    });
    expect(popped).toBe(true);
    expect(r.skate.call!.text).toMatch(/^50-50 \d+ m \+ Kickflip$/);
    const line = r.skate.line!;
    expect(line.points).toBe(line.done.reduce((n, d) => n + d.points, 0) * 2);
  });

  it('stops dead against a wall and trips on a low kerb, and never gets inside either', () => {
    const wall = board(0, -10.6, -1, 0, 3);
    ride(wall, () => idle, 2, () => void expect(at(wall).y).toBeLessThan(0.05));
    expect(at(wall).u).toBeGreaterThan(-2.2);
    const pad = board(0, -11, 1, 0, 8);
    ride(pad, () => idle, 1.2, () => void expect(at(pad).u < MANUAL_PAD.u0 + 0.05 || at(pad).y > MANUAL_PAD.h - 0.01).toBe(true));
    expect(pad.skate.stumble).toBeGreaterThan(0);
    expect(pad.thrown).toBe(0);
  });

  it('never falls through, sticks fast, or runs away with itself, whatever is pressed', () => {
    let seed = 5;
    const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 60; n++) {
      const r = board((roll() - 0.5) * 40, (roll() - 0.5) * 28, roll() - 0.5, roll() - 0.5, 2 + roll() * 9);
      const dt = [1 / 30, 1 / 60, 1 / 144][n % 3];
      let input = { ...idle };
      let next = 0;
      let still = 0;
      for (let t = 0; t < 16; t += dt) {
        if (t >= next) {
          next = t + 0.1 + roll() * 0.7;
          input = { throttle: roll() < 0.7 ? 1 : 0, brake: roll() < 0.15 ? 1 : 0, steer: Math.round(roll() * 2 - 1), drift: roll() < 0.35, trick: roll() < 0.2 ? 'kickflip' : null };
        }
        stepRide(r, spec, input, dt);
        r.thrown = 0;
        expect(Number.isFinite(r.x + r.y + r.z + r.heading + r.speed)).toBe(true);
        expect(Math.abs(r.speed)).toBeLessThan(16);
        if (!inPark(r.x, r.z, -0.1)) break;
        const b = r.skate.board!;
        expect(at(r).y, `run ${n} at ${t.toFixed(2)}: ${JSON.stringify(at(r))} ${b.mode}`).toBeGreaterThan(surf(b.p[0], b.p[2], s).h - 0.06);
        expect(at(r).y).toBeLessThan(8);
        still = Math.abs(r.speed) < 0.4 && input.throttle && !input.brake && b.mode === 'roll' ? still + dt : 0;
        expect(still, `run ${n} at ${t.toFixed(2)}: ${JSON.stringify(at(r))}`).toBeLessThan(3);
      }
    }
  });

  it('crosses the spine with go held, and rolls out over the edge of the slab onto the grass', () => {
    const r = board(3.5, 10, 1, 0, 8.5);
    let over = false;
    ride(r, () => go, 3, () => (over = at(r).u > SPINE_W.lip + 2.5));
    expect(over).toBe(true);
    const out = board(0, 14.5, 0, 1, 5);
    ride(out, () => idle, 1.6);
    expect(inPark(out.x, out.z)).toBe(false);
    expect(out.skate.board).toBeNull();
    expect(Math.abs(out.y - floorAt(out.x, out.z).y)).toBeLessThan(0.1);
  });
});

describe('the edges to grind', () => {
  it('lie along what is drawn: the coping on its lips, the rails, and the ledges', () => {
    for (const e of EDGES) {
      expect(e.L).toBeGreaterThan(0.05);
      if (e.next >= 0) expect(Math.hypot(EDGES[e.next].a[0] - e.b[0], EDGES[e.next].a[1] - e.b[1], EDGES[e.next].a[2] - e.b[2])).toBeLessThan(0.02);
      if (e.kind === 'rail') expect(RAILS.some((r) => Math.hypot(r.a[0] - e.a[0], r.a[1] - e.a[1], r.a[2] - e.a[2]) < 0.1 || r.a[2] === e.a[2])).toBe(true);
    }
    // the bowl's rim goes all the way round to its open end
    const rim = bowlRim();
    expect(Math.min(...rim.map(([u]) => u))).toBeCloseTo(BOWL.u0, 1);
    for (const [u, v] of rim) expect(Math.abs(surf(u, v, s).h) < 0.01 || surf(u, v, s).wall === BOWL.id).toBe(true);
  });
});

describe('the figure on the board, in the park', () => {
  it('keeps both feet on the deck and the knees bending the right way, up the wall and over the lip', () => {
    const rig = buildRunner();
    const seatY = spec.seat[1];
    // (coasting at it: no foot down to push, so it's both of them all the way)
    const r = board(-9, -4.5, -1, 0, 9.6);
    const deck = new THREE.Vector3();
    const up = new THREE.Vector3();
    const foot = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const last = new THREE.Vector3();
    let steep = 0;
    ride(r, () => idle, 3.2, (t) => {
      deckTurn(r, q);
      rig.root.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.skate.stance * (Math.PI / 2) * (1 - 0.78 * r.skate.kick ** 2 * (3 - 2 * r.skate.kick))));
      up.set(0, 1, 0).applyQuaternion(q);
      deck.set(r.x, r.y, r.z).addScaledVector(up, seatY);
      rig.root.position.copy(deck);
      poseSkater(rig, r.skate, feelOf(r), seatY, 1 / 60);
      rig.root.updateMatrixWorld(true);
      // no jump cuts: the hips go smoothly, seen from beside the board (in
      // the rider's own space they'd swap over with their feet, coming down switch)
      const hips = rig.body.getWorldPosition(new THREE.Vector3()).sub(new THREE.Vector3(r.x, r.y, r.z));
      if (t > 0.1 && last.lengthSq()) expect(hips.distanceTo(last), `hips at ${t.toFixed(2)}`).toBeLessThan(0.12);
      last.copy(hips);
      if (r.skate.kick > 0.02) return;
      steep = Math.max(steep, 1 - up.y);
      const d = deckPose(r.skate, newDeck());
      for (const i of [0, 1]) {
        // (the middle of the shoe, between heel and toe)
        rig.soles[i * 2].getWorldPosition(foot).add(rig.soles[i * 2 + 1].getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
        foot.sub(deck).applyQuaternion(q.clone().invert());
        const on = -SKATE_HIPS + d.y + Math.sin(d.pitch) * foot.z;
        expect(foot.y, `foot ${i} at ${t.toFixed(2)}`).toBeGreaterThan(on - 0.025);
        expect(foot.y, `foot ${i} at ${t.toFixed(2)}`).toBeLessThan(on + 0.05);
        expect(Math.abs(foot.x)).toBeLessThan(0.08);
        expect(rig.knee[i].rotation.x).toBeGreaterThanOrEqual(0);
      }
    });
    expect(steep).toBeGreaterThan(0.6);
  });

  it('has the camera wait over a lip, then come round one way, never faster than the eye likes', () => {
    const r = board(-9, -4.5, -1, 0, 9);
    const look = makeSkateLook();
    let yaw = r.heading;
    let way = 0;
    let lifted = 0;
    ride(r, () => go, 4, () => {
      const was = yaw;
      const air = !!r.skate.board?.lip;
      if (air && !lifted) lifted = yaw;
      yaw = followBoard(look, yaw, r, 1, 1 / 60);
      expect(Math.abs(yaw - was) * 60).toBeLessThan(3.45);
      if (air) expect(Math.abs(yaw - lifted)).toBeLessThan(0.25);
      else if (lifted && !way && Math.abs(yaw - was) > 0.01) way = Math.sign(yaw - was);
      if (way && Math.abs(yaw - lifted) < 2.4) expect((yaw - was) * way).toBeGreaterThan(-0.002);
    });
    const off = Math.atan2(Math.sin(yaw - r.heading), Math.cos(yaw - r.heading));
    expect(Math.abs(off)).toBeLessThan(0.5);
  });
});

describe('scoring', () => {
  it('pays less for the same trick again, and multiplies by how many different ones there are', () => {
    const r = board(-3, 10.8, 1, 0, 5);
    const land = (trick: 'kickflip' | 'shuvit') => {
      let up = false;
      ride(r, (t) => ({ ...idle, trick: t < 0.2 ? trick : null }), 2, () => {
        up ||= r.airborne;
        return up && !r.airborne;
      });
    };
    land('kickflip');
    expect(skateLine(r.skate)).toMatchObject({ text: 'Kickflip', state: 'landed' });
    const once = r.skate.line!.points;
    expect(once).toBe(TRICKS.kickflip.points);
    land('kickflip');
    expect(r.skate.line!.points).toBe(once * 1.5);
    r.x = parkX(-3, 10.8);
    r.z = parkZ(-3, 10.8);
    r.skate.board!.p[0] = -3;
    r.skate.board!.p[2] = 10.8;
    land('shuvit');
    expect(r.skate.line!.points).toBe((once * 1.5 + TRICKS.shuvit.points) * 2);
    expect(r.skate.total).toBe(r.skate.line!.points);
    ride(r, () => idle, CHAIN_TIME + 0.2);
    expect(r.skate.line).toBeNull();
  });

  it('runs a score run: counted in, timed, a last line let finish, and the best kept', () => {
    const run = freshRun();
    const sk = initialSkate();
    startRun(run);
    sk.total = 900;
    for (let t = 0; t < 3.1; t += 0.05) stepRun(run, sk, true, 0.05);
    expect(run).toMatchObject({ phase: 'on', score: 0 });
    sk.total = 1500;
    stepRun(run, sk, true, 0.05);
    expect(run.score).toBe(600);
    for (let t = 0; t < RUN_TIME - 1; t += 0.05) stepRun(run, sk, true, 0.05);
    expect(run.phase).toBe('on');
    // time's up mid-air: it's waited for, and it counts
    sk.airT = 0.3;
    for (let t = 0; t < 2; t += 0.05) stepRun(run, sk, true, 0.05);
    expect(run.phase).toBe('on');
    sk.total = 2400;
    stepRun(run, sk, true, 0.05);
    sk.airT = 0;
    stepRun(run, sk, true, 0.05);
    expect(run).toMatchObject({ phase: 'done', score: 1500, record: true, best: 1500 });
    // and off the park, or the board, it's off
    startRun(run);
    stepRun(run, sk, false, 0.05);
    expect(run.phase).toBe('off');
  });

  it('puts you down with room to push off', () => {
    const r = board(PARK_ARRIVE.u, PARK_ARRIVE.v, 0, -1, 0);
    ride(r, () => go, 1.2);
    expect(r.speed).toBeGreaterThan(2);
  });
});
