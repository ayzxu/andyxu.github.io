/* A machine set to reduced motion ("Reduce motion", "Show animations: off")
   gets a calmer camera and a still sky, and the same game. On one, your feet
   on the volleyball court were given no time to step in: both stayed where
   they were as you went, then were brought up under you together, over and
   over; and none of the games ever showed a play again, with nothing to say
   why. Nobody saw it for as long as nobody looked with that on. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endMatch, match } from '../hoopsGame';
import { noReplays, replays } from '../replay';
import { sim } from '../sim';
import { makeFeet, stepFeet, type Stand } from '../footwork';
import { DT, restoreRandom, startBotGame, stepBot } from './hoopsBot';

const source = (name: string) => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');

beforeEach(() => {
  // (whatever's asked of it, the answer's yes: reduced motion and all)
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  endMatch();
  sim.rate = 1;
  replays.on = true;
  vi.unstubAllGlobals();
});
afterAll(restoreRandom);

describe('reduced motion', () => {
  it('your legs have the same time to move in as the rest of you', () => {
    const scene = source('CampusScene.tsx');
    const call = scene.match(/\byourLegsTo\(rig,[^\n]*/)?.[0] ?? '';
    expect(call).toContain(' dt,');
    expect(call).not.toMatch(/still|reducedMotion/);
    // (the one thing on you it does hold: swaying about in the Ferris wheel's car)
    const held = scene.split('\n').filter((l) => /still \? 0 : dt/.test(l));
    expect(held.map((l) => l.trim().split('(')[0])).toEqual(['poseAloft']);
  });

  it('(what it looked like: with no time to step in, the two feet go together)', () => {
    const apart = (dt: number) => {
      const f = makeFeet();
      const b: Stand = { x: 0, z: 0, yaw: 0, size: 1, half: 0.15, air: false };
      let most = 0;
      for (let k = 0; k < 60; k++) {
        b.z += 5.5 / 60;
        stepFeet(f, b, dt);
        if (k > 20) most = Math.max(most, Math.abs(f.sz[0] - f.sz[1]));
      }
      return most;
    };
    expect(apart(0)).toBeLessThan(0.05);
    expect(apart(1 / 60)).toBeGreaterThan(0.5);
  });

  /** A game till a few baskets worth seeing again have gone in: how many were */
  function shown(): number {
    let n = 0;
    let was = false;
    for (let seed = 1; seed <= 2; seed++) {
      const bot = startBotGame(seed, 40 + seed);
      for (let t = 0; t < 45 && match.phase !== 'over'; t += DT) {
        stepBot(bot);
        if (match.replay && !was) n++;
        was = match.replay;
      }
      endMatch();
    }
    return n;
  }

  it('plays are still shown again; it is the setting that turns them off', () => {
    expect(noReplays()).toBe(false);
    expect(shown()).toBeGreaterThan(2);
    replays.on = false;
    expect(shown()).toBe(0);
  });

  it('and they are on to start with, whatever the machine is set to, and kept as you leave them', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    vi.resetModules();
    const first = await import('../graphics');
    expect(first.getCampusGraphics().replays).toBe(true);
    // (the camera's the part that's calmed)
    expect(first.getCampusGraphics().bobbing).toBe(false);
    first.setCampusGraphics({ replays: false });
    vi.resetModules();
    const again = await import('../graphics');
    expect(again.getCampusGraphics().replays).toBe(false);
  });
});
