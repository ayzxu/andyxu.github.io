/* dunks — the ways a dunk can go down in the 2-on-2, and the packages
   they come in. A dunker carries one package (you pick yours; the others
   are dealt one each game), and each dunk is drawn from it to suit where
   it's taken from: the long ones need a run at it from out past the
   dotted line, a reverse comes naturally along the baseline, and red hot
   they go for the showy ones.

   Each style says how the body turns in the air (whole turns about the
   vertical, somersaults), how much higher than the slam it goes, how
   likely the dunker is to hang on the rim after, and how the arms go.

   Everyone's dunk runs on one clock, `k`: 0 the last stride, the ball
   gathered; LIFT off the floor; up, the ball taken round whichever way the
   style has it and cocked by COCKED; the hand over the rim with it at
   CONTACT, when it goes down; 1 the hands off the rim again. armsAt gives
   both arms' angles at any `k`, for you (runner.ts) and for them
   (fieldPlay.ts), and which hand has the ball; bodyAt the legs and the
   back; slamAt where the hand goes from the cock to the rim, which the arms
   are bent to reach. So the ball's in a hand all the way to the rim, and
   the hand's there when it goes down. dunkFlight is your own way there
   (they jump, as everyone in the crowd does). Plain numbers, no THREE. */

import type { ArenaFlight } from './arena';

export type DunkId = 'power' | 'tomahawk' | 'reverse' | 'cradle' | 'windmill' | 'spin360' | 'betweenLegs' | 'flip';
export type PackageId = 'all' | 'power' | 'flyer' | 'finesse';

export type DunkStyle = {
  id: DunkId;
  name: string;
  /** what's shouted when it goes down */
  calls: string[];
  /** turns about the vertical on the way up (½: you finish with your back to the rim) */
  spin: number;
  /** head over heels */
  flip: number;
  /** only off a long take-off (from past the dunk line, on turbo) */
  far: boolean;
  /** the chance they hang on the rim after */
  hang: number;
  /** extra height, for one with more to do on the way (0 none … ½ the most) */
  lift: number;
};

export const DUNKS: Record<DunkId, DunkStyle> = {
  power: { id: 'power', name: 'Two-hand power slam', calls: ['POWER SLAM!', 'THROWN DOWN!', 'HAMMERED HOME!'], spin: 0, flip: 0, far: false, hang: 0.6, lift: 0 },
  tomahawk: { id: 'tomahawk', name: 'Tomahawk', calls: ['TOMAHAWK!', 'CHOPPED DOWN!'], spin: 0, flip: 0, far: false, hang: 0.45, lift: 0.15 },
  reverse: { id: 'reverse', name: 'Reverse jam', calls: ['REVERSE JAM!', 'BACKWARDS!'], spin: 0.5, flip: 0, far: false, hang: 0.25, lift: 0.1 },
  cradle: { id: 'cradle', name: 'Rock the cradle', calls: ['ROCK THE CRADLE!', 'CRADLED AND JAMMED!'], spin: 0, flip: 0, far: true, hang: 0.5, lift: 0.2 },
  windmill: { id: 'windmill', name: 'Windmill', calls: ['WINDMILL!', 'AROUND THE WORLD!'], spin: 0, flip: 0, far: true, hang: 0.35, lift: 0.3 },
  spin360: { id: 'spin360', name: '360', calls: ['THREE-SIXTY!', 'SPUN AND SLAMMED!'], spin: 1, flip: 0, far: true, hang: 0.15, lift: 0.3 },
  betweenLegs: { id: 'betweenLegs', name: 'Between the legs', calls: ['BETWEEN THE LEGS!', 'THROUGH THE LEGS!'], spin: 0, flip: 0, far: true, hang: 0.1, lift: 0.45 },
  flip: { id: 'flip', name: 'Front flip', calls: ['FRONT FLIP JAM!', 'HEAD OVER HEELS!'], spin: 0, flip: 1, far: true, hang: 0, lift: 0.5 },
};

export type DunkPackage = { id: PackageId; name: string; styles: DunkId[] };

export const PACKAGES: DunkPackage[] = [
  // any of them, whichever suits where you took off from: what you start with
  { id: 'all', name: 'Mixed', styles: ['power', 'tomahawk', 'reverse', 'cradle', 'windmill', 'spin360', 'betweenLegs', 'flip'] },
  { id: 'power', name: 'Power', styles: ['power', 'tomahawk', 'reverse', 'cradle'] },
  { id: 'flyer', name: 'High flyer', styles: ['windmill', 'spin360', 'betweenLegs', 'flip', 'tomahawk'] },
  { id: 'finesse', name: 'Finesse', styles: ['reverse', 'cradle', 'spin360', 'tomahawk', 'power'] },
];

export const packageOf = (id: PackageId): DunkPackage => PACKAGES.find((p) => p.id === id) ?? PACKAGES[0];
export const nextPackage = (id: PackageId): PackageId => PACKAGES[(PACKAGES.findIndex((p) => p.id === id) + 1) % PACKAGES.length].id;

/**
 * A dunk from a package: one that can be done from here (a long take-off
 * or not), a reverse likelier along the baseline, the showy ones likelier
 * red hot, and not the same one twice running if there's another.
 * `crowd` (NPCs) can't somersault.
 */
export function pickDunk(pkg: PackageId, o: { far: boolean; baseline: boolean; hot: boolean; last?: DunkId | null; npc?: boolean }, rnd: () => number = Math.random): DunkId {
  const styles = packageOf(pkg).styles.filter((s) => (o.far || !DUNKS[s].far) && !(o.npc && DUNKS[s].flip));
  if (!styles.length) return 'power';
  const weights = styles.map((s) => {
    let w = 1;
    if (s === 'reverse' && o.baseline) w *= 4;
    if (s === 'reverse' && !o.baseline) w *= 0.4;
    if (o.hot && DUNKS[s].far) w *= 2.5;
    if (o.far && DUNKS[s].far) w *= 1.6;
    if (s === o.last && styles.length > 1) w *= 0.15;
    return w;
  });
  let r = rnd() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < styles.length; i++) {
    r -= weights[i];
    if (r <= 0) return styles[i];
  }
  return styles[styles.length - 1];
}

/* --- The clock ----------------------------------------------------------------------------- */

/** Off the floor; the ball cocked, on its way to the rim from here; and down through it (`k`) */
export const LIFT = 0.13;
export const COCKED = 0.64;
export const CONTACT = 0.8;
/** One of theirs: the whole of it, and to the ball going down (s) */
export const NPC_DUNK = 0.625;
export const NPC_SLAM = NPC_DUNK * CONTACT;

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const smooth = (a: number, b: number, t: number) => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** A value eased from key to key: k, value, k, value … */
function track(k: number, ...keys: number[]): number {
  for (let i = 2; i < keys.length; i += 2) if (k < keys[i]) return mix(keys[i - 1], keys[i + 1], smooth(keys[i - 2], keys[i], k));
  return keys[keys.length - 1];
}

/* --- The way there -------------------------------------------------------------------------- */

/** the pull down on you in the air (CampusScene.tsx's: you come down off the rim as you went up) */
const GRAVITY = 20;
/** how far under the rim the feet are as the ball goes down, and how far out from its middle */
export const FEET = 1.62;
const OUT = 0.52;
/** still going in at the rim this fast as it does (m/s), and how soon that's lost, the hands on it (s) */
const INTO = 1.1;
const STOP = 0.07;

/** A dunk's flight, over and above any other's: the top of it (seconds in, and how high), how
    fast it leaves along the floor, and the rim, with the way out from it to the dunker; `hold`:
    the hands stay on it, to hang there */
export type DunkWay = { top: number; high: number; v0: number; rim: [number, number, number]; ax: number; az: number; hold?: boolean };

/**
 * Your flight to the rim (`rim`: its middle) from (x0, y0, z0), running in
 * at `speed`, the way out from the rim to you (ax, az): the last stride on
 * the floor, then up as any jump goes, a little over the height the ball
 * goes down at, and onto the rim on the way down from it. `far`: off a long
 * take-off, a little higher.
 */
export function dunkFlight(d: DunkStyle, x0: number, y0: number, z0: number, rim: [number, number, number], ax: number, az: number, speed: number, far: boolean): Omit<ArenaFlight, 'spin' | 'face'> {
  const y1 = rim[1] - FEET;
  const over = 0.05 + d.lift * 0.35 + (far ? 0.12 : 0);
  const high = y1 + over;
  const rise = Math.max(0.3, high - y0);
  // (as long as it takes to jump that high, and drop back `over`)
  const up = Math.sqrt((2 * rise) / GRAVITY);
  const T = (up + Math.sqrt((2 * over) / GRAVITY)) / (CONTACT - LIFT);
  const x1 = rim[0] + ax * OUT;
  const z1 = rim[2] + az * OUT;
  // (as fast as you were going, if that doesn't overshoot it)
  const v0 = Math.min(speed, (2.4 * Math.hypot(x1 - x0, z1 - z0)) / (T * CONTACT));
  return { x0, y0, z0, x1, y1, z1, peak: 0, t: 0, T, flip: d.flip, dunk: { top: LIFT * T + up, high, v0, rim, ax, az } };
}

/** Where a dunk's flight has you `t` seconds in, and how fast up or down you're going */
export function dunkAt(f: Pick<ArenaFlight, 'x0' | 'y0' | 'z0' | 'x1' | 'z1' | 'T'>, w: DunkWay, t: number): [number, number, number, number] {
  const tc = f.T * CONTACT;
  const D = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
  let s = D;
  if (t < tc) {
    // from the pace you came in at down to a drift onto the rim
    const u = Math.max(0, t / tc);
    const u2 = u * u;
    const u3 = u2 * u;
    s = D * (3 * u2 - 2 * u3) + w.v0 * tc * (u3 - 2 * u2 + u) + Math.min(INTO, (2 * D) / tc) * tc * (u3 - u2);
  } else s = D + Math.min(INTO, (2 * D) / tc) * STOP * (1 - Math.exp(-(t - tc) / STOP));
  const k = D > 1e-6 ? s / D : 0;
  const off = t > f.T * LIFT;
  const dt = t - w.top;
  return [f.x0 + (f.x1 - f.x0) * k, off ? w.high - 0.5 * GRAVITY * dt * dt : f.y0, f.z0 + (f.z1 - f.z0) * k, off ? -GRAVITY * dt : 0];
}

/** Round (and over) by the time the ball's cocked and on its way down: how much of a dunk's turn is done */
export const turnAt = (k: number) => smooth(LIFT * 0.7, 0.7, k);

/* --- The hand to the rim --------------------------------------------------------------------- */

/** where on the rim the hands take hold of it: out from its middle, and up (the palm's, on top of
    it); and each hand this far to its side (the ball's between them on the way there) */
export const GRAB = { out: 0.2, up: 0.045, apart: 0.12 };

/**
 * The hand (or both) from where the arms have the ball cocked, over the
 * front of the rim and down through it, then onto the rim, and off it
 * again: `w` how much the arm's bent to it rather than the way armsAt has
 * it, where the ball is, and the palm, out from the rim's middle toward the
 * dunker and up from it; and `over`, how much the ball's under the palm (1),
 * rather than out on the end of the arm.
 */
export function slamAt(k: number): { w: number; ball: [number, number]; palm: [number, number]; over: number } {
  const w = smooth(COCKED - 0.02, CONTACT - 0.05, k) * (1 - smooth(0.92, 1, k));
  const over = smooth(CONTACT - 0.12, CONTACT - 0.02, k);
  // up over the front of the rim, and down through it, faster and faster
  const u = clamp01((k - (CONTACT - 0.13)) / 0.13) ** 1.5;
  const v = 1 - u;
  const out = v * v * 0.46 + 2 * u * v * 0.2 + u * u * 0.01;
  const up = v * v * 0.34 + 2 * u * v * 0.52 + u * u * 0.09;
  const on = smooth(CONTACT, CONTACT + 0.06, k);
  return { w, ball: [out, up], palm: [mix(out + 0.055, GRAB.out, on), mix(up + 0.1, GRAB.up, on)], over };
}

/** Where the ball is on its way to the rim (or the palm on it), in the world: `at` out and up from
    the rim's middle, toward whoever's come in along (ax, az) */
export const byRim = (rim: readonly [number, number, number], ax: number, az: number, at: readonly [number, number]): [number, number, number] => [rim[0] + ax * at[0], rim[1] + at[1], rim[2] + az * at[0]];

/* --- The arms ------------------------------------------------------------------------------ */

/** One arm from the shoulder: rx about the shoulder's side-to-side axis
    (0 hanging, −π/2 straight ahead, −π straight up, past that back over
    the head), rz out to the side, and the elbow's bend (negative) */
export type Arm = { rx: number; rz: number; bend: number };
/** Both arms (left then right), where the ball is, and the legs' tuck
    (0 as they are, 1 knees right up) */
export type DunkArms = { arms: [Arm, Arm]; ball: 'both' | 'left' | 'right'; tuck: number; legsApart: number };

const arm = (rx: number, rz: number, bend: number): Arm => ({ rx, rz, bend });
const between = (a: Arm, b: Arm, k: number): Arm => arm(mix(a.rx, b.rx, k), mix(a.rz, b.rz, k), mix(a.bend, b.bend, k));

/** Off the rim: the hands that were on it still up by it; the other arm out for balance */
const UP = arm(-2.8, 0.22, -0.3);
const OFF = arm(-0.9, 0.75, -0.7);

/**
 * Both arms for a dunk `k` of the way through it, and where the ball is.
 * Rz is outward-positive for both arms (the caller mirrors the right).
 */
export function armsAt(id: DunkId, k: number): DunkArms {
  // the ball gathered low in both hands on the last stride, and swung up to
  // the chest as they leave the floor
  const lift = smooth(0.03, 0.2, k);
  const g = arm(mix(-0.35, -1.05, lift), mix(-0.26, -0.3, lift), mix(-1.25, -1.45, lift));
  /** …and on from there to how it's cocked, over [a, b] */
  const to = (a: number, b: number, x: Arm) => between(g, x, smooth(a, b, k));
  /** off the rim after (or out for balance, the hand that wasn't on it) */
  const s = smooth(CONTACT + 0.02, 0.97, k);
  const on = (a: Arm) => between(a, UP, s);
  const off = (a: Arm) => between(a, OFF, s);
  /** knees up, but only till the slam */
  const legs = 1 - smooth(COCKED - 0.06, CONTACT - 0.06, k);
  switch (id) {
    case 'power': {
      // both hands up and cocked back behind the head
      const a = on(to(0.17, 0.56, arm(-3.3, 0.16, -1.35)));
      return { arms: [a, a], ball: 'both', tuck: 0.25 * smooth(0.2, 0.5, k) * legs, legsApart: 0 };
    }
    case 'tomahawk': {
      // the ball cocked far back behind the head in the right hand, the left
      // up in front for balance
      const r = on(to(0.18, 0.56, arm(-3.35, 0.14, -1.75)));
      const l = off(to(0.2, 0.5, arm(-1.9, 0.4, -0.45)));
      return { arms: [l, r], ball: k > 0.27 ? 'right' : 'both', tuck: 0.4 * smooth(0.2, 0.5, k) * legs, legsApart: 0.3 * legs };
    }
    case 'reverse': {
      // straight up over the head, to go down behind it (back to the rim)
      const a = on(to(0.17, 0.58, arm(-3.05, 0.14, -0.6)));
      return { arms: [a, a], ball: 'both', tuck: 0.25 * legs, legsApart: 0 };
    }
    case 'cradle': {
      // the ball swept down and cradled in the right forearm by the hip,
      // then swung right round in front and over the top
      const curl = smooth(0.17, 0.34, k);
      const swing = smooth(0.34, 0.64, k);
      const r = on(between(between(g, arm(0.5, 0.18, -1.9), curl), arm(-3.2, 0.12, -0.7), swing));
      const l = off(to(0.2, 0.4, arm(-1.4, 0.6, -0.5)));
      return { arms: [l, r], ball: k > 0.24 ? 'right' : 'both', tuck: 0.5 * legs, legsApart: 0.2 * legs };
    }
    case 'windmill': {
      // the right arm all the way round: down past the hip, back, up behind
      // and over the head (a whole turn on from where it'd be, straight up)
      const go = smooth(0.18, 0.67, k);
      const r = between(arm(mix(g.rx, Math.PI * 2 - 3.1, go), mix(g.rz, 0.14, smooth(0.18, 0.3, k)), mix(g.bend, -0.2, smooth(0.18, 0.34, k))), arm(Math.PI * 2 + UP.rx, UP.rz, UP.bend), s);
      const l = off(to(0.2, 0.42, arm(-2.0, 0.5, -0.4)));
      return { arms: [l, r], ball: k > 0.22 ? 'right' : 'both', tuck: 0.4 * legs, legsApart: 0.25 * legs };
    }
    case 'spin360': {
      // the ball tucked into the chest through the spin, then up
      const a = on(between(between(g, arm(-0.85, -0.42, -1.9), smooth(0.17, 0.3, k)), arm(-3.05, 0.14, -0.9), smooth(0.44, 0.66, k)));
      return { arms: [a, a], ball: 'both', tuck: 0.65 * smooth(0.18, 0.36, k) * legs, legsApart: 0 };
    }
    case 'betweenLegs': {
      // knees up, the ball passed under them right to left, then the left
      // hand takes it up and over
      const under = smooth(0.18, 0.4, k);
      const up = smooth(0.44, 0.66, k);
      const r = off(between(between(g, arm(-0.35, 0.02, -0.25), under), arm(-1.3, 0.5, -0.4), up));
      const l = on(between(between(g, arm(-0.4, 0.02, -0.3), under), arm(-3.15, 0.12, -0.8), up));
      return { arms: [l, r], ball: k < 0.24 ? 'both' : k < 0.42 ? 'right' : 'left', tuck: Math.max(smooth(0.17, 0.32, k) - 0.6 * up, 0) * legs, legsApart: 0.55 * smooth(0.17, 0.34, k) * (1 - up) };
    }
    case 'flip': {
      // tucked through the somersault, and out of it
      const a = on(between(between(g, arm(-1.15, 0.05, -1.8), smooth(0.17, 0.3, k)), arm(-3.05, 0.16, -0.7), smooth(0.5, 0.68, k)));
      return { arms: [a, a], ball: 'both', tuck: smooth(0.18, 0.34, k) * legs, legsApart: 0 };
    }
  }
}

/* --- The legs and the back ------------------------------------------------------------------ */

/** One leg: the hip (− forward), the knee's bend, the ankle (+ the toes pointed) */
export type Leg = { hip: number; knee: number; ankle: number };

/**
 * The rest of the body, `k` of the way through a dunk: off the left foot,
 * planted out ahead and pushed off long behind, the right knee driven up;
 * the heels back and the back arched as the ball's cocked; then folded
 * forward at the waist, the legs swung up under the rim, as it's thrown
 * down. `pitch`: the whole body tipped (+ forward); `nod`: the head (− up).
 */
export function bodyAt(id: DunkId, k: number): { left: Leg; right: Leg; apart: number; back: number; nod: number; pitch: number } {
  const a = armsAt(id, k);
  const t = a.tuck;
  // (with their back to the rim, it's thrown down behind them: arched to it, looking up at it)
  const rev = DUNKS[id].spin % 1 !== 0;
  const left = {
    hip: mix(track(k, 0, -0.55, LIFT, 0.08, 0.2, 0.34, 0.42, 0.12, COCKED, 0.3, CONTACT + 0.02, rev ? 0.2 : -0.62, 1, -0.22), -1.35, t),
    knee: mix(track(k, 0, 0.4, 0.07, 0.72, 0.19, 0.08, 0.42, 0.75, COCKED, 1.3, CONTACT + 0.02, 0.7, 1, 0.4), 2.0, t),
    ankle: track(k, 0, 0.05, 0.08, -0.4, 0.2, 0.7, 0.45, 0.45, 1, 0.35),
  };
  const right = {
    hip: mix(track(k, 0, 0.45, 0.2, -1.3, 0.4, -1.1, COCKED, -0.15, CONTACT + 0.02, rev ? 0.05 : -0.85, 1, -0.38), -1.2, t),
    knee: mix(track(k, 0, 1.0, 0.1, 1.55, 0.2, 1.75, 0.4, 1.5, COCKED, 1.45, CONTACT + 0.02, 0.85, 1, 0.5), 2.0, t),
    ankle: track(k, 0, 0.3, 0.2, 0.15, 0.6, 0.45, 1, 0.35),
  };
  return {
    left,
    right,
    apart: a.legsApart,
    back: track(k, 0, 0.26, 0.09, 0.34, 0.22, 0.04, 0.45, -0.06, COCKED, -0.24, CONTACT, rev ? -0.2 : 0.28, 1, rev ? 0 : 0.06),
    nod: track(k, 0, -0.15, 0.2, -0.32, COCKED, -0.42, CONTACT, rev ? -0.45 : 0.02, 1, -0.12),
    pitch: track(k, 0, 0.04, LIFT, 0.1, 0.3, 0.02, COCKED, -0.1, CONTACT, rev ? -0.1 : 0.04, 1, rev ? 0.06 : -0.12),
  };
}

/** Arms straight up, hands on the rim */
export const HANG_ARMS: [Arm, Arm] = [arm(-3.08, 0.16, -0.05), arm(-3.08, 0.16, -0.05)];

/** The arms coming down off the rim after, `up` metres of the way down still to go: held up clear
    of the net till they're under it, then down and out for the landing */
export function offRim(a: Arm, up: number): Arm {
  // (a windmill's has been right round: down the front, not back the way it came)
  const rx = a.rx > 1 ? a.rx - Math.PI * 2 : a.rx;
  return between(arm(-0.55, 0.5, -0.75), { ...a, rx }, smooth(0, 1.2, up));
}
