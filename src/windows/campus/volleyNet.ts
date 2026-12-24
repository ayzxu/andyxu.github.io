/* volleyNet — volleyball with whoever else is on campus (together.ts). Each
   of you plays the game that's always been here (volleyGame.ts), and it's
   yours to say what your own player does: where they are, and what their
   touches do to the ball. Everyone hears it a moment later and has it
   happen there too. Between touches the ball's flight can be worked out
   exactly, so it's the same on every page.

   What's nobody's (the computer's players, whether it's in or out, who's
   serving) is for one of you to run: the first in, and if they go, the next. */

import { playTogether, type Net, type TeamGame } from './together';
import { endVolley, hearVolley, startVolleyNet, subscribeVolley, volley, volleyMatch, volleyWho } from './volleyGame';

/** By slot, as it's seen from here: your side's always 0 and 1 */
const from = <T,>(n: Net, all: T[]) => (n.me < 2 ? all : [all[2], all[3], all[0], all[1]]);

export const volleyTogether: TeamGame = {
  start: (n, game) => startVolleyNet({ who: from(n, n.who), names: from(n, n.names), runs: n.runs, lag: n.lag, say: n.say }, n.me, game),
  changed: (n) => volleyWho(from(n, n.who), n.runs, from(n, n.names)),
  again: volleyMatch,
  hear: (d, _by, ago) => hearVolley(d, ago),
  on: () => volley.together,
  end: endVolley,
  won: () => (volley.phase === 'over' ? volley.winner === 'us' : null),
  subscribe: subscribeVolley,
};
const together = playTogether('volley', volleyTogether);
export const volleyAgain = together.again;
export const volleyAsked = together.asked;
