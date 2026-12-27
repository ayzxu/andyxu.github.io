/* contestDunk — one go at a dunk in the contest, from the first step of the
   run to the ball bouncing away after. It's all worked out from the clock:
   say when they went up and what went wrong, if anything did, and any
   moment of it can be asked for, as many times as there are cameras to
   show it again from. Yours and the other dunkers' alike.

   The run's straight at the rim, from out by halfway. The last stride
   starts at the mark (`mark`, metres from the rim) if they've judged it
   right; from there it's dunks.ts's own flight, only higher and longer,
   and high enough for the feet to clear what's in the way. The ball comes
   in dribbled, or it's thrown down, or off the glass, or dropped by a
   drone, or held up out of a sunroof, to be met on the way up.

   In the hall's frame (`Hall`): s across, to the right as you face the rim,
   and d out from under it; y's up from the floor. THREE is only for the
   sums (dunkRig.ts). */

import type { ArenaFlight, ArenaPose } from './arena';
import { HANG_REACH, HOOK_REACH } from './arena';
import { CONTACT, DUNKS, LIFT, dunkAt, dunkFlight } from './dunks';
import { gripsAt, moveOf } from './dunkMoves';
import { dunkBall, hooked, inAir, SECOND, type InAir } from './dunkRig';
import { propOf, type Plan, type Prop } from './contestJudge';
import { cadenceAt } from './gait';

/* --- The hall --------------------------------------------------------------------------------- */

export type Hall = { x: number; y: number; z: number; /** out from the rim */ nx: number; nz: number };
export const RIM = 3.05;
export const atHall = (h: Hall, s: number, d: number): [number, number] => [h.x + h.nx * d + h.nz * s, h.z + h.nz * d - h.nx * s];
export const inHall = (h: Hall, x: number, z: number): [number, number] => {
  const dx = x - h.x;
  const dz = z - h.z;
  return [dx * h.nz - dz * h.nx, dx * h.nx + dz * h.nz];
};
/** The heading (forward is −sin, −cos) that looks along (s, d) */
export const headingIn = (h: Hall, s: number, d: number) => Math.atan2(-(h.nx * d + h.nz * s), -(h.nz * d - h.nx * s));

/* --- The run ------------------------------------------------------------------------------------- */

/** flat out (m/s), and how soon (s) */
const PACE = 7.6;
const SOON = 0.42;
/** how long a run it is, up to the mark (m) */
const RUN = 8.6;
/** the pull down on them in the air: less than the rest of the world's. It's that sort of night */
const FLOAT = 12.5;
const G = 9.81;
const R = 0.12;
/** the timing of the slam itself, on dunks.ts's clock: a moment before it's down */
export const SLAM = 0.735;
/** where it's caught, when it's been thrown or bounced up (`k`) */
const CATCH = 0.2;

export type Lost = { k: number; how: 'slip' | 'rim' | 'short' | 'clip' };
export type Attempt = {
  plan: Plan;
  hall: Hall;
  rim: [number, number, number];
  /** from the rim out along the run */
  ax: number;
  az: number;
  /** how big they are (1: 1.76 m) */
  size: number;
  /** the run starts this far out, and the last stride at the mark, if it's right (m) */
  from: number;
  mark: number;
  /** how far over the height it goes down at the top of the jump is (m) */
  over: number;
  /** if it all goes right: the flight, and when it starts */
  ideal: ArenaFlight;
  due: number;
  /** as it was: when they went up (s into the run; null: not yet), how early (+, m), and the flight */
  off: number | null;
  early: number;
  flight: ArenaFlight | null;
  /** what went wrong with the ball, and when */
  lost: Lost | null;
  /** hanging on the rim after (s) */
  hang: number;
  /** which way it squirts off, if it does */
  way: 1 | -1;
  /** the ball's bounce as they set off (in whole bounces), and how many a second from there: in the hand as it's picked up */
  bounced: number;
  beat: number;
  /** real seconds between one press and the next, at the least */
  gap: number;
};

/** Where the middle of what's jumped over is, out from the rim: far enough to
    land the other side of it (and the taller it is, the further: they've to
    be over it before they start down to the rim) */
export const propAt = (p: Prop) => 0.92 + p.half + Math.max(0, p.high - 1.25) * 0.75;
/** which way they come in from: off to the right, or nearly straight at it if it's something wide */
function angleOf(p: Plan): number {
  const prop = propOf(p.prop);
  if (prop.half > 0.7) return 0.1;
  if (p.dunk === 'freeThrow') return 0;
  if (p.prop !== 'none') return 0.26;
  return DUNKS[p.dunk].spin % 1 ? 0.72 : 0.44;
}

function flightFrom(a: Pick<Attempt, 'plan' | 'rim' | 'ax' | 'az' | 'size'>, d: number, speed: number, over: number): ArenaFlight {
  const [x, y, z] = [a.rim[0] + a.ax * d, a.rim[1] - RIM, a.rim[2] + a.az * d];
  const style = DUNKS[a.plan.dunk];
  return { ...dunkFlight(style, x, y, z, a.rim, a.ax, a.az, speed, true, a.size, { over, g: FLOAT }), spin: style.spin, face: Math.atan2(a.ax, a.az) };
}
/** how far out they are, and how high, in a flight */
const outAt = (a: Pick<Attempt, 'rim' | 'ax' | 'az'>, f: ArenaFlight, t: number): [number, number] => {
  const [x, y, z] = dunkAt(f, f.dunk!, t);
  return [(x - a.rim[0]) * a.ax + (z - a.rim[2]) * a.az, y - (a.rim[1] - RIM)];
};
/** how far clear of it the feet are, at the closest (m; the knees are up) */
export function clearance(a: Pick<Attempt, 'rim' | 'ax' | 'az' | 'plan'>, f: ArenaFlight): number {
  const p = propOf(a.plan.prop);
  if (!p.half) return 9;
  const at = propAt(p);
  let low = 9;
  for (let t = 0; t <= f.T; t += f.T / 120) {
    const [d, y] = outAt(a, f, t);
    if (Math.abs(d - at) < p.half + 0.06) low = Math.min(low, y - (p.high - 0.22));
  }
  return low;
}

/** A go at it, set up: where they start, where they should go up, and how high that has to be */
export function attempt(plan: Plan, hall: Hall, size = 1, way: 1 | -1 = 1): Attempt {
  const angle = angleOf(plan);
  const [ax, az] = [hall.nx * Math.cos(angle) + hall.nz * Math.sin(angle), hall.nz * Math.cos(angle) - hall.nx * Math.sin(angle)];
  const rim: Attempt['rim'] = [hall.x, hall.y + RIM, hall.z];
  const a = { plan, hall, rim, ax, az, size };
  const prop = propOf(plan.prop);
  const least = 0.28 + DUNKS[plan.dunk].lift * 0.42;
  let mark = plan.dunk === 'freeThrow' ? 5.35 : 3.7 + DUNKS[plan.dunk].lift * 0.6;
  let over = least;
  if (prop.half) {
    // (the lowest jump that clears it, and from where)
    const far = propAt(prop) + prop.half;
    let best = Infinity;
    for (let d = Math.max(mark, far + 1.2); d <= far + 3.7; d += 0.15)
      for (let o = least; o < 1.7; o += 0.06) {
        if (clearance(a, flightFrom(a, d, PACE, o)) < 0.05) continue;
        const cost = o + d * 0.06;
        if (cost < best) {
          best = cost;
          mark = d;
          over = o;
        }
        break;
      }
  }
  const from = Math.min(14, mark + RUN);
  const made: Attempt = { ...a, from, mark, over, ideal: null as unknown as ArenaFlight, due: 0, off: null, early: 0, flight: null, lost: null, hang: 0, way, bounced: 0, beat: 0, gap: GAP };
  // (sets the bounce going, from a standing start)
  setOff(made, 0);
  made.due = whenAt(made, mark);
  made.ideal = flightFrom(a, mark, runAt(made, made.due)[1], over);
  made.beat = beatFrom(made);
  return made;
}
/** They're off, the ball `bounced` bounces into its dribble: from there it's in the hand again just as it's wanted */
export function setOff(a: Attempt, bounced: number) {
  a.bounced = bounced;
  a.beat = beatFrom(a);
}
function beatFrom(a: Attempt): number {
  if (!a.ideal) return DRIBBLE;
  const t = Math.max(0.3, pickedUp(a));
  return (Math.max(1, Math.round(a.bounced + DRIBBLE * t)) - a.bounced) / t;
}

/** The run, `t` seconds in: how far out they've got to, and how fast */
export function runAt(a: Attempt, t: number): [number, number] {
  if (t <= 0) return [a.from, 0];
  const e = Math.exp(-t / SOON);
  return [a.from - PACE * (t - SOON * (1 - e)), PACE * (1 - e)];
}
/** when they're `d` out */
function whenAt(a: Attempt, d: number): number {
  let [lo, hi] = [0, 6];
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (runAt(a, m)[0] > d) lo = m;
    else hi = m;
  }
  return lo;
}

/** No nearer than this to the rim before they've gone up (m): or to what's in the way */
export const lastChance = (a: Attempt) => {
  const p = propOf(a.plan.prop);
  return p.half ? propAt(p) + p.half + 0.62 : 1.9;
};
/** How far from the mark is still fine; and how much further is still possible (m) */
export const GOOD = 0.5;
export const REACH = 1.05;

/** Where the legs are in their stride, `t` seconds in (radians: runner.ts's phase): so the left foot's just coming down as they get to the mark */
export function stridingAt(a: Attempt, t: number): number {
  const n = Math.max(1, Math.ceil(Math.abs(a.due - t) / 0.025));
  const h = (a.due - t) / n;
  let turns = 0;
  for (let i = 0; i < n; i++) turns += h * cadenceAt(runAt(a, t + (i + 0.5) * h)[1]);
  const p = Math.PI / 2 - turns * Math.PI * 2;
  return ((p % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
}

/** The foot they go up off (the left), stuck to the floor while they do: where its ankle is, and how much it's held there */
export function plantAt(a: Attempt, t: number): { at: P3; w: number } | null {
  if (a.off === null || !a.flight) return null;
  const f = a.flight;
  const u = (t - a.off) / (f.T * LIFT);
  if (u < 0 || u > 1) return null;
  const [x, , z] = dunkAt(f, f.dunk!, f.T * LIFT * 0.5);
  // (a little to their left of the way they're going; up on the toes at the end of it)
  const side = 0.07;
  const up = ease01((u - 0.45) / 0.5);
  return { at: [x - a.az * side - a.ax * 0.06 * up, a.rim[1] - RIM + 0.09 + 0.11 * up, z + a.ax * side - a.az * 0.06 * up], w: ease01(u / 0.22) * (1 - ease01((u - 0.72) / 0.28)) };
}
const ease01 = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};

/** Up they go, `t` seconds in */
export function goUp(a: Attempt, t: number) {
  const [d, v] = runAt(a, t);
  a.off = t;
  a.early = d - a.mark;
  // (from too far out they come up short of it, whatever they do in the air)
  // (from further off there's less left of it by the time they get there; from right under it they've to go up the more)
  const over = a.over - Math.max(0, a.early - 0.35) * 0.5 + Math.max(0, -a.early) * 0.12;
  a.flight = flightFrom(a, d, Math.max(3, v), Math.max(0.12, over));
}
/** …and if that's not over what's in the way: when they catch it (`k`; −1: they clear it) */
export function catches(a: Attempt): number {
  const p = propOf(a.plan.prop);
  if (!p.half || !a.flight) return -1;
  const at = propAt(p);
  for (let k = LIFT; k < CONTACT; k += 0.01) {
    const [d, y] = outAt(a, a.flight, k * a.flight.T);
    if (Math.abs(d - at) < p.half && y < p.high - 0.22 - BRUSH) return k;
  }
  return -1;
}
/** a foot brushing it's nothing (m) */
const BRUSH = 0.06;

/* --- What there is to get right -------------------------------------------------------------------- */

export type Dir = 'up' | 'down' | 'left' | 'right';
export type Beat = { /** seconds into the run */ at: number; word: string; kind: 'jump' | 'trick' | 'slam'; /** which way to press, for a trick */ dir: Dir | null };
/** Which way each part of a dunk is pressed: the way it goes, near enough, so a windmill's down and
    round, and a spin's a quarter of the way round the arrows for each half turn */
const WAYS: Record<string, Dir> = {
  'Cock it back': 'up', Turn: 'right', 'Down to the hip': 'down', 'And round': 'right', Down: 'down', '180': 'right', '360': 'down', '540': 'left', '720': 'up',
  Over: 'up', 'Out of it': 'down', 'Through the legs': 'down', 'Hold it up': 'up', 'Down the back': 'down', Up: 'up', 'Cover your eyes': 'left', Round: 'right', 'Hang there': 'up',
  Clutch: 'down', Windmill: 'left', Spin: 'right', Cradle: 'down', Reach: 'up', Outside: 'right', 'In and through': 'left', Backwards: 'left', 'All the way round': 'right',
  'Under one': 'down', 'Under the other': 'down', 'Knees up': 'up', 'Under both': 'down', 'Behind the back': 'left', 'Lose it': 'left', 'Find it': 'right', 'Behind you': 'down',
  'Bend over it': 'up', Higher: 'up', 'And again': 'down', Back: 'down', 'And over': 'up', Sideways: 'left', Twist: 'right', 'Keep flying': 'up', Fly: 'up', 'Go and get it': 'up',
  'Catch it': 'down', 'Both up': 'up',
};
export const wayOf = (word: string): Dir => WAYS[word] ?? 'up';
/** When each of a dunk's presses is (`k`): as it happens, near enough, but evened out some, so there's a rhythm to it and it needn't be slowed down for the closest two */
function pressesOf(a: Attempt): number[] {
  const ks = moveOf(a.plan.dunk).beats.map((b) => b[0]);
  const n = ks.length;
  return ks.map((k, i) => k + (FIRST + ((SLAM - FIRST) * (i + 1)) / (n + 1) - k) * (n > 1 ? 0.75 : 0.15));
}
/** (from a moment after the jump) */
const FIRST = 0.06;
/** The take-off, each part of it, and the slam */
export function beatsOf(a: Attempt): Beat[] {
  const off = a.off ?? a.due;
  const T = (a.flight ?? a.ideal).T;
  const m = moveOf(a.plan.dunk);
  return [{ at: a.off ?? a.due, word: 'Jump', kind: 'jump', dir: null }, ...pressesOf(a).map((k, i) => [k, m.beats[i][1]] as const).map(([k, word]) => ({ at: off + k * T, word, kind: 'trick' as const, dir: wayOf(word) })), { at: off + SLAM * T, word: 'SLAM', kind: 'slam', dir: null }];
}

/** real seconds between one press and the next, unless it's said */
export const GAP = 0.38;
/** How fast the world goes at a moment of it: as it is, on the run; in the
    air, only as slow as it takes for the presses to be `gap` apart, and one
    speed all the way; and as it goes down it all but stops, for a blink */
export function rateAt(a: Attempt, t: number): number {
  const mixed = (x: number, y: number, k: number) => x + (y - x) * ease01(k);
  const off = a.off ?? a.due;
  if (t < off) return 1;
  const T = (a.flight ?? a.ideal).T;
  const air = airRate(a);
  const down = off + T * CONTACT;
  if (t < down) return mixed(1, air, (t - off) / (0.11 * T));
  if (a.lost) return mixed(air, 1, (t - down) / 0.2);
  if (t < down + STOPPED) return 0.13;
  return mixed(0.42, 1, (t - down - STOPPED) / 0.24);
}
/** how much of the world's time the blink takes (s: about a tenth of a second to look at) */
const STOPPED = 0.012;
function airRate(a: Attempt): number {
  const T = (a.flight ?? a.ideal).T;
  const ks = [FIRST, ...pressesOf(a), SLAM];
  let gap = 1;
  for (let i = 1; i < ks.length; i++) gap = Math.min(gap, ks[i] - ks[i - 1]);
  return Math.max(0.24, Math.min(0.86, (gap * T) / a.gap));
}
/** Real seconds between two moments of it (− if it's gone by) */
export function realBetween(a: Attempt, from: number, to: number): number {
  const n = Math.max(1, Math.ceil(Math.abs(to - from) / 0.02));
  const h = (to - from) / n;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += h / rateAt(a, from + (i + 0.5) * h);
  return sum;
}

/* --- Any moment of it ------------------------------------------------------------------------------- */

export type Moment = {
  x: number;
  y: number;
  z: number;
  facing: number;
  speed: number;
  air: boolean;
  pose: ArenaPose;
  poseT: number;
  /** in the air: the flight, with how far into it */
  flight: ArenaFlight | null;
  /** nothing in their hands any more, and they were meant to have */
  lost: boolean;
  /** the ball in its bounce, on the run (0 the floor … 1 the hand) */
  bounce: number;
  /** on the ground again: how long (s; −1: not yet) */
  down: number;
  /** where the legs are in the stride, if it's kept in step with something (radians) */
  stride: number | null;
};

/** When the ball goes through (or would have) */
export const slamTime = (a: Attempt) => (a.off ?? a.due) + (a.flight ?? a.ideal).T * CONTACT;

/** How it comes down: when they've dropped to the length of their arms and hang (−1: not at all), and when they land */
function descent(a: Attempt): { hang: number; drop: number; high: number; land: number } {
  const f = a.flight!;
  const w = f.dunk!;
  const floor = a.rim[1] - RIM;
  const off = a.off!;
  if (a.hang > 0 && !a.lost) {
    const high = a.rim[1] - (hooked(a.plan.dunk) ? HOOK_REACH : HANG_REACH) * a.size;
    // (or at once, if they're no higher than that already)
    const t = Math.max(f.T * (CONTACT + 0.03), w.top + Math.sqrt(Math.max(0, (2 * (w.high - high)) / FLOAT)));
    const drop = off + t + a.hang;
    return { hang: off + t, drop, high, land: drop + Math.sqrt((2 * (high - floor)) / G) };
  }
  return { hang: -1, drop: -1, high: 0, land: off + w.top + Math.sqrt((2 * (w.high - floor)) / FLOAT) };
}
export const landTime = (a: Attempt) => (a.flight ? descent(a).land : Infinity);

/** two bounces a second and a bit, on the run; in the hand at the end of it */
const DRIBBLE = 2.35;
/** pulled in to the chest this long before they go up (s) */
const PICK_UP = 0.3;

/** When it leaves their hands, to be met in the air (Infinity: it doesn't) */
function thrownAt(a: Attempt): number {
  if (propOf(a.plan.prop).gives || a.plan.feed === 'drone') return -1;
  return a.plan.feed === 'bounce' ? a.due - 0.95 : a.plan.feed === 'glass' ? a.due - 0.85 : Infinity;
}

/** and when they've got it in both hands, to throw it or to go up with */
const pickedUp = (a: Attempt) => Math.min(a.due, thrownAt(a)) - PICK_UP;

export function momentAt(a: Attempt, t: number): Moment {
  const floor = a.rim[1] - RIM;
  const facing = Math.atan2(a.ax, a.az);
  const base: Moment = { x: 0, y: floor, z: 0, facing, speed: 0, air: false, pose: 'none', poseT: t, flight: null, lost: false, bounce: 1, down: -1, stride: null };
  const put = (d: number) => {
    base.x = a.rim[0] + a.ax * d;
    base.z = a.rim[2] + a.az * d;
  };
  if (a.off === null || t < a.off) {
    const [d, v] = runAt(a, t);
    const last = lastChance(a);
    put(Math.max(d, last));
    base.speed = d < last ? 0 : v;
    const has = t < thrownAt(a);
    if (t > 0) base.stride = stridingAt(a, t);
    if (moveOf(a.plan.dunk).second) base.pose = 'hold';
    else if (has) {
      base.pose = t > pickedUp(a) ? 'hold' : 'dribble';
      base.bounce = Math.abs(Math.cos(Math.PI * (a.bounced + a.beat * Math.max(0, t))));
    }
    return base;
  }
  const f = a.flight!;
  const u = t - a.off;
  const { hang, drop, high, land } = descent(a);
  const fd = f.dunk!;
  const landed = () => {
    const [x, , z] = dunkAt(f, fd, f.T);
    base.x = x;
    base.z = z;
    // (a half turn lands you facing out)
    base.facing = facing + (f.spin % 1) * Math.PI * 2;
  };
  base.lost = !!a.lost && u >= a.lost.k * f.T;
  if (t >= land) {
    landed();
    base.down = t - land;
    base.pose = 'landed';
    base.poseT = t - land;
    return base;
  }
  base.air = u > f.T * LIFT;
  base.pose = 'dunk';
  if (hang > 0 && t >= hang) {
    const x = a.rim[0] + a.ax * 0.44;
    const z = a.rim[2] + a.az * 0.44;
    if (t < drop) {
      // (taken up by the arms, from where they'd got to)
      const [fx, fy, fz] = dunkAt(f, fd, hang - a.off);
      const e = Math.min(1, (t - hang) / 0.16);
      const w = e * e * (3 - 2 * e);
      base.x = fx + (x - fx) * w;
      base.y = fy + (high - fy) * w;
      base.z = fz + (z - fz) * w;
      base.pose = 'hang';
      base.poseT = t - hang;
      base.flight = { x0: base.x, y0: base.y, z0: base.z, x1: base.x, y1: base.y, z1: base.z, peak: 0, t: t - hang, T: a.hang, spin: 0, flip: 0, face: facing, turned: f.spin, hang: true, of: a, dunk: { ...fd, hold: true } };
      return base;
    }
    landed();
    base.x = x;
    base.z = z;
    base.y = high - 0.5 * G * (t - drop) ** 2;
    base.pose = 'dunk';
    return base;
  }
  if (u < f.T) {
    const [x, y, z] = dunkAt(f, fd, u);
    base.x = x;
    base.y = y + pushed(f, u);
    base.z = z;
    base.flight = { ...f, of: f, t: u, dunk: hang > 0 ? { ...fd, hold: true } : fd };
    base.speed = u < f.T * LIFT ? fd.v0 : 0;
    return base;
  }
  // off the end of it, and on down
  landed();
  base.y = Math.max(floor, fd.high - 0.5 * FLOAT * (u - fd.top) ** 2);
  return base;
}

/* --- And after ------------------------------------------------------------------------------------------- */

/** How long they're over it before they stop, and stand there (s) */
export const WALKED = 1.75;
/**
 * Down again, `t` seconds on: sunk into it, then round and off along the end
 * line toward the judges, and there they stop and look out at everybody
 * (what's been jumped is still in the lane). `glad`: with a spring in it, or not.
 */
export function walkOff(a: Attempt, t: number, glad: boolean): { x: number; z: number; facing: number; speed: number } {
  const l = momentAt(a, landTime(a) + 1e-4);
  const from = l.facing;
  const along = headingIn(a.hall, 1, -0.14);
  // (with something big there, out past the end of it)
  const p = propOf(a.plan.prop);
  const wide = p.broad > 1.2 || p.half > 0.5;
  const out = wide ? headingIn(a.hall, 0.94, 0.34) : headingIn(a.hall, 0.62, 0.78);
  const turn = (x: number, y: number, k: number) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * ease01(k);
  const [go, top, stop] = glad ? [0.34, wide ? 3 : 2.5, WALKED] : [0.62, wide ? 2.2 : 1.35, WALKED + 0.35];
  // (stepping round as they go, not spun on the spot)
  const way = (u: number) => turn(turn(from, along, (u - go) / (wide ? 0.45 : 0.75)), out, (u - stop + (wide ? 0.25 : 0.6)) / 0.7);
  const pace = (u: number) => top * ease01((u - go + (wide ? -0.1 : 0.14)) / 0.42) * (1 - ease01((u - stop + 0.45) / 0.45));
  let { x, z } = l;
  const end = Math.min(t, stop);
  const n = Math.ceil(end / 0.02);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) * end) / n;
    const v = (pace(u) * end) / n;
    x -= Math.sin(way(u)) * v;
    z -= Math.cos(way(u)) * v;
  }
  return { x, z, facing: way(t), speed: pace(t) };
}

/* --- The ball ------------------------------------------------------------------------------------------ */

/** They push off: already on the way up as the foot's still going down through the floor, not still and then flying
    (m, over dunks.ts's own way there; for a moment either side of leaving it) */
function pushed(f: ArenaFlight, t: number): number {
  const w = f.dunk!;
  const at = f.T * LIFT;
  const u = t - at;
  if (Math.abs(u) >= PUSH) return 0;
  const g = w.g ?? FLOAT;
  const v = g * (w.top - at);
  const soft = (v * (u + PUSH) ** 2) / (4 * PUSH);
  return Math.max(0, soft - (u > 0 ? v * u : 0));
}
/** how long before, and after (s) */
const PUSH = 0.06;

type P3 = [number, number, number];
const mix = (p: P3, q: P3, u: number): P3 => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
/** thrown from one place to another in `T` seconds, `u` of the way */
const arc = (p: P3, q: P3, u: number, T: number): P3 => {
  const o = mix(p, q, u);
  o[1] += 0.5 * G * T * T * u * (1 - u);
  return o;
};
/** let go of, and bouncing about, `t` seconds on */
export function loose(from: P3, v: P3, floor: number, t: number, give = 0.72): P3 {
  let [x, y, z] = from;
  let [vx, vy, vz] = v;
  for (let i = 0; i < 9 && t > 0; i++) {
    const h = Math.max(0, y - floor - R);
    const hit = (vy + Math.sqrt(vy * vy + 2 * G * h)) / G;
    const dt = Math.min(t, hit);
    x += vx * dt;
    z += vz * dt;
    y += vy * dt - 0.5 * G * dt * dt;
    vy -= G * dt;
    t -= dt;
    if (dt === hit) {
      y = floor + R;
      vy = vy < -0.6 ? -vy * give : 0;
      vx *= 0.82;
      vz *= 0.82;
      if (!vy) break;
    }
  }
  // (and rolling, slower and slower)
  if (t > 0) {
    const roll = (1 - Math.exp(-t * 0.7)) / 0.7;
    x += vx * roll;
    z += vz * roll;
  }
  return [x, y, z];
}

/** where a flight has them, for the ball to go by */
const place = (a: Attempt, f: ArenaFlight) => (k: number): InAir => {
  const [x, y, z] = dunkAt(f, f.dunk!, k * f.T);
  return inAir(f, k * f.T, x, y + pushed(f, k * f.T), z, f.face, a.size);
};
function inHands(a: Attempt, f: ArenaFlight, k: number, second = false): P3 {
  const p = { x: 0, y: 0, z: 0 };
  const at = place(a, f);
  dunkBall(a.plan.dunk, at(k), { rim: a.rim, ax: a.ax, az: a.az }, at, p, second);
  return [p.x, p.y, p.z];
}

/** Where someone holding it up for them has it: over the near edge of what's jumped */
export function heldUpAt(a: Attempt): P3 {
  const p = propOf(a.plan.prop);
  const d = propAt(p) + 0.3;
  return [a.rim[0] + a.ax * d + a.az * 0.42, a.rim[1] - RIM + 2.72, a.rim[2] + a.az * d - a.ax * 0.42];
}
/** and when they get there (`k`) */
function takenAt(a: Attempt, f: ArenaFlight): number {
  const d = propAt(propOf(a.plan.prop)) + 0.3;
  for (let k = LIFT; k < 0.6; k += 0.005) if (outAt(a, f, k * f.T)[0] <= d + 0.15) return k;
  return 0.35;
}

export type BallAt = { at: P3; /** gone through the rim, this long ago (s; −1: not) */ through: number };

/** Where the ball is, `t` seconds in (`second`: the other one, if there's two) */
export function ballAt(a: Attempt, t: number, second = false): BallAt {
  const floor = a.rim[1] - RIM;
  const m = moveOf(a.plan.dunk);
  const two = !!m.second;
  const out = (at: P3, through = -1): BallAt => ({ at, through });
  const f = a.flight ?? a.ideal;
  const off = a.off ?? a.due;
  const gives = propOf(a.plan.prop).gives;
  const now = momentAt(a, t);
  // (ahead of them, and to their right)
  const by = (r: number, up: number, ahead: number): P3 => [now.x - a.ax * ahead + a.az * r, now.y + up * a.size, now.z - a.az * ahead - a.ax * r];

  if (a.flight && t >= off) {
    const k = (t - off) / f.T;
    const last = a.lost ? a.lost.k : CONTACT + (second ? SECOND : 0);
    if (k >= last) {
      const since = t - off - last * f.T;
      const from = inHands(a, f, last, second);
      if (!a.lost) {
        // down through the net, and off across the floor
        // (and well out of the way of whoever's coming down after it: to the far side, away from the cameras)
        const side = second ? 3.0 : 2.5;
        const back = second ? -0.3 : -0.85;
        return out(loose([a.rim[0] + (from[0] - a.rim[0]) * 0.3, a.rim[1] + 0.02, a.rim[2] + (from[2] - a.rim[2]) * 0.3], [a.ax * back + a.az * side, -4.4, a.az * back - a.ax * side], floor, since, 0.6), since);
      }
      // off the iron, or out of their hands on the way
      const w = a.way;
      const v: P3 =
        a.lost.how === 'slip' || a.lost.how === 'clip'
          ? [-a.ax * 2.2 + a.az * 1.3 * w, 1.4, -a.az * 2.2 - a.ax * 1.3 * w]
          : a.lost.how === 'rim'
            ? [a.ax * 2.4 + a.az * 1.5 * w, 4.6, a.az * 2.4 - a.ax * 1.5 * w]
            : [a.ax * 3.1 + a.az * 0.8 * w, 1.7, a.az * 3.1 - a.ax * 0.8 * w];
      return out(loose(a.lost.how === 'slip' || a.lost.how === 'clip' ? from : [a.rim[0] + a.ax * 0.24, a.rim[1] + 0.14, a.rim[2] + a.az * 0.24], v, floor, since));
    }
    const caught = gives ? takenAt(a, f) : a.plan.feed === 'dribble' ? -1 : CATCH;
    if (k >= caught + (gives ? 0.08 : 0)) return out(inHands(a, f, k, second));
    if (gives) return k < caught ? out(heldUpAt(a)) : out(mix(heldUpAt(a), inHands(a, f, k), (k - caught) / 0.08));
  } else if (gives) return out(heldUpAt(a));

  /* on its way to them */
  const throwT = thrownAt(a);
  if (t >= throwT) {
    const meetAt = off + CATCH * f.T;
    // (where they'll be, if it goes to plan; and where they will, once they've gone up)
    const plan = inHands(a, a.ideal, CATCH);
    const real = a.flight ? inHands(a, a.flight, CATCH) : plan;
    const late = a.flight ? Math.max(0, Math.min(1, (t - off) / (meetAt - off))) : 0;
    const meet = a.due + CATCH * a.ideal.T;
    const fix = (p: P3): P3 => mix(p, [p[0] + real[0] - plan[0], p[1] + real[1] - plan[1], p[2] + real[2] - plan[2]], late);
    const clock = a.flight ? t + (meet - meetAt) * late : t;
    const along = (d: number, up: number, side = 0): P3 => [a.rim[0] + a.ax * d + a.az * side, floor + up, a.rim[2] + a.az * d - a.ax * side];
    if (a.plan.feed === 'drone') {
      // let go of up in the lights, one bounce, and there
      const fall = 1.0;
      const rise = 0.56;
      const from = along(a.mark - 0.35, R + 0.5 * G * fall * fall);
      const down = along(a.mark - 0.35, R);
      const go = meet - fall - rise;
      if (clock < go) return out(from);
      if (clock < go + fall) return out(arc(from, down, (clock - go) / fall, fall));
      return out(fix(arc(down, plan, Math.min(1, (clock - go - fall) / rise), rise)));
    }
    const [d0] = runAt(a, throwT);
    if (a.plan.feed === 'bounce') {
      const from = along(d0 - 0.38, 1.05 * a.size);
      const spot = along(d0 - 2.1, R);
      const hit = 0.2;
      if (clock < throwT + hit) return out(mix(from, spot, (clock - throwT) / hit));
      const T = meet - throwT - hit;
      return out(fix(arc(spot, plan, Math.min(1, (clock - throwT - hit) / T), T)));
    }
    const from = along(d0 - 0.38, 1.05 * a.size);
    const glass: P3 = [a.rim[0] - a.ax * 0.24, a.rim[1] + 0.85, a.rim[2] - a.az * 0.24];
    const T = (meet - throwT) * 0.52;
    if (clock < throwT + T) return out(arc(from, glass, (clock - throwT) / T, T));
    const back = meet - throwT - T;
    return out(fix(arc(glass, plan, Math.min(1, (clock - throwT - T) / back), back)));
  }

  /* theirs, on the run */
  if (two) return out(by(second ? -0.24 : 0.24, 0.95, 0.32));
  // (down a little with the knees, on the last step: dunkMoves.ts has it from there)
  const chest = by(0, 1.05 - 0.1 * ease01((t - off + 0.16) / 0.16), 0.38);
  const bounced = by(0.26, (R + now.bounce * (0.86 - R)) / a.size, 0.55);
  return out(mix(bounced, chest, ease01((t - pickedUp(a)) / (PICK_UP * 0.7))));
}

/** How much each hand is on it, before the dunk's own arms take over: reaching up to meet one that's on its way (left, right) */
export function reaching(a: Attempt, t: number): [number, number] {
  if (!a.flight || a.off === null || a.lost) return [0, 0];
  const f = a.flight;
  const k = (t - a.off) / f.T;
  const gives = propOf(a.plan.prop).gives;
  if (!gives && a.plan.feed === 'dribble') return [1, 1];
  const c = gives ? takenAt(a, f) : CATCH;
  const w = Math.max(0, Math.min(1, (k - (c - 0.1)) / 0.09));
  const m = moveOf(a.plan.dunk);
  const g = gripsAt(m.ball, Math.max(k, c));
  return [w * g[0], w * g[1]];
}
