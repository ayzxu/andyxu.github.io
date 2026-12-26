/* penalty — a penalty shootout on the soccer pitch, the way the big ones are
   on television: five kicks each, taken turn about, then sudden death.

   Your kick: the arrow keys move the mark on the goal, the button runs you
   up, and the power fills for as long as it's held: let go in the green. A
   ring closes on the ball as you get to it; a tap as it shuts is a kick
   timed to the instant, harder and truer. Under the green it's soft and the
   keeper has time; over it, you lean back and it climbs. Held with it, the
   chip key dinks it down the middle over a keeper who's gone; the stutter
   key checks your run, and now and then sends them early.

   Their kick: you're in goal, and it's seen from behind you. The arrows (or
   A and D) take you along the line; the one that's held as they strike it,
   or pressed after, throws you that way, there and then. A mark shows where
   it's going, and time runs a little slow while it's on its way (less so the
   longer it goes on), so there's a moment to see it and go. The hands find
   the ball if you've gone the right way in time; up and down are for the
   top corner and the foot of the post. One straight at you, you block.

   Or against a friend (duel.ts): theirs are taken by them, and yours are
   kept out by them, wherever they are. What each does is shown as it's
   heard, a moment later; whether it's saved is the keeper's to say, and the
   kicker's ball is slowed in the air by as long as that takes to come back.
   In goal nothing's pointed out to you: they can't see where you'll go,
   nor you where it's going, till it's hit.

   Everything's in the goal's frame (goal.ts: s across to a kicker's right,
   y up, d out from the line), and put into the world at the end of a step.
   While it's on, you're where this says each frame (arena.puppet), and so
   are the keeper, their takers and your side. Ballgames.tsx steps it.
   Around it: where the cameras are (penaltyShow.ts), the crowd's mood
   (stands.ts) and the stand they're in (PenaltyStadium.tsx), the kits
   (kits.ts), how a goal's celebrated (celebrate.ts), the mark, the ring and
   the ball's streak (PenaltyFx.tsx), the score and the power (PenaltyHud.tsx). */

import { arena, leaveArena, touchYou } from './arena';
import { balls, launch, makeBall, returnHome, spinAlong, turnBall, type Ball } from './ballPhysics';
import { LEAP, partyAt, partyFrame, type Party } from './celebrate';
import { strikeWeight, touch, untouch } from './contact';
import { Act, SHIRTS, people, type Person } from './crowdSim';
import { player, setMove, yawTo } from './fieldPlay';
import { beatHard, isHard } from './hardMode';
import { goalLocal, goalWorld, goals, hitGoal, type Goal, type InGoal } from './goal';
import { claimArea, releaseArea } from './keepOff';
import { PACE, bodyLine, diveAt, stanceAt, type Dive, type Stance } from './keeping';
import type { Rival } from './duel';
import { MOST_KICKS, kicking, type How } from './duelProtocol';
import { FRIEND_KEEPING, FRIEND_KIT, MATES, THEIRS, THEIR_KEEPER, nameOn, type Kit } from './kits';
import { shotOn, type Scene, type View } from './penaltyShow';
import { GOAL } from './pitches';
import { makeReplay, noReplays } from './replay';
import { sfx } from './sfx';
import { sim } from './sim';
import { clearStands, erupt, stands, stepStands } from './stands';

/* --- Sizes and times ------------------------------------------------------------------------ */

/** The spot, from the line (m); how many kicks each before it's sudden death */
export const SPOT = 11;
export const KICKS = 5;
const R = 0.11;
const G = 9.81;
/** Seconds of your run-up, from the press to the strike; of theirs */
export const RUN = 1.75;
export const THEIR_RUN = 1.5;
/** The button held this far into the run or later fills the power, all of
    it in this long; let go of with less than a tap's worth, it was a tap */
export const FILL_FROM = 0.12;
export const FILL = 1.1;
const TAP_POWER = 0.1;
/** Where the power's right (0 … 1), and where it's perfect */
export const SWEET: [number, number] = [0.72, 0.88];
export const PERFECT: [number, number] = [0.77, 0.835];
/** A timed finish: a tap this long before the strike, give or take, is on it, or near it (s) */
export const ON_TIME = { at: 0.05, green: 0.05, near: 0.11 };
/** Your mind's made up this long before the strike: it goes where the mark is now */
const LOCK = 0.06;
/** A stutter: how slow the run goes with it, and how much of it there is (s) */
const STUTTER = { rate: 0.32, most: 0.75, bites: 0.2 };
/** How near the frame you can aim (m off the posts, the bar and the ground) */
const AIM_S = GOAL.half - 0.14;
const AIM_Y: [number, number] = [0.14, GOAL.height - 0.2];
/** How fast the mark goes (m/s), and gathers */
const AIM_SPEED = 4.4;
const AIM_RISE = 2.3;
/** Where a keeper stands, off the line, and what's touched is saved: the
    palms' reach round the ball, and the body's */
const KEEP_D = 0.28;
const PALM = 0.17;
const BODY = 0.13;
/** as far as you can throw yourself; along the line, stood up, how far and how fast; and theirs */
const YOUR_REACH = 3.2;
const ALONG = 1.15;
const STEP = 1.9;
const THEIR_STEP = 1.1;
/** A dive of yours takes this long, by how long there is: no less than a body can, nor hung in the air for ever (s) */
const DIVE: [number, number] = [0.3, 0.62];
/** This near you, it's blocked where you stand (m) */
const AT_YOU = 0.62;
/** How slow time runs with one on its way to you: at first, and in the end; and by which round that is */
const SLOW: [number, number, number] = [0.64, 0.88, 7];
/** Against a friend: in goal it's this slow all the way through; and the
    hands find less of the height for you, so it's a corner you've to pick;
    nor do they get as far as one put right in it (m) */
const DUEL_RATE = 0.8;
const DUEL_HELP = { level: 0.42, said: 0.5, reach: 2.95 };
/** Set for this long with nothing done, they run up anyway (s) */
export const SHOT_CLOCK = 20;
/** How often where you are goes to them, on the line and running up (s) */
const TELL = 1 / 14;
/** The most the ball's held up waiting to hear what they did about it (s) */
const HELD = 2.5;
/** Its flight's worked out this finely, the same on both screens (s) */
const FINE = 1 / 480;
/** The two teams wait this far out, arm in arm, this far apart (m) */
const LINE_D = 33;
const LINE_GAP = 0.6;
/** Seconds of the opening, and of the faces before a kick (the first ones longer) */
export const OPENING = 6.2;
const FACES = [2.9, 2.1];

export type Side = 'you' | 'them';
export type Kick = 'goal' | 'saved' | 'missed';
export type Verdict = 'goal' | 'saved' | 'post' | 'over' | 'wide';
export type Phase = 'intro' | 'walk' | 'set' | 'run' | 'flight' | 'result' | 'over';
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
  /** the power now, and once it's let go of */
  meter: 0,
  power: null as number | null,
  /** the ring closing on the ball: 1 wide open … 0 shut on it (below 0: none) */
  ring: -1,
  /** a kick timed to the instant, or near it; and one being chipped */
  tapped: null as 'green' | 'near' | 'off' | null,
  chip: false,
  verdict: null as Verdict | null,
  banner: null as Said | null,
  /** a word on how the kick was timed */
  timing: null as Said | null,
  /** who's taking their kick, and the number on their back */
  taker: '',
  number: 0,
  /** which camera's on, and whether it's a play being shown again */
  view: 'kick' as View,
  replay: false,
  /** off after a goal, with how to celebrate still yours to say */
  choosing: false,
  /** the cup's being held up */
  cup: false,
  /** the ball's streak: how much of one (0 … 1) */
  hot: 0,
  /** where theirs is going to come by you (across, up), while it's on its way */
  mark: null as { s: number; y: number } | null,
  /** and which way to press for it, said outright for the first couple: as it looks from behind you */
  way: '' as '' | '←' | '→',
  /** you've gone the right way for it */
  onto: false,
  /** they're good (hardMode.ts), and that's you having beaten them (for the first time?) */
  hard: false,
  beat: null as 'first' | 'again' | null,
  /** the friend it's against (none: the computer) */
  rival: null as Rival | null,
  /** waiting for them to be set; their connection's gone, for now; or they've gone for good; and you've asked for another */
  waiting: false,
  away: false,
  left: false,
  asked: false,
  /** seconds left to run up in, once there aren't many (−1: plenty) */
  hurry: -1,
  version: 0,
};

export type PenaltyYou = {
  /** the main button, just pressed, and held */
  press: boolean;
  hold?: boolean;
  /** the arrows, A and D or the stick held: right, and up (as it looks) */
  aimX: number;
  aimY: number;
  /** held: a chip, and a stutter in the run */
  chip?: boolean;
  stutter?: boolean;
};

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

/** the luck of a kick: anywhere in a circle of 1, evenly */
const luck = (): [number, number] => {
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random());
  return [r * Math.cos(a), r * Math.sin(a)];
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

/** Whether a kick taken now could settle it: for whoever takes it (they'd win, or they must score) */
export function matchKick(): 'win' | 'must' | null {
  if (!penalty.on || penalty.winner) return null;
  const { you, them } = penalty.kicks;
  const mine = penalty.turn === 'you';
  const other = mine ? 'them' : 'you';
  const after = (k: Kick) => (mine ? winnerOf([...you, k], them) : winnerOf(you, [...them, k]));
  if (after('goal') === penalty.turn) return 'win';
  return after('missed') === other ? 'must' : null;
}

/* --- Striking it ------------------------------------------------------------------------------ */

/** How the power was timed: what to say of it, and how far the kick strays (m) */
export function timed(power: number): { word: string; tone: Tone; stray: number } {
  if (power >= PERFECT[0] && power <= PERFECT[1]) return { word: 'Perfect!', tone: 'good', stray: 0.05 };
  if (power >= SWEET[0] && power <= SWEET[1]) return { word: 'Good', tone: 'good', stray: 0.2 };
  if (power < SWEET[0]) return { word: power > SWEET[0] - 0.1 ? 'A bit soft' : 'Too soft', tone: 'bad', stray: 0.28 };
  return { word: power < SWEET[1] + 0.05 ? 'A bit hard' : 'Too hard', tone: 'bad', stray: 0.38 };
}

/** A tap `before` the strike (s): on the instant, near it, or not */
export const tapAt = (before: number): NonNullable<typeof penalty.tapped> => {
  const out = Math.abs(before - ON_TIME.at);
  return out <= ON_TIME.green ? 'green' : out <= ON_TIME.near ? 'near' : 'off';
};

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

/** How it's struck: chipped, tapped on time (or not), with a stutter; and
    the luck of it (−1 … 1, across and up: the same kick has the same luck) */
export type Struck = { chip?: boolean; tapped?: typeof penalty.tapped; stutter?: boolean; luck?: [number, number] };

/** Your kick at the mark (s, y), hit with `power` (0 … 1) */
export function shotOf(aim: { s: number; y: number }, power: number, how: Struck = {}): Shot {
  const [ls, ly] = how.luck ?? luck();
  const true_ = how.tapped === 'green' ? 0.12 : how.tapped === 'near' ? 0.7 : how.tapped === 'off' ? 1.35 : 1;
  const stray = (timed(power).stray + (how.stutter ? 0.05 : 0)) * true_ + (how.tapped === 'off' ? 0.06 : 0);
  // leant back on it: up it goes
  const over = clamp((power - SWEET[1]) / (1 - SWEET[1]), 0, 1);
  if (how.chip) {
    // dinked: up over a keeper who's gone, and down under the bar
    const speed = 8.6 + 1.6 * Math.min(1, power / 0.8);
    return sentTo(aim.s * 0.75 + ls * stray, Math.max(0.7, Math.min(1.9, 0.75 + 0.6 * aim.y) + ly * stray + 2.4 * over ** 1.35), speed, 0.95);
  }
  const speed = (10 + 15.5 * Math.min(1, power / 0.8)) * (how.tapped === 'green' ? 1.1 : 1);
  const s = aim.s + ls * stray * (1 + over) * 1.3;
  const y = Math.max(R, aim.y + ly * stray + 2.9 * over ** 1.35);
  return sentTo(s, y, speed, 0.32 + 0.4 * over);
}

/* Hard mode (hardMode.ts). The keeper's a good one: sees it sooner, gets further, and
   remembers. Put three the same way and they're waiting for the fourth; go left, right, left,
   and they've noticed that too. So mix them up, and hit them properly: nobody gets to
   one timed right into the corner. The takers hardly miss, hit it harder and in the corners, and don't give it away till late;
   they still like the bigger side, and can still be put off. */
const PRO = { read: 0.12, reach: [2.8, 3.1], near: 0.4, dive: 0.37, tell: 0.5, slow: 0.92 } as const;

/** How much better (or worse) a guess at `way` they've got from the ways you've been before (−1, 0, 1: the last, last) */
export function habit(before: readonly number[], way: number): number {
  const n = before.length;
  if (!n) return 0;
  // how often you've gone where you went the time before, or the other way
  let same = 1;
  for (let i = 1; i < n; i++) if (before[i] === before[i - 1]) same++;
  const again = (same - 0.5 + (n > 2 ? 0 : 0.25)) / n;
  // and which way you like
  const here = before.filter((w) => w === way).length / n;
  const last = before[n - 1];
  const guess = (way === last ? again : 1 - again) * 0.6 + here * 0.4;
  return Math.max(-0.16, Math.min(0.36, (guess - 0.5) * 1.1 * Math.min(1, n / 3)));
}

/** What the keeper does about it: which way, how far, and when (seconds
    from the strike). Better the more kicks you've had; and with a soft one
    to watch, they mostly get it right. A chip (`chips` so far) they've
    mostly gone for already, till they've seen one or two. */
export function keeperPlan(shot: { s: number; y: number; T: number }, round: number, chips = 0, pro: readonly number[] | null = null): { dive: Dive; at: number } {
  const way = shot.s > 0.8 ? 1 : shot.s < -0.8 ? -1 : 0;
  let read = Math.min(0.94, 0.36 + 0.02 * Math.min(round - 1, 6) + Math.max(0, shot.T - 0.44) * 2.2);
  // (hard mode: they see it off your foot sooner, and they've been watching where you put them)
  if (pro) read = Math.min(0.94, read + PRO.read + habit(pro, way));
  if (chips) read = Math.min(0.85, 0.22 + 0.24 * (chips - 1) + (way ? 0.3 : 0));
  const right = Math.random() < read;
  const reach = pro ? Math.min(3.15, rand(PRO.reach[0], PRO.reach[1]) + 0.03 * round) : Math.min(3.05, rand(2.45, 2.95) + 0.03 * round);
  const near = pro ? PRO.near : 1;
  let to: -1 | 0 | 1 = way;
  if (!right) {
    // the other side, mostly; now and then they stand still
    const others = ([-1, 0, 1] as const).filter((x) => x !== way);
    to = Math.random() < 0.16 && way ? 0 : way ? (-way as -1 | 1) : others[Math.random() < 0.5 ? 0 : 1];
  }
  const T = pro ? PRO.dive : 0.42;
  const hs = right ? (way ? way * clamp(Math.abs(shot.s) + off() * 0.24 * near, 0.9, reach) : clamp(shot.s, -0.75, 0.75)) : to * rand(1.7, 2.35);
  const hy = right ? clamp(shot.y + off() * 0.26 * near, 0.16, 2.35) : to ? rand(0.3, 1.7) : 1.2;
  // to be there with it, if they can; a guess goes a touch early
  const at = right ? Math.max(rand(-0.055, 0.02), shot.T - T - rand(0.01, 0.06)) : rand(-0.05, 0.1);
  return { dive: { from: 0, way: to, hs, hy, T, rise: 1.75 }, at };
}

/** Their kick: a side, mostly a corner, and now and then off target.
    `seen`: the way you've gone already (they put it the other); `lean`:
    how far along the line you're stood (they like the bigger side); and
    `fuss`: how much you've put them off (0 … 1) */
export function theirShot(round: number, seen: -1 | 0 | 1 = 0, lean = 0, fuss = 0, pro = false): Shot {
  if (pro) return proShot(seen, lean, fuss);
  const r = Math.random();
  let way = r < 0.43 ? -1 : r < 0.86 ? 1 : 0;
  if (seen && Math.random() < 0.82) way = -seen;
  else if (Math.abs(lean) > 0.35 && Math.random() < 0.72) way = -Math.sign(lean);
  const keen = Math.min(1, (round - 1) / 6);
  let s = way ? way * rand(1.4, lerp(3.05, 3.35, keen)) : rand(-0.6, 0.6);
  let y = Math.random() < 0.55 ? rand(0.15, 0.8) : rand(0.8, 2.0);
  if (Math.random() < 0.075 + 0.08 * fuss) {
    if (Math.random() < 0.5 || !way) y = rand(2.4, 3.3);
    else s = way * rand(3.6, 4.4);
  }
  // (one that's going over is leant back on: it gets up there)
  return sentTo(s, y, rand(16, lerp(18.5, 22.5, keen)), y > 2.3 ? 0.75 : 0.32);
}

/** Hard mode: in a corner, hard, and hardly ever off target */
function proShot(seen: -1 | 0 | 1, lean: number, fuss: number): Shot {
  const r = Math.random();
  let way = r < 0.46 ? -1 : r < 0.92 ? 1 : 0;
  if (seen && Math.random() < 0.95) way = -seen;
  else if (Math.abs(lean) > 0.25 && Math.random() < 0.8) way = -Math.sign(lean);
  let s = way ? way * rand(2.2, 3.35) : rand(-0.5, 0.5);
  let y = Math.random() < 0.55 ? rand(0.15, 0.6) : rand(1.3, 2.2);
  if (Math.random() < 0.025 + 0.12 * fuss) {
    if (Math.random() < 0.5 || !way) y = rand(2.4, 3.0);
    else s = way * rand(3.6, 4.1);
  }
  return sentTo(s, y, rand(19, 24), y > 2.3 ? 0.75 : 0.36);
}

/** Your dive: `way` across the goal, `lift` up (1) or down (−1) or level,
    with this long till it's there (s) */
export function yourDive(from: number, way: -1 | 1, lift: number, left = 0.4): Dive {
  return { from, way, hs: from * 0.5 + way * 2.25, hy: lift > 0.4 ? 1.95 : lift < -0.4 ? 0.3 : LEVEL, T: clamp(left, ...DIVE), rise: 1.35 };
}

/** Level, and how much of the height's found for you from it: nearly all of
    it, but not the top corner; and from high or low, if you said (m) */
const LEVEL = 1.0;
const HELP = { level: 0.88, said: 0.6, reach: YOUR_REACH };
/** hard mode: less of it. A low one or a high one you've to say so, and one right in the corner you've to be on your way to already */
const HARD_HELP = { level: 0.45, said: 0.42, reach: 2.7 };

/** The hands to the ball, if they've gone the right way for it (you say
    which way; they're a keeper's hands) */
export function handsTo(d: Dive, shot: { s: number; y: number }, help = HELP) {
  // (from where they were stood on the line)
  const from = d.from;
  if (!d.way || Math.sign(shot.s - from) !== d.way) return;
  const a = Math.abs(shot.s - from);
  if (a > YOUR_REACH + 0.3) return;
  d.hs = from + d.way * clamp(a, 0.5, help.reach);
  // (from what you said, however often it's asked)
  d.said ??= d.hy;
  const most = d.said === LEVEL ? help.level : help.said;
  d.hy = clamp(d.said + clamp(shot.y - d.said, -most, most), 0.14, 2.5);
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
const cast = { ball: null as Ball | null, own: false, keeper: null as Person | null, takers: [] as Person[], mates: [] as Person[] };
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
  /** the power's being held; how much stutter there's been, and the way the
      keeper's gone for it already */
  charging: false,
  chipping: false,
  stutter: 0,
  bait: 0 as -1 | 0 | 1,
  luck: [0, 0] as [number, number],
  /** their keeper's up to something on the line: since when (s; below 0: not), and when next */
  antic: -1,
  anticAt: 2,
  /** you in goal, or them: where on the line, how fast along it, how far through a step (radians) */
  line: 0,
  lineV: 0,
  step: 0,
  /** where their keeper's stepping to, and when they next think better of it */
  lineTo: 0,
  lineAt: 0,
  /** how long you've waved your arms at them (s) */
  waving: -1,
  fuss: 0,
  /** how long they stand over theirs */
  wait: 1.2,
  /** after a goal: how it's being celebrated, and since when (s after the result; below 0: not yet) */
  party: null as Party | 'soar' | null,
  partyAt: -1,
  /** which way they ran (radians out from the goal line's left) */
  way: 0,
  /** (told them whether you got a touch) */
  reported: false,
  /** against a friend: which kick this is, how long you've both been set
      for it, when they were last told where you are, how far on the ball's
      been worked out, and how long it's been held up (s) */
  k: 0,
  both: 0,
  told: 0,
  flown: 0,
  held: 0,
  /** how it ended, on the clock the replay's kept by, and where the camera was put */
  hitT: 0,
  viewT: 0,
};
/** the kicks chipped so far (a keeper learns) */
let chips = 0;
/** and which ways you've been going (−1, 0, 1), for a keeper who's been watching */
const beenTo: number[] = [];
/** Afresh: nothing seen of you yet, and as good as you've asked for */
function afresh() {
  chips = 0;
  beenTo.length = 0;
  penalty.hard = !penalty.rival && isHard('penalty');
  penalty.beat = null;
}
/** the game's own clock, for the replay (s) */
let clock = 0;
/** Where you are, for the scene: across, out, which way round, off the ground, tipped over */
const you = { s: 0, d: 0, face: 0, up: 0, speed: 0, roll: 0, air: false };
/** whoever's taking theirs: across, up, out */
const them: [number, number, number] = [0, 0, SPOT];
/** How far from the goal line you can start one, and how far across */
const NEAR_D = 34;
const NEAR_S = 21;
const frame = partyFrame();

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
    w.ox = w.oz = w.vx = w.vz = w.vy = w.hop = w.spin = 0;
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
/** Whose turn it is of theirs, and who that is once they've had it */
const takerNow = () => {
  if (penalty.rival) return cast.takers[0];
  const n = penalty.kicks.them.length;
  const last = penalty.phase === 'result' || penalty.phase === 'over';
  return cast.takers[Math.max(0, last ? n - 1 : n) % cast.takers.length];
};

export function startPenalties(x: number, z: number) {
  const g = penaltyNear(x, z);
  if (g) start(g, null);
}

/**
 * Against a friend, both of you there: from the start, or from wherever it
 * had got to (one of you dropped out, or it's another match). Says so again
 * each time the room does.
 */
export function startDuel(r: Rival) {
  const resumed = r.game > 0 || !!r.kicks[0] || !!r.kicks[1];
  const fresh = !penalty.on || penalty.rival !== r;
  if (fresh) start(penalty.goal ?? goals()[0], r);
  else {
    // (the room's word for how it stands)
    if (penalty.phase === 'over' && penalty.winner && !penalty.left && r.kicks[0].length + r.kicks[1].length > 0) {
      penalty.away = false;
      changed();
      return;
    }
    if (penalty.replay) tape.stop();
    sim.rate = 1;
  }
  const mine = r.me === 0 ? 0 : 1;
  Object.assign(penalty, { kicks: { you: kicksOf(r.kicks[mine]), them: kicksOf(r.kicks[mine ? 0 : 1]) }, winner: null, cup: false, replay: false, waiting: false, away: false, left: false, asked: false });
  penalty.winner = winnerOf(penalty.kicks.you, penalty.kicks.them);
  if (penalty.winner) finish(penalty.winner);
  else if (resumed) begin(turnOf());
  // (someone new, after the last one left)
  else if (!fresh) open();
}
const LETTERS: Record<string, Kick> = { g: 'goal', s: 'saved', m: 'missed' };
const kicksOf = (s: string) => [...s].map((c) => LETTERS[c] ?? 'missed');
/** Whose turn it is: yours first, then theirs; against a friend, whoever's go it is */
function turnOf(): Side {
  const r = penalty.rival;
  const taken = penalty.kicks.you.length + penalty.kicks.them.length;
  if (r) return kicking(r.game, taken) === r.me ? 'you' : 'them';
  return taken % 2 ? 'them' : 'you';
}
/** Their connection's gone, or it's back */
export function duelAway(gone: boolean) {
  if (!penalty.on || !penalty.rival || penalty.away === gone) return;
  penalty.away = gone;
  changed();
}
/** They've left: that's that */
export function duelLeft() {
  if (!penalty.on || !penalty.rival || penalty.left) return;
  if (penalty.replay) {
    tape.stop();
    penalty.replay = false;
  }
  sim.rate = 1;
  Object.assign(penalty, { left: true, away: false, waiting: false, asked: false, hurry: -1, mark: null, way: '' });
  if (penalty.phase !== 'over') finish(null);
  changed();
}

function start(g: Goal, rival: Rival | null) {
  if (penalty.on) endPenalties();
  penalty.on = true;
  penalty.goal = g;
  penalty.rival = rival;
  // their keeper and takers, and your side, in their kits
  const side = (kits: Kit[], shirt: string) =>
    kits.map((kit) => {
      const w = player(g.x, g.z, 0);
      w.look.shirt = Math.max(0, SHIRTS.indexOf(shirt));
      w.look.shorts = true;
      w.look.sleeves = !!kit.keeper;
      w.look.kit = kit;
      return w;
    });
  // (a friend's the one in goal, and the one who takes theirs)
  cast.keeper = side([rival ? FRIEND_KEEPING : THEIR_KEEPER], '#e1b33d')[0];
  cast.takers = side(rival ? [FRIEND_KIT, ...THEIRS.slice(1)] : THEIRS, '#36598a');
  cast.mates = side(MATES, '#c41230');
  // the ball left out on the pitch, if it's there; else another
  const [bx, bz] = goalWorld(g, 0, SPOT);
  const left = balls.find((b) => b.kind === 'soccer' && b.free && !b.held) ?? null;
  cast.own = !left;
  cast.ball = left ?? makeBall('soccer', bx, g.y + R, bz, false);
  if (cast.own) balls.push(cast.ball);
  cast.ball.held = 'script';
  // (the stand and all: nobody walks through it)
  const [cx, cz] = goalWorld(g, 0, 28);
  claimArea('penalty', { x: cx, z: cz, ux: g.ox, uz: g.oz, hu: 50, hv: 50 }, everyone, true);
  arena.on = true;
  arena.cut = true;
  arena.racket = false;
  arena.yaw = heading(g, 0, -1);
  clearStands(true);
  tape.drop();
  afresh();
  clock = 0;
  Object.assign(penalty, { kicks: { you: [], them: [] }, winner: null, cup: false, replay: false, waiting: false, away: false, left: false, asked: false, hurry: -1 });
  open();
  sfx('whistle', g.x, g.y + 2, g.z, 0.8);
}

/** The opening: over the ground, and along the two teams on halfway */
function open() {
  begin(turnOf());
  penalty.phase = 'intro';
  penalty.t = 0;
  penalty.banner = null;
  cast.mates.forEach((w, i) => put(w, -LINE_GAP * (i + 1.5), LINE_D, -LINE_GAP * (i + 1.5), 0, true));
  changed();
}

export function endPenalties() {
  if (!penalty.on) return;
  tape.drop();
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
  clearStands(false);
  Object.assign(penalty, { rival: null, waiting: false, away: false, left: false, asked: false, hurry: -1 });
  Object.assign(penalty, { on: false, goal: null, banner: null, timing: null, phase: 'set', meter: 0, power: null, verdict: null, ring: -1, hot: 0, replay: false, cup: false, choosing: false, mark: null, way: '', onto: false });
  sim.rate = 1;
  changed();
}

export function rematchPenalties() {
  if (!penalty.on) return;
  const r = penalty.rival;
  if (r) {
    // (when they've asked too, the room starts it: startDuel)
    if (penalty.left || penalty.asked) return;
    penalty.asked = true;
    r.say({ t: 'again' });
    changed();
    return;
  }
  Object.assign(penalty, { kicks: { you: [], them: [] }, winner: null, cup: false });
  afresh();
  clearStands(true);
  begin('you');
  say('Again', 'big');
}

/** What the main button does now, for the one on screen (none: nothing) */
export function penaltyButton(): string {
  if (!penalty.on || penalty.phase === 'over') return '';
  if (penalty.replay || penalty.phase === 'intro' || penalty.phase === 'walk') return 'Skip';
  if (penalty.phase === 'result') return 'Next';
  if (penalty.turn !== 'you') return penalty.phase === 'flight' ? '' : 'Wave';
  if (penalty.phase === 'set') return penalty.waiting ? '' : 'Run up';
  if (penalty.phase !== 'run') return '';
  return penalty.power === null ? 'Shoot' : penalty.tapped ? '' : 'Time it';
}

const setPose = (p: typeof arena.pose, t = 0) => {
  if (arena.pose === p) return;
  arena.pose = p;
  arena.poseT = t;
};

/** The next kick: everyone on their marks, the ball on the spot, and the
    faces before it */
function begin(turn: Side) {
  tape.drop();
  arena.puppet = null;
  Object.assign(penalty, { turn, phase: 'walk', t: 0, meter: 0, power: null, verdict: null, timing: null, banner: null, ring: -1, tapped: null, chip: false, replay: false, choosing: false, hot: 0, cup: false, mark: null, way: '', onto: false });
  penalty.aim = { s: 0, y: 0.95, vs: 0, vy: 0 };
  Object.assign(now, { shot: null, dive: null, at: 0, clock: -9, saved: false, touchT: -1, wood: false, fresh: false, sway: 0, seed: Math.random() * 10, charging: false, stutter: 0, bait: 0 });
  Object.assign(now, { antic: -1, anticAt: rand(0.7, 1.6), line: 0, lineV: 0, step: 0, lineTo: 0, lineAt: rand(0.3, 0.9), waving: -1, fuss: 0, wait: rand(0.8, 1.7), party: null, partyAt: -1, way: rand(0.62, 0.86) });
  now.luck = luck();
  Object.assign(fly, { s: 0, y: R, d: SPOT, vs: 0, vy: 0, vd: 0, in: false, on: false, curl: 0 });
  Object.assign(you, { up: 0, roll: 0, speed: 0, air: false });
  arena.cut = true;
  arena.save = null;
  const b = cast.ball!;
  b.wx = b.wy = b.wz = 0;
  const n = turn === 'them' ? (penalty.rival ? 0 : penalty.kicks.them.length % cast.takers.length) : -1;
  const kit = n < 0 ? null : nameOn(penalty.rival ? FRIEND_KIT : THEIRS[n]);
  Object.assign(now, { k: penalty.kicks.you.length + penalty.kicks.them.length, both: 0, told: 0, flown: 0, held: 0, reported: false });
  penalty.hurry = -1;
  if (kit) {
    them[0] = TAKE_S(0);
    them[1] = 0;
    them[2] = TAKE_D(0);
  }
  penalty.taker = kit ? kit.name : '';
  penalty.number = kit ? kit.number : 0;
  // the rest of them on halfway, arm in arm
  cast.takers.forEach((w, i) => {
    if (i === n) put(w, TAKE_S(0), TAKE_D(0), 0, SPOT, true);
    else put(w, LINE_GAP * (i + 1.5), LINE_D, LINE_GAP * (i + 1.5), 0, true);
    setMove(w, i === n ? 'breath' : 'arms');
  });
  cast.mates.forEach((w, i) => {
    put(w, -LINE_GAP * (i + 1.5), LINE_D, -LINE_GAP * (i + 1.5), 0, true);
    setMove(w, 'arms');
  });
  // their keeper: in goal, or out of the way by the post while you're in it
  const k = cast.keeper!;
  k.play!.save = null;
  if (turn === 'you') put(k, 0, KEEP_D, 0, SPOT, true);
  else put(k, 9.5, 2.5, 0, 8, true);
  setMove(k, turn === 'you' ? 'save' : 'none');
  if (turn === 'you') k.play!.t = -1;
  if (turn === 'you') setPose('breath');
  else setPose('save');
  changed();
}

/** The faces are done: it's on, at the ref's whistle */
function ready() {
  const g = penalty.goal!;
  penalty.phase = 'set';
  penalty.t = 0;
  arena.cut = true;
  const r = penalty.rival;
  if (r) {
    r.say({ t: 'ready', k: now.k, r: r.ping() });
    penalty.waiting = r.ready < now.k;
  }
  sfx('whistle', g.x, g.y + 1.5, g.z, 0.7);
  changed();
}

/** A taker's line to the ball (their right foot): across and out, from the
    start of the run (k 0) to the strike (1), aimed at `to` across the goal */
const TAKE_BACK = 3.7;
const TAKE_SIDE = 1.45;
const TAKE_S = (k: number, to = 0) => {
  const l = Math.hypot(to, SPOT);
  return -(to / l) * (0.42 + TAKE_BACK * (1 - k)) - (SPOT / l) * (0.1 + TAKE_SIDE * (1 - k));
};
const TAKE_D = (k: number, to = 0) => {
  const l = Math.hypot(to, SPOT);
  return SPOT + (SPOT / l) * (0.42 + TAKE_BACK * (1 - k)) - (to / l) * (0.1 + TAKE_SIDE * (1 - k));
};
/** How far along the run they are at `u` of its time: a step in, then at it */
const stride = (u: number) => 0.25 * u + 0.75 * u * u;

/** Your line to the ball, as a field goal's (kicking.ts): the planted foot beside it */
const YOUR_BACK = 0.26;
const YOUR_SIDE = 0.3;
const CARRY = 0.42;
const RUN_BACK = 3.8;
const RUN_SIDE = 1.1;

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
  if (penalty.replay) {
    stepReplay(dt, inp);
    return;
  }
  penalty.t += dt;
  clock += dt;
  now.sway += dt;
  if (penalty.rival) withRival(penalty.rival, dt);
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
  if (penalty.phase === 'intro') {
    if (penalty.t > OPENING || (inp.press && penalty.t > 0.3)) begin(turnOf());
  } else if (penalty.phase === 'walk') {
    if (penalty.t > facesFor() || (inp.press && penalty.t > 0.3)) ready();
  } else if (penalty.turn === 'you') stepYourKick(dt, inp);
  else stepTheirKick(dt, inp);
  // (that may have been the last of it, or the start of showing it again)
  if (!penalty.on || penalty.replay) return;
  if (fly.on) {
    if (penalty.rival) flySteady(penalty.rival, dt);
    else flyBall(dt);
  }
  place(dt, inp);
  stepStands(dt, mood());
  // kept, to be shown again: from the run to a moment after it's settled
  if (penalty.phase === 'run' || penalty.phase === 'flight' || (penalty.phase === 'result' && penalty.t < KEEP_AFTER)) {
    const p = arena.puppet!;
    tape.record(clock, p.x, p.y, p.z, p.facing, p.speed, p.airborne);
  }
}

/** Everything put where it is, and the camera on it */
function place(dt: number, inp: PenaltyYou) {
  placeBall(dt);
  placeKeeper(dt);
  placeYou(dt, inp);
  placeSides(dt);
  placeCamera(dt);
}

/** How long the faces are up before this kick */
const facesFor = () => FACES[penalty.kicks[penalty.turn].length ? 1 : 0];

/** What the crowd's doing while nothing's happened: singing between kicks,
    whistling at one of theirs, and holding its breath as anyone runs up */
function mood() {
  const { phase, turn } = penalty;
  const running = phase === 'run' ? clamp(1 + now.clock / (turn === 'you' ? RUN : THEIR_RUN), 0, 1) : phase === 'flight' ? 1 : 0;
  const big = matchKick() ? 1 : 0.8;
  if (phase === 'over') return { tense: 0, swell: 0, chant: penalty.winner === 'you' ? 1 : 0.25, jeer: 0 };
  return {
    tense: phase === 'run' || phase === 'flight' ? big : phase === 'set' ? 0.45 * big : 0,
    swell: phase === 'run' ? running ** 1.6 * big : 0,
    chant: phase === 'intro' ? 1 : phase === 'walk' ? 0.75 : phase === 'result' ? 0.6 : phase === 'set' && turn === 'you' ? 0.35 : 0.1,
    jeer: turn === 'them' && (phase === 'walk' || phase === 'set' || phase === 'run') ? 0.9 : 0,
  };
}

/** The mark, moved by what's held; and the power, filling as long as the button is */
function stepYourKick(dt: number, inp: PenaltyYou) {
  const a = penalty.aim;
  switch (penalty.phase) {
    case 'set':
      moveAim(dt, inp);
      // (said beforehand, a chip can be thought better of)
      if (inp.chip && !now.chipping) {
        penalty.chip = !penalty.chip;
        changed();
      }
      now.chipping = !!inp.chip;
      if ((inp.press && penalty.t > 0.25 && !penalty.waiting) || (penalty.rival && now.both > SHOT_CLOCK)) {
        penalty.hurry = -1;
        penalty.phase = 'run';
        penalty.t = 0;
        now.clock = -RUN;
        now.antic = -1;
        changed();
      }
      break;
    case 'run': {
      const before = -now.clock;
      // a check in the run: the legs keep going, the ball doesn't get nearer
      const slow = !!inp.stutter && before > 0.3 && now.stutter < STUTTER.most;
      if (slow) {
        const was = now.stutter;
        now.stutter += dt;
        // (and now and then it has them on their way)
        if (was < STUTTER.bites && now.stutter >= STUTTER.bites && !now.bait && !penalty.rival && Math.random() < 0.5) now.bait = Math.random() < 0.5 ? -1 : 1;
      }
      now.clock += dt * (slow ? STUTTER.rate : 1);
      const left = -now.clock;
      if (left > LOCK) moveAim(dt, inp);
      if (penalty.power === null) {
        if (inp.chip && !now.chipping && !penalty.chip) {
          penalty.chip = true;
          changed();
        }
        if (inp.hold && RUN - left > FILL_FROM) {
          now.charging = true;
          penalty.meter = Math.min(1, penalty.meter + dt / FILL);
        } else if (now.charging) {
          // let go of: that's the power, unless it was only the tap that started the run
          now.charging = false;
          if (penalty.meter < TAP_POWER) penalty.meter = 0;
          else setPower();
        }
        // (left to the last, it's whatever there is)
        if (penalty.power === null && left <= LOCK) {
          penalty.meter = Math.max(penalty.meter, 0.22);
          setPower();
        }
      } else if (inp.press && !penalty.tapped) {
        penalty.tapped = tapAt(left);
        const t = penalty.tapped;
        penalty.timing = { text: t === 'green' ? 'Timed!' : t === 'near' ? 'Close' : left > ON_TIME.at ? 'Early' : 'Late', tone: t === 'off' ? 'bad' : 'good', id: ++saidId };
        changed();
      }
      penalty.ring = penalty.power !== null && !penalty.tapped ? clamp((left - ON_TIME.at) / 0.62, 0, 1) : -1;
      // they've gone for the stutter: off early, before you've struck it
      if (now.bait && !now.dive && left < 0.2) {
        now.dive = { from: now.line, way: now.bait, hs: now.bait * rand(1.7, 2.3), hy: rand(0.3, 1.5), T: 0.42, rise: 1.75 };
        now.at = now.clock;
      }
      if (left <= LOCK && !now.shot) {
        now.shot = shotOf(a, penalty.power ?? 0.22, { chip: penalty.chip, stutter: now.stutter > 0.05, luck: now.luck });
        if (penalty.chip) chips++;
        if (!now.dive && !penalty.rival) {
          const plan = keeperPlan(now.shot, penalty.kicks.you.length + 1, penalty.chip ? chips : 0, penalty.hard ? beenTo : null);
          beenTo.push(now.shot.s > 0.8 ? 1 : now.shot.s < -0.8 ? -1 : 0);
          now.dive = plan.dive;
          now.at = plan.at;
          now.dive.from = now.line;
        }
      }
      if (now.clock >= 0) strike();
      break;
    }
    case 'flight':
    case 'result':
      now.clock += dt;
      break;
  }
  settle(inp);
}

/** The power's let go of */
function setPower() {
  penalty.power = penalty.meter;
  const said = timed(penalty.power);
  penalty.timing = { text: said.word, tone: said.tone, id: ++saidId };
  changed();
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
  const w = takerNow();
  const p = w.play!;
  // (the keys go the way it looks from behind you: right's to a kicker's left)
  const way = inp.aimX > 0.5 ? -1 : inp.aimX < -0.5 ? 1 : 0;
  const before = penalty.phase === 'set' || penalty.phase === 'run';
  if (!now.dive) {
    // along the line, till they're all but there: then the feet are set
    alongLine(before && now.clock < (penalty.rival ? -0.12 : -0.32) && now.waving < 0 ? way * STEP : 0, dt);
    if (inp.press && before && now.waving < 0 && now.clock < -0.5) now.waving = 0;
    if (now.waving >= 0) {
      now.waving += dt;
      now.fuss += dt;
      if (now.waving > 1.1 || now.clock > -0.4) now.waving = -1;
    }
  }
  const r = penalty.rival;
  if (r) theirRun(r, dt);
  else if (penalty.phase === 'set') {
    if (penalty.t > now.wait) {
      penalty.phase = 'run';
      penalty.t = 0;
      now.clock = -THEIR_RUN;
      changed();
    }
  } else if (penalty.phase === 'run' || penalty.phase === 'flight') now.clock += dt;
  if (penalty.phase === 'run') {
    // they've made up their mind by now, unless you've shown them yours
    if (!now.shot && !r && now.clock > -0.42) now.shot = theirShot(penalty.kicks.them.length + 1, 0, now.line, clamp(now.fuss / 2, 0, 1), penalty.hard);
    const u = clamp(1 + now.clock / THEIR_RUN, 0, 1);
    const k = stride(u);
    // (and their run bends to it: the tell)
    const to = now.shot ? clamp(now.shot.s, -3, 3) * ease((now.clock + 0.42) / 0.3) * (penalty.hard ? PRO.tell : 1) : 0;
    const was = [w.home[0], w.home[1]];
    put(w, TAKE_S(k, to), TAKE_D(k, to), to * 0.8, 0);
    them[0] = TAKE_S(k, to);
    them[2] = TAKE_D(k, to);
    p.pace = Math.hypot(w.home[0] - was[0], w.home[1] - was[1]) / dt;
    if (p.move === 'breath') setMove(w, 'none');
    if (now.clock > -KICK_AT && p.move !== 'kick') setMove(w, 'kick', Math.max(0, -KICK_AT - now.clock));
    if (now.clock >= 0 && now.shot) strike();
  } else if (p.move === 'kick') {
    p.pace *= Math.exp(-dt * 9);
    if (p.t > 0.62) setMove(w, 'none');
  }
  if (penalty.phase === 'flight') goalie(way, inp.aimY);
  if (penalty.phase === 'result' || penalty.phase === 'over') now.clock += dt;
  settle(inp);
}
/** You, with one on its way: off you go, the moment you say which way */
function goalie(way: -1 | 0 | 1, up: number) {
  const shot = now.shot!;
  const there = shot.T * (1 - KEEP_D / SPOT);
  const left = there - now.clock;
  if (!now.dive && left > 0.02) {
    if (way) {
      now.dive = yourDive(now.line, way, up, left);
      now.at = now.clock;
      now.waving = -1;
      handsTo(now.dive, shot, penalty.rival ? DUEL_HELP : penalty.hard ? HARD_HELP : HELP);
      penalty.onto = Math.sign(shot.s - now.line) === way;
      tellDive(shot);
      const g = penalty.goal!;
      sfx('jump', g.x, g.y, g.z, 0.8);
    } else if (left < 0.3 && Math.abs(shot.s - now.line) < AT_YOU) {
      // straight at you: that's yours without being asked
      now.dive = { from: now.line, way: 0, hs: shot.s, hy: clamp(shot.y, 0.2, 2.4), T: Math.max(0.16, left), rise: 9 };
      now.at = now.clock;
      penalty.onto = true;
      tellDive(shot);
    }
  }
  // up or down, a moment after the way
  const d = now.dive;
  if (d?.way && now.clock - now.at < 0.12 && Math.abs(up) > 0.4) {
    const to = up > 0 ? 1.95 : 0.3;
    if (d.said === to) return;
    d.said = d.hy = to;
    handsTo(d, shot, penalty.rival ? DUEL_HELP : penalty.hard ? HARD_HELP : HELP);
    tellDive(shot);
  }
}

/* --- Against a friend ------------------------------------------------------------------------------ */

/** What's said and heard while nobody's striking it: are they set, and where you are on the line */
function withRival(r: Rival, dt: number) {
  r.got.ran += dt;
  const set = penalty.phase === 'set';
  const waiting = set && (r.ready < now.k || !r.here);
  if (waiting !== penalty.waiting) {
    penalty.waiting = waiting;
    changed();
  }
  if (set && !waiting) now.both += dt;
  const left = Math.ceil(SHOT_CLOCK - now.both);
  const hurry = set && penalty.turn === 'you' && left <= 9 ? Math.max(0, left) : -1;
  if (hurry !== penalty.hurry) {
    penalty.hurry = hurry;
    changed();
  }
  if (penalty.phase !== 'set' && penalty.phase !== 'run') return;
  now.told -= dt;
  if (now.told > 0) return;
  now.told = TELL;
  if (penalty.turn === 'them') r.say({ t: 'line', k: now.k, s: now.line, v: now.lineV, w: now.waving >= 0 ? 1 : 0 });
  else if (penalty.phase === 'run') r.say({ t: 'run', k: now.k, c: Math.min(0, now.clock) });
}

/** Their run at it, as it's heard: kept up with, and struck when they've struck it */
function theirRun(r: Rival, dt: number) {
  const heard = r.got.run?.k === now.k ? r.got.run : null;
  const kick = r.got.kick?.k === now.k ? r.got.kick : null;
  if (penalty.phase === 'set' && (heard || kick)) {
    penalty.phase = 'run';
    penalty.t = 0;
    now.clock = Math.min(heard?.c ?? -0.2, -0.1);
    changed();
  } else if (penalty.phase === 'run') {
    now.clock += dt;
    if (kick) {
      // (gone: the last of the run in as long as it takes to see)
      now.clock += dt * 1.5;
      if (!now.shot && now.clock > -0.05) {
        const [vs, vy, vd, curl, s, y, T] = kick.shot;
        now.shot = { vs, vy, vd, curl, s, y, T };
        penalty.chip = !!kick.chip;
        penalty.tapped = kick.hot ? 'green' : null;
      }
    } else {
      // (where they'd have got to by now, never quite there till it's heard they are)
      const to = Math.min(-0.04, (heard?.c ?? now.clock) + r.got.ran);
      now.clock = Math.min(-0.03, now.clock + (to - now.clock) * Math.min(1, dt * 9));
    }
  } else if (penalty.phase === 'flight') now.clock += dt;
}

/** Tell them which way you've gone (and again, if you've said higher or lower since) */
function tellDive(shot: Shot) {
  const r = penalty.rival;
  const d = now.dive!;
  if (!r) return;
  r.say({ t: 'dive', k: now.k, d: [d.from, d.way, d.hs, d.hy, d.T, d.rise], at: now.at });
  // (gone for it: now you can see where it was going)
  penalty.mark = { s: shot.s, y: clamp(shot.y, R, GOAL.height + 1.2) };
}

/** Their dive, as it's heard: a moment late, so quicker, to be there when they were */
function theirDive(r: Rival) {
  const m = r.got.dive;
  if (m?.k !== now.k) return;
  const [from, way, hs, hy, T, rise] = m.d;
  const d = now.dive;
  if (d) {
    d.hs = hs;
    d.hy = hy;
    return;
  }
  now.at = Math.max(m.at, now.clock - 0.03);
  now.dive = { from: now.line, way: way as -1 | 0 | 1, hs, hy, T: Math.max(0.16, T - (now.at - m.at)), rise };
  // (from where they were stood: near enough where they're drawn)
  if (Math.abs(from - now.line) < 0.08) now.dive.from = from;
}

/** Where the ball is as it gets to the keeper, and once it's by them (m out) */
const AT_KEEPER = KEEP_D + 0.42;
const BY_KEEPER = KEEP_D - 0.16;

/**
 * The ball on by dt, in steps as fine as they're the same on both screens.
 * In goal, what you do about it goes back to them; taking it, it's held up
 * short of the keeper till you've heard.
 */
function flySteady(r: Rival, dt: number) {
  const mine = penalty.turn === 'you';
  if (mine) theirDive(r);
  const by = mine && r.got.by?.k === now.k ? r.got.by : null;
  // (heard nothing, for too long: nobody's touched it)
  const known = !mine || !!by || now.held > HELD;
  while (now.flown + FINE <= now.clock) {
    if (!known && fly.d < AT_KEEPER) {
      now.held += dt / Math.max(sim.rate, 0.05);
      now.clock = now.flown;
      sim.rate = Math.min(sim.rate, 0.1);
      return;
    }
    now.flown += FINE;
    const t = now.flown;
    ballStep(t, FINE, !mine);
    if (mine && by?.hit && !now.saved && t >= by.hit[0]) {
      [, fly.s, fly.y, fly.d] = by.hit;
      offHands(t);
    }
    if (!mine && !now.reported && (now.saved || fly.d < BY_KEEPER || t > 3)) {
      now.reported = true;
      r.say({ t: 'by', k: now.k, hit: now.saved ? [now.touchT, ...now.touchAt] : null });
    }
  }
  if (mine && known && penalty.phase === 'flight' && sim.rate < 0.8) sim.rate = 0.8;
}

/** Along the line at `want` (m/s), a step at a time */
function alongLine(want: number, dt: number) {
  now.lineV += (want - now.lineV) * Math.min(1, dt * 9);
  const was = now.line;
  now.line = clamp(now.line + now.lineV * dt, -ALONG, ALONG);
  if (Math.abs(now.line) === ALONG) now.lineV *= 0.5;
  now.step += (Math.abs(now.line - was) / PACE) * Math.PI * 2;
  // (stopped half way through one: it's finished, the feet back under them)
  if (Math.abs(now.lineV) < 0.25) {
    const whole = Math.ceil(now.step / (Math.PI * 2) - 0.02) * Math.PI * 2;
    now.step += (whole - now.step) * Math.min(1, dt * 9);
  }
}
/** How they're stood on the line just now, either of you: lower as the run comes on, and a little hop that lands as it's struck */
const stood: Stance = { v: 0, step: 0, low: 0, hop: 0 };
function stance(): Stance {
  const running = penalty.phase === 'run' || penalty.phase === 'flight';
  stood.v = now.lineV;
  stood.step = now.step;
  stood.low = running ? ease((now.clock + 1) / 0.8) : 0;
  stood.hop = running && now.clock > -0.27 && now.clock < -0.02 ? 0.055 * Math.sin((Math.PI * (now.clock + 0.27)) / 0.25) : 0;
  return stood;
}

/** When in a taker's 'kick' the foot's at the ball (fieldPlay's KICK_HIT) */
const KICK_AT = 0.24;

/** The ball's struck */
function strike() {
  const g = penalty.goal!;
  const b = cast.ball!;
  const mine = penalty.turn === 'you';
  // (timed or not is only known now; the way it was going is the way it goes)
  if (mine) now.shot = shotOf(penalty.aim, penalty.power ?? 0.22, { chip: penalty.chip, tapped: penalty.tapped, stutter: now.stutter > 0.05, luck: now.luck });
  const shot = now.shot!;
  // (struck so clean they're a moment late for it)
  if (mine && penalty.tapped === 'green' && now.dive && now.at > -0.1) now.at += 0.055;
  penalty.phase = 'flight';
  penalty.t = 0;
  penalty.ring = -1;
  now.clock = Math.max(0, now.clock);
  now.hitT = clock;
  penalty.hot = mine && penalty.tapped === 'green' ? 1 : clamp((-shot.vd - 15) / 14, 0.15, 0.7);
  if (penalty.chip) penalty.hot = 0;
  Object.assign(fly, { s: 0, y: R, d: SPOT, vs: shot.vs, vy: shot.vy, vd: shot.vd, in: false, on: true, curl: shot.curl });
  const [vx, vz] = [g.rx * shot.vs + g.ox * shot.vd, g.rz * shot.vs + g.oz * shot.vd];
  // (off the inside of the foot: turning over a little, and round, the way it bends; a chip, back under itself)
  spinAlong(b, vx, vz, penalty.chip ? -16 : shot.y < 0.5 ? 14 : -7, -clamp(shot.curl, -1.6, 1.6) * 7);
  sfx('kick', b.x, b.y, b.z, penalty.chip ? 0.8 : penalty.tapped === 'green' ? 2 : 1.5);
  if (penalty.tapped === 'green') arena.shake = Math.max(arena.shake, 0.3);
  const r = penalty.rival;
  if (r) {
    // (in both your times: theirs to see it and go, and yours for it to come back)
    const T = shot.T * (1 - KEEP_D / SPOT);
    if (mine) {
      r.say({ t: 'kick', k: now.k, shot: [shot.vs, shot.vy, shot.vd, shot.curl, shot.s, shot.y, shot.T], chip: penalty.chip ? 1 : 0, hot: penalty.tapped === 'green' ? 1 : 0 });
      sim.rate = clamp(T / (T / DUEL_RATE + r.lag + 0.05), 0.35, DUEL_RATE);
    } else {
      sim.rate = DUEL_RATE;
      if (penalty.tapped === 'green') penalty.hot = 1;
    }
    now.clock = 0;
    now.flown = 0;
  } else if (!mine) {
    // (on its way to you: where it's going, and a moment to go and get it)
    const round = penalty.kicks.them.length + 1;
    // (hard mode: hardly slowed at all, and nothing said about it)
    sim.rate = penalty.hard ? PRO.slow : lerp(SLOW[0], SLOW[1], clamp((round - 1) / (SLOW[2] - 1), 0, 1));
    penalty.mark = { s: shot.s, y: clamp(shot.y, R, GOAL.height + 1.2) };
    // (one that's straight at you is yours already)
    penalty.onto = Math.abs(shot.s - now.line) <= AT_YOU;
    penalty.way = round <= 2 && !penalty.hard && Math.abs(shot.s - now.line) > AT_YOU ? (shot.s > now.line ? '←' : '→') : '';
  }
  stands.flash = Math.max(stands.flash, 0.8);
  changed();
}

/** The ball on by dt: the air, the grass, the frame, the net, the keeper */
function flyBall(dt: number) {
  const n = Math.min(24, Math.max(2, Math.ceil((Math.hypot(fly.vs, fly.vy, fly.vd) * dt) / 0.05)));
  const h = dt / n;
  const from = now.clock - dt;
  for (let i = 0; i < n; i++) ballStep(from + h * (i + 1), h, true);
}

/** On by h, to `t` seconds from the strike (`touch`: and off the keeper, if they've got to it) */
function ballStep(t: number, h: number, touch: boolean) {
  const g = penalty.goal!;
  {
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
    if (hit === 'net') {
      sfx('net', cast.ball!.x, cast.ball!.y, cast.ball!.z, Math.min(1.5, hard / 12));
      arena.shake = Math.max(arena.shake, Math.min(0.5, hard / 45));
    }
    else if (hit) {
      now.wood = true;
      sfx('doink', cast.ball!.x, cast.ball!.y, cast.ball!.z, Math.min(1.4, 0.4 + hard / 16));
      rolling(-0.5);
    }
    if (touch && !now.saved && now.dive && penalty.phase === 'flight') parried(t, prev);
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
  offHands(t);
}

/** Off the hands: out, and on wide of the post it was going for */
function offHands(t: number) {
  const d = now.dive;
  now.saved = true;
  now.touchT = t;
  now.touchAt = [fly.s, fly.y, fly.d];
  const hard = Math.abs(fly.vd);
  const way = d?.way || Math.sign(fly.s) || 1;
  fly.vd = 2.4 + 0.14 * hard;
  fly.vs = way * (d?.way ? 2.6 + 0.12 * hard : 1.2) + fly.vs * 0.15;
  fly.vy = fly.y > 1.6 ? 3.4 : 1.9;
  fly.curl = 0;
  const b = cast.ball!;
  sfx('catch', b.x, b.y, b.z, 1.4);
  sfx('bounce', b.x, b.y, b.z, 0.8);
  arena.shake = Math.max(arena.shake, penalty.turn === 'them' ? 0.5 : 0.25);
  penalty.hot = 0;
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
    if (!v) return;
    // (against a friend, the keeper has the last word on it)
    const r = penalty.rival;
    if (r && penalty.turn === 'them') r.say({ t: 'res', k: now.k, v: v as How });
    decide(r && penalty.turn === 'you' && r.got.res?.k === now.k ? r.got.res.v : v);
    return;
  }
  if (penalty.phase !== 'result') return;
  amend();
  // on with it: a press, once it's sunk in
  if (penalty.t > WAITS[penalty.turn][penalty.verdict === 'goal' ? 0 : 1] || (inp.press && penalty.t > 0.9)) {
    if (!showAgain()) next();
  }
}
/** How long what comes after a kick goes on: after a goal, and after one that isn't (s) */
const WAITS = { you: [4.3, 3.1], them: [3.0, 3.7] };

/** The keeper's word has come since, and it isn't what it looked like from here */
function amend() {
  const r = penalty.rival;
  const res = r && penalty.turn === 'you' && r.got.res?.k === now.k ? r.got.res.v : null;
  if (!res || res === penalty.verdict) return;
  const mine = penalty.kicks.you;
  penalty.verdict = res;
  mine[mine.length - 1] = res === 'goal' ? 'goal' : res === 'saved' ? 'saved' : 'missed';
  penalty.winner = winnerOf(penalty.kicks.you, penalty.kicks.them);
  changed();
}

function decide(v: Verdict) {
  const mine = penalty.turn === 'you';
  const goal = v === 'goal';
  sim.rate = 1;
  penalty.mark = null;
  penalty.way = '';
  penalty.verdict = v;
  penalty.phase = 'result';
  penalty.t = 0;
  penalty.kicks[penalty.turn].push(goal ? 'goal' : v === 'saved' ? 'saved' : 'missed');
  if (mine) {
    penaltyStats.taken++;
    if (goal) penaltyStats.scored++;
  } else {
    penaltyStats.faced++;
    if (v === 'saved') penaltyStats.saved++;
  }
  saveStats();
  if (mine) {
    if (goal) say(penalty.chip ? 'Panenka!' : now.wood ? 'In off the woodwork!' : 'GOAL!', 'big');
    else say(v === 'saved' ? 'Saved!' : v === 'post' ? 'Off the woodwork!' : v === 'over' ? 'Over the bar!' : 'Wide!', 'bad');
  } else {
    if (goal) say(penalty.rival ? 'They score' : `${penalty.taker} scores`, 'bad');
    else say(v === 'saved' ? 'WHAT A SAVE!' : v === 'post' ? 'Off the woodwork!' : v === 'over' ? 'Over the bar!' : 'Wide!', 'big');
  }
  penalty.winner = winnerOf(penalty.kicks.you, penalty.kicks.them);
  erupt(mine === goal ? 'us' : 'them', penalty.winner ? 1 : mine && !goal ? 0.85 : 0.95);
  // whoever's it is, off the line and up with it; and the others
  const ours = mine === goal;
  for (const [list, up] of [
    [cast.mates, ours],
    [cast.takers, !ours],
  ] as const)
    for (const w of list) {
      if (!mine && w === takerNow()) continue;
      setMove(w, up ? 'cheer' : 'rue');
      if (up) bounce(w, 1);
    }
  // (a keeper who's saved it is up sooner to enjoy it)
  if (mine && v === 'saved' && now.dive) now.dive.rise = Math.min(now.dive.rise, now.clock - now.at + 0.5);
}

/** Someone off the ground with it */
function bounce(w: Person, how: number) {
  if (w.hop > 0) return;
  w.vy = (2 + Math.random()) * how;
  w.hop = 0.01;
}

function next() {
  const { you: a, them: b } = penalty.kicks;
  // (the room keeps no more than so many: nobody's ever got there)
  if (!penalty.winner && !(penalty.rival && Math.max(a.length, b.length) >= MOST_KICKS)) {
    begin(penalty.turn === 'you' ? 'them' : 'you');
    if (a.length === KICKS && b.length === KICKS) say('Sudden death', 'big');
    return;
  }
  finish(penalty.winner);
}

/** Over: you in the middle of your side with the cup, or on your own (nobody's won it, if they left) */
function finish(winner: Side | null) {
  const g = penalty.goal!;
  const won = winner === 'you' || !winner;
  tape.drop();
  penalty.phase = 'over';
  penalty.t = 0;
  penalty.cup = winner === 'you';
  if (penalty.hard && winner === 'you') penalty.beat = beatHard('penalty') ? 'first' : 'again';
  penalty.hot = 0;
  penalty.ring = -1;
  if (winner) {
    penaltyStats.played++;
    if (won) penaltyStats.won++;
    saveStats();
  }
  fly.on = false;
  Object.assign(fly, { s: 0, y: R, d: SPOT, vs: 0, vy: 0, vd: 0 });
  now.dive = null;
  now.party = null;
  arena.save = null;
  arena.cut = true;
  arena.puppet = null;
  Object.assign(you, { s: 0, d: 14, face: heading(g, 0, 1), up: 0, roll: 0, speed: 0, air: false });
  cast.mates.forEach((w, i) => {
    const a = [-1.0, 1.0, -0.55, 0.55][i % 4];
    if (won) put(w, a * 1.35, 13.35 - (i > 1 ? 0.55 : 0), a * 0.5, 19, true);
    else put(w, -4.5 - i * 0.9, 19 + (i % 2) * 0.8, -3, 0, true);
    setMove(w, won ? 'cheer' : 'slump');
  });
  cast.takers.forEach((w, i) => {
    if (won) put(w, 8 + i * 1.1, 17 + (i % 2), 6, 30, true);
    else put(w, 2.4 + i * 0.85, 5.2 + (i % 2) * 0.7, 2.5, 20, true);
    setMove(w, won ? 'slump' : 'cheer');
  });
  put(cast.keeper!, won ? 5.5 : 3.8, won ? 6 : 6.6, 0, 20, true);
  setMove(cast.keeper!, won ? 'slump' : 'roar');
  cast.keeper!.play!.save = null;
  sfx('whistle', g.x, g.y + 1.5, g.z, 1);
  if (!winner) {
    setMove(cast.keeper!, 'none');
    return;
  }
  erupt(won ? 'us' : 'them', 1);
  if (won) stands.tape = 0;
  say(won ? 'You win the shootout!' : penalty.rival ? 'They win the shootout' : 'They win the shootout', won ? 'big' : 'bad');
}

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
  if (penalty.phase !== 'flight') penalty.hot *= Math.exp(-dt * 6);
}

/** A keeper's hands on it as it's saved: how much, and where (world) */
function saveTouch(): { w: number; at: [number, number, number] } | null {
  const d = now.dive;
  if (!d || !now.shot) return null;
  const g = penalty.goal!;
  // before it: where it'll come by; at it: where it did
  const near = nearKeeper(d, d.T, now.shot.s, now.shot.y);
  if (!now.saved && (near > 0.1 || now.clock > now.shot.T)) return null;
  const t = now.saved ? now.clock - now.touchT : now.clock - now.shot.T * (1 - KEEP_D / SPOT);
  const w = strikeWeight(t, 0.2, 0.28);
  if (w <= 0) return null;
  const [s, y, dd] = now.saved ? now.touchAt : [now.shot.s, now.shot.y, KEEP_D];
  const [x, z] = goalWorld(g, s, dd);
  return { w, at: [x, g.y + y, z] };
}

/** The hands on the ball as it's saved, and their foot through it: live, or shown again */
function contacts() {
  const g = penalty.goal!;
  if (penalty.turn === 'them') {
    const w = takerNow();
    if (w.play!.move === 'kick') {
      const [bx, bz] = goalWorld(g, 0, SPOT);
      touch(w, 'foot', bx, g.y + R, bz, R, -1, strikeWeight(now.clock, 0.14, 0.05));
    }
  }
  const into = now.dive ? now.clock - now.at : -1;
  if (!now.dive || into < 0) return;
  const on = saveTouch();
  if (!on) return;
  if (penalty.turn === 'you') touch(cast.keeper!, 'hold', ...on.at, R, 0, on.w);
  else if (arena.pose === 'save') touchYou(...on.at, on.w, false, 0);
}

function placeKeeper(dt: number) {
  const k = cast.keeper!;
  const p = k.play!;
  if (penalty.turn !== 'you' || penalty.phase === 'over') {
    contacts();
    return;
  }
  const g = penalty.goal!;
  const into = now.dive ? now.clock - now.at : -1;
  const out = yawTo(g.x, g.z, g.x + g.ox, g.z + g.oz);
  p.pace = 0;
  k.vy = 0;
  if (now.dive && into >= 0) {
    const a = diveAt(now.dive, into);
    const [x, z] = goalWorld(g, a.s, KEEP_D);
    k.home = [x, z, out];
    k.yaw = out;
    k.hop = Math.max(0, a.up);
    // (up again, and it was theirs: they've something to say about it)
    if (penalty.phase === 'result' && into > now.dive.rise + 0.9) {
      p.roll = 0;
      p.save = null;
      const to = penalty.verdict === 'goal' ? 'rue' : 'roar';
      if (p.move !== to) setMove(k, to);
      return;
    }
    // (the crowd's figures tip to their right for a turn about the way they face: here, to −s)
    p.roll = -a.roll;
    p.save = now.dive;
    if (p.move !== 'save') setMove(k, 'save');
    p.t = into;
    contacts();
    return;
  }
  // up on the toes, a step this way and a step back; and now and then
  // jumping with the arms up, to give you something to think about
  const r = penalty.rival;
  const waiting = penalty.phase === 'walk' || penalty.phase === 'set' || (!!r && penalty.phase === 'run');
  if (r && !now.dive) {
    // (a friend's: where they say they are, and waving when they are)
    const at = r.got.line?.k === now.k ? r.got.line : null;
    const far = (at?.s ?? 0) - now.line;
    alongLine(Math.abs(far) > 0.02 ? clamp(far * 9 + (at?.v ?? 0) * 0.5, -STEP * 1.3, STEP * 1.3) : 0, dt);
    if (at?.w && now.antic < 0) now.antic = now.sway;
    now.anticAt = Infinity;
  } else if (!now.dive) {
    if (now.sway > now.lineAt) {
      now.lineTo = waiting && Math.abs(now.lineTo) < 0.1 ? rand(0.25, 0.42) * (Math.random() < 0.5 ? -1 : 1) : 0;
      now.lineAt = now.sway + rand(0.8, 1.7);
    }
    const to = penalty.phase === 'run' ? 0 : now.lineTo;
    const far = to - now.line;
    alongLine(now.antic < 0 && Math.abs(far) > 0.05 && now.clock < -0.3 ? Math.sign(far) * THEIR_STEP * clamp(Math.abs(far) / 0.2, 0.3, 1) : 0, dt);
  }
  p.save = null;
  p.stance = { ...stance() };
  const a = stanceAt(p.stance, now.sway);
  const [x, z] = goalWorld(g, now.line + a.s, KEEP_D);
  k.home = [x, z, out];
  if (now.antic < 0 && waiting && now.sway > now.anticAt) now.antic = now.sway;
  if (now.antic >= 0) {
    const t = now.sway - now.antic;
    if (t < 1.5 && waiting) {
      if (p.move !== 'taunt') setMove(k, 'taunt');
      k.hop = Math.max(0, partyAt('taunt', p.t, frame, k.seed).lift);
      return;
    }
    now.antic = -1;
    now.anticAt = now.sway + rand(2.4, 4.5);
  }
  k.hop = Math.max(0, a.up);
  if (p.move !== 'save') setMove(k, 'save');
  p.t = -1;
}

/** Running off after a goal: how fast, and off the ground, turned about and
    posed how, `r` seconds in. Whoever's it is */
type Off = { v: number; up: number; spin: number; pose: Party | 'soar' | 'none' };
const off_: Off = { v: 0, up: 0, spin: 0, pose: 'none' };
function offAt(r: number): Off {
  const o = off_;
  const run = 5.2 * (1 - Math.exp(-r / 0.35));
  o.up = o.spin = 0;
  if (!now.party || now.partyAt < 0 || r < now.partyAt) {
    o.v = run;
    o.pose = 'none';
    return o;
  }
  const q = r - now.partyAt;
  o.pose = now.party;
  if (now.party === 'soar') {
    o.v = run;
    return o;
  }
  const f = partyAt(now.party, q, frame);
  o.up = f.lift;
  o.spin = f.spin;
  o.v =
    now.party === 'slide'
      ? run * Math.exp(-Math.max(0, q - 0.12) / 0.55)
      : now.party === 'leap'
        ? run * (q < LEAP[0] ? 1 - 0.55 * (q / LEAP[0]) : 0.45 * clamp(1 - (q - LEAP[1]) / 0.12, 0, 1))
        : Math.max(1.15, run * Math.exp(-q / 0.3));
  return o;
}
/** What the arrows pick, after a goal */
const PICKS: { x: number; y: number; party: Party | 'soar' }[] = [
  { x: -1, y: 0, party: 'slide' },
  { x: 1, y: 0, party: 'soar' },
  { x: 0, y: 1, party: 'leap' },
  { x: 0, y: -1, party: 'ear' },
];
/** How long after a goal you're off celebrating, and how long after that you have to say how */
const OFF_AT = 0.5;
const CHOOSE = 1.15;
const lastWay = { s: 0, d: 0 };

/** You: up to the ball and through it, off after a goal; or on the line */
function placeYou(dt: number, inp: PenaltyYou) {
  const g = penalty.goal!;
  const was = { s: you.s, d: you.d };
  let own = false;
  you.air = false;
  const res = penalty.phase === 'result';
  if (penalty.phase === 'intro') {
    // in the line, arm in arm with the rest of them
    you.s = -LINE_GAP * 0.5;
    you.d = LINE_D;
    you.face = heading(g, 0, -1);
    you.speed = 0;
    setPose('arms');
    own = true;
  } else if (penalty.phase === 'over') {
    setPose(penalty.winner === 'you' ? 'trophy' : penalty.winner ? 'slump' : 'breath');
    you.up = penalty.winner === 'you' ? Math.max(0, partyAt('trophy', arena.poseT, frame).lift) : 0;
    you.speed = 0;
    own = true;
  } else if (penalty.turn === 'you') {
    const [fs, fd] = kickWay();
    const u = penalty.phase === 'set' || penalty.phase === 'walk' ? 0 : penalty.phase === 'run' ? clamp(1 + now.clock / RUN, 0, 1) : 1;
    const k = stride(u);
    const c = clamp(now.clock / 0.36, 0, 1);
    const back = YOUR_BACK + RUN_BACK * (1 - k) - (penalty.phase === 'flight' || res ? CARRY * c * (2 - c) : 0);
    const side = YOUR_SIDE + RUN_SIDE * (1 - k);
    const done = res ? penalty.t : 0;
    const choosing = penalty.choosing;
    penalty.choosing = false;
    if (penalty.verdict === 'goal' && done > OFF_AT) {
      // off round toward your own side, and down on your knees, or up in the air, or whatever you like
      own = true;
      const r = done - OFF_AT;
      if (!now.party) {
        const pick = PICKS.find((p) => (p.x ? inp.aimX * p.x > 0.5 : inp.aimY * p.y > 0.5));
        if (pick && r > 0.1) now.party = pick.party;
        else if (r > CHOOSE) now.party = PICKS[Math.floor(Math.random() * PICKS.length)].party;
        if (now.party) penalty.rival?.say({ t: 'yay', k: now.k, n: PICKS.findIndex((p) => p.party === now.party) });
      }
      if (now.party && now.partyAt < 0) now.partyAt = Math.max(r, 0.4);
      penalty.choosing = !now.party;
      const o = offAt(r);
      const a = now.way + 0.3 * ease(r / 1.6);
      lastWay.s = -Math.sin(a);
      lastWay.d = Math.cos(a);
      you.s = was.s + lastWay.s * o.v * dt;
      you.d = was.d + lastWay.d * o.v * dt;
      you.up = o.up;
      you.air = o.up > 0.05;
      you.face = heading(g, lastWay.s, lastWay.d) + o.spin * Math.PI * 2;
      setPose(o.pose);
    } else {
      // (behind it is −f; its left is a quarter turn on: goal.ts's axes)
      you.s = -fs * back + fd * side;
      you.d = SPOT - fd * back - fs * side;
      you.face = heading(g, fs, fd);
      you.up = 0;
      if (penalty.phase === 'walk' || penalty.phase === 'set') setPose('breath');
      else if (res && penalty.verdict !== 'goal' && done > 0.25) setPose('rue');
      else setPose('none');
    }
    if (choosing !== penalty.choosing) changed();
  } else {
    // in goal, on your toes; or on your way
    const into = now.dive ? now.clock - now.at : -1;
    you.d = KEEP_D;
    you.face = heading(g, 0, 1);
    arena.save = null;
    own = true;
    if (now.dive && into >= 0) {
      const a = diveAt(now.dive, into);
      you.s = a.s;
      you.up = a.up;
      you.roll = a.roll;
      you.air = a.up > 0.02 || Math.abs(a.roll) > 0.05;
      you.speed = 0;
      const up = into > (now.dive.way ? now.dive.rise + 0.86 : now.dive.T + 0.75);
      if (up) {
        you.up = 0;
        setPose(penalty.verdict === 'goal' ? 'rue' : 'roar');
      }
      else {
        arena.save = now.dive;
        setPose('save');
        arena.poseT = into;
        contacts();
      }
    } else {
      arena.stance = { ...stance() };
      const a = stanceAt(arena.stance, arena.poseT);
      you.s = now.line + a.s;
      you.up = you.roll = 0;
      if (now.waving >= 0) {
        setPose('taunt');
        you.up = Math.max(0, partyAt('taunt', arena.poseT, frame).lift);
      } else if (res && penalty.t > 0.2) setPose(penalty.verdict === 'goal' ? 'rue' : 'roar');
      else {
        setPose('save');
        you.up = a.up;
        you.air = arena.stance.hop > 0.02;
      }
      you.speed = 0;
    }
  }
  if (penalty.turn === 'you' || penalty.phase === 'over' || penalty.phase === 'intro') {
    you.roll = 0;
    arena.save = null;
  }
  if (!own || penalty.turn === 'you') {
    const v = penalty.phase === 'set' || penalty.phase === 'over' || penalty.phase === 'walk' || penalty.phase === 'intro' ? 0 : Math.hypot(you.s - was.s, you.d - was.d) / dt;
    // (put on your mark, you haven't run there; and sliding, or in the air, it isn't your legs)
    you.speed = v < 9 && arena.pose !== 'slide' && !you.air ? v : 0;
  }
  const [x, z] = goalWorld(g, you.s, you.d);
  arena.roll = you.roll;
  arena.puppet = { x, y: g.y + you.up, z, facing: you.face, speed: you.speed, airborne: you.air, done: false };
}

/** The two teams: whoever's just scored off celebrating, and everyone else up and down with it */
function placeSides(dt: number) {
  const res = penalty.phase === 'result';
  if (res && penalty.turn === 'them' && penalty.verdict === 'goal' && penalty.t > OFF_AT) {
    const w = takerNow();
    const p = w.play!;
    const r = penalty.t - OFF_AT;
    const yay = penalty.rival?.got.yay;
    if (!now.party && yay?.k === now.k && PICKS[yay.n]) {
      now.party = PICKS[yay.n].party;
      now.partyAt = Math.max(r, 0.4);
    } else if (!now.party && (!penalty.rival || r > CHOOSE + 0.6)) {
      now.party = PICKS[Math.floor(Math.random() * PICKS.length)].party;
      now.partyAt = Math.max(r, rand(0.7, 1.0));
    }
    const o = offAt(r);
    const a = now.way + 0.3 * ease(r / 1.6);
    lastWay.s = Math.sin(a);
    lastWay.d = Math.cos(a);
    them[0] += lastWay.s * o.v * dt;
    them[2] += lastWay.d * o.v * dt;
    them[1] = o.up;
    put(w, them[0], them[2], them[0] + lastWay.s, them[2] + lastWay.d);
    p.pace = o.pose === 'slide' || o.up > 0.05 ? 0 : o.v;
    w.hop = Math.max(0, o.up);
    w.vy = 0;
    w.spin = o.spin * Math.PI * 2;
    if (p.move !== o.pose) setMove(w, o.pose);
  } else if (res && penalty.turn === 'them' && penalty.t > 0.35) {
    const w = takerNow();
    w.play!.pace = 0;
    if (w.play!.move !== 'rue') setMove(w, 'rue');
  }
  if (res || penalty.phase === 'over')
    for (const w of everyone()) if (w.play!.move === 'cheer' && Math.random() < dt * 1.7) bounce(w, 0.95);
}

/* --- Showing it again ------------------------------------------------------------------------------ */

/** What's kept of it goes on this long after it's settled (s) */
const KEEP_AFTER = 0.62;
const PANELS = ['back', 'left', 'right', 'roof'] as const;

const tape = makeReplay({
  // their keeper, and whoever's taking theirs
  cast: 2,
  who: (j) => (j ? takerNow() ?? null : cast.keeper),
  ball: () => cast.ball,
  // seconds since the strike; how far tipped over you are, and they are, and
  // whether either's diving; the net, where it's pushed out; the streak
  extra: 16,
  keep: (x) => {
    const n = penalty.goal!.net;
    x[0] = now.clock;
    x[1] = arena.roll;
    x[2] = arena.save ? 1 : 0;
    x[3] = cast.keeper!.play!.roll ?? 0;
    x[4] = cast.keeper!.play!.save ? 1 : 0;
    x[5] = n.s;
    x[6] = n.y;
    x[7] = n.d;
    x[8] = PANELS.indexOf(n.panel);
    x[9] = n.out;
    x[10] = n.v;
    x[11] = penalty.hot;
    const st = penalty.turn === 'you' ? cast.keeper!.play!.stance : arena.stance;
    x[12] = st?.v ?? 0;
    x[13] = st?.step ?? 0;
    x[14] = st?.low ?? 0;
    x[15] = st?.hop ?? 0;
  },
  put: (a, b, k) => {
    const n = penalty.goal!.net;
    now.clock = lerp(a[0], b[0], k);
    arena.roll = lerp(a[1], b[1], k);
    arena.save = a[2] ? now.dive : null;
    const p = cast.keeper!.play!;
    p.roll = lerp(a[3], b[3], k);
    p.save = a[4] ? now.dive : null;
    n.s = a[5];
    n.y = a[6];
    n.d = a[7];
    n.panel = PANELS[a[8]] ?? 'back';
    n.out = lerp(a[9], b[9], k);
    n.v = a[10];
    // (held where it was: it doesn't swing on its own while it's shown)
    n.held = true;
    penalty.hot = a[11];
    const st: Stance = { v: a[12], step: lerp(a[13], b[13], k), low: lerp(a[14], b[14], k), hop: lerp(a[15], b[15], k) };
    if (penalty.turn === 'you') cast.keeper!.play!.stance = st;
    else arena.stance = st;
  },
});

/** The cuts of one: from where, how much of it, how fast, and how slow as it gets there (on the game's clock, s) */
type Cut = { view: View; from: number; to: number; rate: number; slow: number };
let cuts: Cut[] = [];
let cutI = 0;
/** what's been heard again of this cut */
let heard = 0;

/** Every goal of yours and every save, anything off the woodwork, and the
    kick that settles it: again, slower, from somewhere better */
function showAgain(): boolean {
  if (noReplays() || !now.shot) return false;
  const { verdict: v, turn, winner } = penalty;
  const mine = turn === 'you';
  const worth = mine ? v === 'goal' || v === 'post' || !!winner : v === 'saved' || v === 'post' || !!winner;
  if (!worth) return false;
  const hit = now.hitT;
  const there = hit + now.shot.T;
  const fine = mine && v === 'goal' && (penalty.tapped === 'green' || penalty.chip || now.wood || !!winner || (Math.abs(now.shot.s) > 2.6 && now.shot.y > 1.5));
  cuts = [];
  if (fine) cuts.push({ view: 'again low', from: hit - 0.5, to: hit + Math.min(0.42, now.shot.T * 0.85), rate: 0.6, slow: 0.6 });
  if (v === 'saved') cuts.push({ view: 'again post', from: hit - 0.12, to: there + 0.7, rate: 0.5, slow: 0.18 });
  else cuts.push({ view: 'again net', from: hit - 0.2, to: there + 0.6, rate: 0.5, slow: 0.2 });
  if (!tape.start(cuts[0].from, 0.4)) return false;
  cutI = 0;
  penalty.replay = true;
  penalty.choosing = false;
  penalty.banner = null;
  penalty.timing = null;
  cutTo();
  return true;
}

function cutTo() {
  tape.st.t = Math.max(tape.st.t0, cuts[cutI].from);
  tape.st.i = 0;
  heard = 0;
  arena.cut = true;
  now.viewT = 0;
  penalty.view = cuts[cutI].view;
  // (from the first frame of it: everyone's put where they were, and the camera with them)
  tape.step(1e-6, false);
  placeCamera(0);
  changed();
}

function stepReplay(dt: number, inp: PenaltyYou) {
  const c = cuts[cutI];
  const skip = inp.press && tape.st.real > 0.35;
  const on = !skip && tape.step(dt, false);
  if (!on || tape.st.t >= c.to) {
    if (on && cutI < cuts.length - 1) {
      cutI++;
      cutTo();
      return;
    }
    tape.stop();
    sim.rate = 1;
    penalty.replay = false;
    next();
    // (there from this frame, not the next)
    place(dt, { press: false, aimX: 0, aimY: 0 });
    return;
  }
  const t = tape.st.t;
  const b = cast.ball!;
  turnBall(b, dt);
  contacts();
  const there = now.hitT + now.shot!.T;
  if (heard < 1 && t >= now.hitT) {
    heard = 1;
    if (t - now.hitT < 0.1) sfx('kick', b.x, b.y, b.z, 1.4);
  }
  if (heard < 2 && t >= there + 0.02) {
    heard = 2;
    sfx(penalty.verdict === 'saved' ? 'catch' : penalty.verdict === 'goal' ? 'net' : 'doink', b.x, b.y, b.z, 1.4);
    arena.shake = Math.max(arena.shake, 0.3);
  }
  // slowest as it gets there
  const near = ease(1 - clamp((Math.abs(t - there - 0.02) - 0.07) / 0.16, 0, 1));
  sim.rate = lerp(c.rate, c.slow, near);
  const real = dt / Math.max(sim.rate, 0.05);
  placeCamera(real);
  stepStands(real, { tense: 0, swell: 0, chant: 0.5, jeer: 0 });
}

/* --- The camera -------------------------------------------------------------------------------------- */

/** Which camera's on */
function viewNow(): View {
  const { phase, t, turn, verdict } = penalty;
  const mine = turn === 'you';
  if (phase === 'intro') return t < 3.3 ? 'sweep' : 'line';
  if (phase === 'walk') {
    const first = t < facesFor() * 0.5;
    return mine ? (first ? 'keeper' : 'you') : first ? 'you in goal' : 'taker';
  }
  if (phase === 'over') return penalty.winner === 'them' ? 'beaten' : 'cup';
  if (phase === 'result') {
    if (mine) {
      if (verdict === 'goal') return t > OFF_AT + 0.4 ? 'off you go' : 'kick';
      if (t < 0.85) return 'kick';
      return verdict === 'saved' && t < 2 ? 'their keeper' : 'dejected';
    }
    if (verdict === 'goal') return t > OFF_AT + 0.45 ? 'off they go' : 'goalie';
    return t > 0.95 ? 'saved it' : 'goalie';
  }
  return mine ? 'kick' : 'goalie';
}

const scene: Scene = { view: 'kick', t: 0, aspect: 1.6, you: [0, 0, 0], them: [0, 0, 0], ball: [0, 0, 0], run: 0, gone: 0, way: [0, 1], side: 1, keeper: 0 };

function placeCamera(dt: number) {
  const g = penalty.goal!;
  const b = cast.ball!;
  const view = penalty.replay ? cuts[cutI].view : viewNow();
  if (view !== penalty.view) {
    penalty.view = view;
    now.viewT = 0;
    arena.cut = true;
    changed();
  } else now.viewT += dt;
  const puppet = arena.puppet;
  const [ps, pd] = puppet ? goalLocal(g, puppet.x, puppet.z) : [you.s, you.d];
  const [bs, bd] = goalLocal(g, b.x, b.z);
  scene.view = view;
  scene.t = now.viewT;
  scene.aspect = arena.aspect;
  scene.you = [ps, puppet ? puppet.y - g.y : 0, pd];
  scene.them = them;
  scene.ball = [bs, b.y - g.y, bd];
  const live = penalty.phase === 'run' || penalty.phase === 'flight' || penalty.phase === 'result';
  scene.run = live ? stride(clamp(1 + now.clock / (penalty.turn === 'you' ? RUN : THEIR_RUN), 0, 1)) : 0;
  scene.gone = live ? Math.max(0, now.clock) : 0;
  scene.way = [lastWay.s, lastWay.d];
  scene.keeper = now.dive && now.clock >= now.at ? diveAt(now.dive, now.clock - now.at).hips[0] : now.line;
  scene.side = (now.saved ? now.touchAt[0] : now.shot?.s ?? 0) < 0 ? -1 : 1;
  const { at, look, fov } = shotOn(scene);
  const [cx, cz] = goalWorld(g, at[0], at[2]);
  const [lx, lz] = goalWorld(g, look[0], look[2]);
  Object.assign(arena.cam, { x: cx, y: g.y + at[1], z: cz, lx, ly: g.y + look[1], lz, fov });
}

/** (for the tests, and PenaltyFx) the kick as it stands */
export const penaltyNow = () => ({ ...now, ball: fly, real: cast.ball, keeper: cast.keeper, takers: cast.takers, you, replay: tape.st });
