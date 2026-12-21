/* cameraFlow — from one camera to the next without a cut.

   The campus has a camera for everything: behind you, through your eyes,
   round the closet and the garage, over the chess table, along the track,
   up with the flyover. Each says where it wants to be and nothing of where
   the last one was, so going from one to another used to be a jump. Here
   the one before is remembered as it was last drawn, and what it was off by
   from the new one is eased away over about half a second, while the new
   one goes on moving as it likes.

   Round you, it goes round: an orbit about whoever's being looked at (from
   behind your back to in front of you, by way of your side, not through
   you). Anywhere else, it goes straight, turning on the way. It keeps out
   of the walls: if the way there is through something, it's a cut after
   all, as it is from one end of the campus to the other, or when less
   motion's been asked for. Between the ground and the flyover it's a swoop:
   up and then across, or across and then down, over the roofs. */

import * as THREE from 'three';

type Pose = { x: number; y: number; z: number; yaw: number; pitch: number; roll: number };
type Pivot = { x: number; z: number };

export type CameraFlow = {
  /** which camera drew the last frame ('' for none yet), and where it was */
  key: string;
  last: Pose;
  /** easing: how far through, for how long, and which way it's going */
  on: boolean;
  t: number;
  T: number;
  how: 'orbit' | 'line' | 'swoop';
  /** what the last camera was off by, from the new one */
  off: Pose;
  /** and round the pivot: how far round, and how much further out */
  turn: number;
  out: number;
};

const pose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 });
export const makeCameraFlow = (): CameraFlow => ({ key: '', last: pose(), on: false, t: 0, T: 1, how: 'line', off: pose(), turn: 0, out: 0 });

export type CameraFlowOpts = {
  /** just remember where this one is: it's a cut (less motion asked for, or it starts where the camera was) */
  cut?: boolean;
  /** whether a camera can be here, looking this way */
  fits: (x: number, y: number, z: number, yaw: number, pitch: number) => boolean;
  /** who's being looked at, to go round rather than through */
  pivot?: Pivot;
  /** to or from the flyover */
  swoop?: boolean;
};

/** Further than this (m), it isn't a move but another place */
const FAR = 32;
/** Round you, no further off than this */
const ORBIT = 14;
/** Closer to the pivot than this, a camera's at it, and there's no way round it */
const OVER = 0.5;

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const smoother = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * k * (k * (k * 6 - 15) + 10);
};

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
function read(cam: THREE.Camera, out: Pose) {
  euler.setFromQuaternion(cam.quaternion, 'YXZ');
  Object.assign(out, { x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: euler.y, pitch: euler.x, roll: euler.z });
}

/** The camera `k` (0 the last one … 1 the new one, at `to`) of the way over */
function between(f: CameraFlow, to: Pose, k: number, pivot: Pivot | undefined, out: Pose) {
  const { off } = f;
  const w = 1 - smoother(k);
  out.yaw = to.yaw + off.yaw * w;
  out.pitch = to.pitch + off.pitch * w;
  out.roll = to.roll + off.roll * w;
  if (f.how === 'orbit' && pivot) {
    const a = Math.atan2(to.x - pivot.x, to.z - pivot.z) + f.turn * w;
    const R = Math.hypot(to.x - pivot.x, to.z - pivot.z) + f.out * w;
    out.x = pivot.x + Math.sin(a) * R;
    out.z = pivot.z + Math.cos(a) * R;
    out.y = to.y + off.y * w;
    return;
  }
  // (a swoop: up first and then across, or across and then down)
  const up = off.y < 0;
  const wy = f.how !== 'swoop' ? w : 1 - smoother(up ? k / 0.75 : (k - 0.25) / 0.75);
  const wx = f.how !== 'swoop' ? w : 1 - smoother(up ? (k - 0.25) / 0.75 : k / 0.75);
  out.x = to.x + off.x * wx;
  out.y = to.y + off.y * wy;
  out.z = to.z + off.z * wx;
}

const to = pose();
const mid = pose();

/** How the last camera gets to the new one (at `to`), if there's a way */
function start(f: CameraFlow, o: CameraFlowOpts): boolean {
  const { last, off } = f;
  Object.assign(off, { x: last.x - to.x, y: last.y - to.y, z: last.z - to.z, yaw: wrap(last.yaw - to.yaw), pitch: last.pitch - to.pitch, roll: wrap(last.roll - to.roll) });
  const far = Math.hypot(off.x, off.y, off.z);
  const turned = Math.abs(off.yaw) + Math.abs(off.pitch);
  f.t = 0;
  if (o.swoop) {
    f.how = 'swoop';
    f.T = 1.7;
    return clear(f, o, far);
  }
  if (far > FAR) return false;
  f.T = Math.min(1.1, 0.4 + far * 0.035 + turned * 0.12);
  const p = o.pivot;
  if (p) {
    const r0 = Math.hypot(last.x - p.x, last.z - p.z);
    const r1 = Math.hypot(to.x - p.x, to.z - p.z);
    f.turn = wrap(Math.atan2(last.x - p.x, last.z - p.z) - Math.atan2(to.x - p.x, to.z - p.z));
    // (both looking at who it goes round, so it turns as far as it goes)
    if (Math.min(r0, r1) > OVER && Math.max(r0, r1) < ORBIT && Math.abs(wrap(off.yaw - f.turn)) < 0.9) {
      const yaw = off.yaw;
      off.yaw = f.turn + wrap(yaw - f.turn);
      f.out = r0 - r1;
      f.how = 'orbit';
      if (clear(f, o, Math.abs(f.turn) * Math.max(r0, r1) + Math.abs(f.out) + Math.abs(off.y))) return true;
      off.yaw = yaw;
    }
  }
  f.how = 'line';
  return clear(f, o, far);
}

/** Whether the way over is clear, `long` metres of it, looked at as often as
    it'd be in a wall (it's twice as quick in the middle as on the whole) */
function clear(f: CameraFlow, o: CameraFlowOpts, long: number): boolean {
  const n = Math.min(120, Math.max(10, Math.ceil((long * 1.9) / 0.35)));
  for (let i = 1; i < n; i++) {
    between(f, to, i / n, o.pivot, mid);
    if (!o.fits(mid.x, mid.y, mid.z, mid.yaw, mid.pitch)) return false;
  }
  return true;
}

/**
 * The camera's been put where `key`'s wants it: if another one drew the
 * last frame, ease over from there. Call it every frame, after the camera's
 * been set (and before anything's worked out from where it is). Says
 * whether it's on its way.
 */
export function flowCamera(f: CameraFlow, cam: THREE.Camera, key: string, dt: number, o: CameraFlowOpts): boolean {
  read(cam, to);
  if (key !== f.key) {
    f.on = !o.cut && f.key !== '' && start(f, o);
    f.key = key;
  } else if (o.cut) f.on = false;
  if (f.on) {
    f.t += dt;
    if (f.t >= f.T) f.on = false;
  }
  if (!f.on) {
    Object.assign(f.last, to);
    return false;
  }
  // (the new one's moved on since the way was looked at: nearer it, if it's in something here)
  let k = f.t / f.T;
  between(f, to, k, o.pivot, mid);
  for (let i = 0; i < 8 && k < 1 && !o.fits(mid.x, mid.y, mid.z, mid.yaw, mid.pitch); i++) {
    k = Math.min(1, k + 0.12);
    between(f, to, k, o.pivot, mid);
  }
  f.t = k * f.T;
  cam.position.set(mid.x, mid.y, mid.z);
  cam.rotation.set(mid.pitch, mid.yaw, mid.roll, 'YXZ');
  Object.assign(f.last, mid);
  return true;
}
