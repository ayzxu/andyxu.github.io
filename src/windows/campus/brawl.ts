/* brawl — with no snow to throw, a click's a punch. Click again and it's the
   other fist, and a third time, quickly, and it's a kick that sends whoever's
   in front of you flying.

   It's put together the way a fighting game does it. A blow has a moment it
   can land in, and a moment after which the next one can cut in, so three
   clicks run into each other and one's only a jab. A click a little early is
   kept till then. You step in as you swing, toward whoever you're looking at,
   so it reaches them. And as it lands the two of you slow right down for a few
   hundredths of a second, and come out of it again: that's what makes it
   feel like it hit something. (Slow, and not stopped: a stop's a jolt.)

   Holding toward them, the third's a kick that goes round and round on its way
   at them, and holding away it's a sweep round everyone's ankles; and Jump,
   instead, is a fist going up with you after it, and them with the both of
   you. Up there it goes by which way you're holding, the way it does in Smash
   (aerial, below), and each one that lands holds the two of you up a bit
   longer, for the next. This has the timing, who it hits and what
   becomes of them, and of you, when they hit you back (scrap.ts has them
   doing it); brawlPose.ts is how it looks, BrawlFx.tsx the sparks. */

import type { Blow } from './brawlPose';
import { hurtCar, carAt } from './trafficSim';
import { Act, cryOut, floored, knockPerson, people, punchPerson, type Person } from './crowdSim';
import { shove } from './falls';
import type { PlayerState } from './runner';
import { covers, hitScrap, setOnIt, stepScraps } from './scrap';
import { sfx } from './sfx';
import { solidAt } from './world';

export type { Blow } from './brawlPose';

type Span = [from: number, till: number];
type Moves = {
  /** how far above or below that it still gets them (m) */
  tall?: number;
  /** when it can land, from and till, and again after that if it goes round more than once; how long it goes on; and when the next can cut in (s) */
  hit: Span;
  more?: readonly Span[];
  len: number;
  next: number;
  /** how far from you it gets (m), and how wide: the cosine of the most to either side (−1: all round you) */
  reach: number;
  wide: number;
  /** how high up them it lands (thrown in the air: how high up you), how far you step into it if there's nobody there, the furthest you'll go to reach somebody, and how near you like to be (m) */
  high: number;
  step: number;
  most: number;
  near: number;
  /** how long the step in takes (s: it can land before it's over), and how much of a run you keep up through it */
  in: number;
  keep: number;
  /** how slow it all goes as it lands, and for how long (s) */
  slow: [rate: number, time: number];
  /** what it sends them off at, the last time it lands: away, and up (m/s; − down). (Without it: only rocked back) */
  send?: [number, number];
  /** thrown in the air; out behind you; and up off the ground with it: when, how fast up and on (s, m/s) */
  air?: true;
  behind?: true;
  leap?: [number, number, number];
  /** what it's called, once it's worth calling something */
  name?: string;
};

export const BLOWS: Record<Blow, Moves> = {
  jab: { hit: [0.085, 0.15], len: 0.42, next: 0.21, reach: 1.15, wide: 0.6, high: 1.43, step: 0.16, most: 0.6, near: 0.86, in: 0.2, keep: 0.6, slow: [0.3, 0.035] },
  cross: { hit: [0.15, 0.22], len: 0.55, next: 0.31, reach: 1.2, wide: 0.55, high: 1.42, step: 0.24, most: 0.85, near: 0.88, in: 0.23, keep: 0.5, slow: [0.22, 0.05] },
  kick: { hit: [0.29, 0.38], len: 0.95, next: 0.8, reach: 1.5, wide: 0.3, high: 1.2, step: 0.45, most: 1.5, near: 1.08, in: 0.34, keep: 0.12, slow: [0.1, 0.085], send: [11.5, 7.2], name: 'Roundhouse' },
  // the third of them, holding toward them, and away
  whirl: { hit: [0.2, 0.3], more: [[0.38, 0.48], [0.56, 0.68]], len: 0.95, next: 0.82, reach: 1.45, wide: -1, high: 1.15, step: 0.2, most: 0.5, near: 1, in: 0.14, keep: 0.2, slow: [0.3, 0.04], send: [10.5, 6.6], leap: [0.12, 3.3, 3.4], name: 'Hurricane kick' },
  sweep: { hit: [0.21, 0.45], len: 0.8, next: 0.66, reach: 1.5, wide: -1, high: 0.3, step: 0.1, most: 0.6, near: 0.95, in: 0.16, keep: 0.05, slow: [0.2, 0.06], send: [2.6, 4.2], name: 'Spinning sweep' },
  // and jumping out of the first two: up, and them with you
  rise: { hit: [0.13, 0.26], len: 0.6, next: 0.36, reach: 1.25, wide: 0.1, high: 1.35, step: 0.2, most: 0.9, near: 0.8, in: 0.15, keep: 0, slow: [0.16, 0.06], send: [0.9, 8.6], leap: [0.12, 8, 0.5], name: 'Spinning uppercut' },
  nair: { hit: [0.07, 0.17], more: [[0.27, 0.4]], len: 0.5, next: 0.42, reach: 1.4, wide: -1, high: 0.95, step: 0, most: 0, near: 0.85, in: 0.2, keep: 1, slow: [0.3, 0.035], send: [4.5, 5.6], air: true, name: 'Neutral air' },
  fair: { hit: [0.11, 0.42], len: 0.55, next: 0.46, reach: 1.4, wide: 0.35, high: 1.05, step: 0, most: 0, near: 0.95, in: 0.2, keep: 1, slow: [0.14, 0.07], send: [11, 4.8], air: true, name: 'Forward air' },
  bair: { hit: [0.12, 0.34], len: 0.52, next: 0.42, reach: 1.5, wide: 0.35, high: 1.05, step: 0, most: 0, near: 1, in: 0.2, keep: 1, slow: [0.1, 0.08], send: [13, 4.4], air: true, behind: true, name: 'Back air' },
  uair: { hit: [0.09, 0.26], len: 0.5, next: 0.38, reach: 1.3, wide: -1, high: 1.75, tall: 2.3, step: 0, most: 0, near: 0.35, in: 0.2, keep: 1, slow: [0.2, 0.05], send: [0.6, 8], air: true, name: 'Up air' },
  dair: { hit: [0.13, 0.34], len: 0.5, next: 0.42, reach: 0.95, wide: -1, high: -0.1, step: 0, most: 0, near: 0.05, in: 0.2, keep: 1, slow: [0.12, 0.08], send: [0.8, -13], air: true, name: 'Stomp' },
};
const spans = (m: Moves): readonly Span[] => (m.more ? [m.hit, ...m.more] : [m.hit]);
/** The last moment it can land */
export const lastOf = (blow: Blow) => Math.max(...spans(BLOWS[blow]).map((q) => q[1]));
/** One after another of these, clicked quickly enough */
const COMBO: readonly Blow[] = ['jab', 'cross', 'kick'];
/** Still in it this long after the last one's over (s): the hands are up, and the next click is the next blow */
export const LINK = 0.45;
/** and up for as long as there's somebody squared up to you, more or less */
const WARY = 20;
/** Near enough to be stepped in at (m), and no more than this far off the way you're looking (rad) */
const TARGET = 2.7;
const OFF_LINE = 1.3;
/** How much of the ground's pull there is on you, throwing one in the air, and for a while after one's landed (s) */
const HANG = 0.42;
const FLOAT = 0.55;
/** One landing in the air holds you up (m/s), and them; less, each time, till you're both down */
const LIFT = 3;
const TIRES = 0.86;
/** How much of all that there still is in you, this time up: 1, and less with each that lands */
const left = () => TIRES ** brawl.aloft;
/** How long between one landing and the next is still the same go (s) */
const GOING = 1.5;
/** Hit, you can't do anything about it for this long (s), and nobody hits you again for this long */
const DAZED = 0.26;
const SPARED = 0.24;

export type Hit = { x: number; y: number; z: number; /** which way it went */ dx: number; dz: number; /** 0 a jab … 1 the kick */ power: number; /** off something solid (or their arms), not them */ dull: boolean; /** the first of however many this one's hit */ first: boolean };
/** Somebody just sent off, for the trail behind them */
export type Flying = { w: Person; t: number };

export const brawl = {
  /** one's being thrown now: which, how far into it (s), and how many there have been */
  on: false,
  blow: 'jab' as Blow,
  t: 0,
  n: 0,
  /** which comes next, and how long since the last was over (s) */
  step: 0,
  since: 9,
  /** a click, not dealt with yet; and one kept for when this blow's far enough along */
  asked: false,
  kept: false,
  /** (and it's Jump: up off the ground, and them with you) */
  up: false,
  /** how fast it's all going for you (1 as ever … nearly 0), how slow it's to be, and for how much longer (s) */
  rate: 1,
  slow: 1,
  hold: 0,
  /** which way you're throwing it (as PlayerState.facing), and at whom, and how far you're stepping into it (m) */
  face: 0,
  at: null as Person | null,
  dash: 0,
  /** how fast you're running all the same (m/s): what your legs go by, not the step */
  ran: 0,
  /** how many in a row have landed on someone; and one's been taken on somebody's arms: you've left yourself open, for this much longer (s) */
  landed: 0,
  open: 0,
  /** which time round it is, for one that lands more than once; whether you've left the ground with it; and how much longer you're hanging there (s) */
  round: 0,
  leapt: false,
  float: 0,
  /** how many in a row, this go, the last thing worth a name in it, how many of them you've been off the ground for, and how long since (s) */
  count: 0,
  called: '',
  aloft: 0,
  last: 9,
  /** and how many you've thrown up there since one landed: you don't hang about up there for swinging at nothing */
  idle: 0,
  version: 0,
  /** hit: how long since (s), by what, which way your head went, and which way that pushes you (m/s) */
  hurt: { t: 9, blow: 'jab' as 'jab' | 'cross', side: 1 as 1 | -1, vx: 0, vz: 0 },
  /** blows landed since they were last drawn (BrawlFx.tsx takes them), and whoever's been sent flying */
  hits: [] as Hit[],
  flying: [] as Flying[],
  /** the view gives a little, as it's landed (or you're hit): up, over, and how fast; and in a touch, for a kick (0 … 1) */
  nod: 0,
  nodV: 0,
  tilt: 0,
  tiltV: 0,
  punch: 0,
};
/** Who this blow's hit already; and who's to go, once it's sunk in */
const struck = new Set<Person>();
type Off = { w: Person; vx: number; vz: number; up: number };
const off: Off[] = [];
let thumped = false;

/** A click (or F, or Punch): a blow, or the next one */
export function askBlow() {
  brawl.asked = true;
}

/** Being hit, and not over it */
export const dazed = () => brawl.hurt.t < DAZED;

/** Nothing going on (you're on something, or in the water, or a test's begun) */
export function endBrawl() {
  off.forEach(send);
  off.length = 0;
  Object.assign(brawl, { on: false, t: 0, step: 0, since: 9, asked: false, kept: false, up: false, at: null, landed: 0, open: 0, round: 0, leapt: false, float: 0, aloft: 0, idle: 0, count: 0, last: 9, rate: 1, slow: 1, hold: 0 });
  brawl.hurt.t = 9;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Someone who can be hit: there, near enough up or down, and not off round on the Ferris wheel */
const hittable = (w: Person, y: number) => w.far < 12 && !w.aloft && Math.abs(w.y + w.hop - y) < 1.5;

/** The middle of them, off the ground they're over (m) */
const middle = (w: Person) => w.y + w.hop + (w.limp ? 0.2 : w.kind === 'sit' ? 0.6 : 0.95 * w.look.size);

/** Whoever you'd be throwing it at: the nearest that's more or less that way (`way`, as PlayerState.facing), or the way
    you're looking or facing. In the air, whoever's up there with you first */
function pickOut(s: PlayerState, m: Moves, way: number | null): Person | null {
  let best: Person | null = null;
  let score = Infinity;
  for (const w of people) {
    if (w.far > 12 || w.aloft) continue;
    const up = middle(w) - (s.y + m.high);
    if (m.air ? Math.abs(up) > 2.6 || (floored(w) && w.hop < 0.35) : !hittable(w, s.y) || (floored(w) && w.hop < 0.35)) continue;
    const d = Math.hypot(w.x - s.x, w.z - s.z);
    if (d > (m.air ? AIR_TARGET : TARGET)) continue;
    const to = Math.atan2(-(w.x - s.x), -(w.z - s.z));
    const aside = d < 0.4 || m.wide < 0 ? 0 : way !== null ? Math.abs(wrap(to - way)) : Math.min(Math.abs(wrap(to - s.yaw)), Math.abs(wrap(to - s.facing)) + 0.25);
    if (aside > OFF_LINE) continue;
    // (one that's come at you before one who's only stood there; one you've got in the air before either)
    const k = d + aside * 1.2 + (m.air ? Math.abs(up) * 0.5 : 0) - (w.react === Act.Fight ? 0.7 : 0) - (m.air && w.hop > 0.4 ? 1.5 : 0);
    if (k < score) {
      score = k;
      best = w;
    }
  }
  return best;
}
const AIR_TARGET = 3;

/** The way you're holding, as PlayerState.facing, or null: from the keys, or the stick */
function holding(s: PlayerState): number | null {
  const on = (...codes: string[]) => codes.some((c) => s.keys.has(c));
  const fwd = +on('KeyW', 'ArrowUp') - +on('KeyS', 'ArrowDown') - s.joy.y;
  const side = +on('KeyD', 'ArrowRight') - +on('KeyA', 'ArrowLeft') + s.joy.x;
  return Math.hypot(fwd, side) < 0.35 ? null : wrap(s.yaw + Math.atan2(-side, fwd));
}

/** Which it is, in the air: Smash's rules. Nothing held, neutral; toward the way you're facing, or away from it; Jump
    held, up. Somebody right under you's stamped on, and with somebody over you nothing held's up too */
function aerial(s: PlayerState): Blow {
  const way = holding(s);
  let over = false;
  let under = false;
  for (const w of people) {
    if (w.far > 6 || w.aloft || (floored(w) && w.hop < 0.35)) continue;
    const d = Math.hypot(w.x - s.x, w.z - s.z);
    const up = middle(w) - s.y;
    if (d < 1.7 && up > 1.75 && up < 4.5) over = true;
    if (d < 0.75 && up < 0.2 && up > -2.2) under = true;
  }
  if (under && way === null) return 'dair';
  if (over && (way === null || s.keys.has('Space'))) return 'uair';
  if (way !== null) return Math.cos(wrap(way - s.facing)) < -0.3 ? 'bair' : 'fair';
  return s.keys.has('Space') ? 'uair' : 'nair';
}

/** And the third of three, on the ground: round and round on your way at them, down round their ankles if you're
    holding away, or the kick */
function third(s: PlayerState): Blow {
  const way = holding(s);
  if (way === null) return 'kick';
  const k = Math.cos(wrap(way - brawl.face));
  return k > 0.5 ? 'whirl' : k < -0.5 ? 'sweep' : 'kick';
}

function begin(s: PlayerState, blow: Blow) {
  const m = BLOWS[blow];
  const way = m.behind ? s.facing + Math.PI : m.air ? holding(s) : null;
  const at = pickOut(s, m, way);
  Object.assign(brawl, { on: true, blow, t: 0, n: brawl.n + 1, since: 0, kept: false, at, round: 0, leapt: false });
  const to = at ? Math.atan2(-(at.x - s.x), -(at.z - s.z)) : 0;
  const d = at ? Math.hypot(at.x - s.x, at.z - s.z) : 0;
  // (right on top of them there's no telling which way they are)
  brawl.face = !at || d < 0.3 ? (m.behind ? s.facing : (way ?? (m.air ? s.facing : s.yaw))) : m.behind ? to + Math.PI : to;
  brawl.dash = at ? Math.max(-0.12, Math.min(m.most, d - m.near)) : m.step;
  struck.clear();
  thumped = false;
  if (m.air) {
    brawl.idle++;
    reachFor(s, m, at);
  }
  sfx('swing', s.x, s.y + 1.3, s.z, blow === 'jab' ? 0.6 : blow === 'cross' || m.more ? 0.8 : 1.2);
}

/** Thrown in the air: you go to them for it, up or down as well as along, as far as a body could */
function reachFor(s: PlayerState, m: Moves, at: Person | null) {
  const T = (m.hit[0] + m.hit[1]) / 2;
  const [fx, fz] = [-Math.sin(brawl.face), -Math.cos(brawl.face)];
  if (!at) {
    // (nobody there: a bit of go in it, all the same)
    if (m.wide > 0 && !m.behind) {
      const more = Math.max(0, 5 - (fx * s.vx + fz * s.vz));
      s.vx += fx * more;
      s.vz += fz * more;
    }
    if (!s.jet.equipped && brawl.idle < 2) s.vy = Math.max(s.vy, 1.4);
    return;
  }
  const b = at.limp?.doll.bodies[0];
  const [vx, vy, vz] = b ? [b.vx, b.vy, b.vz] : [0, 0, 0];
  const x = at.x + vx * T;
  const z = at.z + vz * T;
  const d = Math.hypot(x - s.x, z - s.z) || 1e-3;
  const aloft = at.hop > 0.4;
  // (up under them; or if they're on the ground, not on top of them)
  const go = Math.max(-3, Math.min(8, (d - (aloft ? m.near : Math.max(m.near, m.send![1] < 0 ? 0 : 0.8))) / T));
  s.vx = ((x - s.x) / d) * go;
  s.vz = ((z - s.z) / d) * go;
  const rise = middle(at) + (aloft ? vy * T - 0.5 * 9.81 * T * T : 0) - (s.y + m.high);
  const fall = 0.5 * G * HANG * T;
  if (aloft) s.vy = Math.max(-7, Math.min(8 * left(), rise / T + fall));
  // (at somebody who's stood there: down to where it'll get them in the head)
  else if (m.send![1] > 0) s.vy = Math.max(-4.5, Math.min(3, (at.y + 1.4 * at.look.size - Math.min(m.high, 1.05) - s.y) / T + fall));
}
/** What you fall at (m/s²: CampusScene.tsx's) */
const G = 20;

/** It's sunk in: off they go */
function send({ w, vx, vz, up }: Off) {
  if (w.limp) shove(w, vx, up, vz);
  else knockPerson(w, vx, vz, true, false, 'kick', up);
  if (up > 0) brawl.flying.push({ w, t: 0 });
  if (brawl.flying.length > 6) brawl.flying.shift();
}

/** Everything slows as it lands */
function slowFor([rate, time]: [number, number]) {
  brawl.slow = Math.min(brawl.hold > 0 ? brawl.slow : 1, rate);
  brawl.hold = Math.max(brawl.hold, time);
}

/** Another one's landed: on with the count, or from one again */
function tally(m: Moves) {
  const b = brawl;
  b.count = b.last < GOING ? b.count + 1 : 1;
  if (b.count === 1) b.called = '';
  if (m.name) b.called = m.name;
  b.last = b.idle = 0;
  b.version++;
  listeners.forEach((f) => f());
}
const listeners = new Set<() => void>();
/** For whoever says how many it's been (BrawlHud.tsx) */
export function subscribeBrawl(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

function land(s: PlayerState, w: Person) {
  const { blow } = brawl;
  const m = BLOWS[blow];
  const fist = blow === 'jab' || blow === 'cross';
  // (one that goes round and round only sends them off the last time)
  const last = brawl.round === (m.more?.length ?? 0);
  const big = !!m.send && last;
  const sign = m.behind ? -1 : 1;
  const fx = -Math.sin(brawl.face) * sign;
  const fz = -Math.cos(brawl.face) * sign;
  struck.add(w);
  const aloft = w.hop > 0.35 || !!w.limp;
  // off the way it was thrown, and a bit the way they were from you (all of it, if it was thrown all round)
  const d = Math.hypot(w.x - s.x, w.z - s.z) || 1;
  const out = m.wide < 0 && d > 0.25 ? 2.4 : 0.6;
  let dx = fx + ((w.x - s.x) / d) * out;
  let dz = fz + ((w.z - s.z) / d) * out;
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  const y = m.air || aloft ? Math.max(w.y + w.hop + 0.2, Math.min(w.y + w.hop + 1.6 * w.look.size, s.y + m.high)) : w.y + w.hop + (w.kind === 'sit' ? 0.75 : m.high * w.look.size);
  const hit: Hit = { x: w.x - dx * 0.2, y, z: w.z - dz * 0.2, dx, dz, power: big ? 1 : blow === 'cross' ? 0.5 : 0.3, dull: false, first: struck.size === 1 };
  brawl.hits.push(hit);
  slowFor(big || !m.send ? m.slow : [0.35, 0.03]);
  if (fist && covers(w)) {
    // off their arms: they saw it coming
    hit.dull = true;
    // (and there's an end to that: back to the start, and a moment before you can)
    Object.assign(brawl, { step: 0, kept: false, open: 0.34 });
    w.scrap!.vx += dx * 0.9;
    w.scrap!.vz += dz * 0.9;
    sfx('bump', w.x, y, w.z, 0.9);
    return;
  }
  tally(m);
  // (up there, it keeps the both of you up, a bit less each time)
  const tired = left();
  if (s.airborne && !s.jet.equipped) {
    brawl.aloft++;
    brawl.float = FLOAT;
    if (blow !== 'rise' && blow !== 'whirl') s.vy = Math.max(s.vy, (blow === 'dair' ? 6 : LIFT) * tired);
  }
  if (big) {
    const [v, up] = m.send!;
    // (however fast you were going, on top)
    const run = Math.max(0, s.vx * dx + s.vz * dz) * 0.4;
    if (!w.limp) punchPerson(w, dx * 0.6, dz * 0.6, 1, 1);
    // (one put down is one put down, however many it took up there)
    hitScrap(w, !aloft);
    // (down onto the ground from on it is only down)
    off.push({ w, vx: dx * (v + (up > 7.5 ? 0 : run)), vz: dz * (v + (up > 7.5 ? 0 : run)), up: up > 0 ? up * (aloft ? tired : 1) : aloft ? up : 1.2 });
    sfx('smash', w.x, y, w.z, 1);
    cryOut(w, 9);
    brawl.nodV += up < 0 ? -1 : 1.1;
    brawl.punch = 1;
  } else if (aloft) {
    // (caught in it, and carried along)
    off.push({ w, vx: s.vx * 0.9 + dx * 0.8, vz: s.vz * 0.9 + dz * 0.8, up: 3.4 * tired });
    sfx('punch', w.x, y, w.z, 0.9);
  } else {
    const v = blow === 'jab' ? 1.3 : blow === 'cross' ? 2.3 : 1.1;
    // (one of theirs is on its way, and it'll take more than that)
    const trade = fist && setOnIt(w);
    // (going along with it, in one that keeps going)
    if (!trade) punchPerson(w, dx * v + (m.leap ? s.vx * 0.8 : 0), dz * v + (m.leap ? s.vz * 0.8 : 0), blow === 'cross' || brawl.round % 2 ? -1 : 1, blow === 'jab' ? 0.65 : 1);
    if (!trade) hitScrap(w, false);
    sfx('punch', w.x, y, w.z, blow === 'jab' ? 0.7 : 1);
    if (blow !== 'jab') cryOut(w, 4);
    brawl.tiltV += blow === 'jab' ? -0.22 : 0.34;
  }
}

/** Whoever it reaches, now. A fist finds one of them; a kick, all there are */
function reachOut(s: PlayerState) {
  const { blow } = brawl;
  const m = BLOWS[blow];
  const big = !!m.send;
  const sign = m.behind ? -1 : 1;
  const fx = -Math.sin(brawl.face) * sign;
  const fz = -Math.cos(brawl.face) * sign;
  let one: Person | null = null;
  let near = Infinity;
  for (const w of people) {
    if (struck.has(w) || w.far > 12 || w.aloft) continue;
    // (as high as it is: on the ground, whoever's on it too)
    if (m.air || s.airborne ? Math.abs(middle(w) - (s.y + m.high)) > (m.tall ?? 1.4) : !hittable(w, s.y)) continue;
    // (down on the ground they're left alone, but not if they're still on the way there)
    if (floored(w) && (!big || !w.limp || w.hop < 0.35)) continue;
    const dx = w.x - s.x;
    const dz = w.z - s.z;
    const d = Math.hypot(dx, dz);
    if (d > m.reach + 0.27 * w.look.size * w.look.girth) continue;
    if (d > 0.35 && (dx * fx + dz * fz) / d < m.wide) continue;
    if (big) land(s, w);
    else if (d < near) {
      near = d;
      one = w;
    }
  }
  if (one && !struck.size) land(s, one);
  if (struck.size || thumped || m.wide < 0) return;
  // nobody there: a wall's a wall, and a car's a car
  const hx = s.x + fx * (m.reach - 0.25);
  const hz = s.z + fz * (m.reach - 0.25);
  const hy = s.y + m.high;
  const car = carAt(hx, hz, 0.1, s.y);
  if (!car && !solidAt(hx, hy, hz)) return;
  thumped = true;
  slowFor([0.35, m.slow[1] * 0.6]);
  brawl.hits.push({ x: hx - fx * 0.15, y: car ? s.y + 0.8 : hy, z: hz - fz * 0.15, dx: -fx, dz: -fz, power: big ? 0.6 : 0.2, dull: true, first: true });
  if (car) {
    sfx('carHit', hx, s.y + 0.8, hz, big ? 0.7 : 0.35);
    if (big) hurtCar(car, 2.5, hx, hz);
  } else sfx('bump', hx, hy, hz, 1);
}

/**
 * One of theirs has reached you, going (dx, dz). A punch rocks you, and
 * whatever you were in the middle of is off; a kick (true's returned) puts you
 * off your feet, which is the caller's to do. False: it hasn't, you'd only just been hit.
 */
export function hitYou(s: PlayerState, blow: Blow, dx: number, dz: number): boolean {
  const h = brawl.hurt;
  if (h.t < SPARED) return false;
  const big = blow === 'kick';
  brawl.hits.push({ x: s.x - dx * 0.2, y: s.y + (big ? 1.15 : 1.5), z: s.z - dz * 0.2, dx, dz, power: big ? 1 : blow === 'cross' ? 0.5 : 0.3, dull: false, first: true });
  sfx(big ? 'smash' : 'punch', s.x, s.y + 1.4, s.z, blow === 'jab' ? 0.7 : 1);
  const v = blow === 'jab' ? 1.6 : 2.6;
  Object.assign(h, { t: 0, blow: blow === 'cross' ? 'cross' : 'jab', side: blow === 'cross' ? -1 : 1, vx: dx * v, vz: dz * v });
  Object.assign(brawl, { on: false, since: 0, step: 0, kept: false, asked: false });
  // (still facing it)
  brawl.face = Math.atan2(dx, dz);
  slowFor(blow === 'cross' ? [0.35, 0.04] : [0.45, 0.03]);
  brawl.nodV += blow === 'jab' ? 0.5 : 0.8;
  brawl.tiltV += h.side * (blow === 'jab' ? 0.35 : 0.6);
  return true;
}

/** A view's give, let go of like a door on a closer */
const give = (x: number, v: number, dt: number): [number, number] => {
  const w = 13;
  const e = Math.exp(-w * dt);
  const j = v + w * x;
  return [(x + j * dt) * e, (v - w * j * dt) * e];
};

/** On by dt. `able`: on your feet (or in the air), and nothing else going on */
export function stepBrawl(s: PlayerState, dt: number, able: boolean) {
  const b = brawl;
  b.punch *= Math.exp(-dt * 7);
  [b.nod, b.nodV] = give(b.nod, b.nodV, dt);
  [b.tilt, b.tiltV] = give(b.tilt, b.tiltV, dt);
  for (let i = b.flying.length - 1; i >= 0; i--) if ((b.flying[i].t += dt) > 1.1) b.flying.splice(i, 1);
  // how fast it's all going: down in a couple of frames, and up again in a few more
  b.hold -= dt;
  const to = b.hold > 0 ? b.slow : 1;
  b.rate += (to - b.rate) * (1 - Math.exp(-dt * (to < b.rate ? 60 : 20)));
  if (b.hold <= 0 && b.rate > 0.4 && off.length) {
    off.forEach(send);
    off.length = 0;
  }
  stepScraps(s, dt * b.rate, able);
  b.hurt.t += dt;
  if (!able) {
    if (b.on || b.asked || b.since < 9 || off.length) endBrawl();
    return;
  }
  b.float = s.airborne ? Math.max(0, b.float - dt) : 0;
  if (!s.airborne && !(b.on && b.leapt)) b.aloft = b.idle = 0;
  if ((b.last += dt) > GOING) b.count = 0;
  const next = () => {
    const blow = s.airborne ? aerial(s) : b.up ? 'rise' : b.step === 2 ? third(s) : COMBO[b.step];
    begin(s, blow);
    b.up = false;
    b.step = blow === 'jab' ? 1 : blow === 'cross' ? 2 : 0;
  };
  // jumping, with somebody just hit: that's the way up, and them with you
  if (s.jump && !s.airborne && !s.jet.equipped && b.landed > 0 && (b.on ? b.blow === 'jab' || b.blow === 'cross' : b.since < LINK) && !dazed()) {
    s.jump = false;
    b.asked = b.up = true;
  }
  if (b.asked && !dazed()) {
    b.asked = false;
    if (!b.on && b.open <= 0) next();
    // (a click in the middle of the kick's too soon to be the start of anything)
    else if (!b.on || BLOWS[b.blow].next < 0.5 || b.t > BLOWS[b.blow].next - 0.25) b.kept = b.on;
  }
  if (!b.on) {
    if ((b.since += dt) > LINK) b.step = b.landed = 0;
    return;
  }
  const m = BLOWS[b.blow];
  const was = b.t;
  b.t += dt * b.rate;
  // (still turning to them as you step in)
  if (b.at && b.t < m.hit[0] && Math.hypot(b.at.x - s.x, b.at.z - s.z) > 0.3) b.face += wrap(Math.atan2(-(b.at.x - s.x), -(b.at.z - s.z)) + (m.behind ? Math.PI : 0) - b.face) * Math.min(1, dt * 14);
  if (m.leap && !b.leapt && b.t >= m.leap[0]) {
    // up off the ground with it
    b.leapt = true;
    Object.assign(s, { airborne: true, vy: m.leap[1], vx: -Math.sin(b.face) * m.leap[2], vz: -Math.cos(b.face) * m.leap[2] });
    sfx('jump', s.x, s.y, s.z, 1);
  }
  spans(m).forEach(([from, till], k) => {
    if (b.t < from || was >= till) return;
    if (k !== b.round) {
      // round again, and it can get the same ones again
      b.round = k;
      struck.clear();
      sfx('swing', s.x, s.y + 1, s.z, 0.8);
    }
    const n = struck.size;
    reachOut(s);
    if (struck.size > n) b.landed++;
  });
  // down again, one thrown in the air's over
  if ((m.air || b.leapt) && !s.airborne && b.t > 0.05) b.t = Math.max(b.t, m.len);
  if (b.kept && b.t >= m.next && b.open <= 0) next();
  else if (b.t >= m.len) {
    b.on = false;
    b.since = 0;
  }
}

/** How much of the ground's pull there is on you: hanging there, throwing one, or just after one's landed */
export const pull = () => (brawl.idle > 1 ? 1 : 1 - (brawl.on && (BLOWS[brawl.blow].air || brawl.leapt) ? 1 - HANG : brawl.float > 0 ? 0.5 : 0) * left());

/** With your hands up: throwing one, only just done, or somebody's squared up to you */
export const squaredUp = (wary: boolean) => brawl.on || brawl.hurt.t < 0.6 || brawl.since < (wary ? WARY : LINK);

/** A step's speed, `u` of the way (0 … 1) through it: from nothing, and back to nothing */
const stride = (u: number) => (u <= 0 || u >= 1 ? 0 : 30 * u * u * (1 - u) * (1 - u));

/** Where a blow has your feet going (m/s), and how much of what you're asking for it lets you have;
    null when there isn't one */
export function brawlPush(): { vx: number; vz: number; keep: number } | null {
  const b = brawl;
  if (b.hurt.t < 0.4) {
    // (knocked back by it, a pace)
    const k = stride(b.hurt.t / 0.4) * 0.5;
    return { vx: b.hurt.vx * k, vz: b.hurt.vz * k, keep: 0.2 };
  }
  if (!b.on) return null;
  const m = BLOWS[b.blow];
  if (m.air) return null;
  const v = (b.dash / m.in) * stride(b.t / m.in) * b.rate;
  return { vx: -Math.sin(b.face) * v, vz: -Math.cos(b.face) * v, keep: (b.at ? m.keep * 0.4 : m.keep) * b.rate };
}
