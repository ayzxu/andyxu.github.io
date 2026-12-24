/* hoopsNet — basketball with whoever else is on campus (together.ts): the
   2-on-2 that's always been here (hoopsGame.ts), with up to four of you in
   it. */

import { hoopsCourt } from './activities';
import { endMatch, hearHoops, hoopsMatch, hoopsWho, match, startHoopsNet, subscribeMatch } from './hoopsGame';
import { playTogether, type TeamGame } from './together';
import { HOOPS } from './venues';

export const hoopsTogether: TeamGame = {
  start: (n, game) => {
    const c = hoopsCourt();
    const h = HOOPS.find((o) => o.court === c && o.side === 1);
    if (h) startHoopsNet(h, n, game);
  },
  changed: hoopsWho,
  again: hoopsMatch,
  hear: hearHoops,
  on: () => match.together,
  end: endMatch,
  won: () => (match.phase === 'over' ? match.winner === 'us' : null),
  subscribe: subscribeMatch,
};
const together = playTogether('hoops', hoopsTogether);
export const hoopsAgain = together.again;
export const hoopsAsked = together.asked;
