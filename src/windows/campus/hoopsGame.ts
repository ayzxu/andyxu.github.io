/* hoopsGame — arcade 2-on-2 on half a court, first to 21: you and a
   teammate in red against two in blue. Big jumps, turbo, flying dunks that
   always go down (unless someone's up there to swat them), alley-oops,
   shoves, and three straight baskets by one player sets them red hot: every
   shot falls till the other side scores. Baskets are 2s, or 3s from outside
   the arc; whoever's scored on gets the ball back at the top. A rebound or
   steal by the defence has to go back out past the arc before it counts.

   The others are crowd people (crowdSim.ts) moved by fieldPlay.ts's helpers,
   so a shove really sends them sprawling. The ball's a real one
   (ballPhysics.ts): shots, passes and blocks fly and rattle round the rim;
   catching is by being near it. Your side comes in as YouInput from
   Ballgames.tsx; the camera, your speeds, jumps, dunk flights and arms go
   out through arena.ts. The pickup game that was on the court watches from
   the sideline.

   The half court has edges: the ball's out the moment it comes down (or
   bounces off anything) past the lines, or gets past where anyone could
   reach it, and the camera cuts to follow it away, a short scene you can
   skip, before whoever didn't touch it last checks it at the top. You and
   they can run a few metres past the lines and no further. A ball that's
   lost (gone wild, stuck where nobody can reach, or broken) is brought
   back too.

   A made basket gets a short scene of its own: a moment watching it drop,
   then a cut to whoever scored, close in with the rim behind them, as they
   leap and spin (you) or hop about (them) and their teammate comes over.
   It's skippable the same way as the out-of-bounds one.

   A dunk goes up in slow motion: as the dunker (you or one of them) rises
   to the rim the whole world slows to under a third of real time, everyone on
   the court alike, and the camera pushes in on the rim; it stays slow as
   the ball's hammered through, then picks back up.

   Dunks come in styles (dunks.ts), fifty of them: a power slam, a tomahawk,
   a windmill, and on through eastbays and underboths to a 720. Each
   dunker has a package of them (yours you pick, theirs are dealt), and the
   one that goes down suits the take-off. After it they may hang on the
   rim a moment (you do if you're still holding F/Shoot) and drop.

   The ball's bounced in one hand, the other out to keep the defender off:
   whoever has it switches hands, a crossover, to keep it away from the
   nearest defender, and a swipe from the ball side is likelier to strip it
   than one reaching across. A dunk has its own key (E, or Dunk on a phone).
   A shove (turbo and F) always lands, but a holder braced for it can ride
   it out and keep the ball. */

import { Act, knockPerson, people, SHIRTS, type Person } from './crowdSim';
import { floorAt, PITCHES, solidAt } from './world';
import { pitchLocal, pitchWorld, type Pitch } from './pitches';
import { HOOPS, boardPush, type Hoop } from './venues';
import { balls, ballClock, launch, makeBall, SHOT_SPIN, shotAt, spinAlong, turnBall, turnHeld, type Ball } from './ballPhysics';
import { beatHard, isHard } from './hardMode';
import { benched, cheerBench, free, hands, holdAt, player, setMove, steer, unbench, yawTo, type Move } from './fieldPlay';
import { arena, flightDown, HANG_REACH, HOOK_REACH, leaveArena, LOB_RELEASE, PASS_RELEASE, POSE_FOR, setPose, settlePose, touchYou } from './arena';
import { strikeWeight, touch, withinArms } from './contact';
import { claimArea, releaseArea } from './keepOff';
import { moveOf, pathAt } from './dunkMoves';
import { hooked } from './dunkRig';
import { armsAt, bodyAt, byRim, CONTACT, dunkFlight, DUNKS, FEET, LIFT, nextPackage, NPC_DUNK, NPC_SLAM, PACKAGES, pickDunk, slamAt, type DunkId, type PackageId } from './dunks';
import { crossOver, dribbleState, placeHeldBall, scoop, softHeld } from './dribble';
import { sfx } from './sfx';
import { sim } from './sim';
import { isSeat, within } from './duelProtocol';
import type { Net } from './together';
import { makeReplay, noReplays } from './replay';
import { applyBlend, ease, fovToHold, makeBlend, safeFraming, startBlend } from './courtCam';

export const TARGET = 21;
/** how near a court you need to be to start a game */
export const JOIN_RANGE = 16;
/** a dunk from this close, or from further with turbo */
const DUNK = 3.8;
const TURBO_DUNK = 5.4;
/** pressed a moment before you're in reach, it still dunks once you are */
const DUNK_BUFFER = 0.35;
/** just got the ball: this long before F will shoot (so a swipe or shove,
    both on F, mashed on defence can't turn into a shot) */
const BALL_COOL = 0.2;
const BALL_COOL_SPAM = 0.5;
/** three in a row and you're red hot, for up to this many more */
const HOT_AFTER = 3;
const HOT_FOR = 4;
/** three misses in a row and you're ice cold, till you make one */
const COLD_AFTER = 3;
/** how much worse an ice cold shooter's aim is, and how much less often
    an ice cold NPC looks for their own shot */
const COLD_AIM = 1.7;
const COLD_SHY = 0.5;
/** Your block, on a shot as it's let go: up in the air, close (metres)
    and between them and the rim; best at the top of your jump. Falling
    or still rising this fast (m/s) at the release is no block at all */
const BLOCK_REACH = 1.6;
const BLOCK_TIMING = 4;
/** perfect: right at the top (rising or falling no faster than this),
    right on them, square in front: spiked straight down into the floor */
const SPIKE_TIMING = 1.1;
const SPIKE_REACH = 1;
/** a spiked ball: how hard down, and how long its streak and the beat of
    slow motion last (s) */
const SPIKE_DOWN = 12.5;
/** how far from the shoulder a hand meets the ball (its middle, metres, on
    someone of ordinary size), how high the shoulder is, and how quickly a
    shot that's blocked gets from the shooter's hands to that one (m/s; and
    the least and most it takes, s): long enough to see it get there */
const BLOCK_ARM = 0.78;
/** (theirs stretch and lean into it, contact.ts: that much further) */
const BLOCK_STRETCH = 0.15;
const SHOULDER = 1.45;
const SWAT_PACE = 9;
const SWAT_MIN = 0.05;
const SWAT_MAX = 0.14;
/** a block's hand is after the ball this long before it's let go (s), and
    the arms take this long to be right up (fieldPlay.ts's 'block') */
const CONTEST = 0.2;
const ARMS_UP = 0.14;
const SPIKE_FX = 1.6;
const SPIKE_SLOW = 0.28;
/** how far past the lines (and the half-way line) anyone can run in a game */
export const APRON = 3;
/** the out-of-bounds scene: its longest, and when it can be skipped */
export const OUT_SCENE = 1.4;
const SKIP_AFTER = 0.2;
/** a made basket's scene: when it cuts to the scorer, and when it's over */
export const CELEBRATE_CUT = 0.35;
export const CELEBRATE = 1.9;
/** an ordinary basket's (a two that's not a dunk): over sooner */
export const CELEBRATE_SHORT = 1.0;
/** hanging off the rim: at least, and at most (holding on), game seconds */
const HANG_MIN = 0.35;
const HANG_MAX = 1.8;
/** a dunk at the rim: the world at this much of real time, and for how
    long (game time) after the ball's hammered down it stays that slow */
export const SLOWMO = 0.55;
const SLOW_AFTER = 0.22;
/** a loose ball nobody's got to in this long is a held ball */
const STUCK = 8;
/** stripped or swatted, how long before you can grab it back */
const SHUT = 0.45;
/** F on defence, a hand after the ball: how likely it is to get it, right up
    to them (by how far off you are, and which side of them the ball's on:
    reachOdds). Each one that doesn't, they've seen coming: the next is worth
    this much of it, till you've left off for a while (s) */
const SWIPE = 0.2;
const SWIPE_FROM = 1.6;
const SWIPE_TIRED = 0.5;
const SWIPE_REST = 2.4;
/** a shove: how near it reaches, and how often someone with the ball rides it out */
const SHOVE_FROM = 1.35;
const RIDES_IT = 0.7;
/** just caught it: this long before one of them will reach in for it */
const GRACE = 0.6;
/** the court camera's field of view, on a wide screen and a tall one */
const FOV = 52;
const FOV_TALL = 66;

export type Side = 'us' | 'them';
export type Who = Person | 'you';

/** You, as the game sees you each frame */
export type YouInput = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** your facing: forward is (−sin, −cos) */
  facing: number;
  /** feet above the floor (jumping) */
  up: number;
  /** F held, F just pressed, Q just pressed, Shift (turbo) held */
  shoot: boolean;
  press: boolean;
  pass: boolean;
  turbo: boolean;
  /** the dunk key (E, or Dunk) held, and just pressed */
  dunk?: boolean;
  dunkPress?: boolean;
  /** Space just pressed: skips a scene (as F or Q do) */
  skip?: boolean;
};

export type Phase = 'intro' | 'check' | 'live' | 'out' | 'scored' | 'over';
type Flight = null | { kind: 'shot' | 'pass' | 'loose'; t: number; to?: Who; from?: Who; oop?: boolean };

type Match = {
  on: boolean;
  court: Pitch | null;
  hoop: Hoop | null;
  ball: Ball | null;
  mate: Person | null;
  opp: Person[];
  names: { mate: string; opp: [string, string] };
  score: { us: number; them: number };
  phase: Phase;
  t: number;
  poss: Side;
  holder: Who | null;
  flight: Flight;
  /** the ball's changed hands since it was last past the arc */
  clear: boolean;
  /** the holder's been in bounds with it (only then can they carry it out) */
  wasIn: boolean;
  shot: { by: Who; side: Side; dist: number; counts: boolean; dunk: boolean; style?: DunkId; perfect?: boolean } | null;
  /** an NPC's shot gathering, or going up for a dunk */
  windup: { w: Person; t: number; layup: boolean } | null;
  slam: { w: Person; t: number; style: DunkId; up: boolean } | null;
  /** your jump shot: in the air with it, how long */
  jumper: { t: number } | null;
  /** your dunk under way: when the ball goes down, and how */
  dunking: { t: number; at: number; dist: number; style: DunkId } | null;
  /** your dunk package; theirs, one each; the last dunk each threw down */
  pkg: PackageId;
  pkgs: Map<Person, PackageId>;
  lastDunk: Map<Who, DunkId>;
  /** one of them hanging off the rim after a dunk: where, how long */
  hang: { w: Person; t: number; T: number; x: number; z: number } | null;
  /** you hanging off the rim: how long so far, and whether you're holding
      on (F held) or it's just for a moment; `due` till you've come down to
      the length of your arms, the hands still on it from the slam */
  youHang: { t: number; held: boolean; due: boolean } | null;
  /** which way you were facing a moment ago (a sharp cut crosses it over) */
  turnFrom: number;
  turnT: number;
  /** a moment before you'll cross over again */
  crossCool: number;
  /** your pass on its way out of your hands: who to, and how long so far
      (it leaves them at PASS_RELEASE, or LOB_RELEASE) */
  passing: { to: Person; oop: boolean; t: number } | null;
  /** one of them winding up a pass: who to, and how long so far (it leaves their hands at NPC_PASS) */
  throwing: { w: Person; to: Who; oop: boolean; t: number; from: [number, number, number] } | null;
  /** your moves with the ball: how far you've turned lately (a spin),
      where you faced last frame, how long since your last sharp cut, and
      how long till a defender's ankles can go again */
  spun: number;
  spunFrom: number;
  sinceCut: number;
  ankleCool: number;
  /** how good a release your jump shot's at, 0 … 1 (1: the top of the jump) */
  charge: number;
  /** your turbo, 0 … 1 */
  turbo: number;
  seenScore: number;
  called: number;
  marks: Map<Person, Who>;
  /** how long into your jumper each of them goes up with it (s) */
  leaps: Map<Person, number>;
  spots: Map<Person, [number, number]>;
  think: number;
  stealT: number;
  /** swipes of yours, one after another, that got nothing */
  reached: number;
  /** F still down from a swipe or a shove: the ball that knocks loose can
      land in your hands with it held, and that's not a shot (let go first) */
  fHeld: boolean;
  /** with the ball: 0 out of reach of a dunk, 1 in reach, 2 in reach with turbo */
  canDunk: 0 | 1 | 2;
  /** the dunk key pressed this long ago (Infinity: not lately) */
  dunkBuf: number;
  /** since your last swipe or shove */
  sinceDef: number;
  held: number;
  /** baskets in a row, by scorer; and who's red hot, for how many more */
  streak: Map<Who, number>;
  hot: Who | null;
  /** misses in a row, by shooter; and who's ice cold (till they make one) */
  misses: Map<Who, number>;
  cold: Set<Who>;
  /** someone just gone ice cold: said a beat after the miss (whatever's
      said about the miss itself, a block, the board, first) */
  coldNews: { who: Who; t: number } | null;
  /** a block spiked into the floor just now: by whom, how long ago */
  spike: { by: Who; t: number } | null;
  hotLeft: number;
  /** a shove you took: Ballgames pushes you by it */
  shoved: { vx: number; vz: number } | null;
  /** where to put you (once) as a game starts, if you're off the court */
  placeYou: [number, number] | null;
  /** the ball gone out: where it crossed, the way it went, the camera's spot */
  out: { x: number; z: number; dx: number; dz: number; cx: number; cz: number } | null;
  /** a made basket's scene: who scored, which way the camera swings round
      (and they spin), whether it's cut to them yet, how many jumps so far,
      and whether their teammate's hopped with them */
  celebrate: { who: Who; swing: 1 | -1; cut: boolean; jumps: number; pal: boolean; big: boolean } | null;
  /** the ball's vertical speed last frame (a bounce flips it) */
  lastVy: number;
  /** whoever just had it knocked away (stripped, swatted): they can't grab
      it straight back for a moment, or the steal's undone the next frame */
  shut: { w: Who; t: number } | null;
  /** the check: the ball on its way (a bounce pass) from whoever's giving
      it to whoever's taking it, and how far, game seconds */
  /** (`lead`: seconds it's still in the giver's hands, going out with the push of their pass) */
  toss: { t: number; T: number; from: [number, number, number]; lead: number } | null;
  /** the check, before that pass: the ball on its way back to whoever's
      giving it (from where, how far along, how long it takes; T 0 till
      it's set off), in their hands yet, and whether you've been told
      where to take it */
  check: { from: [number, number, number]; t: number; T: number; got: boolean; hinted: boolean } | null;
  /** a flight of yours carried over a change of phase (the last of a dunk
      into the basket's scene, your leap out of a scene skipped): arms
      down once it lands */
  landing: boolean;
  /** an NPC just caught it: from where, and how long ago (the ball eased
      into the dribble rather than jumping there) */
  gather: { t: number; from: [number, number, number]; off?: [number, number, number] } | null;
  /** a shot (or a dunk) blocked: on its way from the shooter's hands (`from`)
      to the blocker's, `T` seconds of it, then hit (and the hand's
      follow-through, from where it met it) */
  /** (`mine`: seen to here; otherwise it's hit when they say it is) */
  swat: { w: Who; by: Who; spike: boolean; dunk: boolean; t: number; T: number; from: [number, number, number]; hit: boolean; mine: boolean } | null;
  banner: { text: string; tone: 'good' | 'bad' | 'info' | 'big'; id: number } | null;
  /** a dunk of yours, or a shot let go just right, shown again: nothing's live till it's over */
  replay: boolean;
  winner: Side | null;
  version: number;
  /** the two across from you know what they're doing (hardMode.ts), and that's you having beaten them (the first time?) */
  hard: boolean;
  beat: 'first' | 'again' | null;
  /** with other people in it (hoopsNet.ts) */
  together: boolean;
  /** how many times it's been checked (two people on a side take turns at it) */
  checks: number;
  /** in a game with others: how long whoever has it has left to shoot (s) */
  shotClock: number;
  /** who's called for it */
  caller: Who | null;
};

export const match: Match = {
  on: false,
  court: null,
  hoop: null,
  ball: null,
  mate: null,
  opp: [],
  names: { mate: '', opp: ['', ''] },
  score: { us: 0, them: 0 },
  phase: 'intro',
  t: 0,
  poss: 'us',
  holder: null,
  flight: null,
  clear: false,
  wasIn: false,
  shot: null,
  windup: null,
  slam: null,
  jumper: null,
  dunking: null,
  pkg: loadPackage(),
  pkgs: new Map(),
  lastDunk: new Map(),
  hang: null,
  youHang: null,
  replay: false,
  turnFrom: 0,
  turnT: 0,
  crossCool: 0,
  passing: null,
  throwing: null,
  spun: 0,
  spunFrom: 0,
  sinceCut: 9,
  ankleCool: 0,
  charge: 0,
  turbo: 1,
  seenScore: -10,
  called: -10,
  marks: new Map(),
  leaps: new Map(),
  spots: new Map(),
  think: 0,
  stealT: 0,
  reached: 0,
  fHeld: false,
  canDunk: 0,
  dunkBuf: Infinity,
  sinceDef: Infinity,
  held: 0,
  streak: new Map(),
  hot: null,
  misses: new Map(),
  cold: new Set(),
  coldNews: null,
  spike: null,
  hotLeft: 0,
  shoved: null,
  placeYou: null,
  out: null,
  celebrate: null,
  lastVy: 0,
  shut: null,
  toss: null,
  check: null,
  landing: false,
  gather: null,
  swat: null,
  banner: null,
  winner: null,
  version: 0,
  hard: false,
  beat: null,
  together: false,
  checks: 0,
  shotClock: 0,
  caller: null,
};

/* --- Your dunk package (kept between visits) ------------------------------------------ */

// (v2: the package you start with is all of them now, whatever was kept before)
const PKG_KEY = 'campus-dunk-package-v2';
function loadPackage(): PackageId {
  try {
    const v = globalThis.localStorage?.getItem(PKG_KEY);
    if (v && PACKAGES.some((p) => p.id === v)) return v as PackageId;
  } catch {
    /* (no storage: the default) */
  }
  return 'all';
}
/** On to the next package (the HUD's button) */
export function cyclePackage() {
  match.pkg = nextPackage(match.pkg);
  try {
    globalThis.localStorage?.setItem(PKG_KEY, match.pkg);
  } catch {
    /* (not kept) */
  }
  changed();
}

/** Q pressed, from the keys or a button: a pass, or a call for it */
export const matchInput = { pass: false, dunk: false };

/** The shot in the air: what it'd be worth, and whether it counts */
export const shotPoints = () => (match.shot && match.shot.dist > frame.arc + 0.15 ? 3 : 2);
export const shotCounts = () => !match.shot || match.shot.counts;
/** where on the meter a release is perfect (the top of the jump) */
export const SWEET = 0.9;

/* --- The HUD listens --------------------------------------------------------------------- */

const listeners = new Set<() => void>();
export function subscribeMatch(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
export const matchVersion = () => match.version;
function changed() {
  match.version++;
  listeners.forEach((f) => f());
}
let bannerId = 0;
function say(text: string, tone: 'good' | 'bad' | 'info' | 'big' = 'info') {
  match.banner = { text, tone, id: ++bannerId };
  changed();
}
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/* --- The court, from the hoop: a along the court (out from under the rim), b across -------- */

const NAMES = ['Dev', 'Maya', 'Theo', 'Rosa', 'Kai', 'Nia', 'Omar', 'Iris', 'Jules', 'Priya', 'Sol', 'Wren', 'Ezra', 'Lena', 'Ravi', 'Tess', 'Milo', 'Ada'];
const RED = SHIRTS.indexOf('#c41230');
const BLUE = SHIRTS.indexOf('#36598a');
const rand = (a: number, b: number) => a + Math.random() * (b - a);

const frame = { sx: 0, sz: 0, halfW: 7, depth: 12, arc: 6.75, end: 1, floor: 0 };

function setFrame(h: Hoop) {
  const c = h.court;
  frame.sx = -h.nz;
  frame.sz = h.nx;
  frame.halfW = c.wid / 2;
  const [hu] = pitchLocal(c, h.x, h.z);
  frame.end = Math.sign(hu) || 1;
  frame.depth = Math.abs(hu);
  frame.arc = Math.min(6.75, frame.halfW - 0.75);
  frame.floor = h.y - 3.05;
}

export function toWorld(a: number, b: number): [number, number] {
  const h = match.hoop!;
  return [h.x + h.nx * a + frame.sx * b, h.z + h.nz * a + frame.sz * b];
}
function toLocal(x: number, z: number): [number, number] {
  const h = match.hoop!;
  const dx = x - h.x;
  const dz = z - h.z;
  return [dx * h.nx + dz * h.nz, dx * frame.sx + dz * frame.sz];
}
/** the arc's radius, for drawing it */
export const arcRadius = () => frame.arc;
export function inBounds(x: number, z: number, slack = 0.25): boolean {
  const c = match.court!;
  const [u, v] = pitchLocal(c, x, z);
  const along = u * frame.end;
  return Math.abs(v) <= c.wid / 2 + slack && along <= c.len / 2 + slack && along >= -slack;
}
/** inside the half court and its apron, `slack` past that */
export function inApron(x: number, z: number, slack = 0): boolean {
  const c = match.court!;
  const [u, v] = pitchLocal(c, x, z);
  const along = u * frame.end;
  const m = APRON + slack;
  return Math.abs(v) <= c.wid / 2 + m && along <= c.len / 2 + m && along >= -m;
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** a point brought back inside the apron (or null if it's in it) */
function intoApron(x: number, z: number): [number, number] | null {
  const c = match.court!;
  const [u, v] = pitchLocal(c, x, z);
  const along = u * frame.end;
  const ka = clamp(along, -APRON, c.len / 2 + APRON);
  const kv = clamp(v, -(c.wid / 2 + APRON), c.wid / 2 + APRON);
  if (ka === along && kv === v) return null;
  return pitchWorld(c, ka * frame.end, kv);
}
/** While a game's on, where you're kept: in the apron round the half court
    (or null when you're in it, or it's over and you can walk off) */
export function hoopsKeep(x: number, z: number): [number, number] | null {
  if (!match.on || !match.court || match.phase === 'over') return null;
  return intoApron(x, z);
}
/** how near the middles of two bodies on their feet can come (m): shoulder
    to shoulder; and how much of the way out of one of them is yours (they
    stand their ground: you lean on a defender, you don't run them over) */
const BODY = 0.56;
const YOUR_SHARE = 0.7;
/** (and less still of theirs, if they've the ball: planted over it, they're not walked back, or off the court) */
const HOLDS_GROUND = 0.06;
/** Whether you, running into `w`, knock them about (CampusScene.tsx, bumpPeople).
    With the ball, you can barge a defender out of your way; without it,
    nobody in the game goes over, or drops it, for being run into: it's
    taken with a hand (F), or not at all. */
const barges = (w: Person) => match.on && !net && match.holder === 'you' && match.opp.includes(w);
/** Someone in a game: they stand their ground when you run into them (but for one you may barge) */
export const standsFirm = (w: Person) => !!w.play && !barges(w);
/** someone stood on the floor in the way (not up in the air, hung on the rim or going over) */
const inTheWay = (w: Person) => !hanging(w) && w.hop < 0.35 && w.fall === 0 && w.react !== Act.Knocked && w.react !== Act.Down;
/**
 * Bodies are solid: you can't stand in (or run through) another player.
 * Where you overlap one, most of the way out of them is yours (the rest is
 * theirs, stepMatch): how far to move you, or null. Leaning on a defender
 * moves them back, slowly; getting by them takes going round.
 */
export function hoopsBody(x: number, z: number, up: number): [number, number] | null {
  if (!match.on || match.phase === 'over' || arena.flight || up > 0.35) return null;
  let dx = 0;
  let dz = 0;
  for (const w of players()) {
    if (!inTheWay(w)) continue;
    const ax = x - w.x;
    const az = z - w.z;
    const d = Math.hypot(ax, az);
    if (d >= BODY) continue;
    // (right on top of each other: out toward the top of the key)
    const [ux, uz] = d > 1e-3 ? [ax / d, az / d] : [match.hoop!.nx, match.hoop!.nz];
    // (planted over the ball, they don't give: it's nearly all yours)
    const yours = (BODY - d) * (w === match.holder && match.phase === 'live' ? 1 - HOLDS_GROUND : YOUR_SHARE);
    dx += ux * yours;
    dz += uz * yours;
  }
  return dx || dz ? [dx, dz] : null;
}
const hoopDist = (x: number, z: number) => Math.hypot(x - match.hoop!.x, z - match.hoop!.z);
const beyondArc = (x: number, z: number) => hoopDist(x, z) > frame.arc + 0.15;

function spots(): [number, number][] {
  const { arc, halfW, depth } = frame;
  const a = (v: number) => Math.min(v, depth - 1);
  const w = Math.min(arc * 0.72, halfW - 0.9);
  return [
    [a(arc + 1.3), 0],
    [a(arc * 0.72 + 0.9), w],
    [a(arc * 0.72 + 0.9), -w],
    [0.7, halfW - 0.8],
    [0.7, -(halfW - 0.8)],
    [a(4.4), 1.9],
    [a(4.4), -1.9],
  ];
}

/* --- With other people (hoopsNet.ts) -------------------------------------------------------- */

/* Each page says what its own player does, and what that does to the ball:
   where they are (SAY.at), a shot, a pass, a catch, a steal, a block
   (SAY.act). Everyone hears of it a moment later, and has it happen there
   as well, by the very same code.

   Two of you can do things that can't both have happened: get to the same
   rebound, or one of you shoot as another has it off them. So one page
   (whoever came first; if they go, the next) runs what's nobody's, the
   computer's players and the calls, and has the last word: it goes by what
   it hears in the order it hears it, and says how it all stands every so
   often (SAY.truth), with how much of what each of you has said it had
   heard by then. Anyone who's got it otherwise, and has said nothing since,
   comes round to that. */

let net: Net | null = null;
/** Whether it's for this page to say (who's scored, whose ball it is) */
const decides = () => !net || net.runs;
/** Whoever has this place, seen from here; and which place somebody has */
function whoAt(g: number): Who {
  const me = net!.me;
  if (g === me) return 'you';
  return g < 2 === me < 2 ? match.mate! : match.opp[g % 2];
}
function slotOf(w: Who): number {
  const me = net!.me;
  if (w === 'you') return me;
  return w === match.mate ? me ^ 1 : (me < 2 ? 2 : 0) + match.opp.indexOf(w);
}
/** A side, as everyone has them, and back */
const knownSide = (s: Side) => ((s === 'us') === net!.me < 2 ? 0 : 1);
const sideAt = (k: number): Side => ((k === 0) === net!.me < 2 ? 'us' : 'them');
/** You, or somebody else's player */
const human = (w: Who): boolean => w === 'you' || (!!net && net.who[slotOf(w)] === 'them');
/** Moved by another page: somebody else's, or the computer's if it isn't this one that runs those */
const elsewhere = (w: Who): boolean => !!net && w !== 'you' && (!net.runs || net.who[slotOf(w)] === 'them');
/** (for someone else's player) on their way up with it */
const goingUp = (w: Who) => w !== 'you' && (w.play!.move === 'shoot' || w.play!.move === 'dunk');
/** How fast someone's going (m/s) */
function velOf(w: Who, you: YouInput): [number, number] {
  if (w === 'you') return [you.vx, you.vz];
  const g = net && NT.got[slotOf(w)];
  return g ? [g.vx, g.vz] : [0, 0];
}

/** What's said, first number in each */
const SAY = { at: 1, act: 2, truth: 3 };
const ACT = { shot: 1, pass: 2, grab: 3, strip: 4, swat: 5, hit: 6, shove: 7, drop: 8, clear: 9, stepped: 10, call: 11, ankles: 12, toss: 13, basket: 14, whistle: 15 };
const PHASES: Phase[] = ['intro', 'check', 'live', 'out', 'scored', 'over'];
/** How many numbers there are to each of those, at the least. One that's cut
    short isn't gone by: what's missing would be no number at all, and that
    gets into everything */
const LONG: Record<number, number> = { [ACT.shot]: 13, [ACT.pass]: 12, [ACT.strip]: 11, [ACT.swat]: 7, [ACT.hit]: 13, [ACT.shove]: 8, [ACT.drop]: 10, [ACT.ankles]: 8, [ACT.basket]: 6, [ACT.whistle]: 6 };
const BASKET_LONG = 15;
const TRUTH_LONG = 27;
/** as far from the hoop as anything's said to be (m), as fast as the ball's said to go, and as hard as you're shoved (m/s) */
const FAR = 60;
const FAST = 60;
const HARD = 15;
const FLIGHTS = ['', 'shot', 'pass', 'loose'] as const;
const WHYS = ['Out of bounds', 'Gone out', 'Held ball', 'Shot clock'];
const STYLES = Object.keys(DUNKS) as DunkId[];
const MOVES: Move[] = ['none', 'ready', 'dribble', 'hold', 'shoot', 'defend', 'block', 'cheer', 'dunk', 'hang', 'shove', 'swipe', 'pass', 'catch'];
/** how often everyone's told where the ones moved here are, and how it stands: with the ball in the air, and otherwise (s) */
const TELL = 1 / 15;
const TRUTH_FLYING = 1 / 12;
const TRUTH = 0.4;
/** not having been able to go by what's said for this long, it's gone by anyway (s) */
const LOST = 1.5;
/** in a game with other people, this long to get a shot off (s), and from here it's counted down on the scoreboard */
export const SHOT_CLOCK = 20;
export const CLOCK_SHOWN = 6;

type Heard = { x: number; z: number; hop: number; vh: number; yaw: number; vx: number; vz: number; move: Move; t: number; style: DunkId; hand: 1 | -1; age: number };
const NT = {
  /** where the ones moved elsewhere were last heard to be, by place */
  got: [null, null, null, null] as (Heard | null)[],
  /** how much has been said here; and how much heard from each place */
  seq: 0,
  heard: [0, 0, 0, 0],
  told: 0,
  truthT: 0,
  /** how it stood when that was last said */
  sig: '',
  /** since what was said could last be gone by */
  sure: 0,
  /** whose the shot clock's running on */
  side: 'us' as Side,
  /** you, last frame */
  you: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, facing: 0, up: 0, shoot: false, press: false, pass: false, turbo: false } as YouInput,
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Say that something's been done */
function act(kind: number, who: Who, ...more: number[]) {
  net!.say([SAY.act, ++NT.seq, kind, slotOf(who), ...more.map(r3)]);
}
/** The ball, where it is and the way it's going */
function ballSaid(): number[] {
  const b = match.ball!;
  const h = match.hoop!;
  return [b.x - h.x, b.y - h.y, b.z - h.z, b.vx, b.vy, b.vz].map(r3);
}
/** The shot that's just gone up: the ball, how far out it's from, and what sort */
function shotSaid(): number[] {
  const s = match.shot!;
  return [...ballSaid(), r3(s.dist), (s.counts ? 1 : 0) + (s.dunk ? 2 : 0) + (s.perfect ? 4 : 0), s.style ? STYLES.indexOf(s.style) : -1];
}
/** The ball where it's said to be, `ago` since: on by that long, and drawn easing there from where it was */
function putBall(d: number[], i: number, ago: number) {
  const b = match.ball!;
  const h = match.hoop!;
  const [wx, wy, wz] = [b.x + (b.shift?.[0] ?? 0), b.y + (b.shift?.[1] ?? 0), b.z + (b.shift?.[2] ?? 0)];
  let [x, y, z] = [h.x + within(d[i], FAR), h.y + within(d[i + 1], FAR), h.z + within(d[i + 2], FAR)];
  const [vx, vz] = [within(d[i + 3], FAST), within(d[i + 5], FAST)];
  let vy = within(d[i + 4], FAST);
  // (not through the floor, nor by the rim, where which way it goes is a matter of millimetres)
  const t = Math.min(0.25, ago);
  const ny = y + vy * t - 4.905 * t * t;
  const clear = Math.hypot(x - h.x, z - h.z) > 0.9 || Math.abs(y - h.y) > 0.9;
  if (clear && ny > floorAt(x, z, y + 0.3).y + b.r + 0.02) {
    x += vx * t;
    z += vz * t;
    y = ny;
    vy -= 9.81 * t;
  }
  Object.assign(b, { x, y, z, vx, vy, vz, grounded: false, still: 0 });
  const off = Math.hypot(wx - x, wy - y, wz - z);
  b.shift = off < 5 ? [wx - x, wy - y, wz - z] : undefined;
  if (off < 5) softHeld.hand(TAKEN);
  else freshBall();
}

/** Into a game with others: which match it is between you, too (they take turns to start with it) */
export function startHoopsNet(h: Hoop, n: Net, game: number) {
  startMatch(h);
  net = n;
  match.together = true;
  match.hard = false;
  Object.assign(NT, { got: [null, null, null, null], seq: 0, heard: [0, 0, 0, 0], told: 0, truthT: 0, sig: '', sure: 0 });
  called();
  startOver(game);
  enter('intro');
}
/** Another, between the same of you */
export function hoopsMatch(game: number) {
  if (!net) return;
  startOver(game);
  enter('check');
  say('Run it back', 'big');
}
function startOver(game: number) {
  match.score = { us: 0, them: 0 };
  match.poss = sideAt(game % 2);
  match.winner = null;
  match.streak = new Map();
  match.misses = new Map();
  match.cold = new Set();
  match.hot = match.coldNews = match.spike = null;
  match.turbo = 1;
  match.checks = 0;
  Object.assign(match, { passing: null, throwing: null, spun: 0, sinceCut: 9, ankleCool: 0 });
  // (each of you in a place of your own to start from)
  const k = net!.me % 2;
  match.placeYou = match.poss === 'us' ? (k ? toWorld(...spots()[1]) : toWorld(frame.arc + 2.2, 0)) : k ? toWorld(3.6, -2.4) : toWorld(frame.arc + 0.2, 0.6);
}
/** What everyone's called, and a bag on the back of anyone who's a person, as you have */
function called() {
  const name = (w: Person) => {
    const g = slotOf(w);
    return net!.names[g] || NAMES[(net!.seed + g * 5) % NAMES.length];
  };
  match.names = { mate: name(match.mate!), opp: [name(match.opp[0]), name(match.opp[1])] };
  for (const w of players()) w.look.pack = human(w) ? 0 : -1;
}
/** Somebody's come or gone: the computer has their place, or they have it back */
export function hoopsWho(n: Net) {
  if (!net) return;
  net = n;
  called();
  match.think = 0.4;
  NT.sig = '';
  // (a block that was theirs to see through)
  if (match.swat && n.runs && !human(match.swat.w)) match.swat.mine = true;
  changed();
}

/* Telling them ------------------------------------------------------------------------------------ */

/** What your arms are at, as one of theirs would be */
function yourMove(you: YouInput): [Move, number] {
  const T = arena.poseT;
  const f = arena.flight;
  switch (arena.pose) {
    case 'dunk':
      return ['dunk', f && !f.hang ? (f.t / f.T) * NPC_DUNK : NPC_DUNK];
    case 'ballUp':
      return ['shoot', Math.min(0.4, match.jumper?.t ?? 0)];
    case 'release':
      return ['shoot', 0.42 + T];
    case 'spike':
      return ['block', 0.6 + Math.max(0, T)];
    case 'lob':
    case 'pass':
      return ['pass', T];
    case 'dribble':
    case 'hold':
    case 'block':
    case 'cheer':
    case 'hang':
    case 'shove':
    case 'swipe':
    case 'catch':
      return [arena.pose, Math.max(0, T)];
  }
  const pace = Math.hypot(you.vx, you.vz);
  if (match.phase === 'live' && match.poss === 'them' && pace < 2.4) return ['defend', T];
  return [pace < 0.7 ? 'ready' : 'none', T];
}

function tellThem(dt: number, you: YouInput) {
  const n = net!;
  const h = match.hoop!;
  NT.told -= dt;
  if (NT.told <= 0) {
    NT.told = TELL;
    const d: number[] = [SAY.at];
    for (let g = 0; g < 4; g++) {
      const w = whoAt(g);
      if (elsewhere(w)) continue;
      if (w === 'you') {
        const [move, t] = yourMove(you);
        const hand = arena.cross >= 0 ? -arena.hand : arena.hand;
        d.push(g, r3(you.x - h.x), r3(you.z - h.z), r3(Math.max(0, you.up)), r3(wrapA(you.facing + Math.PI)), r3(you.vx), r3(you.vz), MOVES.indexOf(move), r3(t), (STYLES.indexOf(arena.dunk) + 1) * hand);
      } else {
        const p = w.play!;
        const v = p.pace;
        const [dx, dz] = [p.tx - w.home[0], p.tz - w.home[1]];
        const l = Math.hypot(dx, dz);
        const k = l > 0.05 && w.hop <= 0 ? v / l : 0;
        d.push(g, r3(w.x - h.x), r3(w.z - h.z), r3(w.hop), r3(wrapA(w.yaw + w.spin)), r3(dx * k), r3(dz * k), Math.max(0, MOVES.indexOf(p.move)), r3(p.t), (STYLES.indexOf(p.style ?? 'power') + 1) * ((p.cross ?? -1) >= 0 ? -(p.hand ?? 1) : (p.hand ?? 1)));
      }
    }
    n.say(d);
  }
  if (!n.runs) return;
  NT.truthT -= dt;
  const flying = match.phase === 'live' && !match.holder;
  const holder = match.holder ? slotOf(match.holder) : -1;
  const f = match.flight;
  const sig = [match.phase, holder, f?.kind, match.poss, match.score.us, match.score.them, match.winner, match.checks].join();
  if (sig === NT.sig && NT.truthT > 0) return;
  NT.sig = sig;
  NT.truthT = flying ? TRUTH_FLYING : TRUTH;
  const mine = knownSide('us') === 0;
  let cold = 0;
  for (const w of match.cold) cold |= 1 << slotOf(w);
  n.say([
    SAY.truth,
    ...[0, 1, 2, 3].map((g) => (g === n.me ? NT.seq : NT.heard[g])),
    PHASES.indexOf(match.phase),
    r3(match.t),
    knownSide(match.poss),
    holder,
    (match.clear ? 1 : 0) + (match.wasIn ? 2 : 0),
    f ? FLIGHTS.indexOf(f.kind) : 0,
    r3(f?.t ?? 0),
    mine ? match.score.us : match.score.them,
    mine ? match.score.them : match.score.us,
    match.winner ? knownSide(match.winner) : -1,
    match.hot ? slotOf(match.hot) : -1,
    match.hotLeft,
    cold,
    match.checks,
    r3(match.shotClock),
    match.toss ? 1 : 0,
    ...ballSaid(),
  ]);
}

/* Hearing them ------------------------------------------------------------------------------------- */

/** Each frame, before the game's: the ones moved elsewhere to where they've got to */
function hearFrame(dt: number, you: YouInput) {
  NT.you = you;
  NT.sure += dt;
  for (const w of players()) if (elsewhere(w)) stepElsewhere(w, dt);
}

/** how long somebody's way is taken to go on for, unheard (s); and the fastest they're brought to where they are (m/s) */
const CARRIES = 0.18;
const CATCH_UP = 7.5;

function stepElsewhere(w: Person, dt: number) {
  const g = NT.got[slotOf(w)];
  if (!g || knocked(w)) return;
  const p = w.play!;
  const h = match.hoop!;
  g.age += dt;
  g.t += dt;
  // (on the way they were going, a little: less and less, the longer it is since they were heard from)
  const on = CARRIES * (1 - Math.exp(-g.age / CARRIES));
  const dx = h.x + g.x + g.vx * on - w.home[0];
  const dz = h.z + g.z + g.vz * on - w.home[1];
  // (a good way behind them, it's made up at a run: they don't jump there)
  const far = Math.hypot(dx, dz);
  const k = far > 9 ? 1 : Math.min(1 - Math.exp(-14 * dt), (Math.max(CATCH_UP, 1.3 * Math.hypot(g.vx, g.vz)) * dt) / Math.max(far, 1e-6));
  w.home[0] += dx * k;
  w.home[1] += dz * k;
  p.pace += (Math.hypot(g.vx, g.vz) - p.pace) * Math.min(1, dt * 10);
  p.tx = w.home[0];
  p.tz = w.home[1];
  p.face = w.home[2] = g.yaw;
  p.style = g.style;
  // (the ball to the other hand: across in front, as they had it go)
  if ((p.hand ?? 1) !== g.hand && (p.cross ?? -1) < 0) {
    if (p.move === 'dribble' && w === match.holder && w.hop <= 0.05) p.cross = 0;
    else p.hand = g.hand;
  }
  if (p.move !== g.move) {
    setMove(w, g.move);
    if (g.move !== 'dribble') p.t = g.t;
    if (g.move === 'dunk' || g.move === 'block') sfx('jump', w.x, w.y, w.z, 0.7);
  } else if (g.move !== 'dribble' && Math.abs(p.t - g.t) > 0.15) p.t = g.t;
  const to = g.age < 0.4 ? Math.max(0, g.hop + g.vh * Math.min(on, 0.1)) : 0;
  w.vy = 0;
  w.hop += (to - w.hop) * (1 - Math.exp(-24 * dt));
  if (w.hop < 0.01) w.hop = 0;
}

/** The ball with somebody moved elsewhere: wherever what they're doing has it */
function carry(w: Person, dt: number, you: YouInput) {
  const b = match.ball!;
  const p = w.play!;
  b.held = w;
  switch (p.move) {
    case 'shoot': {
      const k = Math.min(1, p.t / windFor(false));
      holdAt(b, gathered(hands(w, 0.32 - 0.1 * k, 1.15 + 1.0 * k + w.hop), dt));
      return;
    }
    case 'dunk':
      holdAt(b, gathered(dunkHold(w, p.style ?? 'power', Math.min(CONTACT, p.t / NPC_DUNK)), dt));
      return;
    case 'pass':
    case 'catch':
    case 'hold':
      holdAt(b, gathered(hands(w, p.move === 'pass' ? 0.5 : 0.36, 1.15 + w.hop / w.look.size), dt));
      return;
    default: {
      // (what they're doing's theirs to say: only the ball's bounced here)
      const move = p.move;
      dribble(w, dt, you);
      if (move !== 'dribble') setMove(w, 'dribble');
    }
  }
}

/** What another page has said, `ago` (s) since; `by`: whose */
export function hearHoops(d: number[], by: number, ago: number) {
  if (!net || !match.on || !match.ball) return;
  net.lag += (Math.min(0.4, ago) - net.lag) * 0.1;
  switch (d[0]) {
    case SAY.at: {
      const h = match.hoop!;
      for (let k = 1; k + 9 < d.length; k += 10) {
        const g = d[k];
        if (!isSeat(g) || !elsewhere(whoAt(g))) continue;
        const was = NT.got[g];
        const hop = Math.min(4, Math.max(0, d[k + 3]));
        const [x, z] = [within(d[k + 1], FAR), within(d[k + 2], FAR)];
        const n = Math.abs(d[k + 9]);
        const since = was ? was.age - Math.min(0.2, ago) : 0;
        NT.got[g] = {
          x,
          z,
          hop,
          vh: was && since > 0.02 ? clamp((hop - was.hop) / Math.max(TELL, since), -9, 9) : 0,
          yaw: d[k + 4],
          vx: within(d[k + 5], FAST),
          vz: within(d[k + 6], FAST),
          move: MOVES[d[k + 7]] ?? 'none',
          t: d[k + 8] + Math.min(0.2, ago),
          style: STYLES[n - 1] ?? 'power',
          hand: d[k + 9] < 0 ? -1 : 1,
          age: Math.min(0.2, ago),
        };
        // (the first that's heard of them: they're there)
        if (!was) {
          const w = whoAt(g) as Person;
          w.home[0] = w.x = w.rx = h.x + x;
          w.home[1] = w.z = w.rz = h.z + z;
          w.ox = w.oz = 0;
        }
      }
      return;
    }
    case SAY.act:
      if (!isSeat(d[3]) || d.length < (LONG[d[2]] ?? 4)) return;
      NT.heard[by] = d[1];
      heardAct(d, by === net.host, ago);
      return;
    case SAY.truth:
      if (!net.runs && by === net.host && d.length >= TRUTH_LONG) believe(d, ago);
  }
}

/** The ball's not yours any more, whatever you were at with it */
function giveUp() {
  if (match.holder !== 'you') return;
  match.jumper = match.dunking = match.passing = null;
  match.charge = 0;
  match.canDunk = 0;
  if (arena.pose === 'ballUp' || arena.pose === 'dribble' || arena.pose === 'pass' || arena.pose === 'lob') setPose('none');
}

/** Something somebody's done: `boss` if it's from whoever has the last word */
function heardAct(d: number[], boss: boolean, ago: number) {
  const [, , kind, g] = d;
  const w = whoAt(g);
  const b = match.ball!;
  const you = NT.you;
  const live = match.phase === 'live';
  // (only as it could have been from here: otherwise it's for the one who has the last word to say if it was)
  const could = (yes: boolean) => boss || (live && yes);
  if (w === 'you' && kind !== ACT.swat && kind !== ACT.hit && kind !== ACT.basket && kind !== ACT.whistle && kind !== ACT.toss) return;
  switch (kind) {
    case ACT.shot: {
      if (!could(match.holder === w) || !live) return;
      const [dist, flags, style] = d.slice(10);
      const inHand: [number, number, number] = [b.x, b.y, b.z];
      giveUp();
      launch(b, 0, 0, 0, w);
      const dunk = !!(flags & 2);
      putBall(d, 4, dunk ? 0 : ago);
      spinAlong(b, b.vx, b.vz, dunk ? 9 : dist < 2.2 ? SHOT_SPIN / 2 : SHOT_SPIN);
      b.shotFrom = dunk ? 0 : dist;
      match.holder = null;
      match.held = 0;
      match.flight = { kind: 'shot', t: ago, from: w };
      match.shot = { by: w, side: sideOf(w), dist, counts: !!(flags & 1), dunk, ...(dunk && { style: STYLES[style] ?? 'power' }), ...(flags & 4 && { perfect: true }) };
      match.shut = { w, t: 0.3 };
      if (dunk) {
        const h = match.hoop!;
        arena.shake = 0.6;
        sfx('rim', h.x, h.y, h.z, 1.6);
        sfx('doink', h.x, h.y, h.z, 0.5);
      } else {
        sfx('throw', b.x, b.y, b.z, 0.8);
        if (!match.swat && blocked(w, inHand[0], inHand[2], dist, inHand, you)) return;
      }
      changed();
      return;
    }
    case ACT.pass: {
      if (!could(match.holder === w) || !live) return;
      giveUp();
      launch(b, 0, 0, 0, w);
      putBall(d, 6, ago);
      spinAlong(b, b.vx, b.vz, d[5] ? -6 : -9);
      match.holder = null;
      match.held = 0;
      match.shot = null;
      match.flight = { kind: 'pass', t: ago, to: whoAt(d[4] & 3), from: w, oop: !!d[5] };
      sfx('throw', b.x, b.y, b.z, 0.5);
      if (d[5]) say('Alley—', 'info');
      else changed();
      return;
    }
    case ACT.grab: {
      const near = w !== 'you' && Math.hypot(b.x - w.x, b.z - w.z) < 3.2;
      if (!could(!match.holder && !match.swat && near) || !live) return;
      giveUp();
      match.swat = null;
      catchBy(w, you);
      return;
    }
    case ACT.strip: {
      const from = whoAt(d[4] & 3);
      if (!could(match.holder === from) || !live) return;
      giveUp();
      match.windup = match.slam = null;
      stolen(from, w, you);
      putBall(d, 5, ago);
      return;
    }
    case ACT.swat: {
      const by = whoAt(d[4] & 3);
      const dunk = !!d[6];
      const up = !match.holder && !match.swat && match.flight?.kind === 'shot' && match.shot?.by === by && match.flight.t < 0.9;
      if (!could(up || (dunk && match.holder === by)) || !live) return;
      giveUp();
      match.holder = null;
      match.windup = match.slam = null;
      match.shut = { w: by, t: SHUT };
      swat(w, by, !!d[5], dunk, you, false);
      return;
    }
    case ACT.hit: {
      if (!could(match.swat?.w === w) || !live) return;
      const s = match.swat ?? { w, by: whoAt(d[4] & 3), spike: !!d[5], dunk: !!d[6], t: 0, T: 0, from: [b.x, b.y, b.z] as [number, number, number], hit: false, mine: false };
      Object.assign(s, { hit: true, t: 0, from: [b.x, b.y, b.z] });
      match.swat = s;
      match.holder = null;
      hitAway(s, you);
      putBall(d, 7, ago);
      if (w === 'you') setPose('spike', -0.12);
      return;
    }
    case ACT.shove: {
      const at = whoAt(d[4] & 3);
      const [vx, vz] = [within(d[5], HARD), within(d[6], HARD)];
      const rode = !!d[7];
      if (at === 'you') shovedBy(w, vx, vz, rode);
      else if (!human(at)) {
        if (rode) {
          at.vx += vx;
          at.vz += vz;
        } else knockPerson(at, vx, vz, true);
        if (!rode && match.holder === at && !elsewhere(at)) fumble(at, 3);
      }
      return;
    }
    case ACT.ankles: {
      const at = whoAt(d[4] & 3);
      const [vx, vz] = [within(d[5], HARD), within(d[6], HARD)];
      if (at !== 'you') {
        if (!human(at)) knockPerson(at, vx, vz, !!d[7]);
      } else if (!arena.flight && you.up < 0.1) {
        match.shoved = { vx: vx * 1.3, vz: vz * 1.3 };
        setPose('stagger');
        say(`${nameOf(w)} shook you`, 'bad');
      }
      return;
    }
    case ACT.drop:
      if (!could(match.holder === w) || !live) return;
      giveUp();
      launch(b, 0, 0, 0, w);
      putBall(d, 4, ago);
      match.holder = null;
      match.windup = match.slam = null;
      match.shot = null;
      match.flight = { kind: 'loose', t: ago };
      match.shut = { w, t: SHUT };
      say('Loose ball', 'info');
      return;
    case ACT.clear:
      if (match.holder === w) match.clear = false;
      return;
    case ACT.stepped:
      if (net!.runs && live && match.holder === w) turnover('Out of bounds');
      return;
    case ACT.call:
      match.called = ballClock();
      match.caller = w;
      if (w === match.mate && match.holder === 'you') say(`${nameOf(w)} wants it`, 'info');
      return;
    case ACT.toss:
      if (!boss || (match.phase !== 'check' && match.phase !== 'intro') || match.toss) return;
      toss(you);
      return;
    case ACT.basket: {
      if (!boss || net!.runs || (d[4] >= 0 && d.length < BASKET_LONG)) return;
      giveUp();
      const side = sideAt(d[5]);
      if (d[4] < 0) {
        match.shot = null;
        b.by = null;
        match.poss = side;
      } else {
        const [dist, flags, style] = d.slice(12);
        match.shot = { by: whoAt(d[4] & 3), side, dist, counts: !!(flags & 1), dunk: !!(flags & 2), ...(flags & 2 && { style: STYLES[style] ?? 'power' }), ...(flags & 4 && { perfect: true }) };
      }
      match.holder = null;
      scoredOn(b);
      return;
    }
    case ACT.whistle: {
      if (!boss || net!.runs) return;
      giveUp();
      const to = sideAt(d[5]);
      if (WHYS[d[4]] === 'Gone out') {
        goneOut(to);
        return;
      }
      enter('check');
      match.poss = to;
      say(`${WHYS[d[4]] ?? 'Whistle'} · ${to === 'us' ? 'your ball' : 'their ball'}`, to === 'us' ? 'info' : 'bad');
    }
  }
}

/** Shoved, by somebody somewhere else: off your spot, and (unless you rode it out) the ball out of your hands */
function shovedBy(w: Who, vx: number, vz: number, rode: boolean) {
  // (not out of the air, at the rim)
  if (arena.flight || match.phase === 'over') return;
  match.shoved = { vx: vx * (rode ? 1 : 0.8), vz: vz * (rode ? 1 : 0.8) };
  arena.shake = rode ? 0.3 : 0.7;
  if (rode) {
    say('Rode it out', 'good');
    return;
  }
  const had = match.holder === 'you' && match.phase === 'live';
  giveUp();
  setPose('stagger');
  if (!had) {
    say(`Shoved by ${nameOf(w)}`, 'bad');
    return;
  }
  const b = match.ball!;
  b.held = null;
  launch(b, vx * 0.3 + rand(-1.5, 1.5), 1.6, vz * 0.3 + rand(-1.5, 1.5), 'you');
  match.holder = null;
  match.flight = { kind: 'loose', t: 0 };
  match.shut = { w: 'you', t: SHUT };
  act(ACT.drop, 'you', ...ballSaid());
  say('Shoved off it!', 'bad');
}

/** How it stands, from whoever has the last word */
function believe(d: number[], ago: number) {
  // (from before they'd heard something that has been here: it'll be along again in a moment)
  const known = [0, 1, 2, 3].every((g) => d[1 + g] >= (g === net!.me ? NT.seq : NT.heard[g]));
  if (!known && NT.sure < LOST) return;
  NT.sure = 0;
  for (let g = 0; g < 4; g++) if (g !== net!.me) NT.heard[g] = Math.min(NT.heard[g], d[1 + g]);
  const [ph, t, poss, holder, bits, kind, ft, sa, sb, won, hot, hotLeft, cold, checks, clock, tossing] = d.slice(5);
  const b = match.ball!;
  const phase = PHASES[ph] ?? match.phase;
  const has = isSeat(holder) ? whoAt(holder) : null;
  const mine = knownSide('us') === 0;
  const score = { us: mine ? sa : sb, them: mine ? sb : sa };
  const news = score.us !== match.score.us || score.them !== match.score.them || match.poss !== sideAt(poss) || match.clear !== !!(bits & 1);
  match.score = score;
  match.winner = won < 0 ? null : sideAt(won);
  match.checks = checks;
  match.shotClock = clock;
  if (phase !== match.phase) {
    if (phase === 'live' && has && (match.phase === 'check' || match.phase === 'intro')) {
      match.poss = sideAt(poss);
      goLive(has, !!(bits & 1));
    } else if (phase === 'over') onFrom();
    else {
      if (match.phase === 'out' || match.celebrate?.cut) easeBack();
      giveUp();
      enter(phase);
      if (phase === 'out') match.phase = 'live';
      if (phase === 'out') goneOut(sideAt(poss));
    }
    match.t = t + ago;
  }
  match.poss = sideAt(poss);
  match.clear = !!(bits & 1);
  const hotOne = isSeat(hot) ? whoAt(hot) : null;
  if (hotOne !== match.hot) match.hot = hotOne;
  match.hotLeft = hotLeft;
  for (let g = 0; g < 4; g++) {
    const w = whoAt(g);
    if (cold & (1 << g)) match.cold.add(w);
    else match.cold.delete(w);
  }
  if ((match.phase === 'check' || match.phase === 'intro') && tossing && !match.toss) toss(NT.you);
  if (match.phase === 'live') {
    if (has && has !== match.holder) {
      // somebody has it, and it isn't who it looked like
      giveUp();
      match.swat = match.shot = match.flight = null;
      match.windup = match.slam = null;
      match.holder = has;
      match.held = 0;
      match.wasIn = !!(bits & 2);
      b.by = has;
      b.held = has;
      if (has === 'you') setPose('catch');
      else gather(has);
      changed();
    } else if (!has) {
      const f = FLIGHTS[kind] || 'loose';
      if (match.holder) {
        giveUp();
        if (b.held !== null) b.held = null;
        match.holder = null;
        match.flight = { kind: f, t: ft };
        changed();
      }
      if (match.flight && match.flight.kind !== f && f === 'loose') match.flight = { kind: 'loose', t: ft };
      match.flight ??= { kind: f, t: ft };
      if (b.held === null && !match.swat) putBall(d, 21, ago);
    }
  }
  if (news) changed();
}

/** So long to shoot: from having it, or getting it back off the rim */
function stepShotClock(dt: number) {
  if (match.poss !== NT.side || match.flight?.kind === 'shot') {
    NT.side = match.poss;
    match.shotClock = SHOT_CLOCK;
    return;
  }
  const was = Math.ceil(match.shotClock);
  match.shotClock = Math.max(0, match.shotClock - dt);
  if (Math.ceil(match.shotClock) !== was && was <= CLOCK_SHOWN + 1) changed();
  // (already on the way up with it: that's in time)
  if (match.shotClock > 0 || !decides() || !match.holder || match.jumper || match.dunking || match.windup || match.slam || goingUp(match.holder)) return;
  sfx('buzzer', match.hoop!.x, match.hoop!.y, match.hoop!.z, 0.6);
  turnover('Shot clock');
}

/* --- Who's who --------------------------------------------------------------------------- */

export const sideOf = (w: Who): Side => (w === 'you' || w === match.mate ? 'us' : 'them');
export const players = (): Person[] => (match.mate ? [match.mate, ...match.opp] : [...match.opp]);
export function nameOf(w: Who): string {
  return w === 'you' ? 'You' : w === match.mate ? match.names.mate : w === match.opp[0] ? match.names.opp[0] : w === match.opp[1] ? match.names.opp[1] : '';
}
function posOf(w: Who, you: YouInput): [number, number] {
  return w === 'you' ? [you.x, you.z] : [w.x, w.z];
}
const teammateOf = (w: Who): Who => (w === 'you' ? match.mate! : w === match.mate ? 'you' : w === match.opp[0] ? match.opp[1] : match.opp[0]);
function nearestFoe(side: Side, x: number, z: number, you: YouInput): [Who | null, number] {
  const foes: Who[] = side === 'us' ? match.opp : ['you', match.mate!];
  let best: Who | null = null;
  let bd = Infinity;
  for (const f of foes) {
    const [fx, fz] = posOf(f, you);
    const d = Math.hypot(fx - x, fz - z);
    if (d < bd) {
      bd = d;
      best = f;
    }
  }
  return [best, bd];
}
/** someone of theirs between a point and the rim, close to the line */
function laneBlocked(side: Side, x: number, z: number, you: YouInput): boolean {
  const h = match.hoop!;
  const dx = h.x - x;
  const dz = h.z - z;
  const d = Math.hypot(dx, dz) || 1;
  for (const f of side === 'us' ? match.opp : (['you', match.mate!] as Who[])) {
    const [fx, fz] = posOf(f, you);
    const along = ((fx - x) * dx + (fz - z) * dz) / d;
    const off = Math.abs((fx - x) * dz - (fz - z) * dx) / d;
    if (along > 0.3 && along < d && off < 0.9) return true;
  }
  return false;
}

/* --- Starting and stopping --------------------------------------------------------------- */

export function courtNear(x: number, z: number): Hoop | null {
  let best: Hoop | null = null;
  let bd = JOIN_RANGE;
  for (const c of PITCHES) {
    if (c.kind !== 'basketball') continue;
    const h = HOOPS.find((o) => o.court === c && o.side === 1);
    if (!h) continue;
    const d = Math.hypot(c.x - x, c.z - z) - c.len / 2;
    if (d < bd) {
      bd = Math.max(0, d);
      best = h;
    }
  }
  return best;
}

function dress(w: Person, shirt: number) {
  w.look.shirt = shirt;
  w.look.sleeves = false;
  w.look.shorts = true;
  w.look.pack = -1;
  w.look.size = Math.max(w.look.size, 1.04);
  if (w.look.style === 3) w.look.style = 0;
}

export function startMatch(h: Hoop) {
  if (match.on) endMatch();
  sim.rate = 1;
  stopReplay();
  rp.clock = 0;
  setFrame(h);
  match.on = true;
  match.hoop = h;
  match.court = h.court;
  benched.add(h.court);
  const names = [...NAMES].sort(() => Math.random() - 0.5);
  const [ex, ez] = toWorld(frame.arc * 0.6, frame.halfW + 1.5);
  const mate = player(ex, ez, 0);
  dress(mate, RED);
  const opp = [0, 1].map((k) => {
    const [x, z] = toWorld(frame.arc * 0.6 + 1.2 + k, frame.halfW + 1.8);
    const w = player(x, z, 0);
    dress(w, BLUE);
    return w;
  });
  match.mate = mate;
  match.opp = opp;
  match.names = { mate: names[0], opp: [names[1], names[2]] };
  match.together = false;
  match.hard = isHard('hoops');
  match.beat = null;
  match.checks = 0;
  match.caller = null;
  const [bx, bz] = toWorld(frame.arc + 1.3, 0);
  const ball = makeBall('basket', bx, floorAt(bx, bz).y + 0.12, bz, false);
  balls.push(ball);
  match.ball = ball;
  freshBall();
  match.score = { us: 0, them: 0 };
  match.poss = 'us';
  match.winner = null;
  match.turbo = 1;
  Object.assign(match, { passing: null, throwing: null, spun: 0, sinceCut: 9, ankleCool: 0 });
  match.fHeld = false;
  match.streak = new Map();
  match.hot = null;
  match.misses = new Map();
  match.cold = new Set();
  match.coldNews = null;
  match.spike = null;
  match.seenScore = ball.scoredT;
  // a dunk package each for them
  // (one of the three with a style to them: the mix of everything is yours)
  const theirs = PACKAGES.filter((p) => p.id !== 'all');
  const pk = () => theirs[Math.floor(Math.random() * theirs.length)].id;
  match.pkgs = new Map([
    [mate, pk()],
    [opp[0], pk()],
    [opp[1], pk()],
  ]);
  match.lastDunk = new Map();
  match.hang = null;
  match.youHang = null;
  match.marks = new Map<Person, Who>([
    [mate, opp[1]],
    [opp[0], 'you'],
    [opp[1], mate],
  ]);
  match.spots = new Map();
  // the court and its run-off, while you play: everyone else keeps off
  // (the pickup game there waits just past it, fieldPlay.ts benchSpot)
  const c = h.court;
  claimArea('hoops', { x: c.x, z: c.z, ux: c.ux, uz: c.uz, hu: c.len / 2 + c.run[0], hv: c.wid / 2 + c.run[1] }, players);
  // the arena: a camera from behind the top of the key, arcade legs
  arena.on = true;
  arena.yaw = Math.atan2(h.nx, h.nz);
  arena.run = 6.6;
  arena.sprint = 9.6;
  arena.jump = 8.4;
  arena.racket = false;
  arena.cam.fov = FOV;
  match.placeYou = toWorld(frame.arc + 2.2, 0);
  match.out = null;
  enter('intro');
  // the camera's opening shot, now: the scene draws a frame before the game
  // steps, and it mustn't be from wherever the last game left the camera
  // (or the world's origin, inside the hill: a flash of nothing)
  const [px, pz] = match.placeYou;
  const py = floorAt(px, pz, frame.floor + 1).y;
  aim({ x: px, y: py, z: pz, vx: 0, vy: 0, vz: 0, facing: arena.yaw, up: 0, shoot: false, press: false, pass: false, turbo: false }, 0);
  arena.cut = true;
  say(`2-on-2 · first to ${TARGET}`, 'big');
  sfx('cheer', h.x, h.y, h.z, 0.8);
}

export function endMatch() {
  if (!match.on) return;
  stopReplay();
  for (const w of players()) {
    const i = people.indexOf(w);
    if (i >= 0) people.splice(i, 1);
  }
  const b = match.ball;
  if (b) {
    const i = balls.indexOf(b);
    if (i >= 0) balls.splice(i, 1);
  }
  if (match.court) unbench(match.court);
  releaseArea('hoops');
  leaveArena();
  camBack.on = camIn.on = inScene = false;
  sim.rate = 1;
  match.on = false;
  match.mate = null;
  match.opp = [];
  match.ball = null;
  match.holder = null;
  match.flight = null;
  match.windup = null;
  match.slam = null;
  match.jumper = null;
  match.dunking = null;
  match.shot = null;
  match.charge = 0;
  match.banner = null;
  match.placeYou = null;
  match.out = null;
  match.celebrate = null;
  match.hang = null;
  match.youHang = null;
  net = null;
  match.together = false;
  changed();
}

export function rematch() {
  if (!match.on || net) return;
  stopReplay();
  match.score = { us: 0, them: 0 };
  match.poss = 'us';
  match.winner = null;
  match.hard = isHard('hoops');
  match.beat = null;
  match.streak = new Map();
  match.hot = null;
  match.misses = new Map();
  match.cold = new Set();
  match.coldNews = null;
  match.spike = null;
  match.turbo = 1;
  Object.assign(match, { passing: null, throwing: null, spun: 0, sinceCut: 9, ankleCool: 0 });
  match.placeYou = toWorld(frame.arc + 2.2, 0);
  enter('check');
  say('Run it back', 'big');
}

function enter(phase: Phase) {
  // (a shot still up as play stops, gone out say, missed: not a basket)
  if (phase !== 'scored') missed();
  const was = match.phase;
  match.phase = phase;
  match.t = 0;
  match.flight = null;
  match.windup = null;
  match.passing = null;
  match.throwing = null;
  if (match.slam) match.slam.w.spinRate = 0;
  match.slam = null;
  match.jumper = null;
  match.dunking = null;
  match.shot = null;
  match.charge = 0;
  match.held = 0;
  match.lastVy = 0;
  match.shut = null;
  match.toss = null;
  match.check = null;
  match.gather = null;
  match.swat = null;
  // (hanging off the rim, you stay up there till you drop; and a flight
  // into a basket's scene or out of one, the last of a dunk or your leap
  // in a scene skipped, carries on to its landing: cut short, you dropped
  // out of the air and a reverse never turned you round)
  const f = arena.flight;
  match.landing = !!f && !f.hang && (phase === 'scored' || was === 'scored');
  if (!f?.hang && !match.landing) {
    arena.flight = null;
    setPose('none');
    match.youHang = null;
  }
  arena.face = null;
  arena.cross = -1;
  if (phase !== 'out') match.out = null;
  match.celebrate = null;
  if (phase === 'check' || phase === 'intro') {
    if (decides()) match.checks++;
    match.holder = null;
    match.clear = false;
    match.ball!.held = 'script';
    match.spots.clear();
  }
  changed();
}

/* --- The camera ---------------------------------------------------------------------------- */

function placeCamera(you: YouInput) {
  const b = match.ball!;
  // behind the play, toward the top of the key, drifting across with it,
  // looking between the ball and the rim
  // (a ball out past the apron, or lost, doesn't drag it off the court)
  const [ba0, bb0] = toLocal(b.x, b.z);
  const ba = clamp(ba0, -1, frame.depth + APRON);
  const bb = clamp(bb0, -frame.halfW - APRON, frame.halfW + APRON);
  const [ya0, yb0] = toLocal(you.x, you.z);
  // a little ahead of you, the way you're running
  const va = you.vx * match.hoop!.nx + you.vz * match.hoop!.nz;
  const vb = you.vx * frame.sx + you.vz * frame.sz;
  const ya = ya0 + clamp(va * LEAD, -2, 2);
  const yb = yb0 + clamp(vb * LEAD, -2, 2);
  // on a tall screen, further back, higher and wider, so the sidelines fit
  const tall = arena.aspect > 0 && arena.aspect < 1;
  const back = Math.min(Math.max(Math.max(ba, ya) + (tall ? 8.5 : 6.5), tall ? 12 : 10), frame.depth + (tall ? 9 : 7));
  const across = Math.max(-3.5, Math.min(3.5, (bb * 0.4 + yb * 0.6) * (tall ? 0.75 : 0.6)));
  const [cx, cz] = toWorld(back, across);
  const [lx, lz] = toWorld(Math.max(1, Math.min(ba, ya) * 0.45 + 0.8), (bb * 0.6 + yb * 0.4) * 0.7);
  const c = arena.cam;
  c.x = cx;
  c.z = cz;
  c.y = frame.floor + (tall ? 7.4 : 6.2);
  c.lx = lx;
  c.lz = lz;
  c.fov = tall ? FOV_TALL : FOV;
  // up at the rim for a dunk
  c.ly = frame.floor + (arena.flight || match.slam ? 2.9 : 1.9);
  const h = match.hoop!;
  // driving at the rim with it: the view leans in on the rim, a little lower
  if (match.holder === 'you' && match.phase === 'live') {
    const drive = ease((-va - 1.5) / 4) * ease((10 - ya0) / 4);
    if (drive > 0) {
      c.lx += (h.x - c.lx) * 0.35 * drive;
      c.lz += (h.z - c.lz) * 0.35 * drive;
      c.ly += 0.5 * drive;
      c.x += (h.x - c.x) * 0.08 * drive;
      c.z += (h.z - c.z) * 0.08 * drive;
      c.y -= 0.8 * drive;
    }
  }
  // wide enough for you and the ball both
  const head = you.y + 1.9;
  HOLD[0] = [you.x, you.y + 0.1, you.z];
  HOLD[1] = [you.x, head, you.z];
  HOLD[2] = [b.x, b.y, b.z];
  if (Math.hypot(b.x - h.x, b.z - h.z) < frame.depth + APRON + 4) c.fov = fovToHold(c, HOLD, arena.aspect, c.fov, tall ? FOV_TALL + 12 : FOV + 14);
  // the opening shot: from high and wide, craning down to the court's
  const k = match.phase === 'intro' ? ease(match.t / INTRO_CRANE) : 1;
  if (k < 1) {
    const [ex, ez] = toWorld(back + 6, across + 5);
    const [elx, elz] = toWorld(1.2, 0);
    c.x = ex + (c.x - ex) * k;
    c.z = ez + (c.z - ez) * k;
    c.y = frame.floor + 10.5 + (c.y - frame.floor - 10.5) * k;
    c.lx = elx + (c.lx - elx) * k;
    c.lz = elz + (c.lz - elz) * k;
    c.ly = frame.floor + 2.6 + (c.ly - frame.floor - 2.6) * k;
    c.fov += 6 * (1 - k);
  }
  // and in slow motion, pushed in on the rim
  const s = slowness();
  if (s > 0) {
    c.x += (h.x - c.x) * 0.25 * s;
    c.z += (h.z - c.z) * 0.25 * s;
    c.lx += (h.x - c.lx) * 0.6 * s;
    c.lz += (h.z - c.lz) * 0.6 * s;
    c.ly += (h.y + 0.1 - c.ly) * 0.6 * s;
    c.fov *= 1 - 0.25 * s;
  }
}

/** how far ahead of you (seconds of running) the live camera leads */
const LEAD = 0.35;
/** the opening shot's crane down to the court (seconds) */
const INTRO_CRANE = 2.2;
/** easing back to the court from a cutscene (seconds) */
const CAM_BACK = 0.75;
const HOLD: [number, number, number][] = [
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
];
/** the eased move back from a cutscene's framing */
const camBack = makeBlend();
/** and the eased move into one (no hard cuts: it glides there) */
const camIn = makeBlend();
const CAM_IN = 0.35;
let inScene = false;

/** The camera for this frame: the scene for the phase, eased back from a
    cutscene's framing if one's just ended, and made safe to draw from (out
    of the floor and anything solid, and not looking at itself) */
function aim(you: YouInput, dt: number) {
  // a cutscene's own shot, glided into from the court's
  const out = match.phase === 'out' && !!match.out;
  const scene = out || (!!match.celebrate?.big && match.t >= CELEBRATE_CUT);
  if (scene && !inScene) startBlend(camIn, arena.cam, CAM_IN);
  inScene = scene;
  if (scene) {
    camBack.on = false;
    if (out) placeOutCamera();
    else placeCelebrateCamera(you);
    applyBlend(camIn, arena.cam, dt, 0.4);
  } else {
    placeCamera(you);
    applyBlend(camBack, arena.cam, dt);
  }
  safeFraming(arena.cam, solidAt, (x, z) => floorAt(x, z, frame.floor + 1).y);
}

/** Leave a cutscene: ease from its framing back to the court's */
function easeBack() {
  startBlend(camBack, arena.cam, CAM_BACK);
}

/* --- Slow motion at the rim ---------------------------------------------------------------- */

const smooth = (k: number) => {
  const u = clamp(k, 0, 1);
  return u * u * (3 - 2 * u);
};

/** How deep into a dunk's slow motion the game wants to be: 0 none, 1 all
    the way (as the dunker rises to the rim, and the ball's through) */
export function dunkSlow(): number {
  // (nor at all with other people: it's their clock too)
  if (net || match.phase !== 'live') return 0;
  // a block spiked into the floor: a beat of slow motion on the hit
  if ((match.spike && match.spike.t < SPIKE_SLOW) || (match.swat?.spike && !match.swat.hit)) return 1;
  // you, carried up to the rim
  const f = arena.flight;
  // (from the start of it: there's something to see all the way up)
  if (match.dunking && f) return smooth((f.t / f.T - 0.16) / 0.22);
  // one of them, off the floor at the rim
  if (match.slam) return smooth((match.slam.t - LIFT * NPC_DUNK) / 0.16);
  // hammered down, and on its way through the net
  if (match.shot?.dunk && match.flight?.kind === 'shot' && match.flight.t < SLOW_AFTER) return 1;
  return 0;
}

/** How slowed the world is now: 0 not at all, 1 all the way to SLOWMO */
export function slowness(): number {
  return clamp((1 - sim.rate) / (1 - SLOWMO), 0, 1);
}

/** Ease the world's clock to where the dunk wants it, by real time: in
    quickly, back out a little more gently */
function stepSlowmo(dt: number) {
  const real = dt / Math.max(sim.rate, 0.05);
  const want = 1 - (1 - SLOWMO) * dunkSlow();
  sim.rate += (want - sim.rate) * (1 - Math.exp(-real * (want < sim.rate ? 10 : 6)));
  if (want === 1 && sim.rate > 0.995) sim.rate = 1;
}

/** The ball gone out: from the line it crossed, watching it go */
function placeOutCamera() {
  const b = match.ball!;
  const o = match.out!;
  const c = arena.cam;
  c.x = o.cx;
  c.z = o.cz;
  c.y = frame.floor + 4.2 + Math.min(1.5, match.t * 0.6);
  // a little ahead of it, as the view's eased after it
  c.lx = b.x + b.vx * 0.16;
  c.lz = b.z + b.vz * 0.16;
  c.ly = Math.max(frame.floor + 0.3, b.y + b.vy * 0.16);
  // closing in on it as it goes
  const d = Math.hypot(b.x - o.cx, b.y - c.y, b.z - o.cz);
  const tall = arena.aspect > 0 && arena.aspect < 1;
  const want = (2 * Math.atan(4.5 / Math.max(1, d)) * 180) / Math.PI;
  c.fov = clamp(want * (tall ? 1.45 : 1), 22, tall ? FOV_TALL : FOV);
}

/** A made basket: close on whoever scored, the rim behind them, swinging
    slowly round */
function placeCelebrateCamera(you: YouInput) {
  const c = match.celebrate!;
  const [x, z] = posOf(c.who, you);
  const up = c.who === 'you' ? Math.max(0, you.up) : c.who.hop;
  const [a, b] = toLocal(x, z);
  // out from the rim through them (straight out, right under it)
  let ua = 1;
  let ub = 0;
  const l = Math.hypot(a, b);
  if (l > 1.5) {
    ua = a / l;
    ub = b / l;
  }
  const r = c.swing * (0.3 + (match.t - CELEBRATE_CUT) * 0.14);
  const ra = ua * Math.cos(r) - ub * Math.sin(r);
  const rb = ua * Math.sin(r) + ub * Math.cos(r);
  const tall = arena.aspect > 0 && arena.aspect < 1;
  const back = tall ? 5.4 : 4.4;
  let [cx, cz] = toWorld(a + ra * back, b + rb * back);
  const keep = intoApron(cx, cz);
  if (keep) [cx, cz] = keep;
  const cam = arena.cam;
  cam.x = cx;
  cam.z = cz;
  cam.y = frame.floor + (tall ? 2.4 : 2.0);
  cam.lx = x;
  cam.lz = z;
  cam.ly = frame.floor + 1.3 + up * 0.6;
  cam.fov = tall ? 56 : 42;
  if (!c.cut) {
    // (no hard cut: the camera glides round to them)
    c.cut = true;
    changed();
  }
}

/* --- One frame --------------------------------------------------------------------------- */

export function stepMatch(dt: number, you: YouInput) {
  if (!match.on || dt <= 0) return;
  const b = match.ball!;
  if (net) hearFrame(dt, you);
  if (!players().every((w) => people.includes(w))) {
    endMatch();
    return;
  }
  // a replay (it cuts in between frames): nothing's live till it's over
  if (rp.at >= 0 && rp.clock >= rp.at) {
    rp.at = -1;
    if (match.phase === (rp.what === 'block' ? 'live' : 'scored')) startReplay();
  }
  if (tape.st.on) {
    stepReplay(dt, you);
    return;
  }
  rp.clock += dt;
  match.t += dt;
  match.think -= dt;
  match.stealT -= dt;
  for (const w of players()) calm(w, dt);
  // F let go (in any phase): the next press is a fresh one, a shot if the
  // ball's yours
  if (!you.shoot) match.fHeld = false;
  match.sinceDef += dt;
  if (match.sinceDef > SWIPE_REST) match.reached = 0;
  match.dunkBuf = you.dunkPress ? 0 : match.dunkBuf + dt;
  match.canDunk = 0;
  for (const w of players()) w.play!.t += dt;
  if (hoopDist(you.x, you.z) > frame.depth + 30) {
    endMatch();
    return;
  }
  // a broken ball (it shouldn't happen): back to the top with it
  if (![b.x, b.y, b.z, b.vx, b.vy, b.vz].every(Number.isFinite)) {
    b.vx = b.vy = b.vz = 0;
    const [x, z] = toWorld(frame.arc + 1.3, 0);
    [b.x, b.y, b.z] = [x, frame.floor + 1.1, z];
    if ((match.phase === 'live' || match.phase === 'out') && decides()) enter('check');
  }
  stepSlowmo(dt);
  stepHangs(dt, you);
  settlePose();
  // (a flight carried over a change of phase, landed: arms down)
  if (match.landing && !arena.flight) {
    match.landing = false;
    if (arena.pose === 'cheer') setPose('none');
  }
  // (and down off a dunk, once your feet are on the floor)
  if (arena.pose === 'dunk' && !arena.flight && you.up < 0.05) setPose('none');

  // turbo: Shift burns it, it comes back slowly; red hot, it never runs out
  const moving = Math.hypot(you.vx, you.vz) > 2;
  if (you.turbo && moving && match.hot !== 'you') match.turbo = Math.max(0, match.turbo - dt * 0.42);
  else match.turbo = Math.min(1, match.turbo + dt * 0.16);
  arena.sprint = match.turbo > 0.02 ? (match.hot === 'you' ? 10.2 : 9.6) : arena.run;

  if (b.scoredT !== match.seenScore) {
    match.seenScore = b.scoredT;
    // (with others, it's in when whoever's running it says so)
    if (match.phase === 'live' && hoopDist(b.x, b.z) < 1.2 && decides()) scoredOn(b);
  }

  switch (match.phase) {
    case 'intro':
    case 'check':
      stepCheck(dt, you);
      break;
    case 'live':
      stepLive(dt, you);
      break;
    case 'out':
      stepOut(dt, you);
      break;
    case 'scored': {
      const c = match.celebrate;
      stepLoiter(dt, you);
      if (c) stepCelebrate(you);
      // (not while there's a replay on its way: a key still being hit from the play isn't a wish not to see it)
      const skip = !net && rp.at < 0 && match.t > SKIP_AFTER && (you.press || you.pass || !!you.skip || !!you.dunkPress);
      if ((match.t > (c ? (c.big ? CELEBRATE : CELEBRATE_SHORT) : 1.9) || skip) && decides()) onFrom();
      break;
    }
    case 'over':
      stepLoiter(dt, you);
      for (const w of players()) {
        if (hanging(w) || elsewhere(w)) continue;
        if (sideOf(w) === match.winner && w.play!.move !== 'cheer' && Math.random() < dt * 0.6 && free(w)) {
          setMove(w, 'cheer');
          w.vy = 2.8;
          w.hop = 0.01;
        }
        if (w.play!.move === 'cheer' && w.play!.t > 1.2) setMove(w, 'ready');
      }
      break;
  }
  raiseHands(you);
  turnInHand(dt);
  // a spiked ball's streak, till it's had its moment or someone has it
  if (match.spike && ((match.spike.t += dt) > SPIKE_FX || match.holder)) match.spike = null;
  // gone ice cold: said now, after the miss's own news
  const cn = match.coldNews;
  if (cn && (cn.t -= dt) <= 0) {
    match.coldNews = null;
    if (match.cold.has(cn.who)) say(cn.who === 'you' ? "YOU'RE ICE COLD" : `${nameOf(cn.who).toUpperCase()} IS ICE COLD`, sideOf(cn.who) === 'us' ? 'bad' : 'good');
  }
  // knocked or bumped off their spot, a player's left an offset from it
  // that the crowd eases away at a stroll, facing back (and while it's big,
  // the game can't move them at all): once they're up and still, it's where
  // they are now, and they run on from there at the game's pace. (Coming
  // back from a scene, that was a slow walk back to their spot, then a jump
  // into a run.)
  for (const w of players()) {
    if (hanging(w) || knocked(w) || w.hop > 0 || w.vx || w.vz) continue;
    if (Math.abs(w.ox) + Math.abs(w.oz) < 1e-3) continue;
    w.home[0] += w.ox;
    w.home[1] += w.oz;
    w.rx += w.ox;
    w.rz += w.oz;
    w.ox = w.oz = 0;
  }
  // bodies are solid: nobody stands in anybody (their share of the way out
  // of you; half each, out of one another)
  {
    const ps = players();
    // (their spot itself, not an offset from it: the crowd would walk an
    // offset straight back; and no more than a step a frame, so someone
    // landed on is eased out of the way, not put there)
    const shift = (w: Person, x: number, z: number) => {
      if (elsewhere(w)) return;
      const l = Math.hypot(x, z);
      const k = l > 0.14 ? 0.14 / l : 1;
      w.x += x * k;
      w.z += z * k;
      w.home[0] += x * k;
      w.home[1] += z * k;
      w.rx += x * k;
      w.rz += z * k;
    };
    // (off a dunk, whoever's under the rim gets out from under you as you
    // come down, or you'd land in them)
    const fl = arena.flight;
    const offDunk = fl ? !!fl.dunk && !fl.hang && !fl.dunk.hold && fl.t > fl.T * CONTACT : arena.pose === 'dunk';
    const low = you.up <= 0.35 && (!fl || flightDown(fl));
    const youIn = match.phase === 'over' ? 0 : low ? 0.6 : offDunk ? 0.2 : 0;
    for (let i = 0; i < ps.length; i++) {
      const w = ps[i];
      if (!inTheWay(w)) continue;
      if (youIn > 0) {
        const ax = w.x - you.x;
        const az = w.z - you.z;
        const d = Math.hypot(ax, az);
        if (d < BODY) {
          const [ux, uz] = d > 1e-3 ? [ax / d, az / d] : [-match.hoop!.nx, -match.hoop!.nz];
          // (most of what's left: your share was taken before this frame's step, hoopsBody)
          const give = (BODY - d) * (w === match.holder && match.phase === 'live' ? HOLDS_GROUND : youIn);
          // (and never over the line with it: that's for them to do)
          if (w !== match.holder || inBounds(w.x + ux * give, w.z + uz * give, 0.3)) shift(w, ux * give, uz * give);
        }
      }
      for (let j = i + 1; j < ps.length; j++) {
        const o = ps[j];
        if (!inTheWay(o)) continue;
        const ax = o.x - w.x;
        const az = o.z - w.z;
        const d = Math.hypot(ax, az);
        if (d >= BODY) continue;
        const [ux, uz] = d > 1e-3 ? [ax / d, az / d] : [1, 0];
        const k = (BODY - d) * 0.5;
        shift(o, ux * k, uz * k);
        shift(w, -ux * k, -uz * k);
      }
    }
  }
  // the backboard is solid for the players too: nobody jumps up through it
  // or stands inside it
  for (const w of players()) {
    if (hanging(w) || elsewhere(w)) continue;
    const p = boardPush(w.x, w.z, 0.3 * w.look.size, w.y + w.hop, 1.8 * w.look.size);
    if (p) {
      // (where they're drawn is their spot plus an offset: the offset)
      w.x += p[0];
      w.z += p[1];
      w.ox += p[0];
      w.oz += p[1];
    }
  }
  // the camera last, for the phase as it now is: the scene draws the next
  // frame before the game steps again, so a cut asked for this frame (the
  // ball gone out, the scene over) lands on the new camera, not this
  // frame's old one
  aim(you, dt);
  if (net) tellThem(dt, you);
  easeBall(dt);
  drawBack(dt);
  tape.record(rp.clock, you.x, you.y, you.z, you.facing, Math.hypot(you.vx, you.vz), you.up > 0.02 || !!arena.flight);
}

/** A made basket's scene is over: back to the top with it, or that was the game */
function onFrom() {
  const h = match.hoop!;
  // from the scorer, swing back to the court
  if (match.celebrate?.cut) easeBack();
  if (!match.winner) {
    enter('check');
    return;
  }
  enter('over');
  if (match.hard && match.winner === 'us') match.beat = beatHard('hoops') ? 'first' : 'again';
  sfx('buzzer', h.x, h.y, h.z);
  sfx('cheer', h.x, h.y, h.z, 1.5);
  cheerBench(h.court, 1);
  say(match.winner === 'us' ? 'You win!' : `${match.names.opp[0]} & ${match.names.opp[1]} win`, match.winner === 'us' ? 'big' : 'bad');
}

/** Who takes the check, and who gives it to them: you, and the first of
    them; with other people in it, whoever's a person on each side, turn about */
export function checkPair(): [Who, Who] {
  if (!net) return match.poss === 'us' ? ['you', match.opp[0]] : [match.opp[0], 'you'];
  const of = (side: number): Who => {
    const both = [side * 2, side * 2 + 1];
    const real = both.filter((g) => net!.who[g] !== 'cpu');
    const from = real.length ? real : both;
    return whoAt(from[match.checks % from.length]);
  };
  const k = knownSide(match.poss);
  return [of(k), of(1 - k)];
}

function stepCheck(dt: number, you: YouInput) {
  const b = match.ball!;
  const off = match.poss;
  const top = toWorld(frame.arc + 1.3, 0);
  const [checker, giver] = checkPair();
  const sp = spots();
  for (const w of players()) {
    if (hanging(w) || elsewhere(w)) continue;
    const p = w.play!;
    let at: [number, number];
    if (w === checker) at = top;
    else if (sideOf(w) === off) at = toWorld(...sp[1 + (w === match.opp[1] ? 1 : 0)]);
    else at = guardSpot(match.marks.get(w)!, you, 1.4);
    p.tx = at[0];
    p.tz = at[1];
    // (a long way off, after a scene, at a sprint: back in place by the check)
    p.speed = Math.hypot(at[0] - w.home[0], at[1] - w.home[1]) > 3 ? 7.5 : 5;
    p.face = yawTo(w.x, w.z, top[0], top[1]);
    steer(w, dt);
    fence(w);
    // (the giver's arms through the bounce pass)
    if (!(match.toss && w === giver && p.t < 0.45)) stance(w, sideOf(w) === off ? 'ready' : 'defend', 0.6);
  }
  if (match.toss) {
    // checked: a bounce pass from the giver's hands into the taker's, on a
    // script wherever they are (a real pass could go astray, out, and back
    // the other way for ever), where it used to jump there in a frame
    const tt = match.toss;
    if (tt.lead > 0) {
      // still in the giver's hands, carried out with the push: it leaves
      // them at the end of it, not as the arms set off
      tt.lead -= dt;
      if (giver === 'you') placeHeldBall(b, { x: you.x, y: you.y, z: you.z, vx: you.vx, vz: you.vz, facing: you.facing, airborne: you.up > 0.05 }, dt);
      else holdAt(b, hands(giver, 0.36 + 0.3 * (1 - Math.max(0, tt.lead) / NPC_PASS), 1.12));
      if (tt.lead > 0) return;
      tt.from = [b.x, b.y, b.z];
    }
    const before = tt.t;
    tt.t += dt;
    const u = Math.min(1, tt.t / tt.T);
    const to: [number, number, number] =
      checker === 'you' ? [you.x - Math.sin(you.facing) * 0.35, you.y + 1.1, you.z - Math.cos(you.facing) * 0.35] : hands(checker, 0.35, 1.1);
    const x = tt.from[0] + (to[0] - tt.from[0]) * u;
    const z = tt.from[2] + (to[2] - tt.from[2]) * u;
    const low = floorAt(x, z, b.y + 0.5).y + b.r;
    // down to the floor half way, and up into their hands
    const y = u < 0.5 ? low + (tt.from[1] - low) * (1 - 2 * u) ** 2 : low + (to[1] - low) * (1 - (2 - 2 * u) ** 2);
    b.held = 'script';
    holdAt(b, [x, y, z]);
    if (before < tt.T / 2 && tt.t >= tt.T / 2) {
      sfx('hoopsBounce', x, y, z, 0.5);
      // (the floor takes hold of it: over the top from there)
      spinAlong(b, to[0] - tt.from[0], to[2] - tt.from[2], 10);
    }
    if (u < 1) return;
  } else {
    const c = (match.check ??= { from: [b.x, b.y, b.z], t: 0, T: 0, got: false, hinted: false });
    const youGive = giver === 'you';
    // (one of them still up on the rim after a dunk: the ball's left to
    // bounce till they're down)
    const upThere = giver !== 'you' && hanging(giver) && match.t < 3;
    if (!c.got) {
      // back to whoever's giving it, in an arc from wherever it ended up
      // (through the hoop, out of bounds), where it used to jump there in
      // a frame
      if (upThere) {
        b.held = null;
        return;
      }
      const at: [number, number, number] = giver === 'you' ? [you.x - Math.sin(you.facing) * 0.38, you.y + 1.12, you.z - Math.cos(you.facing) * 0.38] : hands(giver, 0.35, 1.1);
      if (!c.T) {
        c.from = [b.x, b.y, b.z];
        c.T = clamp(Math.hypot(at[0] - b.x, at[1] - b.y, at[2] - b.z) / FETCH_SPEED, 0.3, 1.4);
      }
      c.t += dt;
      const u = Math.min(1, c.t / c.T);
      const lift = Math.min(1.5, Math.hypot(at[0] - c.from[0], at[2] - c.from[2]) * 0.2) * 4 * u * (1 - u);
      b.held = 'script';
      holdAt(b, [c.from[0] + (at[0] - c.from[0]) * u, c.from[1] + (at[1] - c.from[1]) * u + lift, c.from[2] + (at[2] - c.from[2]) * u]);
      if (u < 1) return;
      c.got = true;
      if (youGive) setPose('catch');
      sfx('catch', b.x, b.y, b.z, 0.5);
    }
    // in their hands: one of them holds it out (hoopers.ts has their arms
    // on it); yours to give, it's in your hands wherever you stand, where
    // it used to hang in the air at the top of the key
    if (giver !== 'you') holdAt(b, hands(giver, 0.35, 1.1));
    else {
      if (!posing()) setPose('hold');
      placeHeldBall(b, { x: you.x, y: you.y, z: you.z, vx: you.vx, vz: you.vz, facing: you.facing, airborne: you.up > 0.05 }, dt);
    }
    if (match.phase === 'intro' && match.t < 2.4) return;
    if (match.t < 1.2) return;
    // whoever's taking it, at the top (out past the arc), and the one
    // giving it come over: waited for, a while
    if (match.t < CHECK_WAIT) {
      if (checker !== 'you' && !human(checker)) {
        if (Math.hypot(checker.x - top[0], checker.z - top[1]) > 1.2) return;
      } else {
        const [tx, tz] = posOf(checker, you);
        if (!beyondArc(tx, tz) || Math.hypot(tx - top[0], tz - top[1]) > 3) {
          if (checker === 'you' && !c.hinted && match.t > 1.6) {
            c.hinted = true;
            say('Take it at the top', 'info');
          }
          return;
        }
        if (giver !== 'you' && !human(giver) && Math.hypot(giver.x - tx, giver.z - tz) > 2.6) return;
      }
    }
    if (decides()) toss(you);
    return;
  }
  // (with others: once whoever's running it says so, any moment now)
  if (!decides()) return;
  // taken inside the arc (they never came out for it): it has to go out
  // before a basket counts, as off a rebound
  goLive(checker, !beyondArc(...posOf(checker, you)));
}

/** The check, on its way from whoever's giving it to whoever's taking it */
function toss(you: YouInput) {
  const b = match.ball!;
  const [checker, giver] = checkPair();
  // (a long way still: a longer pass, not a faster one)
  const [cx, cz] = posOf(checker, you);
  spinAlong(b, cx - b.x, cz - b.z, -5);
  match.toss = { t: 0, T: clamp(Math.hypot(cx - b.x, cz - b.z) / TOSS_SPEED, TOSS, 0.9), from: [b.x, b.y, b.z], lead: giver === 'you' ? PASS_RELEASE : NPC_PASS };
  if (giver !== 'you') setMove(giver, 'pass');
  else setPose('pass');
  if (net && decides()) act(ACT.toss, giver);
}

/** Checked: `checker` has it, and it's on */
function goLive(checker: Who, inside: boolean) {
  const b = match.ball!;
  const off = sideOf(checker);
  enter('live');
  match.holder = checker;
  match.held = 0;
  match.think = 0.4;
  match.wasIn = false;
  b.by = checker;
  b.held = checker;
  if (checker !== 'you') gather(checker);
  else setPose('catch');
  sfx('catch', b.x, b.y, b.z, 0.7);
  match.clear = inside;
  match.shotClock = SHOT_CLOCK;
  say(off === 'us' ? (inside ? 'Your ball · clear it' : 'Your ball') : 'Their ball', 'info');
}

function stepLoiter(dt: number, you: YouInput) {
  // a made basket's scene: the scorer stays put, facing the camera, and
  // their teammate comes over to them
  const c = match.celebrate;
  const star = c && c.cut ? c.who : null;
  const pal = star ? teammateOf(star) : null;
  const [sx, sz] = star ? posOf(star, you) : [you.x, you.z];
  for (const w of players()) {
    if (hanging(w) || elsewhere(w)) continue;
    const p = w.play!;
    const at = match.spots.get(w) ?? toWorld(rand(1.5, 5), rand(-3, 3));
    match.spots.set(w, at);
    p.tx = at[0];
    p.tz = at[1];
    p.speed = 2.4;
    p.face = yawTo(w.x, w.z, sx, sz);
    if (w === star) {
      p.tx = w.x;
      p.tz = w.z;
      p.speed = 0;
      p.face = yawTo(w.x, w.z, arena.cam.x, arena.cam.z);
    } else if (w === pal) {
      const dx = w.x - sx;
      const dz = w.z - sz;
      const d = Math.hypot(dx, dz) || 1;
      p.tx = sx + (dx / d) * 1.1;
      p.tz = sz + (dz / d) * 1.1;
      p.speed = 4.5;
      // there: a hop with them
      if (d < 1.6 && !c!.pal && free(w)) {
        c!.pal = true;
        setMove(w, 'cheer');
        w.vy = 2.6;
        w.hop = 0.01;
      }
    }
    steer(w, dt);
    fence(w);
    if (p.move !== 'cheer' && p.move !== 'dunk') setMove(w, 'none');
  }
}

function stepLive(dt: number, you: YouInput) {
  const b = match.ball!;
  const h = match.hoop!;
  // (its speed up or down the frame before: a bounce in between flips it)
  const prevVy = match.lastVy;
  match.lastVy = b.vy;
  if (match.shut && (match.shut.t -= dt) <= 0) match.shut = null;
  if (match.holder) match.held += dt;
  if (match.holder && match.holder !== 'you' && !elsewhere(match.holder) && knocked(match.holder) && match.slam?.w !== match.holder) fumble(match.holder, 3);
  if (net) stepShotClock(dt);
  if (match.phase !== 'live') return;

  /* a shot being blocked: nobody else's till it's been hit */
  if (match.swat) stepSwat(dt, you);
  if (match.swat && !match.swat.hit) {
    stepNpcs(dt, you);
    return;
  }

  /* your dunk, on its way: the ball goes down at the top */
  if (match.dunking) {
    const d = match.dunking;
    d.t += dt;
    if (d.t >= d.at) {
      match.dunking = null;
      slamDown('you', you, d.style);
    }
    stepNpcs(dt, you);
    return;
  }

  if (match.holder !== 'you' || b.held !== 'you') match.passing = null;
  const pg = match.passing;
  if (pg) {
    // your pass under way: turned to them, the ball carried out in your
    // hands, and let go at the end of the push
    pg.t += dt;
    arena.face = yawTo2(you.x, you.z, pg.to.x, pg.to.z);
    if (pg.t >= (pg.oop ? LOB_RELEASE : PASS_RELEASE)) {
      match.passing = null;
      passTo('you', pg.to, b.x, b.y, b.z, pg.to.x, pg.to.z, you, pg.oop, true);
    }
  } else if (match.holder === 'you') {
    if (b.held !== 'you') {
      match.holder = null;
      match.flight = { kind: 'loose', t: 0 };
      return;
    }
    // out of bounds with it, feet down, once you've had it in (checked to
    // you outside, you bring it in; up for a shot from inside, you can
    // still let it go)
    const inside = inBounds(you.x, you.z, 0.4);
    if (inside) match.wasIn = true;
    else if (match.wasIn && !match.jumper && you.up < 0.05) {
      if (decides()) turnover('Out of bounds');
      else {
        // (theirs to call: said once)
        match.wasIn = false;
        act(ACT.stepped, 'you');
      }
      return;
    }
    if (match.clear && beyondArc(you.x, you.z)) {
      match.clear = false;
      if (net) act(ACT.clear, 'you');
      say('Cleared', 'info');
    }
    const dist = hoopDist(you.x, you.z);
    // just got it (more so straight off a swipe or shove, both on F): F
    // doesn't shoot yet, and F still down from then doesn't count after.
    // (the dunk and pass keys aren't the swipe's, so they go at once)
    // (how soon after the swipe or shove you got it: the time since it, less
    // the time you've had it, so the longer wait holds all the way through)
    const cool = match.held < (match.sinceDef - match.held < 0.8 ? BALL_COOL_SPAM : BALL_COOL);
    if (cool) match.fHeld ||= you.shoot;
    // a dunk from here? (from in front of the board: never through it)
    const front = (you.x - h.bx) * h.nx + (you.z - h.bz) * h.nz;
    const reach = you.turbo && match.turbo > 0.1 ? TURBO_DUNK : DUNK;
    if (!match.jumper && front > 0.35) match.canDunk = dist < reach ? 1 : dist < TURBO_DUNK && match.turbo > 0.1 ? 2 : 0;
    if (match.jumper) {
      // up with it: let go at the top
      const j = match.jumper;
      j.t += dt;
      setPose('ballUp');
      arena.face = yawTo2(you.x, you.z, h.x, h.z);
      match.charge = Math.max(0, 1 - Math.abs(you.vy) / arena.jump);
      if (!you.shoot || (j.t > 0.15 && you.up < 0.05)) {
        jumpShot(you);
        return;
      }
    } else if (match.canDunk === 1 && match.dunkBuf < DUNK_BUFFER) {
      // the dunk key, in reach (or pressed just before you got there): up
      // and in, every time
      match.dunkBuf = Infinity;
      startDunk(you, dist);
      return;
    } else if (you.dunkPress) {
      // out of reach: it says why (and it's kept a moment, in case you're
      // about to be)
      say(front <= 0.35 ? 'Get in front of the rim to dunk' : match.canDunk === 2 ? 'Hold turbo to dunk from here' : 'Get closer to dunk', 'info');
    } else if (you.press && !match.fHeld && !cool) {
      // F: a jumper
      match.jumper = { t: 0 };
      match.charge = 0;
      setPose('ballUp');
      return;
    } else if (you.pass) {
      const m = match.mate!;
      const oop = hoopDist(m.x, m.z) < 3.6;
      match.passing = { to: m, oop, t: 0 };
      arena.face = yawTo2(you.x, you.z, m.x, m.z);
      setPose(oop ? 'lob' : 'pass');
      return;
    } else {
      arena.face = null;
      if (!posing()) setPose('dribble');
      stepCrossover(dt, you);
    }
  } else {
    match.charge = 0;
    if (match.jumper) match.jumper = null;
    if (arena.pose === 'ballUp' || arena.pose === 'dribble') setPose('none');
    // (still turned to whoever you've just passed to, through the follow-through)
    if (!(posing() && (arena.pose === 'pass' || arena.pose === 'lob'))) arena.face = null;
    if (you.pass && match.poss === 'us') {
      // (out of bounds, they won't throw it to you there)
      if (!inBounds(you.x, you.z, 0.3)) say('Get back inbounds for it', 'info');
      else {
        match.called = ballClock();
        match.caller = 'you';
        if (net) act(ACT.call, 'you');
        say(hoopDist(you.x, you.z) < 3.6 ? 'Throw it up!' : 'Calling for it', 'info');
      }
    }
    // F on defence: a swipe, or with turbo a shove that puts them down
    if (you.press && match.stealT <= 0) {
      match.stealT = you.turbo ? 1.1 : 0.8;
      match.sinceDef = 0;
      // (no shot off this same F, held down, when the ball comes to you)
      match.fHeld = you.shoot;
      if (you.turbo && match.turbo > 0.1) shoveFrom(you);
      else {
        setPose('swipe');
        const holder = match.holder;
        if (holder && sideOf(holder) === 'them' && !match.windup && !match.slam && !(net && goingUp(holder))) {
          const [hx, hz] = posOf(holder, you);
          const d = Math.hypot(hx - you.x, hz - you.z);
          // at the ball from the side it's on: a good chance; reaching
          // across them for it, not much
          if (d < SWIPE_FROM && Math.random() < SWIPE * (SWIPE_FROM + 0.1 - d) * reachOdds(holder, you.x, you.z, you) * SWIPE_TIRED ** match.reached) {
            match.reached = 0;
            stolen(holder, 'you', you);
            return;
          } else if (d < 2.6) {
            say(match.reached ? 'Reaching again' : 'Reach', 'info');
            match.reached++;
            // (seen coming: it's switched to the hand away from you)
            if (d < SWIPE_FROM && !elsewhere(holder)) awayFrom(holder, you.x, you.z);
          }
        }
      }
    }
  }

  if (!match.holder) {
    const f = match.flight;
    if (f) f.t += dt;
    if (f?.kind === 'shot') {
      // (a dunk: not till it's through the net, or the dunker's hands, still
      // up at the rim, would have it straight back)
      const below = match.shot?.dunk ? h.y - 0.7 : h.y + 0.35;
      if ((b.vy < 0 && b.y < below) || b.grounded || f.t > 3) match.flight = { kind: 'loose', t: 0 };
    } else {
      if (f?.kind === 'pass' && f.t > 1.6) match.flight = { kind: 'loose', t: 0 };
      if (tryCatch(you)) return;
      // nobody's got to it in all this time (up on the rim, say): a held ball
      if (match.flight && match.flight.kind === 'loose' && match.flight.t > STUCK && decides()) {
        const last = lastTouch();
        enter('check');
        match.poss = last === 'us' ? 'them' : 'us';
        if (net) act(ACT.whistle, 'you', WHYS.indexOf('Held ball'), knownSide(match.poss));
        say(`Held ball · ${match.poss === 'us' ? 'your ball' : 'their ball'}`, 'info');
        return;
      }
    }
    // out: down (or off anything) past the lines, or past where anyone could
    // get to it, in the air or not
    const bounced = b.grounded || (prevVy < -0.3 && b.vy >= 0);
    if (((bounced && !inBounds(b.x, b.z, 0.05)) || !inApron(b.x, b.z, 1)) && decides()) {
      goneOut();
      return;
    }
  }
  stepNpcs(dt, you);
}

/** Who touched the ball last: whoever sent it, or a player it glanced off since */
function lastTouch(): Side {
  const b = match.ball!;
  const t = b.touch && b.touchT > b.byT && players().includes(b.touch) ? b.touch : b.by;
  if (t === 'you' || (t && players().includes(t))) return sideOf(t);
  return match.poss;
}

/** Out of bounds: the other side's ball (`to`, if it's been said), after a look at it going */
function goneOut(to?: Side) {
  const b = match.ball!;
  const last = lastTouch();
  const h = match.hoop!;
  // which way it's going (or, near enough stopped, away from the rim)
  let dx = b.vx;
  let dz = b.vz;
  if (Math.hypot(dx, dz) < 1) {
    dx = b.x - h.x;
    dz = b.z - h.z;
  }
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  // the camera: back from where it went out, on the court side, and well up
  let cx = b.x - dx * 7;
  let cz = b.z - dz * 7;
  const keep = intoApron(cx, cz);
  if (keep) [cx, cz] = keep;
  enter('out');
  match.out = { x: b.x, z: b.z, dx, dz, cx, cz };
  match.poss = to ?? (last === 'us' ? 'them' : 'us');
  if (net && decides()) act(ACT.whistle, 'you', WHYS.indexOf('Gone out'), knownSide(match.poss));
  for (const w of players()) if (w.play!.move !== 'cheer' && w.play!.move !== 'dunk') setMove(w, 'none');
  sfx('whistle', h.x, h.y - 1.5, h.z, 0.9);
  say(`Out of bounds · ${match.poss === 'us' ? 'your ball' : 'their ball'}`, 'info');
}

/** The ball on its way out: they stop and watch, you can skip it */
function stepOut(dt: number, you: YouInput) {
  const b = match.ball!;
  const h = match.hoop!;
  for (const w of players()) {
    if (hanging(w) || elsewhere(w)) continue;
    const p = w.play!;
    p.tx = w.home[0];
    p.tz = w.home[1];
    p.speed = 0;
    p.face = yawTo(w.x, w.z, b.x, b.z);
    steer(w, dt);
    fence(w);
  }
  const skip = !net && match.t > SKIP_AFTER && (you.press || you.pass || !!you.skip || !!you.dunkPress);
  // it's stopped (or as good as) out there, or it's gone right away
  const settled = match.t > 1.1 && b.grounded && Math.hypot(b.vx, b.vz) < 1.5;
  const gone = Math.hypot(b.x - h.x, b.z - h.z) > 70 || b.y < frame.floor - 20;
  if ((match.t > OUT_SCENE || skip || settled || gone) && decides()) {
    enter('check');
    // back to the court
    easeBack();
  }
}

/** Keep a player in the apron (a chase, a shove, a guard on you out there) */
function fence(w: Person) {
  const at = intoApron(w.home[0], w.home[1]);
  if (at) {
    w.home[0] = at[0];
    w.home[1] = at[1];
  }
}

/** Lying down after a shove, in a game: this long, then up */
const DOWN_FOR = 1;

/** A player's in a game, not out for a walk: none of a passer-by's
    reactions (a wave at you, a fist shaken, a snowball, running off, a
    dodge), which left them stood out of the play for seconds; and shoved
    over, they're back up sooner than someone knocked off the path would be */
function calm(w: Person, dt: number) {
  // (as if they'd already waved hello)
  w.met = true;
  const r = w.react;
  if (r === Act.Wave || r === Act.Shake || r === Act.Throw || r === Act.Flee || r === Act.Dodge) {
    w.react = Act.None;
    w.reactT = 0;
  } else if (r === Act.Down && w.reactT + dt > DOWN_FOR) {
    w.react = Act.GetUp;
    w.reactT = 0;
  }
}

/** knocked about (not just up in the air) */
const knocked = (w: Person) => w.react !== Act.None || w.fall > 0;
const yawTo2 = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(-(tx - fx), -(tz - fz));
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** which hand (1 right, −1 left) a point's on, for someone facing (fx, fz) */
const handSide = (x: number, z: number, fx: number, fz: number, ox: number, oz: number): 1 | -1 => ((ox - x) * -fz + (oz - z) * fx >= 0 ? 1 : -1);
/** a pose that plays out once (a pass, a catch, a swipe…) still going */
const posing = () => POSE_FOR[arena.pose] !== undefined;
/** A stance (ready, defend) while they're slow, running ('none') when
    quicker, with a little give between: a pace right on the line flipped
    it every frame or two, and the legs and arms twitched between the two */
function stance(w: Person, still: Move, slow: number, on = true) {
  const p = w.play!;
  const limit = p.move === still ? slow * 1.4 + 0.3 : slow;
  setMove(w, on && p.pace < limit ? still : 'none');
}
/** an NPC's one-off move (a swipe, a shove, a pass) still going */
const busy = (w: Person) => {
  const p = w.play!;
  return p.move === 'block' || p.move === 'cheer' || p.move === 'dunk' || ((p.move === 'swipe' || p.move === 'shove' || p.move === 'pass') && p.t < 0.5);
};
/** One of them, dribbling, switches it to the hand away from (x, z), if it's on that side */
function awayFrom(w: Person, x: number, z: number) {
  const p = w.play!;
  const yaw = w.yaw + w.spin;
  if (p.move === 'dribble' && (p.cross ?? -1) < 0 && w.hop <= 0.05 && !match.gather && handSide(w.x, w.z, Math.sin(yaw), Math.cos(yaw), x, z) === (p.hand ?? 1)) p.cross = 0;
}
/** how hard it is to get the ball off someone: at it from the side it's on
    (easy), from the other (hard), or mid-crossover (it's out in front) */
function reachOdds(holder: Who, fromX: number, fromZ: number, you: YouInput): number {
  if (holder === 'you') {
    const fx = -Math.sin(you.facing);
    const fz = -Math.cos(you.facing);
    if (arena.cross >= 0) return 1.8;
    return handSide(you.x, you.z, fx, fz, fromX, fromZ) === arena.hand ? 1.5 : 0.45;
  }
  const p = holder.play!;
  if ((p.cross ?? -1) >= 0) return 1.8;
  const yaw = holder.yaw + holder.spin;
  return handSide(holder.x, holder.z, Math.sin(yaw), Math.cos(yaw), fromX, fromZ) === (p.hand ?? 1) ? 1.5 : 0.45;
}

function stepNpcs(dt: number, you: YouInput) {
  // (a pass being wound up that's no longer theirs to make: stripped, knocked over)
  if (match.throwing && (match.holder !== match.throwing.w || knocked(match.throwing.w))) match.throwing = null;
  if (match.windup) stepWindup(dt, you);
  if (match.slam) stepSlam(dt, you);
  for (const w of players()) {
    if (elsewhere(w)) {
      if (w === match.holder && match.ball!.held === w) carry(w, dt, you);
      continue;
    }
    if (w === match.windup?.w || w === match.slam?.w || hanging(w)) continue;
    if (w === match.holder) stepHolder(w, dt, you);
    else stepOffBall(w, dt, you);
    steer(w, dt);
    fence(w);
  }
  for (const w of players()) {
    const p = w.play!;
    if (elsewhere(w)) continue;
    if ((p.move === 'block' || p.move === 'shoot') && p.t > 0.9 && w !== match.windup?.w && w !== match.slam?.w) setMove(w, 'none');
  }
}

/* --- Your shots ------------------------------------------------------------------------------ */

function jumpShot(you: YouInput) {
  const j = match.jumper!;
  match.jumper = null;
  const fx = -Math.sin(you.facing);
  const fz = -Math.cos(you.facing);
  // (out of the shooting hand, up and out in front at the end of its push)
  const x = you.x + fx * 0.3;
  const z = you.z + fz * 0.3;
  const y = you.y + 2.15;
  const dist = hoopDist(you.x, you.z);
  const [, foeD] = nearestFoe('us', you.x, you.z, you);
  const contest = Math.max(0, 1.6 - foeD) * 0.14;
  const top = match.charge;
  const perfect = top > SWEET && j.t > 0.12;
  let error = (0.06 + dist * 0.02) * (perfect ? 0.5 : 0.9 + (1 - top) * 1.8) + contest * 1.3;
  if (match.hot === 'you') error *= 0.35;
  else if (match.cold.has('you')) error *= COLD_AIM;
  match.charge = 0;
  setPose('release');
  arena.face = null;
  release('you', x, y, z, error, 0.98, dist, you, false, perfect);
  rolling('you', 'shot', rp.clock - 0.95, you.x, you.z);
  rp.key = rp.clock;
  if (match.flight?.kind === 'shot' && !match.swat) say(perfect ? 'Perfect release' : top > 0.6 ? 'Good look' : 'Off the timing', perfect ? 'good' : 'info');
}

function startDunk(you: YouInput, dist: number) {
  const h = match.hoop!;
  // into the air from here, hands to the rim from in front of it
  // (from the side at the most, never from behind it: through the board)
  let ax = you.x - h.x;
  let az = you.z - h.z;
  const out = ax * h.nx + az * h.nz;
  const min = Math.hypot(ax, az) * 0.35 + 0.1;
  if (out < min) {
    ax += h.nx * (min - out);
    az += h.nz * (min - out);
  }
  const al = Math.hypot(ax, az) || 1;
  const far = dist > DUNK;
  // which dunk: from your package, one you can do from here
  const [la, lb] = toLocal(you.x, you.z);
  const style = pickDunk(match.pkg, { far, baseline: la < 1.1 || Math.abs(lb) > la * 1.6, hot: match.hot === 'you', last: match.lastDunk.get('you') });
  const d = DUNKS[style];
  match.lastDunk.set('you', style);
  arena.dunk = style;
  // (how fast you're already going that way)
  const speed = Math.max(0, -(you.vx * ax + you.vz * az) / al);
  const f = dunkFlight(d, you.x, you.y, you.z, [h.x, h.y, h.z], ax / al, az / al, speed, far, arena.size);
  arena.flight = { ...f, spin: d.spin * (Math.random() < 0.5 ? 1 : -1), face: yawTo2(you.x, you.z, h.x, h.z) };
  match.dunking = { t: 0, at: f.T * CONTACT, dist, style };
  rolling('you', 'dunk', rp.clock - 0.9, you.x, you.z);
  setPose('dunk');
  arena.poseT = 0;
  sfx('jump', you.x, you.y, you.z, 1.4);
  if (far) say(pick(['Liftoff!', 'From way out…', 'Taking flight!']), 'info');
}

/** The ball hammered down through the middle of the rim */
function slamDown(by: Who, you: YouInput, style: DunkId = 'power') {
  const h = match.hoop!;
  const b = match.ball!;
  // a defender up at the rim can swat it
  const side = sideOf(by);
  const guards: Who[] = side === 'us' ? match.opp : ['you', match.mate!];
  for (const g of guards) {
    const [gx, gz] = posOf(g, you);
    const up = g === 'you' ? you.up : g.hop;
    if (Math.hypot(gx - h.x, gz - h.z) < 1.6 && up > 0.9 && Math.random() < (pro(g) ? PRO.stuff : 0.25)) {
      match.holder = null;
      swat(g, by, false, true, you);
      if (by === 'you') setPose('none');
      return;
    }
  }
  b.held = null;
  // from the hand that has it, just over the hole (if it's not quite: near
  // enough that it goes down)
  const off = Math.hypot(b.x - h.x, b.z - h.z);
  const in_ = Math.min(1, 0.07 / Math.max(off, 1e-6));
  b.x = h.x + (b.x - h.x) * in_;
  b.z = h.z + (b.z - h.z) * in_;
  b.y = clamp(b.y, h.y + 0.06, h.y + 0.3);
  launch(b, (h.x - b.x) * 6, -6.5, (h.z - b.z) * 6, by);
  // (over the top, off the hands that threw it down)
  const [dx, dz] = posOf(by, you);
  spinAlong(b, h.x - dx, h.z - dz, 9);
  b.shotFrom = 0;
  match.holder = null;
  match.held = 0;
  match.flight = { kind: 'shot', t: 0, from: by };
  match.shot = { by, side, dist: 0, counts: !match.clear, dunk: true, style };
  if (net) act(ACT.shot, by, ...shotSaid());
  if (rp.who === by && rp.what === 'dunk') rp.key = rp.clock;
  arena.shake = by === 'you' ? 1.3 : 0.6;
  sfx('rim', h.x, h.y, h.z, 1.6);
  sfx('doink', h.x, h.y, h.z, 0.5);
  // and hang on the rim after it? You: if the dunk key (or F) is still
  // down (or now and then anyway); them, by how the dunk goes
  if (by === 'you') {
    const f = arena.flight;
    const held = you.shoot || !!you.dunk;
    if (f && !f.hang && (held || Math.random() < DUNKS[style].hang * 0.4)) {
      match.youHang = { t: 0, held, due: true };
      if (f.dunk) f.dunk.hold = true;
    }
  } else if (Math.random() < DUNKS[style].hang) {
    const [ax, az] = outFrom(by.home[0], by.home[1]);
    match.hang = { w: by, t: 0, T: rand(0.6, 1.2), x: h.x + ax * 0.44, z: h.z + az * 0.44 };
    by.spinRate = 0;
    setMove(by, 'hang');
  }
}

/** Hanging off the rim after a dunk: you till F lets go (or your grip
    goes), them for a moment; then down */
function stepHangs(dt: number, you: YouInput) {
  const h = match.hoop!;
  const yh = match.youHang;
  if (yh) {
    const f = arena.flight;
    if (yh.due && f?.dunk) {
      // still coming down, the hands on the rim: hanging once that's as far
      // as the arms go (or the hands would be off it)
      const by = (hooked(arena.dunk) ? HOOK_REACH : HANG_REACH) * arena.size;
      if (you.y <= h.y - by + 0.05 || f.t + dt * 1.5 >= f.T) {
        const x = h.x + f.dunk.ax * 0.44;
        const z = h.z + f.dunk.az * 0.44;
        const y = h.y - by;
        arena.flight = { x0: x, y0: y, z0: z, x1: x, y1: y, z1: z, peak: 0, t: 0, T: yh.held ? HANG_MAX : rand(0.7, 1.1), spin: 0, flip: 0, face: f.face, turned: (f.turned ?? 0) + f.spin, hang: true, dunk: f.dunk };
        yh.due = false;
        // (a basket's scene waits for you to let go of it, not to land)
        match.landing = false;
        setPose('hang');
        arena.shake = 1.5;
        sfx('rim', h.x, h.y, h.z, 1.2);
      }
    } else if (!f?.hang) {
      // dropped
      match.youHang = null;
      if (arena.pose === 'hang') setPose('none');
    } else {
      yh.t += dt;
      if (yh.held && !you.shoot && !you.dunk && yh.t > HANG_MIN) f.T = Math.min(f.T, f.t);
    }
  }
  // (one of theirs, off it and down on the floor again)
  for (const w of players()) if (w.play!.move === 'dunk' && w !== match.slam?.w && w.hop <= 0 && !elsewhere(w)) setMove(w, 'none');
  const nh = match.hang;
  if (nh) {
    const w = nh.w;
    nh.t += dt;
    if (nh.t >= nh.T || w.fall > 0 || !match.on) {
      match.hang = null;
      w.vy = -0.5;
      w.hop = Math.max(w.hop, 0.01);
      setMove(w, 'none');
    } else {
      // held up there by the hands, at the front of the rim
      w.home[0] = nh.x;
      w.home[1] = nh.z;
      w.home[2] = yawTo(nh.x, nh.z, h.x, h.z);
      // (eased down onto the grip from the slam)
      const at = Math.max(0.01, h.y - HANG_REACH * w.look.size - w.y);
      w.hop += (at - w.hop) * Math.min(1, dt * 14);
      w.vy = 0;
      w.spinRate = 0;
      setMove(w, 'hang');
    }
  }
}
/** Well behind, a side plays a little sharper (and a little closer to the
    ball): 1 level or ahead, up to 1.6 eight or more down */
function catchUp(side: Side): number {
  // (not against people who are this good, nor for them: it's won or it isn't)
  if (match.hard) return 1;
  const behind = side === 'us' ? match.score.them - match.score.us : match.score.us - match.score.them;
  return 1 + Math.max(0, Math.min(1, (behind - 3) / 5)) * 0.6;
}

/** one of them up on the rim (left alone till they drop) */
const hanging = (w: Person) => match.hang?.w === w;

/* --- Holding it (NPCs) --------------------------------------------------------------------- */

/** A crossover's length, hand to hand (one low bounce) */
const CROSS_T = 0.3;
/** a catch eased into the dribbling hand over this long; the check's
    bounce pass this long */
const GATHER = 0.16;
const TOSS = 0.42;
/** a longer check goes no faster than this (m/s), and the ball comes back
    to whoever's giving it about this fast; how long the check waits for
    the two of them to get there, game seconds */
const TOSS_SPEED = 8;
const FETCH_SPEED = 9;
const CHECK_WAIT = 4;
/** the dribble's bounce: so fast (radians a second) */
const BOUNCE = 7.5;

/** One of them takes it (a catch, a board, the check): into the dribble
    at the top of the bounce, in the hand, not down at the floor, and with
    no crossover left half done from the last time they had it; the ball
    eased there from where it was caught */
function gather(w: Person) {
  const b = match.ball!;
  const p = w.play!;
  setMove(w, 'dribble');
  p.t = Math.PI / 2 / BOUNCE;
  p.cross = -1;
  match.gather = { t: 0, from: [b.x, b.y, b.z] };
}

/** Where the ball goes in their hands this frame: `to`, or just after a
    catch (or a gather for a shot or a dunk), on its way there */
function gathered(to: [number, number, number], dt: number): [number, number, number] {
  const g = match.gather;
  if (!g) return to;
  // (it's theirs at once: drawn on its way there, easeBall)
  g.t += dt;
  if (g.t >= GATHER) match.gather = null;
  return to;
}

function dribble(w: Person, dt: number, you: YouInput) {
  const b = match.ball!;
  const p = w.play!;
  setMove(w, 'dribble');
  b.held = w;
  p.hand ??= 1;
  p.cross ??= -1;
  const yaw = w.yaw + w.spin;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // the ball kept on the side away from whoever's on them: a crossover
  // to switch, now and then
  if (p.cross < 0 && p.t > 0.35 && !match.gather) {
    const [foe, foeD] = nearestFoe(sideOf(w), w.x, w.z, you);
    if (foe && foeD < 2.4) {
      const [ox, oz] = posOf(foe, you);
      if (!elsewhere(w) && handSide(w.x, w.z, fx, fz, ox, oz) === p.hand && Math.random() < dt * (pro(w) ? 6 : 2.2)) p.cross = 0;
    }
  }
  const floorY = (x: number, z: number) => floorAt(x, z, w.y + 0.5).y;
  // up in the air with it (a board taken up high): held in both hands at
  // the chest, not bounced off the floor below them; back down, the
  // dribble starts again from the top of a bounce
  if (w.hop > 0.05) {
    p.cross = -1;
    p.t = Math.PI / 2 / BOUNCE;
    p.bounce = 1;
    holdAt(b, gathered(hands(w, 0.36, 1.12 + w.hop / w.look.size), dt));
    return;
  }
  if (p.cross >= 0) {
    // one low bounce in front, from the old hand to the new
    const before = p.cross;
    p.cross += dt / CROSS_T;
    const u = Math.min(1, p.cross);
    const from = hands(w, 0.48, 0, 0.18 * p.hand);
    const to = hands(w, 0.48, 0, -0.18 * p.hand);
    const x = from[0] + (to[0] - from[0]) * u;
    const z = from[2] + (to[2] - from[2]) * u;
    holdAt(b, [x, floorY(x, z) + b.r + 0.62 * Math.abs(Math.cos(Math.PI * u)), z]);
    p.bounce = Math.abs(Math.cos(Math.PI * u));
    if (before < 0.5 && p.cross >= 0.5) sfx('hoopsBounce', b.x, b.y, b.z, 0.5);
    if (p.cross >= 1) {
      p.hand = p.hand === 1 ? -1 : 1;
      p.cross = -1;
      // (back up in the new hand, at the top of the bounce)
      p.t = Math.PI / 2 / BOUNCE;
    }
    return;
  }
  const k = Math.abs(Math.sin(p.t * BOUNCE));
  p.bounce = k;
  const at = hands(w, 0.48, 0, 0.18 * p.hand);
  holdAt(b, gathered([at[0], floorY(at[0], at[2]) + b.r + k * 0.78, at[2]], dt));
  if (k < 0.08 && p.t > 0.1 && Math.abs(Math.sin((p.t - 1 / 60) * BOUNCE)) >= 0.08) sfx('hoopsBounce', b.x, b.y, b.z, 0.45);
}

/** How long one of them takes to push a pass out, from the chest to the ends of their arms (s): the ball leaves there */
export const NPC_PASS = 0.12;

/** One of them starts a pass: wound up first, let go at the end of the push (stepHolder) */
function windPass(w: Person, to: Who, oop: boolean) {
  const b = match.ball!;
  match.throwing = { w, to, oop, t: 0, from: [b.x, b.y, b.z] };
  setMove(w, 'pass');
}

function stepHolder(w: Person, dt: number, you: YouInput) {
  const h = match.hoop!;
  const p = w.play!;
  const th = match.throwing;
  if (th && th.w === w) {
    // a pass on its way out: stood, turned to whoever it's for, the ball
    // carried out from the chest in both hands (up over the head, for a
    // lob), and let go at the end of the push
    th.t += dt;
    const [vx, vz] = human(th.to) ? velOf(th.to, you) : [0, 0];
    const [px, pz] = posOf(th.to, you);
    const [tx, tz] = [px + vx * 0.35, pz + vz * 0.35];
    p.tx = w.home[0];
    p.tz = w.home[1];
    p.face = yawTo(w.x, w.z, tx, tz);
    const k = Math.min(1, th.t / NPC_PASS);
    const b = match.ball!;
    // (gathered from wherever the dribble had it, as it goes: no jump to the chest)
    const to = hands(w, 0.36 + 0.3 * k, th.oop ? 1.15 + 0.7 * k : 1.12 + 0.1 * k);
    const g = 1 - (1 - k) * (1 - k);
    const at: [number, number, number] = [th.from[0] + (to[0] - th.from[0]) * g, th.from[1] + (to[1] - th.from[1]) * g, th.from[2] + (to[2] - th.from[2]) * g];
    holdAt(b, at);
    if (th.t >= NPC_PASS) {
      match.throwing = null;
      passTo(w, th.to, at[0], at[1], at[2], tx, tz, you, th.oop, true);
    }
    return;
  }
  dribble(w, dt, you);
  const inside = inBounds(w.x, w.z, 0.4);
  if (inside) match.wasIn = true;
  else if (match.wasIn) {
    turnover('Out of bounds');
    return;
  }
  const side = sideOf(w);
  const [foe, foeD] = nearestFoe(side, w.x, w.z, you);
  const d = hoopDist(w.x, w.z);
  if (match.clear && beyondArc(w.x, w.z)) match.clear = false;
  const mate = teammateOf(w);
  const [mx, mz] = posOf(mate, you);
  const [, mateFoe] = nearestFoe(side, mx, mz, you);
  const hot = match.hot === w;
  // (ice cold: they look to pass more than shoot)
  const shy = match.cold.has(w) ? COLD_SHY : 1;

  if (match.think <= 0 && pro(w)) {
    match.think = rand(PRO.think[0], PRO.think[1]);
    if (proPlays(w, you, foe, foeD, d)) return;
  } else if (match.think <= 0) {
    match.think = rand(0.25, 0.5);
    // you've called for it: up it goes (a lob if you're at the rim)
    if (human(mate) && (!net || match.caller === mate) && ballClock() - match.called < 1.5 && inBounds(mx, mz, 0.3)) {
      match.called = -10;
      const oop = hoopDist(mx, mz) < 3.6;
      windPass(w, mate, oop);
      return;
    }
    if (!match.clear) {
      const lane = !laneBlocked(side, w.x, w.z, you);
      if (d < 3.2 && Math.random() < (lane ? 0.45 : 0.1)) return npcDunk(w);
      // a look from deep
      if (beyondArc(w.x, w.z) && d < frame.arc + 1.6 && foeD > 1.7 && Math.random() < (hot ? 0.7 : 0.33 * shy)) return windup(w, false);
      if (d < 2.2) return windup(w, true);
      if (match.held > 5) return windup(w, d < 2.4);
      if ((foeD > 2.1 || hot) && d < frame.arc + 1.4 && Math.random() < (hot ? 0.75 : 0.45 * shy)) return windup(w, false);
      // a teammate cutting to the rim: the lob
      const mateD = hoopDist(mx, mz);
      if (mateD < 3.4 && mateFoe > 1.3 && !human(mate) && Math.random() < 0.5) {
        windPass(w, mate, true);
        return;
      }
      if (mateFoe > 2.6 && Math.random() < (human(mate) ? 0.3 : 0.25) && match.held > 0.8 && (!human(mate) || inBounds(mx, mz, 0))) {
        windPass(w, mate, false);
        return;
      }
    } else if (match.held > 6 && mateFoe > 2.5 && (!human(mate) || inBounds(mx, mz, 0))) {
      windPass(w, mate, false);
      return;
    }
    let [a, bb] = toLocal(w.x, w.z);
    if (match.clear) {
      const out = frame.arc + 1.4;
      const ang = Math.atan2(bb, Math.max(0.5, a));
      a = Math.cos(ang) * out;
      bb = Math.sin(ang) * out;
    } else {
      const [fx, fz] = foe ? posOf(foe, you) : [h.x, h.z];
      const [fa, fb] = toLocal(fx, fz);
      const swerve = fb > bb ? -1.6 : 1.6;
      a = Math.max(0.8, a - rand(2.5, 4));
      bb = bb * 0.5 + (Math.abs(fa - a) < 2.2 ? swerve : 0);
    }
    a = Math.min(a, frame.depth - 0.8);
    bb = Math.max(-frame.halfW + 0.6, Math.min(frame.halfW - 0.6, bb));
    match.spots.set(w, toWorld(a, bb));
  }
  const at = match.spots.get(w) ?? toWorld(frame.arc, 0);
  p.tx = at[0];
  p.tz = at[1];
  // a burst of turbo on the drive
  p.speed = pro(w) ? (match.clear ? 6 : PRO.drive) : match.clear ? 4.6 : d < frame.arc + 2 ? 6.6 : 5.2;
  p.face = yawTo(w.x, w.z, h.x, h.z);
}

function windup(w: Person, layup: boolean) {
  const h = match.hoop!;
  const b = match.ball!;
  match.windup = { w, t: 0, layup };
  // (up from the bounce into the shooting pocket, not there in a frame)
  match.gather = { t: 0, from: [b.x, b.y, b.z] };
  setMove(w, 'shoot');
  const p = w.play!;
  if (layup) {
    const [a, bb] = toLocal(w.x, w.z);
    const [x, z] = toWorld(Math.max(0.6, a * 0.5), bb * 0.5);
    p.tx = x;
    p.tz = z;
    p.speed = 3;
  } else {
    p.tx = w.home[0];
    p.tz = w.home[1];
    p.speed = 0;
    // up for the jumper
    if (free(w)) {
      w.vy = 3.4;
      w.hop = 0.01;
    }
  }
  p.face = yawTo(w.x, w.z, h.x, h.z);
  w.home[2] = p.face;
}

/** An NPC's shot: from starting up with it to letting it go (s) */
const windFor = (layup: boolean) => (layup ? 0.32 : 0.42);

function stepWindup(dt: number, you: YouInput) {
  const wu = match.windup!;
  const w = wu.w;
  const b = match.ball!;
  const h = match.hoop!;
  wu.t += dt;
  const p = w.play!;
  // (in the air the crowd won't walk them: carry the spot)
  const dx = p.tx - w.home[0];
  const dz = p.tz - w.home[1];
  const dd = Math.hypot(dx, dz);
  if (dd > 0.01) {
    const step = Math.min(dd, p.speed * dt);
    w.home[0] += (dx / dd) * step;
    w.home[1] += (dz / dd) * step;
  }
  w.home[2] = yawTo(w.x, w.z, h.x, h.z);
  const T = windFor(wu.layup);
  const k = Math.min(1, wu.t / T);
  holdAt(b, gathered(hands(w, 0.32 - 0.1 * k, 1.15 + 1.0 * k + w.hop), dt));
  b.held = w;
  const side = sideOf(w);
  for (const d of side === 'us' ? match.opp : [match.mate!]) {
    const dist = Math.hypot(d.x - w.x, d.z - w.z);
    if (!elsewhere(d) && dist < 2.4 && d.play!.move !== 'block' && wu.t > T - 0.3 && free(d)) {
      setMove(d, 'block');
      d.vy = 5;
      d.hop = 0.01;
    }
    if (d.play!.move === 'block' && dist < 2.6) goForBall(d, you, smooth((wu.t - T + CONTEST) / CONTEST));
  }
  if (knocked(w)) {
    match.windup = null;
    fumble(w, 2);
    return;
  }
  if (wu.t < T) return;
  match.windup = null;
  const dist = hoopDist(b.x, b.z);
  const [, foeD] = nearestFoe(side, w.x, w.z, you);
  const contest = Math.max(0, 1.8 - foeD) * 0.15;
  const skill = w === match.mate ? (match.hard ? PRO.mate : 0.9) : pro(w) ? PRO.aim : 1;
  let error = wu.layup ? 0.05 + contest * 0.6 : (0.06 + dist * 0.019 + contest) * skill;
  if (match.hot === w) error *= 0.35;
  else if (match.cold.has(w)) error *= COLD_AIM;
  error /= catchUp(side);
  rolling(w, 'shot', rp.clock - T - 0.55, w.x, w.z);
  rp.key = rp.clock;
  // (good ones put some arc on it: a layup soft and steep, over the front of the rim)
  release(w, b.x, b.y, b.z, error, pro(w) ? (wu.layup ? 1.35 : PRO.arc) : wu.layup ? 1.1 : rand(0.9, 1.0), dist, you, false);
}

/** The way out from the rim to (x, z), a unit long */
function outFrom(x: number, z: number): [number, number] {
  const h = match.hoop!;
  const l = Math.hypot(x - h.x, z - h.z) || 1;
  return [(x - h.x) / l, (z - h.z) / l];
}

/** Up for a dunk: off the floor at the rim, the ball over the head, then down */
function npcDunk(w: Person) {
  const h = match.hoop!;
  const d = hoopDist(w.x, w.z);
  const [la, lb] = toLocal(w.x, w.z);
  const pkg = match.pkgs.get(w) ?? 'power';
  const style = pickDunk(pkg, { far: d > 2.6, baseline: la < 1.1 || Math.abs(lb) > la * 1.6, hot: match.hot === w, last: match.lastDunk.get(w), npc: true });
  match.lastDunk.set(w, style);
  match.slam = { w, t: 0, style, up: false };
  match.gather = { t: 0, from: [match.ball!.x, match.ball!.y, match.ball!.z] };
  w.play!.style = style;
  setMove(w, 'dunk');
  // (off a lob, from as it was thrown up)
  rolling(w, 'dunk', rp.clock - (match.held < 0.1 ? 1.3 : 0.8), w.x, w.z);
  w.home[2] = yawTo(w.x, w.z, h.x, h.z);
}

/** Off the floor with it, after the last stride */
function npcUp(w: Person, style: DunkId) {
  const h = match.hoop!;
  const t = NPC_SLAM - LIFT * NPC_DUNK;
  // up so their hands are over the rim as it goes down (a little higher for
  // the showier ones, but no higher than the arm comes back down to it)
  const need = Math.max(0.6, h.y - FEET * w.look.size - w.y) + DUNKS[style].lift * 0.15;
  w.vy = (need + 0.5 * 9.81 * t * t) / t;
  w.hop = 0.01;
  // a 360 all the way round on the way up, a reverse half round
  const spin = DUNKS[style].spin;
  if (spin) w.spinRate = (Math.random() < 0.5 ? 1 : -1) * ((spin * Math.PI * 2) / t);
  sfx('jump', w.x, w.y, w.z, 1.2);
}

/** Where an NPC dunker's ball is k of the way through the dunk: in the
    hand (or both) the dunk has it in */
function slamBall(w: Person, style: DunkId, k: number): [number, number, number] {
  const size = w.look.size;
  // (the back as they're drawn, fieldPlay.ts: tipped from the feet)
  const body = bodyAt(style, k);
  const lean = body.back * 0.6 + body.pitch;
  const c = Math.cos(lean);
  const s = Math.sin(lean);
  const [x, y, z] = pathAt(moveOf(style).ball, k).at;
  return hands(w, z * c + y * s, y * c - z * s + w.hop / size, -x);
}

/** and over the front of the rim as they get there, no further than their arms go (the hands stay on it) */
function dunkHold(w: Person, style: DunkId, at: number): [number, number, number] {
  const h = match.hoop!;
  const ax = w.home[0] - h.x;
  const az = w.home[1] - h.z;
  const al = Math.hypot(ax, az) || 1;
  const p = slamBall(w, style, at);
  const s = slamAt(Math.min(at, CONTACT));
  const q = byRim([h.x, h.y, h.z], ax / al, az / al, s.ball);
  const to: [number, number, number] = [p[0] + (q[0] - p[0]) * s.w, p[1] + (q[1] - p[1]) * s.w, p[2] + (q[2] - p[2]) * s.w];
  withinArms(w, armsAt(style, at).ball, match.ball!.r, to);
  return to;
}

function stepSlam(dt: number, you: YouInput) {
  const sl = match.slam!;
  const w = sl.w;
  const h = match.hoop!;
  const b = match.ball!;
  sl.t += dt;
  // carried in to the front of the rim
  const ax = w.home[0] - h.x;
  const az = w.home[1] - h.z;
  const al = Math.hypot(ax, az) || 1;
  const tx = h.x + (ax / al) * 0.48;
  const tz = h.z + (az / al) * 0.48;
  const k = Math.min(1, dt * 6);
  w.home[0] += (tx - w.home[0]) * k;
  w.home[1] += (tz - w.home[1]) * k;
  w.home[2] = yawTo(w.x, w.z, h.x, h.z);
  b.held = w;
  if (!sl.up && sl.t >= LIFT * NPC_DUNK) {
    sl.up = true;
    npcUp(w, sl.style);
  }
  // in the hand the dunk's arms have it in, then over the front of the rim
  holdAt(b, gathered(dunkHold(w, sl.style, sl.t / NPC_DUNK), dt));
  if (sl.t > NPC_SLAM || (sl.up && sl.t > 0.25 && w.hop <= 0)) {
    match.slam = null;
    // (a reverse stays turned round till they're down: crowdSim.ts)
    w.spinRate = 0;
    // (the hands on the rim a moment after: stepHangs lets them go)
    slamDown(w, you, sl.style);
  }
}

function release(by: Who, x: number, y: number, z: number, error: number, angle: number, dist: number, you: YouInput, dunk: boolean, perfect = false) {
  const b = match.ball!;
  const h = match.hoop!;
  const side = sideOf(by);
  const [vx, vy, vz] = shotAt(x, y, z, h, error, angle);
  // (where it is now, in the hands: a blocked one goes from there)
  const inHand: [number, number, number] = [b.x, b.y, b.z];
  b.held = null;
  b.x = x;
  b.y = y;
  b.z = z;
  // (laid up off the fingers, less of it)
  launch(b, vx, vy, vz, by, dist < 2.2 ? SHOT_SPIN / 2 : SHOT_SPIN);
  b.shotFrom = dist;
  match.holder = null;
  match.held = 0;
  match.flight = { kind: 'shot', t: 0, from: by };
  match.shot = { by, side, dist, counts: !match.clear, dunk };
  if (perfect) match.shot.perfect = true;
  // (a shot just let go is still by the shooter's hands: not theirs again
  // straight off the release, only once it's come off the rim)
  match.shut = { w: by, t: 0.3 };
  sfx('throw', x, y, z, 0.8);
  if (net) act(ACT.shot, by, ...shotSaid());
  if (!blocked(by, x, z, dist, inHand, you)) changed();
}

/** Whether a shot just let go at (x, z) is blocked, by you or one of
    theirs. (With others, each page sees to its own: you, for one, against
    the shot as you saw it.) */
function blocked(by: Who, x: number, z: number, dist: number, inHand: [number, number, number], you: YouInput): boolean {
  const b = match.ball!;
  const h = match.hoop!;
  const side = sideOf(by);
  const blockers: { w: Who; chance: number; spike: boolean }[] = [];
  // (how far toward the rim from the shooter a blocker is: 1 square in
  // front, 0 to the side, below that behind them)
  const front = (bx: number, bz: number) => {
    const l = Math.hypot(bx - x, bz - z) || 1;
    const hl = Math.hypot(h.x - x, h.z - z) || 1;
    return ((bx - x) * (h.x - x) + (bz - z) * (h.z - z)) / (l * hl);
  };
  if (side === 'them' && you.up > 0.4) {
    const d = Math.hypot(you.x - x, you.z - z);
    const ahead = front(you.x, you.z);
    // timing: 1 at the top of your jump, none rising or falling fast
    const timing = clamp(1 - Math.abs(you.vy) / BLOCK_TIMING, 0, 1);
    const place = clamp(BLOCK_REACH - d, 0, 1) * clamp((ahead + 0.3) / 0.7, 0, 1);
    const spike = Math.abs(you.vy) < SPIKE_TIMING && d < SPIKE_REACH && ahead > 0.4;
    if (d < BLOCK_REACH) blockers.push({ w: 'you', chance: spike ? 1 : 0.85 * timing * place, spike });
  }
  for (const d of side === 'us' ? match.opp : [match.mate!]) {
    if (elsewhere(d)) continue;
    const dd = Math.hypot(d.x - x, d.z - z);
    if (d.play!.move === 'block' && d.hop > 0.2 && dd < 1.7) {
      // (now and then, right on top of it, theirs is spiked too)
      const spike = dd < SPIKE_REACH && front(d.x, d.z) > 0.4 && Math.random() < 0.18;
      blockers.push({ w: d, chance: (dist < 2.5 ? 0.22 : 0.12) * (2 - dd) * (pro(d) ? PRO.block : human(by) ? 0.45 : 1), spike });
    }
  }
  if (match.hot === by) blockers.length = 0;
  for (const bl of blockers) {
    if (Math.random() < bl.chance) {
      [b.x, b.y, b.z] = inHand;
      swat(bl.w, by, bl.spike, false, you);
      return true;
    }
  }
  return false;
}

/* --- Blocks ------------------------------------------------------------------------------ */

/* Whether a shot's blocked is settled as it's let go (or a dunk as it's
   slammed), but it isn't hit there, out of the shooter's own hands a metre
   from anyone: it's on its way, for a moment, and met by a hand. The hand's
   there for it: it goes up with the jump, is after the ball before it's
   away, and goes on through it once it's hit. */

/** Where a hand of theirs, up as they are now, meets a ball that's at (x, y,
    z): on it, or as far toward it as an arm goes (stopping `short` of it).
    The ball's middle, then the palm behind it */
function meet(w: Who, you: YouInput, x: number, y: number, z: number, short = 0): [number, number, number, number, number, number] {
  const [wx, wz] = posOf(w, you);
  const size = w === 'you' ? 1 : w.look.size;
  const sy = (w === 'you' ? you.y : w.y + w.hop) + SHOULDER * size;
  const l = Math.hypot(x - wx, y - sy, z - wz) || 1;
  const ux = (x - wx) / l;
  const uy = (y - sy) / l;
  const uz = (z - wz) / l;
  const at = Math.max(0.35, Math.min(l - short, (w === 'you' ? BLOCK_ARM : BLOCK_ARM + BLOCK_STRETCH) * size));
  const r = match.ball!.r;
  return [wx + ux * at, sy + uy * at, wz + uz * at, wx + ux * (at - r), sy + uy * (at - r), wz + uz * (at - r)];
}

/** Their hand (the right) there, `k` of the way to it from the block's arms */
function reachTo(w: Who, at: readonly number[], k: number) {
  if (k <= 0) return;
  if (w === 'you') {
    touchYou(at[3], at[4], at[5], k, false, -1);
    return;
  }
  touch(w, 'palm', at[0], at[1], at[2], match.ball!.r, -1, k);
  let r = reaching.get(w);
  if (!r) reaching.set(w, (r = { x: 0, y: 0, z: 0, k: 0, now: true }));
  r.x = at[0] - w.x;
  r.y = at[1] - w.y - w.hop;
  r.z = at[2] - w.z;
  r.k = k;
  r.now = true;
}
/** each of theirs with a hand after the ball: to where (from them), how much, and whether it still is this frame */
const reaching = new Map<Person, { x: number; y: number; z: number; k: number; now: boolean }>();

/** The ones that were, and it's gone: the hand comes away again, it isn't just elsewhere */
function drawBack(dt: number) {
  for (const [w, r] of reaching) {
    if (!r.now) {
      r.k -= dt / 0.16;
      if (r.k <= 0 || knocked(w)) {
        reaching.delete(w);
        continue;
      }
      touch(w, 'palm', w.x + r.x, w.y + w.hop + r.y, w.z + r.z, match.ball!.r, -1, smooth(r.k));
    }
    r.now = false;
  }
}

/** Up in someone's face: a hand after the ball while they've still got it (not on it) */
function goForBall(w: Who, you: YouInput, k: number) {
  const b = match.ball!;
  reachTo(w, meet(w, you, b.x, b.y, b.z, 0.3), k);
}

/** You, off the floor on defence: both hands go up with you, a hand after
    the ball as it's about to go; and down again as you land */
function raiseHands(you: YouInput) {
  const up = you.up > 0.05 && !arena.flight;
  if ((arena.pose === 'block' && !up) || (arena.pose === 'spike' && (!up || arena.poseT > 0.6))) setPose('none');
  if (match.phase !== 'live' || !up) return;
  const has = match.windup?.w ?? match.slam?.w ?? match.holder;
  const theirs = (!!has && sideOf(has) === 'them') || match.swat?.w === 'you' || match.shot?.side === 'them';
  if (!theirs) return;
  // (a swipe or a shot just done with doesn't keep them down)
  const spare = arena.pose === 'none' || (arena.poseT > 0.2 && (arena.pose === 'swipe' || arena.pose === 'release' || arena.pose === 'pass' || arena.pose === 'lob'));
  if (spare && you.vy > 0) setPose('block', 0);
  if (arena.pose !== 'block' || !has || has === 'you') return;
  if (Math.hypot(has.x - you.x, has.z - you.z) > 2.6) return;
  arena.face = yawTo2(you.x, you.z, has.x, has.z);
  const wu = match.windup;
  if (wu) goForBall('you', you, smooth((wu.t - windFor(wu.layup) + CONTEST) / CONTEST));
  else if (match.slam) goForBall('you', you, smooth((match.slam.t - NPC_SLAM + CONTEST) / CONTEST));
}

/** Blocked: from here (wherever the ball is) on its way to their hand */
function swat(w: Who, by: Who, spike: boolean, dunk: boolean, you: YouInput, mine = true) {
  const b = match.ball!;
  const at = meet(w, you, b.x, b.y, b.z);
  const T = clamp(Math.hypot(at[0] - b.x, at[1] - b.y, at[2] - b.z) / SWAT_PACE, SWAT_MIN, SWAT_MAX);
  match.swat = { w, by, spike, dunk, t: 0, T, from: [b.x, b.y, b.z], hit: false, mine };
  if (net && mine) act(ACT.swat, w, slotOf(by), spike ? 1 : 0, dunk ? 1 : 0);
  b.held = 'script';
  match.flight ??= { kind: 'shot', t: 0, from: by };
  if (w !== 'you') {
    // (gone up only just before it went: the arms right up by the time it's there)
    setMove(w, 'block');
    w.play!.t = clamp(w.play!.t, ARMS_UP - T, 0.4);
  } else if (arena.pose !== 'block') setPose('block', 0);
  reachTo(w, at, 1);
}

/** On its way to the hand that blocks it, hit, and the hand on through it */
function stepSwat(dt: number, you: YouInput) {
  const s = match.swat!;
  const b = match.ball!;
  s.t += dt;
  if (!s.hit) {
    const at = meet(s.w, you, ...s.from);
    const k = Math.min(1, s.t / s.T);
    b.x = s.from[0] + (at[0] - s.from[0]) * k;
    b.y = s.from[1] + (at[1] - s.from[1]) * k;
    b.z = s.from[2] + (at[2] - s.from[2]) * k;
    b.vx = b.vy = b.vz = 0;
    if (s.w === 'you') arena.face = yawTo2(you.x, you.z, s.from[0], s.from[2]);
    reachTo(s.w, at, 1);
    if (k < 1) return;
    // (somebody else's: hit when they say so; or if they never do)
    if (!s.mine && s.t < s.T + 0.5) return;
    s.hit = true;
    s.t = 0;
    s.from = [b.x, b.y, b.z];
    hitAway(s, you);
    // (the arm that hit it on down through it, from level, the other after it)
    if (s.w === 'you') setPose('spike', -0.12);
    else s.w.play!.t = Math.max(s.w.play!.t, 0.6);
    return;
  }
  // through where it was, the way it went
  const w = strikeWeight(s.t, 0, 0.1);
  if (w <= 0) {
    match.swat = null;
    return;
  }
  const on = Math.min(1, s.t / 0.1) * 0.3;
  const [wx, wz] = posOf(s.w, you);
  const l = Math.hypot(s.from[0] - wx, s.from[2] - wz) || 1;
  const out = s.spike ? 0.3 : 1;
  const x = s.from[0] + ((s.from[0] - wx) / l) * on * out;
  const z = s.from[2] + ((s.from[2] - wz) / l) * on * out;
  reachTo(s.w, meet(s.w, you, x, s.from[1] - on * (s.spike ? 1.6 : 0.6), z), w);
}

/** Hit: knocked away the shooter's way (a dunk, anywhere off the rim), or, a
    perfect block, hammered straight down into the floor a little back their
    way, to come up off it high, streaking */
function hitAway(s: NonNullable<Match['swat']>, you: YouInput) {
  const b = match.ball!;
  const h = match.hoop!;
  const { x, y, z } = b;
  const [wx, wz] = posOf(s.w, you);
  const ax = x - wx;
  const az = z - wz;
  const l = Math.hypot(ax, az) || 1;
  const side = sideOf(s.w) === 'us' ? 'big' : 'bad';
  // (how it tumbles: only how it looks, so not off the game's dice)
  const odd = Math.sin(x * 37 + z * 53) * 5;
  b.held = null;
  if (s.spike) launch(b, (ax / l) * 2.2, -SPIKE_DOWN, (az / l) * 2.2, s.w);
  else if (s.dunk) launch(b, rand(-5, 5), 2, rand(-5, 5), s.w);
  else launch(b, (ax / l) * rand(4, 7) + rand(-2, 2), rand(0.5, 3), (az / l) * rand(4, 7) + rand(-2, 2), s.w);
  spinAlong(b, b.vx, b.vz, s.spike ? 22 : 13, odd);
  if (net && s.mine) act(ACT.hit, s.w, slotOf(s.by), s.spike ? 1 : 0, s.dunk ? 1 : 0, ...ballSaid());
  match.flight = { kind: 'loose', t: 0 };
  // (the shooter, still up there, doesn't just catch it again)
  match.shut = { w: s.by, t: SHUT };
  missed();
  match.shot = null;
  if (s.dunk) {
    arena.shake = 0.8;
    sfx('rim', h.x, h.y, h.z, 1.5);
    sfx('steal', x, y, z, 1.4);
    say('REJECTED!', side);
    return;
  }
  if (!s.spike) {
    arena.shake = 0.5;
    sfx('steal', x, y, z, 1.4);
    sfx('cheer', x, y, z, 0.9);
    cheerBench(h.court, 0.5);
    say(pick(['SWAT!', 'Get that outta here!', 'Not in here!']), side);
    return;
  }
  match.spike = { by: s.w, t: 0 };
  if (s.w === 'you' && !net && !noReplays()) {
    rolling('you', 'block', rp.clock - 1.05, x, z);
    rp.key = rp.clock;
    rp.made = rp.clock + Math.max(0.05, (y - frame.floor) / SPIKE_DOWN);
    rp.at = rp.clock + REPLAY_BLOCK;
  }
  arena.shake = 1.3;
  sfx('slap', x, y, z, 1.6);
  sfx('steal', x, y, z, 1.4);
  sfx('cheer', x, y, z, 1.4);
  cheerBench(h.court, 1);
  say(pick(['SPIKED!', 'DOWN GOES THE BALL!', 'PUT IT IN THE FLOOR!']), side);
}

/** Whose the ball was, and what they were doing with it, when it was last drawn */
let hadBy = '';

/** It's just been put where it is (a match begun, the view cut back from a replay): nowhere it's on its way from */
function freshBall() {
  softHeld.reset();
  scoop.on = false;
  hadBy = '';
}

/** The ball drawn on its way to whoever's got it now, from wherever it was:
    never there from one frame to the next (softBall.ts). In your hands, that's
    been seen to as you were posed (yourBall.ts) */
function easeBall(dt: number) {
  const b = match.ball!;
  const h = b.held;
  const seen = dribbleState.eased;
  dribbleState.eased = false;
  // (a dunk's one thing all the way: it goes from hand to hand in that as dunkMoves.ts has it, in one sweep)
  let by = 'loose';
  // (yours, and you've not been drawn: by what you're doing with it)
  if (h === 'you') by = seen ? 'you' : `you ${arena.pose}`;
  else if (h === 'script') by = match.swat ? 'swat' : yourBall() ? 'you' : match.toss ? (match.toss.lead > 0 ? 'giver' : 'toss') : match.check?.got ? 'giver' : 'script';
  else if (h) by = `${players().indexOf(h)}${h.play!.move}${h.hop > 0.05 ? '^' : ''}${(h.play!.cross ?? -1) >= 0 ? 'x' : ''}`;
  if (seen && by === 'you') {
    hadBy = by;
    return;
  }
  // (let go of, it's quickly the air's; anywhere else it's brought round)
  const free = by === 'loose';
  if (by !== hadBy) {
    softHeld.hand(free ? LET_GO : TAKEN);
    // (one of theirs picking up their dribble: when it's back up off the floor, whatever they do with it)
    if (!h || typeof h === 'string' || h.play!.move === 'dribble' || !hadBy.startsWith(`${players().indexOf(h)}`)) scoop.on = false;
    else if (hadBy.startsWith(`${players().indexOf(h)}dribble`) && !hadBy.includes('^')) {
      const fl = floorAt(b.x, b.z, h.y + 0.5).y + b.r;
      scoop.start(softHeld.height, softHeld.rising, fl, fl + DRIBBLED, h.play!.move === 'pass' ? NPC_PASS : 0.18);
    }
  }
  hadBy = by;
  // (the air has it on by another frame yet: ballPhysics.ts, after this)
  const at = { x: b.x + (free ? b.vx * dt : 0), y: b.y + (free ? b.vy * dt : 0), z: b.z + (free ? b.vz * dt : 0) };
  const [x, y, z] = [at.x, at.y, at.z];
  let up = NaN;
  if (scoop.on && h && typeof h !== 'string') {
    const fl = floorAt(b.x, b.z, h.y + 0.5).y + b.r;
    up = scoop.step(dt, fl, fl + DRIBBLED + h.hop);
    if (!scoop.on) {
      up = NaN;
      softHeld.hand(TAKEN);
    }
  }
  softHeld.draw(at, seen ? 0 : dt, up);
  // (one caught up at the rim for a dunk is brought in at once to where their arms can have it, not waited for)
  if (h && typeof h !== 'string' && h.play!.move === 'dunk') {
    const p = h.play!;
    const to: [number, number, number] = [at.x, at.y, at.z];
    withinArms(h, armsAt(p.style ?? 'power', Math.min(1, p.t / NPC_DUNK)).ball, b.r, to);
    const k = smooth(clamp(p.t / 0.1, 0, 1));
    at.x += (to[0] - at.x) * k;
    at.y += (to[1] - at.y) * k;
    at.z += (to[2] - at.z) * k;
  }
  at.y = Math.max(at.y, floorAt(at.x, at.z, y + 0.5).y + b.r);
  const off = Math.hypot(at.x - x, at.y - y, at.z - z);
  b.shift = off < 0.002 ? undefined : [at.x - x, at.y - y, at.z - z];
}
/** how quickly it's the air's once it's let go of, and theirs once it's taken (per second) */
/** how high theirs bounces (m) */
const DRIBBLED = 0.78;
const LET_GO = 34;
const TAKEN = 18;

/** The ball, if it's in your hands as you're posed: yours, or held out for the check */
export function yourBall(): Ball | null {
  const b = match.ball;
  if (!match.on || !b || match.replay) return null;
  if (b.held === 'you') return b;
  if (b.held !== 'script' || (match.phase !== 'check' && match.phase !== 'intro') || checkPair()[1] !== 'you') return null;
  return match.toss ? (match.toss.lead > 0 ? b : null) : match.check?.got ? b : null;
}

/** A ball on its way into your hands: a pass to you, the check, or a loose one you're on top of (and how much they should be out for it) */
export function comingToYou(x: number, y: number, z: number): { b: Ball; w: number } | null {
  const b = match.ball;
  if (!match.on || !b || match.replay || b.held === 'you' || match.holder) return null;
  if (arena.pose !== 'none' && arena.pose !== 'dribble' && arena.pose !== 'catch') return null;
  const d = Math.hypot(b.x - x, b.z - z);
  let w = 0;
  if (match.toss) {
    // (checked to you: up off the floor and in)
    if (match.toss.lead > 0 || checkPair()[0] !== 'you') return null;
    w = smooth(clamp((0.42 - (match.toss.T - match.toss.t)) / 0.26, 0, 1));
  } else if (b.held || match.phase !== 'live') return null;
  else if (match.flight?.kind === 'pass' && match.flight.to === 'you') {
    const left = (d - 0.6) / Math.max(4, Math.hypot(b.vx, b.vz));
    w = smooth(clamp((0.42 - left) / 0.26, 0, 1));
  } else if (match.flight?.kind !== 'pass' && match.swat?.w !== 'you' && (!match.shot || b.vy < 0)) {
    // (a board, one on the floor: where it'll be by the time they're out)
    const near = Math.min(d, Math.hypot(b.x + b.vx * AHEAD - x, b.z + b.vz * AHEAD - z));
    const up = b.y + b.vy * AHEAD - 4.9 * AHEAD * AHEAD - y;
    w = smooth(clamp((1.8 - near) / 0.7, 0, 1)) * smooth(clamp((2.75 - up) / 0.35, 0, 1));
  }
  if (w <= 0) return null;
  coming.b = b;
  coming.w = w;
  return coming;
}
/** and one on its way into one of theirs that isn't a pass: the check, up off the floor; a loose one they're on top of */
export function comingTo(w: Person): boolean {
  const b = match.ball!;
  if (match.replay || match.holder) return false;
  if (match.toss) return match.toss.lead <= 0 && match.toss.T - match.toss.t < 0.32 && checkPair()[0] === w;
  if (b.held || match.phase !== 'live' || match.flight?.kind === 'pass' || match.swat?.w === w || (match.shot && b.vy > 0) || !free(w)) return false;
  return Math.hypot(b.x + b.vx * AHEAD - w.x, b.z + b.vz * AHEAD - w.z) < 1.3 && b.y + b.vy * AHEAD - 4.9 * AHEAD * AHEAD - w.y < 2.5;
}
const coming = { b: null as unknown as Ball, w: 0 };
/** how long it takes to have your hands out for one (s) */
const AHEAD = 0.24;

/** and in a replay: it was in your hands then (`you`), or one of theirs */
export const replayHas = () => (match.on && match.replay ? tape.st.has : -1);

/** The ball while the game has it, not the air (ballPhysics.ts turns it
    there): bounced along by one of them, gripped, or on its way on a script.
    (In your hands: dribble.ts) */
function turnInHand(dt: number) {
  const b = match.ball!;
  if (b.held === null || b.held === 'you') return;
  if (b.held === 'script') {
    // (gone back to whoever's checking it: they have it once it's there)
    const c = match.check;
    if (match.phase !== 'live' && !match.toss && c?.got) turnHeld(b, dt, false, 0, 1);
    else turnBall(b, dt);
    return;
  }
  const w = b.held;
  const yaw = w.yaw + w.spin;
  turnHeld(b, dt, w.play!.move === 'dribble' && w.hop <= 0.05, Math.sin(yaw), Math.cos(yaw), w.play!.pace);
}

/* --- The ball changing hands ----------------------------------------------------------- */

function passTo(from: Who, to: Who, x: number, y: number, z: number, tx: number, tz: number, you: YouInput, oop = false, wound = false) {
  const b = match.ball!;
  const h = match.hoop!;
  // a lob goes up at the rim for them to finish
  if (oop) {
    tx = h.x + (tx - h.x) * 0.3;
    tz = h.z + (tz - h.z) * 0.3;
  }
  const d = Math.hypot(tx - x, tz - z);
  const t = oop ? 0.75 + d / 16 : 0.15 + d / 13;
  const ty = oop ? h.y + 0.2 : (to === 'you' ? you.y : floorAt(tx, tz).y) + 1.2;
  b.held = null;
  b.x = x;
  b.y = y;
  b.z = z;
  launch(b, (tx - x) / t, (ty - y + 0.5 * 9.81 * t * t) / t, (tz - z) / t, from, oop ? -6 : -9);
  match.holder = null;
  match.held = 0;
  match.flight = { kind: 'pass', t: 0, to, from, oop };
  if (net && !elsewhere(from)) act(ACT.pass, from, slotOf(to), oop ? 1 : 0, ...ballSaid());
  // (your own is already under way: it's wound up to this)
  if (from === 'you') {
    if (!wound) setPose(oop ? 'lob' : 'pass');
  } else if (!wound) setMove(from, 'pass');
  sfx('throw', x, y, z, 0.5);
  if (oop) say('Alley—', 'info');
  else changed();
}

function tryCatch(you: YouInput): boolean {
  const b = match.ball!;
  const f = match.flight;
  // (a spiked ball: into the floor and up off it before anyone has it)
  if (match.spike && match.spike.t < 0.7) return false;
  let best: Who | null = null;
  let bd = Infinity;
  const consider = (w: Who, x: number, z: number, feet: number, reachUp: number) => {
    const above = b.y - feet;
    if (above < 0 || above > reachUp) return;
    const d = Math.hypot(b.x - x, b.z - z);
    const intended = f?.kind === 'pass' && f.to === w;
    const passer = f?.kind === 'pass' && f.from === w && f.t < 0.4;
    if (passer || match.shut?.w === w) return;
    // (nor out of the air by whoever's just hit it away, hand still on through it)
    if (match.swat?.w === w) return;
    const reach = intended ? 1.4 : w === 'you' ? 0.9 : 0.72;
    if (!intended && Math.hypot(b.vx, b.vz) > 11) return;
    if (d < reach && d - (intended ? 0.5 : 0) < bd) {
      bd = d - (intended ? 0.5 : 0);
      best = w;
    }
  };
  // an alley-oop's catcher meets it in the air
  const oop = f?.kind === 'pass' && f.oop;
  // (stood out of bounds you'd only knock it out: you leave it, as they do;
  // up in the air from in bounds, you can save it)
  if (you.up > 0.1 || inBounds(you.x, you.z, 0.3)) consider('you', you.x, you.z, you.y, oop && f.to === 'you' ? 4 : 2.6);
  // (someone sent flying by a shove can't grab it on the way)
  for (const w of players()) if ((free(w) || (w.hop > 0 && !knocked(w))) && inBounds(w.x, w.z, 0.2)) consider(w, w.x, w.z, w.y + w.hop, oop && f.to === w ? 4 : 2.6);
  // (somebody else's page has it caught, when they do)
  if (!best || elsewhere(best)) return false;
  catchBy(best, you);
  return true;
}

function catchBy(w: Who, you: YouInput) {
  const b = match.ball!;
  const f = match.flight;
  const side = sideOf(w);
  const wasShot = !!match.shot;
  const oop = f?.kind === 'pass' && f.oop && f.to === w;
  match.holder = w;
  match.held = 0;
  if (net && !elsewhere(w)) act(ACT.grab, w);
  // (in bounds, or up in the air saving it: either way it's in play)
  match.wasIn = true;
  match.flight = null;
  match.think = 0.2;
  match.windup = null;
  b.by = w;
  if (w === 'you') {
    b.held = 'you';
    arena.cross = -1;
    if (!arena.flight) setPose('catch');
    sfx('catch', you.x, you.y + 1, you.z, 0.8);
  } else {
    b.held = w;
    gather(w);
    sfx('catch', b.x, b.y, b.z, 0.6);
  }
  if (side !== match.poss) {
    match.poss = side;
    match.clear = true;
    const intercepted = f?.kind === 'pass';
    say(
      intercepted ? (side === 'us' ? 'Picked off!' : 'Intercepted') : wasShot ? (side === 'us' ? 'Board · clear it' : 'Their board') : side === 'us' ? 'Loose ball · yours, clear it' : 'Their ball',
      side === 'us' ? 'good' : 'bad',
    );
  } else if (wasShot) say(side === 'us' ? 'Offensive board' : 'They keep it', side === 'us' ? 'good' : 'bad');
  else changed();
  // (a miss, said after the board: going ice cold is the bigger news)
  if (wasShot) missed();
  match.shot = null;
  // the lob caught at the rim: straight down with it
  if (oop && side === match.poss && !match.clear) {
    if (w === 'you') {
      say('Caught it · dunk it!', 'good');
    } else if (!human(w) && !elsewhere(w)) {
      npcDunk(w);
      say('—OOP!', side === 'us' ? 'big' : 'bad');
    }
  }
}

function fumble(w: Person, pace: number) {
  const b = match.ball!;
  b.held = null;
  launch(b, rand(-pace, pace), 1.5, rand(-pace, pace), w);
  setMove(w, 'none');
  match.holder = null;
  match.windup = match.windup?.w === w ? null : match.windup;
  match.slam = match.slam?.w === w ? null : match.slam;
  match.flight = { kind: 'loose', t: 0 };
  if (net && !elsewhere(w)) act(ACT.drop, w, ...ballSaid());
  say('Loose ball', 'info');
}

function stolen(from: Who, by: Who, you: YouInput) {
  const b = match.ball!;
  const [fx, fz] = posOf(from, you);
  const [bx, bz] = posOf(by, you);
  const l = Math.hypot(bx - fx, bz - fz) || 1;
  b.held = null;
  if (from !== 'you') {
    setMove(from, 'none');
    holdAt(b, hands(from, 0.5, 0.8));
  } else {
    match.jumper = null;
    arena.cross = -1;
    setPose('stagger');
  }
  if (by !== 'you') setMove(by, 'swipe');
  launch(b, ((bx - fx) / l) * 2.5, 1.2, ((bz - fz) / l) * 2.5, by, 9);
  match.holder = null;
  match.flight = { kind: 'loose', t: 0 };
  // (it's knocked from right by their hands: not straight back into them)
  match.shut = { w: from, t: SHUT };
  if (net && !elsewhere(by)) act(ACT.strip, by, slotOf(from), ...ballSaid());
  sfx('steal', b.x, b.y, b.z, 1);
  const name = nameOf(from);
  say(by === 'you' ? 'Stripped!' : from === 'you' ? 'Picked your pocket' : by === match.mate ? `${match.names.mate} with the steal` : `${name} got stripped`, sideOf(by) === 'us' ? 'good' : 'bad');
}

/** Your shove (F with turbo): the nearest of theirs in reach goes down */
function shoveFrom(you: YouInput) {
  let best: Person | null = null;
  let bd = SHOVE_FROM;
  for (const w of match.opp) {
    const d = Math.hypot(w.x - you.x, w.z - you.z);
    if (d < bd && free(w)) {
      bd = d;
      best = w;
    }
  }
  match.turbo = Math.max(0, match.turbo - 0.3);
  setPose('shove');
  if (!best) return;
  const dx = best.x - you.x;
  const dz = best.z - you.z;
  const l = Math.hypot(dx, dz) || 1;
  // someone with the ball's braced for it: now and then they ride it out
  if (match.holder === best && Math.random() < RIDES_IT) {
    if (net) act(ACT.shove, 'you', slotOf(best), (dx / l) * 2.2, (dz / l) * 2.2, 1);
    // (a nudge, not a knock: knocked, they'd lose it)
    best.vx += (dx / l) * 2.2;
    best.vz += (dz / l) * 2.2;
    arena.shake = 0.3;
    say(pick(['Kept it!', 'Rode it out', 'Too strong']), 'info');
    return;
  }
  if (net) act(ACT.shove, 'you', slotOf(best), (dx / l) * 8, (dz / l) * 8, 0);
  // (another person's page is the one to put them off their feet, and the ball out of their hands)
  if (!human(best)) knockPerson(best, (dx / l) * 8, (dz / l) * 8, true);
  arena.shake = 0.6;
  if (match.holder === best && !elsewhere(best)) fumble(best, 3);
  say(pick(['Shoved!', 'Down they go', 'Bodied!']), 'good');
}

/** You with the ball: it goes to the hand away from the nearest of them,
    and a sharp cut takes it across with you */
function stepCrossover(dt: number, you: YouInput) {
  match.crossCool -= dt;
  match.turnT += dt;
  match.sinceCut += dt;
  match.ankleCool -= dt;
  const moving = Math.hypot(you.vx, you.vz) > 2;
  // how far round you've come lately: all the way is a spin
  match.spun = match.spun * Math.exp(-dt * 1.4) + clamp(wrapA(you.facing - match.spunFrom), -0.7, 0.7);
  match.spunFrom = you.facing;
  let cut = false;
  if (match.turnT > 0.25) {
    cut = Math.abs(wrapA(you.facing - match.turnFrom)) > 1.1 && moving;
    match.turnFrom = you.facing;
    match.turnT = 0;
  }
  if (moving && Math.abs(match.spun) > SPIN_MOVE) {
    match.spun = 0;
    breakAnkles(you, 'spin');
  } else if (cut) {
    breakAnkles(you, match.sinceCut < DOUBLE_MOVE ? 'double' : 'cut');
    match.sinceCut = 0;
  }
  if (arena.cross >= 0 || match.crossCool > 0 || you.up > 0.05) return;
  let away = false;
  const [foe, foeD] = nearestFoe('us', you.x, you.z, you);
  if (foe && foeD < 2.4) {
    const [ox, oz] = posOf(foe, you);
    away = handSide(you.x, you.z, -Math.sin(you.facing), -Math.cos(you.facing), ox, oz) === arena.hand;
  }
  if (away || cut) {
    crossOver(you.x, you.z);
    match.crossCool = 0.6;
  }
}

/** How far round (radians) in a second or so is a spin move; how soon
    after one sharp cut another makes a double move; how near a defender
    must be to be caught by either; and how long before it can happen again */
const SPIN_MOVE = 4.4;
const DOUBLE_MOVE = 1.3;
const ANKLE_REACH = 2.3;
const ANKLE_COOL = 4;

/** A move with the ball, right on a defender: now and then (a spin or a
    double move, nearly always; a single cut, more at full tilt) it sends
    them the wrong way, stumbling, or off their feet altogether, and you've
    a clear run and some turbo back */
function breakAnkles(you: YouInput, move: 'cut' | 'double' | 'spin') {
  if (match.ankleCool > 0) return;
  const [foe, d] = nearestFoe('us', you.x, you.z, you);
  if (!foe || foe === 'you' || d > ANKLE_REACH || knocked(foe) || !free(foe)) return;
  const fast = Math.hypot(you.vx, you.vz) > 7.5;
  const chance = move === 'spin' ? 0.85 : move === 'double' ? 0.7 : fast ? 0.42 : 0.22;
  // (people aren't so easily fooled)
  if (Math.random() > (human(foe) ? chance * 0.5 : chance)) return;
  const down = move !== 'cut' || Math.random() < 0.3;
  // the way they were going (or, stood still, back off you): on, without you
  let ux = foe.vx;
  let uz = foe.vz;
  if (Math.hypot(ux, uz) < 0.8) {
    ux = foe.x - you.x;
    uz = foe.z - you.z;
  }
  const l = Math.hypot(ux, uz) || 1;
  const v = down ? 3.4 : 2.6;
  if (net) act(ACT.ankles, 'you', slotOf(foe), (ux / l) * v, (uz / l) * v, down ? 1 : 0);
  if (!human(foe)) knockPerson(foe, (ux / l) * v, (uz / l) * v, down);
  match.ankleCool = ANKLE_COOL;
  match.turbo = Math.min(1, match.turbo + 0.3);
  arena.shake = down ? 0.35 : 0.15;
  say(down ? pick(['Ankles!', 'Broke their ankles', 'Put them on skates', 'Sat them down']) : pick(['Shook them', 'Lost them', 'Wrong way']), 'good');
}

function turnover(why: string) {
  const lost = match.poss;
  enter('check');
  match.poss = lost === 'us' ? 'them' : 'us';
  if (net) act(ACT.whistle, 'you', WHYS.indexOf(why), knownSide(match.poss));
  say(`${why} · ${match.poss === 'us' ? 'your ball' : 'their ball'}`, 'bad');
}

/** The shot in the air didn't go in (rebounded, blocked, gone out): one
    more miss in a row for whoever took it, and three is ice cold. (Red hot,
    a miss doesn't count against them.) */
function missed() {
  const by = match.shot?.by;
  if (!by || match.hot === by) return;
  match.streak.set(by, 0);
  const n = (match.misses.get(by) ?? 0) + 1;
  match.misses.set(by, n);
  if (n >= COLD_AFTER && !match.cold.has(by)) {
    match.cold.add(by);
    match.coldNews = { who: by, t: 0.8 };
    changed();
  }
}

function scoredOn(b: Ball) {
  const shot = match.shot;
  const h = match.hoop!;
  const side: Side = shot ? shot.side : b.by ? sideOf(b.by) : match.poss;
  const counts = shot ? shot.counts : !match.clear;
  if (net && decides()) act(ACT.basket, 'you', shot ? slotOf(shot.by) : -1, knownSide(side), ...(shot ? shotSaid() : []));
  if (!counts) {
    enter('scored');
    match.poss = side === 'us' ? 'them' : 'us';
    say(side === 'us' ? "Didn't clear it · no basket" : "They didn't clear it · no basket", side === 'us' ? 'bad' : 'good');
    match.t = 0.6;
    return;
  }
  const dist = shot ? shot.dist : 0;
  const points = dist > frame.arc + 0.15 ? 3 : 2;
  match.score[side] += points;
  const by = shot?.by ?? null;
  const name = by ? nameOf(by) : '';
  // streaks: three in a row and they're red hot; the other side scoring cools them
  for (const [w] of match.streak) if (w !== by) match.streak.set(w, 0);
  let heat = '';
  if (match.hot && sideOf(match.hot) !== side) {
    heat = `${nameOf(match.hot)} cooled off`;
    match.hot = null;
  }
  if (by) {
    match.misses.set(by, 0);
    if (match.cold.delete(by)) heat = by === 'you' ? 'You thawed out' : `${name} thawed out`;
    const n = (match.streak.get(by) ?? 0) + 1;
    match.streak.set(by, n);
    if (match.hot === by) {
      match.hotLeft--;
      if (match.hotLeft <= 0) {
        match.hot = null;
        heat = `${name} cooled off`;
      }
    } else if (n >= HOT_AFTER) {
      match.hot = by;
      match.hotLeft = HOT_FOR;
      heat = by === 'you' ? "YOU'RE RED HOT" : `${name.toUpperCase()} IS RED HOT`;
      sfx('cheer', h.x, h.y, h.z, 1.6);
    } else if (n === HOT_AFTER - 1) heat = by === 'you' ? 'Warming up…' : `${name} is warming up`;
  }
  cheerBench(h.court, side === 'us' ? 0.9 : 0.5);
  sfx('cheer', h.x, h.y, h.z, shot?.dunk ? 1.4 : points === 3 ? 1.2 : 0.8);
  for (const w of players()) {
    if (sideOf(w) === side && !elsewhere(w) && free(w) && Math.random() < 0.6) {
      setMove(w, 'cheer');
      w.vy = 2.4;
      w.hop = 0.01;
    }
  }
  const won = match.score[side] >= TARGET;
  if (won) match.winner = side;
  enter('scored');
  match.poss = side === 'us' ? 'them' : 'us';
  // the full scene for a dunk, a three, a streak or the game; a quick one otherwise
  const big = !!shot?.dunk || points === 3 || won || match.hot === by;
  match.celebrate = { who: by ?? (side === 'us' ? 'you' : match.opp[0]), swing: Math.random() < 0.5 ? 1 : -1, cut: false, jumps: 0, pal: false, big };
  // one worth seeing again, once it's through the net (and the scene after
  // it waits till that's been shown): any dunk, the winner, and of your
  // side's shots any three, or one of yours let go just right
  const worth = !!shot && (shot.dunk || won || (side === 'us' && points === 3) || (by === 'you' && !!shot.perfect));
  if (worth && !net && by && rp.who === by && rp.key >= 0 && rp.clock - rp.from < REPLAY_LONGEST && !noReplays()) {
    rp.made = rp.clock;
    rp.at = rp.clock + REPLAY_AFTER;
    match.t = Math.min(match.t, CELEBRATE_CUT - REPLAY_AFTER - 0.05);
  }
  const call = shot?.dunk
    ? pick(shot.style ? DUNKS[shot.style].calls : ['SLAM!', 'THROWN DOWN!', 'RIM ROCKED!', 'HAMMERED HOME!'])
    : points === 3
      ? pick(['From way out!', 'Splash! +3', 'Deep three!'])
      : pick(['Swish!', 'Bucket!', 'Count it!']);
  const who = name && !shot?.dunk ? `${name}: ` : '';
  say(won ? `Game! ${call}` : heat || `${who}${call}`, side === 'us' ? 'big' : 'bad');
}

/** A made basket's scene, once it's cut to them: you leap and spin with
    your arms up; one of them hops about */
function stepCelebrate(you: YouInput) {
  const c = match.celebrate!;
  if (!c.cut) return;
  const w = c.who;
  if (w === 'you') {
    // (still coming down from a dunk: once you're down)
    if (!c.jumps && !arena.flight && you.up < 0.05) {
      c.jumps = 1;
      arena.flight = {
        x0: you.x,
        y0: you.y,
        z0: you.z,
        x1: you.x,
        y1: you.y,
        z1: you.z,
        peak: 1.1,
        t: 0,
        T: 0.85,
        spin: c.swing,
        flip: 0,
        face: yawTo2(you.x, you.z, arena.cam.x, arena.cam.z),
      };
      setPose('cheer');
      sfx('jump', you.x, you.y, you.z, 1.2);
    }
  } else if (c.jumps < 2 && !elsewhere(w) && match.t > CELEBRATE_CUT + 0.1 + c.jumps * 0.9 && free(w)) {
    c.jumps++;
    setMove(w, 'cheer');
    w.vy = 3.2;
    w.hop = 0.01;
  }
}

/* --- The replay ------------------------------------------------------------------------------ */

/* Any dunk, whoever's; a jump shot of yours let go right at the top, and any
   three of yours or your teammate's; the basket that wins it; and a block of
   yours spiked into the floor: all of those, every time, are
   shown again (replay.ts keeps the last few seconds as they're played):
   once it's through the net, back to a moment before you went up, slowed
   (slowest as the ball leaves your hands or goes down through the rim), a
   dunk from low by the baseline, a shot from behind the shoulder, a block from the side. Nothing's
   live while it runs; F, Q or Space skips it, and the basket's own scene
   follows. */

/** how long after it's through the net the game runs on before it's shown
    (so that's on it too), how fast it plays, and how slow at its moments */
const REPLAY_AFTER = 0.7;
/** (a block's while it's still coming up off the floor, before anyone can have it) */
const REPLAY_BLOCK = 0.66;
/** and how long before a play's basket it can have started, and still be shown (s): what the tape's sure to have */
const REPLAY_LONGEST = 5.6;
const REPLAY_RATE = 0.6;
const REPLAY_SLOW = 0.27;

const tape = makeReplay({
  cast: 3,
  who: (j) => players()[j] ?? null,
  ball: () => match.ball,
});
const rp = {
  /** the game's own clock while it's on (s) */
  clock: 0,
  /** on that clock: where the play began (a moment before you went up), its
      moment (the ball out of your hands, or down through the rim), when it
      was through the net, and when the replay's to start (−1: none) */
  from: 0,
  key: -1,
  made: 0,
  at: -1,
  what: 'shot' as 'shot' | 'dunk' | 'block',
  /** whose play it is */
  who: 'you' as Who,
  /** where they let it go from, or took off from (world) */
  sx: 0,
  sz: 0,
  /** which of its sounds have been heard again */
  heard: 0,
  /** where the camera stands (in the frame: out from the rim, across), and what it's looking at (world) */
  ca: 0,
  cb: 0,
  look: [0, 0, 0] as [number, number, number],
};

/** A play begins that might be worth seeing again: whose, since when, and from where */
function rolling(who: Who, what: typeof rp.what, from: number, x: number, z: number) {
  rp.at = -1;
  rp.who = who;
  rp.what = what;
  rp.from = from;
  rp.key = -1;
  rp.sx = x;
  rp.sz = z;
}

/** Whoever it's about, as the tape has them now */
const star = (): { x: number; y: number; z: number } | null => (rp.who === 'you' ? arena.puppet : { x: rp.who.x, y: rp.who.y + rp.who.hop, z: rp.who.z });

function startReplay() {
  if (rp.key < 0 || !tape.start(rp.from)) return;
  // (not enough of it kept to show you going up)
  if (rp.key < tape.st.t0 + 0.15) {
    tape.stop();
    return;
  }
  rp.heard = 0;
  const me = star()!;
  const [a, b] = toLocal(rp.sx, rp.sz);
  if (rp.what === 'block') {
    // from the side of it, low: the ball between the two of them, and the floor it's going into
    const [ya, yb] = toLocal(me.x, me.z);
    const l = Math.hypot(a - ya, b - yb) || 1;
    const s = yb >= 0 ? -1 : 1;
    rp.ca = a - ((b - yb) / l) * 3.9 * s + 0.6;
    rp.cb = b + ((a - ya) / l) * 3.9 * s;
  } else if (rp.what === 'dunk') {
    // low by the baseline, on the far side of the rim from where you took off
    rp.ca = 1.7;
    rp.cb = (b >= 0 ? -1 : 1) * 4.8;
  } else {
    // behind the shoulder, out from the rim through them and round a little
    const l = Math.hypot(a, b) || 1;
    const r = (b >= 0 ? 1 : -1) * 0.4;
    const ua = (a / l) * Math.cos(r) - (b / l) * Math.sin(r);
    const ub = (a / l) * Math.sin(r) + (b / l) * Math.cos(r);
    rp.ca = a + ua * 4.4;
    rp.cb = b + ub * 4.4;
  }
  rp.look = [me.x, me.y + 1.5, me.z];
  match.replay = true;
  camBack.on = camIn.on = inScene = false;
  arena.cut = true;
  replayCamera(0);
  changed();
}

/** Its end: the camera the game's again (everything else replay.ts has put back) */
function endReplay() {
  tape.stop();
  freshBall();
  if (!match.replay) return;
  match.replay = false;
  camBack.on = camIn.on = inScene = false;
  arena.cut = true;
  changed();
}

/** Leaving, a rematch: any replay over, none to come, nothing kept */
function stopReplay() {
  endReplay();
  tape.drop();
  arena.puppet = null;
  rp.at = -1;
  rp.key = -1;
}

function stepReplay(dt: number, you: YouInput) {
  // (F, Q, Space: that's enough of that)
  if (!tape.step(dt, you.press || you.pass || !!you.skip || !!you.dunkPress)) {
    endReplay();
    return;
  }
  const t = tape.st.t;
  const h = match.hoop!;
  const b = match.ball!;
  turnBall(b, dt);
  // (whoever went up in front of them, a hand after it as they had)
  const me = star();
  if (me && rp.what !== 'block' && t < rp.key + CONTEST) {
    for (const w of sideOf(rp.who) === 'us' ? match.opp : [match.mate!]) {
      if (w.play!.move !== 'block' || Math.hypot(w.x - me.x, w.z - me.z) > 2.2) continue;
      goForBall(w, you, smooth(w.play!.t / CONTEST) * strikeWeight(t - rp.key, 9, CONTEST));
    }
  }
  if (rp.heard < 1 && t >= rp.key) {
    rp.heard = 1;
    if (rp.what === 'dunk') {
      sfx('rim', h.x, h.y, h.z, 1.6);
      arena.shake = Math.max(arena.shake, 0.9);
    } else if (rp.what === 'block') {
      sfx('slap', b.x, b.y, b.z, 1.6);
      arena.shake = Math.max(arena.shake, 0.9);
    } else sfx('throw', b.x, b.y, b.z, 0.8);
  }
  if (rp.heard < 2 && t >= rp.made) {
    rp.heard = 2;
    if (rp.what === 'block') sfx('hoopsBounce', b.x, b.y, b.z, 1.4);
    else sfx('swish', h.x, h.y, h.z, 1);
  }
  // slowest at its moments: the ball leaving your hands, or going down through the rim
  const dip = (at: number, before: number, after: number) => smooth(1 - clamp((t < at ? (at - t - before) / 0.2 : (t - at - after) / 0.2), 0, 1));
  const near = rp.what !== 'shot' ? dip(rp.key, rp.what === 'block' ? 0.16 : 0.28, 0.12) : Math.max(dip(rp.key, 0.2, 0.05), dip(rp.made, 0.22, 0.1));
  sim.rate = REPLAY_RATE + (REPLAY_SLOW - REPLAY_RATE) * near;
  replayCamera(dt / Math.max(sim.rate, 0.05));
}

function replayCamera(real: number) {
  const me = star();
  if (!me) return;
  const h = match.hoop!;
  const b = match.ball!;
  const st = tape.st;
  const pr = clamp((st.t - st.t0) / Math.max(0.1, st.end - st.t0), 0, 1);
  let tx: number;
  let ty: number;
  let tz: number;
  let fov: number;
  let high: number;
  if (rp.what === 'block') {
    // on the two of them going up, then with the ball, down into the floor and off it
    const w = smooth(clamp((st.t - rp.key + 0.02) / 0.25, 0, 1));
    tx = (me.x + rp.sx) / 2 + (b.x - (me.x + rp.sx) / 2) * 0.5 * w;
    ty = me.y + 1.7 + (Math.min(b.y, frame.floor + 3.2) - me.y - 1.7) * 0.5 * w;
    tz = (me.z + rp.sz) / 2 + (b.z - (me.z + rp.sz) / 2) * 0.5 * w;
    fov = 50 + 6 * w;
    high = 1.1;
  } else if (rp.what === 'dunk') {
    // on them as they take off, and up to the rim with them
    const w = smooth(clamp((st.t - rp.from - 0.5) / 0.7, 0, 1));
    tx = me.x + (h.x - me.x) * 0.5 * w;
    ty = me.y + 1.4 + (h.y - 0.5 - me.y - 1.4) * 0.6 * w;
    tz = me.z + (h.z - me.z) * 0.5 * w;
    fov = 50 - 6 * w;
    high = 0.75;
  } else {
    // on them as they go up; then with the ball, on to the rim
    const w = smooth(clamp((st.t - rp.key + 0.05) / 0.3, 0, 1));
    const rim = smooth(clamp((st.t - rp.key) / Math.max(0.3, rp.made - rp.key), 0, 1));
    // (never craning right up after it: the rim stays in the picture)
    const lead = 0.45 + 0.4 * rim;
    const bx = b.x + (h.x - b.x) * lead;
    const by = Math.min(b.y, h.y + 0.5) + (h.y - Math.min(b.y, h.y + 0.5)) * lead;
    const bz = b.z + (h.z - b.z) * lead;
    tx = me.x + (bx - me.x) * w;
    ty = me.y + 1.6 + (by - me.y - 1.6) * w;
    tz = me.z + (bz - me.z) * w;
    fov = 46 + 6 * rim;
    high = 2.2;
  }
  const k = real <= 0 ? 1 : 1 - Math.exp(-real * 7);
  rp.look[0] += (tx - rp.look[0]) * k;
  rp.look[1] += (ty - rp.look[1]) * k;
  rp.look[2] += (tz - rp.look[2]) * k;
  // (a slow push in, kept inside the fence)
  let [cx, cz] = toWorld(rp.ca * (1 - 0.08 * pr), rp.cb * (1 - 0.08 * pr));
  const keep = intoApron(cx, cz);
  if (keep) [cx, cz] = keep;
  const cam = arena.cam;
  cam.x = cx;
  cam.y = frame.floor + high;
  cam.z = cz;
  cam.lx = rp.look[0];
  cam.ly = rp.look[1];
  cam.lz = rp.look[2];
  cam.fov = fov;
  safeFraming(cam, solidAt, (x, z) => floorAt(x, z, frame.floor + 1).y);
}

/* --- Off the ball ------------------------------------------------------------------------ */

function guardSpot(mark: Who, you: YouInput, gap: number): [number, number] {
  const h = match.hoop!;
  const [mx, mz] = posOf(mark, you);
  const dx = h.x - mx;
  const dz = h.z - mz;
  const d = Math.hypot(dx, dz) || 1;
  const far = d > frame.arc + 2.5 ? 1.2 : 0;
  const g = Math.min(d * 0.6, gap + far);
  return [mx + (dx / d) * g, mz + (dz / d) * g];
}

function stepOffBall(w: Person, dt: number, you: YouInput) {
  const p = w.play!;
  const b = match.ball!;
  const side = sideOf(w);
  const loose = !match.holder && match.flight?.kind !== 'pass';
  if (w === match.mate && match.think <= 0.05) {
    const [a, c] = match.opp;
    const da = Math.hypot(a.x - you.x, a.z - you.z);
    const dc = Math.hypot(c.x - you.x, c.z - you.z);
    // (only once it's clear which: with the two of them about as far from
    // you, it swapped back and forth, and so did their stance)
    if (Math.abs(da - dc) > 0.8) match.marks.set(w, da < dc ? c : a);
  }
  if (match.flight?.kind === 'pass' && match.flight.to === w) {
    p.tx = b.x + b.vx * 0.3;
    p.tz = b.z + b.vz * 0.3;
    p.speed = 6;
    p.face = yawTo(w.x, w.z, b.x, b.z);
    return;
  }
  if (loose) {
    const land = landing(b);
    const ranked = players()
      .filter((o) => free(o) || o.hop > 0)
      .map((o) => [o, Math.hypot(o.x - land[0], o.z - land[1])] as const)
      .sort((x, y) => x[1] - y[1]);
    const near = ranked.find(([o]) => o === w)?.[1] ?? 9;
    if ((ranked.findIndex(([o]) => o === w) < 2 || (pro(w) && near < 4.5)) && match.flight?.kind !== 'shot') {
      p.tx = land[0];
      p.tz = land[1];
      p.speed = pro(w) ? PRO.run : 6.5;
      p.face = yawTo(w.x, w.z, b.x, b.z);
      if (!busy(w)) setMove(w, 'none');
      // up for a board that's high
      if (Math.hypot(w.x - b.x, w.z - b.z) < 1.2 && b.y - w.y > 2.2 && b.vy < 0 && free(w)) {
        w.vy = 4.5;
        w.hop = 0.01;
      }
      return;
    }
    if (match.flight?.kind === 'shot' && hoopDist(w.x, w.z) < 6.5) {
      const [a, c] = toLocal(w.x, w.z);
      const r = Math.hypot(a, c) || 1;
      // (boxed out: nearer the rim than whoever they've got)
      const out = pro(w) ? 1.3 : 1.7;
      const at = toWorld((a / r) * out + 0.4, (c / r) * out);
      p.tx = at[0];
      p.tz = at[1];
      p.speed = pro(w) ? PRO.run : 5;
      p.face = yawTo(w.x, w.z, b.x, b.z);
      if (!busy(w)) setMove(w, 'none');
      return;
    }
  }

  if (pro(w)) {
    if (side === match.poss) proMoves(w, dt, you);
    else proGuards(w, dt, you);
    return;
  }
  if (side === match.poss) {
    let at = match.spots.get(w);
    if (!at || Math.random() < dt * 0.35) {
      const [bx, bz] = match.holder ? posOf(match.holder, you) : [b.x, b.z];
      const [mx, mz] = posOf(teammateOf(w), you);
      const opts = spots().map(([a, c]) => toWorld(a, c));
      opts.sort((u, v) => Math.hypot(v[0] - bx, v[1] - bz) + Math.hypot(v[0] - mx, v[1] - mz) * 0.4 - (Math.hypot(u[0] - bx, u[1] - bz) + Math.hypot(u[0] - mx, u[1] - mz) * 0.4));
      // now and then a hard cut to the rim, for the lob
      at = Math.random() < 0.3 && !match.clear ? toWorld(1.3, rand(-1.2, 1.2)) : opts[Math.floor(Math.random() * 2)];
      match.spots.set(w, at);
    }
    p.tx = at[0];
    p.tz = at[1];
    p.speed = 5.2;
    p.face = yawTo(w.x, w.z, b.x, b.z);
    if (!busy(w)) stance(w, 'ready', 0.6);
  } else {
    const mark = match.marks.get(w) ?? 'you';
    const onBall = mark === match.holder;
    const [gx, gz] = guardSpot(mark, you, onBall ? 1.0 : 1.7);
    p.tx = gx;
    p.tz = gz;
    p.speed = onBall ? 6.4 : 5.8;
    const [mx, mz] = posOf(mark, you);
    p.face = yawTo(w.x, w.z, mx, mz);
    if (!busy(w)) stance(w, 'defend', 2, onBall);
    // you up for a shot or a dunk in front of them: they go up too
    if (human(mark) && (mark === 'you' ? match.jumper || match.dunking : goingUp(mark)) && free(w) && Math.hypot(mx - w.x, mz - w.z) < 1.6 && Math.random() < dt * 1.2) {
      setMove(w, 'block');
      w.vy = 5;
      w.hop = 0.01;
    }
    if (human(mark) && p.move === 'block' && match.holder === mark && Math.hypot(mx - w.x, mz - w.z) < 2.2) goForBall(w, you, smooth(p.t / CONTEST));
    if (onBall) pokeAt(w, mark, dt, you);
  }
}

/** Right on whoever has it: now and then, a hand in at the ball */
function pokeAt(w: Person, mark: Who, dt: number, you: YouInput) {
  const [mx, mz] = posOf(mark, you);
  // (nobody strips you on your way up to the rim; nor in the moment after
  // a catch or a steal, which had it ping-ponging back to whoever just
  // lost it a fraction of a second later)
  if (match.holder && match.held > GRACE && !match.windup && !match.slam && !match.dunking && !(net && mark !== 'you' && goingUp(mark)) && free(w)) {
    const d = Math.hypot(mx - w.x, mz - w.z);
    const standing = human(mark) ? Math.hypot(...velOf(mark, you)) < 1 : true;
    // (easier at it from the side the ball's on)
    const rate = (human(mark) ? 0.035 : 0.025) * (standing ? 1.5 : 1) * reachOdds(match.holder, w.x, w.z, you) * catchUp(sideOf(w)) * (pro(w) ? PRO.hands : 1);
    if (d < 1.15 && Math.random() < dt * rate) {
      // now and then not a swipe but a shove, as rough as you play
      if (human(mark) && Math.random() < 0.25) {
        const dx = mx - w.x;
        const dz = mz - w.z;
        const l = Math.hypot(dx, dz) || 1;
        if (mark !== 'you') {
          // (another person's: their page has them lose it)
          act(ACT.shove, w, slotOf(mark), (dx / l) * 7, (dz / l) * 7, 0);
          setMove(w, 'shove');
          return;
        }
        match.shoved = { vx: (dx / l) * 7, vz: (dz / l) * 7 };
        arena.shake = 0.7;
        stolen('you', w, you);
        setMove(w, 'shove');
        say('Shoved off it!', 'bad');
      } else stolen(mark, w, you);
    } else if (d < 1.4 && !busy(w) && Math.random() < dt * 0.35) setMove(w, 'swipe');
  }
}

/* --- Hard mode (hardMode.ts) ------------------------------------------------------------------ */

/* The two across from you, playing it properly. Going forward they look at what
   there is, several times a second, and take the best of it: the rim if it's
   open, whoever's been left if it isn't, a shot with room to get it off. Going
   back they stay between you and the rim, the other one comes across when you've
   beaten the first, and a dunk's met at the rim. Their legs are no
   quicker than yours at a run, they get tired of nothing, and they can still be shaken,
   screened, shoved, stripped and passed round: that's how you beat them. */
const PRO = {
  /** between one look and the next (s) */
  think: [0.12, 0.24],
  /** how much of anyone else's error their shots keep (and your teammate's: left open, they've to be a threat) */
  aim: 0.62,
  /** and the angle they go up at (rad) */
  arc: 1.18,
  mate: 0.62,
  /** how fast: with the ball, sliding with you, and after a loose one (m/s; you run at 6.6, and 9.6 with turbo) */
  drive: 7.3,
  slide: 7.2,
  run: 7.2,
  /** how long before they're up with your shot (s), and how often they are */
  react: [0.09, 0.2],
  up: 0.85,
  /** how much of a block's chance theirs has on you, and one at the rim's on a dunk */
  block: 0.95,
  stuff: 0.6,
  /** how often they're after the ball in your hands, against how often anyone is */
  hands: 1.8,
} as const;

/** One of the two, and that good */
const pro = (w: Who): boolean => match.hard && w !== 'you' && sideOf(w) === 'them';

/** Whether a pass from (x, z) to (tx, tz) goes near anyone of the other side's */
function passOpen(side: Side, x: number, z: number, tx: number, tz: number, you: YouInput): boolean {
  const dx = tx - x;
  const dz = tz - z;
  const l = Math.hypot(dx, dz) || 1;
  for (const f of side === 'us' ? match.opp : (['you', match.mate!] as Who[])) {
    const [fx, fz] = posOf(f, you);
    const a = ((fx - x) * dx + (fz - z) * dz) / l;
    // (the further along it they are, the longer they've to get across to it; and right by whoever it's for, it's a fight for it)
    if (a > 0.2 && a < l + 0.6 && Math.abs((fx - x) * dz - (fz - z) * dx) / l < 1.05 + 0.1 * Math.min(a, 5)) return false;
  }
  return true;
}

/** With the ball: true if they've done something about it, otherwise they've somewhere to go */
function proPlays(w: Person, you: YouInput, foe: Who | null, foeD: number, d: number): boolean {
  const side = sideOf(w);
  const mate = teammateOf(w) as Person;
  const [mx, mz] = posOf(mate, you);
  const [, mateFoe] = nearestFoe(side, mx, mz, you);
  const mateD = hoopDist(mx, mz);
  const open = passOpen(side, w.x, w.z, mx, mz, you);
  const settled = match.held > 0.35;
  if (match.clear) {
    // out past the arc, by whichever of them's nearer to it
    if (settled && beyondArc(mx, mz) && mateFoe > 1.5 && open) {
      windPass(w, mate, false);
      return true;
    }
    const [a, b] = toLocal(w.x, w.z);
    const ang = Math.atan2(b, Math.max(0.5, a));
    const out = frame.arc + 1.1;
    match.spots.set(w, toWorld(Math.min(Math.cos(ang) * out, frame.depth - 0.8), clamp(Math.sin(ang) * out, -frame.halfW + 0.6, frame.halfW - 0.6)));
    return false;
  }
  const lane = !laneBlocked(side, w.x, w.z, you);
  const h = match.hoop!;
  const guarded = (['you', match.mate!] as Who[]).some((f) => {
    const [fx, fz] = posOf(f, you);
    return Math.hypot(fx - h.x, fz - h.z) < 1.9;
  });
  if (d < 3.5 && (lane || (!guarded && foeD > 0.8))) {
    npcDunk(w);
    return true;
  }
  if (settled && mateD < 3.3 && mateFoe > 1.1 && open) {
    windPass(w, mate, true);
    return true;
  }
  const three = beyondArc(w.x, w.z);
  const range = d < frame.arc + 1.4;
  // the shot, if there's the room for it
  if (settled && range && foeD > (three ? 1.5 : 1.75) && Math.random() < 0.8) {
    windup(w, false);
    return true;
  }
  // somebody's come across to help: whoever they've left
  if (settled && open && mateFoe > Math.max(1.8, foeD + 0.7) && mateD < frame.arc + 1.6 && Math.random() < 0.75) {
    windPass(w, mate, false);
    return true;
  }
  if (d < 2.3 || match.held > 6.5) {
    // (somebody at the rim: a little pull-up over them as often as not)
    if (d < 3 && Math.random() < 0.5) npcDunk(w);
    else windup(w, d < 2.4 && foeD > 1.4);
    return true;
  }
  // at them, and past on whichever side there's more room
  const [a, b] = toLocal(w.x, w.z);
  const [fx, fz] = foe ? posOf(foe, you) : [h.x, h.z];
  const [fa, fb] = toLocal(fx, fz);
  const [oa, ob] = toLocal(...posOf(foe === 'you' ? match.mate! : 'you', you));
  let way = b > fb ? 1 : -1;
  if (Math.abs(b - fb) < 0.35) way = oa < fa ? (ob > fb ? -1 : 1) : Math.random() < 0.5 ? 1 : -1;
  const by = fa < a && Math.abs(fb - b) < 1.6 ? 1.5 * way : 0;
  match.spots.set(w, toWorld(Math.max(0.8, a - 2.6), clamp((by ? fb + by : b * 0.55), -frame.halfW + 0.6, frame.halfW - 0.6)));
  return false;
}

/** Without it, their side's ball: to where they'd be open, or in behind whoever's stopped watching them */
function proMoves(w: Person, dt: number, you: YouInput) {
  const p = w.play!;
  const b = match.ball!;
  const side = sideOf(w);
  const has = match.holder;
  const [bx, bz] = has ? posOf(has, you) : [b.x, b.z];
  const [foe, foeD] = nearestFoe(side, w.x, w.z, you);
  let at = match.spots.get(w);
  if (!at || Math.random() < dt * 2) {
    const mine = hoopDist(w.x, w.z);
    const theirs = foe ? hoopDist(...posOf(foe, you)) : 9;
    if (!match.clear && mine < 6.5 && (theirs > mine - 0.2 || foeD > 2) && !laneBlocked(side, w.x, w.z, you)) at = toWorld(1.3, 0);
    else {
      let best = -Infinity;
      for (const [a, c] of spots()) {
        const [x, z] = toWorld(a, c);
        const [, room] = nearestFoe(side, x, z, you);
        const s = Math.min(room, 3.2) + 0.35 * Math.min(Math.hypot(x - bx, z - bz), 5) - 0.22 * Math.hypot(x - w.x, z - w.z) + (match.clear && !beyondArc(x, z) ? -3 : 0);
        if (s > best) {
          best = s;
          at = [x, z];
        }
      }
    }
    match.spots.set(w, at!);
  }
  p.tx = at![0];
  p.tz = at![1];
  p.speed = PRO.run * 0.92;
  p.face = yawTo(w.x, w.z, b.x, b.z);
  if (!busy(w)) stance(w, 'ready', 0.6);
}

/** Defending: their own man, the rim, and the ball, in whichever order it matters */
function proGuards(w: Person, dt: number, you: YouInput) {
  const p = w.play!;
  const h = match.hoop!;
  const mark = match.marks.get(w) ?? 'you';
  const other = teammateOf(w) as Person;
  const has = match.holder;
  const onBall = mark === has;
  const [mx, mz] = posOf(mark, you);
  const [vx, vz] = velOf(mark, you);
  // (to where they're going, not where they are)
  let [gx, gz] = guardSpot(mark, you, onBall ? (hoopDist(mx, mz) > frame.arc ? 1.15 : 0.9) : 1.5);
  gx += vx * 0.16;
  gz += vz * 0.16;
  p.speed = PRO.slide;
  if (!onBall && has && sideOf(has) === 'us') {
    const [hx, hz] = posOf(has, you);
    const hd = hoopDist(hx, hz);
    const od = hoopDist(other.x, other.z);
    // (past the other one, on the way in, or there's nobody else: across, to be in the way)
    const past = hd < 7 && (od > hd - 0.25 || !free(other) || Math.hypot(other.x - hx, other.z - hz) > 2.4);
    // in front of the rim, on the side it's coming from: right there if it is, and a step toward their
    // own man if it's still a way out (who's left with room for a shot: that's the price of it)
    const k = Math.min(1.35, hd * 0.45) / (hd || 1);
    const own = past ? 0 : hd > 9 ? 0.75 : hd > 6.5 ? 0.42 : 0.2;
    gx = (h.x + (hx - h.x) * k) * (1 - own) + gx * own;
    gz = (h.z + (hz - h.z) * k) * (1 - own) + gz * own;
    p.speed = PRO.run;
  }
  p.tx = gx;
  p.tz = gz;
  p.face = yawTo(w.x, w.z, ...posOf(onBall || !has ? mark : has, you));
  if (!busy(w)) stance(w, 'defend', 2, onBall);
  const near = Math.hypot(you.x - w.x, you.z - w.z);
  // your jumper: up with it, a moment after you
  if (match.jumper && has === 'you') {
    if (match.jumper.t < dt * 1.5) match.leaps.set(w, Math.random() < PRO.up ? rand(PRO.react[0], PRO.react[1]) : Infinity);
    if (match.jumper.t >= (match.leaps.get(w) ?? Infinity) && near < 2 && free(w)) goUp(w);
  }
  // a dunk: to the front of the rim, and up to be there as it comes down
  if (match.dunking) {
    const left = match.dunking.at - match.dunking.t;
    const d = hoopDist(w.x, w.z);
    if (d < 4) {
      const [ux, uz] = outFrom(you.x, you.z);
      p.tx = h.x + ux * 0.75;
      p.tz = h.z + uz * 0.75;
      p.speed = PRO.run;
      if (left < 0.5 && left > 0.2 && d < 1.9 && free(w)) goUp(w);
    }
  }
  if (p.move === 'block' && has === mark && Math.hypot(mx - w.x, mz - w.z) < 2.2) goForBall(w, you, smooth(p.t / CONTEST));
  if (onBall) pokeAt(w, mark, dt, you);
}

function goUp(w: Person) {
  setMove(w, 'block');
  w.vy = 5;
  w.hop = 0.01;
}

function landing(b: Ball): [number, number] {
  if (b.grounded) return [b.x, b.z];
  const floor = floorAt(b.x, b.z).y + 1.3;
  const a = -4.9;
  const c = b.y - floor;
  const disc = b.vy * b.vy - 4 * a * c;
  const t = disc > 0 ? Math.max(0, (-b.vy - Math.sqrt(disc)) / (2 * a)) : 0;
  return [b.x + b.vx * Math.min(t, 1.2), b.z + b.vz * Math.min(t, 1.2)];
}

/** For the tests */
export const hoopsInside = { net: () => net, local: (x: number, z: number) => toLocal(x, z) };
