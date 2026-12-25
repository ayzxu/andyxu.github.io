/* spikeNet — spikeball with whoever else is on campus (together.ts): two on
   two round the net (spikeballGame.ts), with up to four of you in it and
   the computer in any place nobody has. */

import { playTogether, type TeamGame } from './together';
import { endSpike, hearSpike, spike, spikeMatch, spikeWho, startSpikeNet, subscribeSpike } from './spikeballGame';

export const spikeTogether: TeamGame = {
  start: startSpikeNet,
  changed: spikeWho,
  again: spikeMatch,
  hear: hearSpike,
  on: () => spike.together,
  end: endSpike,
  won: () => (spike.phase === 'over' ? spike.winner === 'us' : null),
  subscribe: subscribeSpike,
};
const together = playTogether('spike', spikeTogether);
export const spikeAgain = together.again;
export const spikeAsked = together.asked;
