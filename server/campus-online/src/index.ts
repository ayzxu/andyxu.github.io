/* The room behind online play on the andyxu.dev campus.

   A Worker that sends each visitor's WebSocket to one of a few rooms, and
   the rooms themselves: Durable Objects that pass each visitor's position on
   to everyone else in the room. The sockets hibernate between messages, so
   an empty or quiet room costs nothing.

   What's kept: nothing beyond each open socket's id, look, latest position
   and a salted hash of its address (to let only a few in from one address),
   gone when it closes. No addresses, no logs. What's accepted: numbers only
   (onlineProtocol.ts), checked and clamped, at a capped rate; anything else
   closes the socket, as does going quiet for IDLE_SECONDS. */

import { DurableObject } from 'cloudflare:workers';
import {
  IDLE_CLOSE,
  IDLE_SECONDS,
  LOOKS,
  MAX_MESSAGE,
  MAX_RATE,
  ROOM_SIZE,
  ROOMS,
  readFromVisitor,
  type State,
} from '../../../src/windows/campus/onlineProtocol';
import { isCode } from '../../../src/windows/campus/duelProtocol';
import type { Match } from './match';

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
  s: State | null;
  /** the second this rate window began, and messages in it */
  win: number;
  n: number;
  /** windows in which they went over the rate */
  strikes: number;
  /** when last heard from, ms */
  last: number;
  /** a salted hash of their address, or '' when not known */
  ip: string;
};

/** Sent past the rate this many times, a visitor is let go */
const STRIKES = 5;
/** WebSocket close codes: room full, too chatty, too many from one address
    (idle is IDLE_CLOSE, shared with the page); and the standard ones for a
    message that isn't text or makes no sense, and for one too long */
const FULL = 4001;
const CHATTY = 4002;
const CROWDED = 4004;
const UNSUPPORTED = 1003;
const TOO_BIG = 1009;
/** sockets let in from one address, per room */
const PER_IP = 3;
/** the header the Worker passes each visitor's address hash in */
const IP_HEADER = 'X-Campus-Visitor';
const IDLE_MS = IDLE_SECONDS * 1000;

/** A salted hash of an address, so the room never holds the address itself */
async function hashIp(ip: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`campus-online:${ip}`));
  return [...new Uint8Array(d, 0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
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
    const me: Visitor = { id, look, s: null, win: 0, n: 0, strikes: 0, last: Date.now(), ip };
    server.serializeAttachment(me);
    server.send(JSON.stringify({ t: 'hi', id, look, peers: here.map((v) => [v.id, v.look, v.s]) }));
    this.tell(JSON.stringify({ t: 'join', id, look }), server);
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
      if (now - v.last > IDLE_MS || ws.readyState !== 1) this.kick(ws, IDLE_CLOSE, 'idle');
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
    // the page only ever sends a state: anything else is let go
    if (typeof message !== 'string') return this.kick(ws, UNSUPPORTED, 'text only');
    if (message.length > MAX_MESSAGE) return this.kick(ws, TOO_BIG, 'too long');
    const s = readFromVisitor(message);
    if (!s) return this.kick(ws, UNSUPPORTED, 'not a state');
    me.s = s;
    ws.serializeAttachment(me);
    this.tell(JSON.stringify({ t: 's', id: me.id, s }), ws);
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
    this.tell(JSON.stringify({ t: 'bye', id: me.id }), ws);
  }

  /** Everyone in the room (not the sockets on their way out) */
  private visitors(): Visitor[] {
    const out: Visitor[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const v = ws.deserializeAttachment() as Visitor | null;
      if (v && ws.readyState === 1) out.push(v);
    }
    return out;
  }

  /** Pass a message to everyone but `from` */
  private tell(text: string, from: WebSocket) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === from || !ws.deserializeAttachment()) continue;
      try {
        ws.send(text);
      } catch {
        /* closing */
      }
    }
  }
}
