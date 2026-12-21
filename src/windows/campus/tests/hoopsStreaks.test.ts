/* Red hot and ice cold: three makes in a row and a player's on fire, three
   misses in a row and they're ice cold till they make one; and players back
   in place after a scene at a run, not a slow walk. */
import { afterAll, describe, expect, it } from 'vitest';
import { launch } from '../ballPhysics';
import { match, subscribeMatch, toWorld, type Who } from '../hoopsGame';
import { arena } from '../arena';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

function live(seed: number): Bot {
  const bot = startBotGame(seed % 3, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  return bot;
}

const sideOf = (by: Who) => (by === 'you' || by === match.mate ? 'us' : 'them');

/** a shot by `by` in the air: nothing else going on */
function shotUp(by: Who) {
  match.holder = null;
  match.windup = match.slam = match.jumper = match.dunking = null;
  arena.flight = null;
  match.flight = { kind: 'shot', t: 0.5 };
  match.shot = { by, side: sideOf(by), dist: 4, counts: true, dunk: false };
  match.ball!.held = null;
}

/** a shot by `by` dropping clean through, stepped till it's in, and on to the next live ball */
function make(bot: Bot, by: Who) {
  const h = match.hoop!;
  const b = match.ball!;
  shotUp(by);
  Object.assign(b, { x: h.x, z: h.z, y: h.y + 0.25 });
  launch(b, 0, -3, 0, by);
  for (let t = 0; t < 1 && match.phase === 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('scored');
  for (let t = 0; t < 12 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
}

/** a shot by `by` gone long, off the court: a miss */
function miss(bot: Bot, by: Who) {
  const b = match.ball!;
  shotUp(by);
  const [x, z] = toWorld(4, 0);
  Object.assign(b, { x, z, y: 3 });
  // (out over the back, well away from everyone)
  const [fx, fz] = toWorld(40, 30);
  const dx = fx - x;
  const dz = fz - z;
  const l = Math.hypot(dx, dz);
  launch(b, (dx / l) * 14, 2, (dz / l) * 14, by);
  // (gone out, or run down by someone first: either way it's done)
  for (let t = 0; t < 4 && match.shot; t += DT) stepBot(bot);
  expect(match.shot).toBe(null);
  for (let t = 0; t < 12 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
}

describe('2-on-2: red hot and ice cold', () => {
  it('three misses in a row: ice cold, said and shown; one make thaws them', () => {
    const bot = live(61);
    const w = match.opp[0];
    miss(bot, w);
    miss(bot, w);
    expect(match.cold.has(w)).toBe(false);
    miss(bot, w);
    expect(match.cold.has(w)).toBe(true);
    expect(match.misses.get(w)).toBe(3);
    make(bot, w);
    expect(match.cold.has(w)).toBe(false);
    expect(match.misses.get(w)).toBe(0);
  });

  it('says so a beat after the miss', () => {
    const bot = live(63);
    let said = false;
    // (heard whenever it's said: the beat may run out while the ball's still being brought back in)
    const unsub = subscribeMatch(() => {
      if (match.banner?.text === "YOU'RE ICE COLD") said = true;
    });
    for (let i = 0; i < 3; i++) {
      miss(bot, 'you');
      // (cold as of the third: a basket in the next second or two would thaw you again)
      if (i === 2) expect(match.cold.has('you')).toBe(true);
      for (let t = 0; t < 1.5; t += DT) stepBot(bot);
    }
    unsub();
    expect(said).toBe(true);
  });

  it('a miss breaks a run of makes (three in a row, not three of four)', () => {
    const bot = live(63);
    const w = match.opp[1];
    make(bot, w);
    make(bot, w);
    miss(bot, w);
    make(bot, w);
    expect(match.hot).toBe(null);
    make(bot, w);
    make(bot, w);
    expect(match.hot).toBe(w);
  });

  it('red hot, a miss or two doesn’t make them cold', () => {
    const bot = live(64);
    make(bot, 'you');
    make(bot, 'you');
    make(bot, 'you');
    expect(match.hot).toBe('you');
    for (let i = 0; i < 4; i++) miss(bot, 'you');
    expect(match.cold.has('you')).toBe(false);
  });

  it('a new game starts everyone even', () => {
    const bot = live(65);
    for (let i = 0; i < 3; i++) miss(bot, 'you');
    expect(match.cold.size).toBe(1);
    live(66);
    expect(match.cold.size).toBe(0);
    expect(match.misses.size).toBe(0);
  });
});

describe('2-on-2: back in place after a scene', () => {
  it('a player pushed well off their spot runs back, no offset left to stroll off', () => {
    for (const seed of [71, 72, 73]) {
      const bot = live(seed);
      const w = match.opp[1];
      // a basket by you: knocked 4 m sideways in the middle of the scene
      make(bot, 'you');
      // (make() steps on to live: go again and push them during the scene)
      const h = match.hoop!;
      const b = match.ball!;
      shotUp('you');
      Object.assign(b, { x: h.x, z: h.z, y: h.y + 0.25 });
      launch(b, 0, -3, 0, 'you');
      for (let t = 0; t < 1 && match.phase === 'live'; t += DT) stepBot(bot);
      expect(match.phase).toBe('scored');
      w.vx = 9;
      w.vz = 4;
      let fastest = 0;
      let lastX = w.x;
      let lastZ = w.z;
      let checkFor = 0;
      let settled = false;
      for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) {
        stepBot(bot);
        if (match.phase === 'check') {
          checkFor += DT;
          fastest = Math.max(fastest, Math.hypot(w.x - lastX, w.z - lastZ) / DT);
          // never more than a sliver of offset once they're up and still
          // (a frame to notice: they've stopped as the crowd steps, after the game)
          if (settled) expect(Math.hypot(w.ox, w.oz)).toBeLessThan(0.05);
          settled = !w.vx && !w.vz && w.react === 0 && w.fall === 0 && w.hop === 0;
        }
        lastX = w.x;
        lastZ = w.z;
      }
      expect(checkFor).toBeGreaterThan(0);
      expect(match.phase).toBe('live');
      // ran back (a walk is about 1.3 m/s)
      expect(fastest).toBeGreaterThan(4);
    }
  });
});

describe('2-on-2: blocking their shot', () => {
  /** them about to let a jumper go from 5 m out, and you at `ahead` metres
      toward the rim from them (`side` across), up in the air going `vy` */
  function contest(seed: number, ahead: number, vy: number, side = 0) {
    const bot = live(seed);
    const w = match.opp[0];
    const [x, z] = toWorld(5, 0);
    Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, vx: 0, vz: 0, hop: 0.5, vy: 0 });
    w.home[0] = x;
    w.home[1] = z;
    match.holder = w;
    match.poss = 'them';
    match.clear = false;
    match.ball!.held = w;
    match.windup = { w, t: 0.419, layup: false };
    const [yx, yz] = toWorld(5 - ahead, side);
    const at = { x: yx, z: yz, up: 1, vy, press: false, shoot: false };
    stepBot(bot, at);
    // (blocked, it's a moment on its way to the hand that hits it)
    for (let t = 0; match.swat && !match.swat.hit && t < 0.2; t += DT) stepBot(bot, at);
    return { spiked: !!match.spike, blocked: !match.shot && match.flight?.kind === 'loose', vy: match.ball!.vy };
  }

  it('right on them, at the top of your jump: spiked straight down', () => {
    for (const seed of [81, 82, 83, 84]) {
      const r = contest(seed, 0.6, 0.3);
      expect(r.spiked).toBe(true);
      expect(r.vy).toBeLessThan(-10);
    }
  });

  it('the spiked ball comes up off the floor high, and nobody has it till it has', () => {
    const bot = live(85);
    contest(85, 0.6, 0);
    expect(match.spike).not.toBe(null);
    let top = -Infinity;
    const floor = match.hoop!.y - 3.05;
    for (let t = 0; t < 0.7; t += DT) {
      stepBot(bot, { press: false, shoot: false });
      top = Math.max(top, match.ball!.y);
      if (t < 0.6) expect(match.holder).toBe(null);
    }
    expect(top - floor).toBeGreaterThan(2.8);
  });

  it('mistimed (still rising fast, or coming down) is no block at all', () => {
    for (let seed = 90; seed < 110; seed++) {
      expect(contest(seed, 0.6, 4.5).blocked).toBe(false);
      expect(contest(seed, 0.6, -4.5).blocked).toBe(false);
    }
  });

  it('from behind them, or off to the side and away, is no block', () => {
    for (let seed = 110; seed < 130; seed++) {
      expect(contest(seed, -0.7, 0.2).blocked).toBe(false);
      expect(contest(seed, 0, 0.2, 1.7).blocked).toBe(false);
    }
  });

  it('good but not perfect: blocks some of the time, never a spike', () => {
    let blocked = 0;
    for (let seed = 130; seed < 170; seed++) {
      const r = contest(seed, 1.1, 2);
      expect(r.spiked).toBe(false);
      if (r.blocked) blocked++;
    }
    expect(blocked).toBeGreaterThan(0);
    expect(blocked).toBeLessThan(40);
  });
});
