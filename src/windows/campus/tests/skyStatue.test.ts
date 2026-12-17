import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CLIMBERS, SIMPLE_SKELETON, SKY, SKY_LENGTH, WATCHERS, climberFeet, climberPose, jointPoint, skyDir, watcherPose, type Pose } from '../skyStatue';
import { Joint, type Skeleton } from '../humans';
import { LANDMARKS, groundAt, postAt } from '../world';
import { buskSpots } from '../busking';

/** The figures' skeletons, from the file the site loads (humans.ts) */
function figures(): { name: string; sex: string; skeleton: Skeleton }[] {
  let buf = readFileSync(fileURLToPath(new URL('../../../../public/campus/people.bin.gz', import.meta.url)));
  try {
    buf = gunzipSync(buf);
  } catch {
    /* stored unzipped */
  }
  const n = buf.readUInt32LE(0);
  return (JSON.parse(buf.subarray(4, 4 + n).toString()) as { models: { name: string; sex: string; skeleton: Skeleton }[] }).models;
}

const models = figures();
const skOf = (model: string, sex: string) => models.find((m) => m.name === model && m.sex === sex)!.skeleton;
const sky = LANDMARKS.find((l) => l.n === 'Walking to the Sky')!;
const foot = new THREE.Vector3(sky.x, groundAt(sky.x, sky.z), sky.z);
const dir = skyDir();

/** How far a point is from the pole's centre line, and how far up it */
function offPole(p: THREE.Vector3) {
  const rel = p.clone().sub(foot);
  const along = rel.dot(dir);
  return { along, out: rel.addScaledVector(dir, -along).length() };
}

const at = (pose: Pose, k: number) => jointPoint(pose.joints.find((j) => j.k === k)!);

/** How deep the limbs (as capsules of about their thickness) and the
    trunk go into the pole */
function deepest(pose: Pose, sk: Skeleton, scale: number) {
  const thick: [number, number, number][] = [
    [Joint.ThighL, Joint.ShinL, 0.075],
    [Joint.ThighR, Joint.ShinR, 0.075],
    [Joint.ShinL, Joint.FootL, 0.055],
    [Joint.ShinR, Joint.FootR, 0.055],
    [Joint.UpperL, Joint.ForeL, 0.05],
    [Joint.UpperR, Joint.ForeR, 0.05],
    [Joint.ForeL, Joint.HandL, 0.045],
    [Joint.ForeR, Joint.HandR, 0.045],
  ];
  let worst = -Infinity;
  for (const [a, b, r] of thick) {
    const pa = at(pose, a);
    const pb = at(pose, b);
    for (let i = 0; i <= 10; i++) {
      // stop short of the ankle: the foot stands on the pole
      if (b === Joint.FootL || b === Joint.FootR) if (i > 7) continue;
      const p = pa.clone().lerp(pb, i / 10);
      worst = Math.max(worst, SKY.radius + r * scale - offPole(p).out);
    }
  }
  // the trunk, from the hips to the neck, about 0.13 m deep in front
  const body = pose.body;
  for (let i = 0; i <= 10; i++) {
    const y = sk.hip[1] + ((sk.neck[1] - sk.hip[1]) * i) / 10;
    for (const z of [0.12, 0, -0.1]) {
      const p = new THREE.Vector3(0, y, z).applyMatrix4(body);
      worst = Math.max(worst, SKY.radius - offPole(p).out);
    }
  }
  return worst;
}

describe('Walking to the Sky', () => {
  it('is the real one: 100 ft high, 75 degrees, pointing east, seven walking up and three watching', () => {
    expect(SKY.height).toBeCloseTo(30.5, 1);
    expect(90 - (SKY.lean * 180) / Math.PI).toBeCloseTo(75, 5);
    expect(dir.x).toBeGreaterThan(0.25);
    expect(Math.abs(dir.z)).toBeLessThan(1e-9);
    expect(CLIMBERS).toHaveLength(7);
    expect(WATCHERS).toHaveLength(3);
  });

  it('dresses each figure in an outfit the site has', () => {
    for (const f of [...CLIMBERS, ...WATCHERS]) expect(models.some((m) => m.name === f.model && m.sex === f.sex)).toBe(true);
  });

  it('spreads the climbers up the pole, bottom to top, none past the top', () => {
    for (let i = 1; i < CLIMBERS.length; i++) expect(CLIMBERS[i].at - CLIMBERS[i - 1].at).toBeGreaterThan(2.5);
    expect(CLIMBERS[CLIMBERS.length - 1].at).toBeLessThan(SKY_LENGTH - 2.5);
    expect(CLIMBERS[0].at).toBeGreaterThan(2);
  });

  for (const c of CLIMBERS) {
    describe(c.who, () => {
      const sk = skOf(c.model, c.sex);
      const pose = climberPose(c, sk, foot);

      it('stands with both feet on the pole, one a step above the other', () => {
        const feet = climberFeet(c, sk, foot);
        for (const k of [Joint.FootL, Joint.FootR]) {
          const p = at(pose, k);
          const want = k === Joint.FootL ? feet.left : feet.right;
          expect(p.distanceTo(want)).toBeLessThan(0.01);
          const { out } = offPole(p);
          expect(out).toBeGreaterThan(SKY.radius);
          expect(out).toBeLessThan(SKY.radius + 0.14);
        }
        const l = offPole(at(pose, Joint.FootL)).along;
        const r = offPole(at(pose, Joint.FootR)).along;
        expect(Math.abs(l - r)).toBeGreaterThan(0.2);
        expect(c.lead === 'left' ? l > r : r > l).toBe(true);
      });

      it('keeps the legs the length they are', () => {
        for (const [a, b, len] of [
          [Joint.ThighL, Joint.ShinL, sk.thigh],
          [Joint.ShinL, Joint.FootL, sk.shin],
          [Joint.ThighR, Joint.ShinR, sk.thigh],
          [Joint.ShinR, Joint.FootR, sk.shin],
        ] as const)
          expect(at(pose, a).distanceTo(at(pose, b))).toBeCloseTo(len * c.scale, 3);
      });

      it('stands upright, facing up the pole, head above hips above feet', () => {
        const up = new THREE.Vector3(0, 1, 0).transformDirection(pose.body);
        expect(up.y).toBeGreaterThan(0.98);
        const ahead = new THREE.Vector3(0, 0, 1).transformDirection(pose.body);
        expect(ahead.x).toBeGreaterThan(0.98);
        const head = at(pose, Joint.Head);
        const hip = at(pose, Joint.ThighL);
        expect(head.y).toBeGreaterThan(hip.y + 0.4 * c.scale);
        expect(hip.y).toBeGreaterThan(Math.max(at(pose, Joint.FootL).y, at(pose, Joint.FootR).y) + 0.25 * c.scale);
      });

      it('keeps knees, arms and body out of the pole', () => {
        expect(deepest(pose, sk, c.scale)).toBeLessThan(0.03);
      });
    });
  }

  it('stands the watchers on the lawn by its foot, looking up at the climbers, clear of the pole and the DJ', () => {
    const dj = buskSpots().find((s) => s.kind === 'dj')!;
    for (const w of WATCHERS) {
      const sk = skOf(w.model, w.sex);
      const x = foot.x + w.dx;
      const z = foot.z + w.dz;
      const pose = watcherPose(w, sk, foot, groundAt(x, z));
      const p = new THREE.Vector3().setFromMatrixPosition(pose.body);
      expect(p.y).toBeCloseTo(groundAt(x, z), 5);
      expect(Math.hypot(w.dx, w.dz)).toBeGreaterThan(1.5);
      expect(Math.hypot(w.dx, w.dz)).toBeLessThan(5);
      expect(Math.hypot(dj.x - x, dj.z - z)).toBeGreaterThan(4);
      // faces the pole, head tipped back
      const ahead = new THREE.Vector3(0, 0, 1).transformDirection(pose.body);
      const toward = foot.clone().sub(p).setY(0).normalize();
      expect(ahead.x * toward.x + ahead.z * toward.z).toBeGreaterThan(0.7);
      const head = pose.joints.find((j) => j.k === Joint.Head)!.m;
      const gaze = new THREE.Vector3(0, 0, 1).transformDirection(head);
      expect(gaze.y).toBeGreaterThan(0.6);
      // you bump into them
      expect(postAt(x, z, 0.1, groundAt(x, z) + 1)).not.toBeNull();
    }
  });

  it('lets you walk right up to the pole, and stops you at it', () => {
    expect(postAt(foot.x, foot.z, 0.1, foot.y + 1)).not.toBeNull();
    expect(postAt(foot.x + 1.6, foot.z + 1.6, 0.3, foot.y + 1)).toBeNull();
  });

  it('poses the simple stand-ins too', () => {
    for (const c of CLIMBERS) expect(deepest(climberPose(c, SIMPLE_SKELETON, foot), SIMPLE_SKELETON, c.scale)).toBeLessThan(0.05);
  });
});
