/* brawl — with no snow to throw, a click's a punch. Click again and it's the
   other fist, and a third time, quickly, and it's a kick that sends whoever's
   in front of you flying.

   It's put together the way a fighting game does it. A blow has a moment it
   can land in, and a moment after which the next one can cut it off, so three
   clicks run into each other and one's only a jab. A click a little early is
   kept till then. You step in as you swing, toward whoever you're looking at,
   so it reaches them. And as it lands everything about it stops dead for a few
   hundredths of a second, you and them, shaking, before they go: that's what makes it
   feel like it hit something.

   In the air it's a flying kick. This has the timing, who it hits and what
   becomes of them; brawlPose.ts is how it looks, BrawlFx.tsx the sparks. */

import { hurtCar, carAt } from './trafficSim';
import { cryOut, floored, knockPerson, people, punchPerson, type Person } from './crowdSim';
import { shove } from './falls';
import { shake } from './blasts';
import type { PlayerState } from './runner';
import { sfx } from './sfx';
import { solidAt } from './world';

export type Blow = 'jab' | 'cross' | 'kick' | 'air';

type Moves = {
  /** when it can land, from and till, how long it goes on, and when the next can cut it off (s) */
  hit: [number, number];
  len: number;
  next: number;
  /** how far in front of you it gets (m), and how wide: the cosine of the most to either side */
  reach: number;
  wide: number;
  /** how high up them it lands, how far you step into it (m/s), and how near you like to be to them for it (m) */
  high: number;
  step: number;
  near: number;
  /** how much of a run you keep up through it */
  keep: number;
  /** everything stops for this long as it lands (s) */
  stop: number;
};

export const BLOWS: Record<Blow, Moves> = {
  jab: { hit: [0.05, 0.12], len: 0.3, next: 0.15, reach: 1.15, wide: 0.6, high: 1.5, step: 1.6, near: 0.82, keep: 0.6, stop: 0.05 },
  cross: { hit: [0.09, 0.16], len: 0.4, next: 0.23, reach: 1.2, wide: 0.55, high: 1.5, step: 2.4, near: 0.84, keep: 0.5, stop: 0.075 },
  kick: { hit: [0.19, 0.29], len: 0.74, next: 0.6, reach: 1.5, wide: 0.3, high: 1.2, step: 3.2, near: 1.05, keep: 0.15, stop: 0.15 },
  air: { hit: [0.06, 0.36], len: 0.46, next: 0.4, reach: 1.35, wide: 0.35, high: 1, step: 0, near: 0.9, keep: 1, stop: 0.12 },
};
/** One after another of these, clicked quickly enough */
const COMBO: readonly Blow[] = ['jab', 'cross', 'kick'];
/** Still in it this long after the last one's over (s): the hands are up, and the next click is the next blow */
export const LINK = 0.38;
/** Near enough to be stepped in at (m), and no more than this far off the way you're looking (rad) */
const TARGET = 2.7;
const OFF_LINE = 1.3;
/** The quickest a step in is (m/s) */
const QUICKEST = 7.5;
/** What the kick, and the flying one, send people off at (m/s): away, and up */
export const LAUNCH: Record<'kick' | 'air', [number, number]> = { kick: [11.5, 7.2], air: [9, 5.4] };

export type Hit = { x: number; y: number; z: number; /** which way it went */ dx: number; dz: number; /** 0 a jab … 1 the kick */ power: number; /** off something solid, not someone */ dull: boolean; /** the first of however many this one's hit */ first: boolean };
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
  /** stopped dead for this much longer (s) */
  stop: 0,
  /** which way you're throwing it (as PlayerState.facing), and at whom */
  face: 0,
  at: null as Person | null,
  /** how many in a row have landed on someone */
  landed: 0,
  /** blows landed since they were last drawn (BrawlFx.tsx takes them), and whoever's been sent flying */
  hits: [] as Hit[],
  flying: [] as Flying[],
  /** the view gives a little as a kick lands (1 … 0) */
  punch: 0,
};
/** Who this blow's hit already; and who's held in it till everything starts again, and what becomes of them then */
const struck = new Set<Person>();
type Held = { w: Person; vx: number; vz: number; up: number; ox: number; oz: number };
const held: Held[] = [];
let thumped = false;

/** A click (or F, or Punch): a blow, or the next one */
export function askBlow() {
  brawl.asked = true;
}

/** Nothing going on (you're on something, or in the water, or a test's begun) */
export function endBrawl() {
  for (const h of held) loose(h);
  held.length = 0;
  Object.assign(brawl, { on: false, t: 0, step: 0, since: 9, asked: false, kept: false, stop: 0, at: null, landed: 0 });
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
    const off = Math.min(Math.abs(wrap(to - s.yaw)), Math.abs(wrap(to - s.facing)) + 0.25);
    if (off > OFF_LINE) continue;
    const k = d + off * 1.2;
    if (k < score) {
      score = k;
      best = w;
    }
  }
  return best;
}

function begin(s: PlayerState, blow: Blow) {
  const at = pickOut(s);
  Object.assign(brawl, { on: true, blow, t: 0, n: brawl.n + 1, since: 0, kept: false, at });
  brawl.face = at ? Math.atan2(-(at.x - s.x), -(at.z - s.z)) : s.yaw;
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

/** Let go of: off they go, if they were hit that hard */
function loose(h: Held) {
  const { w } = h;
  w.ox -= h.ox;
  w.oz -= h.oz;
  h.ox = h.oz = 0;
  if (!h.up) return;
  if (w.limp) shove(w, h.vx, h.up, h.vz);
  else knockPerson(w, h.vx, h.vz, true, false, 'kick', h.up);
  brawl.flying.push({ w, t: 0 });
  if (brawl.flying.length > 6) brawl.flying.shift();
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
  brawl.hits.push({ x: w.x - dx * 0.2, y: w.y + w.hop + low, z: w.z - dz * 0.2, dx, dz, power: big ? 1 : blow === 'cross' ? 0.5 : 0.3, dull: false, first: struck.size === 1 });
  brawl.stop = Math.max(brawl.stop, m.stop);
  if (big) {
    const [v, up] = LAUNCH[blow];
    // (however fast you were going, on top)
    const run = Math.max(0, s.vx * dx + s.vz * dz) * 0.4;
    if (!w.limp) punchPerson(w, 0, 0, 1, 1);
    held.push({ w, vx: dx * (v + run), vz: dz * (v + run), up, ox: 0, oz: 0 });
    sfx('smash', w.x, w.y + low, w.z, 1);
    cryOut(w, 9);
    shake.k = Math.max(shake.k, 0.62);
    brawl.punch = 1;
  } else {
    const v = blow === 'jab' ? 1.5 : 2.6;
    punchPerson(w, dx * v, dz * v, blow === 'jab' ? 1 : -1, blow === 'jab' ? 0.65 : 1);
    held.push({ w, vx: 0, vz: 0, up: 0, ox: 0, oz: 0 });
    sfx('punch', w.x, w.y + low, w.z, blow === 'jab' ? 0.7 : 1);
    if (blow === 'cross') cryOut(w, 4);
    shake.k = Math.max(shake.k, blow === 'jab' ? 0.2 : 0.32);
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
  brawl.stop = m.stop * 0.6;
  brawl.hits.push({ x: hx - fx * 0.15, y: car ? s.y + 0.8 : hy, z: hz - fz * 0.15, dx: -fx, dz: -fz, power: big ? 0.6 : 0.2, dull: true, first: true });
  if (car) {
    sfx('carHit', hx, s.y + 0.8, hz, big ? 0.7 : 0.35);
    if (big) hurtCar(car, 2.5, hx, hz);
  } else sfx('bump', hx, hy, hz, 1);
  shake.k = Math.max(shake.k, big ? 0.35 : 0.18);
}

/** On by dt. `able`: on your feet (or in the air), and nothing else going on */
export function stepBrawl(s: PlayerState, dt: number, able: boolean) {
  const b = brawl;
  b.punch *= Math.exp(-dt * 9);
  for (let i = b.flying.length - 1; i >= 0; i--) if ((b.flying[i].t += dt) > 1.1) b.flying.splice(i, 1);
  if (!able) {
    if (b.on || b.asked || b.since < LINK || held.length) endBrawl();
    return;
  }
  const next = () => {
    const blow = s.airborne ? 'air' : COMBO[b.step];
    begin(s, blow);
    b.step = blow === 'air' ? 0 : (b.step + 1) % COMBO.length;
  };
  if (b.asked) {
    b.asked = false;
    if (!b.on) next();
    // (a click in the middle of the kick's too soon to be the start of anything)
    else if (b.blow !== 'kick' || b.t > 0.4) b.kept = true;
  }
  if (!b.on) {
    if ((b.since += dt) > LINK) b.step = b.landed = 0;
    return;
  }
  if (b.stop > 0) {
    b.stop -= dt;
    // held there, shaking with it, harder the harder it was
    for (const h of held) {
      const k = b.stop > 0 ? (h.up ? 0.05 : 0.018) * Math.sin(b.stop * 260) : 0;
      const across = Math.cos(b.face) * k;
      const along = -Math.sin(b.face) * k;
      h.w.ox += across - h.ox;
      h.w.oz += along - h.oz;
      h.ox = across;
      h.oz = along;
      if (h.up) h.w.reactT = Math.min(h.w.reactT, 0.16);
    }
    if (b.stop > 0) return;
    b.stop = 0;
    held.forEach(loose);
    held.length = 0;
    return;
  }
  const m = BLOWS[b.blow];
  const was = b.t;
  b.t += dt;
  // (still turning to them as you step in)
  if (b.at && b.t < m.hit[0]) b.face = Math.atan2(-(b.at.x - s.x), -(b.at.z - s.z));
  if (b.t >= m.hit[0] && was < m.hit[1]) {
    const n = struck.size;
    reachOut(s);
    if (struck.size > n) b.landed++;
    if (b.stop > 0) return;
  }
  // down again, a flying kick's over
  if (b.blow === 'air' && !s.airborne && b.t > 0.05) b.t = Math.max(b.t, m.len);
  if (b.kept && b.t >= m.next) next();
  else if (b.t >= m.len) {
    b.on = false;
    b.since = 0;
    if (b.blow === 'kick' || b.blow === 'air') b.step = 0;
  }
}

/** Where a blow has your feet going (m/s), and how much of what you're asking for it lets you have;
    null when there isn't one. Frozen, you're frozen */
export function brawlPush(s: PlayerState): { vx: number; vz: number; keep: number } | null {
  const b = brawl;
  if (!b.on || b.blow === 'air') return null;
  if (b.stop > 0) return { vx: 0, vz: 0, keep: 0 };
  const m = BLOWS[b.blow];
  const left = m.hit[0] + 0.02 - b.t;
  let v = 0;
  if (left > 0) {
    v = m.step;
    if (b.at) {
      const gap = Math.hypot(b.at.x - s.x, b.at.z - s.z) - m.near;
      v = Math.max(gap < -0.15 ? -1.5 : 0, Math.min(QUICKEST, gap / Math.max(left, 0.03)));
    }
  }
  return { vx: -Math.sin(b.face) * v, vz: -Math.cos(b.face) * v, keep: b.at ? m.keep * 0.4 : m.keep };
}
