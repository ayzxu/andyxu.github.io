/* A stand-in for you in a 2-on-2, for the tests: runs, chases loose balls,
   drives and dunks, pulls up for jumpers (let go near the top), passes,
   swipes and shoves, as a person at the keys would. Plain numbers, no
   scene. */
import { initialPlayer } from '../runner';
import { people, stepCrowd } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { stepBalls } from '../ballPhysics';
import { placeHeldBall } from '../dribble';
import { hoopsBody, hoopsKeep, inApron, match, startMatch, stepMatch, toWorld, type YouInput } from '../hoopsGame';
import { HOOPS, type Hoop } from '../venues';
import { floorAt } from '../world';
import { arena, flightAt, flightOut } from '../arena';
import { sim } from '../sim';

export const DT = 1 / 60;

export type Bot = {
  s: ReturnType<typeof initialPlayer>;
  h: Hoop;
  plan: 'drive' | 'jumper' | 'pass' | null;
  spot: [number, number] | null;
  holding: number;
  seed: number;
  rand: () => number;
};

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const realRandom = Math.random;
/** Put the real dice back (a bot game swaps in seeded ones) */
export const restoreRandom = () => {
  Math.random = realRandom;
};

export function startBotGame(court = 0, seed = 1): Bot {
  const hs = HOOPS.filter((o) => o.side === 1);
  const h = hs[court % hs.length];
  const s = initialPlayer();
  const x = h.x + h.nx * 7.5;
  const z = h.z + h.nz * 7.5;
  Object.assign(s, { x, z, y: floorAt(x, z).y, vx: 0, vz: 0, vy: 0 });
  // (the game's own dice too, so a run can be repeated: set before the
  // players are picked and the match starts, since both roll them)
  Math.random = mulberry(seed * 7919 + 13);
  people.length = 0;
  joinGames();
  startMatch(h);
  const rand = mulberry(seed);
  return { s, h, plan: null, spot: null, holding: 0, seed, rand };
}

/** One frame of you, then the game, the balls and the crowd. (`draw`: you, posed, once
    you've moved and before the game has its turn, as the scene does: then the ball in
    your hands is put where they are, dribble.ts) */
export function stepBot(bot: Bot, extra: Partial<YouInput> = {}, draw?: (you: YouInput, dt: number) => void) {
  const { s, h, rand } = bot;
  // (a frame of real time: in a dunk's slow motion, less of the game's)
  const dt = DT * sim.rate;
  const b = match.ball!;
  const floor = floorAt(s.x, s.z, s.y + 0.3).y;
  const grounded = s.y <= floor + 1e-3 && s.vy <= 0;
  let tx = s.x;
  let tz = s.z;
  let press = false;
  let shoot = false;
  let pass = false;
  let turbo = false;
  let dunk = false;
  let dunkPress = false;
  const dist = (x: number, z: number) => Math.hypot(x - h.x, z - h.z);
  if (match.phase === 'live' && !arena.flight) {
    if (match.holder === 'you') {
      bot.holding += dt;
      if (!bot.plan) {
        const r = rand();
        bot.plan = r < 0.35 ? 'drive' : r < 0.8 ? 'jumper' : 'pass';
        const ang = (rand() - 0.5) * 2.4;
        const d = 3 + rand() * 5;
        bot.spot = [h.x + (h.nx * Math.cos(ang) - h.nz * Math.sin(ang)) * d, h.z + (h.nz * Math.cos(ang) + h.nx * Math.sin(ang)) * d];
      }
      if (match.clear) {
        // back out past the arc
        const ax = s.x - h.x;
        const az = s.z - h.z;
        const l = Math.hypot(ax, az) || 1;
        tx = h.x + (ax / l) * 8.2;
        tz = h.z + (az / l) * 8.2;
      } else if (match.jumper) {
        shoot = s.vy > 0.6 || grounded;
      } else if (bot.plan === 'pass') {
        if (bot.holding > 0.6) pass = true;
      } else if (bot.plan === 'drive') {
        tx = h.x + h.nx * 1.5;
        tz = h.z + h.nz * 1.5;
        turbo = true;
        if (dist(s.x, s.z) < 3.5) {
          dunkPress = true;
          dunk = true;
        }
      } else {
        [tx, tz] = bot.spot!;
        if (Math.hypot(tx - s.x, tz - s.z) < 0.6 || bot.holding > 3) {
          press = true;
          shoot = true;
        }
      }
    } else {
      bot.plan = null;
      bot.holding = 0;
      if (!match.holder) {
        // loose: go get it (wherever it went)
        tx = b.x;
        tz = b.z;
        turbo = true;
      } else if (match.holder === match.mate) {
        const [x, z] = toWorld(5.5, -2.5);
        tx = x;
        tz = z;
        if (rand() < dt * 0.5) pass = true;
      } else {
        const w = match.holder;
        tx = w.x + (h.x - w.x) * 0.15;
        tz = w.z + (h.z - w.z) * 0.15;
        if (Math.hypot(w.x - s.x, w.z - s.z) < 1.5 && rand() < dt * 1.5) {
          press = true;
          turbo = rand() < 0.3;
        }
      }
    }
  } else if (match.phase === 'check' || match.phase === 'intro') {
    const [x, z] = toWorld(match.poss === 'us' ? 8 : 5.5, match.poss === 'us' ? 0 : 1.5);
    tx = x;
    tz = z;
  }
  // you on the move (or carried through a dunk)
  const f = arena.flight;
  // (the scene's clock for your arms, as CampusScene keeps it)
  arena.poseT += dt;
  if (f) {
    f.t += dt;
    const [x, y, z, k] = flightAt(f, f.t);
    Object.assign(s, { x, y, z, vx: 0, vz: 0, vy: 0 });
    if (k >= 1) {
      arena.flight = null;
      [s.vy, s.facing] = flightOut(f);
    }
  } else {
    const dx = tx - s.x;
    const dz = tz - s.z;
    const d = Math.hypot(dx, dz);
    const top = turbo && match.turbo > 0.02 ? arena.sprint : arena.run;
    const want = d > 0.3 ? Math.min(top, d * 4) : 0;
    const wx = d > 1e-6 ? (dx / d) * want : 0;
    const wz = d > 1e-6 ? (dz / d) * want : 0;
    const k = Math.min(1, dt * 10);
    s.vx += (wx - s.vx) * k;
    s.vz += (wz - s.vz) * k;
    // (drawn, you turn as the scene turns you; it makes no odds to the game)
    const turn = Math.atan2(-dx, -dz);
    if (d > 0.3) s.facing += Math.atan2(Math.sin(turn - s.facing), Math.cos(turn - s.facing)) * (draw ? Math.min(1, dt * 13) : 1);
    if (match.jumper && match.jumper.t === 0 && grounded) s.vy = arena.jump;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    s.vy -= 20 * dt;
    s.y += s.vy * dt;
    const fl = floorAt(s.x, s.z, s.y + 0.3).y;
    if (s.y < fl) {
      s.y = fl;
      s.vy = 0;
    }
  }
  if (match.shoved) {
    s.vx += match.shoved.vx;
    s.vz += match.shoved.vz;
    match.shoved = null;
  }
  // as Ballgames does: put on the court to start, kept in the apron
  if (match.placeYou) {
    if (!inApron(s.x, s.z)) [s.x, s.z] = match.placeYou;
    match.placeYou = null;
  }
  const keep = arena.flight ? null : hoopsKeep(s.x, s.z);
  if (keep) [s.x, s.z] = keep;
  const body = hoopsBody(s.x, s.z, s.y - floorAt(s.x, s.z, s.y + 0.3).y);
  if (body) {
    s.x += body[0];
    s.z += body[1];
  }
  const fl = floorAt(s.x, s.z, s.y + 0.3).y;
  const you: YouInput = { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, facing: s.facing, up: s.y - fl, shoot, press, pass, turbo, dunk, dunkPress, ...extra };
  if (draw) {
    draw(you, dt);
    if (b.held === 'you') placeHeldBall(b, { x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, facing: s.facing, airborne: you.up > 0.02 }, dt);
  }
  stepGames(dt, { x: s.x, z: s.z, holding: null });
  stepMatch(dt, you);
  stepBalls(dt, s.x, s.z);
  stepCrowd(dt, s, () => true);
  return you;
}
