/* Hard mode (hardMode.ts): the switch, and that it's what it says. Somebody
   good (hoopsPlayer.ts's GOOD) who walks it against the usual lot has a real game on their
   hands, and it's one they can win. A few matches of each: enough to see one turn into the other. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HARD_GAMES, beatHard, hardWins, isHard, readHard, setHard, type HardGame } from '../hardMode';
import { endMatch, match } from '../hoopsGame';
import { habit, keeperPlan, theirShot } from '../penalty';
import { replays } from '../replay';
import { GOOD, playHoops } from './hoopsPlayer';
import { playPenalties } from './penaltyPlayer';
import { playSpike } from './spikePlayer';
import { playTennis } from './tennisPlayer';
import { playVolley } from './volleyPlayer';
import { mulberry, restoreRandom, seedRandom } from './seeded';

beforeEach(() => {
  replays.on = false;
});
afterEach(() => {
  for (const g of HARD_GAMES) setHard(g, false);
  replays.on = true;
  restoreRandom();
});

describe('the switch', () => {
  it('is each game’s own, and kept; and counts the times it’s been beaten', () => {
    setHard('tennis', true);
    expect(isHard('tennis')).toBe(true);
    for (const g of HARD_GAMES) if (g !== 'tennis') expect(isHard(g)).toBe(false);
    const n = hardWins('spike');
    expect(beatHard('spike')).toBe(n === 0);
    expect(beatHard('spike')).toBe(false);
    expect(hardWins('spike')).toBe(n + 2);
  });
  it('makes sense of whatever’s been kept', () => {
    for (const raw of [null, '', '{', '[]', '7', '{"on":7,"won":"x"}', '{"on":{"tennis":"yes"},"won":{"tennis":-3,"chess":1e99}}']) {
      const r = readHard(raw);
      expect(typeof r).toBe('object');
    }
  });
});

/** How much of what's scored is yours, over a few games on one or the other */
function share(game: HardGame, hard: boolean, seeds: number[], play: (seed: number) => [number, number]): number {
  setHard(game, hard);
  let us = 0;
  let all = 0;
  for (const seed of seeds) {
    const [a, b] = play(seed);
    us += a;
    all += a + b;
  }
  return us / all;
}
/** Easy enough as it comes; hard, a match */
function isWhatItSays(game: HardGame, seeds: number[], play: (seed: number) => [number, number], [least, most]: [number, number] = [0.33, 0.62], gap = 0.1) {
  const usual = share(game, false, seeds, play);
  const hard = share(game, true, seeds, play);
  console.log(`hard ${game}: ${(usual * 100).toFixed(0)}% of the points as it comes, ${(hard * 100).toFixed(0)}% on hard`);
  expect(hard).toBeLessThan(usual - gap);
  expect(hard).toBeGreaterThan(least);
  expect(hard).toBeLessThan(most);
}

describe('is what it says', () => {
  it('basketball', () => {
    isWhatItSays('hoops', [2, 5, 9], (seed) => {
      const g = playHoops(seed, GOOD);
      expect(match.hard).toBe(isHard('hoops'));
      endMatch();
      return [g.us, g.them];
    });
  }, 60000);
  it('volleyball', () => {
    isWhatItSays('volley', [2, 5, 9], (seed) => {
      const g = playVolley(seed, true);
      expect(g.beat).toBe(isHard('volley') && g.us > g.them ? g.beat : null);
      return [g.us, g.them];
    });
  }, 60000);
  it('spikeball', () => {
    isWhatItSays('spike', [2, 5, 9], (seed) => {
      const g = playSpike(seed, GOOD);
      return [g.us, g.them];
    });
  }, 60000);
  it('tennis', () => {
    isWhatItSays('tennis', [2, 5, 9], (seed) => playTennis(seed, GOOD).pts as [number, number], [0.33, 0.6], 0);
  }, 60000);
  it('penalties', () => {
    const won = { usual: 0, hard: 0 };
    for (const [k, on] of [['usual', false], ['hard', true]] as const) {
      setHard('penalty', on);
      for (let seed = 1; seed <= 24; seed++) if (playPenalties(seed, GOOD).won) won[k]++;
    }
    expect(won.usual).toBeGreaterThan(20);
    expect(won.hard).toBeGreaterThan(5);
    expect(won.hard).toBeLessThan(18);
  }, 60000);
});

describe('the keeper, on hard', () => {
  it('has been watching: the same way again, or turn and turn about, and they’re ready for it; mixed up, they’re not', () => {
    expect(habit([], 1)).toBe(0);
    expect(habit([1, 1, 1, 1], 1)).toBeGreaterThan(0.2);
    expect(habit([1, 1, 1, 1], -1)).toBeLessThan(0);
    expect(habit([1, -1, 1, -1], 1)).toBeGreaterThan(0.05);
    expect(habit([1, -1, 1, -1], 1)).toBeGreaterThan(habit([1, -1, 1, -1], -1));
    expect(Math.abs(habit([1, 1, -1, -1], 1))).toBeLessThan(0.12);
    for (const way of [-1, 0, 1]) expect(habit([1, 0, -1, 1], way)).toBeLessThanOrEqual(0.36);
  });
  it('goes the right way more often, but never always', () => {
    seedRandom(4);
    const right = (pro: number[] | null) => {
      let n = 0;
      for (let k = 0; k < 600; k++) if (keeperPlan({ s: 2.8, y: 0.6, T: 0.45 }, 3, 0, pro).dive.way === 1) n++;
      return n / 600;
    };
    const [usual, mixed, same] = [right(null), right([1, -1, -1, 1]), right([1, 1, 1, 1])];
    expect(mixed).toBeGreaterThan(usual);
    expect(same).toBeGreaterThan(mixed + 0.1);
    expect(same).toBeLessThan(0.96);
  });
  it('and theirs go in the corners, harder, and hardly ever miss', () => {
    seedRandom(mulberry(1)() * 1000);
    const look = (pro: boolean) => {
      let off = 0;
      let out = 0;
      let T = 0;
      for (let k = 0; k < 500; k++) {
        const q = theirShot(3, 0, 0, 0, pro);
        if (Math.abs(q.s) > 3.66 || q.y > 2.44) off++;
        out += Math.abs(q.s);
        T += q.T;
      }
      return { off: off / 500, out: out / 500, T: T / 500 };
    };
    const [usual, pro] = [look(false), look(true)];
    expect(pro.off).toBeLessThan(usual.off);
    expect(pro.out).toBeGreaterThan(usual.out);
    expect(pro.T).toBeLessThan(usual.T);
  });
});
