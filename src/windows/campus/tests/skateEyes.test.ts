import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { initialRide, stepRide, type RideInput, type RideState } from '../drive';
import { PITCHES, floorAt } from '../world';
import { PARK, parkX, parkZ } from '../skatepark';
import { newEyes, throughEyes } from '../skateEyes';
import { deckTurn } from '../skatePose';
import { Joint, limbsOf } from '../humans';
import { specFor } from '../vehicle';

const spec = specFor({ body: 'skate', wheels: 'standard', paint: 'cmu' });
const DT = 1 / 60;
const DEG = 180 / Math.PI;
const idle: RideInput = { throttle: 0, brake: 0, steer: 0, drift: false };

function onTheField(speed = 6): RideState {
  const g = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - 213.8, p.z - 1.4) < 2)!;
  const r = initialRide(g.x, g.z, 0.7);
  r.speed = speed;
  return r;
}
function atTheRamp(speed = 9.6): RideState {
  const [x, z] = [parkX(-9, -4.5), parkZ(-9, -4.5)];
  const r = initialRide(x, z, Math.atan2(PARK.ux, PARK.uz));
  r.y = floorAt(x, z).y;
  r.speed = speed;
  return r;
}

type Seen = { up: number; yaw: number; pos: THREE.Vector3; q: THREE.Quaternion; air: boolean };
/** Ride for `T` seconds with the camera at their eyes: every frame of it.
    `input` by the seconds since leaving the ground (−1: not yet); `look`,
    what the mouse does that frame */
function film(r: RideState, input: (t: number) => RideInput, T = 2.5, look: (s: { yaw: number }, t: number) => void = () => {}, home = 0.05): { seen: Seen[]; s: { yaw: number } } {
  const e = newEyes();
  // (off to one side of the board and forward of its middle, as they stand)
  e.posed.set(0.15, 1.55, 0.2);
  e.known = true;
  const cam = new THREE.PerspectiveCamera();
  const s = { yaw: r.heading };
  const seen: Seen[] = [];
  let up = -1;
  for (let t = 0; t < T; t += DT) {
    stepRide(r, spec, input(up), DT);
    if (r.airborne || up >= 0) up = Math.max(0, up) + DT;
    look(s, t);
    throughEyes(e, cam, s, 0, r, home, DT);
    const on = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    seen.push({ up: new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion).y, yaw: Math.atan2(-on.x, -on.z), pos: cam.position.clone(), q: cam.quaternion.clone(), air: r.airborne });
  }
  return { seen, s };
}
const last = (seen: Seen[]) => seen[seen.length - 1];
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** The most it turns in a frame, and the most that changes from one to the next, degrees */
function turning(seen: { q: THREE.Quaternion }[]) {
  let most = 0;
  let jerk = 0;
  const was = new THREE.Vector3();
  const now = new THREE.Vector3();
  for (let i = 1; i < seen.length; i++) {
    const d = seen[i].q.clone().multiply(seen[i - 1].q.clone().invert());
    now.set(d.x, d.y, d.z).multiplyScalar(2 * DEG * Math.sign(d.w || 1));
    most = Math.max(most, now.length());
    if (i > 1) jerk = Math.max(jerk, now.distanceTo(was));
    was.copy(now);
  }
  return { most, jerk };
}
/** The most the way the head's moving changes in a frame, metres, from `from` on */
const jolt = (seen: Seen[], from: number) => Math.max(...seen.slice(from + 2).map((_, k) => {
  const i = k + from + 2;
  return Math.hypot(...(['x', 'y', 'z'] as const).map((a) => seen[i].pos[a] - 2 * seen[i - 1].pos[a] + seen[i - 2].pos[a]));
}));

/** Up off the flat and spinning, let go of in time for half a turn */
const halfTurn = (steer: number) => (t: number): RideInput => (t < 0 ? { ...idle, drift: true } : t < 0.36 ? { ...idle, steer } : idle);

describe('a skateboard, in first person', () => {
  it('goes right over with a flip, and comes up looking the way it was', () => {
    for (const flip of [1, -1] as const) {
      const { seen } = film(onTheField(), (t) => ({ ...idle, flip: t < 0 ? flip : 0 }));
      expect(Math.min(...seen.map((f) => f.up)), `${flip}`).toBeLessThan(-0.8);
      expect(last(seen).up, `${flip}`).toBeGreaterThan(0.99);
      expect(Math.abs(wrap(last(seen).yaw - seen[0].yaw)), `${flip}`).toBeLessThan(0.05);
      // (a turn and no more of it in any one frame than you'd turn)
      expect(turning(seen).most, `${flip}`).toBeLessThan(16);
      expect(turning(seen).jerk, `${flip}`).toBeLessThan(6);
    }
  });

  it('goes round with a spin, and lands a half turn by going on round it, not by snapping back', () => {
    for (const way of [1, -1]) {
      const r = onTheField();
      const from = r.heading;
      const { seen } = film(r, halfTurn(way));
      let total = 0;
      let back = 0;
      for (let i = 1; i < seen.length; i++) {
        const d = wrap(seen[i].yaw - seen[i - 1].yaw) * way;
        total += d;
        back = Math.min(back, d);
      }
      // (all the way round, and with the board as far as that's turned)
      expect(Math.abs(total - 2 * Math.PI - wrap(r.heading - from) * way) * DEG).toBeLessThan(1);
      expect(Math.abs(wrap(r.heading - from)) * DEG).toBeLessThan(15);
      expect(back * DEG).toBeGreaterThan(-0.5);
      expect(turning(seen).jerk).toBeLessThan(6);
      expect(Math.abs(wrap(last(seen).yaw - r.heading))).toBeLessThan(0.05);
    }
  });

  it('keeps the head where it was as the board lands the other way round under it', () => {
    const { seen } = film(onTheField(), halfTurn(1));
    const up = seen.findIndex((f) => f.air);
    expect(jolt(seen, up + 1)).toBeLessThan(0.09);
  });

  it('leans back up a ramp, and comes round with you over the lip without a jerk', () => {
    const r = atTheRamp();
    const all = film(r, () => idle, 4).seen;
    // (up it, over the lip, and back down as far as the flat)
    const over = all.findIndex((f) => f.air);
    const flat = all.findIndex((f, i) => i > over && !f.air && f.up > 0.97);
    expect(flat).toBeGreaterThan(over);
    const seen = all.slice(0, flat + 1);
    expect(seen.some((f) => f.air)).toBe(true);
    expect(Math.min(...seen.map((f) => f.up))).toBeLessThan(0.75);
    expect(turning(seen).jerk).toBeLessThan(4);
  });

  it('still looks where the mouse does, at once, and stays looking there through a spin', () => {
    const still = film(onTheField(), halfTurn(1), 2.5, () => {}, 0).seen;
    const aside = film(onTheField(), halfTurn(1), 2.5, (s, t) => void (Math.abs(t - 0.1) < DT / 2 && (s.yaw -= 0.8)), 0).seen;
    for (let i = 8; i < still.length; i++) expect(wrap(aside[i].yaw - still[i].yaw)).toBeCloseTo(-0.8, 1);
  });
});

describe('leaving a ramp', () => {
  it('tips the board over from the way it was going up, not back the other way all at once', () => {
    for (const speed of [9.6, 11]) {
      const r = atTheRamp(speed);
      const turns: { q: THREE.Quaternion }[] = [];
      let since = 0;
      for (let i = 0; i < 200 && since < 14; i++) {
        stepRide(r, spec, idle, DT);
        if (r.airborne) since++;
        turns.push({ q: new THREE.Quaternion() });
        deckTurn(r, turns[i].q);
      }
      expect(since).toBe(14);
      // (from just before it leaves the lip)
      expect(turning(turns.slice(-18)).jerk, `${speed} m/s`).toBeLessThan(4.5);
    }
  });
});

describe('what you see of yourself', () => {
  it('is arms and legs: no head, no middle, and no hem of a top', () => {
    // a triangle for each: [the joint it goes with, the part it is]
    const each: [number, number][] = [[Joint.Head, 0], [Joint.Body, 2], [Joint.ThighL, 2], [Joint.ThighL, 3], [Joint.FootR, 4], [Joint.UpperR, 2], [Joint.HandL, 0]];
    const g = new THREE.BufferGeometry();
    const n = each.length * 3;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('boneIndex', new THREE.BufferAttribute(Uint8Array.from({ length: n * 4 }, (_, i) => (i % 4 === 1 ? each[Math.floor(i / 12)][0] : 0)), 4));
    g.setAttribute('boneWeight', new THREE.BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => [0.2, 0.8, 0, 0][i % 4]), 4));
    g.setAttribute('partId', new THREE.BufferAttribute(Uint8Array.from({ length: n }, (_, i) => each[Math.floor(i / 3)][1]), 1));
    g.setIndex([...Array(n).keys()]);
    g.addGroup(0, 9, 0);
    g.addGroup(9, n - 9, 1);
    const limbs = limbsOf(g);
    expect([...limbs.index!.array].filter((_, i) => i % 3 === 0).map((i) => i / 3)).toEqual([3, 4, 5, 6]);
    expect(limbs.groups).toEqual([{ start: 0, count: 0, materialIndex: 0 }, { start: 0, count: 12, materialIndex: 1 }]);
    // (the figure it's from is left as it was)
    expect(g.index!.count).toBe(n);
  });
});
