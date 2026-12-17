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
   yours. Serve: F tosses, F again at the top (aim with the keys; jump for a
   jump serve).

   The ball's the game's own: its flight's flown here (gravity, and a light
   drag that lets a volleyball float), through the net or over the tape or
   wide of the poles, down onto the grass (the lawn's not quite flat, so the
   ground under the ball). Ballgames.tsx draws it and calls stepVolley every
   frame; LawnProps.tsx draws the net, the lines and the ring (`cue`);
   VolleyHud.tsx the score. Plain numbers, no THREE, so it all runs in the
   tests. */

import { Act, people, SHIRTS, type Person } from './crowdSim';
import { groundAt } from './world';
import { pitchLocal, pitchWorld } from './pitches';
import { inPatch, lawnCourts, VOLLEY, volleyNetAt, type LawnCourt } from './lawn';
import { balls, makeBall, type Ball } from './ballPhysics';
import { free, hands, holdAt, player, setMove, steer, yawTo, type Move } from './fieldPlay';
import { arena, leaveArena, setPose } from './arena';
import { fovFor } from './tennisGame';
import { sfx } from './sfx';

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
};

const decay = (t: number) => 1 - Math.exp(-DRAG * t);
/** Height after t seconds, from h going up at vh */
const rise = (h: number, vh: number, t: number) => h + ((vh + G / DRAG) * decay(t)) / DRAG - (G * t) / DRAG;
/** The velocity that carries the ball (du, dv, dh) in T seconds */
function velocityFor(du: number, dv: number, dh: number, T: number): [number, number, number] {
  const k = DRAG / decay(T);
  return [du * k, dv * k, (dh + (G * T) / DRAG) * k - G / DRAG];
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

type Ev = null | 'net' | 'let' | 'under' | 'wide' | 'land';

/** Into the net: it drops, back on the side it came from */
function netBack(g: Flight, u0: number) {
  g.u = Math.sign(u0) * (R + 0.03);
  g.vu = -g.vu * 0.1;
  g.vv *= 0.4;
  g.vh = Math.min(0, g.vh) * 0.4;
  g.netted = true;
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
  const e = Math.exp(-DRAG * dt);
  const d = (1 - e) / DRAG;
  g.u += g.vu * d;
  g.v += g.vv * d;
  g.h += (g.vh + G / DRAG) * d - (G * dt) / DRAG;
  g.vu *= e;
  g.vv *= e;
  g.vh = (g.vh + G / DRAG) * e - G / DRAG;
  g.t += dt;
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
      ev = 'land';
    }
  }
  return ev;
}

/** A dead ball: bounces (less each time) and rolls to a stop */
function deadStep(g: Flight, dt: number) {
  const ev = flyStep(g, dt, false);
  const gr = g.h < 1.5 ? groundUV(g.u, g.v) : -9;
  if (ev === 'land') {
    g.vh = -g.vh * 0.38;
    if (g.vh < 0.7) g.vh = 0;
    g.vu *= 0.7;
    g.vv *= 0.7;
  }
  if (g.vh === 0 && g.h <= gr + R + 0.01) {
    g.h = gr + R;
    const k = Math.exp(-dt * 2.6);
    g.vu *= k;
    g.vv *= k;
  }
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
};

/** How well a side plays: errors (m) on a pass and a set, how often a pass
    is shanked, a set's off, a spike goes in the net or out, a serve's a
    fault; how hard they hit; how well they dig a hard spike; how often they
    go up to block; how often they tip; how often they let a ball that's
    going out go */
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
};
/** your partner: always good, never perfect */
const MATE: Skill = { pass: 0.32, shank: 0.02, set: 0.18, badSet: 0.02, miss: 0.06, spike: [15, 18.5], dig: [0.9, 0.06, 0.3], fault: 0.05, block: 0.15, tip: 0.1, leave: 0.95, stuff: [0.35, 0.55] };
/** the two across the net when you play: beatable */
const THEM: Skill = { pass: 0.6, shank: 0.07, set: 0.35, badSet: 0.06, miss: 0.09, spike: [14.5, 18.5], dig: [1.5, 0.06, 0.35], fault: 0.08, block: 0.4, tip: 0.15, leave: 0.88, stuff: [0.3, 0.58] };
/** the four on their own: a fair pickup game */
const PICKUP: Skill = { pass: 0.5, shank: 0.06, set: 0.3, badSet: 0.05, miss: 0.12, spike: [13, 17], dig: [0.95, 0.06, 0.25], fault: 0.07, block: 0.35, tip: 0.15, leave: 0.9, stuff: [0.3, 0.55] };

/** An NPC's run (m/s), and how far they reach for a ball over the ground */
const NPC_RUN = 5.4;
const NPC_REACH = 1.2;
/** Your top speeds, and jump (m/s up, against the scene's gravity of 20: about 0.9 m) */
const RUN = 6.2;
const SPRINT = 8.2;
const JUMP = 6.0;
/** your reach: sideways, and up over your feet (hands up); a press this early still counts */
const REACH = 1.6;
const REACH_UP = 2.55;
const BUFFER = 0.35;
/** a ball this close on the first touch is put up for you, pressing nothing */
const AUTO_REACH = 0.7;
/** the setter's spot off the net, and the hitter's */
const SET_SPOT = 1.6;
const HIT_SPOT = 1.0;
/** the ball's height over the grass where you're best off spiking it (the top of your jump) */
const YOU_SPIKE = 3.15;
const NPC_SPIKE = 3.0;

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
  winner: 'us' | 'them' | null;
  mate: string;
  them: string;
  placeYou: { x: number; z: number } | null;
  /** where the ball will come down (or be best met) and whose it is: a
      ring on the grass (y: the grass there) that tightens as `t` (seconds
      since it was sent) runs up to `T` (seconds from then to the moment to
      play it) */
  cue: { x: number; z: number; y: number; t: number; T: number; who: Who } | null;
  /** a short line of what to press right now, and the same for a phone */
  prompt: string;
  touchPrompt: string;
  /** a gentle pull toward your ring when it's yours (m/s, added to your velocity) */
  pull: { vx: number; vz: number };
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
  winner: null,
  mate: '',
  them: '',
  placeYou: null,
  cue: null,
  prompt: '',
  touchPrompt: '',
  pull: { vx: 0, vz: 0 },
  ball: null,
};

/** Counts, for the tests (and curiosity) */
export const volleyStats = { touches: 0, points: 0, rallies: 0, spikes: 0, kills: 0, blocks: 0, aces: 0, faults: 0, yourTouches: 0, yourSpikes: 0, autos: 0 };

const S = {
  slots: [] as Slot[],
  /** the slot that's you, or −1 */
  you: -1,
  /** the one you replaced, watching */
  watcher: null as Person | null,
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
  last: -1,
  lastTeam: 1 as Team,
  score: [0, 0] as [number, number],
  winner: -1,
  /** a serve's toss (world height and speed), and where you tossed it from */
  toss: null as { y: number; vh: number; t: number } | null,
  tossAt: null as [number, number] | null,
  /** your press, waiting for the ball */
  press: null as { alt: boolean; t: number } | null,
  /** seconds since you last touched it */
  myT: 9,
  poseT: 0,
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
  /** your hands up at the net this frame */
  youBlock: false,
};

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

const skillOf = (i: number): Skill => (!volley.on ? PICKUP : S.slots[i].team === 0 ? MATE : THEM);
const partner = (i: number) => (i < 2 ? 1 - i : 5 - i);
const nameOf = (i: number) => (i === S.you ? 'you' : S.slots[i].team === 0 ? volley.mate : volley.them);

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
  }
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
      S.slots.push({ w, team, lane, plan: null, spot: [side(team) * 5.5, lane * 2], block: 0 });
    }
  const [bx, bz] = toWorld(HU + 1, 0);
  const ball = makeBall('volley', bx, court.y + 1, bz, false);
  ball.r = R;
  ball.held = 'script';
  balls.push(ball);
  volley.ball = ball;
  S.f = { u: HU + 1, v: 0, h: 1, vu: 0, vv: 0, vh: 0, t: 0, live: false, kind: 'serve', by: -1, speed: 0, netted: false, gen: 0 };
  newMatch(Math.random() < 0.5 ? 0 : 1);
  enterServe();
}

/** Close enough to join (and not playing already) */
export function volleyNear(x: number, z: number): boolean {
  const c = court.c;
  return !!c && !volley.on && S.slots.length === 4 && inPatch(c, x, z, JOIN_RANGE_VOLLEY);
}

/** You join: the nearer one on your side steps off to watch, and you take their place */
export function startVolley(x: number, z: number) {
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
  }
  const [yu, yv] = toLocal(x, z);
  S.yu = yu;
  S.yv = yv;
  const d = (i: number) => {
    const [u, v] = posOf(i);
    return Math.hypot(u - yu, v - yv);
  };
  const k = d(0) <= d(1) ? 0 : 1;
  S.watcher = S.slots[k].w;
  S.slots[k].w = null;
  S.you = k;
  S.slots[k].lane = yv >= 0 ? 1 : -1;
  S.slots[1 - k].lane = -S.slots[k].lane;
  const names = [...NAMES].sort(() => Math.random() - 0.5);
  volley.mate = names[0];
  volley.them = `${names[1]} & ${names[2]}`;
  volley.on = true;
  volley.banner = null;
  volley.winner = null;
  arena.on = true;
  arena.cut = true;
  arena.racket = false;
  arena.run = RUN;
  arena.sprint = SPRINT;
  arena.jump = JUMP;
  arena.cam.fov = 50;
  const [fx, fz] = toWorld(1, 0);
  const [bx, bz] = toWorld(-1, 0);
  arena.yaw = Math.atan2(-(fx - bx), -(fz - bz));
  S.camFov = 0;
  // they serve first: you get to pass, and be set
  newMatch(1);
  enterServe();
  placeCamera(yu, yv, 0, 0);
  say(`Grass doubles with ${volley.mate} · first to ${VOLLEY_TO}`, 'info');
}

/** You leave: the one watching comes back in, and the four carry on */
export function endVolley() {
  if (!volley.on) return;
  leaveArena();
  volley.on = false;
  if (S.you >= 0 && S.watcher && people.includes(S.watcher)) S.slots[S.you].w = S.watcher;
  else if (S.you >= 0) {
    // (they wandered off with the crowd: someone else steps in)
    const [x, z] = toWorld(-5.5, S.slots[S.you].lane * 2);
    S.slots[S.you].w = player(x, z, 0);
  }
  S.you = -1;
  S.watcher = null;
  S.press = null;
  volley.cue = null;
  volley.prompt = volley.touchPrompt = '';
  volley.banner = null;
  volley.winner = null;
  volley.placeYou = null;
  volley.pull = { vx: 0, vz: 0 };
  newMatch(Math.random() < 0.5 ? 0 : 1);
  enterServe();
  changed();
}

export function rematchVolley() {
  if (!volley.on) return;
  newMatch(1);
  volley.winner = null;
  enterServe();
  say('New match', 'info');
}

function newMatch(serveTeam: Team) {
  S.score = [0, 0];
  S.winner = -1;
  S.serveTeam = serveTeam;
  S.server = serveTeam === 0 ? (S.you >= 0 ? partner(S.you) : 0) : 2 + (Math.random() < 0.5 ? 0 : 1);
  S.lastServer = [-1, -1];
  S.lastServer[serveTeam] = S.server;
  syncScore();
}

function syncScore() {
  volley.score = { us: S.score[0], them: S.score[1] };
  volley.serving = S.server === S.you ? 'you' : S.slots[S.server]?.team === 0 ? 'mate' : 'them';
}

/** To the serve: the server to their mark, the rest to their spots */
function enterServe() {
  volley.phase = 'serve';
  S.t = 0;
  S.toss = null;
  S.tossAt = null;
  S.press = null;
  S.poss = S.serveTeam;
  S.touches = 0;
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
  volley.cue = null;
  for (const [i, sl] of S.slots.entries()) {
    sl.plan = null;
    sl.spot = serveSpot(i);
  }
  if (volley.on && S.you >= 0) {
    const [u, v] = serveSpot(S.you);
    const [x, z] = toWorld(u, v);
    volley.placeYou = { x, z };
  }
  syncScore();
  changed();
}

/** Where each one stands for a serve: the server behind their end, their
    partner up toward the net, the two receiving split across the back */
function serveSpot(i: number): [number, number] {
  const sl = S.slots[i];
  const s = side(sl.team);
  if (i === S.server) return [s * (HU + 0.9), sl.lane * 1.6];
  if (sl.team === S.serveTeam) return [s * 2.6, sl.lane * 2];
  return [s * 5.6, sl.lane * 2.1];
}

/* --- Keeping you in ------------------------------------------------------------------------------- */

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
    if (S.toss && S.tossAt) [ku, kv] = S.tossAt;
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
  dt = Math.min(dt, 0.05);
  const far = Math.hypot(you.x - c.x, you.z - c.z);
  if (volley.on && far > 45) {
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
  S.t += dt;
  for (const sl of S.slots) {
    if (sl.w) unbothered(sl.w, dt);
    sl.block = Math.max(0, sl.block - dt);
  }
  if (S.watcher) S.watcher.met = true;
  const me = volley.on ? you : NO_YOU;
  if (volley.on) {
    [S.yu, S.yv] = toLocal(you.x, you.z);
    yourFeet = you.y - court.y;
    S.myT += dt;
    if (you.hit) S.press = { alt: false, t: 0 };
    if (you.alt) S.press = { alt: true, t: 0 };
    if (S.press && (S.press.t += dt) > BUFFER) S.press = null;
    S.poseT += dt;
    if (S.poseT > 0.75 && arena.pose !== 'none' && arena.pose !== 'toss' && arena.pose !== 'cheer') setPose('none');
    if (arena.pose === 'cheer' && S.poseT > 1.6) setPose('none');
  }

  switch (volley.phase) {
    case 'serve':
      stepServe(dt, me);
      break;
    case 'rally':
      S.youBlock = volley.on && !!S.press && me.airborne && S.yu > -1.4;
      stepFlight(dt);
      if (volley.phase !== 'rally') break;
      if (f.gen !== S.planGen) replan();
      stepNpcs(dt);
      if (volley.on && volley.phase === 'rally') stepYou(me);
      if (volley.phase === 'rally' && f.gen !== S.planGen) replan();
      break;
    case 'point':
      stepFlight(dt);
      for (const [i, sl] of S.slots.entries()) if (sl.w) walkTo(i, sl.spot[0], sl.spot[1], 3.5, dt);
      if (S.t > 1.9) {
        if (S.winner >= 0 && volley.on) {
          volley.phase = 'over';
          S.t = 0;
          volley.winner = S.winner === 0 ? 'us' : 'them';
          const b = volley.ball!;
          sfx('buzzer', b.x, b.y + 2, b.z);
          sfx('cheer', b.x, b.y + 2, b.z, 1.3);
          for (const [i, sl] of S.slots.entries()) if (sl.w && sl.team === S.winner) cheer(i);
          if (S.watcher && S.winner === 0) cheerWatcher();
          say(S.winner === 0 ? `You and ${volley.mate} win it, ${S.score[0]}–${S.score[1]}!` : `${volley.them} take it, ${S.score[1]}–${S.score[0]}`, S.winner === 0 ? 'good' : 'bad');
        } else if (S.winner >= 0) {
          // the four on their own: shake hands, go again
          newMatch(S.winner === 0 ? 1 : 0);
          enterServe();
        } else enterServe();
      }
      break;
    case 'over':
      stepFlight(dt);
      for (const [i, sl] of S.slots.entries()) if (sl.w) walkTo(i, sl.spot[0], sl.spot[1], 2.5, dt);
      break;
  }

  for (const sl of S.slots) if (sl.w) settle(sl.w);
  if (S.watcher) stepWatcher(dt);
  if (volley.on) {
    placeCamera(S.yu, S.yv, you.y - court.y, dt);
    yourFacing(me);
    updateCue(me);
  }
}

/** How long each move runs before the ready stance again */
const MOVE_DONE: Partial<Record<Move, number>> = { bump: 0.7, set: 0.7, spike: 0.95, block: 1.0, serve: 1.2, underhand: 1.0, cheer: 1.4 };

/** An NPC's move runs its course, then back to the ready stance */
function settle(w: Person) {
  const p = w.play!;
  const T = MOVE_DONE[p.move];
  if (T !== undefined && p.t > T) setMove(w, 'ready');
  if (p.move === 'none' && p.pace < 0.3) setMove(w, 'ready');
}

/** Walk a player toward (u, v), on their own side, facing the ball (or the net) */
function walkTo(i: number, u: number, v: number, speed: number, dt: number) {
  const sl = S.slots[i];
  const w = sl.w;
  if (!w) return;
  const p = w.play!;
  const s = side(sl.team);
  const [x, z] = toWorld(s * clamp(s * u, 0.4, HU + VOLLEY.pad + 1), clamp(v, -HV - VOLLEY.pad - 1, HV + VOLLEY.pad + 1));
  p.tx = x;
  p.tz = z;
  p.speed = speed;
  const b = volley.ball!;
  const live = volley.phase === 'rally' || (volley.phase === 'serve' && !!S.toss);
  if (live) p.face = yawTo(w.x, w.z, b.x, b.z);
  else {
    const [nx, nz] = toWorld(0, clamp(v, -HV, HV) * 0.5);
    p.face = yawTo(w.x, w.z, nx, nz);
  }
  steer(w, dt);
}

const knocked = (w: Person) => w.react !== Act.None || w.fall > 0;

/** Mid-game they don't stop to wave at you as you come by (as people on the
    paths do): they've met you */
function unbothered(w: Person, dt: number) {
  w.play!.t += dt;
  w.met = true;
  if (w.react === Act.Wave) w.react = Act.None;
}

function cheer(i: number) {
  const w = S.slots[i].w;
  if (!w || !free(w) || Math.random() > 0.7) return;
  setMove(w, 'cheer');
  w.vy = 2 + Math.random();
  w.hop = 0.01;
}

/** The one you replaced: off the side line on your half, watching, cheering your points */
function stepWatcher(dt: number) {
  const w = S.watcher!;
  const p = w.play;
  if (!p) return;
  p.t += dt;
  const lane = S.you >= 0 ? S.slots[S.you].lane : 1;
  const [x, z] = toWorld(-HU * 0.45, lane * (HV + 2.2));
  p.tx = x;
  p.tz = z;
  p.speed = 3;
  const b = volley.ball!;
  p.face = yawTo(w.x, w.z, b.x, b.z);
  steer(w, dt);
  settle(w);
}

function cheerWatcher() {
  const w = S.watcher;
  if (!w || !w.play) return;
  sfx('cheer', w.x, w.y + 1.6, w.z, 0.9);
  if (!free(w)) return;
  setMove(w, 'cheer');
  w.vy = 2.6;
  w.hop = 0.01;
}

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
  const sl = S.slots[i];
  const w = sl.w!;
  walkTo(i, sl.spot[0], sl.spot[1], 4, dt);
  if (!S.toss) {
    holdAt(b, hands(w, 0.32, 1.0, 0.1));
    const wait = volley.on ? 2.2 : 1.6;
    if (S.t > wait && w.play!.pace < 0.4 && free(w)) {
      S.toss = { y: w.y + 1.5 * w.look.size, vh: 4.4, t: 0 };
      setMove(w, 'serve');
    }
    return;
  }
  const toss = S.toss;
  toss.t += dt;
  toss.vh -= G * dt;
  toss.y += toss.vh * dt;
  const [hx, , hz] = hands(w, 0.35, 0);
  holdAt(b, [hx, toss.y, hz]);
  if (toss.vh < 0.25) {
    const K = skillOf(i);
    const q = rand(0.55, 1);
    const fault = Math.random() < K.fault ? pick(['net', 'long'] as const) : null;
    serveFrom(i, q, rand(-1, 1), rand(-0.6, 1), false, fault);
  }
}

function yourServe(dt: number, you: LawnYou) {
  const b = volley.ball!;
  arena.face = arena.yaw;
  const fx = -Math.sin(arena.yaw);
  const fz = -Math.cos(arena.yaw);
  if (!S.toss) {
    b.x = you.x + fx * 0.35 - fz * 0.15;
    b.z = you.z + fz * 0.35 + fx * 0.15;
    b.y = you.y + 1.05;
    if (S.t > 0.3 && (S.press || S.t > 14)) {
      S.press = null;
      S.toss = { y: you.y + 1.45, vh: 4.6, t: 0 };
      S.tossAt = [S.yu, S.yv];
      setPose('toss');
      S.poseT = 0;
    }
    return;
  }
  const toss = S.toss;
  toss.t += dt;
  toss.vh -= G * dt;
  toss.y += toss.vh * dt;
  b.x = you.x + fx * 0.35;
  b.z = you.z + fz * 0.35;
  b.y = toss.y;
  if (S.press && !S.press.alt && toss.t > 0.12 && b.y - you.y < REACH_UP + 0.3) {
    S.press = null;
    // the top of the toss is the sweet spot: power and aim
    const q = clamp(1 - (toss.vh * toss.vh) / (2 * G) / 0.9, 0, 1);
    const fault = q < 0.3 && Math.random() < 0.4 ? 'net' : null;
    setPose('serve');
    S.poseT = 0;
    serveFrom(S.you, q, you.aimX, you.aimY, you.airborne && you.up > 0.3, fault);
    return;
  }
  if (toss.y < you.y + 0.8 && toss.vh < 0) {
    // let it drop: toss it again
    S.toss = null;
    S.tossAt = null;
    setPose('none');
  }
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
  const spd = 10.5 + q * 4.5 + (jump ? 4 : 0);
  touchBy(i, 'serve');
  if (fault === 'net') send(a * 0.3, clamp(tv * 0.3, -3, 3), netTop(0) - 0.55, { T: Math.abs(f.u) / spd });
  else {
    if (fault === 'long') {
      if (Math.random() < 0.6) tu = HU + rand(0.5, 2.2);
      else tv = Math.sign(tv || 1) * (HV + rand(0.4, 1.8));
    }
    send(a * tu, tv, R, { T: Math.hypot(a * tu - f.u, tv - f.v) / spd, clear: 0.25 });
  }
  f.kind = 'serve';
  f.by = i;
  volley.phase = 'rally';
  S.t = 0;
  S.toss = null;
  S.tossAt = null;
  sfx('volley', b.x, b.y, b.z, 0.9 + (jump ? 0.3 : 0));
  if (i === S.you) volleyStats.yourTouches++;
  changed();
}

/* --- Sending the ball, and the rules of touching it -------------------------------------------- */

/**
 * Send the ball from where it is to (u1, v1, h1) (h1 = R: onto the grass): in `T` seconds, or (with
 * `top`) on an arc that peaks `top` over the court; if `clear` is given and
 * it crosses the net, later and loopier till it clears the tape by that
 * much. The time it takes.
 */
function send(u1: number, v1: number, h1: number, opt: { T?: number; top?: number; clear?: number }): number {
  const f = S.f!;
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
      const [vu, vv, vh] = velocityFor(u1 - f.u, v1 - f.v, h1 - f.h, T);
      const tn = netTime(f.u, vu);
      if (tn < 0 || tn > T) break;
      const vn = f.v + (vv * decay(tn)) / DRAG;
      if (rise(f.h, vh, tn) > netTop(vn) + R + opt.clear) break;
      T *= 1.06;
    }
  }
  const [vu, vv, vh] = velocityFor(u1 - f.u, v1 - f.v, h1 - f.h, T);
  f.vu = vu;
  f.vv = vv;
  f.vh = vh;
  f.t = 0;
  f.live = true;
  f.netted = false;
  f.speed = Math.hypot(vu, vv);
  f.gen++;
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
  }
  S.last = i;
  S.lastTeam = team;
  const f = S.f!;
  f.by = i;
  f.kind = kind;
  return true;
}

/** The ball's place and speed onto the ball that's drawn */
function showBall() {
  const f = S.f!;
  const b = volley.ball!;
  const [x, z] = toWorld(f.u, f.v);
  b.held = 'script';
  b.x = x;
  b.z = z;
  b.y = court.y + f.h;
  b.vx = b.vy = b.vz = 0;
  b.wx = f.vv * 2.2 * court.end;
  b.wz = -f.vu * 2.2 * court.end;
}

/** The ball on, and the calls: the net, the tape, wide of the poles, under, in or out */
function stepFlight(dt: number) {
  const f = S.f!;
  if (volley.phase === 'serve') return;
  const n = Math.max(1, Math.ceil((Math.hypot(f.vu, f.vv, f.vh) * dt) / 0.12));
  const h = dt / n;
  const blockers = f.live ? handsUp() : null;
  for (let k = 0; k < n; k++) {
    if (!f.live) {
      deadStep(f, h);
      continue;
    }
    const ev = flyStep(f, h, true);
    const b = volley.ball!;
    if (ev === 'net' || ev === 'let') {
      f.gen++;
      f.t = 0;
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
    }
    if (f.live && blockers) for (const bl of blockers) if (tryBlock(bl)) break;
  }
  showBall();
}

/** It's down: in, a point to the side across from where it fell; out, against whoever touched it last */
function landed() {
  const f = S.f!;
  const b = volley.ball!;
  const [x, z] = toWorld(f.u, f.v);
  sfx('turf', x, b.y, z, Math.min(1.2, 0.3 + Math.abs(f.vh) / 12));
  f.live = false;
  const inside = Math.abs(f.u) <= HU + R && Math.abs(f.v) <= HV + R;
  if (inside) {
    const half: Team = f.u < 0 ? 0 : 1;
    const won = other(half);
    let why = 'In!';
    if (S.lastTeam === won) {
      if (f.kind === 'serve') {
        why = 'Ace!';
        volleyStats.aces++;
      } else if (f.kind === 'spike') {
        why = pick(['Kill!', 'Put away!', 'Down!']);
        volleyStats.kills++;
      } else if (f.kind === 'block') why = 'Stuff block!';
      else if (f.kind === 'tip') why = 'Tipped in';
    } else why = f.netted ? 'Into the net' : f.kind === 'serve' ? 'Serve into the net' : 'Dropped';
    pointTo(won, why);
  } else pointTo(other(S.lastTeam), f.kind === 'serve' ? 'Serve out' : 'Out');
}

/** Rally scoring: the point, and the serve to whoever won it (the other partner, if it's come back) */
function pointTo(team: Team, why: string) {
  if (volley.phase !== 'rally') return;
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
  volley.phase = 'point';
  S.t = 0;
  S.press = null;
  volley.cue = null;
  for (const [i, sl] of S.slots.entries()) {
    sl.plan = null;
    sl.spot = serveSpot(i);
    if (sl.w && sl.team === team && Math.random() < 0.5) cheer(i);
  }
  syncScore();
  if (volley.on) {
    if (team === 0) {
      cheerWatcher();
      setPose('cheer');
      S.poseT = 0;
    }
    say(`${why} · ${S.score[0]}–${S.score[1]}`, team === 0 ? 'good' : 'bad');
  }
  changed();
}

/* --- Blocks ----------------------------------------------------------------------------------------- */

type Hands = { i: number; team: Team; u: number; v: number; rv: number; lo: number; hi: number };

/** Whoever's up at the net with their hands up, this frame */
function handsUp(): Hands[] | null {
  let out: Hands[] | null = null;
  for (const [i, sl] of S.slots.entries()) {
    const s = side(sl.team);
    if (i === S.you) {
      if (!S.youBlock || S.lastTeam === sl.team) continue;
      (out ??= []).push({ i, team: sl.team, u: s * 0.15, v: S.yv, rv: 0.8, lo: netTop(S.yv) - 0.15, hi: yourFeet + REACH_UP + 0.2 });
      continue;
    }
    const w = sl.w;
    if (!w || sl.block <= 0 || w.hop < 0.08 || S.lastTeam === sl.team) continue;
    const [, wv] = posOf(i);
    (out ??= []).push({ i, team: sl.team, u: s * 0.25, v: wv, rv: 0.55, lo: netTop(wv) - 0.1, hi: w.y - court.y + w.hop + 2.35 * w.look.size + 0.15 });
  }
  return out;
}
/** your feet over the court's centre, this frame */
let yourFeet = 0;

function tryBlock(bl: Hands): boolean {
  const f = S.f!;
  if (S.lastTeam === bl.team || f.vu * side(bl.team) <= 0) return false;
  if (Math.abs(f.u - bl.u) > 0.45 || Math.abs(f.v - bl.v) > bl.rv || f.h < bl.lo || f.h > bl.hi) return false;
  const team = bl.team;
  const d = side(team);
  const a = -d;
  touchBy(bl.i, 'block');
  volleyStats.blocks++;
  const b = volley.ball!;
  sfx('volley', b.x, b.y, b.z, 1.1);
  // stuffed back down, softened up on the blockers' side, or off the hands and out
  let stuff: number;
  let soft: number;
  if (bl.i === S.you) {
    const q = 1 - Math.abs(f.v - bl.v) / bl.rv;
    stuff = 0.35 + 0.4 * q;
    soft = 1 - stuff - 0.05;
    S.press = null;
    S.myT = 0;
    setPose('set');
    S.poseT = 0;
    volleyStats.yourTouches++;
  } else {
    [stuff, soft] = skillOf(bl.i).stuff;
    setMove(S.slots[bl.i].w!, 'block');
  }
  const roll = Math.random();
  if (roll < stuff) {
    send(a * rand(0.7, 2.6), clamp(f.v + rand(-1.2, 1.2), -HV, HV), R, { T: rand(0.35, 0.5), clear: 0.02 });
    // (straight down at them: as hard to dig as a spike)
    f.speed = Math.max(f.speed, 14);
    say(bl.i === S.you ? 'Stuffed it!' : `Blocked by ${nameOf(bl.i)}`, team === 0 ? 'good' : 'bad');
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
const ghost: Flight = { u: 0, v: 0, h: 0, vu: 0, vv: 0, vh: 0, t: 0, live: true, kind: 'pass', by: -1, speed: 0, netted: false, gen: 0 };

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
function meet(pu: number, pv: number, speed: number, reach: number, s: number, lo: number, hi: number, ideal: number, net = 99): Reach {
  let best: Reach = { k: -1, ok: false, short: Infinity };
  let bestScore = Infinity;
  const t0 = pred.t[0];
  for (let k = 1; k < pred.n; k++) {
    const u = pred.u[k];
    const h = pred.h[k];
    if (s * u < 0.15 || s * u > net || h < lo || h > hi) continue;
    const down = pred.h[k] <= pred.h[k - 1];
    const run = Math.hypot(u - pu, pred.v[k] - pv) - reach;
    const time = pred.t[k] - t0 - 0.2;
    const short = run - speed * Math.max(0, time);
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

/** The heights a touch is best taken at: a pass low, a set overhead, a spike at the top of a jump */
const PASS_H: [number, number, number] = [0.3, 2.3, 0.9];
const SET_H: [number, number, number] = [0.9, 2.7, 2.2];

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
  volley.touches = Math.min(3, n - 1);
  volley.cue = null;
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
    const speed = youAre ? RUN : NPC_RUN;
    const reach = youAre ? REACH * 0.8 : NPC_REACH;
    if (n === 1) return { i, kind: 'pass', r: meet(pu, pv, speed, reach, s, ...PASS_H), win: PASS_H, net: 99 };
    if (n === 2) return { i, kind: 'set', r: meet(pu, pv, speed, reach, s, ...SET_H), win: SET_H, net: 99 };
    const top = youAre ? YOU_SPIKE : NPC_SPIKE;
    const win: [number, number, number] = [top - 0.45, top + 0.15, top];
    const r = meet(pu, pv, speed, reach, s, ...win, 3.6);
    if (r.ok) return { i, kind: 'spike', r, win, net: 3.6 };
    const low: [number, number, number] = [0.4, 2.6, 1.3];
    return { i, kind: 'over', r: meet(pu, pv, speed, reach, s, ...low), win: low, net: 99 };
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
  const at = pred.t[k];
  const u = pred.u[k];
  const v = pred.v[k];
  const h = pred.h[k];
  if (who === S.you) {
    // yours: the ring where it's best met
    S.cueKind = c.kind;
    setCue(u, v, at, 'you');
  } else {
    const K = skillOf(who);
    // a ball that's going out is left (mostly); a hard spike's only sometimes dug
    let kind: Touch | 'leave' = c.kind;
    if (n === 1 && goingOut && Math.random() < K.leave) kind = 'leave';
    let miss = !c.r.ok;
    if (kind === 'pass' && hard) {
      const p = f.kind === 'block' ? 0.3 : clamp(K.dig[0] - (f.speed - 10) * K.dig[1], K.dig[2], 0.95);
      if (Math.random() > p) miss = true;
    }
    const back = kind === 'spike' ? 0.35 : 0.2;
    const plan: Plan = { kind, at, u, v, h, su: u + s * back, sv: v, miss, jumped: false, done: false };
    if (kind === 'leave') {
      plan.su = clamp(u, s > 0 ? 0.5 : -HU, s > 0 ? HU : -0.5);
      plan.sv = clamp(v, -HV, HV);
    }
    S.slots[who].plan = plan;
    if (volley.on) setCue(u, v, at, S.slots[who].team === 0 ? 'mate' : 'them');
  }

  // a spike coming: maybe one of them goes up to block it
  const attack = c.kind === 'spike' && n === 3;
  if (attack) {
    const def = other(team);
    const skill = volley.on ? (def === 0 ? MATE : THEM) : PICKUP;
    if (Math.random() < skill.block) {
      let bi = -1;
      let bd = Infinity;
      for (const j of across) {
        if (j === S.you) continue;
        const d = Math.abs(posOf(j)[1] - v);
        if (d < bd) {
          bd = d;
          bi = j;
        }
      }
      if (bi >= 0) {
        const d = side(def);
        S.slots[bi].plan = { kind: 'block', at, u: d * 0.4, v, h, su: d * 0.45, sv: clamp(v + rand(-0.35, 0.35), -HV, HV), miss: false, jumped: false, done: false };
        // the other one digs: back, toward the open side
        S.slots[partner(bi)].spot = [d * 5.6, clamp(-v * 0.5, -2.5, 2.5)];
      }
    }
  }
}

/** The ring: where the ball's best met (u, v), and when (the flight's clock) */
function setCue(u: number, v: number, at: number, who: Who) {
  const [x, z] = toWorld(u, v);
  S.cueFrom = S.f!.t;
  volley.cue = { x, z, y: groundAt(x, z), t: 0, T: Math.max(0.05, at - S.cueFrom), who };
}

/* --- The players at it -------------------------------------------------------------------------- */

function stepNpcs(dt: number) {
  const f = S.f!;
  for (const [i, sl] of S.slots.entries()) {
    const w = sl.w;
    if (!w || i === S.you) continue;
    if (knocked(w)) continue;
    const p = sl.plan;
    if (!p || p.done) {
      walkTo(i, sl.spot[0], sl.spot[1], 4.6, dt);
      continue;
    }
    walkTo(i, p.su, p.sv, p.miss ? 2.4 : NPC_RUN, dt);
    if (p.kind === 'spike' && !p.jumped && f.t >= p.at - 0.36) {
      p.jumped = true;
      setMove(w, 'spike');
      sfx('jump', w.x, w.y, w.z, 0.6);
    }
    if (p.kind === 'block' && !p.jumped && f.t >= p.at - 0.3 && free(w)) {
      p.jumped = true;
      sl.block = 0.8;
      setMove(w, 'block');
      w.vy = 3.5;
      w.hop = 0.01;
      sfx('jump', w.x, w.y, w.z, 0.5);
    }
    if (p.kind === 'block' || p.kind === 'leave' || f.t < p.at) continue;
    p.done = true;
    const [wu, wv] = posOf(i);
    const s = side(sl.team);
    if (p.miss || Math.hypot(f.u - wu, f.v - wv) > NPC_REACH + 0.35 || s * f.u < -0.05) {
      // a lunge, too late
      if (p.kind !== 'spike') setMove(w, 'bump');
      continue;
    }
    npcTouch(i, p.kind);
    if (f.gen !== S.planGen) replan();
    if (volley.phase !== 'rally') return;
  }
}

/** Where the ones across the net are, to hit away from */
function defenders(team: Team): [number, number][] {
  return (team === 0 ? [2, 3] : [0, 1]).map(posOf);
}

/** The emptiest spot on their half: away from both of them (with a little chance in it) */
function openSpot(team: Team, deep = false): [number, number] {
  const a = -side(team);
  const ds = defenders(team);
  let best: [number, number] = [a * 6, 0];
  let bs = -Infinity;
  for (const u of deep ? [4.6, 6, 7.2] : [2.4, 4.5, 6.5, 7.2])
    for (const v of [-3.2, -1.6, 0, 1.6, 3.2]) {
      const near = Math.min(...ds.map(([du, dv]) => Math.hypot(a * u - du, v - dv)));
      const score = near + Math.random() * 1.2;
      if (score > bs) {
        bs = score;
        best = [a * u, v];
      }
    }
  return best;
}

/** An NPC plays the ball: the touch the moment wants */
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
    const hard = clamp((incoming - 9) / 10, 0, 1.2) + (incomingKind === 'block' ? 0.4 : 0);
    if (Math.random() < K.shank + hard * 0.1) {
      // shanked: anywhere
      send(s * rand(0.5, 8.5), rand(-6, 6), R, { top: rand(2.5, 6) });
    } else {
      const err = K.pass * (0.6 + hard);
      const tv = mate === S.you ? clamp(S.yv * 0.6, -2.2, 2.2) : S.slots[mate].lane * 0.8;
      send(s * clamp(SET_SPOT + rand(-err, err), 0.6, 4), clamp(tv + rand(-err, err), -HV + 0.3, HV - 0.3), 2.2, { top: rand(4.5, 5.3) });
    }
    setMove(w, 'bump');
    sfx('volley', b.x, b.y, b.z, 0.5);
  } else if (kind === 'set') {
    const youHit = mate === S.you;
    const tv = clamp(youHit ? S.yv : mv, -3, 3);
    if (Math.random() < K.badSet) send(s * pick([rand(0.15, 0.4), rand(2.5, 3.6)]), tv + rand(-1, 1), 2.6, { top: rand(3.4, 4.2) });
    else {
      const err = K.set;
      send(s * clamp(HIT_SPOT + rand(-err, err), 0.45, 2.5), clamp(tv + rand(-err, err), -HV + 0.4, HV - 0.4), youHit ? YOU_SPIKE : NPC_SPIKE, { top: rand(4.3, 4.6) });
    }
    setMove(w, 'set');
    sfx('volley', b.x, b.y, b.z, 0.3);
  } else if (kind === 'spike') {
    volleyStats.spikes++;
    const [ou, ov] = openSpot(sl.team, true);
    const spd = rand(K.spike[0], K.spike[1]);
    if (f.h < 2.4) over(sl.team, 0.5);
    else if (Math.random() < K.tip) {
      send(a * rand(1.4, 3), clamp(ov, -3, 3), R, { top: f.h + 0.5, clear: 0.15 });
      f.kind = 'tip';
    } else if (Math.random() < K.miss) {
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
    setMove(w, f.h > 1.8 ? 'set' : 'bump');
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
  if (!f.live || S.myT < 0.3) return;
  const yu = S.yu;
  const yv = S.yv;
  // the ball has to be on your side to play (a block reaches over: stepFlight's)
  if (f.u > 0.3) return;
  const rel = court.y + f.h - you.y;
  const dist = Math.hypot(f.u - yu, f.v - yv);
  const air = you.airborne;
  const inReach = dist <= REACH && rel >= (air ? 0.35 : 0.1) && rel <= REACH_UP + (air ? 0.2 : 0.05);
  if (!inReach) return;
  const n = S.poss === 0 ? S.touches + 1 : 1;
  const p = S.press;
  if (p) {
    S.press = null;
    const stretch = clamp((dist - 0.6) / (REACH - 0.6), 0, 1);
    if (air && !p.alt) yourSpike(you, rel, stretch);
    else if (p.alt) yourSet(you, n, stretch, rel);
    else if (n === 1) yourPass(stretch, rel, false);
    else if (n === 3 && rel > 1.9) yourSpike(you, rel, stretch, true);
    else yourOver(you, 'bump');
    return;
  }
  // pressing nothing: a ball that comes right to you on the first touch goes up anyway, softly
  if (n === 1 && S.next.who === S.you && dist < AUTO_REACH && rel > 0.3 && rel < 1.7 && f.vh < 0) {
    volleyStats.autos++;
    yourPass(0, rel, true);
  }
}

/** Your touch made: the rules, your arms, the sound */
function yours(kind: Touch, pose: 'bump' | 'set' | 'spike', power: number): boolean {
  if (!touchBy(S.you, kind)) return false;
  S.myT = 0;
  setPose(pose);
  S.poseT = 0;
  volleyStats.yourTouches++;
  const b = volley.ball!;
  sfx('volley', b.x, b.y, b.z, power);
  return true;
}

/** A forearm pass: to your partner's setting spot (aimed for you), softer and wilder when you pressed nothing */
function yourPass(stretch: number, rel: number, auto: boolean) {
  const f = S.f!;
  const hard = clamp((f.speed - 9) / 10, 0, 1.2) + (f.kind === 'block' ? 0.3 : 0);
  if (!yours('pass', 'bump', auto ? 0.35 : 0.5)) return;
  const [, mv] = posOf(partner(S.you));
  const err = 0.25 + stretch * 0.45 + hard * 0.6 + (auto ? 0.6 : 0) + (rel > 1.9 ? 0.35 : 0);
  const tv = clamp((S.yv + mv) / 2, -2.2, 2.2);
  send(-clamp(SET_SPOT + rand(-err, err), 0.7, 4), clamp(tv + rand(-err, err), -HV + 0.3, HV - 0.3), 2.2, { top: auto ? rand(3.6, 4.2) : rand(4.6, 5.1) });
}

/** An overhead set: to your partner's hitting spot; on the third touch, over, deep */
function yourSet(you: LawnYou, n: number, stretch: number, rel: number) {
  if (n === 3) {
    yourOver(you, 'set');
    return;
  }
  if (!yours('set', 'set', 0.3)) return;
  const [, mv] = posOf(partner(S.you));
  const err = 0.2 + stretch * 0.4 + (rel < 1.2 ? 0.4 : 0);
  send(-clamp(HIT_SPOT + rand(-err, err), 0.45, 2.5), clamp(mv + rand(-err, err), -3, 3), NPC_SPIKE, { top: rand(4.3, 4.6) });
}

/** Bumped or set over the net: where you hold the keys, deep by default */
function yourOver(you: LawnYou, how: 'bump' | 'set') {
  if (!yours('over', how, how === 'set' ? 0.35 : 0.5)) return;
  const err = how === 'set' ? 0.5 : 0.7;
  const tu = clamp(5 + you.aimY * 2, 2.5, 7.4) + rand(-err, err);
  const tv = clamp(you.aimX * 3, -3.4, 3.4) + rand(-err, err);
  send(tu, tv, R, { top: rand(4.3, 5), clear: 0.4 });
}

/**
 * A spike: hard and down, where you're holding the keys (left and right,
 * deep and short), hardest and truest met near the top of your jump with
 * the ball just above your hand. Standing (a third touch you didn't jump
 * for) it's a down ball: put over firmly, not hammered.
 */
function yourSpike(you: LawnYou, rel: number, stretch: number, standing = false) {
  const f = S.f!;
  if (f.h < 1.6 && !standing) {
    // nothing to hit down: put it over
    yourOver(you, 'bump');
    return;
  }
  const qh = clamp(1 - Math.abs(rel - 2.3) / 1.1, 0, 1);
  const qu = clamp(you.up / 0.75, 0, 1);
  const q = standing ? 0.3 : clamp(0.35 + 0.65 * qh * (0.4 + 0.6 * qu) - stretch * 0.15, 0, 1);
  if (!yours('spike', 'spike', standing ? 0.8 : 0.9 + q * 0.6)) return;
  volleyStats.spikes++;
  volleyStats.yourSpikes++;
  const spd = standing ? rand(10, 12) : 12 + 7 * q;
  const err = 0.25 + (1 - q) * 0.7;
  const tu = clamp(4.5 + you.aimY * 2.8, 1.7, 7.4) + rand(-err, err);
  const tv = clamp(you.aimX * 3.3, -3.5, 3.5) + rand(-err, err);
  if (!standing && q < 0.2 && Math.random() < 0.3) send(0.3, f.v, netTop(f.v) - 0.5, { T: Math.max(0.08, Math.abs(f.u) / spd) });
  else send(tu, tv, R, { T: Math.hypot(tu - f.u, tv - f.v) / spd, clear: 0.06 });
  f.kind = 'spike';
  if (q > 0.75 && !standing) {
    arena.shake = 0.25;
    if (q > 0.92) say('Perfect timing!', 'good');
  }
}

/** Face the ball while it's on your side and live; otherwise the net */
function yourFacing(you: LawnYou) {
  const f = S.f!;
  if (volley.phase === 'serve') return;
  const b = volley.ball!;
  if (volley.phase === 'rally' && f.live && f.u < 1 && Math.hypot(b.x - you.x, b.z - you.z) > 0.4) arena.face = Math.atan2(-(b.x - you.x), -(b.z - you.z));
  else arena.face = arena.yaw;
}

/** Your ring ticks down; the pull toward it; the line of what to press */
function updateCue(you: LawnYou) {
  const f = S.f!;
  const c = volley.cue;
  if (c) c.t = f.t - S.cueFrom;
  volley.pull.vx = volley.pull.vz = 0;
  const mine = volley.phase === 'rally' && !!c && c.who === 'you' && f.live;
  if (mine && !you.airborne) {
    const dx = c.x - you.x;
    const dz = c.z - you.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.15 && d < 3) {
      const k = Math.min(1.5, d * 1.2) / d;
      volley.pull.vx = dx * k;
      volley.pull.vz = dz * k;
    }
  }
  let key = '';
  let tap = '';
  const mate = volley.mate;
  if (volley.phase === 'serve' && S.server === S.you) {
    if (!S.toss) [key, tap] = ['F to toss your serve', 'Hit to toss your serve'];
    else [key, tap] = ['F again at the top · aim with WASD', 'Hit again at the top'];
  } else if (mine) {
    const n = S.next.n;
    if (n === 1) [key, tap] = [`F to pass to ${mate}`, `Hit to pass to ${mate}`];
    else if (n === 2) [key, tap] = [`Q to set ${mate} · F bumps it over`, `Set to set ${mate} · Hit bumps it over`];
    else if (S.cueKind === 'spike') [key, tap] = you.airborne ? ['F to spike! · aim with WASD', 'Hit to spike!'] : ['Space, then F in the air to spike', 'Jump, then Hit to spike'];
    else [key, tap] = ['F to bump it over · Q to set it over', 'Hit to bump it over · Set to set it over'];
  } else if (volley.phase === 'rally' && f.live && S.next.team === 1 && S.next.n === 3 && S.yu > -2.5) [key, tap] = ['Space, then Q at the net to block', 'Jump, then Set at the net to block'];
  if (key !== volley.prompt || tap !== volley.touchPrompt) {
    volley.prompt = key;
    volley.touchPrompt = tap;
    changed();
  }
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
  const [ru, rv] = c ? toLocal(c.x, c.z) : [f.u, f.v];
  const focusV = c ? rv : f.v;
  const cv = clamp(narrow ? yv * 0.8 + focusV * 0.15 : yv * 0.6 + focusV * 0.25, -HV - 2, HV + 2);
  const you: Sight[] = [
    [yu - 0.5, yv - 0.7, 0],
    [yu - 0.5, yv + 0.7, 0],
    [yu, yv, yh + 2.3],
  ];
  const ball: Sight[] = [[f.u, f.v, Math.min(f.h, 7)]];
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
  if (!S.camFov || dt === 0) S.camFov = want;
  else S.camFov += (want - S.camFov) * Math.min(1, dt * (want > S.camFov ? 8 : 0.8));
  const [cx, cz] = toWorld(cu, cv);
  const ahead = 20;
  const [lx, lz] = toWorld(cu + ahead * Math.cos(view.heading), cv + ahead * Math.sin(view.heading));
  const cam = arena.cam;
  cam.x = cx;
  cam.z = cz;
  cam.y = court.y + h;
  cam.lx = lx;
  cam.lz = lz;
  cam.ly = cam.y - Math.tan(view.pitch) * ahead;
  cam.fov = S.camFov;
}

/* --- For the tests ------------------------------------------------------------------------------- */

/** A peek inside: the players (null: you), the flight, who's next, and the frame */
export const volleyInside = {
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
  /** play a touch for a slot now, as the game would (the rules apply) */
  touch: (i: number, kind: Touch) => touchBy(i, kind),
  /** put the ball somewhere, in play, as if `by` had just sent it */
  place: (u: number, v: number, h: number, vu: number, vv: number, vh: number, by: number) => {
    const f = S.f!;
    Object.assign(f, { u, v, h, vu, vv, vh, t: 0, live: true, netted: false, by, kind: 'over' as Touch });
    f.gen++;
    volley.phase = 'rally';
    S.lastTeam = S.slots[by].team;
    S.poss = S.slots[by].team;
    S.touches = 1;
    S.last = by;
  },
};
