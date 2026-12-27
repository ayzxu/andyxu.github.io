/* dunkMoves — how the dunks go, move by move: a power slam and a tomahawk,
   and the ones pro dunkers and the NBA's contests are known for, from an
   eastbay (between the legs) to the scorpion and the 720.

   Each is the ball's own way round the body, and which hand has it, and the
   arms are bent to go with it (dunkRig.ts; npcMotion.ts for the 2-on-2's
   others). So under both legs is under both legs, hand to hand, and behind
   the back is behind the back.

   The ball's keys are [k, x, y, z, who has it from there]: `k` on dunks.ts's
   clock, metres on someone 1.76 m tall stood at the origin (x to their
   left, y up, z ahead). From dunks.ts's COCKED it's on its way to the rim,
   whatever they say. 'air' is let go of, to be caught at the next key;
   'glass' the same, off the backboard on the way. Turns are in whole turns,
   k, v, k, v …; leans in radians. Plain numbers, no THREE. */

export type Hold = 'both' | 'left' | 'right' | 'air' | 'glass';
export type BallKey = readonly [k: number, x: number, y: number, z: number, hold?: Hold];
type Track = readonly number[];

/** The legs in the air: each one's hip (− forward), knee, ankle, and how far out to the side: left, then right */
type Legs = readonly [number, number, number, number, number, number, number, number];
const LEGS = {
  /** a knee right up, for the ball to go under */
  right: [0.14, 0.6, 0.5, -2.05, 1.6, 0.45, 0.05, 0.2],
  left: [-2.05, 1.6, 0.45, 0.14, 0.6, 0.5, 0.2, 0.05],
  both: [-2.08, 1.62, 0.45, -2.08, 1.62, 0.45, 0.19, 0.19],
  /** flung wide, one ahead and one behind */
  split: [-1.2, 0.35, 0.55, 0.62, 0.5, 0.7, 0.4, 0.4],
  /** the heels up behind, arched */
  back: [0.5, 1.5, 0.7, 0.12, 1.95, 0.55, 0.08, 0.13],
  /** long and straight */
  long: [0.08, 0.14, 0.7, 0.2, 0.3, 0.7, 0.05, 0.05],
  /** a ball of knees */
  tuck: [-1.78, 2.05, 0.45, -2.02, 2.2, 0.35, 0.06, 0.1],
} satisfies Record<string, Legs>;
export type LegPose = keyof typeof LEGS;

/** How it goes down: thrown through; the arm in after it, up to the elbow
    (both of them); from behind the back, bent over; or thrown in from above */
export type Finish = 'slam' | 'elbow' | 'elbows' | 'scorpion' | 'throw';

export type Move = {
  ball: readonly BallKey[];
  /** a second ball, in the left hand */
  second?: readonly BallKey[];
  /** turns about the vertical, head over heels (+ forward), and over sideways */
  yaw?: Track;
  flip?: Track;
  roll?: Track;
  /** the whole body tipped (+ forward), the back bent, the shoulders turned (+ to the left), the head nodded (+ down) */
  pitch?: Track;
  back?: Track;
  twist?: Track;
  nod?: Track;
  /** [from, till, how]: eased in and out */
  legs?: readonly (readonly [number, number, LegPose])[];
  /** what the hand that hasn't got it does: [from, till, x, y, z] */
  free?: Partial<Record<'left' | 'right', readonly [number, number, number, number, number]>>;
  finish?: Finish;
  /** what there is to get right on the way, and when: the contest's timing goes by these (then the slam) */
  beats: readonly (readonly [number, string])[];
};

/* --- The ways round ------------------------------------------------------------------------ */

const GATHER: readonly BallKey[] = [
  [0, 0, 0.95, 0.38, 'both'],
  [0.13, 0, 1.06, 0.38],
  [0.2, 0, 1.24, 0.37],
];
const HIGH: BallKey = [0.64, -0.2, 2.03, 0.02];
const LEFT_HIGH: BallKey = [0.64, 0.2, 2.03, 0.02];
const BOTH_HIGH: BallKey = [0.65, 0, 1.98, -0.02];

/** left hand to right, under the right leg, and up the outside of it */
const EASTBAY: readonly BallKey[] = [...GATHER.slice(0, 2), [0.19, 0.03, 1.16, 0.38, 'left'], [0.29, 0.06, 0.93, 0.3], [0.37, -0.08, 0.83, 0.2, 'right'], [0.45, -0.38, 0.92, 0.18], [0.54, -0.46, 1.45, 0.22], HIGH];
/** the other way: in from the outside, and the left hand takes it up */
const INVERTED: readonly BallKey[] = [...GATHER.slice(0, 2), [0.19, -0.14, 1.12, 0.38, 'right'], [0.28, -0.42, 0.96, 0.22], [0.36, -0.12, 0.83, 0.2, 'left'], [0.45, 0.16, 0.98, 0.36], [0.54, 0.4, 1.45, 0.26], LEFT_HIGH];
/** under the right, back over, and under the left */
const DOUBLE_EASTBAY: readonly BallKey[] = [...GATHER.slice(0, 2), [0.17, 0.01, 1.14, 0.42, 'left'], [0.24, 0, 0.88, 0.25], [0.29, -0.1, 0.82, 0.2, 'right'], [0.35, -0.44, 1.02, 0.36], [0.405, -0.1, 1.24, 0.6], [0.45, 0.0, 0.94, 0.3], [0.49, 0.1, 0.83, 0.2, 'left'], [0.55, 0.42, 1.05, 0.22], [0.6, 0.42, 1.6, 0.18], [0.66, 0.2, 2.03, 0.02]];
/** under the pair of them, hand to hand */
const UNDERBOTH: readonly BallKey[] = [...GATHER.slice(0, 2), [0.18, 0.12, 1.16, 0.38, 'left'], [0.27, 0.42, 0.98, 0.24], [0.35, 0.2, 0.82, 0.18], [0.39, 0, 0.8, 0.17, 'right'], [0.44, -0.24, 0.82, 0.18], [0.52, -0.46, 1.2, 0.18], [0.58, -0.4, 1.7, 0.14], [0.65, -0.2, 2.03, 0.02]];
/** round behind, right hand to left */
const BEHIND: readonly BallKey[] = [...GATHER.slice(0, 2), [0.19, -0.16, 1.14, 0.35, 'right'], [0.28, -0.44, 1.05, 0.04], [0.38, 0, 1.02, -0.27, 'left'], [0.46, 0.43, 1.08, -0.02], [0.55, 0.43, 1.5, 0.2], LEFT_HIGH];
const WINDMILL: readonly BallKey[] = [...GATHER.slice(0, 2), [0.19, -0.1, 1.14, 0.4, 'right'], [0.29, -0.36, 0.86, 0.16], [0.38, -0.44, 0.94, -0.36], [0.48, -0.38, 1.5, -0.66], [0.57, -0.27, 1.99, -0.38], HIGH];
const CRADLE: readonly BallKey[] = [...GATHER.slice(0, 2), [0.2, -0.12, 1.14, 0.34, 'right'], [0.31, -0.38, 1.0, 0.02], [0.41, -0.38, 0.98, -0.1], [0.5, -0.3, 1.2, 0.34], [0.58, -0.2, 1.75, 0.34], [0.66, -0.2, 2.03, 0.02]];
/** both hands, down the back of the neck to the shoulder blades */
const SCRATCH: readonly BallKey[] = [...GATHER, [0.32, 0, 1.78, 0.2], [0.41, 0, 1.86, -0.12], [0.5, 0, 1.45, -0.31], [0.565, 0, 1.42, -0.31], [0.67, 0, 1.96, -0.1]];
/** up, all the way down to the waist, and up again */
const PUMP: readonly BallKey[] = [...GATHER, [0.31, 0, 1.82, 0.26], [0.38, 0, 1.86, 0.24], [0.5, 0, 0.94, 0.38], [0.53, 0, 0.94, 0.39], [0.6, 0, 1.46, 0.46], [0.67, 0, 1.98, 0.1]];
/** held in at the chest, to spin with */
const TUCKED: readonly BallKey[] = [...GATHER, [0.28, 0, 1.2, 0.3], [0.5, 0, 1.22, 0.3], [0.67, 0, 1.98, 0]];
/** straight up in one hand */
const STATUE: readonly BallKey[] = [...GATHER.slice(0, 2), [0.2, -0.05, 1.3, 0.37, 'right'], [0.3, -0.19, 1.85, 0.24], [0.4, -0.2, 2.05, 0.06], [0.65, -0.19, 2.06, 0.03]];
const COCKED_BACK: readonly BallKey[] = [...GATHER.slice(0, 2), [0.2, -0.05, 1.28, 0.36, 'right'], [0.36, -0.27, 1.76, 0.1], [0.5, -0.25, 1.84, -0.24], [0.57, -0.24, 1.86, -0.25], [0.67, -0.2, 2.02, -0.04]];
const SCORPION: readonly BallKey[] = [...GATHER.slice(0, 2), [0.2, -0.18, 1.1, 0.34, 'right'], [0.31, -0.42, 0.98, 0.08], [0.41, -0.34, 1.05, -0.32], [0.52, -0.24, 1.3, -0.52], [0.64, -0.2, 1.42, -0.6]];

/** once, half, one and a half and twice round */
const ONCE: Track = [0.14, 0, 0.64, 1];
const HALF: Track = [0.16, 0, 0.6, 0.5];
const KNEE: Track = [0.18, 0.04, 0.32, 0.42, 0.44, 0.36, 0.64, -0.2, 0.8, 0.25, 1, 0.05];
/** (bent over it as it goes under, whatever's going on with the head) */
const LOOK_DOWN: Track = [0.15, -0.2, 0.32, 0.45, 0.46, 0.2, 0.62, -0.42, 0.8, 0.02, 1, -0.1];
const BENT: Track = [0.18, 0, 0.42, 0.75, 0.62, 1.28, 0.86, 1.28, 1, 0.2];

/* --- The dunks ----------------------------------------------------------------------------- */

/** upright, the head back out of the way, for an arm to go in to the elbow */
const RISEN: Track = [0.2, 0, 0.6, -0.14, 0.8, -0.04, 1, 0];
const BACK_OFF: Track = [0.2, -0.3, 0.6, -0.4, 0.8, -0.3, 1, -0.1];
const reaching = { back: RISEN, nod: BACK_OFF } as const;
const legsUnder = { back: KNEE, nod: LOOK_DOWN } as const;
const rightKnee = [[0.16, 0.56, 'right']] as const;
const bothKnees = [[0.16, 0.6, 'both']] as const;
const heels = [[0.26, 0.7, 'back']] as const;

export const MOVES = {
  power: { ball: [...GATHER, [0.34, 0, 1.84, 0.16], [0.47, 0, 1.86, -0.16], [0.57, 0, 1.82, -0.25], [0.68, 0, 1.98, -0.05]], legs: heels, back: [0.2, 0.04, 0.45, -0.1, 0.62, -0.24, 0.8, 0.3, 1, 0.06], beats: [[0.47, 'Cock it back']] },
  tomahawk: { ball: COCKED_BACK, legs: heels, back: [0.2, 0.04, 0.45, -0.1, 0.62, -0.2, 0.8, 0.3, 1, 0.06], beats: [[0.47, 'Cock it back']] },
  reverse: { ball: [...GATHER, [0.34, 0, 1.78, 0.3], [0.5, 0, 2.0, 0.06], [0.65, 0, 2.04, -0.08]], yaw: HALF, beats: [[0.42, 'Turn']] },
  cradle: { ball: CRADLE, legs: [[0.2, 0.6, 'tuck']], beats: [[0.36, 'Down to the hip'], [0.54, 'And round']] },
  windmill: { ball: WINDMILL, legs: heels, beats: [[0.36, 'Down'], [0.54, 'And round']] },
  spin360: { ball: TUCKED, yaw: ONCE, legs: [[0.18, 0.58, 'tuck']], beats: [[0.34, '180'], [0.52, '360']] },
  flip: { ball: TUCKED, flip: [0.14, 0, 0.66, 1], legs: [[0.16, 0.6, 'tuck']], beats: [[0.34, 'Over'], [0.54, 'Out of it']] },
  betweenLegs: { ball: EASTBAY, ...legsUnder, legs: rightKnee, beats: [[0.37, 'Through the legs']] },

  statue: { ball: STATUE, legs: [[0.24, 0.72, 'long']], nod: [0.2, -0.3, 0.8, -0.35, 1, -0.1], beats: [[0.42, 'Hold it up']] },
  backscratch: { ball: SCRATCH, legs: heels, back: [0.2, 0.02, 0.5, -0.24, 0.62, -0.22, 0.8, 0.3, 1, 0.05], beats: [[0.52, 'Down the back']] },
  doublePump: { ball: PUMP, legs: [[0.4, 0.62, 'tuck']], back: [0.2, 0, 0.38, -0.12, 0.52, 0.5, 0.66, -0.15, 0.8, 0.3, 1, 0.05], beats: [[0.36, 'Up'], [0.52, 'Down']] },
  noLook: { ball: COCKED_BACK, legs: heels, free: { left: [0.24, 0.99, -0.03, 1.66, 0.2] }, nod: [0.2, -0.1, 0.4, 0.2, 1, 0.15], beats: [[0.36, 'Cover your eyes']] },
  windmill2: { ball: [...GATHER, [0.3, -0.16, 0.9, 0.34], [0.38, -0.4, 0.96, 0.1], [0.47, -0.42, 1.4, -0.12], [0.56, -0.24, 1.85, -0.14], BOTH_HIGH], twist: [0.2, 0, 0.4, -0.6, 0.6, -0.1, 1, 0], legs: heels, beats: [[0.42, 'Round']] },
  eyeLevel: { ball: [...GATHER, [0.34, 0, 1.8, 0.3], [0.64, 0, 1.94, 0.16]], legs: [[0.24, 0.74, 'back']], nod: [0.2, -0.3, 0.5, 0.1, 0.7, 0.55, 1, 0.3], beats: [[0.46, 'Hang there']] },

  clutchReverse: { ball: PUMP, yaw: HALF, legs: [[0.4, 0.62, 'tuck']], back: [0.2, 0, 0.38, -0.1, 0.52, 0.45, 0.66, -0.2, 0.8, -0.2, 1, 0], beats: [[0.34, 'Turn'], [0.52, 'Clutch']] },
  reverseWindmill: { ball: WINDMILL, yaw: HALF, legs: heels, beats: [[0.32, 'Turn'], [0.5, 'Windmill']] },
  windmill360: { ball: WINDMILL, yaw: ONCE, legs: heels, beats: [[0.34, 'Spin'], [0.5, 'Windmill']] },
  cradle360: { ball: CRADLE, yaw: ONCE, legs: [[0.2, 0.6, 'tuck']], beats: [[0.36, 'Cradle'], [0.52, 'Round']] },
  scratch360: { ball: SCRATCH, yaw: ONCE, legs: heels, back: [0.2, 0.02, 0.5, -0.22, 0.62, -0.2, 0.8, 0.3, 1, 0.05], beats: [[0.36, 'Spin'], [0.53, 'Down the back']] },
  honey360: { ball: STATUE, yaw: ONCE, ...reaching, legs: [[0.24, 0.7, 'long']], finish: 'elbow', beats: [[0.4, 'Spin'], [0.58, 'Reach']] },
  spin540: { ball: TUCKED, yaw: [0.13, 0, 0.67, 1.5], legs: [[0.18, 0.62, 'tuck']], beats: [[0.32, '180'], [0.45, '360'], [0.58, '540']] },
  windmill540: { ball: WINDMILL, yaw: [0.13, 0, 0.67, 1.5], legs: heels, beats: [[0.32, '180'], [0.46, 'Windmill'], [0.6, '540']] },
  spin720: { ball: TUCKED, yaw: [0.13, 0, 0.7, 2], legs: [[0.17, 0.64, 'tuck']], beats: [[0.28, '180'], [0.39, '360'], [0.5, '540'], [0.61, '720']] },

  inverted: { ball: INVERTED, ...legsUnder, legs: rightKnee, beats: [[0.28, 'Outside'], [0.38, 'In and through']] },
  eastbayReverse: { ball: EASTBAY, yaw: HALF, ...legsUnder, back: [0.18, 0.04, 0.32, 0.42, 0.44, 0.36, 0.64, -0.2, 1, 0], legs: rightKnee, beats: [[0.37, 'Through the legs'], [0.54, 'Backwards']] },
  eastbay360: { ball: EASTBAY, yaw: ONCE, ...legsUnder, legs: rightKnee, beats: [[0.38, 'Through the legs'], [0.55, 'All the way round']] },
  inverted360: { ball: INVERTED, yaw: ONCE, ...legsUnder, legs: rightKnee, beats: [[0.27, 'Outside'], [0.38, 'In and through'], [0.55, 'Round']] },
  doubleEastbay: { ball: DOUBLE_EASTBAY, back: [0.16, 0.05, 0.28, 0.42, 0.52, 0.4, 0.66, -0.18, 0.8, 0.25, 1, 0.05], nod: LOOK_DOWN, legs: [[0.13, 0.63, 'both']], beats: [[0.29, 'Under one'], [0.4, 'Over'], [0.5, 'Under the other']] },
  underboth: { ball: UNDERBOTH, ...legsUnder, legs: bothKnees, beats: [[0.3, 'Knees up'], [0.41, 'Under both']] },
  underbothReverse: { ball: UNDERBOTH, yaw: HALF, ...legsUnder, back: [0.18, 0.04, 0.34, 0.45, 0.46, 0.38, 0.64, -0.2, 1, 0], legs: bothKnees, beats: [[0.3, 'Knees up'], [0.41, 'Under both'], [0.55, 'Backwards']] },
  underboth360: { ball: UNDERBOTH, yaw: ONCE, ...legsUnder, legs: bothKnees, beats: [[0.28, 'Knees up'], [0.4, 'Under both'], [0.55, 'Round']] },

  behindBack: { ball: BEHIND, twist: [0.18, 0, 0.3, -0.35, 0.44, 0.35, 0.62, 0], legs: heels, beats: [[0.38, 'Behind the back']] },
  behindBack360: { ball: BEHIND, yaw: ONCE, legs: heels, beats: [[0.38, 'Behind the back'], [0.55, 'Round']] },
  backLegs: {
    ball: [...GATHER.slice(0, 2), [0.18, -0.16, 1.12, 0.34, 'right'], [0.24, -0.44, 1.04, 0.02], [0.31, 0, 1.02, -0.27, 'left'], [0.37, 0.43, 1.02, 0.02], [0.42, 0.24, 0.92, 0.32], [0.47, -0.08, 0.83, 0.2, 'right'], [0.53, -0.42, 1.0, 0.18], [0.59, -0.42, 1.6, 0.18], [0.67, -0.2, 2.03, 0.02]],
    back: [0.18, 0.04, 0.32, 0.05, 0.44, 0.42, 0.52, 0.32, 0.66, -0.2, 0.8, 0.25, 1, 0.05],
    nod: LOOK_DOWN,
    legs: [[0.3, 0.6, 'right']],
    beats: [[0.31, 'Behind the back'], [0.47, 'Through the legs']],
  },
  lostFound: { ball: [...GATHER.slice(0, 2), [0.19, -0.14, 1.14, 0.35, 'right'], [0.28, -0.43, 1.05, 0.02], [0.36, -0.06, 1.18, -0.3, 'air'], [0.53, -0.26, 1.66, 0.32, 'right'], [0.66, -0.2, 2.03, 0.02]], yaw: ONCE, legs: heels, beats: [[0.36, 'Lose it'], [0.53, 'Find it']] },
  scorpion: { ball: SCORPION, pitch: BENT, back: [0.2, 0.1, 0.6, 0.2, 0.86, 0.2, 1, 0], nod: [0.15, -0.2, 0.4, 0.35, 0.86, 0.35, 1, -0.1], legs: [[0.26, 0.9, 'back']], free: { left: [0.34, 0.99, 0.56, 1.28, 0.2] }, finish: 'scorpion', beats: [[0.4, 'Behind you'], [0.57, 'Bend over it']] },
  scorpion360: { ball: SCORPION, yaw: ONCE, pitch: BENT, back: [0.2, 0.1, 0.6, 0.2, 0.86, 0.2, 1, 0], nod: [0.15, -0.2, 0.4, 0.35, 0.86, 0.35, 1, -0.1], legs: [[0.26, 0.9, 'back']], free: { left: [0.34, 0.99, 0.56, 1.28, 0.2] }, finish: 'scorpion', beats: [[0.32, 'Spin'], [0.44, 'Behind you'], [0.58, 'Bend over it']] },

  honeydip: { ball: STATUE, ...reaching, legs: [[0.24, 0.7, 'long']], finish: 'elbow', beats: [[0.52, 'Reach']] },
  doubleElbow: { ball: [...GATHER, [0.34, 0, 1.8, 0.28], [0.48, 0, 2.02, 0.08], [0.65, 0, 2.04, 0.04]], ...reaching, legs: heels, finish: 'elbows', beats: [[0.48, 'Higher']] },
  reverseDoubleElbow: { ball: [...GATHER, [0.34, 0, 1.7, 0.28], [0.5, 0, 2.02, 0.02], [0.65, 0, 2.04, -0.06]], yaw: HALF, back: RISEN, legs: heels, finish: 'elbows', beats: [[0.36, 'Turn'], [0.54, 'Higher']] },
  eastbayHoney: { ball: EASTBAY, nod: LOOK_DOWN, back: [0.18, 0.04, 0.32, 0.42, 0.44, 0.36, 0.64, -0.2, 0.8, -0.04, 1, 0], legs: rightKnee, finish: 'elbow', beats: [[0.37, 'Through the legs'], [0.56, 'Reach']] },
  windmillHoney: { ball: WINDMILL, ...reaching, legs: heels, finish: 'elbow', beats: [[0.44, 'Windmill'], [0.58, 'Reach']] },

  doubleFlip: { ball: TUCKED, flip: [0.13, 0, 0.7, 2], legs: [[0.15, 0.66, 'tuck']], beats: [[0.34, 'Over'], [0.56, 'And again']] },
  backflip: { ball: TUCKED, flip: [0.14, 0, 0.66, -1], legs: [[0.16, 0.6, 'tuck']], beats: [[0.32, 'Back'], [0.52, 'And over']] },
  sideFlip: { ball: TUCKED, roll: [0.14, 0, 0.66, 1], legs: [[0.2, 0.6, 'split']], beats: [[0.32, 'Sideways'], [0.52, 'And over']] },
  corkscrew: { ball: TUCKED, yaw: ONCE, flip: [0.14, 0, 0.66, 1], legs: [[0.16, 0.6, 'tuck']], beats: [[0.3, 'Twist'], [0.43, 'Over'], [0.56, 'Out of it']] },

  freeThrow: { ball: [...GATHER.slice(0, 2), [0.19, -0.05, 1.2, 0.38, 'right'], [0.31, -0.36, 1.42, 0.36], [0.46, -0.42, 1.82, 0.2], HIGH], legs: [[0.17, 0.72, 'split']], nod: [0.2, -0.3, 0.8, -0.3, 1, -0.1], beats: [[0.44, 'Keep flying']] },
  superman: { ball: [...GATHER.slice(0, 2), [0.2, -0.06, 1.28, 0.37, 'right'], [0.36, -0.22, 1.86, 0.2], [0.55, -0.22, 2.0, -0.06], [0.68, -0.2, 2.04, 0.24]], pitch: [0.25, 0, 0.5, 0.5, 0.72, 0.42, 1, 0], legs: [[0.26, 0.82, 'long']], free: { left: [0.26, 0.8, 0.34, 1.0, 0.1] }, finish: 'throw', beats: [[0.5, 'Fly']] },
  offGlass: { ball: [[0, 0, 0.95, 0.38, 'both'], [0.08, 0, 1.2, 0.42], [0.16, 0, 1.7, 0.46, 'glass'], [0.56, 0, 1.95, 0.3, 'both'], [0.67, 0, 2.0, 0]], legs: heels, beats: [[0.36, 'Go and get it'], [0.56, 'Catch it']] },
  twoBalls: { ball: [[0, -0.24, 0.95, 0.32, 'right'], [0.13, -0.26, 1.06, 0.32], [0.3, -0.36, 1.4, 0.26], [0.45, -0.32, 1.86, 0.08], [0.64, -0.23, 2.02, 0.02]], second: [[0, 0.24, 0.95, 0.32, 'left'], [0.13, 0.26, 1.06, 0.32], [0.3, 0.36, 1.4, 0.26], [0.45, 0.32, 1.86, 0.08], [0.74, 0.23, 2.02, 0.02]], legs: heels, beats: [[0.44, 'Both up']] },
} satisfies Record<string, Move>;

export type MoveId = keyof typeof MOVES;
/** How a dunk goes */
export const moveOf = (id: MoveId): Move => MOVES[id];

/* --- Any moment of one ---------------------------------------------------------------------- */

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const smooth = (a: number, b: number, t: number) => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** A value eased from key to key: k, value, k, value … */
export function trackAt(keys: Track | undefined, k: number, none = 0): number {
  if (!keys) return none;
  if (k <= keys[0]) return keys[1];
  for (let i = 2; i < keys.length; i += 2) if (k < keys[i]) return keys[i - 1] + (keys[i + 1] - keys[i - 1]) * smooth(keys[i - 2], keys[i], k);
  return keys[keys.length - 1];
}
/** a turn: gathers pace and slows, but not so much as an ease (they spin at a steady rate in the air) */
export function turnsAt(keys: Track | undefined, k: number): number {
  if (!keys) return 0;
  const u = clamp01((k - keys[0]) / (keys[2] - keys[0]));
  return keys[1] + (keys[3] - keys[1]) * (0.55 * u + 0.45 * u * u * (3 - 2 * u));
}

/** Which key a moment's past */
function keyAt(keys: readonly BallKey[], k: number): number {
  let i = 0;
  while (i < keys.length - 1 && k >= keys[i + 1][0]) i++;
  return i;
}
/** Who has it at the i'th key */
function heldAt(keys: readonly BallKey[], i: number): Hold {
  for (; i >= 0; i--) {
    const h = keys[i][4];
    if (h) return h;
  }
  return 'both';
}
export const holdAt = (keys: readonly BallKey[], k: number): Hold => heldAt(keys, keyAt(keys, k));

/** Where the ball is on its way round, k through: a smooth line through the
    keys (straight from hand to hand if it's let go of; who has it, and how
    far through the air it is) */
export function pathAt(keys: readonly BallKey[], k: number): { at: [number, number, number]; hold: Hold; from: BallKey; to: BallKey; u: number } {
  const i = keyAt(keys, k);
  const a = keys[i];
  const b = keys[Math.min(i + 1, keys.length - 1)];
  const hold = heldAt(keys, i);
  const u = a === b ? 0 : clamp01((k - a[0]) / (b[0] - a[0]));
  const at: [number, number, number] = [0, 0, 0];
  const loose = (j: number) => j >= 0 && (heldAt(keys, j) === 'air' || heldAt(keys, j) === 'glass');
  for (let c = 1; c <= 3; c++) {
    if (a === b) {
      at[c - 1] = a[c] as number;
      continue;
    }
    if (loose(i)) {
      at[c - 1] = (a[c] as number) + ((b[c] as number) - (a[c] as number)) * u;
      continue;
    }
    // the way it's going at each end: along the line between its neighbours
    // (starting and ending at rest, and either side of being let go of)
    const slope = (j: number) => {
      const p = keys[j - 1];
      const n = keys[j + 1];
      if (!p || !n || loose(j - 1) || loose(j)) return 0;
      return ((n[c] as number) - (p[c] as number)) / (n[0] - p[0]);
    };
    const h = b[0] - a[0];
    const u2 = u * u;
    const u3 = u2 * u;
    at[c - 1] = (2 * u3 - 3 * u2 + 1) * (a[c] as number) + (u3 - 2 * u2 + u) * h * slope(i) + (3 * u2 - 2 * u3) * (b[c] as number) + (u3 - u2) * h * slope(i + 1);
  }
  return { at, hold, from: a, to: b, u };
}

/** How much each hand is on the ball (left, right), coming to it before it's theirs and leaving after */
export function gripsAt(keys: readonly BallKey[], k: number): [number, number] {
  const out: [number, number] = [0, 0];
  const IN = 0.11;
  const OFF = 0.12;
  for (let i = 0; i < keys.length; i++) {
    const h = heldAt(keys, i);
    if (h === 'air' || h === 'glass') continue;
    const from = i === 0 ? -1 : keys[i][0];
    const till = i === keys.length - 1 ? 9 : keys[i + 1][0];
    const w = smooth(from - IN, from, k) * (1 - smooth(till, till + OFF, k));
    if (h !== 'right') out[0] = Math.max(out[0], w);
    if (h !== 'left') out[1] = Math.max(out[1], w);
  }
  return out;
}

/** The legs' own pose, and how far into it they are (0: as any dunk's are) */
export function legsOf(m: Move, k: number): { w: number; pose: Legs; /** something's going under them */ under: boolean } | null {
  let best: { w: number; pose: Legs; under: boolean } | null = null;
  for (const [from, till, name] of m.legs ?? []) {
    const w = smooth(from, from + 0.16, k) * (1 - smooth(till - 0.04, till + 0.13, k));
    if (w > 0 && (!best || w > best.w)) best = { w, pose: LEGS[name], under: name === 'right' || name === 'left' || name === 'both' };
  }
  return best;
}

/** The hand that hasn't got it, put somewhere: where, and how much */
export function freeAt(m: Move, side: 'left' | 'right', k: number): { w: number; at: readonly [number, number, number] } | null {
  const f = m.free?.[side];
  if (!f) return null;
  const w = smooth(f[0], f[0] + 0.12, k) * (1 - smooth(f[1] - 0.1, f[1], k));
  return w > 0 ? { w, at: [f[2], f[3], f[4]] } : null;
}
