import { afterAll, describe, expect, it } from 'vitest';
import { launch } from '../ballPhysics';
import { CELEBRATE, CELEBRATE_CUT, CELEBRATE_SHORT, endMatch, match, type Who } from '../hoopsGame';
import { arena } from '../arena';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

/** a game under way, at the moment it first goes live */
function live(court: number, seed: number): Bot {
  const bot = startBotGame(court, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  return bot;
}

/** a shot by `by` dropping clean through the rim, and stepped till it's in */
function drop(bot: Bot, by: Who, counts = true, dist = 4, midAir = false) {
  const h = match.hoop!;
  const b = match.ball!;
  match.holder = null;
  match.windup = match.slam = match.jumper = match.dunking = null;
  if (!midAir) arena.flight = null;
  match.flight = { kind: 'shot', t: 0.5 };
  const side = by === 'you' || by === match.mate ? 'us' : 'them';
  match.shot = { by, side, dist, counts, dunk: false };
  b.held = null;
  b.x = h.x;
  b.z = h.z;
  b.y = h.y + 0.25;
  launch(b, 0, -3, 0, by);
  for (let t = 0; t < 1 && match.phase === 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('scored');
}

describe('2-on-2: a made basket', () => {
  it('cuts to you after a moment, you leap and spin, and it ends back at the check', () => {
    for (let court = 0; court < 3; court++) {
      const bot = live(court, 40 + court);
      // (a three: the whole scene)
      drop(bot, 'you', true, 8);
      const c = match.celebrate!;
      expect(c.who).toBe('you');
      // a beat watching it drop: the court camera, no bars yet
      expect(c.cut).toBe(false);
      let jumped = false;
      let peak = 0;
      let floor = bot.s.y;
      let ended = -1;
      for (let t = DT; t < CELEBRATE + 1; t += DT) {
        const you = stepBot(bot);
        if (match.phase !== 'scored') {
          ended = t;
          break;
        }
        if (match.t < CELEBRATE_CUT) {
          expect(match.celebrate!.cut).toBe(false);
          floor = bot.s.y;
          continue;
        }
        expect(match.celebrate!.cut).toBe(true);
        // close on you, a little above, looking at you (once it's glided
        // round to it)
        if (match.t > CELEBRATE_CUT + 0.4) {
          const cam = arena.cam;
          const d = Math.hypot(cam.x - you.x, cam.z - you.z);
          expect(d).toBeGreaterThan(1.5);
          expect(d).toBeLessThan(6);
          expect(Math.hypot(cam.lx - you.x, cam.lz - you.z)).toBeLessThan(0.01);
        }
        if (arena.flight) {
          jumped = true;
          // straight up and down where you stand, turning a full circle
          expect(arena.flight.x1).toBe(arena.flight.x0);
          expect(Math.abs(arena.flight.spin)).toBe(1);
          expect(arena.pose).toBe('cheer');
        }
        peak = Math.max(peak, bot.s.y - floor);
      }
      expect(jumped).toBe(true);
      expect(peak).toBeGreaterThan(0.8);
      // the whole scene, then the check (and a cut straight back to the court)
      expect(ended).toBeGreaterThan(CELEBRATE - 0.05);
      expect(ended).toBeLessThan(CELEBRATE + 0.05);
      expect(['check', 'live']).toContain(match.phase);
      expect(match.celebrate).toBeNull();
      endMatch();
    }
  });

  it('an ordinary two gets no scene: the court camera stays, a short beat, no leap', () => {
    const bot = live(0, 91);
    drop(bot, 'you');
    expect(match.celebrate!.big).toBe(false);
    let jumped = false;
    let ended = -1;
    for (let t = DT; t < CELEBRATE + 1; t += DT) {
      stepBot(bot);
      if (match.phase !== 'scored') {
        ended = t;
        break;
      }
      expect(match.celebrate!.cut).toBe(false);
      if (arena.flight) jumped = true;
    }
    expect(jumped).toBe(false);
    expect(ended).toBeGreaterThan(CELEBRATE_SHORT - 0.05);
    expect(ended).toBeLessThan(CELEBRATE_SHORT + 0.05);
    endMatch();
  });

  it('cuts to them when they hit a big one, and they hop about', () => {
    const bot = live(1, 77);
    const star = match.opp[1];
    drop(bot, star, true, 8);
    expect(match.celebrate!.who).toBe(star);
    let hops = 0;
    let was = 0;
    for (let t = 0; t < CELEBRATE && match.phase === 'scored'; t += DT) {
      stepBot(bot);
      if (match.phase !== 'scored') break;
      if (match.celebrate!.cut && match.t > CELEBRATE_CUT + 0.4) {
        expect(Math.hypot(arena.cam.lx - star.x, arena.cam.lz - star.z)).toBeLessThan(0.01);
        expect(Math.hypot(arena.cam.x - star.x, arena.cam.z - star.z)).toBeLessThan(6.5);
      }
      if (star.hop > 0 && was === 0) hops++;
      was = star.hop;
    }
    expect(hops).toBeGreaterThanOrEqual(1);
    // nobody's carried you anywhere
    expect(arena.flight).toBeNull();
    endMatch();
  });

  it('can be skipped with Space, F, Q or E after the first moment', () => {
    const keys: Array<Partial<Parameters<typeof stepBot>[1]>> = [{ skip: true }, { press: true }, { pass: true }, { dunkPress: true }];
    keys.forEach((key, i) => {
      const bot = live(i % 3, 90 + i);
      drop(bot, 'you', true, 8);
      // pressed the instant it drops (a key still going from the shot): nothing
      stepBot(bot, key);
      expect(match.phase).toBe('scored');
      for (let t = 0; t < 0.4; t += DT) stepBot(bot);
      expect(match.phase).toBe('scored');
      stepBot(bot, key);
      expect(['check', 'live']).toContain(match.phase);
      expect(match.celebrate).toBeNull();
      // (your leap, if you were in it, carries on to the floor: then arms down)
      for (let t = 0; t < 1 && arena.flight; t += DT) stepBot(bot);
      stepBot(bot);
      expect(arena.flight).toBeNull();
      expect(arena.pose).not.toBe('cheer');
      endMatch();
    });
  });

  it('skipped in the middle of your leap, you still come down from it', () => {
    const bot = live(1, 61);
    drop(bot, 'you', true, 8);
    for (let t = 0; t < 3 && !(arena.flight && arena.flight.t > 0.3); t += DT) stepBot(bot);
    const f = arena.flight!;
    expect(f).toBeTruthy();
    expect(match.phase).toBe('scored');
    stepBot(bot, { skip: true });
    expect(match.phase).toBe('check');
    // the same leap, carried on to the floor, then arms down
    expect(arena.flight).toBe(f);
    let y = bot.s.y;
    let drop1 = 0;
    for (let t = 0; t < 1.5 && arena.flight; t += DT) {
      stepBot(bot);
      drop1 = Math.max(drop1, y - bot.s.y);
      y = bot.s.y;
    }
    expect(arena.flight).toBeNull();
    expect(drop1).toBeLessThan(0.15);
    stepBot(bot);
    expect(arena.pose).not.toBe('cheer');
  });

  it('the last of a dunk carries on into the scene, and a reverse lands you turned round', () => {
    const bot = live(0, 62);
    const h = match.hoop!;
    // (mid-air on a reverse, just as the ball drops through)
    const face = 1;
    arena.flight = { x0: bot.s.x, y0: bot.s.y, z0: bot.s.z, x1: h.x + h.nx * 0.6, y1: bot.s.y + 1.2, z1: h.z + h.nz * 0.6, peak: 0.4, t: 0.3, T: 1.2, spin: 0.5, flip: 0, face };
    const f = arena.flight;
    drop(bot, 'you', true, 4, true);
    // still in it as the scene starts
    expect(arena.flight).toBe(f);
    for (let t = 0; t < 1.5 && arena.flight === f; t += DT) stepBot(bot);
    expect(arena.flight).not.toBe(f);
    expect(Math.cos(bot.s.facing - (face + Math.PI))).toBeGreaterThan(0.99);
  });

  it("a basket that doesn't count (not cleared) gets no scene", () => {
    const bot = live(0, 5);
    drop(bot, 'you', false);
    expect(match.celebrate).toBeNull();
    for (let t = 0; t < 2 && match.phase === 'scored'; t += DT) stepBot(bot);
    expect(arena.flight).toBeNull();
    expect(match.phase).not.toBe('scored');
    endMatch();
  });
});
