/* A shove (or a swipe) on defence is F; so is a shot. The ball a shove knocks
   loose often lands in your hands a moment later, with F still down: that
   held F (and the key's own autorepeat, which arrives as fresh presses) must
   not go straight up for a jumper or a dunk. Let go of F, press again, and
   it shoots as ever. */
import { afterAll, describe, expect, it } from 'vitest';
import { match, toWorld, type YouInput } from '../hoopsGame';
import { floorAt } from '../world';
import type { Person } from '../crowdSim';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

/** live, them with the ball right in front of you, out past the arc */
function setUp(court: number, seed: number, from = 6.5): Bot {
  const bot = startBotGame(court, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  const w = match.opp[0];
  const b = match.ball!;
  const [ox, oz] = toWorld(from, 0);
  const [yx, yz] = toWorld(from + 1, 0);
  put(w, ox, oz);
  Object.assign(bot.s, { x: yx, z: yz, y: floorAt(yx, yz).y, vx: 0, vz: 0, vy: 0 });
  match.holder = w;
  b.held = w;
  b.x = ox;
  b.z = oz;
  match.flight = null;
  match.poss = 'them';
  match.windup = match.slam = match.jumper = match.dunking = null;
  match.shot = null;
  match.stealT = 0;
  match.turbo = 1;
  return bot;
}

/** a player put somewhere, standing, heading nowhere */
function put(w: Person, x: number, z: number) {
  Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, vx: 0, vz: 0 });
  w.home[0] = x;
  w.home[1] = z;
  if (w.play) {
    w.play.tx = x;
    w.play.tz = z;
  }
}

/** you went up with it (a jumper, a dunk, or the ball in the air as your
    shot; a holder who rode the shove out can still shoot theirs) */
const shooting = () => !!(match.jumper || match.dunking || match.shot?.by === 'you');

describe('a shove never fires a shot', () => {
  // a handful of courts and dice, the shove sent from out past the arc and
  // from close in (where a held turbo and F would be a dunk)
  const cases: [number, number, number][] = [];
  for (let seed = 1; seed <= 8; seed++) cases.push([seed % 3, seed, seed % 2 ? 6.5 : 1.6]);

  it.each(cases)('court %i, seed %i, from %f m: no shot while F stays down', (court, seed, from) => {
    const bot = setUp(court, seed, from);
    // Shift+F: the shove
    stepBot(bot, { press: true, shoot: true, turbo: true, dunk: false, dunkPress: false });
    // F (and Shift) held on, the key repeating as keys do, chasing the ball
    for (let i = 1; i < 120 && match.phase === 'live'; i++) {
      const extra: Partial<YouInput> = { press: i % 2 === 0, shoot: true, turbo: true, dunk: false, dunkPress: false };
      stepBot(bot, extra);
      expect(shooting()).toBe(false);
    }
  });

  it('the loose ball does come to you after a shove, often', () => {
    let caught = 0;
    for (const [court, seed, from] of cases) {
      const bot = setUp(court, seed, from);
      stepBot(bot, { press: true, shoot: true, turbo: true, dunk: false, dunkPress: false });
      for (let i = 1; i < 120 && match.phase === 'live'; i++) {
        stepBot(bot, { press: i % 2 === 0, shoot: true, turbo: true, dunk: false, dunkPress: false });
        if (match.holder === 'you') {
          caught++;
          break;
        }
      }
    }
    expect(caught).toBeGreaterThanOrEqual(2);
  });

  it('let go of F, press it again with the ball: you shoot', () => {
    let tried = 0;
    for (const [court, seed, from] of cases) {
      const bot = setUp(court, seed, from);
      stepBot(bot, { press: true, shoot: true, turbo: true, dunk: false, dunkPress: false });
      let i = 1;
      for (; i < 120 && match.phase === 'live' && match.holder !== 'you'; i++) stepBot(bot, { press: false, shoot: true, turbo: false });
      if (match.holder !== 'you' || match.phase !== 'live') continue;
      tried++;
      // F up for a frame, then a fresh press: too soon after the shove (a
      // mashed key), it doesn't go
      stepBot(bot, { press: false, shoot: false, turbo: false });
      stepBot(bot, { press: true, shoot: true, turbo: false });
      expect(shooting()).toBe(false);
      // a moment later, F up and pressed again: you shoot
      for (let k = 0; k < 40 && match.holder === 'you'; k++) stepBot(bot, { press: false, shoot: false, turbo: false });
      if (match.holder !== 'you' || match.phase !== 'live') continue;
      stepBot(bot, { press: true, shoot: true, turbo: false });
      expect(shooting()).toBe(true);
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('a swipe that strips the ball is held to the same: no shot off the same F', () => {
    let stripped = 0;
    for (let seed = 1; seed <= 60 && stripped < 3; seed++) {
      const bot = setUp(seed % 3, seed, 6.5);
      // stood right on them (a swipe's best odds)
      const w = match.opp[0];
      const [yx, yz] = toWorld(7, 0);
      Object.assign(bot.s, { x: yx, z: yz });
      put(w, ...toWorld(6.6, 0));
      stepBot(bot, { press: true, shoot: true, turbo: false, dunk: false, dunkPress: false });
      if (match.holder === w) continue;
      let mine = false;
      for (let i = 1; i < 90 && match.phase === 'live'; i++) {
        stepBot(bot, { press: i % 2 === 0, shoot: true, turbo: false, dunk: false, dunkPress: false });
        if (match.holder === 'you') mine = true;
        expect(shooting()).toBe(false);
      }
      if (mine) stripped++;
    }
    expect(stripped).toBeGreaterThan(0);
  });
});

describe('F let go between plays', () => {
  it('a shove, F let go while the game is stopped, then a fresh press with the ball: you shoot', () => {
    const bot = setUp(1, 3, 6.5);
    stepBot(bot, { press: true, shoot: true, turbo: true, dunk: false, dunkPress: false });
    // the game stopped a moment (a check, say), F let go there
    match.phase = 'check';
    stepBot(bot, { press: false, shoot: false });
    match.phase = 'live';
    // the ball yours, F pressed fresh
    const b = match.ball!;
    match.holder = 'you';
    b.held = 'you';
    match.flight = null;
    match.poss = 'us';
    match.clear = false;
    // (the stop took a while; then the ball in your hands a moment)
    match.sinceDef = 3;
    match.held = 0;
    for (let k = 0; k < 15; k++) stepBot(bot, { press: false, shoot: false, turbo: false });
    stepBot(bot, { press: true, shoot: true, turbo: false });
    expect(shooting()).toBe(true);
  });
});
