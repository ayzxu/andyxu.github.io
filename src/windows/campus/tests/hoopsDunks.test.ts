/* Dunks in the 2-on-2: a style from your package (or theirs), the arms each
   one goes through, hanging on the rim after (you while F stays down, them
   for a moment), crossovers that take the ball away from a defender, and
   swipes that work better from the side the ball's on. */
import { afterAll, describe, expect, it } from 'vitest';
import { armsAt, bodyAt, CONTACT, dunkFlight, DUNKS, FEET, LIFT, nextPackage, OUT, PACKAGES, pickDunk, type DunkId } from '../dunks';
import { endMatch, match, TARGET, toWorld, type YouInput } from '../hoopsGame';
import { arena, flightAt, HANG_REACH, POSE_FOR, setPose } from '../arena';
import { placeHeldBall } from '../dribble';
import { floorAt } from '../world';
import type { Person } from '../crowdSim';
import { sim } from '../sim';
import { DT, mulberry, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

const ALL = Object.keys(DUNKS) as DunkId[];

/** a player put somewhere, standing, heading nowhere */
function put(w: Person, x: number, z: number) {
  Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, vx: 0, vz: 0, hop: 0, vy: 0 });
  w.home[0] = x;
  w.home[1] = z;
  if (w.play) {
    w.play.tx = x;
    w.play.tz = z;
  }
}

/** live, the ball in your hands `from` m out in front of the rim, them well away */
function yourBall(seed: number, from: number): Bot {
  const bot = startBotGame(seed % 3, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  const [x, z] = toWorld(from, 0);
  Object.assign(bot.s, { x, z, y: floorAt(x, z).y, vx: 0, vz: 0, vy: 0 });
  // (them off on the far wing, no one to swat it)
  const [ax, az] = toWorld(8, 5);
  const [cx, cz] = toWorld(8, -5);
  put(match.opp[0], ax, az);
  put(match.opp[1], cx, cz);
  match.holder = 'you';
  // (had it a while: past the moment just after getting it when it won't go)
  match.held = 1;
  match.sinceDef = Infinity;
  match.ball!.held = 'you';
  match.poss = 'us';
  match.clear = false;
  match.flight = null;
  match.windup = match.slam = match.jumper = match.dunking = null;
  match.shot = null;
  match.turbo = 1;
  match.fHeld = false;
  return bot;
}

describe('dunk styles and packages', () => {
  it('every package has a dunk for close in and one from way out', () => {
    for (const p of PACKAGES) {
      expect(p.styles.some((s) => !DUNKS[s].far)).toBe(true);
      expect(p.styles.some((s) => DUNKS[s].far)).toBe(true);
    }
    // the button goes round them all and back
    let id = PACKAGES[0].id;
    const seen = new Set<string>();
    for (let i = 0; i < PACKAGES.length; i++) {
      seen.add(id);
      id = nextPackage(id);
    }
    expect(seen.size).toBe(PACKAGES.length);
    expect(id).toBe(PACKAGES[0].id);
  });

  it('picks only from the package, only what can be done from there', () => {
    const rnd = mulberry(5);
    for (const p of PACKAGES) {
      for (let i = 0; i < 300; i++) {
        const far = i % 2 === 0;
        const npc = i % 3 === 0;
        const d = pickDunk(p.id, { far, baseline: i % 5 === 0, hot: i % 7 === 0, npc, last: p.styles[i % p.styles.length] }, rnd);
        expect(p.styles).toContain(d);
        if (!far) expect(DUNKS[d].far).toBe(false);
        if (npc) expect(DUNKS[d].flip).toBe(0);
      }
    }
  });

  it('a reverse is likelier along the baseline', () => {
    const rnd = mulberry(9);
    const count = (baseline: boolean) => {
      let n = 0;
      for (let i = 0; i < 2000; i++) if (pickDunk('power', { far: false, baseline, hot: false }, rnd) === 'reverse') n++;
      return n;
    };
    expect(count(true)).toBeGreaterThan(count(false) * 3);
  });

  it('each style’s arms are sound all the way through, and the slam comes down', () => {
    for (const id of ALL) {
      for (let k = 0; k <= 1.0001; k += 0.02) {
        const a = armsAt(id, k);
        for (const arm of a.arms) for (const v of [arm.rx, arm.rz, arm.bend]) expect(Number.isFinite(v)).toBe(true);
        expect(a.tuck).toBeGreaterThanOrEqual(0);
        expect(a.tuck).toBeLessThanOrEqual(1);
      }
      // up over the head by the time they're at the rim (the windmill's arm
      // has gone right round: the same angle, a turn on)
      const top = armsAt(id, 0.8);
      const ball = top.ball === 'left' ? top.arms[0] : top.arms[1];
      const rx = ((ball.rx % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      // (between straight ahead and back behind the head: 3π/2 is ahead,
      // π is straight up, π/2 is back behind)
      expect(rx).toBeGreaterThan(Math.PI * 0.25);
      expect(rx).toBeLessThan(Math.PI * 1.75);
    }
  });
});

describe('the way to the rim', () => {
  const rim: [number, number, number] = [0, 3.05, 0];
  it('a last stride on the floor, up as a jump goes, and onto the rim just past the top of it', () => {
    for (const id of ALL) {
      for (const dist of [1, 2.2, 3.6, 5.2]) {
        const f = { ...dunkFlight(DUNKS[id], dist, 0, 0, rim, 1, 0, 5, dist > 3.8), spin: 0, face: 0 };
        const step = f.T / 200;
        let last = flightAt(f, 0);
        let top = 0;
        for (let i = 1; i <= 200; i++) {
          const at = flightAt(f, i * step);
          // (on the floor for the stride, then never a jump from one moment to the next)
          if (i * step < f.T * LIFT) expect(at[1]).toBe(0);
          expect(Math.abs(at[1] - last[1]) / step).toBeLessThan(10);
          // in toward the rim all the way, no faster than a sprint and a bit
          expect(at[0]).toBeLessThanOrEqual(last[0] + 1e-9);
          expect((last[0] - at[0]) / step).toBeLessThan(12);
          top = Math.max(top, at[1]);
          last = at;
        }
        // the feet where the hands are over the rim as it goes down, and
        // hardly any higher on the way (it was over the backboard, off a long one)
        const [x, y] = flightAt(f, f.T * CONTACT);
        // (each where its own finish wants it: higher to get an elbow in, further off to throw it)
        expect(y).toBeCloseTo(rim[1] - FEET + (DUNKS[id].rise ?? 0), 2);
        const out = DUNKS[id].out ?? OUT;
        expect(x).toBeGreaterThan(Math.min(out, dist) - 0.15);
        expect(x).toBeLessThan(out + 0.1);
        expect(top - y).toBeLessThan(0.45);
        expect(f.T).toBeLessThan(1.05);
      }
    }
  });

  it('the arms, the legs and the back go round without a snap', () => {
    for (const id of ALL) {
      const all = (k: number) => {
        const a = armsAt(id, k);
        const b = bodyAt(id, k);
        return [...a.arms.flatMap((m) => [m.rx, m.rz, m.bend]), b.left.hip, b.left.knee, b.right.hip, b.right.knee, b.back, b.nod, b.pitch];
      };
      let last = all(0);
      for (let k = 0.01; k <= 1; k += 0.01) {
        const now = all(k);
        for (let i = 0; i < now.length; i++) expect(Math.abs(now[i] - last[i]), `${id} ${i} at ${k.toFixed(2)}`).toBeLessThan(0.24);
        last = now;
      }
    }
  });

  it('the ball goes down out of the hand, over the hole: it never jumps there', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const bot = yourBall(seed, seed % 2 ? 2 : 4.6);
      match.pkg = PACKAGES[seed % PACKAGES.length].id;
      stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
      const h = match.hoop!;
      const b = match.ball!;
      let last = [b.x, b.y, b.z];
      let gone = false;
      for (let t = 0; t < 2 && !gone; t += DT) {
        const k = arena.flight ? arena.flight.t / arena.flight.T : 0;
        stepBot(bot, { shoot: false, dunk: false });
        if (match.swat) break;
        // (as Ballgames does, with nobody drawn)
        if (b.held === 'you') placeHeldBall(b, { ...bot.s, airborne: true }, DT);
        const now = [b.x, b.y, b.z];
        // (from the last of the cock on: over the front of the rim and down)
        if (k > 0.7) expect(Math.hypot(now[0] - last[0], now[1] - last[1], now[2] - last[2])).toBeLessThan(0.3);
        last = now;
        gone = b.held === null;
      }
      if (!gone) continue;
      expect(Math.hypot(b.x - h.x, b.z - h.z)).toBeLessThan(0.1);
      expect(b.vy).toBeLessThan(-5);
      expect(b.y).toBeGreaterThan(h.y - 0.15);
    }
  });
});

describe('your dunks', () => {
  it('a dunk from your package, called by name when it goes in', () => {
    const seen = new Set<DunkId>();
    for (let seed = 1; seed <= 12; seed++) {
      const bot = yourBall(seed, seed % 2 ? 2 : 4.6);
      match.pkg = PACKAGES[seed % PACKAGES.length].id;
      stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
      expect(match.dunking).not.toBeNull();
      const style = match.dunking!.style;
      expect(PACKAGES.find((p) => p.id === match.pkg)!.styles).toContain(style);
      expect(arena.dunk).toBe(style);
      seen.add(style);
      // let go of F: no hang (now and then one anyway), just the slam
      let scored = false;
      for (let t = 0; t < 4 && !scored; t += DT) {
        stepBot(bot, { shoot: false, dunk: false });
        if (match.phase === 'scored') scored = true;
      }
      expect(scored).toBe(true);
      const calls = DUNKS[style].calls.map((c) => c.toUpperCase());
      const banner = match.banner!.text.toUpperCase();
      expect(calls.some((c) => banner.includes(c)) || /RED HOT|WARMING|GAME/.test(banner)).toBe(true);
      // a dunk is the full scene
      expect(match.celebrate!.big).toBe(true);
    }
    expect(seen.size).toBeGreaterThan(3);
  });

  it('the dunk has its own key: F with turbo is a jumper, and the dunk key out of reach does nothing', () => {
    const bot = yourBall(3, 2);
    stepBot(bot, { press: true, shoot: true, turbo: true, dunk: false, dunkPress: false });
    expect(match.dunking).toBeNull();
    expect(match.jumper).not.toBeNull();
    const far = yourBall(3, 7.5);
    stepBot(far, { press: false, shoot: false, dunkPress: true, dunk: true, turbo: true });
    expect(match.dunking).toBeNull();
    expect(match.jumper).toBeNull();
    expect(match.holder).toBe('you');
  });

  it('a dunk of yours is shown again, slowed, and the game goes on from where it stopped', () => {
    const where = () => [...match.opp, match.mate!].map((w) => [w.x, w.z, w.y, w.yaw, w.play!.move]);
    const bot = yourBall(4, 2);
    stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
    let before = where();
    let ball = [0, 0, 0];
    for (let t = 0; t < 4 && !match.replay; t += DT) {
      before = where();
      const b = match.ball!;
      ball = [b.x, b.y, b.z];
      stepBot(bot);
    }
    // back before you went up: the ball's in your hands again, and you're put where you were
    expect(match.replay).toBe(true);
    expect(match.phase).toBe('scored');
    expect(arena.puppet).not.toBeNull();
    expect(match.ball!.held).toBe('script');
    const score = { ...match.score };
    let frames = 0;
    let slowest = 1;
    let flights = 0;
    let flew = 0;
    let was = arena.flight;
    for (let t = 0; t < 12 && match.replay; t += DT) {
      stepBot(bot);
      if (!match.replay) break;
      frames++;
      // up to the rim again, on one flight for as long as it lasts (the
      // scene eases your body over at each new one: a new one every frame
      // and you'd never leave the floor)
      const f = arena.flight;
      if (f && !f.hang) {
        flew++;
        if (f !== was) flights++;
      }
      was = f;
      slowest = Math.min(slowest, sim.rate);
      // nothing's live: no score, no phase but the basket's
      expect(match.phase).toBe('scored');
      expect(match.score).toEqual(score);
    }
    expect(match.replay).toBe(false);
    expect(flew).toBeGreaterThan(20);
    expect(flights).toBe(1);
    expect(frames).toBeGreaterThan(60);
    expect(slowest).toBeLessThan(0.35);
    // over: the clock's its own, everyone and the ball where they were when it cut in
    expect(sim.rate).toBe(1);
    expect(arena.puppet?.done ?? true).toBe(true);
    arena.puppet = null;
    // (the frame it ended on stepped the crowd and the ball once more: near enough the same)
    where().forEach((w, i) => {
      expect(Math.hypot((w[0] as number) - (before[i][0] as number), (w[1] as number) - (before[i][1] as number))).toBeLessThan(0.3);
    });
    const b = match.ball!;
    expect(b.held).not.toBe('script');
    expect(Math.hypot(b.x - ball[0], b.y - ball[1], b.z - ball[2])).toBeLessThan(0.6);
    // and the game goes on: the basket's scene, then the check
    for (let t = 0; t < 10 && match.phase === 'scored'; t += DT) stepBot(bot);
    expect(match.phase).toBe('check');
  });

  it('the dunk that wins the game is shown again before the result', () => {
    const bot = yourBall(6, 2);
    match.score.us = TARGET - 2;
    stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
    let shown = false;
    for (let t = 0; t < 20 && match.phase !== 'over'; t += DT) {
      stepBot(bot);
      if (match.replay) {
        shown = true;
        expect(match.phase).toBe('scored');
        expect(match.winner).toBe('us');
      }
    }
    expect(shown).toBe(true);
    expect(match.phase).toBe('over');
    expect(match.replay).toBe(false);
    arena.puppet = null;
    endMatch();
  });

  it('a press skips the replay; leaving in the middle of one ends it', () => {
    const bot = yourBall(4, 2);
    stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
    for (let t = 0; t < 4 && !match.replay; t += DT) stepBot(bot);
    expect(match.replay).toBe(true);
    for (let t = 0; t < 0.7; t += DT) stepBot(bot);
    expect(match.replay).toBe(true);
    stepBot(bot, { press: true });
    expect(match.replay).toBe(false);
    expect(sim.rate).toBe(1);
    arena.puppet = null;

    const bot2 = yourBall(5, 2);
    stepBot(bot2, { dunkPress: true, dunk: true, turbo: true });
    for (let t = 0; t < 4 && !match.replay; t += DT) stepBot(bot2);
    expect(match.replay).toBe(true);
    endMatch();
    expect(match.replay).toBe(false);
    expect(arena.puppet).toBeNull();
    expect(sim.rate).toBe(1);
  });

  it('keep F down through it and you hang on the rim till you let go', () => {
    const bot = yourBall(4, 2);
    const h = match.hoop!;
    stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
    let hung = -1;
    for (let t = 0; t < 2 && hung < 0; t += DT) {
      stepBot(bot, { dunk: true });
      if (arena.flight?.hang) hung = t;
    }
    expect(hung).toBeGreaterThan(0);
    expect(arena.pose).toBe('hang');
    // hands on the rim: you hang a body's reach under it, in front of it
    const f = arena.flight!;
    expect(f.y0).toBeCloseTo(h.y - HANG_REACH, 5);
    expect(Math.hypot(f.x0 - h.x, f.z0 - h.z)).toBeLessThan(0.5);
    // still up there a second later, F still down, and the dunk counted
    let scored = false;
    for (let t = 0; t < 1; t += DT) {
      stepBot(bot, { dunk: true });
      if (match.phase === 'scored') scored = true;
    }
    // (the dunk's shown again while you hang there: once that's over, you still are)
    const shown = match.replay;
    for (let t = 0; t < 8 && match.replay; t += DT) stepBot(bot, { dunk: true });
    expect(shown).toBe(true);
    expect(match.replay).toBe(false);
    expect(arena.flight?.hang).toBe(true);
    expect(scored || match.score.us > 0).toBe(true);
    // let go: down you come, and the arms come down
    for (let t = 0; t < 0.1; t += DT) stepBot(bot, { shoot: false, dunk: false });
    expect(arena.flight).toBeNull();
    for (let t = 0; t < 1.5; t += DT) stepBot(bot, { shoot: false, dunk: false });
    expect(bot.s.y - floorAt(bot.s.x, bot.s.z).y).toBeLessThan(0.05);
    expect(arena.pose).not.toBe('hang');
  });

  it('a grip gives out by itself if you hang on too long', () => {
    const bot = yourBall(7, 2);
    stepBot(bot, { dunkPress: true, dunk: true, turbo: true });
    for (let t = 0; t < 1.5 && !arena.flight?.hang; t += DT) stepBot(bot, { dunk: true });
    expect(arena.flight?.hang).toBe(true);
    // (in the game's time: a dunk's slow motion stretches it)
    let held = 0;
    while (arena.flight?.hang && held < 5) {
      stepBot(bot, { dunk: true });
      held += DT * sim.rate;
    }
    expect(held).toBeLessThan(2);
  });
});

describe('their dunks', () => {
  it('they throw one down from their package, now and then hanging on the rim, then drop', () => {
    let hangs = 0;
    for (let seed = 1; seed <= 40 && hangs < 2; seed++) {
      const bot = startBotGame(seed % 3, 100 + seed);
      for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
      const w = match.opp[0];
      const h = match.hoop!;
      const [x, z] = toWorld(1.6, 0);
      put(w, x, z);
      const [yx, yz] = toWorld(9, 4);
      Object.assign(bot.s, { x: yx, z: yz, y: floorAt(yx, yz).y });
      put(match.mate!, ...toWorld(9, -4));
      match.holder = w;
      match.ball!.held = w;
      match.poss = 'them';
      match.clear = false;
      match.windup = match.slam = match.jumper = match.dunking = null;
      match.flight = null;
      match.think = 0;
      // up they go (the AI's own call, as at the rim with a clear lane)
      let style: DunkId | null = null;
      for (let t = 0; t < 3 && !style; t += DT) {
        stepBot(bot, { x: yx, z: yz, vx: 0, vz: 0 });
        // (the step sets it: read it fresh)
        const sl = match.slam as { style: DunkId } | null;
        if (sl) style = sl.style;
      }
      if (!style) continue;
      expect(PACKAGES.find((p) => p.id === match.pkgs.get(w))!.styles).toContain(style);
      expect(DUNKS[style].flip).toBe(0);
      // the ball goes round with the dunk's hands, never far from them
      // (and then it's shown again: that's not the dunk itself)
      let hungFor = 0;
      for (let t = 0; t < 3; t += match.replay ? 0 : DT) {
        stepBot(bot, { x: yx, z: yz, vx: 0, vz: 0 });
        if (match.replay) continue;
        if (match.slam) expect(Math.hypot(match.ball!.x - w.x, match.ball!.z - w.z)).toBeLessThan(1.3);
        if (match.hang?.w === w) {
          hungFor += DT * sim.rate;
          expect(w.play!.move).toBe('hang');
          // feet a body's reach under the rim (once they've settled on the grip)
          if (match.hang.t > 0.3) expect(w.y + w.hop).toBeCloseTo(h.y - HANG_REACH * w.look.size, 1);
        }
      }
      if (hungFor > 0) {
        hangs++;
        expect(hungFor).toBeLessThan(1.4);
        expect(match.hang).toBeNull();
      }
    }
    expect(hangs).toBeGreaterThan(0);
  });
});

describe('dribbling', () => {
  it('a defender on your ball hand’s side: you cross it over to the other', () => {
    const bot = yourBall(3, 7);
    // facing the rim, the right hand: put one of them close on your right
    bot.s.facing = Math.atan2(-(match.hoop!.x - bot.s.x), -(match.hoop!.z - bot.s.z));
    arena.hand = 1;
    arena.cross = -1;
    // (the catch off the check over with)
    arena.pose = 'none';
    match.crossCool = 0;
    const fx = -Math.sin(bot.s.facing);
    const fz = -Math.cos(bot.s.facing);
    // your right, facing (fx, fz), is (−fz, fx)
    put(match.opp[0], bot.s.x - fz * 1.2 + fx * 0.6, bot.s.z + fx * 1.2 + fz * 0.6);
    const you: Partial<YouInput> = { x: bot.s.x, z: bot.s.z, vx: 0, vz: 0, facing: bot.s.facing, up: 0 };
    stepBot(bot, you);
    expect(arena.hand).toBe(-1);
    expect(arena.cross).toBeGreaterThanOrEqual(0);
    expect(arena.pose).toBe('dribble');
  });

  it('a pass or a catch plays out once, then back to the dribble', () => {
    const bot = yourBall(2, 7);
    setPose('catch');
    for (let t = 0; t < (POSE_FOR.catch ?? 0) + 0.2; t += DT) stepBot(bot, { x: bot.s.x, z: bot.s.z, vx: 0, vz: 0 });
    expect(['dribble', 'ballUp', 'pass', 'lob']).toContain(arena.pose);
  });

  it('a swipe works far better from the side the ball’s on', () => {
    const tries = (onBall: boolean) => {
      let got = 0;
      for (let i = 0; i < 160; i++) {
        const bot = startBotGame(i % 3, 500 + i);
        for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
        const w = match.opp[0];
        const [x, z] = toWorld(7, 0);
        put(w, x, z);
        w.yaw = Math.atan2(match.hoop!.x - x, match.hoop!.z - z);
        w.spin = 0;
        w.play!.hand = 1;
        w.play!.cross = -1;
        match.holder = w;
        match.ball!.held = w;
        match.poss = 'them';
        match.windup = match.slam = match.jumper = match.dunking = null;
        match.flight = null;
        match.stealT = 0;
        // their right (facing (sin, cos)) is (−cos, sin)
        const fx = Math.sin(w.yaw);
        const fz = Math.cos(w.yaw);
        const s = onBall ? 1 : -1;
        const yx = x - fz * 1.0 * s;
        const yz = z + fx * 1.0 * s;
        Object.assign(bot.s, { x: yx, z: yz, y: floorAt(yx, yz).y, vx: 0, vz: 0, vy: 0 });
        match.think = 5;
        stepBot(bot, { x: yx, z: yz, vx: 0, vz: 0, press: true, shoot: true, up: 0 });
        if (match.holder !== w) got++;
      }
      return got;
    };
    const near = tries(true);
    const far = tries(false);
    expect(near).toBeGreaterThan(far * 2);
    // and not a sure thing even from the right side
    expect(near).toBeLessThan(150);
  });
});
