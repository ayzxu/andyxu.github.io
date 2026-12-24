/* lawnMoves — how a body moves through the lawn games' touches (volleyball,
   spikeball): a forearm pass, an overhead set, a spike, a block, a slap down
   onto a spikeball net, a dig at full stretch, a spikeball serve's toss and
   the low ready stance between them. Kept as keyframes of a few angles,
   shared by your figure (runner.ts poseArena) and everyone else's
   (fieldPlay.ts sportPose), so both move alike. Plain numbers, no THREE.

   Time runs from the touch: 0 is when the ball's struck, so a move's
   wind-up is at negative times (a game that knows a touch is coming can
   start the move that much early, see LAWN_LEAD) and its follow-through and
   recovery after. Between keys the angles follow a smooth curve through
   them (no stop at each key), held still at the first and the last. */

export type LawnMove = 'bump' | 'set' | 'spike' | 'slap' | 'dive' | 'block' | 'underhand' | 'floater' | 'pump' | 'clap' | 'slump';

/** The channels of a frame: each arm's lift (rx, − forward and up), spread
    (rz, + away from the body, − across it) and elbow (bend, − folded); the
    body's lean forward (+), twist (+ the right shoulder back), the head's
    nod (+ down, − looking up), how deep the knees bend (0 standing … 1 a
    deep crouch), and the legs tucked under in the air (0 … 1); and, for a
    hit in the air, the trunk tipped over to the left (+), the heels kicked
    up behind (0 … 1) and the legs snapped through in front (0 … 1: swingLeg),
    the hitting forearm rolled over about its own length (rad, + the palm
    out in front) and the wrist (+ snapped over, − laid back) */
export const enum Ch {
  RRx,
  RRz,
  RBend,
  LRx,
  LRz,
  LBend,
  Lean,
  Twist,
  Nod,
  Crouch,
  Tuck,
  Side,
  Kick,
  Pike,
  Roll,
  Wrist,
}
export const CHANNELS = 16;
const STRIDE = CHANNELS + 1;

/** The ready stance: low, weight forward, hands out in front at the waist */
const READY = [-0.55, 0.3, -1.05, -0.55, 0.3, -1.05, 0.25, 0, -0.1, 0.55, 0, 0, 0, 0, 0, 0];

/** a key: its time, then its channels (the last ones, left out, are 0) */
const k = (t: number, f: number[]) => [t, ...f, ...new Array<number>(CHANNELS - f.length).fill(0)];
/** one of a hit's: each arm, the trunk (lean, twist, tipped over), the knees, the legs in the air, the forearm and the wrist */
const hit = (r: [number, number, number], l: [number, number, number], trunk: [number, number, number], nod: number, crouch: number, legs: [tuck: number, kick: number, pike: number], hand: [number, number]) => [...r, ...l, trunk[0], trunk[1], nod, crouch, legs[0], trunk[2], legs[1], legs[2], ...hand];
const both = (rx: number, rz: number, bend: number, lean: number, twist: number, nod: number, crouch: number, tuck = 0) => [rx, rz, bend, rx, rz, bend, lean, twist, nod, crouch, tuck];
const ready = (lean = 0.25, crouch = 0.55) => both(-0.55, 0.3, -1.05, lean, 0, -0.1, crouch);

/** [time, ...channels] per key, flat */
const KEYS: Record<LawnMove, number[]> = {
  // the platform made early and low, the ball met with a lift from the
  // legs (not a swing of the arms), the arms following through to the
  // target, back to ready
  bump: [
    ...k(-0.3, ready(0.3, 0.62)),
    ...k(-0.12, both(-0.8, -0.24, -0.08, 0.42, 0, 0.15, 0.78)),
    ...k(0, both(-0.98, -0.26, -0.05, 0.3, 0, 0.05, 0.6)),
    ...k(0.16, both(-1.3, -0.22, -0.06, 0.12, 0, -0.2, 0.22)),
    ...k(0.4, both(-1.05, -0.05, -0.35, 0.18, 0, -0.15, 0.3)),
    ...k(0.72, ready()),
  ],
  // hands up early, a window over the forehead, knees bent; the ball taken
  // there and the whole body extending up through it
  set: [
    ...k(-0.38, ready()),
    ...k(-0.16, both(-2.15, 0.38, -1.5, 0.05, 0, -0.4, 0.5)),
    ...k(0, both(-2.25, 0.32, -1.3, 0.02, 0, -0.45, 0.4)),
    ...k(0.14, both(-2.9, 0.15, -0.15, -0.06, 0, -0.35, 0)),
    ...k(0.42, both(-1.5, 0.3, -0.55, 0.1, 0, -0.15, 0.25)),
    ...k(0.75, ready()),
  ],
  // a swing as it's taught, everything in its turn from the ground up:
  // the approach's arms thrown right back behind, and swung through and up
  // with the jump; the bow and arrow (the hitting elbow drawn back as high
  // as the shoulder, the hand open by the ear, that shoulder turned away,
  // the other arm pointing at the ball, the back arched and the heels
  // kicked up behind); then the chest comes round, the other arm pulled
  // down into the belly with it, the elbow leading and the hand left
  // behind the head; and last the arm, whipped out straight to the ball at
  // the top of the reach, leant over off it; the wrist snapped over the
  // ball, the arm on down across the body to the other hip as the legs
  // snap through in front; and down on both feet, the knees giving
  spike: [
    ...k(-0.82, hit([0.1, 0.2, -0.5], [0.1, 0.2, -0.5], [0.3, 0, 0], -0.1, 0.4, [0, 0, 0], [0, 0])),
    ...k(-0.63, hit([1.25, 0.26, -0.1], [1.25, 0.26, -0.1], [0.62, 0, 0], -0.3, 0.72, [0, 0, 0], [0, 0])),
    ...k(-0.49, hit([-0.35, 0.18, -0.3], [-0.5, 0.18, -0.25], [0.34, 0.1, 0], -0.3, 0.5, [0.1, 0, 0], [0, 0])),
    ...k(-0.34, hit([-2.15, 0.55, -0.95], [-2.45, 0.18, -0.2], [-0.02, 0.38, -0.05], -0.35, 0.05, [0.5, 0.3, 0], [0.5, -0.15])),
    ...k(-0.2, hit([-2.12, 1.2, -1.72], [-2.78, 0.12, -0.12], [-0.27, 0.74, -0.13], -0.45, 0, [1, 0.85, 0], [1.1, -0.35])),
    ...k(-0.1, hit([-2.2, 1.24, -1.92], [-2.45, 0.2, -0.3], [-0.38, 0.72, -0.08], -0.45, 0, [1, 1, 0], [1.2, -0.5])),
    ...k(-0.055, hit([-2.42, 1.02, -1.75], [-1.3, 0.28, -1.2], [-0.29, 0.42, 0.1], -0.4, 0, [0.9, 0.88, 0.05], [1.2, -0.6])),
    ...k(-0.022, hit([-2.72, 0.55, -1.08], [-0.75, 0.2, -1.7], [-0.12, 0.1, 0.25], -0.38, 0, [0.75, 0.62, 0.2], [1.2, -0.45])),
    ...k(0.012, hit([-2.93, 0.08, -0.22], [-0.45, 0.12, -1.95], [0.08, -0.2, 0.33], -0.33, 0, [0.55, 0.32, 0.45], [1.2, 0.05])),
    ...k(0.05, hit([-2.15, -0.12, -0.14], [-0.36, 0.1, -1.95], [0.26, -0.38, 0.3], -0.15, 0, [0.45, 0.12, 0.8], [1.15, 0.7])),
    ...k(0.11, hit([-1.2, -0.38, -0.3], [-0.3, 0.14, -1.8], [0.44, -0.56, 0.2], 0, 0, [0.35, 0, 1], [0.9, 0.85])),
    ...k(0.2, hit([-0.42, -0.56, -0.42], [-0.32, 0.24, -1.4], [0.5, -0.6, 0.1], 0.1, 0.05, [0.3, 0, 0.75], [0.6, 0.45])),
    ...k(0.46, hit([-0.35, 0.05, -0.75], [-0.42, 0.3, -1.0], [0.4, -0.2, 0], 0.05, 0.65, [0, 0, 0.1], [0.1, 0.05])),
    ...k(0.82, ready()),
  ],
  // both hands driven up from the chest and pressed over, held there
  block: [
    ...k(-0.15, both(-0.55, 0.3, -1.05, 0.1, 0, -0.15, 0.5)),
    ...k(0, both(-1.9, 0.35, -1.3, 0, 0, -0.25, 0.2)),
    ...k(0.16, both(-2.7, 0.2, -0.12, 0.12, 0, -0.3, 0)),
    ...k(0.4, both(-2.6, 0.15, -0.08, 0.18, 0, -0.25, 0)),
  ],
  // spikeball: a short wind-up (the open hand cocked by the ear), then down
  // onto the ball and the net, the body over it, back up to ready
  slap: [
    ...k(-0.3, ready(0.35, 0.6)),
    ...k(-0.1, [-2.2, 0.35, -1.35, -0.85, 0.4, -0.7, 0.2, 0.35, -0.15, 0.5, 0]),
    ...k(0.03, [-0.8, 0.12, -0.12, -0.45, 0.5, -0.7, 0.55, -0.15, 0.35, 0.68, 0]),
    ...k(0.18, [-0.3, -0.25, -0.3, -0.35, 0.45, -0.8, 0.5, -0.3, 0.3, 0.62, 0]),
    ...k(0.5, ready(0.3, 0.58)),
  ],
  // a dig at full stretch: low, out along the floor with both arms, then
  // pushed back up through a crouch onto the feet
  dive: [
    ...k(-0.25, both(-0.9, -0.2, -0.1, 0.5, 0, 0, 0.8)),
    ...k(0, both(-1.55, -0.15, -0.05, 0.85, 0, -0.45, 0.6)),
    ...k(0.25, both(-2.3, 0.2, -0.15, 0.95, 0, -0.55, 0.5)),
    ...k(0.55, both(-0.7, 0.35, -0.9, 0.55, 0, -0.1, 0.85)),
    ...k(0.9, ready()),
  ],
  // spikeball's serve: the ball tossed up out of the left hand while the
  // right cocks high, ready to slap it down as it falls
  underhand: [
    ...k(0, [-0.35, 0.2, -0.5, -0.9, 0.15, -0.45, 0.2, 0, 0.1, 0.4, 0]),
    ...k(0.15, [-0.6, 0.25, -0.6, -1.75, 0.15, -0.2, 0.15, 0.1, -0.2, 0.3, 0]),
    ...k(0.35, [-2.1, 0.35, -1.35, -1.2, 0.25, -0.5, 0.15, 0.35, -0.35, 0.45, 0]),
    ...k(0.6, [-2.2, 0.35, -1.4, -0.9, 0.35, -0.6, 0.2, 0.35, -0.2, 0.5, 0]),
  ],
  // volleyball's serve from the ground: the ball lifted out of the left
  // hand, the right drawn back past the ear as the chest opens, up and flat
  // through it, and a step on after it
  floater: [
    ...k(-0.62, [-0.85, 0.05, -1.05, -0.85, 0.05, -1.0, 0.12, 0.05, 0.1, 0.3, 0]),
    ...k(-0.4, [-1.3, 0.6, -1.75, -1.9, 0.1, -0.3, 0.02, 0.3, -0.3, 0.34, 0]),
    ...k(-0.14, [-2.15, 0.85, -2.0, -2.5, 0.12, -0.15, -0.16, 0.55, -0.5, 0.22, 0]),
    ...k(0, [-2.85, 0.12, -0.15, -1.2, 0.3, -0.85, 0.12, -0.1, -0.35, 0.02, 0]),
    ...k(0.16, [-1.3, -0.2, -0.3, -0.55, 0.35, -0.95, 0.32, -0.35, 0, 0.18, 0]),
    ...k(0.5, ready(0.2, 0.4)),
  ],
  // after a point (time from the start of it): a fist thrown up and hauled
  // down, twice; a few claps; and bent over, hands on the knees
  pump: [
    ...k(0, [-0.4, 0.2, -0.7, -0.4, 0.2, -0.7, 0.08, 0, 0, 0.2, 0]),
    ...k(0.2, [-2.55, 0.3, -1.35, -0.7, 0.4, -1.3, -0.1, 0.3, -0.3, 0.05, 0]),
    ...k(0.42, [-0.85, 0.1, -2.0, -0.55, 0.35, -1.6, 0.28, -0.22, 0.12, 0.45, 0]),
    ...k(0.62, [-1.6, 0.22, -1.75, -0.6, 0.35, -1.5, 0.05, 0.08, -0.12, 0.18, 0]),
    ...k(0.8, [-0.85, 0.1, -2.0, -0.55, 0.35, -1.6, 0.24, -0.18, 0.08, 0.4, 0]),
    ...k(1.2, both(-0.08, 0.1, -0.25, 0.03, 0, 0, 0.04)),
  ],
  clap: [
    ...k(0, both(-0.4, 0.15, -0.7, 0.05, 0, 0, 0.08)),
    ...k(0.2, both(-1.15, 0.2, -1.05, 0.02, 0, -0.08, 0.05)),
    ...k(0.32, both(-1.15, -0.26, -1.05, 0.08, 0, 0, 0.1)),
    ...k(0.44, both(-1.15, 0.18, -1.05, 0.02, 0, -0.08, 0.05)),
    ...k(0.56, both(-1.15, -0.26, -1.05, 0.08, 0, 0, 0.1)),
    ...k(0.68, both(-1.15, 0.18, -1.05, 0.02, 0, -0.08, 0.05)),
    ...k(0.8, both(-1.15, -0.26, -1.05, 0.08, 0, 0, 0.1)),
    ...k(0.92, both(-1.15, 0.18, -1.05, 0.02, 0, -0.08, 0.05)),
    ...k(1.04, both(-1.15, -0.26, -1.05, 0.08, 0, 0, 0.1)),
    ...k(1.45, both(-0.08, 0.1, -0.25, 0.03, 0, 0, 0.04)),
  ],
  slump: [
    ...k(0, both(-0.3, 0.15, -0.5, 0.15, 0, 0.1, 0.2)),
    ...k(0.42, both(-0.98, 0.1, -0.22, 0.95, 0, 0.35, 0.45)),
    ...k(1.05, both(-1.0, 0.1, -0.24, 0.9, 0, 0.45, 0.42)),
    ...k(1.6, both(-0.05, 0.1, -0.2, 0.08, 0, 0.25, 0.05)),
  ],
};

/** How long before the touch each move's wind-up begins: a game that knows
    a touch is coming may start the move this much early (fieldPlay.ts
    setMove's lead, arena.ts setPose's lead) */
export const LAWN_LEAD: Record<LawnMove, number> = { bump: 0.3, set: 0.38, spike: 0.82, block: 0.15, slap: 0.3, dive: 0.25, underhand: 0, floater: 0.62, pump: 0, clap: 0, slump: 0 };

/** How long a fade from one pose to another takes (seconds), by the most
    any joint has to turn (radians): a small change quickly, a big one (the
    arms from the sides to over the head) a little longer, so nothing whips */
export const fadeFor = (turn: number) => Math.min(0.2, 0.1 + 0.045 * turn);

/** An NPC's spike starts with the jump: the ball's struck this far in */
export const SPIKE_HIT = 0.36;

/** When each move's keyframes run out (seconds after the touch): a pose held
    till then plays its follow-through and recovery whole */
export const LAWN_END: Record<LawnMove, number> = { bump: 0.72, set: 0.75, spike: 0.82, block: 0.4, slap: 0.5, dive: 0.9, underhand: 0.6, floater: 0.5, pump: 1.2, clap: 1.45, slump: 1.6 };

/**
 * The body `t` seconds from the touch in `move`, into `out` (CHANNELS
 * long). A smooth curve through the keys (cubic, its slope at each key from
 * its neighbours, flat where a key is a turning point so nothing overshoots),
 * held at either end.
 */
export function lawnFrame(move: LawnMove, t: number, out: Float32Array | number[]) {
  lawnCurve(KEYS[move], STRIDE, t, out);
  // (elbows never bend backwards; knees and the tuck stay in range)
  out[Ch.RBend] = Math.min(0, out[Ch.RBend]);
  out[Ch.LBend] = Math.min(0, out[Ch.LBend]);
  out[Ch.Crouch] = Math.min(1, Math.max(0, out[Ch.Crouch]));
  out[Ch.Tuck] = Math.min(1, Math.max(0, out[Ch.Tuck]));
  out[Ch.Kick] = Math.min(1, Math.max(0, out[Ch.Kick]));
  out[Ch.Pike] = Math.min(1, Math.max(0, out[Ch.Pike]));
}

/** A leg (0 left, 1 right) in the air through a hit: how far it's drawn up
    behind (`kick`) and snapped through in front (`pike`), into `out` (the
    hip − forward, the knee's bend, the ankle); and how much of it is the
    swing's rather than the jump's (0 … 1) */
export function swingLeg(kick: number, pike: number, i: number, out: { rx: number; bend: number; end: number }): number {
  // (the hitting side's heel comes up the higher)
  out.rx = -0.08 + kick * (i ? 0.4 : 0.2) - pike * (i ? 0.5 : 0.36);
  out.bend = 0.3 + kick * (i ? 1.45 : 0.95) + pike * 0.1;
  out.end = 0.45 - 0.3 * pike;
  return Math.min(1, kick + pike);
}

/** That curve, through any keys: rows `STRIDE` long, each its time and then its channels */
export function lawnCurve(K: ArrayLike<number>, STRIDE: number, t: number, out: Float32Array | Float64Array | number[]) {
  const CHANNELS = STRIDE - 1;
  const n = K.length / STRIDE;
  let i = 0;
  while (i < n - 2 && t >= K[(i + 1) * STRIDE]) i++;
  const a = i * STRIDE;
  const b = a + STRIDE;
  const t0 = K[a];
  const t1 = K[b];
  if (n === 1 || t <= t0 || t >= t1) {
    const at = n === 1 || t <= t0 ? a : b;
    for (let c = 0; c < CHANNELS; c++) out[c] = K[at + 1 + c];
    return;
  }
  const h = t1 - t0;
  const u = (t - t0) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  for (let c = 1; c <= CHANNELS; c++) {
    const p0 = K[a + c];
    const p1 = K[b + c];
    let m0 = 0;
    let m1 = 0;
    if (i > 0) {
      const pp = K[a - STRIDE + c];
      if ((p0 - pp) * (p1 - p0) > 0) m0 = (p1 - pp) / (t1 - K[a - STRIDE]);
    }
    if (i + 2 < n) {
      const pn = K[b + STRIDE + c];
      if ((p1 - p0) * (pn - p1) > 0) m1 = (pn - p0) / (K[b + STRIDE] - t0);
    }
    out[c - 1] = h00 * p0 + h10 * h * m0 + h01 * p1 + h11 * h * m1;
  }
}

/** The ready stance at time `t`, bouncing a little on the toes */
export function readyFrame(t: number, out: Float32Array | number[]) {
  for (let c = 0; c < CHANNELS; c++) out[c] = READY[c];
  const bob = 0.5 - 0.5 * Math.cos(t * 7);
  out[Ch.Crouch] += 0.08 * bob;
  out[Ch.RRx] -= 0.05 * bob;
  out[Ch.LRx] -= 0.05 * bob;
  out[Ch.Lean] += 0.03 * bob;
}

/** Arms up in a V, pumping (smoothly, not bouncing off the top), after a
    little dip to throw them up from */
export function cheerFrame(t: number, out: Float32Array | number[]) {
  const up = smooth01((t - 0.06) / 0.22);
  const dip = Math.sin(Math.PI * Math.min(1, Math.max(0, t / 0.28)));
  const pump = up * (0.5 - 0.5 * Math.cos(Math.max(0, t - 0.28) * 9));
  const rx = -0.3 + (-2.55 + 0.3 * dip) * up - 0.35 * pump;
  const bend = -0.35 - 0.3 * dip * (1 - up) - 0.55 * pump;
  out[Ch.RRx] = out[Ch.LRx] = rx;
  out[Ch.RRz] = out[Ch.LRz] = 0.1 + 0.4 * up;
  out[Ch.RBend] = out[Ch.LBend] = bend;
  out[Ch.Lean] = 0.12 * dip - 0.08 * up;
  out[Ch.Twist] = 0;
  out[Ch.Nod] = -0.3 * up;
  out[Ch.Crouch] = 0.3 * dip + 0.12 * pump;
  for (let c = Ch.Tuck; c < CHANNELS; c++) out[c] = 0;
}

function smooth01(x: number) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}
