/* sprawl — a dive on the volleyball court, the whole body of it: off the
   feet and out flat after the ball, down onto the chest and along the grass,
   the hands put down, the hips up, the feet back under them. lawnBody.ts has
   the body do it, everyone's and yours.

   Its clock is the touch's (0: the ball's on the forearms). Plain numbers,
   nothing allocated a frame. */

import { lawnCurve } from './lawnMoves';

/** Both arms (over the shoulder, out, elbow), both legs (hip, each knee, toes), and the rest of it */
export type Sprawl = {
  /** tipped over about the hips (rad: π/2 flat on the front) */
  tip: number;
  /** how high the hips are (m, size 1) */
  hips: number;
  /** bent at the waist (− arched) */
  bend: number;
  armX: number;
  armZ: number;
  elbow: number;
  leg: number;
  kneeL: number;
  kneeR: number;
  toe: number;
  /** how much of the body is off its feet (0 … 1) */
  flat: number;
  /** how much the hands are on the grass, pushing up */
  push: number;
};

const STRIDE = 13;
// prettier-ignore
const K = [
  // t      tip   hips  bend   armX   armZ  elbow   leg   kneeL kneeR toe   flat  push
  -0.30,   0.30, 0.79, 0.35,  -1.30, 0.20, -0.60, -0.30, 0.50, 0.90, 0.10, 0.00, 0,
  -0.15,   0.86, 0.66, 0.12,  -2.00, 0.14, -0.20,  0.06, 0.35, 0.65, 0.50, 0.80, 0,
   0.00,   1.30, 0.40, 0.00,  -2.55, 0.08, -0.08,  0.16, 0.28, 0.55, 0.80, 1.00, 0,
   0.13,   1.54, 0.18,-0.20,  -2.65, 0.18, -0.25,  0.12, 0.45, 0.75, 0.80, 1.00, 0,
   0.32,   1.50, 0.15,-0.20,  -2.45, 0.42, -1.10,  0.03, 0.25, 0.32, 0.70, 1.00, 0.35,
   0.46,   1.36, 0.22,-0.16,  -1.90, 0.45, -1.20, -0.16, 0.85, 0.95, 0.35, 1.00, 1,
   0.62,   0.98, 0.46, 0.12,  -1.50, 0.35, -0.80, -1.00, 1.80, 1.90, 0.00, 0.55, 1,
   0.80,   0.46, 0.64, 0.36,  -0.90, 0.25, -0.80, -0.80, 1.20, 1.20, 0.00, 0.00, 0,
   1.00,   0.12, 0.80, 0.30,  -0.70, 0.24, -1.00, -0.30, 0.50, 0.50, 0.00, 0.00, 0,
   1.15,   0.04, 0.85, 0.24,  -0.62, 0.24, -1.05, -0.20, 0.35, 0.35, 0.00, 0.00, 0,
];

/** On their feet again this long after the touch (s): the legs are under them, and the weight on them */
export const SPRAWL_UP = 0.56;
/** and off again, if they like */
export const SPRAWL_RUN = 0.86;
/** How far ahead of the hips the forearms meet the ball, flat out (m, size 1) */
export const SPRAWL_REACH = 0.86;

export const makeSprawl = (): Sprawl => ({ tip: 0, hips: 0.85, bend: 0, armX: 0, armZ: 0, elbow: 0, leg: 0, kneeL: 0, kneeR: 0, toe: 0, flat: 0, push: 0 });

const out = new Float64Array(STRIDE - 1);

/** The dive, `t` seconds from its touch */
export const sprawl = (t: number, s: Sprawl) => from(K, t, s);

function from(keys: number[], t: number, s: Sprawl): Sprawl {
  lawnCurve(keys, STRIDE, t, out);
  s.tip = out[0];
  s.hips = out[1];
  s.bend = out[2];
  s.armX = out[3];
  s.armZ = out[4];
  s.elbow = Math.min(0, out[5]);
  s.leg = out[6];
  s.kneeL = Math.max(0, out[7]);
  s.kneeR = Math.max(0, out[8]);
  s.toe = out[9];
  s.flat = Math.min(1, Math.max(0, out[10]));
  s.push = Math.min(1, Math.max(0, out[11]));
  return s;
}

/* Knocked onto your back (somebody's hammered one down at your feet and it's come
   up past your nose): the same drawings as a dive, but over backwards. The arms
   go up, the feet come off the grass and up after them, flat out for a moment, then
   sat up, and up onto the feet. */
// prettier-ignore
const BACK = [
  // t      tip   hips  bend   armX   armZ  elbow   leg   kneeL kneeR toe   flat  push
   0.00,  -0.06, 0.82, 0.10,  -0.80, 0.40, -0.90, -0.10, 0.40, 0.40, 0.00, 0.00, 0,
   0.10,  -0.42, 0.80, 0.20,  -1.60, 0.90, -0.55, -0.35, 0.55, 0.40, 0.10, 0.60, 0,
   0.27,  -1.12, 0.38, 0.30,  -1.85, 1.15, -0.40, -0.85, 0.60, 0.25, 0.35, 1.00, 0,
   0.40,  -1.48, 0.17, 0.04,  -1.30, 1.30, -0.30, -0.80, 0.70, 0.45, 0.35, 1.00, 0,
   0.62,  -1.52, 0.13,-0.02,  -0.30, 1.25, -0.30, -0.38, 0.50, 0.58, 0.15, 1.00, 0,
   1.05,  -1.52, 0.13, 0.02,  -0.25, 1.15, -0.45, -0.40, 0.52, 0.60, 0.15, 1.00, 0,
   1.30,  -0.98, 0.18, 0.75,   0.35, 0.40, -0.35, -1.02, 1.05, 1.12, 0.45, 1.00, 0,
   1.55,  -0.22, 0.40, 0.80,  -0.55, 0.35, -0.60, -1.72, 2.05, 2.00, 0.00, 0.90, 0,
   1.78,   0.12, 0.66, 0.50,  -0.80, 0.26, -0.90, -0.90, 1.30, 1.20, 0.00, 0.20, 0,
   2.05,   0.04, 0.84, 0.24,  -0.62, 0.24, -1.05, -0.20, 0.35, 0.35, 0.00, 0.00, 0,
];
/** Up off your back again, this long after (s) */
export const FLOORED = 2;

/** Knocked onto your back, `t` seconds ago */
export const floored = (t: number, s: Sprawl) => from(BACK, t, s);
export const floorless = (t: number) => t > 0.04 && t < 1.6;

/** Whether the legs are carried (not stood on), `t` into it */
export const offFeet = (t: number) => t > -0.24 && t < SPRAWL_UP;
