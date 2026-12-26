/* contact — the hands, a racket and the feet put on the things people play
   with, so a ball (a frisbee, a footbag, a beanbag) is touched where it's
   touched, not left floating a hand's width off a pose that was only ever
   about right.

   A game says, each frame, what one of its players is touching (`touch`):
   a thing held in one hand or both, both hands out to meet one coming,
   a racket face or a palm or a pair of forearms on a ball being hit, or a
   foot through one being kicked; where it is, how big, and how much (a
   strike eases in to the moment of contact and out after it). Crowd.tsx,
   once it has the player's pose, bends the arm or the leg to it (`applyTouch`),
   so whatever the keyframes said, the hand or the foot is on it.

   The same arm reach works on your own figure (`reachRig`), for the racket
   in your hand.

   Nothing here allocates per frame. */

import type { Ball } from './ballPhysics';
import * as THREE from 'three';
import { Act, type Person } from './crowdSim';
import { motionClock, palmOf, reach, type Arms, type Limb, type PoseLike } from './npcMotion';

/** What a player is touching: in which way, where (world, the thing's middle) and how big */
export type TouchKind =
  /** in the hand (`hand` 1 left, −1 right) or both (0) */
  | 'hold'
  /** both hands out to meet it, the nearer it gets */
  | 'catch'
  /** struck: by the palm, a racket (the right hand), the forearms (a bump), the fingers overhead (a set) */
  | 'palm'
  | 'racket'
  | 'forearms'
  | 'fingers'
  /** both palms up flat against it, over the net (a block) */
  | 'wall'
  /** the instep of a foot through it (`hand` 1 left foot, −1 right) */
  | 'foot';

export type Touch = {
  frame: number;
  kind: TouchKind;
  x: number;
  y: number;
  z: number;
  r: number;
  hand: 1 | -1 | 0;
  /** how much (0 … 1) */
  w: number;
  /** and how much of the arm's there: as much, but for a ball that's whipped
      through, which the body goes to and the arm only gets to as it's struck */
  arm: number;
};

const touches = new Map<Person, Touch>();

/** Who carries a racket (drawn in the right hand) */
export const rackets = new Set<Person>();

/** From the palm to the middle of a racket's face (m, along the hand) */
export const RACKET_REACH = 0.37;
/** The instep, from the ankle: ahead (m) */
const INSTEP = 0.07;

/**
 * Ask for `w` to be touching a thing at (x, y, z), radius r, this frame.
 * A touch not asked for again next frame is let go.
 */
export function touch(w: Person, kind: TouchKind, x: number, y: number, z: number, r: number, hand: 1 | -1 | 0 = 0, weight = 1, arm = weight) {
  let t = touches.get(w);
  if (!t) {
    t = { frame: 0, kind, x, y, z, r, hand, w: weight, arm };
    touches.set(w, t);
  }
  t.frame = motionClock.frame;
  t.kind = kind;
  t.x = x;
  t.y = y;
  t.z = z;
  t.r = r;
  t.hand = hand;
  t.w = weight;
  t.arm = arm;
}

/** Let go of whatever `w` was touching */
export function untouch(w: Person) {
  touches.delete(w);
}

/** What `w` is touching now, if anything (asked for this frame or the last) */
export function touchOf(w: Person): Touch | undefined {
  const t = touches.get(w);
  return t && t.frame >= motionClock.frame - 1 && t.w > 0 ? t : undefined;
}

/** Let go of everyone (a world unloaded, a test begun) */
export function clearTouches() {
  touches.clear();
  rackets.clear();
  after.clear();
  drawnPalms.clear();
}

/** A ball just struck: the hand (or racket, or forearms) stays with where it
    was hit for a moment as the swing goes through, easing off */
type After = { kind: TouchKind; x: number; y: number; z: number; r: number; hand: 1 | -1 | 0; t: number; /** gone with, as it leaves */ ball: { x: number; y: number; z: number } | null };
const after = new Map<Person, After>();

/** `w` has just struck a ball at (x, y, z) this way (`ball`: the ball itself,
    if the hands are to go with it as it gives and as it's sent off) */
export function struck(w: Person, kind: TouchKind, x: number, y: number, z: number, r: number, hand: 1 | -1 | 0 = 0, ball: { x: number; y: number; z: number } | null = null) {
  after.set(w, { kind, x, y, z, r, hand, t: 0, ball });
  // (on it the frame it's struck, however the reach for it was going)
  touch(w, kind, x, y, z, r, hand, 1);
}

/** The strike `w` is following through, if any (how long ago, and where) */
export function strikeOf(w: Person): Readonly<After> | undefined {
  return after.get(w);
}

/** The follow-through of a strike, `dt` on: true while it's still being shown */
export function followThrough(w: Person, dt: number): boolean {
  const a = after.get(w);
  if (!a) return false;
  a.t += dt;
  if (a.t > 0.22) {
    after.delete(w);
    return false;
  }
  const k = strikeWeight(a.t);
  let { x, y, z } = a;
  if (a.ball) {
    // (with it, slower and slower as they run out of arm)
    const dx = a.ball.x - x;
    const dy = a.ball.y - y;
    const dz = a.ball.z - z;
    const d = Math.hypot(dx, dy, dz);
    const far = a.kind === 'fingers' ? 0.3 : 0.15;
    const go = d > 1e-6 ? (far * (1 - Math.exp(-d / far))) / d : 0;
    x += dx * go;
    y += dy * go;
    z += dz * go;
  }
  touch(w, a.kind, x, y, z, a.r, a.hand, k, w.play?.move === 'spike' ? whipWeight(a.t) : k);
  return true;
}

/* --- Weights ---------------------------------------------------------------------------- */

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const ease = (k: number) => {
  const c = clamp(k, 0, 1);
  return c * c * (3 - 2 * c);
};

/**
 * How much a strike at time 0 is reached for, `t` seconds from it (negative
 * before): eased in over `before`, held a moment, eased out over `after`
 * as the swing follows through.
 */
export function strikeWeight(t: number, before = 0.22, after = 0.16): number {
  if (t < 0) return ease(1 + t / before);
  return 1 - ease((t - 0.03) / after);
}

/** and of an arm that's whipped through it: there as it's struck, not before, and gone on past */
export function whipWeight(t: number): number {
  return t < 0 ? ease(1 + t / 0.045) : 1 - ease(t / 0.05);
}

/* --- On the body ------------------------------------------------------------------------- */

const at = [0, 0, 0];

/** A world point on a figure drawn at (w.x + ox, …) with pose `o` and scale
    `size`, in its body frame (metres for a 1.75 m body, +x its left, +z
    ahead, feet at 0, before the lean and lift), into `out` */
export function toBody(w: Person, o: PoseLike, size: number, x: number, y: number, z: number, out: number[], ox = 0, oz = 0): number[] {
  const yaw = w.yaw + w.spin;
  const dx = (x - (w.x + ox)) / size;
  const dy = (y - (w.y + w.hop + o.lift * size)) / size;
  const dz = (z - (w.z + oz)) / size;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const cl = Math.cos(o.lean);
  const sl = Math.sin(o.lean);
  const up = dy * cl + lz * sl;
  // (tipped over to one side: a keeper in a dive)
  const roll = (w.play?.roll ?? 0) + (o.roll ?? 0);
  out[0] = roll ? lx * Math.cos(roll) + up * Math.sin(roll) : lx;
  out[1] = roll ? -lx * Math.sin(roll) + up * Math.cos(roll) : up;
  out[2] = -dy * sl + lz * cl;
  return out;
}

/** The waist, over the hips (m) */
export const WAIST = 0.05;

/** A point on the body (toBody's), on the trunk: undoing its bend at the
    waist, its twist and its tip to one side, in place */
export function toTorso(o: PoseLike, legs: Legs, p: number[]): number[] {
  const bend = o.bend ?? 0;
  const twist = o.twist ?? 0;
  const side = o.side ?? 0;
  if (!bend && !twist && !side) return p;
  const h = legs.hy + WAIST;
  let c = Math.cos(twist);
  let s = Math.sin(twist);
  let x = p[0] * c - p[2] * s;
  let z = p[0] * s + p[2] * c;
  let y = p[1] - h;
  c = Math.cos(bend);
  s = Math.sin(bend);
  const y1 = y * c + z * s;
  z = -y * s + z * c;
  y = y1;
  c = Math.cos(side);
  s = Math.sin(side);
  const x1 = x * c + y * s;
  y = -x * s + y * c;
  x = x1;
  p[0] = x;
  p[1] = y + h;
  p[2] = z;
  return p;
}

/** A point on the trunk, on the body (toTorso undone), in place */
function offTorso(o: PoseLike, legs: Legs, p: number[], dir = false): number[] {
  const bend = o.bend ?? 0;
  const twist = o.twist ?? 0;
  const side = o.side ?? 0;
  if (!bend && !twist && !side) return p;
  const h = dir ? 0 : legs.hy + WAIST;
  let c = Math.cos(side);
  let s = Math.sin(side);
  let y = p[1] - h;
  let x = p[0] * c - y * s;
  y = p[0] * s + y * c;
  c = Math.cos(bend);
  s = Math.sin(bend);
  const y1 = y * c - p[2] * s;
  let z = y * s + p[2] * c;
  y = y1;
  c = Math.cos(twist);
  s = Math.sin(twist);
  const x1 = x * c + z * s;
  z = -x * s + z * c;
  x = x1;
  p[0] = x;
  p[1] = y + h;
  p[2] = z;
  return p;
}

const tool: Arms = { sx: 0, sy: 0, sz: 0, upper: 0, fore: 0 };

/** The hips: where each leg hangs from (the simple figure's; the real ones are within a few cm) */
export type Legs = { hx: number; hy: number; hz: number; thigh: number; shin: number };
export const SIMPLE_LEGS: Legs = { hx: 0.09, hy: 0.935, hz: 0, thigh: 0.44, shin: 0.43 };

/**
 * The touch asked for, put on the pose: the arm (or both, or a leg) bent to
 * the thing. `arms` and `legs` are the figure's; `ox`, `oz` where it's
 * drawn from its spot (and, unless it doesn't lean, moved to reach a thing
 * further off than the arm goes, down for a low one, up for a high one).
 * True if it did anything.
 */
export function applyTouch(w: Person, o: PoseLike, size: number, arms: Arms, legs: Legs = SIMPLE_LEGS, drawAt?: { gx: number; gz: number }, leans = true): boolean {
  const t = touchOf(w);
  if (!t || w.react !== Act.None || w.fall > 0) return false;
  let ox = drawAt?.gx ?? 0;
  let oz = drawAt?.gz ?? 0;
  // (a thing that's somehow far off isn't reached for)
  const dx = t.x - w.x - ox;
  const dz = t.z - w.z - oz;
  const dh = Math.hypot(dx, dz);
  if (dh > 2.6 * size) return false;
  const k = clamp(t.w, 0, 1);
  // leaning (a step, a lunge) into one a little further off than the arm
  // goes from where they stand: drawn that much toward it, as the touch
  // eases in, and back as it eases off
  const lean = leans ? clamp(dh - ROOM[t.kind] * size, 0, 0.5 * size) * k : 0;
  if (lean > 0 && drawAt) {
    ox += (dx / dh) * lean;
    oz += (dz / dh) * lean;
    drawAt.gx = ox;
    drawAt.gz = oz;
  }
  toBody(w, o, size, t.x, t.y, t.z, at, ox, oz);
  // down into the knees for a ball struck (or picked up) low, and over it a little
  // (not one whose body sees to all that itself: lawnBody.ts)
  if (leans && t.kind !== 'foot' && t.kind !== 'catch' && w.hop <= 0.02) {
    const low = (t.kind === 'racket' ? LOW_RACKET : LOW_HAND) - at[1];
    if (low > 0) {
      crouch(o, Math.min(0.42, low) * k, legs);
      toBody(w, o, size, t.x, t.y, t.z, at, ox, oz);
    }
  }
  // up on the toes (or off the ground) for one over the reach of the arms:
  // a set taken a little high, a ball spiked at the top of a jump
  if (t.kind !== 'foot') toTorso(o, legs, at);
  if (leans && (t.kind === 'fingers' || t.kind === 'palm' || t.kind === 'racket') && k > 0) {
    const top = arms.sy + (arms.upper + arms.fore + 0.07 + (t.kind === 'racket' ? RACKET_REACH : 0)) * 0.97;
    const over = at[1] - top;
    if (over > 0) {
      const jumping = w.hop > 0.02 || w.play?.move === 'spike' || w.play?.move === 'block';
      o.lift += Math.min(over, t.kind === 'palm' && jumping ? 0.4 : t.kind === 'fingers' ? 0.4 : 0.14) * k;
      toTorso(o, legs, toBody(w, o, size, t.x, t.y, t.z, at, ox, oz));
    }
  }
  const [bx, by, bz] = at;
  const r = t.r / size;
  switch (t.kind) {
    case 'hold':
      if (t.hand === 0) bothOn(o, arms, bx, by, bz, r, k);
      else oneOn(o, arms, t.hand, bx, by, bz, r, k);
      return true;
    case 'catch': {
      // reaching for it as it comes: out in front, toward it, the hands
      // closing on it as it gets there
      const near = Math.hypot(bx, by - 1.25, bz);
      if (near > 1.2) {
        const l = near || 1;
        const out = 0.55;
        bothOn(o, arms, (bx / l) * out, 1.25 + ((by - 1.25) / l) * out, Math.max(0.2, (bz / l) * out), r, k);
      } else bothOn(o, arms, bx, by, bz, r, k);
      return true;
    }
    case 'palm': {
      // the palm on the back of it (the side away from where it's sent: here, behind it)
      const side = t.hand === 0 ? -1 : t.hand;
      oneOn(o, arms, side, bx, by + r * 0.4, bz - r * 0.6, r * 0.5, clamp(t.arm, 0, 1));
      return true;
    }
    case 'racket': {
      // the racket's face on it: the arm and the racket one long lever,
      // the face's middle put where the strings just meet the ball (its
      // centre, less a radius along the way the face looks)
      Object.assign(tool, arms);
      tool.fore = arms.fore + RACKET_REACH;
      reach(o.armR, -1, tool, bx, by, bz, k);
      faceNormal(o.armR, nrm);
      // (the face's side toward the ball)
      const sgn = nrm[0] * (bx - -tool.sx) + nrm[1] * (by - tool.sy) + nrm[2] * (bz - tool.sz) < 0 ? -1 : 1;
      reach(o.armR, -1, tool, bx - sgn * nrm[0] * r, by - sgn * nrm[1] * r, bz - sgn * nrm[2] * r, 1);
      return true;
    }
    case 'forearms': {
      // a bump: the arms out straight together, the ball on the flat of the forearms
      // (never pulled in to the chest: the platform's out in front of them)
      platform(0, arms.sy, arms.sz, clamp(bx, -0.45, 0.45), by, Math.max(bz, 0.22), r, arms.upper + arms.fore + PALM, flat);
      reach(o.armL, 1, arms, flat[0] + 0.05, flat[1], flat[2], k);
      reach(o.armR, -1, arms, flat[0] - 0.05, flat[1], flat[2], k);
      return true;
    }
    case 'fingers': {
      // a set: a window of both hands, either side of the back of it, a little under
      const s = r * 0.87;
      reach(o.armL, 1, arms, bx + s, by - r * 0.2, bz - r * 0.4, k, ELBOWS_OUT);
      reach(o.armR, -1, arms, bx - s, by - r * 0.2, bz - r * 0.4, k, ELBOWS_OUT);
      return true;
    }
    case 'wall': {
      // a hand's width apart, behind it
      const s = 0.1;
      const z = Math.max(0.22, bz - r * 0.8);
      reach(o.armL, 1, arms, clamp(bx, -0.4, 0.4) + s, by, z, k, ELBOWS_OUT);
      reach(o.armR, -1, arms, clamp(bx, -0.4, 0.4) - s, by, z, k, ELBOWS_OUT);
      return true;
    }
    case 'foot': {
      const side = t.hand === 0 ? -1 : t.hand;
      const leg = side === 1 ? o.legL : o.legR;
      // the instep against the back of it, a little under its middle
      footTo(leg, side, legs, bx - side * 0.01, by - r * 0.35 + 0.035, bz - r - INSTEP, k, o.lean);
      return true;
    }
  }
  return false;
}

const nrm = [0, 0, 0];
const flat = [0, 0, 0];

/** Hands up over the forehead have the elbows out in front of them, not behind (npcMotion's reach: how much further ahead they're to be) */
export const ELBOWS_OUT = 1.15;

/** A forearm's half its thickness (m): a ball on it is that much further off its middle */
const THICK = 0.035;

/**
 * The platform: from the middle of the shoulders `a`, two straight arms
 * `len` long side by side under a ball at `b`, radius r, so it's on the flat
 * of the forearms: where the hands are for that, into `out`.
 */
export function platform(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, len: number, out: number[]) {
  let x = bx - ax;
  let y = by - ay;
  let z = bz - az;
  const d = Math.hypot(x, y, z) || 1;
  x /= d;
  y /= d;
  z /= d;
  // (square to the way out to the ball, and under it)
  const flatness = Math.max(0.05, Math.sqrt(Math.max(0, 1 - y * y)));
  const nx = (y * x) / flatness;
  const ny = (y * y - 1) / flatness;
  const nz = (y * z) / flatness;
  const s = Math.min(0.9, (r + THICK) / d);
  const c = Math.sqrt(1 - s * s);
  // (as straight as arms go)
  const l = len * 0.985;
  out[0] = ax + (x * c + nx * s) * l;
  out[1] = ay + (y * c + ny * s) * l;
  out[2] = az + (z * c + nz * s) * l;
}

/** Which way a hand's palm (and a racket's face in it) looks, on the body:
    the hand's own sideways axis, (1, 0, 0) turned by the forearm (end, then
    bend) and the shoulder (rz, then rx) */
function faceNormal(l: Limb, out: number[]) {
  // Rz(end)
  let x = Math.cos(l.end);
  let y = Math.sin(l.end);
  let z = 0;
  // Rx(bend)
  let y1 = y * Math.cos(l.bend) - z * Math.sin(l.bend);
  z = y * Math.sin(l.bend) + z * Math.cos(l.bend);
  y = y1;
  // Rz(rz)
  const x1 = x * Math.cos(l.rz) - y * Math.sin(l.rz);
  y = x * Math.sin(l.rz) + y * Math.cos(l.rz);
  x = x1;
  // Rx(rx)
  y1 = y * Math.cos(l.rx) - z * Math.sin(l.rx);
  z = y * Math.sin(l.rx) + z * Math.cos(l.rx);
  out[0] = x;
  out[1] = y1;
  out[2] = z;
}

/** How far off them (m, on the level, from the middle of their feet) each
    kind of touch is made without leaning into it */
export const ROOM: Record<TouchKind, number> = { hold: 0.45, catch: 0.55, palm: 0.3, racket: 1.05, forearms: 0.62, fingers: 0.2, wall: 0.45, foot: 0.5 };

/** Below these (m, on a body stood up) a racket's face or a hand can't get
    to a ball in front without bending the knees */
const LOW_RACKET = 0.62;
const LOW_HAND = 0.75;

/** Down by `drop` (m) into both knees, feet flat where they were, leaning over a little */
function crouch(o: PoseLike, drop: number, legs: Legs) {
  if (drop <= 0) return;
  const leg = legs.thigh + legs.shin;
  // (already as low as that: leave the legs be)
  if (-o.lift >= drop) return;
  const b = 2 * Math.acos(clamp(1 - drop / leg, 0, 1));
  o.lean += 0.45 * drop;
  for (const l of [o.legL, o.legR]) {
    l.rx = -b / 2 - 0.45 * drop;
    l.bend = b;
    l.end = -(l.rx + l.bend + o.lean);
  }
  o.lift = -drop;
}

/** Both hands on a thing, either side of it and a little behind (as npcMotion's holdBall) */
function bothOn(o: PoseLike, arms: Arms, bx: number, by: number, bz: number, r: number, k: number) {
  const s = r * 0.95 + 0.01;
  reach(o.armL, 1, arms, bx + s, by, bz - r * 0.25, k);
  reach(o.armR, -1, arms, bx - s, by, bz - r * 0.25, k);
}

/** A ball held in front of them, in both hands (on a body that bends at the waist: lawnBody.ts) */
export function holdIn(w: Person, o: PoseLike, size: number, arms: Arms, legs: Legs, b: { x: number; y: number; z: number; r: number }, drawAt: { gx: number; gz: number }, k = 1) {
  toTorso(o, legs, toBody(w, o, size, b.x, b.y, b.z, at, drawAt.gx, drawAt.gz));
  bothOn(o, arms, at[0], at[1], at[2], b.r / size, k);
}

/** One hand on a thing: the palm on the side of it nearer that shoulder */
function oneOn(o: PoseLike, arms: Arms, side: 1 | -1, bx: number, by: number, bz: number, r: number, k: number) {
  const dx = side * arms.sx - bx;
  const dy = arms.sy - by;
  const dz = arms.sz - bz;
  const l = Math.hypot(dx, dy, dz) || 1;
  const s = r * 0.9 + 0.005;
  reach(side === 1 ? o.armL : o.armR, side, arms, bx + (dx / l) * s, by + (dy / l) * s, bz + (dz / l) * s, k);
}

/* --- Where the hands were drawn ---------------------------------------------------------------- */

/** Each player's palms (world) and which way they face, as last drawn, and when;
    the shoulders those arms were off (from where they stood), and how far they reach */
type Palms = { frame: number; at: Float64Array; from: Float64Array; reach: number };
const drawnPalms = new Map<Person, Palms>();
const pb = [0, 0, 0];
const tb = [0, 0, 0];

/** A point on the body (see toBody) back out into the world */
export function fromBody(w: Person, o: PoseLike, size: number, legs: Legs, x: number, y: number, z: number, out: Float64Array, i: number, ox: number, oz: number, dir: boolean) {
  if (o.bend || o.twist || o.side) {
    tb[0] = x;
    tb[1] = y;
    tb[2] = z;
    [x, y, z] = offTorso(o, legs, tb, dir);
  }
  const roll = o.roll ?? 0;
  if (roll) {
    const x1 = x * Math.cos(roll) - y * Math.sin(roll);
    y = x * Math.sin(roll) + y * Math.cos(roll);
    x = x1;
  }
  const yaw = w.yaw + w.spin;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const cl = Math.cos(o.lean);
  const sl = Math.sin(o.lean);
  const dy = y * cl - z * sl;
  const lz = y * sl + z * cl;
  const dx = x * c + lz * s;
  const dz = -x * s + lz * c;
  if (dir) {
    out[i] = dx;
    out[i + 1] = dy;
    out[i + 2] = dz;
    return;
  }
  out[i] = w.x + ox + dx * size;
  out[i + 1] = w.y + w.hop + o.lift * size + dy * size;
  out[i + 2] = w.z + oz + dz * size;
}

/** Keep where `w`'s palms are as they're drawn this frame (Crowd.tsx, once the pose is final) */
export function notePalms(w: Person, o: PoseLike, size: number, arms: Arms, ox = 0, oz = 0, legs: Legs = SIMPLE_LEGS) {
  let p = drawnPalms.get(w);
  if (!p) {
    p = { frame: 0, at: new Float64Array(12), from: new Float64Array(6), reach: 0 };
    drawnPalms.set(w, p);
  }
  p.frame = motionClock.frame;
  p.reach = (arms.upper + arms.fore + PALM) * size;
  for (let k = 0; k < 2; k++) {
    const side: 1 | -1 = k === 0 ? 1 : -1;
    // (the shoulder, from where they are: they'll have moved on by the time it's asked for)
    fromBody(w, o, size, legs, side * arms.sx, arms.sy, arms.sz, p.from, k * 3, ox, oz, false);
    p.from[k * 3] -= w.x;
    p.from[k * 3 + 1] -= w.y + w.hop;
    p.from[k * 3 + 2] -= w.z;
    const l = k === 0 ? o.armL : o.armR;
    palmOf(l, side, arms, pb);
    fromBody(w, o, size, legs, pb[0], pb[1], pb[2], p.at, k * 6, ox, oz, false);
    // (the palm looks across the body: the hand's own sideways axis, inward)
    faceNormal(l, pb);
    fromBody(w, o, size, legs, -side * pb[0], -side * pb[1], -side * pb[2], p.at, k * 6 + 3, ox, oz, true);
  }
}

/**
 * Where a ball of radius r sits in `w`'s hand (`side` 1 left, −1 right) as
 * it was last drawn: in the palm, into `out` (world). False if they haven't
 * been drawn just now (off screen): then it's the game's own guess.
 */
export function inPalm(w: Person, side: 1 | -1, r: number, out: number[]): boolean {
  const p = drawnPalms.get(w);
  if (!p || p.frame < motionClock.frame - 2) return false;
  const i = side === 1 ? 0 : 6;
  out[0] = p.at[i] + p.at[i + 3] * r * 0.9;
  out[1] = p.at[i + 1] + p.at[i + 4] * r * 0.9;
  out[2] = p.at[i + 2] + p.at[i + 5] * r * 0.9;
  return true;
}

/**
 * A ball of radius r on its way to `to` (world) in `w`'s hands (0 the left,
 * 1 the right, or both), brought in to where the arms they were last drawn
 * with can have it: no change if they haven't been drawn just now.
 */
export function withinArms(w: Person, has: 'both' | 'left' | 'right', r: number, to: [number, number, number]) {
  const p = drawnPalms.get(w);
  if (!p || p.frame < motionClock.frame - 2) return;
  const [i, j] = has === 'both' ? [0, 3] : has === 'left' ? [0, 0] : [3, 3];
  const x = w.x + (p.from[i] + p.from[j]) / 2;
  const y = w.y + w.hop + (p.from[i + 1] + p.from[j + 1]) / 2;
  const z = w.z + (p.from[i + 2] + p.from[j + 2]) / 2;
  // (one hand's on the near side of it; two either side)
  const most = p.reach * 0.97 + (has === 'both' ? 0 : r * 0.95);
  const d = Math.hypot(to[0] - x, to[1] - y, to[2] - z);
  if (d <= most) return;
  const k = most / d;
  to[0] = x + (to[0] - x) * k;
  to[1] = y + (to[1] - y) * k;
  to[2] = z + (to[2] - z) * k;
}

/* --- A leg to a point ------------------------------------------------------------------------ */

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The leg (left, side 1, or right, −1) bent so its ankle is at (tx, ty, tz)
 * on the body, or as near as it gets: the knee folding the shin back, as
 * knees do, so it's ahead of the line from hip to ankle; the toes pointed
 * through. Mixed `weight` of the way from the leg it had.
 *
 * (A knee only bends one way, about the thigh's own sideways axis, so the
 * leg's a flat shape: the thigh straight down and the shin folded back,
 * (0, −U − S cos b, −S sin b), turned out at the hip (rz) and swung (rx).
 * The bend b is the one that makes it the right length; the turn out is
 * then whatever gets it sideways enough, and the swing the rest.)
 */
export function footTo(l: Limb, side: 1 | -1, legs: Legs, tx: number, ty: number, tz: number, weight: number, lean = 0) {
  if (weight <= 0) return;
  const U = legs.thigh;
  const S = legs.shin;
  let vx = tx - side * legs.hx;
  let vy = ty - legs.hy;
  let vz = tz - legs.hz;
  const len = Math.hypot(vx, vy, vz) || 1e-6;
  const d = clamp(len, Math.abs(U - S) + 0.05, (U + S) * 0.999);
  vx *= d / len;
  vy *= d / len;
  vz *= d / len;
  const bend = Math.PI - Math.acos(clamp((U * U + S * S - d * d) / (2 * U * S), -1, 1));
  const py = -U - S * Math.cos(bend);
  const pz = -S * Math.sin(bend);
  // turned out: sideways by −py sin rz (as far as it can)
  const rz = Math.asin(clamp(vx / -py, -1, 1));
  const B = py * Math.cos(rz);
  const rx = Math.atan2(vz, vy) - Math.atan2(pz, B);
  const k = clamp(weight, 0, 1);
  l.rx += wrap(rx - l.rx) * k;
  l.rz += (rz - l.rz) * k;
  l.bend += (bend - l.bend) * k;
  // toes pointed through it (flat would undo the hip, the knee and the lean)
  const point = 0.6 - (wrap(rx) + bend + lean);
  l.end += (point - l.end) * k;
}

/* --- Your own arm ------------------------------------------------------------------------------ */

/** The palm past the wrist, as npcMotion's reach() counts it */
const PALM = 0.07;
const v3 = new THREE.Vector3();
const rigArms: Arms = { sx: 0, sy: 0, sz: 0, upper: 0, fore: 0 };
const rigLimb: Limb = { rx: 0, rz: 0, bend: 0, end: 0 };

/**
 * Your arm (`shoulder` and `elbow` of the scene's figure, side 1 left or −1
 * right) bent so a point `tip` metres down the forearm from the elbow (the
 * palm, or a racket's face) is at the world point `target`, `weight` of
 * the way from where the pose had it (`ahead`: the elbow out in front, see
 * ELBOWS_OUT; `over`: see reach). The figure's matrices must be up to date (and are left stale:
 * update them after).
 */
export function reachRig(shoulder: THREE.Object3D, elbow: THREE.Object3D, side: 1 | -1, tip: number, target: THREE.Vector3, weight: number, ahead = 0, over = false) {
  if (weight <= 0 || !shoulder.parent) return;
  shoulder.parent.worldToLocal(v3.copy(target));
  rigArms.sx = Math.abs(shoulder.position.x);
  rigArms.sy = shoulder.position.y;
  rigArms.sz = shoulder.position.z;
  rigArms.upper = -elbow.position.y;
  rigArms.fore = tip - PALM;
  rigLimb.rx = shoulder.rotation.x;
  rigLimb.rz = shoulder.rotation.z;
  rigLimb.bend = elbow.rotation.x;
  rigLimb.end = elbow.rotation.z;
  reach(rigLimb, side, rigArms, v3.x, v3.y, v3.z, weight, ahead, over);
  // (worked out for an arm that isn't turned about its own length, as a
  // run's is: so it's turned back as the hand gets there)
  shoulder.rotation.set(rigLimb.rx, shoulder.rotation.y * (1 - Math.min(1, weight)), rigLimb.rz);
  elbow.rotation.x = rigLimb.bend;
  elbow.rotation.z = rigLimb.end;
}

const propAt = new THREE.Vector3();
const prop01 = (x: number, a: number, b: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** How much the hands are on the ground, `up` of the way through getting up (0 … 1) */
export const propWeight = (up: number) => prop01(up, 0, 0.05) * (1 - prop01(up, 0.2, 0.36));

/**
 * Getting up off the ground (the scene's figure, its root at the hips, tipped
 * `tilt` and facing `facing`): both palms put flat on the ground beside
 * them, toward the head's end (behind the hips, sat up off the back; under
 * the shoulders, pushed up off the front), while they push off it. (x, y, z):
 * where they are, on the ground. The figure's matrices are brought up to date.
 */
export function propHands(rig: { root: THREE.Object3D; shoulder: THREE.Object3D[]; elbow: THREE.Object3D[]; hands: THREE.Object3D[] }, tilt: number, facing: number, up: number, x: number, y: number, z: number) {
  const w = propWeight(up);
  if (w <= 0) return;
  // (the head's end: behind them on their back, ahead on their front)
  const way = tilt < 0 ? -1 : 1;
  const out = tilt < 0 ? 0.4 : 0.48;
  const fx = -Math.sin(facing) * way;
  const fz = -Math.cos(facing) * way;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    rig.root.updateMatrixWorld(true);
    // (the left hand to their left: for a figure facing `facing`, that's (−cos, sin))
    propAt.set(x + fx * out - Math.cos(facing) * side * 0.26, y + 0.09, z + fz * out + Math.sin(facing) * side * 0.26);
    reachRig(rig.shoulder[i], rig.elbow[i], side, -rig.hands[i].position.y, propAt, w);
  }
  rig.root.updateMatrixWorld(true);
}

const rigLegs: Legs = { hx: 0, hy: 0, hz: 0, thigh: 0, shin: 0 };

/**
 * Your leg (`hip`, `knee`, `ankle` of the scene's figure, side 1 left or −1
 * right) bent so the instep's against the back of a ball at the world point
 * `target` (radius r), coming from the way `fx, fz` points, `weight` of
 * the way from where the pose had it. The figure's matrices must be up to
 * date (and are left stale).
 */
export function footRig(hip: THREE.Object3D, knee: THREE.Object3D, ankle: THREE.Object3D, side: 1 | -1, target: THREE.Vector3, r: number, fx: number, fz: number, weight: number) {
  if (weight <= 0 || !hip.parent) return;
  // the ankle a ball's radius and an instep behind its middle, a little under it
  v3.set(target.x - fx * (r + INSTEP), target.y - r * 0.35 + 0.035, target.z - fz * (r + INSTEP));
  hip.parent.worldToLocal(v3);
  rigLegs.hx = Math.abs(hip.position.x);
  rigLegs.hy = hip.position.y;
  rigLegs.hz = hip.position.z;
  rigLegs.thigh = -knee.position.y;
  rigLegs.shin = -ankle.position.y;
  rigLimb.rx = hip.rotation.x;
  rigLimb.rz = hip.rotation.z;
  rigLimb.bend = knee.rotation.x;
  rigLimb.end = ankle.rotation.x;
  footTo(rigLimb, side, rigLegs, v3.x, v3.y, v3.z, weight);
  hip.rotation.set(rigLimb.rx, hip.rotation.y, rigLimb.rz);
  knee.rotation.x = rigLimb.bend;
  ankle.rotation.x = rigLimb.end;
}

/** Your right hand as the scene last drew it (world), and when (performance.now): for what you throw */
export const yourHand = { x: 0, y: 0, z: 0, at: -1 };
/** Your ball, while you have one (Ballgames.tsx) */
export const yourBall: { ball: Ball | null; phase: number } = { ball: null, phase: 0 };
/** Snowballs let go of by other people on the campus, for Snowballs.tsx to throw: from where, and how fast */
export const othersThrows: { x: number; y: number; z: number; vx: number; vy: number; vz: number }[] = [];
