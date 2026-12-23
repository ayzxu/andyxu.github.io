/* keeping — a goalkeeper's save: a set stance, then a load onto the near
   leg, a push off it, the body thrown out sideways with both hands to the
   ball, down onto the side, and back up. Yours and the other keeper's are
   the same one, so both move alike. In a goal's frame (goal.ts): `s` across
   the line, `y` up. Plain numbers, no THREE. */

/** Feet to palms with the arms up over the head (m) */
export const REACH = 1.96;
/** Half a body's thickness, lying on its side: how high its middle is */
const LAID = 0.2;
const GRAVITY = 9.81;
/** seconds of loading onto the near leg before the feet leave the ground */
const LOAD = 0.08;
/** and how long getting up takes, once they do */
const UP = 0.95;

export type Dive = {
  /** where on the line they went from, and which way (−1, 1, or 0: stood up to it) */
  from: number;
  way: -1 | 0 | 1;
  /** where the hands go: across, and up */
  hs: number;
  hy: number;
  /** seconds to full stretch */
  T: number;
  /** when they start getting up (seconds in) */
  rise: number;
  /** gone in good time: this much longer over the load, with a step across
      in it, so they're at full stretch when the ball's there and not on the
      ground already (seconds) */
  wait?: number;
  /** yours: how high you said, before the hands were helped to the ball */
  said?: number;
};

export type DiveAt = {
  /** the feet: across the line, and off the ground */
  s: number;
  up: number;
  /** tipped over that way (radians from upright, + toward +s) */
  roll: number;
  /** how far into: loading, stretched out, lying down, getting up (0 … 1) */
  load: number;
  out: number;
  laid: number;
  rise: number;
};

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const ease = (k: number) => {
  const u = clamp(k, 0, 1);
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** How low a ball they're going down to (0 … 1) */
const lowOf = (d: Dive) => 1 - clamp((d.hy - 0.35) / 0.9, 0, 1);
/** How far across they step first, with time to (less for a low one: that's
    down on top of it) */
const stepOf = (d: Dive) => Math.min(0.42, (d.wait ?? 0) * 1.5, Math.max(0, Math.abs(d.hs - d.from) - 0.9 - 0.7 * lowOf(d)));

/** How far a dive tips them over at full stretch: nearly flat for a low
    one, half over for the top corner, and no more than the reach needs (for a
    low one close by, the feet go out from under them the other way) */
export function tipOf(d: Dive): number {
  if (!d.way) return 0;
  const across = Math.abs(d.hs - d.from) - stepOf(d);
  const flat = lerp(1.5, 0.82, clamp((d.hy - 0.3) / 1.7, 0, 1));
  // (and over far enough that the hands are down at it, for one that's near and low)
  const down = Math.acos(clamp((d.hy - 0.1) / REACH, 0, 1));
  return Math.min(flat, Math.max(down, Math.asin(clamp((across + 0.35 + 0.4 * lowOf(d)) / REACH, 0, 1))));
}

/** The body `t` seconds into a dive */
export function diveAt(d: Dive, t: number): DiveAt {
  const load = ease(t / (LOAD + 0.5 * (d.wait ?? 0))) * (1 - ease((t - LOAD - (d.wait ?? 0)) / 0.12));
  if (!d.way) {
    // stood up to it: across a step, up on the toes (or off them) for a high one
    const k = ease((t - LOAD * 0.5) / (d.T - LOAD * 0.5));
    const down = 1 - ease((t - d.T - 0.12) / 0.3);
    return { s: d.from + clamp(d.hs - d.from, -0.6, 0.6) * k, up: Math.max(0, d.hy - REACH - 0.05) * k * down, roll: 0, load, out: k * (1 - ease((t - d.T - 0.5) / 0.5)), laid: 0, rise: 0 };
  }
  const tip = tipOf(d);
  const going = ease(t / (LOAD + (d.wait ?? 0)));
  const step = stepOf(d) * going;
  t -= d.wait ?? 0;
  const air = d.T - LOAD;
  const p = clamp((t - LOAD) / air, 0, 1);
  // the hands get there with the feet this far across, this high
  const s1 = d.hs - d.way * (REACH * Math.sin(tip) + stepOf(d)) - d.from;
  const up1 = Math.max(LAID * Math.sin(tip), d.hy - REACH * Math.cos(tip));
  // off the ground as anything thrown goes, to be there at T, and on down after
  const v = (up1 + 0.5 * GRAVITY * air * air) / air;
  const f = Math.max(0, t - LOAD);
  const fly = v * f - 0.5 * GRAVITY * f * f;
  // (down: when that's come back to a body's half thickness)
  const land = LOAD + (v + Math.sqrt(Math.max(0, v * v - 2 * GRAVITY * LAID))) / GRAVITY;
  // tipping over: into it with the push, out flat by the time they're down
  // (leaning into it from the first of the step, so it's plain which way)
  const over = lerp(Math.min(0.24, tip) * going, tip, ease(p)) + (1.52 - tip) * ease((t - d.T) / Math.max(0.1, land - d.T));
  const rise = ease((t - d.rise) / UP);
  const roll = over * (1 - rise);
  const on = clamp((t - LOAD) / (land - LOAD), 0, 1);
  // (quick off the mark; and a slide along the grass on the end of it)
  const slide = 0.22 * (1 - Math.exp(-Math.max(0, t - land) * 5));
  const gone = s1 * (1 - (1 - p) * (1 - p)) + d.way * (0.25 * ease((t - d.T) / 0.4) * (on < 1 ? on : 1) + slide);
  const floor = LAID * Math.sin(Math.min(Math.PI / 2, roll));
  return {
    s: d.from + d.way * step + gone,
    // (and the hips come down over the feet as they're drawn in under them to get up)
    up: (t < LOAD ? 0 : t < land ? Math.max(floor, fly) : floor) - (t > d.rise ? 0.36 * Math.sin(Math.PI * clamp((t - d.rise) / UP, 0, 1)) * Math.cos(roll) : 0),
    roll: d.way * roll,
    load,
    out: ease((t - LOAD * 0.6) / (air * 0.85)) * (1 - ease((t - land - 0.35) / 0.4)),
    laid: ease((t - land + 0.1) / 0.25) * (1 - rise),
    rise: t > d.rise ? Math.sin(Math.PI * clamp((t - d.rise) / UP, 0, 1)) : 0,
  };
}

/** The middle of the body and the palms at `t`: [across, up] each, for what the ball meets */
export function bodyLine(d: Dive, t: number): { hips: [number, number]; palms: [number, number] } {
  const a = diveAt(d, t);
  if (!d.way) {
    // (the hands from the ready stance to the ball)
    const k = a.out;
    return { hips: [a.s, a.up + 0.95], palms: [lerp(a.s, d.hs, k), lerp(1.05, d.hy, k)] };
  }
  const c = Math.cos(a.roll);
  const n = Math.sin(a.roll);
  // (the arms thrown out as they go: from the chest to full stretch)
  const l = lerp(1.25, REACH, a.out);
  return { hips: [a.s + 0.95 * n, a.up + 0.95 * c], palms: [a.s + l * n, a.up + l * c] };
}

/** A limb: how far forward (−) or back, out from the body (+), and folded
    (arms below 0, legs above) */
export type SaveLimb = { rx: number; rz: number; bend: number };
export type SavePose = { near: { arm: SaveLimb; leg: SaveLimb }; far: { arm: SaveLimb; leg: SaveLimb }; lean: number; nod: number };

const mixLimb = (a: SaveLimb, b: SaveLimb, k: number): SaveLimb => ({ rx: lerp(a.rx, b.rx, k), rz: lerp(a.rz, b.rz, k), bend: lerp(a.bend, b.bend, k) });
const ARM_READY: SaveLimb = { rx: -0.5, rz: 0.62, bend: -0.75 };
const LEG_READY: SaveLimb = { rx: -0.42, rz: 0.18, bend: 0.8 };
/** Up on the toes and down, on the line: as deep as `k` (0 … 1) */
const onToes = (k: number): SaveLimb => ({ ...LEG_READY, rx: LEG_READY.rx - 0.07 * k, bend: LEG_READY.bend + 0.14 * k });

/** The set stance, before a dive (savePose at a time below 0) */
export const SET: Dive = { from: 0, way: 0, hs: 0, hy: 1.2, T: 0.4, rise: 9 };

/** How far a pose's legs bring the hips down, both feet on the ground (m) */
export function sinkOf(p: SavePose): number {
  const long = (l: SaveLimb) => 0.44 * Math.cos(l.rx) + 0.43 * Math.cos(l.rx + l.bend);
  return 0.87 - Math.max(long(p.near.leg), long(p.far.leg));
}

/** The limbs at `t`: `near` the side they're diving to, `far` the other.
    Before it (t below 0) the set stance, `bob` (0 … 1) down in it. */
export function savePose(d: Dive, t: number, bob = 0): SavePose {
  if (t < 0) {
    const leg = onToes(bob);
    return { near: { arm: { ...ARM_READY }, leg }, far: { arm: { ...ARM_READY }, leg: { ...leg } }, lean: 0.28 + 0.03 * bob, nod: -0.1 };
  }
  const a = diveAt(d, t);
  if (!d.way) {
    // the hands to the ball (put on it: contact.ts), the knees with it if it's low
    const low = clamp((1 - d.hy) / 0.8, 0, 1) * a.out;
    const arm = mixLimb(ARM_READY, { rx: d.hy > 1.5 ? -2.7 : -1.2, rz: 0.08, bend: -0.35 }, a.out);
    const leg = mixLimb(LEG_READY, { rx: -0.1 - 1.0 * low, rz: 0.1, bend: 0.2 + 1.8 * low }, a.out);
    return { near: { arm, leg }, far: { arm: { ...arm }, leg: { ...leg } }, lean: 0.25 + 0.35 * low - 0.2 * a.out * (1 - low), nod: 0.1 * low };
  }
  // loaded onto the near leg, then pushed out straight off it; the far one trails up, bent
  const loaded: SaveLimb = { rx: -0.8, rz: 0.1, bend: 1.45 };
  const nearLeg = mixLimb(mixLimb(LEG_READY, loaded, a.load), { rx: 0.08, rz: 0.02, bend: 0.14 }, a.out);
  const farLeg = mixLimb(LEG_READY, { rx: -0.75, rz: 0.12, bend: 1.15 }, a.out);
  // lying there: both knees drawn up a little; and getting up, under them
  const curled: SaveLimb = { rx: -0.7, rz: 0.04, bend: 0.95 };
  const under: SaveLimb = { rx: -1.15, rz: 0.12, bend: 1.9 };
  const settle = a.laid * (1 - a.out);
  const nl = mixLimb(mixLimb(nearLeg, curled, settle), under, a.rise);
  const fl = mixLimb(mixLimb(farLeg, { ...curled, rx: -0.95, bend: 1.2 }, settle), under, a.rise);
  // both arms thrown up and out past the head, together at the ball
  const stretch: SaveLimb = { rx: -3.0, rz: 0.02, bend: -0.06 };
  const nearArm = mixLimb(mixLimb(ARM_READY, stretch, a.out), { rx: -2.2, rz: 0.1, bend: -0.7 }, settle);
  const farArm = mixLimb(mixLimb(ARM_READY, { ...stretch, rz: -0.1 }, a.out), { rx: -1.3, rz: 0.1, bend: -0.9 }, settle);
  // (up off the near hand)
  const push: SaveLimb = { rx: -0.5, rz: 0.75, bend: -0.25 };
  return {
    near: { arm: mixLimb(nearArm, push, a.rise), leg: nl },
    far: { arm: mixLimb(farArm, { rx: -0.6, rz: 0.2, bend: -0.8 }, a.rise), leg: fl },
    lean: 0.25 * (1 - a.out) + 0.3 * a.rise,
    nod: -0.12 * a.out,
  };
}
