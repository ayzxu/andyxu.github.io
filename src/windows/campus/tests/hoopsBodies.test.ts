/* Bodies in the 2-on-2 are solid: nobody stands in anybody. You running
   into a defender lean on them (they give ground, slowly); you don't pass
   through. */

import { afterAll, describe, expect, it } from 'vitest';
import { Act } from '../crowdSim';
import { endMatch, hoopsBody, match, players, toWorld } from '../hoopsGame';
import { arena } from '../arena';
import { floorAt } from '../world';
import { DT, restoreRandom, startBotGame, stepBot } from './hoopsBot';

afterAll(restoreRandom);

/** standing on the floor: not up in the air, hung on the rim or knocked over */
const stood = (w: { hop: number; fall: number; react: number }) => w.hop < 0.05 && w.fall === 0 && w.react === Act.None;

describe('2-on-2: solid bodies', () => {
  it('nobody stands in anybody through whole games', () => {
    let closestYou = 9;
    let closestThem = 9;
    for (const seed of [2, 7, 13]) {
      const bot = startBotGame(seed % 3, seed);
      for (let t = 0; t < 120 && match.on && match.phase !== 'over'; t += DT) {
        const you = stepBot(bot);
        const ps = players();
        // (a play shown again: they're where they were, and you're not drawn where the bot is)
        if (match.replay) continue;
        const youDown = !arena.flight && you.up < 0.05;
        for (let i = 0; i < ps.length; i++) {
          if (!stood(ps[i]) || match.hang?.w === ps[i]) continue;
          if (youDown) closestYou = Math.min(closestYou, Math.hypot(ps[i].x - bot.s.x, ps[i].z - bot.s.z));
          for (let j = i + 1; j < ps.length; j++) {
            if (!stood(ps[j]) || match.hang?.w === ps[j]) continue;
            closestThem = Math.min(closestThem, Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z));
          }
        }
      }
      endMatch();
    }
    // (shoulder to shoulder is 0.56: give or take a frame's stride into
    // each other at a sprint; before, they stood right in one another)
    expect(closestYou).toBeGreaterThan(0.36);
    expect(closestThem).toBeGreaterThan(0.4);
  });

  it('a defender in your way gives ground, the lesser share: you lean on them, not through them', () => {
    const bot = startBotGame(0, 5);
    for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
    const w = match.opp[0];
    const [x, z] = toWorld(6, 0);
    Object.assign(bot.s, { x, z, y: floorAt(x, z).y });
    Object.assign(w, { x: x + 0.2, z, rx: x + 0.2, rz: z, ox: 0, oz: 0, hop: 0, fall: 0, react: Act.None });
    w.home[0] = x + 0.2;
    w.home[1] = z;
    // 0.2 m apart: 0.36 m too near; most of that (0.7) is yours
    const push = hoopsBody(bot.s.x, bot.s.z, 0)!;
    expect(push).not.toBeNull();
    expect(Math.hypot(push[0], push[1])).toBeCloseTo(0.252, 2);
    expect(push[0]).toBeLessThan(0);
    // up in the air (a jumper, a dunk) you're over them
    expect(hoopsBody(bot.s.x, bot.s.z, 0.6)).toBeNull();
    endMatch();
  });
});
