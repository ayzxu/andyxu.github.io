/* crowdPose — how each person in the crowd stands, walks, runs, sits, waves
   or plays this frame (Crowd.tsx draws them): the joints' angles, for
   either figure (the simple one made of parts, or a real one, whose joints
   are within a few centimetres). Kept apart from the drawing so a test can
   pose someone exactly as they're drawn. */

import { Act, strideLength, type Person } from './crowdSim';
import { hipHeight, legAt, strideAt, type Leg, type LegSize } from './gait';
import { easePose } from './poseEase';
import { sportPose } from './fieldPlay';
import { buskPose } from './busking';
import { aloftPose } from './wheelRiders';
import { finishPose, holdHeld, type Arms } from './npcMotion';
import { applyTouch, notePalms, type Legs } from './contact';
import { finishLawn } from './lawnBody';

/* the skeleton, for a person 1.75 m tall; +x is their left, +z ahead */
export const HIP: [number, number] = [0.09, 0.935];
export const THIGH = 0.44;
export const SHIN = 0.43;
export const SHOULDER: [number, number] = [0.2, 1.42];
export const UPPER = 0.28;
export const FORE = 0.26;
export const NECK = 1.47;
export const CHEST = 1.19;

/* --- Posing ------------------------------------------------------------------------- */

/** A limb's joints: [rx, rz] where it meets the body (negative rx swings
    it forward, rz out to the side: + for the left), then the bend at the
    middle joint (knee: + folds the shin back; elbow: − folds the forearm
    forward) and the end (ankle; for the arm, how far the forearm turns in) */
export type Limb = import('./npcMotion').Limb;
export type Pose = {
  legL: Limb;
  legR: Limb;
  armL: Limb;
  armR: Limb;
  /** head: nod (+ down) and turn */
  nod: number;
  turn: number;
  /** the whole body: tipped forward (+), and raised or lowered */
  lean: number;
  lift: number;
  /** the trunk on the hips, and the whole body tipped sideways (npcMotion.ts PoseLike): the volleyball's */
  bend?: number;
  twist?: number;
  side?: number;
  roll?: number;
  /** turned further round than they're facing (scrap.ts) */
  yaw?: number;
};

export const limb = (): Limb => ({ rx: 0, rz: 0, bend: 0, end: 0 });
const set = (l: Limb, rx: number, rz: number, bend: number, end: number) => {
  l.rx = rx;
  l.rz = rz;
  l.bend = bend;
  l.end = end;
};
/** feet flat: the ankle undoes the hip and knee (and the body's tip) */
const flatFoot = (l: Limb, lean: number) => (l.end = -(l.rx + l.bend + lean));

/** The most a foot's pointed, sat with the legs out (past it, it rests on its heel) */
const POINTED = 0.5;

/**
 * Sat on the ground, the feet are on it: with the legs only bent about
 * right for someone's height, a foot went into the ground to the laces, or
 * out of sight altogether. So whichever leg comes down too low is swung up
 * from the hip, bent as it is, until its foot's on the ground. And with the
 * legs out in front it's on its heel with the toes up, not flat, pointed
 * like a dancer's.
 */
function restFeet(out: Pose, hipY: number, thigh: number, shin: number) {
  const hips = out.lift + hipY * Math.cos(out.lean);
  const ankle = hipY - thigh - shin;
  for (const l of [out.legL, out.legR]) {
    const at = l.rx + out.lean;
    if (hips - thigh * Math.cos(at) - shin * Math.cos(at + l.bend) < ankle && l.bend > -0.01) {
      // hip to ankle, the way it's bent, and the way that has to point
      const long = Math.sqrt(thigh * thigh + shin * shin + 2 * thigh * shin * Math.cos(l.bend));
      const off = Math.atan2(shin * Math.sin(l.bend), thigh + shin * Math.cos(l.bend));
      const up = -Math.acos(Math.max(-1, Math.min(1, (hips - ankle) / long))) - off - out.lean;
      const by = up - l.rx;
      if (by < 0) {
        l.rx = up;
        l.end -= by;
      }
    }
    if (l.end > POINTED) l.end = POINTED - 0.25 * (l.end - POINTED);
  }
}

/** the walking leg: its size (the shoe's is anyone's), and where it is */
const legsOf: LegSize = { thigh: THIGH, shin: SHIN, foot: 0.065, toe: 0.16, heel: 0.07 };
const stepping: Leg = { hip: 0, knee: 0, ankle: 0 };

/** How someone stands (or sits, or walks) this frame, for a figure whose
    hips are `hipY` up, on legs this long */
export function poseOf(w: Person, t: number, out: Pose, hipY = HIP[1], legs?: { thigh: number; shin: number }): Pose {
  const seed = w.seed * 50;
  const habit = Math.floor(w.seed * 3);
  const { legL, legR, armL, armR } = out;
  out.nod = 0;
  out.turn = w.gaze;
  out.lean = 0;
  out.lift = 0;
  out.bend = out.twist = out.side = out.roll = out.yaw = 0;
  set(legL, 0, 0.03, 0.06, 0);
  set(legR, 0, -0.03, 0.06, 0);
  set(armL, 0.04, 0.08, -0.15, 0);
  set(armR, 0.04, -0.08, -0.15, 0);

  if (w.kind === 'sit' && w.seat !== undefined) {
    // on a chair: thighs along it, shins down, a little back; talking with a hand now and then,
    // or a cup to the mouth, or something to read
    out.lean = -0.06;
    set(legL, -1.5 - out.lean, 0.07, 1.42, 0);
    set(legR, -1.46 - out.lean, -0.09, 1.3 + 0.16 * Math.sin(seed), 0);
    out.lift = w.seat + 0.1 - hipY * Math.cos(out.lean);
    flatFoot(legL, out.lean);
    flatFoot(legR, out.lean);
    set(armL, -0.62, 0.1, -1.0, -0.35);
    set(armR, -0.6, -0.1, -1.05, 0.3);
    const beat = Math.sin(t * 0.42 + seed);
    if (habit === 0) {
      const sip = ease(beat, 0.72, 0.9);
      armR.rx += (-1.15 - armR.rx) * sip;
      armR.bend += (-2.05 - armR.bend) * sip;
      armR.end += (0.55 - armR.end) * sip;
      out.nod = -0.04 - 0.12 * sip;
    } else if (habit === 1) {
      if (beat > 0.2) set(armR, -0.75 + 0.14 * Math.sin(t * 3.1 + seed), -0.14, -1.3 + 0.24 * Math.sin(t * 4.3 + seed), 0.25 * Math.sin(t * 2.3));
      out.nod = 0.05 * Math.sin(t * 1.9 + seed);
    } else {
      set(armL, -0.75, 0.04, -1.42, -0.4);
      set(armR, -0.75, -0.04, -1.42, 0.4);
      out.nod = 0.42 + 0.03 * Math.sin(t * 0.5 + seed);
      out.turn *= 0.4;
    }
  } else if (w.kind === 'sit') {
    if (Math.floor(w.seed * 13) % 2 === 0) {
      // knees up, forearms resting on them
      out.lean = 0.1;
      set(legL, -2.32 - out.lean, 0.1, 2.05, 0);
      set(legR, -2.28 - out.lean, -0.1, 2.0, 0);
      set(armL, -0.85, 0.14, -0.85, -0.25);
      set(armR, -0.85, -0.14, -0.85, 0.25);
    } else {
      // legs out in front, leaning back on the hands
      out.lean = -0.38;
      set(legL, -1.5 - out.lean, 0.08, 0.3, 0);
      set(legR, -1.5 - out.lean, -0.12, 0.08, 0);
      set(armL, 0.45 - out.lean, 0.28, -0.1, 0);
      set(armR, 0.45 - out.lean, -0.28, -0.1, 0);
    }
    // sat on the ground (the hips turn with the lean, about the feet)
    out.lift = 0.15 - hipY * Math.cos(out.lean);
    flatFoot(legL, out.lean);
    flatFoot(legR, out.lean);
    out.nod = -0.05 + 0.08 * Math.sin(t * 0.5 + seed);
  } else if (w.gait > 0.15 && !w.fall) {
    // the gait (gait.ts, the runner's own): the left leg at phase, the
    // right half a stride behind, each foot staying where it's put down
    const run = ease(w.gait, 1.9, 3.4);
    legsOf.thigh = legs?.thigh ?? THIGH;
    legsOf.shin = legs?.shin ?? SHIN;
    legsOf.foot = hipY - legsOf.thigh - legsOf.shin;
    const v = w.gait / w.look.size;
    const stride = strideAt(v, legsOf, v / strideLength(w.gait));
    out.lean = 0.035 + 0.02 * Math.min(w.gait, 2) + 0.12 * run;
    const amp = Math.min(0.32, 0.12 + 0.13 * w.gait) * (1 - run) + Math.min(0.74, 0.3 + 0.11 * w.gait) * run;
    for (const [leg, arm, ph] of [
      [legL, armL, w.phase],
      [legR, armR, w.phase + Math.PI],
    ] as const) {
      // (the heel comes down with the leg furthest forward, a quarter of the way round)
      legAt(stride, ph / (Math.PI * 2) - 0.25, stepping);
      // (the body's tip goes for the legs too: they're under it, not with it)
      leg.rx = stepping.hip - out.lean;
      leg.bend = stepping.knee;
      leg.end = stepping.ankle;
      // arms swing against the legs; elbows bent, a lot when running
      const fwd = Math.sin(ph);
      arm.rx = amp * fwd;
      arm.bend = -(0.22 + 0.24 * ease(-fwd, -0.3, 1)) * (1 - run) - (1.45 + 0.2 * fwd) * run;
    }
    armL.rz = 0.07 + 0.07 * run;
    armR.rz = -armL.rz;
    out.lift = hipHeight(stride, w.phase / (Math.PI * 2) - 0.25) - hipY * Math.cos(out.lean);
  } else {
    // standing about: weight on one leg then the other, and what they do with their hands
    const shift = Math.sin(t * 0.33 + seed);
    legL.bend = 0.05 + 0.14 * Math.max(0, shift);
    legR.bend = 0.05 + 0.14 * Math.max(0, -shift);
    legL.rx = -legL.bend * 0.4;
    legR.rx = -legR.bend * 0.4;
    flatFoot(legL, 0);
    flatFoot(legR, 0);
    out.lift = -0.02 * Math.abs(shift);
    if (habit === 1) {
      // hands in pockets
      set(armL, 0.15, 0.12, -0.5, 0.25);
      set(armR, 0.15, -0.12, -0.5, -0.25);
    } else if (habit === 2) {
      // arms folded
      set(armL, -0.22, 0.12, -1.5, -1.15);
      set(armR, -0.2, -0.12, -1.55, 1.15);
    } else {
      armL.rx = 0.04 + 0.04 * Math.sin(t * 1.3 + seed);
      armR.rx = 0.04 + 0.04 * Math.sin(t * 1.1 + seed * 1.7);
    }
    if (w.kind === 'stand' && Math.sin(t * 0.55 + seed) > 0.5) {
      // talking, with a hand
      set(armR, -0.32 + 0.12 * Math.sin(t * 3.1 + seed), -0.1, -1.25 + 0.2 * Math.sin(t * 4.3 + seed), 0.3 * Math.sin(t * 2.3));
    }
    out.nod = 0.05 * Math.sin(t * 0.4 + seed);
    if (w.kind === 'walk' && w.pause > 0) {
      // on the phone, both hands
      set(armR, -0.42, 0.2, -1.5, 0.45);
      set(armL, -0.38, -0.2, -1.45, -0.45);
      out.nod = 0.5;
      out.turn *= 0.3;
    }
  }

  if (w.play) sportPose(w, out);
  if (w.busk) buskPose(w, t, out);
  // the lead in their hand, and the dog giving it a tug now and then
  if (w.dog && w.kind === 'walk' && !w.fall) set(armR, -0.32 + 0.06 * Math.sin(t * 2.3 + seed), -0.05, -0.72 + 0.07 * Math.sin(t * 3.1 + seed), 0.05);
  if (w.aloft) aloftPose(w, t, out, hipY);
  else if (w.kind === 'sit' && !w.fall) restFeet(out, hipY, legs?.thigh ?? THIGH, legs?.shin ?? SHIN);
  const jig = (k: number) => Math.sin(t * k + seed);
  switch (w.react) {
    case Act.Dodge:
    case Act.Stagger: {
      // caught off balance: the elbows come up and a little out, the weight
      // rocks back, and it all settles again (eased in and out of whatever
      // they were doing, not flung wide)
      // (somebody who's been hit, and on their feet, has a body of their own for it: scrap.ts)
      if (w.scrap) break;
      if (w.rocked && w.react === Act.Stagger) {
        // punched: the head's gone before the rest of them knows about it, the
        // shoulders after it, the arms flung up and out; and then a hand to where it hurts
        const { side, hard, front } = w.rocked;
        const T = w.reactT;
        const snap = Math.min(1, T / 0.045) * (1 - ease(T, 0.14, 0.5)) * hard;
        const body = Math.min(1, T / 0.09) * (1 - ease(T, 0.2, 0.6)) * hard;
        const hurt = ease(T, 0.16, 0.34) * (1 - ease(T, 0.5, 0.6));
        const to = (l: Limb, rx: number, rz: number, bend: number, k: number) => {
          l.rx += (rx - l.rx) * k;
          l.rz += (rz - l.rz) * k;
          l.bend += (bend - l.bend) * k;
          l.end *= 1 - k;
        };
        to(armL, -0.55, 0.85, -0.9, body);
        to(armR, -0.55, -0.85, -0.9, body);
        to(side > 0 ? armR : armL, -1.15, side > 0 ? 0.35 : -0.35, -2.25, hurt * 0.9);
        out.nod += (-0.55 * front - out.nod) * snap;
        out.turn += (0.85 * side - out.turn) * snap;
        out.twist = (out.twist ?? 0) * (1 - body) + 0.45 * side * body;
        out.lean -= 0.24 * front * body;
        out.bend = (out.bend ?? 0) - 0.16 * front * body + 0.22 * hurt;
        // (a foot back to catch themselves)
        to(legL, side > 0 ? 0.32 : -0.3, 0.08, 0.35, body * 0.8);
        to(legR, side > 0 ? -0.3 : 0.32, -0.08, 0.35, body * 0.8);
        break;
      }
      const k = Math.sin(Math.PI * Math.min(1, w.reactT / (w.react === Act.Dodge ? 0.9 : 0.6)));
      const sway = 0.07 * Math.sin(w.reactT * 8 + seed);
      const to = (l: Limb, rx: number, rz: number, bend: number) => {
        l.rx += (rx - l.rx) * k;
        l.rz += (rz - l.rz) * k;
        l.bend += (bend - l.bend) * k;
        l.end *= 1 - k;
      };
      to(armL, -0.2, 0.5 + sway, -0.95);
      to(armR, 0.15, -(0.42 - sway), -0.8);
      if (w.hop > 0.03) {
        set(legL, -0.55, 0.06, 0.9, 0);
        set(legR, 0.2, -0.06, 0.6, 0);
      }
      out.lean -= 0.07 * k;
      out.nod += (-0.12 - out.nod) * k;
      out.turn *= 1 - k;
      break;
    }
    case Act.Shake:
      set(armR, -2.2 + 0.18 * jig(22), -0.12, -0.95, 0);
      break;
    case Act.Wave:
      // the arm out to the side, the forearm standing up from it, waving
      set(armR, 0.2 - (w.kind === 'sit' ? out.lean : 0), -1.3, 0, -1.55 + 0.38 * Math.sin(w.reactT * 13));
      if (w.kind !== 'sit') out.turn = 0;
      break;
    case Act.Throw:
      if (w.reactT < 0.55) {
        const k = w.reactT / 0.55;
        set(armR, 2.2 * k, -0.25, -1.4 * k, 0);
      } else set(armR, -1.7, -0.1, -0.2, 0);
      break;
    case Act.Knocked: {
      // going over: the arms thrown out and round to catch themselves
      // (circling, out of step with each other, not held out stiff), one
      // leg kicked out from under them and the other folding, chin tucked
      const k = Math.min(1, w.reactT / 0.3);
      const e = k * k * (3 - 2 * k);
      const sw = w.reactT * 8.5 + seed;
      set(armL, -1.1 * e + 0.8 * e * Math.sin(sw), 0.3 + e * (0.75 + 0.3 * Math.cos(sw * 0.8)), -0.3 - 0.35 * e * (1 + Math.sin(sw * 1.3)), 0);
      set(armR, -0.8 * e + 0.8 * e * Math.sin(sw + 2.1), -0.3 - e * (0.65 + 0.3 * Math.cos(sw * 0.9 + 1)), -0.35 - 0.3 * e * (1 + Math.sin(sw * 1.1 + 0.7)), 0);
      set(legL, -0.85 * e, 0.22, 0.95 * e, 0);
      set(legR, 0.3 * e, -0.18, 0.55 * e, 0);
      out.turn = 0;
      out.nod = 0.3 * e;
      break;
    }
    case Act.Down:
    case Act.GetUp: {
      // sprawled: limbs out; getting up, through a crouch
      const up = w.react === Act.GetUp ? Math.sin(Math.PI * (1 - w.fall)) : 0;
      set(armL, -0.3 * up, 1.1 * (1 - up) + 0.2, -0.3 - 0.8 * up, 0);
      set(armR, -0.3 * up, -1.0 * (1 - up) - 0.2, -0.4 - 0.8 * up, 0);
      set(legL, -0.1 - 1.2 * up, 0.22 * (1 - up), 0.15 + 1.8 * up, 0);
      set(legR, 0.05 - 1.1 * up, -0.18 * (1 - up), 0.4 + 1.6 * up, 0);
      flatFoot(legL, 0);
      flatFoot(legR, 0);
      out.lift -= 0.38 * up;
      out.turn = 0;
      out.nod = -0.2 * (1 - up);
      break;
    }
  }
  return out;
}

/**
 * How far someone going over is tipped (+ forward): from however they
 * stood (`lean`: a ball player's crouch, a runner's) to flat along the
 * ground, onto their back (`back` +1) or their front (−1), the ground
 * sloping `slope` up toward their head. `f` 0 upright … 1 down. (What they
 * leant as they stood is gone by the time they're down: left in, a player
 * knocked onto their front lay head down through the court.)
 */
export const fallenTilt = (lean: number, f: number, back: number, slope: number) => lean * (1 - f) - f * back * (Math.PI / 2 - slope);

/** How high off the ground someone lying down is drawn (their middle), metres */
export const LYING = 0.13;

const ease = (x: number, a: number, b: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
/** [how far through, the body's tip (+ forward), the hips behind the feet (m), the hips' height (m)] */
type RiseKey = [number, number, number, number];
/** Off the back: sat up with the knees drawn up, rocked forward over the feet into a squat, stood */
const RISE_BACK: RiseKey[] = [
  [0, -Math.PI / 2, HIP[1], LYING],
  [0.36, -0.55, 0.47, 0.19],
  [0.64, 0.5, 0.08, 0.43],
  [1, 0, 0, HIP[1]],
];
/** Off the front: pushed up onto the hands and knees, the hips back over the feet into a squat, stood */
const RISE_FRONT: RiseKey[] = [
  [0, Math.PI / 2, -HIP[1], LYING],
  // (the hips up first, the legs still out straight behind: no knee ground into the floor)
  [0.17, 1.33, -0.88, 0.31],
  [0.4, 1.0, -0.6, 0.5],
  [0.66, 0.55, -0.1, 0.5],
  [1, 0, 0, HIP[1]],
];

/**
 * Someone getting up off the ground, `u` of the way (0 flat … 1 stood),
 * off their back (`back` +1) or their front (−1). Their feet stay where
 * they lay, and they're never a plank swung up about its heels: the hips
 * come over the feet and then up, the legs bent to reach from one to the
 * other, the hands on the ground while they're needed. Sets the limbs in
 * `pose`; returns the body's tip (in place of pose.lean, + forward), and
 * where its origin goes from the feet: `along` the way they face, and
 * `lift` up (metres, for someone of size 1).
 */
export function rise(pose: Pose, u: number, back: number, seed = 0): { tilt: number; along: number; lift: number } {
  const keys = back > 0 ? RISE_BACK : RISE_FRONT;
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const k = ease(u, a[0], b[0]);
  const tilt = a[1] + (b[1] - a[1]) * k;
  const behind = a[2] + (b[2] - a[2]) * k;
  const h = a[3] + (b[3] - a[3]) * k;
  // the ankles: level with the body lying, at their own height once the feet are under it
  const ankle = HIP[1] - THIGH - SHIN;
  const footY = LYING + (ankle - LYING) * ease(u, 0, 0.3);
  const legs = [pose.legL, pose.legR];
  for (let n = 0; n < 2; n++) {
    const leg = legs[n];
    // (one foot a little ahead of the other, whichever it is for them)
    const lead = (n === Math.floor(seed * 7) % 2 ? 0.07 : -0.03) * Math.sin(Math.PI * u);
    // from the hip to the ankle, in the plane they face along: z forward, y up
    const vz = lead + behind;
    const vy = footY - h;
    const L = Math.min(THIGH + SHIN - 0.0005, Math.max(0.12, Math.hypot(vz, vy)));
    // (angles from straight down, + behind: as the limbs' own)
    const to = Math.atan2(-vz, -vy);
    const atHip = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + L * L - SHIN * SHIN) / (2 * THIGH * L))));
    const knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + SHIN * SHIN - L * L) / (2 * THIGH * SHIN))));
    const thigh = to - atHip;
    leg.rx = thigh - tilt;
    leg.rz = (n === 0 ? 1 : -1) * 0.1;
    leg.bend = knee;
    // the sole flat on the ground once it's under them (lying, the foot's as the shin is)
    leg.end = -(thigh + knee) * ease(u, 0.08, 0.34);
  }
  // the arms, from straight down (+ behind): propping them up, then out for balance, then by their sides
  const prop = ease(u, 0, 0.14) * (1 - ease(u, 0.3, 0.6));
  const bal = ease(u, 0.3, 0.55) * (1 - ease(u, 0.72, 1));
  const lie = 1 - ease(u, 0, 0.16);
  const arms = [pose.armL, pose.armR];
  for (let n = 0; n < 2; n++) {
    const side = n === 0 ? 1 : -1;
    // (the hands behind the hips off the back; under the shoulders off the front)
    const down = back > 0 ? 0.42 : -0.12;
    const abs = down * prop - 0.55 * bal + 0.04 * (1 - prop - bal - lie);
    arms[n].rx = lie * (back > 0 ? -0.1 : 0.1) + (1 - lie) * (abs - tilt);
    arms[n].rz = side * (lie * 1.0 + prop * 0.28 + bal * 0.4 + 0.08);
    arms[n].bend = -(0.12 * prop + 0.55 * bal + 0.15 * (1 - prop - bal));
    arms[n].end = 0;
  }
  pose.nod = -0.25 * (1 - ease(u, 0.1, 0.5)) + 0.15 * bal;
  pose.turn = 0;
  return { tilt, along: -behind - Math.sin(tilt) * HIP[1], lift: h - Math.cos(tilt) * HIP[1] };
}

/**
 * Someone going over, down, or getting up: their limbs kept out of the
 * ground. Lying on their back the ground's behind them, so nothing (an arm
 * flung back, a bent knee's shin) may point behind the body; on their front
 * it's before them, so nothing may point forward. `f`: how far over they
 * are (0 upright … 1 flat), `back`: onto their back (+1) or their front (−1).
 */
export function floorLimbs(pose: Pose, f: number, back: number) {
  if (f <= 0) return;
  const k = Math.min(1, f * 1.25);
  const mixTo = (a: number, b: number) => a + (b - a) * k;
  if (back > 0) {
    for (const arm of [pose.armL, pose.armR]) {
      arm.rx = mixTo(arm.rx, Math.min(arm.rx, -0.08));
      // (an elbow bends the forearm forward: up off the ground, fine)
    }
    for (const leg of [pose.legL, pose.legR]) {
      leg.rx = mixTo(leg.rx, Math.min(leg.rx, -0.04));
      // the shin's angle off the body is the thigh's plus the knee's: not behind it
      leg.bend = mixTo(leg.bend, Math.min(leg.bend, Math.max(0, -leg.rx)));
    }
  } else {
    for (const arm of [pose.armL, pose.armR]) {
      arm.rx = mixTo(arm.rx, Math.max(arm.rx, 0.06));
      arm.bend = mixTo(arm.bend, Math.max(arm.bend, -0.12));
      // (out to the side rather than under them)
      arm.rz = mixTo(arm.rz, arm.rz + Math.sign(arm.rz || 1) * 0.35);
    }
    for (const leg of [pose.legL, pose.legR]) {
      leg.rx = mixTo(leg.rx, Math.max(leg.rx, 0.03));
      leg.bend = mixTo(leg.bend, Math.max(leg.bend, 0));
    }
  }
}

/**
 * A player's last touches, after poseOf (Crowd.tsx draws them so): a
 * basketball player's crossfade and hands on the ball (npcMotion.ts), the
 * ball held by a lawn game's player in both hands, and whatever the game
 * says they're touching (contact.ts). `at` gets where they're drawn from
 * their spot (a nudge still being glided out).
 */
export function finishPlayer(w: Person, pose: Pose, dt: number, size: number, arms: Arms, legs: Legs, at: { gx: number; gz: number }) {
  at.gx = at.gz = 0;
  if (w.play?.flow) {
    finishLawn(w, pose, dt, size, arms, legs, at);
    return;
  }
  const mo = finishPose(w, pose, dt, size, arms);
  if (mo) {
    at.gx = mo.ox;
    at.gz = mo.oz;
  } else {
    easePose(w, pose, dt);
    holdHeld(w, pose, size, arms);
  }
  applyTouch(w, pose, size, arms, legs, at);
  notePalms(w, pose, size, arms, at.gx, at.gz);
}
