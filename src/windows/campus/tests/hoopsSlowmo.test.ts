import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { dunkSlow, endMatch, match, SLOWMO } from '../hoopsGame';
import { arena } from '../arena';
import { sim, stepOf } from '../sim';
import { floorAt } from '../world';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);
afterEach(() => {
  endMatch();
  sim.rate = 1;
});

/** a game under way, at the moment it first goes live */
function live(court: number, seed: number): Bot {
  const bot = startBotGame(court, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  return bot;
}

/** you with the ball `d` metres out in front of the rim, the lane clear,
    going up for a dunk (turbo and F) */
function goUp(bot: Bot, d: number) {
  const h = match.hoop!;
  const b = match.ball!;
  const s = bot.s;
  // the two of them, well out of the way
  match.opp.forEach((w, i) => {
    w.x = h.x + h.nx * 9 + h.nz * (i ? 4 : -4);
    w.z = h.z + h.nz * 9 - h.nx * (i ? 4 : -4);
  });
  const x = h.x + h.nx * d;
  const z = h.z + h.nz * d;
  Object.assign(s, { x, z, y: floorAt(x, z).y, vx: 0, vy: 0, vz: 0 });
  match.holder = 'you';
  // (had it a while: past the moment just after getting it when it won't go)
  match.held = 1;
  match.sinceDef = Infinity;
  b.held = 'you';
  match.flight = null;
  match.shot = null;
  match.jumper = match.windup = match.slam = match.dunking = null;
  match.clear = false;
  match.wasIn = true;
  match.turbo = 1;
  match.fHeld = false;
  stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
  expect(match.dunking).not.toBeNull();
  expect(arena.flight).not.toBeNull();
}

describe('2-on-2: dunks in slow motion', () => {
  it('slows the world as you rise to the rim, holds it through the slam, then picks back up', () => {
    for (const [court, d] of [
      [0, 1.8],
      [1, 3],
      [2, 4.8],
    ] as const) {
      const bot = live(court, 300 + court);
      goUp(bot, d);
      const h = match.hoop!;
      let slowest = 1;
      let slowestNear = Infinity;
      let real = 0;
      let game = 0;
      let scored = -1;
      let gameScored = 0;
      // with the court camera pushed in on the rim at the slowest
      let fovAtSlowest = 0;
      let lookAtSlowest = Infinity;
      for (; real < 6; real += DT) {
        game += DT * sim.rate;
        stepBot(bot);
        if (sim.rate < slowest) {
          slowest = sim.rate;
          slowestNear = Math.hypot(bot.s.x - h.x, bot.s.z - h.z);
          fovAtSlowest = arena.cam.fov;
          lookAtSlowest = Math.hypot(arena.cam.lx - h.x, arena.cam.lz - h.z);
        }
        if (match.phase === 'scored' && scored < 0) {
          scored = real;
          gameScored = game;
        }
        if (scored >= 0 && sim.rate === 1) break;
      }
      // it went in, slowed nearly all the way, at the rim
      expect(scored).toBeGreaterThan(0);
      expect(slowest).toBeLessThan(SLOWMO + 0.1);
      expect(slowestNear).toBeLessThan(1.2);
      expect(fovAtSlowest).toBeLessThan(arena.aspect > 0 && arena.aspect < 1 ? 66 : 52);
      expect(lookAtSlowest).toBeLessThan(1.5);
      // a touch of slow motion at the rim, but snappy: well under a second
      // of real time from take-off to the ball through
      expect(scored).toBeGreaterThan(gameScored);
      expect(scored).toBeLessThan(1);
      // and back to normal soon after
      expect(sim.rate).toBe(1);
      expect(real - scored).toBeLessThan(1.2);
      endMatch();
    }
  });

  it("everyone on the court slows alike: the game's step is real time times the rate", () => {
    const bot = live(0, 12);
    goUp(bot, 3);
    for (let t = 0; t < 2 && sim.rate > 0.6; t += DT) stepBot(bot);
    expect(sim.rate).toBeLessThan(0.6);
    expect(stepOf(1 / 60)).toBeCloseTo((1 / 60) * sim.rate, 10);
    sim.paused = true;
    expect(stepOf(1 / 60)).toBe(0);
    sim.paused = false;
  });

  it('their dunks go up in slow motion too, and nothing else slows the game', () => {
    let slams = 0;
    let slowSlams = 0;
    let slowWithoutDunk = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const bot = live(seed % 3, 500 + seed);
      let quiet = 0;
      let inSlam = false;
      let slowest = 1;
      for (let real = 0; real < 90 && match.on && match.phase !== 'over'; real += DT) {
        stepBot(bot);
        if (match.slam && !inSlam) {
          inSlam = true;
          slowest = 1;
          slams++;
        }
        if (inSlam) slowest = Math.min(slowest, sim.rate);
        if (inSlam && !match.slam && !(match.shot?.dunk && match.flight?.kind === 'shot')) {
          inSlam = false;
          if (slowest < SLOWMO + 0.1) slowSlams++;
        }
        // no dunk on: back to full speed within a second or so of real time
        // (a replay of a play of yours sets its own pace)
        quiet = dunkSlow() === 0 && !match.dunking && !match.slam && !match.replay ? quiet + DT : 0;
        if (quiet > 1.2 && sim.rate !== 1) slowWithoutDunk++;
      }
      endMatch();
      expect(sim.rate).toBe(1);
    }
    expect(slams).toBeGreaterThan(0);
    expect(slowSlams).toBeGreaterThanOrEqual(Math.ceil(slams * 0.9));
    expect(slowWithoutDunk).toBe(0);
  });

  it('a game ended mid-dunk puts the clock right', () => {
    const bot = live(1, 44);
    goUp(bot, 3);
    for (let t = 0; t < 2 && sim.rate > 0.6; t += DT) stepBot(bot);
    expect(sim.rate).toBeLessThan(0.6);
    endMatch();
    expect(sim.rate).toBe(1);
    expect(arena.flight).toBeNull();
  });
});
