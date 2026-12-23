/* keeping — a goalkeeper at work: set on their toes, side-stepping along
   the line, and the save. A save's worked out from the hips: they load onto
   the near leg, are driven off it, go through the air as anything thrown
   does, come down on their side and slide; the rest of the body's hung on
   them, bent toward the ball with both hands to it. Then up again: a knee
   under them, a foot, and stood. Whenever they're on the ground, how high
   the hips are is how high the legs put them, so no foot goes through the
   grass or hovers over it.

   Yours and the other keeper's are the same, so both move alike. In a
   goal's frame (goal.ts): `s` across the line, `y` up; a keeper looks out,
   so +s is their left. Plain numbers, no THREE. */

const GRAVITY = 9.81;
/** A figure's hips over its soles stood straight, its thigh, shin, and how far a hip's out from the middle (m) */
const HIPS = 0.93;
const THIGH = 0.44;
const SHIN = 0.43;
const HIP_OUT = 0.09;
/** Hips to palms, the arms up over the head; and feet to palms */
const STRETCH = 1.04;
export const REACH = HIPS + STRETCH;
/** The hips off the grass lying on their side */
const LAID = 0.17;
/** How far the trunk bends toward the ball at full stretch */
const BENT = 0.26;
/** Getting up: this long to a knee, this long after it starts to go on up, and to be stood (s) */
const KNEEL = 0.4;
const STAND_AT = 0.34;
export const UP = 0.95;

export type Dive = {
  /** where on the line they went from, and which way (−1, 1, or 0: stood up to it) */
  from: number;
  way: -1 | 0 | 1;
  /** where the hands go: across, and up */
  hs: number;
  hy: number;
  /** seconds to full stretch, the hands there */
  T: number;
  /** when they start getting up (seconds in) */
  rise: number;
  /** yours: how high you said, before the hands were helped to the ball */
  said?: number;
};

/** A limb: how far forward (−) or back, out from the body (+), and folded
    (arms below 0, legs above) */
export type SaveLimb = { rx: number; rz: number; bend: number };

/** All of them at a moment: `near` the side they're going to, `far` the other */
export type Keeping = {
  /** the feet's end of the body: across the line, and off the ground (− sunk into the knees) */
  s: number;
  up: number;
  /** the whole body tipped over that way (radians from upright, + toward +s) */
  roll: number;
  hips: [number, number];
  palms: [number, number];
  near: { arm: SaveLimb; leg: SaveLimb };
  far: { arm: SaveLimb; leg: SaveLimb };
  /** the trunk bent forward, and to the near side; the head down (+) */
  lean: number;
  side: number;
  nod: number;
  /** how far the hands are on their way (0 … 1), how much of them's lying down, and getting up */
  out: number;
  laid: number;
  rise: number;
  /** the soles flat (1), or the toes pointed (0) */
  flat: number;
};

/** On the line, before anything: how fast along it (m/s, + toward +s), how
    far through a step (radians), how low they're set for it (0 … 1), and off
    the ground in the little hop that's timed to land as it's struck (m) */
export type Stance = { v: number; step: number; low: number; hop: number };
export const STILL: Stance = { v: 0, step: 0, low: 0, hop: 0 };
/** How far along the line a step and its close take them (m) */
export const PACE = 0.62;

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const ease = (k: number) => {
  const u = clamp(k, 0, 1);
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const limb = (rx: number, rz: number, bend: number): SaveLimb => ({ rx, rz, bend });
const mix = (a: SaveLimb, b: SaveLimb, k: number): SaveLimb => ({ rx: lerp(a.rx, b.rx, k), rz: lerp(a.rz, b.rz, k), bend: lerp(a.bend, b.bend, k) });

/* --- The shapes they're in ------------------------------------------------------------------ */

/** set: knees bent, hands out in front and wide, palms to the ball */
const READY = { arm: limb(-0.62, 0.5, -0.8), leg: limb(-0.42, 0.2, 0.8) };
const LOW = { arm: limb(-0.72, 0.62, -0.62), leg: limb(-0.62, 0.27, 1.12) };
/** sat into the near leg, the far one on its way after */
const LOAD_NEAR = { arm: limb(-0.5, 0.62, -0.62), leg: limb(-0.8, 0.34, 1.3) };
const LOAD_FAR = { arm: limb(-0.55, 0.5, -0.7), leg: limb(-0.45, 0.36, 0.8) };
/** off it: the near leg driven out straight, the far knee thrown up */
const DRIVE_NEAR = limb(0.16, 0.1, 0.12);
const DRIVE_FAR = limb(-1.15, 0.02, 1.35);
/** at full stretch, both arms at the ball */
const FULL_NEAR = { arm: limb(-3.02, 0.03, -0.06), leg: limb(0.1, 0.06, 0.2) };
const FULL_FAR = { arm: limb(-2.9, -0.14, -0.1), leg: limb(-0.5, 0.06, 0.75) };
/** on the grass, folding up round it */
const LAID_NEAR = { arm: limb(-2.35, 0.12, -0.55), leg: limb(-0.4, 0.05, 0.62) };
const LAID_FAR = { arm: limb(-1.75, -0.02, -0.8), leg: limb(-0.9, 0.12, 1.25) };
/** the near knee and hand down, the far foot planted */
const KNEE_NEAR = { arm: limb(-0.45, 0.62, -0.18), leg: limb(-0.05, 0.12, 1.72) };
const KNEE_FAR = { arm: limb(-0.9, 0.12, -0.95), leg: limb(-1.3, 0.16, 1.42) };

/* --- Where the legs put the hips ------------------------------------------------------------- */

/** How far under the hips the lowest of a leg is, the body tipped over by
    `roll`; `side` is which hip (+1 the one toward +s) */
function under(l: SaveLimb, side: 1 | -1, roll: number): number {
  const rz = side * l.rz;
  const kx = side * HIP_OUT + THIGH * Math.sin(rz);
  const ky = -THIGH * Math.cos(rz) * Math.cos(l.rx);
  const fx = kx + SHIN * Math.sin(rz) * Math.cos(l.bend);
  const fy = ky + SHIN * (Math.sin(l.bend) * Math.sin(l.rx) - Math.cos(rz) * Math.cos(l.bend) * Math.cos(l.rx));
  const c = Math.cos(roll);
  const n = Math.sin(roll);
  // (a knee's a little thinner than a boot's deep)
  return Math.max(-(ky * c - kx * n) + 0.055, -(fy * c - fx * n) + 0.06);
}
/** The hips' height with whichever's lowest on the grass, tipped over to the
    near side by `roll` (either way's the other in a mirror) */
const stood = (near: SaveLimb, far: SaveLimb, roll: number) => Math.max(LAID, under(near, 1, roll), under(far, -1, roll));

/** A leg (the near one, 1, or the far one, −1) folded up till it's clear of the grass with the hips `y` off it */
function clear(l: SaveLimb, side: 1 | -1, roll: number, y: number): SaveLimb {
  for (let i = 0; i < 6; i++) {
    const deep = under(l, side, roll) - y;
    if (deep <= 0.005) break;
    // (across: the near one in, the far one out, is up)
    l = { rx: l.rx - 1.1 * deep, rz: l.rz - side * 0.9 * deep, bend: Math.min(2.2, l.bend + 2.4 * deep) };
  }
  return l;
}

/* --- The save ----------------------------------------------------------------------------------- */

/** How a dive goes: when they're off the ground, how far over they are and
    where the hips are at full stretch, how fast up and across, and when
    they're down */
type Flight = { off: number; tip: number; s0: number; y0: number; s1: number; y1: number; vy: number; vs: number; land: number; low: number };

function flightOf(d: Dive): Flight {
  const way = d.way || 1;
  // (gone at once: a longer one is longer in the air, not longer thinking about it)
  const off = clamp(0.24 * d.T, 0.07, 0.12);
  const dx = Math.abs(d.hs - d.from);
  // nearly flat for a low one, half over for the top corner; no further than
  // it takes for one that's near, and far enough to be down at one that's low
  const flat = lerp(1.5, 0.66, clamp((d.hy - 0.3) / 1.9, 0, 1));
  const down = Math.acos(clamp((d.hy - LAID - 0.06) / STRETCH, 0, 1));
  const across = Math.asin(clamp((dx + 0.1) / STRETCH, 0, 1));
  const q = Math.min(flat, Math.max(down, across));
  const y0 = 0.7;
  const s0 = d.from + way * 0.15;
  const s1 = d.hs - way * STRETCH * Math.sin(q);
  const y1 = Math.max(LAID + 0.02, d.hy - STRETCH * Math.cos(q));
  const tau = d.T - off;
  const vy = (y1 - y0 + 0.5 * GRAVITY * tau * tau) / tau;
  // (down: when that's come back to lying's height)
  const land = Math.max(d.T + 0.02, off + (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * (y0 - LAID)))) / GRAVITY);
  // (one along the grass isn't jumped for: they go down at it, the legs kicked out from under them)
  const low = 1 - clamp((d.hy - 0.45) / 0.7, 0, 1);
  return { off, tip: q - 0.7 * BENT, s0, y0, s1, y1, vy, vs: (0.6 * (s1 - s0)) / tau, land: Math.max(d.T + 0.06, d.T + (y1 - LAID) * 0.24, lerp(land, d.T + 0.06, low)), low };
}

let last: { d: Dive | null; key: number; f: Flight | null } = { d: null, key: 0, f: null };
function flight(d: Dive): Flight {
  const key = d.from * 1.7 + d.hs * 13.1 + d.hy * 131.3 + d.T * 1709 + d.way;
  if (last.d !== d || last.key !== key || !last.f) last = { d, key, f: flightOf(d) };
  return last.f!;
}

/** All of them, `t` seconds into a save */
export function keepAt(d: Dive, t: number): Keeping {
  if (!d.way) return blockAt(d, t);
  const f = flight(d);
  const way = d.way;
  const load = ease(t / f.off);
  const u = clamp((t - f.off) / (d.T - f.off), 0, 1);
  const go = ease(u * 1.05);
  const out = ease((t - 0.02) / (d.T * 0.78));
  const after = ease((t - d.T) / Math.max(0.09, f.land - d.T));
  const fold = ease((t - f.land - 0.04) / 0.34);
  const kneel = ease((t - d.rise) / KNEEL);
  const stand = ease((t - d.rise - STAND_AT) / (UP - STAND_AT));

  // the limbs, one shape into the next
  const swing = Math.sin(Math.PI * clamp(u * 1.05, 0, 1));
  let near = { arm: mix(LOW.arm, LOAD_NEAR.arm, load), leg: mix(LOW.leg, LOAD_NEAR.leg, load) };
  let far = { arm: mix(LOW.arm, LOAD_FAR.arm, load), leg: mix(LOW.leg, LOAD_FAR.leg, load) };
  const push = ease((t - f.off * 0.75) / 0.12);
  near = { arm: mix(near.arm, FULL_NEAR.arm, out), leg: mix(mix(near.leg, DRIVE_NEAR, push), FULL_NEAR.leg, go) };
  far = { arm: mix(far.arm, FULL_FAR.arm, out), leg: mix(mix(far.leg, FULL_FAR.leg, go), DRIVE_FAR, 0.8 * swing) };
  near = { arm: mix(near.arm, LAID_NEAR.arm, fold), leg: mix(near.leg, LAID_NEAR.leg, fold) };
  far = { arm: mix(far.arm, LAID_FAR.arm, fold), leg: mix(far.leg, LAID_FAR.leg, fold) };
  near = { arm: mix(mix(near.arm, KNEE_NEAR.arm, kneel), READY.arm, stand), leg: mix(mix(near.leg, KNEE_NEAR.leg, kneel), READY.leg, stand) };
  far = { arm: mix(mix(far.arm, KNEE_FAR.arm, kneel), READY.arm, stand), leg: mix(mix(far.leg, KNEE_FAR.leg, kneel), READY.leg, stand) };

  // over that way: into it as they load, on as they go, flat by the time they're down; and back up
  let roll = lerp(0.24 * load, f.tip, 1 - (1 - u) ** lerp(1.35, 1.7, f.low));
  roll += (1.5 - roll) * after;
  roll = lerp(lerp(roll, 0.6, kneel), 0, stand);
  const side = BENT * out * (1 - 0.75 * fold) * (1 - kneel);

  // the hips: down into the load, thrown, and along the grass
  const sway = way * 0.15 * load;
  let s: number;
  let y: number;
  if (t < f.off) {
    s = d.from + sway;
    y = lerp(stood(LOW.leg, LOW.leg, 0), f.y0, load);
  } else {
    // (quick off the mark, and slowing: some of what's left goes in the slide)
    s = f.s0 + (f.s1 - f.s0) * (1.4 * u - 0.4 * u * u);
    if (t > d.T) {
      const tau = Math.min(0.19, 0.42 / Math.max(0.01, Math.abs(f.vs)));
      s += f.vs * tau * (1 - Math.exp(-(t - d.T) / tau));
    }
    const a = t - f.off;
    y = lerp(f.y0 + f.vy * a - 0.5 * GRAVITY * a * a, f.y0 + (f.y1 - f.y0) * u ** 1.5, f.low);
    // (and from the ball down onto the grass, with a bit of a bounce)
    if (t > d.T) y = f.y1 + (LAID - f.y1) * clamp((t - d.T) / (f.land - d.T), 0, 1) ** 1.6;
    if (t >= f.land) y = LAID + 0.035 * Math.sin(Math.PI * clamp((t - f.land) / 0.16, 0, 1));
    else y = Math.max(LAID, y);
    // (no foot through the grass on the way: the legs fold as much as there's room for)
    if (kneel <= 0) {
      near.leg = clear(near.leg, 1, roll, y);
      far.leg = clear(far.leg, -1, roll, y);
    }
  }
  // (getting up, the legs say how high; and the hips come back over them)
  if (kneel > 0) {
    y = lerp(y, stood(near.leg, far.leg, roll), ease(kneel * 1.6));
    s -= way * 0.16 * kneel;
  }
  const q = roll + 0.7 * side;
  const reach = lerp(0.42, STRETCH, out) - 0.25 * fold;
  return {
    s: s - way * HIPS * Math.sin(roll),
    up: y - HIPS * Math.cos(roll),
    roll: way * roll,
    hips: [s, y],
    palms: [s + way * reach * Math.sin(q), y + reach * Math.cos(q)],
    near,
    far,
    lean: lerp(lerp(0.34 * (1 - out), 0.12, fold), 0.42, kneel) * (1 - stand) + 0.3 * stand,
    side,
    nod: -0.16 * out * (1 - fold) + 0.12 * fold * (1 - stand),
    out,
    laid: ease((t - f.land + 0.06) / 0.16) * (1 - kneel),
    rise: t > d.rise ? Math.sin(Math.PI * clamp((t - d.rise) / UP, 0, 1)) : 0,
    flat: Math.max(1 - push, stand),
  };
}

/** One that's straight at them: a step to it, up for it, or down behind it */
function blockAt(d: Dive, t: number): Keeping {
  const k = ease((t - 0.02) / (d.T * 0.9));
  const back = ease((t - d.T - 0.45) / 0.5);
  const low = clamp((1.05 - d.hy) / 0.8, 0, 1) * k * (1 - back);
  const high = clamp((d.hy - 1.75) / 0.6, 0, 1);
  const arm = mix(LOW.arm, d.hy > 1.35 ? limb(-2.6, 0.02, -0.35) : limb(-1.15 + 0.35 * low, 0.02, -0.55), k * (1 - 0.7 * back));
  const down: SaveLimb = limb(-0.75, 0.16, 1.95);
  const leg = mix(mix(LOW.leg, READY.leg, back), down, low * 0.85);
  const jump = high * 0.42 * Math.sin(Math.PI * clamp((t - 0.08) / 0.62, 0, 1));
  const s = d.from + clamp(d.hs - d.from, -0.6, 0.6) * k;
  const y = stood(leg, leg, 0) + jump;
  return {
    s,
    up: y - HIPS,
    roll: 0,
    hips: [s, y],
    palms: [lerp(s, d.hs, k), lerp(y + 0.12, d.hy, k)],
    near: { arm, leg },
    far: { arm: { ...arm }, leg: { ...leg } },
    lean: 0.34 + 0.3 * low - 0.3 * high * k,
    side: 0,
    nod: 0.18 * low - 0.1 * high,
    out: k * (1 - back),
    laid: 0,
    rise: 0,
    flat: jump > 0.02 ? 0.3 : 1,
  };
}

/** Set on the line: up and down on their toes, or side-stepping along it
    (the foot that way goes out, the other closes up to it; never crossed),
    lower the nearer it is to being struck. `t` is any clock */
export function stanceAt(st: Stance, t: number): Keeping {
  const go = clamp(Math.abs(st.v) / 1.1, 0, 1);
  const wide = 0.5 - 0.5 * Math.cos(st.step);
  const lift = Math.sin(st.step);
  const toes = (0.5 - 0.5 * Math.cos(t * 8.4)) * (1 - go) * (1 - 0.6 * st.low);
  const base = mix(READY.leg, LOW.leg, clamp(st.low + 0.35 * go, 0, 1));
  const leg = (first: boolean): SaveLimb => {
    // (whichever's off the ground just now, a little: the knee picks it up)
    const up = go * Math.max(0, first ? lift : -lift);
    return { rx: base.rx - 0.05 * toes - 0.26 * up, rz: base.rz - 0.1 * go + 0.27 * go * wide, bend: base.bend + 0.1 * toes + 0.5 * up };
  };
  const near = leg(true);
  const far = leg(false);
  const hands = 0.06 * Math.sin(t * 4.2);
  const arm = mix(READY.arm, LOW.arm, st.low);
  // (the weight from one foot to the other, stood waiting)
  const shift = 0.03 * Math.sin(t * 2.1) * (1 - go);
  const y = stood(near, far, 0) + st.hop;
  return {
    s: shift,
    up: y - HIPS,
    roll: 0,
    hips: [shift, y],
    palms: [shift, y + 0.12],
    near: { arm: { ...arm, rx: arm.rx + hands }, leg: near },
    far: { arm: { ...arm, rx: arm.rx - hands }, leg: far },
    lean: 0.3 + 0.1 * st.low,
    side: 0,
    nod: -0.14,
    out: 0,
    laid: 0,
    rise: 0,
    flat: st.hop > 0.01 ? 0.4 : 1,
  };
}
/** Which side's `near` in a stance: the way they're going along it */
export const stanceWay = (st: Stance): 1 | -1 => (st.v < 0 ? -1 : 1);

/** The feet's end of them, and how far over (what the scene puts them by) */
export const diveAt = (d: Dive, t: number): Keeping => keepAt(d, Math.max(0, t));

/** The middle of the body and the palms at `t`: [across, up] each, for what the ball meets */
export function bodyLine(d: Dive, t: number): { hips: [number, number]; palms: [number, number] } {
  const { hips, palms } = keepAt(d, t);
  return { hips, palms };
}
