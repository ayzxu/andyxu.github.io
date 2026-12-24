/* duel — a penalty shootout against a friend: the connection to the match
   room (server/campus-online, Match), and what's been heard from them.

   One of you makes a code and sends it (a link that opens the campus and
   joins); whoever opens it is the other. penalty.ts plays it, with `Rival`
   where the computer would be: it says what you do (`say`), and reads what
   they've done from `got`, each about the kick it says it is. Here that's
   carried: joined, kept alive, tried again when it drops (your place is
   kept a while), and timed, so the game knows how far away they are.

   Nothing's sent till you ask someone to play, or follow their link; and
   then only what duelProtocol.ts has. */

import {
  CODE_LENGTH,
  CODE_LETTERS,
  GRACE,
  PING,
  PING_EVERY,
  PONG,
  isCode,
  readFromMatch,
  type FromMatch,
  type Move,
  type Seat,
} from './duelProtocol';
import { ONLINE_URL } from './online';

export type Heard<T extends Move['t']> = Extract<Move, { t: T }>;

/** The friend, as the game sees them */
export type Rival = {
  /** which of the two you are, which match this is, and each one's kicks so far ('gsm…', the room's word) */
  me: Seat;
  game: number;
  kicks: [string, string];
  /** they're connected */
  here: boolean;
  /** the last kick they've said they're set for (−1: none yet) */
  ready: number;
  /** from you to them and back (s) */
  lag: number;
  /** they've asked for another */
  again: boolean;
  /** the last of each heard, and how long ago (s: the game counts it) */
  got: { line: Heard<'line'> | null; run: Heard<'run'> | null; ran: number; kick: Heard<'kick'> | null; dive: Heard<'dive'> | null; by: Heard<'by'> | null; res: Heard<'res'> | null; yay: Heard<'yay'> | null };
  say: (m: Move) => void;
  /** your own time to the room and back (ms), for them */
  ping: () => number;
};

export const makeRival = (say: (m: Move) => void, ping: () => number = () => 0): Rival => ({
  me: 0,
  game: 0,
  kicks: ['', ''],
  here: false,
  ready: -1,
  lag: 0.1,
  again: false,
  got: { line: null, run: null, ran: 0, kick: null, dive: null, by: null, res: null, yay: null },
  say,
  ping,
});

/** What they've just said, kept */
export function hear(r: Rival, m: Move) {
  switch (m.t) {
    case 'ready':
      r.ready = Math.max(r.ready, m.k);
      // (their half of the way, and yours)
      r.lag = Math.min(1.2, (m.r + r.ping()) / 1000);
      break;
    case 'again':
      r.again = true;
      break;
    case 'run':
      r.got.run = m;
      r.got.ran = 0;
      break;
    case 'line':
    case 'kick':
    case 'dive':
    case 'by':
    case 'res':
    case 'yay':
      Object.assign(r.got, { [m.t]: m });
      break;
  }
}
/** Nothing heard yet: a new match, or picking one up again */
export function forgetMoves(r: Rival) {
  r.ready = -1;
  r.again = false;
  Object.assign(r.got, { line: null, run: null, ran: 0, kick: null, dive: null, by: null, res: null, yay: null });
}

/** A new code, for a link nobody'll guess */
export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  // (32 letters: no letter's likelier than another)
  return Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
}
/** The link that joins it */
export const inviteLink = (code: string) => `${window.location.origin}${import.meta.env.BASE_URL}cmu/?shootout=${code}`;
/** The code in a link's query, if there's one (however it's been typed) */
export function invitedTo(q: URLSearchParams): string | null {
  const code = (q.get('shootout') ?? '').trim().toUpperCase();
  return isCode(code) ? code : null;
}

/** 'off' · 'calling' the room · 'waiting' for them · 'on' · 'away': one of you has dropped out, for now · 'left' · 'full': two in there already · 'lost': the room can't be reached */
export type DuelStatus = 'off' | 'calling' | 'waiting' | 'on' | 'away' | 'left' | 'full' | 'lost';

type Socketish = {
  readyState: number;
  send(data: string): void;
  close(code?: number): void;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: unknown) => void) | null;
  onerror: ((e: unknown) => void) | null;
};
export type DuelOptions = {
  /** who you were before a reload */
  me?: string;
  url?: string;
  now?: () => number;
  open?: (url: string) => Socketish;
  every?: (f: () => void, seconds: number) => () => void;
  later?: (f: () => void, seconds: number) => () => void;
};
/** The game's end of it: both here, and how things stand; and they've gone for good */
export type DuelGame = { begin: (r: Rival) => void; changed: () => void; left: () => void };

/** The room's word for it: here again, from somewhere else (match.ts) */
const ELSEWHERE = 4005;
/** Waits between tries at the room (s): all of them within the time your place is kept */
const TRIES = [0.4, 1, 2, 3, 4, 5, 5];

export class DuelLink {
  status: DuelStatus = 'off';
  code = '';
  /** you made the code (the one who's waiting), rather than followed it */
  host = false;
  readonly rival: Rival;

  private ws: Socketish | null = null;
  private tries = 0;
  private stops: (() => void)[] = [];
  private pinged = -1;
  /** there and back to the room (s) */
  private rtt = 0.06;
  /** who you are to the room, this visit */
  readonly me: string;
  private readonly o: Required<Omit<DuelOptions, 'me'>>;
  private readonly game: DuelGame;

  constructor(game: DuelGame, options: DuelOptions = {}) {
    this.game = game;
    this.o = {
      url: ONLINE_URL,
      now: () => performance.now() / 1000,
      open: (u) => new WebSocket(u) as unknown as Socketish,
      every: (f, s) => {
        const h = setInterval(f, s * 1000);
        return () => clearInterval(h);
      },
      later: (f, s) => {
        const h = setTimeout(f, s * 1000);
        return () => clearTimeout(h);
      },
      ...options,
    };
    this.me = options.me ?? Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('');
    this.rival = makeRival(
      (m) => this.send(m),
      () => Math.round(this.rtt * 1000),
    );
  }

  /** Into the room with this code (making it, if you're the first) */
  join(code: string, host: boolean) {
    this.leave();
    this.code = code;
    this.host = host;
    this.tries = 0;
    forgetMoves(this.rival);
    this.rival.here = false;
    this.connect();
  }

  /** Out of it, for good: they're told */
  leave() {
    if (this.status === 'off') return;
    this.send({ t: 'bye' });
    this.set('off');
    this.close();
    this.code = '';
    this.rival.here = false;
  }

  private set(s: DuelStatus) {
    if (this.status === s) return;
    this.status = s;
    this.game.changed();
  }

  private send(m: Move) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  private close() {
    for (const f of this.stops.splice(0)) f();
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close(1000);
    } catch {
      /* already closed */
    }
  }

  private connect() {
    this.close();
    if (this.status !== 'away') this.set('calling');
    let ws: Socketish;
    try {
      ws = this.o.open(`${this.o.url.replace(/\/+$/, '').replace(/^http(s?):\/\//, 'ws$1://')}/match/${this.code}?me=${this.me}`);
    } catch {
      this.dropped();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.ping();
      this.stops.push(this.o.every(() => this.ping(), PING_EVERY));
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws || typeof e.data !== 'string') return;
      if (e.data === PONG) {
        if (this.pinged >= 0) this.rtt += (Math.min(1.5, this.o.now() - this.pinged) - this.rtt) * 0.5;
        this.pinged = -1;
        return;
      }
      const m = readFromMatch(e.data);
      if (m) this.hear(m);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      // (your place has been taken up from another tab: leave it to that one)
      if ((e as { code?: number } | null)?.code === ELSEWHERE) this.tries = TRIES.length;
      this.dropped();
    };
    ws.onerror = () => {};
  }

  private ping() {
    const ws = this.ws;
    if (ws?.readyState !== 1) return;
    // (the last one never answered: it's gone, whatever it says)
    if (this.pinged >= 0 && this.o.now() - this.pinged > 2 * PING_EVERY) {
      this.dropped();
      return;
    }
    if (this.pinged < 0) this.pinged = this.o.now();
    ws.send(PING);
  }

  /** The connection's gone: try again while your place is kept */
  private dropped() {
    this.close();
    this.pinged = -1;
    this.rival.here = false;
    if (this.status === 'off' || this.status === 'full' || this.status === 'left') return;
    if (this.tries >= TRIES.length) {
      const playing = this.status === 'away';
      this.set('lost');
      if (playing) this.game.left();
      return;
    }
    if (this.status === 'on') this.set('away');
    this.stops.push(this.o.later(() => this.connect(), TRIES[this.tries++]));
  }

  private hear(m: FromMatch) {
    const r = this.rival;
    switch (m.t) {
      case 'duel': {
        this.tries = 0;
        const them = m.here[1 - m.me];
        const back = r.here !== them || r.game !== m.game || r.me !== m.me;
        r.me = m.me;
        r.game = m.game;
        r.kicks = m.kicks;
        r.here = them;
        if (them) {
          // (both here: on with it, or from where it was)
          if (back) forgetMoves(r);
          this.set('on');
          this.game.begin(r);
        } else this.set(this.status === 'away' ? 'away' : 'waiting');
        this.game.changed();
        return;
      }
      case 'away':
        r.here = false;
        this.set('away');
        return;
      case 'left':
        r.here = false;
        this.set('left');
        this.game.left();
        return;
      case 'full':
        this.set('full');
        this.close();
        return;
      default:
        hear(r, m);
        if (m.t === 'again' || m.t === 'ready') this.game.changed();
    }
  }
}
/** (your place is kept this long; the tries are over well before) */
export const TRIED_FOR = TRIES.reduce((a, b) => a + b, 0);
export const KEPT_FOR = GRACE;
