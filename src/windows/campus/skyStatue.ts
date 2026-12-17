/* skyStatue — Jonathan Borofsky's Walking to the Sky, by Warner Hall: a
   stainless steel pole 20 inches across, rising 100 ft at 75 degrees and
   pointing east, with seven life-size people in painted fibreglass walking
   up it and three more on the lawn at its foot looking up at them
   (The Tartan, 27 March 2006; Public Art Fund; Wikipedia). The ones the
   sources name are on it: a little girl, a businesswoman and a young man in
   a T-shirt. Who the rest are, and the order they climb in, is a guess.

   This file knows no meshes: where the pole is, who the ten are and how
   each one stands, as the joints of a MakeHuman figure (humans.ts) or the
   simple stand-in, the same way Crowd.tsx poses the people. The poses are
   worked out once; they're statues. WalkingToTheSky.tsx draws them. */

import * as THREE from 'three';
import { Joint, type Skeleton } from './humans';

/** The pole: 100 ft high (so 31.6 m long at 75°), 0.51 m across */
export const SKY = {
  lean: (15 * Math.PI) / 180,
  height: 30.5,
  radius: 0.254,
  /** which way it points, on the ground (east: +x) */
  heading: [1, 0] as [number, number],
};
export const SKY_LENGTH = SKY.height / Math.cos(SKY.lean);

/** Up the pole, a unit vector */
export function skyDir(): THREE.Vector3 {
  const [hx, hz] = SKY.heading;
  return new THREE.Vector3(hx * Math.sin(SKY.lean), Math.cos(SKY.lean), hz * Math.sin(SKY.lean));
}

/** Square to the pole, in its upright plane, on its upper (walking) side */
export function skyUp(): THREE.Vector3 {
  const [hx, hz] = SKY.heading;
  return new THREE.Vector3(-hx * Math.cos(SKY.lean), Math.sin(SKY.lean), -hz * Math.cos(SKY.lean));
}

/** A painted figure: which MakeHuman outfit (humans.ts), how big against a
    grown-up, and its colours (sRGB): skin, hair, top, bottom */
export type Look = {
  who: string;
  model: string;
  sex: 'male' | 'female';
  scale: number;
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  heavy: number;
};

/** One walking up: their back foot this far along the pole (m), and which
    foot leads */
export type Climber = Look & { at: number; lead: 'left' | 'right' };
/** One watching: where they stand from the foot of the pole (m east,
    south), and how far up the pole they look */
export type Watcher = Look & { dx: number; dz: number; lookAt: number };

/** Bottom to top */
export const CLIMBERS: Climber[] = [
  { who: 'a young man in a T-shirt', model: 'white-tee', sex: 'male', scale: 1, skin: '#c99a7b', hair: '#231a14', top: '#ecebe6', bottom: '#38496a', heavy: 0.05, at: 4.2, lead: 'left' },
  { who: 'a businesswoman', model: 'sweater', sex: 'female', scale: 1, skin: '#e2b99c', hair: '#5a3a24', top: '#3d404a', bottom: '#33363e', heavy: 0.1, at: 8, lead: 'right' },
  { who: 'a man in a suit jacket', model: 'jacket', sex: 'male', scale: 1, skin: '#8a5a3e', hair: '#141110', top: '#273047', bottom: '#2e323b', heavy: 0.25, at: 11.8, lead: 'left' },
  { who: 'a little girl', model: 'tee-shorts', sex: 'female', scale: 0.72, skin: '#e8c0a4', hair: '#3a2617', top: '#d8586f', bottom: '#f0d9de', heavy: 0, at: 15.4, lead: 'right' },
  { who: 'a woman in a red top', model: 'tee-jeans', sex: 'female', scale: 1, skin: '#b9876a', hair: '#1c1512', top: '#b3302d', bottom: '#45608a', heavy: 0.15, at: 19.2, lead: 'left' },
  { who: 'an older man', model: 'polo-cargo', sex: 'male', scale: 1, skin: '#dcae90', hair: '#a9a59f', top: '#5d7a52', bottom: '#a8946c', heavy: 0.45, at: 23, lead: 'right' },
  { who: 'a man in a blue shirt', model: 'shirt', sex: 'male', scale: 1, skin: '#d4a284', hair: '#2a1f17', top: '#6b8fc4', bottom: '#4a4a50', heavy: 0.1, at: 26.8, lead: 'left' },
];

/** On the lawn by the foot of the pole, the side it rises away from */
export const WATCHERS: Watcher[] = [
  { who: 'a man', model: 'tee-jeans', sex: 'male', scale: 1, skin: '#c48f6c', hair: '#2b2119', top: '#4e6e4c', bottom: '#3b4258', heavy: 0.2, dx: -3.2, dz: 1.3, lookAt: 14 },
  { who: 'a woman', model: 'sport', sex: 'female', scale: 1, skin: '#f0c9ae', hair: '#7a5232', top: '#e3c45a', bottom: '#2f3240', heavy: 0.05, dx: -2.4, dz: -1.9, lookAt: 20 },
  { who: 'a boy', model: 'white-tee', sex: 'male', scale: 0.7, skin: '#a87452', hair: '#191311', top: '#2f6fb0', bottom: '#5a5f6b', heavy: 0, dx: -4.1, dz: -0.5, lookAt: 9 },
];

/** Room each watcher takes on the lawn, for bumping into */
export const WATCHER_RADIUS = 0.3;

/** A joint's place: `m` puts the joint (its pivot at the origin) in the
    world, and `p` is where that pivot is on the figure at rest */
export type JointAt = { k: number; m: THREE.Matrix4; p: [number, number, number] };
export type Pose = { body: THREE.Matrix4; joints: JointAt[] };

/** How each limb is turned, as in Crowd.tsx: [rx, rz] where it meets the
    body (negative rx swings it forward, rz out to the side, + for the
    left), the bend at the knee (+ folds the shin back) or elbow (−
    folds the forearm forward), and the end (ankle; how far the forearm
    turns in) */
type Limb = { rx: number; rz: number; bend: number; end: number };
type Limbs = { legL: Limb; legR: Limb; armL: Limb; armR: Limb; nod: number; turn: number };

const e = new THREE.Euler();
const j = new THREE.Matrix4();
function joint(parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder = 'XYZ') {
  e.set(rx, ry, rz, order);
  j.makeRotationFromEuler(e).setPosition(x, y, z);
  return new THREE.Matrix4().multiplyMatrices(parent, j);
}

/** Every joint of a figure in these limbs, as Crowd.tsx writes them */
function jointsOf(body: THREE.Matrix4, sk: Skeleton, L: Limbs, legs?: LegFrames[]): JointAt[] {
  const out: JointAt[] = [{ k: Joint.Body, m: body, p: [0, 0, 0] }];
  const [hx, hy, hz] = sk.hip;
  for (let side = 0; side < 2; side++) {
    const l = side ? L.legR : L.legL;
    const x = side ? -hx : hx;
    const set = legs?.[side];
    const thigh = set ? new THREE.Matrix4().multiplyMatrices(body, set.thigh) : joint(body, x, hy, hz, l.rx, 0, l.rz);
    const shin = set ? new THREE.Matrix4().multiplyMatrices(body, set.shin) : joint(thigh, 0, -sk.thigh, 0, l.bend, 0, 0);
    const foot = set ? new THREE.Matrix4().multiplyMatrices(body, set.foot) : joint(shin, 0, -sk.shin, 0, l.end, 0, 0);
    out.push({ k: Joint.ThighL + side, m: thigh, p: [x, hy, hz] });
    out.push({ k: Joint.ShinL + side, m: shin, p: [x, hy - sk.thigh, hz] });
    out.push({ k: Joint.FootL + side, m: foot, p: [x, hy - sk.thigh - sk.shin, hz] });
  }
  const [ax, ay, az] = sk.shoulder;
  for (let side = 0; side < 2; side++) {
    const l = side ? L.armR : L.armL;
    const x = side ? -ax : ax;
    const upper = joint(body, x, ay, az, l.rx, 0, l.rz);
    const fore = joint(upper, 0, -sk.upper, 0, l.bend, 0, l.end);
    const hand = joint(fore, 0, -sk.fore, 0, 0, 0, 0);
    out.push({ k: Joint.UpperL + side, m: upper, p: [x, ay, az] });
    out.push({ k: Joint.ForeL + side, m: fore, p: [x, ay - sk.upper, az] });
    out.push({ k: Joint.HandL + side, m: hand, p: [x, ay - sk.upper - sk.fore, az] });
  }
  const [nx, ny, nz] = sk.neck;
  out.push({ k: Joint.Head, m: joint(body, nx, ny, nz, L.nod, L.turn, 0, 'YXZ'), p: [nx, ny, nz] });
  return out;
}

/** A leg's three joints, in the body's own frame */
type LegFrames = { thigh: THREE.Matrix4; shin: THREE.Matrix4; foot: THREE.Matrix4 };

const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
function frame(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, at: THREE.Vector3) {
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(at);
}

/** A leg from the hip to an ankle at `ankle` (both in the body's frame),
    the knee bent toward `knee` (a direction: ahead, and out for a knee
    turned out), the toes pointing along `toes` */
export function legFrames(hip: THREE.Vector3, ankle: THREE.Vector3, thigh: number, shin: number, knee: THREE.Vector3, toes: THREE.Vector3): LegFrames {
  const span = ankle.clone().sub(hip);
  const d = Math.min(thigh + shin - 1e-4, Math.max(Math.abs(thigh - shin) + 1e-4, span.length()));
  const u = span.normalize();
  const w = knee.clone().addScaledVector(u, -knee.dot(u)).normalize();
  const cosA = (thigh * thigh + d * d - shin * shin) / (2 * thigh * d);
  const kneeAt = hip.clone().addScaledVector(u, thigh * cosA).addScaledVector(w, thigh * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
  const ankleAt = hip.clone().addScaledVector(u, d);
  // thigh: its length up the y axis, the knee's front on z, x across (its left)
  Y.copy(hip).sub(kneeAt).normalize();
  Z.copy(w).addScaledVector(Y, -w.dot(Y)).normalize();
  X.crossVectors(Y, Z);
  const t = frame(X, Y, Z, hip);
  // shin: folded about the same x
  Y.copy(kneeAt).sub(ankleAt).normalize();
  Z.crossVectors(X, Y);
  const s = frame(X, Y, Z, kneeAt);
  // foot: toes along `toes`, square to the same x
  Z.copy(toes).addScaledVector(X, -toes.dot(X)).normalize();
  Y.crossVectors(Z, X);
  const f = frame(X, Y, Z, ankleAt);
  return { thigh: t, shin: s, foot: f };
}

/** How far the ankle is off the pole's surface, and how far a foot steps up it */
const STEP = 0.34;
/** The feet close together on the pole, as on a narrow beam */
const FEET_APART = 0.55;
/** Toes tipped up the slope, as far as an ankle goes */
const TOES_UP = 0.6;
/** The hips this far ahead of the back foot (m), and the leading knee
    turned out this far (against 1 ahead) */
const HIP_AHEAD = -0.05;
const KNEE_OUT = 0.6;

/** Where a climber's two ankles go: on the pole's upper side, the back one
    at `at` and the leading one a step further up */
export function climberFeet(c: Climber, sk: Skeleton, foot: THREE.Vector3) {
  const dir = skyDir();
  const up = skyUp();
  const [hx, hz] = SKY.heading;
  // the figure's left, looking up the pole
  const left = new THREE.Vector3(hz, 0, -hx);
  const ankle = (sk.hip[1] - sk.thigh - sk.shin) * c.scale;
  const apart = sk.hip[0] * FEET_APART * c.scale;
  const on = Math.sqrt(SKY.radius * SKY.radius - apart * apart) + ankle;
  const at = (s: number, side: number) =>
    foot.clone().addScaledVector(dir, s).addScaledVector(up, on).addScaledVector(left, side * apart);
  const leadLeft = c.lead === 'left';
  return {
    left: at(leadLeft ? c.at + STEP * c.scale : c.at, 1),
    right: at(leadLeft ? c.at : c.at + STEP * c.scale, -1),
  };
}

/** A climber, upright, mid-stride up the pole: the leading knee high, the
    back leg nearly straight, arms swinging against the legs */
export function climberPose(c: Climber, sk: Skeleton, foot: THREE.Vector3): Pose {
  const s = c.scale;
  const feet = climberFeet(c, sk, foot);
  const back = c.lead === 'left' ? feet.right : feet.left;
  const lead = c.lead === 'left' ? feet.left : feet.right;
  const [hx, hz] = SKY.heading;
  const yaw = Math.atan2(hx, hz);
  const lean = 0.1;
  // the hips: most of the way over the leading foot, high enough that the
  // back leg is all but straight
  const along = (v: THREE.Vector3) => v.x * hx + v.z * hz;
  const reach = (sk.thigh + sk.shin) * s * 0.965;
  const fwd = along(back) + HIP_AHEAD * s;
  const run = fwd - along(back);
  const hipY = back.y + Math.sqrt(Math.max(0, reach * reach - run * run));
  const mid = back.clone().lerp(lead, 0.5);
  const hip = new THREE.Vector3(mid.x + (fwd - along(mid)) * hx, hipY, mid.z + (fwd - along(mid)) * hz);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, 0, 'YXZ'));
  const scale = new THREE.Vector3(s, s, s);
  // the body's origin, so its hips (at rest, sk.hip[1] up) land on `hip`
  const origin = hip.clone().sub(new THREE.Vector3(0, sk.hip[1] * s, 0).applyQuaternion(q));
  const body = new THREE.Matrix4().compose(origin, q, scale);
  const inv = body.clone().invert();
  const leadLeft = c.lead === 'left';
  const legs = [0, 1].map((side) => {
    const x = side ? -sk.hip[0] : sk.hip[0];
    const out = side ? -1 : 1;
    const leading = side ? !leadLeft : leadLeft;
    const target = (side ? feet.right : feet.left).clone().applyMatrix4(inv);
    // the leading knee turned out, to come up beside the pole, not into it
    const knee = new THREE.Vector3(out * (leading ? KNEE_OUT : 0.12), 0, 1);
    const toes = new THREE.Vector3(out * 0.12, Math.sin(TOES_UP), Math.cos(TOES_UP));
    return legFrames(new THREE.Vector3(x, sk.hip[1], sk.hip[2]), target, sk.thigh, sk.shin, knee, toes);
  });
  const still: Limb = { rx: 0, rz: 0, bend: 0, end: 0 };
  // arms swing against the legs: the arm on the side of the back foot comes forward
  const fore = (rx: number): Limb => ({ rx, rz: 0.1, bend: -0.55, end: 0 });
  const L: Limbs = {
    legL: still,
    legR: still,
    armL: leadLeft ? fore(0.35) : fore(-0.55),
    armR: leadLeft ? fore(-0.55) : fore(0.35),
    // eyes up the pole
    nod: -0.35,
    turn: 0,
  };
  L.armR = { ...L.armR, rz: -L.armR.rz };
  return { body, joints: jointsOf(body, sk, L, legs) };
}

/** A watcher, on the lawn at `g`, leaning back a little with their head
    tipped up at the climbers */
export function watcherPose(w: Watcher, sk: Skeleton, foot: THREE.Vector3, g: number): Pose {
  const s = w.scale;
  const x = foot.x + w.dx;
  const z = foot.z + w.dz;
  const target = foot.clone().addScaledVector(skyDir(), w.lookAt);
  const yaw = Math.atan2(target.x - x, target.z - z);
  const lean = -0.08;
  const eye = g + sk.neck[1] * s + 0.12 * s;
  const pitch = Math.atan2(target.y - eye, Math.hypot(target.x - x, target.z - z));
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, 0, 'YXZ'));
  const body = new THREE.Matrix4().compose(new THREE.Vector3(x, g, z), q, new THREE.Vector3(s, s, s));
  const hang = (rz: number): Limb => ({ rx: 0.05, rz, bend: -0.12, end: 0.1 });
  const L: Limbs = {
    legL: { rx: -0.04, rz: 0.04, bend: 0.04, end: 0 },
    legR: { rx: 0.04, rz: -0.04, bend: 0.04, end: 0 },
    armL: hang(0.1),
    armR: hang(-0.1),
    // the neck takes what the lean back doesn't (it goes only so far)
    nod: -Math.min(0.85, Math.max(0, pitch + lean)),
    turn: 0,
  };
  return { body, joints: jointsOf(body, sk, L) };
}

/** Where a joint's pivot is in the world */
export function jointPoint(a: JointAt): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(a.m);
}

/** The simple figure Crowd.tsx stands in with, as a skeleton, 1.75 m tall */
export const SIMPLE_SKELETON: Skeleton = {
  hip: [0.09, 0.935, 0],
  thigh: 0.44,
  shin: 0.43,
  shoulder: [0.2, 1.42, 0],
  upper: 0.28,
  fore: 0.26,
  neck: [0, 1.47, 0],
  height: 1.75,
  back: -0.1,
};
