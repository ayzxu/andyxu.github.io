/* A block in the 2-on-2: hands up with the jump, on the ball as it's hit,
   whoever's blocking; and the ball turning the way it's been sent. */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { arena, setPose } from '../arena';
import { SHOT_SPIN } from '../ballPhysics';
import { touchOf } from '../contact';
import { match, toWorld } from '../hoopsGame';
import { motionClock } from '../npcMotion';
import { sim } from '../sim';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

function live(seed: number): Bot {
  const bot = startBotGame(seed % 3, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  return bot;
}

const JUMP = 8.4;
const G = 20;

/** one of them up for a jumper 5 m out, about to start */
function theirShot() {
  const w = match.opp[0];
  const [x, z] = toWorld(5, 0);
  Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, vx: 0, vz: 0, hop: 0.01, vy: 3.4 });
  w.home[0] = x;
  w.home[1] = z;
  match.holder = w;
  match.poss = 'them';
  match.clear = false;
  match.flight = null;
  match.ball!.held = w;
  match.windup = { w, t: 0, layup: false };
  Object.assign(w.play!, { move: 'shoot', t: 0, tx: x, tz: z, speed: 0 });
  return w;
}

type Hit = { early: number; armsFor: number; gap: number; took: number; spike: boolean; caught: boolean };

/** you jump as they start up with it, `ahead` of them (m): how it was blocked, if it was */
function block(seed: number, ahead: number): Hit | null {
  const bot = live(seed);
  const floor = match.hoop!.y - 3.05;
  setPose('none');
  theirShot();
  const [x, z] = toWorld(5 - ahead, 0);
  let took = 0;
  let early = -1;
  let armsFor = 0;
  for (let t = 0; t < 0.8; t += DT) {
    const up = Math.max(0, JUMP * t - (G * t * t) / 2);
    if (arena.pose === 'block') {
      if (early < 0) early = t;
      armsFor = arena.poseT;
    }
    stepBot(bot, { x, y: floor + up, z, up, vy: JUMP - G * t, press: false, shoot: false });
    if (!match.swat) continue;
    if (!match.swat.hit) took = match.swat.t;
    else {
      const b = match.ball!;
      const s = match.swat;
      const gap = Math.hypot(s.from[0] - arena.touch.x, s.from[1] - arena.touch.y, s.from[2] - arena.touch.z);
      const hit = { early, armsFor, gap, took, spike: s.spike, caught: false };
      // (not taken out of the air by the hand that's just hit it)
      for (let k = 0; k < 9; k++) {
        stepBot(bot, { x, y: floor + 1.5, z, up: 1.5, vy: -1, press: false, shoot: false });
        if (match.holder === 'you' || b.held === 'you') hit.caught = true;
      }
      return hit;
    }
  }
  return null;
}

describe('2-on-2: a block, seen', () => {
  it('your arms go up with the jump, and a hand meets the ball', () => {
    let spikes = 0;
    let swats = 0;
    for (let seed = 200; seed < 236; seed++) {
      const r = block(seed, seed % 3 ? 1.4 : 0.8);
      if (!r) continue;
      if (r.spike) spikes++;
      else swats++;
      // up as you leave the floor, not as it's hit: right up well before
      expect(r.early).toBeLessThan(0.06);
      expect(r.armsFor).toBeGreaterThan(0.3);
      // it's the ball's radius from the palm when it's hit
      expect(r.gap).toBeLessThan(0.2);
      // seen on its way, but not for long
      expect(r.took).toBeLessThan(0.15);
      expect(r.caught).toBe(false);
    }
    expect(spikes).toBeGreaterThan(5);
    expect(swats).toBeGreaterThan(0);
  });

  it('they come down as you land, and stay down with the ball your side’s', () => {
    const bot = live(231);
    const floor = match.hoop!.y - 3.05;
    const [x, z] = toWorld(3, 2);
    const jump = () => {
      let up = false;
      for (let t = 0; t < 0.84; t += DT) {
        const y = Math.max(0, JUMP * t - (G * t * t) / 2);
        stepBot(bot, { x, y: floor + y, z, up: y, vy: JUMP - G * t, press: false, shoot: false });
        up ||= arena.pose === 'block';
      }
      stepBot(bot, { x, y: floor, z, up: 0, vy: 0, press: false, shoot: false });
      return up;
    };
    setPose('none');
    theirShot();
    expect(jump()).toBe(true);
    expect(arena.pose).not.toBe('block');
    // your teammate with it: nothing to block
    const m = match.mate!;
    setPose('none');
    match.shot = match.windup = match.slam = null;
    match.swat = null;
    match.flight = null;
    match.holder = m;
    match.poss = 'us';
    match.ball!.held = m;
    match.held = 0;
    let t = 0;
    for (; t < 0.3 && match.holder === m; t += DT) {
      stepBot(bot, { x, y: floor + 1, z, up: 1, vy: 2, press: false, shoot: false });
      expect(arena.pose).not.toBe('block');
    }
    expect(t).toBeGreaterThan(0.1);
  });

  it('theirs too: however late they went up, the arms are up and a hand is on it as it’s hit', () => {
    let seen = 0;
    for (let seed = 0; seed < 16; seed++) {
      const bot = startBotGame(seed % 3, 300 + seed);
      for (let t = 0; t < 150 && seen < 25; t += DT) {
        const s = match.swat;
        const pending = !!s && !s.hit;
        motionClock.frame++;
        stepBot(bot);
        if (!pending || !match.swat?.hit || match.swat !== s || s.w === 'you') continue;
        seen++;
        const w = s.w;
        expect(w.play!.move).toBe('block');
        expect(w.play!.t).toBeGreaterThanOrEqual(0.14);
        const at = touchOf(w)!;
        expect(at.w).toBe(1);
        expect(Math.hypot(at.x - s.from[0], at.y - s.from[1], at.z - s.from[2])).toBeLessThan(0.05);
        // (within an arm of them, stretched)
        expect(Math.hypot(s.from[0] - w.x, s.from[2] - w.z)).toBeLessThan(1);
      }
    }
    expect(seen).toBeGreaterThan(5);
  });
});

describe('2-on-2: the ball’s spin', () => {
  /** how fast it's turning end over end along the way it's going: + over the top, − back */
  const along = () => {
    const b = match.ball!;
    const v = Math.hypot(b.vx, b.vz) || 1;
    return (b.wx * b.vz - b.wz * b.vx) / v;
  };

  it('backspin on a shot, forward off the dribble, still in the hands, and it’s drawn turning', () => {
    const seen = { shot: 0, dribble: 0, held: 0, pass: 0 };
    for (let seed = 0; seed < 4; seed++) {
      const bot = startBotGame(seed % 3, 400 + seed);
      let flight = match.flight;
      let still = 0;
      // (a minute of play, not counting what's shown again)
      for (let t = 0; t < 60; t += match.replay ? 0 : DT) {
        const b = match.ball!;
        const q = b.q.clone();
        const was = b.held;
        // (by the world's clock: it's still picking up again a moment after a dunk's slow motion)
        const rate = sim.rate;
        stepBot(bot);
        const turned = 2 * Math.acos(Math.min(1, Math.abs(q.dot(b.q)))) / (DT * (sim.rate + rate) / 2);
        if (match.phase !== 'live') {
          flight = match.flight;
          still = 0;
          continue;
        }
        const f = match.flight;
        // (just away)
        if (f && f !== flight && f.t < DT && b.held === null && !match.swat) {
          // (off nothing yet: laid up from right under the rim it's on the iron in
          // the same frame, and through a crowd it can be off somebody)
          if (f.kind === 'shot' && match.shot && !match.shot.dunk && match.shot.dist > 1 && b.touchT < b.byT) {
            seen.shot++;
            expect(along()).toBeLessThan(match.shot.dist < 2.2 ? -6 : -13);
            expect(along()).toBeGreaterThan(SHOT_SPIN - 1);
          } else if (f.kind === 'pass') {
            seen.pass++;
            expect(along()).toBeLessThan(-5);
          }
        }
        flight = f;
        // it turns as fast as it says, whoever has it
        const w = Math.hypot(b.wx, b.wy, b.wz);
        if (b.held && b.held === was && b.held !== 'you' && b.held !== 'script') {
          expect(Math.abs(turned - w)).toBeLessThan(0.5);
          const p = b.held.play!;
          still = p.move === 'shoot' ? still + DT : 0;
          if (still > 0.25) {
            seen.held++;
            expect(w).toBeLessThan(0.5);
          }
          if (p.move === 'dribble' && p.t > 0.5 && b.held.hop <= 0) {
            seen.dribble++;
            const yaw = b.held.yaw + b.held.spin;
            expect(b.wx * Math.cos(yaw) - b.wz * Math.sin(yaw)).toBeGreaterThan(0);
          }
        } else still = 0;
      }
    }
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(5);
  });

  it('is only how it looks: the same game, however it’s turning', async () => {
    // (each on a page just loaded: one game leaves a little behind for the next)
    const play = async (scramble: boolean) => {
      vi.resetModules();
      const game = await import('../hoopsGame');
      const bots = await import('./hoopsBot');
      const bot = bots.startBotGame(1, 450);
      const at: number[] = [];
      for (let t = 0; t < 45; t += DT) {
        bots.stepBot(bot);
        const b = game.match.ball!;
        if (scramble) b.wx = b.wy = b.wz = 20;
        at.push(b.x, b.y, b.z);
      }
      bots.restoreRandom();
      return at;
    };
    expect(await play(true)).toEqual(await play(false));
  });
});
