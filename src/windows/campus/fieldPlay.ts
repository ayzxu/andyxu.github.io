/* fieldPlay — people at play on the fields: joggers running laps in
   Gesling's lanes, pickup basketball round a hoop (one shoots, the rest
   jostle for the rebound, whoever gets it dribbles out and shoots), tennis
   rallies, and a soccer kick-about passing a ball round a ring. They're
   crowd people (crowdSim.ts), standing about as far as it knows, whose spot
   this moves every frame: so they react to being bumped, hit or waved at
   just as everyone else does, and the game waits for them. The balls are
   real (ballPhysics.ts), except a rally's, which is flown along its arcs. */

import { Act, blank, people, type Person } from './crowdSim';
import { floorAt, PITCHES, TRACK } from './world';
import { pitchLocal, pitchWorld, trackLoop, type Pitch } from './pitches';
import { HOOPS, type Hoop } from './venues';
import { ballClock, balls, flyBall, gripFlat, launch, makeBall, quirk, returnHome, shotAt, spinAlong, stillBall, turnBall, turnHeld, type Ball } from './ballPhysics';
import { sfx } from './sfx';
import { armsAt, bodyAt, HANG_ARMS, NPC_DUNK, offRim, type Arm as DunkArm, type DunkId } from './dunks';
import { CHANNELS, Ch, cheerFrame, fadeFor, lawnFrame, readyFrame, SPIKE_HIT } from './lawnMoves';
import { CROUCH } from './footwork';
import { motionOf } from './npcMotion';
import { rackets, strikeWeight, touch } from './contact';
import { sim } from './sim';
import { partyAt, partyFrame, type Party } from './celebrate';
import { STILL, keepAt, stanceAt, stanceWay, type Dive, type Stance } from './keeping';

export type Move =
  | 'none'
  | 'ready'
  | 'dribble'
  | 'hold'
  | 'shoot'
  | 'swing'
  | 'serve'
  | 'kick'
  | 'defend'
  | 'block'
  | 'cheer'
  /** the lawn games (volleyball, spikeball): a forearm pass, an overhead
      set, a jumping spike, a one-handed slap down at a spikeball net, a
      spikeball serve (the toss, the hand cocked to slap it), and a dig at
      full stretch, back up onto the feet after (lawnMoves.ts) */
  | 'bump'
  | 'set'
  | 'spike'
  | 'slap'
  | 'underhand'
  | 'floater'
  | 'dive'
  /** after a point: a fist pumped, a few claps, bent over with the hands on the knees */
  | 'pump'
  | 'clap'
  | 'slump'
  /** people out on the grass (campusLife.ts): a backhand frisbee throw, a
      football's overhand spiral, hands out to catch, bending down to pick
      something up, a footbag kicked up off the inside of the left or right
      foot, a cornhole bag's underhand toss, yoga holds (arms up, a forward
      fold, a warrior lunge, tree, a seated forward stretch), and sitting on
      the grass: just sitting, typing on a laptop, reading a book */
  | 'throwDisc'
  | 'spiral'
  | 'catch'
  | 'pickup'
  | 'footbagL'
  | 'footbagR'
  | 'bagToss'
  | 'yogaUp'
  | 'yogaFold'
  | 'yogaWarrior'
  | 'yogaTree'
  | 'yogaSeat'
  | 'sit'
  | 'type'
  | 'read'
  // the 2-on-2: a dunk, hanging off the rim, a shove, a swipe at the ball, a chest pass
  | 'dunk'
  | 'hang'
  | 'shove'
  | 'swipe'
  | 'pass'
  // a penalty shootout: a keeper set or diving, hands on the head after a miss
  | 'save'
  | 'rue'
  /** and the rest of how a footballer carries on (celebrate.ts) */
  | 'soar'
  | Party;

/** What a player's doing, on top of what crowdSim.ts knows */
export type Play = {
  /** their speed over the ground now (crowdSim.ts strides to it) */
  pace: number;
  move: Move;
  /** seconds into the move */
  t: number;
  /** where they're heading and how fast, and which way to face there */
  tx: number;
  tz: number;
  speed: number;
  face: number;
  /** the 2-on-2: the dribbling hand (1 right, −1 left), how high the ball
      is in its bounce (0 at the floor, 1 in the hand), how far through a
      crossover (−1: none), and the dunk they're throwing down */
  hand?: 1 | -1;
  bounce?: number;
  cross?: number;
  style?: DunkId;
  /** in goal: the dive (keeping.ts), and how far it has them tipped over
      (radians, + to their right) */
  save?: Dive | null;
  roll?: number;
  /** and on the line before one: along it, how low they're set (keeping.ts) */
  stance?: Stance;
  /** tennis: the stroke they're playing (the swing's clock is seconds from
      the strike: it starts before nought) */
  stroke?: Stroke;
  /** the fade from one move into the next (sportPose): how far in and how
      long it takes (seconds, 0: not yet known), when it last looked, the
      pose it fades from and the last one drawn; kept by sportPose, made the
      first time it's needed */
  /** the volleyball's players: their bodies are lawnBody.ts's (one move
      flows into the next, the feet stay where they're put, the eyes on
      `eyes`); `run`: how much they're running, not shuffling (0 … 1);
      `easy`: how much they're between points, stood and walking about as anyone does (0 … 1) */
  flow?: boolean;
  run?: number;
  easy?: number;
  eyes?: [number, number, number] | null;
  fade?: number;
  fadeFor?: number;
  fadeAt?: number;
  poses?: Float32Array;
};

/** A tennis stroke: on the racket's side, across the body, or overhead */
export type Stroke = 'fore' | 'back' | 'over';
/** How long before the strike a swing starts, and after it that it's done, seconds */
export const SWING_LEAD = 0.45;
export const SWING_OVER = 0.42;

/**
 * Start `w`'s swing at a ball that'll be met at (bx, bz) in `lead` seconds:
 * a forehand if it's on their racket's side (the right) or dead ahead, a
 * backhand across them, overhead for one up high. The move's clock runs
 * from −lead, so the strike is at nought.
 */
export function startSwing(w: Person, bx: number, bz: number, lead: number, high = false) {
  const p = w.play!;
  // (their right: crowdSim.ts faces along (sin, cos), the right arm on −x)
  const right = (bx - w.x) * -Math.cos(w.yaw) + (bz - w.z) * Math.sin(w.yaw);
  p.stroke = high ? 'over' : right > -0.12 ? 'fore' : 'back';
  setMove(w, 'swing', Math.max(0, Math.min(SWING_LEAD, lead)));
}

/** Room in the crowd for the players */
export const PLAY_ROOM = 40;

const GRAVITY = 9.81;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** yaw toward a point: crowdSim.ts's convention, forward = (sin, cos) */
export const yawTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);

export function player(x: number, z: number, face: number): Person {
  const w = blank('stand');
  w.look.pack = -1;
  w.look.shorts = Math.random() < 0.8;
  w.look.sleeves = Math.random() < 0.2;
  w.look.style = w.look.style === 3 ? 0 : w.look.style;
  w.home = [x, z, face];
  w.x = w.rx = x;
  w.z = w.rz = z;
  w.y = floorAt(x, z).y;
  w.yaw = face;
  w.play = { pace: 0, move: 'none', t: 0, tx: x, tz: z, speed: 0, face };
  people.push(w);
  return w;
}

/** Free to play: not reacting to anything, on their feet, on their spot */
export const free = (w: Person) => w.react === Act.None && w.fall === 0 && w.hop === 0 && Math.hypot(w.ox, w.oz) < 0.6;

/** Walk (or run) their spot toward where they're heading */
export function steer(w: Person, dt: number) {
  const p = w.play!;
  if (!free(w)) {
    p.pace = 0;
    return;
  }
  const dx = p.tx - w.home[0];
  const dz = p.tz - w.home[1];
  const d = Math.hypot(dx, dz);
  const step = Math.min(d, p.speed * dt);
  if (step > 1e-4) {
    w.home[0] += (dx / d) * step;
    w.home[1] += (dz / d) * step;
  }
  const pace = dt > 0 ? step / dt : 0;
  p.pace += (pace - p.pace) * Math.min(1, dt * 8);
  // facing the way they go, and where they want to look once they're there
  const mo = motionOf(w);
  if (!mo) {
    w.home[2] = p.pace > 1.2 && d > 0.4 ? Math.atan2(dx, dz) : p.face;
    return;
  }
  // (a basketball player: turned to run only once they're really going
  // somewhere, and back once they've nearly got there, not flipping round
  // and back as they speed up and slow down; a defender in their stance
  // slides and backpedals, still facing their man)
  if (mo.runFace) mo.runFace = p.pace > 0.9 && d > 0.3;
  else mo.runFace = p.pace > 1.6 && d > 1.2 && mo.move !== 'defend';
  w.home[2] = mo.runFace ? Math.atan2(dx, dz) : p.face;
}

/** A dribble's clock starts here: the ball up in the hand, at the top of
    its bounce (|sin(t · 7.5)| = 1), so a catch or a check doesn't send it
    straight to the floor */
export const DRIBBLE_TOP = Math.PI / 2 / 7.5;

/** A new move starts from the top (fading in from what they were doing);
    the same one again carries on, unless `lead` is given: then it starts
    again `lead` seconds before its moment (a lawn game's touch, see
    lawnMoves.ts LAWN_LEAD), so its wind-up plays first */
export function setMove(w: Person, move: Move, lead?: number) {
  const p = w.play!;
  if (p.move !== move || lead !== undefined) {
    p.move = move;
    p.t = move === 'dribble' && lead === undefined ? DRIBBLE_TOP : -(lead ?? 0);
    if (p.poses) {
      // from the pose last drawn
      p.poses.copyWithin(0, POSE_N, POSE_N * 2);
      p.fade = 0;
      p.fadeFor = 0;
      p.fadeAt = p.t;
    }
  }
}

/** Their hands, about where a ball would be held: forward, up */
export function hands(w: Person, forward: number, up: number, right = 0): [number, number, number] {
  const k = w.look.size;
  const fx = Math.sin(w.yaw + w.spin);
  const fz = Math.cos(w.yaw + w.spin);
  return [w.x + fx * forward * k - fz * right * k, w.y + up * k, w.z + fz * forward * k + fx * right * k];
}

export function holdAt(b: Ball, at: [number, number, number]) {
  [b.x, b.y, b.z] = at;
  b.vx = b.vy = b.vz = 0;
}

/* --- The games ------------------------------------------------------------------------- */

type Joggers = { kind: 'jog'; loops: { x: number; z: number; s: number }[][]; runners: { w: Person; lane: number; s: number; speed: number }[] };

type Hoops = {
  kind: 'hoops';
  hoop: Hoop;
  ball: Ball;
  players: Person[];
  holder: Person | null;
  state: 'loose' | 'bring' | 'shoot';
  t: number;
  /** where the holder shoots from; where each of the rest hangs about */
  spot: [number, number];
  posts: Map<Person, [number, number]>;
  chaser: Person | null;
  lost: number;
};

type Path = { x0: number; y0: number; z0: number; bx: number; bz: number; x1: number; z1: number; t1: number; t2: number; vy1: number; vy2: number; net: boolean };
type Rally = {
  kind: 'tennis';
  court: Pitch;
  ball: Ball;
  /** at the −u end, and the +u end */
  players: [Person, Person];
  hitter: 0 | 1;
  server: 0 | 1;
  state: 'serve' | 'fly' | 'dead';
  t: number;
  path: Path | null;
  bounced: boolean;
  shots: number;
  limit: number;
};

type Kickabout = {
  kind: 'soccer';
  cx: number;
  cz: number;
  ball: Ball;
  players: Person[];
  spots: Map<Person, [number, number]>;
  holder: Person | null;
  target: Person | null;
  state: 'trap' | 'pass' | 'loose';
  t: number;
  wait: number;
  lost: number;
};

export type Game = Joggers | Hoops | Rally | Kickabout;
export const games: Game[] = [];

/** Fill the fields: called after crowdSim.ts's populate, which empties `people` */
export function joinGames() {
  games.length = 0;
  for (let i = balls.length - 1; i >= 0; i--) if (!balls[i].free) balls.splice(i, 1);

  // joggers in the inside lanes, running anticlockwise (turning left)
  if (TRACK) {
    const loops = [0, 1, 2, 3].map((k) => {
      const loop = trackLoop(TRACK!, (k + 0.5) * TRACK!.lane, 1.5);
      // which way round turns left: x east, z south, a left turn has a negative cross
      let turn = 0;
      for (let i = 2; i < loop.length; i++) {
        const ax = loop[i - 1].x - loop[i - 2].x;
        const az = loop[i - 1].z - loop[i - 2].z;
        const bx = loop[i].x - loop[i - 1].x;
        const bz = loop[i].z - loop[i - 1].z;
        turn += ax * bz - az * bx;
      }
      if (turn > 0) {
        loop.reverse();
        const total = loop[0].s;
        for (const p of loop) p.s = total - p.s;
      }
      return loop;
    });
    const runners: Joggers['runners'] = [];
    for (let k = 0; k < 6; k++) {
      const lane = k % 4;
      const loop = loops[lane];
      const s = Math.random() * loop[loop.length - 1].s;
      const at = alongLoop(loop, s);
      runners.push({ w: player(at[0], at[1], 0), lane, s, speed: rand(2.7, 3.9) });
    }
    games.push({ kind: 'jog', loops, runners });
  }

  // pickup basketball at one hoop of each court
  const courts = PITCHES.filter((p) => p.kind === 'basketball');
  for (const c of courts) {
    const hoop = HOOPS.find((h) => h.court === c && h.side === 1);
    if (!hoop) continue;
    const n = 2 + Math.floor(Math.random() * 4);
    const players: Person[] = [];
    for (let k = 0; k < n; k++) {
      const [x, z] = spotNear(hoop, 1.8, 5.5);
      players.push(player(x, z, yawTo(x, z, hoop.x, hoop.z)));
    }
    const [bx, bz] = spotNear(hoop, 1, 2);
    const ball = makeBall('basket', bx, floorAt(bx, bz).y + 0.12, bz, false);
    balls.push(ball);
    const posts = new Map<Person, [number, number]>();
    for (const w of players) posts.set(w, spotNear(hoop, 1.5, 4));
    games.push({ kind: 'hoops', hoop, ball, players, holder: null, state: 'loose', t: 0, spot: spotNear(hoop, 2.5, 6.5), posts, chaser: null, lost: 0 });
  }

  // a rally on two of the tennis courts
  const courtsT = PITCHES.filter((p) => p.kind === 'tennis');
  for (const c of [courtsT[0], courtsT[4]]) {
    if (!c) continue;
    const L = c.len / 2;
    const a = player(...pitchWorld(c, -L - 1, 0), 0);
    const b = player(...pitchWorld(c, L + 1, 0), 0);
    rackets.add(a);
    rackets.add(b);
    const [x, z] = pitchWorld(c, -L - 1, 0);
    const ball = makeBall('tennis', x, floorAt(x, z).y + 1, z, false);
    balls.push(ball);
    games.push({ kind: 'tennis', court: c, ball, players: [a, b], hitter: 0, server: 0, state: 'dead', t: 1, path: null, bounced: false, shots: 0, limit: 6 });
  }

  // a kick-about in one half of the soccer pitch
  const pitch = PITCHES.find((p) => p.kind === 'soccer');
  if (pitch) {
    const [cx, cz] = pitchWorld(pitch, -pitch.len / 4, 0);
    const n = 3 + Math.floor(Math.random() * 2);
    const players: Person[] = [];
    const spots = new Map<Person, [number, number]>();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rand(-0.3, 0.3);
      const r = rand(6.5, 9.5);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const w = player(x, z, yawTo(x, z, cx, cz));
      players.push(w);
      spots.set(w, [x, z]);
    }
    const ball = makeBall('soccer', cx, floorAt(cx, cz).y + 0.11, cz, false);
    balls.push(ball);
    games.push({ kind: 'soccer', cx, cz, ball, players, spots, holder: null, target: null, state: 'loose', t: 0, wait: 1, lost: 0 });
  }
}

function alongLoop(loop: { x: number; z: number; s: number }[], s: number): [number, number, number] {
  const total = loop[loop.length - 1].s;
  s = ((s % total) + total) % total;
  let lo = 0;
  let hi = loop.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (loop[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = loop[lo];
  const b = loop[hi];
  const t = (s - a.s) / (b.s - a.s || 1);
  return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, Math.atan2(b.x - a.x, b.z - a.z)];
}

/** A spot in front of a hoop, between `near` and `far` metres out */
function spotNear(h: Hoop, near: number, far: number): [number, number] {
  const a = rand(-1.25, 1.25);
  const d = rand(near, far);
  const nx = h.nx * Math.cos(a) - h.nz * Math.sin(a);
  const nz = h.nx * Math.sin(a) + h.nz * Math.cos(a);
  return [h.x + nx * d, h.z + nz * d];
}

/* --- One frame of play -------------------------------------------------------------------- */

/** Where you are, so far-off games can sleep, and whether you're holding a
    game's ball (then they wait for it) */
export type Watcher = { x: number; z: number; holding: Ball | null };

export function stepGames(dt: number, you: Watcher) {
  if (dt <= 0) return;
  for (const g of games) {
    const p0 = g.kind === 'jog' ? g.runners[0]?.w : g.kind === 'tennis' ? g.players[0] : g.players[0];
    if (p0 && Math.hypot(p0.x - you.x, p0.z - you.z) > 320) continue;
    if (g.kind === 'jog') stepJog(g, dt);
    else if (g.kind === 'hoops' && benched.has(g.hoop.court)) stepBench(g, dt);
    else if (g.kind === 'hoops') stepHoops(g, dt, you);
    else if (g.kind === 'tennis' && benched.has(g.court)) stepRallyBench(g, dt);
    else if (g.kind === 'tennis') stepRally(g, dt);
    else stepKick(g, dt, you);
  }
}

function stepJog(g: Joggers, dt: number) {
  for (const r of g.runners) {
    const w = r.w;
    const p = w.play!;
    if (!free(w)) {
      p.pace = 0;
      continue;
    }
    r.s += r.speed * dt;
    const [x, z, yaw] = alongLoop(g.loops[r.lane], r.s);
    w.home[0] = x;
    w.home[1] = z;
    w.home[2] = yaw;
    p.face = yaw;
    p.tx = x;
    p.tz = z;
    p.pace += (r.speed - p.pace) * Math.min(1, dt * 3);
    p.move = 'none';
  }
}

function stepHoops(g: Hoops, dt: number, you: Watcher) {
  const h = g.hoop;
  const b = g.ball;
  g.t += dt;
  for (const w of g.players) w.play!.t += dt;
  // a holder who's been knocked about drops it
  if (g.holder && !free(g.holder)) {
    const w = g.holder;
    launch(b, rand(-1.5, 1.5), 1.5, rand(-1.5, 1.5), w);
    setMove(w, 'none');
    g.holder = null;
    g.state = 'loose';
  }
  const yours = you.holding === b || b.held === 'you';
  if (yours) g.state = 'loose';

  if (g.state === 'loose') {
    if (g.t > 0.5 || !g.chaser) {
      g.t = 0;
      // whoever's nearest goes for it, if it's not too far off (or yours)
      let best: Person | null = null;
      let bd = 28;
      if (!yours && b.y - floorAt(b.x, b.z, b.y).y < 2.4)
        for (const w of g.players) {
          const d = Math.hypot(w.x - b.x, w.z - b.z);
          if (free(w) && d < bd) {
            bd = d;
            best = w;
          }
        }
      g.chaser = best;
    }
    // too far gone for too long: someone fetches a spare
    const away = Math.hypot(b.x - h.x, b.z - h.z);
    g.lost = !yours && away > 28 ? g.lost + dt : 0;
    if (g.lost > 8) {
      g.lost = 0;
      returnHome(b);
    }
    for (const w of g.players) {
      const p = w.play!;
      if (yours) {
        // they wait, watching you
        p.tx = w.home[0];
        p.tz = w.home[1];
        p.face = yawTo(w.x, w.z, you.x, you.z);
        setMove(w, 'ready');
      } else if (w === g.chaser) {
        p.tx = b.x - (b.x - w.x) * 0.15;
        p.tz = b.z - (b.z - w.z) * 0.15;
        p.speed = 4.4;
        p.face = yawTo(w.x, w.z, b.x, b.z);
        setMove(w, 'none');
        const close = Math.hypot(w.x - b.x, w.z - b.z) < 0.6 && b.y - floorAt(b.x, b.z, b.y).y < 1.4 && Math.hypot(b.vx, b.vz) < 6;
        if (close && free(w)) {
          // got it: off to a spot to shoot from
          b.held = w;
          g.holder = w;
          g.chaser = null;
          g.state = 'bring';
          g.spot = spotNear(h, 2.4, 6.8);
          setMove(w, 'dribble');
        }
      } else {
        hangAbout(g, w, dt);
      }
      steer(w, dt);
    }
  } else if (g.state === 'bring' || g.state === 'shoot') {
    const w = g.holder!;
    const p = w.play!;
    for (const o of g.players) {
      if (o !== w) {
        hangAbout(g, o, dt);
        steer(o, dt);
      }
    }
    if (g.state === 'bring') {
      p.tx = g.spot[0];
      p.tz = g.spot[1];
      p.speed = 2.6;
      p.face = yawTo(g.spot[0], g.spot[1], h.x, h.z);
      steer(w, dt);
      // bounce, bounce
      const k = Math.abs(Math.sin(p.t * 6.5));
      // (the hand rides it, in time)
      p.bounce = k;
      p.hand = 1;
      const at = hands(w, 0.48, 0, 0.18);
      const floor = floorAt(at[0], at[2], w.y + 0.5).y;
      holdAt(b, [at[0], floor + b.r + k * 0.78, at[2]]);
      turnHeld(b, dt, true, Math.sin(w.yaw), Math.cos(w.yaw), p.pace);
      if (k < 0.08 && p.t > 0.1 && Math.abs(Math.sin((p.t - dt) * 6.5)) >= 0.08) sfx('bounce', b.x, b.y, b.z, 0.5);
      if (Math.hypot(w.home[0] - g.spot[0], w.home[1] - g.spot[1]) < 0.25) {
        g.state = 'shoot';
        setMove(w, 'shoot');
        p.face = yawTo(w.x, w.z, h.x, h.z);
        w.home[2] = p.face;
      }
    } else {
      p.pace = 0;
      w.home[2] = yawTo(w.x, w.z, h.x, h.z);
      // gathered at the chest, then up over the head, and away
      const k = Math.min(1, p.t / 0.5);
      holdAt(b, hands(w, 0.32 - 0.1 * k, 1.15 + 1.0 * k));
      turnHeld(b, dt, false, 0, 1);
      if (p.t >= 0.5) {
        const dist = Math.hypot(h.x - b.x, h.z - b.z);
        const [vx, vy, vz] = shotAt(b.x, b.y, b.z, h, 0.1 + dist * 0.032, rand(0.88, 1.02));
        launch(b, vx, vy, vz, w);
        b.shotFrom = dist;
        g.holder = null;
        g.state = 'loose';
        g.t = -0.6; // give it a moment in the air before anyone chases
        g.chaser = null;
        // everyone else picks a new place to wait for the rebound
        for (const o of g.players) if (o !== w) g.posts.set(o, spotNear(h, 1.4, 3.6));
      }
    }
  }
  // the shooter holds the follow-through a moment
  for (const w of g.players) {
    const p = w.play!;
    if (p.move === 'shoot' && g.holder !== w && p.t > 0.95) setMove(w, 'none');
    if (p.move === 'dribble' && g.holder !== w) setMove(w, 'none');
    if (p.move === 'none' && p.pace < 0.3 && g.holder !== w && g.chaser !== w) setMove(w, 'ready');
    if (p.move === 'ready' && p.pace > 1) setMove(w, 'none');
  }
}

/* --- A court taken over (by a 2-on-2, hoopsGame.ts): its pickup game waits
   on the sideline, watching, their ball at their feet ------------------------------------ */

/** Courts whose pickup game is sat out */
export const benched = new Set<Pitch>();

/** Hand the court back: the waiting players go back to their game */
export function unbench(court: Pitch) {
  benched.delete(court);
  for (const g of games) {
    if (g.kind === 'tennis' && g.court === court) {
      g.state = 'dead';
      g.t = 1;
      g.path = null;
      continue;
    }
    if (g.kind !== 'hoops' || g.hoop.court !== court) continue;
    if (g.ball.held === 'script') g.ball.held = null;
    g.holder = null;
    g.state = 'loose';
    g.chaser = null;
  }
}

/** A rally sat out: both players by the side of the court, the ball in hand */
function stepRallyBench(g: Rally, dt: number) {
  const c = g.court;
  g.players.forEach((w, k) => {
    const p = w.play!;
    p.t += dt;
    // (past the run-off, which the game you're playing has taken: keepOff.ts)
    const [x, z] = pitchWorld(c, (k ? 1 : -1) * 2.5, c.wid / 2 + c.run[1] + BENCH_OUT);
    p.tx = x;
    p.tz = z;
    p.speed = 3;
    p.face = yawTo(w.x, w.z, c.x, c.z);
    steer(w, dt);
    if (p.move === 'cheer' && p.t > 1.4) setMove(w, 'none');
    if (p.move !== 'cheer') setMove(w, p.pace < 0.3 ? 'ready' : 'none');
  });
  g.ball.held = 'script';
  // (in the hand that isn't holding the racket)
  holdAt(g.ball, hands(g.players[0], 0.3, 0.95, -0.2));
  stillBall(g.ball, dt);
  turnBall(g.ball, dt);
  touch(g.players[0], 'hold', g.ball.x, g.ball.y, g.ball.z, g.ball.r, 1);
}

/** Where the watchers stand: along the near sideline of the half in play */
function benchSpot(g: Hoops, k: number): [number, number] {
  const c = g.hoop.court;
  const [hu] = pitchLocal(c, g.hoop.x, g.hoop.z);
  const u = Math.sign(hu || 1) * (c.len / 2) * (0.2 + 0.16 * k);
  // (past the run-off, which the game you're playing has taken: keepOff.ts)
  return pitchWorld(c, u, c.wid / 2 + c.run[1] + BENCH_OUT + (k % 2) * 0.5);
}

/** How far past a court's run-off its benched pickup players wait (m) */
const BENCH_OUT = 0.9;

function stepBench(g: Hoops, dt: number) {
  const b = g.ball;
  g.holder = null;
  g.players.forEach((w, k) => {
    const p = w.play!;
    p.t += dt;
    const [x, z] = benchSpot(g, k);
    p.tx = x;
    p.tz = z;
    p.speed = 3;
    p.face = yawTo(w.x, w.z, g.hoop.x, g.hoop.z);
    steer(w, dt);
    if (p.move === 'cheer' && p.t > 1.4) setMove(w, 'none');
    if (p.move !== 'cheer') setMove(w, p.pace < 0.3 ? 'hold' : 'none');
  });
  // their ball, tucked under the first one's arm
  const w = g.players[0];
  if (w && b.held !== 'you') {
    b.held = 'script';
    holdAt(b, hands(w, 0.25, 1.0, 0.22));
  }
}

/** The people watching from the bench jump up for a basket */
export function cheerBench(court: Pitch, keen = 0.7) {
  for (const g of games) {
    if (!(g.kind === 'hoops' && g.hoop.court === court) && !(g.kind === 'tennis' && g.court === court)) continue;
    for (const w of g.players) {
      if (Math.random() > keen || !free(w)) continue;
      setMove(w, 'cheer');
      w.vy = 2 + Math.random() * 1.2;
      w.hop = 0.01;
    }
  }
}

/** Not on the ball: shuffle about a spot under the hoop, watching the ball */
function hangAbout(g: Hoops, w: Person, dt: number) {
  const p = w.play!;
  let spot = g.posts.get(w);
  if (!spot || Math.random() < dt * 0.15) {
    spot = spotNear(g.hoop, 1.4, 4.2);
    g.posts.set(w, spot);
  }
  p.tx = spot[0];
  p.tz = spot[1];
  p.speed = 2.2;
  p.face = yawTo(w.x, w.z, g.ball.x, g.ball.z);
}

/* tennis: the ball flown along arcs, bounce and all */

function rallyPath(g: Rally, from: 0 | 1, x0: number, y0: number, z0: number, serve: boolean, net: boolean): Path {
  const c = g.court;
  const L = c.len / 2;
  const s = from === 0 ? 1 : -1; // the way the ball goes, along u
  const [u0, v0] = pitchLocal(c, x0, z0);
  // where it lands: in the service box on a serve, deep otherwise; or the net
  const bu = net ? -s * 0.15 : serve ? s * rand(3.5, 6.2) : s * rand(5, L - 1);
  const bv = net ? v0 * 0.5 : serve ? -Math.sign(v0 || 1) * rand(0.6, 3.6) : rand(-4.2, 4.2);
  const [bx, bz] = pitchWorld(c, bu, bv);
  // and where the other player meets it, after the bounce
  const u1 = s * (L + rand(0.4, 1.6));
  const v1 = Math.max(-5.6, Math.min(5.6, bv + (bv - v0) * 0.45));
  const [x1, z1] = pitchWorld(c, u1, v1);
  const d1 = Math.hypot(bu - u0, bv - v0);
  let t1 = d1 / (serve ? rand(19, 24) : rand(13, 18));
  const yEnd = net ? 0.55 : 0;
  let vy1 = (yEnd - y0 + (GRAVITY * t1 * t1) / 2) / t1;
  // over the net (0.92 m in the middle) with room to spare, or slow it down
  if (!net) {
    for (let k = 0; k < 8; k++) {
      const tn = t1 * Math.max(0, Math.min(1, (0 - u0) / (bu - u0 || 1)));
      if (y0 + vy1 * tn - (GRAVITY * tn * tn) / 2 > 1.2) break;
      t1 *= 1.12;
      vy1 = (yEnd - y0 + (GRAVITY * t1 * t1) / 2) / t1;
    }
  }
  const d2 = Math.hypot(u1 - bu, v1 - bv);
  const t2 = net ? 0 : d2 / rand(8, 11);
  const vy2 = net ? 0 : (0.95 + (GRAVITY * t2 * t2) / 2) / t2;
  return { x0, y0, z0, bx, bz, x1, z1, t1, t2, vy1, vy2, net };
}

/** Off the racket along its path, turning: a serve and a drive over the top
    (as in tennisGame.ts), and now and then a slice, back under itself. (Which
    is only how it looks: from where it was hit, not off the games' dice.) */
function spinRally(b: Ball, p: Path, serve: boolean) {
  const n = quirk(p.x0 * 7.3 + p.z0);
  spinAlong(b, p.bx - p.x0, p.bz - p.z0, serve ? 10 : n < 0.2 ? -14 : 17 + 9 * n, 5 * (n - 0.5));
}

function stepRally(g: Rally, dt: number) {
  const c = g.court;
  const L = c.len / 2;
  const b = g.ball;
  g.t += dt;
  for (const w of g.players) w.play!.t += dt;
  const ready = g.players.every(free);
  // home positions: behind each baseline
  const base = (i: 0 | 1): [number, number] => pitchWorld(c, (i === 0 ? -1 : 1) * (L + 1.1), 0);
  const faceNet = (i: 0 | 1) => {
    const [x, z] = base(i);
    return yawTo(x, z, c.x, c.z);
  };

  if (g.state !== 'dead' && !ready) {
    // someone's been knocked about: the ball's let go, the point's off
    if (b.held === 'script') launch(b, 0, 0, 0, null);
    g.state = 'dead';
    g.t = 0;
  }

  if (g.state === 'dead') {
    for (const i of [0, 1] as const) {
      const w = g.players[i];
      const p = w.play!;
      const [x, z] = base(i);
      p.tx = x;
      p.tz = z;
      p.speed = 1.6;
      p.face = faceNet(i);
      setMove(w, p.pace > 0.3 ? 'none' : 'ready');
      steer(w, dt);
    }
    if (ready && g.t > 2.5) {
      // a fresh ball from the pocket, and serve
      g.state = 'serve';
      g.t = 0;
      g.hitter = g.server;
      g.shots = 0;
      g.limit = 3 + Math.floor(Math.random() * 10);
      const w = g.players[g.server];
      setMove(w, 'serve');
      b.held = 'script';
    }
    return;
  }

  if (g.state === 'serve') {
    const i = g.server;
    const w = g.players[i];
    const p = w.play!;
    p.pace = 0;
    w.home[2] = faceNet(i);
    // tossed up, and hit at the top
    const k = Math.min(1, g.t / 0.8);
    const at = hands(w, 0.35, 1.5, -0.15);
    holdAt(b, [at[0], at[1] + 1.4 * Math.sin(Math.PI * Math.min(1, k * 0.9)), at[2]]);
    stillBall(b, dt);
    turnBall(b, dt);
    // let go of from the left hand as it goes up; the racket's face meets
    // it on its way down
    if (g.t < 0.14) touch(w, 'hold', b.x, b.y, b.z, b.r, 1, 1 - g.t / 0.14);
    else touch(w, 'racket', b.x, b.y, b.z, b.r, -1, strikeWeight(g.t - 0.8));
    if (g.t >= 0.8) {
      sfx('racket', b.x, b.y, b.z, 1.2);
      g.path = rallyPath(g, i, b.x, b.y + 0.3, b.z, true, g.limit <= 1);
      spinRally(b, g.path, true);
      g.state = 'fly';
      g.t = 0;
      g.bounced = false;
      g.server = i === 0 ? 1 : 0;
    }
    // the other waits, ready
    const o = g.players[i === 0 ? 1 : 0];
    o.play!.face = faceNet(i === 0 ? 1 : 0);
    setMove(o, 'ready');
    steer(o, dt);
    return;
  }

  // in flight: from the hitter, a bounce, and on to the other
  const path = g.path!;
  const t = g.t;
  const recv = g.players[g.hitter === 0 ? 1 : 0];
  const hit = g.players[g.hitter];
  if (t < path.t1) {
    const k = t / path.t1;
    holdAt(b, [path.x0 + (path.bx - path.x0) * k, path.y0 + path.vy1 * t - (GRAVITY * t * t) / 2, path.z0 + (path.bz - path.z0) * k]);
  } else if (path.net) {
    // into the net: it drops, and the point's over
    launch(b, 0, -1, 0, hit);
    g.state = 'dead';
    g.t = 0;
    sfx('bounce', b.x, b.y, b.z, 0.3);
    return;
  } else {
    if (!g.bounced) {
      g.bounced = true;
      gripFlat(b, (path.x1 - path.bx) / path.t2, (path.z1 - path.bz) / path.t2, 0.5);
      sfx('bounce', path.bx, b.y, path.bz, 0.5);
    }
    const t2 = t - path.t1;
    const k = Math.min(1, t2 / path.t2);
    holdAt(b, [path.bx + (path.x1 - path.bx) * k, b.r + floorAt(path.bx, path.bz).y + path.vy2 * t2 - (GRAVITY * t2 * t2) / 2, path.bz + (path.z1 - path.bz) * k]);
  }
  flyBall(b, dt);
  turnBall(b, dt);
  // the receiver runs to meet it and swings; the hitter drifts back to the middle
  const rp = recv.play!;
  const right = 0.55;
  // stand to the ball's left, so it meets the racket hand
  const ri = g.hitter === 0 ? 1 : 0;
  const fx = Math.sin(faceNet(ri as 0 | 1));
  const fz = Math.cos(faceNet(ri as 0 | 1));
  // (and a step behind where it's met, so it's met out in front)
  const front = 0.45;
  rp.tx = path.x1 + fz * right - fx * front;
  rp.tz = path.z1 - fx * right - fz * front;
  rp.speed = 5;
  rp.face = faceNet(ri as 0 | 1);
  const toStrike = path.t1 + path.t2 - t;
  if (toStrike < SWING_LEAD) {
    if (rp.move !== 'swing') startSwing(recv, path.x1, path.z1, toStrike);
  } else setMove(recv, rp.pace > 0.6 ? 'none' : 'ready');
  steer(recv, dt);
  const hp = hit.play!;
  const [hx, hz] = base(g.hitter);
  hp.tx = hx;
  hp.tz = hz;
  hp.speed = 2.5;
  hp.face = faceNet(g.hitter);
  if (hp.move === 'swing' && hp.t > SWING_OVER) setMove(hit, 'none');
  if (hp.move === 'serve' && hp.t > 1.2) setMove(hit, 'none');
  if (hp.move === 'none' && hp.pace < 0.4) setMove(hit, 'ready');
  steer(hit, dt);
  // the racket's face on the ball as it gets there, and through it after
  const until = path.t1 + path.t2 - t;
  if (!path.net && until < 0.3) touch(recv, 'racket', b.x, b.y, b.z, b.r, -1, strikeWeight(-until));
  if (t < 0.2) touch(hit, 'racket', path.x0, path.y0, path.z0, b.r, -1, strikeWeight(t));

  if (t >= path.t1 + path.t2) {
    // struck back (or, now and then, into the net)
    g.shots++;
    sfx('racket', b.x, b.y, b.z, 1);
    g.hitter = g.hitter === 0 ? 1 : 0;
    g.path = rallyPath(g, g.hitter, b.x, b.y, b.z, false, g.shots >= g.limit);
    spinRally(b, g.path, false);
    g.t = 0;
    g.bounced = false;
  }
}

/* soccer: passing it round a ring */

/** When in a kick (seconds, movePose 'kick') the foot's through the ball */
const KICK_HIT = 0.24;

/** How fast to roll a ball for it to run about `d` metres on grass */
const passSpeed = (d: number) => Math.min(16, 1.2 + Math.sqrt(2 * 0.55 * d) * 1.25 + d * 0.18);

function stepKick(g: Kickabout, dt: number, you: Watcher) {
  const b = g.ball;
  g.t += dt;
  for (const w of g.players) w.play!.t += dt;
  const ground = floorAt(b.x, b.z, b.y).y;
  const low = b.y - ground < 0.6;
  const speed = Math.hypot(b.vx, b.vz);
  const yours = b.held === 'you' || you.holding === b || (b.by === 'you' && ballClock() - b.byT < 1.5);
  if (yours && g.state !== 'loose') {
    g.state = 'loose';
    g.holder = null;
  }
  // gone far: someone brings out another
  g.lost = Math.hypot(b.x - g.cx, b.z - g.cz) > 45 ? g.lost + dt : 0;
  if (g.lost > 10) {
    g.lost = 0;
    returnHome(b);
    // (brought back fresh: whoever kicked it last can stop it again, and
    // whoever was about to kick it hasn't got it)
    b.by = null;
    g.state = 'loose';
    g.holder = null;
  }

  // the nearest free player to the ball, and whoever's being passed to
  let near: Person | null = null;
  let nd = Infinity;
  for (const w of g.players) {
    const d = Math.hypot(w.x - b.x, w.z - b.z);
    if (free(w) && d < nd) {
      nd = d;
      near = w;
    }
  }

  if (g.state === 'trap' && g.holder) {
    const w = g.holder;
    const p = w.play!;
    if (!free(w)) {
      g.state = 'loose';
      g.holder = null;
    } else {
      // behind the ball, facing who it's going to
      const tgt = g.target ?? g.players.find((o) => o !== w)!;
      const aim = yawTo(b.x, b.z, tgt.x, tgt.z);
      // behind it, and a hip's width to its left, so it's in front of the
      // right foot that kicks it
      const ax = Math.sin(aim);
      const az = Math.cos(aim);
      p.tx = b.x - ax * 0.42 + az * 0.1;
      p.tz = b.z - az * 0.42 - ax * 0.1;
      p.speed = 2;
      p.face = aim;
      b.vx *= 1 - Math.min(1, dt * 6);
      b.vz *= 1 - Math.min(1, dt * 6);
      // (once they're up to it)
      if (g.t > g.wait && p.move !== 'kick' && Math.hypot(w.x - p.tx, w.z - p.tz) < 0.3) setMove(w, 'kick');
      // the foot through it: on it as it goes, then on through
      if (p.move === 'kick') touch(w, 'foot', b.x, b.y, b.z, b.r, -1, strikeWeight(p.t - KICK_HIT, 0.14, 0.05));
      else if (g.t < 0.3) touch(w, 'foot', b.x, b.y, b.z, b.r, -1, 1 - g.t / 0.3);
      if (p.move === 'kick' && p.t > KICK_HIT) {
        // a pass along the ground, or now and then in the air
        const d = Math.hypot(tgt.x - b.x, tgt.z - b.z);
        const air = Math.random() < 0.25;
        const dx = (tgt.x - b.x) / (d || 1);
        const dz = (tgt.z - b.z) / (d || 1);
        if (air) {
          const vy = rand(4, 5.5);
          const vh = (d * GRAVITY) / (2 * vy) * 0.9;
          launch(b, dx * vh, vy, dz * vh, w);
        } else {
          const v = passSpeed(d) * rand(0.9, 1.1);
          launch(b, dx * v + rand(-0.4, 0.4), 0.4, dz * v + rand(-0.4, 0.4), w);
        }
        sfx('kick', b.x, b.y, b.z, 0.8);
        g.state = 'pass';
        g.holder = null;
        g.t = 0;
      }
      steer(w, dt);
    }
  } else if (g.state === 'pass' || g.state === 'loose') {
    const tgt = g.state === 'pass' && g.target && free(g.target) ? g.target : yours ? null : near;
    for (const w of g.players) {
      const p = w.play!;
      if (w === tgt) {
        // to meet it: the nearest point of its run ahead of it
        const vx = b.vx;
        const vz = b.vz;
        const v2 = vx * vx + vz * vz;
        let mx = b.x;
        let mz = b.z;
        if (v2 > 0.5) {
          const ahead = Math.max(0, Math.min(12, ((w.x - b.x) * vx + (w.z - b.z) * vz) / v2 * Math.sqrt(v2)));
          const len = Math.sqrt(v2);
          mx = b.x + (vx / len) * ahead;
          mz = b.z + (vz / len) * ahead;
        }
        p.tx = mx;
        p.tz = mz;
        p.speed = g.state === 'loose' ? 4.5 : 3.5;
        p.face = yawTo(w.x, w.z, b.x, b.z);
      } else {
        const [sx, sz] = g.spots.get(w)!;
        p.tx = sx;
        p.tz = sz;
        p.speed = 1.6;
        p.face = yawTo(w.x, w.z, b.x, b.z);
      }
      setMove(w, p.pace > 0.6 ? 'none' : 'ready');
      steer(w, dt);
      // a foot out to take it as it gets to them
      if (w === tgt && low && !yours && free(w)) {
        const gap = Math.hypot(w.x - b.x, w.z - b.z) - 0.7;
        if (gap < 1.2) touch(w, 'foot', b.x, b.y, b.z, b.r, -1, strikeWeight(-Math.max(0, gap) / Math.max(1.5, speed), 0.25));
      }
      // at their feet and slow enough to stop: trapped
      // (not by whoever's just kicked it, as it leaves their foot)
      if (free(w) && !yours && low && Math.hypot(w.x - b.x, w.z - b.z) < 0.7 && speed < 8 && (w === tgt || speed < 2.5) && (b.by !== w || ballClock() - b.byT > 1)) {
        b.vx *= 0.1;
        b.vz *= 0.1;
        b.by = w;
        g.holder = w;
        g.state = 'trap';
        g.t = 0;
        g.wait = rand(0.5, 1.4);
        const others = g.players.filter((o) => o !== w && free(o));
        g.target = others.length ? others[Math.floor(Math.random() * others.length)] : null;
        sfx('kick', b.x, b.y, b.z, 0.25);
        break;
      }
    }
    if (g.state === 'pass' && speed < 0.25 && low && g.t > 1) g.state = 'loose';
  }
}

/* --- Posing ------------------------------------------------------------------------------- */

type Limb = import('./npcMotion').Limb;
type PoseLike = { legL: Limb; legR: Limb; armL: Limb; armR: Limb; nod: number; turn: number; lean: number; lift: number; bend?: number; twist?: number; side?: number };

const set = (l: Limb, rx: number, rz: number, bend: number, end: number) => {
  l.rx = rx;
  l.rz = rz;
  l.bend = bend;
  l.end = end;
};
const ease = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};
/** a dunks.ts arm (rz outward-positive) on a crowd arm: side 1 left, −1 right */
const put = (l: Limb, a: DunkArm, side: 1 | -1) => set(l, a.rx, side * a.rz, a.bend, 0);

/** The longest a change of move takes to cross-fade (seconds) */
export const MOVE_BLEND = fadeFor(Infinity);
/** A pose as numbers: each limb's four angles, the nod, turn, lean, lift */
const POSE_N = 20;
const LIMBS = ['legL', 'legR', 'armL', 'armR'] as const;
const lawnF = new Float32Array(CHANNELS);
const partyF = partyFrame();
const back2 = (now: number, was: number, k: number) => now + (was - now) * k;

function poseOut(out: PoseLike, v: Float32Array, at: number) {
  let j = at;
  for (const k of LIMBS) {
    const l = out[k];
    v[j++] = l.rx;
    v[j++] = l.rz;
    v[j++] = l.bend;
    v[j++] = l.end;
  }
  v[j++] = out.nod;
  v[j++] = out.turn;
  v[j++] = out.lean;
  v[j] = out.lift;
}

/** A player's move, over whatever crowdPose.ts posed them doing (its
    poseOf calls this before reactions, which win), faded in from the last
    one over MOVE_BLEND */
export function sportPose(w: Person, out: PoseLike) {
  const p = w.play;
  if (!p) return;
  // a basketball player (npcMotion.ts) shows a stance once it's held a
  // moment, so a flicker between them doesn't twitch
  const mo = motionOf(w);
  const move = mo ? mo.move : p.move;
  if (move !== 'none') movePose(w, p, out, move, mo);
  // (a basketball player's crossfade is npcMotion's own; this fade is for
  // everyone else, the lawn games' players among them)
  if (mo || p.flow) return;
  if (!p.poses) {
    p.poses = new Float32Array(POSE_N * 2);
    p.fade = MOVE_BLEND;
  }
  const v = p.poses;
  // how far into the fade: by their move's clock where it runs, otherwise a
  // frame's worth each time they're drawn
  const d = p.t - (p.fadeAt ?? p.t);
  p.fadeAt = p.t;
  const fade = (p.fade ?? MOVE_BLEND) + (d > 0 && d < 0.25 ? d : d >= 0.25 ? MOVE_BLEND : 1 / 60);
  p.fade = Math.min(MOVE_BLEND, fade);
  if (p.fade < MOVE_BLEND && !p.fadeFor) {
    // (how long, by how far it has to go)
    poseOut(out, v, POSE_N);
    let turn = 0;
    for (let j = 0; j < POSE_N; j++) turn = Math.max(turn, Math.abs(v[POSE_N + j] - v[j]));
    p.fadeFor = fadeFor(turn);
  }
  const span = p.fadeFor || MOVE_BLEND;
  if (p.fade < span) {
    const k = ease(p.fade / span);
    let j = 0;
    for (const key of LIMBS) {
      const l = out[key];
      l.rx = v[j] + (l.rx - v[j]) * k;
      l.rz = v[j + 1] + (l.rz - v[j + 1]) * k;
      l.bend = v[j + 2] + (l.bend - v[j + 2]) * k;
      l.end = v[j + 3] + (l.end - v[j + 3]) * k;
      j += 4;
    }
    out.nod = v[j] + (out.nod - v[j]) * k;
    out.turn = v[j + 1] + (out.turn - v[j + 1]) * k;
    out.lean = v[j + 2] + (out.lean - v[j + 2]) * k;
    out.lift = v[j + 3] + (out.lift - v[j + 3]) * k;
  }
  poseOut(out, v, POSE_N);
}

function movePose(w: Person, p: Play, out: PoseLike, move: Move, mo: ReturnType<typeof motionOf>) {
  const t = p.t;
  // (a body whose feet are its own bends its knees whatever it's doing)
  const moving = w.gait > 0.15 && !p.flow;
  /** in the air: legs gathered under them by `tuck` (0 … 1), toes down */
  const airLegs = (tuck: number) => {
    for (const [l, s] of [
      [out.legL, 1],
      [out.legR, -1],
    ] as const) {
      l.rx = -0.12 - 0.45 * tuck + s * 0.04;
      l.rz = s * 0.07;
      l.bend = 0.12 + 0.95 * tuck;
      l.end = 0.45;
    }
  };
  /** a step: the right foot ahead by `k`, the left back, feet flat (stood still only) */
  const lunge = (k: number) => {
    if (moving || k <= 0) return;
    out.legR.rx += -0.45 * k;
    out.legR.bend += 0.35 * k;
    out.legL.rx += 0.25 * k;
    out.legL.bend += 0.12 * k;
    out.legR.end = -(out.legR.rx + out.legR.bend + out.lean);
    out.legL.end = -(out.legL.rx + out.legL.bend + out.lean);
    out.lift -= 0.05 * k;
  };
  const knees = (bend: number, lean: number, wide = 0.12) => {
    if (moving) return;
    for (const [l, s] of [
      [out.legL, 1],
      [out.legR, -1],
    ] as const) {
      l.rx = -bend * 0.5;
      l.rz = s * wide;
      l.bend = bend;
      l.end = -(l.rx + l.bend + lean);
    }
    out.lean = lean;
    out.lift = -0.42 * (1 - Math.cos(bend * 0.5)) - 0.01;
  };
  /** a lawn game's frame (lawnMoves.ts): the arms, the head, the knees
      (when they're not running), the body tipped forward */
  const lawn = (f: Float32Array) => {
    if (p.flow) {
      // (bent at the waist and turned on the hips; the legs are lawnBody's)
      set(out.armR, f[Ch.RRx], -f[Ch.RRz], f[Ch.RBend], 0);
      set(out.armL, f[Ch.LRx], f[Ch.LRz], f[Ch.LBend], 0);
      out.armR.roll = f[Ch.Roll];
      out.armR.wrist = f[Ch.Wrist];
      out.bend = 0.92 * f[Ch.Lean];
      out.twist = -f[Ch.Twist];
      out.side = -f[Ch.Side];
      out.lean = 0.03;
      out.lift = -0.015 - CROUCH * f[Ch.Crouch];
      out.nod = f[Ch.Nod];
      out.turn = 0.7 * f[Ch.Twist];
      return;
    }
    set(out.armR, f[Ch.RRx], -f[Ch.RRz], f[Ch.RBend], 0);
    set(out.armL, f[Ch.LRx], f[Ch.LRz], f[Ch.LBend], 0);
    const lean = 0.6 * f[Ch.Lean];
    knees(0.1 + 1.05 * f[Ch.Crouch], lean, 0.12 + 0.08 * f[Ch.Crouch]);
    if (moving) out.lean = Math.max(out.lean, Math.min(0.3, lean));
    out.nod = f[Ch.Nod];
    out.turn = 0.6 * f[Ch.Twist];
  };
  switch (move) {
    case 'ready': {
      // the stance is for standing in (or a shuffled step): walking back to
      // their spot, their arms swing as anyone's do, not held out in front
      // (the volleyball's, with it in play: a shuffle's still the stance,
      // and only a run has the arms going)
      const walking = p.flow ? 1 - (1 - (p.run ?? 0)) * (1 - ease(p.easy ?? 0)) : ease(Math.min(1, Math.max(0, (w.gait - 0.3) / 0.9)));
      if (p.flow) out.lift = -0.02;
      if (walking >= 1) break;
      const was = walking > 0 ? [out.armL.rx, out.armL.rz, out.armL.bend, out.armL.end, out.armR.rx, out.armR.rz, out.armR.bend, out.armR.end, out.lean, out.nod, out.turn] : null;
      if (mo) {
        // (a basketball player's stance, held still, as npcMotion expects)
        knees(0.55, 0.22);
        set(out.armL, -0.5, 0.25, -1.0, 0);
        set(out.armR, -0.5, -0.25, -1.0, 0);
      } else {
        readyFrame(t, lawnF);
        lawn(lawnF);
      }
      if (was) {
        const back = (now: number, i: number) => now + (was[i] - now) * walking;
        set(out.armL, back(out.armL.rx, 0), back(out.armL.rz, 1), back(out.armL.bend, 2), back(out.armL.end, 3));
        set(out.armR, back(out.armR.rx, 4), back(out.armR.rz, 5), back(out.armR.bend, 6), back(out.armR.end, 7));
        out.lean = back(out.lean, 8);
        out.nod = back(out.nod, 9);
        out.turn = back(out.turn, 10);
        if (p.flow) {
          out.lift = back2(out.lift, -0.02, walking);
          out.bend = back2(out.bend ?? 0, 0, walking);
        }
      }
      break;
    }
    case 'defend': {
      // low, wide, active hands (one up at the passing lane, one low at the
      // ball, trading now and then); moving across, a slide: the lead foot
      // steps out, the other closes, never crossing
      const yaw = w.yaw + w.spin;
      const vx = mo?.vx ?? 0;
      const vz = mo?.vz ?? 0;
      const across = vx * Math.cos(yaw) - vz * Math.sin(yaw);
      const ahead = vx * Math.sin(yaw) + vz * Math.cos(yaw);
      const slide = moving && Math.abs(across) > Math.abs(ahead) * 0.8 && Math.hypot(vx, vz) < 4.5;
      if (!moving || slide) {
        const bend = 0.75;
        const lean = 0.3;
        const wide = 0.22;
        for (const [l, sd] of [
          [out.legL, 1],
          [out.legR, -1],
        ] as const) {
          l.rx = -bend * 0.5;
          l.rz = sd * wide;
          l.bend = bend;
        }
        if (slide) {
          const ph = w.phase;
          const lead = across > 0 ? out.legL : out.legR;
          const trail = across > 0 ? out.legR : out.legL;
          const sd = across > 0 ? 1 : -1;
          lead.rz = sd * (wide + 0.2 * Math.max(0, Math.sin(ph)));
          trail.rz = -sd * (wide - 0.12 * Math.max(0, -Math.sin(ph)));
          lead.bend = bend + 0.12 * Math.max(0, Math.sin(ph));
        }
        out.legL.end = -(out.legL.rx + out.legL.bend + lean);
        out.legR.end = -(out.legR.rx + out.legR.bend + lean);
        out.lean = lean;
        out.lift = -0.42 * (1 - Math.cos(bend * 0.5)) - 0.01 + (slide ? 0.02 * Math.abs(Math.sin(w.phase)) : 0);
      }
      // (on the world's clock: the stance can outlast its own move a moment)
      const hi = ease(0.5 + 0.9 * Math.sin(sim.time * 1.7 + w.seed * 20));
      set(out.armL, -0.55 - 0.9 * hi, 0.72 - 0.25 * hi, -0.45, 0);
      set(out.armR, -0.55 - 0.9 * (1 - hi), -0.72 + 0.25 * (1 - hi), -0.45, 0);
      break;
    }
    case 'cheer':
      cheerFrame(t, lawnF);
      lawn(lawnF);
      break;
    case 'save': {
      // a keeper, facing out: +s, across the goal, is on their left
      const st = p.stance ?? STILL;
      const k = p.save && t >= 0 ? keepAt(p.save, t) : stanceAt(st, sim.time + w.seed * 6);
      const way = p.save && t >= 0 ? p.save.way : stanceWay(st);
      const [l, r] = way < 0 ? [k.far, k.near] : [k.near, k.far];
      set(out.armL, l.arm.rx, l.arm.rz, l.arm.bend, 0);
      set(out.armR, r.arm.rx, -r.arm.rz, r.arm.bend, 0);
      for (const [leg, q, side] of [
        [out.legL, l.leg, 1],
        [out.legR, r.leg, -1],
      ] as const) {
        leg.rx = q.rx;
        leg.rz = side * q.rz;
        leg.bend = q.bend;
        // (the sole flat, or the toes pointed)
        leg.end = -(q.rx + q.bend) * k.flat + 0.5 * (1 - k.flat);
      }
      // (bent at the waist; how high they are is where the legs put them, off the ground their hop)
      out.lean = 0;
      out.bend = k.lean;
      out.side = -(way || 1) * k.side;
      out.nod = k.nod;
      out.turn = 0;
      out.lift = Math.min(0, k.up);
      break;
    }
    case 'slide':
    case 'leap':
    case 'ear':
    case 'roar':
    case 'taunt':
    case 'arms':
    case 'trophy':
    case 'breath': {
      // (a leap's height is their hop, and its turn their spin: whoever's game it is sees to both)
      const f = partyAt(move, t, partyF, w.seed);
      set(out.armL, f.armL.rx, f.armL.rz, f.armL.bend, 0);
      set(out.armR, f.armR.rx, -f.armR.rz, f.armR.bend, 0);
      const k = f.legs;
      if (k > 0)
        for (const [leg, q, side] of [
          [out.legL, f.legL, 1],
          [out.legR, f.legR, -1],
        ] as const) {
          leg.rx += (q.rx - leg.rx) * k;
          leg.rz += (side * q.rz - leg.rz) * k;
          leg.bend += (q.bend - leg.bend) * k;
          leg.end += ((move === 'slide' ? 0.9 : -(q.rx + q.bend)) - leg.end) * k;
        }
      out.bend = f.lean;
      out.nod = f.nod;
      out.turn = 0;
      if (move === 'slide' || move === 'roar') out.lift = f.lift;
      break;
    }
    case 'soar': {
      const k = ease(t / 0.3);
      const bank = Math.sin(t * 3.2) * 0.22;
      set(out.armL, -0.12 * k, (1.42 + bank) * k, -0.06, 0);
      set(out.armR, -0.12 * k, (-1.42 + bank) * k, -0.06, 0);
      out.nod = -0.18 * k;
      break;
    }
    case 'rue': {
      // hands on the head, elbows out
      const k = ease(t / 0.35);
      set(out.armL, -2.35 * k, 0.75 * k, -0.2 - 2.0 * k, 0);
      set(out.armR, -2.35 * k, -0.75 * k, -0.2 - 2.0 * k, 0);
      out.nod = 0.28 * k;
      out.turn = 0;
      break;
    }
    case 'block':
      if (mo) {
        // up with both hands, reached full at the top, coming down after
        const up = ease(t / 0.14);
        const down = ease((t - 0.55) / 0.35);
        const rx = -0.6 - 2.35 * up + 1.0 * down;
        set(out.armL, rx, 0.15 + 0.15 * down, -0.1 - 0.3 * down, 0);
        set(out.armR, rx - 0.05, -0.15 - 0.15 * down, -0.1 - 0.3 * down, 0);
        if (w.hop > 0.02) airLegs(0.35 + 0.25 * up);
        out.nod = -0.35;
        break;
      }
      lawnFrame('block', t, lawnF);
      lawn(lawnF);
      break;
    case 'bump':
    case 'set':
    case 'slap':
    case 'dive':
    case 'underhand':
    case 'floater':
    case 'pump':
    case 'clap':
    case 'slump':
      lawnFrame(move, t, lawnF);
      lawn(lawnF);
      break;
    case 'spike': {
      // a jump (crowdSim.ts doesn't fly people, so the lift is the jump): the
      // legs tucked under on the way up, the arms through the spike, the
      // ball struck SPIKE_HIT in, a landing with the knees giving
      lawnFrame('spike', t - SPIKE_HIT, lawnF);
      lawn(lawnF);
      if (p.flow) break;
      if (t > 0 && t < 0.7) {
        out.lift += 0.75 * Math.sin((Math.PI * t) / 0.7);
        const air = ease(t / 0.12) * (1 - ease((t - 0.56) / 0.14));
        const tk = lawnF[Ch.Tuck];
        for (const [l, s] of [
          [out.legL, 1],
          [out.legR, -1],
        ] as const) {
          const rx = -0.2 * tk - (s > 0 ? 0.25 : 0);
          l.rx += (rx - l.rx) * air;
          l.rz += (s * 0.08 - l.rz) * air;
          l.bend += (1.1 * tk + 0.2 - l.bend) * air;
          l.end += (0.35 - l.end) * air;
        }
      }
      break;
    }
    case 'hold':
      set(out.armL, -0.95, 0.05, -1.15, -0.35);
      set(out.armR, -0.95, -0.05, -1.15, 0.35);
      break;
    case 'dribble': {
      // the hand riding the ball (in time with it), the other arm out to
      // keep a defender off; a crossover pushes it low across to the other
      const k = p.bounce ?? Math.abs(Math.sin(t * 7.5));
      const right = (p.hand ?? 1) === 1;
      const ball = right ? out.armR : out.armL;
      const guard = right ? out.armL : out.armR;
      const s = right ? -1 : 1;
      const c = p.cross ?? -1;
      if (c >= 0) {
        const u = ease(c);
        set(guard, -0.6 - 0.25 * u, s * (-0.18 + 0.43 * u), -1.0 + 0.4 * u, 0);
        set(ball, -0.55, s * (0.25 - 0.43 * u), -0.9, 0);
      } else {
        set(ball, -0.3 - 0.3 * k, s * 0.2, -0.45 - 0.55 * k, 0);
        set(guard, -0.95, s * -0.4, -0.75, 0);
      }
      if (!moving) knees(0.45, 0.18);
      out.lean = Math.max(out.lean, 0.16);
      break;
    }
    case 'dunk': {
      // all of it dunks.ts's: the arms (npcMotion.ts has the hands on the
      // ball, and on the rim after), the legs, the back
      const id = p.style ?? 'power';
      const k = Math.min(1, t / NPC_DUNK);
      const a = armsAt(id, k);
      // (off the rim, and on down: the arms come down with them)
      put(out.armL, k < 1 ? a.arms[0] : offRim(a.arms[0], w.hop), 1);
      put(out.armR, k < 1 ? a.arms[1] : offRim(a.arms[1], w.hop), -1);
      const b = bodyAt(id, k);
      for (const [l, leg, sd] of [
        [out.legL, b.left, 1],
        [out.legR, b.right, -1],
      ] as const) {
        l.rx = leg.hip;
        l.rz = sd * (0.05 + 0.3 * b.apart);
        l.bend = leg.knee;
        l.end = leg.ankle;
      }
      out.lean = b.back * 0.6 + b.pitch;
      out.nod = b.nod;
      break;
    }
    case 'hang': {
      // both hands on the rim, swinging under it
      put(out.armL, HANG_ARMS[0], 1);
      put(out.armR, HANG_ARMS[1], -1);
      const sw = Math.sin(t * 5.2) * Math.exp(-t * 0.9);
      out.legL.rx = -0.35 - 0.45 * sw;
      out.legR.rx = -0.25 - 0.45 * sw;
      out.legL.bend = out.legR.bend = 0.55 + 0.35 * Math.max(0, sw);
      out.legL.end = out.legR.end = 0.3;
      out.lean = -0.15 * sw;
      out.nod = -0.35;
      break;
    }
    case 'shove': {
      // both hands cocked at the chest, then thrust out, body behind them
      const cock = ease(t / 0.07);
      const go = ease((t - 0.07) / 0.1) * (1 - ease((t - 0.32) / 0.18));
      const rx = (-0.4 - 0.65 * cock) * (1 - go) - 1.45 * go;
      const bend = (-0.3 - 1.4 * cock) * (1 - go) - 0.05 * go;
      set(out.armL, rx, 0.1, bend, 0);
      set(out.armR, rx, -0.1, bend, 0);
      out.lean = Math.max(out.lean, 0.3 * go);
      // driving off the back foot into it
      lunge(go);
      break;
    }
    case 'swipe': {
      // a hand low and across, at the ball
      const k = ease(t / 0.16);
      const back = ease((t - 0.25) / 0.17);
      set(out.armR, (-0.7 - 0.4 * k) * (1 - back) - 0.3 * back, (-0.9 + 1.4 * k) * (1 - back), -0.6 + 0.5 * k, 0);
      set(out.armL, -0.7, 0.6, -0.8, 0);
      out.lean = Math.max(out.lean, 0.25 * k * (1 - back));
      out.turn = (-0.4 + 0.85 * k) * (1 - back);
      // down and in at it, off a step
      if (!moving) knees(0.55 + 0.25 * k * (1 - back), out.lean, 0.2);
      lunge(0.8 * k * (1 - back));
      break;
    }
    case 'pass': {
      // a chest pass: pushed out from the chest, back in
      // (from the chest, the forearms level, to the ends of the arms in
      // 0.12 s: hoopsGame's NPC_PASS, where the ball leaves them; held out
      // after it a moment, then back)
      const go = ease(t / 0.12) * (1 - ease((t - 0.28) / 0.22));
      set(out.armL, -0.3 - 1.2 * go, -0.24 + 0.19 * go, -1.42 + 1.37 * go, 0);
      set(out.armR, -0.3 - 1.2 * go, 0.24 - 0.19 * go, -1.42 + 1.37 * go, 0);
      out.nod = Math.min(out.nod, -0.1 * go);
      // stepping into it
      out.lean = Math.max(out.lean, 0.12 * go);
      lunge(0.7 * go);
      break;
    }
    case 'shoot': {
      const air = w.hop > 0.02;
      if (t < 0.45) {
        // the gather: the ball brought up from the chest to over the eyes
        // (npcMotion.ts keeps the hands on it), off the floor already or
        // dipping into the knees to go
        const k = ease(t / 0.45);
        if (air) airLegs(0.15 + 0.25 * k);
        else knees(0.75 * Math.sin(Math.PI * Math.min(1, t / 0.5)), 0.08);
        // (going up for a layup on the run, upright: the ball's up the front of them)
        out.lean = Math.min(out.lean, 0.06);
        // (to the set point by the forehead: the shooting arm an L under
        // it, the guide hand across on its side; as your own, runner.ts)
        set(out.armL, -1.0 - 0.75 * k, 0.3 - 0.72 * k, -1.4 - 0.1 * k, -0.2);
        set(out.armR, -1.0 - 1.0 * k, -0.15 + 0.23 * k, -1.6 + 0.2 * k, 0.2);
      } else {
        // the release: the shooting arm up through it, the wrist snapped
        // over, held a moment, then down as they come down
        const ext = ease((t - 0.45) / 0.08);
        const flick = ease((t - 0.5) / 0.12);
        const down = ease((t - 0.82) / 0.3);
        if (air) airLegs(0.4 - 0.25 * down);
        else {
          knees(0.75 * Math.sin(Math.PI * Math.min(1, t / 0.5)), 0.08 * (1 - ext));
          out.lift += 0.18 * Math.max(0, Math.sin(Math.PI * Math.min(1, (t - 0.45) / 0.35)));
        }
        // (the shooting arm up and out at the rim, straight, a touch over
        // with the wrist; the guide hand left by the face)
        set(out.armL, -1.75 + 0.35 * ext + 1.2 * down, -0.42 + 0.44 * ext + 0.13 * down, -1.5 - 0.05 * ext + 1.0 * down, -0.2 * (1 - ext));
        set(out.armR, -2.0 - 0.85 * ext + 0.12 * flick + 2.5 * down, 0.08 - 0.08 * ext - 0.15 * down, (-1.4 + 1.36 * ext) * (1 - down) - 0.5 * down, 0.2 * (1 - ext));
      }
      out.nod = -0.25;
      break;
    }
    case 'swing': {
      // a ground stroke (or one overhead), `t` seconds from the strike: the
      // racket taken back as they load into their knees, swung to the ball
      // as they step in and come up, and on through across the body (the
      // racket itself is put on the ball as it's met: npcMotion's touch)
      const st = p.stroke ?? 'fore';
      const back = ease((t + SWING_LEAD) / 0.24);
      const fwd = ease((t + 0.17) / 0.17);
      const thru = ease(t / 0.27);
      const done = ease((t - 0.27) / (SWING_OVER - 0.27));
      const load = back * (1 - fwd);
      knees(0.38 + 0.3 * load - 0.14 * fwd * (1 - done), 0.12 + 0.08 * fwd - 0.08 * thru, 0.2);
      if (!moving) {
        // into it off the back foot, and up through the strike
        lunge(0.55 * fwd * (1 - 0.6 * done));
        out.lift += (st === 'over' ? 0.12 : 0.04) * fwd * (1 - done);
      }
      // each arm: as it's held ready, taken back, at the strike, at the finish
      type Key = [number, number, number];
      const arm = (l: Limb, r: Key, a: Key, b: Key, c: Key) => {
        const at = (i: number) => r[i] + (a[i] - r[i]) * back + (b[i] - a[i]) * fwd + (c[i] - b[i]) * thru + (r[i] - c[i]) * done * 0.5;
        set(l, at(0), at(1), at(2), 0);
      };
      const readyR: Key = [-0.5, -0.2, -1.0];
      const readyL: Key = [-0.5, 0.2, -1.0];
      if (st === 'over') {
        // cocked behind the head, the other hand up at the ball; up to it; down across
        arm(out.armR, readyR, [-2.5, -0.45, -1.9], [-2.95, -0.15, -0.15], [-0.5, 0.45, -0.4]);
        arm(out.armL, readyL, [-2.5, 0.25, -0.15], [-1.0, 0.3, -0.6], [0.1, 0.3, -0.4]);
        out.nod = -0.5 * back * (1 - thru) + 0.12 * thru * (1 - done);
        out.turn = 0;
      } else if (st === 'back') {
        // across the body, the other hand to the racket's throat; out to the ball; on up and away to the right
        arm(out.armR, readyR, [-0.55, 0.95, -1.25], [-0.9, -0.2, -0.2], [-1.7, -1.1, -0.12]);
        arm(out.armL, readyL, [-0.7, 0.05, -1.35], [-0.1, 0.4, -0.6], [0.6, 0.7, -0.3]);
        out.nod = 0.14 * fwd * (1 - thru);
        out.turn = -0.55 * back * (1 - thru);
      } else {
        // back and out behind them, the other hand out at the ball; round to it; on up over the far shoulder
        arm(out.armR, readyR, [0.75, -0.95, -0.5], [-0.85, -0.55, -0.2], [-2.1, 0.55, -1.45]);
        arm(out.armL, readyL, [-1.15, 0.3, -0.25], [-0.5, 0.5, -0.7], [0.25, 0.35, -0.5]);
        out.nod = 0.14 * fwd * (1 - thru);
        out.turn = 0.55 * back * (1 - thru);
      }
      break;
    }
    case 'serve': {
      // the toss with the left hand, the racket cocked, then up and over
      const toss = ease(t / 0.45);
      set(out.armL, -0.4 - 2.4 * toss + (t > 0.8 ? 1.6 * ease((t - 0.8) / 0.3) : 0), 0.2, -0.2, 0);
      if (t < 0.65) set(out.armR, 0.4 - 2.5 * ease(t / 0.6), -0.5, -2.1, 0);
      else set(out.armR, -2.9 + 2.2 * ease((t - 0.75) / 0.35), -0.2, -0.3, 0);
      out.nod = t < 0.8 ? -0.5 : 0.1;
      if (!moving) {
        knees(t < 0.6 ? 0.5 * toss : 0.1, 0.05, 0.2);
        if (t > 0.7 && t < 1.0) out.lift += 0.12 * Math.sin(Math.PI * ((t - 0.7) / 0.3));
      }
      break;
    }
    /* people out on the grass (campusLife.ts) */
    case 'throwDisc':
    case 'spiral':
    case 'catch':
    case 'pickup':
    case 'footbagL':
    case 'footbagR':
    case 'bagToss':
    case 'yogaUp':
    case 'yogaFold':
    case 'yogaWarrior':
    case 'yogaTree':
    case 'yogaSeat':
    case 'sit':
    case 'type':
    case 'read':
      lifePose(w, out, knees);
      break;
    case 'kick': {
      // the right foot back, then through the ball
      const back = ease(t / 0.15);
      const through = ease((t - 0.12) / 0.22);
      out.legR.rx = 0.75 * back - 1.75 * through;
      out.legR.rz = -0.05;
      out.legR.bend = 1.3 * back * (1 - through) + 0.15;
      out.legR.end = 0.4;
      out.legL.rx = -0.1;
      out.legL.bend = 0.25;
      out.legL.end = -(out.legL.rx + out.legL.bend);
      set(out.armL, -0.3, 0.9, -0.3, 0);
      set(out.armR, 0.4 * through, -0.7, -0.3, 0);
      out.lean = -0.08 * through;
      break;
    }
  }
}

/* --- Out on the grass (campusLife.ts): throwing a frisbee or a football,
   catching, picking things up, a footbag, cornhole, yoga, and sitting on the
   grass reading or on a laptop ------------------------------------------------------------ */

/** When in a move the thing leaves the hand (seconds): a frisbee, a
    football, a cornhole bag; when a bend reaches the ground and is up
    again; when a footbag meets the foot */
export const LIFE_T = { disc: 0.34, spiral: 0.44, toss: 0.5, grab: 0.45, picked: 0.95, footbag: 0.2, sitDown: 0.9 };
/** How long each yoga pose is held (easing in and out of it at the ends) */
export const YOGA_HOLD = 8;
/** A body's hips stood up (the simple figure's; the real figures are within
    a few centimetres) */
const HIPS = 0.935;
const LEG = 0.87;

/** How far into a yoga pose (0 … 1): in over the first second or so, out
    over the last */
const holdK = (t: number) => ease(t / 1.3) * (1 - ease((t - (YOGA_HOLD - 1.3)) / 1.3));
/** How deep a bend to the ground is (0 … 1) */
const bendK = (t: number) => ease(t / 0.4) * (1 - ease((t - 0.55) / 0.35));
/** The lean of the forward fold, a bend to the ground and the seated stretch */
const FOLD = 2.0;
const STOOP = 0.85;
const STRETCH = 0.9;

/**
 * How far back (metres, for a 1.75 m body) to stand someone doing a move so
 * that their feet stay put: a body leans about its feet (Crowd.tsx), so a
 * deep bend at the hips would carry the feet forward with it. For the
 * seated stretch, also where on the mat they sit.
 */
export function poseBack(w: Person): number {
  const p = w.play;
  if (!p) return 0;
  switch (p.move) {
    case 'pickup':
      return HIPS * Math.sin(STOOP * bendK(p.t));
    case 'yogaFold':
      return HIPS * Math.sin(FOLD * holdK(p.t));
    case 'yogaSeat': {
      const k = holdK(p.t);
      return HIPS * Math.sin(STRETCH * k) + 0.45 * k;
    }
    default:
      return 0;
  }
}

/** Standing at rest, as Crowd.tsx starts everyone: what a sit-down starts from */
const STAND = { legL: [0, 0.03, 0.06, 0], legR: [0, -0.03, 0.06, 0], armL: [0.04, 0.08, -0.15, 0], armR: [0.04, -0.08, -0.15, 0] } as const;

/** An arm's angles: rx, rz, bend, end */
type Arm = readonly [number, number, number, number];
const REST_L: Arm = [0.04, 0.08, -0.15, 0];
const REST_R: Arm = [0.04, -0.08, -0.15, 0];
/** The right hand across at the left hip; out to the right at chest height;
    on round and down (a backhand) */
const DISC_WIND: Arm = [-0.48, 0.66, -0.08, 0];
const DISC_OUT: Arm = [-0.96, -0.73, -0.02, 0.02];
const DISC_FOLLOW: Arm = [-0.7, -1.25, -0.1, 0];
/** The right hand cocked by the ear, the elbow out; up and forward; down
    across the body (a spiral); the left arm pointing at the catcher, then
    tucked in */
const SPIRAL_COCK: Arm = [-0.73, -1.7, -2.74, -1.06];
const SPIRAL_OUT: Arm = [-1.97, -0.1, -0.63, 0.01];
const SPIRAL_FOLLOW: Arm = [-1.0, 0.25, -0.2, 0];
const POINT_L: Arm = [-1.6, 0.2, -0.04, -0.06];
const TUCK_L: Arm = [-0.4, 0.2, -1.4, 0];

/** An arm between two sets of angles */
function tween(l: Limb, a: Arm, b: Arm, k: number) {
  l.rx = a[0] + (b[0] - a[0]) * k;
  l.rz = a[1] + (b[1] - a[1]) * k;
  l.bend = a[2] + (b[2] - a[2]) * k;
  l.end = a[3] + (b[3] - a[3]) * k;
}

/** From standing at rest (k = 0) to the pose in `out` (k = 1): on the way
    down the hips are held up a little, so the feet don't sink through the
    grass while the legs swing out */
function fromStanding(out: PoseLike, k: number) {
  for (const key of ['legL', 'legR', 'armL', 'armR'] as const) {
    const l = out[key];
    const [rx, rz, bend, end] = STAND[key];
    l.rx = rx + (l.rx - rx) * k;
    l.rz = rz + (l.rz - rz) * k;
    l.bend = bend + (l.bend - bend) * k;
    l.end = end + (l.end - end) * k;
  }
  out.lean *= k;
  out.lift = out.lift * k + 0.12 * Math.sin(Math.PI * k);
  out.nod *= k;
}

/** Legs, feet flat on the ground for a body leaning `lean` */
const flat = (l: Limb, lean: number) => (l.end = -(l.rx + l.bend + lean));

function lifePose(w: Person, out: PoseLike, knees: (bend: number, lean: number, wide?: number) => void) {
  const p = w.play!;
  const t = p.t;
  const seed = w.seed * 50;
  // sitting: Crowd.tsx sat them on the ground (its lift puts the hips 0.15 m
  // up at its lean), so how high their hips are stood up can be read back
  const hips = w.kind === 'sit' ? (0.15 - out.lift) / Math.cos(out.lean) : HIPS;
  const sat = (lean: number) => 0.15 - hips * Math.cos(lean);
  switch (p.move) {
    case 'throwDisc': {
      // a backhand: the disc drawn across to the left hip, whipped out flat
      // to the right, the arm following through, then let fall (the arm's
      // angles at each point found by busking.ts's reach)
      knees(0.35, 0.08, 0.22);
      const r = out.armR;
      tween(r, REST_R, DISC_WIND, ease(t / 0.28));
      if (t > 0.26) tween(r, DISC_WIND, DISC_OUT, ease((t - 0.26) / 0.12));
      if (t > 0.38) tween(r, DISC_OUT, DISC_FOLLOW, ease((t - 0.38) / 0.22));
      if (t > 0.7) tween(r, DISC_FOLLOW, REST_R, ease((t - 0.7) / 0.35));
      const bal = ease(t / 0.3) * (1 - ease((t - 0.7) / 0.35));
      set(out.armL, 0.04 - 0.54 * bal, 0.08 + 0.42 * bal, -0.15 - 0.45 * bal, 0);
      out.nod = -0.1;
      break;
    }
    case 'spiral': {
      // overhand: the ball cocked back by the ear, the other arm pointing at
      // the catcher, then the arm comes over and through, across the body
      const r = out.armR;
      tween(r, REST_R, SPIRAL_COCK, ease(t / 0.36));
      if (t > 0.36) tween(r, SPIRAL_COCK, SPIRAL_OUT, ease((t - 0.36) / 0.12));
      if (t > 0.48) tween(r, SPIRAL_OUT, SPIRAL_FOLLOW, ease((t - 0.48) / 0.25));
      if (t > 0.75) tween(r, SPIRAL_FOLLOW, REST_R, ease((t - 0.75) / 0.35));
      const l = out.armL;
      tween(l, REST_L, POINT_L, ease(t / 0.36));
      if (t > 0.36) tween(l, POINT_L, TUCK_L, ease((t - 0.36) / 0.14));
      if (t > 0.75) tween(l, TUCK_L, REST_L, ease((t - 0.75) / 0.35));
      const go = ease((t - 0.36) / 0.12) * (1 - ease((t - 0.75) / 0.35));
      knees(0.25 * (1 - go * 0.5), 0.05 + 0.12 * go, 0.2);
      out.nod = -0.1;
      break;
    }
    case 'catch': {
      // hands out together in front of the chest
      const k = ease(t / 0.25);
      knees(0.3 * k, 0.1 * k, 0.18);
      set(out.armL, 0.04 - 1.4 * k, 0.08 + 0.04 * k, -0.15 - 0.5 * k, -0.3 * k);
      set(out.armR, 0.04 - 1.4 * k, -0.08 - 0.04 * k, -0.15 - 0.5 * k, 0.3 * k);
      out.nod = -0.1 * k;
      break;
    }
    case 'pickup': {
      if (p.flow) {
        // (down into the knees and over at the waist; the hand's put on it: lawnBody.ts)
        const k = bendK(t);
        out.bend = 0.95 * k;
        out.lean = 0.1 * k;
        out.lift = -0.36 * k;
        set(out.armR, 0.04 - 0.9 * k, -0.08, -0.15, 0);
        set(out.armL, 0.04 - 0.35 * k, 0.08 + 0.2 * k, -0.15 - 0.5 * k, 0);
        out.nod = 0.2 * k;
        break;
      }
      // a squat and a bend at the hips, a hand down to the grass (poseBack
      // keeps the feet where they were)
      const k = bendK(t);
      const a = 1.2 * k;
      const lean = STOOP * k;
      for (const [l, s] of [
        [out.legL, 1],
        [out.legR, -1],
      ] as const) {
        l.rx = -a - lean;
        l.rz = s * 0.14 * k + s * 0.03;
        l.bend = 2 * a + 0.06 * (1 - k);
        flat(l, lean);
      }
      out.lean = lean;
      out.lift = LEG * (Math.cos(a) - 1) + HIPS * (1 - Math.cos(lean));
      set(out.armR, 0.04 - (0.3 + lean) * k, -0.08 - 0.05 * k, -0.15 + 0.05 * k, 0);
      set(out.armL, 0.04 - (0.9 + lean) * k, 0.08 + 0.1 * k, -0.15 - 0.6 * k, 0);
      out.nod = 0.3 * k;
      out.turn *= 1 - k;
      break;
    }
    case 'footbagL':
    case 'footbagR': {
      // the knee up and turned out, the inside of the foot up under the bag,
      // arms out to balance, eyes on it
      const k = ease(t / LIFE_T.footbag) * (1 - ease((t - 0.3) / 0.25));
      const right = p.move === 'footbagR';
      const kick = right ? out.legR : out.legL;
      const stand = right ? out.legL : out.legR;
      const s = right ? -1 : 1;
      set(kick, -0.9 * k, s * (0.03 + 0.18 * k), 0.06 + 1.44 * k, 0.35 * k);
      set(stand, 0, -s * 0.03, 0.12, 0);
      flat(stand, 0);
      set(out.armL, -0.3 * k, 0.08 + 0.62 * k, -0.15 - 0.25 * k, 0);
      set(out.armR, -0.3 * k, -0.08 - 0.62 * k, -0.15 - 0.25 * k, 0);
      out.lean = -0.04 * k;
      out.lift = -0.02 * k;
      out.nod = 0.15 + 0.3 * k;
      out.turn *= 0.3;
      break;
    }
    case 'bagToss': {
      // underhand: the arm swung back like a pendulum, then through and up,
      // stepping into it with the other foot
      const back = ease(t / 0.35);
      const through = ease((t - 0.35) / 0.2);
      const rest = 1 - ease((t - 0.9) / 0.4);
      const step = ease(t / 0.4) * rest;
      set(out.legL, -0.32 * step, 0.05, 0.12, 0);
      set(out.legR, 0.22 * step, -0.05, 0.08, 0);
      flat(out.legL, 0.06 * step);
      flat(out.legR, 0.06 * step);
      out.lean = 0.06 * step;
      out.lift = -0.03 * step;
      set(out.armR, 0.04 + (0.86 * back - 2.1 * through) * rest, -0.08 - 0.06 * rest, -0.15 - 0.1 * rest, 0);
      set(out.armL, 0.04 - 0.6 * step, 0.08 + 0.15 * step, -0.15 - 0.4 * step, 0);
      out.nod = 0.05;
      break;
    }
    case 'yogaUp': {
      // reaching up, a little arch back, looking up
      const k = holdK(t);
      set(out.legL, 0, 0.03, 0.02, 0);
      set(out.legR, 0, -0.03, 0.02, 0);
      set(out.armL, 0.04 - 3.0 * k, 0.08 + 0.12 * k, -0.15 + 0.1 * k, 0);
      set(out.armR, 0.04 - 3.0 * k, -0.08 - 0.12 * k, -0.15 + 0.1 * k, 0);
      out.lean = -0.1 * k;
      flat(out.legL, out.lean);
      flat(out.legR, out.lean);
      out.nod = -0.3 * k;
      out.turn *= 1 - k;
      out.lift = 0;
      break;
    }
    case 'yogaFold': {
      // folded right over straight legs, the hands hanging to the toes
      // (poseBack keeps the feet on the mat)
      const k = holdK(t);
      const lean = FOLD * k;
      for (const [l, s] of [
        [out.legL, 1],
        [out.legR, -1],
      ] as const) {
        l.rx = -lean - 0.06 * k;
        l.rz = s * 0.05;
        l.bend = 0.12 * k;
        flat(l, lean);
      }
      out.lean = lean;
      out.lift = HIPS * (1 - Math.cos(lean)) - 0.01 * k;
      set(out.armL, 0.04 - (0.1 + lean) * k, 0.08 + 0.04 * k, -0.15 + 0.08 * k, 0);
      set(out.armR, 0.04 - (0.1 + lean) * k, -0.08 - 0.04 * k, -0.15 + 0.08 * k, 0);
      out.nod = 0.25 * k;
      out.turn *= 1 - k;
      break;
    }
    case 'yogaWarrior': {
      // a lunge, the front knee over the ankle, arms out level to the sides
      const k = holdK(t);
      set(out.legL, -0.85 * k, 0.06, 0.06 + 0.84 * k, 0);
      set(out.legR, 0.55 * k, -0.06, 0.06 - 0.06 * k, 0);
      flat(out.legL, 0);
      flat(out.legR, 0);
      out.lean = 0;
      out.lift = -0.15 * k;
      set(out.armL, 0.04 - 0.04 * k, 0.08 + 1.47 * k, -0.15 + 0.12 * k, 0);
      set(out.armR, 0.04 - 0.04 * k, -0.08 - 1.47 * k, -0.15 + 0.12 * k, 0);
      out.nod = -0.05 * k;
      out.turn *= 1 - k;
      break;
    }
    case 'yogaTree': {
      // balancing on one leg, the other knee raised, hands together overhead,
      // swaying a touch (a tree's foot against the standing knee needs the
      // hip to turn out, which the figures' hips don't)
      const k = holdK(t);
      set(out.legL, 0, 0.03, 0.02, 0);
      flat(out.legL, 0);
      set(out.legR, -1.4 * k, -0.03 - 0.28 * k, 0.06 + 1.5 * k, 0.25 * k);
      set(out.armL, 0.04 - 2.9 * k, 0.08 - 0.22 * k, -0.15 - 0.3 * k, 0);
      set(out.armR, 0.04 - 2.9 * k, -0.08 + 0.22 * k, -0.15 - 0.3 * k, 0);
      out.lean = 0.025 * k * Math.sin(t * 1.3 + seed);
      out.lift = 0;
      out.nod = -0.05 * k;
      out.turn *= 1 - k;
      break;
    }
    case 'yogaSeat': {
      // sat on the mat, legs straight out, folded forward over them reaching
      // for the toes (from standing, down, and back up again)
      if (w.kind !== 'sit') break;
      const k = holdK(t);
      set(out.legL, -1.55 - STRETCH, 0.06, 0.02, 0);
      set(out.legR, -1.55 - STRETCH, -0.06, 0.02, 0);
      flat(out.legL, STRETCH);
      flat(out.legR, STRETCH);
      set(out.armL, -1.1 - STRETCH, 0.1, -0.05, 0);
      set(out.armR, -1.1 - STRETCH, -0.1, -0.05, 0);
      out.lean = STRETCH;
      out.lift = sat(STRETCH);
      out.nod = 0.15;
      out.turn = 0;
      fromStanding(out, k);
      break;
    }
    case 'sit':
      // Crowd.tsx's own way of sitting, sat down into
      if (w.kind === 'sit') fromStanding(out, ease(t / LIFE_T.sitDown));
      break;
    case 'type': {
      // legs out, the laptop on them, typing in bursts, now and then looking
      // up to think
      if (w.kind !== 'sit') break;
      const lean = 0.1;
      set(out.legL, -1.62 - lean, 0.1, 0.25, 0);
      set(out.legR, -1.6 - lean, -0.1, 0.2, 0);
      flat(out.legL, lean);
      flat(out.legR, lean);
      out.lean = lean;
      out.lift = sat(lean);
      const typing = Math.sin(t * 0.37 + seed) > -0.55;
      const a = typing ? Math.sin(t * 17 + seed) : 0;
      const b = typing ? Math.sin(t * 19.5 + seed * 1.3) : 0;
      set(out.armL, -0.5, 0.14, -0.95 + 0.07 * a, -0.25);
      set(out.armR, -0.5, -0.14, -0.95 + 0.07 * b, 0.25);
      out.nod = typing ? 0.42 : 0.1;
      out.turn = typing ? 0 : 0.35 * Math.sin(seed);
      fromStanding(out, ease(t / LIFE_T.sitDown));
      break;
    }
    case 'read': {
      // knees up, the book open on them, a page turned now and then
      if (w.kind !== 'sit') break;
      const lean = 0.1;
      set(out.legL, -2.32 - lean, 0.1, 2.05, 0);
      set(out.legR, -2.28 - lean, -0.1, 2.0, 0);
      flat(out.legL, lean);
      flat(out.legR, lean);
      out.lean = lean;
      out.lift = sat(lean);
      const page = pageTurn(t);
      set(out.armL, -0.75, 0.2, -1.55, -0.55);
      set(out.armR, -0.75 - 0.15 * page, -0.2 + 0.45 * page, -1.55, 0.55 - 0.6 * page);
      out.nod = 0.5;
      out.turn = 0;
      fromStanding(out, ease(t / LIFE_T.sitDown));
      break;
    }
  }
}

/** How often a reader turns a page, and how far through turning one they are (0 … 1 … 0) */
export const PAGE_EVERY = 14;
export const pageTurn = (t: number) => {
  const ph = t % PAGE_EVERY;
  return ph < 0.9 ? Math.sin((Math.PI * ph) / 0.9) : 0;
};
