/* The 2-on-2 played through, many times, with the audit (hoopsAudit.ts)
   watching every frame; and the bugs it found, each pinned down on its own:
   the black flash going in (the scene's first frame cut to the world's
   origin, under the hill), a cut that landed on the old camera, a ball
   stripped or swatted that went straight back to the one it was knocked
   off, the ball jumping from wherever it was into a hand, and players
   stopping mid-game to wave at you. HOOPS_AUDIT=n plays n seeds a court
   (more games, slower). */
import { afterAll, describe, expect, it } from 'vitest';
import { Act, knockPerson, type Person } from '../crowdSim';
import { arena } from '../arena';
import { launch } from '../ballPhysics';
import { endMatch, match, rematch, TARGET, toWorld } from '../hoopsGame';
import { floorAt } from '../world';
import { auditGame, sceneCamera } from './hoopsAudit';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(() => {
  endMatch();
  restoreRandom();
});

/** a game under way, at the moment it first goes live */
function live(court: number, seed: number): Bot {
  const bot = startBotGame(court, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  return bot;
}

/** a player put somewhere, standing, heading nowhere */
function put(w: Person, x: number, z: number) {
  Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, vx: 0, vz: 0 });
  w.home[0] = x;
  w.home[1] = z;
  w.play!.tx = x;
  w.play!.tz = z;
}

describe('2-on-2: whole games, every frame checked', () => {
  const seeds = Number(process.env.HOOPS_AUDIT ?? 3);
  it(`${seeds * 3} games on the three courts play clean to 21`, () => {
    const odd: Record<string, number> = {};
    let minutes = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      for (let court = 0; court < 3; court++) {
        const a = auditGame(court, seed, 900, { fresh: seed === 1 && court === 0 });
        minutes += a.seconds / 60;
        for (const [k, v] of Object.entries(a.n)) odd[k] = k.startsWith('longest') ? Math.max(odd[k] ?? 0, v) : (odd[k] ?? 0) + v;
        // nothing broke: the ball in one state, phases moving on, nobody
        // stuck, sunk or off the court, the cameras where they should be
        expect(a.problems, `seed ${seed} court ${court}`).toEqual([]);
        expect(a.over, `seed ${seed} court ${court}`).toBe(true);
        expect(Math.max(a.score.us, a.score.them)).toBeGreaterThanOrEqual(TARGET);
        endMatch();
      }
    }
    if (process.env.HOOPS_AUDIT) console.log(`${minutes.toFixed(0)} game minutes`, odd);
    // nobody got it straight back off a steal, a block or their own release
    expect(odd['re-caught at once'] ?? 0).toBe(0);
    // the ball never jumped across into a hand
    expect(odd['held ball jumps'] ?? 0).toBe(0);
    // stances held steady (a change now and then as they start and stop:
    // not one flipping every frame or two)
    expect((odd['move flicker'] ?? 0) / minutes).toBeLessThan(1.5);
    // and nobody stood out of the game waving, or lay about for long
    expect(odd['react Wave'] ?? 0).toBe(0);
    expect(odd['to live']).toBeGreaterThan(30 * seeds);
  }, 120000);
});

describe('2-on-2: the camera going in and at the cuts', () => {
  it('the first frame of a game is the court camera, not the world’s origin', () => {
    for (let court = 0; court < 3; court++) {
      // a page just loaded: no game's camera asked for yet
      Object.assign(arena.cam, { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0 });
      const cam = sceneCamera();
      startBotGame(court, 7 + court);
      // (the scene's frame comes before the game's first step)
      const { pos, look } = cam(DT);
      const h = match.hoop!;
      expect(pos[1]).toBeGreaterThan(floorAt(pos[0], pos[2], pos[1]).y + 3);
      expect(Math.hypot(pos[0] - h.x, pos[2] - h.z)).toBeLessThan(30);
      expect(Math.hypot(look[0] - h.x, look[2] - h.z)).toBeLessThan(10);
      // and it was a cut, straight there
      expect(arena.cut).toBe(false);
      endMatch();
    }
  });

  it('the ball gone out: the camera glides to the scene’s shot (no hard cut), and eases back', () => {
    const bot = live(0, 21);
    const cam = sceneCamera();
    cam(DT);
    // the ball hurled out over the sideline
    const b = match.ball!;
    match.holder = null;
    match.flight = { kind: 'loose', t: 0 };
    b.held = null;
    const [x, z] = toWorld(4, 0);
    Object.assign(b, { x, z, y: match.hoop!.y - 1.5 });
    const [x1, z1] = toWorld(4, 30);
    launch(b, (x1 - x) * 0.8, 2, (z1 - z) * 0.8, match.opp[0]);
    let was = match.phase;
    let cuts = 0;
    for (let t = 0; t < 6; t += DT) {
      cam(DT);
      stepBot(bot);
      if (match.phase !== was) {
        was = match.phase;
        if (match.phase === 'out') {
          // no hard cut: it starts from where the court camera was and
          // glides to the one watching it go, there within half a second
          expect(arena.cut).toBe(false);
          for (let k = 0; k < 0.55 / DT && match.phase === 'out'; k++) {
            cam(DT);
            stepBot(bot);
            expect(arena.cut).toBe(false);
          }
          if (match.phase === 'out') {
            expect(arena.cam.x).toBeCloseTo(match.out!.cx, 6);
            expect(arena.cam.z).toBeCloseTo(match.out!.cz, 6);
          }
          cuts++;
        } else if (match.phase === 'check' && cuts === 1) {
          // and back: an ease (not a cut) from the line it went out over
          // to the court camera, high behind the top of the key, and it
          // gets there within the ease
          expect(arena.cut).toBe(false);
          for (let k = 0; k < 1 / DT; k++) {
            cam(DT);
            stepBot(bot);
          }
          expect(arena.cam.y - (match.hoop!.y - 3.05)).toBeGreaterThan(6);
          cuts++;
          break;
        }
      }
    }
    expect(cuts).toBe(2);
    endMatch();
  });
});

describe('2-on-2: the ball knocked away stays knocked away', () => {
  it('a swipe that strips them: they can’t just catch it again', () => {
    let strips = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const bot = live(seed % 3, 600 + seed);
      const w = match.opp[0];
      const b = match.ball!;
      const [ox, oz] = toWorld(5, 0);
      put(w, ox, oz);
      match.holder = w;
      b.held = w;
      match.flight = null;
      match.poss = 'them';
      match.windup = match.slam = match.jumper = match.dunking = null;
      match.stealT = 0;
      match.clear = false;
      // you, right at their ball hand
      const yaw = w.yaw;
      const side = w.play!.hand ?? 1;
      const yx = ox + Math.sin(yaw) * 0.4 - Math.cos(yaw) * side * 0.6;
      const yz = oz + Math.cos(yaw) * 0.4 + Math.sin(yaw) * side * 0.6;
      Object.assign(bot.s, { x: yx, z: yz, y: floorAt(yx, yz).y, vx: 0, vz: 0, vy: 0 });
      // (the dice: the swipe gets it)
      const dice = Math.random;
      Math.random = () => 0.001;
      stepBot(bot, { press: true, shoot: true, turbo: false, x: yx, z: yz, vx: 0, vz: 0 });
      Math.random = dice;
      if (match.holder === w) continue;
      strips++;
      // not back in their hands a frame later (it used to be, most times)
      for (let t = 0; t < 0.4; t += DT) {
        stepBot(bot, { press: false, shoot: false });
        expect(match.holder).not.toBe(w);
      }
      endMatch();
    }
    expect(strips).toBeGreaterThan(6);
  });
});

describe('2-on-2: catches and checks', () => {
  it('the check is a bounce pass, and a catch is eased into the dribble', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const bot = startBotGame(seed % 3, 700 + seed);
      // their ball, so it's one of them taking the check
      match.poss = seed % 2 ? 'them' : 'us';
      const b = match.ball!;
      let last: number[] | null = null;
      let low = Infinity;
      let worst = 0;
      for (let t = 0; t < 10 && !(match.phase === 'live' && match.held > 0.4); t += DT) {
        stepBot(bot);
        if (last && match.holder !== 'you' && b.held !== 'you') worst = Math.max(worst, Math.hypot(b.x - last[0], b.y - last[1], b.z - last[2]));
        if (match.toss) low = Math.min(low, b.y - floorAt(b.x, b.z, b.y).y);
        last = [b.x, b.y, b.z];
      }
      expect(match.phase).toBe('live');
      // down off the floor on the way, and never a leap of more than a
      // fast pass's frame
      expect(low).toBeLessThan(0.3);
      expect(worst).toBeLessThan(0.35);
      endMatch();
    }
  });
});

describe('2-on-2: the check', () => {
  /** you, put down somewhere (hoop-local metres), standing */
  const stand = (bot: Bot, along: number, across: number) => {
    const [x, z] = toWorld(along, across);
    Object.assign(bot.s, { x, z, vx: 0, vz: 0 });
  };

  it('yours to give: the ball is in your hands wherever you stand, not hung at the top of the key', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const bot = startBotGame(seed % 3, 720 + seed);
      match.poss = 'them';
      const b = match.ball!;
      let held = 0;
      for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) {
        // (down in a corner, a long way from the top)
        stand(bot, 2, -4);
        const you = stepBot(bot);
        if (match.check?.got && !match.toss) {
          held++;
          expect(Math.hypot(b.x - you.x, b.z - you.z)).toBeLessThan(0.6);
          expect(Math.abs(b.y - you.y - 1.12)).toBeLessThan(0.3);
        }
      }
      expect(held).toBeGreaterThan(10);
      expect(match.phase).toBe('live');
      expect(match.holder).toBe(match.opp[0]);
      endMatch();
    }
  });

  it('yours to take: it waits for you at the top, and a check taken under the rim has to be cleared', () => {
    for (let seed = 1; seed <= 4; seed++) {
      let bot = startBotGame(seed % 3, 740 + seed);
      // out at the top: straight in, nothing to clear
      for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
      expect(match.holder).toBe('you');
      expect(match.clear).toBe(false);
      expect(match.t).toBeLessThan(0.1);
      endMatch();
      // stood under the rim: it waits, says where to go, then comes anyway,
      // as a pass no faster than a pass, and has to go out
      bot = startBotGame(seed % 3, 740 + seed);
      const b = match.ball!;
      expect(match.poss).toBe('us');
      let waited = 0;
      let hint = false;
      let worst = 0;
      let last: number[] | null = null;
      for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) {
        stand(bot, 1.6, 0);
        stepBot(bot);
        if (match.check) waited = match.t;
        if (match.banner?.text === 'Take it at the top') hint = true;
        if (last) worst = Math.max(worst, Math.hypot(b.x - last[0], b.y - last[1], b.z - last[2]));
        last = [b.x, b.y, b.z];
      }
      expect(match.phase).toBe('live');
      expect(waited).toBeGreaterThan(3.9);
      expect(hint).toBe(true);
      expect(worst).toBeLessThan(0.4);
      expect(match.holder).toBe('you');
      expect(match.clear).toBe(true);
      // straight up for a dunk: it doesn't count
      let told = false;
      for (let t = 0; t < 4 && !told; t += DT) {
        stepBot(bot, { dunk: true, dunkPress: true });
        told = !!match.banner?.text.startsWith("Didn't clear it");
      }
      expect(told).toBe(true);
      expect(match.score.us).toBe(0);
      endMatch();
    }
  });

  it('run back after a game: the score wiped, a check at the top, and play again', () => {
    const bot = startBotGame(0, 760);
    for (let t = 0; t < 900 && match.phase !== 'over'; t += DT) stepBot(bot);
    expect(match.phase).toBe('over');
    rematch();
    expect(match.phase).toBe('check');
    expect(match.score).toEqual({ us: 0, them: 0 });
    expect(match.winner).toBeNull();
    expect(match.poss).toBe('us');
    for (let t = 0; t < 6 && match.phase !== 'live'; t += DT) stepBot(bot);
    expect(match.phase).toBe('live');
    expect(match.holder).toBe('you');
    endMatch();
  });
});

describe('2-on-2: they keep their minds on the game', () => {
  it('no stopping to wave, and shoved over, back up in a couple of seconds', () => {
    const bot = live(2, 801);
    const w = match.mate!;
    w.react = Act.Wave;
    w.reactT = 0;
    stepBot(bot);
    expect(w.react).toBe(Act.None);
    const o = match.opp[1];
    knockPerson(o, 6, 0, true);
    let down = 0;
    for (let t = 0; t < 8; t += DT) {
      stepBot(bot);
      if (o.react !== Act.None || o.fall > 0) down = t;
      else break;
    }
    expect(down).toBeGreaterThan(1);
    expect(down).toBeLessThan(3.2);
    endMatch();
  });
});
