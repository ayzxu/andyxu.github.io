/* contest — a slam dunk contest, on any of the basketball courts: in it,
   there's a full house round it (DunkHall.tsx), you and three others, and
   five judges at a table with cards to hold up.

   It's run as the NBA's is (contestJudge.ts has the scoring): two dunks
   each, the best two totals to a final of two more, a dunk-off if that's
   level. For each of yours you say what it is, what it's over and how the
   ball gets to you, inside ninety seconds, and have three goes at it.

   The button runs you in, and jumps: let go of it (or press it again) at
   the mark on the floor. From there there's a press for each part of the
   dunk and one for the slam, in time as each comes round (`beats`): dead on
   and it's clean, near enough and it's untidy, and one never made at all and
   you've lost it. Held through the slam, you hang on the rim.

   A go at a dunk is contestDunk.ts's, worked out from its clock, so it can
   be shown again from anywhere. While it's on, you're where this says each
   frame (arena.puppet), and the others are drawn by DunkCast.tsx from
   `cast`. Around it: the cameras (contestShow.ts), the crowd's mood
   (stands.ts) and noise (crowdNoise.ts), and what's on screen
   (DunkHud.tsx). Ballgames' clock is the world's; this one keeps real time,
   and says how fast the world's goes. */

import { arena, leaveArena, type ArenaPose } from './arena';
import type { ArenaFlight } from './arena';
import { claimArea, releaseArea } from './keepOff';
import { attempts, averaged, chooses, feedsFor, hardened, hardness, judged, JUDGES, MISSED, possible, propOf, propsFor, RIVALS, totalOf, type FeedId, type Performed, type Plan, type PropId, type Rival } from './contestJudge';
import { atHall, attempt, ballAt, beatsOf, goUp, GOOD, headingIn, heldUpAt, inHall, landTime, lastChance, momentAt, propAt, rateAt, REACH, reaching, realBetween, RIM, runAt, slamTime, type Attempt, type Beat, type Hall, type Moment } from './contestDunk';
import { BENCH, shotOn, TABLE, type Scene, type View } from './contestShow';
import { CONTACT, DUNKS, type DunkId } from './dunks';
import { hooked } from './dunkRig';
import { moveOf } from './dunkMoves';
import { isHard } from './hardMode';
import { sfxInside as sfx } from './sfx';
import { sim } from './sim';
import { clearStands, erupt, stands, stepStands } from './stands';
import type { Hoop } from './venues';

/* --- Its rules ------------------------------------------------------------------------------------ */

/** Seconds to get one down in, goes at it, and dunks a round */
export const CLOCK = 90;
export const GOES = 3;
export const EACH = 2;
/** How near in time each press has to be (real s): dead on, good, and still something */
export const TIMING = { perfect: 0.05, good: 0.105, near: 0.18, hopeless: 0.34 };
/** What each is worth (0 … 1) */
export type Grade = 'perfect' | 'good' | 'near' | 'off' | 'miss';
export const WORTH: Record<Grade, number> = { perfect: 1, good: 0.82, near: 0.5, off: 0.2, miss: 0 };
export const GRADE_WORD: Record<Grade, string> = { perfect: 'Perfect', good: 'Good', near: 'Nearly', off: 'Way off', miss: 'Missed it' };

export type Phase = 'intro' | 'faces' | 'pick' | 'ready' | 'run' | 'after' | 'replay' | 'judges' | 'table' | 'final' | 'over';
export type Round = 1 | 2 | 3;
export type Dunker = {
  id: number;
  you: boolean;
  name: string;
  about: string;
  number: number;
  rival: Rival | null;
  /** each round's scores (the third's a dunk-off) */
  scores: [number[], number[], number[]];
};
type Tone = 'good' | 'bad' | 'info' | 'big';
export type Said = { text: string; tone: Tone; id: number };
/** One of the presses, as it went */
export type Mark = { grade: Grade; /** how early (−) or late, real s */ off: number };

export const contest = {
  on: false,
  hoop: null as Hoop | null,
  /** on your own, as many as you like */
  practice: false,
  /** against the better ones (basketball's hard mode, as it was when it began) */
  hard: false,
  phase: 'intro' as Phase,
  /** real seconds in this phase */
  t: 0,
  dunkers: [] as Dunker[],
  round: 1 as Round,
  /** who's in this round, in order; whose turn; and which dunk of theirs (0, 1) */
  field: [] as number[],
  turn: 0,
  nth: 0,
  /** what you've picked (or they have) */
  plan: { dunk: 'windmill', prop: 'none', feed: 'dribble' } as Plan,
  /** which of the three (the dunk, what it's over, the ball) the arrow keys are changing */
  row: 0,
  /** which go it is (1 … 3), and what's left on the clock (s) */
  go: 1,
  clock: CLOCK,
  /** the presses there are to get right, and how each went */
  beats: [] as Beat[],
  marks: [] as (Mark | null)[],
  /** how the last one ended */
  made: false,
  /** the judges' scores, and how many are showing; the dunk's */
  cards: [] as number[],
  shown: 0,
  score: null as number | null,
  banner: null as Said | null,
  /** a word on a press, just now */
  timing: null as Said | null,
  view: 'sweep' as View,
  /** being shown again */
  replay: false,
  /** what's been dunked and jumped so far, by whom */
  seen: { dunks: [] as DunkId[], props: [] as PropId[] },
  winner: null as number | null,
  /** how it was settled, if it was level after a dunk-off */
  settled: false,
  version: 0,
};

/** Someone drawn in the hall, in the world */
export type Actor = {
  kind: 'dunker' | 'judge' | 'friend';
  /** which of them: the dunker's id, the judge's, or how many friends along */
  n: number;
  shown: boolean;
  x: number;
  y: number;
  z: number;
  facing: number;
  speed: number;
  air: boolean;
  pose: ArenaPose;
  poseT: number;
  bounce: number;
  flight: ArenaFlight | null;
  dunk: DunkId;
  lost: boolean;
  hands: [number, number];
  /** holding the ball up for somebody: where */
  holds: [number, number, number] | null;
  /** what they've got in their hand (a card, a cup) */
  up: number;
};
const actor = (kind: Actor['kind'], n: number): Actor => ({ kind, n, shown: false, x: 0, y: 0, z: 0, facing: 0, speed: 0, air: false, pose: 'none', poseT: n * 1.7, bounce: 1, flight: null, dunk: 'power', lost: false, hands: [0, 0], holds: null, up: 0 });

/** What's drawn, this frame: everyone but you, the ball (and the other), what's in the lane, the rim */
export const stage = {
  hall: null as Hall | null,
  cast: [] as Actor[],
  balls: [{ x: 0, y: 0, z: 0, on: false }, { x: 0, y: 0, z: 0, on: false }],
  /** how fast it's turning (rad/s) */
  spin: 6,
  prop: 'none' as PropId,
  /** where its middle is, and which way the run comes over it (world) */
  propX: 0,
  propZ: 0,
  propYaw: 0,
  /** knocked down, this long ago (s; −1: it's standing) */
  propHit: -1,
  /** the drone: where, and whether it's still got the ball */
  drone: { on: false, x: 0, y: 0, z: 0, has: true },
  /** the mark on the floor to go up from: how far out, along the run; and how good a spot that'd be right now */
  mark: { on: false, x: 0, z: 0, yaw: 0 },
  /** the ball's just gone through (s ago; −1: not lately), and the rim pulled down by whoever's on it (0 … 1) */
  through: -1,
  through2: -1,
  hang: 0,
  /** the rim, or the board, hit: how hard, dying away */
  rattle: 0,
  /** ticker tape, since when */
  tape: -1,
};

/* --- Listening ---------------------------------------------------------------------------------------- */

const listeners = new Set<() => void>();
export function subscribeContest(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export const contestVersion = () => contest.version;
function changed() {
  contest.version++;
  listeners.forEach((f) => f());
}
let saidId = 0;
const say = (text: string, tone: Tone = 'info') => {
  contest.banner = { text, tone, id: ++saidId };
  changed();
};

/* --- What you've done (kept between visits) -------------------------------------------------------------- */

const KEPT = 'campus-dunk-contest';
export type ContestStats = { entered: number; won: number; best: number; bestWas: string; /** your best with each */ book: Partial<Record<DunkId, number>> };
function loadStats(): ContestStats {
  const none: ContestStats = { entered: 0, won: 0, best: 0, bestWas: '', book: {} };
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEPT) ?? 'null') as Partial<ContestStats> | null;
    if (!v || typeof v !== 'object') return none;
    const n = (x: unknown, most: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(most, x)) : 0);
    const book: ContestStats['book'] = {};
    for (const [k, s] of Object.entries(v.book ?? {})) if (k in DUNKS) book[k as DunkId] = n(s, 50);
    return { entered: n(v.entered, 1e6), won: n(v.won, 1e6), best: n(v.best, 50), bestWas: typeof v.bestWas === 'string' ? v.bestWas.slice(0, 80) : '', book };
  } catch {
    return none;
  }
}
export const contestStats = loadStats();
function saveStats() {
  try {
    globalThis.localStorage?.setItem(KEPT, JSON.stringify(contestStats));
  } catch {
    /* (not kept) */
  }
}

/* --- Who's where -------------------------------------------------------------------------------------------- */

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number) => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length) % a.length];

/** This go at it, and what's not anybody else's business */
const now = {
  at: null as Attempt | null,
  /** seconds into the run (the world's) */
  clock: 0,
  /** the button was down last frame */
  held: false,
  /** theirs: how far off each press is, and which goes wrong */
  off: [] as number[],
  miss: -1,
  /** what the judges have to go on */
  performed: null as Performed | null,
  cardT: 0,
  viewT: 0,
  /** the cuts of it being shown again: which, and how far in */
  cuts: [] as { view: View; from: number; to: number; rate: number }[],
  cut: 0,
  /** whoever's just been on: how they feel about it, and since when */
  mood: 'none' as ArenaPose,
  moodT: 0,
  /** where they ended up */
  spot: null as Moment | null,
  size: 1,
  /** how worked up everyone is about it (0 … 1) */
  hyped: 0,
};

export const theirSize = (r: Rival) => (r.look.build === 'f' ? 0.9 : 1);
export const dunkerNow = (): Dunker => contest.dunkers[contest.field[contest.turn] ?? 0] ?? contest.dunkers[0];
/** what each has, in the round that's on */
export const totalNow = (d: Dunker, round: Round = contest.round) => totalOf(d.scores[round - 1]);
/** The score that'd put whoever's up in front, if it's their last and that's known */
export function needed(): number | null {
  if (contest.practice || contest.round === 1) return null;
  const me = dunkerNow();
  const other = contest.field.map((i) => contest.dunkers[i]).find((d) => d !== me);
  const each = contest.round === 3 ? 1 : EACH;
  if (!other || me.scores[contest.round - 1].length !== each - 1 || other.scores[contest.round - 1].length !== each) return null;
  return Math.round((totalNow(other) - totalNow(me) + 0.1) * 10) / 10;
}

export function startContest(hoop: Hoop, practice = false) {
  if (contest.on) endContest();
  const hall: Hall = { x: hoop.x, y: hoop.y - RIM, z: hoop.z, nx: hoop.nx, nz: hoop.nz };
  stage.hall = hall;
  now.size = arena.size;
  Object.assign(contest, { on: true, hoop, practice, hard: !practice && isHard('hoops'), winner: null, settled: false, banner: null, timing: null });
  // (three of the six, whoever's turned up tonight)
  const pool = [...RIVALS];
  const rivals = practice ? [] : [0, 1, 2].map(() => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]).map((r) => (contest.hard ? hardened(r) : r));
  const you: Omit<Dunker, 'id'> = { you: true, name: 'YOU', about: 'Carnegie Mellon', number: 1, rival: null, scores: [[], [], []] };
  const all: Omit<Dunker, 'id'>[] = rivals.map((r) => ({ you: false, name: r.name, about: r.about, number: r.number, rival: r, scores: [[], [], []] }));
  // (you're never first up)
  all.splice(practice ? 0 : 1 + Math.floor(Math.random() * 3), 0, you);
  contest.dunkers = all.map((d, id) => ({ ...d, id }));
  contest.seen = { dunks: [], props: [] };
  stage.cast = [...contest.dunkers.filter((d) => !d.you).map((d) => actor('dunker', d.id)), ...JUDGES.map((_, i) => actor('judge', i)), ...Array.from({ length: 6 }, (_, i) => actor('friend', i))];
  // (the hall and all: nobody walks through it)
  const [cx, cz] = atHall(hall, 0, 8);
  claimArea('contest', { x: cx, z: cz, ux: hall.nx, uz: hall.nz, hu: 32, hv: 28 }, () => [], true);
  arena.on = true;
  arena.cut = true;
  arena.racket = false;
  arena.indoors = true;
  arena.yaw = headingIn(hall, 0, -1);
  clearStands(true);
  stage.tape = -1;
  if (!practice) {
    contestStats.entered++;
    saveStats();
  }
  begin(1, contest.dunkers.map((d) => d.id));
  to(practice ? 'pick' : 'intro');
  if (practice) setUp();
  sfx('buzzer', hoop.x, hoop.y, hoop.z, 0.7);
}

export function endContest() {
  if (!contest.on) return;
  Object.assign(contest, { on: false, hoop: null, banner: null, timing: null, replay: false, cards: [], shown: 0, score: null });
  now.at = null;
  stage.hall = null;
  stage.cast = [];
  for (const b of stage.balls) b.on = false;
  releaseArea('contest');
  leaveArena();
  clearStands(false);
  sim.rate = 1;
  changed();
}

export function againContest() {
  const h = contest.hoop;
  if (h) startContest(h, contest.practice);
}

function begin(round: Round, field: number[]) {
  Object.assign(contest, { round, field, turn: 0, nth: 0 });
  fresh();
}
/** A new dunk to be done: three goes and the whole clock */
function fresh() {
  Object.assign(contest, { go: 1, clock: CLOCK, cards: [], shown: 0, score: null, made: false });
}
function to(phase: Phase) {
  contest.phase = phase;
  contest.t = 0;
  contest.replay = phase === 'replay';
  if (phase !== 'after') contest.timing = null;
  changed();
}

/** Whoever's up, ready at the end of the floor with it */
function setUp() {
  const hall = stage.hall!;
  const d = dunkerNow();
  if (d.rival && contest.phase !== 'pick') contest.plan = chooses(d.rival, contest.seen, { final: contest.round > 1, need: needed() ?? undefined, go: contest.go, last: contest.go > 1 ? contest.plan : undefined });
  else contest.plan = possible(contest.plan);
  now.at = attempt(contest.plan, hall, d.you ? now.size : theirSize(d.rival!), Math.random() < 0.5 ? 1 : -1);
  Object.assign(now, { clock: 0, spot: null, mood: 'none', moodT: 0 });
  contest.beats = beatsOf(now.at);
  contest.marks = contest.beats.map(() => null);
  contest.made = false;
  stage.through = stage.through2 = -1;
  stage.propHit = -1;
  stage.hang = 0;
}

/* --- Choosing --------------------------------------------------------------------------------------------------- */

const choosing = () => contest.on && contest.phase === 'pick' && dunkerNow().you;
/** What you're going to do (any of it): put right, if it can't be done like that */
export function choose(p: Partial<Plan>) {
  if (!choosing()) return;
  contest.plan = possible({ ...contest.plan, ...p });
  setUp();
  sfx('flick', arena.cam.x, arena.cam.y, arena.cam.z, 0.3);
  changed();
}
/** the next (or the last) of what it can be */
export function nudge(what: keyof Plan, by: 1 | -1) {
  if (!choosing()) return;
  const p = contest.plan;
  const list: readonly string[] = what === 'dunk' ? Object.keys(DUNKS).sort((a, b) => DUNKS[a as DunkId].hard - DUNKS[b as DunkId].hard) : what === 'prop' ? propsFor(p.dunk) : feedsFor(p.dunk, p.prop);
  const i = list.indexOf(p[what]);
  choose({ [what]: list[(i + by + list.length) % list.length] } as { dunk?: DunkId; prop?: PropId; feed?: FeedId });
}

/** the arrow keys: up and down from one to the next of the three, sideways through what it can be */
export function steerPick(across: -1 | 0 | 1, down: -1 | 0 | 1) {
  if (!choosing()) return;
  if (down) {
    contest.row = (contest.row + down + 3) % 3;
    changed();
  }
  if (across) nudge((['dunk', 'prop', 'feed'] as const)[contest.row], across);
}

/* --- Each frame ----------------------------------------------------------------------------------------------------- */

export type ContestYou = {
  /** the button just pressed, and held */
  press: boolean;
  hold: boolean;
};

/** What the button does just now (none: nothing) */
export function contestButton(): string {
  if (!contest.on || contest.phase === 'over') return '';
  if (contest.phase === 'pick') return 'Run in';
  if (contest.phase === 'run' && dunkerNow().you) return now.at?.off === null ? 'Jump' : contest.marks.some((m) => !m) ? 'Now' : 'Hang on';
  return 'Skip';
}

/** `real`: seconds of real time */
export function stepContest(real: number, inp: ContestYou) {
  if (!contest.on || !(real > 0)) return;
  real = Math.min(real, 0.05);
  contest.t += real;
  const d = dunkerNow();
  const skip = inp.press && contest.t > 0.35;
  let rate = 1;
  switch (contest.phase) {
    case 'intro':
      if (contest.t > 5.4 || skip) to('faces');
      break;
    case 'faces':
      if (contest.t > FACE * contest.dunkers.length || skip) next(true);
      break;
    case 'pick':
      // (the clock's on while you make up your mind; if it runs out, there's just this one go)
      if (!contest.practice) contest.clock = Math.max(0, contest.clock - real);
      if (skip || (!contest.practice && contest.clock <= 0)) run(inp);
      break;
    case 'ready':
      if (contest.t > 2.3 || skip) run(inp);
      break;
    case 'run':
      rate = stepRun(real, inp, d);
      // (theirs, if you'd sooner not watch: straight on to how it came out)
      if (skip && !d.you) {
        for (let i = 0; i < 900 && contest.phase === 'run'; i++) stepRun(0.03, { press: false, hold: false }, d);
        rate = 1;
        arena.cut = true;
      }
      break;
    case 'after':
      rate = now.at ? rateAt(now.at, now.clock) : 1;
      now.clock += real * rate;
      now.moodT += real;
      if (contest.t > (contest.made ? 2.6 : 2.0) || (skip && contest.t > 0.7)) settle();
      break;
    case 'replay':
      rate = stepReplay(real, skip);
      break;
    case 'judges':
      stepCards(real, skip);
      break;
    case 'table':
      if (contest.t > 2.8 || skip) next();
      break;
    case 'final':
      if (contest.t > 3.4 || skip) next(true);
      break;
    case 'over':
      break;
  }
  if (!contest.on) return;
  now.held = inp.hold;
  sim.rate = rate;
  place(real);
  stepStands(real, mood());
  noises(real * rate);
}

/** how long each face gets, before it starts (s) */
const FACE = 1.7;
export const faceNow = () => contest.dunkers[Math.min(contest.dunkers.length - 1, Math.floor(contest.t / FACE))];

/** On to whoever's next: `same`: to whoever's turn it already is */
function next(same = false) {
  if (contest.practice) {
    fresh();
    setUp();
    to('pick');
    return;
  }
  if (!same) {
    const each = contest.round === 3 ? 1 : EACH;
    contest.turn++;
    if (contest.turn >= contest.field.length) {
      contest.turn = 0;
      contest.nth++;
    }
    if (contest.nth >= each) return over();
    fresh();
  }
  const d = dunkerNow();
  contest.phase = d.you ? 'pick' : 'ready';
  // (something you haven't done yet, to start from)
  if (d.you && contest.seen.dunks.includes(contest.plan.dunk) && contest.go === 1) contest.plan = { dunk: pick((Object.keys(DUNKS) as DunkId[]).filter((k) => !contest.seen.dunks.includes(k) && Math.abs(DUNKS[k].hard - 5) < 2)), prop: 'none', feed: 'dribble' };
  setUp();
  to(contest.phase);
}

/** A round's over: who goes on, or who's won */
function over() {
  const round = contest.round;
  const ranked = [...contest.field].map((i) => contest.dunkers[i]).sort((a, b) => totalNow(b) - totalNow(a) || best(b) - best(a));
  if (round === 1) {
    // (the lower of the two goes first)
    begin(2, [ranked[1].id, ranked[0].id]);
    to('final');
    say(ranked.slice(0, 2).some((d) => d.you) ? 'You’re in the final' : 'The final', 'big');
    return;
  }
  const level = totalNow(ranked[0]) === totalNow(ranked[1]);
  if (level && round === 2) {
    begin(3, [ranked[1].id, ranked[0].id]);
    to('final');
    say('Dunk-off!', 'big');
    return;
  }
  // (level even after that: whichever three of the five judges would have)
  contest.settled = level;
  const won = level ? pick(ranked.slice(0, 2)) : ranked[0];
  contest.winner = won.id;
  if (won.you) contestStats.won++;
  saveStats();
  stage.tape = 0;
  stands.tape = 0;
  erupt('us', 1);
  const h = stage.hall!;
  sfx('cheer', h.x, h.y + 2, h.z, 1.5);
  sfx('chime', h.x, h.y + 2, h.z, 1.2);
  now.at = null;
  to('over');
}
const best = (d: Dunker) => Math.max(0, ...d.scores.flat());

/** Off they go */
function run(inp: ContestYou) {
  if (!now.at) setUp();
  now.clock = 0;
  now.held = inp.hold;
  const d = dunkerNow();
  if (d.rival) {
    const a = attempts(d.rival, contest.plan, contest.beats.length, contest.go);
    now.off = a.off;
    now.miss = a.miss;
  }
  contest.banner = null;
  to('run');
}

/* --- The run, and the air --------------------------------------------------------------------------------------------- */

function mark(i: number, off: number, grade: Grade) {
  contest.marks[i] = { grade, off };
  if (dunkerNow().you) contest.timing = { text: GRADE_WORD[grade] + (grade === 'near' || grade === 'off' ? (off < 0 ? ': early' : ': late') : ''), tone: grade === 'perfect' ? 'big' : grade === 'good' ? 'good' : grade === 'near' ? 'info' : 'bad', id: ++saidId };
  if (dunkerNow().you && i > 0) sfx(grade === 'perfect' ? 'chime' : grade === 'miss' ? 'bump' : 'flick', arena.cam.x, arena.cam.y, arena.cam.z, grade === 'perfect' ? 0.3 : 0.5);
  changed();
}
const gradeOf = (off: number): Grade => {
  const o = Math.abs(off);
  return o <= TIMING.perfect ? 'perfect' : o <= TIMING.good ? 'good' : o <= TIMING.near ? 'near' : 'off';
};
/** The jump goes by where, not when: how far from the mark (m; + early) */
export const jumpGrade = (early: number): Grade => {
  const o = Math.abs(early);
  return o <= 0.2 ? 'perfect' : o <= GOOD ? 'good' : o <= REACH ? 'near' : 'off';
};

function jump(t: number) {
  const a = now.at!;
  goUp(a, t);
  mark(0, a.early / -6, jumpGrade(a.early));
  contest.beats = beatsOf(a);
  // from much too far out they're never going to get there; from right under it, it's into the iron
  if (a.early > REACH) a.lost = { k: CONTACT - 0.015, how: 'short' };
  sfx('jump', a.rim[0] + a.ax * a.mark, a.hall.y, a.rim[2] + a.az * a.mark, 1.5);
}

/** a press, at this moment: whichever's nearest that's not been */
function press(a: Attempt) {
  if (a.off === null) {
    // (not in the first step or two)
    if (now.clock > 0.45) jump(now.clock);
    return;
  }
  const i = contest.marks.findIndex((m) => !m);
  if (i < 0) return;
  const off = -realBetween(a, now.clock, contest.beats[i].at);
  if (Math.abs(off) > TIMING.hopeless) return;
  mark(i, off, gradeOf(off));
}

function stepRun(real: number, inp: ContestYou, d: Dunker): number {
  const a = now.at!;
  const rate = rateAt(a, now.clock);
  const was = now.clock;
  now.clock += real * rate;
  if (d.you) {
    // up as the button's let go of; or, if it was only a tap that set you off, pressed again
    const let_ = now.held && !inp.hold && was > 0.5;
    if (a.off === null) {
      if (inp.press || let_) press(a);
      else if (runAt(a, now.clock)[0] <= lastChance(a)) {
        balk();
        return 1;
      }
    } else if (inp.press) press(a);
  } else {
    if (a.off === null) {
      if (now.clock >= a.due + now.off[0] * 0.5) jump(now.clock);
    } else
      contest.beats.forEach((b, i) => {
        if (!i || contest.marks[i] || i === now.miss) return;
        if (now.clock >= b.at + now.off[i] * rate) mark(i, now.off[i], gradeOf(now.off[i]));
      });
  }
  // one gone by without a press: it's gone out of their hands (or off the iron, if that was the slam)
  if (a.off !== null && !a.lost)
    contest.beats.forEach((b, i) => {
      if (!i || contest.marks[i] || realBetween(a, b.at, now.clock) < TIMING.near) return;
      mark(i, 9, 'miss');
      const k = (now.clock - a.off!) / a.flight!.T;
      a.lost = b.kind === 'slam' ? { k: CONTACT - 0.015, how: 'rim' } : { k: Math.min(k, CONTACT - 0.03), how: 'slip' };
    });
  // (from right under it the ball never gets over the front of the rim)
  if (a.off !== null && !a.lost && a.early < -REACH && now.clock > a.off + a.flight!.T * 0.6) a.lost = { k: CONTACT - 0.015, how: 'rim' };
  const down = slamTime(a);
  if (a.off !== null && was < down && now.clock >= down && !a.lost) slam(a, inp);
  // (over to how they feel about it, once they're down)
  if (a.off !== null && now.clock > landTime(a) + 0.12) landed(a);
  return rate;
}

/** Too late to go up: pulled out of it. That's not one of the three, but the clock's running */
function balk() {
  const a = now.at!;
  sfx('step', a.rim[0] + a.ax * 2, a.hall.y, a.rim[2] + a.az * 2, 6);
  contest.clock = Math.max(0, contest.clock - 2);
  setUp();
  to(dunkerNow().you ? 'pick' : 'ready');
  say(propOf(contest.plan.prop).half ? 'Pulled out: jump before you get to it' : 'Pulled out: jump from the mark', 'bad');
}

/** Down through it */
function slam(a: Attempt, inp: ContestYou) {
  contest.made = true;
  const style = DUNKS[a.plan.dunk];
  const you = dunkerNow().you;
  const last = contest.marks[contest.marks.length - 1]?.grade ?? 'near';
  if (moveOf(a.plan.dunk).finish !== 'throw') a.hang = hooked(a.plan.dunk) ? 1.15 : you ? (inp.hold ? 1.15 : 0) : Math.random() < style.hang ? 0.9 : 0;
  arena.shake = 0.9 + 0.8 * style.power * WORTH[last];
  stage.rattle = 1;
  const [x, y, z] = a.rim;
  sfx('rim', x, y, z, 1.5 + 0.5 * style.power);
  if (WORTH[last] >= WORTH.good) sfx('swish', x, y, z, 1);
  sfx('knock', x, y, z, 0.7);
  now.hyped = clamp((hardness(contest.plan) - 1) / 8, 0.25, 1);
  erupt('us', 0.45 + 0.55 * now.hyped);
  say(pick(style.calls), 'big');
  perform(a);
}

/** what the judges have to go on */
function perform(a: Attempt) {
  const worth = contest.marks.map((m) => WORTH[m?.grade ?? 'miss']);
  const n = worth.length;
  const clean = (worth.reduce((x, y) => x + y, 0) + 0.3 * worth[n - 1]) / (n + 0.3);
  now.performed = { ...contest.plan, clean, slam: worth[n - 1], high: a.flight!.dunk!.high - a.hall.y, go: contest.go, seen: { dunks: [...contest.seen.dunks], props: [...contest.seen.props] } };
}

function landed(a: Attempt) {
  now.spot = momentAt(a, landTime(a) + 0.01);
  now.moodT = 0;
  const you = dunkerNow().you;
  if (contest.made) now.mood = pick(contest.marks.every((m) => m && WORTH[m.grade] >= WORTH.good) ? (['roar', 'cheer', 'ear', 'leap'] as const) : (['pump', 'cheer'] as const));
  else {
    now.mood = pick(['rue', 'slump'] as const);
    erupt('them', 0.5);
    say(a.lost?.how === 'short' ? 'Short! Too far out' : a.lost?.how === 'slip' ? 'Lost the ball' : 'Off the rim', 'bad');
  }
  if (!contest.practice) contest.clock = Math.max(0, contest.clock - 4);
  sfx('land', now.spot.x, now.spot.y, now.spot.z, you ? 1 : 0.7);
  to('after');
}

/** After it: again, if there's another go in it; or shown again, or straight to the judges */
function settle() {
  if (!contest.made) {
    if (contest.practice || (contest.go < GOES && contest.clock > 0)) {
      if (!contest.practice) contest.go++;
      const d = dunkerNow();
      setUp();
      to(d.you ? 'pick' : 'ready');
      if (!contest.practice) say(contest.go === GOES ? 'Last go' : `Go ${contest.go} of ${GOES}`, contest.go === GOES ? 'bad' : 'info');
      return;
    }
    contest.cards = [...MISSED];
    toJudges();
    return;
  }
  contest.cards = judged(now.performed!);
  if (averaged(contest.cards) >= (dunkerNow().you ? 45 : 47.4)) showAgain();
  else toJudges();
}

/* --- Shown again ------------------------------------------------------------------------------------------------------ */

function showAgain() {
  const a = now.at!;
  const off = a.off!;
  const T = a.flight!.T;
  const end = off + T * CONTACT;
  // (whichever two show it best: from under it if it's all legs, from over the top if it's about the rim)
  const g = DUNKS[a.plan.dunk].group;
  const views: View[] = g === 'legs' || g === 'back' ? ['again floor', 'again side'] : g === 'rim' ? ['again side', 'again glass'] : propOf(a.plan.prop).half ? ['again front', 'again side'] : ['again side', 'again glass'];
  now.cuts = [
    { view: views[0], from: off - 0.12, to: end + 0.32, rate: 0.34 },
    { view: views[1], from: off + T * 0.24, to: Math.min(end + 0.75, landTime(a)), rate: 0.26 },
  ];
  now.cut = 0;
  now.clock = now.cuts[0].from;
  stage.through = stage.through2 = -1;
  arena.cut = true;
  to('replay');
}
function stepReplay(real: number, skip: boolean): number {
  const c = now.cuts[now.cut];
  // (picking up a little either side of the slam)
  now.clock += real * c.rate;
  if (skip) {
    toJudges();
    return 1;
  }
  if (now.clock > c.to) {
    now.cut++;
    if (now.cut >= now.cuts.length) {
      toJudges();
      return 1;
    }
    now.clock = now.cuts[now.cut].from;
    stage.through = stage.through2 = -1;
    arena.cut = true;
    changed();
  }
  return c.rate;
}

/* --- The cards ------------------------------------------------------------------------------------------------------------- */

const CARD = 0.5;
function toJudges() {
  contest.shown = 0;
  contest.score = null;
  contest.banner = null;
  now.cardT = 0;
  to('judges');
}
/** the card that's coming up now is this far up (0 … 1) */
export const cardUp = (i: number) => (contest.phase === 'judges' && contest.cards.length ? smooth(0, 0.22, now.cardT - 0.55 - i * CARD) : 0);

function stepCards(real: number, skip: boolean) {
  now.cardT += real;
  const n = contest.cards.length;
  if (skip && contest.shown < n) now.cardT = 0.55 + n * CARD + 0.3;
  const up = clamp(Math.floor((now.cardT - 0.65) / CARD) + 1, 0, n);
  if (up > contest.shown) {
    contest.shown = up;
    const h = stage.hall!;
    const [x, z] = atHall(h, TABLE.s, TABLE.from + TABLE.gap * (up - 1));
    const s = contest.cards[up - 1];
    sfx('pop', x, h.y + 1.3, z, s === 50 ? 1.3 : 0.7);
    if (s === 50) erupt('us', 0.35 + 0.1 * up);
    else if (s <= 42) erupt('them', 0.25);
    changed();
  }
  if (contest.score === null && now.cardT > 0.55 + n * CARD + 0.35) {
    const score = averaged(contest.cards);
    contest.score = score;
    const d = dunkerNow();
    const h = stage.hall!;
    if (score === 50) {
      say('A PERFECT FIFTY!', 'big');
      erupt('us', 1);
      sfx('cheer', h.x, h.y + 2, h.z, 1.5);
    } else if (score >= 48) erupt('us', 0.7);
    if (contest.made) {
      if (!contest.seen.dunks.includes(contest.plan.dunk) && !contest.practice) contest.seen.dunks.push(contest.plan.dunk);
      if (contest.plan.prop !== 'none' && !contest.seen.props.includes(contest.plan.prop) && !contest.practice) contest.seen.props.push(contest.plan.prop);
    }
    if (!contest.practice) d.scores[contest.round - 1].push(score);
    if (d.you && contest.made) {
      contestStats.book[contest.plan.dunk] = Math.max(contestStats.book[contest.plan.dunk] ?? 0, score);
      if (score > contestStats.best) {
        contestStats.best = score;
        const p = propOf(contest.plan.prop);
        contestStats.bestWas = DUNKS[contest.plan.dunk].name + (p.half ? ` over ${p.over}` : '');
      }
      saveStats();
    }
    changed();
  }
  if (contest.score !== null && (now.cardT > 0.55 + n * CARD + 2.4 || (skip && now.cardT > 0.55 + n * CARD + 0.9))) {
    if (contest.practice) next();
    else to('table');
  }
}

/* --- Putting it all there ------------------------------------------------------------------------------------------------------ */

function mood() {
  const p = contest.phase;
  const a = now.at;
  if (p === 'run' && a) {
    const near = clamp(now.clock / a.due, 0, 1);
    const up = a.off !== null && !contest.made && !a.lost;
    return { tense: up ? 0.8 : 0, swell: up ? 1 : near * 0.75, chant: 0, jeer: 0 };
  }
  if (p === 'judges') return { tense: contest.score === null ? 0.55 : 0, swell: contest.score === null ? 0.2 + 0.08 * contest.shown : 0, chant: 0, jeer: 0 };
  if (p === 'pick') return { tense: 0.1, swell: 0, chant: 0.75, jeer: 0 };
  if (p === 'ready') return { tense: 0.25, swell: 0.15, chant: 0.35, jeer: 0 };
  return { tense: 0, swell: 0, chant: p === 'over' ? 1 : 0.7, jeer: 0 };
}

const scene: Scene = { view: 'sweep', t: 0, aspect: 1.6, angle: 0, who: [0, 0, 0], way: [0, 1], ball: [0, 0, 0], run: 0, up: 0, broad: 0 };

function viewNow(): View {
  const a = now.at;
  switch (contest.phase) {
    case 'intro':
      return 'sweep';
    case 'faces':
    case 'ready':
      return 'face';
    case 'pick':
      return 'pick';
    case 'run':
      return a?.off !== null && a && now.clock > slamTime(a) + 0.16 ? 'down' : 'go';
    case 'after':
      return 'after';
    case 'replay':
      return now.cuts[now.cut].view;
    case 'judges':
      return 'judges';
    case 'table':
    case 'final':
      return 'table';
    case 'over':
      return 'cup';
  }
}

/** Where the winner's stood with it */
const CENTRE: [number, number] = [0, 4.4];

function place(dt: number) {
  const hall = stage.hall!;
  const a = now.at;
  const me = dunkerNow();
  const { phase } = contest;
  const t = phase === 'pick' || phase === 'ready' ? 0 : now.clock;
  /** whoever's up is out on the floor (rather than waiting by the side) */
  const on = !!a && (phase === 'pick' || phase === 'ready' || phase === 'run' || phase === 'after' || phase === 'replay' || phase === 'judges');
  let m: Moment | null = on ? momentAt(a, phase === 'judges' ? Math.max(now.clock, landTime(a)) : t) : null;
  if (m && phase === 'after' && now.spot) m = { ...now.spot, down: now.moodT };

  /* what's in the lane, and how the ball's coming */
  const p = propOf(contest.plan.prop);
  const shown = on && phase !== 'judges';
  stage.prop = shown ? contest.plan.prop : 'none';
  if (a) {
    const at = propAt(p);
    stage.propX = a.rim[0] + a.ax * at;
    stage.propZ = a.rim[2] + a.az * at;
    stage.propYaw = Math.atan2(a.ax, a.az);
  }
  stage.mark.on = shown && me.you && (phase === 'pick' || (phase === 'run' && a!.off === null));
  if (stage.mark.on) {
    // (where the feet leave the floor: the end of the stride it starts)
    stage.mark.x = a!.rim[0] + a!.ax * a!.mark;
    stage.mark.z = a!.rim[2] + a!.az * a!.mark;
    stage.mark.yaw = stage.propYaw;
  }
  stage.drone.on = shown && contest.plan.feed === 'drone';

  /* the ball */
  for (let i = 0; i < 2; i++) {
    const b = stage.balls[i];
    b.on = shown && (!i || !!moveOf(contest.plan.dunk).second);
    if (!b.on || !a) continue;
    const at = ballAt(a, t, !!i);
    [b.x, b.y, b.z] = at.at;
    if (i) stage.through2 = at.through;
    else stage.through = at.through;
    if (!i && stage.drone.on) {
      const y = at.at[1] + 0.32;
      const has = t <= 0 || Math.abs(b.y - ballAt(a, 0).at[1]) < 1e-6;
      const lift = has ? 0 : Math.min(6, (stage.drone.y - hall.y) * 0.02 + dt * 3);
      if (has) Object.assign(stage.drone, { x: b.x, y, z: b.z, has });
      else Object.assign(stage.drone, { y: Math.min(hall.y + 9, stage.drone.y + lift), has });
    }
  }
  stage.spin = m?.air ? 5 : 9;
  stage.hang = m?.pose === 'hang' ? 1 : Math.max(0, stage.hang - dt * 5);
  stage.rattle *= Math.exp(-dt * 2.6);
  if (stage.tape >= 0) stage.tape += dt;

  /* you: out there, or by the side with the others */
  const youUp = on && me.you;
  const mine = youUp ? m! : null;
  const waiting = (id: number): [number, number, number] => {
    const [x, z] = atHall(hall, BENCH.s, BENCH.from + BENCH.gap * id);
    return [x, z, headingIn(hall, 1, 0.12 - 0.1 * id)];
  };
  const won = phase === 'over' ? contest.winner : null;
  const cheer = (id: number): [ArenaPose, number] => (stands.joy.us > 0.4 ? [id % 2 ? 'cheer' : 'clap', contest.t + id] : stands.woe.us > 0.35 ? ['rue', contest.t + id] : ['none', contest.t]);
  const youNow = contest.dunkers.find((d) => d.you)!;
  let pose: ArenaPose = 'none';
  let poseT = contest.t;
  arena.lost = false;
  arena.reach = null;
  if (mine) {
    pose = mine.pose;
    poseT = mine.poseT;
    if (mine.down >= 0 && (phase === 'after' || phase === 'judges')) [pose, poseT] = [now.mood, now.moodT + (phase === 'judges' ? contest.t + 3 : 0)];
    arena.flight = mine.flight;
    arena.dunk = contest.plan.dunk;
    arena.lost = mine.lost;
    arena.reach = mine.flight && !mine.flight.hang ? reaching(a!, t) : null;
    arena.bounce = mine.bounce;
    arena.hand = 1;
    arena.puppet = { x: mine.x, y: mine.y, z: mine.z, facing: mine.facing, speed: mine.speed, airborne: mine.air, done: false };
  } else {
    let [x, z, face] = waiting(youNow.id);
    if (won === youNow.id) {
      [x, z] = atHall(hall, ...CENTRE);
      face = headingIn(hall, 0.25, 1);
      pose = 'trophy';
    } else if (phase === 'faces' && faceNow().you) pose = 'none';
    else if (won !== null) pose = 'clap';
    else [pose, poseT] = cheer(youNow.id);
    arena.flight = null;
    arena.puppet = { x, y: hall.y, z, facing: face, speed: 0, airborne: false, done: false };
  }
  if (arena.pose !== pose) arena.pose = pose;
  arena.poseT = poseT;

  /* everyone else */
  for (const w of stage.cast) {
    w.flight = null;
    w.lost = false;
    w.holds = null;
    w.speed = 0;
    w.air = false;
    w.up = 0;
    w.hands = [0, 0];
    w.y = hall.y;
    if (w.kind === 'dunker') {
      w.shown = true;
      if (on && me.id === w.n && m) {
        Object.assign(w, { x: m.x, y: m.y, z: m.z, facing: m.facing, speed: m.speed, air: m.air, pose: m.pose, poseT: m.poseT, flight: m.flight, lost: m.lost, bounce: m.bounce, dunk: contest.plan.dunk, hands: reaching(a!, t) });
        if (m.down >= 0 && (phase === 'after' || phase === 'judges')) [w.pose, w.poseT] = [now.mood, now.moodT + (phase === 'judges' ? contest.t + 3 : 0)];
        continue;
      }
      [w.x, w.z, w.facing] = waiting(w.n);
      if (won === w.n) {
        [w.x, w.z] = atHall(hall, ...CENTRE);
        w.facing = headingIn(hall, 0.25, 1);
        w.pose = 'trophy';
        w.poseT = contest.t;
      } else if (won !== null) [w.pose, w.poseT] = ['clap', contest.t + w.n];
      else [w.pose, w.poseT] = phase === 'faces' ? ['none', contest.t] : cheer(w.n);
    } else if (w.kind === 'judge') {
      w.shown = true;
      [w.x, w.z] = atHall(hall, TABLE.s + 0.5, TABLE.from + TABLE.gap * w.n);
      w.facing = headingIn(hall, -1, -0.12 * (w.n - 2));
      w.up = cardUp(w.n);
      // (sat down, unless it's something to get up for)
      const wild = contest.made && phase !== 'judges' && now.hyped > 0.75 && stands.joy.us > 0.45;
      w.y = hall.y - (wild ? 0 : 0.24);
      w.pose = w.up > 0.02 ? 'none' : wild ? (w.n % 2 ? 'cheer' : 'rue') : stands.joy.us > 0.5 ? 'clap' : 'none';
      w.poseT = contest.t + w.n * 0.7;
    } else {
      const many = stage.prop === 'none' ? 0 : (p.people ?? 0);
      w.shown = w.n < many && !!a;
      if (!w.shown || !a) continue;
      const gap = many > 1 ? (p.half * 2 - 0.45) / (many - 1) : 0;
      const at = propAt(p) + (many > 1 ? (w.n - (many - 1) / 2) * gap : 0);
      w.x = a.rim[0] + a.ax * at;
      w.z = a.rim[2] + a.az * at;
      // (side on to it, bent over, for six; the rest looking at who's coming)
      const out = Math.atan2(-a.ax, -a.az);
      w.facing = many > 3 ? out + Math.PI / 2 : out;
      const coming = phase === 'run' && now.clock > a.due - 0.9;
      const past = phase === 'after' || (a.off !== null && now.clock > slamTime(a) + 0.1);
      w.pose = past && contest.made ? 'cheer' : many > 3 || coming || phase === 'replay' ? 'duck' : 'none';
      w.poseT = contest.t + w.n * 0.4;
      if (p.gives) {
        // up through the roof, the ball held up
        const h = heldUpAt(a);
        w.y = hall.y + 0.62;
        w.x = h[0] - a.ax * 0.04 + a.az * 0.2;
        w.z = h[2] - a.az * 0.04 - a.ax * 0.2;
        w.facing = out;
        w.pose = 'none';
        const b = stage.balls[0];
        if (Math.hypot(b.x - h[0], b.y - h[1], b.z - h[2]) < 0.02) w.holds = h;
        else if (past) w.pose = 'cheer';
      }
    }
  }

  /* and the camera on it */
  const view = viewNow();
  if (view !== contest.view) {
    contest.view = view;
    now.viewT = 0;
    // (from beside them to under them in one move, as they come in)
    arena.cut = true;
    changed();
  } else now.viewT += dt;
  let who: { x: number; y: number; z: number; facing: number } = arena.puppet!;
  if (phase === 'faces' || phase === 'over') {
    const id = phase === 'faces' ? faceNow().id : contest.winner!;
    who = contest.dunkers[id].you ? arena.puppet! : stage.cast.find((w) => w.kind === 'dunker' && w.n === id)!;
    if (phase === 'faces' && scene.view === 'face' && Math.floor(contest.t / FACE) !== Math.floor((contest.t - dt) / FACE)) {
      now.viewT = 0;
      arena.cut = true;
      changed();
    }
  } else if (m) who = m;
  scene.view = view;
  scene.t = now.viewT;
  scene.aspect = arena.aspect;
  if (a) {
    const [s, d] = inHall(hall, a.rim[0] + a.ax, a.rim[2] + a.az);
    scene.angle = Math.atan2(s, d);
    scene.run = clamp(now.clock / a.due, 0, 1);
    scene.up = a.off === null ? 0 : (now.clock - a.off) / (a.flight!.T * CONTACT);
    scene.broad = p.broad;
  }
  const [ws, wd] = inHall(hall, who.x, who.z);
  scene.who = [ws, who.y - hall.y, wd];
  const [fs, fd] = inHall(hall, hall.x - Math.sin(who.facing), hall.z - Math.cos(who.facing));
  scene.way = [fs, fd];
  const [bs, bd] = inHall(hall, stage.balls[0].x, stage.balls[0].z);
  scene.ball = [bs, stage.balls[0].y - hall.y, bd];
  const { at, look, fov } = shotOn(scene);
  const [cx, cz] = atHall(hall, at[0], at[2]);
  const [lx, lz] = atHall(hall, look[0], look[2]);
  Object.assign(arena.cam, { x: cx, y: hall.y + at[1], z: cz, lx, ly: hall.y + look[1], lz, fov });
}

/** The dribble, and what comes off the rim, the floor and the glass */
function noises(dt: number) {
  const a = now.at;
  if (!a || (contest.phase !== 'run' && contest.phase !== 'after' && contest.phase !== 'replay')) return;
  const b = stage.balls[0];
  const floor = a.hall.y;
  const at = ballAt(a, now.clock).at;
  const was = ballAt(a, now.clock - dt).at;
  const next_ = ballAt(a, now.clock + dt).at;
  // (at the bottom of a bounce)
  if (at[1] < floor + 0.34 && at[1] <= was[1] && at[1] < next_[1] && dt > 0) sfx('hoopsBounce', b.x, b.y, b.z, contest.phase === 'run' ? 0.55 : 0.8);
  if (a.lost && a.off !== null) {
    const hit = a.off + a.lost.k * a.flight!.T;
    if (now.clock - dt < hit && now.clock >= hit && a.lost.how !== 'slip') {
      sfx('rim', a.rim[0], a.rim[1], a.rim[2], 1.6);
      sfx('doink', a.rim[0], a.rim[1], a.rim[2], 0.9);
      stage.rattle = 0.8;
    }
  }
}

/* --- For what's on screen ------------------------------------------------------------------------------------------------------- */

/** The presses to come: how long till each (real s), what it is, and how it went */
export function lane(): { in: number; beat: Beat; mark: Mark | null }[] {
  const a = now.at;
  if (!a || contest.phase !== 'run') return [];
  return contest.beats.map((beat, i) => ({ in: realBetween(a, now.clock, beat.at), beat, mark: contest.marks[i] }));
}
/** Where you'd be going up from now, from the mark (m; + too far out yet), on the run (null: not running) */
export function offMark(): number | null {
  const a = now.at;
  return a && contest.phase === 'run' && a.off === null ? runAt(a, now.clock)[0] - a.mark : null;
}
/** For the tests */
export const contestNow = () => now;
