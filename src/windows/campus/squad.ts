/* squad — a game with up to three others: the connection to the match room
   (server/campus-online, Match), for any game that says what it has to in
   numbers (volleyNet.ts).

   It's duel.ts's, kept alive and picked up again the same way; but a place
   in it's given, and somebody leaving isn't the end of it. The first of
   those still here is the one who runs what's nobody's (the computer
   players, the score): if they go, it's the next. */

import { DuelLink, type DuelGame, type DuelOptions } from './duel';
import type { FromMatch, Seat } from './duelProtocol';

export type SquadGame = {
  /** who's here has changed (or it's another match): `here` by place, and which of them runs things */
  who: (here: boolean[], host: Seat, game: number) => void;
  /** something said by another of you, in the game's own numbers; `ago` (s) since they said it */
  hear: (d: number[], by: Seat, ago: number) => void;
  /** the connection's gone for good */
  lost: () => void;
  changed: () => void;
};

const PLACES = 4;

export class SquadLink extends DuelLink {
  /** yours, and how things stood last */
  me4: Seat = 0;
  here: boolean[] = [];
  game4 = -1;
  /** who's asked for another (you, that is); and whether any of the rest have */
  again = new Set<number>();
  wanted = false;
  /** each one's own time to the room and back (s), as they've said */
  private readonly far: number[] = [0.06, 0.06, 0.06, 0.06];
  private readonly squad: SquadGame;

  constructor(squad: SquadGame, options: DuelOptions = {}) {
    const none: DuelGame = { begin: () => {}, changed: () => squad.changed(), left: () => squad.lost() };
    super(none, options);
    this.squad = squad;
  }

  /** Into the match with this code, in this place */
  sit(code: string, seat: Seat) {
    this.here = [];
    this.game4 = -1;
    this.forget();
    this.me4 = seat;
    this.place = `&n=${PLACES}&as=${seat}`;
    this.join(code, seat === 0);
  }

  /** Whoever runs what's nobody's: the first who's here */
  get runs(): Seat {
    const i = this.here.indexOf(true);
    return (i < 0 ? this.me4 : i) as Seat;
  }
  /** Say something to the rest, in the game's numbers */
  tell(d: number[]) {
    // (with it, how long it takes from here to the room and back: ms)
    this.send({ t: 'g', d: [Math.round(this.rtt * 1000), ...d] });
  }
  /** How long it takes from a place's page to the room and back (s) */
  trip(seat: Seat): number {
    return seat === this.me4 ? this.rtt : this.far[seat];
  }
  private forget() {
    this.again.clear();
    this.wanted = false;
  }
  askAgain() {
    this.again.add(this.me4);
    this.send({ t: 'again' });
    this.squad.changed();
  }

  protected override hear(m: FromMatch) {
    switch (m.t) {
      case 'duel': {
        this.tries = 0;
        this.me4 = m.me;
        this.here = m.here;
        if (m.game !== this.game4) this.forget();
        this.game4 = m.game;
        this.set('on');
        this.squad.who(m.here, this.runs, m.game);
        this.squad.changed();
        return;
      }
      case 'g': {
        if (m.by === undefined || m.d.length < 2) return;
        this.far[m.by] = Math.min(1.5, Math.max(0, m.d[0] / 1000));
        this.squad.hear(m.d.slice(1), m.by, (this.far[m.by] + this.rtt) / 2);
        return;
      }
      case 'again':
        this.wanted = true;
        this.squad.changed();
        return;
      case 'full':
        super.hear(m);
        this.squad.lost();
        return;
      default:
    }
  }
}
