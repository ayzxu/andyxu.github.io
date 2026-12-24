/* What an opponent's page might say if it weren't one of ours: numbers that
   get past duelProtocol.ts (which only sees that they are numbers, and not
   too many), and mean nothing, or harm. For the games to be told, and to
   carry on (hoopsNet.test.ts, volleyNet.test.ts). */

import { cleanMove, MOST_NUMBERS } from '../duelProtocol';

const pick = <T,>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];
const PLACES = [0, 1, 2, 3, 0, 1, 2, 3, -1, 1.5, 7];

/** One message in the game's own numbers, the first of them one of `kinds`:
    often cut short, or about somebody who isn't there, or a very long way off */
export function anything(r: () => number, kinds: readonly number[]): number[] {
  const d = [pick(r, kinds)];
  for (let left = pick(r, [0, 1, 3, 6, 8, 14, 20, 30, 60]); left > 0; left--) {
    const near = r() * 20 - 10;
    d.push(r() < 0.35 ? pick(r, PLACES) : pick(r, [0, 1, 2, -1, 0.5, 5, 12, 15, 1e6, -1e6, near, near, near]));
  }
  // (as it'd come through the room: with their time to it in front, and off again)
  const said = cleanMove({ t: 'g', d: [40, ...d].slice(0, MOST_NUMBERS) });
  if (said?.t !== 'g') throw new Error('the room would have stopped that');
  return said.d.slice(1);
}
