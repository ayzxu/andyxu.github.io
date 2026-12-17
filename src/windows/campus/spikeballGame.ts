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
   of a second early still counts when the ball comes into reach; your
   reach is generous (a big step to either side, from the grass to above
   your head, more in a jump); a ball that comes right to you on your
   side's first touch is played for you, softly, if you pressed nothing;
   a ring on the grass shows where every ball's coming down and whose it
   is, and you're drawn gently toward it when it's yours.

   Your mate always plays the touch that sets you up when yours is the
   next (a high soft ball a metre from the net in front of you), and
   smashes on the third. The other two read the bounce, run to where it'll
   come down, take turns and smash on the third; they don't always get
   there (they react a beat late, and a hard ball aimed away from them is
   often too far), so a decent player wins more often than not.

   The four are crowd people (crowdSim.ts) moved by fieldPlay.ts's helpers.
   When you're not playing they play each other (they sleep when you're
   far off); when you join, the one nearest you steps off to watch from
   beside the lawn and cheers your side's points, and you take their place.
   The camera, your speeds and your arms go out through arena.ts. */

import { people, SHIRTS, type Person } from './crowdSim';
import { groundAt } from './world';
import { balls, makeBall, type Ball } from './ballPhysics';
import { free, player, setMove, steer, yawTo, type Move } from './fieldPlay';
import { arena, leaveArena, setPose } from './arena';
import { sfx } from './sfx';
import { lawnCourts, SPIKE, type LawnCourt } from './lawn';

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
/** the net's springy part, out to just inside the rim; the rim's tube */
const NET_R = SPIKE.rim - 0.04;
const TUBE = 0.02;
/** how much of a ball's speed down onto the net comes back up (less in
    the pocket by the rim, which throws it out flatter instead) */
const SPRING = 0.75;
const POCKET_SPRING = 0.6;
const POCKET = 0.09;
/** how much of a ball's speed across the net lets through (and at most, m/s) */
const THROW = 0.85;
const THROW_MAX = 7.5;
/** How good the NPCs are. `smash`: how hard they hit (m/s, soft to hard). `cut`: how far they
    can turn a smash away from you (radians). `dig`: their chance of getting to a ball that's come
    off the net, as base + per × (seconds they've got to spare) − per metre they had to run beyond
    the first 0.6 m (so a ball put in the gap between them is the one that wins points). `mateDig`
    is the same for your mate, base + per × spare. `err`: how far off the
    spot an NPC's smash goes, at the least and the most (the size of the random miss, before stretch). The numbers were
    set so that a decent bot wins about two games in three, and more when it aims away from them. */
export const AI = { smash: [9.4, 12.2], cut: 1.3, dig: [0.9, 0.6, 0.35], mateDig: [0.55, 0.7], err: [0.12, 0.22] };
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
/** a press this early still counts as the ball comes in */
export const BUFFER = 0.35;
/** a first touch you didn't press for is played for you inside this */
const AUTO = 0.7;
/** a press within this of your own touch is the same press, not a second touch */
const SAME_PRESS = 0.4;
/** their reach (they run to where it'll be, so they needn't stretch), and speeds */
const NPC_REACH = 0.95;
const NPC_RUN = 5.1;
const MATE_RUN = 5.5;
/** your speeds in a game: running, sprinting, and your jump (m/s up) */
const RUN = 5.8;
const SPRINT = 7.5;
const JUMP = 5.5;
/** how far you can wander from the net, and how close to the lawn you
    need to be to join */
const ROAM = SPIKE.room + 2.5;
const JOIN = SPIKE.room + 8;
/** where the four start a point, in turns off the set's length: partners
    0 and 1 side by side, 2 and 3 across; each serves to the one opposite */
const BASE = [-0.75 * Math.PI, 0.75 * Math.PI, 0.25 * Math.PI, -0.25 * Math.PI];
/** the camera: how high, how far back from you */
/** the camera: up and back from you, and a little to your right, so you look over your shoulder at the net (straight behind, you'd hide it) */
export const CAM = { high: 3.8, back: 4.5, side: 1.1, fov: 54, fovTall: 66 };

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
  mate: '',
  them: '',
  placeYou: null as { x: number; z: number } | null,
  /** where the ball will come down and who's to play it: drawn as a ring on the grass that tightens as it comes */
  cue: null as { x: number; z: number; y: number; t: number; T: number; who: Who } | null,
  /** a short line of what to press right now, for a keyboard and for a phone */
  prompt: '',
  touchPrompt: '',
  /** a gentle pull toward your ring when it's yours (Ballgames adds it to your velocity) */
  pull: { vx: 0, vz: 0 },
  ball: null as Ball | null,
};

/** Counts the tests read: touches, points, rim hits, faults by kind */
export const spikeStats = { touches: 0, points: 0, rims: 0, nets: 0, faults: {} as Record<string, number>, log: [] as string[] };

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
  pending: null as { alt: boolean; t: number } | null,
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
  /** you're not playing and far off: the game sleeps */
  check: 0,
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
function say(text: string, tone: Tone = 'info') {
  if (!spike.on) return;
  spike.banner = { text, tone, id: ++bannerId };
  changed();
}

/** Whether you're the one in slot k (it's slot 0, while you play) */
const isYou = (k: number) => spike.on && k === 0;
const whoOf = (k: number): Who => (teamOf(k) === 1 ? 'them' : k === 0 && spike.on ? 'you' : 'mate');

/** Where slot k stands to start a point, r metres out */
function home(k: number, r: number): [number, number] {
  const a = g.base + BASE[k] + g.turn;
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
  const ball = makeBall('spike', g.cx, g.gy + 1, g.cz, false);
  ball.held = 'script';
  balls.push(ball);
  spike.ball = ball;
  newMatch(2);
  enterServe();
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
  if (teamOf(near) === 1) {
    g.npc = [g.npc[2], g.npc[3], g.npc[0], g.npc[1]];
    g.names = [g.names[2], g.names[3], g.names[0], g.names[1]];
    near -= 2;
  }
  if (near === 1) {
    g.npc = [g.npc[1], g.npc[0], g.npc[2], g.npc[3]];
    g.names = [g.names[1], g.names[0], g.names[2], g.names[3]];
  }
  g.npc.forEach((w, k) => (w.look.shirt = KIT[teamOf(k)]));
  // the starting spots turned so that yours is where you came from
  const a = Math.hypot(x - g.cx, z - g.cz) > 0.5 ? Math.atan2(z - g.cz, x - g.cx) : g.base + BASE[0];
  g.turn = wrap(a - g.base - BASE[0]);
  spike.on = true;
  spike.mate = g.names[1];
  spike.them = `${g.names[2]} & ${g.names[3]}`;
  arena.on = true;
  arena.cut = true;
  arena.racket = false;
  arena.run = RUN;
  arena.sprint = SPRINT;
  arena.jump = JUMP;
  arena.cam.fov = CAM.fov;
  g.camSet = false;
  g.you = { x, z, y: groundAt(x, z) };
  setMove(g.npc[0], 'none');
  // they serve first, to you (you're opposite their first server)
  newMatch(2);
  enterServe();
  placeCamera(0, { x, z, y: groundAt(x, z), up: 0 });
  say(`Spikeball · first to ${SPIKE_TO}`, 'info');
}

/** Leave: the one watching comes back in and the four carry on */
export function endSpike() {
  if (!spike.on) return;
  spike.on = false;
  leaveArena();
  spike.banner = null;
  spike.cue = null;
  spike.placeYou = null;
  spike.pull = { vx: 0, vz: 0 };
  spike.prompt = spike.touchPrompt = '';
  g.pending = null;
  newMatch(Math.random() < 0.5 ? 0 : 2);
  if (g.npc.length === 4) enterServe();
  changed();
}

export function rematchSpike() {
  if (!spike.on) return;
  newMatch(2);
  enterServe();
  say('New game', 'info');
}

function newMatch(server: number) {
  g.score = [0, 0];
  g.winner = -1;
  g.server = server;
  g.next = server === 2 ? [0, 3] : [2, 1];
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

/** Everyone to their spots for the next serve; the server's got the ball */
function enterServe() {
  spike.phase = 'serve';
  g.t = 0;
  g.toss = null;
  g.tossAt = null;
  g.plan = null;
  g.fly = null;
  g.side = teamOf(g.server);
  g.touches = 0;
  g.last = -1;
  g.netHits = 0;
  g.toNet = false;
  g.serveLive = false;
  g.pending = null;
  spike.cue = null;
  if (spike.on) {
    const [x, z] = home(0, startR(0));
    spike.placeYou = { x, z };
    g.you = { x, z, y: groundAt(x, z) };
    g.camSet = false;
  }
  syncScore();
  changed();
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
  if (d < 1e-6) return [g.cx + Math.cos(g.camA) * min, g.cz + Math.sin(g.camA) * min];
  const k = clamp(d, min, ROAM) / d;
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
    if (c) hit(c, f);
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
  b.wx = f.vz * 6;
  b.wz = -f.vx * 6;
}

/** What the ball touching something means: a sound, and, in a rally, the rules */
function hit(c: Exclude<Contact, null>, f: Fly) {
  const live = spike.phase === 'rally';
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
      if (!g.plan || teamOf(g.plan.k) !== g.side) replan();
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
  if (!f || spike.phase !== 'rally') return false;
  const team = teamOf(k);
  if (team !== g.side || (g.netHits === 0 && g.toNet)) return false;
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
      speed = o.aimY < -0.4 ? DINK : 7.4 + 1.8 * Math.max(0, o.aimY) + (o.jump && hb > 1.5 ? 0.8 : 0) + o.q * 0.4;
      spin = clamp(o.aimX, -1, 1) * CUT;
      err = 0.045 + 0.13 * o.stretch + 0.08 * (1 - o.q) + (speed > 8.8 ? 0.035 : 0) + (o.auto ? 0.08 : 0);
    } else {
      spin = aimAway(k, P);
      speed = Math.random() < 0.1 ? DINK : rand(AI.smash[0], AI.smash[1]);
      err = rand(AI.err[0], AI.err[1]) + o.stretch * 0.08;
    }
    launchSmash(P, speed, spin, err, posOf(k));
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
    const err = (isYou(k) ? 0.1 + 0.3 * o.stretch + (o.auto ? 0.25 : 0) : 0.12 + 0.15 * o.stretch) * (1 - 0.3 * o.q);
    launchPop(P, g.cx + ax * r, g.cz + az * r, 1.1, kind === 'set' ? 2.35 : 2.55, err);
    g.toNet = false;
    sfx('slap', P.x, P.y, P.z, o.auto ? 0.3 : 0.45);
  }
  // the arms
  const move: Move = kind === 'smash' ? (hb > 1.9 ? 'spike' : 'slap') : hb < 1.0 ? 'bump' : 'set';
  if (isYou(k)) {
    g.sinceYou = 0;
    g.pending = null;
    setPose(move === 'spike' ? 'spike' : move === 'set' ? 'set' : move === 'bump' ? 'bump' : 'slap');
    g.poseT = 0;
    g.face = Math.atan2(-(g.cx - g.you.x), -(g.cz - g.you.z));
    g.faceT = 0.45;
  } else {
    const w = g.npc[k];
    setMove(w, move);
    w.play!.face = yawTo(w.x, w.z, g.cx, g.cz);
  }
  g.plan = null;
  syncScore();
  replan();
  changed();
  return true;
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
  if (Math.random() < 0.35) return pick(cuts) + rand(-0.1, 0.1);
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
    const score = near + rand(0, 0.6);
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
 * anywhere near as well placed as your mate). Whether they'll get there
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
    const you = isYou(k);
    const [x, z] = posOf(k);
    const react = you ? 0.1 : rand(0.2, 0.36);
    const speed = you ? RUN : k === 1 && spike.on ? MATE_RUN : NPC_RUN;
    const reach = you ? 0.8 : 0.45;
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
      const m = t - react - run / speed;
      const s = m - 0.3 * Math.abs(h - 1.0);
      if (s > bs) {
        bs = s;
        bm = m;
        bi = i;
        br = run;
      }
    }
    if (bi < 0) continue;
    // you get it if you're anywhere near as well placed
    const sc = bs + (you ? 0.3 : 0);
    if (!best || sc > best.s) best = { k, i: bi, m: bm, s: sc, run: br };
  }
  if (!best) {
    return;
  }
  const { k, i, m, run } = best;
  const you = isYou(k);
  // will they get it: a pop from their partner nearly always; off the net
  // it depends on the time they've got, and on how far they had to go for
  // it (a ball put into the gap between them means a dive, and dives fail;
  // that's what makes aiming away from them pay). Your mate's a bit better.
  let p: number;
  if (g.netHits === 0 && !coming) p = m > -0.1 ? 0.985 : 0.3;
  else if (k === 1 && spike.on) p = clamp(AI.mateDig[0] + AI.mateDig[1] * m, 0.1, 0.97);
  else p = clamp(AI.dig[0] + AI.dig[1] * m - AI.dig[2] * Math.max(0, run - 0.6), 0.1, 0.94);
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
    react: you ? 0 : rand(0.18, 0.34) + (get ? 0 : 0.25),
    ox: Math.cos(ma) * miss,
    oz: Math.sin(ma) * miss,
    lunged: false,
  };
  if (spike.on) spike.cue = { x: PX[i], z: PZ[i], y: groundAt(PX[i], PZ[i]), t, T: t, who: whoOf(k) };
}

/* --- Points, the game --------------------------------------------------------------------------- */

/** Side `team` loses the rally (or, serving, misses a serve) */
function lose(team: number, why: string) {
  if (spike.phase !== 'rally') return;
  spikeStats.faults[why] = (spikeStats.faults[why] ?? 0) + 1;
  if (g.serveLive && team === teamOf(g.server)) {
    g.serveLive = false;
    if (g.faults === 0) {
      g.faults = 1;
      g.again = true;
      endRally();
      g.t = 0.6;
      if (spike.on) sfx('whistle', g.cx, g.gy + 1.5, g.cz, 0.6);
      say(`${why} · second serve`, 'info');
      return;
    }
    why = why === 'Missed the net' || why === 'Off the rim' || why === 'Rolled off the net' ? 'Double fault' : why;
  }
  pointTo(1 - team, why);
}

/** (for the tests' log: who lost it, and on which touch) */
const loserTag = () => `${g.side}/${g.last}/${g.touches}/${g.netHits}`;

function endRally() {
  spike.phase = 'point';
  g.t = 0;
  g.plan = null;
  g.pending = null;
  g.toss = null;
  spike.cue = null;
}

function pointTo(team: number, why: string) {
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
  g.t += dt;
  for (const w of g.npc) {
    w.play!.t += dt;
    // (busy playing: they don't stop to wave at you as you come by)
    w.met = true;
  }

  if (spike.on) {
    // your press waits a moment for the ball
    if (you.hit || you.alt) g.pending = { alt: you.alt, t: 0 };
    else if (g.pending && (g.pending.t += dt) > BUFFER) g.pending = null;
    g.sinceYou += dt;
  }

  switch (spike.phase) {
    case 'serve':
      stepServe(dt, you);
      break;
    case 'rally':
      stepBall(dt);
      if (g.plan) g.plan.t -= dt;
      if (spike.phase !== 'rally') break;
      if (spike.on) stepYou(you);
      if (spike.phase !== 'rally') break;
      stepPeople(dt);
      break;
    case 'point':
      stepBall(dt);
      toSpots(dt, 2.5);
      if (g.t > 1.6) {
        if (g.winner >= 0) {
          spike.phase = 'over';
          g.t = 0;
          spike.winner = g.winner === 0 ? 'us' : 'them';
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
      toSpots(dt, 1.5);
      for (const k of [0, 1, 2, 3]) {
        const w = g.npc[k];
        if (isYou(k) || teamOf(k) !== g.winner || !free(w) || w.play!.move === 'cheer') continue;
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
  // moves wind down
  for (const w of g.npc) {
    const p = w.play!;
    if ((p.move === 'slap' || p.move === 'bump' || p.move === 'set' || p.move === 'spike' || p.move === 'underhand') && p.t > 0.7) setMove(w, 'none');
    if (p.move === 'cheer' && p.t > 1.3) setMove(w, 'none');
    if (p.move === 'none' && p.pace < 0.3 && p.t > 0.2) setMove(w, 'ready');
    if (p.move === 'ready' && p.pace > 1.5) setMove(w, 'none');
  }
  if (spike.on) {
    stepWatcher(dt);
    yourArms(dt);
    placeCamera(dt, you);
    hints(you);
  }
}

/** The one watching: beside the lawn, out of the way, facing the net */
function stepWatcher(dt: number) {
  const w = g.npc[0];
  const p = w.play!;
  const a = g.base + BASE[0] + g.turn + 1.25;
  p.tx = g.cx + Math.cos(a) * (SPIKE.room + 2);
  p.tz = g.cz + Math.sin(a) * (SPIKE.room + 2);
  p.speed = 2.5;
  p.face = yawTo(w.x, w.z, g.cx, g.cz);
  steer(w, dt);
  if (p.move !== 'cheer' && p.move !== 'ready' && p.pace < 0.3) setMove(w, 'ready');
}

/** Everyone walks back toward their spots for the next serve */
function toSpots(dt: number, speed: number) {
  for (let k = 0; k < 4; k++) {
    if (isYou(k)) continue;
    const [x, z] = home(k, startR(k));
    walk(k, x, z, speed, dt, true);
  }
}

/** Slot k (not you) heads for (tx, tz), round the net, never into it */
function walk(k: number, tx: number, tz: number, speed: number, dt: number, faceNet = false) {
  const w = g.npc[k];
  const p = w.play!;
  [tx, tz] = roundNet(w.x, w.z, tx, tz);
  p.tx = tx;
  p.tz = tz;
  p.speed = speed;
  const b = spike.ball;
  p.face = faceNet || !b ? yawTo(w.x, w.z, g.cx, g.cz) : yawTo(w.x, w.z, b.x, b.z);
  steer(w, dt);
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
  // the rest to their spots
  for (let j = 0; j < 4; j++) {
    if (isYou(j) || j === k) continue;
    const [x, z] = home(j, startR(j));
    walk(j, x, z, 3.5, dt, true);
  }
  const b = spike.ball!;
  b.held = 'script';
  if (isYou(k)) {
    // you: the button to toss, again as it falls to slap it down
    arena.face = arena.yaw;
    const fx = -Math.sin(arena.yaw);
    const fz = -Math.cos(arena.yaw);
    const ground = you.y - you.up;
    if (!g.toss) {
      b.x = you.x + fx * 0.3 + fz * 0.2;
      b.z = you.z + fz * 0.3 - fx * 0.2;
      b.y = ground + 0.95;
      if (g.t > 0.3 && (g.pending || g.t > 15)) {
        g.pending = null;
        g.toss = { h: 1.0, vh: 3.4, t: 0 };
        g.tossAt = [you.x, you.z];
        setPose('toss');
        g.poseT = 0;
      }
      return;
    }
    const toss = g.toss;
    toss.t += dt;
    toss.vh -= G * dt;
    toss.h += toss.vh * dt;
    b.x = you.x + fx * 0.35;
    b.z = you.z + fz * 0.35;
    b.y = ground + toss.h;
    if (g.pending && toss.t > 0.12) {
      g.pending = null;
      serve(0, serveQuality(toss), you.aimX, you.aimY);
      return;
    }
    if (toss.h < 0.35) {
      // let it drop: pick it up and go again
      g.toss = null;
      g.tossAt = null;
      setPose('none');
    }
    return;
  }
  // one of them: to the spot, toss it, slap it down as it falls
  const w = g.npc[k];
  const [hx, hz] = home(k, SERVE_R);
  walk(k, hx, hz, 3.5, dt, true);
  const fx = Math.sin(w.yaw);
  const fz = Math.cos(w.yaw);
  if (!g.toss) {
    b.x = w.x + fx * 0.3 - fz * 0.2;
    b.z = w.z + fz * 0.3 + fx * 0.2;
    b.y = w.y + 0.95;
    const ready = Math.hypot(w.x - hx, w.z - hz) < 0.3 && w.play!.pace < 0.4;
    if ((ready && g.t > (g.again ? 0.9 : 1.6)) || g.t > 6) {
      g.toss = { h: 1.0, vh: 3.4, t: 0 };
      setMove(w, 'underhand');
    }
    return;
  }
  const toss = g.toss;
  toss.t += dt;
  toss.vh -= G * dt;
  toss.h += toss.vh * dt;
  b.x = w.x + fx * 0.35;
  b.z = w.z + fz * 0.35;
  b.y = w.y + toss.h;
  if (toss.vh < -1.4) serve(k, rand(0.55, 1), rand(-0.6, 0.6), rand(-0.5, 0.6));
}

/** Slot k slaps the serve down onto the net toward the one opposite */
function serve(k: number, q: number, aimX: number, aimY: number) {
  const b = spike.ball!;
  const P = { x: b.x, y: b.y, z: b.z };
  const speed = SERVE[0] + (SERVE[1] - SERVE[0]) * q + 0.5 * clamp(aimY, -1, 1);
  const err = 0.05 + (1 - q) * 0.3;
  launchSmash(P, speed, clamp(aimX, -1, 1) * 0.45, err, posOf(k));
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
  spikeStats.touches++;
  sfx('slap', P.x, P.y, P.z, 0.8 + q * 0.5);
  if (isYou(k)) {
    setPose('slap');
    g.poseT = 0;
    g.sinceYou = 0;
  } else setMove(g.npc[k], 'slap');
  syncScore();
  replan();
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

/** Your touch, if it's yours to play: the button pressed (or pressed a
    moment ago) with the ball in reach; or, pressing nothing, a first touch
    that comes right to you is played for you, softly */
function stepYou(you: LawnYou) {
  const f = g.fly;
  if (!f || g.side !== 0 || (g.netHits === 0 && g.toNet)) return;
  const r = inReach(you, f);
  if (!r) return;
  const pd = g.pending;
  if (pd) {
    // the press that played your last touch doesn't play another
    if (g.last === 0 && g.sinceYou < SAME_PRESS) {
      g.pending = null;
      return;
    }
    const q = 1 - 0.5 * clamp(pd.t / BUFFER, 0, 1);
    const stretch = clamp((r.d - 0.5) / (REACH - 0.5), 0, 1);
    const nearNet = Math.hypot(f.x - g.cx, f.z - g.cz) < 0.85 && r.hb > 0.7 && r.hb < 1.8;
    const kind = pd.alt || g.touches >= 2 || nearNet ? 'smash' : 'pop';
    touch(0, kind, { stretch, q, aimX: you.aimX, aimY: you.aimY, jump: you.airborne, auto: false });
    g.pending = null;
    return;
  }
  // played for you: a first touch, right to you, that's yours
  if (g.touches === 0 && g.last !== 0 && r.d < AUTO && r.hb > 0.2 && r.hb < 1.8 && g.plan?.k === 0) {
    touch(0, 'pop', { stretch: 0, q: 0.3, aimX: 0, aimY: 0, jump: false, auto: true });
  }
}

/** Your arms back down after a touch; facing the net a moment after one */
function yourArms(dt: number) {
  g.poseT += dt;
  if (g.faceT > 0) {
    g.faceT -= dt;
    arena.face = g.face;
  } else if (spike.phase !== 'serve') arena.face = null;
  if (arena.pose !== 'none' && arena.pose !== 'toss' && g.poseT > 0.55) setPose('none');
  if (arena.pose === 'toss' && !g.toss && g.poseT > 0.3) setPose('none');
}

/** The camera: behind you on the line from the net through you, up high,
    looking between the net and the ball (eased round as you go round) */
function placeCamera(dt: number, you: { x: number; z: number; y: number; up: number }) {
  const want = Math.atan2(you.z - g.cz, you.x - g.cx);
  if (!g.camSet || dt === 0) {
    g.camA = want;
    g.camSet = true;
  } else {
    const d = wrap(want - g.camA);
    g.camA = wrap(g.camA + clamp(d * Math.min(1, dt * 3), -2.4 * dt, 2.4 * dt));
  }
  const nx = Math.cos(g.camA);
  const nz = Math.sin(g.camA);
  const c = arena.cam;
  c.x = you.x + nx * CAM.back - nz * CAM.side;
  c.z = you.z + nz * CAM.back + nx * CAM.side;
  c.y = you.y - you.up + CAM.high;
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
    const k = Math.min(1, dt * 3);
    g.lx += (lx - g.lx) * k;
    g.ly += (ly - g.ly) * k;
    g.lz += (lz - g.lz) * k;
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
    p = g.toss ? 'F as it falls to serve' : 'F to toss, F again to serve';
    tp = g.toss ? 'Hit as it falls' : 'Hit to toss, Hit again to serve';
  } else if (ph === 'serve') {
    p = 'Get ready: their serve';
    tp = p;
  } else if (ph === 'rally') {
    const mine = g.side === 0 && !(g.netHits === 0 && g.toNet) && g.plan?.k === 0;
    if (mine) {
      const f = g.fly;
      const nearNet = !!f && Math.hypot(f.x - g.cx, f.z - g.cz) < 0.85 && f.y - g.you.y > 0.7;
      if (g.touches >= 2 || nearNet) {
        p = 'F to smash it onto the net';
        tp = 'Smash it onto the net';
      } else {
        p = 'F to pop it to your mate · Q to smash';
        tp = 'Hit to pop it to your mate';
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
  // the ring that's yours: drawn gently toward it
  const cue = spike.cue;
  if (cue) cue.t = Math.max(0, g.plan ? g.plan.t : 0);
  spike.pull.vx = spike.pull.vz = 0;
  if (cue && cue.who === 'you' && ph === 'rally') {
    const dx = cue.x - you.x;
    const dz = cue.z - you.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.15 && d < 3) {
      const s = Math.min(1.5, d * 1.5);
      spike.pull.vx = (dx / d) * s;
      spike.pull.vz = (dz / d) * s;
    }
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
    if (isYou(k)) continue;
    const w = g.npc[k];
    if (plan && plan.k === k) {
      // going for it
      if (plan.react > 0) {
        plan.react -= dt;
        walk(k, w.x, w.z, 0, dt);
      } else walk(k, plan.x + plan.ox, plan.z + plan.oz, k === 1 && spike.on ? MATE_RUN : NPC_RUN, dt);
      const hb = f.y - w.y;
      const d = Math.hypot(f.x - w.x, f.z - w.z);
      if (plan.get) {
        if (d <= NPC_REACH && hb > 0.08 && hb < 2.4 && (plan.t <= 0.02 || (d < 0.4 && hb < plan.h + 0.3)) && offNet(f) && free(w)) npcTouch(k, d);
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
    if (spike.on && k === 1 && plan?.k === 0 && g.side === 0 && !coming && g.last !== 1 && g.touches < 3 && f.vy < 0 && free(w)) {
      const hb = f.y - w.y;
      const d = Math.hypot(f.x - w.x, f.z - w.z);
      if (d < NPC_REACH && hb > 0.1 && hb < 0.8 && Math.hypot(f.x - g.you.x, f.z - g.you.z) > 1.6) npcTouch(k, d);
    }
  }
}

/** One of them plays the ball: what touch it should be */
function npcTouch(k: number, d: number) {
  const f = g.fly!;
  const stretch = clamp((d - 0.4) / (NPC_REACH - 0.4), 0, 1);
  const o: Touch = { stretch, q: 0.8, aimX: 0, aimY: 0, jump: false, auto: false };
  const hb = f.y - g.npc[k].y;
  const nearNet = Math.hypot(f.x - g.cx, f.z - g.cz) < 0.9 && hb > 0.7 && hb < 1.6;
  let kind: 'pop' | 'set' | 'smash';
  if (g.touches >= 2) kind = 'smash';
  else if (spike.on && k === 1) kind = 'set';
  // (your mate: sets you up, yours being the next touch, and smashes the third)
  else if (g.touches === 0) kind = nearNet && Math.random() < 0.6 ? 'smash' : 'pop';
  else kind = Math.random() < (nearNet ? 0.8 : 0.5) ? 'smash' : 'pop';
  touch(k, kind, o);
}

/* --- For the tests ------------------------------------------------------------------------------- */

/** For the tests only, to check the rules one at a time: the game's insides (the ball in flight,
    whose side it is, the touches and who made the last), and a touch played by slot k as it would
    be in a rally (slot 0 is you while you play, 1 your mate, 2 and 3 the two across). Nothing in
    the game uses it. */
export const spikeTesting = {
  state: () => g,
  touch: (k: number, kind: 'pop' | 'set' | 'smash') => touch(k, kind, { stretch: 0, q: 1, aimX: 0, aimY: 0, jump: false, auto: false }),
};
