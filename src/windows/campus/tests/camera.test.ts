import { describe, expect, it } from 'vitest';
import { ballClear, CAM_CLEAR, cameraFits, cameraRoom, NEAR, NEAR_MIN, nearFor, viewSides, type Solid, shoulder, ZOOM_IN, ZOOM_OUT } from '../camera';
import { BUILDINGS, clearOfBuildings, isFree, outOfPosts, postAt, solidAt, standAt } from '../world';

/** a wall: everything with z < 0 is solid (and the ground below y = 0) */
const wall: Solid = (_x, y, z) => z < 0 || y < 0;

describe('cameraRoom', () => {
  it('backs all the way off with nothing in the way', () => {
    expect(cameraRoom(0, 2, 10, 0, 0, 1, 6, wall)).toBe(6);
  });

  it('stops a ball short of a wall behind', () => {
    // looking +z from z = 3: the wall is 3 m behind
    const room = cameraRoom(0, 2, 3, 0, 0, 1, 6, wall);
    expect(room).toBeGreaterThan(3 - CAM_CLEAR - 0.15);
    expect(room).toBeLessThanOrEqual(3 - CAM_CLEAR);
  });

  it('comes right in to the aim with the back against the wall (never into it)', () => {
    expect(cameraRoom(0, 2, 0.2, 0, 0, 1, 6, wall)).toBe(0);
  });

  it('keeps clear of a wall alongside the line, not just across it', () => {
    // running along the wall, 0.2 m from it: the ball can't fit anywhere
    expect(cameraRoom(0, 2, 0.2, 1, 0, 0, 6, wall)).toBe(0);
    // 0.5 m from it, it can
    expect(cameraRoom(0, 2, 0.5, 1, 0, 0, 6, wall)).toBe(6);
  });

  it('stays out of the ground when looking up', () => {
    const up = Math.sin(0.4);
    const flat = Math.cos(0.4);
    const room = cameraRoom(0, 1.75, 10, 0, up, flat, 8, wall);
    // the camera's below the aim: never closer than the pad to the ground
    expect(1.75 - up * room).toBeGreaterThanOrEqual(CAM_CLEAR - 1e-9);
  });
});

const sides = viewSides;

describe('nearFor', () => {
  it('is the usual near plane out in the open', () => {
    const { forward, right, up } = sides(0.3, -0.1);
    expect(nearFor({ x: 0, y: 5, z: 10 }, forward, right, up, 60, 16 / 9, wall)).toBe(NEAR);
  });

  it('comes in close to a wall, so none of the near plane reaches into it', () => {
    for (const fov of [40, 60, 90, 130])
      for (const yaw of [0, 0.6, Math.PI / 2, 2.5, Math.PI]) {
        // 0.3 m out from the wall, looking every which way
        const { forward, right, up } = sides(yaw, -0.2);
        const p = { x: 0, y: 2, z: 0.3 };
        const n = nearFor(p, forward, right, up, fov, 16 / 9, wall);
        expect(n).toBeGreaterThanOrEqual(NEAR_MIN);
        expect(nearPlaneHits(p.x, p.y, p.z, yaw, -0.2, n, fov, 16 / 9, wall)).toBe(0);
      }
  });
});

/** Every point of a camera's near plane, and on the way to it, that's inside
    something (the corners, edges and middle, at a few depths) */
function nearPlaneHits(x: number, y: number, z: number, yaw: number, pitch: number, near: number, fov: number, aspect: number, solid: Solid = solidAt) {
  const cp = Math.cos(pitch);
  const f = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  const hh = Math.tan((fov * Math.PI) / 360);
  const hw = hh * aspect;
  let hits = 0;
  for (const d of [0.25, 0.5, 0.75, 1])
    for (const a of [-1, -0.5, 0, 0.5, 1])
      for (const b of [-1, -0.5, 0, 0.5, 1]) {
        const k = near * d;
        const p = [0, 1, 2].map((i) => [x, y, z][i] + f[i] * k + r[i] * hw * k * a + u[i] * hh * k * b);
        if (solid(p[0], p[1], p[2])) hits++;
      }
  return hits;
}

describe('the chase camera on the campus', () => {
  // the runner against walls all over campus: each wall's middle, 0.4 m out
  const spots: [number, number, number][] = [];
  for (const b of BUILDINGS.slice(0, 160))
    for (let i = 0; i < b.ring.length; i += 2) {
      const [ax, az] = b.ring[i];
      const [bx, bz] = b.ring[(i + 1) % b.ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 3) continue;
      for (const side of [1, -1]) {
        const x = (ax + bx) / 2 + (side * (bz - az) * 0.4) / len;
        const z = (az + bz) / 2 - (side * (bx - ax) * 0.4) / len;
        const y = standAt(x, z, 400).y;
        if (clearOfBuildings(x, z, 0.38, y) && !solidAt(x, y + 1.75, z)) spots.push([x, y, z]);
      }
    }

  it('finds plenty of places to try', () => {
    expect(spots.length).toBeGreaterThan(300);
  });

  it('never puts the camera, or any of its near plane, inside a building or the hill', () => {
    let tried = 0;
    let bad = 0;
    for (const [x, y, z] of spots)
      for (let k = 0; k < 8; k++)
        for (const pitch of [-0.7, -0.15, 0.45]) {
          const yaw = (k / 8) * Math.PI * 2;
          const cp = Math.cos(pitch);
          const [dx, dy, dz] = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
          for (const fov of [60, 110]) {
            const { forward, right, up } = sides(yaw, pitch);
            const room = cameraRoom(x, y + 1.75, z, dx, dy, dz, 6, solidAt, CAM_CLEAR, (px, py, pz) =>
              cameraFits({ x: px, y: py, z: pz }, { forward, right, up }, fov, 16 / 9, solidAt),
            );
            const [cx, cy, cz] = [x - dx * room, y + 1.75 - dy * room, z - dz * room];
            const near = nearFor({ x: cx, y: cy, z: cz }, forward, right, up, fov, 16 / 9, solidAt);
            tried++;
            if (solidAt(cx, cy, cz) || nearPlaneHits(cx, cy, cz, yaw, pitch, near, fov, 16 / 9) > 0) bad++;
          }
        }
    expect(tried).toBeGreaterThan(5000);
    expect(bad).toBe(0);
  }, 60_000);

  it('keeps its ball clear wherever it has room to', () => {
    for (const [x, y, z] of spots.slice(0, 200)) {
      const room = cameraRoom(x, y + 1.75, z, 0, -0.2, 1, 6, solidAt);
      if (room > 0) expect(ballClear(x, y + 1.75 + 0.2 * room, z - room, CAM_CLEAR, solidAt)).toBe(true);
    }
  });
});

describe('a broken number', () => {
  it("gives the camera no room rather than marching forever", () => {
    for (const want of [NaN, Infinity, -Infinity, -1, 0]) expect(cameraRoom(0, 2, 10, 0, 0, 1, want, wall)).toBe(0);
    expect(cameraRoom(0, 2, 10, 0, 0, 1, 6, wall, NaN)).toBe(0);
  });

  it("is never somewhere free to stand, and finds no post, rather than hanging", () => {
    for (const v of [NaN, Infinity, -Infinity, 1e308, -1e308]) {
      expect(clearOfBuildings(v, 0, 0.45, 0)).toBe(false);
      expect(clearOfBuildings(0, v, 0.45, 0)).toBe(false);
      expect(isFree(v, v)).toBe(false);
      expect(postAt(v, 0, 0.45, 0)).toBeNull();
      expect(postAt(0, v, 0.45, 0)).toBeNull();
      expect(postAt(0, 0, v, 0)).toBeNull();
      expect(outOfPosts(v, v, 0.45, 0)).toBeNull();
    }
  });
});

describe('zoomed right in, over the shoulder', () => {
  it('comes round to the right as it comes in, and not at all from where it usually is', () => {
    expect(shoulder(5.2, 60, 1.7)).toEqual({ in: 0, side: 0, down: 0 });
    expect(shoulder(ZOOM_OUT, 60, 1.7).side).toBe(0);
    let last = 0;
    for (let z = 4; z >= ZOOM_IN; z -= 0.1) {
      const { side } = shoulder(z, 60, 1.7);
      expect(side).toBeGreaterThanOrEqual(last);
      // (a notch of the wheel never throws it across)
      expect(side - last).toBeLessThan(0.05);
      last = side;
    }
    expect(last).toBeCloseTo(0.58, 5);
  });

  it('keeps you in the picture, to the left of it, on any screen', () => {
    for (const aspect of [0.46, 0.75, 1, 1.33, 1.78, 2.3])
      for (const fov of [40, 60, 75]) {
        // how far across from the middle your spine is (1: the edge)
        const across = shoulder(ZOOM_IN, fov, aspect).side / (ZOOM_IN * Math.tan((fov * Math.PI) / 360) * aspect);
        expect(across).toBeGreaterThan(0.2);
        expect(across).toBeLessThan(0.61);
      }
  });
});
