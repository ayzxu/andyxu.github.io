import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../venues';
import { initialPlayer } from '../runner';
import { people, stepCrowd } from '../crowdSim';
import { lawnCourts, SPIKE } from '../lawn';
import { groundAt } from '../world';
import { arena } from '../arena';
import {
  CLEAR,
  endSpike,
  joinSpike,
  REACH,
  rematchSpike,
  serveQuality,
  spike,
  spikeKeep,
  spikePlayers,
  spikeNear,
  spikeStats,
  spikeTesting,
  startSpike,
  stepSpike,
  type LawnYou,
} from '../spikeballGame';
import { restoreRandom, seedRandom, seedsFor } from './seeded';

const DT = 1 / 60;
/** the bot's reaction to a new ring, seconds */
const REACT = Number(process.env.REACT ?? 0.3);
const court = lawnCourts().spike!;

// (the games roll their dice with Math.random: seeded, every run plays the same frames)
beforeEach(() => seedRandom(1));
afterEach(restoreRandom);

/** A stand-in for Ballgames.tsx and the Walker: you, moved by a bot */
type Bot = { x: number; z: number; vx: number; vz: number; up: number; vy: number };

function youOf(b: Bot, hit: boolean, alt: boolean, aimX: number, aimY: number): LawnYou {
  const y = groundAt(b.x, b.z) + b.up;
  return { x: b.x, y, z: b.z, vx: b.vx, vz: b.vz, up: b.up, airborne: b.up > 0, facing: 0, hit, alt, hitHeld: hit, aimX, aimY };
}

/** The bot: walks to the ring when it's yours, presses as the ball comes
    into reach, tosses and serves; `smart` aims its smashes away from them */
function makeBot(smart: boolean) {
  const b: Bot = { x: court.x - 2.5, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 };
  let cool = 0;
  // a person's beat to see the ring before they move for it
  let seen: object | null = null;
  let wait = 0;
  return {
    b,
    step(): LawnYou {
      if (spike.placeYou) {
        b.x = spike.placeYou.x;
        b.z = spike.placeYou.z;
        spike.placeYou = null;
      }
      let hit = false;
      const alt = false;
      let aimX = 0;
      let aimY = 0;
      let tx = b.x;
      let tz = b.z;
      const cue = spike.cue;
      const ball = spike.ball!;
      cool -= DT;
      if (spike.phase === 'serve' && spike.serving === 'you') {
        const h = ball.y - groundAt(b.x, b.z);
        // toss, then slap it as it falls past chest height
        if (cool <= 0 && h < 1.0 && Math.random() < 0.05) {
          hit = true;
          cool = 0.3;
        }
        if (cool <= 0 && h > 1.05 && h < 1.35 && ball.y < lastY) {
          hit = true;
          cool = 0.5;
        }
      } else if (spike.phase === 'rally') {
        if (cue !== seen) {
          seen = cue;
          wait = REACT;
        }
        wait -= DT;
        if (cue && cue.who === 'you' && wait <= 0) {
          tx = cue.x;
          tz = cue.z;
        }
        const d = Math.hypot(ball.x - b.x, ball.z - b.z);
        const hb = ball.y - groundAt(b.x, b.z);
        if (cue && cue.who === 'you' && d < REACH - 0.2 && hb < 1.6 && hb > 0.3 && cool <= 0) {
          hit = true;
          cool = 0.6;
          if (smart) {
            // the cut that sends it furthest from both of them
            let fx = court.x - b.x;
            let fz = court.z - b.z;
            const fd = Math.hypot(fx, fz) || 1;
            fx /= fd;
            fz /= fd;
            let best = -1;
            for (const cut of [-1, -0.5, 0, 0.5, 1]) {
              const c = Math.cos(cut);
              const s = Math.sin(cut);
              const x = court.x + (fx * c - fz * s) * 3;
              const z = court.z + (fx * s + fz * c) * 3;
              let near = Infinity;
              for (const w of spikePlayers()) if (w.team === 1) near = Math.min(near, Math.hypot(w.x - x, w.z - z));
              if (near > best) {
                best = near;
                aimX = cut;
              }
            }
            aimY = 0.3;
          } else aimX = Math.random() * 2 - 1;
        }
      }
      lastY = ball.y;
      // walk (5.8 m/s) toward the target, plus the game's pull
      const dx = tx - b.x;
      const dz = tz - b.z;
      const dd = Math.hypot(dx, dz);
      const sp = Math.min(5.8, dd / DT);
      b.vx = dd > 1e-6 ? (dx / dd) * sp : 0;
      b.vz = dd > 1e-6 ? (dz / dd) * sp : 0;
      b.vx += spike.pull.vx;
      b.vz += spike.pull.vz;
      b.x += b.vx * DT;
      b.z += b.vz * DT;
      const keep = spikeKeep(b.x, b.z);
      if (keep) [b.x, b.z] = keep;
      return youOf(b, hit, alt, aimX, aimY);
    },
  };
}
let lastY = 0;

function setup() {
  people.length = 0;
  joinSpike();
}

/** Play whole games: returns who won each, and per game the touches and points */
function playGames(n: number, smart: boolean, check?: () => void) {
  const s = initialPlayer();
  const bot = makeBot(smart);
  const wins: ('us' | 'them')[] = [];
  startSpike(bot.b.x, bot.b.z);
  for (let game = 0; game < n; game++) {
    if (game > 0) rematchSpike();
    for (let t = 0; t < 900 && spike.phase !== 'over'; t += DT) {
      const me = bot.step();
      Object.assign(s, { x: bot.b.x, z: bot.b.z });
      stepSpike(DT, me);
      stepCrowd(DT, s, () => true);
      check?.();
    }
    expect(spike.phase).toBe('over');
    wins.push(spike.winner!);
  }
  return wins;
}

/** The last point's line in the game's log: who won it, and why */
function lastLog() {
  return spikeStats.log[spikeStats.log.length - 1];
}

function clearStats() {
  spikeStats.touches = spikeStats.points = spikeStats.rims = spikeStats.nets = 0;
  for (const k of Object.keys(spikeStats.faults)) delete spikeStats.faults[k];
  spikeStats.log.length = 0;
  for (const k of Object.keys(spikeStats.timing) as (keyof typeof spikeStats.timing)[]) spikeStats.timing[k] = 0;
}

/** You, standing still where the game put you */
function standing(): LawnYou {
  const [me] = spikePlayers();
  return youOf({ x: me.x, z: me.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0);
}

/** Into a rally by hand: your side's ball, `touches` used, slot `last` the last to play it, the
    ball hanging a metre and a half up on your side (so the rules can be checked one at a time) */
function midRally(touches: number, last: number) {
  setup();
  startSpike(court.x - 3, court.z);
  clearStats();
  const g = spikeTesting.state();
  spike.phase = 'rally';
  g.side = 0;
  g.touches = touches;
  g.last = last;
  g.netHits = 0;
  g.toNet = false;
  g.serveLive = false;
  g.score = [3, 3];
  const [me] = spikePlayers();
  g.fly = { x: me.x, y: g.gy + 1.5, z: me.z, vx: 0, vy: 0, vz: 0, spin: 0 };
  return g;
}

describe('spikeball', () => {
  it('your arms are on their way before the ball is, and the touch takes the move on through', () => {
    // your partner's pop, dropping to you: the second touch, yours to play
    const g = midRally(1, 1);
    const [me] = spikePlayers();
    g.fly = { x: me.x + 0.3, y: g.gy + 3.2, z: me.z, vx: 0, vy: 0, vz: 0, spin: 0 };
    const you = standing();
    let early = 0;
    let touched = false;
    const t0 = spikeStats.touches;
    for (let k = 0; k < 240 && !touched; k++) {
      const f = g.fly!;
      // (pressed as it gets to about chest height)
      const hit = f.vy < 0 && f.y - g.gy < 1.35;
      stepSpike(DT, { ...you, hit });
      // (the scene's own clock for your arms)
      arena.poseT += DT;
      touched = spikeStats.touches > t0;
      if (!touched && (arena.pose === 'set' || arena.pose === 'bump')) {
        early++;
        // held short of the touch till the ball's there
        expect(arena.poseT).toBeLessThan(-0.07 + DT + 1e-9);
      }
    }
    expect(touched).toBe(true);
    expect(early).toBeGreaterThan(6);
    expect(['set', 'bump']).toContain(arena.pose);
    expect(arena.poseT).toBeGreaterThanOrEqual(0);
    expect(arena.poseT).toBeLessThan(0.05);
  });

  it('has a set on the lawn and lets you join from beside it', () => {
    expect(court).toBeTruthy();
    setup();
    expect(spikeNear(court.x + 6, court.z)).toBe(true);
    expect(spikeNear(court.x + 30, court.z)).toBe(false);
  });

  it('plays whole games through: a winner every time, the ball and everyone where they should be', () => {
    setup();
    let bad = 0;
    let through = 0;
    const wins = playGames(Number(process.env.G ?? 3), false, () => {
      const b = spike.ball!;
      if (!Number.isFinite(b.x + b.y + b.z)) bad++;
      // never under the grass by more than its radius, never off across the campus
      if (b.y < groundAt(b.x, b.z) - 0.05 - 1e-6) bad++;
      if (Math.hypot(b.x - court.x, b.z - court.z) > 40) bad++;
      // nobody stands in the net (a body's about 0.15 m across the middle, more at the shoulders)
      for (const w of people) if (w.play && Math.hypot(w.x - court.x, w.z - court.z) < SPIKE.rim + 0.15) through++;
    });
    expect(wins).toHaveLength(Number(process.env.G ?? 3));
    const { us, them } = spike.score;
    // to 11, two clear, capped at 15
    expect(Math.max(us, them)).toBeGreaterThanOrEqual(11);
    expect(Math.abs(us - them) >= 2 || Math.max(us, them) === 15).toBe(true);
    expect(Math.max(us, them)).toBeLessThanOrEqual(15);
    expect(bad, 'ball off the map or under the grass').toBe(0);
    expect(through, 'someone in the net').toBe(0);
    endSpike();
    expect(arena.on).toBe(false);
  }, 90000);

  it('keeps the NPCs rallying when nobody has joined', () => {
    setup();
    clearStats();
    const s = initialPlayer();
    const me = youOf({ x: court.x + 9, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0);
    Object.assign(s, { x: me.x, z: me.z });
    let bad = 0;
    for (let t = 0; t < 120; t += DT) {
      stepSpike(DT, me);
      stepCrowd(DT, s, () => true);
      const b = spike.ball!;
      if (!Number.isFinite(b.x + b.y + b.z) || b.y < groundAt(b.x, b.z) - 0.05 - 1e-6) bad++;
    }
    expect(spike.on).toBe(false);
    expect(bad).toBe(0);
    // a touch every second or two (with the pauses between points, and the serves)
    expect(spikeStats.touches).toBeGreaterThan(40);
    expect(spikeStats.points).toBeGreaterThan(5);
  }, 90000);

  it('starts, ends and rematches cleanly', () => {
    setup();
    const crowd = people.length;
    startSpike(court.x - 3, court.z);
    expect(spike.on).toBe(true);
    expect(arena.on).toBe(true);
    expect(spike.score).toEqual({ us: 0, them: 0 });
    expect(spike.phase).toBe('serve');
    // (not put on your spot: you're walked there, the camera following)
    expect(spike.placeYou).toBe(null);
    expect(Math.hypot(spike.pull.vx, spike.pull.vz)).toBe(0);
    stepSpike(DT, youOf({ x: court.x - 6, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0));
    expect(Math.hypot(spike.pull.vx, spike.pull.vz)).toBeGreaterThan(2);
    // the one you stood in for goes and watches, not into the game
    expect(people.length).toBe(crowd);
    const g = spikeTesting.state();
    g.score = [7, 9];
    spike.phase = 'over';
    spike.winner = 'them';
    rematchSpike();
    expect(spike.score).toEqual({ us: 0, them: 0 });
    expect(spike.winner).toBe(null);
    expect(spike.phase).toBe('serve');
    expect(spike.on).toBe(true);
    endSpike();
    expect(spike.on).toBe(false);
    expect(arena.on).toBe(false);
    expect(spike.prompt).toBe('');
    expect(spike.cue).toBe(null);
    expect(people.length).toBe(crowd);
    // and the NPCs pick it up again: a few seconds on, the ball's been played
    clearStats();
    const me = youOf({ x: court.x + 9, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0);
    for (let t = 0; t < 20; t += DT) stepSpike(DT, me);
    expect(spikeStats.touches).toBeGreaterThan(0);
    // and you can start again
    startSpike(court.x + 3, court.z);
    expect(spike.on).toBe(true);
    endSpike();
  });

  it('runs in well under a tenth of a millisecond a frame', () => {
    setup();
    const bot = makeBot(false);
    startSpike(bot.b.x, bot.b.z);
    let spent = 0;
    let frames = 0;
    for (let t = 0; t < 120; t += DT) {
      const me = bot.step();
      const t0 = performance.now();
      stepSpike(DT, me);
      spent += performance.now() - t0;
      frames++;
      if (spike.phase === 'over') rematchSpike();
    }
    endSpike();
    expect(spent / frames).toBeLessThan(0.05);
  });

  it('calls a rim hit a fault, and the pocket fine', () => {
    let g = midRally(0, -1);
    // dropped onto the rim from your side's smash: your point lost
    g.toNet = true;
    g.fly = { x: g.cx + SPIKE.rim, y: g.gy + SPIKE.high + 0.3, z: g.cz, vx: 0, vy: -4, vz: 0, spin: 0 };
    for (let i = 0; i < 20 && spike.phase === 'rally'; i++) stepSpike(DT, standing());
    expect(spikeStats.rims).toBe(1);
    expect(spike.score).toEqual({ us: 3, them: 4 });
    expect(lastLog()).toMatch(/^them Off the rim/);
    endSpike();
    // into the pocket, just inside the rim: a good shot, their ball now
    g = midRally(0, -1);
    g.toNet = true;
    g.fly = { x: g.cx + SPIKE.rim - 0.1, y: g.gy + SPIKE.high + 0.3, z: g.cz, vx: 0, vy: -6, vz: 0, spin: 0 };
    for (let i = 0; i < 20 && g.netHits === 0; i++) stepSpike(DT, standing());
    expect(spikeStats.rims).toBe(0);
    expect(g.netHits).toBe(1);
    expect(spike.side).toBe('them');
    expect(spike.score).toEqual({ us: 3, them: 3 });
    endSpike();
  });

  it('calls a fourth touch a fault', () => {
    midRally(3, 1);
    expect(spikeTesting.touch(0, 'pop')).toBe(true);
    expect(spike.score).toEqual({ us: 3, them: 4 });
    expect(lastLog()).toMatch(/^them Four touches/);
    endSpike();
  });

  it("won't let the same player touch it twice running, but partners can alternate", () => {
    let g = midRally(1, 0);
    expect(spikeTesting.touch(0, 'pop')).toBe(true);
    expect(spike.score).toEqual({ us: 3, them: 4 });
    expect(lastLog()).toMatch(/^them Touched it twice/);
    endSpike();
    g = midRally(1, 0);
    expect(spikeTesting.touch(1, 'set')).toBe(true);
    expect(g.touches).toBe(2);
    expect(g.last).toBe(1);
    expect(spike.score).toEqual({ us: 3, them: 3 });
    expect(spike.phase).toBe('rally');
    endSpike();
  });

  it('serves best with the ball falling past chest height', () => {
    expect(serveQuality({ h: 1.2, vh: -2 })).toBeCloseTo(1);
    expect(serveQuality({ h: 1.5, vh: 1 })).toBeLessThan(0.5);
    expect(serveQuality({ h: 0.5, vh: -3 })).toBeLessThan(0.5);
  });

  it('keeps you out of the net and on the lawn', () => {
    setup();
    startSpike(court.x - 3, court.z);
    const k = spikeKeep(court.x + 0.1, court.z)!;
    expect(Math.hypot(k[0] - court.x, k[1] - court.z)).toBeGreaterThanOrEqual(CLEAR - 1e-6);
    // from out past the lawn, back in a stride at a time (no jump), till you're on it
    let far: [number, number] = [court.x + 12, court.z];
    for (let i = 0; i < 200; i++) {
      const next = spikeKeep(far[0], far[1]);
      if (!next) break;
      expect(Math.hypot(next[0] - far[0], next[1] - far[1])).toBeLessThan(0.1);
      far = next;
    }
    expect(Math.hypot(far[0] - court.x, far[1] - court.z)).toBeLessThanOrEqual(SPIKE.room + 2.5 + 1e-6);
    endSpike();
  });
});

/* --- Whole-game simulations, frame by frame, with everything watched ---------------------------- */

/** watching from beside the lawn; joined and doing nothing, mashing, playing like a beginner, or
    well; or joining and leaving every few seconds (mashing while in), whatever's going on */
type Kind = 'watch' | 'idle' | 'masher' | 'sloppy' | 'smart' | 'hopper';

/** You, as the Walker and Ballgames.tsx move you: keys to a velocity (eased, as the Walker's grip),
    the game's placeYou (a jump, the camera cut, only when it's far), its pull (a nudge to the
    velocity) and spikeKeep. Moved by one of a few bots. */
function makeYou(kind: Kind) {
  const b = { x: court.x - 3, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 };
  let dirX = 0;
  let dirZ = 0;
  let change = 0;
  let cool = 0;
  let seen: object | null = null;
  let wait = 0;
  let prevY = 0;
  let pressAt = 0;
  let pressed = false;
  return {
    b,
    /** put somewhere by the game this frame */
    placed: false,
    step(): LawnYou {
      let hit = false;
      let alt = false;
      let aimX = 0;
      let aimY = 0;
      let tx = 0;
      let tz = 0;
      const ball = spike.ball!;
      cool -= DT;
      if (kind === 'masher' || kind === 'hopper') {
        change -= DT;
        if (change <= 0) {
          change = 0.3 + Math.random() * 0.9;
          const a = Math.random() * Math.PI * 2;
          const go = Math.random() < 0.7;
          dirX = go ? Math.cos(a) : 0;
          dirZ = go ? Math.sin(a) : 0;
        }
        tx = dirX;
        tz = dirZ;
        hit = Math.random() < DT * 2.5;
        alt = !hit && Math.random() < DT * 0.6;
        if (b.up === 0 && Math.random() < DT * 0.4) b.vy = 5.5;
      } else if (kind === 'sloppy') {
        // a beginner: heads for the ring (a little slow to see it), presses about when the ball
        // gets there (give or take a few tenths of a second), aims anywhere
        const cue = spike.cue;
        if (spike.phase === 'serve' && spike.serving === 'you') {
          if (cool <= 0 && Math.random() < DT * 2) {
            hit = true;
            cool = 0.4;
          }
        } else if (spike.phase === 'rally' && cue && cue.who === 'you') {
          if (cue !== seen) {
            seen = cue;
            wait = REACT + Math.random() * 0.25;
            pressAt = Math.random() * 0.55 - 0.15;
            pressed = false;
          }
          wait -= DT;
          if (wait <= 0) {
            const dx = cue.x - b.x;
            const dz = cue.z - b.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.3) {
              tx = dx / d;
              tz = dz / d;
            }
          }
          // (the ring's time to go stops at nothing: a late press, counted on from there)
          if (cue.t <= 0) pressAt += DT;
          if (!pressed && cue.t <= Math.max(0, pressAt)) {
            pressed = true;
            hit = true;
            aimX = Math.random() * 2 - 1;
            aimY = Math.random() * 2 - 1;
          }
        }
      } else if (kind === 'smart') {
        const cue = spike.cue;
        const h = ball.y - groundAt(b.x, b.z);
        if (spike.phase === 'serve' && spike.serving === 'you') {
          if (cool <= 0 && h < 1.0 && Math.random() < 0.05) {
            hit = true;
            cool = 0.3;
          }
          if (cool <= 0 && h > 1.05 && h < 1.35 && ball.y < prevY) {
            hit = true;
            cool = 0.5;
          }
        } else if (spike.phase === 'rally') {
          if (cue !== seen) {
            seen = cue;
            wait = REACT;
          }
          wait -= DT;
          if (cue && cue.who === 'you' && wait <= 0) {
            const dx = cue.x - b.x;
            const dz = cue.z - b.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.2) {
              tx = dx / d;
              tz = dz / d;
            }
          }
          const d = Math.hypot(ball.x - b.x, ball.z - b.z);
          if (cue && cue.who === 'you' && d < REACH - 0.3 && h < 1.5 && h > 0.4 && ball.y < prevY && cool <= 0) {
            hit = true;
            cool = 0.6;
            // the cut that sends it furthest from both of them
            let fx = court.x - b.x;
            let fz = court.z - b.z;
            const fd = Math.hypot(fx, fz) || 1;
            fx /= fd;
            fz /= fd;
            let best = -1;
            for (const cut of [-1, -0.5, 0, 0.5, 1]) {
              const c = Math.cos(cut);
              const s = Math.sin(cut);
              const x = court.x + (fx * c - fz * s) * 3;
              const z = court.z + (fx * s + fz * c) * 3;
              let near = Infinity;
              for (const w of spikePlayers()) if (w.team === 1) near = Math.min(near, Math.hypot(w.x - x, w.z - z));
              if (near > best) {
                best = near;
                aimX = cut;
              }
            }
            aimY = 0.6;
          }
        }
      }
      prevY = ball.y;
      // the Walker: toward the keys' velocity, with its grip
      const air = b.up > 0;
      const mag = Math.hypot(tx, tz);
      // (run to your ball by the game: the keys only aim then)
      const steered = arena.steer.on && !air;
      const grip = air ? 2.2 : steered ? 10 : mag > 0 ? 7 : 11;
      b.vx += ((steered ? arena.steer.vx : tx * 5.8) - b.vx) * Math.min(1, DT * grip);
      b.vz += ((steered ? arena.steer.vz : tz * 5.8) - b.vz) * Math.min(1, DT * grip);
      b.x += b.vx * DT;
      b.z += b.vz * DT;
      if (b.up > 0 || b.vy > 0) {
        b.vy -= 9.81 * 1.6 * DT;
        b.up = Math.max(0, b.up + b.vy * DT);
        if (b.up === 0) b.vy = 0;
      }
      // (the keys are the aim: they turn with the camera; held for a cut, they're what the bot steers by)
      if (!aimX && !aimY && mag > 0) {
        aimX = Math.cos(arena.yaw) * tx - Math.sin(arena.yaw) * tz;
        aimY = -Math.sin(arena.yaw) * tx - Math.cos(arena.yaw) * tz;
      }
      const y = groundAt(b.x, b.z) + b.up;
      return { x: b.x, y, z: b.z, vx: b.vx, vz: b.vz, up: b.up, airborne: b.up > 0, facing: 0, hit, alt, hitHeld: hit, aimX, aimY };
    },
    /** what Ballgames.tsx does after stepSpike */
    after() {
      if (b.up === 0) {
        const k = Math.min(1, DT * 11);
        b.vx += spike.pull.vx * k;
        b.vz += spike.pull.vz * k;
      }
      const keep = spikeKeep(b.x, b.z);
      if (keep) [b.x, b.z] = keep;
    },
    /** what Ballgames.tsx does before it: put where the game asks, the camera cut if it's far */
    before() {
      this.placed = !!spike.placeYou;
      if (spike.placeYou) {
        const at = spike.placeYou;
        spike.placeYou = null;
        if (Math.hypot(at.x - b.x, at.z - b.z) > 1.5) arena.cut = true;
        Object.assign(b, { x: at.x, z: at.z, vx: 0, vz: 0 });
      }
    },
  };
}

type Report = {
  npcJump: number;
  ballJump: number;
  nan: number;
  under: number;
  inNet: number;
  inRim: number;
  playerInNet: number;
  camJump: number;
  lookJump: number;
  cuts: number;
  scoreBad: number;
  stuck: string[];
  points: number;
  rallies: number;
  maxRally: number;
  won: number;
  lost: number;
  /** games: won, and played */
  games: number;
  wins: number;
  /** times you joined mid-game (the hopper) */
  joins: number;
  /** the first frame each check failed on: what was going on */
  why: Record<string, string>;
};

/** Play `seconds` of it, frame by frame, watching everything: joined as `kind` (or watching from
    beside the lawn, or in and out) */
function simulate(seconds: number, kind: Kind, seed?: number): Report {
  if (seed !== undefined) seedRandom(seed);
  const hopper = kind === 'hopper';
  let nextHop = 3 + Math.random() * 5;
  setup();
  clearStats();
  const s = initialPlayer();
  const you = makeYou(kind);
  const r: Report = { npcJump: 0, ballJump: 0, nan: 0, under: 0, inNet: 0, inRim: 0, playerInNet: 0, camJump: 0, lookJump: 0, cuts: 0, scoreBad: 0, stuck: [], points: 0, rallies: 0, maxRally: 0, won: 0, lost: 0, games: 0, wins: 0, joins: 0, why: {} };
  let joined = kind !== 'watch' && !hopper;
  if (joined) startSpike(you.b.x, you.b.z);
  else you.b.x = court.x + 9;
  arena.cut = false;
  const g = spikeTesting.state();
  const was = new Map<object, [number, number]>();
  let ball: [number, number, number] | null = null;
  let cam: number[] | null = null;
  let score = [g.score[0], g.score[1]];
  let phase = spike.phase;
  let inPhase = 0;
  const ny = g.gy + SPIKE.high;
  let was0 = spike.phase;
  /** what was going on, the first time check `what` failed */
  const note = (what: string, t: number, more = '') => {
    if (r.why[what]) return;
    const b = spike.ball!;
    const f = (n: number) => n.toFixed(2);
    r.why[what] = `${t.toFixed(2)}s ${was0}->${spike.phase} joined ${joined} placed ${you.placed} t ${f(g.t)} hand ${JSON.stringify(g.hand, (_, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))} fly ${g.fly ? [g.fly.x, g.fly.y, g.fly.z, g.fly.vx, g.fly.vy, g.fly.vz].map(f) : '-'} held ${b.held} ball ${[b.x, b.y, b.z].map(f)} you ${f(you.b.x)},${f(you.b.z)} server ${g.server} side ${g.side} touches ${g.touches} plan ${g.plan ? g.plan.k : '-'} ${more}`;
  };
  for (let t = 0; t < seconds; t += DT) {
    was0 = spike.phase;
    if (hopper && t > nextHop) {
      // in (from wherever you are, as long as it's near enough), or out, mid-rally or not
      nextHop = t + 4 + Math.random() * 10;
      if (joined) {
        endSpike();
        joined = false;
      } else if (spikeNear(you.b.x, you.b.z)) {
        startSpike(you.b.x, you.b.z);
        joined = true;
        r.joins++;
        cam = null;
        score = [g.score[0], g.score[1]];
      }
    }
    if (joined) you.before();
    const me = joined ? you.step() : youOf({ x: you.b.x, z: you.b.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0);
    Object.assign(s, { x: you.b.x, z: you.b.z });
    stepSpike(DT, me);
    if (joined) you.after();
    stepCrowd(DT, s, () => true);
    // the four: never more than a sprinter's stride a frame
    for (const w of g.npc) {
      const p = was.get(w);
      if (p && Math.hypot(w.x - p[0], w.z - p[1]) > 0.25) r.npcJump++;
      was.set(w, [w.x, w.z]);
      if (Math.hypot(w.x - g.cx, w.z - g.cz) < SPIKE.rim + 0.15) {
        r.playerInNet++;
        note('net', t, `slot ${g.npc.indexOf(w)} at ${Math.hypot(w.x - g.cx, w.z - g.cz).toFixed(2)} move ${w.play?.move}`);
      }
    }
    if (joined && Math.hypot(you.b.x - g.cx, you.b.z - g.cz) < SPIKE.rim + 0.15) {
      r.playerInNet++;
      note('net', t, `you at ${Math.hypot(you.b.x - g.cx, you.b.z - g.cz).toFixed(2)}`);
    }
    // the ball: real numbers, over the grass, never in the net or the rim, never jumping
    const b = spike.ball!;
    if (!Number.isFinite(b.x + b.y + b.z)) r.nan++;
    if (b.y < groundAt(b.x, b.z) + 0.05 - 0.01) r.under++;
    const d = Math.hypot(b.x - g.cx, b.z - g.cz);
    if (d < SPIKE.rim - 0.03 && b.y < ny - 0.01 && b.y > g.gy) r.inNet++;
    if (Math.hypot(d - SPIKE.rim, b.y - ny) < 0.02 + 0.05 - 0.01) r.inRim++;
    if (ball && !arena.cut && Math.hypot(b.x - ball[0], b.y - ball[1], b.z - ball[2]) > 0.5) {
      r.ballJump++;
      note('ball', t, `was ${ball.map((n) => n.toFixed(2))}`);
    }
    ball = [b.x, b.y, b.z];
    // the camera: eased, unless the game asked for a cut
    if (joined) {
      const c = arena.cam;
      if (cam && !arena.cut) {
        if (Math.hypot(c.x - cam[0], c.y - cam[1], c.z - cam[2]) > 0.3) {
          r.camJump++;
          note('cam', t, `cam ${[c.x, c.y, c.z].map((n) => n.toFixed(2))} was ${cam.slice(0, 3).map((n) => n.toFixed(2))}`);
        }
        if (Math.hypot(c.lx - cam[3], c.ly - cam[4], c.lz - cam[5]) > 0.3) {
          r.lookJump++;
          note('look', t, `look ${[c.lx, c.ly, c.lz].map((n) => n.toFixed(2))} was ${cam.slice(3).map((n) => n.toFixed(2))}`);
        }
      }
      if (arena.cut) r.cuts++;
      arena.cut = false;
      cam = [c.x, c.y, c.z, c.lx, c.ly, c.lz];
    }
    // the score: up by one, for one side, only ever
    // (a new game, on their own: from nothing again)
    if (g.score[0] + g.score[1] === 0) score = [0, 0];
    const ds = [g.score[0] - score[0], g.score[1] - score[1]];
    if (ds[0] + ds[1] !== 0) {
      if (ds[0] < 0 || ds[1] < 0 || ds[0] + ds[1] !== 1) r.scoreBad++;
      r.points++;
      if (ds[0]) r.won++;
      else r.lost++;
    }
    score = [g.score[0], g.score[1]];
    // no phase for ever
    inPhase += DT;
    if (spike.phase !== phase) {
      if (phase === 'rally') {
        r.rallies++;
        r.maxRally = Math.max(r.maxRally, inPhase);
      }
      phase = spike.phase;
      inPhase = 0;
    }
    const most = { serve: 20, rally: 60, point: 5, over: joined ? Infinity : 8 }[phase];
    if (inPhase > most && r.stuck.length < 5) r.stuck.push(`${phase} at ${t.toFixed(1)}s`);
    if (spike.phase === 'over' && joined && inPhase > 1) {
      r.games++;
      if (spike.winner === 'us') r.wins++;
      rematchSpike();
      score = [0, 0];
    }
  }
  if (joined) endSpike();
  return r;
}

describe('spikeball, frame by frame', () => {
  // (a long hunt for rare trouble, n seeds a kind: SPIKE_STRESS=n [SPIKE_STRESS_BASE=first] npx vitest run spikeball -t 'frame by frame')
  for (const kind of ['watch', 'idle', 'masher', 'smart', 'hopper'] as Kind[])
    for (const seed of seedsFor('SPIKE_STRESS', [1])) {
    it(`plays on cleanly (${kind}, seed ${seed})`, () => {
      const r = simulate(Number(process.env.SECS ?? 240), kind, seed);
      if (Object.keys(r.why).length) console.log(`${kind} seed ${seed}:`, r.why);
      expect(r.nan, 'NaNs').toBe(0);
      expect(r.under, 'ball under the grass').toBe(0);
      expect(r.inNet, 'ball through the net').toBe(0);
      expect(r.inRim, 'ball inside the rim').toBe(0);
      expect(r.npcJump, 'a player jumped a frame').toBe(0);
      expect(r.ballJump, 'the ball jumped a frame').toBe(0);
      expect(r.playerInNet, 'someone stood in the net').toBe(0);
      expect(r.camJump, 'the camera jumped').toBe(0);
      expect(r.lookJump, 'the camera look jumped').toBe(0);
      expect(r.scoreBad, 'a score went wrong').toBe(0);
      expect(r.stuck, 'a phase stuck').toEqual([]);
      expect(r.points).toBeGreaterThan(10);
      expect(r.maxRally).toBeLessThan(60);
      if (kind === 'hopper') expect(r.joins).toBeGreaterThan(5);
    }, 60000);
  }
});

/** Of the points played in the games just simulated, the share we won */
const share = (r: Report) => r.won / Math.max(1, r.points);

describe('spikeball balance', () => {
  // (about fifteen games each, on a fixed seed; the bounds are a few deviations wide, as it's random:
  // SPIKE_BAL=secs for longer, SPIKE_BAL_SEEDS=n [SPIKE_BAL_SEEDS_BASE=first] for n seeds of it)
  const SECS = Number(process.env.SPIKE_BAL ?? 3000);
  const say = !!(process.env.SPIKE_BAL || process.env.SPIKE_BAL_SEEDS);
  for (const seed of seedsFor('SPIKE_BAL_SEEDS', [1])) {
    it(`loses a button masher nearly every point, and beats a slow, careless player more often than not (seed ${seed})`, () => {
      const masher = simulate(SECS, 'masher', seed);
      // (what a masher gets is mostly what they give away: a rim, a fault)
      expect(share(masher)).toBeLessThan(0.2);
      expect(masher.wins).toBe(0);
      const sloppy = simulate(SECS, 'sloppy', seed + 1000);
      expect(share(sloppy)).toBeGreaterThan(0.38);
      expect(share(sloppy)).toBeLessThan(0.58);
      if (say) process.stderr.write(`seed ${seed}: masher ${share(masher).toFixed(2)} ${masher.wins}/${masher.games}, sloppy ${share(sloppy).toFixed(2)} ${sloppy.wins}/${sloppy.games}\n`);
    }, 120000);

    it(`rewards timing the press and aiming away from them: nearly every game won (seed ${seed})`, () => {
      const smart = simulate(SECS, 'smart', seed);
      const perPoint = spikeStats.touches / spikeStats.points;
      // (timing it is what wins: clearly more points than the careless player, and nearly every game)
      expect(share(smart)).toBeGreaterThan(0.6);
      expect(smart.wins / smart.games).toBeGreaterThan(0.8);
      // rallies: a few net bounces a point, not one touch and not forty
      expect(perPoint).toBeGreaterThan(4);
      expect(perPoint).toBeLessThan(20);
      if (say) process.stderr.write(`seed ${seed}: smart ${share(smart).toFixed(2)} ${smart.wins}/${smart.games}, ${perPoint.toFixed(1)} touches a point\n`);
    }, 120000);
  }
});
