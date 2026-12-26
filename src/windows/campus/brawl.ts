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

   In the air it's a flying kick. This has the timing, who it hits and what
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

type Moves = {
  /** when it can land, from and till, how long it goes on, and when the next can cut in (s) */
  hit: [number, number];
  len: number;
  next: number;
  /** how far in front of you it gets (m), and how wide: the cosine of the most to either side */
  reach: number;
  wide: number;
  /** how high up them it lands, how far you step into it if there's nobody there, the furthest you'll go to reach somebody, and how near you like to be (m) */
  high: number;
  step: number;
  most: number;
  near: number;
  /** how long the step in takes (s: it can land before it's over), and how much of a run you keep up through it */
  in: number;
  keep: number;
  /** how slow it all goes as it lands, and for how long (s) */
  slow: [rate: number, time: number];
};

export const BLOWS: Record<Blow, Moves> = {
  jab: { hit: [0.085, 0.15], len: 0.42, next: 0.21, reach: 1.15, wide: 0.6, high: 1.43, step: 0.16, most: 0.6, near: 0.86, in: 0.2, keep: 0.6, slow: [0.3, 0.035] },
  cross: { hit: [0.15, 0.22], len: 0.55, next: 0.31, reach: 1.2, wide: 0.55, high: 1.42, step: 0.24, most: 0.85, near: 0.88, in: 0.23, keep: 0.5, slow: [0.22, 0.05] },
  kick: { hit: [0.29, 0.38], len: 0.95, next: 0.8, reach: 1.5, wide: 0.3, high: 1.2, step: 0.45, most: 1.5, near: 1.08, in: 0.34, keep: 0.12, slow: [0.1, 0.085] },
  air: { hit: [0.11, 0.42], len: 0.55, next: 0.46, reach: 1.35, wide: 0.35, high: 1, step: 0, most: 0, near: 0.9, in: 0.2, keep: 1, slow: [0.14, 0.07] },
};
/** One after another of these, clicked quickly enough */
const COMBO: readonly Blow[] = ['jab', 'cross', 'kick'];
/** Still in it this long after the last one's over (s): the hands are up, and the next click is the next blow */
export const LINK = 0.45;
/** and up for as long as there's somebody squared up to you, more or less */
const WARY = 20;
/** Near enough to be stepped in at (m), and no more than this far off the way you're looking (rad) */
const TARGET = 2.7;
const OFF_LINE = 1.3;
/** What the kick, and the flying one, send people off at (m/s): away, and up */
export const LAUNCH: Record<'kick' | 'air', [number, number]> = { kick: [11.5, 7.2], air: [9, 5.4] };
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
  Object.assign(brawl, { on: false, t: 0, step: 0, since: 9, asked: false, kept: false, at: null, landed: 0, open: 0, rate: 1, slow: 1, hold: 0 });
  brawl.hurt.t = 9;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Someone who can be hit: there, near enough up or down, and not off round on the Ferris wheel */
const hittable = (w: Person, y: number) => w.far < 12 && !w.aloft && Math.abs(w.y + w.hop - y) < 1.5;

/** Whoever you'd be throwing it at: the nearest that's more or less the way you're looking, or facing */
function pickOut(s: PlayerState): Person | null {
  let best: Person | null = null;
  let score = Infinity;
  for (const w of people) {
    if (!hittable(w, s.y) || (floored(w) && w.hop < 0.35)) continue;
    const d = Math.hypot(w.x - s.x, w.z - s.z);
    if (d > TARGET) continue;
    const to = Math.atan2(-(w.x - s.x), -(w.z - s.z));
    const aside = Math.min(Math.abs(wrap(to - s.yaw)), Math.abs(wrap(to - s.facing)) + 0.25);
    if (aside > OFF_LINE) continue;
    // (one that's come at you before one who's only stood there)
    const k = d + aside * 1.2 - (w.react === Act.Fight ? 0.7 : 0);
    if (k < score) {
      score = k;
      best = w;
    }
  }
  return best;
}

function begin(s: PlayerState, blow: Blow) {
  const at = pickOut(s);
  const m = BLOWS[blow];
  Object.assign(brawl, { on: true, blow, t: 0, n: brawl.n + 1, since: 0, kept: false, at });
  brawl.face = at ? Math.atan2(-(at.x - s.x), -(at.z - s.z)) : s.yaw;
  brawl.dash = at ? Math.max(-0.12, Math.min(m.most, Math.hypot(at.x - s.x, at.z - s.z) - m.near)) : m.step;
  struck.clear();
  thumped = false;
  // (a flying kick has some go in it, if you'd none)
  if (blow === 'air') {
    const v = -Math.sin(brawl.face) * s.vx - Math.cos(brawl.face) * s.vz;
    const more = Math.max(0, 5 - v);
    s.vx -= Math.sin(brawl.face) * more;
    s.vz -= Math.cos(brawl.face) * more;
    if (!s.jet.equipped) s.vy = Math.max(s.vy, 1.2);
  }
  sfx('swing', s.x, s.y + 1.3, s.z, blow === 'jab' ? 0.6 : blow === 'cross' ? 0.8 : 1.2);
}

/** It's sunk in: off they go */
function send({ w, vx, vz, up }: Off) {
  if (w.limp) shove(w, vx, up, vz);
  else knockPerson(w, vx, vz, true, false, 'kick', up);
  brawl.flying.push({ w, t: 0 });
  if (brawl.flying.length > 6) brawl.flying.shift();
}

/** Everything slows as it lands */
function slowFor([rate, time]: [number, number]) {
  brawl.slow = Math.min(brawl.hold > 0 ? brawl.slow : 1, rate);
  brawl.hold = Math.max(brawl.hold, time);
}

function land(s: PlayerState, w: Person) {
  const { blow } = brawl;
  const m = BLOWS[blow];
  const big = blow === 'kick' || blow === 'air';
  const fx = -Math.sin(brawl.face);
  const fz = -Math.cos(brawl.face);
  struck.add(w);
  // off the way it was thrown, and a bit the way they were from you
  const d = Math.hypot(w.x - s.x, w.z - s.z) || 1;
  let dx = fx + ((w.x - s.x) / d) * 0.6;
  let dz = fz + ((w.z - s.z) / d) * 0.6;
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  const low = w.kind === 'sit' || w.limp ? 0.75 : blow === 'air' ? Math.max(0.5, Math.min(1.6 * w.look.size, s.y + 1.05 - w.y - w.hop)) : m.high * w.look.size;
  const hit: Hit = { x: w.x - dx * 0.2, y: w.y + w.hop + low, z: w.z - dz * 0.2, dx, dz, power: big ? 1 : blow === 'cross' ? 0.5 : 0.3, dull: false, first: struck.size === 1 };
  brawl.hits.push(hit);
  slowFor(m.slow);
  if (!big && covers(w)) {
    // off their arms: they saw it coming
    hit.dull = true;
    // (and there's an end to that: back to the start, and a moment before you can)
    Object.assign(brawl, { step: 0, kept: false, open: 0.34 });
    w.scrap!.vx += dx * 0.9;
    w.scrap!.vz += dz * 0.9;
    sfx('bump', w.x, w.y + low, w.z, 0.9);
    return;
  }
  if (big) {
    const [v, up] = LAUNCH[blow];
    // (however fast you were going, on top)
    const run = Math.max(0, s.vx * dx + s.vz * dz) * 0.4;
    if (!w.limp) punchPerson(w, dx * 0.6, dz * 0.6, 1, 1);
    hitScrap(w, true);
    off.push({ w, vx: dx * (v + run), vz: dz * (v + run), up });
    sfx('smash', w.x, w.y + low, w.z, 1);
    cryOut(w, 9);
    brawl.nodV += 1.1;
    brawl.punch = 1;
  } else {
    const v = blow === 'jab' ? 1.3 : 2.3;
    // (one of theirs is on its way, and it'll take more than that)
    const trade = setOnIt(w);
    if (!trade) punchPerson(w, dx * v, dz * v, blow === 'jab' ? 1 : -1, blow === 'jab' ? 0.65 : 1);
    if (!trade) hitScrap(w, false);
    sfx('punch', w.x, w.y + low, w.z, blow === 'jab' ? 0.7 : 1);
    if (blow === 'cross') cryOut(w, 4);
    brawl.tiltV += blow === 'jab' ? -0.22 : 0.34;
  }
}

/** Whoever it reaches, now. A fist finds one of them; a kick, all there are */
function reachOut(s: PlayerState) {
  const { blow } = brawl;
  const m = BLOWS[blow];
  const big = blow === 'kick' || blow === 'air';
  const fx = -Math.sin(brawl.face);
  const fz = -Math.cos(brawl.face);
  let one: Person | null = null;
  let near = Infinity;
  for (const w of people) {
    if (struck.has(w) || !hittable(w, s.y)) continue;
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
  if (struck.size || thumped) return;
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
  const next = () => {
    const blow = s.airborne ? 'air' : COMBO[b.step];
    begin(s, blow);
    b.step = blow === 'air' ? 0 : (b.step + 1) % COMBO.length;
  };
  b.open -= dt;
  if (b.asked && !dazed()) {
    b.asked = false;
    if (!b.on && b.open <= 0) next();
    // (a click in the middle of the kick's too soon to be the start of anything)
    else if (!b.on || b.blow !== 'kick' || b.t > 0.55) b.kept = b.on;
  }
  if (!b.on) {
    if ((b.since += dt) > LINK) b.step = b.landed = 0;
    return;
  }
  const m = BLOWS[b.blow];
  const was = b.t;
  b.t += dt * b.rate;
  // (still turning to them as you step in)
  if (b.at && b.t < m.hit[0]) b.face += wrap(Math.atan2(-(b.at.x - s.x), -(b.at.z - s.z)) - b.face) * Math.min(1, dt * 14);
  if (b.t >= m.hit[0] && was < m.hit[1]) {
    const n = struck.size;
    reachOut(s);
    if (struck.size > n) b.landed++;
  }
  // down again, a flying kick's over
  if (b.blow === 'air' && !s.airborne && b.t > 0.05) b.t = Math.max(b.t, m.len);
  if (b.kept && b.t >= m.next && b.open <= 0) next();
  else if (b.t >= m.len) {
    b.on = false;
    b.since = 0;
    if (b.blow === 'kick' || b.blow === 'air') b.step = 0;
  }
}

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
  if (!b.on || b.blow === 'air') return null;
  const m = BLOWS[b.blow];
  const v = (b.dash / m.in) * stride(b.t / m.in) * b.rate;
  return { vx: -Math.sin(b.face) * v, vz: -Math.cos(b.face) * v, keep: (b.at ? m.keep * 0.4 : m.keep) * b.rate };
}
