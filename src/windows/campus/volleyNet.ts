/* volleyNet — volleyball with whoever else is on campus.

   Up to four of you, two a side, the computer's players in any place nobody
   has (gotNext.ts sends you here; two of you are across the net from each
   other). Each of you plays the game that's always been here
   (volleyGame.ts), and it's yours to say what your own player does: where
   they are, and what their touches do to the ball. Everyone hears it a
   moment later and has it happen there too. Between touches the ball's
   flight can be worked out exactly, so it's the same on every page.

   What's nobody's (the computer's players, whether it's in or out, who's
   serving) is for one of you to run: the first in, and if they go, the next. */

import { matchOver, neverMind, nextChanged, playedBy } from './gotNext';
import { getReady } from './friend';
import { SquadLink } from './squad';
import type { DuelOptions } from './duel';
import type { Seat } from './duelProtocol';
import { endVolley, hearVolley, startVolleyNet, subscribeVolley, volley, volleyMatch, volleyWho, type VolleyNet } from './volleyGame';

/** Which slot each place in the match is, as everyone knows them (0 and 1 one side, 2 and 3 the other) */
const SLOT = [0, 2, 1, 3];
/** How long to wait for the rest of you to get there before starting without them (s) */
const STRAGGLERS = 7;
/** How long you've all got to take in how it ended, before whoever's waiting is brought on (s) */
const TAKE_IT_IN = 7;

export type Together = ReturnType<typeof makeTogether>;

/** (made to order for the tests: each with a room, and a clock, of its own) */
export function makeTogether(o: { options?: DuelOptions; ready?: () => void; over?: (won: boolean) => void; out?: () => void; changed?: () => void; later?: (f: () => void, s: number) => () => void } = {}) {
  const later = o.later ?? ((f: () => void, s: number) => {
    const h = setTimeout(f, s * 1000);
    return () => clearTimeout(h);
  });
  let playing = false;
  let people = 2;
  let game = 0;
  let late: (() => void) | null = null;
  let ending: (() => void) | null = null;
  let hurried = false;

  const link: SquadLink = new SquadLink(
    {
      who: (here, runs, which) => {
        const mine = SLOT[link.me4];
        const who = [0, 1, 2, 3].map((i) => {
          const seat = SLOT.indexOf(mine < 2 ? i : (i + 2) % 4);
          return seat === link.me4 ? 'you' : here[seat] ? 'them' : 'cpu';
        }) as VolleyNet['who'];
        const run = runs === link.me4;
        if (!playing) {
          if (here.filter(Boolean).length < people && !hurried) {
            late ??= later(() => {
              late = null;
              hurried = true;
              if (link.status === 'on') begin(who, run, which);
            }, STRAGGLERS);
            return;
          }
          begin(who, run, which);
          return;
        }
        volleyWho(who, run);
        if (which !== game) {
          game = which;
          volleyMatch(which);
        }
      },
      hear: (d, _by, ago) => {
        if (playing) hearVolley(d, ago);
      },
      lost: () => leave(),
      changed: () => o.changed?.(),
    },
    o.options,
  );

  function begin(who: VolleyNet['who'], runs: boolean, which: number) {
    late?.();
    late = null;
    o.ready?.();
    game = which;
    // (whoever's here now: some may have come since this was asked for)
    startVolleyNet({ who, runs, lag: 0.08, say: (d) => link.tell(d) }, SLOT[link.me4], which);
    playing = volley.together;
    if (!playing) leave();
  }
  function leave() {
    late?.();
    ending?.();
    late = ending = null;
    link.leave();
    if (!playing) return;
    playing = false;
    if (volley.together) endVolley();
  }
  subscribeVolley(() => {
    if (!playing) return;
    if (!volley.together) {
      // (left the court, however: so you've left the match, and the line)
      playing = false;
      leave();
      o.out?.();
      return;
    }
    if (volley.phase !== 'over') {
      ending?.();
      ending = null;
    } else ending ??= later(() => o.over?.(volley.winner === 'us'), TAKE_IT_IN);
  });
  return {
    link,
    sit(code: string, seat: Seat, howMany: number) {
      leave();
      people = howMany;
      hurried = false;
      link.sit(code, seat);
    },
    leave,
    playing: () => playing,
  };
}

const together = makeTogether({ ready: getReady, over: matchOver, out: neverMind, changed: nextChanged });
playedBy('volley', { go: (code, seat, people) => together.sit(code, seat as Seat, people), off: together.leave });

/** Another? (when everyone's asked) */
export const volleyAgain = () => together.link.askAgain();
export const volleyAsked = () => together.link.again.has(together.link.me4);
