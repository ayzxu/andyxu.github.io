/* penalty — a penalty shootout on the soccer pitch: five kicks each, taken
   turn about, then sudden death.

   Your kick: the arrow keys move the mark on the goal, Run up starts you
   at the ball, and the power fills as you go: Shoot stops it. In the green
   it goes where you aimed, and hard; under it, it's soft and the keeper has
   time; over it, you lean back and it climbs. Let it run out and it's over
   the bar. Their kick: you're in goal, and an arrow throws you that way
   (with up or down, high or low). Watch the way they run at it; go early
   and they'll see it, and put it the other side.

   Everything's in the goal's frame (goal.ts: s across to a kicker's right,
   y up, d out from the line), and put into the world at the end of a step.
   While it's on, you're where this says each frame (arena.puppet), and so
   are the keeper, their takers and your side. Ballgames.tsx steps it,
   PenaltyFx.tsx draws the mark, PenaltyHud.tsx the score and the power. */

import { arena, leaveArena, touchYou } from './arena';
import { balls, launch, makeBall, returnHome, spinAlong, turnBall, type Ball } from './ballPhysics';
import { strikeWeight, touch, untouch } from './contact';
import { Act, SHIRTS, people, type Person } from './crowdSim';
import { player, setMove, yawTo } from './fieldPlay';
import { goalLocal, goalWorld, goals, hitGoal, type Goal, type InGoal } from './goal';
import { claimArea, releaseArea } from './keepOff';
import { bodyLine, diveAt, type Dive } from './keeping';
import { GOAL } from './pitches';
import { sfx } from './sfx';

/* --- Sizes and times ------------------------------------------------------------------------ */

/** The spot, from the line (m); how many kicks each before it's sudden death */
export const SPOT = 11;
export const KICKS = 5;
const R = 0.11;
const G = 9.81;
/** Seconds of your run-up, from the press to the strike; of theirs */
export const RUN = 1.45;
export const THEIR_RUN = 1.35;
/** The power starts to fill this far into the run, and it's full at the strike */
export const FILL_FROM = 0.15;
/** Where the power's right (0 … 1), and where it's perfect */
export const SWEET: [number, number] = [0.72, 0.88];
export const PERFECT: [number, number] = [0.77, 0.835];
/** How near the frame you can aim (m off the posts, the bar and the ground) */
const AIM_S = GOAL.half - 0.14;
const AIM_Y: [number, number] = [0.14, GOAL.height - 0.2];
/** How fast the mark goes (m/s), and gathers */
const AIM_SPEED = 3.4;
const AIM_RISE = 1.9;
/** Where a keeper stands, off the line, and what's touched is saved: the
    palms' reach round the ball, and the body's */
const KEEP_D = 0.28;
const PALM = 0.17;
const BODY = 0.13;
/** as far out as you go in goal */
const YOUR_REACH = 2.75;

export type Side = 'you' | 'them';
export type Kick = 'goal' | 'saved' | 'missed';
export type Verdict = 'goal' | 'saved' | 'post' | 'over' | 'wide';
export type Phase = 'set' | 'run' | 'flight' | 'result' | 'over';
type Tone = 'good' | 'bad' | 'info' | 'big';
type Said = { text: string; tone: Tone; id: number };

/** A struck ball: how it's sent off, and where and when it crosses the line */
export type Shot = { vs: number; vy: number; vd: number; /** bend across the way it goes (m/s²) */ curl: number; s: number; y: number; T: number };

export const penalty = {
  on: false,
  goal: null as Goal | null,
  phase: 'set' as Phase,
  turn: 'you' as Side,
  /** seconds in this phase */
  t: 0,
  /** each side's kicks so far */
  kicks: { you: [] as Kick[], them: [] as Kick[] },
  winner: null as Side | null,
  /** your mark on the goal, and how it's moving */
  aim: { s: 0, y: 0.95, vs: 0, vy: 0 },
  /** the power now, and once it's stopped */
  meter: 0,
  power: null as number | null,
  verdict: null as Verdict | null,
  banner: null as Said | null,
  /** a word on how the kick was timed */
  timing: null as Said | null,
  /** who's taking their kick */
  taker: '',
  version: 0,
};

export type PenaltyYou = { /** the main button, just pressed */ press: boolean; /** the keys or the stick held: right, and up */ aimX: number; aimY: number };

/* --- Listening ------------------------------------------------------------------------------- */

const listeners = new Set<() => void>();
export function subscribePenalty(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export const penaltyVersion = () => penalty.version;
function changed() {
  penalty.version++;
  listeners.forEach((f) => f());
}
let saidId = 0;
function say(text: string, tone: Tone = 'info') {
  penalty.banner = { text, tone, id: ++saidId };
  changed();
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** either side of 0, mostly near it (−1 … 1) */
const off = () => Math.random() + Math.random() - 1;
const ease = (k: number) => {
  const u = clamp(k, 0, 1);
  return u * u * (3 - 2 * u);
};

/* --- Your record ------------------------------------------------------------------------------ */

const KEY = 'andyos-campus-penalty-v1';
export type PenaltyStats = { played: number; won: number; taken: number; scored: number; faced: number; saved: number };
const NONE: PenaltyStats = { played: 0, won: 0, taken: 0, scored: 0, faced: 0, saved: 0 };
function loadStats(): PenaltyStats {
  try {
    const got = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PenaltyStats>;
    const out = { ...NONE };
    for (const k of Object.keys(out) as (keyof PenaltyStats)[]) if (Number.isFinite(got[k]) && got[k]! >= 0) out[k] = Math.floor(got[k]!);
    return out;
  } catch {
    return { ...NONE };
  }
}
export const penaltyStats = loadStats();
function saveStats() {
  try {
    localStorage.setItem(KEY, JSON.stringify(penaltyStats));
  } catch {
    // (no room, or not allowed: it's only for this visit)
  }
}

/* --- The score -------------------------------------------------------------------------------- */

export const goalsOf = (k: Kick[]) => k.filter((x) => x === 'goal').length;

/** Who's won, once it can't be caught: ahead by more than the other has
    kicks left of the five, or ahead after a round of sudden death */
export function winnerOf(you: Kick[], them: Kick[]): Side | null {
  const a = goalsOf(you);
  const b = goalsOf(them);
  const n = Math.max(KICKS, you.length, them.length);
  if (a > b + (n - them.length)) return 'you';
  if (b > a + (n - you.length)) return 'them';
  return null;
}
/** The round being taken, from 1 */
export const roundOf = () => Math.max(1, penalty.turn === 'you' && penalty.phase !== 'result' && penalty.phase !== 'over' ? penalty.kicks.you.length + 1 : penalty.kicks.you.length);

/* --- Striking it ------------------------------------------------------------------------------ */

/** How the power was timed: what to say of it, and how far the kick strays (m) */
export function timed(power: number): { word: string; tone: Tone; stray: number } {
  if (power >= PERFECT[0] && power <= PERFECT[1]) return { word: 'Perfect!', tone: 'good', stray: 0.03 };
  if (power >= SWEET[0] && power <= SWEET[1]) return { word: 'Good', tone: 'good', stray: 0.13 };
  if (power < SWEET[0]) return { word: power > SWEET[0] - 0.1 ? 'A bit soft' : 'Too soft', tone: 'bad', stray: 0.24 };
  return { word: power < SWEET[1] + 0.05 ? 'A bit hard' : 'Too hard', tone: 'bad', stray: 0.34 };
}

/** The ball from the spot, `speed` at the goal, to cross the line at (s, y) */
function sentTo(s: number, y: number, speed: number, steep = 0.32): Shot {
  const T = SPOT / speed;
  // (struck with the inside of the foot, it bends out the way it's going)
  const curl = 1.6 * clamp(s / 2, -1, 1) * clamp((speed - 12) / 8, 0, 1);
  const vs = s / T - 0.5 * curl * T;
  // (a soft one can't be lobbed up there: it's rolled, and bounces in short)
  const vy = Math.min((y - R) / T + 0.5 * G * T, speed * steep);
  return { vs, vy, vd: -speed, curl, s, y: Math.max(R, R + vy * T - 0.5 * G * T * T), T };
}

/** Your kick at the mark (s, y), hit with `power` (0 … 1) */
export function shotOf(aim: { s: number; y: number }, power: number): Shot {
  const { stray } = timed(power);
  const speed = 10.5 + 13 * Math.min(1, power / 0.8);
  // leant back on it: up it goes
  const over = clamp((power - SWEET[1]) / (1 - SWEET[1]), 0, 1);
  const s = aim.s + off() * stray * (1 + over) * 1.3;
  const y = Math.max(R, aim.y + off() * stray + 2.9 * over ** 1.35);
  return sentTo(s, y, speed, 0.32 + 0.4 * over);
}

/** What the keeper does about it: which way, how far, and when (seconds
    from the strike). Better the more kicks you've had; and with a soft one
    to watch, they mostly get it right. */
export function keeperPlan(shot: { s: number; y: number; T: number }, round: number): { dive: Dive; at: number } {
  const way = shot.s > 0.8 ? 1 : shot.s < -0.8 ? -1 : 0;
  const read = Math.min(0.94, 0.36 + 0.035 * Math.min(round - 1, 6) + Math.max(0, shot.T - 0.52) * 1.7);
  const right = Math.random() < read;
  const reach = Math.min(2.7, 2.3 + 0.06 * round);
  let to: -1 | 0 | 1 = way;
  if (!right) {
    // the other side, mostly; now and then they stand still
    const others = ([-1, 0, 1] as const).filter((x) => x !== way);
    to = Math.random() < 0.16 && way ? 0 : way ? (-way as -1 | 1) : others[Math.random() < 0.5 ? 0 : 1];
  }
  const T = 0.42;
  const hs = right ? (way ? way * clamp(Math.abs(shot.s) + off() * 0.24, 0.9, reach) : clamp(shot.s, -0.75, 0.75)) : to * rand(1.7, 2.35);
  const hy = right ? clamp(shot.y + off() * 0.26, 0.16, 2.35) : to ? rand(0.3, 1.7) : 1.2;
  // to be there with it, if they can; a guess goes a touch early
  const at = right ? Math.max(rand(-0.06, 0.07), shot.T - T - rand(0, 0.05)) : rand(-0.04, 0.1);
  return { dive: { from: 0, way: to, hs, hy, T, rise: 1.75 }, at };
}

/** Their kick: a side, mostly a corner, and now and then off target.
    `seen`: the way you've gone already (they put it the other) */
export function theirShot(round: number, seen: -1 | 0 | 1 = 0): Shot {
  const r = Math.random();
  let way = r < 0.43 ? -1 : r < 0.86 ? 1 : 0;
  if (seen && Math.random() < 0.82) way = -seen;
  const keen = Math.min(1, (round - 1) / 6);
  let s = way ? way * rand(1.35, lerp(2.9, 3.3, keen)) : rand(-0.6, 0.6);
  let y = Math.random() < 0.55 ? rand(0.15, 0.8) : rand(0.8, 2.0);
  if (Math.random() < 0.075) {
    if (Math.random() < 0.5 || !way) y = rand(2.4, 3.3);
    else s = way * rand(3.6, 4.4);
  }
  return sentTo(s, y, rand(15.5, lerp(17, 19.5, keen)));
}

/** Your dive: `way` across the goal, `lift` up (1) or down (−1) or level */
export function yourDive(from: number, way: -1 | 1, lift: number): Dive {
  return { from, way, hs: way * 2.25, hy: lift > 0.4 ? 1.95 : lift < -0.4 ? 0.3 : 1.0, T: 0.37, rise: 1.0 };
}

/** The hands to the ball, if they've gone the right way for it and about
    the right height (you say which way; they're a keeper's hands), and
    `left` seconds from when they went till it's there */
export function handsTo(d: Dive, shot: { s: number; y: number }, left?: number) {
  if (!d.way || Math.sign(shot.s) !== d.way) return;
  if (left !== undefined) d.wait = clamp(left - d.T, 0, 0.3);
  const a = Math.abs(shot.s);
  if (a > YOUR_REACH + 0.35) return;
  d.hs = d.way * clamp(a, 0.85, YOUR_REACH);
  const dy = shot.y - d.hy;
  d.hy = clamp(d.hy + clamp(dy, -0.62, 0.62), 0.14, 2.5);
}

/** The ball at (s, y), as it comes by the keeper: how near it is to the
    palms and to the body, less their size (below 0: touched) */
export function nearKeeper(d: Dive, t: number, s: number, y: number): number {
  const { hips, palms } = bodyLine(d, Math.max(0, t));
  const palm = Math.hypot(s - palms[0], y - palms[1]) - R - PALM;
  // the nearest point of the line from the feet's end of the body to the palms
  const ax = palms[0] - hips[0];
  const ay = palms[1] - hips[1];
  const fx = hips[0] - ax * 0.7;
  const fy = hips[1] - ay * 0.7;
  const lx = palms[0] - fx;
  const ly = palms[1] - fy;
  const l2 = lx * lx + ly * ly || 1;
  const k = clamp(((s - fx) * lx + (y - fy) * ly) / l2, 0, 1);
  return Math.min(palm, Math.hypot(s - fx - lx * k, y - fy - ly * k) - R - BODY);
}

/* --- The game's own things ------------------------------------------------------------------- */

/** The ball in the goal's frame, and how long it's been struck */
const fly: InGoal & { on: boolean; curl: number } = { s: 0, y: R, d: SPOT, vs: 0, vy: 0, vd: 0, in: false, on: false, curl: 0 };
const cast = { ball: null as Ball | null, own: false, keeper: null as Person | null, takers: [] as Person[], mates: [] as Person[], names: [] as string[] };
/** This kick: the shot, the keeper's dive and when from the strike, the
    touch, whether a key's been let go of since it began */
const now = {
  shot: null as Shot | null,
  dive: null as Dive | null,
  /** seconds from the strike it starts */
  at: 0,
  /** seconds since the strike (below 0: the run-up) */
  clock: 0,
  saved: false,
  /** when it was touched, and where (goal frame) */
  touchT: -1,
  touchAt: [0, 0, 0] as [number, number, number],
  wood: false,
  fresh: false,
  /** the keeper's shuffle on the line, or yours */
  sway: 0,
  seed: 0,
  hint: 0,
};
/** Where you ran to after a goal: how far, for the camera to lead you */
const you = { s: 0, d: 0, face: 0, up: 0, speed: 0, roll: 0, air: false };
const NAMES = ['Ines', 'Bram', 'Yuki', 'Tomas', 'Freya', 'Arjun', 'Leila', 'Otto', 'Mira', 'Caspar', 'Noor', 'Felix'];
/** How far from the goal line you can start one, and how far across */
const NEAR_D = 34;
const NEAR_S = 21;

/** The goal you could take penalties at from here */
export function penaltyNear(x: number, z: number): Goal | null {
  for (const g of goals()) {
    const [s, d] = goalLocal(g, x, z);
    if (d > -4 && d < NEAR_D && Math.abs(s) < NEAR_S) return g;
  }
  return null;
}

/** The world heading (view convention: forward is −sin, −cos) that looks along (s, d) */
const heading = (g: Goal, s: number, d: number) => Math.atan2(-(g.rx * s + g.ox * d), -(g.rz * s + g.oz * d));

/** Someone put on a spot (goal frame), looking at another */
function put(w: Person, s: number, d: number, atS: number, atD: number, there = false) {
  const g = penalty.goal!;
  const [x, z] = goalWorld(g, s, d);
  const [tx, tz] = goalWorld(g, atS, atD);
  const yaw = yawTo(x, z, tx, tz);
  w.home = [x, z, yaw];
  if (there) {
    w.x = w.rx = x;
    w.z = w.rz = z;
    w.ox = w.oz = w.vx = w.vz = w.vy = w.hop = 0;
    w.y = g.y;
    w.yaw = yaw;
    w.play!.pace = 0;
    w.play!.roll = 0;
  }
  w.play!.tx = x;
  w.play!.tz = z;
  w.play!.face = yaw;
}

const everyone = () => [cast.keeper, ...cast.takers, ...cast.mates].filter((w): w is Person => !!w);

export function startPenalties(x: number, z: number) {
  const g = penaltyNear(x, z);
  if (!g) return;
  if (penalty.on) endPenalties();
  penalty.on = true;
  penalty.goal = g;
  // their keeper and takers, and your side, in their shirts
  const side = (n: number, shirt: string) =>
    Array.from({ length: n }, () => {
      const w = player(g.x, g.z, 0);
      w.look.shirt = SHIRTS.indexOf(shirt);
      w.look.shorts = true;
      w.look.sleeves = false;
      return w;
    });
  cast.keeper = side(1, '#e1b33d')[0];
  cast.keeper.look.sleeves = true;
  cast.takers = side(3, '#36598a');
  cast.mates = side(2, '#c41230');
  const from = Math.floor(Math.random() * NAMES.length);
  cast.names = cast.takers.map((_, i) => NAMES[(from + i * 5) % NAMES.length]);
  // the ball left out on the pitch, if it's there; else another
  const [bx, bz] = goalWorld(g, 0, SPOT);
  const left = balls.find((b) => b.kind === 'soccer' && b.free && !b.held) ?? null;
  cast.own = !left;
  cast.ball = left ?? makeBall('soccer', bx, g.y + R, bz, false);
  if (cast.own) balls.push(cast.ball);
  cast.ball.held = 'script';
  const [cx, cz] = goalWorld(g, 0, 11);
  claimArea('penalty', { x: cx, z: cz, ux: g.ox, uz: g.oz, hu: 17, hv: 20 }, everyone);
  arena.on = true;
  arena.cut = true;
  arena.racket = false;
  arena.yaw = heading(g, 0, -1);
  Object.assign(penalty, { kicks: { you: [], them: [] }, winner: null, turn: 'you' });
  begin('you');
  say('Penalty shootout', 'big');
  sfx('cheer', g.x, g.y + 2, g.z, 0.7);
}

export function endPenalties() {
  if (!penalty.on) return;
  for (const w of everyone()) {
    const i = people.indexOf(w);
    if (i >= 0) people.splice(i, 1);
    untouch(w);
  }
  const b = cast.ball;
  if (b) {
    b.held = null;
    if (cast.own) {
      const i = balls.indexOf(b);
      if (i >= 0) balls.splice(i, 1);
    } else returnHome(b);
  }
  cast.ball = null;
  cast.keeper = null;
  cast.takers = [];
  cast.mates = [];
  fly.on = false;
  releaseArea('penalty');
  leaveArena();
  Object.assign(penalty, { on: false, goal: null, banner: null, timing: null, phase: 'set', meter: 0, power: null, verdict: null });
  changed();
}

export function rematchPenalties() {
  if (!penalty.on) return;
  Object.assign(penalty, { kicks: { you: [], them: [] }, winner: null });
  begin('you');
  say('Again', 'big');
}

/** What the main button does now, for the one on screen (none: nothing) */
export function penaltyButton(): string {
  if (!penalty.on || penalty.turn !== 'you') return '';
  if (penalty.phase === 'set') return 'Run up';
  return penalty.phase === 'run' && penalty.power === null ? 'Shoot' : '';
}

const setPose = (p: typeof arena.pose, t = 0) => {
  if (arena.pose === p) return;
  arena.pose = p;
  arena.poseT = t;
};

/** The next kick: everyone on their marks, the ball on the spot */
function begin(turn: Side) {
  const g = penalty.goal!;
  penalty.turn = turn;
  penalty.phase = 'set';
  penalty.t = 0;
  penalty.meter = 0;
  penalty.power = null;
  penalty.verdict = null;
  penalty.timing = null;
  penalty.aim = { s: 0, y: 0.95, vs: 0, vy: 0 };
  Object.assign(now, { shot: null, dive: null, at: 0, clock: -9, saved: false, touchT: -1, wood: false, fresh: false, sway: 0, seed: Math.random() * 10 });
  Object.assign(fly, { s: 0, y: R, d: SPOT, vs: 0, vy: 0, vd: 0, in: false, on: false, curl: 0 });
  arena.cut = true;
  arena.save = null;
  const b = cast.ball!;
  b.wx = b.wy = b.wz = 0;
  const n = turn === 'them' ? penalty.kicks.them.length % cast.takers.length : -1;
  penalty.taker = n < 0 ? '' : cast.names[n];
  // the rest of them watching, out by the arc
  cast.takers.forEach((w, i) => {
    if (i === n) put(w, TAKE_S(0), TAKE_D(0), 0, SPOT, true);
    else put(w, -4.4 - i * 1.15, 21.5 + (i % 2) * 0.5, 0, 6, true);
    setMove(w, 'none');
  });
  cast.mates.forEach((w, i) => {
    put(w, 4 + i * 1.2, 21.6 + (i % 2) * 0.5, 0, 6, true);
    setMove(w, 'none');
  });
  // their keeper: in goal, or out of the way by the post while you're in it
  const k = cast.keeper!;
  k.play!.save = null;
  if (turn === 'you') put(k, 0, KEEP_D, 0, SPOT, true);
  else put(k, 9.5, 2.5, 0, 8, true);
  setMove(k, turn === 'you' ? 'save' : 'none');
  if (turn === 'you') k.play!.t = -1;
  if (turn === 'you') {
    you.up = you.roll = 0;
    setPose('none');
  } else setPose('save');
  if (turn === 'them') sfx('whistle', g.x, g.y + 1.5, g.z, 0.6);
  changed();
}

/** A taker's line to the ball (their right foot): across and out, from the
    start of the run (k 0) to the strike (1), aimed at `to` across the goal */
const TAKE_S = (k: number, to = 0) => {
  const l = Math.hypot(to, SPOT);
  return -(to / l) * (0.42 + 2.9 * (1 - k)) - (SPOT / l) * (0.1 + 1.35 * (1 - k));
};
const TAKE_D = (k: number, to = 0) => {
  const l = Math.hypot(to, SPOT);
  return SPOT + (SPOT / l) * (0.42 + 2.9 * (1 - k)) - (to / l) * (0.1 + 1.35 * (1 - k));
};
/** How far along the run they are at `u` of its time: a step in, then at it */
const stride = (u: number) => 0.25 * u + 0.75 * u * u;

/** Your line to the ball, as a field goal's (kicking.ts): the planted foot beside it */
const YOUR_BACK = 0.26;
const YOUR_SIDE = 0.3;
const CARRY = 0.42;

/** The way your kick's going: across, over the distance out (goal frame unit) */
export function kickWay(): [number, number] {
  const l = Math.hypot(penalty.aim.s, SPOT);
  return [penalty.aim.s / l, -SPOT / l];
}
/** Seconds from the strike of your kick (below 0: running up to it), or
    null when there isn't one: for the leg that takes it (CampusScene) */
export function yourKickT(): number | null {
  if (!penalty.on || penalty.turn !== 'you' || (penalty.phase !== 'run' && penalty.phase !== 'flight' && penalty.phase !== 'result')) return null;
  return now.clock;
}

/* --- One frame ---------------------------------------------------------------------------------- */

const MAX_STEP = 0.05;

export function stepPenalties(dt: number, inp: PenaltyYou) {
  if (!penalty.on || !(dt > 0)) return;
  dt = Math.min(dt, MAX_STEP);
  // (someone's gone off with one of them: a world taken down under it)
  if (everyone().some((w) => !people.includes(w))) {
    endPenalties();
    return;
  }
  penalty.t += dt;
  now.sway += dt;
  arena.poseT += dt;
  for (const w of everyone()) {
    w.play!.t += dt;
    w.play!.roll = 0;
    // (nothing thrown at them puts them off)
    if (w.react !== Act.None) {
      w.react = Act.None;
      w.fall = 0;
    }
    w.ox = w.oz = 0;
  }
  if (penalty.turn === 'you') stepYourKick(dt, inp);
  else stepTheirKick(dt, inp);
  if (fly.on) flyBall(dt);
  placeBall(dt);
  placeKeeper();
  placeYou(dt);
  placeCamera();
}

/** The mark, moved by what's held; and the power, filling as you run */
function stepYourKick(dt: number, inp: PenaltyYou) {
  const a = penalty.aim;
  switch (penalty.phase) {
    case 'set':
      moveAim(dt, inp);
      if (inp.press && penalty.t > 0.25) {
        penalty.phase = 'run';
        penalty.t = 0;
        now.clock = -RUN;
        changed();
      }
      break;
    case 'run': {
      now.clock = penalty.t - RUN;
      if (penalty.power === null) {
        moveAim(dt, inp);
        penalty.meter = clamp((penalty.t - FILL_FROM) / (RUN - FILL_FROM), 0, 1);
        // (not on the bounce of the press that started it)
        const stop = inp.press && penalty.meter > 0.12;
        if (stop || penalty.t >= RUN) {
          penalty.power = penalty.meter;
          const say = timed(penalty.power);
          penalty.timing = { text: say.word, tone: say.tone, id: ++saidId };
          now.shot = shotOf(a, penalty.power);
          const plan = keeperPlan(now.shot, penalty.kicks.you.length + 1);
          now.dive = plan.dive;
          now.at = plan.at;
          now.dive.from = swayAt(now.sway);
          changed();
        }
      }
      if (penalty.t >= RUN) strike();
      break;
    }
    case 'flight':
    case 'result':
      now.clock += dt;
      break;
  }
  settle(inp);
}

function moveAim(dt: number, inp: PenaltyYou) {
  const a = penalty.aim;
  const k = Math.min(1, dt * 13);
  a.vs += (clamp(inp.aimX, -1, 1) * AIM_SPEED - a.vs) * k;
  a.vy += (clamp(inp.aimY, -1, 1) * AIM_RISE - a.vy) * k;
  a.s = clamp(a.s + a.vs * dt, -AIM_S, AIM_S);
  a.y = clamp(a.y + a.vy * dt, AIM_Y[0], AIM_Y[1]);
  if (Math.abs(a.s) === AIM_S) a.vs = 0;
  if (a.y === AIM_Y[0] || a.y === AIM_Y[1]) a.vy = 0;
}

/** Their run at it, their kick, and you in goal */
function stepTheirKick(dt: number, inp: PenaltyYou) {
  const n = penalty.kicks.them.length % cast.takers.length;
  const last = penalty.phase === 'result' || penalty.phase === 'over';
  const w = cast.takers[last ? (penalty.kicks.them.length - 1) % cast.takers.length : n];
  const p = w.play!;
  // a way pressed since the run began (one still held from before doesn't count)
  const pushed = Math.abs(inp.aimX) > 0.5;
  if (penalty.phase === 'set') {
    now.fresh = false;
    if (penalty.t > (penalty.kicks.them.length ? 1.3 : 2.4)) {
      penalty.phase = 'run';
      penalty.t = 0;
      now.fresh = !pushed;
      now.clock = -THEIR_RUN;
      changed();
    }
  } else if (penalty.phase === 'run' || penalty.phase === 'flight') {
    now.clock += dt;
    if (!pushed) now.fresh = true;
    if (!now.dive && pushed && now.fresh && now.clock > -0.85) {
      // (the keys go the way it looks from behind the goal: right is a kicker's left)
      const way = inp.aimX > 0 ? -1 : 1;
      now.dive = yourDive(swayAt(now.sway) * 0.6, way, inp.aimY);
      now.at = now.clock;
      sfx('jump', cast.keeper!.x, cast.keeper!.y, cast.keeper!.z, 0.6);
    }
    // up or down, a moment after the way
    const d = now.dive;
    if (d && now.clock - now.at < 0.13 && Math.abs(inp.aimY) > 0.4) d.hy = yourDive(d.from, d.way as -1 | 1, inp.aimY).hy;
  }
  if (penalty.phase === 'run') {
    // they've made up their mind by now, unless you've shown them yours
    if (!now.shot && now.clock > -0.42) now.shot = theirShot(penalty.kicks.them.length + 1, now.dive ? (now.dive.way as -1 | 0 | 1) : 0);
    const u = clamp(1 + now.clock / THEIR_RUN, 0, 1);
    const k = stride(u);
    // (and their run bends to it: the tell)
    const to = now.shot ? clamp(now.shot.s, -3, 3) * ease((now.clock + 0.42) / 0.3) : 0;
    const was = [w.home[0], w.home[1]];
    put(w, TAKE_S(k, to), TAKE_D(k, to), to * 0.8, 0);
    p.pace = Math.hypot(w.home[0] - was[0], w.home[1] - was[1]) / dt;
    if (now.clock > -KICK_AT && p.move !== 'kick') setMove(w, 'kick');
    if (now.clock >= 0) strike();
  } else if (p.move === 'kick') {
    p.pace *= Math.exp(-dt * 9);
    if (p.t > 0.62) setMove(w, 'none');
  }
  if (p.move === 'kick') {
    const [bx, bz] = goalWorld(penalty.goal!, 0, SPOT);
    touch(w, 'foot', bx, penalty.goal!.y + R, bz, R, -1, strikeWeight(now.clock, 0.14, 0.05));
  }
  // your hands to where it's going, if you've gone that way
  if (penalty.phase === 'flight' && now.dive && now.shot && now.clock - now.at < 0.2) handsTo(now.dive, now.shot, now.shot.T * (1 - KEEP_D / SPOT) - now.at);
  if (penalty.phase === 'result' || penalty.phase === 'over') now.clock += dt;
  settle(inp);
}
/** When in a taker's 'kick' the foot's at the ball (fieldPlay's KICK_HIT) */
const KICK_AT = 0.24;

/** The ball's struck */
function strike() {
  const g = penalty.goal!;
  const b = cast.ball!;
  const shot = (now.shot ??= shotOf(penalty.aim, penalty.power ?? 1));
  penalty.phase = 'flight';
  penalty.t = 0;
  now.clock = Math.max(0, now.clock);
  Object.assign(fly, { s: 0, y: R, d: SPOT, vs: shot.vs, vy: shot.vy, vd: shot.vd, in: false, on: true, curl: shot.curl });
  const [vx, vz] = [g.rx * shot.vs + g.ox * shot.vd, g.rz * shot.vs + g.oz * shot.vd];
  // (off the inside of the foot: turning over a little, and round, the way it bends)
  spinAlong(b, vx, vz, shot.y < 0.5 ? 14 : -7, -clamp(shot.curl, -1.6, 1.6) * 7);
  sfx('kick', b.x, b.y, b.z, 1.5);
  changed();
}

/** The ball on by dt: the air, the grass, the frame, the net, the keeper */
function flyBall(dt: number) {
  const g = penalty.goal!;
  const n = Math.min(24, Math.max(2, Math.ceil((Math.hypot(fly.vs, fly.vy, fly.vd) * dt) / 0.05)));
  const h = dt / n;
  const from = now.clock - dt;
  for (let i = 0; i < n; i++) {
    const t = from + h * (i + 1);
    const prev = fly.d;
    if (fly.d > 0 && !now.saved && !now.wood) fly.vs += fly.curl * h;
    fly.vy -= G * h;
    fly.s += fly.vs * h;
    fly.y += fly.vy * h;
    fly.d += fly.vd * h;
    if (fly.y < R) {
      fly.y = R;
      const hard = -fly.vy;
      fly.vy = hard > 0.8 ? hard * 0.52 : 0;
      if (hard > 2) sfx('bounce', cast.ball!.x, cast.ball!.y, cast.ball!.z, Math.min(1, hard / 8));
      rolling(hard > 0.8 ? 0.6 : 1);
    }
    if (fly.y <= R + 0.002) {
      // the grass slows it
      const v = Math.hypot(fly.vs, fly.vd);
      const slow = Math.max(0, 1 - (0.5 + 0.5 / Math.max(0.3, v)) * h);
      fly.vs *= slow;
      fly.vd *= slow;
    }
    const { hit, hard } = hitGoal(g, fly, R, h, prev);
    if (fly.y < R) fly.y = R;
    if (hit === 'net') sfx('net', cast.ball!.x, cast.ball!.y, cast.ball!.z, Math.min(1.5, hard / 12));
    else if (hit) {
      now.wood = true;
      sfx('doink', cast.ball!.x, cast.ball!.y, cast.ball!.z, Math.min(1.4, 0.4 + hard / 16));
      rolling(-0.5);
    }
    if (!now.saved && now.dive && penalty.phase === 'flight') parried(t, prev);
  }
}

/** It takes hold of what it's hit: so much of the way to rolling the way it goes now */
function rolling(k: number) {
  const g = penalty.goal!;
  const b = cast.ball!;
  const v = Math.hypot(fly.vs, fly.vd);
  const [vx, vz] = [g.rx * fly.vs + g.ox * fly.vd, g.rz * fly.vs + g.oz * fly.vd];
  spinAlong(b, vx, vz, clamp(v / R, 0, 26) * k, b.wy * 0.5);
}

/** A hand (or anything else) to it, as it comes by the keeper */
function parried(t: number, prev: number) {
  const d = now.dive!;
  const into = t - now.at;
  if (into < 0 || prev < KEEP_D - 0.16 || fly.d > KEEP_D + 0.3) return;
  if (nearKeeper(d, into, fly.s, fly.y) > 0) return;
  now.saved = true;
  now.touchT = t;
  now.touchAt = [fly.s, fly.y, fly.d];
  const hard = Math.abs(fly.vd);
  // off the hands: out, and on wide of the post it was going for
  const way = d.way || Math.sign(fly.s) || 1;
  fly.vd = 2.4 + 0.14 * hard;
  fly.vs = way * (d.way ? 2.6 + 0.12 * hard : 1.2) + fly.vs * 0.15;
  fly.vy = fly.y > 1.6 ? 3.4 : 1.9;
  fly.curl = 0;
  const b = cast.ball!;
  sfx('catch', b.x, b.y, b.z, 1.4);
  sfx('bounce', b.x, b.y, b.z, 0.8);
  arena.shake = penalty.turn === 'them' ? 0.35 : 0.15;
}

/** Whether it's in, saved, or gone: then what's said, and what's next */
function settle(inp: PenaltyYou) {
  if (penalty.phase === 'flight') {
    let v: Verdict | null = null;
    if (fly.in && fly.d < -R) v = 'goal';
    else if (now.saved && now.clock - now.touchT > 0.12) v = 'saved';
    else if (!fly.in && fly.d < -0.35) v = now.wood ? 'post' : fly.y > GOAL.height ? 'over' : 'wide';
    else if (now.wood && fly.vd > 0 && fly.d > 0.5) v = 'post';
    else if (now.clock > 4) v = fly.d > 0 ? 'wide' : 'goal';
    if (v) decide(v);
    return;
  }
  if (penalty.phase !== 'result') return;
  // on with it: a press, once it's sunk in
  const wait = penalty.turn === 'you' ? (penalty.verdict === 'goal' ? 3.4 : 2.3) : penalty.verdict === 'goal' ? 2.3 : 3.2;
  if (penalty.t > wait || (inp.press && penalty.t > 0.9)) next();
}

function decide(v: Verdict) {
  const g = penalty.goal!;
  const mine = penalty.turn === 'you';
  penalty.verdict = v;
  penalty.phase = 'result';
  penalty.t = 0;
  penalty.kicks[penalty.turn].push(v === 'goal' ? 'goal' : v === 'saved' ? 'saved' : 'missed');
  if (mine) {
    penaltyStats.taken++;
    if (v === 'goal') penaltyStats.scored++;
  } else {
    penaltyStats.faced++;
    if (v === 'saved') penaltyStats.saved++;
  }
  saveStats();
  const loud = [g.x, g.y + 1.5, g.z] as const;
  if (mine) {
    if (v === 'goal') say(now.wood ? 'In off the woodwork!' : 'GOAL!', 'big');
    else say(v === 'saved' ? 'Saved' : v === 'post' ? 'Off the woodwork' : v === 'over' ? 'Over the bar' : 'Wide', 'bad');
    sfx('cheer', ...loud, v === 'goal' ? 1.4 : 0.35);
  } else {
    if (v === 'goal') say(`${penalty.taker} scores`, 'bad');
    else say(v === 'saved' ? 'SAVED!' : v === 'post' ? 'Off the woodwork!' : v === 'over' ? 'Over the bar!' : 'Wide!', 'big');
    sfx('cheer', ...loud, v === 'goal' ? 0.5 : 1.4);
  }
  // whoever's it is, up with it
  const glad = (mine === (v === 'goal') ? cast.mates : cast.takers).concat(mine && v !== 'goal' ? [cast.keeper!] : []);
  for (const w of glad) {
    if (w === cast.keeper && now.dive?.way) continue;
    if (w.play!.move === 'kick') continue;
    setMove(w, 'cheer');
    w.vy = 2.2 + Math.random();
    w.hop = 0.01;
  }
  penalty.winner = winnerOf(penalty.kicks.you, penalty.kicks.them);
}

function next() {
  if (!penalty.winner) {
    begin(penalty.turn === 'you' ? 'them' : 'you');
    const { you: a, them: b } = penalty.kicks;
    if (penalty.turn === 'you' && a.length === KICKS && b.length === KICKS) say('Sudden death', 'big');
    else if (penalty.turn === 'them') say(`${penalty.taker} to take it`, 'info');
    return;
  }
  // over: you in the middle of your side, or walking off from it
  const g = penalty.goal!;
  penalty.phase = 'over';
  penalty.t = 0;
  penaltyStats.played++;
  if (penalty.winner === 'you') penaltyStats.won++;
  saveStats();
  fly.on = false;
  now.dive = null;
  arena.save = null;
  arena.cut = true;
  const won = penalty.winner === 'you';
  Object.assign(you, { s: 0, d: 13, face: heading(g, 0, 1), up: 0, roll: 0, speed: 0, air: false });
  cast.mates.forEach((w, i) => {
    put(w, (i ? -1 : 1) * 1.15, 12.6, 0, 17, true);
    setMove(w, won ? 'cheer' : 'none');
  });
  cast.takers.forEach((w, i) => {
    put(w, 7 + i * 1.1, 8 + (i % 2), won ? 0 : 6, 17, true);
    setMove(w, won ? 'none' : 'cheer');
  });
  put(cast.keeper!, 6, 7.5, 0, 17, true);
  setMove(cast.keeper!, won ? 'none' : 'cheer');
  cast.keeper!.play!.save = null;
  sfx('whistle', g.x, g.y + 1.5, g.z, 1);
  sfx('cheer', g.x, g.y + 1.5, g.z, won ? 1.6 : 0.6);
  say(won ? 'You win the shootout!' : 'They win the shootout', won ? 'big' : 'bad');
}

/** Bouncing about the middle of the line before it's hit */
const swayAt = (t: number) => 0.3 * Math.sin(t * 1.9 + now.seed) * Math.sin(t * 0.7 + now.seed * 2);

/* --- Putting everything where it is ---------------------------------------------------------------- */

function placeBall(dt: number) {
  const g = penalty.goal!;
  const b = cast.ball!;
  if (b.held !== 'script') launch(b, 0, 0, 0, null);
  b.held = 'script';
  const [x, z] = goalWorld(g, fly.s, fly.d);
  b.x = x;
  b.y = g.y + fly.y;
  b.z = z;
  b.vx = g.rx * fly.vs + g.ox * fly.vd;
  b.vy = fly.vy;
  b.vz = g.rz * fly.vs + g.oz * fly.vd;
  // rolling along, it turns as fast as it's going; in the net it's caught
  if (fly.on && fly.y <= R + 0.002) {
    const k = Math.min(1, dt * 12);
    b.wx += (b.vz / R - b.wx) * k;
    b.wz += (-b.vx / R - b.wz) * k;
    b.wy *= 1 - k * 0.3;
  }
  turnBall(b, dt);
}

/** A keeper's hands on it as it's saved: how much, and where (world) */
function saveTouch(): { w: number; at: [number, number, number] } | null {
  const d = now.dive;
  if (!d || !now.shot) return null;
  const g = penalty.goal!;
  // before it: where it'll come by; at it: where it did
  const near = nearKeeper(d, d.T + (d.wait ?? 0), now.shot.s, now.shot.y);
  if (!now.saved && (near > 0.1 || now.clock > now.shot.T)) return null;
  const t = now.saved ? now.clock - now.touchT : now.clock - now.shot.T * (1 - KEEP_D / SPOT);
  const w = strikeWeight(t, 0.2, 0.28);
  if (w <= 0) return null;
  const [s, y, dd] = now.saved ? now.touchAt : [now.shot.s, now.shot.y, KEEP_D];
  const [x, z] = goalWorld(g, s, dd);
  return { w, at: [x, g.y + y, z] };
}

function placeKeeper() {
  const k = cast.keeper!;
  const p = k.play!;
  if (penalty.turn !== 'you' || penalty.phase === 'over') return;
  const g = penalty.goal!;
  const into = now.dive ? now.clock - now.at : -1;
  if (now.dive && into >= 0) {
    const a = diveAt(now.dive, into);
    const [x, z] = goalWorld(g, a.s, KEEP_D);
    k.home = [x, z, yawTo(g.x, g.z, g.x + g.ox, g.z + g.oz)];
    k.yaw = k.home[2];
    k.hop = a.up;
    k.vy = 0;
    // (the crowd's figures tip to their right for a turn about the way they face: here, to −s)
    p.roll = -a.roll;
    p.pace = 0;
    p.save = now.dive;
    if (p.move !== 'save') setMove(k, 'save');
    p.t = into;
    const on = saveTouch();
    if (on) touch(k, 'hold', ...on.at, R, 0, on.w);
    return;
  }
  // up on the toes, across the line and back, arms out
  const s = now.dive ? now.dive.from : swayAt(now.sway);
  const [x, z] = goalWorld(g, s, KEEP_D);
  k.home = [x, z, yawTo(g.x, g.z, g.x + g.ox, g.z + g.oz)];
  p.pace = 0;
  p.save = null;
  if (p.move !== 'save') setMove(k, 'save');
  p.t = -1;
}

/** You: up to the ball and through it, off after a goal; or on the line */
function placeYou(dt: number) {
  const g = penalty.goal!;
  const was = { s: you.s, d: you.d };
  let own = false;
  you.air = false;
  if (penalty.phase === 'over') {
    setPose(penalty.winner === 'you' ? 'cheer' : 'rue');
    you.speed = 0;
    own = true;
  } else if (penalty.turn === 'you') {
    const [fs, fd] = kickWay();
    const u = penalty.phase === 'set' ? 0 : penalty.phase === 'run' ? clamp(penalty.t / RUN, 0, 1) : 1;
    const k = stride(u);
    const c = clamp(now.clock / 0.36, 0, 1);
    const back = YOUR_BACK + 2.7 * (1 - k) - (penalty.phase === 'flight' || penalty.phase === 'result' ? CARRY * c * (2 - c) : 0);
    const side = YOUR_SIDE + 1.45 * (1 - k);
    // (behind it is −f; its left is a quarter turn on: goal.ts's axes)
    you.s = -fs * back + fd * side;
    you.d = SPOT - fd * back - fs * side;
    you.face = heading(g, fs, fd);
    const done = penalty.phase === 'result' ? penalty.t : 0;
    if (penalty.verdict === 'goal' && done > OFF_AT) {
      // off to the corner, arms out, and round to your own side
      own = true;
      const r = done - OFF_AT;
      const go = 5.2 * (r - 0.35 * (1 - Math.exp(-r / 0.35)));
      const a = 0.75 + 0.5 * ease(r / 1.6);
      you.s = was.s;
      you.d = was.d;
      if (go > 0) {
        const v = 5.2 * (1 - Math.exp(-r / 0.35));
        you.s -= Math.sin(a) * v * dt;
        you.d += Math.cos(a) * v * dt;
      }
      you.face = heading(g, -Math.sin(a), Math.cos(a));
      setPose(r < 1.75 ? 'soar' : 'cheer');
    } else if (penalty.phase === 'result' && penalty.verdict !== 'goal' && done > 0.25) setPose('rue');
    else setPose('none');
  } else {
    // in goal, on your toes; or on your way
    const into = now.dive ? now.clock - now.at : -1;
    you.d = KEEP_D;
    you.face = heading(g, 0, 1);
    arena.save = null;
    if (now.dive && into >= 0) {
      const a = diveAt(now.dive, into);
      own = true;
      you.s = a.s;
      you.up = a.up;
      you.roll = a.roll;
      you.air = a.up > 0.02 || Math.abs(a.roll) > 0.05;
      you.speed = 0;
      const up = into > now.dive.rise + 0.85;
      if (up) setPose(penalty.verdict === 'goal' ? 'rue' : 'cheer');
      else {
        arena.save = now.dive;
        setPose('save');
        arena.poseT = into;
        const on = saveTouch();
        if (on) touchYou(...on.at, on.w, false, 0);
      }
    } else {
      you.s = swayAt(now.sway) * 0.6;
      you.up = you.roll = 0;
      you.speed = 0;
      own = true;
      const res = penalty.phase === 'result';
      if (res && penalty.t > 0.2) setPose(penalty.verdict === 'goal' ? 'rue' : 'cheer');
      else setPose('save');
    }
  }
  if (penalty.turn === 'you' || penalty.phase === 'over') {
    you.up = 0;
    you.roll = 0;
    arena.save = null;
  }
  if (!own || penalty.turn === 'you') {
    const v = penalty.phase === 'set' || penalty.phase === 'over' ? 0 : Math.hypot(you.s - was.s, you.d - was.d) / dt;
    // (put on your mark, you haven't run there)
    you.speed = v < 9 ? v : 0;
  }
  const [x, z] = goalWorld(g, you.s, you.d);
  arena.roll = you.roll;
  arena.puppet = { x, y: g.y + you.up, z, facing: you.face, speed: you.speed, airborne: you.air, done: false };
}
/** How long after a goal you're off celebrating */
const OFF_AT = 0.35;

/** The camera: behind you and a little to the right for your kick, out in
    front of you as you run off after one, behind the goal when you're in it */
function placeCamera() {
  const g = penalty.goal!;
  const aspect = arena.aspect > 0.2 ? arena.aspect : 1.6;
  let at: [number, number, number];
  let look: [number, number, number];
  let fov: number;
  const wide = (half: number, dist: number, least: number, most: number) => clamp((2 * Math.atan(half / (dist * aspect)) * 180) / Math.PI, least, most);
  if (penalty.phase === 'over') {
    // round you slowly
    const a = 0.25 * Math.sin(penalty.t * 0.35);
    const far = 5.4 * clamp(1.15 / aspect, 1, 1.7);
    at = [far * Math.sin(a), 1.65, 13 + far * Math.cos(a)];
    // (looking low: the result's along the bottom, and you're over it)
    look = [0, 0.62, 12.8];
    fov = 42;
  } else if (penalty.turn === 'you' && penalty.verdict === 'goal' && penalty.t > OFF_AT + 0.55) {
    // cut to the front, backing off ahead of you
    if (!now.fresh) arena.cut = true;
    now.fresh = true;
    const t = penalty.t - OFF_AT;
    const a = 0.75 + 0.5 * ease(t / 1.6);
    const ahead = 4.6 * clamp(1.1 / aspect, 1, 1.5);
    at = [you.s - Math.sin(a) * ahead + 0.8, 1.35, you.d + Math.cos(a) * ahead];
    look = [you.s, 1.1, you.d];
    fov = 46;
  } else if (penalty.turn === 'you') {
    const go = penalty.phase === 'flight' || penalty.phase === 'result' ? ease(now.clock / 0.9) : 0;
    // (well back on a long lens: the goal's big, and you're all in it too,
    // from the mark you run from. Further yet in a tall window)
    const tall = clamp((1.3 - aspect) / 0.7, 0, 1);
    at = [lerp(0, 0.35, go) - 0.6 * tall, 3.3 - 0.3 * go + 0.8 * tall, 24 - 2.5 * go + 7 * tall];
    look = [lerp(-0.1, clamp(fly.s, -3, 3) * 0.3, go), lerp(0.2, 0.6, go), 0];
    fov = wide(4.6, at[2], 23.5, 60);
  } else {
    // in behind the net, over your shoulder: the whole goal, and them coming at it
    fov = 52;
    const far = clamp(4.35 / (Math.tan((fov * Math.PI) / 360) * aspect), 5.4, 12.5);
    // (high enough that the ball on its spot shows over your head, under the bar)
    at = [-0.35, 1.72 + 0.23 * far, -far];
    look = [0, 0.75, 4];
  }
  const [cx, cz] = goalWorld(g, at[0], at[2]);
  const [lx, lz] = goalWorld(g, look[0], look[2]);
  Object.assign(arena.cam, { x: cx, y: g.y + at[1], z: cz, lx, ly: g.y + look[1], lz, fov });
}

/** (for the tests, and PenaltyFx) the kick as it stands */
export const penaltyNow = () => ({ ...now, ball: fly, keeper: cast.keeper, takers: cast.takers, you });
