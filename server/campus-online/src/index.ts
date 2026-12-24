/* The room behind online play on the andyxu.dev campus.

   A Worker that sends each visitor's WebSocket to one of a few rooms, and
   the rooms themselves: Durable Objects that pass on to everyone else in the
   room how each visitor's drawn, and what they say in the chat. The sockets
   hibernate between messages, so an empty or quiet room costs nothing.

   What's kept: nothing beyond each open socket's id, look, latest pose and
   outfit, and a salted hash of its address (to let only so many in from one
   address), gone when it closes. No addresses, no logs, and nothing that's said: it's
   passed on (tidy.ts) and forgotten. What's accepted: what's in
   onlineProtocol.ts, checked and clamped, at a capped rate; anything else
   closes the socket, as does going quiet for IDLE_SECONDS (AWAY_SECONDS, if
   it's said nobody's looking at the page). */

import { DurableObject } from 'cloudflare:workers';
import {
  AWAY_SECONDS,
  CHAT_BURST,
  CHAT_EVERY,
  COURTS,
  IDLE_CLOSE,
  IDLE_SECONDS,
  LOOKS,
  MAX_MESSAGE,
  MAX_RATE,
  PLACES,
  ROOM_SIZE,
  ROOMS,
  VERSION,
  readFromVisitor,
  type Line,
  type Wear,
} from '../../../src/windows/campus/onlineProtocol';
import { CODE_LENGTH, CODE_LETTERS, isCode } from '../../../src/windows/campus/duelProtocol';
import type { Match } from './match';
import { tidy } from './tidy';

export { Match } from './match';

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  /** two people's penalty shootouts (match.ts), one for each invitation */
  MATCHES: DurableObjectNamespace<Match>;
  /** comma-separated pages allowed to connect */
  ALLOWED_ORIGINS: string;
}

/** What each socket carries through hibernation */
type Visitor = {
  id: number;
  look: number;
  /** they've said something that makes sense, so everyone's been told of them */
  met: boolean;
  /** a page from before any said which version they were, speaking as they did then: let be, but nobody's told of it, nor it of anybody */
  past: boolean;
  /** how they are (pose.ts: not opened here), and what they've got on */
  p: string | null;
  w: Wear | null;
  /** nobody's looking at their page: they're stood where they were */
  away: boolean;
  /** the second this rate window began, and messages in it */
  win: number;
  n: number;
  /** windows in which they went over the rate, less those since in which they didn't */
  strikes: number;
  /** when last heard from, ms */
  last: number;
  /** a salted hash of their address, or '' when not known */
  ip: string;
  /** the court they're in line for, or playing at (−1: neither), and since when (ms: first come, first on) */
  court: number;
  at: number;
  /** the match they've been given ('': still waiting), and how it went (0: it's on, 1: lost, 2: won) */
  match: string;
  over: 0 | 1 | 2;
  /** how much more they can say straight off, and as of when (ms) */
  talk: number;
  talkAt: number;
};

/** Sent past the rate this many times, near enough in a row, a visitor is let go (a poor connection holds a second or two's up and lets it all through at once, now and then) */
const STRIKES = 5;
/** WebSocket close codes: room full, too chatty, too many from one address
    (idle is IDLE_CLOSE, shared with the page); and the standard ones for a
    message that isn't text or makes no sense, and for one too long */
const FULL = 4001;
const CHATTY = 4002;
const CROWDED = 4004;
const OLD = 4005;
const UNSUPPORTED = 1003;
const TOO_BIG = 1009;
/** sockets let in from one address, per room (a house, or a hall of residence, has only the one between them: too few, and friends are put in different rooms) */
const PER_IP = 8;
/** the header the Worker passes each visitor's address hash in */
const IP_HEADER = 'X-Campus-Visitor';
const IDLE_MS = IDLE_SECONDS * 1000;

/** A salted hash of an address, so the room never holds the address itself */
async function hashIp(ip: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`campus-online:${ip}`));
  return [...new Uint8Array(d, 0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** How a page said where it was, before poses (version 1): a line of numbers */
function wasOurs(text: string): boolean {
  return /^\{"s":\[[-\d.,e]+\]\}$/.test(text);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response('campus-online\n', { headers: { 'content-type': 'text/plain' } });
    }
    // only the plain numbers: /room/00 is not a fifth room
    const m = /^\/room\/(0|[1-9]\d{0,2})$/.exec(url.pathname);
    const n = m ? Number(m[1]) : NaN;
    // (or an invitation's code: /match/ABC234)
    const code = url.pathname.startsWith('/match/') ? url.pathname.slice(7) : '';
    if (!(n >= 0 && n < ROOMS) && !isCode(code)) return new Response('Not found\n', { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket\n', { status: 426 });
    }
    const origin = request.headers.get('Origin') ?? '';
    const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
    if (!allowed.includes(origin)) return new Response('Forbidden\n', { status: 403 });
    if (code) return env.MATCHES.get(env.MATCHES.idFromName(code)).fetch(request);
    const room = env.ROOMS.get(env.ROOMS.idFromName(`campus-${n}`));
    // the room hears a hash of the visitor's address, never the address
    const headers = new Headers(request.headers);
    headers.delete(IP_HEADER);
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) headers.set(IP_HEADER, await hashIp(ip));
    return room.fetch(new Request(request, { headers }));
  },
} satisfies ExportedHandler<Env>;

export class Room extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const here = this.visitors();
    const ip = request.headers.get(IP_HEADER) ?? '';
    this.ctx.acceptWebSocket(server);
    // a page from before the last change to what's said (or, for the minute
    // between the two being put up, from after it: that one tries again)
    const v = Number(new URL(request.url).searchParams.get('v') ?? VERSION);
    if (v !== VERSION) {
      server.send(JSON.stringify({ t: v < VERSION ? 'old' : 'full' }));
      server.close(v < VERSION ? OLD : FULL, 'another version');
      return new Response(null, { status: 101, webSocket: client });
    }
    // a full room, or already a few here from this address: try another room
    const crowded = ip !== '' && here.filter((v) => v.ip === ip).length >= PER_IP;
    if (here.length >= ROOM_SIZE || crowded) {
      server.send(JSON.stringify({ t: 'full' }));
      server.close(crowded ? CROWDED : FULL, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }
    const ids = new Set(here.map((v) => v.id));
    let id: number;
    do id = 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 999_999_999);
    while (ids.has(id));
    // the look worn by fewest here
    const worn = new Array(LOOKS).fill(0);
    for (const v of here) worn[v.look]++;
    const fewest = Math.min(...worn);
    const free = worn.flatMap((c, i) => (c === fewest ? [i] : []));
    const look = free[crypto.getRandomValues(new Uint32Array(1))[0] % free.length];
    const me: Visitor = { id, look, met: false, past: false, p: null, w: null, away: false, win: 0, n: 0, strikes: 0, last: Date.now(), ip, court: -1, at: 0, match: '', over: 0, talk: CHAT_BURST, talkAt: 0 };
    server.serializeAttachment(me);
    server.send(JSON.stringify({ t: 'hi', id, look, peers: here.filter((v) => v.met).map((v) => [v.id, v.look, v.p, v.w, v.away ? 1 : 0]) }));
    if (here.some((v) => v.court >= 0)) server.send(this.lines());
    // someone's here: look in now and then for those gone quiet
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Let go of those not heard from in a while; look again while anyone's here */
  async alarm() {
    const now = Date.now();
    let left = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const v = ws.deserializeAttachment() as Visitor | null;
      if (!v) continue;
      if (now - v.last > (v.away ? AWAY_SECONDS * 1000 : IDLE_MS) || ws.readyState !== 1) this.kick(ws, IDLE_CLOSE, 'idle');
      else left++;
    }
    if (left) await this.ctx.storage.setAlarm(now + IDLE_MS);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const me = ws.deserializeAttachment() as Visitor | null;
    if (!me) return;
    // a few a second, no more: every message counts, sense or not
    const ms = Date.now();
    const now = Math.floor(ms / 1000);
    if (now !== me.win) {
      if (me.n <= MAX_RATE) me.strikes = Math.max(0, me.strikes - 1);
      me.win = now;
      me.n = 0;
    }
    me.n++;
    me.last = ms;
    if (me.n > MAX_RATE) {
      if (me.n === MAX_RATE + 1) me.strikes++;
      ws.serializeAttachment(me);
      if (me.strikes >= STRIKES) this.kick(ws, CHATTY, 'too many messages');
      return;
    }
    if (me.past) return ws.serializeAttachment(me);
    // only what the page would send: anything else is let go
    if (typeof message !== 'string') return this.kick(ws, UNSUPPORTED, 'text only');
    if (message.length > MAX_MESSAGE) return this.kick(ws, TOO_BIG, 'too long');
    const m = readFromVisitor(message);
    if (!m) {
      if (me.met || !wasOurs(message)) return this.kick(ws, UNSUPPORTED, 'not something we say');
      // (let go, it'd be straight back, and again, for as long as it's open.
      // So it stays, in what's an empty room as far as it can tell)
      me.past = true;
      ws.serializeAttachment(me);
      ws.send(JSON.stringify({ t: 'hi', id: me.id, look: me.look, peers: [] }));
      return;
    }
    if (!me.met) {
      me.met = true;
      this.tell(JSON.stringify({ t: 'join', id: me.id, look: me.look }), ws);
    }
    if ('p' in m) {
      me.p = m.p;
      ws.serializeAttachment(me);
      this.tell(JSON.stringify({ t: 'p', id: me.id, p: m.p }), ws);
      return;
    }
    if ('w' in m) {
      me.w = m.w;
      ws.serializeAttachment(me);
      this.tell(JSON.stringify({ t: 'w', id: me.id, w: m.w }), ws);
      return;
    }
    if ('a' in m) {
      const was = me.away;
      me.away = m.a === 1;
      ws.serializeAttachment(me);
      if (me.away !== was) this.tell(JSON.stringify({ t: 'a', id: me.id, a: m.a }), ws);
      return;
    }
    if ('m' in m) {
      // a few in a row, then one every so often
      const left = Math.min(CHAT_BURST, me.talk + (ms - me.talkAt) / 1000 / CHAT_EVERY);
      if (left >= 1) Object.assign(me, { talk: left - 1, talkAt: ms });
      ws.serializeAttachment(me);
      if (left < 1) ws.send(JSON.stringify({ t: 'hush' }));
      // (to whoever said it, too: they see it as everyone else does)
      else this.everyone(JSON.stringify({ t: 'm', id: me.id, m: tidy(m.m) }));
      return;
    }
    if ('n' in m) {
      // (in line already: they keep their place in it)
      if (m.n === me.court && !me.match) return;
      Object.assign(me, { court: m.n, at: ms, match: '', over: 0 });
    } else if ('e' in m) {
      if (!me.match) return;
      me.over = m.e ? 2 : 1;
    } else if (me.court < 0 || me.match) return;
    ws.serializeAttachment(me);
    if (me.court >= 0) this.fill(me.court, 'g' in m);
    this.announce();
  }

  /* --- Who's got next ----------------------------------------------------------- */

  /** Everyone at a court, first come first */
  private at(court: number): [WebSocket, Visitor][] {
    const out: [WebSocket, Visitor][] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const v = ws.deserializeAttachment() as Visitor | null;
      if (v && v.court === court && ws.readyState === 1) out.push([ws, v]);
    }
    return out.sort((a, b) => a[1].at - b[1].at || a[1].id - b[1].id);
  }

  /** Get a game going there, if there are enough for one (`now`: with two or
      more, the computer making up the numbers) */
  private fill(court: number, now = false) {
    const all = this.at(court);
    // someone's waiting: whoever's finished comes off. Winners stay on, first in line; losers go to the back of it
    if (all.some(([, v]) => !v.match))
      for (const [ws, v] of all)
        if (v.match && v.over) {
          // (after whoever's just come, who's come this very moment)
          Object.assign(v, { match: '', at: v.over === 2 ? 0 : Date.now() + 1, over: 0 });
          ws.serializeAttachment(v);
        }
    const places = PLACES[COURTS[court]];
    let line = this.at(court).filter(([, v]) => !v.match);
    while (line.length >= places || (now && line.length >= 2)) {
      const on = line.slice(0, places);
      line = line.slice(places);
      now = false;
      const code = Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
      const go = JSON.stringify({ t: 'go', c: court, code, ids: on.map(([, v]) => v.id) });
      for (const [ws, v] of on) {
        Object.assign(v, { match: code, over: 0 });
        ws.serializeAttachment(v);
        ws.send(go);
      }
    }
  }

  /** How every court's line stands */
  private lines(): string {
    const c: Line[] = [];
    for (let court = 0; court < COURTS.length; court++) {
      const all = this.at(court);
      if (all.length) c.push([court, all.filter(([, v]) => !v.match).map(([, v]) => v.id), all.filter(([, v]) => v.match).map(([, v]) => v.id)]);
    }
    return JSON.stringify({ t: 'next', c });
  }

  /** and everyone told */
  private announce() {
    this.everyone(this.lines());
  }

  /** Close a socket from our side, and tell the others they've gone */
  private kick(ws: WebSocket, code: number, reason: string) {
    this.leave(ws);
    try {
      ws.close(code, reason);
    } catch {
      /* already closing */
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    this.leave(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket) {
    this.leave(ws);
  }

  private leave(ws: WebSocket) {
    const me = ws.deserializeAttachment() as Visitor | null;
    if (!me) return;
    ws.serializeAttachment(null);
    if (me.met) this.tell(JSON.stringify({ t: 'bye', id: me.id }), ws);
    if (me.court >= 0) this.announce();
  }

  /** Everyone in the room (not the sockets on their way out) */
  private visitors(): Visitor[] {
    const out: Visitor[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const v = ws.deserializeAttachment() as Visitor | null;
      if (v && !v.past && ws.readyState === 1) out.push(v);
    }
    return out;
  }

  /** Tell everyone here */
  private everyone(text: string) {
    this.tell(text, null);
  }

  /** Pass a message to everyone but `from` */
  private tell(text: string, from: WebSocket | null) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === from) continue;
      const v = ws.deserializeAttachment() as Visitor | null;
      if (!v || v.past) continue;
      try {
        ws.send(text);
      } catch {
        /* closing */
      }
    }
  }
}
