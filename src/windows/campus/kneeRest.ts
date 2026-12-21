/* kneeRest — how someone of any build sits up on a bench with their feet
   flat on the floor and a hand on each knee: the angles of the legs and
   arms worked out from their own limbs, so a tall person's feet aren't
   through the floor nor a short one's hands in the air over their knees.
   For the people on the Ferris wheel (wheelRiders.ts), and you
   (runner.ts). Pure sums, no Three.js. */

/** Lengths (m); the shoulder from the hips, `up` and `ahead` of them */
export type Sitter = {
  thigh: number;
  shin: number;
  /** the ankle over the sole */
  ankle: number;
  up: number;
  ahead: number;
  upper: number;
  /** elbow to the middle of the palm */
  fore: number;
};

/** Angles as the figures' joints have them: − swings a limb forward; + bends
    a knee, − an elbow. The body upright. */
export type KneeRest = { hip: number; knee: number; ankle: number; shoulder: number; elbow: number };

/** the thigh's near enough level, the knee a touch below the hip */
const THIGH_AT = 1.5;
/** How far along the thigh the palm is, and over the middle of it (half the
    leg's thickness, and half the hand's) */
export const PALM_ALONG = 0.86;
export const PALM_OVER = 0.105;

const cosine = (a: number, b: number, c: number) => Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - c * c) / (2 * a * b))));

/** Sat with the hips `drop` over the floor. `lean` is the back's (+ forward). */
export function restOnKnees(s: Sitter, drop: number, lean: number, out: KneeRest): KneeRest {
  // the feet flat: the shin leaning out ahead if it's too long to stand straight
  const under = drop - Math.cos(THIGH_AT) * s.thigh - s.ankle;
  const out1 = Math.acos(Math.max(0.4, Math.min(1, under / s.shin)));
  out.hip = -THIGH_AT;
  out.knee = THIGH_AT - out1;
  out.ankle = out1;
  // from the shoulder (gone forward with the back) to where the palm goes
  const sy = s.up * Math.cos(lean) - s.ahead * Math.sin(lean);
  const sz = s.ahead * Math.cos(lean) + s.up * Math.sin(lean);
  const y = -Math.cos(THIGH_AT) * s.thigh * PALM_ALONG + PALM_OVER - sy;
  const z = Math.sin(THIGH_AT) * s.thigh * PALM_ALONG - sz;
  const d = Math.max(0.12, Math.min(s.upper + s.fore - 0.003, Math.hypot(y, z)));
  out.shoulder = Math.atan2(-z, -y) + cosine(s.upper, d, s.fore) - lean;
  out.elbow = cosine(s.upper, s.fore, d) - Math.PI;
  return out;
}
