/* A game between two to four people (duelProtocol.ts): one of these for each
   match's code, that the campus's room makes up (index.ts) and tells it to
   expect people by. Nobody's let in by any other.

   It gives them their places, passes what each says on to the others, and
   keeps the only thing that has to outlast a dropped connection: which match
   it is and how each kick ended (the keeper says). Someone who drops out has
   GRACE seconds to come back to their place, by the token their page made up
   for this visit; leaving on purpose gives it up at once. The sockets
   hibernate, and the pings are answered without waking it, so two people
   thinking about it cost next to nothing.

   Kept: their tokens and the tally, till they've both gone. No names, no
   addresses. */

import { DurableObject } from 'cloudflare:workers';
import {
  DUEL_RATE,
  GRACE,
  MAX_DUEL,
  MOST_KICKS,
  PING,
  PING_LOST,
  PONG,
  isSeat,
  isToken,
  kicking,
  letterOf,
  readFromPlayer,
  type FromMatch,
  type Seat,
} from '../../../src/windows/campus/duelProtocol';

type Duel = {
  /** as many as there are places */
  tokens: string[];
  /** when each dropped out (ms; 0: they haven't) */
  gone: number[];
  game: number;
  kicks: [string, string];
  again: boolean[];
  /** how long it's kept for whoever's been sent to it, with nobody here (ms: when till) */
  until: number;
};
const fresh = (places = 2): Duel => ({ tokens: Array<string>(places).fill(''), gone: Array<number>(places).fill(0), game: 0, kicks: ['', ''], again: Array<boolean>(places).fill(false), until: 0 });

/** What each socket carries through hibernation */
type Player = { seat: Seat; since: number; win: number; n: number; strikes: number };

/** Close codes: full, too chatty, gone quiet, and here again from somewhere else (as index.ts's) */
const FULL = 4001;
const CHATTY = 4002;
const QUIET = 4003;
const ELSEWHERE = 4005;
const STRIKES = 5;
/** how often it looks in on them (ms) */
const LOOK_IN = 30_000;
/** how long they've got to get here, once they've been sent (ms) */
const EXPECTED = 30_000;

export class Match extends DurableObject {
  private duel: Duel = fresh();

  constructor(ctx: DurableObjectState, env: object) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    void ctx.blockConcurrencyWhile(async () => {
      this.duel = (await ctx.storage.get<Duel>('duel')) ?? fresh();
    });
  }

  private keep() {
    return this.ctx.storage.put('duel', this.duel);
  }

  /** The campus's room is about to send people here, to a match with this many places (unless their game says otherwise) */
  async expect(places: number) {
    if (this.duel.tokens.some(Boolean)) throw new Error('there’s a match on here');
    this.duel = { ...fresh(places), until: Date.now() + EXPECTED };
    await this.keep();
    await this.ctx.storage.setAlarm(this.duel.until);
  }

  async fetch(request: Request): Promise<Response> {
    const q = new URL(request.url).searchParams;
    const token = q.get('me');
    // (which place they've been given; else the first that's free)
    const given = q.has('as') ? Number(q.get('as')) : -1;
    if (!isToken(token)) return new Response('Bad request\n', { status: 400 });
    const { until } = this.duel;
    if (!this.duel.tokens.some(Boolean)) {
      if (!(until > Date.now())) return new Response('Not found\n', { status: 404 });
      // (how many places there are is the game's to say, whoever's first here: singles is
      // played in a match for four, so that it's told who's here as any other game is)
      const n = Number(q.get('n'));
      if ((n === 2 || n === 3 || n === 4) && n !== this.duel.tokens.length) this.duel = { ...fresh(n), until };
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const d = this.duel;
    let seat = d.tokens.indexOf(token);
    if (seat < 0) seat = isSeat(given) ? (d.tokens[given] === '' ? given : -1) : d.tokens.indexOf('');
    if (seat < 0) {
      server.send(JSON.stringify({ t: 'full' } satisfies FromMatch));
      server.close(FULL, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }
    // (back again before the old connection was missed, or in another tab: this one's it now)
    for (const [ws, p] of this.players())
      if (p.seat === seat) {
        ws.serializeAttachment(null);
        ws.close(ELSEWHERE, 'here again');
      }
    d.tokens[seat] = token;
    d.gone[seat] = 0;
    server.serializeAttachment({ seat: seat as Seat, since: Date.now(), win: 0, n: 0, strikes: 0 } satisfies Player);
    await this.keep();
    this.state();
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + LOOK_IN);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const p = ws.deserializeAttachment() as Player | null;
    if (!p) return;
    const now = Math.floor(Date.now() / 1000);
    if (now !== p.win) {
      p.win = now;
      p.n = 0;
    }
    p.n++;
    if (p.n > DUEL_RATE) {
      if (p.n === DUEL_RATE + 1) p.strikes++;
      ws.serializeAttachment(p);
      if (p.strikes >= STRIKES) await this.drop(ws, CHATTY, 'too many messages');
      return;
    }
    ws.serializeAttachment(p);
    if (typeof message !== 'string') return this.drop(ws, 1003, 'text only');
    if (message.length > MAX_DUEL) return this.drop(ws, 1009, 'too long');
    const m = readFromPlayer(message);
    if (!m) return this.drop(ws, 1003, 'not a move');
    const d = this.duel;
    const taken = d.kicks[0].length + d.kicks[1].length;
    if (m.t === 'bye') {
      ws.serializeAttachment(null);
      await this.free(p.seat);
      ws.close(1000, 'bye');
      return;
    }
    if (m.t === 'res') {
      // (only from whoever's in goal, about the kick that's being taken)
      const taker = kicking(d.game, taken);
      if (p.seat === taker || m.k !== taken || d.kicks[taker].length >= MOST_KICKS) return;
      d.kicks[taker] += letterOf(m.v);
      await this.keep();
    } else if (m.t === 'again') {
      d.again[p.seat] = true;
      if (d.tokens.every((x, i) => !x || d.again[i])) {
        d.game++;
        d.kicks = ['', ''];
        d.again.fill(false);
        await this.keep();
        this.state();
        return;
      }
      await this.keep();
    }
    this.tell(JSON.stringify(m.t === 'g' ? { ...m, by: p.seat } : m), p.seat);
  }

  async webSocketClose(ws: WebSocket, code: number) {
    await this.lost(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.lost(ws);
  }

  /** Look in: those who've gone quiet are let go, and those who dropped out too long ago lose their place */
  async alarm() {
    const now = Date.now();
    for (const [ws, p] of this.players()) {
      const heard = Math.max(p.since, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0, p.win * 1000);
      if (now - heard > PING_LOST * 1000) await this.drop(ws, QUIET, 'gone quiet');
    }
    const d = this.duel;
    let next = LOOK_IN;
    for (let i = 0; i < d.tokens.length; i++) {
      const seat = i as Seat;
      if (!d.gone[seat]) continue;
      const left = d.gone[seat] + GRACE * 1000 - now;
      if (left <= 50) await this.free(seat);
      else next = Math.min(next, left);
    }
    if (d.tokens.some(Boolean)) return this.ctx.storage.setAlarm(now + next);
    if (d.until > now) return this.ctx.storage.setAlarm(d.until);
    this.duel = fresh();
    await this.ctx.storage.deleteAll();
  }

  /** Close one from our side */
  private async drop(ws: WebSocket, code: number, reason: string) {
    await this.lost(ws);
    try {
      ws.close(code, reason);
    } catch {
      /* already closing */
    }
  }

  /** A connection's gone: their place is kept a while */
  private async lost(ws: WebSocket) {
    const p = ws.deserializeAttachment() as Player | null;
    if (!p) return;
    ws.serializeAttachment(null);
    this.duel.gone[p.seat] = Date.now();
    await this.keep();
    if (this.duel.tokens.length === 2) this.tell(JSON.stringify({ t: 'away' } satisfies FromMatch), p.seat);
    else this.state();
    await this.ctx.storage.setAlarm(Date.now() + GRACE * 1000);
  }

  /** Their place given up. Of two, whoever has it next it's a new match; of more, the rest play on */
  private async free(seat: Seat) {
    const d = this.duel;
    d.tokens[seat] = '';
    d.gone[seat] = 0;
    d.again[seat] = false;
    if (d.tokens.length === 2) Object.assign(d, { game: 0, kicks: ['', ''], again: [false, false] });
    await this.keep();
    if (d.tokens.length === 2) this.tell(JSON.stringify({ t: 'left' } satisfies FromMatch), seat);
    else this.state();
  }

  private players(): [WebSocket, Player][] {
    const out: [WebSocket, Player][] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const p = ws.deserializeAttachment() as Player | null;
      if (p && ws.readyState === 1) out.push([ws, p]);
    }
    return out;
  }

  /** Tell each how things stand */
  private state() {
    const all = this.players();
    const here = this.duel.tokens.map((_, i) => all.some(([, p]) => p.seat === i));
    const { game, kicks } = this.duel;
    for (const [ws, p] of all) this.send(ws, JSON.stringify({ t: 'duel', me: p.seat, here, game, kicks } satisfies FromMatch));
  }

  /** Tell everyone but `from` */
  private tell(text: string, from: Seat) {
    for (const [ws, p] of this.players()) if (p.seat !== from) this.send(ws, text);
  }

  private send(ws: WebSocket, text: string) {
    try {
      ws.send(text);
    } catch {
      /* closing */
    }
  }
}
