/* A pass leaves the hands at the end of the push, not as the arms set off:
   theirs in play (wound up for NPC_PASS, carried out from the chest), and
   the check, yours or theirs. */

import { afterAll, describe, expect, it } from 'vitest';
import { PASS_RELEASE, arena } from '../arena';
import { NPC_PASS, endMatch, match, toWorld } from '../hoopsGame';
import { floorAt } from '../world';
import type { Person } from '../crowdSim';
import { DT, restoreRandom, startBotGame, stepBot } from './hoopsBot';

afterAll(restoreRandom);

/** (read through a call: the game changes these under the checker's feet) */
const flight = () => match.flight;
const toss = () => match.toss;

function put(w: Person, x: number, z: number) {
  Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, vx: 0, vz: 0, hop: 0, vy: 0 });
  w.home[0] = x;
  w.home[1] = z;
  if (w.play) {
    w.play.tx = x;
    w.play.tz = z;
  }
}

describe('2-on-2: passes wound up', () => {
  it('your partner, called on, winds the pass up: the ball goes out with their hands and leaves at the end of the push', () => {
    const bot = startBotGame(0, 21);
    for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
    const mate = match.mate!;
    const b = match.ball!;
    const [mx, mz] = toWorld(6, 3);
    const [yx, yz] = toWorld(6, -3);
    put(mate, mx, mz);
    put(match.opp[0], ...toWorld(1, 5));
    put(match.opp[1], ...toWorld(1, -5));
    Object.assign(bot.s, { x: yx, z: yz, y: floorAt(yx, yz).y, vx: 0, vz: 0, vy: 0 });
    match.holder = mate;
    b.held = mate;
    match.poss = 'us';
    match.flight = null;
    match.clear = false;
    match.think = 0;
    match.held = 1;
    // call for it
    stepBot(bot, { pass: true });
    let wound = 0;
    let last = [b.x, b.y, b.z];
    let worstStep = 0;
    let out = 0;
    for (let k = 0; k < 120 && flight()?.kind !== 'pass'; k++) {
      stepBot(bot);
      if (match.throwing) {
        wound++;
        expect(mate.play!.move).toBe('pass');
        // still theirs, in their hands
        expect(match.holder).toBe(mate);
        worstStep = Math.max(worstStep, Math.hypot(b.x - last[0], b.y - last[1], b.z - last[2]));
        out = Math.hypot(b.x - mate.x, b.z - mate.z);
      }
      last = [b.x, b.y, b.z];
    }
    expect(flight()?.kind).toBe('pass');
    // wound up for NPC_PASS: several frames of it, the ball eased out (no jump into the hands)
    expect(wound).toBeGreaterThanOrEqual(Math.floor(NPC_PASS / DT) - 1);
    expect(worstStep).toBeLessThan(0.3);
    // let go out in front of them, at the ends of their arms: not from their middle
    expect(out).toBeGreaterThan(0.45);
    expect(out).toBeLessThan(0.8);
    endMatch();
  });

  it('the check: yours to give leaves your hands at the end of your push', () => {
    const bot = startBotGame(0, 22);
    for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
    // their ball: you give it
    match.poss = 'them';
    match.phase = 'check';
    match.t = 0;
    match.toss = null;
    match.check = null;
    match.holder = null;
    const b = match.ball!;
    b.held = 'script';
    let lead = 0;
    let tossed = false;
    for (let k = 0; k < 60 * 12 && match.phase === 'check'; k++) {
      stepBot(bot);
      // (the scene's own clock for your arms)
      arena.poseT += DT;
      const tt = toss();
      if (tt && tt.lead > 0) {
        lead++;
        expect(arena.pose).toBe('pass');
        // in your hands still: within arm's reach of you
        expect(Math.hypot(b.x - bot.s.x, b.z - bot.s.z)).toBeLessThan(0.9);
      }
      if (tt && tt.lead <= 0) tossed = true;
    }
    expect(tossed).toBe(true);
    expect(lead).toBeGreaterThanOrEqual(Math.floor(PASS_RELEASE / DT) - 1);
    expect(match.phase).toBe('live');
    endMatch();
  });
});
