/* fieldPlay — people at play on the fields: joggers running laps in
   Gesling's lanes, pickup basketball round a hoop (one shoots, the rest
   jostle for the rebound, whoever gets it dribbles out and shoots), tennis
   rallies, and a soccer kick-about passing a ball round a ring. They're
   crowd people (crowd.ts), standing about as far as it knows, whose spot
   this moves every frame: so they react to being bumped, hit or waved at
   just as everyone else does, and the game waits for them. The balls are
   real (ballPhysics.ts), except a rally's, which is flown along its arcs. */

import { Act, blank, people, type Person } from './crowdSim';
import { floorAt, PITCHES, TRACK } from './world';
import { pitchLocal, pitchWorld, trackLoop, type Pitch } from './pitches';
import { HOOPS, type Hoop } from './venues';
import { ballClock, balls, launch, makeBall, returnHome, shotAt, type Ball } from './ballPhysics';
import { sfx } from './sfx';
import { armsAt, HANG_ARMS, type Arm, type DunkId } from './dunks';

export type Move = 'none' | 'ready' | 'dribble' | 'hold' | 'shoot' | 'swing' | 'serve' | 'kick' | 'defend' | 'block' | 'cheer' | 'dunk' | 'hang' | 'shove' | 'swipe' | 'pass';

/** What a player's doing, on top of what crowd.ts knows */
export type Play = {
  /** their speed over the ground now (crowd.ts strides to it) */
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
};

/** Room in the crowd for the players */
export const PLAY_ROOM = 40;

const GRAVITY = 9.81;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** yaw toward a point: crowd.ts's convention, forward = (sin, cos) */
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
  w.home[2] = p.pace > 1.2 && d > 0.4 ? Math.atan2(dx, dz) : p.face;
}

export function setMove(w: Person, move: Move) {
  const p = w.play!;
  if (p.move !== move) {
    p.move = move;
    p.t = 0;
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

/** Fill the fields: called after crowd.ts's populate, which empties `people` */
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
    const [x, z] = pitchWorld(c, (k ? 1 : -1) * 2.5, c.wid / 2 + 1.3);
    p.tx = x;
    p.tz = z;
    p.speed = 3;
    p.face = yawTo(w.x, w.z, c.x, c.z);
    steer(w, dt);
    if (p.move === 'cheer' && p.t > 1.4) setMove(w, 'none');
    if (p.move !== 'cheer') setMove(w, p.pace < 0.3 ? 'ready' : 'none');
  });
  g.ball.held = 'script';
  holdAt(g.ball, hands(g.players[0], 0.3, 0.95, 0.2));
}

/** Where the watchers stand: along the near sideline of the half in play */
function benchSpot(g: Hoops, k: number): [number, number] {
  const c = g.hoop.court;
  const [hu] = pitchLocal(c, g.hoop.x, g.hoop.z);
  const u = Math.sign(hu || 1) * (c.len / 2) * (0.2 + 0.16 * k);
  return pitchWorld(c, u, c.wid / 2 + 1.4 + (k % 2) * 0.5);
}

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
    if (g.t >= 0.8) {
      sfx('racket', b.x, b.y, b.z, 1.2);
      g.path = rallyPath(g, i, b.x, b.y + 0.3, b.z, true, g.limit <= 1);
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
      sfx('bounce', path.bx, b.y, path.bz, 0.5);
    }
    const t2 = t - path.t1;
    const k = Math.min(1, t2 / path.t2);
    holdAt(b, [path.bx + (path.x1 - path.bx) * k, b.r + floorAt(path.bx, path.bz).y + path.vy2 * t2 - (GRAVITY * t2 * t2) / 2, path.bz + (path.z1 - path.bz) * k]);
  }
  // the receiver runs to meet it and swings; the hitter drifts back to the middle
  const rp = recv.play!;
  const right = 0.55;
  // stand to the ball's left, so it meets the racket hand
  const ri = g.hitter === 0 ? 1 : 0;
  const fx = Math.sin(faceNet(ri as 0 | 1));
  const fz = Math.cos(faceNet(ri as 0 | 1));
  rp.tx = path.x1 + fz * right;
  rp.tz = path.z1 - fx * right;
  rp.speed = 5;
  rp.face = faceNet(ri as 0 | 1);
  if (t > path.t1 + path.t2 - 0.3) setMove(recv, 'swing');
  else setMove(recv, rp.pace > 0.6 ? 'none' : 'ready');
  steer(recv, dt);
  const hp = hit.play!;
  const [hx, hz] = base(g.hitter);
  hp.tx = hx;
  hp.tz = hz;
  hp.speed = 2.5;
  hp.face = faceNet(g.hitter);
  if (hp.move === 'swing' && hp.t > 0.55) setMove(hit, 'none');
  if (hp.move === 'serve' && hp.t > 1.2) setMove(hit, 'none');
  if (hp.move === 'none' && hp.pace < 0.4) setMove(hit, 'ready');
  steer(hit, dt);

  if (t >= path.t1 + path.t2) {
    // struck back (or, now and then, into the net)
    g.shots++;
    sfx('racket', b.x, b.y, b.z, 1);
    g.hitter = g.hitter === 0 ? 1 : 0;
    g.path = rallyPath(g, g.hitter, b.x, b.y, b.z, false, g.shots >= g.limit);
    g.t = 0;
    g.bounced = false;
  }
}

/* soccer: passing it round a ring */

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
      p.tx = b.x - Math.sin(aim) * 0.45;
      p.tz = b.z - Math.cos(aim) * 0.45;
      p.speed = 2;
      p.face = aim;
      b.vx *= 1 - Math.min(1, dt * 6);
      b.vz *= 1 - Math.min(1, dt * 6);
      if (g.t > g.wait && p.move !== 'kick') setMove(w, 'kick');
      if (p.move === 'kick' && p.t > 0.22) {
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
      // at their feet and slow enough to stop: trapped
      if (free(w) && !yours && low && Math.hypot(w.x - b.x, w.z - b.z) < 0.7 && speed < 8 && (w === tgt || speed < 2.5) && b.by !== w) {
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

type Limb = { rx: number; rz: number; bend: number; end: number };
type PoseLike = { legL: Limb; legR: Limb; armL: Limb; armR: Limb; nod: number; turn: number; lean: number; lift: number };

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
const put = (l: Limb, a: Arm, side: 1 | -1) => set(l, a.rx, side * a.rz, a.bend, 0);

/** A player's move, over whatever crowd.ts posed them doing (Crowd.tsx's
    poseOf calls this before reactions, which win) */
export function sportPose(w: Person, out: PoseLike) {
  const p = w.play;
  if (!p || p.move === 'none') return;
  const t = p.t;
  const moving = w.gait > 0.15;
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
  switch (p.move) {
    case 'ready':
      knees(0.55, 0.22);
      set(out.armL, -0.5, 0.25, -1.0, 0);
      set(out.armR, -0.5, -0.25, -1.0, 0);
      break;
    case 'defend':
      // low, wide, hands out
      knees(0.75, 0.3, 0.22);
      set(out.armL, -0.7, 0.75, -0.4, 0);
      set(out.armR, -0.7, -0.75, -0.4, 0);
      break;
    case 'block':
      // both hands straight up
      set(out.armL, -2.95, 0.15, -0.1, 0);
      set(out.armR, -2.95, -0.15, -0.1, 0);
      out.nod = -0.35;
      break;
    case 'cheer': {
      // arms up, pumping
      const k = Math.abs(Math.sin(t * 9));
      set(out.armL, -2.6 - 0.3 * k, 0.45, -0.3 - 0.5 * k, 0);
      set(out.armR, -2.6 - 0.3 * k, -0.45, -0.3 - 0.5 * k, 0);
      out.nod = -0.3;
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
      // the dunk's own arms (dunks.ts): 0.9 of the way through as the ball
      // goes down half a second up, then the follow-through
      const a = armsAt(p.style ?? 'power', Math.min(1, t / 0.556));
      put(out.armL, a.arms[0], 1);
      put(out.armR, a.arms[1], -1);
      for (const [l, sd] of [
        [out.legL, 1],
        [out.legR, -1],
      ] as const) {
        l.rx = -1.1 * a.tuck;
        l.rz = sd * (0.06 + 0.3 * a.legsApart);
        l.bend = 1.5 * a.tuck;
        l.end = 0.3;
      }
      out.nod = -0.3;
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
      break;
    }
    case 'pass': {
      // a chest pass: pushed out from the chest, back in
      const go = ease(t / 0.1) * (1 - ease((t - 0.22) / 0.2));
      set(out.armL, -1.0 - 0.5 * go, -0.38 + 0.33 * go, -1.3 + 1.25 * go, 0);
      set(out.armR, -1.0 - 0.5 * go, 0.38 - 0.33 * go, -1.3 + 1.25 * go, 0);
      break;
    }
    case 'shoot': {
      const k = ease(t / 0.5);
      if (t < 0.5) {
        knees(0.8 * Math.sin(Math.PI * k), 0.08);
        set(out.armL, -1.0 - 1.5 * k, 0.15, -1.5 + 0.5 * k, -0.2);
        set(out.armR, -1.0 - 1.6 * k, -0.15, -1.6 + 0.4 * k, 0.2);
      } else {
        // up on the toes, arms up, the wrist snapped through
        knees(0, 0);
        const hop = Math.max(0, Math.sin(Math.PI * Math.min(1, (t - 0.45) / 0.35)));
        out.lift += 0.18 * hop;
        set(out.armL, -2.6, 0.3, -0.6, 0);
        set(out.armR, -2.95, -0.1, -0.25 - 0.6 * ease((t - 0.5) / 0.2), 0);
      }
      out.nod = -0.25;
      break;
    }
    case 'swing': {
      // a forehand: the racket arm back, then across in front
      const k = ease(t / 0.45);
      knees(0.45, 0.18, 0.18);
      set(out.armR, 0.7 - 2.3 * k, -0.9 + 0.7 * k, -0.35, 0);
      set(out.armL, -0.6 - 0.3 * k, 0.4, -0.8, 0);
      out.turn = 0.5 - k;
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
