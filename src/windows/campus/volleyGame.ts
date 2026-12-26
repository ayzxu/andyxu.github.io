/* volleyGame — grass doubles on the Cut: a 16 × 8 m court roped out on the
   lawn (lawn.ts), a net between two poles, two a side. Rally scoring to 11,
   win by 2, capped at 15; the side that wins the rally serves, and a side
   that wins the serve back sends its other player back to serve. Three
   touches a side, never the same player twice running (a block doesn't
   count), lines in, a ball over the net outside the poles or under it out.

   Four people play there all day (crowd people moved by fieldPlay.ts's
   helpers): they read the ball, pass to the net, set the other one up, jump
   and hit, sometimes go up to block, and make the mistakes people make (a
   shanked pass, a set too tight, a spike into the net or long). Press B
   nearby and you take the place of the one on your side who's nearer: they
   stand off the side line and cheer your points, and the other one's your
   partner.

   The buttons are the ones keyboard-and-mouse volleyball games have taught
   everyone (Roblox's Volleyball Legends; Switch Sports for the flow): the
   main button (F, a click, Hit on a phone) does the right touch for the
   moment, a forearm pass on the ground and a spike in the air; the second
   (Q, a right click, Set) is an overhead set on the ground and a block in
   the air. Space jumps. A pass is aimed for you (to your partner at the
   net), a set goes to your partner's hitting spot, and a spike goes where
   you hold the keys: left and right, deep and short. Your partner's always
   good: pass, and they set you a ball a metre off the net in front of you;
   jump into it and hit. There's a ring on the grass where every ball's
   coming down, coloured for whose it is, that tightens as it comes; a press
   a little early still counts as the ball arrives; you can reach a long way;
   a ball that comes right to you on the first touch is put up softly even
   if you press nothing; and the ring pulls you gently toward it when it's
   yours. A ball coming down out of your reach: press and you dive for it (a
   dig at full stretch: it goes up, not well), and you're down on the grass
   a moment before you're back on your feet. A spike timed just right is
   hammered: harder, all but undiggable, through a block's hands, the world
   slowed for a beat as it's struck and the ball alight till it bounces high
   off the grass (`fx`, drawn by LawnProps.tsx). Serve: F tosses, F again at
   the top (aim with the keys; jump for a jump serve).

   The ball's the game's own: its flight's flown here (gravity, and a light
   drag that lets a volleyball float), through the net or over the tape or
   wide of the poles, down onto the grass (the lawn's not quite flat, so the
   ground under the ball). A touch is made when and where hands can be on it
   (volleyTouch.ts: how it's met, and gives), and yours are put there by yourHands.ts. Ballgames.tsx draws it and calls stepVolley every
   frame; LawnProps.tsx draws the net, the lines and the ring (`cue`);
   VolleyHud.tsx the score. Plain numbers, no THREE, so it all runs in the
   tests. */

import { Act, cryOut, knockPerson, people, SHIRTS, type Person } from './crowdSim';
import { groundAt } from './world';
import { pitchLocal, pitchWorld } from './pitches';
import { inPatch, lawnCourts, VOLLEY, volleyNetAt, type LawnCourt } from './lawn';
import { balls, flyBall, gripBall, makeBall, quirk, rollBall, spinAlong, stillBall, turnBall, type Ball } from './ballPhysics';
import { isSeat, within } from './duelProtocol';
import { SPIKE_AIR, SPIKE_HIT } from './lawnBody';
import { openTo, smooth01, turnBody, type Turning } from './volleyBits';
import { free, holdAt, LIFE_T, player, setMove, yawTo, type Move } from './fieldPlay';
import { beatHard, isHard } from './hardMode';
import { LAWN_END, LAWN_LEAD } from './lawnMoves';
import { FLOORED, SPRAWL_REACH, SPRAWL_RUN } from './sprawl';
import { arena, leaveArena, setPose, touchYou, type ArenaPose } from './arena';
import { SoftBall } from './softBall';
import { GIVE, SOONEST, arrive, goWith, legsOnly, onBall, whenToMeet, type Hold, type Off } from './volleyTouch';
import { clearShow, hitBall, hitNet, punchIn, show, squashAt, stepShow, throwUp, timed, type Timing } from './volleyShow';
import { heldBy } from './npcMotion';
import { makeReplay, noReplays } from './replay';
import { followThrough, strikeWeight, struck, touch as reachFor, whipWeight, type TouchKind } from './contact';
import { claimArea, releaseArea } from './keepOff';
import { fovFor } from './tennisGame';
import { sfx } from './sfx';
import { sim } from './sim';

/** You, as a lawn game sees you */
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

/** First to 11, win by 2, but never past 15 */
export const VOLLEY_TO = 11;
export const VOLLEY_CAP = 15;
/** How near the lines (m) you have to be to join */
export const JOIN_RANGE_VOLLEY = 8;

type Team = 0 | 1;
type Phase = 'serve' | 'rally' | 'point' | 'over';
type Who = 'you' | 'mate' | 'them';
/** A touch on the ball: a serve, a forearm pass (or a dig), an overhead
    set, a jumping spike, a ball just put over (bumped or set), a tip, a block */
type Touch = 'serve' | 'pass' | 'set' | 'spike' | 'over' | 'tip' | 'block';

/* --- The court, in its own frame: u toward the far end (the net at 0), v to your right ------- */

const HU = VOLLEY.hu;
const HV = VOLLEY.hv;
/** how far past the lines the game takes the grass while you play (keepOff.ts),
    and how far past the side line the one you replaced stands and watches,
    clear of it */
const ROOM = 2;
const WATCH_OUT = ROOM + 1;
/** where the poles stand across (the net's ends): a ball over outside them is out */
const POLE = HV + VOLLEY.poleOut;
/** the ball's radius */
const R = 0.105;
const G = 9.81;
/** the air: a volleyball's light for its size, so it slows all the way and
    floats a little (a linear drag, per second: the flight has a closed form,
    so where a touch will send it can be worked out exactly) */
const DRAG = 0.14;

const court = {
  c: null as LawnCourt | null,
  /** which way round the frame is: your end is −u (1 if that's the court's own −u end) */
  end: 1 as 1 | -1,
  /** the ground at the court's centre: heights in the frame are over it */
  y: 0,
};

function toWorld(u: number, v: number): [number, number] {
  return pitchWorld(court.c!, u * court.end, v * court.end);
}
function toLocal(x: number, z: number): [number, number] {
  const [u, v] = pitchLocal(court.c!, x, z);
  return [u * court.end, v * court.end];
}
/** A way in the frame as a way in the world */
function velXZ(vu: number, vv: number): [number, number] {
  const [x0, z0] = toWorld(0, 0);
  const [x, z] = toWorld(vu, vv);
  return [x - x0, z - z0];
}
/** The grass here, over the court's centre (it isn't quite flat) */
function groundUV(u: number, v: number): number {
  const [x, z] = toWorld(u, v);
  return groundAt(x, z) - court.y;
}
/** The net's top here (it sags a touch in the middle) */
const netTop = (v: number) => volleyNetAt(v);
/** A ground-level target there: the ball's centre as it touches down */
const down = (u: number, v: number) => groundUV(u, v) + R;
/** Which way along u a team's half is (team 0's the −u one: yours) */
const side = (t: Team) => (t === 0 ? -1 : 1);
const other = (t: Team): Team => (t === 0 ? 1 : 0);

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
const NAMES = ['Ines', 'Bram', 'Yuki', 'Tomas', 'Freya', 'Arjun', 'Leila', 'Otto', 'Mira', 'Caspar', 'Noor', 'Felix', 'Dev', 'Maya', 'Theo', 'Rosa', 'Kai', 'Nia'];

/* --- The flight ------------------------------------------------------------------------------ */

type Flight = {
  /** where (court frame; h over the court's centre) and how fast */
  u: number;
  v: number;
  h: number;
  vu: number;
  vv: number;
  vh: number;
  /** seconds since it was last sent anywhere (a touch, the net, a block) */
  t: number;
  /** in play (not yet down, nor called) */
  live: boolean;
  /** how it was last played, by whom (a slot), how hard (m/s over the ground) */
  kind: Touch;
  by: number;
  speed: number;
  /** it's gone into the net since it was last played */
  netted: boolean;
  /** goes up by one every time its course changes (so plans know they're stale) */
  gen: number;
  /** a float serve's wobble (m: how far it's seen to dance off its line, either way) */
  wob: number;
  /** topspin: how much harder than its weight it's pulled down (m/s²): a jump serve's */
  dip: number;
  /** hammered (your spike, timed just right): hard to dig or block, and it bounces high */
  slam: boolean;
};

const decay = (t: number) => 1 - Math.exp(-DRAG * t);
/** Height after t seconds, from h going up at vh */
const rise = (h: number, vh: number, t: number, g = G) => h + ((vh + g / DRAG) * decay(t)) / DRAG - (g * t) / DRAG;
/** The velocity that carries the ball (du, dv, dh) in T seconds */
function velocityFor(du: number, dv: number, dh: number, T: number, g = G): [number, number, number] {
  const k = DRAG / decay(T);
  return [du * k, dv * k, (dh + (g * T) / DRAG) * k - g / DRAG];
}
/** The top of a flight going up at vh from h */
function apexOf(h: number, vh: number): number {
  if (vh <= 0) return h;
  return rise(h, vh, Math.log(1 + (DRAG * vh) / G) / DRAG);
}
/** Seconds till a flight at u going vu reaches the net (u = 0), or −1 if it doesn't */
function netTime(u: number, vu: number): number {
  if (vu === 0 || u * vu >= 0) return -1;
  const a = 1 + (u * DRAG) / vu;
  return a > 0 ? -Math.log(a) / DRAG : -1;
}

/** Seconds till a flight on its way to our end is down to `u`, or −1 if it isn't, or doesn't get there */
function timeTo(f: Flight, u: number): number {
  if (f.vu >= 0 || f.u <= u) return -1;
  const a = 1 + ((f.u - u) * DRAG) / f.vu;
  return a > 0 ? -Math.log(a) / DRAG : -1;
}

type Ev = null | 'net' | 'let' | 'under' | 'wide' | 'land';

/** Into the net: it drops, back on the side it came from */
function netBack(g: Flight, u0: number) {
  g.u = Math.sign(u0) * (R + 0.03);
  g.vu = -g.vu * 0.1;
  g.vv *= 0.4;
  g.vh = Math.min(0, g.vh) * 0.4;
  g.dip = 0;
  g.netted = true;
}

/** The ball on by dt (or back by it), whatever's in the way */
function coast(g: Flight, dt: number) {
  const e = Math.exp(-DRAG * dt);
  const d = (1 - e) / DRAG;
  g.u += g.vu * d;
  g.v += g.vv * d;
  const w = (G + g.dip) / DRAG;
  g.h += (g.vh + w) * d - w * dt;
  g.vu *= e;
  g.vv *= e;
  g.vh = (g.vh + w) * e - w;
  g.t += dt;
}

/**
 * The ball on by dt (exactly, for the drag and gravity), and what it met:
 * the net (dropped back), the tape (`real`: it may trickle over), under the
 * net or past the poles, or the grass.
 */
function flyStep(g: Flight, dt: number, real: boolean): Ev {
  const u0 = g.u;
  const v0 = g.v;
  const h0 = g.h;
  coast(g, dt);
  let ev: Ev = null;
  if (u0 !== 0 && u0 * g.u <= 0 && g.u !== u0) {
    // through the net's plane: where
    const a = u0 / (u0 - g.u);
    const vc = v0 + (g.v - v0) * a;
    const hc = h0 + (g.h - h0) * a;
    if (Math.abs(vc) > POLE) ev = 'wide';
    else {
      const top = netTop(vc);
      if (hc > top + R * 0.6) {
        // clean over
      } else if (hc > top - R) {
        // off the tape: it trickles over, slow, or drops back
        if (real && Math.random() < 0.55) {
          g.vu *= 0.3;
          g.vv *= 0.5;
          g.vh = Math.max(g.vh * 0.3, 0.9);
          ev = 'let';
        } else {
          netBack(g, u0);
          ev = 'net';
        }
      } else if (hc > top - VOLLEY.netDepth - R) {
        netBack(g, u0);
        ev = 'net';
      } else ev = 'under';
    }
  }
  if (g.h < 1.5 && g.vh < 0) {
    const gr = groundUV(g.u, g.v);
    if (g.h <= gr + R) {
      g.h = gr + R;
      g.dip = 0;
      ev = 'land';
    }
  }
  return ev;
}

/** A dead ball: bounces (less each time) and rolls to a stop in the grass
    (soon, off the mown lawn round the court). True: it came down on it */
function deadStep(g: Flight, dt: number): boolean {
  // (rolling already: gravity presses it into the grass every step, but that's no bounce to lose its way on)
  const rolling = g.vh === 0;
  const ev = flyStep(g, dt, false);
  const gr = g.h < 1.5 ? groundUV(g.u, g.v) : -9;
  if (ev === 'land' && rolling) g.vh = 0;
  else if (ev === 'land') {
    // (hammered down: its first bounce comes up high off the grass)
    g.vh = g.slam ? Math.min(SLAM_UP, -g.vh * SLAM_BOUNCE) : -g.vh * 0.38;
    if (g.vh < 0.7) g.vh = 0;
    g.vu *= g.slam ? SLAM_CARRY : 0.6;
    g.vv *= g.slam ? SLAM_CARRY : 0.6;
    g.slam = false;
  }
  if (g.vh === 0 && g.h <= gr + R + 0.01) {
    g.h = gr + R;
    const rough = Math.abs(g.u) > HU + VOLLEY.pad || Math.abs(g.v) > HV + VOLLEY.pad;
    const k = Math.exp(-dt * (rough ? 9 : 3.6));
    g.vu *= k;
    g.vv *= k;
  }
  // (rolling along it isn't coming down on it)
  return ev === 'land' && g.vh > 0;
}

/* --- The players ------------------------------------------------------------------------------ */

/** What an NPC means to do with the ball on its way: play it (where and
    when), leave it (it's going out), or go up to block it */
type Plan = {
  kind: Touch | 'leave';
  /** the flight's clock when they meet it */
  at: number;
  /** where they meet it, and the ball's height then */
  u: number;
  v: number;
  h: number;
  /** where they stand for it */
  su: number;
  sv: number;
  /** they won't get there (a dig they don't read in time) */
  miss: boolean;
  /** they'll only get there at full stretch: a dive (a dig) */
  dive: boolean;
  jumped: boolean;
  done: boolean;
};

type Slot = {
  /** the player, or null: you */
  w: Person | null;
  team: Team;
  /** the half across they cover in defence (−1 left, 1 right, as their side sees it… in the frame) */
  lane: number;
  plan: Plan | null;
  /** where they go when not after the ball */
  spot: [number, number];
  /** seconds left with their hands up at the net (a block that's gone up stays up, whatever the ball does) */
  block: number;
  /** and where along the net they're up to stop it */
  blockV: number;
  /** how fast their spot's moving (world, m/s): legs speed up and slow down */
  vel: Vel;
  /** how fast they're turning (rad/s) */
  turn: Turning;
  /** they've just dived: on their feet again where they landed */
  dove: boolean;
  /** a beat before they set off back to their spot after a point (seconds) */
  wait: number;
  /** a hop for joy on its way (s till they leave the ground; −1: none), and how hard */
  hopIn: number;
  hopV: number;
  /** gone up for a jump serve */
  up: boolean;
  /** off the ground, last frame */
  off: boolean;
};

/** How well a side plays: errors (m) on a pass and a set, how often a pass
    is shanked, a set's off, a spike goes in the net or out, a serve's a
    fault; how hard they hit; how well they dig a hard spike; how often they
    go up to block; how often they tip; how often they let a ball that's
    going out go; how often they dive for one they'll only just reach */
type Skill = {
  pass: number;
  shank: number;
  set: number;
  badSet: number;
  miss: number;
  spike: [number, number];
  dig: [number, number, number];
  fault: number;
  block: number;
  tip: number;
  leave: number;
  stuff: [number, number];
  dive: number;
  /** how often they toss it up high and go up after it, to serve */
  leap: number;
};
/** your partner: always good, never perfect */
const MATE: Skill = { pass: 0.32, shank: 0.02, set: 0.18, badSet: 0.02, miss: 0.06, spike: [15, 18.5], dig: [0.9, 0.06, 0.3], fault: 0.05, block: 0.15, tip: 0.1, leave: 0.95, stuff: [0.35, 0.55], dive: 0.85, leap: 0.25 };
/** the two across the net when you play: beatable */
const THEM: Skill = { pass: 0.6, shank: 0.07, set: 0.35, badSet: 0.06, miss: 0.09, spike: [14.5, 18.5], dig: [1.5, 0.06, 0.35], fault: 0.08, block: 0.4, tip: 0.15, leave: 0.88, stuff: [0.3, 0.58], dive: 0.45, leap: 0.35 };
/** and in hard mode (hardMode.ts): they pass to where it's wanted, set it on the hitter's hand, get a hand to
    most of what isn't hit well, and there's nearly always somebody up in front of you. (A hammered spike,
    a tip in behind the block, a ball off the edge of their hands, and a long rally still get the better of them) */
const PRO: Skill = { pass: 0.24, shank: 0.012, set: 0.13, badSet: 0.006, miss: 0.035, spike: [18.5, 23], dig: [1.95, 0.05, 0.7], fault: 0.03, block: 0.95, tip: 0.2, leave: 0.98, stuff: [0.5, 0.42], dive: 0.95, leap: 0.65 };
/** the four on their own: a fair pickup game */
const PICKUP: Skill = { pass: 0.5, shank: 0.06, set: 0.3, badSet: 0.05, miss: 0.12, spike: [13, 17], dig: [0.95, 0.06, 0.25], fault: 0.07, block: 0.35, tip: 0.15, leave: 0.9, stuff: [0.3, 0.55], dive: 0.7, leap: 0.3 };

/** An NPC's run (m/s), and how far they reach for a ball over the ground */
const NPC_RUN = 5.4;
const NPC_REACH = 1.2;
/** Their legs: how hard they get going (m/s², and harder going for a ball)
    and pull up; and how much further a dive gets them */
const ACC = 9;
const BURST = 16;
const DEC = 12;
const DIVE = 1.5;
/** A hitter's approach: they wait a few steps off the net, then go in this
    long (s) before the ball's to be hit, leaving the ground this long before */
const APPROACH = 0.95;
const TAKEOFF = 0.36;
/** and before that their arms go back for it */
const SWING_BACK = 0.46;
/** Your jog back to your place between points (m/s, asked of your legs) */
const JOG = 4.4;
/** Your top speeds, and jump (m/s up, against the scene's gravity of 20: about 0.9 m) */
const RUN = 6.2;
const SPRINT = 8.2;
const JUMP = 6.0;
/** and as you play one */
const PLANT = 1.6;
/** the scene's gravity, on you (m/s²) */
const GRAVITY = 20;
/** and going up to hit one, off a run at it: about 1.35 m, so it's met well over the tape and can be hit straight down */
const LEAP = 7.35;
/** your reach: sideways, and up over your feet (hands up); a press this early still counts */
const REACH = 1.6;
const REACH_UP = 2.55;
const BUFFER = 0.35;
/** nearer than this the ball's in your hands: a pressed hit waits for it to come this near, if it's coming (m); and a frame, to see where it'll be next */
const NEAR = 0.75;
const FRAME = 1 / 60;
/** a ball this close on the first touch is put up for you, pressing nothing */
const AUTO_REACH = 0.7;
/** your dive: how much further than your reach it gets you (m), how high
    the ball can be over the grass and how soon it has to be coming down
    (s) for you to go; how long you're flung at it, and how long from the
    touch till you're back on your feet (s: till then you can't run, jump or
    play it) */
const DIVE_YOU = 1.3;
const DIVE_HIGH = 1.3;
const DIVE_SOON = 0.28;
const DIVE_SLIDE = 0.4;
/** how high off the grass a dive has the ball (m: its middle) */
const DIVE_AT = 0.36;
const DIVE_DOWN = 1.0;
/** and how long it takes to be off your feet and going (s) */
const FLINGS = 0.08;
/** a spike this well met (0…1) is hammered: how fast (m/s), how much of its
    fall it keeps off the grass (and the most it goes up at, m/s), how slow the world goes as it's struck, for
    how long (real seconds), and how much less often it's dug or stuffed */
const PERFECT = 0.9;
const SLAM_SPEED = 30;
const SLAM_BOUNCE = 0.64;
const SLAM_UP = 9;
/** how much of its speed over the ground it keeps off that bounce: as much as of
    its fall, so it's off the grass at about the slant it came down on, and away */
const SLAM_CARRY = 0.62;
/** straight down, just the other side of the net: how clear of the tape it
    goes (m). Hit this hard, from this high, it's as good as a straight line
    from your hand to the grass */
const STEEP_CLEAR = 0.04;
const SLAM_RATE = 0.3;
/** From the press to your hand on the ball, spiking: the arm's whip from
    where it's drawn back (s). (The ring's this much ahead of the ball.) */
export const SWING = 0.05;
/** and a hammered one's is seen: time slows for it as it starts */
const SWING_RATE = 0.5;
const SLAM_HOLD = 0.07;
const SLAM_DIG = 0.4;
const SLAM_STUFF = 0.4;
/** the setter's spot off the net, and the hitter's */
const SET_SPOT = 1.6;
const HIT_SPOT = 1.0;
/** yours is set a little tighter: the nearer the net it's met, the steeper it goes down */
const YOUR_SPOT = 0.8;
/** the ball's height over the grass where you're best off spiking it (the top of your leap) */
const YOU_SPIKE = 3.6;
const NPC_SPIKE = 3.0;
/** and where one of the others is, by how tall they are */
const hitsAt = (i: number) => NPC_SPIKE * (S.slots[i].w?.look.size ?? 1);

/* --- The game ------------------------------------------------------------------------------- */

type Volley = {
  on: boolean;
  version: number;
  phase: Phase;
  score: { us: number; them: number };
  to: number;
  serving: Who;
  touches: number;
  banner: { id: number; text: string; tone: 'good' | 'bad' | 'info' } | null;
  /** how well you met the last one you played: a quick word over it */
  grade: { id: number; text: string; tone: 'good' | 'info' | 'bad' } | null;
  /** how many times it's been over the net this rally */
  rally: number;
  /** what you've done this match (and the longest rally of it) */
  stats: { kills: number; aces: number; blocks: number; digs: number; perfect: number; rally: number };
  winner: 'us' | 'them' | null;
  mate: string;
  them: string;
  placeYou: { x: number; z: number } | null;
  /** with other people (volleyNet.ts) */
  /** the two across from you know what they're doing (hardMode.ts), and that's you having beaten them (for the first time?) */
  hard: boolean;
  beat: 'first' | 'again' | null;
  together: boolean;
  /** where the ball will come down (or be best met) and whose it is: a
      ring on the grass (y: the grass there) that tightens as `t` (seconds
      since it was sent) runs up to `T` (seconds from then to the moment to
      play it) */
  cue: { x: number; z: number; y: number; t: number; T: number; who: Who; go: boolean } | null;
  /** a short line of what to press right now, and the same for a phone */
  prompt: string;
  touchPrompt: string;
  /** a gentle pull toward your ring when it's yours (m/s, added to your velocity) */
  pull: { vx: number; vz: number };
  /** between points, when you're not steering: the way to run (m/s) back to
      your place, which the scene gives your legs (zero: you're there, or
      you're going where you like) */
  lead: { vx: number; vz: number };
  /** you've dived: down on the grass till you're up again (no running, jumping or playing it) */
  down: boolean;
  /** a hammered spike, for whoever draws it: how alight the ball is (0…1:
      all the way while it flies, fading once it's down or played), and
      where it hit the grass (`t`: seconds since), or null */
  fx: { hot: number; boom: { x: number; y: number; z: number; t: number } | null };
  /** a hammered kill of yours, shown again (slowed, from the side): nothing's live till it's over */
  replay: boolean;
  ball: Ball | null;
};

export const volley: Volley = {
  on: false,
  version: 0,
  phase: 'serve',
  score: { us: 0, them: 0 },
  to: VOLLEY_TO,
  serving: 'them',
  touches: 0,
  banner: null,
  grade: null,
  rally: 0,
  stats: { kills: 0, aces: 0, blocks: 0, digs: 0, perfect: 0, rally: 0 },
  winner: null,
  mate: '',
  them: '',
  placeYou: null,
  hard: false,
  beat: null,
  together: false,
  cue: null,
  prompt: '',
  touchPrompt: '',
  pull: { vx: 0, vz: 0 },
  lead: { vx: 0, vz: 0 },
  down: false,
  fx: { hot: 0, boom: null },
  replay: false,
  ball: null,
};

/** Counts, for the tests (and curiosity) */
export const volleyStats = { touches: 0, points: 0, rallies: 0, spikes: 0, kills: 0, blocks: 0, aces: 0, faults: 0, yourTouches: 0, yourSpikes: 0, autos: 0, dives: 0, slams: 0, dunks: 0 };

/** A toss for a jump serve: from where (world x, z) to where it's to be hit,
    and how long it takes to come down to there (s) */
type High = { x0: number; z0: number; x1: number; z1: number; T: number };

/** A touch you've pressed for (or, `auto`, one that's coming right to you):
    when it's made (the flight's clock) and since when that's been known; of
    which flight, which touch of your side's; what your hands do about it, and
    whether it's a set you asked for; how long after the press that is, and how high over where it's best met; how far on your
    hands were already, and how far off (m) from where they're wanted now */
type Meet = { at: number; from: number; gen: number; n: number; how: 'bump' | 'set' | 'down'; alt: boolean; auto: boolean; wait: number; off: number; w0: number; ox: number; oy: number; oz: number; dist: number };

const S = {
  slots: [] as Slot[],
  /** the slot that's you, or −1 */
  you: -1,
  /** the one you replaced, watching (and how fast they're walking off) */
  watcher: null as Person | null,
  watcherVel: { vx: 0, vz: 0 } as Vel,
  watcherTurn: { v: 0 } as Turning,
  watcherHop: -1,
  f: null as Flight | null,
  /** seconds into the phase */
  t: 0,
  serveTeam: 1 as Team,
  server: 2,
  /** who served last for each side */
  lastServer: [-1, -1] as number[],
  /** the side that's playing it, how many touches it's had, who touched it last (and their side) */
  poss: 1 as Team,
  touches: 0,
  /** how many times it's been over the net this rally */
  long: 0,
  last: -1,
  lastTeam: 1 as Team,
  score: [0, 0] as [number, number],
  winner: -1,
  /** a serve's toss (world height and speed), and where you tossed it from */
  toss: null as { y: number; vh: number; t: number; high: High | null } | null,
  tossAt: null as [number, number] | null,
  /** the server (one of the crowd) is going to toss it up high, and go up after it */
  leap: false,
  /** your press, waiting for the ball */
  press: null as { alt: boolean; t: number } | null,
  /** the touch you've pressed for, on its way: your hands get to the ball at `at` */
  meet: null as Meet | null,
  /** a touch is made at its own moment, somewhere between two frames: how much of this frame the ball has still to fly (s) */
  owe: 0,
  /** when the ball's to be met, or comes down (the flight's clock) */
  due: 9,
  /** how long your hands have been on their way out to one that's yours (s) */
  readying: 0,
  /** and since when they've been going out for the touch it looks like being (the game's clock) */
  antAt: 0,
  /** where your hands were last asked to be (world), and when (the game's clock) */
  aim: [0, 0, 0] as [number, number, number],
  aimT: -9,
  /** a swing of yours, on its way to the ball: when it gets there, on the game's clock (−1: none) */
  swingAt: -1,
  /** how well the serve you're swinging at was timed (0 … 1) */
  served: 0,
  /** how high your feet were, and how fast they're going up (m/s) */
  youY: 0,
  youVy: 0,
  /** seconds since you last touched it */
  myT: 9,
  /** you were off the ground, last frame */
  wasUp: false,
  /** your dive: seconds till you're on your feet again (0: you are), which
      way you went (world) and how fast you're flung */
  dive: 0,
  /** the touch it's for: when (on the ball's clock; −1: none to come), of which flight, which one, how far off it was, and where */
  diveTo: { at: -1, gen: 0, n: 1, dist: 0, x: 0, z: 0 },
  diveX: 0,
  diveZ: 0,
  diveV: 0,
  /** you're not diving but on your back: one's been hammered down at your feet. And whoever's about to be, and when (s), which way */
  floored: false,
  dunk: null as null | { who: number; in: number; du: number; dv: number; hard: boolean },
  /** how long it was from going to getting there (s) */
  diveT: 0,
  /** a hammered spike's slow motion: real seconds since it was struck (−1: none); and how slow it's to be (−1: it's on its way back) */
  slamT: -1,
  slowed: -1,
  /** how long you've been running flat out for (s) */
  ran: 0,
  /** the touch your arms are getting ready for (they're held just short of it till the ball's there), or null */
  ant: null as null | 'bump' | 'set' | 'spike' | 'block',
  /** in the air at the net on your side of it; and your hands have been driven up over it, this jump */
  atNet: false,
  up: false,
  /** where the ball met your hands in your last block (world), and when (the game's own clock, −1: it hasn't) */
  blockAt: [0, 0, 0] as [number, number, number],
  blockT: -1,
  /** and how far you'd have had to be from where you were to be right behind it (in the frame) */
  blockOff: [0, 0] as [number, number],
  /** the ball's just been sent off somewhere: its spin's to be given it */
  spun: true,
  /** the game's own clock while you're in it (s); when your last hammered
      spike was struck and when it came down, and when its replay's to
      start (each on that clock, −1: none) */
  clock: 0,
  hitT: -1,
  landT: -1,
  replayAt: -1,
  poseT: 0,
  /** who's come up to the net to block the attack that's being set (−1 no one) */
  upNet: -1,
  /** two who've just won a point, coming together for a high five: `t` from the hands meeting (well before it: still on their way) */
  five: { on: false, a: 0, b: 0, t: 0 },
  /** which way you face for yours */
  fiveYaw: 0,
  /** your last touch: where the ball was (world), when (the game's clock) and which it was */
  touchAt: [0, 0, 0] as [number, number, number],
  touchT: -1,
  touchHow: 'bump' as Hold,
  /** how well you've timed the touch you're making (null: you didn't press for it) */
  met: null as Timing | null,
  /** where to stand to play the ball that's yours (in the frame) */
  standAt: [0, 0] as [number, number],
  /** leant (or a step taken) toward the ball (m, world), and how fast that's
      changing; what's asked of it this frame, if it is, and how soon (s; −1: in its own time) */
  lean: { x: 0, z: 0, vx: 0, vz: 0, wx: 0, wz: 0, asked: false, due: -1 },
  /** how fast it went last frame (m/s: x, z) */
  leant: [0, 0],
  /** and where that can't get you to it in time: the ball drawn that much
      nearer your hands as it comes (m, world), how fast that's changing, how much it'll be */
  bend: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 },
  /** this frame's length (s) */
  dt: 0,
  /** and down for it, into the knees (m), the same */
  stoop: { x: 0, v: 0, w: 0, due: -1 },
  /** you, in the frame (this frame) */
  yu: 0,
  yv: 0,
  /** what's next: which side plays it, which touch it'll be, and who's to (a slot, −1 anyone) */
  next: { team: 0 as Team, n: 1, who: -1 },
  planGen: -1,
  /** your ring: the touch it's for, and the flight's clock when it was put down */
  cueKind: 'pass' as Touch,
  cueFrom: 0,
  camFov: 0,
  sinceCheck: 0,
  /** hard mode: what they make of you, going up to hit one (since when, whether they're right, and where they think it's going) */
  read: null as { t: number; right: boolean; u: number; v: number; set: boolean } | null,
  /** your hands up at the net this frame */
  youBlock: false,
  /** between points: who has the ball in their hands (a slot, −1 nobody),
      and for how long; who's gone to pick it up (a slot, −1 nobody yet) */
  hold: -1,
  holdT: 0,
  fetch: -1,
  /** a toss back to someone (a slot): from where, how long it takes, how high it goes over the line */
  lob: { on: false, to: -1, x0: 0, y0: 0, z0: 0, t: 0, T: 1, peak: 1, kb: 0.5, kc: 0, cx: 0, cz: 0, y1: 0 },
  /** your keys this frame */
  me: null as LawnYou | null,
  /** the camera: put straight where it's asked this frame (no easing) */
  camSnap: true,
};

/* --- With other people (volleyNet.ts) -------------------------------------------------------------- */

/** A game with others on it: which slots are somebody else's, or the
    computer's, and whether this page runs those (and has the say on points) */
export type VolleyNet = {
  /** by slot, as it's seen from here (0 and 1 your side) */
  who: ('you' | 'them' | 'cpu')[];
  runs: boolean;
  /** as long as it takes to hear from the furthest of them (s) */
  lag: number;
  /** what the people are called, by slot */
  names: string[];
  say: (d: number[]) => void;
};
let net: VolleyNet | null = null;
/** Somebody else's page moves this one (and plays its touches) */
const elsewhere = (i: number) => !!net && (net.who[i] === 'them' || (net.who[i] === 'cpu' && !net.runs));
/** Slow the world down, if it's only yours */
const slowTo = (rate: number) => {
  // (there in a couple of frames, not from one to the next: stepFx)
  if (net) return;
  S.slowed = rate;
  if (sim.rate > rate) sim.rate += (rate - sim.rate) * 0.5;
};

/** What's said, first number in each: where those you run are; a touch (and
    the flight it's sent the ball on); a serve's toss; a point; and to the serve */
const SAY = { at: 1, touch: 2, toss: 3, point: 4, serve: 5 };
const TOUCHES: Touch[] = ['serve', 'pass', 'set', 'spike', 'over', 'tip', 'block'];
const MOVES: Move[] = ['ready', 'none', 'bump', 'set', 'spike', 'block', 'dive', 'floater', 'bagToss', 'cheer', 'pump', 'clap', 'slump', 'rue', 'catch', 'hold', 'pickup'];
/** your poses that aren't called what anyone else's are */
const AS_MOVE: Partial<Record<ArenaPose, Move>> = { serve: 'floater', toss: 'bagToss' };
const WHYS = ['In!', 'Ace!', 'Kill!', 'Put away!', 'Down!', 'Stuff block!', 'Tipped in', 'Into the net', 'Serve into the net', 'Dropped', 'Serve out', 'Out', 'Under the net', 'Out: outside the pole', 'Double touch', 'Four touches'];
/** How many numbers there are to each of those, at the least (a toss that's
    only been let drop is two). One that's cut short isn't gone by: what's
    missing would be no number at all, and that gets into everything */
const LONG: Record<number, number> = { [SAY.touch]: 15, [SAY.toss]: 2, [SAY.point]: 7, [SAY.serve]: 3 };
const TOSS_LONG = 7;
/** as far from the middle of the court as anything's said to be (m), and as fast as the ball's said to go (m/s) */
const FAR = 60;
const FAST = 60;
const isSide = (v: number) => v === 0 || v === 1;
/** how often everyone's told where the ones you run are (s) */
const TELL = 1 / 15;

type Got = { u: number; v: number; yaw: number; hop: number; move: Move; t: number; vu: number; vv: number; age: number };
const N = {
  /** where the ones who are elsewhere were last heard to be */
  got: [null, null, null, null] as (Got | null)[],
  told: 0,
  /** where you're drawn, and how fast that's moving (in the frame) */
  at: { u: 0, v: 0, vu: 0, vv: 0 },
  /** touches so far this rally (so two at once are settled the same on both pages), and how it stood before the last */
  n: 0,
  before: { poss: 0 as Team, touches: 0, last: -1, lastTeam: 0 as Team, long: 0 },
  /** a touch made here this frame, to be told of at the end of it */
  flew: null as { i: number; kind: Touch } | null,
  /** the ball's down, as it looks from here; and (if it's yours to call) how long till it's called: a touch made just before it may still be on its way */
  dead: null as { team: Team; why: string } | null,
  call: -1,
  toss: null as unknown,
};
/** A slot (or a side) from here, as everyone knows it, and back: it's the same sum both ways */
const known = (i: number) => (court.end === 1 ? i : (i + 2) % 4);
const knownTeam = (t: number): Team => (court.end === 1 ? t : 1 - t) as Team;

/** Into a game with others: `g` your slot as everyone knows it, `game` which match it is */
export function startVolleyNet(n: VolleyNet, g: number, game: number) {
  const c = court.c;
  if (!c || S.slots.length < 4) return;
  if (volley.on) endVolley();
  const k = g % 2;
  const [x, z] = pitchWorld(c, g < 2 ? -5 : 5, 0);
  startVolley(x, z, k);
  net = n;
  // (who covers which half: the same for everyone)
  S.slots.forEach((sl, i) => (sl.lane = (i % 2 ? 1 : -1) * (i < 2 ? 1 : -1)));
  computers = [volley.mate, ...volley.them.split(' & ')];
  called();
  dressed();
  volley.together = true;
  volley.hard = false;
  const [sx, sz] = toWorld(-5.4, S.slots[k].lane * 2);
  volley.placeYou = { x: sx, z: sz };
  volleyMatch(game);
}
/** what the computer's players are called, in any place that's theirs: your side's, then the other side's two */
let computers = ['', '', ''];
/** Everyone's names, now */
function called() {
  if (!net) return;
  const name = (i: number, or: number) => (net!.who[i] === 'them' && net!.names[i]) || computers[or];
  volley.mate = name(1 - S.you, 0);
  volley.them = `${name(2, 1)} & ${name(3, 2)}`;
}
/** Your side in red and theirs in blue, whichever end it is; and anyone who's a real person with a bag on their back, as you've got */
function dressed() {
  const shirts = ['#c41230', '#36598a'].map((c) => Math.max(0, SHIRTS.indexOf(c)));
  for (const [i, sl] of S.slots.entries()) {
    if (!sl.w) continue;
    sl.w.look.shirt = shirts[sl.team];
    sl.w.look.pack = net?.who[i] === 'them' ? 0 : -1;
  }
}
/** (Another) match between you: they take turns to serve first */
export function volleyMatch(game: number) {
  stopReplay();
  volley.winner = null;
  N.got.fill(null);
  Object.assign(N, { told: 0, n: 0, flew: null, dead: null, call: -1, toss: null });
  newMatch(knownTeam(game % 2 ? 0 : 1));
  S.server = known(game % 2 ? 0 : 2);
  S.lastServer[S.serveTeam] = S.server;
  beat();
  S.leap = false;
  S.hold = S.server;
  S.fetch = -1;
  S.lob.on = false;
  say(game ? 'New match' : `First to ${VOLLEY_TO}`, 'info');
}
/** Somebody's come or gone: who's who now */
export function volleyWho(who: VolleyNet['who'], runs: boolean, names: string[] = net?.names ?? []) {
  if (!net) return;
  for (let i = 0; i < 4; i++) if (net.who[i] !== who[i] || net.runs !== runs) S.slots[i].plan = null;
  net.who = who;
  net.runs = runs;
  net.names = names;
  called();
  dressed();
  if (S.f) S.f.gen++;
  // (it was the one who'd gone's to call)
  if (runs && N.dead && volley.phase === 'rally' && !S.f?.live) N.call = 0.1;
  changed();
}

/** Tell the others: where those run here are, a touch, a toss */
function tellThem(dt: number, you: LawnYou) {
  if (!net) return;
  const e = court.end;
  // where you're drawn (a step to the ball and all), and how fast that's going, however you're got there
  const at = N.at;
  const [mu, mv] = toLocal(you.x + S.lean.x, you.z + S.lean.z);
  const went = Math.hypot(mu - at.u, mv - at.v);
  const keep = went > 1 ? 0 : Math.exp(-dt / 0.05);
  at.vu = went > 1 ? 0 : ((mu - at.u) / dt) * (1 - keep) + at.vu * keep;
  at.vv = went > 1 ? 0 : ((mv - at.v) / dt) * (1 - keep) + at.vv * keep;
  at.u = mu;
  at.v = mv;
  const f = S.f!;
  if (N.flew) {
    const { i, kind } = N.flew;
    N.flew = null;
    net.say([SAY.touch, N.n, known(i), TOUCHES.indexOf(kind), f.u * e, f.v * e, f.h, f.vu * e, f.vv * e, f.vh, f.dip, f.slam ? 1 : 0, f.wob, f.speed, f.live ? 1 : 0]);
  }
  if (S.toss !== N.toss) {
    N.toss = S.toss;
    if (volley.phase === 'serve' && !elsewhere(S.server)) {
      const t = S.toss;
      if (!t) net.say([SAY.toss, -1]);
      else {
        const [u, v] = t.high ? toLocal(t.high.x1, t.high.z1) : [0, 0];
        net.say([SAY.toss, t.high ? 1 : 0, t.y - court.y, t.vh, u * e, v * e, t.high?.T ?? 0]);
      }
    }
  }
  if (N.call >= 0 && (N.call -= dt) < 0 && N.dead) {
    const { team, why } = N.dead;
    N.call = -1;
    N.dead = null;
    pointTo(team, why, true);
    const [a, b] = S.score;
    net.say([SAY.point, knownTeam(team), Math.max(0, WHYS.findIndex((x) => why.startsWith(x))), e === 1 ? a : b, e === 1 ? b : a, known(S.server), S.winner < 0 ? -1 : knownTeam(S.winner)]);
  }
  N.told -= dt;
  if (N.told > 0) return;
  N.told = TELL;
  const d: number[] = [SAY.at];
  for (let i = 0; i < 4; i++) {
    if (elsewhere(i)) continue;
    if (i === S.you) {
      const move = AS_MOVE[arena.pose] ?? (MOVES.includes(arena.pose as Move) ? (arena.pose as Move) : 'none');
      d.push(known(i), at.u * e, at.v * e, you.facing + Math.PI, you.up, MOVES.indexOf(move), move === 'spike' ? arena.poseT + SPIKE_HIT : arena.poseT, at.vu * e, at.vv * e);
    } else {
      const sl = S.slots[i];
      const w = sl.w;
      if (!w) continue;
      const [u, v] = toLocal(w.x, w.z);
      const [vu, vv] = toLocal(w.x + sl.vel.vx, w.z + sl.vel.vz);
      d.push(known(i), u * e, v * e, w.yaw, w.hop, Math.max(0, MOVES.indexOf(w.play!.move)), w.play!.t, (vu - u) * e, (vv - v) * e);
    }
  }
  if (d.length > 1) net.say(d);
}

/** What another of you has said, `ago` seconds since */
export function hearVolley(d: number[], ago: number) {
  const f = S.f;
  if (!net || !f || S.slots.length < 4 || d.length < (LONG[d[0]] ?? 1)) return;
  const e = court.end;
  net.lag += (Math.min(0.3, ago) - net.lag) * 0.1;
  switch (d[0]) {
    case SAY.at:
      for (let k = 1; k + 8 < d.length; k += 9) {
        if (!isSeat(d[k])) continue;
        const i = known(d[k]);
        if (!elsewhere(i)) continue;
        N.got[i] = { u: within(d[k + 1], FAR) * e, v: within(d[k + 2], FAR) * e, yaw: d[k + 3], hop: within(d[k + 4], 4), move: MOVES[d[k + 5]] ?? 'ready', t: d[k + 6], vu: within(d[k + 7], FAST) * e, vv: within(d[k + 8], FAST) * e, age: Math.min(0.2, ago) };
      }
      return;
    case SAY.toss:
      if (volley.phase !== 'serve' || !elsewhere(S.server) || (d[1] >= 0 && d.length < TOSS_LONG)) return;
      if (d[1] < 0) S.toss = null;
      else {
        const b = volley.ball!;
        const [x1, z1] = toWorld(within(d[4], FAR) * e, within(d[5], FAR) * e);
        S.toss = { y: court.y + within(d[2], FAR), vh: within(d[3], FAST), t: 0, high: d[1] ? { x0: b.x, z0: b.z, x1, z1, T: Math.max(0.1, Math.min(5, d[6])) } : null };
        spinAlong(b, x1 - b.x, z1 - b.z, SPIN_TOSS);
        blendBall();
      }
      N.toss = S.toss;
      return;
    case SAY.touch:
      heardTouch(d, ago);
      return;
    case SAY.point: {
      if (net.runs || !isSide(d[1]) || !isSeat(d[5]) || !(d[6] < 0 || isSide(d[6]))) return;
      if (volley.phase !== 'rally') volley.phase = 'rally';
      N.dead = null;
      f.live = false;
      pointTo(knownTeam(d[1]), WHYS[d[2]] ?? '', true);
      S.score = e === 1 ? [d[3], d[4]] : [d[4], d[3]];
      S.server = known(d[5]);
      S.serveTeam = S.slots[S.server].team;
      S.winner = d[6] < 0 ? -1 : knownTeam(d[6]);
      syncScore();
      changed();
      return;
    }
    case SAY.serve:
      if (net.runs || volley.phase === 'over' || !isSeat(d[1])) return;
      S.server = known(d[1]);
      S.serveTeam = S.slots[S.server].team;
      S.leap = !!d[2];
      S.hold = S.server;
      S.lob.on = false;
      S.fetch = -1;
      enterServe();
  }
}

/** Somebody else's touch: the ball goes where they've sent it, from where it was then */
function heardTouch(d: number[], ago: number) {
  const f = S.f!;
  const e = court.end;
  const [, n, g] = d;
  if (!isSeat(g)) return;
  const i = known(g);
  const kind = TOUCHES[d[3]];
  if (!kind || !elsewhere(i) || volley.phase === 'point' || volley.phase === 'over') return;
  // two of you at once: it's the same one of you on every page
  if (n <= N.n) {
    if (n < N.n || g > known(S.last < 0 ? 3 : S.last)) return;
    Object.assign(S, N.before);
  }
  N.n = n - 1;
  N.dead = null;
  N.call = -1;
  blendBall();
  if (volley.phase === 'serve') {
    volley.phase = 'rally';
    S.t = 0;
    S.toss = N.toss = null;
    S.tossAt = null;
    S.hold = -1;
  }
  touchBy(i, kind);
  const was = [f.vu, f.vv, f.vh];
  Object.assign(f, { u: within(d[4], FAR) * e, v: within(d[5], FAR) * e, h: within(d[6], FAR), vu: within(d[7], FAST) * e, vv: within(d[8], FAST) * e, vh: within(d[9], FAST), dip: Math.max(0, within(d[10], FAST)), slam: !!d[11], wob: within(d[12], FAST), speed: within(d[13], FAST), live: !!d[14], t: 0, netted: false, kind, by: i });
  f.gen++;
  S.spun = false;
  const [wx, wz] = velXZ(f.vu - was[0], f.vv - was[1]);
  hitBall(wx, f.vh - was[2], wz, Math.hypot(f.vu - was[0], f.vv - was[1], f.vh - was[2]) / 32);
  const [x, z] = toWorld(f.u, f.v);
  sfx('volley', x, court.y + f.h, z, kind === 'spike' ? 1.4 : kind === 'set' ? 0.3 : kind === 'serve' ? 1 : 0.5);
  if (f.slam) {
    volley.fx.hot = 1;
    volley.fx.boom = null;
    arena.shake = Math.max(arena.shake, 0.5);
  }
  if (kind === 'block') {
    hitNet(f.v * court.end, side(S.slots[i].team) * court.end, 4, 0.9);
    say(`Blocked by ${nameOf(i)}`, S.slots[i].team === 0 ? 'good' : 'bad');
  }
  const w = S.slots[i].w;
  if (w && kind !== 'block') struck(w, armsFor(kind, f.h), x, court.y + f.h, z, R, -1, volley.ball);
  // (and on by as long as it's taken to hear of it)
  for (let left = Math.min(0.25, ago); left > 0 && f.live; left -= 0.01) if (flyStep(f, Math.min(left, 0.01), false) === 'land') break;
  if (volley.on && kind === 'serve') changed();
}

/** One who's elsewhere, on by dt: where they were last heard to be, and doing what they were */
function stepElsewhere(i: number, dt: number) {
  const sl = S.slots[i];
  const w = sl.w;
  const g = N.got[i];
  if (!w || !g || knocked(w)) return;
  const p = w.play!;
  g.age += dt;
  g.t += dt;
  // (on the way they were going, a little: less and less, the longer it is since they were heard from)
  const on = CARRIES * (1 - Math.exp(-g.age / CARRIES));
  const [x, z] = toWorld(g.u + g.vu * on, g.v + g.vv * on);
  const dx = x - w.home[0];
  const dz = z - w.home[1];
  // (a good way behind them, it's made up at a run: they don't jump there)
  const far = Math.hypot(dx, dz);
  const k = far > 9 ? 1 : Math.min(1 - Math.exp(-13 * dt), (Math.max(CATCH_UP, 1.3 * Math.hypot(g.vu, g.vv)) * dt) / Math.max(far, 1e-6));
  w.home[0] += dx * k;
  w.home[1] += dz * k;
  if (dt > 0 && k < 1) {
    sl.vel.vx += ((dx * k) / dt - sl.vel.vx) * Math.min(1, dt * 12);
    sl.vel.vz += ((dz * k) / dt - sl.vel.vz) * Math.min(1, dt * 12);
  }
  p.pace = Math.hypot(sl.vel.vx, sl.vel.vz);
  p.face = w.home[2] = g.yaw;
  if (p.move !== g.move) {
    setMove(w, g.move, -g.t);
    p.t = g.t;
    if (g.move === 'spike' || g.move === 'block') sfx('jump', w.x, w.y, w.z, 0.6);
  } else if (Math.abs(p.t - g.t) > 0.2) p.t = g.t;
  // (a hitter's jump is the move's own: lawnBody.ts)
  if (g.move !== 'spike') {
    const to = g.age < 0.4 ? Math.max(0, g.hop) : 0;
    w.vy = 0;
    w.hop = Math.max(0, w.hop + (to - w.hop) * (1 - Math.exp(-20 * dt)));
    if (w.hop < 0.01) w.hop = 0;
  }
  followThrough(w, dt);
}

/** how long somebody's way is taken to go on for, unheard (s); and the fastest they're brought to where they are (m/s) */
const CARRIES = 0.18;
const CATCH_UP = 6.5;

/** One who's elsewhere, serving: the ball in their hands, and up out of them */
function serveElsewhere(dt: number, i: number) {
  const b = volley.ball!;
  if (!S.toss) {
    holdAt(b, handsOf(i));
    return;
  }
  if (S.toss.high) flyToss(dt);
  else {
    S.toss.t += dt;
    S.toss.vh -= G * dt;
    S.toss.y += S.toss.vh * dt;
    const [hx, , hz] = handsOf(i, 0.35, 0, 0.05);
    Object.assign(b, { x: hx, y: S.toss.y, z: hz });
  }
  // (it's come down, and they've said nothing: back in their hands)
  if (S.toss.t > 0.3 && b.y < groundAt(b.x, b.z) + 0.8) S.toss = N.toss = null;
}

const listeners = new Set<() => void>();
export function subscribeVolley(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
export const volleyVersion = () => volley.version;
function changed() {
  volley.version++;
  listeners.forEach((f) => f());
}
let bannerId = 0;
function say(text: string, tone: 'good' | 'bad' | 'info' = 'info') {
  if (!volley.on) return;
  volley.banner = { text, tone, id: ++bannerId };
  changed();
}

/** How well you met it, over the play for a moment */
let gradeId = 0;
function grade(text: string, tone: 'good' | 'info' | 'bad') {
  if (!volley.on) return;
  volley.grade = { text, tone, id: ++gradeId };
  changed();
}

const skillOf = (i: number): Skill => (!volley.on ? PICKUP : S.slots[i].team === 0 ? MATE : volley.hard ? PRO : THEM);
/** One of the two across from you, in hard mode */
const pro = (i: number) => volley.on && volley.hard && S.slots[i].team === 1;
const partner = (i: number) => (i < 2 ? 1 - i : 5 - i);
/** (one of the two across the net by their own name, not the pair's) */
const nameOf = (i: number) => (i === S.you ? 'you' : S.slots[i].team === 0 ? volley.mate : volley.them.split(' & ')[i - 2] ?? volley.them);

/** Where a slot's player is, in the frame */
function posOf(i: number): [number, number] {
  if (i === S.you) return [S.yu, S.yv];
  const w = S.slots[i].w!;
  return toLocal(w.home[0], w.home[1]);
}

/* --- Joining, starting, leaving ------------------------------------------------------------------- */

/** Put the four players out on the court (after fieldPlay's joinGames,
    which has emptied the people and the game balls) */
export function joinVolley() {
  if (volley.on) {
    leaveArena();
    volley.on = false;
    releaseArea('volley');
  }
  dropReplay();
  // (whoever had the ball in their hands hasn't now: the players are new)
  for (const sl of S.slots) if (sl.w) heldBy.delete(sl.w);
  if (S.watcher) heldBy.delete(S.watcher);
  S.slots = [];
  S.you = -1;
  S.watcher = null;
  S.f = null;
  volley.ball = null;
  volley.cue = null;
  const c = lawnCourts().volley;
  court.c = c;
  if (!c) return;
  court.end = 1;
  court.y = groundAt(c.x, c.z);
  const shirts = [SHIRTS.indexOf('#c41230'), SHIRTS.indexOf('#36598a')];
  for (const team of [0, 1] as Team[])
    for (const lane of [-1, 1]) {
      const [x, z] = toWorld(side(team) * 5.5, lane * 2);
      const [nx, nz] = toWorld(0, 0);
      const w = player(x, z, yawTo(x, z, nx, nz));
      w.look.shirt = Math.max(0, shirts[team]);
      w.look.shorts = true;
      w.look.sleeves = false;
      w.look.pack = -1;
      if (w.look.style === 3) w.look.style = 0;
      S.slots.push({ w, team, lane, plan: null, spot: [side(team) * 5.5, lane * 2], block: 0, blockV: 0, vel: { vx: 0, vz: 0 }, turn: { v: 0 }, dove: false, wait: 0, hopIn: -1, hopV: 0, up: false, off: false });
      w.play!.flow = true;
    }
  const [bx, bz] = toWorld(HU + 1, 0);
  const ball = makeBall('volley', bx, court.y + 1, bz, false);
  ball.r = R;
  ball.held = 'script';
  balls.push(ball);
  volley.ball = ball;
  S.f = { u: HU + 1, v: 0, h: 1, vu: 0, vv: 0, vh: 0, t: 0, live: false, kind: 'serve', by: -1, speed: 0, netted: false, gen: 0, wob: 0, dip: 0, slam: false };
  S.lob.on = false;
  S.fetch = -1;
  // (nothing left over from the last lot)
  S.leap = S.five.on = false;
  S.watcherHop = -1;
  S.planGen = -1;
  newMatch(Math.random() < 0.5 ? 0 : 1);
  // (nobody's watching yet: the server starts with it in hand)
  S.hold = S.server;
  enterServe();
  holdAt(ball, handsOf(S.server));
  soft.reset();
}

/** Close enough to join (and not playing already) */
export function volleyNear(x: number, z: number): boolean {
  const c = court.c;
  return !!c && !volley.on && S.slots.length === 4 && inPatch(c, x, z, JOIN_RANGE_VOLLEY);
}

/** You join: the nearer one on your side steps off to watch, and you take their place */
export function startVolley(x: number, z: number, as = -1) {
  const c = court.c;
  if (volley.on || !c || S.slots.length < 4) return;
  // your end: the one you're nearer (the frame's turned so it's −u)
  const end = pitchLocal(c, x, z)[0] <= 0 ? 1 : -1;
  if (end !== court.end) {
    court.end = end;
    const [a, b, p, q] = S.slots;
    S.slots = [p, q, a, b];
    S.slots.forEach((s, i) => {
      s.team = i < 2 ? 0 : 1;
      s.lane = -s.lane;
      s.plan = null;
    });
    // the ball's where it was, in the frame turned round; and whoever had
    // it (or was after it, or had it coming) is two along now
    const f = S.f!;
    f.u = -f.u;
    f.v = -f.v;
    f.vu = -f.vu;
    f.vv = -f.vv;
    f.gen++;
    const turn = (i: number) => (i < 0 ? i : (i + 2) % 4);
    S.hold = turn(S.hold);
    S.fetch = turn(S.fetch);
    S.lob.to = turn(S.lob.to);
    S.server = turn(S.server);
  }
  const [yu, yv] = toLocal(x, z);
  S.yu = yu;
  S.yv = yv;
  const d = (i: number) => {
    const [u, v] = posOf(i);
    return Math.hypot(u - yu, v - yv);
  };
  const k = as >= 0 ? as : d(0) <= d(1) ? 0 : 1;
  // (if it was them with the ball, or after it, or with it coming: it drops)
  if (S.hold === k || S.fetch === k || (S.lob.on && S.lob.to === k)) dropBall();
  S.watcher = S.slots[k].w;
  S.watcherVel.vx = S.slots[k].vel.vx;
  S.watcherVel.vz = S.slots[k].vel.vz;
  S.slots[k].w = null;
  S.you = k;
  S.slots[k].lane = yv >= 0 ? 1 : -1;
  S.slots[1 - k].lane = -S.slots[k].lane;
  const names = [...NAMES].sort(() => Math.random() - 0.5);
  volley.mate = names[0];
  volley.them = `${names[1]} & ${names[2]}`;
  volley.on = true;
  // the court and the grass round it, while you play: everyone else keeps off
  claimArea('volley', { x: c.x, z: c.z, ux: c.ux, uz: c.uz, hu: HU + ROOM, hv: HV + ROOM }, () => S.slots.map((s) => s.w));
  volley.banner = null;
  volley.winner = null;
  arena.on = true;
  // (no cut: the view swings round from where you were looking to the game's)
  arena.racket = false;
  arena.run = RUN;
  arena.sprint = SPRINT;
  arena.jump = JUMP;
  arena.steps = true;
  arena.nudge.x = arena.nudge.z = 0;
  Object.assign(S.lean, { x: 0, z: 0, vx: 0, vz: 0, wx: 0, wz: 0, asked: false });
  Object.assign(S.stoop, { x: 0, v: 0, w: 0 });
  Object.assign(S.bend, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 });
  S.leant.fill(0);
  S.meet = null;
  S.touchT = -1;
  arena.cam.fov = 50;
  const [fx, fz] = toWorld(1, 0);
  const [bx, bz] = toWorld(-1, 0);
  arena.yaw = Math.atan2(-(fx - bx), -(fz - bz));
  S.camFov = 0;
  S.camSnap = true;
  S.myT = 9;
  S.dive = 0;
  S.floored = false;
  S.dunk = null;
  S.diveTo.at = -1;
  volley.down = false;
  endSlam();
  // they serve first: you get to pass, and be set. You aren't put anywhere:
  // the camera cuts to the court from behind you, and you're shown (and
  // led, if you leave the keys alone) to your place while the ball's taken
  // to their server
  newMatch(1);
  beat();
  placeCamera(yu, yv, 0, 0);
  say(`Grass doubles with ${volley.mate} · first to ${VOLLEY_TO}`, 'info');
}

/** You leave: the one watching comes back in, and the four carry on */
export function endVolley() {
  if (!volley.on) return;
  stopReplay();
  net = null;
  volley.together = false;
  leaveArena();
  volley.on = false;
  releaseArea('volley');
  for (const sl of S.slots) if (sl.w) heldBy.delete(sl.w);
  if (S.you >= 0 && S.watcher && people.includes(S.watcher)) {
    S.slots[S.you].w = S.watcher;
    S.slots[S.you].vel.vx = S.watcherVel.vx;
    S.slots[S.you].vel.vz = S.watcherVel.vz;
  } else if (S.you >= 0) {
    // (they wandered off with the crowd: someone else steps in, from off the side line)
    const lane = S.slots[S.you].lane;
    const [x, z] = toWorld(-HU * 0.45, lane * (HV + WATCH_OUT));
    const [nx, nz] = toWorld(0, 0);
    const w = player(x, z, yawTo(x, z, nx, nz));
    w.play!.flow = true;
    S.slots[S.you].w = w;
    S.slots[S.you].vel.vx = S.slots[S.you].vel.vz = 0;
  }
  // (the ball, if it was in your hands, drops where you were)
  if (S.hold === S.you || (S.lob.on && S.lob.to === S.you)) dropBall();
  S.you = -1;
  S.watcher = null;
  S.press = null;
  volley.cue = null;
  volley.prompt = volley.touchPrompt = '';
  volley.banner = null;
  volley.winner = null;
  volley.placeYou = null;
  volley.pull.vx = volley.pull.vz = 0;
  volley.lead.vx = volley.lead.vz = 0;
  S.dive = 0;
  S.floored = false;
  S.dunk = null;
  S.ran = 0;
  S.diveTo.at = -1;
  volley.down = false;
  endSlam();
  S.me = null;
  newMatch(Math.random() < 0.5 ? 0 : 1);
  beat();
  changed();
}

/** Again: the ball's taken to their server while everyone gets back to their places */
export function rematchVolley() {
  if (!volley.on) return;
  stopReplay();
  newMatch(1);
  volley.winner = null;
  beat();
  say('New match', 'info');
}

function newMatch(serveTeam: Team) {
  // (as you've asked for it; with other people, everyone's the same)
  volley.hard = volley.on && !net && isHard('volley');
  volley.beat = null;
  S.score = [0, 0];
  S.winner = -1;
  S.serveTeam = serveTeam;
  S.server = serveTeam === 0 ? (S.you >= 0 ? partner(S.you) : 0) : 2 + (Math.random() < 0.5 ? 0 : 1);
  S.lastServer = [-1, -1];
  S.lastServer[serveTeam] = S.server;
  Object.assign(volley.stats, { kills: 0, aces: 0, blocks: 0, digs: 0, perfect: 0, rally: 0 });
  volley.grade = null;
  volley.rally = 0;
  syncScore();
}

function syncScore() {
  volley.score = { us: S.score[0], them: S.score[1] };
  volley.serving = S.server === S.you ? 'you' : S.slots[S.server]?.team === 0 ? 'mate' : 'them';
}

/**
 * Between points (and on joining, leaving, a rematch): the ball's dead.
 * Whoever's nearest it on its side jogs over, picks it up and tosses it to
 * whoever serves next, while everyone else (after a beat to take in the
 * point) jogs back to their place; the serve's only once they're all set
 * (stepBetween). Nobody's moved anywhere: they walk.
 */
function beat(smooth = true) {
  volley.phase = 'point';
  S.t = 0;
  S.toss = null;
  S.tossAt = null;
  S.press = null;
  S.meet = null;
  S.ant = null;
  S.fetch = -1;
  volley.cue = null;
  volley.touches = 0;
  const f = S.f;
  if (f) f.live = false;
  S.leap = S.server !== S.you && Math.random() < skillOf(S.server).leap;
  for (const [i, sl] of S.slots.entries()) {
    sl.plan = null;
    sl.block = 0;
    sl.spot = serveSpot(i);
    sl.wait = rand(0.1, 0.5);
  }
  // (from wherever it's drawn now: no jump)
  if (smooth && volley.ball) blendBall();
  syncScore();
  changed();
}

/** The ball out of whoever's hands (or the air between them): it falls from there */
function dropBall() {
  const f = S.f;
  const b = volley.ball;
  S.hold = -1;
  S.fetch = -1;
  S.lob.on = false;
  if (!f || !b || !court.c) return;
  [f.u, f.v] = toLocal(b.x, b.z);
  f.h = b.y - court.y;
  f.vu = f.vv = f.vh = 0;
  f.live = false;
  f.gen++;
}

/** To the serve (everyone's set, and the server has the ball): the server to their mark, the rest to their spots */
function enterServe() {
  volley.phase = 'serve';
  Object.assign(N, { n: 0, dead: null, call: -1, flew: null });
  // (held a little differently on the mark: eased there)
  if (volley.ball) blendBall();
  S.t = 0;
  S.toss = null;
  S.tossAt = null;
  S.press = null;
  S.meet = null;
  S.owe = 0;
  S.poss = S.serveTeam;
  S.touches = 0;
  S.long = 0;
  S.last = -1;
  S.lastTeam = S.serveTeam;
  const f = S.f;
  if (f) {
    f.live = false;
    f.kind = 'serve';
    f.by = -1;
    f.netted = false;
  }
  volley.touches = 0;
  volley.rally = 0;
  volley.cue = null;
  if (volley.on) {
    const [a, b] = S.score;
    const last = (n: number, m: number) => (n >= VOLLEY_TO - 1 && n > m) || n >= VOLLEY_CAP - 1;
    if (last(a, b)) say('Match point!', 'good');
    else if (last(b, a)) say('Match point against you', 'bad');
  }
  for (const [i, sl] of S.slots.entries()) {
    sl.plan = null;
    sl.spot = serveSpot(i);
  }
  // you're put on your mark only if you've wandered right off (or, serving,
  // you've kept out of the box all the time it took): the scene cuts there
  // with you if it's far
  if (volley.on && S.you >= 0 && S.me) {
    const [u, v] = serveSpot(S.you);
    const off = Math.hypot(u - S.yu, v - S.yv);
    const out = S.server === S.you && !inServeBox(S.yu, S.yv);
    if (off > 20 || out) {
      const [x, z] = toWorld(u, v);
      volley.placeYou = { x, z };
      if (Math.hypot(x - S.me.x, z - S.me.z) > 1.5) {
        S.camSnap = true;
        // (the ball goes with you, in the cut, not after it)
        soft.reset();
      }
    }
  }
  syncScore();
  changed();
}

/** Behind your end line, between the side lines: where you can serve from */
const inServeBox = (u: number, v: number) => u >= -HU - 3.5 && u <= -HU - 0.15 && Math.abs(v) <= HV;

/** Where each one stands for a serve: the server behind their end, their
    partner up toward the net, the two receiving split across the back */
function serveSpot(i: number): [number, number] {
  const sl = S.slots[i];
  const s = side(sl.team);
  if (i === S.server) return [s * (HU + (S.leap ? 2.2 : 0.9)), sl.lane * 1.6];
  if (sl.team === S.serveTeam) return [s * 2.6, sl.lane * 2];
  return [s * 5.6, sl.lane * 2.1];
}

/* --- Keeping you in ------------------------------------------------------------------------------- */

/** how fast you're moved back to where you serve from (m/s) */
const BACK_IN = 3.2;

/**
 * Where you're allowed to be: never over (or under) the net, not far off
 * the lawn, and when you're serving behind your end line (with it tossed,
 * your feet set). A position to move you back to, or null if you're fine.
 */
export function volleyKeep(x: number, z: number): [number, number] | null {
  if (!volley.on || !court.c) return null;
  const [u, v] = toLocal(x, z);
  let ku = clamp(u, -HU - VOLLEY.pad - 4, -0.3);
  let kv = clamp(v, -HV - VOLLEY.pad - 3, HV + VOLLEY.pad + 3);
  if (volley.phase === 'serve' && S.server === S.you) {
    ku = clamp(ku, -HU - 3.5, -HU - 0.15);
    kv = clamp(kv, -HV, HV);
    // (gone up after a high one: over the line, once you're off the ground)
    if (S.toss?.high) ku = clamp(u, -HU - 3.5, S.me?.airborne ? -HU + 1.6 : -HU);
    else if (S.toss && S.tossAt) [ku, kv] = S.tossAt;
    // (walked back into it, however many frames there are to do it in: not put there)
    const by = Math.hypot(ku - u, kv - v);
    const most = BACK_IN * S.dt;
    if (by > most) [ku, kv] = [u + ((ku - u) / by) * most, v + ((kv - v) / by) * most];
  }
  if (Math.abs(ku - u) < 1e-6 && Math.abs(kv - v) < 1e-6) return null;
  return toWorld(ku, kv);
}

/* --- One frame -------------------------------------------------------------------------------------- */

const NO_YOU: LawnYou = { x: 0, y: 0, z: 0, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };

export function stepVolley(dt: number, you: LawnYou) {
  const c = court.c;
  const f = S.f;
  if (!c || !f || S.slots.length < 4 || dt <= 0) return;
  dt = Math.min(dt, net ? 0.12 : 0.05);
  S.dt = dt;
  const far = Math.hypot(you.x - c.x, you.z - c.z);
  if (volley.on && far > 45 && !volley.placeYou) {
    endVolley();
    return;
  }
  // far off: the four rest till you come back
  if (!volley.on && far > 220) return;
  // the crowd's been put out afresh (joinVolley will follow): nothing to move
  S.sinceCheck += dt;
  if (S.sinceCheck > 1) {
    S.sinceCheck = 0;
    const w = S.slots.find((s) => s.w)?.w;
    if (w && !people.includes(w)) return;
  }
  // a replay (it cuts in between frames): nothing's live till it's over
  if (volley.on && S.replayAt >= 0 && S.clock >= S.replayAt) {
    S.replayAt = -1;
    if (volley.phase === 'point') startReplay();
  }
  if (tape.st.on) {
    stepReplay(dt, you);
    return;
  }
  S.clock += dt;
  S.t += dt;
  for (const sl of S.slots) {
    if (sl.w) unbothered(sl.w, dt);
    sl.block = Math.max(0, sl.block - dt);
  }
  if (S.watcher) S.watcher.met = true;
  const me = volley.on ? you : NO_YOU;
  if (volley.on) arena.square = 0;
  S.me = volley.on ? you : null;
  if (volley.on) {
    [S.yu, S.yv] = toLocal(you.x, you.z);
    yourFeet = you.y - court.y;
    yourWay = you.facing;
    S.myT += dt;
    // down after a dive: no legs under you, and nothing you press counts, till you're up
    S.dive = Math.max(0, S.dive - dt);
    const down = S.dive > 0;
    if (!down && S.floored) {
      S.floored = false;
      if (arena.pose === 'floored') setPose('none');
    }
    if (down !== volley.down) {
      volley.down = down;
      changed();
    }
    // (with one on its way to your hands you pull up to play it, whatever you were running at)
    const planted = !!S.meet && !you.airborne;
    arena.run = down ? 0 : planted ? PLANT : RUN;
    arena.sprint = down ? 0 : planted ? PLANT : SPRINT;
    // (your side's to attack with: up to hit it, not just off the ground)
    arena.jump = down ? 0 : attacking() ? LEAP : JUMP;
    S.youVy = you.airborne && dt > 0 && Math.abs(you.y - S.youY) < 0.5 ? (you.y - S.youY) / dt : 0;
    S.youY = you.y;
    if (you.hit) S.press = { alt: false, t: 0 };
    if (you.alt) S.press = { alt: true, t: 0 };
    if (down || (S.press && (S.press.t += dt) > BUFFER)) S.press = null;
    // (the ball's dead before your arm got to it)
    if (S.swingAt >= 0 && !f.live && !S.toss) {
      S.swingAt = -1;
      missed();
    }
    if (S.wasUp && !you.airborne) turf(you.x, you.z, 7, 1.2, you.vx * 0.15, you.vz * 0.15);
    S.wasUp = you.airborne;
    S.poseT += dt;
    if (S.poseT > ((LAWN_END as Record<string, number>)[arena.pose] ?? 0.75) && arena.pose !== 'none' && arena.pose !== 'toss' && arena.pose !== 'cheer' && arena.pose !== 'hold' && arena.pose !== 'ready' && !down) setPose('none');
    if (arena.pose === 'cheer' && S.poseT > 1.6) setPose('none');
    // (off again before you've got over it)
    if (arena.pose === 'slump' && (you.airborne || Math.hypot(you.vx, you.vz) > 1.6)) setPose('none');
    // the ball in your hands: both of them on it, at the chest
    const holding = youHold();
    if (holding && (arena.pose === 'none' || (arena.pose === 'catch' && S.poseT > 0.2))) {
      setPose('hold');
      S.poseT = 0;
      blendBall();
    } else if (!holding && arena.pose === 'hold') setPose('none');
  }
  stepFx(dt);
  // with it in play, down in a stance between touches; stood easy between points
  if (volley.on) {
    const live = volley.phase === 'rally' || (volley.phase === 'serve' && S.server !== S.you && (!!S.toss || S.t > 0.4));
    if (live && arena.pose === 'none' && !me.airborne) {
      setPose('ready');
      S.poseT = 0;
    } else if (arena.pose === 'ready' && (!live || me.airborne)) setPose('none');
  }

  switch (volley.phase) {
    case 'serve':
      stepServe(dt, me);
      break;
    case 'rally':
      S.atNet = volley.on && me.airborne && S.dive <= 0 && S.yu > -1.4;
      // (not the end of a swing: that's through first)
      S.youBlock = S.atNet && !!S.press && !(arena.pose === 'spike' && S.myT < SWUNG);
      stepFlight(dt);
      if (volley.phase !== 'rally') {
        // (down: nobody stops dead for it. The ball's been moved on already this frame)
        stepBetween(dt, true);
        break;
      }
      if (f.gen !== S.planGen) replan();
      stepNpcs(dt);
      if (volley.on && volley.phase === 'rally') stepYou(me);
      if (volley.on) anticipate(me, dt);
      if (volley.phase === 'rally' && f.gen !== S.planGen) replan();
      break;
    case 'point':
      stepBetween(dt);
      if (volley.phase !== 'point') break;
      if (S.winner >= 0 && S.t > 1.4) {
        if (volley.on) {
          volley.phase = 'over';
          S.t = 0;
          volley.winner = S.winner === 0 ? 'us' : 'them';
          if (volley.hard && S.winner === 0) volley.beat = beatHard('volley') ? 'first' : 'again';
          const b = volley.ball!;
          sfx('buzzer', b.x, b.y + 2, b.z);
          sfx('cheer', b.x, b.y + 2, b.z, 1.3);
          for (const [i, sl] of S.slots.entries()) if (sl.w) (sl.team === S.winner ? cheer : rue)(i);
          if (S.watcher && S.winner === 0) cheerWatcher();
          if (S.winner === 0) for (let k = -2; k <= 2; k++) {
            const [cx, cz] = toWorld(S.yu + 1 + Math.abs(k) * 0.4, clamp(S.yv, -2, 2) + k * 1.6);
            throwUp(cx, groundAt(cx, cz) + 0.6, cz, 42, 6.5, 0, 0, true);
          }
          say(S.winner === 0 ? `You and ${volley.mate} win it, ${S.score[0]}–${S.score[1]}!` : `${volley.them} take it, ${S.score[1]}–${S.score[0]}`, S.winner === 0 ? 'good' : 'bad');
          changed();
        } else {
          // the four on their own: shake hands, go again (the ball goes to the new server)
          newMatch(S.winner === 0 ? 1 : 0);
          for (const [i, sl] of S.slots.entries()) sl.spot = serveSpot(i);
        }
      } else if (net) {
        if (net.runs && S.winner < 0 && S.hold === S.server && S.holdT > 0.35 && S.t > 2.2 && (allSet() || S.t > 8)) {
          net.say([SAY.serve, known(S.server), S.leap && net.who[S.server] === 'cpu' ? 1 : 0]);
          enterServe();
        }
      } else if (S.winner < 0 && S.hold === S.server && S.holdT > 0.35 && (allSet() || S.t > 10)) enterServe();
      break;
    case 'over':
      stepBetween(dt);
      break;
  }

  stepDunk(dt);
  if (net) for (let i = 0; i < 4; i++) if (elsewhere(i)) stepElsewhere(i, dt);
  for (const [i, sl] of S.slots.entries()) if (sl.w && !elsewhere(i)) {
    settle(sl.w);
    if (sl.dove) backUp(i);
  }
  if (S.watcher) stepWatcher(dt);
  bodies(dt);
  syncHeld();
  if (volley.on) {
    placeCamera(S.yu, S.yv, you.y - court.y, dt);
    arena.eyes = eyesOn;
    yourFacing(me, dt);
    updateCue(me);
    leadYou(me, dt);
  }
  drawBall(dt);
  // (whoever's just played it, their hands on it as it's drawn: giving, and on its way off them)
  for (const sl of S.slots) if (sl.w) followThrough(sl.w, 0);
  if (volley.on) {
    // (with the ball as it's drawn: giving, and on its way off them)
    handsOnTouch(S.clock, you.x, you.z);
    handsOnBlock(S.clock);
    makeRoom(you, dt);
    stepLean(dt, S.dive <= 0);
    offIt(arena.pose === 'spike' && arena.poseT > -0.5 && (f.live || !!S.toss));
  }
  tellThem(dt, you);
  if (volley.on) tape.record(S.clock, you.x, you.y, you.z, you.facing, Math.hypot(you.vx, you.vz), you.airborne);
}

/** A hammered spike's show: the world slowed as it's struck (held a beat,
    then eased back, by real time), the ball alight while it flies, the ring
    where it hit the grass spreading */
function stepFx(dt: number) {
  const f = S.f!;
  const fx = volley.fx;
  if (S.slamT !== -1 && S.slowed > 0 && sim.rate > S.slowed) sim.rate += (S.slowed - sim.rate) * (1 - Math.exp((-dt / Math.max(sim.rate, 0.05)) * 40));
  if (S.slamT >= 0) {
    const real = dt / Math.max(sim.rate, 0.05);
    S.slamT += real;
    if (S.slamT > SLAM_HOLD) {
      S.slowed = -1;
      sim.rate += (1 - sim.rate) * (1 - Math.exp(-real * 12));
      // (the clock's its own again; the fire and the ring play on)
      if (sim.rate > 0.99) {
        sim.rate = 1;
        S.slamT = -1;
      }
    }
  }
  if (f.slam && f.live && volley.on) fx.hot = 1;
  else if (fx.hot > 0) fx.hot = Math.max(0, fx.hot - dt * 2.2);
  if (fx.boom && (fx.boom.t += dt) > 0.8) fx.boom = null;
  // the streak behind a fast one (and the ball squashed as it's struck: drawBall)
  const fast = f.live && f.kind !== 'pass' && f.kind !== 'set' ? smooth01((Math.hypot(f.vu, f.vv, f.vh) - 10) / 8) : 0;
  show.fast += (fast - show.fast) * (1 - Math.exp(-dt * (fast > show.fast ? 30 : 9)));
  stepShow(dt, dt / Math.max(sim.rate, 0.05));
}

/** Bits of the grass kicked up at (x, z) */
function turf(x: number, z: number, n: number, up: number, dx = 0, dz = 0) {
  throwUp(x, groundAt(x, z), z, n, up, dx, dz);
}

/** The world's clock back to its own (if it was a spike of yours that slowed it), the fire out: joining, leaving */
function endSlam() {
  if (S.slamT !== -1) sim.rate = 1;
  S.slamT = -1;
  S.slowed = -1;
  S.swingAt = -1;
  S.meet = null;
  volley.fx.hot = 0;
  volley.fx.boom = null;
  clearShow();
}

/** Everyone in their place for the serve (you only have to be, serving, behind your line) */
function allSet(): boolean {
  for (const [i, sl] of S.slots.entries()) {
    if (i === S.you) {
      if (i === S.server && !inServeBox(S.yu, S.yv)) return false;
      continue;
    }
    const w = sl.w;
    if (!w) continue;
    // (somebody else: only that they're behind the line to serve)
    if (elsewhere(i) && net!.who[i] === 'them') {
      if (i === S.server && side(sl.team) * posOf(i)[0] < HU) return false;
      continue;
    }
    // (the server on their mark; the rest near enough theirs to be there by the toss)
    const [u, v] = posOf(i);
    const off = Math.hypot(u - sl.spot[0], v - sl.spot[1]);
    if (i === S.server ? off > 0.45 || w.play!.pace > 0.8 : off > 1.6) return false;
  }
  return true;
}

/** Up off the grass after a dive: they carry on from where they landed (not slid back to where they took off) */
function backUp(i: number) {
  const sl = S.slots[i];
  const w = sl.w!;
  if (w.hop > 0 || Math.abs(w.vx) + Math.abs(w.vz) > 0.3) return;
  sl.dove = false;
  w.vx = w.vz = 0;
  // (kept on their own side)
  const s = side(sl.team);
  const [u, v] = toLocal(w.home[0] + w.ox, w.home[1] + w.oz);
  const [x, z] = toWorld(s * Math.max(0.3, s * u), v);
  w.ox = w.home[0] + w.ox - x;
  w.oz = w.home[1] + w.oz - z;
  w.home[0] = x;
  w.home[1] = z;
  // (what's left over, if any, they ease off as ever)
}

/** Everyone's bodies (lawnBody.ts): turned the way they mean to face without
    a jerk, their eyes on the ball, walking about easily between points */
const eyesOn: [number, number, number] = [0, 0, 0];
function bodies(dt: number) {
  const b = volley.ball!;
  eyesOn[0] = b.x;
  eyesOn[1] = b.y;
  eyesOn[2] = b.z;
  const easy = volley.phase === 'point' || volley.phase === 'over' || (volley.phase === 'serve' && !S.toss);
  for (const sl of S.slots) if (sl.w) {
    body(sl.w, sl.turn, easy, dt);
    // a hop for joy: down into it first (lawnBody.ts), then up
    if (sl.hopIn >= 0 && (sl.hopIn -= dt) < 0) {
      sl.hopIn = -1;
      if (free(sl.w) && sl.w.play!.move === 'cheer') hopUp(sl.w, sl.hopV);
    }
    // the grass off their feet as they come down (the more, flat out on it)
    const off = sl.w.hop > 0.03 || flying(sl.w);
    if (sl.off && !off) {
      if (sl.dove || sl.w.play!.move === 'dive') turf(sl.w.x, sl.w.z, 20, 1.7, sl.w.vx * 0.5, sl.w.vz * 0.5);
      else turf(sl.w.x, sl.w.z, 6, 1.1);
    }
    sl.off = off;
  }
  if (S.watcher) {
    body(S.watcher, S.watcherTurn, true, dt);
    if (S.watcherHop >= 0 && (S.watcherHop -= dt) < 0 && free(S.watcher)) hopUp(S.watcher, 2.6);
  }
}
function hopUp(w: Person, v: number) {
  w.vy = v;
  w.hop = 0.01;
}
function body(w: Person, turn: Turning, easy: boolean, dt: number) {
  const p = w.play;
  if (!p) return;
  // (up out of the stance, and down into it, over a half second or so)
  p.easy = clamp((p.easy ?? 0) + (easy ? dt : -dt) / (easy ? 0.7 : 0.4), 0, 1);
  p.eyes = eyesOn;
  if (knocked(w)) turn.v = 0;
  else {
    // (diving, the way they went)
    if (sprawled(w)) w.home[2] = p.face;
    turnBody(w, turn, dt);
  }
}

/** How long each move runs before the ready stance again */
const MOVE_DONE: Partial<Record<Move, number>> = { bump: 0.7, set: 0.7, spike: 1.1, block: 0.95, serve: 1.2, floater: 0.6, underhand: 1.0, cheer: 1.4, pump: 1.2, clap: 1.45, slump: 1.6, rue: 1.5, dive: 1.3, pickup: 0.95, bagToss: 0.9, catch: 0.6 };

/** An NPC's move runs its course, then back to the ready stance */
function settle(w: Person) {
  const p = w.play!;
  const T = MOVE_DONE[p.move];
  if (T !== undefined && p.t > T) setMove(w, 'ready');
  if (p.move === 'none' && p.pace < 0.3) setMove(w, 'ready');
}

/** Walk a player toward (u, v), on their own side, facing the ball (or the
    net, or `look`); `acc` how hard they go (a burst after the ball) */
function walkTo(i: number, u: number, v: number, speed: number, dt: number, acc = ACC, look?: [number, number]) {
  const sl = S.slots[i];
  const w = sl.w;
  if (!w || sprawled(w) || elsewhere(i)) return;
  const p = w.play!;
  const s = side(sl.team);
  const [x, z] = toWorld(s * clamp(s * u, 0.4, HU + VOLLEY.pad + 1.5), clamp(v, -HV - VOLLEY.pad - 1.5, HV + VOLLEY.pad + 1.5));
  const b = volley.ball!;
  const live = volley.phase === 'rally' || (volley.phase === 'serve' && !!S.toss);
  if (look) p.face = yawTo(w.x, w.z, look[0], look[1]);
  else if (live) p.face = yawTo(w.x, w.z, b.x, b.z);
  else {
    const [nx, nz] = toWorld(0, clamp(v, -HV, HV) * 0.5);
    p.face = yawTo(w.x, w.z, nx, nz);
  }
  // (a step or two with the ball in play: shuffled, still facing it)
  run(w, sl.vel, x, z, speed, dt, acc, live);
}

type Vel = { vx: number; vz: number };

/**
 * Run a player's spot toward (tx, tz) as legs do: speeding up, slowing down
 * to pull up on it (never past it), turning through a curve rather than on
 * the spot; facing the way they run, or `play.face` once they're there (or
 * all along, shuffling, for a short move with the ball in play). fieldPlay's
 * `steer` without the snap.
 */
function run(w: Person, vel: Vel, tx: number, tz: number, speed: number, dt: number, acc = ACC, shuffle = false) {
  const p = w.play!;
  p.tx = tx;
  p.tz = tz;
  p.speed = speed;
  if (!free(w) || sprawled(w)) {
    vel.vx = vel.vz = 0;
    p.pace = 0;
    return;
  }
  const dx = tx - w.home[0];
  const dz = tz - w.home[1];
  const d = Math.hypot(dx, dz);
  const want = d > 0.02 ? Math.min(speed, Math.sqrt(2 * DEC * 0.75 * d)) : 0;
  const cur = Math.hypot(vel.vx, vel.vz);
  let ax = (d > 0.02 ? (dx / d) * want : 0) - vel.vx;
  let az = (d > 0.02 ? (dz / d) * want : 0) - vel.vz;
  const a = Math.hypot(ax, az);
  const lim = (want < cur - 0.05 ? Math.max(DEC, acc) : acc) * dt;
  if (a > lim) {
    ax *= lim / a;
    az *= lim / a;
  }
  vel.vx += ax;
  vel.vz += az;
  let sp = Math.hypot(vel.vx, vel.vz);
  // (off the ground there's nothing to push off: they go no faster till they're down)
  if (sp > cur && (w.hop > 0.03 || flying(w))) {
    const k = Math.max(cur, 0.4) / Math.max(sp, 0.4);
    vel.vx *= k;
    vel.vz *= k;
    sp *= k;
  }
  if (sp * dt >= d && sp < 2.5) {
    // (on it)
    w.home[0] = tx;
    w.home[1] = tz;
    if (want < 0.3) vel.vx = vel.vz = 0;
  } else {
    w.home[0] += vel.vx * dt;
    w.home[1] += vel.vz * dt;
  }
  p.pace = Math.hypot(vel.vx, vel.vz);
  // (at a shuffle they face it; the faster they go, the more they open up
  // and run, the eyes still on it)
  const open = shuffle ? smooth01((p.pace - 1.9) / 1.4) * smooth01((d - 0.6) / 0.7) : smooth01((p.pace - 0.8) / 0.9) * smooth01((d - 0.25) / 0.5);
  w.home[2] = open > 0 && p.pace > 0.05 ? openTo(p.face, Math.atan2(vel.vx, vel.vz), w.yaw, open) : p.face;
}

/** Pull up: run on to where they'd stop from the pace they're going */
function pullUp(w: Person, vel: Vel, dt: number) {
  const sp = Math.hypot(vel.vx, vel.vz);
  const k = sp / (2 * DEC);
  run(w, vel, w.home[0] + vel.vx * k, w.home[1] + vel.vz * k, sp, dt, ACC);
}

/** Down on the grass off a dive: they go nowhere till they're up */
const sprawled = (w: Person) => w.play!.move === 'dive' && w.play!.t < SPRAWL_RUN;

const knocked = (w: Person) => w.react !== Act.None || w.fall > 0;

/** Mid-game they don't stop to wave at you as you come by (as people on the
    paths do): they've met you */
function unbothered(w: Person, dt: number) {
  w.play!.t += dt;
  w.met = true;
  if (w.react === Act.Wave) w.react = Act.None;
  // (dunked on: not down as long as somebody who's been run over, and straight back into it once they're up)
  if (w.react === Act.Down) w.reactT += dt * 1.6;
  else if (w.react === Act.Shake || w.react === Act.Flee) w.react = Act.None;
}

/** Pleased with it: arms up and a hop, a fist, or a few claps */
function cheer(i: number) {
  const w = S.slots[i].w;
  if (!w || elsewhere(i) || !free(w) || flying(w) || sprawled(w)) return;
  const how = pick(['cheer', 'cheer', 'pump', 'clap'] as const);
  setMove(w, how);
  if (how !== 'cheer') return;
  S.slots[i].hopIn = CHEER_DIP;
  S.slots[i].hopV = 2 + Math.random();
}
/** how long they sink into a hop for joy before they leave the ground (s: lawnBody.ts has them do it) */
const CHEER_DIP = 0.13;

/** Not pleased: bent over it, or hands on the head */
function rue(i: number) {
  const w = S.slots[i].w;
  if (!w || elsewhere(i) || !free(w) || flying(w) || w.play!.move === 'dive') return;
  setMove(w, pick(['slump', 'rue'] as const));
}

/* --- A high five --------------------------------------------------------------------------------------- */

/** How near they come to (m), and how high the hands meet over their feet (m) */
const FIVE_AT = 0.92;
const FIVE_H = 1.78;
/** how long before the hands meet they go up, and after it come down (s) */
const FIVE_UP = 0.3;
const FIVE_DOWN = 0.4;

/** The two who won it, in to each other (you too: your partner comes over) */
function startFive(team: Team) {
  const [a, b] = team === 0 ? [0, 1] : [2, 3];
  const [au, av] = posOf(a);
  const [bu, bv] = posOf(b);
  const yours = a === S.you || b === S.you;
  if (Math.hypot(au - bu, av - bv) > (yours ? 6 : 5) || Math.random() > (yours ? 0.9 : 0.6)) return;
  // (not if the ball's theirs to go and fetch)
  if (S.f!.u * side(team) > 0) return;
  S.five.on = true;
  S.five.a = a;
  S.five.b = b;
  S.five.t = -9;
}

/** The high five, `dt` on */
function stepFive(dt: number) {
  const five = S.five;
  const { a, b } = five;
  const wa = a === S.you ? null : S.slots[a].w;
  const wb = b === S.you ? null : S.slots[b].w;
  const busy = (i: number) => i === S.fetch || i === S.hold || (S.lob.on && S.server === i);
  if ((wa && knocked(wa)) || (wb && knocked(wb)) || (five.t < -FIVE_UP && (S.t > 2.4 || busy(a) || busy(b)))) {
    five.on = false;
    return;
  }
  const at = (i: number): [number, number, number] => {
    const w = i === S.you ? null : S.slots[i].w;
    return w ? [w.x, w.y, w.z] : S.me ? [S.me.x, S.me.y, S.me.z] : [0, 0, 0];
  };
  const A = at(a);
  const B = at(b);
  const dx = B[0] - A[0];
  const dz = B[2] - A[2];
  const d = Math.hypot(dx, dz) || 1;
  // in to each other (the one who isn't you, all the way), facing
  for (const [i, w, s, other] of [
    [a, wa, 1, B],
    [b, wb, -1, A],
  ] as const) {
    if (!w) continue;
    const go = (d - FIVE_AT) * (wa && wb ? 0.5 : 1);
    const [u, v] = toLocal(w.x + (dx / d) * s * go, w.z + (dz / d) * s * go);
    walkTo(i, u, v, 4.2, dt, ACC, [other[0], other[2]]);
  }
  if (five.t < -FIVE_UP) {
    if (d > FIVE_AT + 0.4) return;
    five.t = -FIVE_UP;
    if ((!wa || !wb) && (arena.pose === 'cheer' || arena.pose === 'pump')) setPose('none');
  }
  const was = five.t;
  five.t += dt;
  // the hands: right to right, up between them
  const x = (A[0] + B[0]) / 2;
  const z = (A[2] + B[2]) / 2;
  const y = (A[1] + B[1]) / 2 + FIVE_H;
  const w = strikeWeight(five.t, FIVE_UP, FIVE_DOWN);
  if (wa) reachFor(wa, 'palm', x, y, z, 0.02, -1, w);
  if (wb) reachFor(wb, 'palm', x, y, z, 0.02, -1, w);
  if (!wa || !wb) {
    touchYou(x, y, z, w, false, -1);
    S.fiveYaw = wa ? Math.atan2(-(A[0] - B[0]), -(A[2] - B[2])) : Math.atan2(-dx, -dz);
  }
  if (was < 0 && five.t >= 0) sfx('catch', x, y, z, 0.8);
  if (five.t > FIVE_DOWN) five.on = false;
}

/** The one you replaced: off the side line on your half, watching, cheering your points */
function stepWatcher(dt: number) {
  const w = S.watcher!;
  const p = w.play;
  if (!p) return;
  p.t += dt;
  const lane = S.you >= 0 ? S.slots[S.you].lane : 1;
  const [x, z] = toWorld(-HU * 0.45, lane * (HV + WATCH_OUT));
  const b = volley.ball!;
  p.face = yawTo(w.x, w.z, b.x, b.z);
  run(w, S.watcherVel, x, z, 3, dt);
  settle(w);
}

function cheerWatcher() {
  const w = S.watcher;
  if (!w || !w.play) return;
  sfx('cheer', w.x, w.y + 1.6, w.z, 0.9);
  if (!free(w)) return;
  setMove(w, 'cheer');
  S.watcherHop = CHEER_DIP;
}

/** how high over their feet a serve's struck (m, size 1): as high as the hand goes, up on the toes */
const SERVE_AT = 2.02;

/* --- Serving ---------------------------------------------------------------------------------------- */

function stepServe(dt: number, you: LawnYou) {
  const i = S.server;
  const b = volley.ball!;
  for (const [j, sl] of S.slots.entries()) if (sl.w && j !== i) walkTo(j, sl.spot[0], sl.spot[1], 4, dt);
  b.held = 'script';
  if (i === S.you) {
    yourServe(dt, you);
    return;
  }
  if (elsewhere(i)) {
    serveElsewhere(dt, i);
    return;
  }
  const sl = S.slots[i];
  const w = sl.w!;
  if (S.leap) {
    leapServe(dt, i);
    return;
  }
  walkTo(i, sl.spot[0], sl.spot[1], 3.2, dt);
  if (!S.toss) {
    holdAt(b, handsOf(i));
    // (a moment on the mark, a look across, then the toss)
    const wait = volley.on ? 1.0 : 0.7;
    if (S.t > wait && w.play!.pace < 0.4 && free(w)) {
      // up from the hand it's in, to as high as they reach
      const top = w.y + SERVE_AT * w.look.size;
      S.toss = { y: b.y, vh: Math.sqrt(2 * G * Math.max(0.3, top - b.y)), t: 0, high: null };
      spinAlong(b, Math.sin(w.yaw), Math.cos(w.yaw), SPIN_TOSS);
      setMove(w, 'floater', (S.toss.vh - 0.25) / G);
      blendBall();
    }
    return;
  }
  const toss = S.toss;
  toss.t += dt;
  toss.vh -= G * dt;
  toss.y += toss.vh * dt;
  const [hx, , hz] = handsOf(i, 0.35, 0, 0.05);
  b.x = hx;
  b.y = toss.y;
  b.z = hz;
  // up out of the left hand, the right palm up to meet it at the top of the toss
  if (toss.t < 0.16) reachFor(w, 'hold', b.x, b.y, b.z, b.r, 1, 1 - smooth01(toss.t / 0.16));
  else reachFor(w, 'palm', b.x, w.y + SERVE_AT * w.look.size, b.z, b.r, -1, strikeWeight(-Math.max(0, (toss.vh - 0.25) / G), 0.2));
  if (toss.vh < 0.25) {
    struck(w, 'palm', b.x, b.y, b.z, b.r, -1, b);
    const K = skillOf(i);
    const q = pro(i) ? rand(0.82, 1) : rand(0.55, 1);
    const fault = Math.random() < K.fault ? pick(['net', 'long'] as const) : null;
    serveFrom(i, q, rand(-1, 1), rand(-0.6, 1), false, fault);
  }
}

/** How far off the net a jump serve's hit (over the line, having left the
    ground behind it), how high, and how long the toss for it's in the air (s) */
const LEAP_AT = HU - 0.35;
const LEAP_H = 3.0;
const LEAP_T = 1.32;

/** The ball tossed up from where it is, to come down through (u, v) at `h` (world) in LEAP_T */
function tossHigh(u: number, v: number, h: number) {
  const b = volley.ball!;
  const [x1, z1] = toWorld(u, v);
  S.toss = { y: b.y, vh: (h - b.y) / LEAP_T + (G * LEAP_T) / 2, t: 0, high: { x0: b.x, z0: b.z, x1, z1, T: LEAP_T } };
  spinAlong(b, x1 - b.x, z1 - b.z, -SPIN_TOSS * 2);
  blendBall();
}

/** A toss gone up high, on by dt: the ball where it is now */
function flyToss(dt: number) {
  const b = volley.ball!;
  const toss = S.toss!;
  const h = toss.high!;
  toss.t += dt;
  toss.vh -= G * dt;
  toss.y += toss.vh * dt;
  const k = toss.t / h.T;
  b.x = h.x0 + (h.x1 - h.x0) * k;
  b.z = h.z0 + (h.z1 - h.z0) * k;
  b.y = toss.y;
}

/**
 * One of them, jump serving: a few steps back from the line, the ball
 * tossed up high out in front, then in after it as a hitter goes in after a
 * set, up, and through it with all the topspin they've got.
 */
function leapServe(dt: number, i: number) {
  const b = volley.ball!;
  const sl = S.slots[i];
  const w = sl.w!;
  const p = w.play!;
  const s = side(sl.team);
  const v = sl.spot[1] * 0.9;
  if (!S.toss) {
    walkTo(i, sl.spot[0], sl.spot[1], 3.2, dt);
    holdAt(b, handsOf(i));
    if (p.move !== 'bagToss') {
      if (S.t > (volley.on ? 0.9 : 0.7) && p.pace < 0.4 && free(w)) setMove(w, 'bagToss');
    } else if (p.t >= LIFE_T.toss) tossHigh(s * LEAP_AT, v, w.y + LEAP_H * w.look.size);
    return;
  }
  flyToss(dt);
  const left = LEAP_T - S.toss.t;
  const [px, pz] = [S.toss.high!.x1, S.toss.high!.z1];
  const py = w.y + LEAP_H * w.look.size;
  const su = s * (LEAP_AT + 0.42);
  if (left > TAKEOFF) {
    // in after it: slow, then quick
    const [wu, wv] = posOf(i);
    const d = Math.hypot(su - wu, v - wv);
    if (left < APPROACH) walkTo(i, su, v, clamp(d / Math.max(0.12, left - TAKEOFF) + 0.6, 1.5, 7), dt, BURST, [px, pz]);
    else walkTo(i, sl.spot[0], sl.spot[1], 2, dt, ACC, [px, pz]);
    if (left <= TAKEOFF + SWING_BACK && p.move !== 'spike' && free(w)) setMove(w, 'spike', left - TAKEOFF);
  } else {
    if (p.move !== 'spike' && left > TAKEOFF - 0.1 && free(w)) setMove(w, 'spike');
    if (!sl.up && p.move === 'spike') {
      sl.up = true;
      sfx('jump', w.x, w.y, w.z, 0.7);
    }
    // (in under it, but not past it: it's met out in front)
    walkTo(i, s * (LEAP_AT + 0.24), v, 2.2, dt, DEC, [px, pz]);
  }
  if (left < 0.3 && p.move === 'spike') reachFor(w, 'palm', px, py, pz, R, -1, strikeWeight(-left, 0.26), whipWeight(-left));
  if (left > 0) return;
  sl.up = false;
  if (p.move !== 'spike' || knocked(w)) {
    // (knocked off it: it drops, and they'll go again, from the ground)
    S.toss = null;
    S.leap = false;
    sl.spot = serveSpot(i);
    S.t = 0;
    blendBall();
    return;
  }
  b.x = px;
  b.y = py;
  b.z = pz;
  S.owe += Math.min(0.05, -left);
  struck(w, 'palm', px, py, pz, R, -1, b);
  const K = skillOf(i);
  const fault = Math.random() < K.fault * 1.7 ? pick(['net', 'long'] as const) : null;
  serveFrom(i, pro(i) ? rand(0.7, 1) : rand(0.35, 1), rand(-1, 1), rand(-0.4, 1), true, fault);
}

/** Your high toss: run up under it, jump, and hit it as you would a set */
function yourLeap(dt: number, you: LawnYou) {
  const b = volley.ball!;
  flyToss(dt);
  const toss = S.toss!;
  const left = toss.high!.T - toss.t;
  if (arena.pose === 'toss' && toss.t > 0.4) setPose('none');
  const rel = b.y - you.y;
  const dist = Math.hypot(b.x - you.x, b.z - you.z);
  const near = dist < REACH && rel > 1.1 && rel < REACH_UP + 0.2;
  // the arm back as you go up, and held there till you swing
  if (you.airborne && toss.vh < 0 && S.swingAt < 0) {
    if (arena.pose !== 'spike') {
      setPose('spike', clamp(left, 0.05, 0.3));
      S.poseT = -0.3;
    }
    arena.poseT = Math.min(arena.poseT, WAIT.spike);
    S.poseT = Math.min(S.poseT, WAIT.spike);
    if (left < 0.25 && dist < REACH + 0.4) handsOn('palm', b.x, b.y, b.z, strikeWeight(-Math.max(0, left), 0.22) * 0.9, you.x, you.z, 0);
  }
  const due = S.swingAt >= 0;
  if (due) {
    // (swinging: the hand to where it's going to be, as it gets there)
    swingOn();
    handsOn('palm', b.x, b.y, b.z, 1, you.x, you.z, whipWeight(-Math.max(0, S.swingAt - S.clock)));
    if (S.clock < S.swingAt - 1e-6) return;
    S.swingAt = -1;
  } else if (S.press && !S.press.alt && near && toss.vh < 0 && you.airborne && you.up > 0.2) {
    S.press = null;
    S.swingAt = S.clock + SWING;
    swingNow();
    return;
  }
  if (due || (S.press && !S.press.alt && near && toss.vh < 0)) {
    S.press = null;
    const air = due || (you.airborne && you.up > 0.2);
    const qh = clamp(1 - Math.abs(rel - 2.3) / 1.1, 0, 1);
    const qu = clamp(you.up / 0.75, 0, 1);
    const q = air ? clamp(0.35 + 0.65 * qh * (0.4 + 0.6 * qu) - clamp((dist - 0.6) / 2, 0, 0.3), 0, 1) : 0.35;
    if (arena.pose === 'spike') arena.poseT = Math.max(arena.poseT, 0);
    else setPose(air ? 'spike' : 'serve');
    S.poseT = 0;
    onIt(air ? 'spike' : 'serve');
    volley.cue = null;
    const perfect = air && q > PERFECT;
    serveFrom(S.you, q, you.aimX, you.aimY, air, q < 0.3 && Math.random() < 0.4 ? 'net' : null);
    if (perfect) {
      const f = S.f!;
      f.slam = true;
      volley.fx.hot = 1;
      volley.fx.boom = null;
      S.slamT = 0;
      slowTo(SLAM_RATE);
      arena.shake = 0.8;
      volley.stats.perfect++;
      say('Perfect jump serve!', 'good');
    } else if (air) spikeGrade(q, rel);
    S.hitT = S.clock;
    return;
  }
  if (b.y < groundAt(b.x, b.z) + 1.0 && toss.vh < 0) {
    // let it drop: it's yours to toss again
    S.toss = null;
    S.tossAt = null;
    volley.cue = null;
    if (arena.pose === 'spike') setPose('none');
    blendBall();
  }
}

/** How well a swing was timed, said: high on it's early, down past the shoulder it's late */
function spikeGrade(q: number, rel: number) {
  if (q > 0.8) grade('Great!', 'good');
  else if (q > 0.62) grade('Good', 'info');
  else if (rel > 2.5) grade('Early', 'bad');
  else if (rel < 1.95) grade('Late', 'bad');
  else grade('Good', 'info');
}

/** From the press to your hand on it, serving from the ground (s); and how high the toss for it goes over your feet (m) */
const SERVE_SWING = 0.1;
const TOSS_UP = 2.18;
const TOSS_OUT = 0.27;

function yourServe(dt: number, you: LawnYou) {
  const b = volley.ball!;
  arena.face = arena.yaw;
  if (S.toss?.high) {
    yourLeap(dt, you);
    return;
  }
  const fx = -Math.sin(arena.yaw);
  const fz = -Math.cos(arena.yaw);
  if (!S.toss) {
    holdAt(b, handsOf(S.you));
    if (S.t > 0.3 && S.press?.alt && S.yu < -HU - 0.05) {
      // up high, out in front, to go up after
      S.press = null;
      const u = Math.min(S.yu + 1.5, -HU + 0.02);
      const v = clamp(S.yv, -HV + 0.4, HV - 0.4);
      tossHigh(u + 0.45, v, you.y + LEAP_H + 0.12);
      S.tossAt = [S.yu, S.yv];
      S.standAt = [u, v];
      const [x, z] = toWorld(u, v);
      volley.cue = { x, z, y: groundAt(x, z), t: 0, T: LEAP_T, who: 'you', go: false };
      S.cueKind = 'spike';
      setPose('toss');
      S.poseT = 0;
      return;
    }
    if (S.t > 0.3 && (S.press || S.t > 14)) {
      S.press = null;
      // up from your hand to as high as you reach (the top's the sweet spot)
      S.toss = { y: b.y, vh: Math.sqrt(2 * G * (you.y + TOSS_UP - b.y)), t: 0, high: null };
      spinAlong(b, fx, fz, SPIN_TOSS);
      S.tossAt = [S.yu, S.yv];
      setPose('toss');
      S.poseT = 0;
      blendBall();
    }
    return;
  }
  const toss = S.toss;
  toss.t += dt;
  toss.vh -= G * dt;
  toss.y += toss.vh * dt;
  b.x = you.x + fx * TOSS_OUT;
  b.z = you.z + fz * TOSS_OUT;
  b.y = toss.y;
  if (S.swingAt >= 0) {
    // your arm's on its way through: to where the ball'll be as it gets there
    const t = Math.max(0, S.swingAt - S.clock);
    arena.poseT = S.poseT = -t;
    handsOn('palm', b.x + you.vx * t, b.y + toss.vh * t - (G * t * t) / 2, b.z + you.vz * t, 1, you.x, you.z, whipWeight(-t), t);
    if (S.clock < S.swingAt - 1e-6) return;
    S.swingAt = -1;
    // (and anything pressed since was for this: it's not to be played again on its way out of your hand)
    S.press = null;
    const q = S.served;
    const fault = q < 0.3 && Math.random() < 0.4 ? 'net' : null;
    onIt('serve');
    serveFrom(S.you, q, you.aimX, you.aimY, you.airborne && you.up > 0.3, fault);
    return;
  }
  if (S.press && !S.press.alt && toss.t > 0.12 && b.y - you.y < REACH_UP + 0.3) {
    S.press = null;
    // the top of the toss is the sweet spot: power and aim
    S.served = clamp(1 - (toss.vh * toss.vh) / (2 * G) / 0.9, 0, 1);
    S.swingAt = S.clock + SERVE_SWING;
    setPose('serve', SERVE_SWING);
    S.poseT = -SERVE_SWING;
    return;
  }
  if (toss.y < you.y + 0.8 && toss.vh < 0) {
    // let it drop: caught, toss it again
    S.toss = null;
    S.tossAt = null;
    setPose('none');
    blendBall();
  }
}

/* --- Between points ---------------------------------------------------------------------------------- */

/**
 * The beat between points (and after the match): the ball rolls dead; the
 * one nearest it on its side jogs over and picks it up, and if they're not
 * serving next they turn and toss it, underarm (over the net if it has to
 * go), to whoever is; the others, after a moment, jog back to their places.
 */
function stepBetween(dt: number, flown = false) {
  const b = volley.ball!;
  b.held = 'script';
  for (const [i, sl] of S.slots.entries()) {
    const w = sl.w;
    if (!w || i === S.fetch || knocked(w) || elsewhere(i)) continue;
    const p = w.play!;
    sl.wait -= dt;
    if (S.five.on && (i === S.five.a || i === S.five.b) && S.t > 0.3) continue;
    // (tossing it, or straightening up with it, or catching it: on the spot)
    const busy = i === S.hold && i !== S.server;
    if (sl.wait > 0 || busy || p.move === 'catch' || p.move === 'bagToss' || (p.move === 'pickup' && p.t < 0.9)) {
      if (busy) {
        const h = handsOf(S.server);
        p.face = yawTo(w.x, w.z, h[0], h[2]);
      }
      // (a step or two back off the net first, if it's to go over it)
      if (busy && tooNear(i)) walkTo(i, side(sl.team) * 1.8, posOf(i)[1], 2.6, dt, ACC, [w.x + Math.sin(p.face), w.z + Math.cos(p.face)]);
      else pullUp(w, sl.vel, dt);
    } else {
      // (a jog if it's a way, a walk the last of it)
      const [u, v] = posOf(i);
      const far = Math.hypot(u - sl.spot[0], v - sl.spot[1]) > 2.5;
      walkTo(i, sl.spot[0], sl.spot[1], far || (i === S.server && S.hold !== i) ? 4.3 : 3, dt);
    }
  }
  if (S.five.on && S.t > 0.3) stepFive(dt);
  if (S.lob.on) stepLob(dt);
  else if (S.hold >= 0) stepHolding(dt);
  else {
    const f = S.f!;
    // loose: rolling to a stop, till someone's got it
    if (!flown) stepFlight(dt);
    // (with others on it, nobody's sent for it: it's thrown back in)
    if (net) {
      if (S.t > 1.1 && (lobbable(S.server) || S.t > 3)) lobTo(S.server);
      return;
    }
    if (S.fetch < 0 && S.t > 0.25) S.fetch = fetcher();
    if (S.fetch >= 0) fetching(dt);
    // (nobody could get to it: it's thrown back in from where it lies)
    // (or it's gone a long way: it's thrown back in, sooner)
    const gone = Math.abs(f.u) > HU + 4 || Math.abs(f.v) > HV + 4;
    if (S.hold < 0 && !S.lob.on && S.t > (gone ? 2.2 : 5) && lobbable(S.server)) {
      if (S.fetch >= 0) setMove(S.slots[S.fetch].w!, 'ready');
      S.fetch = -1;
      lobTo(S.server);
    }
  }
}

/** The one to go and get it: the nearer of the two on its side who aren't you */
function fetcher(): number {
  const f = S.f!;
  let best = -1;
  let bd = Infinity;
  for (const [i, sl] of S.slots.entries()) {
    if (!sl.w || i === S.you || knocked(sl.w)) continue;
    if (f.u * side(sl.team) < 0) continue;
    const [u, v] = posOf(i);
    const d = Math.hypot(f.u - u, f.v - v);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** Over to the ball, and when it's stopped (near enough), down for it */
function fetching(dt: number) {
  const f = S.f!;
  const i = S.fetch;
  const sl = S.slots[i];
  const w = sl.w;
  if (!w || knocked(w)) {
    S.fetch = -1;
    return;
  }
  const p = w.play!;
  if (p.move === 'pickup') {
    pullUp(w, sl.vel, dt);
    const lying = volley.ball!;
    reachFor(w, 'hold', lying.x, lying.y, lying.z, lying.r, -1, smooth01(p.t / LIFE_T.grab));
    // (it's in their hands as they come up with it)
    if (p.t >= LIFE_T.grab) {
      S.fetch = -1;
      S.hold = i;
      S.holdT = 0;
      f.vu = f.vv = f.vh = 0;
      blendBall();
      const b = volley.ball!;
      sfx('catch', b.x, b.y, b.z, 0.25);
    }
    return;
  }
  // (it's rolled under the net to the others: one of them gets it)
  if (f.u * side(sl.team) < 0) {
    S.fetch = -1;
    return;
  }
  // to just short of it, coming from where they are
  const [wu, wv] = posOf(i);
  const d = Math.hypot(f.u - wu, f.v - wv);
  const k = d > 0.01 ? Math.min(0.32, d) / d : 0;
  const b = volley.ball!;
  walkTo(i, f.u - (f.u - wu) * k, f.v - (f.v - wv) * k, d > 3 ? 5 : 3.4, dt, ACC, [b.x, b.z]);
  const still = Math.hypot(f.vu, f.vv) < 1.2 && f.h < groundUV(f.u, f.v) + R + 0.25;
  if (d < 0.6 && still && free(w) && p.pace < 1.6) setMove(w, 'pickup');
}

/** Whoever has it: the server walks it to their mark; anyone else tosses it on to them */
function stepHolding(dt: number) {
  const i = S.hold;
  const b = volley.ball!;
  S.holdT += dt;
  const at = handsOf(i);
  b.x = at[0];
  b.y = at[1];
  b.z = at[2];
  if (i === S.server) return;
  if (net) {
    lobTo(S.server);
    return;
  }
  if (i === S.you) {
    // (you: it's tossed on for you once you've got it)
    if (S.holdT > 0.45 && lobbable(S.server)) {
      setPose('set');
      S.poseT = 0;
      lobTo(S.server);
    }
    return;
  }
  const w = S.slots[i].w!;
  const p = w.play!;
  if (knocked(w)) {
    dropBall();
    return;
  }
  if (p.move === 'pickup' && p.t < 0.7) return;
  if (p.move !== 'bagToss') {
    if (tooNear(i) || !lobbable(S.server)) return;
    // turned to them, then the toss
    const [sx, , sz] = handsOf(S.server);
    const off = Math.abs(wrapAngle(yawTo(w.x, w.z, sx, sz) - w.yaw));
    if (off < 0.5 || S.holdT > 1.6) setMove(w, 'bagToss');
    return;
  }
  if (p.t >= LIFE_T.toss) lobTo(S.server);
}

/** Holding it right by the net, to toss it to someone across it */
function tooNear(i: number) {
  const sl = S.slots[i];
  return S.slots[S.server].team !== sl.team && side(sl.team) * posOf(i)[0] < 1.5;
}

/** Whether the ball can be tossed to them from where it is: not across the
    net to someone stood right up against it (it'd go through it), so it
    waits till they've stepped back */
function lobbable(to: number) {
  const b = volley.ball!;
  const u0 = toLocal(b.x, b.z)[0];
  const [x, , z] = handsOf(to);
  const u1 = toLocal(x, z)[0];
  return u0 * u1 >= 0 || Math.abs(u1) > 1.5;
}

/** how fast a toss between points goes over the grass at most (m/s): a long throw's speed */
const LOB_RUN = 16;

/** A toss from where the ball is to someone's hands: high enough to clear
    the net if it's to cross it, or (from close to the net, where that
    would take a moonball) bounced to them under it */
function lobTo(to: number) {
  const b = volley.ball!;
  const L = S.lob;
  const [tx, ty, tz] = handsOf(to);
  const d = Math.hypot(tx - b.x, tz - b.z);
  let peak = clamp(0.4 + d * 0.08, 0.5, 5);
  const u0 = toLocal(b.x, b.z)[0];
  const u1 = toLocal(tx, tz)[0];
  // (as long as it takes to go up that high and come down: a real throw's arc)
  let T = 0;
  let kb = 0.5;
  let kc = 0;
  if (u0 * u1 < 0) {
    const k = u0 / (u0 - u1);
    kc = k;
    const base = b.y + (ty - b.y) * k - court.y;
    const need = (VOLLEY.net + 0.7 - base) / Math.max(1e-3, 4 * k * (1 - k));
    if (need < 4.5) peak = Math.max(peak, need);
    else {
      peak = -1;
      T = Math.max(0.6, d / 8);
      // (it's down on the grass a metre short of the net, so it's still low
      // as it goes under it)
      kb = clamp(k - 1 / Math.max(d, 1e-3), 0.1, 0.8);
    }
  }
  L.on = true;
  L.to = to;
  L.x0 = b.x;
  L.y0 = b.y;
  L.z0 = b.z;
  L.t = 0;
  L.peak = peak;
  L.kb = kb;
  // (where it goes over the net, so it goes over there, however they move)
  L.kc = kc;
  L.cx = b.x + (tx - b.x) * kc;
  L.cz = b.z + (tz - b.z) * kc;
  L.y1 = ty;
  // (and a long throw's a hard one, but nobody throws it faster than this)
  L.T = peak < 0 ? T : Math.max(0.35, Math.sqrt((8 * peak) / G), d / 15);
  S.hold = -1;
  S.holdT = 0;
  // (underarm, off the fingers: turning back as it goes)
  spinAlong(b, tx - b.x, tz - b.z, SPIN_TOSS);
  sfx('volley', b.x, b.y, b.z, 0.15);
}

/** The toss on its way, homing on the hands it's for */
function stepLob(dt: number) {
  const L = S.lob;
  const b = volley.ball!;
  const [tx, ty, tz] = handsOf(L.to);
  // (homing on hands that have run on since it was thrown, the way left is longer than it was:
  // it takes longer, never faster than a throw)
  const way = L.peak >= 0 && L.t < L.T * L.kc ? Math.hypot(L.cx - b.x, L.cz - b.z) + Math.hypot(tx - L.cx, tz - L.cz) : Math.hypot(tx - b.x, tz - b.z);
  const left = L.T - L.t;
  L.t += way > LOB_RUN * left ? (dt * LOB_RUN * left) / way : dt;
  const k = Math.min(1, L.t / L.T);
  if (L.peak >= 0) {
    // (to the net where it was aimed, then on to their hands wherever
    // they've got to)
    let to = L.y1;
    if (k < L.kc) {
      b.x = L.x0 + ((L.cx - L.x0) * k) / L.kc;
      b.z = L.z0 + ((L.cz - L.z0) * k) / L.kc;
    } else {
      const x = (k - L.kc) / (1 - L.kc);
      b.x = L.cx + (tx - L.cx) * x;
      b.z = L.cz + (tz - L.cz) * x;
      to += (ty - L.y1) * x;
    }
    b.y = L.y0 + (to - L.y0) * k + 4 * L.peak * k * (1 - k);
  } else {
    // bounced: down to the grass (this side of the net), quicker as it
    // goes, and up off it under the net into their hands
    const TB = 0.4;
    const kh = k < TB ? (L.kb * k) / TB : L.kb + ((1 - L.kb) * (k - TB)) / (1 - TB);
    b.x = L.x0 + (tx - L.x0) * kh;
    b.z = L.z0 + (tz - L.z0) * kh;
    const g = groundAt(b.x, b.z) + R;
    const x = k < TB ? k / TB : (k - TB) / (1 - TB);
    b.y = k < TB ? L.y0 + (g - L.y0) * x * x : g + (ty - g) * (2 * x - x * x);
    // (and kept under the net's bottom edge as it goes beneath it, whatever
    // they're doing with their hands)
    const [u, v] = toLocal(b.x, b.z);
    if (Math.abs(u) < 0.4) b.y = Math.min(b.y, court.y + netTop(v) - VOLLEY.netDepth - R - 0.03);
    if (k >= TB && L.t - dt < L.T * TB) {
      sfx('turf', b.x, b.y, b.z, 0.3);
      spinAlong(b, tx - L.x0, tz - L.z0, 14);
    }
  }
  // (never into a bump in the grass on the way)
  b.y = Math.max(b.y, groundAt(b.x, b.z) + R);
  const soon = L.T - L.t;
  if (L.to === S.you) {
    if (soon < 0.3 && arena.pose !== 'catch') {
      setPose('catch');
      S.poseT = 0;
    }
  } else {
    const w = S.slots[L.to].w;
    if (w && soon < 0.45 && free(w)) setMove(w, 'catch');
  }
  if (k >= 1) {
    L.on = false;
    S.hold = L.to;
    S.holdT = 0;
    sfx('catch', b.x, b.y, b.z, 0.3);
  }
}

/** The ball's in your hands (not on its way up in a toss) */
function youHold(): boolean {
  return S.you >= 0 && S.hold === S.you && !(volley.phase === 'serve' && S.toss) && !S.lob.on;
}

/** Whoever has the ball in their hands gets both hands drawn on it (npcMotion's heldBy) */
function syncHeld() {
  for (const sl of S.slots) if (sl.w) heldBy.delete(sl.w);
  if (S.watcher) heldBy.delete(S.watcher);
  const b = volley.ball;
  const i = S.hold;
  if (!b || i < 0 || i === S.you || S.lob.on) return;
  if (volley.phase === 'serve' && S.toss && i === S.server) return;
  const w = S.slots[i]?.w;
  if (w && !knocked(w)) heldBy.set(w, b);
}

/** Where someone holds the ball (the court's ball: you too); a shared array, read it at once */
const handAt: [number, number, number] = [0, 0, 0];
function handsOf(i: number, fwd = 0.32, up = 1.0, right = 0.1): [number, number, number] {
  if (i === S.you && S.me) {
    const me = S.me;
    const face = volley.phase === 'serve' ? arena.yaw : me.facing;
    const fx = -Math.sin(face);
    const fz = -Math.cos(face);
    if (arena.pose === 'hold' && performance.now() - arena.handsAt < 250) {
      // between your palms as they were last drawn (and on with you as far
      // as you've gone since), a little out in front of them
      const [hl, hr] = arena.hands;
      const on = palmsNow ? 0 : 1 / 60;
      handAt[0] = (hl[0] + hr[0]) / 2 + fx * 0.06 + me.vx * on;
      handAt[1] = (hl[1] + hr[1]) / 2;
      handAt[2] = (hl[2] + hr[2]) / 2 + fz * 0.06 + me.vz * on;
      return ownSide(i);
    }
    handAt[0] = me.x + fx * 0.35 - fz * 0.15;
    handAt[1] = me.y + 1.05;
    handAt[2] = me.z + fz * 0.35 + fx * 0.15;
    return ownSide(i);
  }
  const w = S.slots[i]?.w;
  if (!w) {
    const b = volley.ball!;
    handAt[0] = b.x;
    handAt[1] = b.y;
    handAt[2] = b.z;
    return handAt;
  }
  const k = w.look.size;
  const fx = Math.sin(w.yaw + w.spin);
  const fz = Math.cos(w.yaw + w.spin);
  // (coming up with it off the grass)
  if (w.play?.move === 'pickup' && w.play.t < 1.1) {
    const e = smooth01((w.play.t - LIFE_T.grab) / 0.5);
    up = 0.14 + (up - 0.14) * e;
    fwd = 0.42 + (fwd - 0.42) * e;
  }
  handAt[0] = w.x + fx * fwd * k - fz * right * k;
  handAt[1] = w.y + w.hop + up * k;
  handAt[2] = w.z + fz * fwd * k + fx * right * k;
  return ownSide(i);
}

/** Keeps a ball in someone's hands on their own side of the net: nobody
    holds it over (or through) it, however close to the tape they stand. */
function ownSide(i: number): [number, number, number] {
  const s = side(S.slots[i].team);
  const [u, v] = toLocal(handAt[0], handAt[2]);
  if (s * u < 0.2) [handAt[0], handAt[2]] = toWorld(s * 0.2, v);
  return handAt;
}

/** The ball's drawn where it is, but still going as it was for an instant
    when it's struck, and eased over when it changes hands (a pickup, the toss
    starting), so it never jumps, nor turns on the spot (volleyTouch.ts) */
const soft = new SoftBall();
const blendBall = () => soft.hand();
function drawBall(dt: number) {
  const b = volley.ball;
  if (!b) return;
  soft.draw(b, dt);
  b.x += S.bend.x;
  b.y += S.bend.y;
  b.z += S.bend.z;
  // (still catching up with itself as it gets to the grass: not down into it)
  if (S.f && !S.f.live) b.y = Math.max(b.y, groundAt(b.x, b.z) + b.r);
  stepSpin(dt);
  // pressed flat as it's struck, and out again; drawn out along its way while it's hammered
  const q = (b.squash ??= { k: 0, x: 0, y: 1, z: 0 });
  const hit = squashAt(show.blow.amp, show.blow.t);
  const f = S.f!;
  const draw = f.live ? 0.16 * volley.fx.hot * smooth01((show.blow.t - 0.05) / 0.12) : 0;
  q.k = hit - draw;
  if (draw > Math.abs(hit)) {
    const [vx, vz] = velXZ(f.vu, f.vv);
    const s = Math.hypot(vx, f.vh, vz) || 1;
    q.x = vx / s;
    q.y = f.vh / s;
    q.z = vz / s;
  } else {
    q.x = show.blow.x;
    q.y = show.blow.y;
    q.z = show.blow.z;
  }
}

/** The ball you're holding, put between your palms as they've just been
    drawn (Ballgames.tsx, once you have been): not where they were a frame ago */
export function volleyInHand() {
  const b = volley.ball;
  if (!volley.on || !b || volley.replay || !youHold() || arena.pose !== 'hold' || !S.me) return;
  palmsNow = true;
  const [x, y, z] = handsOf(S.you);
  palmsNow = false;
  b.x = x;
  b.y = y;
  b.z = z;
  soft.settle(b);
}
/** your hands have been drawn this frame already */
let palmsNow = false;

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** How hard you set off back to your place (m/s²) */
const SETS_OFF = 11;

/**
 * You between points (and before the serve), if you're leaving the keys
 * alone: led at a jog back to your place, slowing as you get there (the
 * scene runs your legs at `lead`). Hold a key and you go where you like.
 */
function leadYou(you: LawnYou, dt: number) {
  const L = volley.lead;
  // (from however fast you're already going)
  const [fromX, fromZ] = L.vx || L.vz ? [L.vx, L.vz] : [you.vx, you.vz];
  L.vx = L.vz = 0;
  const steering = Math.abs(you.aimX) + Math.abs(you.aimY) > 0.15;
  const serving = volley.phase === 'serve' && !S.toss;
  if (S.dive > 0) return;
  if (steering || you.airborne || S.you < 0 || !(volley.phase === 'point' || serving)) return;
  const [u, v] = serveSpot(S.you);
  const du = u - S.yu;
  const dv = v - S.yv;
  const d = Math.hypot(du, dv);
  // (close enough is close enough: only out of your box, serving)
  const near = S.server === S.you ? (inServeBox(S.yu, S.yv) ? 0.6 : 0.1) : 0.6;
  if (d < near) return;
  const sp = Math.min(JOG, Math.sqrt(2 * 5 * d));
  const [x0, z0] = toWorld(S.yu, S.yv);
  const [x1, z1] = toWorld(S.yu + (du / d) * sp, S.yv + (dv / d) * sp);
  // up to it as anyone gets going, not all at once
  const ax = x1 - x0 - fromX;
  const az = z1 - z0 - fromZ;
  const k = Math.min(1, (SETS_OFF * dt) / Math.max(1e-6, Math.hypot(ax, az)));
  L.vx = fromX + ax * k;
  L.vz = fromZ + az * k;
}

/** A serve from where the ball is, to the far half: aimed (deep or short,
    left or right), as hard and true as the toss was met; a fault on purpose
    when the dice say so */
function serveFrom(i: number, q: number, aimX: number, aimY: number, jump: boolean, fault: 'net' | 'long' | null) {
  const f = S.f!;
  const b = volley.ball!;
  const sl = S.slots[i];
  const a = -side(sl.team);
  [f.u, f.v] = toLocal(b.x, b.z);
  f.h = b.y - court.y;
  let tu = clamp(4.6 + aimY * 2.4, 2.2, 7.3);
  let tv = clamp(aimX * 3.1, -3.4, 3.4);
  const err = 0.3 + (1 - q) * 1.1 + (jump ? 0.2 : 0);
  tu += rand(-err, err);
  tv += rand(-err, err);
  const spd = 10.5 + q * 4.5 + (jump ? (i === S.you && q > PERFECT ? 8 : 4) : 0);
  touchBy(i, 'serve');
  if (fault === 'net') send(a * 0.3, clamp(tv * 0.3, -3, 3), netTop(0) - 0.55, { T: Math.abs(f.u) / spd });
  else {
    if (fault === 'long') {
      if (Math.random() < 0.6) tu = HU + rand(0.5, 2.2);
      else tv = Math.sign(tv || 1) * (HV + rand(0.4, 1.8));
    }
    // (all that topspin brings a jump serve down into the court, however hard it's hit)
    send(a * tu, tv, R, { T: Math.hypot(a * tu - f.u, tv - f.v) / spd, clear: jump ? 0.12 : 0.25, dip: jump ? (i === S.you && q > PERFECT ? 17 : 11) : 0 });
  }
  // (hit flat, without spin, it floats; a jump serve's topspin doesn't)
  f.wob = jump ? 0 : rand(0.06, 0.2);
  f.kind = 'serve';
  f.by = i;
  volley.phase = 'rally';
  S.t = 0;
  S.toss = null;
  S.tossAt = null;
  S.hold = -1;
  sfx('volley', b.x, b.y, b.z, 0.9 + (jump ? 0.45 : 0));
  if (i === S.you) {
    S.press = null;
    S.myT = 0;
    volleyStats.yourTouches++;
    if (jump) punchIn(0.06 + 0.16 * q);
  }
  changed();
}

/* --- Sending the ball, and the rules of touching it -------------------------------------------- */

/**
 * Send the ball from where it is to (u1, v1, h1) (h1 = R: onto the grass): in `T` seconds, or (with
 * `top`) on an arc that peaks `top` over the court; if `clear` is given and
 * it crosses the net, later and loopier till it clears the tape by that
 * much. The time it takes.
 */
function send(u1: number, v1: number, h1: number, opt: { T?: number; top?: number; clear?: number; dip?: number }): number {
  const f = S.f!;
  const g = G + (opt.dip ?? 0);
  // (R: down on the grass there, whatever its height)
  if (h1 === R) h1 = down(u1, v1);
  let T = opt.T ?? 1;
  if (opt.top !== undefined) {
    const top = Math.max(opt.top, Math.max(f.h, h1) + 0.2);
    let lo = 0.12;
    let hi = 5;
    for (let k = 0; k < 26; k++) {
      const m = (lo + hi) / 2;
      const vh = velocityFor(u1 - f.u, v1 - f.v, h1 - f.h, m)[2];
      if (apexOf(f.h, vh) > top) hi = m;
      else lo = m;
    }
    T = (lo + hi) / 2;
  }
  T = Math.max(0.08, T);
  if (opt.clear !== undefined) {
    for (let k = 0; k < 30; k++) {
      const [vu, vv, vh] = velocityFor(u1 - f.u, v1 - f.v, h1 - f.h, T, g);
      const tn = netTime(f.u, vu);
      if (tn < 0 || tn > T) break;
      const vn = f.v + (vv * decay(tn)) / DRAG;
      if (rise(f.h, vh, tn, g) > netTop(vn) + R + opt.clear) break;
      T *= opt.dip ? 1.02 : 1.06;
    }
  }
  const [vu, vv, vh] = velocityFor(u1 - f.u, v1 - f.v, h1 - f.h, T, g);
  f.dip = opt.dip ?? 0;
  const was = f.live ? [f.vu, f.vv, f.vh] : [0, 0, S.toss?.vh ?? 0];
  f.vu = vu;
  f.vv = vv;
  f.vh = vh;
  f.t = 0;
  f.live = true;
  f.netted = false;
  f.slam = false;
  // (as it's struck it's pressed flat, the harder the more: by how much its way is changed)
  const [wx, wz] = velXZ(vu - was[0], vv - was[1]);
  hitBall(wx, vh - was[2], wz, Math.hypot(vu - was[0], vv - was[1], vh - was[2]) / 32);
  // (and still going the way it was, for as long as it takes the hands to turn it round)
  soft.struck(-wx, was[2] - vh, -wz, GIVE[f.kind]);
  f.speed = Math.hypot(vu, vv);
  f.gen++;
  S.spun = false;
  return T;
}

/**
 * The rules of touching it: three a side, never the same player twice
 * running, and a block doesn't count (the blocker's side gets three after
 * it, the blocker's first among them). A serve's the server's side's whole
 * allowance. False (and the point called) if the touch was a fault.
 */
function touchBy(i: number, kind: Touch): boolean {
  const team = S.slots[i].team;
  if (net) {
    N.before = { poss: S.poss, touches: S.touches, last: S.last, lastTeam: S.lastTeam, long: S.long };
    N.n++;
    N.dead = null;
    N.call = -1;
    if (!elsewhere(i)) N.flew = { i, kind };
  }
  volleyStats.touches++;
  if (kind === 'block') {
    S.poss = team;
    S.touches = 0;
    S.last = -1;
    S.lastTeam = team;
    return true;
  }
  if (kind === 'serve') {
    S.poss = team;
    S.touches = 3;
  } else if (team === S.poss) {
    if (S.last === i) {
      volleyStats.faults++;
      pointTo(other(team), i === S.you ? 'Double touch' : `Double touch by ${nameOf(i)}`);
      return false;
    }
    if (S.touches >= 3) {
      volleyStats.faults++;
      pointTo(other(team), 'Four touches');
      return false;
    }
    S.touches++;
  } else {
    S.poss = team;
    S.touches = 1;
    S.long++;
    volley.rally = S.long;
  }
  S.last = i;
  S.lastTeam = team;
  // (your last hit's no winner once your side has touched it again, or theirs twice)
  if (S.replayAt < 0 && (team === 0 || S.touches > 1) && kind !== 'serve') S.hitT = -1;
  const f = S.f!;
  f.by = i;
  f.kind = kind;
  return true;
}

/** The ball's place and speed onto the ball that's drawn */
function showBall() {
  const f = S.f!;
  const b = volley.ball!;
  // (a float serve dances a little off its line, more as it goes: drawn so,
  // too small a step to matter to whoever plays it)
  // (and back on it by the time it gets to anyone: where it's drawn is where their hands go)
  const dance = f.live && f.kind === 'serve' && f.wob > 0 ? f.wob * Math.min(1, f.t * 1.5) * Math.sin(f.t * 6.5) * Math.sin(f.t * 2.3 + 0.7) * smooth01((S.due - f.t) / 0.45) : 0;
  const [x, z] = toWorld(f.u, f.v + dance);
  b.held = 'script';
  b.x = x;
  b.z = z;
  // (not up and down by the grass, where it'd dip into it)
  b.y = court.y + f.h + dance * 0.4 * clamp(f.h - 1, 0, 1);
  b.vx = b.vy = b.vz = 0;
}

/* --- The ball's spin ------------------------------------------------------------------------------ */

/* Drawn, not flown: the game's flights are what they were, and how the ball
   turns on them is what the hands that sent it would have given it. A spike
   or a jump serve goes over the top with it, a set comes off the fingers
   turning back a little, a pass tumbles off the forearms, and a serve hit
   flat only drifts round (which is why it floats). It's the ball's own
   (`wx`, `wy`, `wz`), so a replay has it too. */

/** how fast each touch sends it turning (rad/s: + over the top, the way it's
    going, − back toward whoever sent it), and how far off true it may be
    (sidespin, the axis tipped over: 0 clean … 1 any old way) */
const SPIN: Record<Touch, [number, number]> = { serve: [24, 0.08], spike: [26, 0.12], set: [-5, 0.15], pass: [7, 0.7], over: [6, 0.5], tip: [4, 0.4], block: [11, 0.6] };
/** a flat serve's; one tossed up to be served, or on to someone */
const SPIN_FLOAT = 2.4;
const SPIN_TOSS = -3;

/** What the touch it's just had sends it off turning at */
function spinOff() {
  const f = S.f!;
  const [vx, vz] = velXZ(f.vu, f.vv);
  let [w, off] = SPIN[f.kind];
  if (f.kind === 'serve' && f.wob > 0) [w, off] = [SPIN_FLOAT, 0.3];
  // (the harder a spike, the more)
  if (f.kind === 'spike') w *= clamp(f.speed / 18, 0.7, 1.15);
  const a = (quirk(f.gen) * 2 - 1) * off * 0.9;
  const c = Math.cos(a);
  const s = Math.sin(a);
  w *= 1 + (quirk(f.gen + 0.37) - 0.5) * 0.5;
  spinAlong(volley.ball!, vx * c - vz * s, vx * s + vz * c, w, (quirk(f.gen + 0.71) * 2 - 1) * off * Math.abs(w));
}

/** The ball turned on by dt: as it was sent off, off the net and the grass,
    rolling, tossed about between points, or still in someone's hands */
function stepSpin(dt: number) {
  const f = S.f;
  const b = volley.ball;
  if (!f || !b) return;
  if (S.lob.on || (volley.phase === 'serve' && S.toss)) {
    // (given it as it was let go: lobTo, the tosses)
  } else if (S.hold >= 0 || volley.phase === 'serve') stillBall(b, dt);
  else {
    if (!S.spun) {
      S.spun = true;
      spinOff();
    }
    if (!f.live && f.vh === 0 && f.h <= groundUV(f.u, f.v) + R + 0.02) {
      // rolling: as fast as it's going over the grass
      const [vx, vz] = velXZ(f.vu, f.vv);
      rollBall(b, vx, vz, dt);
    } else flyBall(b, dt);
  }
  turnBall(b, dt);
}

/** Off the grass: dragged round toward the way it's going (the grass takes hold of it) */
function spinOffGrass() {
  const f = S.f!;
  const [vx, vz] = velXZ(f.vu, f.vv);
  gripBall(volley.ball!, 0, 1, 0, vx, 0, vz, 0.55);
}

/** The ball on, and the calls: the net, the tape, wide of the poles, under, in or out */
function stepFlight(dt: number) {
  const f = S.f!;
  if (volley.phase === 'serve') return;
  // (what's left over from a touch that was made partway through a frame: a little at a time, so it's no jump)
  const more = Math.min(S.owe, dt * 0.3);
  S.owe -= more;
  dt += more;
  const n = Math.max(1, Math.ceil((Math.hypot(f.vu, f.vv, f.vh) * dt) / 0.12));
  const h = dt / n;
  const blockers = f.live ? handsUp() : null;
  for (let k = 0; k < n; k++) {
    if (!f.live) {
      const into = f.netted;
      if (deadStep(f, h)) {
        spinOffGrass();
        if (f.vh > 1) hitBall(0, 1, 0, f.vh / 14);
      }
      if (f.netted && !into) shaken('net');
      continue;
    }
    // (off the tape it's anyone's guess; but the same guess for everyone)
    const ev = flyStep(f, h, !net);
    const b = volley.ball!;
    if (ev === 'net' || ev === 'let') {
      f.gen++;
      f.t = 0;
      shaken(ev);
      // (the net's cords catch it: slowed, and turned back the other way if it's dropped down them)
      const k = ev === 'net' ? -0.3 : 0.45;
      b.wx *= k;
      b.wy *= k;
      b.wz *= k;
      sfx('netPop', b.x, b.y, b.z, 0.35);
      if (ev === 'let' && f.kind === 'serve') say('Off the tape: still in play', 'info');
    } else if (ev === 'under') {
      pointTo(other(S.lastTeam), 'Under the net');
      f.live = false;
    } else if (ev === 'wide') {
      pointTo(other(S.lastTeam), 'Out: outside the pole');
      f.live = false;
    } else if (ev === 'land') {
      landed();
      deadStep(f, 0);
      spinOffGrass();
    }
    if (f.live && blockers) for (const bl of blockers) if (tryBlock(bl)) break;
  }
  showBall();
}

/** The net, shaken by the ball that's just gone into it (or clipped its tape) */
function shaken(how: 'net' | 'let') {
  const f = S.f!;
  // (it's been slowed by it already: flyStep. As fast as it was, the way it was going)
  const speed = how === 'net' ? -f.vu / 0.1 : f.vu / 0.3;
  const high = how === 'let' ? 1 : clamp(1 - (netTop(f.v) - f.h) / 0.45, 0, 1);
  hitNet(f.v * court.end, speed * court.end, Math.abs(speed), high);
}

/** It's down: in, a point to the side across from where it fell; out, against whoever touched it last */
function landed() {
  const f = S.f!;
  const b = volley.ball!;
  const [x, z] = toWorld(f.u, f.v);
  sfx('turf', x, b.y, z, Math.min(1.2, 0.3 + Math.abs(f.vh) / 12));
  const slam = f.slam && volley.on;
  hitBall(0, 1, 0, Math.abs(f.vh) / 22);
  const [gx, gz] = velXZ(f.vu, f.vv);
  turf(x, z, slam ? 46 : 5 + Math.abs(f.vh) * 1.3, slam ? 3.4 : clamp(Math.abs(f.vh) * 0.22, 0.9, 2.6), gx * 0.12, gz * 0.12);
  if (slam) {
    // hammered into the grass: it shakes, and a ring spreads from where it hit
    volley.fx.boom = { x, y: groundAt(x, z), z, t: 0 };
    arena.shake = Math.max(arena.shake, 0.7);
    sfx('turf', x, b.y, z, 1.5);
  }
  f.live = false;
  const inside = Math.abs(f.u) <= HU + R && Math.abs(f.v) <= HV + R;
  if (inside) {
    const half: Team = f.u < 0 ? 0 : 1;
    if (S.lastTeam !== half) dunkOn(half);
    const won = other(half);
    let why = 'In!';
    if (S.lastTeam === won) {
      if (f.kind === 'serve') {
        why = 'Ace!';
        volleyStats.aces++;
        if (S.last === S.you) volley.stats.aces++;
      } else if (f.kind === 'spike') {
        why = pick(['Kill!', 'Put away!', 'Down!']);
        volleyStats.kills++;
        if (S.last === S.you) volley.stats.kills++;
      } else if (f.kind === 'block') {
        why = 'Stuff block!';
        if (f.by === S.you) volley.stats.blocks++;
      }
      else if (f.kind === 'tip') why = 'Tipped in';
    } else why = f.netted ? 'Into the net' : f.kind === 'serve' ? 'Serve into the net' : 'Dropped';
    pointTo(won, why);
  } else pointTo(other(S.lastTeam), f.kind === 'serve' ? 'Serve out' : 'Out');
}

/** How near its way one's to go by to floor them (m on from where it hits, and either side): hammered; or
    only hit hard (at least this fast, m/s), and right at their feet */
const DUNKED = { on: 4.6, off: 2.3 };
const AT_FEET = { on: 1.7, off: 0.9 };
const AT_FEET_SPEED = 17.5;

/**
 * It's gone down untouched on `half`, hard: whoever it's come up past the
 * nose of goes over backwards. The nearest of them to the way it's going, a
 * moment on, as it gets to them. (With other people in it, everyone's page
 * works out the same.)
 */
function dunkOn(half: Team) {
  const f = S.f!;
  if ((f.kind !== 'spike' && f.kind !== 'block') || (!f.slam && f.speed < AT_FEET_SPEED)) return;
  const near = f.slam ? DUNKED : AT_FEET;
  const sp = Math.hypot(f.vu, f.vv) || 1;
  const [wu, wv] = [f.vu / sp, f.vv / sp];
  let who = -1;
  let best = Infinity;
  for (const i of half === 0 ? [0, 1] : [2, 3]) {
    const w = S.slots[i].w;
    if (i === S.you ? S.dive > 0 : !w || knocked(w) || sprawled(w)) continue;
    const [u, v] = i === S.you ? [S.yu, S.yv] : posOf(i);
    const on = (u - f.u) * wu + (v - f.v) * wv;
    const off = Math.abs((u - f.u) * wv - (v - f.v) * wu);
    if (on < -0.7 || on > near.on || off > near.off || on + off >= best) continue;
    best = on + off;
    who = i;
  }
  if (who < 0) return;
  S.dunk = { who, in: 0.03 + Math.max(0, best) / Math.max(6, sp), du: wu, dv: wv, hard: f.slam };
}

/** The moment it gets to them */
function stepDunk(dt: number) {
  const d = S.dunk;
  if (!d || (d.in -= dt) > 0) return;
  S.dunk = null;
  const [x, z] = velXZ(d.du, d.dv);
  volleyStats.dunks++;
  if (d.who === S.you) {
    if (!volley.on || S.dive > 0) return;
    // (down, and nothing you press counts till you're up: as a dive has it)
    S.dive = FLOORED;
    S.diveTo.at = -1;
    S.press = null;
    S.diveX = x;
    S.diveZ = z;
    S.floored = true;
    setPose('floored');
    arena.shake = Math.max(arena.shake, 0.8);
    say(pick(['Dunked on!', 'Put on your back!']), 'bad');
    return;
  }
  const w = S.slots[d.who].w;
  if (!w || knocked(w)) return;
  S.slots[d.who].plan = null;
  setMove(w, 'none');
  knockPerson(w, x * 4.6, z * 4.6, true);
  // (straight over backwards, not spun round)
  w.vy = 2;
  w.spinRate *= 0.2;
  cryOut(w, 9);
  if (d.hard && d.who > 1) say(pick(['Dunked on them!', 'Posterized!', 'Put them on the grass!']), 'good');
}

/** This many times over the net and it's a rally to talk about */
const EPIC = 9;

/** Rally scoring: the point, and the serve to whoever won it (the other partner, if it's come back) */
function pointTo(team: Team, why: string, called = false) {
  if (volley.phase !== 'rally') return;
  if (net && !called) {
    // (it's for whoever runs it to say, once they'd have heard of any touch before it)
    S.f!.live = false;
    N.dead ??= { team, why };
    if (net.runs && N.call < 0) N.call = net.lag + 0.04;
    return;
  }
  const f = S.f!;
  f.live = false;
  S.score[team]++;
  volleyStats.points++;
  volleyStats.rallies++;
  const b = volley.ball!;
  sfx('whistle', b.x, b.y + 1, b.z);
  if (team !== S.serveTeam) {
    S.serveTeam = team;
    const mates = team === 0 ? [0, 1] : [2, 3];
    const prev = S.lastServer[team];
    S.server = prev < 0 ? mates[0] : partner(prev);
    S.lastServer[team] = S.server;
  }
  const [a, c] = team === 0 ? [S.score[0], S.score[1]] : [S.score[1], S.score[0]];
  if ((a >= VOLLEY_TO && a - c >= 2) || a >= VOLLEY_CAP) S.winner = team;
  // one of yours that won it, a spike, a block stuffed down or a serve: seen
  // again, every time (down untouched, or off their hands and away: touchBy
  // has let go of it once anyone's made something of it)
  if (team === 0 && S.hitT >= 0 && S.clock - S.hitT < HIGHLIGHT && volley.on && !net && !noReplays()) {
    S.landT = S.clock;
    S.replayAt = S.clock + REPLAY_AFTER;
  }
  // (the ball runs on, dead, from where it is)
  beat(false);
  S.five.on = false;
  if (S.winner < 0 && !net) startFive(team);
  for (const [i, sl] of S.slots.entries()) {
    if (!sl.w) continue;
    if (sl.team === team) {
      if (S.five.on ? Math.random() < 0.4 : Math.random() < 0.7) cheer(i);
      sl.wait += 0.35;
    } else if (Math.random() < 0.55) {
      rue(i);
      sl.wait += 0.7;
    }
  }
  if (volley.on) {
    if (team === 0) {
      cheerWatcher();
      setPose(S.last === S.you && S.lastTeam === 0 ? 'pump' : 'cheer');
      S.poseT = 0;
    } else if (S.dive <= 0 && !(S.me?.airborne ?? true)) {
      setPose('slump');
      S.poseT = 0;
    }
    volley.stats.rally = Math.max(volley.stats.rally, S.long);
    // (a long one: whoever won it, they've all enjoyed it)
    const epic = S.long >= EPIC;
    if (epic) sfx('cheer', b.x, b.y + 1, b.z, Math.min(1.3, 0.5 + S.long * 0.05));
    say(`${epic ? `${S.long} over the net! ` : ''}${why} · ${S.score[0]}–${S.score[1]}`, team === 0 ? 'good' : 'bad');
  }
  changed();
}

/* --- Blocks ----------------------------------------------------------------------------------------- */

/** (`u` ± `du`: how near the net's plane it's met. Only just over it, where
    hands pressed over the tape are: any further and it comes back off the air
    in front of them) */
type Hands = { i: number; team: Team; u: number; du: number; v: number; rv: number; lo: number; hi: number };

/** Whoever's up at the net with their hands up, this frame */
function handsUp(): Hands[] | null {
  let out: Hands[] | null = null;
  for (const [i, sl] of S.slots.entries()) {
    const s = side(sl.team);
    if (i === S.you) {
      if (!S.youBlock || S.lastTeam === sl.team) continue;
      (out ??= []).push({ i, team: sl.team, u: s * 0.15, du: 0.15 + BLOCK_OVER, v: S.yv, rv: 0.72, lo: netTop(S.yv) - 0.15, hi: yourFeet + REACH_UP + 0.2 });
      continue;
    }
    const w = sl.w;
    if (!w || elsewhere(i) || sl.block <= 0 || w.hop < 0.08 || S.lastTeam === sl.team) continue;
    const [, wv] = posOf(i);
    (out ??= []).push({ i, team: sl.team, u: s * 0.25, du: 0.25 + BLOCK_OVER, v: wv, rv: 0.55, lo: netTop(wv) - 0.1, hi: w.y - court.y + w.hop + 2.1 * w.look.size + 0.08 });
  }
  return out;
}
/** how far over the net's plane a block meets the ball (m): further than it goes in
    one step (stepFlight), so it's always met before it's at the net itself */
const BLOCK_OVER = 0.13;
/** your feet over the court's centre, this frame */
let yourFeet = 0;

function tryBlock(bl: Hands): boolean {
  const f = S.f!;
  if (S.lastTeam === bl.team || f.vu * side(bl.team) <= 0) return false;
  if (Math.abs(f.u - bl.u) > bl.du || Math.abs(f.v - bl.v) > bl.rv || f.h < bl.lo || f.h > bl.hi) return false;
  const team = bl.team;
  const d = side(team);
  const a = -d;
  const slam = f.slam;
  touchBy(bl.i, 'block');
  f.kind = 'block';
  volleyStats.blocks++;
  const b = volley.ball!;
  sfx('volley', b.x, b.y, b.z, 1.1);
  // (it goes into the tape as often as not, off hands pressed over it)
  hitNet(f.v * court.end, d * court.end, 4, 0.9);
  // stuffed back down, softened up on the blockers' side, or off the hands and out
  let stuff: number;
  let soft: number;
  if (bl.i === S.you) {
    // (yours: stuffed only with your hands well in front of it; off their edge it's softened, or out)
    const q = 1 - Math.abs(f.v - bl.v) / bl.rv;
    stuff = 0.24 + 0.4 * q;
    soft = 1 - stuff - 0.08;
    S.press = null;
    S.myT = 0;
    // (hands up and over it: already there if you'd pressed in time)
    if (arena.pose === 'block') arena.poseT = Math.max(arena.poseT, BLOCK_UP);
    else setPose('block', -BLOCK_UP);
    // (and left up a beat after it)
    S.poseT = 0.05;
    S.ant = null;
    S.up = true;
    const [bx, bz] = toWorld(f.u - R, f.v);
    S.blockAt = [bx, court.y + f.h, bz];
    S.blockT = S.clock;
    S.blockOff = [clamp(-0.32 - S.yu, 0, LEAN_IN), clamp((f.v - S.yv) * 0.8, -LEAN_IN, LEAN_IN)];
    volleyStats.yourTouches++;
  } else {
    [stuff, soft] = skillOf(bl.i).stuff;
    // (a hammered spike mostly goes through their hands: off them and out)
    if (slam) [stuff, soft] = [stuff * SLAM_STUFF, soft * 0.6];
    const [bx, bz] = toWorld(f.u, f.v);
    struck(S.slots[bl.i].w!, 'wall', bx, court.y + f.h, bz, b.r, 0, b);
  }
  const roll = Math.random();
  if (roll < stuff) {
    const mine = bl.i === S.you;
    // (yours goes down hard, the roof: out from the net as well as down, and on
    // along it the way it was going, so that's how it comes up off the grass too)
    const T = mine ? rand(0.18, 0.23) : rand(0.35, 0.5);
    const along = clamp(f.vv, -9, 9) * T * 0.8;
    send(a * (mine ? rand(1.7, 3) : rand(0.7, 2.6)), clamp(f.v + (mine ? along + rand(-0.7, 0.7) : rand(-1.2, 1.2)), -HV, HV), R, { T, clear: 0.02 });
    // (straight down at them: as hard to dig as a spike)
    f.speed = Math.max(f.speed, 14);
    if (mine) {
      // hammered, as a spike timed just right is: alight, the world slowed
      // for a beat, the grass shaken, high off it; and if it's down
      // untouched, it's shown again from here
      volleyStats.slams++;
      f.slam = true;
      f.speed = Math.max(f.speed, SLAM_SPEED - 2);
      volley.fx.hot = 1;
      volley.fx.boom = null;
      S.slamT = 0;
      slowTo(SLAM_RATE);
      arena.shake = Math.max(arena.shake, 0.9);
      sfx('volley', b.x, b.y, b.z, 1.5);
      S.hitT = S.clock;
      S.replayAt = -1;
    }
    say(bl.i === S.you ? 'STUFFED! Roofed it!' : `Blocked by ${nameOf(bl.i)}`, team === 0 ? 'good' : 'bad');
  } else if (roll < stuff + soft) send(d * rand(1.5, 3.5), clamp(f.v + rand(-1, 1), -HV + 0.5, HV - 0.5), 2, { top: f.h + rand(0.7, 1.5) });
  else send(d * rand(2, 7), Math.sign(f.v || 1) * (HV + rand(1, 3)), R, { T: rand(0.6, 0.9) });
  f.kind = 'block';
  f.by = bl.i;
  return true;
}

/* --- Reading the ball: where it'll be, who's to play it ---------------------------------------- */

const PRED_DT = 1 / 60;
const PRED_N = 420;
const pred = { t: new Float64Array(PRED_N), u: new Float64Array(PRED_N), v: new Float64Array(PRED_N), h: new Float64Array(PRED_N), n: 0 };
const ghost: Flight = { u: 0, v: 0, h: 0, vu: 0, vv: 0, vh: 0, t: 0, live: true, kind: 'pass', by: -1, speed: 0, netted: false, gen: 0, wob: 0, dip: 0, slam: false };

/** Run a copy of the ball on till it's down: where it is every 60th of a second */
function predict() {
  Object.assign(ghost, S.f!);
  let k = 0;
  for (; k < PRED_N; k++) {
    pred.t[k] = ghost.t;
    pred.u[k] = ghost.u;
    pred.v[k] = ghost.v;
    pred.h[k] = ghost.h;
    if (flyStep(ghost, PRED_DT, false) === 'land') {
      k++;
      if (k < PRED_N) {
        pred.t[k] = ghost.t;
        pred.u[k] = ghost.u;
        pred.v[k] = ghost.v;
        pred.h[k] = ghost.h;
        k++;
      }
      break;
    }
  }
  pred.n = k;
}

type Reach = { k: number; ok: boolean; short: number };

/**
 * The best moment for a player at (pu, pv), running `speed`, reaching
 * `reach`, to meet the ball on their side (`s`) between heights lo and hi
 * (on the way down, ideally at `ideal`), and only up to `net` metres off
 * the net: the sample, whether they'll make it, and by how much they'd be
 * short.
 */
function meet(pu: number, pv: number, speed: number, reach: number, s: number, lo: number, hi: number, ideal: number, net = 99, acc = 60): Reach {
  let best: Reach = { k: -1, ok: false, short: Infinity };
  let bestScore = Infinity;
  const t0 = pred.t[0];
  for (let k = 1; k < pred.n; k++) {
    const u = pred.u[k];
    const h = pred.h[k];
    if (s * u < 0.15 || s * u > net || h < lo || h > hi) continue;
    const down = pred.h[k] <= pred.h[k - 1];
    const run = Math.hypot(u - pu, pred.v[k] - pv) - reach;
    const short = run - cover(pred.t[k] - t0 - 0.2, speed, acc);
    const ok = short <= 0;
    // made in time first; then the right height, on the way down, sooner
    const score = (ok ? 0 : 100 + short) + Math.abs(h - ideal) * 2 + (down ? 0 : 1.5) + (pred.t[k] - t0) * 0.3;
    if (score < bestScore) {
      bestScore = score;
      best = { k, ok, short };
    }
  }
  return best;
}

/** How far legs get from standing in t seconds, at top speed V, getting going at A */
const cover = (t: number, V: number, A: number) => (t <= 0 ? 0 : t < V / A ? 0.5 * A * t * t : V * t - (V * V) / (2 * A));

/** The heights a touch is best taken at: a pass low, a set overhead, a spike at the top of a jump */
const PASS_H: [number, number, number] = [0.3, 2.3, 0.95];
const SET_H: [number, number, number] = [0.9, 2.7, 1.86];
/** how far from it they stand (or take off) to play it (m, on the level): the
    platform of a pass out in front, a set just off the forehead, a spike in
    front of the hitting shoulder */
const STAND = { pass: 0.58, set: 0.16, spike: 0.42 };
/** and how far to that shoulder's side */
const SHOULDER_SIDE = 0.2;

/**
 * After every change in the ball's course: which side plays it next and
 * which touch that'll be, who's to take it (the nearer on a first touch;
 * then never the one who just did), and everyone's plan: the one taking
 * it to where they'll meet it, their partner to where the next touch will
 * want them, and the side across to defend (and maybe one up to block if
 * a spike's coming). Your ring too.
 */
function replan() {
  const f = S.f!;
  S.planGen = f.gen;
  predict();
  for (const sl of S.slots) sl.plan = null;
  const last = pred.n - 1;
  // whose it'll be: the side it's on as it comes down past 2.3 m (over the
  // net it's always higher than that, so that's a side it's not leaving)
  let at23 = last;
  for (let k = 1; k < pred.n; k++)
    if (pred.h[k] < 2.3 && pred.h[k] < pred.h[k - 1]) {
      at23 = k;
      break;
    }
  const team: Team = pred.u[at23] < 0 ? 0 : 1;
  const s = side(team);
  let n = 1;
  let who = -1;
  if (team === S.poss) {
    n = S.touches + 1;
    who = S.last >= 0 ? partner(S.last) : -1;
  }
  S.next = { team, n, who };
  // (the HUD's dots: they're read when it's told something's changed)
  const used = Math.min(3, n - 1);
  if (used !== volley.touches) {
    volley.touches = used;
    changed();
  }
  volley.cue = null;
  S.due = pred.t[last];
  const mates = team === 0 ? [0, 1] : [2, 3];
  const across = team === 0 ? [2, 3] : [0, 1];
  // across the net: back to defend
  for (const j of across) S.slots[j].spot = [-s * 5.2, S.slots[j].lane * 2];
  if (n > 3) {
    // they've had their three: it'll drop
    for (const j of mates) S.slots[j].spot = [s * 4, S.slots[j].lane * 2];
    return;
  }
  const lu = pred.u[last];
  const lv = pred.v[last];
  const goingOut = Math.abs(lu) > HU + 0.35 || Math.abs(lv) > HV + 0.35;
  // a spike or a stuff block coming hard (not one softened up off the hands)
  const hard = (f.kind === 'spike' || f.kind === 'block') && f.speed > 9;

  // who's to take it, and how
  type Choice = { i: number; kind: Touch; r: Reach; win: [number, number, number]; net: number };
  const choose = (i: number): Choice => {
    const [pu, pv] = posOf(i);
    const youAre = i === S.you;
    const speed = youAre ? RUN : pro(i) ? PRO_RUN : NPC_RUN;
    const reach = youAre ? REACH * 0.8 : NPC_REACH;
    const acc = youAre ? 60 : BURST;
    if (n === 1) return { i, kind: 'pass', r: meet(pu, pv, speed, reach, s, ...PASS_H, 99, acc), win: PASS_H, net: 99 };
    if (n === 2) {
      // (over their own forehead, however tall they are)
      const k = S.slots[i].w?.look.size ?? 1;
      const win: [number, number, number] = [SET_H[0], SET_H[1], SET_H[2] * k];
      return { i, kind: 'set', r: meet(pu, pv, speed, reach, s, ...win, 99, acc), win, net: 99 };
    }
    const top = youAre ? YOU_SPIKE : hitsAt(i);
    const win: [number, number, number] = [top - 0.45, top + 0.15, top];
    const r = meet(pu, pv, speed, reach, s, ...win, 3.6, acc);
    if (r.ok) return { i, kind: 'spike', r, win, net: 3.6 };
    const low: [number, number, number] = [0.4, 2.6, 1.05];
    return { i, kind: 'over', r: meet(pu, pv, speed, reach, s, ...low, 99, acc), win: low, net: 99 };
  };
  let c: Choice;
  if (who >= 0) c = choose(who);
  else {
    const a = choose(mates[0]);
    const b = choose(mates[1]);
    const da = a.r.k >= 0 ? Math.hypot(pred.u[a.r.k] - posOf(a.i)[0], pred.v[a.r.k] - posOf(a.i)[1]) : Infinity;
    const db = b.r.k >= 0 ? Math.hypot(pred.u[b.r.k] - posOf(b.i)[0], pred.v[b.r.k] - posOf(b.i)[1]) : Infinity;
    if (a.r.ok !== b.r.ok) c = a.r.ok ? a : b;
    else if (a.r.ok) c = da <= db ? a : b;
    else c = a.r.short <= b.r.short ? a : b;
    who = c.i;
    S.next.who = who;
  }
  const mate = partner(who);
  // the partner: up to set if this is the pass, out to approach if it's the set, cover if it's the attack
  const mv = posOf(mate)[1];
  S.slots[mate].spot = n === 1 ? [s * 2.3, S.slots[mate].lane * 0.9] : n === 2 ? [s * 3.6, clamp(mv, -3, 3)] : [s * 3, clamp(-mv * 0.4, -2, 2)];
  const k = c.r.k;
  if (k < 0) return;
  let at = pred.t[k];
  let u = pred.u[k];
  let v = pred.v[k];
  let h = pred.h[k];
  if (who === S.you) {
    // yours: the ring where it's best met
    S.due = at;
    S.cueKind = c.kind;
    setCue(u, v, at, 'you');
    S.standAt = standFor(who, c.kind, k);
  } else if (elsewhere(who)) {
    // (somebody else's to play: they'll say)
    S.due = at;
    setCue(u, v, at, S.slots[who].team === 0 ? 'mate' : 'them');
  } else {
    const K = skillOf(who);
    // a ball that's going out is left (mostly); a hard spike's only sometimes dug
    let kind: Touch | 'leave' = c.kind;
    if (n === 1 && goingOut && Math.random() < K.leave) kind = 'leave';
    let miss = !c.r.ok;
    // a first ball they'll only just not get to: they dive for it (it's not a leave)
    let dive = miss && kind === 'pass' && c.r.short < DIVE && Math.random() < K.dive;
    if (dive) miss = false;
    if (kind === 'pass' && hard) {
      const p = f.kind === 'block' ? 0.3 : clamp(K.dig[0] - (f.speed - 10) * K.dig[1], K.dig[2], 0.95) * (f.slam ? (pro(who) ? PRO_SLAM : SLAM_DIG) : 1);
      if (Math.random() > p) miss = true;
      // (hammered, and too quick for them: caught standing there, and about to be put on their back)
      if (miss && f.slam) dive = false;
    }
    const [su, sv] = standFor(who, kind === 'leave' ? 'pass' : kind, k);
    if (dive) {
      // (as low as it can be left)
      let j = k;
      while (j + 1 < pred.n && (pred.h[j] > DIVE_AT + 0.13 || pred.h[j] > pred.h[j - 1])) j++;
      if (j < pred.n - 1) [at, u, v, h] = [pred.t[j], pred.u[j], pred.v[j], pred.h[j]];
    }
    const plan: Plan = { kind, at, u, v, h, su, sv, miss, dive, jumped: false, done: false };
    if (kind !== 'leave' && !miss) S.due = at;
    if (kind === 'leave') {
      plan.su = clamp(u, s > 0 ? 0.5 : -HU, s > 0 ? HU : -0.5);
      plan.sv = clamp(v, -HV, HV);
    }
    S.slots[who].plan = plan;
    if (volley.on) setCue(u, v, at, S.slots[who].team === 0 ? 'mate' : 'them');
  }

  // a spike coming: maybe one of them goes up to block it
  // (they've read it as it was passed, and are up at the net already as it's set)
  const attack = c.kind === 'spike' && n === 3;
  if (attack || n === 2) {
    const def = other(team);
    const d = side(def);
    if (n === 2) {
      const skill = skillOf(across[0]);
      S.upNet = -1;
      if (Math.random() < skill.block) {
        let bd = Infinity;
        for (const j of across) {
          if (j === S.you || elsewhere(j)) continue;
          const b = Math.abs(posOf(j)[0]) + Math.abs(posOf(j)[1]) * 0.5;
          if (b < bd) {
            bd = b;
            S.upNet = j;
          }
        }
        if (S.upNet >= 0) {
          S.slots[S.upNet].spot = [d * 1.15, clamp(mv, -HV, HV) * 0.5];
          S.slots[partner(S.upNet)].spot = [d * 5.2, 0];
        }
      }
    } else {
      const bi = S.upNet;
      if (bi >= 0) {
        S.slots[bi].plan = { kind: 'block', at, u: d * 0.4, v, h, su: d * 0.36, sv: clamp(v + (pro(bi) ? 0.3 : 1) * rand(-0.3, 0.3), -HV, HV), miss: false, dive: false, jumped: false, done: false };
        // the other one digs: back, toward the open side
        S.slots[partner(bi)].spot = [d * 5.6, clamp(-v * 0.5, -2.5, 2.5)];
      }
      if (def === 1 && volley.on && volley.hard) readHit(across, u, v);
    }
  }
}

/** Whether a touch is taken overhead, at this height */
const overhead = (kind: Touch | 'leave', h: number) => kind === 'set' || (kind === 'over' && h > 1.6);

/** Where to stand to play the ball at sample `k` of its course: behind it
    the way it's coming for a pass; under it, square to whoever it's going
    to, for a set; a stride short of it and to the side for a spike, so it's
    met out in front of the hitting shoulder */
function standFor(i: number, kind: Touch, k: number): [number, number] {
  const u = pred.u[k];
  const v = pred.v[k];
  const s = side(S.slots[i].team);
  let du = s;
  let dv = 0;
  let back = STAND.pass;
  if (kind === 'spike') {
    // (their right, facing the net)
    return [u + s * STAND.spike, v + rightward(s) * -SHOULDER_SIDE];
  }
  if (overhead(kind, pred.h[k])) {
    const [mu, mv] = kind === 'set' ? posOf(partner(i)) : [-s * 5, 0];
    const d = Math.hypot(mu - u, mv - v);
    if (d > 0.8) {
      du = (u - mu) / d;
      dv = (v - mv) / d;
    }
    back = STAND.set;
  } else {
    const cu = (pred.u[k] - pred.u[k - 1]) / PRED_DT;
    const cv = (pred.v[k] - pred.v[k - 1]) / PRED_DT;
    const c = Math.hypot(cu, cv);
    // (one dropping straight down's played facing the net)
    const m = smooth01((c - 1) / 3);
    if (m > 0) {
      du = s * (1 - m) + (cu / c) * m;
      dv = (cv / c) * m;
      const l = Math.hypot(du, dv) || 1;
      du /= l;
      dv /= l;
    }
  }
  return [s * Math.max(0.35, s * (u + du * back)), v + dv * back];
}

/** Which way along the net is to the right of someone facing it from side `s` */
const rightward = (s: number) => {
  // (ahead is (sin, cos) of a yaw, right (−cos, sin): ahead turned a quarter round)
  const [ax, az] = velXZ(-s, 0);
  const [bx, bz] = velXZ(0, 1);
  return -az * bx + ax * bz > 0 ? 1 : -1;
};

/** The ring: where the ball's best met (u, v), and when (the flight's clock) */
function setCue(u: number, v: number, at: number, who: Who) {
  const [x, z] = toWorld(u, v);
  S.cueFrom = S.f!.t;
  volley.cue = { x, z, y: groundAt(x, z), t: 0, T: Math.max(0.05, at - S.cueFrom), who, go: false };
}

/* --- The players at it -------------------------------------------------------------------------- */

/** Where the two of them wait for what's hit at them from (u, v): split either side of the way it's most
    likely to come, and back as far as a ball hit from there at the net can be got down to */
function readHit(across: number[], u: number, v: number) {
  const d = side(1);
  const up = S.upNet;
  const back = across.filter((j) => j !== up);
  if (back.length === 1) {
    // (the one behind a block: the way it leaves open, across the court from where it's hit)
    S.slots[back[0]].spot = [d * 5.4, clamp(-v * 0.75, -2.6, 2.6)];
    return;
  }
  for (const j of back) S.slots[j].spot = [d * (5 + 0.12 * Math.abs(u)), clamp(S.slots[j].lane * 1.9 - v * 0.35, -3.2, 3.2)];
}
/**
 * You're up to hit one, and they're watching you do it: whichever of them's
 * nearer to where you look like putting it is on the way there, if they've read it (more
 * often than not). Change your mind in the air and it's the wrong way.
 */
function readYou() {
  const me = S.me;
  const c = volley.cue;
  if (!me?.airborne || S.dive > 0 || S.cueKind !== 'spike' || !c || c.who !== 'you') {
    S.read = null;
    return;
  }
  // (from how you're going up, a beat in: not the moment you leave the ground)
  if (!S.read) S.read = { t: S.clock, right: Math.random() < PRO_READS, u: 0, v: 0, set: false };
  const r = S.read;
  if (S.clock - r.t < PRO_SEES) return;
  if (!r.set) {
    r.set = true;
    const across = r.right ? me.aimX : -me.aimX;
    r.u = clamp(4.5 + me.aimY * 2.8, 2.4, 7);
    r.v = clamp(across * 3.3, -3.4, 3.4);
  }
  let best = -1;
  let bd = Infinity;
  for (const j of [2, 3]) {
    if (j === S.upNet) continue;
    const [u, v] = posOf(j);
    const d = Math.hypot(u - r.u, v - r.v);
    if (d < bd) {
      bd = d;
      best = j;
    }
  }
  if (best < 0) return;
  const [u, v] = posOf(best);
  // (toward it, not onto it: there's still what you do)
  S.slots[best].spot = [u + (r.u - u) * 0.8, v + (r.v - v) * 0.8];
}
const PRO_READS = 0.64;
const PRO_SEES = 0.12;

/** how fast the good ones run (m/s: you go at 6.2), and how much of their chance they keep of a hammered one */
const PRO_RUN = 6;
const PRO_SLAM = 0.7;

/** Which part of them meets the ball, for each touch */
const ARMS_FOR: Record<Touch, TouchKind> = { pass: 'forearms', set: 'fingers', spike: 'palm', tip: 'fingers', over: 'forearms', serve: 'palm', block: 'palm' };

/** Up off the ground, hitting (which isn't a hop: lawnBody.ts) */
const flying = (w: Person) => w.play!.move === 'spike' && w.play!.t > 0 && w.play!.t < SPIKE_AIR;

/** Their spot moved toward (u, v) by up to `by`, as they fly */
function drift(w: Person, u: number, v: number, by: number) {
  const [x, z] = toWorld(u, v);
  const dx = x - w.home[0];
  const dz = z - w.home[1];
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return;
  const k = Math.min(1, by / d);
  w.home[0] += dx * k;
  w.home[1] += dz * k;
}

/** An NPC's block: how long before the ball's struck across the net they jump (s), and how hard (m/s) */
const BLOCK_GO = 0.3;
const BLOCK_VY = 4.3;

const armsFor = (kind: Touch, h: number): TouchKind => (kind === 'over' && overhead(kind, h) ? 'fingers' : ARMS_FOR[kind]);

/** A blocker's hands: up over the tape across from the hitter, then to where the ball's coming through */
function wall(w: Person, team: Team, hv: number) {
  const f = S.f!;
  const t = w.play!.t;
  if (w.play!.move !== 'block' || w.hop <= 0) return;
  const d = side(team);
  const [, wv] = toLocal(w.x, w.z);
  let v = clamp(hv, wv - 0.35, wv + 0.35);
  let h = Math.max(netTop(wv) + 0.28, w.y - court.y + w.hop + 1.98 * w.look.size);
  if (f.live && S.lastTeam !== team && f.vu * d > 0) {
    const tn = timeTo(f, d * 0.2);
    if (tn >= 0 && tn < 0.3) {
      const bv = f.v + f.vv * tn;
      if (Math.abs(bv - wv) < 0.75) {
        v = bv;
        h = rise(f.h, f.vh, tn);
      }
    }
  }
  const [x, z] = toWorld(d * 0.03, v);
  reachFor(w, 'wall', x, court.y + h, z, R, 0, smooth01(t / 0.2) * (1 - smooth01((t - 0.5) / 0.2)));
}

function stepNpcs(dt: number) {
  const f = S.f!;
  if (volley.hard) readYou();
  for (const [i, sl] of S.slots.entries()) {
    const w = sl.w;
    if (!w || i === S.you || elsewhere(i)) continue;
    if (knocked(w)) continue;
    if (!followThrough(w, dt) && sl.block > 0) wall(w, sl.team, sl.blockV);
    const p = sl.plan;
    if (!p || p.done) {
      walkTo(i, sl.spot[0], sl.spot[1], 4.6, dt);
      continue;
    }
    const s = side(sl.team);
    const left = p.at - f.t;
    // the arms to the ball as it comes: the flat of the forearms for a pass,
    // the fingers over it for a set, the palm for a spike
    // (out to where it'll be met, not up after it as it falls)
    const [px, pz] = toWorld(p.u, p.v);
    if (p.kind !== 'block' && p.kind !== 'leave' && !p.miss && left < 0.3 && left > -0.05 && sl.block <= 0) reachFor(w, armsFor(p.kind, p.h), px, court.y + p.h, pz, R, -1, strikeWeight(-left, 0.26), p.kind === 'spike' ? whipWeight(-left) : undefined);
    // (and the move itself begun before the ball's there: the platform made, the hands up)
    if ((p.kind === 'pass' || p.kind === 'set' || p.kind === 'over') && !p.miss && !p.dive && left > 0.03 && free(w) && !flying(w)) {
      const m = overhead(p.kind, p.h) ? 'set' : 'bump';
      if (left <= LAWN_LEAD[m] && w.play!.move !== m) setMove(w, m, left);
    }
    if (p.kind === 'spike') {
      if (p.jumped) {
        // up: carried on a little toward the net by the run in
        walkTo(i, p.u + s * 0.3, p.sv, 1.6, dt, DEC, [px, pz]);
      } else if (left > APPROACH) {
        // waiting for the set a few strides back from where it's to be hit
        walkTo(i, s * clamp(s * p.su + 2.1, 1.2, HU - 0.5), p.sv - 0.25 * Math.sign(p.sv || 1), 4.6, dt, ACC, [px, pz]);
      } else {
        // the approach: in, quicker each step, to take off as it comes down
        const [wu, wv] = posOf(i);
        const d = Math.hypot(p.su - wu, p.sv - wv);
        walkTo(i, p.su, p.sv, clamp(d / Math.max(0.12, left - TAKEOFF) + 1, 3, 5.8), dt, BURST, d > 0.5 ? undefined : [px, pz]);
        // (the arms swung back into it, over the last two steps)
        if (left <= TAKEOFF + SWING_BACK && w.play!.move !== 'spike' && free(w)) setMove(w, 'spike', left - TAKEOFF);
      }
    } else if (p.kind === 'block') {
      const [nx, nz] = toWorld(0, p.v);
      walkTo(i, p.su, p.sv, NPC_RUN, dt, BURST, [nx, nz]);
      // (up, and still going the way they were: in to the net, along it)
      if (p.jumped && w.hop > 0) drift(w, p.su, p.sv, 2.2 * dt);
    } else {
      // (square to it, or to whoever it's being set to, as it comes)
      let look: [number, number] | undefined;
      if (left < 0.75 && Math.hypot(px - w.x, pz - w.z) < 1.4) {
        look = [px, pz];
        if (overhead(p.kind, p.h)) {
          const [mu, mv] = p.kind === 'set' ? posOf(partner(i)) : [-s * 5, 0];
          if (Math.hypot(mu - p.u, mv - p.v) > 0.8) look = toWorld(mu, mv);
        }
      }
      walkTo(i, p.su, p.sv, p.miss ? 2.4 : pro(i) ? PRO_RUN : NPC_RUN, dt, BURST, look);
    }
    if (p.kind === 'spike' && !p.jumped && left <= TAKEOFF) {
      p.jumped = true;
      if (w.play!.move !== 'spike') setMove(w, 'spike');
      sfx('jump', w.x, w.y, w.z, 0.6);
    }
    // a dive: flat out at it, the arms under it as it gets there
    if (p.dive && !p.jumped && left <= 0.3 && free(w)) {
      p.jumped = true;
      const [x1, z1] = toWorld(p.u, p.v);
      const dx = x1 - w.x;
      const dz = z1 - w.z;
      const d = Math.hypot(dx, dz);
      if (d > NPC_REACH * 0.85) {
        const sp = clamp((d - SPRAWL_REACH * w.look.size) / Math.max(0.12, left), 1.4, 5.5);
        w.vx = (dx / d) * sp;
        w.vz = (dz / d) * sp;
        w.vy = 1.4;
        w.hop = 0.01;
        sl.dove = true;
        w.play!.face = Math.atan2(dx, dz);
        // (the step they'd taken this frame is the dive's now)
        w.home[0] -= sl.vel.vx * dt;
        w.home[1] -= sl.vel.vz * dt;
        sl.vel.vx = sl.vel.vz = 0;
        setMove(w, 'dive', Math.max(0, left));
        sfx('jump', w.x, w.y, w.z, 0.4);
      }
    }
    // (down into it a beat before they go)
    if (p.kind === 'block' && !p.jumped && left <= BLOCK_GO + LAWN_LEAD.block && left > BLOCK_GO && w.play!.move !== 'block' && free(w)) setMove(w, 'block', left - BLOCK_GO);
    if (p.kind === 'block' && !p.jumped && left <= BLOCK_GO && free(w)) {
      p.jumped = true;
      sl.block = 0.9;
      sl.blockV = p.v;
      if (w.play!.move !== 'block') setMove(w, 'block');
      w.vy = BLOCK_VY;
      w.hop = 0.01;
      sfx('jump', w.x, w.y, w.z, 0.5);
    }
    if (p.kind === 'block' || p.kind === 'leave' || f.t < p.at) continue;
    p.done = true;
    // (where they really are: a dive's taken them off their spot)
    const [wu, wv] = toLocal(w.x, w.z);
    // (a step and their arms' length is as far as they get it from: nothing's played off thin air)
    if (p.miss || Math.hypot(f.u - wu, f.v - wv) > (sl.dove ? NPC_REACH + 0.65 : NPC_REACH - 0.08) || s * f.u < -0.05) {
      // a lunge, too late (or the dive that missed it, left to play out)
      if (p.kind !== 'spike' && !sl.dove) setMove(w, 'bump');
      continue;
    }
    scrambled = sl.dove;
    backTo(f.t - p.at);
    const b0 = volley.ball;
    if (b0) struck(w, armsFor(p.kind, p.h), b0.x, b0.y, b0.z, b0.r, -1, b0);
    npcTouch(i, p.kind);
    scrambled = false;
    if (f.gen !== S.planGen) replan();
    if (volley.phase !== 'rally') return;
  }
}

/** The touch being played is off a dive */
let scrambled = false;

/** Where the ones across the net are, to hit away from */
function defenders(team: Team): [number, number][] {
  return (team === 0 ? [2, 3] : [0, 1]).map(posOf);
}

/** The emptiest spot on their half: away from both of them (with a little chance in it) */
function openSpot(team: Team, deep = false): [number, number] {
  const a = -side(team);
  const ds = defenders(team);
  const good = volley.on && volley.hard && team === 1;
  let best: [number, number] = [a * 6, 0];
  let bs = -Infinity;
  for (const u of deep ? [4.6, 6, 7.2] : [2.4, 4.5, 6.5, 7.2])
    for (const v of [-3.2, -1.6, 0, 1.6, 3.2]) {
      const near = Math.min(...ds.map(([du, dv]) => Math.hypot(a * u - du, v - dv)));
      const score = near + Math.random() * (good ? 0.35 : 1.2);
      if (score > bs) {
        bs = score;
        best = [a * u, v];
      }
    }
  return best;
}

/** An NPC plays the ball: the touch the moment wants */
/** An NPC's arms for a touch, unless they're mid-dive: a dig at full
    stretch plays out, back up onto the feet, and isn't cut off by the touch */
function touchMove(w: Person, m: Move) {
  if (!(w.play!.move === 'dive' && w.play!.t < SPRAWL_RUN)) setMove(w, m);
}

/** A long rally wears on them: past a dozen times over the net, the odd
    one goes astray more and more, and past half a minute of it (S.t, since
    the serve) more again, till by a minute and a bit hardly a touch of
    theirs goes where it's meant (so no rally goes on for ever: counted in
    trips over the net alone, one with its shanks dug out and its spikes
    blocked ran past a minute and a half) */
const tired = () => Math.max(0, S.long - 12) * 0.03 + Math.max(0, S.t - 30) * 0.03;

function npcTouch(i: number, kind: Touch) {
  const f = S.f!;
  const sl = S.slots[i];
  const w = sl.w!;
  const K = skillOf(i);
  const s = side(sl.team);
  const a = -s;
  const incoming = f.speed;
  const incomingKind = f.kind;
  if (!touchBy(i, kind)) return;
  const b = volley.ball!;

  const mate = partner(i);
  const mv = posOf(mate)[1];
  if (kind === 'pass') {
    // (dug off the grass at full stretch: it goes up, but not well)
    const hard = clamp((incoming - 9) / 10, 0, 1.2) + (incomingKind === 'block' ? 0.4 : 0) + (scrambled ? 0.9 : 0);
    if (Math.random() < K.shank + hard * 0.1 + tired()) {
      // shanked: anywhere
      send(s * rand(0.5, 8.5), rand(-6, 6), R, { top: rand(2.5, 6) });
    } else {
      const err = K.pass * (0.6 + hard);
      const tv = mate === S.you ? clamp(S.yv * 0.6, -2.2, 2.2) : S.slots[mate].lane * 0.8;
      send(s * clamp(SET_SPOT + rand(-err, err), 0.6, 4), clamp(tv + rand(-err, err), -HV + 0.3, HV - 0.3), 2.2, { top: rand(4.5, 5.3) });
    }
    touchMove(w, 'bump');
    sfx('volley', b.x, b.y, b.z, 0.5);
  } else if (kind === 'set') {
    const youHit = mate === S.you;
    const tv = clamp(youHit ? S.yv : mv, -3, 3);
    if (Math.random() < K.badSet) send(s * pick([rand(0.15, 0.4), rand(2.5, 3.6)]), tv + rand(-1, 1), 2.6, { top: rand(3.4, 4.2) });
    else {
      const err = K.set;
      // (as long coming down to you as to them, from higher)
      send(s * clamp((youHit ? YOUR_SPOT : HIT_SPOT) + rand(-err, err), 0.45, 2.5), clamp(tv + rand(-err, err), -HV + 0.4, HV - 0.4), youHit ? YOU_SPIKE : hitsAt(partner(i)), { top: rand(4.3, 4.6) + (youHit ? YOU_SPIKE - NPC_SPIKE - 0.15 : 0) });
    }
    touchMove(w, 'set');
    sfx('volley', b.x, b.y, b.z, 0.3);
  } else if (kind === 'spike') {
    volleyStats.spikes++;
    const [ou, ov] = openSpot(sl.team, true);
    const spd = rand(K.spike[0], K.spike[1]);
    if (f.h < 2.4) over(sl.team, 0.5);
    else if (Math.random() < K.tip) {
      send(a * rand(1.4, 3), clamp(ov, -3, 3), R, { top: f.h + 0.5, clear: 0.15 });
      f.kind = 'tip';
    } else if (Math.random() < K.miss + tired()) {
      if (Math.random() < 0.5) send(a * 0.3, f.v, netTop(f.v) - 0.5, { T: Math.max(0.08, Math.abs(f.u) / spd) });
      else {
        const long = Math.random() < 0.5;
        const tu = long ? a * (HU + rand(0.4, 1.6)) : ou;
        const tv = long ? ov : Math.sign(ov || 1) * (HV + rand(0.4, 1.4));
        send(tu, tv, R, { T: Math.hypot(tu - f.u, tv - f.v) / spd, clear: 0.1 });
      }
    } else send(ou, ov, R, { T: Math.hypot(ou - f.u, ov - f.v) / spd, clear: 0.08 });
    sfx('volley', b.x, b.y, b.z, f.kind === 'tip' ? 0.3 : f.kind === 'over' ? 0.6 : 1.4);
  } else {
    over(sl.team, 0.7);
    touchMove(w, f.h > 1.8 ? 'set' : 'bump');
    sfx('volley', b.x, b.y, b.z, 0.5);
  }
}

/** Put it over, high and deep, to where they aren't */
function over(team: Team, err: number) {
  const f = S.f!;
  const [tu, tv] = openSpot(team, true);
  send(tu + rand(-err, err), clamp(tv + rand(-err, err), -HV - 0.3, HV + 0.3), R, { top: rand(4.2, 5.4), clear: 0.4 });
  f.kind = 'over';
}

/* --- You --------------------------------------------------------------------------------------------- */

function stepYou(you: LawnYou) {
  const f = S.f!;
  if (S.dive > 0) {
    if (S.diveTo.at >= 0 && f.live) stepDive(you);
    return;
  }
  if (!f.live || S.myT < 0.3) {
    S.meet = null;
    return;
  }
  const yu = S.yu;
  const yv = S.yv;
  if (S.meet && stepMeet(you)) return;
  // the ball has to be on your side to play (a block reaches over: stepFlight's)
  if (f.u > 0.3) return;
  // (and one on its way over to your hands at the net is theirs, not a set's, till it's past them)
  if (S.youBlock && S.lastTeam === 1 && f.vu < 0 && f.u > BLOCK_OVER) return;
  const rel = court.y + f.h - you.y;
  const dist = Math.hypot(f.u - yu, f.v - yv);
  const air = you.airborne;
  const inReach = dist <= REACH && rel >= (air ? 0.35 : 0.1) && rel <= REACH_UP + (air ? 0.2 : 0.05);
  const n = S.poss === 0 ? S.touches + 1 : 1;
  // a swing on its way: the ball goes when your hand gets to it
  if (S.swingAt >= 0) {
    if (S.clock < S.swingAt - 1e-6) return;
    const late = S.clock - S.swingAt;
    S.swingAt = -1;
    S.press = null;
    if (dist <= REACH + 0.2 && rel >= 0.3) {
      backTo(late);
      yourSpike(you, court.y + f.h - you.y + S.youVy * late, clamp((Math.hypot(f.u - yu, f.v - yv) - 0.6) / (REACH - 0.6), 0, 1));
    } else missed();
    return;
  }
  const p = S.press;
  if (p && air && !p.alt) {
    // up, and swinging at it: to where the ball and you will be when your arm gets there
    const [nu, nv] = toLocal(you.x + you.vx * SWING, you.z + you.vz * SWING);
    const soon = Math.hypot(f.u + f.vu * SWING - nu, f.v + f.vv * SWING - nv);
    const relSoon = rel + (f.vh - S.youVy) * SWING;
    if (soon > REACH || relSoon < 0.35 || relSoon > REACH_UP + 0.2) return;
    // (still coming nearer: a moment more, while the press counts)
    if (soon > NEAR && soon < dist - 1e-4 && relSoon > 1.9 && p.t < BUFFER - 2 * FRAME) return;
    S.press = null;
    S.swingAt = S.clock + SWING;
    swingNow();
    // (one that's going to be hammered: you see it all)
    if (S.slamT < 0 && spikeQuality(relSoon, you.up + S.youVy * SWING, clamp((soon - 0.6) / (REACH - 0.6), 0, 1)) > PERFECT) {
      slowTo(SWING_RATE);
      S.slamT = -2;
    }
    return;
  }
  if (!inReach) {
    // out of reach, low and all but down, the button pressed: a dive at it
    // (not at your own touch, nor a fourth: those are your partner's, or nobody's)
    if (!p || air || f.vh >= 0 || n > 3 || (S.poss === 0 && S.last === S.you)) return;
    const tg = rel / -f.vh;
    if (dist > REACH + DIVE_YOU || rel > DIVE_HIGH || tg > DIVE_SOON) return;
    // (your partner's already flat out for it: not the two of you, one on top of the other)
    if (S.slots[partner(S.you)].dove) return;
    // (one that's coming to you anyway isn't dived at: the press waits for it)
    // (nor one you're about to run into reach of)
    const [ru, rv] = toLocal(you.x + you.vx * tg, you.z + you.vz * tg);
    if (Math.hypot(f.u + f.vu * tg - ru, f.v + f.vv * tg - rv) < REACH - 0.2) return;
    S.press = null;
    goDive(you, n, dist);
    if (S.diveTo.at <= f.t) stepDive(you);
    return;
  }
  if (p) {
    S.press = null;
    goMeet(you, n, p.alt, p.t, false);
    return;
  }
  // pressing nothing: a ball that comes right to you on the first touch goes up anyway, softly
  // (seen a little before it's there, so your arms are)
  if (n === 1 && S.next.who === S.you && f.vh < 0) {
    const look = onItsWay(you, true);
    const t = whenToMeet(look, MEET.bump, ARM_ROOM.bump, 0, 0.25, 0, f.t);
    look(t, there);
    if (there.ok) goMeet(you, n, false, 0, true);
  }
}

/** The ball back to where it was `late` seconds ago: a touch is made where
    it's made, not at the end of the frame it falls in (that much of the frame it's
    still to fly, once it's sent: stepFlight) */
function backTo(late: number) {
  if (late <= 1e-6 || late > 0.06) return;
  coast(S.f!, -late);
  S.owe += late;
  showBall();
}

/** What a press on the ground makes of the ball: where it's best met over your feet (m), and what your hands do */
const pressed = (n: number, alt: boolean, rel: number): 'bump' | 'set' | 'down' => (alt ? 'set' : n === 3 && rel > 1.9 ? 'down' : 'bump');

/**
 * You've pressed for it, `ago` seconds since (or, `auto`, it's coming right
 * to you): the touch is made as near as the ball's going to come to where
 * your hands want it while the press still counts, not at the edge of your
 * reach the moment it's in range, nor before they can be there. So they're
 * on it when it goes, and never swung at it from a stride away.
 */
function goMeet(you: LawnYou, n: number, alt: boolean, ago: number, auto: boolean) {
  const f = S.f!;
  const rel = court.y + f.h - you.y;
  const how = pressed(n, alt, rel);
  const hold: Hold = how === 'down' ? 'palm' : how;
  const at = how === 'down' ? Math.min(rel, MEET.spike) : MEET[how];
  const g = G + f.dip;
  const look = onItsWay(you, auto);
  // (as long as it takes to get your arms to it, from wherever they are, and to step to it)
  const drawn = performance.now() - arena.handsAt < 250;
  const step = clamp(Math.hypot(f.u - S.yu, f.v - S.yv) - ARM_ROOM[hold], 0, LUNGE) - Math.hypot(S.lean.x, S.lean.z);
  const most = auto ? 0.4 : HANG - ago;
  const out = S.ant === (hold === 'palm' ? 'spike' : hold);
  // (your hands there waiting for it, it's played as it gets to them, however late you press)
  const soonest = out && S.readying >= READY_IN && S.clock - S.antAt >= READY_IN && step < 0.1 ? 0 : SOONEST;
  let need = Math.max(out ? soonest : 0.1, step / 5);
  const had = Math.hypot(S.lean.x, S.lean.z);
  let t = whenToMeet(look, at, ARM_ROOM[hold], need, Math.max(need, most), soonest, f.t, had);
  if (drawn) {
    const [x, y, z] = ballIn(t);
    const [a, b] = arena.hands;
    need = Math.max(need, Math.min(0.14, (Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y, (a[2] + b[2]) / 2 - z) - 0.15) / 7));
    t = whenToMeet(look, at, ARM_ROOM[hold], need, Math.max(need, most), soonest, f.t, had);
  }
  look(t, there);
  // (pressed late, it's how late you were that counts, not how long your arms took over it)
  const rushed = t <= need + FRAME;
  const [now, then] = [rel - at, there.rel - at];
  const off = !rushed || Math.abs(then) < Math.abs(now) ? then : now * then < 0 ? 0 : now;
  // your hands, from wherever they've got to
  const fresh = S.clock - S.aimT < 0.05;
  const [x, z] = toWorld(f.u + (f.vu * decay(t)) / DRAG, f.v + (f.vv * decay(t)) / DRAG);
  const y = court.y + rise(f.h, f.vh, t, g);
  S.meet = {
    at: f.t + t,
    from: f.t,
    gen: f.gen,
    n,
    // (one that's up by your face still is taken in the fingers)
    // (and it's no time to change your mind, with your hands on their way up for it)
    how: how === 'bump' && there.rel > HIGH_PASS - (S.ant === 'set' ? 0.35 : 0) ? 'set' : how,
    alt,
    auto,
    wait: ago + (rushed ? 0 : t),
    off,
    w0: fresh ? arena.touch.w : 0,
    ox: fresh ? S.aim[0] - x : 0,
    oy: fresh ? S.aim[1] - y : 0,
    oz: fresh ? S.aim[2] - z : 0,
    dist: Math.hypot(f.u - S.yu, f.v - S.yv),
  };
}
const there: Off = { dist: 0, rel: 0, ok: false };

/** The ball against you, some time from now, if nothing gets in its way (volleyTouch.ts whenToMeet);
    `right`: and only where it's come right to you */
function onItsWay(you: LawnYou, right = false) {
  const f = S.f!;
  const air = you.airborne;
  const lo = right ? 0.3 : (air ? 0.35 : 0.1) + 0.05;
  const hi = right ? 1.7 : REACH_UP + (air ? 0.2 : 0.05);
  const far = right ? AUTO_REACH : REACH;
  const floor = groundUV(f.u, f.v) + R + 0.04;
  return (t: number, out: Off) => {
    const k = decay(t) / DRAG;
    const u = f.u + f.vu * k;
    // (you'll be on your way too, but not for long: you'll stop to play it)
    const on = Math.min(t, 0.12);
    const [nu, nv] = toLocal(you.x + you.vx * on, you.z + you.vz * on);
    out.dist = Math.hypot(u - nu, f.v + f.vv * k - nv);
    const h = rise(f.h, f.vh, t, G + f.dip);
    out.rel = court.y + h - you.y;
    out.ok = u <= 0.3 && out.dist <= far && out.rel >= lo && out.rel <= hi && h > floor;
  };
}
/** how long after a press it can still be for a ball that's on its way down to you (s) */
const HANG = 0.48;
/** a pass higher over your feet than this is made overhead (m); and a set let drop this low isn't one any more */
const HIGH_PASS = 1.45;
const PAST_SET = 1.35;

/** On its way to your hands: true till it's been played (or it's gone somewhere else, and there's nothing to wait for) */
function stepMeet(you: LawnYou): boolean {
  const f = S.f!;
  const m = S.meet!;
  if (m.gen !== f.gen) {
    // (off the tape, or somebody got to it: the press still counts, if there's another to be had from it)
    S.meet = null;
    const ago = m.wait - (m.at - m.from) + S.owe;
    if (!m.auto && !S.press && ago < BUFFER) S.press = { alt: m.alt, t: Math.max(0, ago) };
    return false;
  }
  // (coming to you anyway, and you've pressed for it: it's yours, and as well timed as that was)
  if (m.auto && S.press) {
    m.auto = false;
    m.alt = S.press.alt;
    m.how = m.alt ? 'set' : 'bump';
    m.wait = m.at - f.t;
    S.press = null;
  }
  const dist = Math.hypot(f.u - S.yu, f.v - S.yv);
  // (carried well past it, for all you're pulling up: now, while there's still time)
  const going = dist > REACH + 0.4 && dist > m.dist;
  m.dist = dist;
  if (f.t < m.at - 1e-6 && !going) return true;
  S.meet = null;
  // (and anything pressed while it was on its way was for this)
  S.press = null;
  backTo(f.t - m.at);
  const rel = court.y + f.h - you.y;
  const stretch = clamp((Math.hypot(f.u - S.yu, f.v - S.yv) - 0.6) / (REACH - 0.6), 0, 1);
  S.met = m.auto ? null : timed(m.wait, m.off, stretch);
  const pose = m.how === 'set' ? 'set' : 'bump';
  if (m.auto) {
    volleyStats.autos++;
    yourPass(0, rel, true, pose);
  } else if (m.alt) yourSet(you, m.n, stretch, rel);
  else if (m.n === 1) yourPass(stretch, rel, false, pose);
  else if (m.how === 'down') yourSpike(you, rel, stretch, true);
  else yourOver(you, 'bump', pose);
  return true;
}

/** How much of its usual error the touch you're making keeps, by how well you timed it */
const trueness = () => S.met?.err ?? 1;
const SAID = { perfect: ['Perfect!', 'good'], great: ['Great!', 'good'], good: ['Good', 'info'], early: ['Early', 'bad'], late: ['Late', 'bad'] } as const;

/* Your arms get to the ball before it gets to you. Each touch's move
   (lawnMoves.ts) has its wind-up before the moment the ball's struck: the
   platform made low, the hands up over the forehead, the hitting arm drawn
   back, the hands up at the net. So the move starts as the ball comes (the
   ring knows when), runs up to just short of the touch and waits there; the
   touch itself takes it on through. Whatever you then press, or don't, it's
   the move for what you look about to do: in the air a swing, on the grass a
   pass (a set for the second touch, or with Q down).

   A block has no time for any of that: a spike's a tenth of a second from
   their hand to yours. So up at the net while the ball's theirs your hands
   are up by your forehead already, as a blocker's are, and the press only has
   to drive them on up over the tape: at their own pace if there's time, as
   fast as it takes to be there for the ball if there isn't. */

/** where each move waits for the ball (seconds from its touch): a block's, hands by your forehead */
const WAIT: Record<'bump' | 'set' | 'spike' | 'block', number> = { bump: -0.07, set: -0.07, spike: -0.1, block: 0 };
/** with one to go up and hit: how long before it's there your arms go back for it, and give up on it if you're still on the ground (s); and how far into the swing that is */
const LOAD: [number, number] = [0.85, 0.12];
const LOADED = -0.63;
/** how far into a block your hands are all the way up over the net (s) */
const BLOCK_UP = 0.16;
/** how high over your feet each touch meets the ball (m) */
const MEET = { bump: 0.95, set: 1.9, spike: 2.3 };

function anticipate(you: LawnYou, dt: number) {
  const f = S.f!;
  const c = volley.cue;
  let want: typeof S.ant = null;
  let loading = false;
  let left = 0;
  if (!you.airborne) S.up = false;
  if (volley.phase === 'rally' && f.live && S.dive <= 0 && S.myT >= 0.3) {
    // (a swing's finished first: blocked, it's on its way back before your arm's through)
    if (arena.pose === 'spike' && S.myT < SWUNG) return;
    if (S.lastTeam === 1 && (S.youBlock || (S.atNet && !S.up && (S.next.team === 1 || S.ant === 'block')))) want = 'block';
    else if (S.next.team === 0 && !(S.poss === 0 && S.last === S.you) && ((c && c.who === 'you') || S.next.who === S.you || !!S.press || you.airborne)) {
      // (your side's to play, and it's yours, or you're going for it anyway: a press, a jump)
      // the move for what you look about to do, and how long till the ball's
      // down to where that meets it (over your feet): in the air a swing, on
      // the grass a pass (a set for the second touch, or with Q down)
      let move: 'bump' | 'set' | 'spike' | null = null;
      if (you.airborne) move = S.press?.alt ? 'set' : 'spike';
      else if (S.cueKind === 'spike' && !S.press && c && c.who === 'you' && c.T - c.t < LOAD[0] && c.T - c.t > LOAD[1]) {
        // (one to go up for: down into it, the arms thrown back behind, till you go)
        move = 'spike';
        loading = true;
      } else if (S.cueKind !== 'spike' || S.press) {
        move = S.press ? (S.press.alt ? 'set' : 'bump') : S.next.n === 2 ? 'set' : 'bump';
        // (left till it's down past your face, it's the forearms or nothing: down for it now, not when you press)
        if (move === 'set' && !S.press && f.vh < 0 && f.h < you.y - court.y + PAST_SET) move = 'bump';
      }
      if (move) {
        const at = you.y - court.y + MEET[move];
        const g = G + f.dip;
        const fall = f.vh * f.vh + 2 * g * (f.h - at);
        // (already under it and still dropping: a moment more, then it's gone by)
        left = f.h <= at ? (f.vh < 0 && f.h > at - 0.45 ? 0 : 9) : (f.vh + Math.sqrt(Math.max(0, fall))) / g;
        // (on the grass still, it's to where you'll be up there for it)
        if (loading) left = c!.T - c!.t + SWING;
        else if (move !== 'spike' && left < 1) {
          // (a hard one goes by before it's down to there: to where it's best met on its way)
          const look = onItsWay(you);
          const t = whenToMeet(look, MEET[move], ARM_ROOM[move], 0, 1, 0, f.t);
          look(t, there);
          if (there.ok) left = t;
          // (and one that'll still be up by your face is taken in the fingers)
          if (there.ok && move === 'bump' && there.rel > HIGH_PASS - (S.ant === 'set' ? 0.2 : 0)) move = 'set';
        }
        // (where it'll be then, against where you are: yours to reach, or not)
        const near = Math.hypot(f.u + f.vu * left - S.yu, f.v + f.vv * left - S.yv) < REACH + (loading ? 0.9 : 0.3);
        if (near && f.u + f.vu * left < 0.3) want = move;
        // (once begun it's held till the ball's played, past you or down: no letting go and starting over)
        else if (S.ant === move && Math.hypot(f.u - S.yu, f.v - S.yv) < REACH + 0.8 && f.h > you.y - court.y + 0.15) want = move;
      }
    }
  }
  if (S.swingAt >= 0) {
    // (swinging: the hand to where it's going to be, as it gets there)
    const t = Math.max(0, S.swingAt - S.clock);
    S.ant = 'spike';
    swingOn();
    const [x, y, z] = ballIn(t);
    handsOn('palm', x, y, z, 1, you.x, you.z, whipWeight(-t), t);
    return;
  }
  if (S.meet) {
    // (pressed for: when and where's known, and your hands and the step you take to it are there on the dot)
    const m = S.meet;
    S.readying = READY_IN;
    const t = Math.max(0, m.at - f.t);
    const how = m.how;
    const move = how === 'down' ? 'spike' : how;
    if (arena.pose !== move || arena.poseT > 0) setPose(move, Math.min(t, LAWN_LEAD[move]));
    // (the move brought on, or held back, so it gets to the touch as they do)
    arena.poseT = Math.min(0, t > 1e-3 ? arena.poseT + (Math.max(0, -arena.poseT - t) / t) * dt : 0);
    S.poseT = arena.poseT;
    S.ant = move;
    const k = clamp(1 - t / Math.max(1e-3, m.at - m.from), 0, 1);
    const e = smooth(k);
    const [x, y, z] = ballIn(t);
    handsOn(how === 'down' ? 'palm' : how, x + m.ox * (1 - e), y + m.oy * (1 - e), z + m.oz * (1 - e), mix(m.w0, 1, e), you.x, you.z, how === 'down' ? whipWeight(-t) : undefined, t);
    return;
  }
  if (!want) {
    S.readying = 0;
    // (not coming, or gone by: the move's let go, and plays out; hands that
    // never went up over the net just come down)
    if (S.ant === 'block' && !S.up && arena.pose === 'block') setPose('none');
    S.ant = null;
    return;
  }
  if (want === 'block') {
    if (S.ant !== 'block' && arena.pose !== 'block') setPose('block', LAWN_LEAD.block);
    S.ant = 'block';
    S.poseT = Math.min(S.poseT, 0);
    if (!S.youBlock && !S.up) arena.poseT = Math.min(arena.poseT, WAIT.block);
    else {
      S.up = true;
      left = timeTo(f, BLOCK_OVER);
      if (left >= 0) {
        arena.poseT = Math.max(arena.poseT, BLOCK_UP - left);
        // (and both of them to where it's coming over)
        const [x, z] = toWorld(BLOCK_OVER - R, f.v + f.vv * left);
        touchYou(x, court.y + rise(f.h, f.vh, left), z, strikeWeight(-left, BLOCK_REACH), false, 0);
        arena.touch.exact = true;
      }
    }
    return;
  }
  if (S.ant !== want) {
    const lead = Math.max(0.03, Math.min(left, LAWN_LEAD[want]));
    if (left > LAWN_LEAD[want]) return;
    // (a swing you're already through isn't begun again)
    if (arena.pose === want && arena.poseT > 0) return;
    setPose(want, lead);
    S.poseT = -lead;
    S.ant = want;
    S.antAt = S.clock;
  }
  // (and your hands to where it's going to be)
  if (left < READY) {
    const t = Math.max(0, left);
    // (from when it's known to be yours, however soon it is: they don't jump there.
    // A swing's body gets to it; the arm's held back till you go)
    S.readying += dt;
    const [x, y, z] = ballIn(t);
    handsOn(want === 'spike' ? 'palm' : want, x, y, z, strikeWeight(-t, READY) * 0.9 * smooth(clamp(S.readying / READY_IN, 0, 1)), you.x, you.z, want === 'spike' ? 0 : undefined, -1, true, Math.max(t, READY_IN - S.readying));
  } else S.readying = 0;
  if (want === 'spike' && you.airborne) {
    // (as high as you'd have to be if you swung at it now, so when you do, you are:
    // gone up that much harder from the ground, not lifted at the last)
    const [x, y, z] = ballIn(SWING);
    const up = y - (you.y + S.youVy * SWING - (GRAVITY * SWING * SWING) / 2);
    S.stoop.w = -overReach('palm', up, Math.hypot(x - you.x, z - you.z), true) * smooth(clamp((RISING - left) / RISING, 0, 1));
    S.stoop.due = -1;
  }
  const hold = loading ? LOADED : WAIT[want];
  if (want === 'spike' && !loading && arena.poseT < WAIT.spike) {
    // (up from the ground: through and back as quickly as it takes to be drawn when the ball's there)
    const more = Math.max(0, (WAIT.spike - arena.poseT) / Math.max(0.09, left - SWING - 0.05) - 1) * dt;
    arena.poseT += more;
    S.poseT += more;
  }
  if (arena.pose === want && arena.poseT > hold) arena.poseT = hold;
  if (S.poseT > hold) S.poseT = hold;
}

/** how long before it's there your hands go out to a ball that's yours, and you to it (s) */
const READY = 0.34;
/** how long before you hit one you start to go up that bit higher for it (s) */
const RISING = 0.55;
/** and the least they take over it (s) */
const READY_IN = 0.16;
/** and how long a swing's yours to finish, whatever comes back at you (s) */
const SWUNG = 0.3;
/** Where the ball'll be in t seconds, if nothing gets in its way (world); a shared array, read it at once */
function ballIn(t: number): [number, number, number] {
  const f = S.f!;
  const k = decay(t) / DRAG;
  const [x, z] = toWorld(f.u + f.vu * k, f.v + f.vv * k);
  ballAt[0] = x;
  ballAt[1] = court.y + rise(f.h, f.vh, t, G + f.dip);
  ballAt[2] = z;
  return ballAt;
}
const ballAt: [number, number, number] = [0, 0, 0];

/** seconds before a block meets the ball that your hands start for it, from wherever the pose has them */
const BLOCK_REACH = 0.2;
/** Your hands on the ball in a block at `t` on the game's clock: to it, a moment on it, and off */
function handsOnBlock(t: number) {
  const w = S.blockT < 0 ? 0 : strikeWeight(t - S.blockT, BLOCK_REACH);
  if (w <= 0) return;
  touchYou(S.blockAt[0], S.blockAt[1], S.blockAt[2], w, false, 0);
  arena.touch.exact = true;
}

const holdFor = (pose: ArenaPose): Hold => (pose === 'spike' || pose === 'serve' ? 'palm' : pose === 'set' ? 'set' : 'bump');
/** How far off a ball (on the level) each is made without leaning to it (m), and how much nearer it can be before you're better off a step back */
const ARM_ROOM: Record<Hold, number> = { bump: 0.62, set: 0.2, palm: 0.3 };
/** (a serve from the ground: a step in after it) */
const SERVE_ROOM = 0.2;
const SLACK: Record<Hold, number> = { bump: 0.05, set: 0.3, palm: 0.25 };
/** and the most you lean (a step, a lunge) */
const LUNGE = 0.95;
/** how far round from straight ahead a ball's played (rad) */
const IN_FRONT = 0.9;
/** how high your shoulders are down in a pass (m over your feet), and how far down to the ball your arms go from them; and the most you get down for a low one */
const PASS_SHOULDERS = 1.2;
const PASS_DROP = 0.4;
const STOOP = 0.46;
/** how high a ball your hands get to with your feet where they are (m), and how much higher you go for it on the grass: onto your toes */
const ARM_UP: Record<Hold, number> = { bump: 9, set: 1.94, palm: 2 };
/** (for arms this long) */
const AS_TALL = 0.945;
const TIPTOE = 0.1;

/** Your hands on a ball at (x, y, z), `w` of the way, leaning to it if it's
    a step off (`arm`: how much of the way the arm is, if it's not as much;
    `left`: how long till it's there, and `due` the same if that's settled) */
function handsOn(how: Hold, x: number, y: number, z: number, w: number, mx: number, mz: number, arm = w, due = -1, leans = true, left = due) {
  if (w <= 0) return;
  // (toward it; or, right over you, the way you face)
  // (from where you'll be by then, if you're on the run)
  const run = leans && left > 0 && S.me ? Math.min(left, 0.3) : 0;
  const dx = x - mx - run * (S.me?.vx ?? 0);
  const dz = z - mz - run * (S.me?.vz ?? 0);
  const d = Math.hypot(dx, dz);
  // (never behind you, though: a ball you've run past, you've to get back behind)
  const way = Math.atan2(-(dx - Math.sin(yourWay) * 0.15), -(dz - Math.cos(yourWay) * 0.15));
  const at = yourWay + clamp(wrapAngle(way - yourWay), -IN_FRONT, IN_FRONT);
  const ux = -Math.sin(at);
  const uz = -Math.cos(at);
  const aloft = !!(volley.replay ? arena.puppet : S.me)?.airborne;
  if (leans) {
    // (flat out in a dive, they go a good deal further)
    const room = S.dive > 0 && how === 'bump' ? SPRAWL_REACH : how === 'palm' && !aloft ? SERVE_ROOM : ARM_ROOM[how];
    // (made at a moment that's known, or as good as, you're on your way there at once: stepLean)
    // (how far out in front of you that is: one that's behind you needn't be brought any further round than it has to be)
    const off = clamp(dx * ux + dz * uz, room - SLACK[how], room);
    const gx = dx - ux * off;
    const gz = dz - uz * off;
    const all = left >= 0 ? 1 : w;
    const go = Math.min(1, LUNGE / (Math.hypot(gx, gz) || 1)) * all;
    S.lean.wx = gx * go;
    S.lean.wz = gz * go;
    S.lean.asked = true;
    S.lean.due = S.stoop.due = left;
    // (over your feet as they'll be by then: you're on your way up, or down)
    const feet = aloft && left > 0 ? Math.max(-yourFeet, S.youVy * left - (GRAVITY * left * left) / 2) : 0;
    const up = y - yourFeet - feet - court.y;
    if (how === 'bump') S.stoop.w = S.dive > 0 ? 0 : clamp(PASS_SHOULDERS - PASS_DROP - up, 0, STOOP) * all;
    // (as high as your hand goes, less the further out in front it is; and that much further up yourself, to be over it)
    else {
      S.stoop.w = -overReach(how, up, d, aloft) * all;
      // (up already, and it's come in lower: the arm gives, you don't drop)
      if (aloft && due >= 0) S.stoop.w = Math.min(S.stoop.w, S.stoop.x);
    }
  }
  // (and if that's further than you can step in the time, it's coming that bit nearer: stepLean)
  if (leans && left >= 0 && !volley.replay) {
    x += S.bend.wx;
    y += S.bend.wy;
    z += S.bend.wz;
  }
  S.aim[0] = x;
  S.aim[1] = y;
  S.aim[2] = z;
  S.aimT = S.clock;
  // (the forearms flat under it, out past it; the fingers either side of the
  // back of it; the palm behind it and over the top)
  const t = arena.touch;
  arena.square = how !== 'palm' && S.dive <= 0 ? (due >= 0 ? 1 : w) * (how === 'set' ? 0.7 : 1) : 0;
  if (how === 'bump') {
    touchYou(x, y, z, w, false, 0);
    t.how = 'forearms';
    t.r = R;
  } else if (how === 'set') {
    touchYou(x - ux * 0.04, y - 0.02, z - uz * 0.04, w, false, 0, 0.09);
    t.how = 'fingers';
  }
  else touchYou(x - ux * R * 0.75, y + R * 0.3, z - uz * R * 0.75, arm, false, -1, undefined, true);
  t.exact = true;
}
/** How far a ball `up` over your feet and `d` off (m) is over what your hands get to: that's how much higher you've to be */
const overReach = (how: Hold, up: number, d: number, aloft: boolean) => clamp(up - ARM_UP[how] - (arena.tall - AS_TALL) + 0.5 * Math.max(0, Math.min(d, ARM_ROOM[how]) - 0.15), 0, aloft ? 0.36 : TIPTOE);
/** the way you face, this frame (the scene's sort of yaw) */
let yourWay = 0;

/** Your other hand kept off the ball, going up to hit it */
function offIt(on: boolean) {
  const b = volley.ball!;
  Object.assign(arena.clear, { x: b.x, y: b.y, z: b.z, r: on ? R : 0 });
}

/** Your last touch at `t` on the game's clock: to the ball, on it, and through (from where you are, `mx`, `mz`) */
function handsOnTouch(t: number, mx: number, mz: number, again = false) {
  if (S.touchT < 0) return;
  const since = t - S.touchT;
  // (shown again, they've to get there too: live, that's been seen to)
  if (since < 0 ? !again : since > 0.4) return;
  const how = S.touchHow;
  if (since < 0) {
    handsOn(how, S.touchAt[0], S.touchAt[1], S.touchAt[2], strikeWeight(since, 0.2), mx, mz, how === 'palm' ? whipWeight(since) : undefined);
    return;
  }
  goWith(how, S.touchAt, volley.ball!, withIt);
  handsOn(how, withIt[0], withIt[1], withIt[2], onBall(how, since), mx, mz, undefined, -1, again);
}
const withIt = [0, 0, 0];

/** The lean eased to what's asked of it this frame (nothing, if nothing did;
    or, `settles`, left where it's got to, and you brought up to it). It's a
    step, and goes no faster than one: what's left of the way to a ball you
    were late for is the ball's (`bend`), which comes that bit nearer your hands */
function stepLean(dt: number, settles = false) {
  const l = S.lean;
  const s = S.stoop;
  const c = S.bend;
  const w = 17;
  const e = Math.exp(-w * dt);
  // (there by the time it's played, when that's known; otherwise in its own time)
  const go = (x: number, v: number, to: number, due: number) => {
    if (l.asked && due >= 0) arrive(x, v, to, due, dt, gone);
    else {
      const j = v + w * (x - to);
      gone[0] = to + (x - to + j * dt) * e;
      gone[1] = (v - j * w * dt) * e;
    }
  };
  go(s.x, s.v, s.w, s.due);
  s.v = clamp(gone[1], -DROPS, DROPS);
  s.x += clamp(gone[0] - s.x, -DROPS * dt, DROPS * dt);
  // (and one too low to be down for in time is up in your arms that bit sooner)
  c.wy = l.asked && l.due >= 0 ? clamp(s.w - s.x - DROPS * 0.7 * l.due, 0, BENDS) : 0;
  s.w = 0;
  arena.stoop = s.x;
  const me = S.me;
  const aloft = !!me?.airborne;
  const [x0, z0] = [l.x, l.z];
  const landed = !l.asked && settles;
  if (landed) {
    // (touch made: a step you've taken's a step taken. You're where it's got you
    // to, not slid back to where you were: your place is moved to under you, at a walk)
    const slow = Math.exp(-14 * dt);
    for (const [p, v] of LEAN_AXES) {
      l[p] += l[v] * dt;
      l[v] *= slow;
    }
  } else
    for (const [p, v, to] of LEAN_AXES) {
      go(l[p], l[v], l[to], l.due);
      [l[p], l[v]] = gone;
    }
  // (no faster than you could step: on the run, no faster than you run flat out)
  const step = leaned;
  step[0] = l.x - x0;
  step[1] = l.z - z0;
  const running = me && !volley.replay ? Math.hypot(me.vx + volley.pull.vx, me.vz + volley.pull.vz) : 0;
  legsOnly(step, S.leant, aloft ? DRIFTS : clamp(FLAT_OUT - running, STEPS * 0.36, STEPS), QUICK, dt);
  const held = Math.hypot(l.x - x0 - step[0], l.z - z0 - step[1]) > 1e-4;
  l.x = x0 + step[0];
  l.z = z0 + step[1];
  if (held) [l.vx, l.vz] = S.leant;
  if (me && !volley.replay) keepOff(l);
  // how much of the way that leaves, by when it's there: the ball's to come
  if (l.asked && l.due >= 0) {
    const gx = l.wx - l.x;
    const gz = l.wz - l.z;
    const d = Math.hypot(gx, gz);
    const short = Math.min(BENDS, Math.max(0, d - (aloft ? DRIFTS : STEPS) * 0.7 * l.due));
    c.wx = d > 1e-6 ? (-gx / d) * short : 0;
    c.wz = d > 1e-6 ? (-gz / d) * short : 0;
  } else c.wx = c.wz = 0;
  const [bx, by, bz] = [c.x, c.y, c.z];
  for (const [p, v, to] of BEND_AXES) {
    if (l.asked && l.due >= 0) arrive(c[p], c[v], c[to], l.due, dt, gone);
    else {
      const k = 9;
      const j = c[v] + k * c[p];
      gone[0] = (c[p] + j * dt) * Math.exp(-k * dt);
      gone[1] = (c[v] - j * k * dt) * Math.exp(-k * dt);
    }
    [c[p], c[v]] = gone;
  }
  const far = Math.hypot(c.x - bx, c.y - by, c.z - bz);
  if (far > VEERS * dt) {
    const k = (VEERS * dt) / far;
    c.x = bx + (c.x - bx) * k;
    c.y = by + (c.y - by) * k;
    c.z = bz + (c.z - bz) * k;
    for (const [, v] of BEND_AXES) c[v] = clamp(c[v], -VEERS, VEERS);
  }
  if (landed) {
    const d = Math.hypot(l.x, l.z);
    if (d < 0.002) l.x = l.z = 0;
    else {
      const k = Math.min(1 - Math.exp(-6 * dt), (CATCHES_UP * dt) / d);
      for (const [p, , , pull] of LEAN_AXES) {
        volley.pull[pull] += (l[p] * k) / dt;
        l[p] -= l[p] * k;
      }
    }
  } else {
    l.wx = l.wz = 0;
    l.asked = false;
  }
  arena.nudge.x = l.x;
  arena.nudge.z = l.z;
}
const leaned = [0, 0];
/** how fast you step to a ball, and off the ground how fast you can be made to drift to one (m/s); how fast you go
    altogether, at a run; how quickly a step's begun and ended (m/s²); how fast you get down for one, or up (m/s) */
const STEPS = 4.4;
const DRIFTS = 2.6;
const FLAT_OUT = 7.4;
const QUICK = 60;
const DROPS = 2.6;
/** how much nearer you the ball's brought (m), and how fast (m/s); and how fast your place comes to be under you after (m/s) */
const BENDS = 0.4;
const VEERS = 6;
const CATCHES_UP = 1.8;

/** A step to the ball doesn't put you through the net, nor through your partner */
function keepOff(l: { x: number; z: number }) {
  const me = S.me!;
  const [u, v] = toLocal(me.x + l.x, me.z + l.z);
  let [ku, kv] = [Math.min(u, Math.max(-0.3, S.yu)), v];
  const w = S.slots[partner(S.you)]?.w;
  if (w && !w.hop) {
    const [wu, wv] = toLocal(w.x, w.z);
    const d = Math.hypot(ku - wu, kv - wv);
    const own = Math.hypot(S.yu - wu, S.yv - wv);
    // (as near as you're stood anyway, and no nearer)
    const least = Math.min(ELBOW, own);
    if (d < least && d > 1e-3) {
      ku = wu + ((ku - wu) / d) * least;
      kv = wv + ((kv - wv) / d) * least;
    }
  }
  if (ku === u && kv === v) return;
  const [x, z] = toWorld(ku, kv);
  l.x = x - me.x;
  l.z = z - me.z;
}
/** how near the two of you get (m, middle to middle) */
const ELBOW = 0.62;

/** You and your partner, not in the same place: whichever of you isn't playing it makes room */
function makeRoom(you: LawnYou, dt: number) {
  const sl = S.slots[partner(S.you)];
  const w = sl?.w;
  if (!w || S.you < 0 || elsewhere(partner(S.you)) || sprawled(w) || knocked(w) || S.dive > 0) return;
  const dx = w.x - you.x - S.lean.x;
  const dz = w.z - you.z - S.lean.z;
  const d = Math.hypot(dx, dz);
  if (d >= ELBOW + 0.25 || Math.abs(w.y + w.hop - you.y) > 1) return;
  const [ux, uz] = d > 0.02 ? [dx / d, dz / d] : [Math.cos(you.facing), -Math.sin(you.facing)];
  const k = 3.2 * clamp((ELBOW + 0.25 - d) / 0.35, 0, 1);
  // (theirs to play, or up in the air at it: it's you that gives way)
  if ((sl.plan && !sl.plan.done) || w.hop > 0.03 || !free(w)) {
    volley.pull.vx -= ux * k;
    volley.pull.vz -= uz * k;
  } else {
    w.home[0] += ux * k * dt;
    w.home[1] += uz * k * dt;
  }
}
const gone = [0, 0];
const LEAN_AXES = [
  ['x', 'vx', 'wx', 'vx'],
  ['z', 'vz', 'wz', 'vz'],
] as const;
const BEND_AXES = [
  ['x', 'vx', 'wx'],
  ['y', 'vy', 'wy'],
  ['z', 'vz', 'wz'],
] as const;

/** The touch itself: the move you'd begun taken on through it, or begun at it */
function strike(pose: ArenaPose) {
  if (arena.pose === pose && S.ant === pose) arena.poseT = Math.max(arena.poseT, 0);
  else setPose(pose, 0);
  S.poseT = 0;
  S.ant = null;
}

/** The ball's just been played by you, this way, here */
function onIt(pose: ArenaPose) {
  const b = volley.ball!;
  S.touchAt[0] = b.x + S.bend.x;
  S.touchAt[1] = b.y + S.bend.y;
  S.touchAt[2] = b.z + S.bend.z;
  S.touchT = S.clock;
  S.touchHow = holdFor(pose);
}

/** Your touch made: the rules, your arms, the sound */
function yours(kind: Touch, pose: ArenaPose, power: number): boolean {
  if (!touchBy(S.you, kind)) return false;
  S.myT = 0;
  strike(pose);
  volleyStats.yourTouches++;
  const b = volley.ball!;
  onIt(pose);
  sfx('volley', b.x, b.y, b.z, power);
  if (kind !== 'spike' && pose !== 'dive' && S.met) {
    const [text, tone] = SAID[S.met.how];
    grade(text, tone);
    if (S.met.how === 'perfect') {
      volley.stats.perfect++;
      sfx('chime', b.x, b.y, b.z, 0.5);
    }
  }
  return true;
}

/** A forearm pass: to your partner's setting spot (aimed for you), softer and wilder when you pressed nothing */
function yourPass(stretch: number, rel: number, auto: boolean, pose: 'bump' | 'set' = 'bump') {
  const f = S.f!;
  const hard = clamp((f.speed - 9) / 10, 0, 1.2) + (f.kind === 'block' ? 0.3 : 0);
  if (!yours('pass', pose, auto ? 0.35 : 0.5)) return;
  if (hard > 0.25) {
    volley.stats.digs++;
    arena.shake = Math.max(arena.shake, 0.2 + 0.25 * hard);
    if (!auto && S.met && S.met.how !== 'perfect') grade('Nice dig!', 'good');
  }
  const [, mv] = posOf(partner(S.you));
  const err = (0.25 + stretch * 0.45 + hard * 0.6 + (auto ? 0.6 : 0) + (rel > 1.9 ? 0.35 : 0)) * trueness();
  const tv = clamp((S.yv + mv) / 2, -2.2, 2.2);
  send(-clamp(SET_SPOT + rand(-err, err), 0.7, 4), clamp(tv + rand(-err, err), -HV + 0.3, HV - 0.3), 2.2, { top: auto ? rand(3.6, 4.2) : rand(4.6, 5.1) });
}

/**
 * You go for it: off your feet and out flat (sprawl.ts), to have your arms
 * under it as it comes down to just over the grass. The touch is yourDive's,
 * a moment on, when they get there.
 */
function goDive(you: LawnYou, n: number, dist: number) {
  const f = S.f!;
  // (as low as it can be got to: there, or as near as you'll be, in this long)
  const v0 = Math.max(0, -f.vh);
  const T = clamp((Math.sqrt(v0 * v0 + 2 * G * Math.max(0, f.h - DIVE_AT)) - v0) / G, 0, 0.24);
  const [bx, bz] = toWorld(f.u + f.vu * T, f.v + f.vv * T);
  const dx = bx - you.x;
  const dz = bz - you.z;
  const d = Math.hypot(dx, dz);
  volleyStats.dives++;
  // (yours: your partner leaves it to you)
  S.slots[partner(S.you)].plan = null;
  S.dive = DIVE_DOWN + T;
  S.diveT = T;
  S.diveTo.at = f.t + T;
  S.diveTo.gen = f.gen;
  S.diveTo.n = n;
  S.diveTo.dist = dist;
  S.diveTo.x = bx;
  S.diveTo.z = bz;
  S.ant = null;
  setPose('dive', T);
  S.poseT = -T;
  S.diveX = d > 1e-3 ? dx / d : 0;
  S.diveZ = d > 1e-3 ? dz / d : 0;
  // (flung far enough to get your arms to it: no further than it is)
  S.diveV = clamp((d - SPRAWL_REACH) / Math.max(0.14, T), 1.5, 8);
  sfx('jump', you.x, you.y, you.z, 0.5);
}

/** On your way to it: your arms out, and the touch as they get there */
function stepDive(you: LawnYou) {
  const f = S.f!;
  const to = S.diveTo;
  if (f.gen !== to.gen) {
    // (someone else got to it)
    to.at = -1;
    return;
  }
  const left = to.at - f.t;
  if (left > 0 && f.h + f.vh * FRAME > R + 0.05) {
    handsOn('bump', to.x, court.y + Math.min(f.h, DIVE_AT), to.z, strikeWeight(-left, 0.2), you.x, you.z);
    return;
  }
  to.at = -1;
  yourDive(you, to.n, to.dist);
}

/**
 * A dive: flung along the grass at the ball, the arms under it as it comes
 * down. It goes up (to your partner; over, on the third touch), but not
 * well, the worse the further you went and the harder it came; and you're
 * down for a moment after (S.dive: stepVolley has your legs and presses till
 * it's run out).
 */
function yourDive(you: LawnYou, n: number, dist: number) {
  const f = S.f!;
  const hard = clamp((f.speed - 9) / 10, 0, 1.2) + (f.kind === 'block' ? 0.3 : 0);
  const far = clamp((dist - REACH) / DIVE_YOU, 0, 1);
  if (!yours(n === 3 ? 'over' : 'pass', 'dive', 0.45)) return;
  sfx('turf', you.x, you.y, you.z, 0.6);
  turf(you.x + S.diveX * 0.8, you.z + S.diveZ * 0.8, 26, 1.9, S.diveX * S.diveV * 0.35, S.diveZ * S.diveV * 0.35);
  volley.stats.digs++;
  grade('What a dig!', 'good');
  const err = 0.8 + far * 0.7 + hard * 0.5;
  if (n === 3) {
    send(clamp(4.5 + you.aimY * 1.5, 2.5, 7) + rand(-err, err), clamp(you.aimX * 2, -3, 3) + rand(-err, err), R, { top: rand(4, 5.2), clear: 0.3 });
    f.kind = 'over';
  } else {
    const [, mv] = posOf(partner(S.you));
    const tv = clamp((S.yv + mv) / 2, -2.2, 2.2);
    send(-clamp(SET_SPOT + 0.6 + rand(-err, err), 0.7, 5), clamp(tv + rand(-err, err), -HV + 0.3, HV - 0.3), 2.2, { top: rand(3.6, 4.6) });
  }
}

/** An overhead set: to your partner's hitting spot; on the third touch, over, deep */
function yourSet(you: LawnYou, n: number, stretch: number, rel: number) {
  if (n === 3) {
    yourOver(you, 'set');
    return;
  }
  if (!yours('set', 'set', 0.3)) return;
  const [, mv] = posOf(partner(S.you));
  const err = (0.2 + stretch * 0.4 + (rel < 1.2 ? 0.4 : 0)) * trueness();
  send(-clamp(HIT_SPOT + rand(-err, err), 0.45, 2.5), clamp(mv + rand(-err, err), -3, 3), hitsAt(partner(S.you)), { top: rand(4.3, 4.6) });
}

/** Bumped or set over the net: where you hold the keys, deep by default */
function yourOver(you: LawnYou, how: 'bump' | 'set', pose: 'bump' | 'set' = how) {
  if (!yours('over', pose, how === 'set' ? 0.35 : 0.5)) return;
  const err = (how === 'set' ? 0.5 : 0.7) * trueness();
  const tu = clamp(5 + you.aimY * 2, 2.5, 7.4) + rand(-err, err);
  const tv = clamp(you.aimX * 3, -3.4, 3.4) + rand(-err, err);
  send(tu, tv, R, { top: rand(4.3, 5), clear: 0.4 });
}

/**
 * How short a ball from where it is can be hammered down at `tv` along the
 * far half and still go over the tape: how far past the net (m), and how
 * long it takes (s). There's no bending it: the higher and the nearer the
 * net it's met, the steeper it is.
 */
function steepest(tv: number): { u: number; T: number } {
  const f = S.f!;
  let u = 0.9;
  let T = 0;
  for (; u < HU - 0.6; u += 0.05) {
    const dh = down(u, tv) - f.h;
    T = Math.hypot(u - f.u, tv - f.v, dh) / SLAM_SPEED;
    const [vu, vv, vh] = velocityFor(u - f.u, tv - f.v, dh, T);
    const tn = netTime(f.u, vu);
    if (tn < 0 || rise(f.h, vh, tn) > netTop(f.v + (vv * decay(tn)) / DRAG) + R + STEEP_CLEAR) break;
  }
  return { u, T };
}

/**
 * A spike: hard and down, where you're holding the keys (left and right,
 * deep and short), hardest and truest met near the top of your jump with
 * the ball just above your hand. Standing (a third touch you didn't jump
 * for) it's a down ball: put over firmly, not hammered. Timed just right
 * (PERFECT) it is hammered: a straight line down, just the other side of the net
 * (left or right's yours still; it's as short as it goes), a slam (hard to
 * dig, through a block, high off the grass and away), the world slowed for a
 * beat as your hand goes through it.
 */
function yourSpike(you: LawnYou, rel: number, stretch: number, standing = false) {
  const f = S.f!;
  if (f.h < 1.6 && !standing) {
    // nothing to hit down: put it over
    yourOver(you, 'bump');
    return;
  }
  const q = standing ? 0.3 : spikeQuality(rel, you.up, stretch);
  const perfect = !standing && q > PERFECT;
  if (!yours('spike', 'spike', standing ? 0.8 : perfect ? 1.5 : 0.9 + q * 0.6)) return;
  volleyStats.spikes++;
  volleyStats.yourSpikes++;
  const spd = standing ? rand(11, 13) : 14 + 9 * q;
  const err = 0.25 + (1 - q) * 0.7;
  const tu = clamp(4.5 + you.aimY * 2.8, 1.7, 7.4) + rand(-err, err);
  const tv = clamp(you.aimX * 3.3, -3.5, 3.5) + rand(-err, err);
  if (perfect) {
    const v = clamp(you.aimX * 2.8, -3, 3) + rand(-0.12, 0.12);
    const { u, T } = steepest(v);
    send(u, v, R, { T, clear: STEEP_CLEAR * 0.5 });
  } else if (!standing && q < 0.2 && Math.random() < 0.3) send(0.3, f.v, netTop(f.v) - 0.5, { T: Math.max(0.08, Math.abs(f.u) / spd) });
  else send(tu, tv, R, { T: Math.hypot(tu - f.u, tv - f.v) / spd, clear: 0.06 });
  f.kind = 'spike';
  if (!standing) punchIn(0.05 + 0.2 * q);
  if (perfect) {
    volley.stats.perfect++;
    volleyStats.slams++;
    f.slam = true;
    // (as hard to get to as it looks, however steeply it had to go to clear the tape)
    f.speed = Math.max(f.speed, SLAM_SPEED - 2);
    volley.fx.hot = 1;
    volley.fx.boom = null;
    S.hitT = S.clock;
    S.replayAt = -1;
    S.slamT = 0;
    slowTo(SLAM_RATE);
    arena.shake = 0.6;
    say('Perfect timing! Hammered!', 'good');
  } else if (!standing) {
    spikeGrade(q, rel);
    S.hitT = S.clock;
    S.replayAt = -1;
    if (q > 0.75) {
      arena.shake = 0.35;
    }
  }
  // (not as sweet as it looked it'd be: the clock's its own again)
  if (S.slamT === -2) S.slamT = SLAM_HOLD;
}

/** How well one's met: `rel` over your feet, `up` off the ground (m), `stretch` of your reach away (0 … 1) */
function spikeQuality(rel: number, up: number, stretch: number): number {
  const qh = clamp(1 - Math.abs(rel - MEET.spike) / 1.1, 0, 1);
  const qu = clamp(up / 1.1, 0, 1);
  return clamp(0.35 + 0.65 * qh * (0.4 + 0.6 * qu) - stretch * 0.15, 0, 1);
}

/** Your arm on its way through: from wherever it's drawn back to */
function swingNow() {
  if (arena.pose !== 'spike') setPose('spike', -WAIT.spike);
  arena.poseT = WAIT.spike;
  S.poseT = WAIT.spike;
}
/** where it is in the swing, with it on its way: at the ball as it's due there */
function swingOn() {
  const k = clamp(1 - (S.swingAt - S.clock) / SWING, 0, 1);
  arena.poseT = S.poseT = WAIT.spike * (1 - k);
}
/** Swung, and it wasn't there */
function missed() {
  // (and the world, slowed to see it, back up to speed)
  if (S.slamT === -2) S.slamT = SLAM_HOLD;
  arena.poseT = Math.max(arena.poseT, 0);
  S.poseT = Math.max(S.poseT, 0);
  S.ant = null;
}

/** Your side's ball, passed already: one to attack with */
const attacking = () => volley.phase === 'rally' && !!S.f?.live && S.next.team === 0 && S.next.n > 1;

/** A run of yours has gone on this long (s) before you turn to it, and this long going back: till then it's a shuffle, or a back-pedal */
const TURN_IN = 0.08;
const TURN_BACK = 0.08;
/** Going up to hit, you're square to the net from this long before the ball's there (s): the last two steps of the run in, and the jump */
const SQUARE_UP = 0.95;

/** Face the ball while it's on your side and live; jogging back between
    points, the way you're going; otherwise the net. And running any distance
    you open up and run, as anyone does, your eyes still on it (lawnBody.ts):
    nobody goes flat out sideways. Square to it again in time to play it. */
function yourFacing(you: LawnYou, dt: number) {
  const f = S.f!;
  if (volley.phase === 'serve' && S.server === S.you && (S.toss || inServeBox(S.yu, S.yv))) return;
  // (diving: the way you went, till you're getting up)
  if (S.five.on && S.five.t > -FIVE_UP && (S.five.a === S.you || S.five.b === S.you)) {
    arena.face = S.fiveYaw;
    return;
  }
  if (S.floored) {
    // (still facing where it came from)
    arena.face = Math.atan2(S.diveX, S.diveZ);
    return;
  }
  if (S.dive > DIVE_DOWN - 0.6 && (S.diveX || S.diveZ)) {
    arena.face = Math.atan2(-S.diveX, -S.diveZ);
    return;
  }
  const b = volley.ball!;
  const lead = Math.hypot(volley.lead.vx, volley.lead.vz);
  // (going up to hit, it's the net you're square to, wherever the ball is over you: from the last steps in,
  // so there's no spinning round in the air to look for it)
  const cue = volley.cue;
  const upNext = attacking() && !!cue && cue.who === 'you' && S.cueKind === 'spike' && cue.T - cue.t < SQUARE_UP;
  if (volley.phase === 'rally' && f.live && ((you.airborne && attacking()) || upNext || (S.myT < 0.6 && arena.pose === 'spike'))) arena.face = arena.yaw;
  else if (volley.phase === 'rally' && f.live && f.u < 1 && Math.hypot(b.x - you.x, b.z - you.z) > 0.4) arena.face = Math.atan2(-(b.x - you.x), -(b.z - you.z));
  else if (volley.phase !== 'rally' && (lead > 2.2 || Math.hypot(you.vx, you.vz) > 3)) arena.face = null;
  else arena.face = arena.yaw;
  const pace = Math.hypot(you.vx, you.vz);
  const c = volley.cue;
  const due = c && c.who === 'you' && f.live ? c.T - c.t : 9;
  const busy = you.airborne || !!S.ant || !!S.press || S.myT < 0.3 || (due < 0.45 && due > -0.2);
  S.ran = pace > 3 && !busy ? Math.min(0.45, S.ran + dt) : Math.max(0, S.ran - dt * (busy ? 6 : 3));
  if (arena.face === null || S.ran <= 0) return;
  const way = Math.atan2(-you.vx, -you.vz);
  const back = smooth01((Math.abs(wrapAngle(way - arena.face)) - 1.7) / 0.6);
  const wait = TURN_IN + (TURN_BACK - TURN_IN) * back;
  arena.face = openTo(arena.face, way, you.facing, smooth01((S.ran - wait) / 0.12) * smooth01((pace - 2.6) / 1.8));
}

/** Your ring ticks down; the pull toward it; the line of what to press */
function updateCue(you: LawnYou) {
  const f = S.f!;
  const c = volley.cue;
  const leap = volley.phase === 'serve' && S.server === S.you && !!S.toss?.high;
  const mine = (volley.phase === 'rally' && !!c && c.who === 'you' && f.live) || (leap && !!c);
  if (c) {
    c.t = leap ? S.toss!.t : f.t - S.cueFrom;
    // (a spike's is the press, and the swing's to come)
    if (mine && S.cueKind === 'spike') c.t += SWING;
    // (yours, and now's the moment: jump for a spike, press for anything else)
    const left = c.T - c.t;
    c.go = mine && (S.cueKind === 'spike' ? left < 0.5 - SWING && left > 0.16 - SWING : left < 0.3 && left > -0.1);
  }
  volley.pull.vx = volley.pull.vz = 0;
  if (S.floored) {
    // knocked back off your feet, and no further than that takes you
    const v = 3.4 * Math.max(0, 1 - (FLOORED - S.dive) / 0.5);
    volley.pull.vx = S.diveX * v - you.vx;
    volley.pull.vz = S.diveZ * v - you.vz;
  } else if (S.dive > DIVE_DOWN - DIVE_SLIDE) {
    // diving: flung at it, and along the grass till it's run out
    const k = Math.min(1, (S.dive - (DIVE_DOWN - DIVE_SLIDE)) / DIVE_SLIDE);
    // (off your legs from however fast they had you going: that's in it, not on top of it)
    const go = smooth(clamp((DIVE_DOWN + S.diveT - S.dive) / FLINGS, 0, 1));
    volley.pull.vx = (S.diveX * S.diveV * k - you.vx) * go;
    volley.pull.vz = (S.diveZ * S.diveV * k - you.vz) * go;
  } else if (mine && !you.airborne && S.dive <= 0) {
    // (to where it's played from: a pass's platform is out in front of you)
    const [sx, sz] = toWorld(S.standAt[0], S.standAt[1]);
    const dx = sx - you.x;
    const dz = sz - you.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.12 && d < 3) {
      // (a run up under a high toss is a run: it's got to be there in time)
      const k = (leap ? clamp(d / Math.max(0.2, c.T - c.t - 0.4), 0, 3.4) : Math.min(1.5, d * 1.2)) / d;
      volley.pull.vx = dx * k;
      volley.pull.vz = dz * k;
    }
  }
  let key = '';
  let tap = '';
  const mate = volley.mate;
  if (volley.phase === 'point' && S.server === S.you && S.winner < 0) {
    if (!inServeBox(S.yu, S.yv)) [key, tap] = ['Your serve: back behind the end line', 'Your serve: back behind the end line'];
  } else if (volley.phase === 'serve' && S.server === S.you) {
    if (!S.toss) [key, tap] = ['F to toss your serve · Q for a jump serve', 'Hit to toss · Set for a jump serve'];
    else if (leap) [key, tap] = you.airborne ? ['F to hit it! · aim with WASD', 'Hit it!'] : ['Space as it drops, then F at the top', 'Jump as it drops, then Hit'];
    else [key, tap] = ['F again at the top · aim with WASD', 'Hit again at the top'];
  } else if (S.dive > 0) {
    // (down: nothing to press till you're up)
  } else if (mine && !you.airborne && S.cueKind !== 'spike' && c.T - c.t < 0.5 && Math.hypot(c.x - you.x, c.z - you.z) > REACH) [key, tap] = ['F to dive for it', 'Hit to dive for it'];
  else if (mine) {
    const n = S.next.n;
    if (n === 1) [key, tap] = [`F to pass to ${mate}`, `Hit to pass to ${mate}`];
    else if (n === 2) [key, tap] = [`Q to set ${mate} · F bumps it over`, `Set to set ${mate} · Hit bumps it over`];
    else if (S.cueKind === 'spike') [key, tap] = you.airborne ? ['F to spike! · aim with WASD', 'Hit to spike!'] : ['Space, then F in the air to spike', 'Jump, then Hit to spike'];
    else [key, tap] = ['F to bump it over · Q to set it over', 'Hit to bump it over · Set to set it over'];
  } else if (volley.phase === 'rally' && f.live && S.next.team === 1 && S.next.n === 3 && S.yu > -2.5) [key, tap] = ['Space, then Q at the net to block', 'Jump, then Set at the net to block'];
  aimMark(you, mine && !!c);
  if (key !== volley.prompt || tap !== volley.touchPrompt) {
    volley.prompt = key;
    volley.touchPrompt = tap;
    changed();
  }
}

/** The mark on their side where what you're about to hit would go, if you
    hit it now: a serve once it's tossed, a spike, a third touch put over */
function aimMark(you: LawnYou, mine: boolean) {
  const a = show.aim;
  const serve = volley.phase === 'serve' && S.server === S.you && !!S.toss;
  const spiking = mine && !serve && (S.cueKind === 'spike' || you.airborne) && S.next.n > 1;
  const on = serve || spiking || (mine && S.next.n === 3);
  a.k += ((on ? 1 : 0) - a.k) * (1 - Math.exp(-(on ? 9 : 7) * FRAME));
  if (!on) return;
  const [u, v] = serve
    ? [clamp(4.6 + you.aimY * 2.4, 2.2, 7.3), clamp(you.aimX * 3.1, -3.4, 3.4)]
    : spiking
      ? [clamp(4.5 + you.aimY * 2.8, 1.7, 7.4), clamp(you.aimX * 3.3, -3.5, 3.5)]
      : [clamp(5 + you.aimY * 2, 2.5, 7.4), clamp(you.aimX * 3, -3.4, 3.4)];
  const [x, z] = toWorld(u, v);
  // (there at once when it comes up, then after your keys)
  const k = a.k < 0.2 ? 1 : 1 - Math.exp(-11 * FRAME);
  a.x += (x - a.x) * k;
  a.z += (z - a.z) * k;
  a.y = groundAt(a.x, a.z);
}

/* --- The camera ------------------------------------------------------------------------------------ */

/** How high over the grass it sits, how far behind you it'd like to be, and its view's limits */
export const VOLLEY_CAM = { high: 4.5, back: 6, minFov: 46, maxFov: 80, maxFovTall: 92 };
type Sight = [u: number, v: number, y: number];

/**
 * Behind your end and above, aimed and opened up so the frame holds you,
 * the ball and its ring, the net from pole to pole, and the two across it;
 * and the far corners too if there's room (on a phone held upright it
 * follows the play instead).
 */
function placeCamera(yu: number, yv: number, yh: number, dt: number) {
  const f = S.f!;
  let cu = clamp(yu - VOLLEY_CAM.back, -HU - 4, -HU + 4);
  if (yu - cu < 2) cu = yu - 2;
  const h = VOLLEY_CAM.high;
  const aspect = arena.aspect > 0 ? arena.aspect : 1.6;
  const narrow = aspect < 1;
  const c = volley.cue;
  // (the ball as it's drawn: in someone's hands, or on its way to them, between points)
  const b = volley.ball!;
  const [bu, bv] = f.live ? [f.u, f.v] : toLocal(b.x, b.z);
  const bh = f.live ? f.h : b.y - court.y;
  const [ru, rv] = c ? toLocal(c.x, c.z) : [bu, bv];
  const focusV = c ? rv : bv;
  const cv = clamp(narrow ? yv * 0.8 + focusV * 0.15 : yv * 0.6 + focusV * 0.25, -HV - 2, HV + 2);
  const you: Sight[] = [
    [yu - 0.5, yv - 0.7, 0],
    [yu - 0.5, yv + 0.7, 0],
    [yu, yv, yh + 2.3],
  ];
  const ball: Sight[] = [[bu, bv, Math.min(bh, 7)]];
  if (c) ball.push([ru, rv, 0]);
  const net: Sight[] = [
    [0, -POLE, VOLLEY.net + 0.1],
    [0, POLE, VOLLEY.net + 0.1],
  ];
  const them: Sight[] = [];
  for (const j of [2, 3]) {
    const [wu, wv] = posOf(j);
    them.push([wu, wv, 2.3], [wu, wv, 0]);
  }
  const nice: Sight[] = [
    [HU, -HV, 0],
    [HU, HV, 0],
  ];
  const aim = (sights: Sight[]) => {
    let a0 = Infinity;
    let a1 = -Infinity;
    for (const [u, v] of sights) {
      const a = Math.atan2(v - cv, Math.max(0.5, u - cu));
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
    }
    const heading = (a0 + a1) / 2;
    let e0 = Infinity;
    let e1 = -Infinity;
    for (const [u, v, y] of sights) {
      const fwd = (u - cu) * Math.cos(heading) + (v - cv) * Math.sin(heading);
      const e = Math.atan2(h - y, Math.max(0.5, fwd));
      e0 = Math.min(e0, e);
      e1 = Math.max(e1, e);
    }
    const pitch = (e0 + e1) / 2;
    return { heading, pitch, fov: fovFor(sights, cu, cv, h, heading, pitch, aspect) };
  };
  const maxFov = narrow ? VOLLEY_CAM.maxFovTall : VOLLEY_CAM.maxFov;
  const tries = [[...you, ...ball, ...net, ...them, ...nice], [...you, ...ball, ...net, ...them], [...you, ...ball, ...net], [...you, ...ball], you];
  let view = aim(tries[0]);
  for (let i = 1; i < tries.length && view.fov > maxFov; i++) view = aim(tries[i]);
  const want = clamp(view.fov, VOLLEY_CAM.minFov, maxFov);
  const snap = S.camSnap || !S.camFov || dt === 0;
  if (snap) S.camFov = want;
  else {
    // (opening up quickly to keep you in, closing in slowly; never a lurch)
    const step = (want - S.camFov) * Math.min(1, dt * (want > S.camFov ? 6 : 0.8));
    S.camFov += clamp(step, -CAM_FOV_RATE * dt, CAM_FOV_RATE * dt);
  }
  const [cx, cz] = toWorld(cu, cv);
  const ahead = 20;
  const [lx, lz] = toWorld(cu + ahead * Math.cos(view.heading), cv + ahead * Math.sin(view.heading));
  const ly = court.y + h - Math.tan(view.pitch) * ahead;
  const k = camK;
  if (snap) {
    k.fill(0);
    k[0] = cx;
    k[1] = court.y + h;
    k[2] = cz;
    k[3] = lx;
    k[4] = ly;
    k[5] = lz;
    // (the scene cuts straight there too)
    if (S.camSnap && volley.on) arena.cut = true;
    S.camSnap = false;
  } else {
    // where it stands and what it looks at, each on a spring (critically
    // damped: it glides there, and stops without bouncing), and never faster
    // than a camera operator would swing it
    spring3(0, cx, court.y + h, cz, CAM_W, CAM_MOVE, dt);
    spring3(3, lx, ly, lz, CAM_W, CAM_SWING, dt);
  }
  const cam = arena.cam;
  cam.x = k[0];
  cam.y = k[1];
  cam.z = k[2];
  cam.lx = k[3];
  cam.ly = k[4];
  cam.lz = k[5];
  cam.fov = S.camFov;
  // (and pushed in for an instant as you hit one)
  arena.punch = show.punch;
}

/** The camera's springs: how stiff (1/s), the fastest it moves (m/s) and
    swings its aim (m/s, 20 m out), how fast its view opens or closes (°/s) */
const CAM_W = 6;
const CAM_MOVE = 9;
const CAM_SWING = 16;
const CAM_FOV_RATE = 30;
/** where it is and what it's looking at (0–5), and how fast each's going (6–11) */
const camK = new Float64Array(12);

/** A critically damped spring on three of camK (from `at`) toward (x, y, z), at most `max` m/s */
function spring3(at: number, x: number, y: number, z: number, w: number, max: number, dt: number) {
  const k = camK;
  const e = Math.exp(-w * dt);
  let moved = 0;
  for (let j = 0; j < 3; j++) {
    const p = k[at + j];
    const v = k[at + 6 + j];
    const x0 = p - (j === 0 ? x : j === 1 ? y : z);
    const tmp = (v + w * x0) * dt;
    const np = p - x0 + (x0 + tmp) * e;
    k[at + 6 + j] = (v - w * tmp) * e;
    camStep[j] = np - p;
    moved += camStep[j] * camStep[j];
  }
  moved = Math.sqrt(moved);
  const lim = max * dt;
  const f = moved > lim ? lim / moved : 1;
  for (let j = 0; j < 3; j++) {
    k[at + j] += camStep[j] * f;
    if (f < 1) k[at + 6 + j] *= f;
  }
}
const camStep = new Float64Array(3);

/* --- The replay -------------------------------------------------------------------------------- */

/* A point of yours won outright (a spike, a block stuffed straight down, an
   ace; down in their court, or off their hands and out), every one, is
   shown again (replay.ts keeps the last few
   seconds as they're played): once the ball's down and gone up off the
   grass, back to a moment before you went up for it, slowed (slowest as
   your hand goes through it), from a camera low by their end line with the
   ball coming at it. Nothing's live while it runs; F (or Hit) skips it. */

/** how long before the hit it starts (s), how long after the ball's down the
    game runs on before it's shown (so that's on it too), how fast it plays
    and how slow as it's struck */
const REPLAY_LEAD = 1.15;
const REPLAY_AFTER = 0.85;
/** and how long after you hit it a point can still be that hit's (s): a hard one shanked off a digger's arms takes a while to come down */
const HIGHLIGHT = 3.2;
const REPLAY_RATE = 0.62;
const REPLAY_SLOW = 0.26;
/** how long before the ball gets there your hands are up in a block shown again (s) */
const BLOCK_EARLY = 0.08;
/** and the most you're leant in to it, so they're on it (m) */
const LEAN_IN = 0.3;

const tape = makeReplay({
  // the four on court (you: nobody) and the one watching
  cast: 5,
  who: (j) => (j < 4 ? S.slots[j]?.w ?? null : S.watcher),
  ball: () => volley.ball,
  // the fire, and the ring where it hit the grass (there or not, where, how long since);
  // the streak, how squashed the ball is and which way, and the net's shake
  extra: 16,
  keep: (x) => {
    const bm = volley.fx.boom;
    x[0] = volley.fx.hot;
    x[1] = bm ? 1 : 0;
    if (bm) {
      x[2] = bm.x;
      x[3] = bm.y;
      x[4] = bm.z;
      x[5] = bm.t;
    }
    x[6] = show.fast;
    const q = volley.ball?.squash;
    x[7] = q?.k ?? 0;
    x[8] = q?.x ?? 0;
    x[9] = q?.y ?? 1;
    x[10] = q?.z ?? 0;
    x[11] = show.net.v;
    x[12] = show.net.dir;
    x[13] = show.net.amp;
    x[14] = show.net.high;
    x[15] = show.net.t;
  },
  put: (a, b, k) => {
    volley.fx.hot = a[0];
    volley.fx.boom = a[1] ? { x: a[2], y: a[3], z: a[4], t: a[5] + ((b[1] ? b[5] : a[5]) - a[5]) * k } : null;
    show.fast = a[6] + (b[6] - a[6]) * k;
    const q = volley.ball?.squash;
    if (q) {
      q.k = a[7] + (b[7] - a[7]) * k;
      q.x = a[8];
      q.y = a[9];
      q.z = a[10];
    }
    const n = show.net;
    n.v = a[11];
    n.dir = a[12];
    n.amp = a[13];
    n.high = a[14];
    n.t = a[15] + Math.max(0, b[15] - a[15]) * k;
  },
});
const rp = {
  hit: 0,
  land: 0,
  /** which of the two sounds have been heard again */
  heard: 0,
  /** the side line the camera's by (in the frame) */
  cv: 0,
  /** what the camera's looking at (world) */
  look: [0, 0, 0] as [number, number, number],
};

function startReplay() {
  if (S.you < 0 || S.hitT < 0) return;
  // (a block, however late you pressed: slowed down like this, your hands
  // are there for the ball, not on their way up as it's going down)
  // (and a swing: at its own pace, right through)
  if (S.touchHow === 'palm' && Math.abs(S.touchT - S.hitT) < 0.05) tape.repose(S.hitT - 0.1, S.hitT, 'spike', (t) => t - S.hitT);
  if (S.blockT === S.hitT) tape.repose(S.hitT - BLOCK_EARLY - BLOCK_UP, S.hitT, 'block', (t) => Math.min(BLOCK_UP, BLOCK_UP + t - (S.hitT - BLOCK_EARLY)));
  if (!tape.start(S.hitT - REPLAY_LEAD)) return;
  // (not enough of it kept to show you going up for it)
  if (S.hitT < tape.st.t0) {
    tape.stop();
    return;
  }
  rp.hit = S.hitT;
  rp.land = S.landT;
  rp.heard = 0;
  // (the side the one you replaced isn't standing on)
  rp.cv = -S.slots[S.you].lane * (HV + 3.2);
  const me = arena.puppet!;
  rp.look = [me.x, me.y + 1.4, me.z];
  volley.replay = true;
  show.aim.k = 0;
  show.punch = show.punchV = arena.punch = 0;
  volley.cue = null;
  volley.prompt = volley.touchPrompt = '';
  volley.pull.vx = volley.pull.vz = 0;
  volley.lead.vx = volley.lead.vz = 0;
  S.press = null;
  arena.cut = true;
  replayCamera(0);
  changed();
}

/** Its end: the camera the game's again (everything else replay.ts has put back) */
function endReplay() {
  tape.stop();
  if (!volley.replay) return;
  S.camSnap = true;
  volley.replay = false;
  // (they've been playing on while you watched: as the view cuts back, they're where they are)
  for (const [i, sl] of S.slots.entries()) {
    const g = N.got[i];
    const w = sl.w;
    if (!net || !w || !g || !elsewhere(i) || knocked(w)) continue;
    const [x, z] = toWorld(g.u, g.v);
    w.x = w.home[0] = x;
    w.z = w.home[1] = z;
    sl.vel.vx = sl.vel.vz = 0;
  }
  changed();
}

/** Leaving, a rematch: any replay over, none to come */
function stopReplay() {
  endReplay();
  tape.drop();
  arena.puppet = null;
  S.replayAt = -1;
  S.hitT = -1;
}

/** Joining afresh (the players are new): what was kept is nobody's now */
function dropReplay() {
  tape.drop();
  volley.replay = false;
  S.replayAt = -1;
  S.hitT = -1;
}

const smooth = (k: number) => k * k * (3 - 2 * k);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

function stepReplay(dt: number, you: LawnYou) {
  // (F, a click, Hit: that's enough of that)
  if (!tape.step(dt, you.hit || you.alt)) {
    endReplay();
    return;
  }
  const t = tape.st.t;
  const ball = volley.ball!;
  turnBall(ball, dt);
  if (arena.puppet) {
    yourWay = arena.puppet.facing;
    yourFeet = arena.puppet.y - court.y;
  }
  if (S.blockT !== S.hitT && arena.puppet) handsOnTouch(t, arena.puppet.x, arena.puppet.z, true);
  offIt(arena.pose === 'spike' && arena.poseT > -0.5);
  stepLean(dt);
  if (S.blockT === S.hitT) {
    handsOnBlock(t);
    const p = arena.puppet;
    if (p) {
      const k = strikeWeight(t - S.blockT, 0.3, 0.3);
      const [dx, dz] = velXZ(S.blockOff[0] * k, S.blockOff[1] * k);
      p.x += dx;
      p.z += dz;
    }
  }
  if (rp.heard < 1 && t >= rp.hit) {
    rp.heard = 1;
    sfx('volley', ball.x, ball.y, ball.z, 1.5);
    arena.shake = Math.max(arena.shake, 0.45);
  }
  if (rp.heard < 2 && t >= rp.land) {
    rp.heard = 2;
    sfx('turf', ball.x, ball.y, ball.z, 1.5);
    turf(ball.x, ball.z, 46, 3.4);
    arena.shake = Math.max(arena.shake, 0.5);
  }
  // slowest as your hand goes through it, quicker again once it's on its way up
  const near = smooth(1 - clamp((Math.abs(t - rp.hit + 0.06) - 0.14) / 0.2, 0, 1));
  const away = smooth(clamp((t - rp.land - 0.15) / 0.4, 0, 1));
  sim.rate = mix(mix(REPLAY_RATE, 0.85, away), REPLAY_SLOW, near);
  replayCamera(dt / Math.max(sim.rate, 0.05));
}

/** Low by their end line, off to the side: close in on you as you go up,
    then opening out as the ball comes down at it and goes up off the grass */
function replayCamera(real: number) {
  const b = volley.ball!;
  const me = arena.puppet;
  if (!me) return;
  const st = tape.st;
  const pr = clamp((st.t - st.t0) / Math.max(0.1, st.end - st.t0), 0, 1);
  const [cx, cz] = toWorld(HU - 0.6 + 1.2 * pr, rp.cv);
  // (once it's struck: between you and the ball, and up with it as it goes)
  const w = smooth(clamp((st.t - rp.hit + 0.05) / 0.3, 0, 1));
  const up = smooth(clamp((st.t - rp.land) / 0.5, 0, 1));
  const kb = w * (0.55 + 0.25 * up);
  const tx = mix(me.x, b.x, kb);
  const ty = mix(me.y + 1.4, Math.min(b.y, court.y + 7), w * (0.5 + 0.35 * up));
  const tz = mix(me.z, b.z, kb);
  const k = real <= 0 ? 1 : 1 - Math.exp(-real * 7);
  rp.look[0] += (tx - rp.look[0]) * k;
  rp.look[1] += (ty - rp.look[1]) * k;
  rp.look[2] += (tz - rp.look[2]) * k;
  const cam = arena.cam;
  cam.x = cx;
  cam.y = groundAt(cx, cz) + 1.05;
  cam.z = cz;
  cam.lx = rp.look[0];
  cam.ly = rp.look[1];
  cam.lz = rp.look[2];
  // (in close as you go up for it, to see the arm go through; wide again as it's gone)
  const close = smooth(clamp((st.t - rp.hit + 0.8) / 0.45, 0, 1)) * (1 - w);
  cam.fov = 30 - 11 * close + 16 * w + 20 * up;
}

/* --- For the tests ------------------------------------------------------------------------------- */

/** A peek inside: the players (null: you), the flight, who's next, and the frame */
export const volleyInside = {
  net: () => net,
  players: () => S.slots.map((s) => s.w),
  teams: () => S.slots.map((s) => s.team),
  flight: () => S.f,
  next: () => S.next,
  local: (x: number, z: number) => toLocal(x, z),
  world: (u: number, v: number) => toWorld(u, v),
  groundY: () => court.y,
  watcher: () => S.watcher,
  you: () => S.you,
  poss: () => ({ team: S.poss, touches: S.touches, last: S.last }),
  server: () => S.server,
  /** your dive: seconds till you're up again */
  dive: () => S.dive,
  /** between points: who has the ball, who's after it, and whether it's being tossed */
  between: () => ({ hold: S.hold, fetch: S.fetch, lob: S.lob.on }),
  /** a slot's hands put up at the net, for this long (s) */
  raise: (i: number, secs: number) => {
    S.slots[i].block = secs;
  },
  /** the score, put as it's wanted (a point off the match, say) */
  score: (us: number, them: number) => {
    S.score = [us, them];
    syncScore();
  },
  /** the replay: whether it's running, and where it's up to on the game's clock */
  replay: () => ({ on: tape.st.on, t: tape.st.t, t0: tape.st.t0, end: tape.st.end, due: S.replayAt, clock: S.clock }),
  /** this slot to serve, now, the ball in their hands (`leap`: with a jump) */
  serve: (i: number, leap = false) => {
    S.server = i;
    S.serveTeam = S.slots[i].team;
    S.leap = leap && i !== S.you;
    S.hold = i;
    S.fetch = -1;
    S.lob.on = false;
    S.winner = -1;
    syncScore();
    enterServe();
  },
  /** play a touch for a slot now, as the game would (the rules apply) */
  touch: (i: number, kind: Touch) => touchBy(i, kind),
  /** put the ball somewhere, in play, as if `by` had just sent it */
  place: (u: number, v: number, h: number, vu: number, vv: number, vh: number, by: number) => {
    const f = S.f!;
    Object.assign(f, { u, v, h, vu, vv, vh, t: 0, dip: 0, live: true, netted: false, by, kind: 'over' as Touch });
    f.gen++;
    S.spun = false;
    volley.phase = 'rally';
    // (out of whoever's hands it was in)
    S.hold = S.fetch = -1;
    S.lob.on = false;
    S.lastTeam = S.slots[by].team;
    S.poss = S.slots[by].team;
    S.touches = 1;
    S.last = by;
  },
};
