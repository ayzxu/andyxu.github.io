/* online — the other people walking the campus right now.

   One WebSocket to the campus's room on Cloudflare (server/campus-online).
   We send where we are a few times a second while moving, and once a second
   standing still; the room passes it on to everyone else there. What comes
   back is kept as a short history per visitor and played back a little
   behind real time, so they move smoothly between the updates.

   Nothing happens unless the site was built with VITE_CAMPUS_ONLINE_URL.
   What goes out is where you are, as numbers, and what you say in the chat
   (see onlineProtocol.ts): nobody's name, and nothing else you type. */

import { FLAG, IDLE_CLOSE, ROOM_SIZE, ROOMS, S, STATE_LENGTH, readFromRoom, type FromVisitor, type Line, type State } from './onlineProtocol';

/** The room's address, if the site has one */
export const ONLINE_URL: string = (import.meta.env.VITE_CAMPUS_ONLINE_URL ?? '').trim();

/** How far behind real time others are shown, so there's always an update ahead */
export const DELAY = 0.15;
/** Sends a second while moving, and while still */
const MOVING_RATE = 10;
const STILL_RATE = 1;
/** A visitor not heard from in this long is hidden (they've stalled, or gone) */
const STALE = 4;
/** Updates kept per visitor */
const KEEP = 12;
/** Waits between tries when the room can't be reached, seconds */
const BACKOFF = [1, 2, 5, 10, 30, 60];

export type Peer = {
  id: number;
  look: number;
  /** their updates and when each arrived (seconds, our clock), oldest first */
  times: number[];
  states: State[];
};

type Socketish = {
  readyState: number;
  send(data: string): void;
  close(code?: number): void;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: unknown) => void) | null;
  onerror: ((e: unknown) => void) | null;
};

export type OnlineOptions = {
  url: string;
  /** seconds, steadily increasing */
  now?: () => number;
  open?: (url: string) => Socketish;
  /** for waits between tries */
  later?: (f: () => void, seconds: number) => () => void;
  /** the first room to try (the same one for everybody, so that two people
      who come at once meet; the others are for when it's full) */
  firstRoom?: number;
  /** 0…1, for spreading out waits (so a dropped room isn't rushed all at once) */
  random?: () => number;
  /** the lines for the courts have changed; and you've been given a match to go to (gotNext.ts) */
  onLines?: () => void;
  onGo?: (court: number, code: string, ids: number[]) => void;
  /** somebody's said something (you, too, as it went out); or you've said too much at once */
  onSaid?: (id: number, text: string) => void;
  onHush?: () => void;
};

const OPEN = 1;

/** The address of room `n` at `base` (http(s) becomes ws(s)) */
export function roomAddress(base: string, n: number): string {
  const u = base.replace(/\/+$/, '').replace(/^http(s?):\/\//, 'ws$1://');
  return `${u}/room/${n}`;
}

export class CampusOnline {
  /** everyone else in the room */
  readonly peers = new Map<number, Peer>();
  /** 'off' until started; 'trying' while connecting; 'on' in a room; 'full' if every room was */
  status: 'off' | 'trying' | 'on' | 'full' = 'off';
  /** our id and look in the room, once in */
  me: { id: number; look: number } | null = null;
  /** who's waiting and playing at each court, and the one you want to be in line for (−1: none) */
  lines: Line[] = [];
  court = -1;

  private readonly opts: Required<OnlineOptions>;
  private ws: Socketish | null = null;
  private room: number;
  private roomsTried = 0;
  private fails = 0;
  private wanted = false;
  private cancelWait: (() => void) | null = null;
  private lastSent = -Infinity;
  private sent: State | null = null;
  /** let go for going quiet: back in when there's something to send */
  private idle = false;

  constructor(options: OnlineOptions) {
    this.opts = {
      now: () => performance.now() / 1000,
      open: (u) => new WebSocket(u) as unknown as Socketish,
      later: (f, s) => {
        const h = setTimeout(f, s * 1000);
        return () => clearTimeout(h);
      },
      firstRoom: 0,
      random: Math.random,
      onLines: () => {},
      onGo: () => {},
      onSaid: () => {},
      onHush: () => {},
      ...options,
    };
    this.room = ((this.opts.firstRoom % ROOMS) + ROOMS) % ROOMS;
  }

  /** Join (and keep rejoining if dropped) until stopped */
  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.roomsTried = 0;
    this.connect();
  }

  /** Leave, and stop trying */
  stop() {
    this.wanted = false;
    this.idle = false;
    this.cancelWait?.();
    this.cancelWait = null;
    this.drop();
    this.status = 'off';
  }

  /** In line for a game at a court (by number; −1: never mind) */
  callNext(court: number) {
    this.court = court;
    this.tell({ n: court });
  }
  /** Start with whoever's in line; and your match is over */
  startNow() {
    this.tell({ g: 1 });
  }
  matchOver(won: boolean) {
    this.tell({ e: won ? 1 : 0 });
  }
  /** Say something to everyone here; false if there's nobody to say it through */
  say(text: string): boolean {
    return this.tell({ m: text });
  }
  private tell(m: FromVisitor): boolean {
    if (this.ws?.readyState !== OPEN || !this.me) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }

  /** How many others are here */
  get count() {
    return this.peers.size;
  }

  /** Our state, offered every frame: sent when it's time to */
  offer(s: State) {
    if (this.idle && this.wanted && !this.ws) {
      this.idle = false;
      this.connect();
      return;
    }
    const ws = this.ws;
    if (!ws || ws.readyState !== OPEN || !this.me) return;
    // the room lets go of anyone who sends what isn't a state
    if (!s.every(Number.isFinite)) return;
    const now = this.opts.now();
    const moving =
      s[S.speed] > 0.05 ||
      (s[S.flags] & FLAG.airborne) !== 0 ||
      s[S.thrust] > 0.01 ||
      (this.sent !== null && (s[S.flags] !== this.sent[S.flags] || Math.abs(s[S.open] - this.sent[S.open]) > 0.01));
    const gap = 1 / (moving ? MOVING_RATE : STILL_RATE);
    if (now - this.lastSent < gap) return;
    this.lastSent = now;
    this.sent = s.slice();
    ws.send(JSON.stringify({ s: s.map((v) => Math.round(v * 100) / 100) }));
  }

  /** Where visitor `id` is to be shown now (a little behind their updates),
      written into `out`; false if they're not to be shown */
  sample(id: number, out: State): boolean {
    const p = this.peers.get(id);
    if (!p || !p.states.length) return false;
    const now = this.opts.now();
    const n = p.times.length;
    if (now - p.times[n - 1] > STALE) return false;
    const t = now - DELAY;
    // the two updates either side of t
    let i = n - 1;
    while (i > 0 && p.times[i - 1] > t) i--;
    const b = p.states[i];
    if (i === 0 || p.times[i] <= t) {
      // only one update, or none newer than t: hold the latest
      for (let k = 0; k < STATE_LENGTH; k++) out[k] = b[k];
      return (b[S.flags] & FLAG.shown) !== 0;
    }
    const a = p.states[i - 1];
    const ta = p.times[i - 1];
    const tb = p.times[i];
    const f = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 1;
    // a long jump (a teleport to another part of campus) snaps rather than slides
    const far = Math.hypot(b[S.x] - a[S.x], b[S.z] - a[S.z]) > 60;
    for (let k = 0; k < STATE_LENGTH; k++) {
      if (k === S.flags || far) out[k] = b[k];
      else if (k === S.facing) out[k] = a[k] + angleDiff(a[k], b[k]) * f;
      else out[k] = a[k] + (b[k] - a[k]) * f;
    }
    // flags follow the newer update (wings, jetpack) as soon as it's due
    if (!far) out[S.flags] = f >= 0.5 ? b[S.flags] : a[S.flags];
    return (out[S.flags] & FLAG.shown) !== 0;
  }

  private connect() {
    if (!this.wanted) return;
    this.status = 'trying';
    let ws: Socketish;
    try {
      ws = this.opts.open(roomAddress(this.opts.url, this.room));
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    ws.onmessage = (e) => {
      if (this.ws !== ws || typeof e.data !== 'string') return;
      this.hear(e.data);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.me = null;
      this.peers.clear();
      this.noLines();
      // let go for sending nothing (the page stopped drawing): wait for the next offer
      if ((e as { code?: number } | null)?.code === IDLE_CLOSE) {
        this.idle = true;
        this.status = 'trying';
        return;
      }
      this.retry();
    };
    ws.onerror = () => {};
  }

  private hear(text: string) {
    const m = readFromRoom(text);
    if (!m) return;
    const now = this.opts.now();
    switch (m.t) {
      case 'hi':
        this.status = 'on';
        this.fails = 0;
        this.roomsTried = 0;
        this.me = { id: m.id, look: m.look };
        this.peers.clear();
        this.lastSent = -Infinity;
        // (back in after a drop: in line again, if you were)
        if (this.court >= 0) this.tell({ n: this.court });
        for (const [id, look, s] of m.peers) {
          if (id === m.id) continue;
          this.peers.set(id, { id, look, times: s ? [now] : [], states: s ? [s] : [] });
        }
        break;
      case 'join':
        if (this.me && m.id !== this.me.id && this.roomFor(m.id))
          this.peers.set(m.id, { id: m.id, look: m.look, times: [], states: [] });
        break;
      case 's': {
        if (this.me && m.id === this.me.id) break;
        let p = this.peers.get(m.id);
        if (!p) {
          // (heard before their join: take them in with a plain look)
          if (!this.roomFor(m.id)) break;
          p = { id: m.id, look: m.id % 8, times: [], states: [] };
          this.peers.set(m.id, p);
        }
        p.times.push(now);
        p.states.push(m.s);
        if (p.times.length > KEEP) {
          p.times.shift();
          p.states.shift();
        }
        break;
      }
      case 'bye':
        this.peers.delete(m.id);
        break;
      case 'next':
        this.lines = m.c;
        this.opts.onLines();
        break;
      case 'go':
        this.opts.onGo(m.c, m.code, m.ids);
        break;
      case 'm':
        this.opts.onSaid(m.id, m.m);
        break;
      case 'hush':
        this.opts.onHush();
        break;
      case 'full':
        // no room here: leave (without waiting for the room to close it) and try the next
        this.status = 'full';
        this.drop();
        this.nextRoom();
        break;
    }
  }

  private noLines() {
    if (!this.lines.length) return;
    this.lines = [];
    this.opts.onLines();
  }

  /** Whether there's a place for visitor `id` (no more are kept than a room holds) */
  private roomFor(id: number) {
    return this.peers.has(id) || this.peers.size < ROOM_SIZE;
  }

  /** This room was full: try the next, then rest if they all were */
  private nextRoom() {
    this.roomsTried++;
    this.room = (this.room + 1) % ROOMS;
    if (this.roomsTried >= ROOMS) {
      this.roomsTried = 0;
      this.wait(60);
      return;
    }
    this.connect();
  }

  private retry() {
    this.status = this.wanted ? 'trying' : 'off';
    this.wait(BACKOFF[Math.min(this.fails++, BACKOFF.length - 1)]);
  }

  private wait(seconds: number) {
    if (!this.wanted) return;
    this.cancelWait?.();
    this.cancelWait = this.opts.later(
      () => {
        this.cancelWait = null;
        this.connect();
      },
      seconds * (0.5 + this.opts.random()),
    );
  }

  private drop() {
    const ws = this.ws;
    this.ws = null;
    this.me = null;
    this.peers.clear();
    this.noLines();
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close(1000);
      } catch {
        /* already closed */
      }
    }
  }
}

function angleDiff(a: number, b: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Our state as the room's numbers */
export function stateOf(
  p: {
    x: number;
    y: number;
    z: number;
    facing: number;
    speed: number;
    turnRate: number;
    airborne: boolean;
    mode: string;
    showroom: boolean;
    seat: unknown;
    jet: { equipped: boolean; thrust: number };
    glide: { on: boolean; open: number; boost: number; climb: number; turn: number; speed: number };
  },
  out: State,
): State {
  const shown = !p.showroom && !p.seat;
  const riding = p.mode === 'ride';
  out[S.x] = p.x;
  out[S.y] = p.y;
  out[S.z] = p.z;
  out[S.facing] = p.facing;
  out[S.speed] = p.mode === 'walk' || riding ? Math.abs(p.speed) : 0;
  out[S.turnRate] = p.turnRate;
  out[S.flags] =
    (p.airborne ? FLAG.airborne : 0) |
    (p.jet.equipped && !riding ? FLAG.jet : 0) |
    (p.glide.on && !riding ? FLAG.gliding : 0) |
    (shown ? FLAG.shown : 0) |
    (riding ? FLAG.riding : 0);
  out[S.open] = p.glide.open;
  out[S.boost] = p.glide.boost;
  out[S.climb] = p.glide.climb;
  out[S.turn] = p.glide.turn;
  out[S.airSpeed] = p.glide.speed;
  out[S.thrust] = p.jet.thrust;
  return out;
}
