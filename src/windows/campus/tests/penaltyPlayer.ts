/* Somebody who's good at penalties, or not very: aims for the corners, lets the power go and taps
   it a bit off, and in goal sees which way it's going more often or less. For asking how hard it is. */
import { goals, goalWorld } from '../goal';
import { endPenalties, penalty, penaltyNow, startPenalties, stepPenalties, type PenaltyYou } from '../penalty';
import { sim } from '../sim';
import { mulberry, restoreRandom, seedRandom } from './seeded';
import type { Player } from './hoopsPlayer';

const none: PenaltyYou = { press: false, aimX: 0, aimY: 0 };

/** A shootout to its end. `habit`: always the same corner */
export function playPenalties(seed: number, who: Player, habit = false): { won: boolean; scored: number; taken: number; saved: number; faced: number } {
  seedRandom(seed);
  const r = mulberry(seed + 5);
  const off = () => (r() + r() - 1) * who.timing;
  const [x, z] = goalWorld(goals()[1], 0, 15);
  startPenalties(x, z);
  let kick = -1;
  let aim: [number, number] = [0, 1];
  let power = 0.8;
  let tap = 0;
  let sees = 0;
  let right = true;
  let flight = 0;
  let k = 0;
  while (penalty.phase !== 'over' && k++ < 60 * 60 * 8) {
    const dt = sim.rate / 60;
    const n = penalty.kicks.you.length + penalty.kicks.them.length;
    if (n !== kick) {
      kick = n;
      const side = habit ? 1 : r() < 0.5 ? -1 : 1;
      aim = r() < 0.25 + 0.6 * who.sense ? [side * (2.5 + r() * 0.5), r() < 0.6 ? 0.3 + r() * 0.3 : 1.6 + r() * 0.3] : [side * (0.8 + r() * 1.6), 0.4 + r()];
      power = 0.79 + off() * 1.4;
      tap = 0.05 + off() * 1.3;
      // (to see it, and to make your mind up which way that is)
      sees = (who.react + 0.08) * (0.85 + r() * 0.3);
      right = r() < 0.45 + 0.5 * who.sense;
      flight = 0;
    }
    let inp: PenaltyYou = none;
    if (penalty.phase === 'intro' || penalty.phase === 'walk' || penalty.phase === 'result' || penalty.replay) inp = k % 30 === 25 ? { ...none, press: true } : none;
    else if (penalty.turn === 'you') {
      if (penalty.phase === 'set') {
        penalty.aim.s = aim[0];
        penalty.aim.y = aim[1];
        inp = penalty.t > 0.5 && k % 12 === 0 ? { ...none, press: true } : none;
      } else if (penalty.phase === 'run') {
        const left = -penaltyNow().clock;
        inp = penalty.power === null ? { ...none, hold: penalty.meter < power } : { ...none, press: !penalty.tapped && left - dt <= tap };
      }
    } else if (penalty.phase === 'flight') {
      // (your eyes take as long as they take, however slowly it's shown)
      flight += 1 / 60;
      const shot = penaltyNow().shot;
      if (shot && flight > sees) {
        const way = (shot.s > penaltyNow().line ? -1 : 1) * (right ? 1 : -1);
        inp = { press: false, aimX: way, aimY: right ? (shot.y > 1.6 ? 1 : shot.y < 0.45 ? -1 : 0) : 0 };
      }
    }
    stepPenalties(dt, inp);
  }
  const { you, them } = penalty.kicks;
  const out = { won: penalty.winner === 'you', scored: you.filter((q) => q === 'goal').length, taken: you.length, saved: them.filter((q) => q === 'saved').length, faced: them.length };
  endPenalties();
  sim.rate = 1;
  restoreRandom();
  return out;
}
