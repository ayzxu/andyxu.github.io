/* together — a game on a court with whoever else is on campus: up to four
   of you, two a side, the computer's players in any place nobody has.

   gotNext.ts sends you to a match; this gets you all to it (squad.ts), says
   who has which place, starts the game once you're there, and sees the
   winner stay on. How it's played between pages is the game's own
   (volleyGame.ts, hoopsGame.ts): each says what its own player does, and
   one of you runs what's nobody's. */

import { getReady } from './friend';
import { matchOn, matchOver, neverMind, nextChanged, playedBy } from './gotNext';
import { SquadLink } from './squad';
import type { DuelOptions } from './duel';
import type { Court } from './onlineProtocol';
import type { Seat } from './duelProtocol';

export type Whose = 'you' | 'them' | 'cpu';
/** A game with others in it. Places are as every page has them: 0 and 1 one side, 2 and 3 the other */
export type Net = {
  /** who has each place */
  who: Whose[];
  /** yours; and whose page runs what's nobody's (the computer's players, the score), and whether that's this one */
  me: number;
  host: number;
  runs: boolean;
  /** as long as it takes to hear from them, about (s) */
  lag: number;
  /** and how long it takes from the page that plays for a place to the room, and back (s) */
  trip: (place: number) => number;
  /** what they're called, by place ('': nobody, so the computer) */
  names: string[];
  /** the same on every page of this match, for what has to be */
  seed: number;
  say: (d: number[]) => void;
};

/** A game that can be played so */
export type TeamGame = {
  start: (net: Net, game: number) => void;
  /** somebody's come or gone (`net` has been changed to say so) */
  changed: (net: Net) => void;
  /** another match, between the same of you */
  again: (game: number) => void;
  /** something another place's page has said, `ago` (s) since */
  hear: (d: number[], by: number, ago: number) => void;
  /** you're in it; stop; and whether you've won (null: it's not over) */
  on: () => boolean;
  end: () => void;
  won: () => boolean | null;
  subscribe: (f: () => void) => void;
};

/** Which place each seat in the match has: two of you are on opposite sides */
export const PLACE = [0, 2, 1, 3];
/** How long to wait for the rest of you to get there before starting without them (s) */
const STRAGGLERS = 7;
/** How long you've all got to take in how it ended, before whoever's waiting is brought on (s) */
const TAKE_IT_IN = 7;

type Options = {
  options?: DuelOptions;
  ready?: () => void;
  over?: (won: boolean) => void;
  /** it was over, and you're having another */
  on?: () => void;
  out?: () => void;
  changed?: () => void;
  later?: (f: () => void, s: number) => () => void;
};
/** (made to order for the tests: each with a room, and a clock, of its own) */
export function makeTogether(game: TeamGame, o: Options = {}) {
  const later =
    o.later ??
    ((f: () => void, s: number) => {
      const h = setTimeout(f, s * 1000);
      return () => clearTimeout(h);
    });
  let net: Net | null = null;
  let people = 2;
  let names: string[] = [];
  let which = 0;
  let late: (() => void) | null = null;
  let ending: (() => void) | null = null;
  let told = false;
  let hurried = false;

  const link: SquadLink = new SquadLink(
    {
      who: (here, _runs, n) => {
        if (net) {
          tell(net);
          game.changed(net);
          if (n !== which) game.again((which = n));
        } else if (here.filter(Boolean).length >= people || hurried) begin(n);
        else
          late ??= later(() => {
            late = null;
            hurried = true;
            if (link.status === 'on') begin(link.game4);
          }, STRAGGLERS);
      },
      hear: (d, by, ago) => {
        if (net) game.hear(d, PLACE[by], ago);
      },
      // (out of the line with it: the room would have you playing till you said otherwise)
      lost: () => {
        leave();
        o.out?.();
      },
      changed: () => o.changed?.(),
    },
    o.options,
  );

  /** Who's who, now */
  function tell(n: Net) {
    n.me = PLACE[link.me4];
    n.host = PLACE[link.runs];
    n.runs = n.host === n.me;
    n.who = [0, 1, 2, 3].map((place) => {
      const seat = PLACE.indexOf(place);
      return seat === link.me4 ? 'you' : link.here[seat] ? 'them' : 'cpu';
    });
    n.names = n.who.map((w, place) => (w === 'cpu' ? '' : (names[PLACE.indexOf(place)] ?? 'Ghost')));
  }
  function begin(n: number) {
    late?.();
    late = null;
    o.ready?.();
    which = n;
    const seed = [...link.code].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
    const made: Net = { who: [], me: 0, host: 0, runs: false, lag: 0.08, trip: (place) => link.trip(link.here[PLACE.indexOf(place)] ? (PLACE.indexOf(place) as Seat) : link.runs), names: [], seed, say: (d) => link.tell(d) };
    tell(made);
    game.start(made, n);
    if (game.on()) net = made;
    else leave();
  }
  function leave() {
    late?.();
    ending?.();
    late = ending = null;
    told = false;
    link.leave();
    if (!net) return;
    net = null;
    if (game.on()) game.end();
  }
  game.subscribe(() => {
    if (!net) return;
    if (!game.on()) {
      // (left the court, however: so you've left the match, and the line)
      net = null;
      leave();
      o.out?.();
      return;
    }
    if (game.won() === null) {
      ending?.();
      ending = null;
      if (told) o.on?.();
      told = false;
    } else
      ending ??= later(() => {
        told = true;
        o.over?.(game.won() === true);
      }, TAKE_IT_IN);
  });
  return {
    link,
    sit(code: string, seat: Seat, howMany: number, called: string[] = []) {
      leave();
      people = howMany;
      names = called;
      hurried = false;
      link.sit(code, seat);
    },
    leave,
    playing: () => !!net,
    /** Another? (when everyone's asked) */
    again: () => link.askAgain(),
    asked: () => link.again.has(link.me4),
  };
}
export type Together = ReturnType<typeof makeTogether>;

/** This court's game is played so */
export function playTogether(court: Court, game: TeamGame, patient = false): Together {
  const t = makeTogether(game, { ready: getReady, over: matchOver, on: matchOn, out: neverMind, changed: nextChanged });
  playedBy(court, { go: (code, seat, people, names) => t.sit(code, seat as Seat, people, names), off: t.leave, patient });
  return t;
}
