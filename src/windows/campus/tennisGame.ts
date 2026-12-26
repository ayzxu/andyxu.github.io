/* tennisGame — arcade singles on one of the campus courts, first to 3
   games, against a player who reads the ball and makes you run.

   The buttons are the ones tennis games have taught everyone: Hit (Space,
   F or a click) is a topspin drive, Slice (Q or a right click) floats low
   and skids, Lob (E) goes up over them; a slice aimed short is a drop
   shot, and Hit and Slice together a flat drive. Press early, as the ball's
   on its way, and the shot charges while you wait for it. As in Mario
   Tennis, charging slows you to a shuffle, so get to the ball first and
   then charge; Shift drops the charge and lets you run again. A charged shot is harder and truer, and fills
   your power meter. Full, Hit and Slice together hit a comet: a shot so
   heavy that getting a racket on it knocks them back. The direction you're
   holding when you hit aims it: left and right, deep and short. Press
   nothing and a ball that comes right to you is still put back, just
   softly. Serve with Hit to toss and Hit again at the top of the toss:
   before the toss you can shuffle along the baseline on your half, and
   once it's up your feet are set and the keys aim.

   The ball here is the game's own (gravity, spin, bounces off the court and
   the net), drawn by Ballgames.tsx as one of the balls; the opponent is a
   crowd person moved by fieldPlay.ts's helpers; the camera, your speed and
   your arms go out through arena.ts. Whoever was rallying on the court
   watches from beside it. Or it's somebody else on campus at the other end
   (tennisNet.ts).

   The courts stand in fenced banks (venues.ts ENCLOSURES): the ball
   bounces off the chain-link (and the next court's net) instead of flying
   through, the opponent stays inside, and the camera stays inside too,
   framed so you can always see your feet, the ball coming at you and the
   far baseline, whatever shape the screen is. */

import { knockPerson, people, SHIRTS, type Person } from './crowdSim';
import { floorAt, PITCHES } from './world';
import { ENCLOSURES } from './venues';
import { pitchLocal, pitchWorld, type Pitch } from './pitches';
import { balls, flyBall, gripFlat, makeBall, quirk, rollBall, spinAlong, stillBall, turnBall, type Ball } from './ballPhysics';
import { SWING_LEAD as NPC_SWING, SWING_OVER, benched, cheerBench, free, player, setMove, startSwing, steer, unbench, yawTo } from './fieldPlay';
import { arena, leaveArena, setPose, touchYou, type ArenaPose } from './arena';
import { beatHard, isHard } from './hardMode';
import { claimArea, releaseArea } from './keepOff';
import { rackets, strikeWeight, touch, untouch } from './contact';
import { sfx } from './sfx';
import { within } from './duelProtocol';
import type { Net as Others } from './together';

export const GAMES = 3;
export const JOIN_RANGE_TENNIS = 12;

export type Shot = 'topspin' | 'slice' | 'flat' | 'lob' | 'drop' | 'comet' | 'smash' | 'serve';
type Side = 'you' | 'them';

/** You, as the game sees you */
export type TennisYou = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** Hit, Slice and Lob just pressed; the aim held (−1…1: right, and deep) */
  f: boolean;
  q: boolean;
  lob?: boolean;
  /** drop the shot that's charging, to run again */
  cancel?: boolean;
  aimX: number;
  aimY: number;
};

/** Slice and Lob pressed, from the keys or a button (Hit is the throw button) */
export const tennisInput = { q: false, lob: false, cancel: false };

/* --- The court, in its own frame: u toward their end, v to your right --------------------- */

const NET_MID = 0.914;
const NET_POST = 1.07;
const HALF_W = 4.115;
/** half the court's width with the doubles alleys: the outer lines */
const DOUBLES = 10.97 / 2;
const SERVICE = 6.4;
const R = 0.05;
/** how hard spin bends the flight, m/s² per unit */
const SPIN_PULL = 5.5;
const REACH = 1.55;

/** The fenced box round the court, in its frame: from your back fence (u0)
    to theirs (u1), from your left (v0) to your right (v1), and how high */
export type CourtBox = { u0: number; u1: number; v0: number; v1: number; high: number };
/** A net in the court's frame: where it crosses, its middle across */
type Net = { u: number; v: number; half: number };

/** The lines are drawn regulation size (Sports.tsx): the baseline's here,
    whatever the map's rectangle measured */
const BASELINE = 23.77 / 2;

const court = {
  c: null as Pitch | null,
  end: 1 as 1 | -1,
  L: BASELINE,
  floor: 0,
  box: { u0: -BASELINE - 5.5, u1: BASELINE + 5.5, v0: -7.2, v1: 7.2, high: 3.05 } as CourtBox,
  nets: [] as Net[],
};

function toWorld(u: number, v: number): [number, number] {
  return pitchWorld(court.c!, u * court.end, v * court.end);
}
/** A point in the court's frame (u toward their end, v to your right), in the world */
export const tennisToWorld = (u: number, v: number) => toWorld(u, v);
function toLocal(x: number, z: number): [number, number] {
  const [u, v] = pitchLocal(court.c!, x, z);
  return [u * court.end, v * court.end];
}
const netAt = (v: number) => NET_MID + (NET_POST - NET_MID) * Math.min(1, Math.abs(v) / (HALF_W + 0.9));

/** The fence round a court and the nets inside it, in the court's frame
    with you at the −u end (court.end): the enclosure it stands in, or the
    surface round it if it has none */
export function courtBox(c: Pitch, end: 1 | -1): { box: CourtBox; nets: Net[] } {
  const local = (x: number, z: number): [number, number] => {
    const [u, v] = pitchLocal(c, x, z);
    return [u * end, v * end];
  };
  const e = ENCLOSURES.find((q) => {
    const [u, v] = pitchLocal(q, c.x, c.z);
    return Math.abs(u) < q.hu && Math.abs(v) < q.hv;
  });
  let box: CourtBox = { u0: -(c.len / 2 + c.run[0]), u1: c.len / 2 + c.run[0], v0: -(c.wid / 2 + c.run[1]), v1: c.wid / 2 + c.run[1], high: 3.05 };
  const nets: Net[] = [{ u: 0, v: 0, half: c.wid / 2 + 0.9 }];
  if (e) {
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const su of [-1, 1])
      for (const sv of [-1, 1]) {
        const [x, z] = pitchWorld(e, su * e.hu, sv * e.hv);
        const [u, v] = local(x, z);
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
    box = { u0, u1, v0, v1, high: e.high };
    // the other courts in the bank, side by side: their nets are in the way too
    for (const o of PITCHES) {
      if (o === c || o.kind !== 'tennis') continue;
      const [u, v] = local(o.x, o.z);
      if (u > u0 && u < u1 && v > v0 && v < v1 && Math.abs(o.ux * c.ux + o.uz * c.uz) > 0.99) nets.push({ u, v, half: o.wid / 2 + 0.9 });
    }
  }
  return { box, nets };
}

/* --- The game ---------------------------------------------------------------------------- */

type Flight = {
  /** in the court's frame: u, v, height above the court; and velocities */
  u: number;
  v: number;
  h: number;
  vu: number;
  vv: number;
  vh: number;
  spin: number;
  shot: Shot;
  by: Side;
  charge: number;
  bounces: number;
  /** a serve, and which box it has to land in (the sign of v) */
  serve: boolean;
  box: number;
};

/** A shot asked for and charging: which, for how long; Hit and Slice
    pressed together (within a beat) make it flat */
type Pending = { shot: 'topspin' | 'slice' | 'lob'; t: number; flat: boolean };

type Tennis = {
  on: boolean;
  opp: Person | null;
  name: string;
  ball: Ball | null;
  phase: 'intro' | 'serve' | 'rally' | 'point' | 'over';
  t: number;
  server: Side;
  faults: number;
  points: { you: number; them: number };
  games: { you: number; them: number };
  flight: Flight | null;
  /** the toss: going up, and how long */
  toss: { t: number; h: number; vh: number } | null;
  /** where you tossed it from (court frame): your feet stay there */
  tossAt: [number, number] | null;
  /** your shot asked for, charging */
  pending: Pending | null;
  charge: number;
  power: { you: number; them: number };
  /** the opponent's plan: where to meet the ball, and with what */
  plan: { u: number; v: number; at: number; shot: Shot; charge: number } | null;
  swing: number;
  /** where the ball's going to land (for the marker) */
  landing: { u: number; v: number } | null;
  /** a knock you took from a comet */
  shoved: { vx: number; vz: number } | null;
  /** where you're put for the next point (Ballgames moves you) */
  placeYou: { x: number; z: number } | null;
  /** the camera's field of view, eased (0: not yet set) */
  camFov: number;
  /** the last shot's hitter and kind, for the trail */
  lastShot: Shot | null;
  banner: { text: string; tone: 'good' | 'bad' | 'info' | 'big'; id: number } | null;
  winner: Side | null;
  /** whoever's across the net knows what they're doing (hardMode.ts), and that's you having beaten them (for the first time?) */
  hard: boolean;
  beat: 'first' | 'again' | null;
  /** with somebody else at the other end (tennisNet.ts) */
  together: boolean;
  version: number;
};

export const tennis: Tennis = {
  on: false,
  opp: null,
  name: '',
  ball: null,
  phase: 'intro',
  t: 0,
  server: 'you',
  faults: 0,
  points: { you: 0, them: 0 },
  games: { you: 0, them: 0 },
  flight: null,
  toss: null,
  tossAt: null,
  pending: null,
  charge: 0,
  power: { you: 0, them: 0 },
  plan: null,
  swing: 9,
  landing: null,
  shoved: null,
  placeYou: null,
  camFov: 0,
  lastShot: null,
  banner: null,
  winner: null,
  hard: false,
  beat: null,
  together: false,
  version: 0,
};

const listeners = new Set<() => void>();
export function subscribeTennis(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
export const tennisVersion = () => tennis.version;
function changed() {
  tennis.version++;
  listeners.forEach((f) => f());
}
let bannerId = 0;
function say(text: string, tone: 'good' | 'bad' | 'info' | 'big' = 'info') {
  tennis.banner = { text, tone, id: ++bannerId };
  changed();
}
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const NAMES = ['Ines', 'Bram', 'Yuki', 'Tomas', 'Freya', 'Arjun', 'Leila', 'Otto', 'Mira', 'Caspar', 'Noor', 'Felix'];

/* --- Score ------------------------------------------------------------------------------- */

const CALL = ['Love', '15', '30', '40'];
/** The score as a line: "30–15", "Deuce", "Advantage you" */
export function pointsText(): string {
  const { you, them } = tennis.points;
  if (you >= 3 && them >= 3) {
    if (you === them) return 'Deuce';
    return you > them ? 'Advantage you' : `Advantage ${tennis.name}`;
  }
  // the server's score first
  const a = tennis.server === 'you' ? you : them;
  const b = tennis.server === 'you' ? them : you;
  if (a === b && a > 0) return `${CALL[a]}-all`;
  return `${CALL[Math.min(a, 3)]}–${CALL[Math.min(b, 3)]}`;
}

/* --- Starting and stopping ------------------------------------------------------------------- */

export function tennisCourtNear(x: number, z: number): Pitch | null {
  let best: Pitch | null = null;
  let bd = JOIN_RANGE_TENNIS;
  for (const c of PITCHES) {
    if (c.kind !== 'tennis') continue;
    const [u, v] = pitchLocal(c, x, z);
    const d = Math.max(0, Math.abs(u) - c.len / 2, Math.abs(v) - c.wid / 2);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

export function startTennis(c: Pitch, x: number, z: number) {
  if (tennis.on) endTennis();
  court.c = c;
  court.L = BASELINE;
  // your end: the one you're nearer
  const [u] = pitchLocal(c, x, z);
  court.end = u <= 0 ? 1 : -1;
  court.floor = floorAt(c.x, c.z).y;
  Object.assign(court, courtBox(c, court.end));
  benched.add(c);
  const [ox, oz] = toWorld(court.L + 1, 0);
  const opp = player(ox, oz, 0);
  rackets.add(opp);
  opp.look.shirt = SHIRTS.indexOf('#f1efe9');
  opp.look.shorts = true;
  opp.look.sleeves = false;
  opp.look.pack = -1;
  if (opp.look.style === 3) opp.look.style = 0;
  const ball = makeBall('tennis', ox, court.floor + 1, oz, false);
  ball.r = R;
  ball.held = 'script';
  balls.push(ball);
  Object.assign(tennis, {
    on: true,
    opp,
    name: NAMES[Math.floor(Math.random() * NAMES.length)],
    ball,
    server: 'you' as Side,
    faults: 0,
    points: { you: 0, them: 0 },
    games: { you: 0, them: 0 },
    power: { you: 0, them: 0 },
    winner: null,
    flight: null,
    toss: null,
    tossAt: null,
    pending: null,
    plan: null,
    landing: null,
    camFov: 0,
    together: false,
  });
  // the court and its run-off, while you play: everyone else keeps off
  // (the rally there waits just past it, fieldPlay.ts stepRallyBench)
  claimArea('tennis', { x: c.x, z: c.z, ux: c.ux, uz: c.uz, hu: c.len / 2 + c.run[0], hv: c.wid / 2 + c.run[1] }, () => [tennis.opp]);
  arena.on = true;
  // straight to the court's camera, not eased there through whatever's between
  arena.cut = true;
  arena.racket = true;
  arena.run = RUN;
  arena.sprint = SPRINT;
  arena.jump = 5;
  arena.cam.fov = 50;
  const [fx, fz] = toWorld(1, 0);
  const [bx, bz] = toWorld(-1, 0);
  arena.yaw = Math.atan2(-(fx - bx), -(fz - bz));
  asked();
  enter('intro');
  const [yu, yv] = toLocal(x, z);
  placeCamera(yu, yv, 0);
  say(`Tennis · first to ${GAMES} games`, 'big');
}

/** How good they are, as you've asked for it */
function asked() {
  tennis.hard = isHard('tennis');
  tennis.beat = null;
}

export function endTennis() {
  if (!tennis.on) return;
  const w = tennis.opp;
  if (w) {
    const i = people.indexOf(w);
    if (i >= 0) people.splice(i, 1);
    rackets.delete(w);
    untouch(w);
  }
  const b = tennis.ball;
  if (b) {
    const i = balls.indexOf(b);
    if (i >= 0) balls.splice(i, 1);
  }
  if (court.c) unbench(court.c);
  releaseArea('tennis');
  leaveArena();
  tennis.on = false;
  tennis.opp = null;
  tennis.ball = null;
  tennis.flight = null;
  tennis.banner = null;
  tennis.together = false;
  net = null;
  changed();
}

export function rematchTennis() {
  if (!tennis.on || net) return;
  Object.assign(tennis, { points: { you: 0, them: 0 }, games: { you: 0, them: 0 }, power: { you: 0, them: 0 }, server: 'you', winner: null, faults: 0 });
  asked();
  enter('serve');
  say('New match', 'big');
}

function enter(phase: Tennis['phase']) {
  tennis.phase = phase;
  tennis.t = 0;
  serving = null;
  swingFor = null;
  if (phase === 'serve' || phase === 'intro') {
    // you to your spot: on your mark to serve, or across from the server to receive
    const side = serveSide();
    const [x, z] = toWorld(-court.L - 0.5, tennis.server === 'you' ? side * 1.3 : side * 2.4);
    tennis.placeYou = { x, z };
    tennis.flight = null;
    tennis.toss = null;
    tennis.tossAt = null;
    tennis.pending = null;
    tennis.plan = null;
    tennis.landing = null;
    tennis.charge = 0;
  }
  changed();
}

/** Which side the server stands: right of the centre mark on even points */
const serveSide = () => ((tennis.points.you + tennis.points.them) % 2 === 0 ? 1 : -1);

/** The box a serve has to land in, across the court from where the score
    says the server stands (the sign of v): never wherever they wandered to.
    (The server's right is +v for you, −v for them.) */
export const serveBox = () => (tennis.server === 'you' ? -serveSide() : serveSide());

/**
 * Where you're allowed to be, as the game sees it: never over the net (it's
 * their half), and when you're serving, behind the baseline on the half the
 * score puts you on, between the centre mark and the sideline, as the rules
 * have it; with the ball tossed, your feet set. A position (world x, z) to
 * move you back to, or null if you're fine where you are.
 */
export function tennisKeep(x: number, z: number): [number, number] | null {
  if (!tennis.on || !court.c) return null;
  const [u, v] = toLocal(x, z);
  let ku = Math.min(u, -0.5);
  let kv = v;
  if (tennis.phase === 'serve' && tennis.server === 'you') {
    const side = serveSide();
    ku = clamp(ku, -court.L - 3, -court.L - 0.15);
    kv = side > 0 ? clamp(kv, 0.2, HALF_W) : clamp(kv, -HALF_W, -0.2);
    if (tennis.toss && tennis.tossAt) [ku, kv] = tennis.tossAt;
  }
  if (Math.abs(ku - u) < 1e-6 && Math.abs(kv - v) < 1e-6) return null;
  return toWorld(ku, kv);
}

/* --- One frame --------------------------------------------------------------------------- */

/** The most time one step of the game moves on: a stalled tab or a slow
    frame doesn't leap the ball through a racket, a net or the fence */
const MAX_STEP = 0.05;

export function stepTennis(dt: number, you: TennisYou) {
  if (!tennis.on || !(dt > 0)) return;
  dt = Math.min(dt, MAX_STEP);
  const w = tennis.opp!;
  if (!people.includes(w)) {
    endTennis();
    return;
  }
  tennis.t += dt;
  tennis.swing += dt;
  w.play!.t += dt;
  const [yu, yv] = toLocal(you.x, you.z);
  if (yu < -court.L - 30 || Math.abs(yv) > 40 || yu > court.L + 30) {
    endTennis();
    return;
  }
  placeCamera(yu, yv, dt);

  // a stroke played out is over: the arms come back down (it used to be
  // held at the end of its follow-through till the next one)
  if ((arena.pose === 'forehand' || arena.pose === 'backhand' || arena.pose === 'serve') && arena.poseT > STROKE_OVER && !swingFor && !serving) setPose('none');

  // your speed: charging a shot slows you to a shuffle (over a moment, so a
  // press just as the ball arrives costs nothing), and there's no sprinting
  // with a shot wound up; drop the charge to run again
  if (you.cancel && tennis.pending) dropCharge();
  yourAim.x = you.aimX;
  yourAim.y = you.aimY;
  yourAim.u = yu;
  yourAim.v = yv;
  const slow = tennis.pending ? clamp(tennis.pending.t / CHARGE_SLOWING, 0, 1) : 0;
  arena.run = RUN + (CHARGE_RUN - RUN) * slow;
  arena.sprint = SPRINT + (CHARGE_RUN - SPRINT) * slow;

  switch (tennis.phase) {
    case 'intro':
      oppTo(court.L + 0.6, 0, 4, dt);
      holdBallAt(w);
      if (tennis.t > 2) enter('serve');
      break;
    case 'serve':
      stepServe(dt, you);
      break;
    case 'rally':
      stepFlight(real() ? flightTime(dt) : dt);
      if (tennis.phase !== 'rally') break;
      stepYou(dt, you, yu, yv);
      if (real()) {
        stepThem(dt);
        reachForIt();
      } else stepOpp(dt, yu, yv);
      break;
    case 'point':
      oppTo(court.L + 0.6, 0, 3, dt);
      if (tennis.flight) stepFlight(dt, true);
      if (tennis.t > 1.8) {
        if (tennis.winner) {
          tennis.phase = 'over';
          tennis.t = 0;
          if (tennis.hard && tennis.winner === 'you') tennis.beat = beatHard('tennis') ? 'first' : 'again';
          sfx('buzzer', you.x, you.y + 2, you.z);
          sfx('cheer', you.x, you.y + 2, you.z, 1.4);
          cheerBench(court.c!, 1);
          say(tennis.winner === 'you' ? 'Game, set, match: you!' : `${tennis.name} takes the match`, tennis.winner === 'you' ? 'big' : 'bad');
        } else enter('serve');
      }
      break;
    case 'over':
      oppTo(court.L + 0.6, 0, 2, dt);
      // (the last ball bounces on till it's done: it used to stop where it was, in the air or not)
      if (tennis.flight) stepFlight(dt, true);
      if (tennis.winner === 'them' && !real() && w.play!.move !== 'cheer' && Math.random() < dt * 0.5 && free(w)) {
        setMove(w, 'cheer');
        w.vy = 2.5;
        w.hop = 0.01;
      }
      break;
  }
  stepSpin(dt);
  // (put right, a little at a time, where word of it had it somewhere else)
  const b = tennis.ball;
  if (b?.shift) {
    const k = Math.exp(-14 * dt);
    b.shift = Math.hypot(...b.shift) < 0.01 ? undefined : [b.shift[0] * k, b.shift[1] * k, b.shift[2] * k];
  }
  // your racket through a serve you've just hit (a rally's shots: stepYou)
  if (tennis.phase !== 'rally' && yourHit.t < 0.25) {
    yourHit.t += dt;
    touchYou(yourHit.x, yourHit.y, yourHit.z, strikeWeight(yourHit.t), true);
  }
  // through the ball they've just hit
  if (oppHit.t < 0.25) {
    oppHit.t += dt;
    touch(w, 'racket', oppHit.x, oppHit.y, oppHit.z, R, -1, strikeWeight(oppHit.t));
  }
  if (w.play!.move === 'swing' && w.play!.t > SWING_OVER) setMove(w, 'none');
  if (w.play!.move === 'serve' && w.play!.t > 1.2) setMove(w, 'none');
  if (w.play!.move === 'cheer' && w.play!.t > 1.3) setMove(w, 'ready');
  if (w.play!.move === 'none' && w.play!.pace < 0.3) setMove(w, 'ready');
  if (real()) tellThem(dt, you, yu, yv);
}

/** The camera: how high over the court, how far behind you it'd like to be */
export const CAM = { high: 4.6, back: 5.6, minFov: 46, maxFov: 82, maxFovTall: 88 };
const DEG = Math.PI / 180;

/** A point the camera should show, in the court's frame (and its height) */
type Sight = [u: number, v: number, y: number];

/**
 * How tall a view (vertical field of view, degrees) shows every one of
 * `sights` from (cu, cv, h) aimed along `heading` (radians off +u, toward +v)
 * and pitched `pitch` down, on a screen `aspect` wide for its height.
 */
export function fovFor(sights: Sight[], cu: number, cv: number, h: number, heading: number, pitch: number, aspect: number): number {
  let need = 0;
  const ch = Math.cos(heading);
  const sh = Math.sin(heading);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  for (const [u, v, y] of sights) {
    const du = u - cu;
    const dv = v - cv;
    const dy = y - h;
    const fwd = du * ch + dv * sh;
    const lat = -du * sh + dv * ch;
    // into the camera's own frame: depth along its view, and up
    const depth = fwd * cp - dy * sp;
    const up = fwd * sp + dy * cp;
    if (depth < 0.3) return 180;
    need = Math.max(need, Math.abs(up) / depth, Math.abs(lat) / depth / aspect);
  }
  return (2 * Math.atan(need * 1.12)) / DEG;
}

/**
 * Behind you and above, inside the fence, aimed and opened up so the frame
 * holds you, the ball when it's on its way to you and where it'll land,
 * and them at the far end; and the whole court's width too, if the screen
 * is wide enough for it (on a phone held upright it follows the play).
 */
function placeCamera(yu: number, yv: number, dt: number) {
  const b = tennis.ball!;
  const w = tennis.opp!;
  const [bu, bv] = toLocal(b.x, b.z);
  const bh = b.y - court.floor;
  const [wu, wv] = toLocal(w.x, w.z);
  const f = tennis.flight;
  const coming = !!f && f.by === 'them' && tennis.phase === 'rally';
  const land = coming && f.bounces === 0 ? tennis.landing : null;
  const box = court.box;
  // inside the back fence; with you right up against it, just over it and
  // higher (outside it's clear: the pool round each bank, venues.ts)
  let cu = clamp(yu - CAM.back, box.u0 + 0.5, -court.L - 2);
  if (yu - cu < 1.4) cu = yu - 1.4;
  const h = CAM.high + Math.max(0, 2.4 - (yu - cu)) * 1.6;
  const aspect = arena.aspect > 0 ? arena.aspect : 1.6;
  const narrow = aspect < 1;
  const focusV = land ? land.v : bv;
  // (on a narrow screen it stays nearer behind you: you're what's widest in it)
  // (and close behind you, with no room back there, right behind you)
  const behind = clamp((yu - cu - 1.4) / (CAM.back - 1.4), 0, 1);
  const cv = clamp(yv + ((narrow ? yv * 0.8 + focusV * 0.15 : yv * 0.6 + focusV * 0.25) - yv) * behind, box.v0 + 0.5, box.v1 - 0.5);
  // what has to be in the frame, most important first: you, the ball on
  // its way to you, where it'll land, them
  // (with room round you to move before the camera's caught up)
  const you: Sight[] = [
    [yu - 0.6, yv - 0.8, 0],
    [yu - 0.6, yv + 0.8, 0],
    [yu, yv, 2.2],
  ];
  if (coming && bu > cu + 1) you.push([bu, bv, 0], [bu, bv, Math.min(bh, 4.5)]);
  else if (bu > yu) you.push([bu, bv, Math.min(bh, 4.5)]);
  const landing: Sight[] = land ? [[land.u, land.v, 0]] : [];
  const them: Sight[] = [
    [Math.max(court.L + 0.5, wu), wv, 2.6],
    [Math.max(court.L + 0.5, wu), wv, 0],
  ];
  // and, if it fits, both doubles sidelines at the net and at the far baseline
  const nice: Sight[] = [
    [0, -DOUBLES - 0.3, 0],
    [0, DOUBLES + 0.3, 0],
    [court.L, -DOUBLES, 0],
    [court.L, DOUBLES, 0],
  ];
  const aim = (sights: Sight[]) => {
    // aimed at the middle of them: across, then up and down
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
    // (into what's clear of the title bar: that much smaller, and lower)
    const fov = (2 * Math.atan(Math.tan((fovFor(sights, cu, cv, h, heading, pitch, aspect) * DEG) / 2) / (1 - arena.covered))) / DEG;
    return { heading, pitch, fov };
  };
  // as much as fits, dropping the least important till it does
  const maxFov = narrow ? CAM.maxFovTall : CAM.maxFov;
  const tries = [[...you, ...landing, ...them, ...nice], [...you, ...landing, ...them], [...you, ...landing], you];
  let view = aim(tries[0]);
  for (let i = 1; i < tries.length && view.fov > maxFov; i++) view = aim(tries[i]);
  const want = clamp(view.fov, CAM.minFov, maxFov);
  // opens at once, closes slowly: no breathing with every bounce
  if (!tennis.camFov || dt === 0) tennis.camFov = want;
  else tennis.camFov += (want - tennis.camFov) * Math.min(1, dt * (want > tennis.camFov ? 8 : 0.8));
  const [cx, cz] = toWorld(cu, cv);
  const ahead = 20;
  const [lx, lz] = toWorld(cu + ahead * Math.cos(view.heading), cv + ahead * Math.sin(view.heading));
  const c = arena.cam;
  c.x = cx;
  c.z = cz;
  c.y = court.floor + h;
  c.lx = lx;
  c.lz = lz;
  c.ly = c.y - Math.tan(view.pitch - Math.atan(arena.covered * Math.tan((tennis.camFov * DEG) / 2))) * ahead;
  c.fov = tennis.camFov;
}

/** Walk the opponent to a spot (court frame); if they're somebody, wherever they've gone */
function oppTo(u: number, v: number, speed: number, dt: number, faceBall = true) {
  if (real()) {
    stepThem(dt);
    return;
  }
  const w = tennis.opp!;
  const p = w.play!;
  // never through the fence, nor over the net
  const box = court.box;
  const [x, z] = toWorld(clamp(u, 0.6, box.u1 - 0.6), clamp(v, box.v0 + 0.6, box.v1 - 0.6));
  p.tx = x;
  p.tz = z;
  p.speed = speed;
  const b = tennis.ball!;
  const [nx, nz] = toWorld(-court.L, 0);
  p.face = faceBall && tennis.flight ? yawTo(w.x, w.z, b.x, b.z) : yawTo(w.x, w.z, nx, nz);
  steer(w, dt);
}

function holdBallAt(w: Person) {
  const b = tennis.ball!;
  b.held = 'script';
  const fx = Math.sin(w.yaw);
  const fz = Math.cos(w.yaw);
  // in the left hand (the racket's in the right)
  b.x = w.x + fx * 0.3 + fz * 0.25;
  b.z = w.z + fz * 0.3 - fx * 0.25;
  b.y = w.y + HELD;
  touch(w, 'hold', b.x, b.y, b.z, b.r, 1);
}

/** Their racket on a ball they've just hit, following through (seconds since, and where) */
export const oppHit = { x: 0, y: 0, z: 0, t: Infinity };
function struck(b: Ball) {
  oppHit.x = b.x;
  oppHit.y = b.y;
  oppHit.z = b.z;
  oppHit.t = 0;
}

/** How far off them (court plane) their racket meets a ball; how fast they
    lunge for one that'll pass further off (m, m/s); how high it reaches
    without jumping (m) */
const STRIKE = 1.0;
const LUNGE = 4;
const OVERHEAD = 2.3;

/** How high their racket meets a serve (m): an arm and a racket's length over their shoulder, up on their toes */
const SERVE_CONTACT = 2.5;

/* --- Serving --------------------------------------------------------------------------------- */

function stepServe(dt: number, you: TennisYou) {
  const b = tennis.ball!;
  const side = serveSide();
  if (tennis.server === 'you') {
    // you: behind the baseline on your side of the mark (A/D move you along
    // it, tennisKeep keeps you there); once it's tossed, your feet are set
    oppTo(court.L + 0.5, side * -2.2, 4, dt);
    setPose(tennis.toss ? arena.pose : 'none');
    arena.face = arena.yaw;
    if (tennis.toss) arena.run = arena.sprint = 0;
    if (!tennis.toss) {
      tennis.charge = 0;
      const fx = -Math.sin(arena.yaw);
      const fz = -Math.cos(arena.yaw);
      b.held = 'script';
      b.x = you.x + fx * 0.35 + fz * 0.3;
      b.z = you.z + fz * 0.35 - fx * 0.3;
      b.y = you.y + HELD;
      touchYou(b.x, b.y, b.z, 1, false, 1);
      if (tennis.t > 0.2 && (you.f || tennis.t > TOSS_WAIT)) {
        NT.unasked = !you.f && real();
        if (real()) tell(SAY.toss);
        // (its top a little over where your racket meets it, overhead)
        tennis.toss = { t: -TOSS_LIFT, h: HELD, vh: YOUR_TOSS };
        const [u, v] = toLocal(you.x, you.z);
        tennis.tossAt = [clamp(u, -court.L - 3, -court.L - 0.15), side > 0 ? clamp(v, 0.2, HALF_W) : clamp(v, -HALF_W, -0.2)];
        arena.run = arena.sprint = 0;
        setPose('toss');
      }
      return;
    }
    const toss = tennis.toss;
    const up = stepToss(toss, dt);
    const fx = -Math.sin(arena.yaw);
    const fz = -Math.cos(arena.yaw);
    const out = 0.3 - 0.2 * up;
    b.x = you.x + fx * 0.35 + fz * out;
    b.z = you.z + fz * 0.35 - fx * out;
    b.y = you.y + toss.h;
    if (toss.t >= 0 && toss.t < dt) spinAlong(b, fx, fz, SPIN_TOSS);
    // (in your left hand as it's lifted, and off it as it goes up)
    if (toss.t < 0) touchYou(b.x, b.y, b.z, 1, false, 1);
    else if (toss.t < 0.12) touchYou(b.x, b.y, b.z, 1 - toss.t / 0.12, false, 1);
    // hit at the top of the toss for the fastest, truest serve (the meter
    // fills as it rises: hit when it's full)
    const quality = tossQuality(toss);
    tennis.charge = quality;
    if ((you.f || (NT.unasked && toss.vh < 0.4)) && toss.t > 0.15 && !serving) {
      // the swing: the racket dropped behind and thrown up at it; the ball's
      // struck at the top of that (SERVE_WIND on), with the timing you had
      serving = { t: SERVE_WIND, quality, aimX: you.aimX, aimY: you.aimY };
      setPose('serve');
      arena.poseT = -SERVE_WIND;
      if (real()) tell(SAY.swing, 2, SERVE_WIND);
    }
    if (serving) {
      touchYou(b.x, b.y, b.z, strikeWeight(-serving.t), true);
      serving.t -= dt;
      if (serving.t <= 0) {
        const s = serving;
        serving = null;
        arena.poseT = Math.max(arena.poseT, 0);
        yourHit.x = b.x;
        yourHit.y = b.y;
        yourHit.z = b.z;
        yourHit.t = 0;
        serve('you', s.quality, s.aimX, s.aimY);
        tennis.charge = 0;
      }
      return;
    }
    if (toss.t > 0 && toss.h < HELD) {
      // let it drop: toss again (left to itself, after a moment)
      tennis.toss = null;
      tennis.tossAt = null;
      tennis.charge = 0;
      tennis.t = Math.min(tennis.t, TOSS_WAIT - 1.2);
      setPose('none');
    }
  } else {
    // them: to their mark, toss, serve
    const w = tennis.opp!;
    oppTo(court.L + 0.5, -side * 1.6, 4, dt, false);
    if (real()) {
      theirToss(dt);
      return;
    }
    if (!tennis.toss) {
      holdBallAt(w);
      if (tennis.t > 1.6 && w.play!.pace < 0.4) {
        // (up to just over where the racket meets it, so it's hit as it
        // drops back onto the strings)
        tennis.toss = { t: -TOSS_LIFT, h: HELD, vh: 4.6 };
        setMove(w, 'serve');
      }
      return;
    }
    const toss = tennis.toss;
    const up = stepToss(toss, dt);
    overThem(up);
    if (toss.t >= 0 && toss.t < dt) spinAlong(b, Math.sin(w.yaw), Math.cos(w.yaw), SPIN_TOSS);
    // off the left hand, then the racket up to meet it
    const top = toss.h + Math.max(0, toss.vh) ** 2 / (2 * 9.81);
    const until = Math.max(0, toss.vh) / 9.81 + Math.sqrt((2 * Math.max(0, top - SERVE_CONTACT)) / 9.81);
    if (toss.t < 0) touch(w, 'hold', b.x, b.y, b.z, b.r, 1, 1);
    else if (toss.t < 0.12) touch(w, 'hold', b.x, b.y, b.z, b.r, 1, 1 - toss.t / 0.12);
    else touch(w, 'racket', b.x, b.y, b.z, b.r, -1, strikeWeight(-until));
    if (toss.vh < 0 && toss.h <= SERVE_CONTACT) {
      struck(b);
      // (hard mode: at the line or right down the middle, as often as not away from where you're stood)
      if (tennis.hard) serve('them', tennis.faults ? rand(0.7, 0.9) : rand(0.84, 1), (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1), rand(0.1, 1));
      else serve('them', rand(0.55, 1), rand(-1, 1), rand(-0.5, 1));
    }
  }
}

/** The ball they've tossed, over them (`up`: how far through its lift, stepToss) */
function overThem(up: number) {
  const b = tennis.ball!;
  const w = tennis.opp!;
  const out = 0.25 * (1 - up);
  b.held = 'script';
  b.x = w.x + Math.sin(w.yaw) * 0.3 + Math.cos(w.yaw) * out;
  b.z = w.z + Math.cos(w.yaw) * 0.3 - Math.sin(w.yaw) * out;
  b.y = w.y + tennis.toss!.h;
}

/** Your serve's swing: how long from the press to the strike (s), and the one under way */
export const SERVE_WIND = 0.11;
let serving: { t: number; quality: number; aimX: number; aimY: number } | null = null;

/** The ball held ready to serve, and where it leaves the hand on the way up
    (m over the feet); how long the arm takes to lift it there (s); and how
    long you've got before it's tossed for you */
const HELD = 1.0;
const TOSSED_FROM = 1.6;
export const TOSS_LIFT = 0.22;
const TOSS_WAIT = 12;

/** A frame of a toss: lifted in the hand, slowly and then quicker, till it's
    going up at the speed it leaves it (`t` < 0), then on its own. How far
    through the lift it is (1 from then on). */
function stepToss(toss: { t: number; h: number; vh: number }, dt: number): number {
  toss.t += dt;
  if (toss.t < 0) {
    const k = 1 + toss.t / TOSS_LIFT;
    const k2 = k * k;
    const k3 = k2 * k;
    toss.h = HELD + (TOSSED_FROM - HELD) * (3 * k2 - 2 * k3) + (k3 - k2) * toss.vh * TOSS_LIFT;
    return 3 * k2 - 2 * k3;
  }
  // (the part of the frame it's been let go for)
  const free = Math.min(dt, toss.t);
  if (toss.t < dt) toss.h = TOSSED_FROM;
  toss.vh -= 9.81 * free;
  toss.h += toss.vh * free;
  return 1;
}

/** How good a serve hit now would be: 1 at the very top of the toss,
    nothing a good metre below it (how far below the top is how far it has
    still to rise, or has fallen: its speed's v²/2g) */
export const tossQuality = (toss: { vh: number }) => clamp(1 - (toss.vh * toss.vh) / (2 * 9.81) / 1.1, 0, 1);

function serve(by: Side, quality: number, aimX: number, aimY: number) {
  const b = tennis.ball!;
  const [u, v] = toLocal(b.x, b.z);
  const dir = by === 'you' ? 1 : -1;
  // the box the score says, whichever side of the mark the ball's on
  const box = serveBox();
  const [tu, tv] = serveTarget(dir, box, aimX, aimY);
  const err = serveSpread(quality);
  const speed = (tennis.faults ? 20 : 25) + quality * 13;
  launchTo(by, 'serve', u, v, b.y - court.floor, tu + rand(-err, err), tv + rand(-err, err), speed, 0.4, quality, true, box);
  tennis.toss = null;
  tennis.phase = 'rally';
  tennis.t = 0;
  tennis.plan = null;
  sfx('racket', b.x, b.y, b.z, 1.2 + quality * 0.4);
  if (by === 'them') setMove(tennis.opp!, 'serve');
  changed();
}

/** Where a serve aimed this way is meant to land (court frame), before the miss */
function serveTarget(dir: number, box: number, aimX: number, aimY: number): [number, number] {
  // into the diagonal box: wide or down the middle, deep or short
  const tu = dir * clamp(SERVICE - 1.1 + aimY * 0.8, 3.4, SERVICE - 0.3);
  const tv = box * clamp(2.1 + aimX * box * 1.6 * dir, 0.4, HALF_W - 0.3);
  return [tu, tv];
}

/** How far either way a serve can miss its target, from the toss's quality */
const serveSpread = (quality: number) => (1 - quality) * 0.9 + 0.2 + (tennis.faults ? -0.1 : 0);

/* --- The ball's flight ----------------------------------------------------------------------- */

/** Off a racket at (u, v, h) to land at (tu, tv), going `speed` along the
    ground, clearing the net */
function launchTo(by: Side, shot: Shot, u: number, v: number, h: number, tu: number, tv: number, speed: number, spin: number, charge: number, serveShot = false, box = 0) {
  const du = tu - u;
  const dv = tv - v;
  const d = Math.hypot(du, dv) || 1;
  const ay = -9.81 - spin * SPIN_PULL;
  let T = d / speed;
  let vh = 0;
  for (let k = 0; k < 14; k++) {
    vh = (R - h - 0.5 * ay * T * T) / T;
    // the net: where it's crossed, how high it is
    const tn = (0 - u) / (du / T);
    if (!(tn > 0 && tn < T)) break;
    const hn = h + vh * tn + 0.5 * ay * tn * tn;
    const vn = v + (dv / T) * tn;
    if (hn > netAt(vn) + 0.18) break;
    T *= 1.1;
  }
  tennis.flight = { u, v, h, vu: du / T, vv: dv / T, vh, spin, shot, by, charge, bounces: 0, serve: serveShot, box };
  spinOff(tennis.flight);
  tennis.lastShot = shot;
  tennis.landing = { u: tu, v: tv };
  if (by === 'you' && real()) sentOff(tennis.flight);
}

/* --- The ball's spin ------------------------------------------------------------------------- */

/* Drawn from the spin that bends its flight (`Flight.spin`), so what you see
   on the ball is what it's about to do: a drive dips and kicks on, turning
   over the top; a slice floats and skids, turning back under itself; one hit
   flat hardly turns. It's only for show, though: nothing in the flight comes
   from the ball's own `wx`, `wy`, `wz`. */

/** how fast it's drawn turning, for each unit of the spin on it (rad/s: +
    over the top, the way it's going), and what the strings give any ball */
const SPIN_SHOWN = 18;
const SPIN_LEAST = 3;
/** how far off true it may be: a sidespin of up to this much of it */
const SPIN_OFF = 0.25;
/** one tossed up to be served, off the fingers (rad/s) */
const SPIN_TOSS = -2;
/** how much of the way to rolling the court brings it, each bounce, and the grass outside */
const COURT_GRIP = 0.5;
const GRASS_GRIP = 0.6;

/** A way along the court (its frame), in the world */
function worldWay(u: number, v: number): [number, number] {
  const [x0, z0] = toWorld(0, 0);
  const [x, z] = toWorld(u, v);
  return [x - x0, z - z0];
}

/** (every stroke so far: each a little different off the strings) */
let strokes = 0;

/** What the racket's just sent it off turning at */
function spinOff(f: Flight) {
  const n = ++strokes;
  const [vx, vz] = worldWay(f.vu, f.vv);
  const w = f.spin * SPIN_SHOWN + SPIN_LEAST;
  spinAlong(tennis.ball!, vx, vz, w, (quirk(n) * 2 - 1) * SPIN_OFF * Math.abs(w));
}

/** What's stopped it (the net's cords, the chain-link) takes most of its spin, and turns back what's left */
function spinCaught(b: Ball) {
  b.wx *= -0.25;
  b.wy *= -0.25;
  b.wz *= -0.25;
}

/** On the ground, and not coming up off it */
const settled = (f: Flight) => f.vh === 0 && f.h <= (outside(f) ? groundUnder(f) : 0) + R + 0.01;

/** The ball turned on by dt: as it was sent off, rolling, tossed, or still in a hand */
function stepSpin(dt: number) {
  const b = tennis.ball;
  if (!b) return;
  const f = tennis.flight;
  if (f) {
    if (settled(f)) rollBall(b, ...worldWay(f.vu, f.vv), dt);
    else flyBall(b, dt);
  } else if (!tennis.toss || tennis.toss.t < 0) stillBall(b, dt);
  turnBall(b, dt);
}

/** Where a ball's crossed a net between u0 and u (in the court's frame),
    below its top: the net, or null */
function netIn(u0: number, u: number, v: number, h: number): Net | null {
  for (const n of court.nets) {
    if ((u0 - n.u) * (u - n.u) >= 0 || u0 === n.u) continue;
    if (Math.abs(v - n.v) < n.half && h < netAt(v - n.v)) return n;
  }
  return null;
}

/** The ground's height under the ball, over the court's floor: the court's
    own inside the fence, the world's outside it (gone over the top) */
/** How far a ball outside the fence is past it (0 inside) */
function pastFence(f: { u: number; v: number }): number {
  const b = court.box;
  return Math.max(b.u0 - f.u, f.u - b.u1, b.v0 - f.v, f.v - b.v1, 0);
}

/** A dead ball goes no further than this past the fence (m) */
const DEAD_REACH = 8;

function groundUnder(f: Flight): number {
  const b = court.box;
  if (f.u > b.u0 && f.u < b.u1 && f.v > b.v0 && f.v < b.v1) return 0;
  const [x, z] = toWorld(f.u, f.v);
  return floorAt(x, z, court.floor + f.h + 1).y - court.floor;
}

/** The fence, from either side: back off it if the ball's gone through
    below its top since (u0, v0). True if it hit. Chain-link soaks a hit up:
    the ball drops off it, slow. */
export function offFence(f: { u: number; v: number; h: number; vu: number; vv: number; vh: number }, u0: number, v0: number, box: CourtBox = court.box): boolean {
  if (f.h >= box.high) return false;
  let hit = false;
  const cross = (a0: number, a: number, wall: number) => (a0 - wall) * (a - wall) <= 0 && a0 !== wall;
  // across an end, within its span (or a side, within its)
  const alongV = (v: number) => v >= box.v0 - R && v <= box.v1 + R;
  const alongU = (u: number) => u >= box.u0 - R && u <= box.u1 + R;
  for (const wall of [box.u0, box.u1]) {
    if (!cross(u0, f.u, wall) || !alongV(v0)) continue;
    const back = Math.sign(u0 - wall) || -Math.sign(wall);
    f.u = wall + back * (R + 0.01);
    f.vu = back * Math.abs(f.vu) * 0.22;
    f.vv *= 0.6;
    f.vh *= 0.5;
    hit = true;
  }
  for (const wall of [box.v0, box.v1]) {
    if (!cross(v0, f.v, wall) || !alongU(u0)) continue;
    const back = Math.sign(v0 - wall) || -Math.sign(wall);
    f.v = wall + back * (R + 0.01);
    f.vv = back * Math.abs(f.vv) * 0.22;
    f.vu *= 0.6;
    f.vh *= 0.5;
    hit = true;
  }
  return hit;
}

const outside = (f: Flight) => f.u < court.box.u0 || f.u > court.box.u1 || f.v < court.box.v0 || f.v > court.box.v1;

/** A live ball that's reached the fence (into it, or over it) before anyone
    played it: out if it hadn't bounced, a winner if it had */
function fenced(f: Flight) {
  if (f.bounces === 0 && yours()) lineCall(f.serve);
  if (f.serve && f.bounces === 0) fault('Long');
  else if (f.bounces === 0) pointTo(f.by === 'you' ? 'them' : 'you', 'Out');
  else pointTo(f.by, f.serve ? 'Ace!' : pick(['Winner!', 'Clean winner', 'Too good']));
}

/** Move the ball on; bounces, the net, the fence, and where points end */
function stepFlight(dt: number, dead = false) {
  const f = tennis.flight;
  if (!f) return;
  const b = tennis.ball!;
  // enough steps that it never goes more than 15 cm in one
  const n = Math.max(4, Math.ceil((Math.hypot(f.vu, f.vv, f.vh) * dt) / 0.15));
  const h = dt / n;
  for (let k = 0; k < n; k++) {
    const u0 = f.u;
    const v0 = f.v;
    const ay = f.bounces > 0 ? -9.81 - f.spin * SPIN_PULL * 0.4 : -9.81 - f.spin * SPIN_PULL;
    f.vh += ay * h;
    f.u += f.vu * h;
    f.v += f.vv * h;
    f.h += f.vh * h;
    // a net: this court's ends the point; the next court's just stops it
    const net = netIn(u0, f.u, f.v, f.h);
    if (net) {
      f.u = net.u + (u0 > net.u ? 0.06 : -0.06);
      f.vu *= -0.08;
      f.vv *= 0.3;
      f.vh = Math.min(f.vh, 0);
      spinCaught(b);
      sfx('net', b.x, b.y, b.z, Math.min(1.4, Math.hypot(f.vu, f.vv) / 18 + 0.3));
      if (!dead && net === court.nets[0]) {
        if (f.serve) fault('Net');
        else pointTo(f.by === 'you' ? 'them' : 'you', 'Into the net');
        dead = true;
      } else if (!dead && tennis.phase === 'rally') {
        fenced(f);
        dead = true;
      }
    }
    if (offFence(f, u0, v0)) {
      const [x, z] = toWorld(f.u, f.v);
      sfx('tennisBounce', x, court.floor + f.h, z, 0.5);
      spinCaught(b);
      if (!dead && tennis.phase === 'rally') fenced(f);
      dead = true;
    }
    const ground = outside(f) ? groundUnder(f) : 0;
    // rolled or rising into ground that steps up outside: up onto it, not into it
    if (ground && f.h < ground + R && f.vh >= 0) f.h = ground + R;
    if (f.h <= ground + R && f.vh < 0) {
      f.h = ground + R;
      // (a dead one down and rolling isn't bouncing, on every step of the
      // way: it used to be, which stopped it dead, clicking)
      if (-f.vh < ROLLING && (dead || tennis.phase !== 'rally')) f.vh = 0;
      else if (ground) {
        // off the court, over the fence: it just settles, in the grass
        f.vh = -f.vh * 0.5;
        if (f.vh < 0.6) f.vh = 0;
        f.vu *= 0.5;
        f.vv *= 0.5;
        gripFlat(b, ...worldWay(f.vu, f.vv), GRASS_GRIP);
      } else bounce(f, dead);
      if (tennis.phase !== 'rally') dead = true;
    }
  }
  const [x, z] = toWorld(f.u, f.v);
  b.held = 'script';
  b.x = x;
  b.z = z;
  b.y = court.floor + f.h;
  // over the fence: if it's still live, the point's over
  if (!dead && outside(f) && tennis.phase === 'rally') fenced(f);
  // a dead ball slows: rolling, a lot, and in the air a little. Over the
  // fence it's lost in the trees and the grass: it slows hard and goes no
  // further than DEAD_REACH past the chain-link (it used to sail and bounce
  // on down the bank for 30 to 40 m while the next point waited)
  if (dead || tennis.phase !== 'rally') {
    const out = outside(f);
    const rolling = settled(f);
    const k = Math.exp(-dt * (out ? (rolling ? 6 : 2.5) : rolling ? 3 : 0.6));
    f.vu *= k;
    f.vv *= k;
    if (out && pastFence(f) > DEAD_REACH) f.vu = f.vv = 0;
    if (rolling && Math.hypot(f.vu, f.vv) < 0.15) f.vu = f.vv = 0;
  }
}

/** Coming down onto the ground slower than this, a dead ball's rolling along it (m/s) */
const ROLLING = 0.3;

function bounce(f: Flight, dead: boolean) {
  const b = tennis.ball!;
  const kind = f.shot;
  // off the court: topspin kicks up and on, slice skids low
  f.vh = -f.vh * (kind === 'slice' || kind === 'drop' ? 0.55 : kind === 'lob' ? 0.7 : 0.72);
  const keep = 1 + f.spin * 0.1;
  f.vu *= keep * 0.82;
  f.vv *= keep * 0.82;
  if (f.vh < 0.6) f.vh = 0;
  gripFlat(b, ...worldWay(f.vu, f.vv), COURT_GRIP);
  sfx('tennisBounce', b.x, b.y, b.z, Math.min(1, Math.abs(f.vu) / 25 + 0.2));
  if (dead || tennis.phase !== 'rally') return;
  f.bounces++;
  const theirSide = f.by === 'you' ? 1 : -1;
  if (f.bounces === 1) {
    const inLength = f.u * theirSide > 0 && f.u * theirSide <= court.L + R;
    const inWidth = Math.abs(f.v) <= HALF_W + R;
    if (f.serve) {
      const inBox = f.u * theirSide > 0 && f.u * theirSide <= SERVICE + R && f.v * f.box >= -R && Math.abs(f.v) <= HALF_W + R;
      if (!inBox) {
        if (yours()) lineCall(true);
        fault('Fault');
      }
      return;
    }
    if (!(inLength && inWidth)) {
      if (yours()) lineCall(false);
      pointTo(f.by === 'you' ? 'them' : 'you', 'Out');
    }
    return;
  }
  // twice on the same side: the hitter's point
  pointTo(f.by, f.serve ? 'Ace!' : pick(['Winner!', 'Clean winner', 'Too good']));
}

const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/** The line judge, from the side of the court: "Out!" (or "Fault!" on a serve) */
function lineCall(serve: boolean) {
  const [x, z] = toWorld(0, HALF_W + 1.5);
  sfx('lineCall', x, court.floor + 1.6, z, serve ? 2 : 1);
}

function fault(what: string) {
  if (!yours()) {
    NT.seems ??= () => fault(what);
    return;
  }
  if (real() && tennis.faults === 0) tell(SAY.fault, FAULTS.indexOf(what));
  faulted(what);
}
function faulted(what: string) {
  const by = tennis.flight?.by ?? tennis.server;
  if (tennis.faults === 0) {
    // (the point phase leads back to the same serve, the fault remembered)
    tennis.faults = 1;
    tennis.phase = 'point';
    tennis.t = 0.9;
    tennis.landing = null;
    say(`${what} · second serve`, 'info');
    return;
  }
  tennis.faults = 0;
  pointTo(by === 'you' ? 'them' : 'you', 'Double fault');
}

/* --- You ----------------------------------------------------------------------------------- */

/** your top speeds on court, running and sprinting (m/s) */
const RUN = 7;
const SPRINT = 8.2;
/** charging a shot: your top speed, reached this many seconds into the charge */
export const CHARGE_RUN = 1.6;
const CHARGE_SLOWING = 0.25;
/** a shot is fully charged this long after the press, and a full charge
    you don't swing with is only held this much longer before it's gone */
const CHARGE_FULL = 1.05;
export const CHARGE_HOLD = 2;

/** The wound-up shot let go, unswung: your legs back, the meter empty */
function dropCharge() {
  tennis.pending = null;
  tennis.charge = 0;
  if (arena.pose === 'charge') setPose('none');
  arena.face = null;
}
/** Hit and Slice this close together count as both at once: flat */
const FLAT_BEAT = 0.15;
/** Pressing nothing, a ball this close (or going past you in reach) is put back for you */
const AUTO_REACH = 0.95;

function stepYou(dt: number, you: TennisYou, yu: number, yv: number) {
  const f = tennis.flight!;
  // shots asked for: Hit topspin, Slice, Lob; Hit and Slice together flat.
  // Another press before the ball's there changes your mind
  const now = you.lob ? 'lob' : you.f && you.q ? 'flat' : you.f ? 'topspin' : you.q ? 'slice' : null;
  if (now) {
    const pd = tennis.pending;
    if (!pd) tennis.pending = now === 'flat' ? { shot: 'topspin', t: 0, flat: true } : { shot: now, t: 0, flat: false };
    else if (now === 'flat' || (pd.t < FLAT_BEAT && !pd.flat && pd.shot !== 'lob' && now !== 'lob' && pd.shot !== now)) pd.flat = true;
    else {
      pd.shot = now;
      pd.flat = false;
    }
  }
  // a charge you don't use doesn't keep: it goes once the ball you wound up
  // for is past you and out of reach, or after a while held full
  if (tennis.pending && !now) {
    const past = f.by === 'them' && f.vu < 0 && f.u < yu - REACH;
    if (past || tennis.pending.t > CHARGE_FULL + CHARGE_HOLD) dropCharge();
  }
  // the swing begun ahead of the ball, so the racket meets it rather than
  // following it out (the swing's at its middle, in front of you, as the
  // ball's in reach), and the racket's face brought to it
  const coming = f.by === 'them' && f.u <= 0.4 && !(f.serve && f.bounces === 0) && f.h < 3.2;
  // (how long till it's where the racket meets it: out at arm's and racket's
  // length, at its nearest to you, not the moment it's first in reach)
  const until = coming ? untilMet(f, yu, yv) : Infinity;
  const likely = coming && (!!tennis.pending || stretchFor(f, yu, yv) < 0.36);
  const swinging = arena.pose === 'forehand' || arena.pose === 'backhand' || arena.pose === 'serve';
  if (likely && until <= SWING_LEAD && !swinging) {
    // the racket taken back as it comes (the stroke's time runs up to its
    // contact, and waits just short of it till the ball's there)
    // (the stroke for where it'll be then: how high, and which side of you)
    const high = f.h + f.vh * until - 0.5 * 9.81 * until * until;
    const stroke: ArenaPose = high > 2.3 ? 'serve' : f.v + f.vv * until - yv >= 0 ? 'forehand' : 'backhand';
    setPose(stroke);
    arena.poseT = contactOf(stroke) - until;
    swingFor = stroke;
    const e = court.end;
    if (real()) tell(SAY.swing, stroke === 'serve' ? 1 : 0, until, (f.u + f.vu * until) * e, (f.v + f.vv * until) * e);
  }
  if (swingFor) {
    if (arena.pose !== swingFor || !likely) swingFor = null;
    else arena.poseT = Math.min(arena.poseT, contactOf(swingFor) - 0.025);
  }
  const b = tennis.ball!;
  if (likely && until < 0.3) touchYou(b.x, b.y, b.z, strikeWeight(-until), true);
  else if (yourHit.t < 0.25) {
    yourHit.t += dt;
    touchYou(yourHit.x, yourHit.y, yourHit.z, strikeWeight(yourHit.t), true);
  }
  if (tennis.pending) {
    tennis.pending.t += dt;
    tennis.charge = clamp((tennis.pending.t - 0.15) / (CHARGE_FULL - 0.15), 0, 1);
    if (!(likely && until <= SWING_LEAD)) setPose('charge');
    arena.face = arena.yaw;
  } else {
    tennis.charge = 0;
    if (arena.pose === 'charge') setPose('none');
    arena.face = null;
  }

  // the ball to you, on your side, in reach
  if (f.by !== 'them' || f.u > 0.4) return;
  if (f.serve && f.bounces === 0) return;
  const du = f.u - yu;
  const dv = f.v - yv;
  const d = Math.hypot(du, dv);
  const hh = f.h;
  if (d > REACH || hh > 3.2 || (hh < 0.12 && f.bounces > 0)) return;
  // met out at the end of the racket, where it comes nearest you, not as
  // soon as it's in reach (unless it'd be out of reach again by then)
  if (d > SWEET && du * f.vu + dv * f.vv < 0 && Math.hypot(du + f.vu * dt, dv + f.vv * dt) <= REACH) return;
  // on the way past: swing with the shot asked for
  const p = tennis.pending;
  if (p) {
    hitYours(p, yu, yv, you, false);
    return;
  }
  // nothing asked for: a ball that comes right to you (or is about to go
  // past, in reach) is put back, softly; never one that's landing out
  const passing = du < 0.3 && f.vu < 0;
  const landingOut = f.bounces === 0 && !!tennis.landing && (tennis.landing.u < -court.L - R || Math.abs(tennis.landing.v) > HALF_W + R);
  if ((d < AUTO_REACH || passing) && hh > 0.2 && hh < 2.2 && !landingOut) hitYours({ shot: 'topspin', t: 0, flat: false }, yu, yv, you, true);
}

/** Your toss's speed up (m/s): from 1.6 m to about 2.55, where an arm and
    a racket overhead meet it */
const YOUR_TOSS = 4.3;

/** How far into a forehand or backhand (seconds, runner.ts poseArena) the
    racket's out in front, where the ball's met; how long before that the
    racket's taken back; and how near you a ball's met (m) */
export const SWING_CONTACT = 0.13;
const SWING_LEAD = 0.34;
const SWEET = 1.05;
/** a stroke's whole length, from the start of its swing through the follow-through (s) */
const STROKE_OVER = 0.62;
/** when in a stroke the ball's met: a smash (the serve's swing) at its start, the racket at full reach overhead */
const contactOf = (pose: ArenaPose) => (pose === 'serve' ? 0 : SWING_CONTACT);
/** the stroke your racket's been taken back for, waiting on the ball (or null) */
let swingFor: ArenaPose | null = null;

/** Seconds till a ball coming at you is where you'd meet it: its nearest to you, or SWEET off you if it's coming closer than that */
function untilMet(f: Flight, yu: number, yv: number): number {
  const du = f.u - yu;
  const dv = f.v - yv;
  const d = Math.hypot(du, dv);
  const sp2 = f.vu * f.vu + f.vv * f.vv;
  const closing = -(du * f.vu + dv * f.vv);
  if (closing <= 0 || sp2 < 1) return 0;
  return Math.min(closing / sp2, Math.max(0, d - SWEET) / Math.sqrt(sp2));
}
/** Your racket through a ball you've just hit (seconds since, and where) */
const yourHit = { x: 0, y: 0, z: 0, t: Infinity };

function hitYours(p: Pending, yu: number, yv: number, you: TennisYou, auto: boolean) {
  const f = tennis.flight!;
  // Hit and Slice together: flat, or with the power meter full a comet;
  // a slice aimed short drops just over the net
  let shot: Shot = p.flat ? (tennis.power.you >= 1 ? 'comet' : 'flat') : p.shot;
  if (shot === 'slice' && you.aimY < -0.5) shot = 'drop';
  if (f.h > 2.3 && shot !== 'lob' && shot !== 'drop') shot = 'smash';
  const charge = auto ? 0 : tennis.charge;
  // reaching for it: off the sweet spot, less control (how wide of you the
  // ball's line runs, not how far off it is the moment it's in reach, or a
  // ball coming straight at you would count as a stretch)
  const stretch = stretchFor(f, yu, yv);
  const forehand = f.v - yv >= 0;
  // (the stroke taken on through its contact from wherever it had got to:
  // begun just short of it, if the racket wasn't back already)
  const stroke: ArenaPose = shot === 'smash' ? 'serve' : forehand ? 'forehand' : 'backhand';
  if (arena.pose !== stroke) {
    setPose(stroke);
    arena.poseT = contactOf(stroke) - 0.035;
  }
  arena.poseT = Math.max(arena.poseT, contactOf(stroke) - 0.035);
  swingFor = null;
  const b = tennis.ball!;
  yourHit.x = b.x;
  yourHit.y = b.y;
  yourHit.z = b.z;
  yourHit.t = 0;
  hit('you', shot, charge, stretch, you.aimX, you.aimY, f.u, f.v, f.h, auto);
  tennis.pending = null;
  tennis.charge = 0;
  // a comet's weight
  if (f.shot === 'comet') {
    tennis.shoved = { vx: -Math.sin(arena.yaw) * -6, vz: -Math.cos(arena.yaw) * -6 };
    arena.shake = 0.8;
    say('Knocked back!', 'bad');
  }
}

/** A shot off either racket, from (u, v, h) in the court's frame */
/** Where a shot aimed this way is meant to land, before the miss: how
    deep (metres past the net, unsigned) and how wide (court frame) */
function shotTarget(shot: Shot, aimX: number, aimY: number, dir: number): [number, number] {
  const depth: Record<Shot, number> = { topspin: 8.6, slice: 7.6, flat: 9.6, lob: 10.4, drop: 2.4, comet: 9.8, smash: 7, serve: 5 };
  return [depth[shot] + aimY * (shot === 'drop' ? 0.8 : 1.6), aimX * 3.2 * dir];
}

/** How far either way a shot can miss: wider the more you're stretched and
    the less it's charged */
const shotSpread = (shot: Shot, charge: number, stretch: number, heavy: boolean) => 0.25 + stretch * 1.4 + (1 - charge) * 0.55 + (shot === 'flat' ? 0.3 : 0) + (heavy ? 0.6 : 0);

/** How far you'd reach for a ball on this line (0 in the middle of your
    racket, 1 at the end of your reach): how wide of you its line passes */
function stretchFor(f: { u: number; v: number; vu: number; vv: number }, yu: number, yv: number) {
  const du = f.u - yu;
  const dv = f.v - yv;
  const sp = Math.hypot(f.vu, f.vv);
  const off = sp < 0.5 ? Math.hypot(du, dv) : Math.abs(du * f.vv - dv * f.vu) / sp;
  return clamp((off - 0.6) / (REACH - 0.6), 0, 1);
}

/** The aim you're holding, and where you are (court frame), as of the last frame */
const yourAim = { x: 0, y: 0, u: 0, v: 0 };

/** Where your next shot is headed if you hit it now, holding the aim you
    are: the middle of where it'll land (court frame), how far it can miss
    either way (more if the ball's line runs wide of you), and the shot. Shown once the ball's coming to you (and in
    your serve, once it's tossed); null otherwise */
export function tennisAim(): { u: number; v: number; r: number; shot: Shot } | null {
  if (!tennis.on) return null;
  if (tennis.phase === 'serve') {
    if (tennis.server !== 'you' || !tennis.toss) return null;
    const [u, v] = serveTarget(1, serveBox(), yourAim.x, yourAim.y);
    return { u, v, r: serveSpread(tossQuality(tennis.toss)), shot: 'serve' };
  }
  const f = tennis.flight;
  if (tennis.phase !== 'rally' || !f || f.by !== 'them') return null;
  const p = tennis.pending;
  let shot: Shot = !p ? 'topspin' : p.flat ? (tennis.power.you >= 1 ? 'comet' : 'flat') : p.shot;
  if (shot === 'slice' && yourAim.y < -0.5) shot = 'drop';
  const heavy = f.shot === 'comet';
  const [deep, v] = shotTarget(shot, yourAim.x, yourAim.y, 1);
  const u = heavy ? 6 : deep;
  return { u: clamp(u, 1.2, court.L + 1.5), v: clamp(v, -HALF_W - 1.2, HALF_W + 1.2), r: shotSpread(shot, tennis.charge, stretchFor(f, yourAim.u, yourAim.v), heavy), shot };
}

function hit(by: Side, shot: Shot, charge: number, stretch: number, aimX: number, aimY: number, u: number, v: number, h: number, soft = false) {
  const dir = by === 'you' ? 1 : -1;
  const before = tennis.flight;
  // returning a comet: it comes back weak
  const heavy = before?.shot === 'comet';
  const pace: Record<Shot, number> = { topspin: 19, slice: 15, flat: 25, lob: 9, drop: 7.5, comet: 36, smash: 30, serve: 30 };
  const spins: Record<Shot, number> = { topspin: 1.1, slice: -0.9, flat: 0, lob: 0.3, drop: -1.3, comet: 0, smash: 0.4, serve: 0.4 };
  const boost = 1 + charge * (shot === 'lob' || shot === 'drop' ? 0.1 : 0.4);
  let [tu, tv] = shotTarget(shot, aimX, aimY, dir);
  // (put back for you, not swung at: a bit softer)
  let speed = pace[shot] * boost * (heavy ? 0.45 : 1) * (1 - stretch * 0.3) * (soft ? 0.8 : 1);
  // (a drop's backspin is all it can have already: any more and it'd be held up in the air, and never come down on their side)
  let spin = spins[shot] * (1 + (shot === 'drop' ? 0 : charge * 0.5));
  if (heavy) {
    // only just got it back: a floater
    tu = 6;
    spin = 0.2;
  }
  const err = shotSpread(shot, charge, stretch, heavy) * (by === 'them' && tennis.hard ? PRO.stray : 1);
  tu = dir * clamp(tu + rand(-err, err), 1.2, court.L + 1.5);
  tv = clamp(tv + rand(-err, err), -HALF_W - 1.2, HALF_W + 1.2);
  if (shot === 'smash') speed = 30;
  launchTo(by, shot, u, v, h, tu, tv, speed, spin, charge);
  tennis.swing = 0;
  tennis.plan = null;
  // power: charged shots fill the meter; a comet spends it
  if (shot === 'comet') tennis.power[by] = 0;
  else tennis.power[by] = Math.min(1, tennis.power[by] + (charge * 0.26 + 0.04) * (by === 'them' ? 0.6 : 1));
  offRacket(by, shot, charge);
}
/** What's heard and said of a shot */
function offRacket(by: Side, shot: Shot, charge: number) {
  const b = tennis.ball!;
  sfx('racket', b.x, b.y, b.z, 0.8 + charge * 0.6 + (shot === 'comet' || shot === 'smash' ? 0.8 : 0));
  if (shot === 'comet') {
    arena.shake = 0.6;
    say(by === 'you' ? 'COMET SHOT!' : `${tennis.name}: comet shot!`, by === 'you' ? 'big' : 'bad');
  } else if (shot === 'smash') say('Smash!', by === 'you' ? 'good' : 'bad');
  else if (charge > 0.85 && by === 'you') say(shot === 'lob' ? 'Lob' : shot === 'drop' ? 'Drop shot' : 'Charged!', 'good');
  changed();
}

/* --- Them ----------------------------------------------------------------------------------- */

/** Run a copy of the ball on to find where it'll be at catching height on their side */
function readBall(f: Flight): { u: number; v: number; h: number; t: number } | null {
  const g = { ...f };
  const dt = 1 / 60;
  let best: { u: number; v: number; h: number; t: number } | null = null;
  for (let t = 0; t < 3.5; t += dt) {
    const ay = g.bounces > 0 ? -9.81 - g.spin * SPIN_PULL * 0.4 : -9.81 - g.spin * SPIN_PULL;
    g.vh += ay * dt;
    g.u += g.vu * dt;
    g.v += g.vv * dt;
    g.h += g.vh * dt;
    if (g.h <= R && g.vh < 0) {
      g.h = R;
      g.vh = -g.vh * 0.7;
      g.vu *= 0.85;
      g.vv *= 0.85;
      g.bounces++;
      if (g.bounces > 1) break;
    }
    // past the fence, or into it: gone
    if (g.u > court.box.u1 - 0.3 || g.v < court.box.v0 + 0.3 || g.v > court.box.v1 - 0.3) break;
    if (g.u < 0.5) continue;
    // a volley up at the net, or after the bounce at a comfortable height
    const good = g.h > 0.45 && g.h < 1.5 && (g.bounces === 1 || g.u < 4);
    if (good && (!best || g.bounces === 1)) {
      best = { u: g.u, v: g.v, h: g.h, t };
      if (g.bounces === 1 && g.vh < 0.5) break;
    }
  }
  return best;
}

/* Hard mode (hardMode.ts): where you are and which way you're going says what they
   hit, and where. They run no faster than you do; what they give you is what
   a player does: a stretch to reach for, a lob over them when they've come in, and the
   shot behind them when they've started back. */
const PRO = {
  /** how fast after a ball, and back from one (m/s; you run at 7) */
  run: 7.4,
  back: 6.4,
  /** how much of anyone's miss theirs keep; and how often a comet puts them on the floor */
  stray: 0.72,
  flat: 0.35,
  /** how often, with you running, they put it back where you've come from */
  behind: 0.3,
} as const;
/** which way you were across the court last frame, and how fast you're going (m/s) */
let seenAt = 0;
let youGo = 0;

/** What they hit, with `spare` seconds to set themselves */
function proShot(yu: number, yv: number, spare: number, from: number): Shot {
  const wide = Math.abs(yv) > 1.7;
  // (only just there: up and deep, to get back)
  if (spare < 0.02) return Math.random() < 0.6 ? 'lob' : 'slice';
  if (tennis.power.them >= 1 && (wide || yu < -court.L - 1)) return 'comet';
  // you've come in: over you, or by you
  if (yu > -6.5) return Math.random() < 0.45 ? 'lob' : 'flat';
  // you're a long way back, and they've come in to it: just over the net
  if (yu < -court.L - 0.2 && from < 7.5 && Math.random() < 0.55) return 'drop';
  if (wide && spare > 0.25) return Math.random() < 0.6 ? 'flat' : 'topspin';
  return Math.random() < 0.75 ? 'topspin' : 'slice';
}

/** and where: the side you aren't (or the side you've just left), and deep */
function proAim(shot: Shot, yv: number, stretch: number): [number, number] {
  const going = Math.abs(youGo) > 2.6;
  const at = yv + youGo * 0.4;
  // (across: + is to your left, as they hit it)
  let to = Math.abs(at) < 0.5 ? (Math.random() < 0.5 ? 1 : -1) : Math.sign(at);
  if (going && Math.random() < PRO.behind) to = Math.sign(youGo);
  const reach = stretch > 0.6 ? 0.45 : rand(0.72, 1);
  if (shot === 'drop') return [to * reach, rand(-0.6, 0.2)];
  if (shot === 'lob') return [to * 0.6, rand(0, 0.5)];
  return [to * reach, rand(0.1, 0.95)];
}

function stepOpp(dt: number, yu: number, yv: number) {
  const w = tennis.opp!;
  const f = tennis.flight!;
  const [wu, wv] = toLocal(w.x, w.z);
  // (how fast you're going across, for them to hit behind you)
  const across = dt > 0 ? (yv - seenAt) / dt : 0;
  if (Math.abs(across) < 12) youGo += (across - youGo) * Math.min(1, dt * 9);
  seenAt = yv;
  if (tennis.hard && f.by === 'them') {
    // (back where they can get to either side of what you could do from there, and in a step if you're scrambling)
    const deep = Math.abs(yv) > 3.4 || yu < -court.L - 2.5 ? -0.6 : 0.4;
    oppTo(court.L + deep, clamp(yv * 0.12, -0.8, 0.8), PRO.back, dt);
    return;
  }
  if (f.by === 'them') {
    // back to the middle of the baseline, a step toward where you'd go
    oppTo(court.L + 0.4, clamp(yv * 0.3, -2, 2), 5.5, dt);
    return;
  }
  if (!tennis.plan) {
    const r = readBall(f);
    if (!r) {
      oppTo(court.L, f.v, 7, dt);
      return;
    }
    // what to hit: away from you, a lob if you're at the net, a drop if you're deep
    let shot: Shot = pick(['topspin', 'topspin', 'topspin', 'slice', 'flat']);
    if (yu > -5 && Math.random() < 0.5) shot = 'lob';
    else if (yu < -court.L - 1.5 && Math.random() < 0.18) shot = 'drop';
    if (tennis.power.them >= 1 && Math.random() < 0.3) shot = 'comet';
    if (r.h > 2.2) shot = 'smash';
    const run = Math.hypot(r.u - wu, r.v - wv) / 7;
    const spare = r.t - run;
    tennis.plan = { u: r.u + 0.35, v: r.v + 0.45, at: r.t, shot, charge: clamp(spare * 0.9, 0, 1) };
    if (tennis.hard) {
      tennis.plan.charge = clamp(0.2 + spare * 1.2, 0, 1);
      if (shot !== 'smash') tennis.plan.shot = proShot(yu, yv, spare, r.u);
    }
  }
  const plan = tennis.plan;
  plan.at -= dt;
  oppTo(plan.u, plan.v, tennis.hard ? PRO.run : 7.2, dt);
  if (plan.at < NPC_SWING && w.play!.move !== 'swing') {
    // (where it's coming to: they've planned to stand a step behind and beside it)
    const [bx, bz] = toWorld(plan.u - 0.35, plan.v - 0.45);
    startSwing(w, bx, bz, plan.at, plan.shot === 'smash');
  }
  // in reach: hit, when it's as near as it'll get (or right there), so the
  // racket's on it rather than swung at it from a step away
  const d = Math.hypot(f.u - wu, f.v - wv);
  const dNext = Math.hypot(f.u + f.vu * dt - wu, f.v + f.vv * dt - wv);
  const ripe = d < STRIKE || dNext >= d;
  if (d < REACH && ripe && f.u > 0 && f.h > 0.12 && f.h < 3 && (f.bounces > 0 || (f.u < 5 && !f.serve))) {
    if (!free(w)) return;
    const stretch = clamp((d - 0.6) / (REACH - 0.6), 0, 1);
    // aimed away from you
    let aimX = clamp(-yv / 3 + rand(-0.6, 0.6), -1, 1) * -1;
    let aimY = rand(-0.6, 0.9);
    if (tennis.hard) [aimX, aimY] = proAim(plan.shot, yv, stretch);
    // (the strike is the swing's nought: one met sooner than planned is swung at now)
    if (w.play!.move !== 'swing') startSwing(w, tennis.ball!.x, tennis.ball!.z, 0, f.h > 2.2);
    else if (w.play!.t < -0.03) w.play!.t = -0.03;
    struck(tennis.ball!);
    hit('them', plan.shot, plan.charge, stretch, aimX, aimY, f.u, f.v, f.h);
  } else if (f.by === 'you' && f.u > 0) {
    // the racket brought to it as it comes: as near as its line passes
    // them, how soon
    const b = tennis.ball!;
    const sp = Math.hypot(f.vu, f.vv) || 1;
    const along = Math.max(0, ((wu - f.u) * f.vu + (wv - f.v) * f.vv) / sp);
    const until = along / Math.max(3, sp);
    if (until < 0.3 && f.h < 3 && (f.bounces > 0 || f.u < 5)) {
      touch(w, 'racket', b.x, b.y, b.z, b.r, -1, strikeWeight(-until));
      // a lunge for one going by out of reach of the racket (its line, at
      // its nearest, further off than an arm and a racket)
      const cu = f.u + (f.vu / sp) * along;
      const cv = f.v + (f.vv / sp) * along;
      const off = Math.hypot(cu - wu, cv - wv);
      if (off > STRIKE && free(w)) {
        const step = Math.min(off - STRIKE * 0.85, LUNGE * dt);
        const [x1, z1] = toWorld(wu + ((cu - wu) / off) * step, wv + ((cv - wv) / off) * step);
        w.x = x1;
        w.z = z1;
      }
      // up off the ground for one over the racket's reach
      const hAt = f.h + f.vh * until - 4.9 * until * until;
      if (hAt > OVERHEAD && w.hop <= 0 && free(w) && until < Math.sqrt((2 * (hAt - OVERHEAD)) / 9.81) + 0.02) {
        w.vy = Math.min(3.2, Math.sqrt(2 * 9.81 * (hAt - OVERHEAD)) + 0.3);
        w.hop = 0.01;
      }
    }
  }
  // a comet coming: if they get it, it puts them down
  if (f.shot === 'comet' && d < REACH && f.by === 'you' && Math.random() < (tennis.hard ? PRO.flat : 0.5) && free(w)) {
    const [bx, bz] = toWorld(1, 0);
    const [ax, az] = toWorld(0, 0);
    knockPerson(w, (bx - ax) * 7, (bz - az) * 7, false);
    say('Blown back!', 'good');
  }
}

/* --- With somebody else (tennisNet.ts) ------------------------------------------------------------ */

/* Each page says what its own player does, and has the other's done here by
   the same code. There's only ever one of you a ball's coming to, and it's
   for them to say what becomes of it: put back, in, out, or past them. So
   nothing's ever claimed by both.

   What takes some doing is the time it takes to hear. Hit a ball at someone
   a tenth of a second away, and you'd see it go by them before you heard
   they'd put it back. So a ball you've hit is held up on its way, by just
   as long as word of it takes to get there and the answer to come back:
   it's with them, here, as they swing at it, there. One coming to you is
   never held up, nor moved: it leaves their racket as you hear of it. */

let net: Others | null = null;
/** Somebody's at the other end (and not the computer) */
const real = () => !!net && net.who[(net.me + 2) % 4] === 'them';
/** It's for this page to say what becomes of the ball: it was hit at you, or there's nobody else to */
const yours = () => !real() || tennis.flight?.by !== 'you';

/** What's said, first number in each: where you are; the racket going back;
    the ball tossed up; hit; a point; a fault; and how it all stands, to
    somebody who's been away */
const SAY = { at: 1, swing: 2, toss: 3, hit: 4, point: 5, fault: 6, state: 7 };
/** How many numbers there are to each of those, at the least (a swing that's a
    serve is three). One that's cut short isn't gone by: what's missing would
    be no number at all, and that gets into everything */
const LONG: Record<number, number> = { [SAY.at]: 6, [SAY.swing]: 3, [SAY.hit]: 15, [SAY.point]: 10, [SAY.fault]: 2, [SAY.state]: 10 };
const SWING_LONG = 5;
/** as far from the net as anything's said to be (m), and as fast as anything's said to go (m/s) */
const FAR = 60;
const FAST = 100;
const SHOTS: Shot[] = ['topspin', 'slice', 'flat', 'lob', 'drop', 'comet', 'smash', 'serve'];
const WHYS = ['Ace!', 'Winner!', 'Clean winner', 'Too good', 'Out', 'Into the net', 'Double fault'];
const FAULTS = ['Fault', 'Long', 'Net'];
/** how often they're told where you are (s) */
const TELL = 1 / 15;
/** a ball's held up by no more than this much of its speed, over no less than this long (s) */
const HELD_UP = 0.5;
const HELD_OVER = 0.3;
/** the crowd's serve (fieldPlay.ts) has the racket on the ball this far into it (s) */
const SERVE_MET = 0.88;

const NT = {
  /** where they were last heard to be (court frame), and how long ago */
  got: null as { u: number; v: number; up: number; vu: number; vv: number; age: number } | null,
  told: 0,
  /** which match between you it is, and the points played in it */
  game: 0,
  played: 0,
  /** they were there, when last we looked */
  there: false,
  /** how the point looks to have ended from here, when it's theirs to say */
  seems: null as (() => void) | null,
  /** how much longer the ball's to be held up (s), and what of its speed it has meanwhile */
  owed: 0,
  pace: 1,
  /** how long till their racket's on the ball they've tossed (s) */
  strike: Infinity,
  /** your toss went up of its own accord: nobody can keep the other waiting for ever */
  unasked: false,
};
/** what the computer's called, if it has to take over */
let computer = '';
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const tell = (...d: number[]) => net!.say(d.map(r4));

/** Into a match with somebody: `game`, which one it is between you */
export function startTennisNet(c: Pitch, n: Others, game: number) {
  const off = c.len / 2 + 1;
  startTennis(c, ...pitchWorld(c, n.me < 2 ? -off : off, 0));
  net = n;
  tennis.together = true;
  tennis.hard = false;
  computer = tennis.name;
  called();
  fresh(game);
  enter('intro');
}
/** Another, between the same two of you */
export function tennisMatch(game: number) {
  if (!net) return;
  fresh(game);
  enter('serve');
  say('New match', 'big');
}
/** (you take turns to serve first) */
function fresh(game: number) {
  Object.assign(tennis, { points: { you: 0, them: 0 }, games: { you: 0, them: 0 }, power: { you: 0, them: 0 }, winner: null, faults: 0 });
  tennis.server = (game % 2 === 0) === net!.me < 2 ? 'you' : 'them';
  Object.assign(NT, { got: null, told: 0, game, there: real(), played: 0, seems: null, owed: 0, strike: Infinity, unasked: false });
}
function called() {
  tennis.name = (real() && net!.names[(net!.me + 2) % 4]) || computer;
  // (a bag on their back, as you've got, if they're somebody)
  tennis.opp!.look.pack = real() ? 0 : -1;
}
/** They've gone, and the computer has their place; or they're back */
export function tennisWho() {
  if (!net || !tennis.on) return;
  const [was, there] = [tennis.name, real()];
  called();
  // (nothing to it, for this game: another match, say)
  if (there === NT.there) return;
  NT.there = there;
  if (!there) {
    NT.got = null;
    NT.owed = 0;
    tennis.plan = null;
    if (tennis.server === 'them' && tennis.phase === 'serve') tennis.toss = null;
    say(`${was} has gone. ${tennis.name} takes over`, 'info');
    // (it was theirs to say: well, it looked like this)
    const seems = NT.seems;
    NT.seems = null;
    if (tennis.phase === 'rally') seems?.();
  } else {
    sayState();
    if (tennis.phase !== 'over') enter('serve');
  }
  changed();
}

/** The score as either of you'd have it, the first of you first */
function standing(): number[] {
  const { points: p, games: g, server, winner } = tennis;
  const first = net!.me < 2;
  const by = (s: Side | null) => (s === null ? -1 : (s === 'you') === first ? 0 : 1);
  return [NT.played, ...(first ? [p.you, p.them, g.you, g.them] : [p.them, p.you, g.them, g.you]), by(server), by(winner)];
}
/** Whether it's a score at all, that they've said it stands at */
const isStanding = ([played, p0, p1, g0, g1, server, winner]: number[]) =>
  [played, p0, p1, g0, g1].every((v) => Number.isInteger(v) && v >= 0 && v < 1e4) && (server === 0 || server === 1) && (winner === -1 || winner === 0 || winner === 1);
function stands([played, p0, p1, g0, g1, server, winner]: number[]) {
  const first = net!.me < 2;
  const who = (k: number): Side => ((k === 0) === first ? 'you' : 'them');
  NT.played = played;
  tennis.points = first ? { you: p0, them: p1 } : { you: p1, them: p0 };
  tennis.games = first ? { you: g0, them: g1 } : { you: g1, them: g0 };
  tennis.server = who(server);
  tennis.winner = winner < 0 ? null : who(winner);
}
const sayState = () => tell(SAY.state, NT.game, tennis.faults, ...standing());

/** A ball you've hit: they're told, and it's held up till they can have answered */
function sentOff(f: Flight) {
  const e = court.end;
  const { landing } = tennis;
  tell(SAY.hit, f.u * e, f.v * e, f.h, f.vu * e, f.vv * e, f.vh, f.spin, SHOTS.indexOf(f.shot), f.charge, f.serve ? 1 : 0, f.box * e, landing!.u * e, landing!.v * e, tennis.faults);
  const [wu] = toLocal(tennis.opp!.x, tennis.opp!.z);
  const T = clamp((wu - f.u) / Math.max(1, f.vu), HELD_OVER, 2);
  // (there and back; but it's a frame in hand by then, being off again in the
  // same frame they heard, and seen here as it was the frame before we did)
  NT.owed = Math.max(0, 2 * net!.lag - 0.015);
  NT.pace = Math.max(HELD_UP, T / (T + NT.owed));
  NT.seems = null;
}
/** How much of a frame the ball in the air gets */
function flightTime(dt: number): number {
  if (NT.owed <= 0 || tennis.flight?.by !== 'you') return dt;
  const less = Math.min(NT.owed, dt * (1 - NT.pace));
  NT.owed -= less;
  return dt - less;
}

/** Where you are, for them, now and then */
function tellThem(dt: number, you: TennisYou, yu: number, yv: number) {
  NT.told -= dt;
  if (NT.told > 0) return;
  NT.told = TELL;
  const e = court.end;
  const [vu, vv] = toLocal(you.x + you.vx, you.z + you.vz);
  tell(SAY.at, yu * e, yv * e, Math.max(0, you.y - floorAt(you.x, you.z, you.y + 0.5).y), (vu - yu) * e, (vv - yv) * e);
}

/** What the other of you has said, `ago` (s) since */
export function hearTennis(d: number[], ago: number) {
  if (!net || !tennis.on || !real() || d.length < (LONG[d[0]] ?? 1)) return;
  net.lag += (Math.min(0.4, ago) - net.lag) * 0.1;
  const e = court.end;
  const w = tennis.opp!;
  switch (d[0]) {
    case SAY.at:
      NT.got = { u: within(d[1], FAR) * e, v: within(d[2], FAR) * e, up: clamp(d[3], 0, 3), vu: within(d[4], FAST) * e, vv: within(d[5], FAST) * e, age: 0 };
      return;
    case SAY.toss:
      if (tennis.server !== 'them' || tennis.phase === 'over') return;
      // (a hair ahead of you, coming to the point)
      if (tennis.phase !== 'serve') enter('serve');
      tennis.toss = { t: -TOSS_LIFT, h: HELD, vh: YOUR_TOSS };
      NT.strike = Infinity;
      setMove(w, 'serve', 0);
      return;
    case SAY.swing: {
      if (d[1] === 2) {
        NT.strike = clamp(d[2], 0, 5);
        setMove(w, 'serve');
        w.play!.t = Math.max(w.play!.t, SERVE_MET - NT.strike);
        return;
      }
      if (d.length < SWING_LONG) return;
      const [x, z] = toWorld(within(d[3], FAR) * e, within(d[4], FAR) * e);
      startSwing(w, x, z, d[2], d[1] === 1);
      return;
    }
    case SAY.hit:
      theyHit(d);
      return;
    case SAY.point: {
      // (one we've had, in how it all stood)
      if (tennis.phase === 'over' || d[3] <= NT.played || !isStanding(d.slice(3))) return;
      const why = WHYS[d[1]] ?? WHYS[1];
      NT.seems = null;
      if (why === 'Out') lineCall(false);
      award((d[2] === 0) === net.me < 2 ? 'you' : 'them', why, d.slice(3));
      return;
    }
    case SAY.fault:
      if (tennis.phase !== 'rally') return;
      NT.seems = null;
      if (d[1] !== 2) lineCall(true);
      faulted(FAULTS[d[1]] ?? FAULTS[0]);
      return;
    case SAY.state: {
      const [game, faults, ...told] = d.slice(1);
      if (game !== NT.game || !isStanding(told)) return;
      // (whoever's been here the longer has it right)
      if (told[0] < NT.played) sayState();
      else {
        tennis.faults = faults ? 1 : 0;
        stands(told);
      }
      NT.seems = null;
      enter(tennis.winner ? 'over' : 'serve');
    }
  }
}

/** They've hit it: off their racket now, as it was then */
function theyHit(d: number[]) {
  const e = court.end;
  const b = tennis.ball!;
  const w = tennis.opp!;
  const serve = d[10] === 1;
  if (tennis.phase === 'over' || (!serve && tennis.phase !== 'rally')) return;
  if (serve) {
    if (tennis.phase !== 'serve') enter('serve');
    tennis.faults = d[14] ? 1 : 0;
    tennis.phase = 'rally';
    tennis.t = 0;
  }
  const was = tennis.flight;
  const shot = SHOTS[d[8]] ?? 'topspin';
  const at = [b.x, b.y, b.z];
  tennis.flight = { u: within(d[1], FAR) * e, v: within(d[2], FAR) * e, h: within(d[3], FAR), vu: within(d[4], FAST) * e, vv: within(d[5], FAST) * e, vh: within(d[6], FAST), spin: within(d[7], 10), shot, by: 'them', charge: clamp(d[9], 0, 2), bounces: 0, serve, box: within(d[11], FAR) * e };
  const f = tennis.flight;
  tennis.landing = { u: within(d[12], FAR) * e, v: within(d[13], FAR) * e };
  tennis.lastShot = shot;
  tennis.toss = tennis.plan = NT.seems = null;
  NT.owed = 0;
  NT.strike = Infinity;
  [b.x, b.z] = toWorld(f.u, f.v);
  b.y = court.floor + f.h;
  // (eased there from where it had got to)
  const off = [at[0] - b.x, at[1] - b.y, at[2] - b.z];
  b.shift = Math.hypot(...off) < 5 ? [off[0], off[1], off[2]] : undefined;
  spinOff(f);
  struck(b);
  if (serve) {
    setMove(w, 'serve');
    w.play!.t = Math.max(w.play!.t, SERVE_MET);
    sfx('racket', b.x, b.y, b.z, 1.2 + f.charge * 0.4);
    changed();
    return;
  }
  if (w.play!.move !== 'swing') startSwing(w, b.x, b.z, 0, f.h > 2.2);
  else w.play!.t = Math.max(w.play!.t, -0.03);
  offRacket('them', shot, f.charge);
  if (was?.shot === 'comet') say('Blown back!', 'good');
}

/** The other of you, where they've got to */
function stepThem(dt: number) {
  const w = tennis.opp!;
  const p = w.play!;
  const g = NT.got;
  const b = tennis.ball!;
  if (!g || w.fall !== 0) return;
  g.age += dt;
  const on = Math.min(g.age, 0.25);
  const [x, z] = toWorld(Math.max(0.5, g.u + g.vu * on), g.v + g.vv * on);
  const [dx, dz] = [x - w.home[0], z - w.home[1]];
  const d = Math.hypot(dx, dz);
  // (put on their mark for the next point: run there, not slid)
  const go = d > 2.5 ? Math.min(d, 13 * dt) : d * (1 - Math.exp(-14 * dt));
  if (d > 1e-4) {
    w.home[0] += (dx / d) * go;
    w.home[1] += (dz / d) * go;
  }
  p.tx = w.home[0];
  p.tz = w.home[1];
  const pace = d > 2.5 ? 7.5 : Math.hypot(g.vu, g.vv);
  p.pace += (pace - p.pace) * Math.min(1, dt * 10);
  // facing the ball, and the net between points; or the way they're going, at a run
  const [nx, nz] = toWorld(-court.L, 0);
  p.face = tennis.flight ? yawTo(w.x, w.z, b.x, b.z) : yawTo(w.x, w.z, nx, nz);
  const stroke = p.move === 'swing' || p.move === 'serve';
  w.home[2] = !stroke && p.pace > 3.2 ? Math.atan2(...((d > 2.5 ? [dx, dz] : worldWay(g.vu, g.vv)) as [number, number])) : p.face;
  w.vy = 0;
  w.hop += ((g.age < 0.4 ? g.up : 0) - w.hop) * (1 - Math.exp(-24 * dt));
  if (w.hop < 0.01) w.hop = 0;
}

/** With the ball on its way to them: their racket brought to it, if it's coming */
function reachForIt() {
  const w = tennis.opp!;
  const f = tennis.flight!;
  if (f.by !== 'you' || w.play!.move !== 'swing' || w.play!.t > 0) return;
  const b = tennis.ball!;
  touch(w, 'racket', b.x, b.y, b.z, b.r, -1, strikeWeight(w.play!.t));
}

/** Their toss: as yours goes, till they've hit it, or let it drop */
function theirToss(dt: number) {
  const b = tennis.ball!;
  const w = tennis.opp!;
  const toss = tennis.toss;
  if (!toss) {
    holdBallAt(w);
    return;
  }
  const up = stepToss(toss, dt);
  overThem(up);
  if (toss.t >= 0 && toss.t < dt) spinAlong(b, Math.sin(w.yaw), Math.cos(w.yaw), SPIN_TOSS);
  if (toss.t < 0) touch(w, 'hold', b.x, b.y, b.z, b.r, 1, 1);
  else if (toss.t < 0.12) touch(w, 'hold', b.x, b.y, b.z, b.r, 1, 1 - toss.t / 0.12);
  // (the racket stays cocked till it's heard to be on its way)
  if (NT.strike === Infinity) w.play!.t = Math.min(w.play!.t, SERVE_MET - SERVE_WIND - 0.04);
  else {
    // (and waits up there for the ball to be gone, if that's a moment late)
    w.play!.t = Math.min(w.play!.t, SERVE_MET);
    touch(w, 'racket', b.x, b.y, b.z, b.r, -1, strikeWeight(-Math.max(0, (NT.strike -= dt))));
  }
  if (toss.t > 0 && toss.h < HELD) {
    tennis.toss = null;
    setMove(w, 'ready');
  }
}

/* --- Points, games, the match ------------------------------------------------------------------ */

function pointTo(who: Side, why: string) {
  if (tennis.phase !== 'rally') return;
  if (!yours()) {
    NT.seems ??= () => pointTo(who, why);
    return;
  }
  award(who, why);
  if (real()) tell(SAY.point, WHYS.indexOf(why), (who === 'you') === net!.me < 2 ? 0 : 1, ...standing());
}
/** The point's theirs, or yours (`told`: and how that leaves things, if it was the other of you who said so) */
function award(who: Side, why: string, told?: number[]) {
  tennis.faults = 0;
  const p = tennis.points;
  p[who]++;
  NT.played++;
  const other: Side = who === 'you' ? 'them' : 'you';
  let gameOver = false;
  if (p[who] >= 4 && p[who] - p[other] >= 2) {
    gameOver = true;
    tennis.games[who]++;
    tennis.points = { you: 0, them: 0 };
    tennis.server = tennis.server === 'you' ? 'them' : 'you';
  }
  if (told) stands(told);
  NT.owed = 0;
  tennis.phase = 'point';
  tennis.t = 0;
  tennis.plan = null;
  tennis.pending = null;
  tennis.landing = null;
  setPose('none');
  sfx('point', tennis.ball!.x, tennis.ball!.y, tennis.ball!.z, who === 'you' ? 1 : 0);
  if (who === 'you') {
    sfx('cheer', tennis.ball!.x, tennis.ball!.y, tennis.ball!.z, 0.6);
    cheerBench(court.c!, 0.5);
  }
  if (tennis.games[who] >= GAMES) tennis.winner = who;
  const g = tennis.games;
  const line = gameOver ? (who === 'you' ? `Game you · ${g.you}–${g.them}` : `Game ${tennis.name} · ${g.you}–${g.them}`) : pointsText();
  say(`${why} · ${line}`, who === 'you' ? (why === 'Ace!' || why.includes('inner') ? 'big' : 'good') : 'bad');
}

/** For the tests */
export const tennisInside = { net: () => net, real, local: (x: number, z: number) => toLocal(x, z), owed: () => NT.owed };
