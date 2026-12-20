/* How the 2-on-2 feels to play: the backboard solid for bodies as well as
   the ball, a dunk one press away whenever it says you're in reach (and
   never up through the board), quick about it, and a mashed swipe or shove
   that can't turn into a shot. */
import { afterAll, describe, expect, it } from 'vitest';
import { match, toWorld } from '../hoopsGame';
import { arena } from '../arena';
import { BOARD, boardPush, HOOPS } from '../venues';
import { floorAt } from '../world';
import type { Person } from '../crowdSim';
import { sim } from '../sim';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

/** the ball yours (a call, so a test that's just handed it to them isn't narrowed) */
const yours = () => match.holder === 'you';

/** nothing pressed (the bot's own keys off) */
const idle = {
  press: false,
  shoot: false,
  pass: false,
  dunk: false,
  dunkPress: false,
  turbo: false,
};

function put(w: Person, x: number, z: number) {
  Object.assign(w, {
    x,
    z,
    rx: x,
    rz: z,
    ox: 0,
    oz: 0,
    vx: 0,
    vz: 0,
    hop: 0,
    vy: 0,
  });
  w.home[0] = x;
  w.home[1] = z;
  if (w.play) {
    w.play.tx = x;
    w.play.tz = z;
  }
}

/** live, the ball yours (a while now) at a and b on the court, them away */
function yourBall(seed: number, a: number, b = 0): Bot {
  const bot = startBotGame(seed % 3, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  const [x, z] = toWorld(a, b);
  Object.assign(bot.s, { x, z, y: floorAt(x, z).y, vx: 0, vz: 0, vy: 0 });
  put(match.opp[0], ...toWorld(8, 5));
  put(match.opp[1], ...toWorld(8, -5));
  match.holder = 'you';
  match.ball!.held = 'you';
  match.poss = 'us';
  match.clear = false;
  match.flight = null;
  match.windup = match.slam = match.jumper = match.dunking = null;
  match.shot = null;
  match.turbo = 1;
  match.fHeld = false;
  match.held = 1;
  match.sinceDef = Infinity;
  return bot;
}

describe('the backboard is solid for bodies', () => {
  it('pushes out anyone in it at its height, and no one under it or off to the side', () => {
    for (const h of HOOPS) {
      const ground = h.y - 3.05;
      // stood under it: nothing
      expect(boardPush(h.bx, h.bz, 0.3, ground)).toBeNull();
      // risen up into it: out, to the side of it they were on
      const inFront = boardPush(h.bx + h.nx * 0.1, h.bz + h.nz * 0.1, 0.3, ground + 2.2);
      expect(inFront).not.toBeNull();
      expect(inFront![0] * h.nx + inFront![1] * h.nz).toBeGreaterThan(0);
      const behind = boardPush(h.bx - h.nx * 0.1, h.bz - h.nz * 0.1, 0.3, ground + 2.2);
      expect(behind).not.toBeNull();
      expect(behind![0] * h.nx + behind![1] * h.nz).toBeLessThan(0);
      // past its edge: nothing
      const sx = h.bx - h.nz * (BOARD.half + 0.6);
      const sz = h.bz + h.nx * (BOARD.half + 0.6);
      expect(boardPush(sx, sz, 0.3, ground + 2.2)).toBeNull();
      // and once pushed out, clear of it
      const [px, pz] = [h.bx + h.nx * 0.1 + inFront![0], h.bz + h.nz * 0.1 + inFront![1]];
      expect(boardPush(px, pz, 0.3, ground + 2.2)).toBeNull();
    }
  });

  it('a player up in the board is put back out of it', () => {
    const bot = yourBall(2, 8);
    const h = match.hoop!;
    const w = match.opp[0];
    put(w, h.bx + h.nx * 0.05, h.bz + h.nz * 0.05);
    w.hop = 1.2;
    stepBot(bot, idle);
    const d = (w.x - h.bx) * h.nx + (w.z - h.bz) * h.nz;
    expect(Math.abs(d)).toBeGreaterThan(0.25);
  });
});

describe('dunking', () => {
  it('in reach, it says so, and one press dunks: open lane or not', () => {
    for (const seed of [1, 2, 3]) {
      const bot = yourBall(seed, 3);
      // someone stood right in the way
      put(match.opp[0], ...toWorld(1.5, 0));
      stepBot(bot, idle);
      expect(match.canDunk).toBe(1);
      stepBot(bot, { ...idle, dunkPress: true, dunk: true });
      expect(match.dunking).not.toBeNull();
    }
  });

  it('just out of reach, it says to hold turbo; a press a moment early still dunks', () => {
    const bot = yourBall(4, 4.6);
    stepBot(bot, idle);
    expect(match.canDunk).toBe(2);
    // pressed out of reach: nothing yet
    stepBot(bot, { ...idle, dunkPress: true, dunk: true });
    expect(match.dunking).toBeNull();
    // in reach a frame later (with turbo): it goes
    stepBot(bot, { ...idle, turbo: true, dunk: true });
    expect(match.dunking).not.toBeNull();
  });

  it('never from behind the board, and never up through it', () => {
    // behind it: no dunk, it says why
    const back = yourBall(5, -1.2, 0.3);
    stepBot(back, idle);
    expect(match.canDunk).toBe(0);
    stepBot(back, { ...idle, dunkPress: true, dunk: true });
    expect(match.dunking).toBeNull();
    // from the baseline, off to the side: the flight stays in front of it
    for (const [a, b] of [
      [0.4, 2.2],
      [0.6, -2.4],
      [1.5, 1],
    ] as const) {
      const bot = yourBall(6, a, b);
      const hh = match.hoop!;
      stepBot(bot, { ...idle, dunkPress: true, dunk: true });
      expect(match.dunking).not.toBeNull();
      const f = arena.flight!;
      for (let k = 0; k <= 10; k++) {
        const x = f.x0 + (f.x1 - f.x0) * (k / 10);
        const z = f.z0 + (f.z1 - f.z0) * (k / 10);
        expect((x - hh.bx) * hh.nx + (z - hh.bz) * hh.nz).toBeGreaterThan(0.2);
      }
    }
  });

  it('is quick: up and through in well under a second of real time', () => {
    for (const from of [1.5, 3.5]) {
      const bot = yourBall(7, from);
      stepBot(bot, { ...idle, dunkPress: true, dunk: true });
      let real = 0;
      for (; real < 3 && match.phase !== 'scored'; real += DT) stepBot(bot, idle);
      expect(match.phase).toBe('scored');
      expect(real).toBeLessThan(0.9);
      sim.rate = 1;
    }
  });
});

describe('a short beat with the ball before it goes', () => {
  it('a mashed swipe or shove that wins the ball never fires a shot straight off', () => {
    let won = 0;
    for (let seed = 1; seed <= 40 && won < 3; seed++) {
      const bot = yourBall(seed, 6.5);
      // them with it, right on you
      const w = match.opp[0];
      put(w, ...toWorld(6.6, 0));
      match.holder = w;
      match.ball!.held = w;
      match.poss = 'them';
      match.stealT = 0;
      Object.assign(bot.s, { x: toWorld(7, 0)[0], z: toWorld(7, 0)[1] });
      let got = -1;
      for (let i = 0; i < 120 && match.phase === 'live'; i++) {
        // F mashed, every other frame, with Shift for shoves now and then
        const on = i % 2 === 0;
        stepBot(bot, { ...idle, press: on, shoot: on, turbo: i % 4 === 0 });
        if (yours() && got < 0) got = i;
        if (got >= 0 && (i - got) * DT < 0.45) expect(match.jumper).toBeNull();
      }
      if (got >= 0) won++;
    }
    expect(won).toBeGreaterThan(0);
  });

  it('the dunk key goes the instant you catch it (it is not the swipe key)', () => {
    const bot = yourBall(8, 2);
    match.held = 0;
    match.sinceDef = 0;
    stepBot(bot, { ...idle, dunkPress: true, dunk: true });
    expect(match.dunking).not.toBeNull();
  });

  it('F the instant you catch it waits a beat; a fresh press after goes', () => {
    const bot = yourBall(9, 6.5);
    match.held = 0;
    stepBot(bot, { ...idle, press: true, shoot: true });
    expect(match.jumper).toBeNull();
    for (let i = 0; i < 20; i++) stepBot(bot, idle);
    stepBot(bot, { ...idle, press: true, shoot: true });
    expect(match.jumper).not.toBeNull();
  });
});
