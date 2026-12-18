import { describe, expect, it } from 'vitest';
import raw from '../../../data/campus.json';
import { BOOTHS, BOOTH_D, LANE, MIDWAY_ARRIVE, ROWS, WHEEL, boothCorners, boothPoint, midwayCoords, wheelPoint } from '../carnival';
import { network } from '../routes';
import { BUILDINGS, LAMPS, ROUTE_LINES, TREES, groundAt, isFree, postAt, solidAt, trunkRadius } from '../world';

type Area = { k: string; p: number[]; n?: string };
const areas = (raw as unknown as { areas: Area[] }).areas;
const ring = (a: Area): [number, number][] => Array.from({ length: a.p.length / 2 }, (_, i) => [a.p[i * 2] / 10, a.p[i * 2 + 1] / 10]);

function inRing(x: number, z: number, r: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i];
    const [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function toSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

/** Points every half metre over a booth's footprint, and its edge */
function footprint(b: (typeof BOOTHS)[number], grow = 0): [number, number][] {
  const out: [number, number][] = [];
  const hx = b.w / 2 + grow;
  const hz = b.d / 2 + grow;
  for (let u = -hx; u <= hx + 1e-6; u += 0.5) for (let v = -hz; v <= hz + 1e-6; v += 0.5) out.push(boothPoint(b, u, v));
  return out;
}

// the CFA lot (unnamed in OpenStreetMap): the parking area round the aisle's middle
const LOT = areas.filter((a) => a.k === 'parking').map(ring).find((r) => inRing(...midwayPointOfAisle(), r))!;
function midwayPointOfAisle(): [number, number] {
  const b = BOOTHS[6];
  return boothPoint(b, 0, BOOTH_D / 2 + 3);
}
const LAWN = ring(areas.find((a) => a.n === 'CFA Lawn')!);
const building = (name: string) => BUILDINGS.filter((b) => b.name === name);

describe('Spring Carnival: Booth on the CFA lot', () => {
  it('finds the lot between the College of Fine Arts and Margaret Morrison', () => {
    expect(LOT).toBeTruthy();
    const xs = LOT.map((p) => p[0]);
    const cfa = building('College of Fine Arts').flatMap((b) => b.ring.map((p) => p[0]));
    const mm = building('Margaret Morrison Carnegie Hall').flatMap((b) => b.ring.map((p) => p[0]));
    expect(Math.min(...xs)).toBeGreaterThan(Math.min(...cfa) - 1);
    expect(Math.max(...xs)).toBeLessThan(Math.min(...mm));
  });

  it('puts every booth wholly on the lot', () => {
    for (const b of BOOTHS) for (const [x, z] of footprint(b)) expect(inRing(x, z, LOT), `${b.theme.name} at ${x.toFixed(1)},${z.toFixed(1)}`).toBe(true);
  });

  it('lines the booths up square to the lot, in two rows facing across a wide aisle', () => {
    const [n, s] = [BOOTHS.filter((b) => b.face > 0), BOOTHS.filter((b) => b.face < 0)];
    expect(n.length).toBe(8);
    expect(s.length).toBe(8);
    // fronts face each other
    n.forEach((nb, i) => {
      const [fx, fz] = boothPoint(nb, 0, 1);
      const [, cFront] = midwayCoords(fx, fz);
      const [, cMid] = midwayCoords(nb.x, nb.z);
      expect(cFront).toBeGreaterThan(cMid);
      const [gx, gz] = boothPoint(s[i], 0, 1);
      expect(midwayCoords(gx, gz)[1]).toBeLessThan(midwayCoords(s[i].x, s[i].z)[1]);
    });
    // the aisle between the fronts
    expect(ROWS.south - ROWS.north - BOOTH_D).toBeGreaterThan(10);
    // the rows run along the lot's long side (its north edge is OSM's first side)
    const [a, b] = [LOT[0], LOT[1]];
    const lotAngle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [c0, c1] = boothCorners(n[0]);
    expect(Math.abs(Math.atan2(c1[1] - c0[1], c1[0] - c0[0]) - lotAngle)).toBeLessThan(1e-6);
  });

  it('keeps the booths apart, with room to walk between neighbours', () => {
    for (let i = 0; i < BOOTHS.length; i++)
      for (let j = i + 1; j < BOOTHS.length; j++) {
        const [ai, ci] = midwayCoords(BOOTHS[i].x, BOOTHS[i].z);
        const [aj, cj] = midwayCoords(BOOTHS[j].x, BOOTHS[j].z);
        if (Math.abs(ci - cj) < 1) expect(Math.abs(ai - aj) - BOOTHS[i].w).toBeGreaterThan(2.5);
      }
  });

  it('builds on no wall, trunk, lamp or footpath, and leaves the walks round the lot open', () => {
    // the walks with any point within 80 m of the Midway
    const [mx, mz] = midwayPointOfAisle();
    const walks = ROUTE_LINES.filter((l) => !l.road && l.pts.some(([x, z]) => Math.hypot(x - mx, z - mz) < 80));
    expect(walks.length).toBeGreaterThan(3);
    for (const b of BOOTHS) {
      for (const [x, z] of footprint(b, 0.3)) {
        expect(solidAt(x, groundAt(x, z) + 1, z), `${b.theme.name} into a building`).toBe(false);
        for (const l of walks)
          for (let i = 1; i < l.pts.length; i++) {
            const d = toSegment(x, z, l.pts[i - 1][0], l.pts[i - 1][1], l.pts[i][0], l.pts[i][1]);
            expect(d > l.half, `${b.theme.name} on a walk`).toBe(true);
          }
      }
      for (const [tx, tz, s] of TREES) {
        const [a, c] = midwayCoords(tx - b.x, tz - b.z);
        // (in the booth's frame, its half-sizes along and across)
        expect(Math.max(Math.abs(a) - b.w / 2, Math.abs(c) - b.d / 2), `${b.theme.name} on a tree`).toBeGreaterThan(trunkRadius(s) + 2.5);
      }
      for (const [lx, lz] of LAMPS) {
        const [a, c] = midwayCoords(lx - b.x, lz - b.z);
        expect(Math.max(Math.abs(a) - b.w / 2, Math.abs(c) - b.d / 2), `${b.theme.name} on a lamp`).toBeGreaterThan(0.6);
      }
    }
  });

  it('stands each booth on ground that, under its walls, rises little above its door', () => {
    // (CarnivalScene.tsx sets the floor level with the aisle and carries the walls
    // down past the lowest ground; only ground higher than the door shows
    // through, and it mustn't be much)
    for (const b of BOOTHS) {
      const door = Math.max(groundAt(...boothPoint(b, -b.w / 2, b.d / 2)), groundAt(...boothPoint(b, b.w / 2, b.d / 2)));
      const ys = footprint(b).map(([x, z]) => groundAt(x, z));
      expect(Math.max(...ys) - door, b.theme.name).toBeLessThan(0.45);
      expect(door - Math.min(...ys), b.theme.name).toBeLessThan(3);
    }
  });

  it('closes the lot aisle to cars but keeps Margaret Morrison Street', () => {
    const lotRoad = ROUTE_LINES.filter((l) => l.road && l.pts.every(([x, z]) => inRing(x, z, LOT) || Math.min(...LOT.map(([px, pz]) => Math.hypot(px - x, pz - z))) < 4));
    expect(lotRoad.length).toBeGreaterThan(0);
    const roads = network(true).routes;
    for (const l of lotRoad) expect(roads.some((r) => r.pts === l.pts)).toBe(false);
    // every road left still keeps clear of the booths
    for (const r of roads)
      for (let i = 1; i < r.pts.length; i++)
        for (const b of BOOTHS) {
          const d = toSegment(b.x, b.z, r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1]);
          expect(d).toBeGreaterThan(r.half + Math.hypot(b.w, b.d) / 2);
        }
    expect(ROUTE_LINES.filter((l) => l.road).length - roads.length).toBe(lotRoad.length);
  });

  it('sets "Go to Spring Carnival" down at the Midway, free, looking along the aisle at the booths', () => {
    const v = MIDWAY_ARRIVE;
    expect(isFree(v.x, v.z, 0.45)).toBe(true);
    const [a, c] = midwayCoords(v.x, v.z);
    expect(a).toBeLessThan(LANE.a0);
    expect(Math.abs(c - LANE.c)).toBeLessThan(0.5);
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    const ahead = midwayCoords(v.x + fx * 10, v.z + fz * 10);
    expect(ahead[0] - a).toBeGreaterThan(9.9);
    // and nothing in the way down the aisle
    for (let d = 1; d < LANE.a1 - a; d += 0.5) expect(postAt(v.x + fx * d, v.z + fz * d, 0.45, groundAt(v.x + fx * d, v.z + fz * d)), `at ${d} m`).toBeNull();
  });
});

describe('Spring Carnival: the Ferris wheel on the CFA lawn', () => {
  const feet = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => wheelPoint(sx * WHEEL.width, sz * WHEEL.legs)));

  it('stands on the CFA lawn, feet and deck', () => {
    for (const [x, z] of [...feet, [WHEEL.x, WHEEL.z] as [number, number]]) expect(inRing(x, z, LAWN)).toBe(true);
  });

  it('turns clear of buildings, trees, lamps and walks', () => {
    // the disc: points across the wheel's face, from the rim to the axle
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      for (const r of [WHEEL.radius + 1, WHEEL.radius * 0.6]) {
        const [x, z] = wheelPoint(0, Math.cos(a) * r);
        const y = groundAt(WHEEL.x, WHEEL.z) + WHEEL.axle + Math.sin(a) * r;
        expect(solidAt(x, y, z)).toBe(false);
      }
    }
    for (const [tx, tz, s] of TREES) {
      const d = Math.hypot(tx - WHEEL.x, tz - WHEEL.z);
      expect(d, 'tree').toBeGreaterThan(WHEEL.radius + 3.1 * s);
    }
    for (const [lx, lz] of LAMPS) expect(Math.hypot(lx - WHEEL.x, lz - WHEEL.z), 'lamp').toBeGreaterThan(5);
    for (const l of ROUTE_LINES)
      for (let i = 1; i < l.pts.length; i++)
        for (const [x, z] of feet) expect(toSegment(x, z, l.pts[i - 1][0], l.pts[i - 1][1], l.pts[i][0], l.pts[i][1])).toBeGreaterThan(l.half + 0.6);
  });

  it('faces the Mall and CFA: its axle runs square to the campus grid', () => {
    const [ax, az] = wheelPoint(1, 0);
    const [a, c] = midwayCoords(ax - WHEEL.x, az - WHEEL.z);
    expect(a).toBeCloseTo(1, 6);
    expect(c).toBeCloseTo(0, 6);
  });
});
