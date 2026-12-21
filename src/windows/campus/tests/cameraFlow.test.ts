/* From one camera to the next (cameraFlow.ts): over by degrees, round you
   rather than through you, and never by way of a wall. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { flowCamera, makeCameraFlow, type CameraFlowOpts } from '../cameraFlow';

const DT = 1 / 60;
const open: CameraFlowOpts = { fits: () => true };

/** a camera at a spot, looking at another */
function cam(x: number, y: number, z: number, lx: number, ly: number, lz: number) {
  const c = new THREE.PerspectiveCamera(70, 1.6);
  c.position.set(x, y, z);
  c.lookAt(lx, ly, lz);
  return c;
}

/** From the first camera to the second: every place it's drawn from */
function go(from: THREE.Camera, to: THREE.Camera, o: CameraFlowOpts, seconds = 2.5) {
  const f = makeCameraFlow();
  const c = new THREE.PerspectiveCamera(70, 1.6);
  const at: { p: THREE.Vector3; q: THREE.Quaternion; easing: boolean }[] = [];
  const frame = (where: THREE.Camera, key: string) => {
    c.position.copy(where.position);
    c.quaternion.copy(where.quaternion);
    const easing = flowCamera(f, c, key, DT, o);
    at.push({ p: c.position.clone(), q: c.quaternion.clone(), easing });
  };
  frame(from, 'a');
  for (let t = 0; t < seconds; t += DT) frame(to, 'b');
  return at;
}
const step = (at: ReturnType<typeof go>) => Math.max(...at.slice(1).map((s, i) => s.p.distanceTo(at[i].p)));
const turn = (at: ReturnType<typeof go>) => Math.max(...at.slice(1).map((s, i) => s.q.angleTo(at[i].q)));

describe('one camera to the next', () => {
  const behind = cam(0, 2.4, 5, 0, 1.4, 0);
  const eyes = cam(0, 1.66, 0, 0, 1.6, -5);
  const front = cam(0.4, 1.3, -3.2, 0, 0.9, 0);

  it('goes from behind you into your eyes and ends up right there', () => {
    const at = go(behind, eyes, open);
    expect(step(at)).toBeLessThan(0.4);
    const last = at[at.length - 1];
    expect(last.easing).toBe(false);
    expect(last.p.distanceTo(eyes.position)).toBeLessThan(1e-9);
    expect(last.q.angleTo(eyes.quaternion)).toBeLessThan(1e-6);
  });

  it('goes round you to your front, looking at you all the way', () => {
    const at = go(behind, front, { ...open, pivot: { x: 0, z: 0 } });
    expect(turn(at)).toBeLessThan(0.16);
    for (const s of at) {
      expect(Math.hypot(s.p.x, s.p.z)).toBeGreaterThan(3);
      const look = new THREE.Vector3(0, 0, -1).applyQuaternion(s.q);
      const to = new THREE.Vector3(0, 1.2, 0).sub(s.p).normalize();
      expect(look.angleTo(to)).toBeLessThan(0.45);
    }
  });

  it('cuts, when less motion is asked for, or it is another place altogether', () => {
    expect(go(behind, front, { ...open, cut: true })[1].p.distanceTo(front.position)).toBeLessThan(1e-9);
    const there = cam(90, 2.4, 5, 90, 1.4, 0);
    expect(go(behind, there, open)[1].p.distanceTo(there.position)).toBeLessThan(1e-9);
  });

  it('is never in a wall: the other way over, or a cut', () => {
    // a wall down one side of you, across the way round and the way through
    const wall = (x: number, _y: number, z: number) => Math.abs(z) < 0.2 && x > -9;
    const fits = (x: number, y: number, z: number) => !wall(x, y, z);
    const at = go(behind, front, { fits, pivot: { x: 0, z: 0 } });
    for (const s of at) expect(wall(s.p.x, s.p.y, s.p.z)).toBe(false);
    expect(at[1].p.distanceTo(front.position)).toBeLessThan(1e-9);
  });

  it('keeps out of what comes into the way once it has set off', () => {
    const f = makeCameraFlow();
    const c = new THREE.PerspectiveCamera(70, 1.6);
    let up = false;
    const inWall = (z: number) => up && z > 1.5 && z < 3;
    const frame = (where: THREE.Camera, key: string) => {
      c.position.copy(where.position);
      c.quaternion.copy(where.quaternion);
      flowCamera(f, c, key, DT, { fits: (_x, _y, z) => !inWall(z) });
      expect(inWall(c.position.z)).toBe(false);
    };
    frame(behind, 'a');
    for (let i = 0; i < 60; i++) {
      up = i > 8;
      frame(eyes, 'b');
    }
  });

  it('swoops up to the flyover before it goes across, and across before it comes down', () => {
    const sky = cam(200, 210, -300, 0, 25, 0);
    const rise = go(behind, sky, { ...open, swoop: true });
    const half = rise[Math.round(0.35 / DT)];
    expect(half.p.y / 210).toBeGreaterThan(Math.hypot(half.p.x, half.p.z - 5) / 360 + 0.02);
    const fall = go(sky, behind, { ...open, swoop: true });
    const late = fall[Math.round(1.2 / DT)];
    expect((late.p.y - 2.4) / 210).toBeGreaterThan(Math.hypot(late.p.x, late.p.z - 5) / 360);
  });

  it('turns back half way without a jump', () => {
    const f = makeCameraFlow();
    const c = new THREE.PerspectiveCamera(70, 1.6);
    const was = new THREE.Vector3().copy(behind.position);
    let worst = 0;
    for (let i = 0; i < 80; i++) {
      const which = i < 2 || i > 18 ? behind : eyes;
      c.position.copy(which.position);
      c.quaternion.copy(which.quaternion);
      flowCamera(f, c, which === eyes ? 'b' : 'a', DT, open);
      worst = Math.max(worst, c.position.distanceTo(was));
      was.copy(c.position);
    }
    expect(worst).toBeLessThan(0.45);
  });
});
