/* spikeballGame — roundnet on the Cut: two on two round a little
   trampoline net, first to 11 (win by 2, capped at 15), rally scoring.

   The rules are the casual ones. The four stand round the net, partners
   side by side across from the other two. The server slaps the ball down
   onto the net so it bounces up toward the receiver diagonally opposite;
   then the side the ball's come to has up to three touches, partners
   taking turns (nobody touches it twice running), to put it back onto the
   net; once it's bounced off, it's the other side's, and play goes all the
   way round (anyone can be anywhere, except through the net). A side loses
   the point if it lets the ball hit the grass, puts it onto the rim (the
   pocket, where the net meets the rim, is fine: the rim itself isn't),
   onto the net so that it doesn't come back up (it rolls, or lands on the
   net twice), uses a fourth touch, touches it twice running, or misses the
   net altogether. The serve stays with a side while it wins points; when
   it goes over, that side's other player serves. A missed serve gets a
   second try.

   The ball is the game's own (gravity, a little drag, the net's spring,
   the rim's hard edge, the grass), drawn by Ballgames.tsx as one of the
   balls. The net is a disc that throws a ball coming down onto it back up
   with three quarters of its speed, and on outward much as it came in: a
   ball hit steeply from above the net comes off high and short, one hit
   from the side at a shallower angle comes off low, fast and long; a ball
   hit with a cut on it (the aim, left or right) kicks off sideways. The
   rim is a hoop of tube round the edge: off that it clacks away anywhere.

   You (the LawnYou Ballgames.tsx passes in) have one main button that does
   the right touch for the moment: on your side's first or second touch it
   pops the ball up to your mate, soft and high, to come down in front of
   them by the net; on the third (or with the ball right over the net and
   low) it's a smash down onto the net, aimed with the keys: left and
   right put a cut on it so it kicks away from them, forward hits it harder
   and back is a soft dink that dies just past the net. The second button
   smashes on any touch. To serve: the button once to toss the ball up,
   again as it falls, about chest high, to slap it down (later or earlier
   is weaker and less true, and may catch the rim). A press up to a third
   of a second early still counts: it waits for the ball to come to you,
   and how well it's struck depends on where the ball was when you hit it
   (at full stretch, or down by your feet, it's weaker and wilder), so a
   button mashed any old time loses most points and a timed one wins them.
   When the ball's yours you're run to it (arena.steer: the keys aim
   then, and don't move you), so what's left to you is the timing and the
   aim. Pressed just as it reaches you, the touch is Perfect (the HUD
   flashes how it was timed): a smash as hard as anyone's on the lawn, that
   they mostly can't get to. Good is a little less. Early (or pressed over
   and over) and late are mistimed: a smash comes off the middle of the net
   as a gift for them to dig, and a pop goes up anyhow for your mate to
   chase. Your reach is generous (a big step to either side, from the
   grass to above your head, more in a jump), and pressing for a low ball
   just out of it throws you at it in a dive (a weak touch, but up); a
   first touch you pressed nothing for is scrambled up just before it
   lands, poorly; a ring on the grass shows where every ball's coming down
   and whose it is, and you turn to face it as it comes.

   Your mate always plays the touch that sets you up when yours is the
   next (a high soft ball a metre from the net in front of you), and
   smashes on the third. The other two read the bounce, run to where it'll
   come down, take turns and smash on the third; they don't always get
   there (they react a beat late, and a hard ball aimed away from them is
   often too far), so a decent player wins more often than not.

   The four are crowd people (crowdSim.ts), moved here like people: they
   speed up and pull up rather than starting and stopping dead, dive for a
   ball they can't get to on their feet (and are down on the grass a beat
   after), and spread out round the net to defend. When you're not playing
   they play each other (they sleep when you're far off); when you join,
   the one nearest you steps off to watch from beside the lawn and cheers
   your side's points, and you take their place.

   Between points nothing jumps: the dead ball rolls on till the nearest of
   them jogs over and picks it up, and it's tossed across to the server
   (into your hands if it's you); everyone walks back to their spot, you
   too (spike.pull walks you, unless you steer yourself), and only if
   you've wandered right off is your spot handed to Ballgames as placeYou,
   a jump the camera cuts with. The camera, your speeds and your arms go
   out through arena.ts; joining, the camera starts behind you as you came
   and swings round to the net.

   With other people on campus in it (spikeNet.ts), each of you plays your
   own part on your own page, and is one of the four on everyone else's. */

import { Act, people, SHIRTS, type Person } from './crowdSim';
import { groundAt } from './world';
import { balls, flyBall, gripBall, gripFlat, makeBall, quirk, rollBall, spinAlong, stillBall, turnBall, type Ball } from './ballPhysics';
import { free, LIFE_T, player, setMove, yawTo, type Move } from './fieldPlay';
import { beatHard, isHard } from './hardMode';
import { LAWN_END, LAWN_LEAD, SPIKE_HIT } from './lawnMoves';
import { arena, leaveArena, setPose, type ArenaPose } from './arena';
import { claimArea, releaseArea } from './keepOff';
import { sfx } from './sfx';
import { followThrough, inPalm, strikeWeight, struck, touch as reachFor, type TouchKind } from './contact';
import { lawnCourts, SPIKE, type LawnCourt } from './lawn';
import { isSeat, within } from './duelProtocol';
import type { Net } from './together';

/** You, as the lawn games see you */
export type LawnYou = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** feet above the ground here (0 on the ground); in the air */
  up: number;
  airborne: boolean;
  facing: number;
  /** just pressed this frame: the main button (Space is jump; F, a left click or the touch Hit button are `hit`), and the second (Q, a right click, the touch Set/Smash button) */
  hit: boolean;
  alt: boolean;
  /** held: the main button still down (for a charge, if you want one) */
  hitHeld: boolean;
  /** the direction held, relative to the camera (−1…1): right, and forward (toward the net) */
  aimX: number;
  aimY: number;
};

/* --- Sizes, speeds, reach ------------------------------------------------------------------ */

/** first to 11, win by 2, but the first to 15 wins whatever */
export const SPIKE_TO = 11;
const CAP = 15;
const G = 9.81;
/** the air, a little: of the speed lost per second */
const DRAG = 0.05;
/** the ball's radius (ballPhysics.ts's spikeball) */
const R = 0.05;
/** How much bigger the ball's drawn than it is (Ballgames.tsx), for a hand round it */
const SHOWN = 1.4;
/** the net's springy part, out to just inside the rim; the rim's tube */
const NET_R = SPIKE.rim - 0.04;
const TUBE = 0.02;
/** how much of a ball's speed down onto the net comes back up (less in
    the pocket by the rim, which throws it out flatter instead) */
const SPRING = 0.78;
const POCKET_SPRING = 0.6;
const POCKET = 0.09;
/** how much of a ball's speed across the net lets through (and at most, m/s) */
const THROW = 0.72;
const THROW_MAX = 6.2;
/** How good the NPCs are. `smash`: how hard they hit (m/s, soft to hard). `cut`: how far they
    can turn a smash away from you (radians). `dig`: their chance of getting to a ball that's come
    off the net, as base + per × (seconds they've got to spare) − per metre they had to run beyond
    the first 0.6 m (so a ball put in the gap between them is the one that wins points). `mateDig`
    is the same for your mate, base + per × spare. `err`: how far off the
    spot an NPC's smash goes, at the least and the most (the size of the random miss, before stretch). The numbers were
    set (the tests measure them) so that, run to the ball as you are, a bot that times its presses and aims away from
    them wins nearly every game (about two points in three), a careless one that presses any time near the ball and
    aims anywhere about two in five (half the points), and one that mashes the buttons none (a point in six or so,
    mostly their own mistakes). */
export const AI = { smash: [11.5, 13.6], cut: 1.6, dig: [1.3, 0.6, 0.45], mateDig: [0.55, 0.7], err: [0.09, 0.18] };
/** and the two across from you in hard mode (hardMode.ts): they see it sooner, hit it harder and put it where nobody is,
    and get to most of what isn't hit well. `reads`: how long before they're off after one (s); `sure`: how much of
    their chance they keep of one you've timed right; `dink`: how often they drop one short, when you're both back for it */
const PRO = { smash: [12.4, 14.5], cut: 1.6, dig: [1.4, 0.6, 0.36], err: [0.05, 0.12], reads: [0.15, 0.27], sure: 0.74, dink: 0.3, serve: [0.8, 1] };
/** how hard everyone's serves are (m/s), mistimed to perfect */
export const SERVE = [6.8, 8.4];
/** the cut your aim puts on a smash, held all the way left or right (radians it turns off the net) */
const CUT = 1.0;
/** a dink's speed: just onto the net, to die short of the other side */
const DINK = 5;
/** how fast a smash comes down onto the net at the least (m/s) */
const STEEP = 3.6;
/** a ball coming up off the net slower than this has rolled off it */
const ROLLED = 1.4;
/** a ball coming down onto the grass slower than this is rolling along it */
const ROLLING = 0.3;
/** nobody comes nearer the middle than this (the rim and a stride) */
export const CLEAR = SPIKE.rim + 0.4;
/** where the server, the receiver and the other two stand to start a point */
const SERVE_R = 2.3;
const RECEIVE_R = 2.7;
const HOME_R = 2.5;
/** your reach: out to the side, and from the grass up (more in a jump) */
export const REACH = 1.4;
const LOW = 0.05;
const HIGH = 2.0;
const JUMP_REACH = 0.8;
/** a press for a low ball just out of reach throws you at it: this much further (a weak touch, but up) */
const DIVE_YOU = 0.8;
/** a press this early still counts as the ball comes in */
export const BUFFER = 0.35;
/** a press this near the touch is right on time (seconds): perfect, then good */
const PERFECT = 0.08;
const GOOD = 0.16;
/** presses closer together than this are mashing, not timing */
const MASH = 0.5;
/** a first touch you didn't press for is played for you inside this */
const AUTO = 0.7;
/** a press within this of your own touch is the same press, not a second touch */
const SAME_PRESS = 0.4;
/** their reach (they run to where it'll be, so they needn't stretch), and speeds */
const NPC_REACH = 0.95;
const NPC_RUN = 5.1;
const MATE_RUN = 5.5;
/** how quickly they get going and pull up (m/s²): a quick first step, a
    few strides to stop; and a dive's reach on top of theirs, and how long
    they're down after one */
const ACCEL = 15;
const BRAKE = 11;
const DIVE_REACH = 0.55;
const DIVE_DOWN = 0.75;
/** your speeds in a game: running, sprinting, and your jump (m/s up) */
const RUN = 5.8;
const SPRINT = 7.5;
const JUMP = 5.5;
/** how far you can wander from the net (past it, you're walked back at most BACK a frame), and
    how close to the lawn you need to be to join */
const ROAM = SPIKE.room + 2.5;
const BACK = 0.08;
const JOIN = SPIKE.room + 8;
/** where the four start a point, in turns off the set's length: partners
    0 and 1 side by side, 2 and 3 across; each serves to the one opposite */
const BASE = [-0.75 * Math.PI, 0.75 * Math.PI, 0.25 * Math.PI, -0.25 * Math.PI];
/** the camera: how high, how far back from you */
/** the camera: up and back from you, and a little to your right, so you look over your shoulder at the net (straight behind, you'd hide it) */
export const CAM = { high: 3.8, back: 4.5, side: 1.1, fov: 54, fovTall: 66 };
/** how far round the net you can go before the camera comes round after you (radians) */
const CAM_SLACK = 0.55;
/** how fast the camera's look can move about, at most (m/s) */
const LOOK = 9;
/** and the camera itself (m/s): your run (or a dive) and its swing round you, added, trimmed to this */
const CAM_RUN = 15;

const NAMES = ['Ines', 'Bram', 'Yuki', 'Tomas', 'Freya', 'Arjun', 'Leila', 'Otto', 'Mira', 'Caspar', 'Noor', 'Felix', 'Sana', 'Jonah', 'Priya', 'Dev'];
/** the two sides' shirts: yours (the near pair when you join), theirs */
const KIT = [SHIRTS.indexOf('#d6793b'), SHIRTS.indexOf('#3d6b6b')];

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
/** a normal spread (mean 0, deviation 1), near enough */
const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.732;
const teamOf = (k: number) => k >> 1;

/* --- The state ----------------------------------------------------------------------------- */

type Who = 'you' | 'mate' | 'them';
type Tone = 'good' | 'bad' | 'info';

/** The ball in the air: where, how fast, and the cut on it (radians its
    path turns, to the right, when it comes off the net) */
type Fly = { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number };

/** Who's going for the ball, where they'll meet it (the ball's path at a
    good height, `t` seconds off) and whether they'll get there */
type Plan = {
  k: number;
  x: number;
  z: number;
  h: number;
  t: number;
  T: number;
  get: boolean;
  /** seconds before they start moving; a misjudged spot (off by ox, oz) */
  react: number;
  ox: number;
  oz: number;
  lunged: boolean;
  /** (an NPC's mind made up ahead: which touch it'll be, smash or pop, 0 … 1) */
  roll: number;
};

export const spike = {
  on: false,
  version: 0,
  phase: 'serve' as 'serve' | 'rally' | 'point' | 'over',
  score: { us: 0, them: 0 },
  to: SPIKE_TO,
  serving: 'them' as Who,
  /** touches used by the side that has the ball, and which side that is */
  touches: 0,
  side: 'them' as 'us' | 'them',
  banner: null as { id: number; text: string; tone: Tone } | null,
  winner: null as 'us' | 'them' | null,
  /** the two across from you know what they're doing (hardMode.ts), and that's you having beaten them (for the first time?) */
  hard: false,
  beat: null as 'first' | 'again' | null,
  /** with other people in it (spikeNet.ts) */
  together: false,
  mate: '',
  them: '',
  placeYou: null as { x: number; z: number } | null,
  /** where the ball will come down and who's to play it: drawn as a ring on the grass that tightens as it comes */
  cue: null as { x: number; z: number; y: number; t: number; T: number; who: Who } | null,
  /** how your last touch was timed, for a moment (the HUD flashes it): its id changes each touch */
  timing: null as { id: number; text: string; tone: Tone } | null,
  /** a short line of what to press right now, for a keyboard and for a phone */
  prompt: '',
  touchPrompt: '',
  /** a gentle pull toward your ring when it's yours (Ballgames adds it to your velocity) */
  pull: { vx: 0, vz: 0 },
  ball: null as Ball | null,
  /** the serve that's coming is a second one (the first missed) */
  second: false,
  /** how far the net's pushed down just now (metres), springing back: LawnProps sinks it by this */
  dip: 0,
};

/** Counts the tests read: touches, points, rim hits, faults by kind */
export const spikeStats = { touches: 0, points: 0, rims: 0, nets: 0, faults: {} as Record<string, number>, log: [] as string[], timing: { perfect: 0, good: 0, early: 0, late: 0 } };

const g = {
  court: null as LawnCourt | null,
  cx: 0,
  cz: 0,
  gy: 0,
  /** the set's length as an angle, and how far round the starting spots are turned (to where you joined) */
  base: 0,
  turn: 0,
  /** the four players; slot 0 stands out to watch while you play in it */
  npc: [] as Person[],
  names: ['', '', '', ''],
  fly: null as Fly | null,
  /** whose ball (0: the side you join, 1: theirs), its touches, who touched last */
  side: 0,
  touches: 0,
  last: -1,
  /** the side that last put it onto the net, and net contacts since the last touch */
  shotBy: 0,
  netHits: 0,
  /** the last touch was a smash or a serve: on its way to the net */
  toNet: false,
  server: 2,
  /** who serves for each side when the serve comes over */
  next: [0, 3],
  /** the serve's in play (till the other side touches it); a missed serve already */
  serveLive: false,
  faults: 0,
  again: false,
  score: [0, 0],
  winner: -1,
  t: 0,
  toss: null as { h: number; vh: number; t: number } | null,
  tossAt: null as [number, number] | null,
  plan: null as Plan | null,
  /** your press waiting for the ball (alt: the second button), and since your last touch */
  pending: null as { alt: boolean; t: number; mashed: boolean } | null,
  /** a clock that only goes on (seconds), and when on it you last pressed */
  now: 0,
  pressAt: -10,
  /** who smashed it last (for the log), and how well, if it was you (−1: not yours) */
  smashBy: -1,
  smashQ: -1,
  /** how well your last pop was struck (−1: the last pop wasn't yours) */
  popQ: -1,
  /** how your touch now being played was timed */
  timing: 'good' as 'perfect' | 'good' | 'early' | 'late',
  sinceYou: 9,
  poseT: 0,
  faceT: 0,
  face: 0,
  /** the camera: its angle round the net, eased; where it looks */
  camA: 0,
  camSet: false,
  lx: 0,
  ly: 0,
  lz: 0,
  you: { x: 0, z: 0, y: 0 },
  /** the way your body faced last frame (the camera starts behind it when you join) */
  facing: 0,
  /** you're not playing and far off: the game sleeps */
  check: 0,
  /** each player's velocity over the grass (they speed up and slow down: nobody turns on a
      sixpence); seconds left of a dive (in the air, then down on the grass), and its reach */
  vx: [0, 0, 0, 0],
  vz: [0, 0, 0, 0],
  dive: [0, 0, 0, 0],
  /** the ball going back to the server between points: rolling loose till someone gets to it,
      in their hands, or tossed across (its path eased from where it was to the hands it's going
      to, so it never jumps). Null when it's in the server's hands, or in play. */
  hand: null as Hand | null,
  /** how fast the net's giving (m/s, down): spike.dip springs with it */
  dipV: 0,
  /** your dive: seconds of it left, and which way (you're flung that way, spike.pull) */
  lunge: 0,
  /** the touch your arms are getting ready for (held just short of it till the ball's there), or null */
  ant: null as null | 'bump' | 'set' | 'slap' | 'spike',
  lungeX: 0,
  lungeZ: 0,
};

/** The ball between points: rolling loose (`k` to fetch it, once chosen), picked up by slot `k`
    (eased from where it was, x0…, to their hands), or tossed by them to the server; `t` seconds
    into this stage, `T` how long a toss takes, `h` how high it goes over the line */
type Hand = {
  stage: 'loose' | 'held' | 'toss';
  k: number;
  t: number;
  T: number;
  x0: number;
  y0: number;
  z0: number;
  h: number;
  to: number;
  /** (picked up off the grass: when it came up into the hand) */
  up?: number;
};

const listeners = new Set<() => void>();
export function subscribeSpike(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
export const spikeVersion = () => spike.version;
function changed() {
  spike.version++;
  listeners.forEach((f) => f());
}
let bannerId = 0;
let timingId = 0;
/** Flash how that touch of yours was timed (and remember it for the smash it makes) */
function timed(how: 'perfect' | 'good' | 'early' | 'late') {
  g.timing = how;
  spikeStats.timing[how]++;
  spike.timing = {
    id: ++timingId,
    text: how === 'perfect' ? 'Perfect!' : how === 'good' ? 'Good' : how === 'early' ? 'Early' : 'Late',
    tone: how === 'perfect' || how === 'good' ? 'good' : 'bad',
  };
  changed();
}

function say(text: string, tone: Tone = 'info') {
  if (!spike.on) return;
  spike.banner = { text, tone, id: ++bannerId };
  changed();
}

/** Whether you're the one in slot k (it's slot 0, while you play) */
const isYou = (k: number) => spike.on && k === 0;
const whoOf = (k: number): Who => (teamOf(k) === 1 ? 'them' : k === 0 && spike.on ? 'you' : 'mate');

/** and which way from the net that is (with other people, everyone's in the same places on every page) */
const spotOf = (k: number) => (net ? g.base + BASE[known(k)] : g.base + BASE[k] + g.turn);
/** Where slot k stands to start a point, r metres out */
function home(k: number, r: number): [number, number] {
  const a = spotOf(k);
  return [g.cx + Math.cos(a) * r, g.cz + Math.sin(a) * r];
}
/** Where slot k is now */
function posOf(k: number): [number, number] {
  if (isYou(k)) return [g.you.x, g.you.z];
  const w = g.npc[k];
  return [w.x, w.z];
}
/** Their feet's height (the grass under them) */
function feetOf(k: number): number {
  if (isYou(k)) return g.you.y;
  return g.npc[k].y;
}

/** Where the four players stand right now, with their team (0 = yours, 1 = theirs). The tests
    use it to aim away from the far pair, and a minimap could use it to draw them. */
export function spikePlayers(): { x: number; z: number; team: number }[] {
  if (!g.court || g.npc.length < 4) return [];
  return [0, 1, 2, 3].map((k) => {
    const [x, z] = posOf(k);
    return { x, z, team: k < 2 ? 0 : 1 };
  });
}

/* --- Joining, starting, leaving -------------------------------------------------------------- */

/** Close enough to the spikeball set to join in (walking, within ~8 m of where it's played) */
export function spikeNear(x: number, z: number): boolean {
  const c = lawnCourts().spike;
  if (!c || spike.on || g.npc.length < 4) return false;
  return Math.hypot(x - c.x, z - c.z) < JOIN;
}

/** Put the four players out round the net, playing each other (after
    fieldPlay's joinGames, which empties people and the games' balls) */
export function joinSpike() {
  if (spike.on) endSpike();
  const c = lawnCourts().spike;
  g.court = c;
  g.npc = [];
  if (spike.ball) {
    const i = balls.indexOf(spike.ball);
    if (i >= 0) balls.splice(i, 1);
  }
  spike.ball = null;
  if (!c) return;
  g.cx = c.x;
  g.cz = c.z;
  g.gy = groundAt(c.x, c.z);
  g.base = Math.atan2(c.uz, c.ux);
  g.turn = 0;
  const names = [...NAMES].sort(() => Math.random() - 0.5);
  for (let k = 0; k < 4; k++) {
    const [x, z] = home(k, HOME_R);
    const w = player(x, z, yawTo(x, z, g.cx, g.cz));
    w.look.shirt = KIT[teamOf(k)];
    w.look.sleeves = false;
    w.look.shorts = true;
    w.look.pack = -1;
    g.npc.push(w);
    g.names[k] = names[k];
  }
  g.vx.fill(0);
  g.vz.fill(0);
  g.dive.fill(0);
  g.hand = null;
  g.fly = null;
  newMatch(2);
  // (in the first server's hands)
  const [bx, by, bz] = handOf(2);
  const ball = makeBall('spike', bx, by, bz, false);
  ball.held = 'script';
  balls.push(ball);
  spike.ball = ball;
  enterServe();
}

/** Slots a and b change places (who's who, and how they're moving) */
function swapSlots(a: number, b: number) {
  const sw = <T>(xs: T[]) => ([xs[a], xs[b]] = [xs[b], xs[a]]);
  sw(g.npc);
  sw(g.names);
  sw(g.vx);
  sw(g.vz);
  sw(g.dive);
}

/** You join: the nearest of them steps off to watch, you take their place,
    with their partner as your mate against the other two */
export function startSpike(x: number, z: number) {
  if (spike.on || !g.court || g.npc.length < 4) return;
  // the nearest player goes to slot 0 (their side, with them, becomes yours)
  let near = 0;
  let nd = Infinity;
  g.npc.forEach((w, k) => {
    const d = Math.hypot(w.x - x, w.z - z);
    if (d < nd) {
      nd = d;
      near = k;
    }
  });
  // (the ball's way back to the server starts again, with everyone where they are now)
  g.hand = null;
  if (teamOf(near) === 1) {
    swapSlots(0, 2);
    swapSlots(1, 3);
    near -= 2;
  }
  if (near === 1) swapSlots(0, 1);
  g.npc.forEach((w, k) => (w.look.shirt = KIT[teamOf(k)]));
  // the starting spots turned so that yours is where you came from
  const a = Math.hypot(x - g.cx, z - g.cz) > 0.5 ? Math.atan2(z - g.cz, x - g.cx) : g.base + BASE[0];
  g.turn = wrap(a - g.base - BASE[0]);
  spike.on = true;
  // the net and the grass round it, while you play: everyone else keeps off
  // (the one who stepped off watches from past its edge)
  claimArea('spike', { x: g.cx, z: g.cz, ux: 1, uz: 0, hu: SPIKE.room, hv: SPIKE.room, round: true }, () => g.npc.slice(1));
  spike.mate = g.names[1];
  spike.them = `${g.names[2]} & ${g.names[3]}`;
  arena.on = true;
  // (no cut: the view swings round from where you were looking to the game's)
  arena.racket = false;
  arena.run = RUN;
  arena.sprint = SPRINT;
  arena.jump = JUMP;
  arena.cam.fov = CAM.fov;
  g.you = { x, z, y: groundAt(x, z) };
  g.pending = null;
  g.sinceYou = 9;
  g.lunge = 0;
  setMove(g.npc[0], 'none');
  // they serve first, to you (you're opposite their first server); you walk in to your spot
  newMatch(2);
  enterServe(false);
  // the camera starts behind you as you came, looking the way you were (about where the
  // ordinary camera was: the cut to it is slight), and swings round to the net from there
  const f = g.facing;
  g.camA = Math.atan2(Math.cos(f), Math.sin(f));
  g.camSet = true;
  placeCamera(0, { x, z, y: g.you.y, up: 0 });
  g.lx = arena.cam.lx = x - Math.sin(f) * 6;
  g.lz = arena.cam.lz = z - Math.cos(f) * 6;
  g.ly = arena.cam.ly = g.you.y + 1.2;
  say(`Spikeball · first to ${SPIKE_TO}`, 'info');
}

/** Leave: the one watching comes back in and the four carry on */
export function endSpike() {
  if (!spike.on) return;
  spike.on = false;
  releaseArea('spike');
  leaveArena();
  if (net) {
    net = null;
    spike.together = false;
    g.names = computers;
    for (const w of g.npc) w.look.pack = -1;
    if (spike.ball) spike.ball.shift = undefined;
    g.toss = null;
  }
  spike.banner = null;
  spike.cue = null;
  spike.placeYou = null;
  spike.pull = { vx: 0, vz: 0 };
  spike.prompt = spike.touchPrompt = '';
  g.pending = null;
  // (the ball on its way to you goes to whoever serves now, from where it is; in your hands, it
  // drops where it is: the one who took your place is off beside the lawn)
  const h = g.hand;
  if (h?.stage === 'toss') h.to = -1;
  else if (h?.stage === 'held' && h.k === 0) g.hand = null;
  newMatch(Math.random() < 0.5 ? 0 : 2);
  if (g.npc.length === 4) enterServe();
  changed();
}

export function rematchSpike() {
  if (!spike.on || net) return;
  newMatch(2);
  enterServe();
  say('New game', 'info');
}

function newMatch(server: number) {
  // (as you've asked for it; with other people, everyone's the same)
  spike.hard = spike.on && !net && isHard('spike');
  spike.beat = null;
  g.score = [0, 0];
  g.winner = -1;
  g.server = server;
  // (each side's next to serve: the server's partner, and whoever's across from the server)
  g.next[teamOf(server)] = server ^ 1;
  g.next[1 - teamOf(server)] = server ^ 2;
  g.faults = 0;
  spike.winner = null;
  syncScore();
}

function syncScore() {
  spike.score = { us: g.score[0], them: g.score[1] };
  spike.serving = whoOf(g.server);
  spike.touches = g.touches;
  spike.side = g.side === 0 ? 'us' : 'them';
}

/** Everyone to their spots for the next serve; the ball on its way back to the server (rolled
    after, picked up, tossed over: it's never just there) */
function enterServe(place = true) {
  spike.phase = 'serve';
  g.t = 0;
  g.toss = null;
  g.tossAt = null;
  g.plan = null;
  g.side = teamOf(g.server);
  g.touches = 0;
  g.last = -1;
  g.netHits = 0;
  g.toNet = false;
  g.serveLive = false;
  g.pending = null;
  spike.cue = null;
  spike.second = g.faults > 0;
  if (net) {
    Object.assign(N, { n: 0, dead: null, owed: 0 });
    if (net.runs) sayState(false);
  }
  takeBack();
  if (spike.on && place) {
    // a long way off (you wandered off across the lawn), you're put there and the camera cuts
    // with you; anywhere near, you're walked back (spike.pull) and the camera follows
    const [x, z] = home(0, startR(0));
    if (Math.hypot(x - g.you.x, z - g.you.z) > FAR) {
      spike.placeYou = { x, z };
      g.you.x = x;
      g.you.z = z;
    }
  }
  syncScore();
  changed();
}

/** Further than this from your spot when a point starts, and you're put there */
const FAR = 7;

/** The ball back to the server, from wherever it is: if it's loose, it rolls on till someone
    goes and gets it; if it's in someone's hands, it's eased into theirs (or tossed over); if it's
    in nobody's (you had it, and you've gone), it drops, and someone fetches it */
function takeBack() {
  const b = spike.ball;
  if (g.hand || !b) return;
  // (with other people, nobody's sent to fetch it: it's dropped, if it was in a hand)
  if (net) g.fly ??= { x: b.x, y: b.y, z: b.z, vx: 0, vy: 0, vz: 0, spin: 0 };
  if (g.fly) {
    g.hand = { stage: 'loose', k: -1, t: 0, T: 0, x0: b.x, y0: b.y, z0: b.z, h: 0, to: -1 };
    return;
  }
  let near = -1;
  let nd = 1.2;
  for (let k = 0; k < 4; k++) {
    if (isYou(k)) continue;
    const w = g.npc[k];
    const d = Math.hypot(b.x - w.x, b.z - w.z);
    if (d < nd && Math.abs(b.y - w.y - 1) < 1.5) {
      nd = d;
      near = k;
    }
  }
  if (near >= 0) {
    g.hand = { stage: 'held', k: near, t: 0, T: 0, x0: b.x, y0: b.y, z0: b.z, h: 0, to: -1 };
    return;
  }
  g.fly = { x: b.x, y: b.y, z: b.z, vx: 0, vy: 0, vz: 0, spin: 0 };
  g.hand = { stage: 'loose', k: -1, t: 0, T: 0, x0: b.x, y0: b.y, z0: b.z, h: 0, to: -1 };
}

/** Where slot k holds the ball, to serve or to carry it: in front, a little to one side, waist
    high (written into HAND, kept, not made anew each frame) */
const HAND: [number, number, number] = [0, 0, 0];
function handOf(k: number): [number, number, number] {
  if (isYou(k)) {
    const fx = -Math.sin(arena.yaw);
    const fz = -Math.cos(arena.yaw);
    HAND[0] = g.you.x + fx * 0.3 + fz * 0.2;
    HAND[1] = g.you.y + 0.95;
    HAND[2] = g.you.z + fz * 0.3 - fx * 0.2;
  } else {
    const w = g.npc[k];
    const fx = Math.sin(w.yaw);
    const fz = Math.cos(w.yaw);
    HAND[0] = w.x + fx * 0.3 - fz * 0.2;
    HAND[1] = w.y + 0.95;
    HAND[2] = w.z + fz * 0.3 + fx * 0.2;
  }
  return HAND;
}

/** Fetching the ball: slot k, jogging over to it (the rest walk to their spots) */
const fetching = (k: number) => !!g.hand && g.hand.k === k && (g.hand.stage === 'loose' || (g.hand.stage === 'held' && g.hand.up === undefined));

/** Who goes for a loose ball: whoever of them is nearest it (the server, if they're about as near) */
function fetcher(): number {
  const b = spike.ball!;
  let best = -1;
  let bd = Infinity;
  for (let k = 0; k < 4; k++) {
    if (isYou(k)) continue;
    const w = g.npc[k];
    const d = Math.hypot(b.x - w.x, b.z - w.z) - (k === g.server ? 1 : 0);
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** The ball on its way back to the server, a frame on */
function stepHand(dt: number) {
  const h = g.hand;
  const b = spike.ball;
  if (!h || !b) return;
  h.t += dt;
  b.held = 'script';
  if (h.stage === 'loose') {
    // (with other people: it rolls a moment, and it's sent back from there)
    if (net) {
      if (h.t < ROLLS) return;
      g.fly = null;
      tossTo(h, b);
      return;
    }
    // (its own flight moves it: stepBall) a beat to watch it go, then someone jogs over
    if (h.k < 0) {
      if (h.t < 0.45) return;
      h.k = fetcher();
      h.t = 0;
      if (h.k < 0) return;
    }
    const w = g.npc[h.k];
    walk(h.k, b.x, b.z, h.t > 1.5 ? 4.2 : 3.4, dt);
    w.play!.face = yawTo(w.x, w.z, b.x, b.z);
    const d = Math.hypot(b.x - w.x, b.z - w.z);
    // a long chase that never gets there: someone's sent it back anyway, from where it is (not
    // snatched into the hands of one who's metres off)
    if (h.t > 9 && d >= NPC_REACH) {
      g.fly = null;
      tossTo(h, b);
      return;
    }
    // picked up off the grass, or caught on its way down
    if ((d < NPC_REACH && b.y - w.y < 1.7) || h.t > 9) {
      g.fly = null;
      setMove(w, b.y - w.y < 0.5 ? 'pickup' : 'catch');
      h.stage = 'held';
      h.t = 0;
      h.up = undefined;
      h.x0 = b.x;
      h.y0 = b.y;
      h.z0 = b.z;
    }
    return;
  }
  if (h.stage === 'held') {
    const npc = isYou(h.k) ? null : g.npc[h.k];
    // picked up off the grass: a step to it and a bend down, the hand to
    // it where it lies; only then does it come up, in the hand
    // (one lying in under the net's frame is just taken out from under it)
    if (h.up === undefined && Math.hypot(h.x0 - g.cx, h.z0 - g.cz) < SPIKE.rim + 0.15) h.up = h.t;
    if (npc && h.y0 - npc.y < 0.5 && h.up === undefined) {
      const p = npc.play!;
      b.x = h.x0;
      b.y = h.y0;
      b.z = h.z0;
      // (a step or two up to it first, if it's not at their feet)
      const dx = h.x0 - npc.x;
      const dz = h.z0 - npc.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 0.55 && h.t < 2) {
        walk(h.k, h.x0 - (dx / d) * 0.42, h.z0 - (dz / d) * 0.42, 2.4, dt);
        npc.play!.face = yawTo(npc.x, npc.z, h.x0, h.z0);
        if (p.move === 'pickup' && p.t < LIFE_T.grab * 0.6) setMove(npc, 'none');
        return;
      }
      if (p.move !== 'pickup') setMove(npc, 'pickup');
      reachFor(npc, 'hold', b.x, b.y, b.z, R * SHOWN, -1, strikeWeight(p.t - LIFE_T.grab, 0.35));
      // got it: in the hand (or, past a moment, taken however it's lying)
      // (scooped into the palm from as far as a hand's width or two off it)
      // (off screen, nobody's hand to wait for: taken as the bend gets there)
      const seen = inPalm(npc, -1, R * SHOWN, HAND);
      const inHand = !seen || Math.hypot(HAND[0] - b.x, HAND[1] - b.y, HAND[2] - b.z) < 0.35;
      if ((p.move === 'pickup' && p.t >= LIFE_T.grab && inHand) || h.t > 2.6) h.up = h.t;
      return;
    }
    const bend = h.up ?? 0;
    // into their hands (in the palm of the hand as it's drawn, if it is:
    // it's carried there, not floated beside them)
    const at = npc && inPalm(npc, -1, R * SHOWN, HAND) ? HAND : handOf(h.k);
    // (quick from the palm it's in; at no more than a walking pace from further)
    const u = ease((h.t - bend) / Math.max(bend ? 0.08 : 0.3, Math.hypot(at[0] - h.x0, at[1] - h.y0, at[2] - h.z0) / (bend ? 4 : 2.5)));
    b.x = h.x0 + (at[0] - h.x0) * u;
    b.y = h.y0 + (at[1] - h.y0) * u;
    b.z = h.z0 + (at[2] - h.z0) * u;
    offRim(b);
    if (npc) reachFor(npc, 'hold', b.x, b.y, b.z, R * SHOWN, -1);
    if (h.k === g.server) {
      if (u >= 1 && spike.phase === 'serve') handed();
      return;
    }
    if (h.t < bend + 0.5) return;
    // and an underhand toss across to the server
    tossTo(h, b);
    const w = g.npc[h.k];
    setMove(w, 'underhand');
    w.play!.face = yawTo(w.x, w.z, HAND[0], HAND[2]);
    return;
  }
  // (the server's changed, a new game: from where it is now, to them)
  if (h.to !== g.server) tossTo(h, b);
  // across, in an arc, to the server's hands (wherever they've got to by now)
  const at = handOf(g.server);
  const u = Math.min(1, h.t / h.T);
  b.x = h.x0 + (at[0] - h.x0) * u;
  b.y = h.y0 + (at[1] - h.y0) * u + h.h * 4 * u * (1 - u);
  b.z = h.z0 + (at[2] - h.z0) * u;
  offRim(b);
  // the server's hands out to take it
  if (!isYou(g.server) && u > 0.45) reachFor(g.npc[g.server], 'catch', b.x, b.y, b.z, R * SHOWN, 0, strikeWeight(-(1 - u) * h.T, 0.3));
  if (u >= 1) {
    if (isYou(g.server)) {
      setPose('catch');
      g.poseT = 0;
    } else setMove(g.npc[g.server], 'catch');
    // (caught: theirs to hold till the serve's on)
    h.stage = 'held';
    h.k = g.server;
    h.t = 1;
    h.up = 0;
    // (in their hands now: carried from there)
    h.x0 = b.x;
    h.y0 = b.y;
    h.z0 = b.z;
    if (spike.phase === 'serve') handed();
  }
}

/** A carried ball kept off the rim: picked up from beside the frame, the straight way up into
    their hands can cut through the tube, so it goes round it, out past it at that height */
function offRim(b: Ball) {
  const dx = b.x - g.cx;
  const dz = b.z - g.cz;
  const d = Math.hypot(dx, dz);
  const ry = b.y - (g.gy + SPIKE.high);
  const c = TUBE + R + 0.002;
  if (d < 1e-6 || Math.abs(ry) >= c) return;
  const out = SPIKE.rim + Math.sqrt(c * c - ry * ry);
  if (d >= out || d < SPIKE.rim - c) return;
  b.x = g.cx + (dx / d) * out;
  b.z = g.cz + (dz / d) * out;
}

/** An underhand toss from where the ball is to the server's hands (HAND, after) */
function tossTo(h: Hand, b: Ball) {
  const to = handOf(g.server);
  const d = Math.hypot(to[0] - b.x, to[2] - b.z);
  h.stage = 'toss';
  h.to = g.server;
  h.t = 0;
  h.T = 0.45 + 0.07 * d;
  h.h = 0.35 + 0.1 * d;
  h.x0 = b.x;
  h.y0 = b.y;
  h.z0 = b.z;
  spinAlong(b, to[0] - b.x, to[2] - b.z, SPIN_TOSS);
}

/** The server's got the ball: the serve can start (after a moment to settle) */
function handed() {
  g.hand = null;
  if (spike.phase === 'serve') g.t = 0;
}

/** How far out slot k stands to start a point */
const startR = (k: number) => (k === g.server ? SERVE_R : k === (g.server + 2) % 4 ? RECEIVE_R : HOME_R);

/* --- Where you may be ------------------------------------------------------------------------- */

/**
 * Where you're allowed to be: not in the net (a stride clear of the rim),
 * not off across the lawn, and when you serve, behind the no-serve circle
 * (with the ball tossed, your feet set). A position (world x, z) to move
 * you back to, or null if you're fine where you are.
 */
export function spikeKeep(x: number, z: number): [number, number] | null {
  if (!spike.on || !g.court) return null;
  const serving = spike.phase === 'serve' && g.server === 0;
  if (serving && g.toss && g.tossAt) {
    const [tx, tz] = g.tossAt;
    return Math.hypot(tx - x, tz - z) > 1e-3 ? [tx, tz] : null;
  }
  const dx = x - g.cx;
  const dz = z - g.cz;
  const d = Math.hypot(dx, dz);
  const min = serving ? SPIKE.noServe + 0.05 : CLEAR;
  if (d >= min && d <= ROAM) return null;
  if (d < 1e-6) return [g.cx + Math.cos(g.camA) * CLEAR, g.cz + Math.sin(g.camA) * CLEAR];
  // out of the net at once; but back behind the serving circle, or in from past the lawn (as
  // when you join from further off), a stride at a time, not in one jump
  const k = (d < CLEAR ? CLEAR : d < min ? Math.min(min, d + BACK) : Math.max(ROAM, d - BACK)) / d;
  return [g.cx + dx * k, g.cz + dz * k];
}

/* --- The ball's flight ------------------------------------------------------------------------ */

type Contact = 'net' | 'pocket' | 'rim' | 'frame' | 'ground' | null;

/** How fast it came down onto the net, the last time it did */
let lastIn = 0;

/** One small step of flight: gravity, the air */
function advance(f: Fly, h: number) {
  f.vy -= G * h;
  const k = 1 - DRAG * h;
  f.vx *= k;
  f.vy *= k;
  f.vz *= k;
  f.x += f.vx * h;
  f.y += f.vy * h;
  f.z += f.vz * h;
}

/**
 * What the ball's touching after a step from height y0, if anything, and
 * what that does to it: off the rim's hard tube (anywhere: `real` adds a
 * kick sideways), off the net's spring, into the frame under it, onto the
 * grass.
 */
function contact(f: Fly, y0: number, real: boolean): Contact {
  const dx = f.x - g.cx;
  const dz = f.z - g.cz;
  const d = Math.hypot(dx, dz);
  const ny = g.gy + SPIKE.high;
  // the rim: a hoop of tube round the net's edge
  if (d > SPIKE.rim - TUBE - R - 0.01 && d < SPIKE.rim + TUBE + R + 0.01) {
    const rd = d - SPIKE.rim;
    const ry = f.y - ny;
    const q = Math.hypot(rd, ry);
    if (q < TUBE + R) {
      const ux = d > 1e-6 ? dx / d : 1;
      const uz = d > 1e-6 ? dz / d : 0;
      const nr = q > 1e-6 ? rd / q : 1;
      const nv = q > 1e-6 ? ry / q : 0;
      const nx = ux * nr;
      const nz = uz * nr;
      const vn = f.vx * nx + f.vy * nv + f.vz * nz;
      if (vn < 0) {
        f.vx -= 1.55 * vn * nx;
        f.vy -= 1.55 * vn * nv;
        f.vz -= 1.55 * vn * nz;
        if (real) {
          // off the round tube it goes anywhere: a kick to the side
          const kick = rand(-1.6, 1.6);
          f.vx += -uz * kick;
          f.vz += ux * kick;
        }
      }
      // (and takes hold of it as it does)
      if (real) gripBall(spike.ball!, nx, nv, nz, f.vx, f.vy, f.vz, 0.5);
      // out of the tube
      const out = TUBE + R + 0.002 - q;
      f.x += nx * out;
      f.z += nz * out;
      f.y += nv * out;
      return 'rim';
    }
  }
  // the net: a trampoline inside the rim
  if (d < NET_R && f.vy < 0 && f.y - R <= ny && y0 - R > ny - 0.03) {
    f.y = ny + R;
    const pocket = d > NET_R - POCKET;
    const vin = -f.vy;
    lastIn = vin;
    // (the trampoline gives, and springs back: less out by the rim)
    if (real) g.dipV = Math.min(1, Math.max(g.dipV, vin * 0.09 * (1.3 - d / SPIKE.rim)));
    f.vy = vin * (pocket ? POCKET_SPRING : SPRING);
    // across: on much as it came; the cut on it turns it; the pocket
    // throws it out flatter
    const H = Math.hypot(f.vx, f.vz);
    let ho = Math.min(THROW * H, THROW_MAX);
    let hx = H > 1e-6 ? f.vx / H : 0;
    let hz = H > 1e-6 ? f.vz / H : 0;
    if (f.spin) {
      const c = Math.cos(f.spin);
      const s = Math.sin(f.spin);
      [hx, hz] = [hx * c - hz * s, hx * s + hz * c];
      f.spin = 0;
    }
    if (pocket && d > 1e-6) {
      hx += (dx / d) * 0.5;
      hz += (dz / d) * 0.5;
      const n = Math.hypot(hx, hz);
      hx /= n;
      hz /= n;
      ho += 0.8;
    }
    f.vx = hx * ho;
    f.vz = hz * ho;
    return pocket ? 'pocket' : 'net';
  }
  // the frame, under the net: it's dead there; it drops out the side
  if (d < SPIKE.rim + R && f.y < ny - R * 0.5) {
    const ux = d > 1e-6 ? dx / d : 1;
    const uz = d > 1e-6 ? dz / d : 0;
    f.x = g.cx + ux * (SPIKE.rim + R + 0.002);
    f.z = g.cz + uz * (SPIKE.rim + R + 0.002);
    f.vx = ux * 0.8;
    f.vz = uz * 0.8;
    f.vy = Math.min(f.vy, 0);
    return 'frame';
  }
  // the grass
  const gr = groundAt(f.x, f.z);
  if (f.y - R <= gr && f.vy <= 0) {
    f.y = gr + R;
    lastIn = -f.vy;
    // (down and rolling, it isn't bouncing, on every step of the way: it
    // used to be, which stopped it dead)
    if (lastIn < ROLLING) {
      f.vy = 0;
      return 'ground';
    }
    f.vy = -f.vy * 0.3;
    if (f.vy < 0.6) f.vy = 0;
    f.vx *= 0.5;
    f.vz *= 0.5;
    return 'ground';
  }
  return null;
}

/** How many steps a frame of flight takes: fine by the net, coarser away from it */
function steps(f: Fly, dt: number): number {
  const near = Math.hypot(f.x - g.cx, f.z - g.cz) < 1.1 && f.y < g.gy + 1.4;
  const v = Math.hypot(f.vx, f.vy, f.vz);
  return clamp(Math.ceil((v * dt) / (near ? 0.012 : 0.1)), 1, 60);
}

/* the ball's path from now on, a frame at a time (for the ring and for them
   to read): till it lands, hits the rim, or lands on the net twice */
const PN = 360;
const PX = new Float64Array(PN);
const PY = new Float64Array(PN);
const PZ = new Float64Array(PN);
let pn = 0;
/** the frame it comes off the net (−1: it doesn't) */
let pBounce = -1;
const FRAME = 1 / 60;

function predict(f0: Fly) {
  const f = { ...f0 };
  pn = 0;
  pBounce = -1;
  for (let i = 0; i < PN; i++) {
    const n = steps(f, FRAME);
    const h = FRAME / n;
    let end: Contact = null;
    for (let s = 0; s < n && !end; s++) {
      const y0 = f.y;
      advance(f, h);
      end = contact(f, y0, false);
    }
    PX[pn] = f.x;
    PY[pn] = f.y;
    PZ[pn] = f.z;
    pn++;
    if (end === 'net' || end === 'pocket') {
      if (pBounce >= 0 || f.vy < ROLLED) break;
      pBounce = pn - 1;
    } else if (end) break;
  }
}

/** Move the ball on a frame, and call what it hits */
function stepBall(dt: number) {
  const f = g.fly;
  const b = spike.ball;
  if (!f || !b) return;
  const n = steps(f, dt);
  const h = dt / n;
  for (let s = 0; s < n; s++) {
    const y0 = f.y;
    advance(f, h);
    const c = contact(f, y0, true);
    if (c) {
      spinOffIt(c, f);
      hit(c, f);
    }
  }
  // a dead ball rolls to a stop on the grass
  const gr = groundAt(f.x, f.z);
  if (f.y <= gr + R + 0.002 && f.vy === 0) {
    f.y = gr + R;
    const k = Math.exp(-dt * 2.5);
    f.vx *= k;
    f.vz *= k;
  }
  // (never lost: far out, it stops)
  if (Math.hypot(f.x - g.cx, f.z - g.cz) > 30) f.vx = f.vz = 0;
  b.held = 'script';
  b.x = f.x;
  b.y = f.y;
  b.z = f.z;
}

/* --- The ball's spin -------------------------------------------------------------------------- */

/* Only how it looks, and none of it the flight's: a smash is slapped down
   over the top of the ball, a pop tumbles up off the forearms, a set comes
   off the fingers turning back a little. The cut's the one part of it that
   tells you something: it's drawn as spin about the way the ball's going,
   which is what turns it as it comes off the net, so you can see it coming. */

/** how fast each touch sends it turning (rad/s: + over the top, the way it's
    going, − back toward whoever sent it), and how much of that again it may
    have to one side */
const SPIN = { serve: [15, 0.1], smash: [22, 0.12], bump: [7, 0.6], set: [-5, 0.2] } as const;
/** a smash this fast has all of it (m/s); a dink, a good deal less */
const SPIN_FULL = 11;
/** the cut's, for each radian it'll turn */
const SPIN_CUT = 12;
/** one tossed up to serve, or across to the server */
const SPIN_TOSS = -3;
/** (every touch so far: each a little different off the hand) */
let sent = 0;

/** What the touch it's just had sends it off turning at */
function spinOff(kind: keyof typeof SPIN) {
  const f = g.fly!;
  const b = spike.ball!;
  const n = ++sent;
  const [most, off] = SPIN[kind];
  let w = most * (0.85 + 0.3 * quirk(n));
  if (kind === 'smash') w *= clamp(Math.hypot(f.vx, f.vy, f.vz) / SPIN_FULL, 0.4, 1.15);
  spinAlong(b, f.vx, f.vz, w, (quirk(n + 0.37) * 2 - 1) * off * Math.abs(w));
  const v = Math.hypot(f.vx, f.vz) || 1;
  b.wx += (f.vx / v) * f.spin * SPIN_CUT;
  b.wz += (f.vz / v) * f.spin * SPIN_CUT;
}

/** What it's come off takes hold of it (the rim: as it's struck, in contact) */
function spinOffIt(c: Exclude<Contact, null>, f: Fly) {
  const b = spike.ball!;
  if (c === 'net' || c === 'pocket') gripFlat(b, f.vx, f.vz, 0.45);
  else if (c === 'frame') gripFlat(b, 0, 0, 0.6);
  else if (c === 'ground' && lastIn >= ROLLING) gripFlat(b, f.vx, f.vz, 0.55);
}

/** The ball turned on by dt: as it was sent off, rolling, tossed, or still in someone's hands */
function stepSpin(dt: number) {
  const b = spike.ball;
  if (!b) return;
  const f = g.fly;
  if (f) {
    // (rolling, by the size it's drawn)
    if (f.vy === 0 && f.y <= groundAt(f.x, f.z) + R + 0.002) rollBall(b, f.vx / SHOWN, f.vz / SHOWN, dt);
    else flyBall(b, dt);
  } else if (g.hand ? g.hand.stage !== 'toss' : !g.toss) stillBall(b, dt);
  turnBall(b, dt);
}

/** What the ball touching something means: a sound, and, in a rally, the rules */
function hit(c: Exclude<Contact, null>, f: Fly) {
  const live = spike.phase === 'rally' && !(net && N.dead);
  if (c === 'net' || c === 'pocket') {
    if (lastIn > 0.6) sfx('netPop', f.x, f.y, f.z, clamp(lastIn / 8, 0.3, 1.4));
    if (!live) return;
    spikeStats.nets++;
    if (g.netHits === 0) {
      if (f.vy < ROLLED) {
        lose(g.side, 'Rolled off the net');
        return;
      }
      g.shotBy = g.side;
      g.side = 1 - g.side;
      g.touches = 0;
      g.last = -1;
      g.netHits = 1;
      g.toNet = false;
      syncScore();
      changed();
      // (who's to get it was worked out as it was hit)
      if (!net && (!g.plan || teamOf(g.plan.k) !== g.side)) replan();
    } else lose(g.shotBy, 'On the net twice');
    return;
  }
  if (c === 'rim' || c === 'frame') {
    sfx('rimClack', f.x, f.y, f.z, clamp(Math.hypot(f.vx, f.vy, f.vz) / 8, 0.3, 1.3));
    if (!live) return;
    if (c === 'rim') spikeStats.rims++;
    lose(g.netHits === 0 ? g.side : g.shotBy, c === 'rim' ? 'Off the rim' : 'Under the net');
    return;
  }
  // the grass
  if (lastIn > 0.8) sfx('turf', f.x, f.y, f.z, clamp(lastIn / 7, 0.2, 1.2));
  if (!live) return;
  if (g.netHits > 0) lose(g.side, g.serveLive ? 'Ace!' : pick(['Put away!', 'Too good', 'Nobody home', 'Unreturnable']));
  else lose(g.side, g.toNet ? 'Missed the net' : 'Dropped it');
}

/* --- Touches -------------------------------------------------------------------------------- */

/** How a touch is played: how far they reached for it, how well it was
    timed (0…1), the aim held, jumping, and played for you */
type Touch = { stretch: number; q: number; aimX: number; aimY: number; jump: boolean; auto: boolean };

/**
 * Slot k plays the ball: a pop up to their partner, a set for you (your
 * mate), or a smash onto the net. False if it isn't theirs to play (no
 * fault: it's on its way to the net, or the other side's); a touch that
 * breaks the rules (twice running, a fourth) loses the point.
 */
function touch(k: number, kind: 'pop' | 'set' | 'smash', o: Touch): boolean {
  const f = g.fly;
  if (!f || spike.phase !== 'rally' || (net && N.dead)) return false;
  const team = teamOf(k);
  if (team !== g.side || (g.netHits === 0 && g.toNet)) return false;
  // (with other people, one that'd break the rules just isn't a touch: two pages can't be calling the same rally)
  if (net && (g.last === k || g.touches >= 3)) return false;
  const due = net && g.plan ? known(g.plan.k) : -1;
  if (g.last === k) {
    lose(team, 'Touched it twice');
    return true;
  }
  if (g.touches >= 3) {
    lose(team, 'Four touches');
    return true;
  }
  g.touches++;
  g.last = k;
  g.netHits = 0;
  if (team !== teamOf(g.server)) g.serveLive = false;
  spikeStats.touches++;
  const P = { x: f.x, y: f.y, z: f.z };
  const hb = f.y - feetOf(k);
  if (kind === 'smash') {
    let speed: number;
    let spin: number;
    let err: number;
    if (isYou(k)) {
      // forward: harder; back: a soft dink that dies by the net; left and right: a cut
      // (struck well, harder and truer; a mishit, weaker and anywhere, maybe onto the rim)
      // (timed right, as hard as they hit it, or harder; mistimed, a lot weaker and wilder)
      speed = o.aimY < -0.4 ? DINK : 6 + 6 * o.q * o.q + 0.8 * Math.max(0, o.aimY) + (o.jump && hb > 1.5 ? 0.8 : 0);
      spin = clamp(o.aimX, -1, 1) * CUT;
      err = 0.03 + 0.1 * o.stretch + 0.4 * (1 - o.q) + (o.auto ? 0.08 : 0);
      if (o.q > 0.95 && !o.auto) arena.shake = Math.max(arena.shake, 0.45);
      // mistimed: whatever you meant by it, a plain ball off the middle of the net, there to be dug
      if (o.q < 0.55 && speed !== DINK) {
        speed = 8.2;
        spin *= 0.2;
      }
    } else {
      spin = aimAway(k, P);
      const K = pro(k) ? PRO : AI;
      speed = Math.random() < (pro(k) ? (bothBack() ? PRO.dink : 0) : 0.1) ? DINK : rand(K.smash[0], K.smash[1]);
      err = rand(K.err[0], K.err[1]) + o.stretch * 0.08;
    }
    launchSmash(P, speed, spin, err, posOf(k));
    spinOff('smash');
    g.smashBy = k;
    g.smashQ = isYou(k) && speed !== DINK ? o.q : -1;
    g.toNet = true;
    sfx('slap', P.x, P.y, P.z, clamp(speed / 7, 0.6, 1.5));
  } else {
    // up to the partner (or, by your mate, set for you): high and soft,
    // to come down about chest high a step from the net in front of them
    const to = k ^ 1;
    const [px, pz] = posOf(to);
    let ax = px - g.cx;
    let az = pz - g.cz;
    const ad = Math.hypot(ax, az) || 1;
    ax /= ad;
    az /= ad;
    const r = kind === 'set' ? 1.0 : 0.95;
    const err = isYou(k) ? 0.08 + 0.3 * o.stretch + 1.6 * (1 - o.q) ** 1.3 + (o.auto ? 0.25 : 0) : (0.12 + 0.15 * o.stretch) * (1 - 0.3 * o.q);
    const wild = isYou(k) ? beaten(o.q) : 0;
    if (wild > 0) shank(P, k, wild);
    else launchPop(P, g.cx + ax * r, g.cz + az * r, 1.1, kind === 'set' ? 2.35 : 2.55, err);
    spinOff(hb < 1.0 ? 'bump' : 'set');
    g.popQ = isYou(k) ? o.q : -1;
    g.toNet = false;
    sfx('slap', P.x, P.y, P.z, o.auto ? 0.3 : 0.45);
  }
  // the arms
  const move: Move = kind === 'smash' ? (hb > 1.9 ? 'spike' : 'slap') : hb < 1.0 ? 'bump' : 'set';
  if (isYou(k)) {
    g.sinceYou = 0;
    g.pending = null;
    // (the move you'd begun for it taken on through the touch, or begun at it)
    const pose: ArenaPose = move === 'spike' ? 'spike' : move === 'set' ? 'set' : move === 'bump' ? 'bump' : 'slap';
    if (arena.pose === pose && g.ant === pose) arena.poseT = Math.max(arena.poseT, pose === 'spike' ? -0.03 : 0);
    else setPose(pose, 0);
    g.ant = null;
    g.poseT = 0;
    g.face = Math.atan2(-(g.cx - g.you.x), -(g.cz - g.you.z));
    g.faceT = 0.45;
  } else npcArms(k, kind, P);
  g.plan = null;
  syncScore();
  replan();
  if (net) sayTouch(k, kind, due, kind === 'smash' ? g.smashQ : g.popQ);
  changed();
  return true;
}

/** One of them's arms on through a touch they've just made at P */
function npcArms(k: number, kind: 'pop' | 'set' | 'smash', P: { x: number; y: number; z: number }) {
  const w = g.npc[k];
  const hb = P.y - feetOf(k);
  const move: Move = kind === 'smash' ? (hb > 1.9 ? 'spike' : 'slap') : hb < 1.0 ? 'bump' : 'set';
  // (a dig at full stretch plays out, back up onto the feet: the touch doesn't cut it off)
  if (w.play!.move === 'dive' && w.play!.t < 0.6) struck(w, armsFor(kind, hb), P.x, P.y, P.z, R, -1);
  else theirArms(k, move, armsFor(kind, hb), P, R);
  // (the spike's clock is set at the strike, so the arm's whipping through now;
  // and the fade's with it, or sportPose takes the jump for a skip and pops them up into it)
  if (move === 'spike' && w.play!.move === 'spike') w.play!.t = w.play!.fadeAt = SPIKE_HIT;
  w.play!.face = yawTo(w.x, w.z, g.cx, g.cz);
}
function theirArms(k: number, move: Move, with_: TouchKind, P: { x: number; y: number; z: number }, r: number) {
  const w = g.npc[k];
  struck(w, with_, P.x, P.y, P.z, r, -1);
  setMove(w, move);
}

/* Against people. The computer's players miss some of what's hit at them (their
   `get`, replan); you're run to everything, so between people nobody ever
   would, and a rally'd go on for good. So it's in the timing: a ball somebody's
   smashed well has to be dug well, or it comes off you any old way. And
   there's less and less room in that as a rally goes on. */

/** what a dig needs (0 … 1, as timed) of a smash that's just been got onto
    the net, how much more of one struck well, and of each touch there's been */
const DIG = { least: 0.33, smash: 0.4, rally: 0.012 };
/** How badly your dig, this well struck, has been beaten by what you're digging (0: it hasn't been … 1) */
function beaten(q: number): number {
  if (!net || g.touches !== 1 || g.smashBy < 0 || !human(g.smashBy) || teamOf(g.smashBy) === 0) return 0;
  const need = DIG.least + DIG.smash * Math.max(0, g.smashQ) + DIG.rally * N.n;
  return clamp((need - q) / 0.35, 0, 1);
}
/** Off you any old way: low, and away from the net, for your partner to chase if they can */
function shank(P: { x: number; y: number; z: number }, k: number, wild: number) {
  const [x, z] = posOf(k);
  const a = Math.atan2(z - g.cz, x - g.cx) + rand(-1.1, 1.1);
  const far = 1.6 + 3 * wild + rand(0, 0.8);
  launchPop(P, x + Math.cos(a) * far, z + Math.sin(a) * far, 0.5, 2 - 0.8 * wild, 0.2);
  say('Shanked it', 'bad');
}

/** A smash (or a serve) from P down onto the net, about `speed` m/s when
    it gets there; `spin` the cut, `err` how far off the spot it's aimed at
    it may go (`by`: where the hitter is, for a ball right over the net) */
function launchSmash(P: { x: number; y: number; z: number }, speed: number, spin: number, err: number, by: [number, number]) {
  // aimed a little in from the middle on the hitter's side, far enough
  // from the ball that it comes off the net going away from them
  let ux = P.x - g.cx;
  let uz = P.z - g.cz;
  let ud = Math.hypot(ux, uz);
  if (ud < 0.1) {
    ux = by[0] - g.cx;
    uz = by[1] - g.cz;
    ud = Math.hypot(ux, uz) || 1;
  }
  ux /= ud;
  uz /= ud;
  let qx = g.cx + ux * 0.1;
  let qz = g.cz + uz * 0.1;
  if (Math.hypot(P.x - qx, P.z - qz) < 0.35) {
    qx = P.x - ux * 0.35;
    qz = P.z - uz * 0.35;
  }
  const s = err * 0.6;
  qx += gauss() * s;
  qz += gauss() * s;
  const qy = g.gy + SPIKE.high + R;
  const dh = P.y - qy;
  const D = Math.hypot(qx - P.x, qz - P.z);
  // how long it takes to get there going about `speed` (a slower ball,
  // longer), and coming down steeply enough to spring back up: a ball
  // that's low, or far out, has to go up and over onto it
  // (too slow for that: as slow as it'll go)
  let t = 0.6;
  let least = Infinity;
  for (let u = 0.04; u < 1; u += 0.005) {
    const vy = dh / u + 0.5 * G * u;
    if (vy < STEEP) continue;
    const v = Math.hypot(D / u, vy);
    if (v < least) {
      least = v;
      t = u;
    }
    if (v <= speed) break;
  }
  const k = 1 + (DRAG * t) / 2;
  g.fly = {
    x: P.x,
    y: P.y,
    z: P.z,
    vx: ((qx - P.x) / t) * k,
    vy: ((qy - P.y + 0.5 * G * t * t) / t) * k,
    vz: ((qz - P.z) / t) * k,
    spin,
  };
}

/** A pop from P, up to come down at (tx, tz) `h` above the grass, from as
    high as `apex` (above the grass), off by up to about `err` */
function launchPop(P: { x: number; y: number; z: number }, tx: number, tz: number, h: number, apex: number, err: number) {
  tx += gauss() * err * 0.6;
  tz += gauss() * err * 0.6;
  // never meant for the net itself
  const d = Math.hypot(tx - g.cx, tz - g.cz);
  if (d < 0.6) {
    const k = 0.6 / Math.max(d, 1e-3);
    tx = g.cx + (tx - g.cx) * k;
    tz = g.cz + (tz - g.cz) * k;
  }
  const ty = groundAt(tx, tz) + h;
  const top = Math.max(P.y + 0.4, ty + 0.3, groundAt(tx, tz) + apex);
  const up = Math.sqrt(2 * G * (top - P.y));
  const t = up / G + Math.sqrt((2 * (top - ty)) / G);
  const k = 1 + (DRAG * t) / 2;
  g.fly = { x: P.x, y: P.y, z: P.z, vx: ((tx - P.x) / t) * k, vy: up * k, vz: ((tz - P.z) / t) * k, spin: 0 };
}

/** One of the two across from you, in hard mode */
const pro = (k: number) => spike.hard && spike.on && k >= 2;
/** The two of you, both well away from the net */
const bothBack = () => [0, 1].every((j) => Math.hypot(posOf(j)[0] - g.cx, posOf(j)[1] - g.cz) > 2.7);

/** Their smash's cut: which way off the net leaves it furthest from
    whoever's defending (they get it right more often than not) */
function aimAway(k: number, P: { x: number; z: number }): number {
  let ux = g.cx - P.x;
  let uz = g.cz - P.z;
  const ud = Math.hypot(ux, uz) || 1;
  ux /= ud;
  uz /= ud;
  const other = 1 - teamOf(k);
  const cuts = [-AI.cut, -AI.cut / 2, 0, AI.cut / 2, AI.cut];
  if (Math.random() < (pro(k) ? 0.06 : 0.35)) return pick(cuts) + rand(-0.1, 0.1);
  let best = 0;
  let bs = -Infinity;
  for (const s of cuts) {
    const c = Math.cos(s);
    const sn = Math.sin(s);
    const x = g.cx + (ux * c - uz * sn) * 3;
    const z = g.cz + (ux * sn + uz * c) * 3;
    let near = Infinity;
    for (const j of [other * 2, other * 2 + 1]) {
      const [px, pz] = posOf(j);
      near = Math.min(near, Math.hypot(px - x, pz - z));
    }
    const score = near + rand(0, pro(k) ? 0.15 : 0.6);
    if (score > bs) {
      bs = score;
      best = s;
    }
  }
  return best + rand(-0.1, 0.1);
}

/* --- Who goes for it ------------------------------------------------------------------------- */

/**
 * After every touch and bounce: who's to play the ball next, and where
 * they'll meet it. A ball on its way to the net is nobody's yet. A pop is
 * for the partner it was popped to; a ball off the net is for whichever
 * of that side gets there with the most time to spare (you, if you're
 * about as well placed as your mate: theirs is theirs). Whether they'll get there
 * is decided now: by how much time they've got (a hard one aimed away
 * from them leaves none), and a little luck.
 */
function replan() {
  g.plan = null;
  spike.cue = null;
  const f = g.fly;
  if (!f || spike.phase !== 'rally') return;
  const coming = g.toNet && g.netHits === 0;
  if (!coming && g.netHits === 0 && g.touches >= 3) return;
  predict(f);
  // on its way to the net: for the other side, once it's come off; a pop,
  // for the partner it's meant for; off the net: for either of the side
  // (all of it till it lands, or comes down on the net again)
  let from = 0;
  let to = pBounce >= 0 ? pBounce : pn;
  let ks: number[];
  if (coming) {
    if (pBounce < 0) return;
    from = pBounce + 1;
    to = pn;
    const o = 1 - g.side;
    ks = [o * 2, o * 2 + 1];
  } else if (g.netHits === 0) ks = [g.last ^ 1];
  else ks = [g.side * 2, g.side * 2 + 1];
  let best: { k: number; i: number; m: number; s: number; run: number } | null = null;
  for (const k of ks) {
    if (k === g.last || k < 0) continue;
    const you = human(k);
    const [x, z] = posOf(k);
    // (a beat to read it; longer if they're down on the grass after a dive; and getting up to speed)
    const mate = helps(k);
    // (you: a person's beat to see it, and your stride to get going)
    const react = you ? 0.25 : (mate ? 0.18 : pro(k) ? rand(PRO.reads[0], PRO.reads[1]) : rand(0.2, 0.36)) + Math.max(0, g.dive[k]);
    const speed = you ? RUN : mate ? MATE_RUN : NPC_RUN;
    const spin = you ? 0.15 : speed / (2 * ACCEL);
    const reach = you ? 0.8 : mate ? 0.6 : 0.45;
    const hi = you ? 1.9 : 1.75;
    let bi = -1;
    let bm = -Infinity;
    let bs = -Infinity;
    let br = 0;
    for (let i = from; i < to; i++) {
      const h = PY[i] - groundAt(PX[i], PZ[i]);
      if (h < 0.25 || h > hi) continue;
      const t = (i + 1) * FRAME;
      const run = Math.max(0, Math.hypot(PX[i] - x, PZ[i] - z) - reach);
      const m = t - react - run / speed - (run > 0.3 ? spin : 0);
      const s = m - 0.3 * Math.abs(h - 1.0);
      if (s > bs) {
        bs = s;
        bm = m;
        bi = i;
        br = run;
      }
    }
    if (bi < 0) continue;
    // you get it if you're about as well placed (it's the nearer one's: your mate takes theirs)
    const sc = bs + (you ? 0.12 : 0);
    if (!best || sc > best.s) best = { k, i: bi, m: bm, s: sc, run: br };
  }
  if (!best) {
    return;
  }
  const { k, i, m, run } = best;
  const you = human(k);
  // will they get it: a pop from their partner nearly always; off the net
  // it depends on the time they've got, and on how far they had to go for
  // it (a ball put into the gap between them means a dive, and dives fail;
  // that's what makes aiming away from them pay). Your mate's a bit better.
  let p: number;
  // (your pop, mistimed, goes up anyhow: your mate gets to it less often)
  if (g.netHits === 0 && !coming) p = m > -0.1 ? (g.popQ >= 0 && g.popQ < 0.55 ? 0.7 : 0.985) : 0.3;
  else if (helps(k)) p = clamp(AI.mateDig[0] + AI.mateDig[1] * m, 0.1, 0.97);
  else {
    const dig = pro(k) ? PRO.dig : AI.dig;
    p = clamp(dig[0] + dig[1] * m - dig[2] * Math.max(0, run - 0.6), 0.1, 0.97);
    // your smash: mistimed, it's a gift (slow and easy to read, they're on it); timed right,
    // much harder to get to than its speed alone makes it
    const q = g.smashQ;
    if (q >= 0 && teamOf(k) !== teamOf(g.smashBy)) p = q < 0.55 ? Math.max(p, 0.96) : q > 0.95 ? p * (pro(k) ? PRO.sure : 0.7) : p;
  }
  const get = you || Math.random() < p;
  const t = (i + 1) * FRAME;
  const miss = get ? 0 : rand(0.6, 1.2);
  const ma = Math.random() * Math.PI * 2;
  g.plan = {
    k,
    x: PX[i],
    z: PZ[i],
    h: PY[i] - groundAt(PX[i], PZ[i]),
    t,
    T: t,
    get,
    react: you ? 0 : (pro(k) ? rand(PRO.reads[0], PRO.reads[1]) : rand(0.18, 0.34)) + (get ? 0 : 0.25),
    ox: Math.cos(ma) * miss,
    oz: Math.sin(ma) * miss,
    lunged: false,
    roll: (ma * 7.31) % 1,
  };
  if (spike.on) spike.cue = { x: PX[i], z: PZ[i], y: groundAt(PX[i], PZ[i]), t, T: t, who: whoOf(k) };
}

/* --- With other people (spikeNet.ts) ---------------------------------------------------------------- */

/* Each page says what its own player does to the ball (and one of them what
   the computer's players do), and what's been planned to come of it: who's
   to play it next, and where. The rest have it happen by the same code.

   A ball here is with the next of you in half a second, so what it's worth
   taking trouble over is the time it takes to hear. Everybody sees a ball
   in the time of whoever's to play it next. On their own page it's never
   held up. On anyone else's it's held up on its way, by as much as it takes
   for word of their touch to come: so that it's with them, everywhere, as
   word comes of their touch, and never has to be fetched back from the
   grass. How much that is comes out simply (`holdFor`).

   And it's for them to say what's become of it, if nobody plays it (or, if
   it was never going to get to anybody, for whoever hit it last): but not
   till anyone else who might have saved it has been heard from. */

let net: Net | null = null;
/** A slot, here (you're 0, your partner 1, and across from you 2), as
    everyone has it, and back: it's the same sum both ways */
const known = (k: number) => k ^ net!.me;
const knownTeam = (t: number) => t ^ (net!.me >> 1);
/** A person: you, or somebody else */
const human = (k: number) => isYou(k) || (!!net && net.who[known(k)] === 'them');
/** Moved by another page */
const elsewhere = (k: number) => !!net && k !== 0 && (net.who[known(k)] === 'them' || !net.runs);
/** One of the computer's, with a person beside them: they set them up, and are good at it */
const helps = (k: number) => (net ? !human(k) && human(k ^ 1) : spike.on && k === 1);
/** Whose page plays for a slot (by place) */
const pageOf = (k: number) => (human(k) ? known(k) : net!.host);
/** and whose is to say what becomes of the ball */
const judge = () => (g.plan ? pageOf(g.plan.k) : g.last >= 0 ? pageOf(g.last) : net!.host);

/** What's said, first number in each: where the ones you move are; a touch,
    and what's to come of it; the ball tossed up to serve; a point; a first
    serve missed; and how it all stands */
const SAY = { at: 1, touch: 2, toss: 3, point: 4, fault: 5, state: 6 };
const KINDS = ['serve', 'pop', 'set', 'smash'] as const;
const MOVES: Move[] = ['none', 'ready', 'bump', 'set', 'slap', 'spike', 'dive', 'underhand', 'catch', 'pickup', 'cheer'];
const WHYS = ['Rolled off the net', 'On the net twice', 'Off the rim', 'Under the net', 'Ace!', 'Put away!', 'Too good', 'Nobody home', 'Unreturnable', 'Missed the net', 'Dropped it', 'Double fault'];
/** how often everyone's told where the ones you move are (s) */
const TELL = 1 / 15;
/** a ball's held up by no more than this much of its speed, over no less than this long (s) */
const HELD_UP = 0.45;
const HELD_OVER = 0.25;
/** between points: how long the ball's left to roll before it's sent back to the server (s) */
const ROLLS = 0.8;
/** nothing's further off than this (m), nor faster (m/s), whatever's said */
const FAR_OFF = 40;
const FASTEST = 30;

type Got = { x: number; z: number; yaw: number; hop: number; move: Move; t: number; vx: number; vz: number; age: number };
const N = {
  /** where the ones moved elsewhere were last heard to be, by slot */
  got: [null, null, null, null] as (Got | null)[],
  told: 0,
  /** what each of them was last told to be doing: a new move's told of at once, so the arms are on their way before the ball is */
  moves: ['', '', '', ''] as string[],
  /** which match it is between you; rallies played in it; and touches this rally */
  game: 0,
  played: 0,
  n: 0,
  /** who the last touch was meant for (−1: nobody), and who made it: two of you can't both have */
  due: -1,
  /** how much longer the ball's to be held up (s), and what of its speed it has meanwhile */
  owed: 0,
  pace: 1,
  /** it's come down, as it looks from here: who's lost it, how, and how long till that's called, if it's for this page to */
  dead: null as { team: number; why: string } | null,
  call: 0,
  /** who was where, when last we looked */
  who: '',
};
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const tell = (...d: number[]) => net!.say(d.map(r4));

/** Into a game with others: `game`, which it is between you */
export function startSpikeNet(n: Net, game: number) {
  if (!g.court || g.npc.length < 4) return;
  if (spike.on) endSpike();
  // (in at your own place, from just outside it)
  const a = g.base + BASE[n.me];
  const [x, z] = [g.cx + Math.cos(a) * HOME_R, g.cz + Math.sin(a) * HOME_R];
  startSpike(x, z);
  computers = [...g.names];
  net = n;
  g.turn = 0;
  spike.together = true;
  spike.hard = false;
  spike.placeYou = { x, z };
  g.camA = a;
  placeCamera(0, { x, z, y: g.you.y, up: 0 });
  arena.cut = true;
  N.got.fill(null);
  N.who = whoNow();
  called();
  spikeMatch(game);
  say(`Spikeball · first to ${SPIKE_TO}`, 'info');
}
/** Another, between the same of you: you take turns to serve first */
export function spikeMatch(game: number) {
  if (!net) return;
  Object.assign(N, { told: 0, game, played: 0, dead: null, owed: 0 });
  newMatch(known(game % 2 ? 0 : 2));
  // (the last one's ball is dropped where it is, and sent to whoever's to serve)
  g.hand = null;
  enterServe();
  say('New game', 'info');
}
const whoNow = () => `${net!.who.join()} ${net!.host}`;
/** (what the computer's players are called, by slot, when it's only them) */
let computers: string[] = [];
/** What everyone's called, and a bag on the back of anyone who's a person, as you have */
function called() {
  for (let k = 0; k < 4; k++) {
    const p = known(k);
    g.names[k] = net!.names[p] || NAMES[(net!.seed + p * 5) % NAMES.length];
    if (k) g.npc[k].look.pack = human(k) ? 0 : -1;
  }
  spike.mate = g.names[1];
  spike.them = `${g.names[2]} & ${g.names[3]}`;
}
/** Somebody's come or gone: the computer has their place, or they have it back */
export function spikeWho() {
  if (!net || !spike.on || whoNow() === N.who) return;
  const was = N.who.split(' ')[0].split(',');
  const came = net.who.some((w, p) => w === 'them' && was[p] === 'cpu');
  N.who = whoNow();
  called();
  for (let k = 1; k < 4; k++) if (!elsewhere(k)) N.got[k] = null;
  if (net.runs) {
    // (they can't be in the middle of a rally they've not seen: it's played again)
    if (came) enterServe();
    sayState(came);
  }
  changed();
}

/* How it stands, as everyone has it: rallies played, the score, whose serve
   it is and who's next to for each side, who's won, and a first serve missed */
function standing(): number[] {
  const [a, b] = [knownTeam(0), knownTeam(1)];
  return [N.played, g.score[a], g.score[b], known(g.server), known(g.next[a]), known(g.next[b]), g.winner < 0 ? -1 : knownTeam(g.winner), g.faults];
}
const isTeam = (v: number) => v === 0 || v === 1;
const isScore = (v: number) => Number.isInteger(v) && v >= 0 && v <= CAP;
/** (false, and nothing's changed, if it makes no sense) */
function stands(d: number[]): boolean {
  const [played, p0, p1, server, n0, n1, winner, faults] = d;
  if (d.length < 8 || !Number.isInteger(played) || played < 0 || !isScore(p0) || !isScore(p1) || !isSeat(server) || !(n0 === 0 || n0 === 1) || !(n1 === 2 || n1 === 3) || !(winner === -1 || isTeam(winner)) || !isTeam(faults)) return false;
  N.played = played;
  const [a, b] = [knownTeam(0), knownTeam(1)];
  g.score[a] = p0;
  g.score[b] = p1;
  g.server = known(server);
  g.next[a] = known(n0);
  g.next[b] = known(n1);
  g.winner = winner < 0 ? -1 : knownTeam(winner);
  g.faults = faults;
  g.again = faults > 0;
  return true;
}
const sayState = (again: boolean) => tell(SAY.state, N.game, again ? 1 : 0, ...standing());

/* Telling them ------------------------------------------------------------------------------------- */

/** How long a ball `by` one slot has hit, for another (−1: nobody), is held
    up on this page (s). Word goes from a page to the room and on from there
    to another. So whoever hit it waits for that to get there and the answer
    to get back; and anyone else, who heard of the hit as late as they'll hear
    of the answer, only for as long as it takes the next of you to have it
    and say so: there and back to the room, for them. */
function holdFor(by: number, next: number): number {
  const n = net!;
  if (next < 0) return 0;
  const [from, to] = [pageOf(by), pageOf(next)];
  if (from === to || to === n.me) return 0;
  // (your own's a frame in hand by then: see tennisGame.ts)
  return from === n.me ? Math.max(0, n.trip(from) + n.trip(to) - 0.015) : n.trip(to);
}
function holdUp(by: number) {
  const p = g.plan;
  N.owed = p ? holdFor(by, p.k) : 0;
  const T = Math.max(HELD_OVER, p?.t ?? 1);
  N.pace = Math.max(HELD_UP, T / (T + N.owed));
}
/** How much of a frame the ball in the air gets */
function flightTime(dt: number): number {
  if (!net || N.owed <= 0) return dt;
  const less = Math.min(N.owed, dt * (1 - N.pace));
  N.owed -= less;
  return dt - less;
}

/** A touch made here (`due`: who it was meant for): what it's done to the ball, and what's planned to come of it */
function sayTouch(k: number, kind: (typeof KINDS)[number], due: number, q: number) {
  const f = g.fly!;
  const p = g.plan;
  N.n++;
  N.due = due;
  N.dead = null;
  tell(
    SAY.touch, N.n, known(k), KINDS.indexOf(kind), f.x - g.cx, f.y - g.gy, f.z - g.cz, f.vx, f.vy, f.vz, f.spin, g.touches, q,
    ...(p ? [known(p.k), p.x - g.cx, p.z - g.cz, p.h, p.t, p.get ? 1 : 0, p.react, p.ox, p.oz, p.roll] : [-1]),
  );
  holdUp(k);
}

/** (your poses that aren't called what anyone else's are) */
const asMove = (pose: ArenaPose): Move => (pose === 'toss' ? 'underhand' : MOVES.includes(pose as Move) ? (pose as Move) : 'none');

const moveOf = (k: number): Move => (isYou(k) ? asMove(arena.pose) : g.npc[k].play!.move);
/** the moves that play a ball */
const ARMS: Move[] = ['bump', 'set', 'slap', 'spike', 'dive'];

function tellThem(dt: number, you: LawnYou) {
  // (down, and it's for this page to say so: once anyone who might have got to it has been heard from)
  if (N.dead && judge() === net!.me && (N.call -= dt) <= 0) {
    const { team, why } = N.dead;
    N.dead = null;
    lost(team, why);
  }
  N.told -= dt;
  let news = N.told <= 0;
  for (let k = 0; k < 4 && !news; k++) news = !elsewhere(k) && ARMS.includes(moveOf(k)) && moveOf(k) !== N.moves[k];
  if (!news) return;
  N.told = TELL;
  const d: number[] = [SAY.at];
  for (let k = 0; k < 4; k++) {
    if (elsewhere(k)) continue;
    N.moves[k] = moveOf(k);
    if (isYou(k)) {
      const move = moveOf(k);
      d.push(known(k), you.x - g.cx, you.z - g.cz, you.facing + Math.PI, you.up, MOVES.indexOf(move), move === 'spike' ? arena.poseT + SPIKE_HIT : arena.poseT, you.vx, you.vz);
    } else {
      const w = g.npc[k];
      const p = w.play!;
      d.push(known(k), w.x - g.cx, w.z - g.cz, w.yaw, w.hop, Math.max(0, MOVES.indexOf(p.move)), p.t, g.vx[k], g.vz[k]);
    }
  }
  tell(...d);
}

/** How long to give anyone who might yet have saved it: they've seen it later than here, and it takes as long again to say so (s) */
function patience(): number {
  // (on its way to the net, it was nobody's)
  if (g.toNet && g.netHits === 0) return 0;
  let most = 0;
  for (const k of g.netHits === 0 ? [g.last ^ 1] : [g.side * 2, g.side * 2 + 1])
    if (k !== g.last && human(k) && pageOf(k) !== net!.me) most = Math.max(most, net!.trip(net!.me) + net!.trip(pageOf(k)) + 0.03);
  return Math.min(0.8, most);
}

/* Hearing them ---------------------------------------------------------------------------------------- */

/** What another of you has said (`by`: whose page, by place) */
export function hearSpike(d: number[], by: number) {
  if (!net || !spike.on || !g.fly && !spike.ball) return;
  switch (d[0]) {
    case SAY.at:
      for (let i = 1; i + 8 < d.length; i += 9) {
        if (!isSeat(d[i])) continue;
        const k = known(d[i]);
        if (!elsewhere(k) || pageOf(k) !== by) continue;
        N.got[k] = { x: within(d[i + 1], FAR_OFF), z: within(d[i + 2], FAR_OFF), yaw: d[i + 3], hop: Math.max(0, within(d[i + 4], 3)), move: MOVES[d[i + 5]] ?? 'none', t: within(d[i + 6], 9), vx: within(d[i + 7], 12), vz: within(d[i + 8], 12), age: 0 };
      }
      return;
    case SAY.touch:
      heardTouch(d, by);
      return;
    case SAY.toss: {
      if (!isSeat(d[1]) || !elsewhere(known(d[1])) || pageOf(known(d[1])) !== by || spike.phase === 'rally' || spike.phase === 'over') return;
      // (a hair ahead of here, coming to the point)
      if (spike.phase !== 'serve') enterServe();
      toServe(known(d[1]));
      g.toss = { h: 0.95, vh: 3.4, t: 0 };
      const w = g.npc[g.server];
      spinAlong(spike.ball!, Math.sin(w.yaw), Math.cos(w.yaw), SPIN_TOSS);
      setMove(w, 'underhand');
      return;
    }
    case SAY.point: {
      const [team, why] = [d[1], WHYS[d[2]]];
      // (one we've had already: called twice, or in how it all stood)
      if (!isTeam(team) || !why || !(d[3] > N.played) || spike.phase === 'over') return;
      N.dead = null;
      pointTo(knownTeam(team), why, d.slice(3));
      return;
    }
    case SAY.fault:
      if (spike.phase !== 'rally' || d[1] !== N.played || !WHYS[d[2]]) return;
      N.dead = null;
      secondServe(WHYS[d[2]]);
      return;
    case SAY.state: {
      if (by !== net.host || d[1] !== N.game) return;
      const server = g.server;
      const again = d[2] === 1;
      if (!again && spike.phase === 'rally') return;
      if (!stands(d.slice(3))) return;
      if (g.winner >= 0 && spike.phase === 'serve') spike.phase = 'point';
      else if (again || (spike.phase === 'serve' && server !== g.server)) enterServe();
      syncScore();
      changed();
    }
  }
}

/** Slot k has it to serve, whatever it was doing */
function toServe(k: number) {
  g.server = k;
  g.side = teamOf(k);
  g.hand = null;
  g.fly = null;
  syncScore();
}

/** Somebody else's touch: the ball goes off as they sent it, now, from where it was */
function heardTouch(d: number[], by: number) {
  const [, n, place] = d;
  const kind = KINDS[d[3]];
  if (!isSeat(place) || !kind || d.length < 14 || !Number.isInteger(n)) return;
  const k = known(place);
  if (!elsewhere(k) || pageOf(k) !== by || spike.phase === 'over') return;
  if (kind === 'serve') {
    if (spike.phase === 'rally') return;
    if (spike.phase !== 'serve') enterServe();
    toServe(k);
    N.n = 0;
  } else {
    if (spike.phase !== 'rally' || n < N.n) return;
    // two of you at the same touch: it's whoever's it was meant to be, or the first of you, as it is on every page
    if (n === N.n) {
      const had = known(Math.max(0, g.last));
      if (!(place === N.due || (had !== N.due && place < had))) return;
    } else N.due = g.plan ? known(g.plan.k) : -1;
  }
  const b = spike.ball!;
  const was = [b.x + (b.shift?.[0] ?? 0), b.y + (b.shift?.[1] ?? 0), b.z + (b.shift?.[2] ?? 0)];
  const at = (i: number) => within(d[i], FAR_OFF);
  const v = (i: number) => within(d[i], FASTEST);
  const f: Fly = { x: g.cx + at(4), y: Math.max(g.gy - 5, g.gy + at(5)), z: g.cz + at(6), vx: v(7), vy: v(8), vz: v(9), spin: within(d[10], 3) };
  g.fly = f;
  Object.assign(b, { x: f.x, y: f.y, z: f.z, held: 'script' });
  const off = [was[0] - f.x, was[1] - f.y, was[2] - f.z];
  b.shift = Math.hypot(...off) < 4 ? [off[0], off[1], off[2]] : undefined;
  Object.assign(N, { n, dead: null });
  const q = d[12];
  const team = teamOf(k);
  Object.assign(g, { side: team, touches: clamp(Math.round(d[11]) || 1, 1, 3), last: k, netHits: 0, toNet: kind === 'serve' || kind === 'smash', toss: null, tossAt: null });
  spikeStats.touches++;
  const P = { x: f.x, y: f.y, z: f.z };
  if (kind === 'serve') {
    spike.phase = 'rally';
    g.t = 0;
    g.serveLive = true;
    g.smashBy = -1;
    theirArms(k, 'slap', 'palm', P, R * SHOWN);
    sfx('slap', P.x, P.y, P.z, 1.1);
    spinOff('serve');
  } else {
    if (team !== teamOf(g.server)) g.serveLive = false;
    if (kind === 'smash') {
      g.smashBy = k;
      g.smashQ = q;
      spinOff('smash');
      sfx('slap', P.x, P.y, P.z, clamp(Math.hypot(f.vx, f.vy, f.vz) / 7, 0.6, 1.5));
    } else {
      g.popQ = q;
      spinOff(f.y - feetOf(k) < 1.0 ? 'bump' : 'set');
      sfx('slap', P.x, P.y, P.z, 0.45);
    }
    npcArms(k, kind, P);
  }
  // (and they go on with it from here, till there's word of what they did next)
  const o = N.got[k];
  const did = g.npc[k].play!;
  if (o) Object.assign(o, { move: did.move, t: did.t });
  g.plan = heardPlan(d, 13);
  const p = g.plan;
  spike.cue = p ? { x: p.x, z: p.z, y: groundAt(p.x, p.z), t: p.t, T: p.t, who: whoOf(p.k) } : null;
  holdUp(k);
  syncScore();
  changed();
}
function heardPlan(d: number[], i: number): Plan | null {
  if (!isSeat(d[i]) || d.length < i + 10) return null;
  const k = known(d[i]);
  const t = clamp(d[i + 4], 0, 6);
  return { k, x: g.cx + within(d[i + 1], 15), z: g.cz + within(d[i + 2], 15), h: clamp(d[i + 3], 0.1, 3), t, T: t, get: d[i + 5] === 1 || human(k), react: human(k) ? 0 : clamp(d[i + 6], 0, 2), ox: within(d[i + 7], 2), oz: within(d[i + 8], 2), lunged: false, roll: clamp(d[i + 9], 0, 1) };
}

/** One moved elsewhere, a frame on: where they were last heard to be, doing what they were */
function stepElsewhere(k: number, dt: number) {
  const w = g.npc[k];
  const o = N.got[k];
  if (!o || w.react !== Act.None || w.fall > 0) return;
  const p = w.play!;
  o.age += dt;
  o.t += dt;
  const on = Math.min(o.age, 0.25);
  const dx = g.cx + o.x + o.vx * on - w.home[0];
  const dz = g.cz + o.z + o.vz * on - w.home[1];
  const far = Math.hypot(dx, dz);
  // (a long way off, they've been put there for the next point: run there, not slid)
  const go = far > 2.5 ? Math.min(1, (11 * dt) / far) : 1 - Math.exp(-14 * dt);
  w.home[0] += dx * go;
  w.home[1] += dz * go;
  g.vx[k] = o.vx;
  g.vz[k] = o.vz;
  p.tx = w.home[0];
  p.tz = w.home[1];
  p.pace += ((far > 2.5 ? 7 : Math.hypot(o.vx, o.vz)) - p.pace) * Math.min(1, dt * 12);
  p.face = w.home[2] = o.yaw;
  if (p.move !== o.move) {
    setMove(w, o.move, Math.max(0, -o.t));
    if (o.t > 0) p.t = p.fadeAt = o.t;
  } else if (Math.abs(p.t - o.t) > 0.2) p.t = o.t;
  w.vy = 0;
  w.hop = Math.max(0, w.hop + ((o.age < 0.4 ? o.hop : 0) - w.hop) * (1 - Math.exp(-22 * dt)));
  if (w.hop < 0.01) w.hop = 0;
  followThrough(w, dt);
  // the arms brought to a ball that's theirs, as it comes
  const f = g.fly;
  if (spike.phase !== 'rally' || !f || g.plan?.k !== k || !ARMS.includes(p.move)) return;
  const soon = Math.min(g.plan.t, Math.max(0, Math.hypot(f.x - w.x, f.z - w.z) - 0.4) / Math.max(2, Math.hypot(f.vx, f.vy, f.vz)));
  if (soon < 0.3) reachFor(w, p.move === 'bump' || p.move === 'dive' ? 'forearms' : p.move === 'set' ? 'fingers' : 'palm', f.x, f.y, f.z, R, -1, strikeWeight(-soon));
}

/* --- Points, the game --------------------------------------------------------------------------- */

/** Side `team` loses the rally (or, serving, misses a serve) */
function lose(team: number, why: string) {
  if (spike.phase !== 'rally') return;
  if (net) {
    // (that's how it looks from here; it's for one of you to call: tellThem)
    if (!N.dead) Object.assign(N, { dead: { team, why }, call: patience() });
    return;
  }
  lost(team, why);
}
function lost(team: number, why: string) {
  spikeStats.faults[why] = (spikeStats.faults[why] ?? 0) + 1;
  if (g.serveLive && team === teamOf(g.server)) {
    g.serveLive = false;
    if (g.faults === 0) {
      if (net) tell(SAY.fault, N.played, Math.max(0, WHYS.indexOf(why)));
      secondServe(why);
      return;
    }
    why = why === 'Missed the net' || why === 'Off the rim' || why === 'Rolled off the net' ? 'Double fault' : why;
  }
  pointTo(1 - team, why);
}

/** The first serve missed: another go */
function secondServe(why: string) {
  g.serveLive = false;
  g.faults = 1;
  g.again = true;
  endRally();
  g.t = 0.6;
  if (spike.on) sfx('whistle', g.cx, g.gy + 1.5, g.cz, 0.6);
  say(`${why} · second serve`, 'info');
}

/** (for the tests' log: who lost it, on which touch, and whose ball it was meant to be) */
const loserTag = () => `${g.side}/${g.last}/${g.touches}/${g.netHits}/${g.plan ? g.plan.k : -1}/s${g.smashBy}/q${g.smashQ < 0 ? 'x' : g.smashQ > 0.95 ? 'P' : g.smashQ > 0.6 ? 'G' : 'B'}`;

function endRally() {
  spike.phase = 'point';
  g.t = 0;
  g.plan = null;
  g.pending = null;
  g.toss = null;
  spike.cue = null;
  // (dead: it rolls on till someone goes and gets it for the next serve)
  takeBack();
}

/** (`told`: how that leaves things, if it's another of you who says so) */
function pointTo(team: number, why: string, told?: number[]) {
  g.serveLive = false;
  g.faults = 0;
  g.again = false;
  g.score[team]++;
  spikeStats.points++;
  if (spikeStats.log.length < 2000) spikeStats.log.push(`${team === 0 ? 'us' : 'them'} ${why} by-${loserTag()}`);
  // the side that wins it serves; when the serve comes over, their other player
  if (team !== teamOf(g.server)) {
    g.server = g.next[team];
    g.next[team] ^= 1;
  }
  const s = g.score[team];
  const o = g.score[1 - team];
  if ((s >= SPIKE_TO && s - o >= 2) || s >= CAP) g.winner = team;
  if (net) {
    N.played++;
    if (told) stands(told);
    else tell(SAY.point, knownTeam(team), Math.max(0, WHYS.indexOf(why)), ...standing());
  }
  endRally();
  syncScore();
  if (spike.on) {
    const f = g.fly;
    sfx('whistle', f?.x ?? g.cx, g.gy + 1.5, f?.z ?? g.cz, 0.8);
    if (team === 0) {
      const w = g.npc[0];
      sfx('cheer', w.x, w.y + 1.6, w.z, 0.7);
      if (free(w)) {
        setMove(w, 'cheer');
        w.vy = 2.2;
        w.hop = 0.01;
      }
    }
    say(`${why} · ${g.score[0]}–${g.score[1]}`, team === 0 ? 'good' : 'bad');
  }
  changed();
}

/* --- One frame ------------------------------------------------------------------------------ */

export function stepSpike(dt: number, you: LawnYou) {
  if (!g.court || g.npc.length < 4 || dt <= 0) return;
  dt = Math.min(dt, 0.05);
  // gone (the crowd's been filled again without them): nothing to play
  g.check -= dt;
  if (g.check <= 0) {
    g.check = 1;
    if (g.npc.some((w) => !people.includes(w))) {
      if (spike.on) endSpike();
      g.npc = [];
      return;
    }
  }
  const far = Math.hypot(you.x - g.cx, you.z - g.cz);
  if (!spike.on && far > 220) return;
  if (spike.on && far > 40) {
    endSpike();
    return;
  }
  g.you.x = you.x;
  g.you.z = you.z;
  g.you.y = you.y - you.up;
  g.facing = you.facing;
  g.t += dt;
  g.now += dt;
  for (const w of g.npc) {
    w.play!.t += dt;
    // (busy playing: they don't stop to wave at you as you come by)
    w.met = true;
  }

  if (spike.on) {
    // your press waits a moment for the ball
    // (the first press counts: pressing again while it waits doesn't start it over)
    // (and pressing over and over isn't timing it: a press that comes hard on the heels of
    // another is played as early, whenever the ball arrives)
    if (you.hit || you.alt) {
      if (!g.pending) g.pending = { alt: you.alt, t: 0, mashed: g.now - g.pressAt < MASH };
      else g.pending.mashed = true;
      g.pressAt = g.now;
    } else if (g.pending && (g.pending.t += dt) > BUFFER) g.pending = null;
    g.sinceYou += dt;
    g.lunge = Math.max(0, g.lunge - dt);
  }

  if (net) {
    for (let k = 1; k < 4; k++) if (elsewhere(k)) stepElsewhere(k, dt);
    // (put right, a little at a time, where word of it had it somewhere else)
    const b = spike.ball;
    if (b?.shift) {
      const e = Math.exp(-15 * dt);
      b.shift = Math.hypot(...b.shift) < 0.01 ? undefined : [b.shift[0] * e, b.shift[1] * e, b.shift[2] * e];
    }
  }
  const flown = spike.phase === 'rally' ? flightTime(dt) : dt;
  switch (spike.phase) {
    case 'serve':
      stepServe(dt, you);
      break;
    case 'rally':
      stepBall(flown);
      if (g.plan) g.plan.t -= flown;
      if (spike.phase !== 'rally') break;
      if (spike.on) stepYou(you, dt);
      if (spike.on) anticipate(you);
      if (spike.phase !== 'rally') break;
      stepPeople(dt);
      break;
    case 'point':
      stepBall(dt);
      stepHand(dt);
      toSpots(dt, g.t < 0.6 ? 1.2 : 2.6);
      if (g.t > 1.6) {
        if (g.winner >= 0) {
          spike.phase = 'over';
          g.t = 0;
          spike.winner = g.winner === 0 ? 'us' : 'them';
          if (spike.hard && g.winner === 0) spike.beat = beatHard('spike') ? 'first' : 'again';
          if (spike.on) {
            sfx('buzzer', g.cx, g.gy + 2, g.cz);
            if (g.winner === 0) sfx('cheer', g.npc[0].x, g.npc[0].y + 1.6, g.npc[0].z, 1.3);
            say(g.winner === 0 ? 'You win!' : `${spike.them} win`, g.winner === 0 ? 'good' : 'bad');
          }
          changed();
        } else enterServe();
      }
      break;
    case 'over':
      stepBall(dt);
      stepHand(dt);
      toSpots(dt, 1.5);
      for (const k of [0, 1, 2, 3]) {
        const w = g.npc[k];
        if (isYou(k) || elsewhere(k) || teamOf(k) !== g.winner || !free(w) || w.play!.move === 'cheer') continue;
        if (Math.random() < dt * 0.6) {
          setMove(w, 'cheer');
          w.vy = 2.4;
          w.hop = 0.01;
        }
      }
      // on their own, they just start another
      if (!spike.on && g.t > 5) {
        newMatch(Math.random() < 0.5 ? 0 : 2);
        enterServe();
      }
      break;
  }
  stepSpin(dt);
  // the net springs back
  if (spike.dip !== 0 || g.dipV !== 0) {
    g.dipV += (-420 * spike.dip - 16 * g.dipV) * dt;
    spike.dip += g.dipV * dt;
    if (Math.abs(spike.dip) < 1e-4 && Math.abs(g.dipV) < 1e-3) spike.dip = g.dipV = 0;
  }
  // moves wind down
  for (const w of g.npc) {
    const p = w.play!;
    if ((p.move === 'slap' || p.move === 'bump' || p.move === 'set' || p.move === 'spike' || p.move === 'underhand') && p.t > (p.move === 'spike' ? 1.0 : 0.7)) setMove(w, 'none');
    if (p.move === 'dive' && p.t > 1.2) setMove(w, 'none');
    if ((p.move === 'pickup' || p.move === 'catch') && p.t > 0.6) setMove(w, 'none');
    if (p.move === 'cheer' && p.t > 1.3) setMove(w, 'none');
    if (p.move === 'none' && p.pace < 0.3 && p.t > 0.2) setMove(w, 'ready');
    if (p.move === 'ready' && p.pace > 1.5) setMove(w, 'none');
  }
  if (spike.on) {
    stepWatcher(dt);
    yourArms(dt);
    placeCamera(dt, you);
    hints(you);
    if (net) tellThem(dt, you);
  }
}

/** The one watching: beside the lawn, out of the way, facing the net */
function stepWatcher(dt: number) {
  const w = g.npc[0];
  const p = w.play!;
  const a = spotOf(0) + 1.25;
  // (from the far side, the way round the net, not through it)
  walk(0, g.cx + Math.cos(a) * (SPIKE.room + 2), g.cz + Math.sin(a) * (SPIKE.room + 2), 2.5, dt, true);
  if (p.move !== 'cheer' && p.move !== 'ready' && p.pace < 0.3) setMove(w, 'ready');
}

/** Everyone walks back toward their spots for the next serve */
function toSpots(dt: number, speed: number) {
  for (let k = 0; k < 4; k++) {
    if (isYou(k) || fetching(k)) continue;
    const [x, z] = home(k, startR(k));
    walk(k, x, z, speed, dt, true);
  }
}

/** Slot k (not you) heads for (tx, tz), round the net, never into it */
function walk(k: number, tx: number, tz: number, speed: number, dt: number, faceNet = false) {
  if (elsewhere(k)) return;
  const w = g.npc[k];
  const p = w.play!;
  [tx, tz] = roundNet(w.x, w.z, tx, tz);
  // (shoved back off their stride by someone in the way: a step to their right to get by, as
  // people do; two going opposite ways round the net would otherwise stand nose to nose)
  const shove = Math.hypot(w.x - w.home[0], w.z - w.home[1]);
  const go = Math.hypot(tx - w.x, tz - w.z);
  if (shove > 0.3 && go > 1e-3) {
    const side = Math.min(shove, 0.8, go * 0.5) / go;
    const rx = (tz - w.z) * side;
    const rz = -(tx - w.x) * side;
    tx += rx;
    tz += rz;
  }
  p.tx = tx;
  p.tz = tz;
  p.speed = speed;
  const b = spike.ball;
  p.face = faceNet || !b ? yawTo(w.x, w.z, g.cx, g.cz) : yawTo(w.x, w.z, b.x, b.z);
  glide(k, dt);
  // shoved toward the net by someone beside them (the crowd's elbow room
  // moves them off their spot for a while): straight back out of it
  const ox = w.x - g.cx;
  const oz = w.z - g.cz;
  const od = Math.hypot(ox, oz);
  if (od < CLEAR && od > 1e-3) {
    const push = Math.min(CLEAR - od, 4 * dt);
    w.ox += (ox / od) * push;
    w.oz += (oz / od) * push;
    w.x += (ox / od) * push;
    w.z += (oz / od) * push;
  }
}

/**
 * Slot k (not you) a frame on toward where they're heading (play.tx, tz):
 * speeding up at ACCEL to as fast as they're going (play.speed), or as fast
 * as they can still pull up by the spot, and slowing at BRAKE, so they get
 * going and stop like people, not like pieces on a board. Facing the way
 * they run when they're moving, else where they want to look (play.face).
 * In a dive they carry on through the air as they went, and are down on
 * the grass a moment after.
 */
function glide(k: number, dt: number) {
  const w = g.npc[k];
  const p = w.play!;
  const vx = g.vx;
  const vz = g.vz;
  if (w.react !== Act.None || w.fall > 0) {
    // (knocked about by you: the crowd has them; they stop)
    vx[k] = vz[k] = 0;
    p.pace = 0;
    return;
  }
  if (g.dive[k] > 0) {
    g.dive[k] -= dt;
    // flying, then sliding to a stop on the grass
    const k2 = w.hop > 0 ? 1 : Math.exp(-dt * 9);
    vx[k] *= k2;
    vz[k] *= k2;
  } else if (w.hop > 0) {
    // (a jump for joy: on the spot)
    vx[k] *= Math.exp(-dt * 10);
    vz[k] *= Math.exp(-dt * 10);
  } else {
    const dx = p.tx - w.home[0];
    const dz = p.tz - w.home[1];
    const d = Math.hypot(dx, dz);
    const want = d > 0.02 ? Math.min(p.speed, Math.sqrt(2 * BRAKE * (d - 0.02))) : 0;
    let ax = (d > 1e-6 ? (dx / d) * want : 0) - vx[k];
    let az = (d > 1e-6 ? (dz / d) * want : 0) - vz[k];
    const a = Math.hypot(ax, az);
    // speeding up along the way they're going, braking otherwise
    const along = vx[k] * ax + vz[k] * az >= 0;
    const most = (along ? ACCEL : Math.max(ACCEL, BRAKE)) * dt;
    if (a > most) {
      ax *= most / a;
      az *= most / a;
    }
    vx[k] += ax;
    vz[k] += az;
  }
  w.home[0] += vx[k] * dt;
  w.home[1] += vz[k] * dt;
  // (never into the net, however they're going: round it, what's left of the speed)
  const ox = w.home[0] - g.cx;
  const oz = w.home[1] - g.cz;
  const od = Math.hypot(ox, oz);
  if (od < CLEAR && od > 1e-6) {
    w.home[0] = g.cx + (ox / od) * CLEAR;
    w.home[1] = g.cz + (oz / od) * CLEAR;
    const vin = (vx[k] * ox + vz[k] * oz) / od;
    if (vin < 0) {
      vx[k] -= (vin * ox) / od;
      vz[k] -= (vin * oz) / od;
    }
  }
  const v = Math.hypot(vx[k], vz[k]);
  p.pace = v;
  // facing the way they run (but a shuffle sideways or back still faces the ball)
  const far = Math.hypot(p.tx - w.home[0], p.tz - w.home[1]);
  w.home[2] = (v > 2.2 && far > 0.6) || (g.dive[k] > 0 && v > 0.8) ? Math.atan2(vx[k], vz[k]) : p.face;
}

/** A spot to head for from (x, z), the way round the net: the spot itself
    if the straight line's clear of the net, else a step round */
function roundNet(x: number, z: number, tx: number, tz: number): [number, number] {
  const ax = x - g.cx;
  const az = z - g.cz;
  let bx = tx - g.cx;
  let bz = tz - g.cz;
  const bd = Math.hypot(bx, bz);
  if (bd < CLEAR) {
    const k = CLEAR / Math.max(bd, 1e-3);
    bx = bd > 1e-3 ? bx * k : ax > 0 ? CLEAR : -CLEAR;
    bz *= bd > 1e-3 ? k : 0;
  }
  const dx = bx - ax;
  const dz = bz - az;
  const L2 = dx * dx + dz * dz;
  // (where the straight line passes nearest the middle: a spot that's
  // itself by the net is fine, a line through the net isn't)
  const s = L2 > 1e-6 ? -(ax * dx + az * dz) / L2 : 0;
  if (s <= 0 || s >= 1 || Math.hypot(ax + dx * s, az + dz * s) >= CLEAR) return [g.cx + bx, g.cz + bz];
  const a = Math.atan2(az, ax);
  const da = wrap(Math.atan2(bz, bx) - a);
  const r = Math.max(CLEAR + 0.45, Math.hypot(ax, az));
  const step = Math.sign(da || 1) * Math.min(Math.abs(da), 0.8);
  return [g.cx + Math.cos(a + step) * r, g.cz + Math.sin(a + step) * r];
}

/* --- Serving --------------------------------------------------------------------------------- */

/** How good a serve slapped now is: best with the ball falling past about
    chest high, worse higher or lower, and poor on the way up */
export function serveQuality(toss: { h: number; vh: number }): number {
  if (toss.vh > 0) return 0.25;
  return clamp(1 - Math.abs(toss.h - 1.2) / 0.6, 0.15, 1);
}

function stepServe(dt: number, you: LawnYou) {
  const k = g.server;
  // the ball on its way back (rolling, fetched, tossed over)
  if (g.fly) stepBall(dt);
  stepHand(dt);
  // the rest to their spots
  for (let j = 0; j < 4; j++) {
    if (isYou(j) || j === k || fetching(j)) continue;
    const [x, z] = home(j, startR(j));
    walk(j, x, z, 3.5, dt, true);
  }
  const b = spike.ball!;
  b.held = 'script';
  if (isYou(k)) {
    // you: the button to toss, again as it falls to slap it down
    arena.face = arena.yaw;
    if (g.hand) return;
    const ground = you.y - you.up;
    if (!g.toss) {
      const at = handOf(0);
      b.x = at[0];
      b.y = at[1];
      b.z = at[2];
      // (left standing there long enough, it's tossed for you; not from inside the circle)
      const behind = Math.hypot(you.x - g.cx, you.z - g.cz) >= SPIKE.noServe;
      if (g.t > 0.3 && behind && (g.pending || g.t > 12)) {
        g.pending = null;
        g.toss = { h: 0.95, vh: 3.4, t: 0 };
        g.tossAt = [you.x, you.z];
        spinAlong(b, -Math.sin(arena.yaw), -Math.cos(arena.yaw), SPIN_TOSS);
        if (net) tell(SAY.toss, known(k));
        setPose('toss');
        g.poseT = 0;
      }
      return;
    }
    const fx = -Math.sin(arena.yaw);
    const fz = -Math.cos(arena.yaw);
    const toss = g.toss;
    toss.t += dt;
    toss.vh -= G * dt;
    toss.h += toss.vh * dt;
    // (from where it left your hand, out in front of you as it goes up)
    const u = Math.min(1, toss.t / 0.25);
    const ox = fx * 0.3 + fz * 0.2;
    const oz = fz * 0.3 - fx * 0.2;
    b.x = you.x + ox + (fx * 0.35 - ox) * u;
    b.z = you.z + oz + (fz * 0.35 - oz) * u;
    b.y = ground + toss.h;
    // (and served for you, softly, if it's been an age)
    if ((g.pending && toss.t > 0.12) || (g.t > 12 && toss.vh < 0 && toss.h < 1.2)) {
      const auto = !g.pending;
      g.pending = null;
      serve(0, auto ? 0.3 : serveQuality(toss), auto ? 0 : you.aimX, auto ? 0 : you.aimY);
      return;
    }
    if (toss.h < 0.95 && toss.vh < 0) {
      // let it drop back into your hand: go again
      g.toss = null;
      g.tossAt = null;
      setPose('none');
    }
    return;
  }
  // one of them: to the spot, toss it, slap it down as it falls
  const w = g.npc[k];
  const [hx, hz] = home(k, SERVE_R);
  if (!fetching(k)) walk(k, hx, hz, 3.5, dt, true);
  if (g.hand) return;
  if (!g.toss) {
    const at = handOf(k);
    b.x = at[0];
    b.y = at[1];
    b.z = at[2];
    reachFor(w, 'hold', b.x, b.y, b.z, R * SHOWN, -1);
    const ready = Math.hypot(w.x - hx, w.z - hz) < 0.3 && w.play!.pace < 0.4;
    // (and you about where you should be, or it's been long enough)
    const theirs = elsewhere(k);
    const youReady = !spike.on || g.t > 3.5 || ALL.every((j) => !human(j) || atHome(j));
    if (!theirs && ((ready && youReady && g.t > (g.again ? 0.6 : 0.9)) || g.t > 6)) {
      g.toss = { h: 0.95, vh: 3.4, t: 0 };
      spinAlong(b, Math.sin(w.yaw), Math.cos(w.yaw), SPIN_TOSS);
      if (net) tell(SAY.toss, known(k));
      setMove(w, 'underhand');
    }
    return;
  }
  const fx = Math.sin(w.yaw);
  const fz = Math.cos(w.yaw);
  const toss = g.toss;
  toss.t += dt;
  toss.vh -= G * dt;
  toss.h += toss.vh * dt;
  const u = Math.min(1, toss.t / 0.25);
  const ox = fx * 0.3 - fz * 0.2;
  const oz = fz * 0.3 + fx * 0.2;
  b.x = w.x + ox + (fx * 0.35 - ox) * u;
  b.z = w.z + oz + (fz * 0.35 - oz) * u;
  b.y = w.y + toss.h;
  // off the hand as it goes up, then the palm down on it as it falls
  if (toss.t < 0.12) reachFor(w, 'hold', b.x, b.y, b.z, R * SHOWN, -1, 1 - toss.t / 0.12);
  else reachFor(w, 'palm', b.x, b.y, b.z, R * SHOWN, -1, strikeWeight(-Math.max(0, (toss.vh + 1.4) / G)));
  if (elsewhere(k)) {
    // (when it's hit's theirs to say; or let drop, back in their hand)
    if (toss.h < 0.95 && toss.vh < 0) {
      g.toss = null;
      setMove(w, 'ready');
    }
    return;
  }
  if (toss.vh < -1.4) serve(k, pro(k) ? rand(PRO.serve[0], PRO.serve[1]) : rand(0.55, 1), (pro(k) ? 1.5 : 1) * rand(-0.6, 0.6), rand(-0.5, 0.6));
}

const ALL = [0, 1, 2, 3];
/** About where they should be to start a point */
function atHome(k: number): boolean {
  const [x, z] = posOf(k);
  const [hx, hz] = home(k, startR(k));
  return Math.hypot(x - hx, z - hz) < 1.2;
}

/** Slot k slaps the serve down onto the net toward the one opposite */
function serve(k: number, q: number, aimX: number, aimY: number) {
  const b = spike.ball!;
  const P = { x: b.x, y: b.y, z: b.z };
  const speed = SERVE[0] + (SERVE[1] - SERVE[0]) * q + 0.5 * clamp(aimY, -1, 1);
  const err = 0.05 + (1 - q) * 0.3;
  launchSmash(P, speed, clamp(aimX, -1, 1) * 0.45, err, posOf(k));
  spinOff('serve');
  spike.phase = 'rally';
  g.t = 0;
  g.toss = null;
  g.tossAt = null;
  g.side = teamOf(k);
  g.touches = 1;
  g.last = k;
  g.netHits = 0;
  g.toNet = true;
  g.serveLive = true;
  if (net) g.smashBy = -1;
  spikeStats.touches++;
  sfx('slap', P.x, P.y, P.z, 0.8 + q * 0.5);
  if (isYou(k)) {
    setPose('slap');
    g.poseT = 0;
    g.sinceYou = 0;
  } else {
    setMove(g.npc[k], 'slap');
    struck(g.npc[k], 'palm', P.x, P.y, P.z, R * SHOWN, -1);
  }
  syncScore();
  replan();
  if (net) sayTouch(k, 'serve', known(k), -1);
  changed();
}

/* --- You ------------------------------------------------------------------------------------- */

/** Out past the rim: nobody plays a ball that's still over the net */
const offNet = (f: Fly) => Math.hypot(f.x - g.cx, f.z - g.cz) > SPIKE.rim + 0.12;

/** Whether the ball's where your hands can get it: a big step to either
    side, from the grass to over your head (higher in a jump) */
function inReach(you: LawnYou, f: Fly): { d: number; hb: number } | null {
  const d = Math.hypot(f.x - you.x, f.z - you.z);
  const hb = f.y - (you.y - you.up);
  const top = HIGH + (you.airborne ? JUMP_REACH : 0);
  return d <= REACH && hb >= LOW && hb <= top && offNet(f) ? { d, hb } : null;
}

/** Your touch, if it's yours to play: the button pressed (or pressed a moment ago) with the
    ball in reach. A press that's waiting doesn't swing at the first bit of the ball it can get:
    it waits for it to come to you (dropping, at about the height you'd want it, or about to get
    away), so pressing early is fine. How well it's struck comes from where the ball was when you
    hit it (at the end of your reach, too high or down by your feet, worse), not from when you
    pressed. Pressing nothing, a first touch that comes right to you is played for you, softly. */
function stepYou(you: LawnYou, dt: number) {
  const f = g.fly;
  if (!f || g.side !== 0 || (g.netHits === 0 && g.toNet) || (net && N.dead)) return;
  const r = inReach(you, f);
  if (!r) {
    // just out of reach, low and about to land, the button pressed: a dive at it
    const pd = g.pending;
    if (!pd || you.airborne || g.lunge > 0 || f.vy >= 0 || !offNet(f) || (g.last === 0 && g.sinceYou < SAME_PRESS)) return;
    const dx = f.x - you.x;
    const dz = f.z - you.z;
    const d = Math.hypot(dx, dz);
    const hb = f.y - (you.y - you.up);
    if (d > REACH + DIVE_YOU || hb < LOW || hb > 1.1 || hb / -f.vy > 0.3) return;
    g.lunge = 0.35;
    g.lungeX = dx / d;
    g.lungeZ = dz / d;
    const kind = pd.alt || g.touches >= 2 ? 'smash' : 'pop';
    touch(0, kind, { stretch: 1, q: 0.2, aimX: 0, aimY: -1, jump: false, auto: false });
    setPose('dive');
    g.poseT = 0;
    g.faceT = 0.5;
    g.face = Math.atan2(-dx, -dz);
    g.pending = null;
    sfx('turf', you.x, you.y, you.z, 0.6);
    return;
  }
  const pd = g.pending;
  if (pd) {
    // the press that played your last touch doesn't play another
    if (g.last === 0 && g.sinceYou < SAME_PRESS) {
      g.pending = null;
      return;
    }
    // now, or a moment on: next frame, will it be nearer, still in reach, still coming down to a good height?
    const nx = f.x + f.vx * dt - you.x;
    const nz = f.z + f.vz * dt - you.z;
    const ny = f.y + f.vy * dt - (you.y - you.up);
    const closing = Math.hypot(nx, nz) < r.d - 1e-4;
    const later = closing && ny > 0.55 && Math.hypot(nx, nz) <= REACH && (f.vy > 0 || r.hb > 1.25) && pd.t < BUFFER - dt;
    if (later) return;
    const stretch = clamp((r.d - 0.55) / (REACH - 0.55), 0, 1);
    // struck about waist to head high is best; down at your feet or up at full stretch, worse
    const height = r.hb < 0.7 ? (0.7 - r.hb) / 0.65 : r.hb > 1.7 ? (r.hb - 1.7) / 0.5 : 0;
    // and the timing: pressed just as it gets to you is best; pressed early it waited for the
    // ball, and you're not set for it (a press long before is as good as a guess); pressed
    // late, it's dropped to your knees
    const early = pd.t;
    const late = f.vy < 0 && r.hb < 0.95;
    const how = late ? 'late' : pd.mashed ? 'early' : early < PERFECT && height === 0 ? 'perfect' : early < GOOD ? 'good' : 'early';
    const timing = how === 'perfect' ? 1 : how === 'good' ? 0.75 : 0.4;
    const q = clamp(Math.min(1 - 0.6 * height - 0.35 * stretch, timing), 0.1, 1);
    timed(how);
    const nearNet = Math.hypot(f.x - g.cx, f.z - g.cz) < 0.85 && r.hb > 0.7 && r.hb < 1.8;
    const kind = pd.alt || g.touches >= 2 || nearNet ? 'smash' : 'pop';
    touch(0, kind, { stretch, q, aimX: you.aimX, aimY: you.aimY, jump: you.airborne, auto: false });
    g.pending = null;
    return;
  }
  // pressed nothing: a first touch that's come right to you is scrambled up at the last
  // moment, just before it lands (a poor one: you get it up, no more)
  if (g.touches === 0 && g.last !== 0 && r.d < AUTO && r.hb > 0.2 && r.hb < 0.5 && f.vy < 0 && g.plan?.k === 0) {
    touch(0, 'pop', { stretch: 0, q: 0.15, aimX: 0, aimY: 0, jump: false, auto: true });
  }
}

/* Your arms get to the ball before it gets to you (as in the volleyball):
   each touch's move has its wind-up before the moment the ball's struck, so
   it begins as the ball comes (the plan knows when), runs up to just short
   of the touch and waits; the touch takes it on through. The move's the one
   for what you look about to do: a smash (Q down, or the third touch) is a
   slap down, a swing in the air; anything else a pass off the forearms if
   it's coming in low, off the fingers if not. */

/** where each move waits for the ball (seconds from its touch) */
const WAIT: Record<'bump' | 'set' | 'slap' | 'spike', number> = { bump: -0.07, set: -0.07, slap: -0.08, spike: -0.1 };

function anticipate(you: LawnYou) {
  const f = g.fly;
  const pl = g.plan;
  let want: typeof g.ant = null;
  let left = 0;
  // (yours by the plan; or nobody's been picked yet and it isn't your own touch coming back down)
  const mine = pl ? pl.k === 0 : g.last !== 0;
  if (spike.phase === 'rally' && f && mine && g.side === 0 && !(g.netHits === 0 && g.toNet) && g.lunge <= 0 && !(g.last === 0 && g.sinceYou < SAME_PRESS) && offNet(f)) {
    // how long till it's down to where you'd meet it (the plan's moment, or its own fall to chest height)
    const meet = pl ? pl.h : 1.15;
    const hb = f.y - (you.y - you.up);
    const fall = f.vy * f.vy + 2 * G * (hb - meet);
    left = pl ? pl.t : hb <= meet ? (f.vy < 0 && hb > meet - 0.5 ? 0 : 9) : (f.vy + Math.sqrt(Math.max(0, fall))) / G;
    const near = Math.min(pl ? Math.hypot(pl.x - you.x, pl.z - you.z) : 9, Math.hypot(f.x + f.vx * left - you.x, f.z + f.vz * left - you.z)) < REACH + 0.35;
    if (near && left > -0.15) {
      const smash = !!g.pending?.alt || g.touches >= 2;
      want = smash ? (you.airborne ? 'spike' : 'slap') : meet < 1.0 ? 'bump' : 'set';
    } else if (g.ant && Math.hypot(f.x - you.x, f.z - you.z) < REACH + 0.8 && hb > 0.15) want = g.ant;
  }
  if (!want) {
    // (not coming, or gone by: the move's let go, and plays out)
    g.ant = null;
    return;
  }
  if (g.ant !== want) {
    if (left > LAWN_LEAD[want]) return;
    // (a swing you're already through isn't begun again)
    if (arena.pose === want && arena.poseT > 0) return;
    const lead = Math.max(0.03, Math.min(left, LAWN_LEAD[want]));
    setPose(want, lead);
    g.poseT = -lead;
    g.ant = want;
  }
  const hold = WAIT[want];
  if (arena.pose === want && arena.poseT > hold) arena.poseT = hold;
  if (g.poseT > hold) g.poseT = hold;
}

/** Your arms back down after a touch; facing the net a moment after one */
function yourArms(dt: number) {
  g.poseT += dt;
  const b = spike.ball;
  if (g.faceT > 0) {
    g.faceT -= dt;
    arena.face = g.face;
  } else if (spike.phase === 'rally' && g.plan?.k === 0 && g.plan.t < 1.1 && b) {
    // your ball on its way: turned to it as it comes (so it's in front of you, to hit)
    arena.face = Math.atan2(-(b.x - g.you.x), -(b.z - g.you.z));
  } else if (spike.phase === 'serve' && g.hand?.stage === 'toss' && isYou(g.server) && b) {
    // and to whoever's tossing you the ball
    arena.face = Math.atan2(-(b.x - g.you.x), -(b.z - g.you.z));
  } else if (spike.phase !== 'serve') arena.face = null;
  if (arena.pose !== 'none' && arena.pose !== 'toss' && g.poseT > ((LAWN_END as Record<string, number>)[arena.pose] ?? 0.55)) setPose('none');
  if (arena.pose === 'toss' && !g.toss && g.poseT > 0.3) setPose('none');
}

/** The camera: behind you on the line from the net through you, up high,
    looking between the net and the ball (eased round as you go round) */
function placeCamera(dt: number, you: { x: number; z: number; y: number; up: number }) {
  const want = Math.atan2(you.z - g.cz, you.x - g.cx);
  if (!g.camSet) {
    g.camA = want;
    g.camSet = true;
  } else {
    // (it holds still while you're near enough behind it, so running to the
    // ball doesn't swing the whole view; gone further round, it comes after you)
    const d = wrap(want - g.camA);
    const over = Math.sign(d) * Math.max(0, Math.abs(d) - CAM_SLACK);
    g.camA = wrap(g.camA + clamp(over * Math.min(1, dt * 2.5), -1.4 * dt, 1.4 * dt));
  }
  const nx = Math.cos(g.camA);
  const nz = Math.sin(g.camA);
  const c = arena.cam;
  let cx = you.x + nx * CAM.back - nz * CAM.side;
  let cz = you.z + nz * CAM.back + nx * CAM.side;
  let cy = you.y - you.up + CAM.high;
  if (dt > 0 && !arena.cut) {
    // (running round the net, the swing comes on top of your own speed: never a lurch)
    const m = Math.hypot(cx - c.x, cy - c.y, cz - c.z);
    if (m > CAM_RUN * dt) {
      const k = (CAM_RUN * dt) / m;
      cx = c.x + (cx - c.x) * k;
      cy = c.y + (cy - c.y) * k;
      cz = c.z + (cz - c.z) * k;
    }
  }
  c.x = cx;
  c.y = cy;
  c.z = cz;
  // between the net and the ball, mostly the net
  const b = spike.ball;
  let lx = g.cx;
  let lz = g.cz;
  let ly = g.gy + 0.3;
  if (b && spike.phase !== 'serve') {
    let bx = b.x - g.cx;
    let bz = b.z - g.cz;
    const bd = Math.hypot(bx, bz);
    if (bd > 3) {
      bx *= 3 / bd;
      bz *= 3 / bd;
    }
    lx += bx * 0.4;
    lz += bz * 0.4;
    ly += (clamp(b.y - g.gy, 0, 3) - 0.3) * 0.35;
  }
  if (dt === 0 || arena.cut) {
    g.lx = lx;
    g.ly = ly;
    g.lz = lz;
  } else {
    // eased, and never faster than a quick turn of the head
    let mx = (lx - g.lx) * Math.min(1, dt * 3);
    let my = (ly - g.ly) * Math.min(1, dt * 3);
    let mz = (lz - g.lz) * Math.min(1, dt * 3);
    const m = Math.hypot(mx, my, mz);
    if (m > LOOK * dt) {
      mx *= (LOOK * dt) / m;
      my *= (LOOK * dt) / m;
      mz *= (LOOK * dt) / m;
    }
    g.lx += mx;
    g.ly += my;
    g.lz += mz;
  }
  c.lx = g.lx;
  c.ly = g.ly;
  c.lz = g.lz;
  c.fov = arena.aspect > 0 && arena.aspect < 1 ? CAM.fovTall : CAM.fov;
  // W toward the net
  arena.yaw = Math.atan2(nx, nz);
}

/** which sides spread out this frame (kept, not made anew each frame) */
const SPREAD = [false, false];

/** The line of what to press now, and the pull toward your ring */
function hints(you: LawnYou) {
  let p = '';
  let tp = '';
  const ph = spike.phase;
  if (ph === 'serve' && g.server === 0) {
    if (g.hand) p = tp = g.hand.stage === 'toss' ? 'Your serve: here it comes' : 'Your serve';
    else if (!g.toss && Math.hypot(g.you.x - g.cx, g.you.z - g.cz) < SPIKE.noServe) p = tp = 'Step back out of the circle to serve';
    else {
      p = g.toss ? 'F as it falls to serve' : 'F to toss, F again to serve';
      tp = g.toss ? 'Hit as it falls' : 'Hit to toss, Hit again to serve';
    }
  } else if (ph === 'serve') {
    p = 'Get ready: their serve';
    tp = p;
  } else if (ph === 'rally') {
    const mine = g.side === 0 && !(g.netHits === 0 && g.toNet) && g.plan?.k === 0;
    if (mine) {
      // (where you'll meet it, not where it is now: the line doesn't flick between the two
      // as the ball goes past the net on its way to you)
      const pl = g.plan;
      const nearNet = !!pl && Math.hypot(pl.x - g.cx, pl.z - g.cz) < 0.85 && pl.h > 0.7;
      if (g.touches >= 2 || nearNet) {
        p = 'F just as it reaches you: smash it onto the net';
        tp = 'Hit just as it reaches you: smash it';
      } else {
        p = 'F just as it reaches you: pop it to your mate';
        tp = 'Hit just as it reaches you: pop it up';
      }
      // (too far to get to on your feet: the button throws you at it)
      if (pl && pl.t < 0.6 && Math.hypot(pl.x - g.you.x, pl.z - g.you.z) > REACH + 0.2) {
        p = 'F to dive for it';
        tp = 'Hit to dive for it';
      }
    } else if (g.side === 0 && g.plan?.k === 1) {
      p = `${spike.mate}'s ball: get by the net`;
      tp = p;
    } else if (g.side === 1 || (g.toNet && g.netHits === 0)) {
      p = 'Read the bounce';
      tp = p;
    }
  }
  if (p !== spike.prompt || tp !== spike.touchPrompt) {
    spike.prompt = p;
    spike.touchPrompt = tp;
    changed();
  }
  // the ring that's yours: drawn gently toward it; between points, walked back to your spot
  // (a velocity Ballgames eases you toward, so your legs go: only a little of it while you
  // steer yourself, none if you steer away, none in the air)
  const cue = spike.cue;
  if (cue) cue.t = Math.max(0, g.plan ? g.plan.t : 0);
  const pull = spike.pull;
  pull.vx = pull.vz = 0;
  // your ball: run there for you (the keys aim the touch instead), to be at
  // the spot a beat before it is, and pulled up on it
  const steer = arena.steer;
  steer.on = false;
  if (cue && cue.who === 'you' && ph === 'rally' && g.lunge <= 0 && !you.airborne) {
    const dx = cue.x - you.x;
    const dz = cue.z - you.z;
    const d = Math.hypot(dx, dz);
    steer.on = true;
    if (d < 0.12) steer.vx = steer.vz = 0;
    else {
      const t = Math.max(0.12, cue.t - 0.12);
      const v = Math.min(RUN, Math.max(2.4, (d / t) * 1.15), Math.sqrt(2 * 9 * d));
      steer.vx = (dx / d) * v;
      steer.vz = (dz / d) * v;
    }
    return;
  }
  if (g.lunge > 0) {
    // diving: flung along the grass (less of a fling on top of your own running)
    const v = Math.hypot(you.aimX, you.aimY) > 0.2 ? 2.5 : 6;
    pull.vx = g.lungeX * v;
    pull.vz = g.lungeZ * v;
    return;
  }
  let tx = 0;
  let tz = 0;
  let most = 0;
  if (cue && cue.who === 'you' && ph === 'rally') {
    tx = cue.x;
    tz = cue.z;
    most = 1.6;
  } else if ((ph === 'point' && g.t > 0.7) || (ph === 'serve' && !g.toss)) {
    [tx, tz] = home(0, startR(0));
    most = 3.2;
  }
  const dx = tx - you.x;
  const dz = tz - you.z;
  const d = Math.hypot(dx, dz);
  if (most > 0 && d > 0.15 && (d < 3 || most > 2) && !you.airborne) {
    const v = Math.min(most, d * 1.6);
    let k = 1;
    const steer = Math.hypot(you.aimX, you.aimY) > 0.2;
    if (steer) {
      // (where you're steering, in the world: the keys turn with the camera)
      const sx = Math.cos(arena.yaw) * you.aimX - Math.sin(arena.yaw) * you.aimY;
      const sz = -Math.sin(arena.yaw) * you.aimX - Math.cos(arena.yaw) * you.aimY;
      k = sx * dx + sz * dz > 0 ? 0.35 : 0;
    }
    pull.vx = (dx / d) * v * k;
    pull.vz = (dz / d) * v * k;
  }
}

/* --- Them (and your mate) ------------------------------------------------------------------- */

/**
 * The players other than you in a rally: whoever's going for the ball
 * runs to meet it (after a beat to read it) and plays it; their partner
 * comes in by the net for the pop; the side waiting on the other's attack
 * spreads out across from it. Your mate also saves a ball of yours that's
 * about to land if you're nowhere near.
 */
function stepPeople(dt: number) {
  const f = g.fly!;
  const plan = g.plan;
  const planTeam = plan ? teamOf(plan.k) : -1;
  // a serve on its way in: everyone stays put for it but whoever's to take it
  const serveIn = g.serveLive && g.netHits === 0;
  const coming = g.toNet && g.netHits === 0;
  // a side that hasn't got the next touch spreads out across from where
  // the attack will come from: the side whose smash is on its way in, from
  // where it's going; the other, from where it'll be played
  const spread = SPREAD;
  for (let team = 0; team < 2; team++) spread[team] = !serveIn && team !== planTeam && (team !== g.side || coming);
  for (let team = 0; team < 2; team++) {
    if (!spread[team]) continue;
    const ref = team === g.side ? Math.atan2(f.vz, f.vx) : plan ? Math.atan2(plan.z - g.cz, plan.x - g.cx) : Math.atan2(f.z - g.cz, f.x - g.cx);
    const s0: [number, number] = [g.cx + Math.cos(ref + Math.PI + 0.75) * 2.5, g.cz + Math.sin(ref + Math.PI + 0.75) * 2.5];
    const s1: [number, number] = [g.cx + Math.cos(ref + Math.PI - 0.75) * 2.5, g.cz + Math.sin(ref + Math.PI - 0.75) * 2.5];
    // each to the nearer spot (you take yours, your mate the other)
    const a = team * 2;
    const [ax, az] = posOf(a);
    const [bx, bz] = posOf(a + 1);
    const cross = Math.hypot(ax - s0[0], az - s0[1]) + Math.hypot(bx - s1[0], bz - s1[1]);
    const straight = Math.hypot(ax - s1[0], az - s1[1]) + Math.hypot(bx - s0[0], bz - s0[1]);
    const sa = cross <= straight ? s0 : s1;
    const sb = cross <= straight ? s1 : s0;
    if (!isYou(a)) walk(a, sa[0], sa[1], 4.5, dt);
    walk(a + 1, sb[0], sb[1], 4.5, dt);
  }
  for (let k = 0; k < 4; k++) {
    if (isYou(k) || elsewhere(k)) continue;
    const w = g.npc[k];
    followThrough(w, dt);
    if (plan && plan.k === k) {
      // going for it: a beat to read it (on their toes, a half step), then flat out
      const tx = plan.x + plan.ox;
      const tz = plan.z + plan.oz;
      if (plan.react > 0) {
        plan.react -= dt;
        walk(k, w.x + (tx - w.x) * 0.05, w.z + (tz - w.z) * 0.05, 1.5, dt);
      } else walk(k, tx, tz, helps(k) ? MATE_RUN : NPC_RUN, dt);
      const hb = f.y - w.y;
      const d = Math.hypot(f.x - w.x, f.z - w.z);
      const diving = g.dive[k] > 0;
      const reach = NPC_REACH + (diving ? DIVE_REACH : 0);
      // not going to make it on their feet: a dive at it (made, or not)
      const left = Math.hypot(tx - w.x, tz - w.z);
      if (!diving && !plan.lunged && plan.react <= 0 && plan.t < 0.32 && left > NPC_REACH * 0.8 && left < 3 && (plan.get || plan.t < 0.2) && clearOfNet(w.x, w.z, tx, tz)) {
        plan.lunged = true;
        dive(k, tx, tz, plan.t);
      }
      // the arms to it as it comes: the forearms under a low one, the
      // fingers over a set, the palm on one to be slapped down
      // (how soon: the plan's moment, or sooner if it's already right there)
      const soon = Math.min(plan.t, Math.max(0, d - 0.4) / Math.max(2, Math.hypot(f.vx, f.vy, f.vz)));
      // (and the move itself begun before the ball's there, its wind-up first)
      if (plan.get && plan.react <= 0 && !diving && soon > 0.03 && free(w)) {
        const kind = npcKind(k, f.x, f.z, hb, plan.roll);
        const move: Move = kind === 'smash' ? (plan.h > 1.9 ? 'spike' : 'slap') : plan.h < 1.0 ? 'bump' : 'set';
        if (move !== 'spike' && soon <= LAWN_LEAD[move] && w.play!.move !== move) setMove(w, move, soon);
      }
      if (plan.get && soon < 0.3 && plan.react <= 0) reachFor(w, armsFor(npcKind(k, f.x, f.z, hb, plan.roll), hb), f.x, f.y, f.z, R, -1, strikeWeight(-Math.max(0, soon)));
      if (plan.get) {
        if (d <= reach && hb > 0.04 && hb < 2.4 && (plan.t <= 0.02 || (d < 0.4 && hb < plan.h + 0.3)) && offNet(f) && (free(w) || diving)) npcTouch(k, d);
      } else if (!plan.lunged && plan.t < 0.25) {
        // a lunge at it, too late
        plan.lunged = true;
        setMove(w, 'bump');
      }
      continue;
    }
    if (serveIn) {
      const [x, z] = home(k, startR(k));
      walk(k, x, z, 3, dt, true);
      continue;
    }
    if (spread[teamOf(k)]) continue;
    // their partner's: in by the net on their side, ready for the pop
    const [x, z] = posOf(k);
    let ux = x - g.cx;
    let uz = z - g.cz;
    const ud = Math.hypot(ux, uz) || 1;
    ux /= ud;
    uz /= ud;
    // (and not where their partner is: two can't stand in one spot, and the
    // crowd's shoving would push one of them into the net)
    let sx = g.cx + ux * 1.4;
    let sz = g.cz + uz * 1.4;
    const [mx, mz] = posOf(k ^ 1);
    if (Math.hypot(mx - sx, mz - sz) < 1.1) {
      const side = (mx - g.cx) * uz - (mz - g.cz) * ux > 0 ? -1 : 1;
      const c = Math.cos(0.9 * side);
      const sn = Math.sin(0.9 * side);
      sx = g.cx + (ux * c - uz * sn) * 1.4;
      sz = g.cz + (ux * sn + uz * c) * 1.4;
    }
    walk(k, sx, sz, 4, dt);
    // your mate: a ball of yours about to land, with you nowhere near, saved
    if (helps(k) && plan?.k === (k ^ 1) && g.side === teamOf(k) && !coming && g.last !== k && g.touches < 3 && f.vy < 0 && free(w)) {
      const hb = f.y - w.y;
      const d = Math.hypot(f.x - w.x, f.z - w.z);
      if (d < NPC_REACH && hb > 0.1 && hb < 0.8 && Math.hypot(f.x - mx, f.z - mz) > 1.6) npcTouch(k, d);
    }
  }
}

/** Whether the straight line from (x, z) to (tx, tz) keeps clear of the net (nobody dives over it) */
function clearOfNet(x: number, z: number, tx: number, tz: number): boolean {
  const ax = x - g.cx;
  const az = z - g.cz;
  const dx = tx - x;
  const dz = tz - z;
  const L2 = dx * dx + dz * dz;
  const s = L2 > 1e-6 ? clamp(-(ax * dx + az * dz) / L2, 0, 1) : 0;
  return Math.hypot(ax + dx * s, az + dz * s) >= CLEAR;
}

/** Slot k throws themselves at (tx, tz), to get there in about `t` seconds: low and flat, off
    the ground for a moment, then down on the grass a beat before they're up again */
function dive(k: number, tx: number, tz: number, t: number) {
  const w = g.npc[k];
  const dx = tx - w.x;
  const dz = tz - w.z;
  const d = Math.hypot(dx, dz) || 1;
  const v = clamp(d / Math.max(t, 0.18), 3, 7.5);
  g.vx[k] = (dx / d) * v;
  g.vz[k] = (dz / d) * v;
  g.dive[k] = DIVE_DOWN + 0.25;
  w.vy = 1.6;
  w.hop = 0.01;
  setMove(w, 'dive');
  w.play!.face = Math.atan2(dx, dz);
  if (spike.on) sfx('turf', w.x, w.y, w.z, 0.5);
}

/** One of them plays the ball: what touch it should be */
/** The touch an NPC will make of a ball `hb` up off their feet at (x, z),
    their mind made up by `roll` */
function npcKind(k: number, x: number, z: number, hb: number, roll: number): 'pop' | 'set' | 'smash' {
  const nearNet = Math.hypot(x - g.cx, z - g.cz) < 0.9 && hb > 0.7 && hb < 1.6;
  if (g.touches >= 2) return 'smash';
  // (your mate: sets you up, yours being the next touch, and smashes the third)
  if (helps(k)) return 'set';
  if (g.touches === 0) return nearNet && roll < 0.6 ? 'smash' : 'pop';
  return roll < (nearNet ? 0.8 : 0.5) ? 'smash' : 'pop';
}

/** Which part of them meets the ball for that touch, as touch() picks the arms */
function armsFor(kind: 'pop' | 'set' | 'smash', hb: number): TouchKind {
  if (kind === 'smash') return 'palm';
  return hb < 1.0 ? 'forearms' : 'fingers';
}

function npcTouch(k: number, d: number) {
  const f = g.fly!;
  const stretch = clamp((d - 0.4) / (NPC_REACH - 0.4), 0, 1);
  const o: Touch = { stretch, q: 0.8, aimX: 0, aimY: 0, jump: false, auto: false };
  const hb = f.y - g.npc[k].y;
  touch(k, npcKind(k, f.x, f.z, hb, g.plan?.k === k ? g.plan.roll : Math.random()), o);
}

/* --- For the tests ------------------------------------------------------------------------------- */

/** For the tests only, to check the rules one at a time: the game's insides (the ball in flight,
    whose side it is, the touches and who made the last), and a touch played by slot k as it would
    be in a rally (slot 0 is you while you play, 1 your mate, 2 and 3 the two across). Nothing in
    the game uses it. */
export const spikeTesting = {
  net: () => net,
  known: (k: number) => known(k),
  owed: () => N.owed,
  dead: () => N.dead,
  state: () => g,
  touch: (k: number, kind: 'pop' | 'set' | 'smash') => touch(k, kind, { stretch: 0, q: 1, aimX: 0, aimY: 0, jump: false, auto: false }),
};
