/* bayCrew — San Francisco's own people: not the crowd that walks about, but
   someone at something. The pickleball players, the anglers on the piers,
   whoever has the tiller of a sailboat, the gripman. Each is one of the
   campus's figures (humans.ts) on a set of joints of their own, posed here
   by what they're doing.

   A pose is a list of angles that the joints ease into, so nobody snaps
   from one thing to the next; the legs of someone on the move come from
   their stride (gait.ts), and a hand that has something to reach for is
   put there. */

import * as THREE from 'three';
import { legAt, standing, standingHeight, strideAt, type Leg, type LegSize } from './gait';
import { reachRig } from './contact';
import { Joint, type HumanCrowd, type HumanSet, type Skeleton } from './humans';

/** How far the trunk's joint is over the hips (m) */
const SPINE = 0.08;

/** The angles of a pose. Legs: + swings a thigh back, + folds a knee, +
    points a toe down. Arms: − swings one forward, `Out` lifts it out to its
    own side, `In` turns the forearm in across the body; − folds an elbow.
    Trunk and head: + bends forward, turns to their left, tips to their right. */
export type Stance = {
  hipL: number; hipR: number; outL: number; outR: number; kneeL: number; kneeR: number; footL: number; footR: number;
  armL: number; armR: number; armOutL: number; armOutR: number; armInL: number; armInR: number; elbowL: number; elbowR: number;
  bend: number; twist: number; tip: number; nod: number; look: number;
  /** the whole body: pitched forward, rolled, and how high the hips are over what they stand (or sit) on; 0: as the legs have them */
  pitch: number; roll: number; hips: number;
};

const REST: Stance = {
  hipL: 0, hipR: 0, outL: 0.03, outR: 0.03, kneeL: 0.03, kneeR: 0.03, footL: 0, footR: 0,
  armL: 0.02, armR: 0.02, armOutL: 0.1, armOutR: 0.1, armInL: 0, armInR: 0, elbowL: -0.18, elbowR: -0.18,
  bend: 0.02, twist: 0, tip: 0, nod: 0.04, look: 0,
  pitch: 0, roll: 0, hips: 0,
};
const KEYS = Object.keys(REST) as (keyof Stance)[];

/** What everyone here does: a stance, and how it moves in time */
export const STANCES = {
  /** knees soft, weight forward, paddle up in front */
  ready: { hipL: -0.62, hipR: -0.62, outL: 0.2, outR: 0.2, kneeL: 0.86, kneeR: 0.86, footL: -0.24, footR: -0.24, armL: -0.55, armR: -0.62, armOutL: 0.18, armOutR: 0.22, armInL: 0.5, armInR: 0.35, elbowL: -1.25, elbowR: -1.15, bend: 0.34, nod: -0.22 },
  /** a paddle hanging from one hand, between points */
  wait: { hipL: -0.06, hipR: 0.02, kneeL: 0.12, footL: -0.06, armOutL: 0.16, elbowL: -0.3, armR: -0.12, elbowR: -0.55 },
  /** a rod held out over the rail in both hands */
  angle: { hipL: -0.1, hipR: 0.03, kneeL: 0.18, footL: -0.08, armL: -0.95, armR: -0.42, armInL: 0.35, armInR: 0.4, armOutL: 0.12, armOutR: 0.2, elbowL: -0.95, elbowR: -1.35, bend: 0.12, nod: 0.24 },
  /** sat down: on a folding chair, a bench, a thwart */
  sit: { hipL: -1.5, hipR: -1.5, outL: 0.12, outR: 0.12, kneeL: 1.45, kneeR: 1.45, armL: -0.5, armR: -0.5, elbowL: -0.85, elbowR: -0.85, armInL: 0.3, armInR: 0.3, bend: 0.12, hips: 0.46 },
  /** sat up on the windward side of a sailboat, an arm to the tiller */
  helm: { hipL: -1.4, hipR: -1.35, outL: 0.16, outR: 0.12, kneeL: 1.2, kneeR: 1.25, armL: -0.55, armOutL: 0.55, elbowL: -0.35, armR: -0.7, elbowR: -0.7, bend: 0.1, hips: 0.4 },
  /** at a wheel */
  wheel: { armL: -1.05, armR: -1.05, elbowL: -0.55, elbowR: -0.55, armInL: 0.25, armInR: 0.25, bend: 0.1 },
  /** low on a board, side on, arms out */
  board: { hipL: -0.95, hipR: -0.8, outL: 0.36, outR: 0.36, kneeL: 1.35, kneeR: 1.3, footL: -0.36, footR: -0.42, armL: -0.3, armR: -0.2, armOutL: 1.05, armOutR: 0.95, elbowL: -0.5, elbowR: -0.55, bend: 0.38, nod: -0.15 },
  /** leaning back against a kite's pull, both hands on the bar */
  harness: { hipL: -0.55, hipR: -0.4, outL: 0.3, outR: 0.3, kneeL: 0.5, kneeR: 0.35, footL: -0.1, footR: -0.1, armL: -1.35, armR: -1.35, armInL: 0.2, armInR: 0.2, elbowL: -0.45, elbowR: -0.45, bend: -0.05, pitch: -0.55, nod: 0.2 },
  /** face down on a board, arms reaching ahead to paddle */
  prone: { hipL: 0.04, hipR: 0.04, footL: 1.1, footR: 1.1, armL: -2.5, armR: -2.5, armOutL: 0.35, armOutR: 0.35, elbowL: -0.5, elbowR: -0.5, bend: -0.28, nod: -0.75, pitch: 1.5, hips: 0.12 },
  /** a string in the hands, watching something high up */
  kite: { hipL: -0.08, kneeL: 0.1, armL: -1.5, armR: -1.2, armInL: 0.35, armInR: 0.35, elbowL: -0.9, elbowR: -1.1, bend: -0.08, nod: -0.55 },
  /** hanging on to a pole outside a cable car, leaning out */
  hang: { armR: -1.9, armOutR: 0.55, elbowR: -0.55, roll: 0.1, hipL: -0.08, kneeL: 0.14, footL: -0.05, look: 0.4 },
  /** the grip's lever, hauled back */
  grip: { armL: -0.85, armR: -0.85, elbowL: -0.75, elbowR: -0.75, armInL: 0.3, armInR: 0.3, hipL: -0.2, hipR: 0.12, kneeL: 0.25, bend: 0.08 },
  /** an arm up to somebody */
  wave: { armR: -2.5, armOutR: 0.6, elbowR: -0.55 },
  /** both arms up */
  cheer: { armL: -2.7, armR: -2.7, armOutL: 0.4, armOutR: 0.4, elbowL: -0.35, elbowR: -0.35, bend: -0.08, nod: -0.2 },
  /** holding up what was caught */
  show: { armL: -1.3, armR: -1.45, armInL: 0.3, armInR: 0.4, elbowL: -0.7, elbowR: -0.55, nod: 0.18 },
  /** tai chi: four postures, gone through slowly */
  chi1: { hipL: -0.62, hipR: -0.62, outL: 0.24, outR: 0.24, kneeL: 0.9, kneeR: 0.9, footL: -0.28, footR: -0.28, armL: -1.15, armR: -1.15, armInL: 0.85, armInR: 0.85, elbowL: -0.85, elbowR: -0.85 },
  chi2: { hipL: -0.95, hipR: 0.22, outL: 0.2, outR: 0.26, kneeL: 1.15, kneeR: 0.4, footL: -0.2, footR: -0.35, armL: -1.45, armR: -0.35, armInL: 0.6, elbowL: -0.7, armOutR: 0.4, elbowR: -0.4, twist: 0.3 },
  chi3: { hipL: 0.2, hipR: -0.85, outL: 0.26, outR: 0.2, kneeL: 0.35, kneeR: 1.05, footL: -0.3, footR: -0.2, armL: -0.4, armR: -1.55, armOutL: 0.75, armOutR: 0.15, elbowL: -0.25, elbowR: -0.2, twist: -0.35 },
  chi4: { hipL: -0.3, hipR: -0.3, kneeL: 0.5, kneeR: 0.5, footL: -0.2, footR: -0.2, armL: -2.1, armR: -2.1, armOutL: 0.75, armOutR: 0.75, elbowL: -0.5, elbowR: -0.5, nod: -0.15 },
} satisfies Record<string, Partial<Stance>>;
export type StanceName = keyof typeof STANCES;

const leg: Leg = { hip: 0, knee: 0, ankle: 0 };
const aim = new THREE.Vector3();

/** One figure's joints */
export class Puppet {
  /** where they stand, and (rotation.y) which way they face: ahead is +z, turned */
  readonly root = new THREE.Object3D();
  private readonly body = new THREE.Object3D();
  private readonly spine = new THREE.Object3D();
  private readonly neck = new THREE.Object3D();
  private readonly hip = [new THREE.Object3D(), new THREE.Object3D()];
  private readonly knee = [new THREE.Object3D(), new THREE.Object3D()];
  private readonly ankle = [new THREE.Object3D(), new THREE.Object3D()];
  private readonly shoulder = [new THREE.Object3D(), new THREE.Object3D()];
  readonly elbow = [new THREE.Object3D(), new THREE.Object3D()];
  /** the palms, and what's held in them (+y back up the forearm) */
  readonly hand = [new THREE.Object3D(), new THREE.Object3D()];
  private rest: { spine: THREE.Vector3; neck: THREE.Vector3; hip: THREE.Vector3[]; knee: THREE.Vector3[]; ankle: THREE.Vector3[]; shoulder: THREE.Vector3[]; elbow: THREE.Vector3[] };
  readonly size: LegSize;
  private readonly now: Stance = { ...REST };
  private readonly want: Stance = { ...REST };
  private phase = 0;
  private walk = 0;
  private fresh = true;

  constructor(sk: Skeleton) {
    const pair = (f: (s: number) => THREE.Vector3) => [f(1), f(-1)];
    const [hx, hy, hz] = sk.hip;
    const [sx, sy, sz] = sk.shoulder;
    const spineY = hy + SPINE;
    this.rest = {
      spine: new THREE.Vector3(0, spineY, 0),
      neck: new THREE.Vector3(...sk.neck),
      hip: pair((s) => new THREE.Vector3(s * hx, hy, hz)),
      knee: pair((s) => new THREE.Vector3(s * hx, hy - sk.thigh, hz)),
      ankle: pair((s) => new THREE.Vector3(s * hx, hy - sk.thigh - sk.shin, hz)),
      shoulder: pair((s) => new THREE.Vector3(s * sx, sy, sz)),
      elbow: pair((s) => new THREE.Vector3(s * sx, sy - sk.upper, sz)),
    };
    this.size = { thigh: sk.thigh, shin: sk.shin, foot: hy - sk.thigh - sk.shin, toe: 0.16, heel: 0.07 };
    this.root.add(this.body);
    this.body.add(this.spine);
    this.spine.position.set(0, SPINE, 0);
    this.spine.add(this.neck);
    this.neck.position.set(sk.neck[0], sk.neck[1] - spineY, sk.neck[2]);
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1;
      this.body.add(this.hip[i]);
      this.hip[i].position.set(s * hx, 0, hz);
      this.hip[i].add(this.knee[i]);
      this.knee[i].position.y = -sk.thigh;
      this.knee[i].add(this.ankle[i]);
      this.ankle[i].position.y = -sk.shin;
      this.spine.add(this.shoulder[i]);
      this.shoulder[i].position.set(s * sx, sy - spineY, sz);
      this.shoulder[i].add(this.elbow[i]);
      this.elbow[i].position.y = -sk.upper;
      this.elbow[i].add(this.hand[i]);
      this.hand[i].position.y = -(sk.fore + 0.06);
    }
  }

  /** Start on someone new: no easing out of the last one's pose */
  renew() {
    this.fresh = true;
    this.walk = 0;
  }

  /** Ease into a stance (a blend of stances, if there's more than one, each with its share),
      `speed` m/s of walking under it (`back`: going backwards), over `dt`. `quick`: how fast it's taken up */
  pose(stances: [Partial<Stance>, number][], dt: number, { speed = 0, back = false, quick = 7, hips }: { speed?: number; back?: boolean; quick?: number; hips?: number } = {}) {
    const { want, now } = this;
    for (const k of KEYS) {
      let v = 0;
      let sum = 0;
      for (const [s, w] of stances) {
        v += (s[k] ?? REST[k]) * w;
        sum += w;
      }
      want[k] = sum > 0 ? v / sum : REST[k];
    }
    if (hips !== undefined) want.hips = hips;
    const k = this.fresh ? 1 : 1 - Math.exp(-dt * quick);
    this.fresh = false;
    for (const q of KEYS) now[q] += (want[q] - now[q]) * k;
    this.walk += (Math.min(1, speed / 0.7) - this.walk) * (1 - Math.exp(-dt * 10));

    const { body, spine, neck, size } = this;
    const { thigh, shin, foot } = size;
    // the legs as the stance has them, and how high that puts the hips
    const down = (h: number, kn: number) => thigh * Math.cos(h) + shin * Math.cos(h + kn);
    let high = now.hips > 0.02 ? now.hips : Math.max(down(now.hipL, now.kneeL) * Math.cos(now.outL), down(now.hipR, now.kneeR) * Math.cos(now.outR)) + foot;
    if (now.hips <= 0.02) high = Math.min(high, standingHeight(size));
    const angles = [
      [now.hipL, now.kneeL, now.footL, now.outL],
      [now.hipR, now.kneeR, now.footR, -now.outR],
    ];
    if (this.walk > 0.02) {
      const stride = strideAt(Math.max(0.4, speed), size);
      this.phase = (this.phase + (back ? -1 : 1) * stride.cadence * dt + 1) % 1;
      // (as low as the stance rides, the stride goes with it)
      const drop = Math.min(0, high - standingHeight(size)) * 0.7;
      for (let i = 0; i < 2; i++) {
        legAt(stride, this.phase + i * 0.5, leg, 0, drop);
        const a = angles[i];
        a[0] += (leg.hip - a[0]) * this.walk;
        a[1] += (leg.knee - a[1]) * this.walk;
        a[2] += (leg.ankle - a[2]) * this.walk;
        a[3] *= 1 - 0.8 * this.walk;
      }
      high += (stride.height + drop - high) * this.walk;
    } else if (now.hips <= 0.02 && Math.abs(now.hipL) + Math.abs(now.hipR) < 0.1) {
      for (let i = 0; i < 2; i++) {
        standing(size, high - foot, leg);
        [angles[i][0], angles[i][1], angles[i][2]] = [leg.hip, leg.knee, leg.ankle];
      }
    }
    body.position.set(0, high, 0);
    body.rotation.set(now.pitch, 0, now.roll);
    for (let i = 0; i < 2; i++) {
      const [h, kn, f, out] = angles[i];
      this.hip[i].rotation.set(h, 0, out);
      this.knee[i].rotation.set(kn, 0, 0);
      this.ankle[i].rotation.set(f, 0, 0);
    }
    spine.rotation.set(now.bend, now.twist, now.tip);
    neck.rotation.set(now.nod, now.look, 0);
    // (walking, the arms go against the legs)
    const swing = this.walk * Math.min(0.5, 0.16 * speed) * Math.sin(this.phase * Math.PI * 2);
    this.shoulder[0].rotation.set(now.armL + swing, 0, now.armOutL);
    this.shoulder[1].rotation.set(now.armR - swing, 0, -now.armOutR);
    this.elbow[0].rotation.set(now.elbowL, 0, -now.armInL);
    this.elbow[1].rotation.set(now.elbowR, 0, now.armInR);
  }

  /** Put a hand (0 left, 1 right) at a place, `weight` of the way there from the pose; `tip`: how far past the palm (a paddle's face) */
  reach(hand: 0 | 1, x: number, y: number, z: number, weight = 1, tip = 0) {
    if (weight <= 0.001) return;
    this.root.updateMatrixWorld(true);
    reachRig(this.shoulder[hand], this.elbow[hand], hand ? -1 : 1, -this.hand[hand].position.y + tip, aim.set(x, y, z), weight);
  }

  /** Into a row of the crowd, once posed and placed */
  write(human: HumanCrowd, row: number) {
    this.root.updateMatrixWorld(true);
    const { rest } = this;
    const put = (k: number, o: THREE.Object3D, p: THREE.Vector3) => human.joint(row, k, o.matrixWorld, p.x, p.y, p.z);
    put(Joint.Body, this.spine, rest.spine);
    put(Joint.Head, this.neck, rest.neck);
    for (let i = 0; i < 2; i++) {
      put(Joint.ThighL + i, this.hip[i], rest.hip[i]);
      put(Joint.ShinL + i, this.knee[i], rest.knee[i]);
      put(Joint.FootL + i, this.ankle[i], rest.ankle[i]);
      put(Joint.UpperL + i, this.shoulder[i], rest.shoulder[i]);
      put(Joint.ForeL + i, this.elbow[i], rest.elbow[i]);
      put(Joint.HandL + i, this.elbow[i], rest.elbow[i]);
    }
  }
}

/* --- Who they are ------------------------------------------------------------------- */

const SKIN = ['#e6bfa2', '#d9a886', '#c8977a', '#b07f5d', '#8a5a3c', '#6b4530', '#e8c8ae', '#caa07c'];
const HAIR = ['#15100d', '#2a1c14', '#3a2416', '#6b4a2a', '#9a7446', '#b9b4ac', '#d8d4cc'];
const TOPS = ['#f2f0ea', '#2f6f8f', '#c8502f', '#e2b33c', '#3d7a4c', '#1f2f4d', '#a33a5a', '#7fb4c9', '#5a4a86', '#dcdcd8', '#ef7f56'];
const BOTTOMS = ['#1f242c', '#2f3b52', '#5c5648', '#e8e6e0', '#3a3a3c', '#46536b', '#23262e'];

/** Someone out of a number: always the same someone */
export type Who = { model: number; skin: THREE.Color; hair: THREE.Color; top: THREE.Color; bottom: THREE.Color; heavy: number };
export function whoIs(seed: number, set: HumanSet, sport = false): Who {
  let s = (Math.imul(seed ^ 0x5bd1e995, 2654435761) >>> 0) || 1;
  const pick = <T>(list: readonly T[]): T => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) ^ (s >>> 13)) >>> 0;
    return list[s % list.length];
  };
  const fit = set.models.map((m, i) => [m.name, i] as const).filter(([n]) => !sport || /sport|tee|short/.test(n));
  return {
    model: pick(fit.length ? fit : set.models.map((m, i) => [m.name, i] as const))[1],
    skin: new THREE.Color(pick(SKIN)),
    hair: new THREE.Color(pick(HAIR)),
    top: new THREE.Color(pick(TOPS)),
    bottom: new THREE.Color(pick(BOTTOMS)),
    heavy: pick([0, 0.05, 0.1, 0.2, 0.35]),
  };
}
