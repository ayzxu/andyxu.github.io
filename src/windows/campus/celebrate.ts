/* celebrate — how a footballer carries on: sliding on the knees, a leap
   and a spin with the arms flung down, a hand cupped to an ear, roaring at
   a save, waving the arms on the line to put a taker off, stood arm in arm
   on halfway, a cup held up. One frame each, as plain numbers, so you
   (runner.ts) and the crowd's figures (fieldPlay.ts) do them alike.

   Angles are a figure's own: a limb's `rx` swings it forward (−) or back,
   `rz` out from the body (+), `bend` folds it (arms below 0, legs above). */

export type Party = 'slide' | 'leap' | 'ear' | 'roar' | 'taunt' | 'arms' | 'trophy' | 'breath';
export const PARTIES = new Set<string>(['slide', 'leap', 'ear', 'roar', 'taunt', 'arms', 'trophy', 'breath'] satisfies Party[]);

export type PartyLimb = { rx: number; rz: number; bend: number };
export type PartyFrame = {
  armL: PartyLimb;
  armR: PartyLimb;
  legL: PartyLimb;
  legR: PartyLimb;
  /** how much of the legs is this (0: they're running, or stood, as they were) */
  legs: number;
  /** and of the arms */
  arms: number;
  /** the trunk forward (+), and the head down (+) */
  lean: number;
  nod: number;
  /** the whole of them up off the ground, or down toward it (m) */
  lift: number;
  /** turned about as they go (turns) */
  spin: number;
};

const limb = (): PartyLimb => ({ rx: 0, rz: 0, bend: 0 });
export const partyFrame = (): PartyFrame => ({ armL: limb(), armR: limb(), legL: limb(), legR: limb(), legs: 0, arms: 1, lean: 0, nod: 0, lift: 0, spin: 0 });

const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** eased from 0 to 1 as x goes from a to b */
const smooth = (a: number, b: number, x: number) => {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const put = (l: PartyLimb, rx: number, rz: number, bend: number) => {
  l.rx = rx;
  l.rz = rz;
  l.bend = bend;
};

/** A slide: when the knees are down, and how far the hips come down to it (m) */
export const DOWN = 0.32;
const KNEEL = 0.46;
/** A leap: off the ground, back on it, and how high (m) */
export const LEAP: [number, number] = [0.22, 0.86];
const LEAP_UP = 0.72;

/** `kind`, `t` seconds in, into `f` (`seed`: so no two do it in time) */
export function partyAt(kind: Party, t: number, f: PartyFrame, seed = 0): PartyFrame {
  f.legs = 0;
  f.arms = 1;
  f.lean = f.nod = f.lift = f.spin = 0;
  switch (kind) {
    case 'slide': {
      // down onto the knees at a run, leant back, the arms thrown wide, and
      // then the fists drawn in and shaken
      const k = smooth(0, DOWN, t);
      const shout = smooth(0.95, 1.25, t);
      const shake = Math.sin(t * 19) * 0.07 * shout;
      put(f.armL, mix(mix(-0.5, 0.1, k), -0.55, shout) + shake, mix(mix(0.3, 1.25, k), 0.62, shout), mix(mix(-0.8, -0.18, k), -1.7, shout));
      put(f.armR, mix(mix(-0.5, 0.1, k), -0.55, shout) - shake, mix(mix(0.3, 1.25, k), 0.62, shout), mix(mix(-0.8, -0.18, k), -1.7, shout));
      // (the shins flat along the grass behind the knees)
      put(f.legL, -0.34, 0.2, 1.9);
      put(f.legR, -0.26, 0.2, 1.84);
      f.legs = k;
      f.lean = mix(-0.34 * k, 0.12, shout);
      f.nod = mix(-0.38 * k, -0.16, shout);
      f.lift = -KNEEL * k;
      break;
    }
    case 'leap': {
      // a gather, up with a whole turn on the way, and down wide with the
      // arms flung behind, chest out; held there
      const [a, b] = LEAP;
      const dip = smooth(0, a * 0.7, t) * (1 - smooth(a * 0.7, a + 0.05, t));
      const u = clamp((t - a) / (b - a));
      const up = smooth(a, a + 0.16, t) * (1 - smooth(b - 0.2, b, t));
      const land = smooth(b - 0.06, b + 0.05, t);
      const give = land * (1 - smooth(b + 0.12, b + 0.5, t));
      f.lift = 4 * LEAP_UP * u * (1 - u) - 0.1 * dip - 0.09 * give - 0.055 * land * (1 - give);
      f.spin = smooth(0, 1, u);
      const rx = mix(mix(mix(-0.2, 0.6, dip), -2.7, up), 0.52, land);
      const rz = mix(mix(0.15, 0.3, up), 0.62, land);
      put(f.armL, rx, rz, mix(-0.4, -0.12, land));
      put(f.armR, rx, rz, mix(-0.4, -0.12, land));
      const crouch = Math.max(dip, give * 0.8);
      put(f.legL, mix(-0.45 * crouch - 0.05, 0.12, up), mix(0.08, 0.42, land), mix(0.95 * crouch + 0.08, 0.75, up));
      put(f.legR, mix(-0.45 * crouch - 0.05, -0.2, up), mix(0.08, 0.42, land), mix(0.95 * crouch + 0.08, 0.35, up));
      f.legs = Math.max(dip, up, land);
      f.lean = 0.2 * dip - 0.16 * land;
      f.nod = -0.32 * land - 0.1 * up;
      break;
    }
    case 'ear': {
      // a hand cupped to the ear at the lot of them, the other held out
      const k = smooth(0, 0.3, t);
      const nodding = Math.sin(t * 3.1) * 0.05;
      put(f.armR, mix(-0.2, -1.62, k), mix(0.1, 0.62, k), mix(-0.4, -2.35, k));
      put(f.armL, mix(-0.2, -0.75, k), mix(0.1, 1.0, k), mix(-0.4, -0.35, k));
      f.lean = 0.1 * k;
      f.nod = -0.05 * k + nodding;
      break;
    }
    case 'roar': {
      // both fists clenched low, bent into it, shaking with it
      const k = smooth(0, 0.16, t);
      const shake = Math.sin(t * 23) * 0.06 * k * (1 - smooth(1.6, 2.4, t));
      put(f.armL, mix(-0.3, -0.62, k) + shake, mix(0.2, 0.6, k), mix(-0.6, -1.55, k) + shake);
      put(f.armR, mix(-0.3, -0.62, k) - shake, mix(0.2, 0.6, k), mix(-0.6, -1.55, k) - shake);
      put(f.legL, -0.32, 0.24, 0.42);
      put(f.legR, -0.12, 0.24, 0.36);
      f.legs = k;
      f.lift = -0.06 * k;
      f.lean = 0.24 * k;
      f.nod = -0.34 * k;
      break;
    }
    case 'taunt': {
      // two jumps on the line with the arms flung up wide: look how much of the goal there is
      const up = smooth(0, 0.18, t);
      const s = Math.sin((t + seed) * 5);
      const hop = Math.max(0, Math.sin(t * 7.6 - 0.9)) * up;
      put(f.armL, mix(-0.6, -0.25, up), mix(0.5, 2.35 + 0.16 * s, up), mix(-0.8, -0.16, up));
      put(f.armR, mix(-0.6, -0.25, up), mix(0.5, 2.35 - 0.16 * s, up), mix(-0.8, -0.16, up));
      put(f.legL, -0.28 * (1 - hop), 0.26, 0.55 * (1 - hop) + 0.1);
      put(f.legR, -0.28 * (1 - hop), 0.26, 0.55 * (1 - hop) + 0.1);
      f.legs = 1;
      f.lift = 0.17 * hop - 0.05 * (1 - hop);
      f.nod = -0.1;
      break;
    }
    case 'arms': {
      // in a line, an arm round each neighbour's shoulders, swaying
      const sway = Math.sin(t * 1.3) * 0.03;
      put(f.armL, 0.12, 1.42 + sway, -0.14);
      put(f.armR, 0.12, 1.42 - sway, -0.14);
      f.nod = 0.02 + 0.04 * Math.sin(t * 0.7 + seed * 9);
      break;
    }
    case 'trophy': {
      // a cup held up over the head in both hands, and shaken at them
      const k = smooth(0, 0.35, t);
      const pump = 0.1 * Math.sin(t * 7) * smooth(0.5, 0.8, t);
      put(f.armL, mix(-0.9, -2.86, k), mix(-0.1, -0.1, k), mix(-1.3, -0.32 + pump, k));
      put(f.armR, mix(-0.9, -2.86, k), mix(-0.1, -0.1, k), mix(-1.3, -0.32 + pump, k));
      f.lean = -0.08 * k;
      f.nod = -0.42 * k;
      f.lift = 0.12 * Math.max(0, Math.sin(t * 7)) * smooth(0.5, 0.8, t);
      break;
    }
    case 'breath': {
      // over the ball before it: the chest filled and let go, the eyes on the goal
      const s = Math.sin(t * 2.1);
      put(f.armL, 0.06 + 0.03 * s, 0.17 + 0.03 * s, -0.16);
      put(f.armR, 0.06 + 0.03 * s, 0.17 + 0.03 * s, -0.16);
      f.lean = -0.03 * s;
      f.nod = -0.02 + 0.05 * Math.sin(t * 0.9);
      break;
    }
  }
  return f;
}
