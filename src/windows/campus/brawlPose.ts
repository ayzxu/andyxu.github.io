/* brawlPose — how a fight looks (brawl.ts and scrap.ts have who, when and at
   whom).

   Each blow is a few drawings of the whole body: hands up; wound back; thrown,
   all the way out; and hands up again. What makes one look like it means
   it is the rest of you. The stance is side on, the left foot ahead. The hips
   go first, the shoulders after them, and the fist last; the other hand stays at the chin; for the
   cross the back heel lifts; and for the kick you coil, plant, open out side
   on, lean right back from it, and carry on all the way round.

   Then the spinning ones. A drawing's held while the whole of you goes round
   (SPINS), or right over backwards (FLIPS): a sweep down by the grass, a kick
   going round and round on the way forward, a fist going up with you turning after it.

   There's nothing here about getting from one to the next: that's
   fightBody.ts, which is told where to be and gets there as a body does. The
   sooner it's to be there, the higher the number beside it. */

import type * as THREE from 'three';
import { FightBody, J, CHANNELS, type Drawing, type Place } from './fightBody';
import { HIP_Y, type Rig } from './runner';

/** One after another on your feet; what the third can be instead; up off them; and in the air, by which way you're holding (none, toward, away, up, and down onto somebody) */
export type Blow = 'jab' | 'cross' | 'kick' | 'whirl' | 'sweep' | 'rise' | 'nair' | 'fair' | 'bair' | 'uair' | 'dair';

type Said = {
  /** ahead and left of the middle of you, the left foot and the right (m) */
  feet: [number, number, number, number];
  low?: number;
  /** forward, round, over */
  waist?: [number, number, number];
  /** forward/back, out to that arm's own left (+ left, − right), elbow */
  armL: [number, number, number];
  armR: [number, number, number];
  head?: [number, number];
  /** round to the left, tipped forward, tipped over */
  turn?: number;
  tip?: number;
  roll?: number;
  heel?: number;
  /** the right leg off the ground: hip, out, knee, ankle; and the left */
  legR?: [number, number, number, number];
  legL?: [number, number, number, number];
};
function drawn(o: Said): Drawing {
  const j = new Float64Array(CHANNELS);
  const put = (at: J, v: readonly number[] = []) => v.forEach((q, i) => (j[at + i] = q));
  put(J.Bend, o.waist);
  put(J.ArmL, o.armL);
  put(J.ArmR, o.armR);
  put(J.Nod, o.head);
  j[J.Turn] = o.turn ?? 0;
  j[J.Tip] = o.tip ?? 0;
  j[J.Roll] = o.roll ?? 0;
  j[J.Low] = o.low ?? 0.06;
  j[J.Heel] = o.heel ?? 0;
  if (o.legR) {
    j[J.Kick] = 1;
    put(J.HipR, o.legR);
  }
  if (o.legL) {
    j[J.Fly] = 1;
    put(J.HipL, o.legL);
  }
  return { j, feet: o.feet };
}

/* An arm goes round with the shoulders and the hips. To throw it straight
   ahead it's brought back across (its second number) by as much as they've turned. */
const STOOD: Said['feet'] = [0.17, 0.11, -0.2, -0.13];
export const GUARD = drawn({ feet: STOOD, low: 0.07, waist: [0.13, -0.12, 0], armL: [-0.95, 0.16, -1.85], armR: [-0.72, -0.16, -2.15], head: [0.07, 0.5], turn: -0.5, heel: 0.3 });
const JAB = drawn({ feet: [0.27, 0.1, -0.16, -0.13], low: 0.09, waist: [0.17, -0.42, 0.02], armL: [-1.64, 0.7, -0.05], armR: [-0.66, -0.2, -2.3], head: [0.1, 0.8], turn: -0.6, heel: 0.45 });
const LOAD = drawn({ feet: STOOD, low: 0.11, waist: [0.14, -0.42, -0.03], armL: [-0.95, 0.2, -1.8], armR: [-0.4, -0.45, -2.25], head: [0.06, 0.8], turn: -0.62, heel: 0.15 });
const CROSS = drawn({ feet: [0.26, 0.12, -0.2, -0.12], low: 0.12, waist: [0.24, 0.66, -0.04], armL: [-0.66, 0.24, -2.25], armR: [-1.68, -0.62, -0.05], head: [0.06, -0.6], turn: 0.16, heel: 0.75 });
const COIL = drawn({ feet: [0.12, 0.08, -0.2, -0.14], low: 0.15, waist: [0.24, -0.35, 0.02], armL: [-0.95, 0.4, -1.6], armR: [-0.2, -0.65, -1.5], head: [0.08, 0.75], turn: -0.75, heel: 0.35 });
const CHAMBER = drawn({ feet: [0.03, 0.02, 0.05, -0.1], low: 0.05, waist: [0.12, 0.15, -0.18], armL: [-0.8, 0.5, -1.6], armR: [0.05, -0.7, -1.0], head: [0, -0.55], turn: 0.8, roll: -0.2, legR: [-1.0, -0.9, 2.0, 0.3] });
const KICK = drawn({ feet: [0.02, 0.02, 0.1, -0.1], low: 0.01, waist: [0.05, -0.25, -0.4], armL: [-0.95, 0.55, -1.6], armR: [0.55, -0.75, -0.4], head: [0.05, -1.1], turn: 1.5, roll: -0.36, legR: [-0.12, -1.52, 0.02, 0.55] });
const ROUND = drawn({ feet: [0.06, 0.05, 0.02, -0.14], low: 0.06, waist: [0.12, 0.3, -0.12], armL: [-0.65, 0.7, -1.2], armR: [-0.4, -0.8, -1.0], head: [0.08, 0.1], turn: 3.7, roll: -0.12, legR: [-0.35, -0.75, 0.9, 0.2] });
const LANDED = drawn({ feet: [0.12, 0.12, -0.2, -0.15], low: 0.12, waist: [0.2, -0.05, 0], armL: [-0.85, 0.28, -1.75], armR: [-0.6, -0.35, -1.9], head: [0.08, 0.45], turn: 2 * Math.PI - 0.45, heel: 0.3 });
/** Theirs, about to be thrown: the shoulder drawn right back, for you to see */
export const WOUND = drawn({ feet: [0.16, 0.12, -0.27, -0.15], low: 0.13, waist: [-0.06, -0.8, -0.08], armL: [-1.15, 0.45, -1.3], armR: [0.45, -0.75, -1.9], head: [0.06, 1.05], turn: -0.75, heel: 0 });
const FLY_IN = drawn({ feet: STOOD, low: 0, waist: [0.18, 0.15, 0], armL: [-0.75, 0.4, -1.5], armR: [0.1, -0.55, -1.2], tip: -0.1, legL: [-0.7, 0.1, 1.6, 0.4], legR: [-1.1, -0.1, 1.8, 0.2] });
/** Round and round, one leg straight out: in the air, or on your way along just off the ground */
const HELICOPTER = drawn({ feet: STOOD, low: 0, waist: [0.08, 0.1, -0.25], armL: [-0.25, 1.25, -0.45], armR: [-0.2, -1.05, -0.5], head: [0.05, 0.3], roll: -0.2, legL: [-0.55, 0.14, 1.35, 0.4], legR: [-0.25, -1.4, 0.05, 0.5] });
const WHIRL = drawn({ feet: STOOD, low: 0, waist: [0.05, 0.15, -0.3], armL: [-0.35, 1.1, -0.8], armR: [-0.25, -0.95, -0.9], head: [0.05, 0.35], roll: -0.22, legL: [-0.1, 0.06, 0.35, 0.5], legR: [-0.15, -1.5, 0.03, 0.5] });
/** Right down, the one leg folded under you and the other round just over the grass */
const SWEPT = drawn({ feet: [0.02, 0.04, 0.1, -0.3], low: 0.4, waist: [0.55, 0.25, 0.15], armL: [-0.7, 0.95, -0.7], armR: [-0.75, -0.7, -0.35], head: [-0.2, 0.2], legR: [-0.45, -1.02, 0.04, 0.35] });
const DUCKED = drawn({ feet: [0.08, 0.1, -0.12, -0.14], low: 0.3, waist: [0.45, -0.55, 0], armL: [-0.8, 0.35, -1.7], armR: [-0.05, -0.45, -2.0], head: [-0.1, 0.5], turn: -0.5, heel: 0.4 });
/** Up off the ground behind your own fist */
const RISING = drawn({ feet: STOOD, low: 0, waist: [-0.12, 0.35, 0.05], armL: [-0.35, 0.5, -1.5], armR: [-2.95, -0.1, -0.12], head: [-0.45, 0.1], legL: [-1.25, 0.1, 1.75, 0.3], legR: [0.12, -0.06, 0.18, 0.7] });
/** Kicked out behind you, looking back along it */
const DRAWN_UP = drawn({ feet: STOOD, low: 0, waist: [0.5, -0.35, 0], armL: [-0.9, 0.35, -1.5], armR: [-0.7, -0.45, -1.6], head: [0.05, -0.8], tip: 0.25, legL: [-0.9, 0.1, 1.7, 0.4], legR: [-1.25, -0.1, 2.0, 0.2] });
const BEHIND = drawn({ feet: STOOD, low: 0, waist: [-0.2, -0.45, 0], armL: [-1.35, 0.5, -0.5], armR: [-0.9, -0.75, -0.7], head: [-0.15, -1.05], tip: 0.78, legL: [-1.0, 0.12, 1.75, 0.4], legR: [0.84, -0.1, 0.03, -0.35] });
/** Tucked, to go over backwards; and a leg flung up over your head on the way */
const TUCKED = drawn({ feet: STOOD, low: 0, waist: [0.45, 0, 0], armL: [-0.8, 0.4, -1.4], armR: [-0.8, -0.4, -1.4], head: [0.2, 0], legL: [-1.5, 0.12, 1.9, 0.3], legR: [-1.4, -0.12, 1.8, 0.3] });
const OVERHEAD = drawn({ feet: STOOD, low: 0, waist: [0.05, 0, 0], armL: [-0.3, 0.95, -0.4], armR: [-0.3, -0.95, -0.4], head: [-0.3, 0], legL: [-0.7, 0.12, 1.5, 0.4], legR: [-1.62, -0.05, 0.04, 0.5] });
/** Knees up, and both feet down onto whoever's there */
const PERCHED = drawn({ feet: STOOD, low: 0, waist: [0.35, 0, 0], armL: [-1.6, 0.7, -0.8], armR: [-1.6, -0.7, -0.8], head: [0.45, 0], legL: [-1.55, 0.12, 2.1, 0.2], legR: [-1.55, -0.12, 2.1, 0.2] });
const STAMPED = drawn({ feet: STOOD, low: 0, waist: [0.08, 0, 0], armL: [-2.5, 0.6, -0.4], armR: [-2.5, -0.6, -0.4], head: [0.5, 0], legL: [-0.12, 0.06, 0.05, 0.15], legR: [-0.12, -0.06, 0.05, 0.15] });
const FLYING = drawn({ feet: STOOD, low: 0, waist: [0.12, 0.45, 0], armL: [-0.9, 0.55, -1.2], armR: [0.7, -0.55, -0.55], head: [0.16, -0.2], tip: -0.4, legL: [-0.75, 0.16, 2.05, 0.6], legR: [-1.6, -0.03, 0.04, 0.3] });

/** Hit: the head's gone first, one way or the other, and the shoulders after it, the hands come open; and hit hard, further */
const reel = (side: 1 | -1, k: number) =>
  drawn({ feet: [0.2, 0.14, -0.22, -0.16], low: 0.05 + 0.05 * k, waist: [-0.12 - 0.14 * k, 0.42 * side * k, 0.1 * side * k], armL: [-0.6, 0.5 + 0.2 * k, -1.35], armR: [-0.55, -0.5 - 0.2 * k, -1.4], head: [-0.32 - 0.2 * k, 0.62 * side * k], turn: -0.25 + 0.2 * side * k, tip: -0.05 - 0.07 * k, heel: 0.1 });
export const REELS = { jab: [reel(1, 0.65), reel(-1, 0.65)], cross: [reel(1, 1), reel(-1, 1)] } as const;
/** and from behind: thrown forward over the feet */
export const PITCHED = drawn({ feet: [0.2, 0.12, -0.18, -0.12], low: 0.12, waist: [0.55, 0.15, 0], armL: [-0.5, 0.5, -0.9], armR: [-0.35, -0.55, -0.9], head: [0.35, 0.1], tip: 0.12 });
/** Covered up: both forearms in front of the face, and into the knees */
export const COVERED = drawn({ feet: [0.14, 0.13, -0.24, -0.15], low: 0.13, waist: [0.24, -0.02, 0], armL: [-1.4, -0.12, -2.0], armR: [-1.34, 0.12, -2.05], head: [0.32, 0.3], turn: -0.35, heel: 0.3 });

/** Told to be where, from when (s), and how quickly it gets there (per second: about 4 over it, in seconds) */
type Key = [from: number, as: Drawing, quick: number];
const KEYS: Record<Blow, readonly Key[]> = {
  jab: [[0, JAB, 40], [0.17, GUARD, 15]],
  cross: [[0, LOAD, 30], [0.065, CROSS, 36], [0.25, GUARD, 13]],
  kick: [[0, COIL, 22], [0.12, CHAMBER, 27], [0.2, KICK, 34], [0.44, ROUND, 13], [0.6, LANDED, 12]],
  whirl: [[0, COIL, 24], [0.1, WHIRL, 26], [0.74, LANDED, 13]],
  sweep: [[0, DUCKED, 28], [0.09, SWEPT, 32], [0.5, DUCKED, 14], [0.64, GUARD, 12]],
  rise: [[0, DUCKED, 30], [0.1, RISING, 34], [0.52, TUCKED, 10]],
  nair: [[0, HELICOPTER, 30], [0.46, TUCKED, 12]],
  fair: [[0, FLY_IN, 34], [0.05, FLYING, 32], [0.4, FLY_IN, 14]],
  bair: [[0, DRAWN_UP, 34], [0.07, BEHIND, 34], [0.34, TUCKED, 12]],
  uair: [[0, TUCKED, 34], [0.05, OVERHEAD, 32], [0.24, TUCKED, 22], [0.44, FLY_IN, 14]],
  dair: [[0, PERCHED, 34], [0.09, STAMPED, 38], [0.34, FLY_IN, 13]],
};
const TAU = Math.PI * 2;
/** From nothing to all of it, between `a` and `b`, gathering and easing off at either end */
const over = (a: number, b: number, t: number) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  const e = 0.2;
  // (at one pace, but for the first and last fifth)
  const v = 1 / (1 - e);
  return u < e ? (v * u * u) / (2 * e) : u > 1 - e ? 1 - (v * (1 - u) * (1 - u)) / (2 * e) : v * (u - e / 2);
};
/** How far round (rad, + to the left) each of these has all of you, `t` into it; and how far over (− backwards) */
const SPINS: Partial<Record<Blow, (t: number) => number>> = {
  // (whole turns: you end up facing the way you were)
  whirl: (t) => 2 * TAU * over(0.05, 0.74, t),
  sweep: (t) => TAU * over(0.08, 0.5, t),
  rise: (t) => TAU * over(0.09, 0.52, t),
  nair: (t) => TAU * over(0, 0.42, t),
};
const FLIPS: Partial<Record<Blow, (t: number) => number>> = {
  uair: (t) => -TAU * over(0.02, 0.46, t),
};
/** Hands up, and nothing going on (per second) */
export const SETTLED = 11;

/** Where a blow has a body `t` into it, and how quickly it's to be there */
export function during(blow: Blow, t: number): { as: Drawing; quick: number } {
  const keys = KEYS[blow];
  let i = keys.length - 1;
  while (i > 0 && keys[i][0] > t) i--;
  said.as = keys[i][1];
  said.quick = keys[i][2];
  const spin = SPINS[blow];
  const flip = FLIPS[blow];
  if (spin || flip) {
    turned.j.set(said.as.j);
    turned.feet = said.as.feet;
    if (spin) turned.j[J.Turn] += spin(t);
    if (flip) turned.j[J.Tip] += flip(t);
    said.as = turned;
  }
  return said;
}
const turned: { j: Float64Array; feet: Drawing['feet'] } = { j: new Float64Array(CHANNELS), feet: STOOD };
const said: { as: Drawing; quick: number } = { as: GUARD, quick: SETTLED };

/* --- On the scene's figure ---------------------------------------------------------------------- */

const place: Place = { x: 0, y: 0, z: 0, yaw: 0, size: 1, vx: 0, vz: 0, legs: { hx: 0.09, hy: 0.935, hz: 0, thigh: 0.44, shin: 0.43 }, away: false };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => k * k * (3 - 2 * k);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What of it is the root's: how far round you've turned, how far you're tipped (+ forward), and over (rad) */
export type Rooted = { turn: number; tip: number; roll: number };

const FEET: [number, number, number, number] = [0, 0, 0, 0];
/** Where a figure's feet are, as it's posed */
function footed(rig: Rig): typeof FEET {
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < 2; i++) {
    const e = rig.ankle[i].matrixWorld.elements;
    FEET[i * 2] = e[12];
    FEET[i * 2 + 1] = e[14];
  }
  return FEET;
}

/** You (or Kit's ghost) with your hands up: the body, and how much of you it is */
export class RigFight {
  readonly body = new FightBody();
  /** how much of the figure is this, and not the run it's over (eased out of, after) */
  private left = 0;
  private readonly root: Rooted = { turn: 0, tip: 0, roll: 0 };

  /** Nothing to do with a fight, right away */
  off() {
    this.left = 0;
    this.body.end();
  }

  get showing() {
    return this.left > 0;
  }

  /**
   * On by dt: toward `to` (null: that's it, let go of), over whatever the
   * run's just had the rig doing. (x, y, z): where it's stood; `yaw` which way it's
   * facing (the crowd's); `running`: the legs are the run's. `look`: how far up (+) the view's looking, in
   * your own eyes (NaN: from outside), your fists held up where you can see them. What's left for the root to do is
   * returned, or null if this isn't any of you.
   */
  step(rig: Rig, to: { as: Drawing; quick: number } | null, x: number, y: number, z: number, yaw: number, vx: number, vz: number, running: boolean, dt: number, look = NaN): Rooted | null {
    const b = this.body;
    const l = place.legs;
    Object.assign(place, { x, y, z, yaw, vx, vz, away: running });
    l.hx = Math.abs(rig.hip[0].position.x);
    l.hy = HIP_Y + rig.hip[0].position.y;
    l.hz = rig.hip[0].position.z;
    l.thigh = -rig.knee[0].position.y;
    l.shin = -rig.ankle[0].position.y;
    if (!to) {
      if (this.left <= 0) return null;
      this.left = Math.max(0, this.left - dt / 0.38);
      if (this.left <= 0) {
        this.off();
        return null;
      }
      b.step(GUARD, SETTLED, place, dt);
    } else {
      if (this.left <= 0 || !b.on) {
        // (from however the run has you: it's a hand-over, not a jump)
        const at = (o: THREE.Object3D) => o.rotation;
        b.begin(
          {
            [J.Bend]: at(rig.spine).x,
            [J.Twist]: at(rig.spine).y,
            [J.Side]: at(rig.spine).z,
            [J.ArmL]: at(rig.shoulder[0]).x,
            [J.OutL]: at(rig.shoulder[0]).z,
            [J.ElbL]: at(rig.elbow[0]).x,
            [J.ArmR]: at(rig.shoulder[1]).x,
            [J.OutR]: at(rig.shoulder[1]).z,
            [J.ElbR]: at(rig.elbow[1]).x,
            [J.Nod]: at(rig.neck).x,
            [J.Look]: at(rig.neck).y,
            [J.HipR]: at(rig.hip[1]).x,
            [J.KneeR]: at(rig.knee[1]).x,
            [J.HipL]: at(rig.hip[0]).x,
            [J.KneeL]: at(rig.knee[0]).x,
          },
          place,
          footed(rig),
        );
      }
      this.left = 1;
      b.step(to.as, to.quick, place, dt);
    }
    const w = smooth(this.left);
    const a = b.at;
    const own = look === look;
    const up = own ? look * 0.5 + 0.2 * (1 - Math.min(1, Math.max(0, a[J.Kick]))) : 0;
    const set = (o: THREE.Object3D, rx: number, ry: number, rz: number) => o.rotation.set(mix(o.rotation.x, rx, w), mix(o.rotation.y, ry, w), mix(o.rotation.z, rz, w));
    // (nor bent right over, in your own eyes: there's no head on you to look past, only your collar. And going round, what's back for you is into the view)
    const facing = Math.cos(a[J.Turn]);
    set(rig.spine, own ? (Math.min(0.16, a[J.Bend]) - look * 0.35) * facing + 0.15 * (1 - facing) : a[J.Bend], a[J.Twist], own ? a[J.Side] * Math.max(0, facing) : a[J.Side]);
    set(rig.neck, a[J.Nod], a[J.Look], 0);
    // (in your own eyes, a hand that's up by your chin would be up your nose: out to where you can see it)
    const hand = (i: 0 | 1, x: J, o: J, e: J) => {
      const tucked = own ? Math.min(1, Math.max(0, (-a[e] - 1.2) / 0.6)) * (1 - Math.min(1, Math.max(0, a[J.Kick]))) : 0;
      set(rig.shoulder[i], a[x] - up - (i ? 0.2 : 0) * tucked, 0, a[o] + (i ? -0.02 : 0.2) * tucked);
      set(rig.elbow[i], Math.min(0, a[e] * (1 - (i ? 0.3 : 0.08) * tucked)), 0, 0);
    };
    hand(0, J.ArmL, J.OutL, J.ElbL);
    hand(1, J.ArmR, J.OutR, J.ElbR);
    const lw = w * Math.max(b.hold, smooth(Math.min(1, Math.max(0, Math.max(a[J.Kick], a[J.Fly])))));
    rig.pelvis.rotation.y *= 1 - lw;
    // (the hips let down over the feet, and not riding a stride any more)
    const h = w * b.hold;
    const at0 = rig.body.position;
    at0.set(at0.x * (1 - h), mix(at0.y, HIP_Y - b.low, h), at0.z * (1 - h));
    for (let i = 0; i < 2; i++) {
      const q = b.legs[i];
      rig.hip[i].rotation.x = mix(rig.hip[i].rotation.x, q.rx, lw);
      rig.hip[i].rotation.z = mix(rig.hip[i].rotation.z, q.rz, lw);
      rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, q.bend, lw);
      rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, q.end, lw);
    }
    rig.fist[0] = rig.fist[1] = this.left > 0.55 ? 1 : 0;
    const r = this.root;
    // (letting go, back round the short way)
    r.turn = (to ? a[J.Turn] : wrap(a[J.Turn])) * w;
    // (in your own eyes you aren't thrown right over with it: back a bit, and your foot comes up past you)
    r.tip = own ? -0.4 * (1 - Math.cos(a[J.Tip])) * w : (to ? a[J.Tip] : wrap(a[J.Tip])) * w;
    r.roll = a[J.Roll] * w * (own ? Math.max(0, facing) : 1);
    return r;
  }
}
