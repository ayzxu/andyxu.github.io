/* tennisNet — tennis with somebody else on campus (together.ts): the singles
   that's always been here (tennisGame.ts), with one of you at each end. If
   either goes, the computer has their place. */

import { tennisCourt } from './activities';
import { endTennis, hearTennis, startTennisNet, subscribeTennis, tennis, tennisMatch, tennisWho } from './tennisGame';
import { playTogether, type TeamGame } from './together';

export const tennisTogether: TeamGame = {
  start: (n, game) => {
    const c = tennisCourt();
    if (c) startTennisNet(c, n, game);
  },
  changed: tennisWho,
  again: tennisMatch,
  hear: (d, _by, ago) => hearTennis(d, ago),
  on: () => tennis.together,
  end: endTennis,
  won: () => (tennis.phase === 'over' ? tennis.winner === 'you' : null),
  subscribe: subscribeTennis,
};
const together = playTogether('tennis', tennisTogether);
export const tennisAgain = together.again;
export const tennisAsked = together.asked;
