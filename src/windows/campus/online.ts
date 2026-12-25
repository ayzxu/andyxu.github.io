/* online — the other people on the campus right now.

   One WebSocket to the campus's room on Cloudflare (server/campus-online).
   We send how we're drawn (pose.ts) a dozen times a second on the go, more
   in the thick of something, and once a second standing still; the room
   passes it on to everyone else there. What comes back is kept as a short
   history for each of them, and played back a little behind real time, so
   they move smoothly between one and the next.

   Nothing happens unless the site was built with VITE_CAMPUS_ONLINE_URL.
   What goes out is that, what you're wearing, and what you say in the chat
   (see onlineProtocol.ts): nobody's name, and nothing else you type. */

import { BEAT, IDLE_CLOSE, ROOM_SIZE, ROOMS, readFromRoom, VERSION, type FromVisitor, type Line, type Wear } from './onlineProtocol';
import { copyPose, GAP, gapFor, newPose, packPose, startling, Track, type Pose } from './pose';

/** The room's address, if the site has one */
export const ONLINE_URL: string = (import.meta.env.VITE_CAMPUS_ONLINE_URL ?? '').trim();

/** With nobody else here, only so often (s): enough that the room knows we haven't gone, and whoever comes next has somewhere to find us */
const ALONE = 5;
/** and once there have been this many in the last second, whatever's going on, they're spaced out evenly (the room drops what's over MAX_RATE, and there's the chat to come out of that too) */
const BURST = 20;
/** Nobody having looked at the page for this long, you've gone home (s) */
const GONE_HOME = 30 * 60;
/** Waits between tries when the room can't be reached, seconds */
const BACKOFF = [1, 2, 5, 10, 30, 60];

export type Peer = {
  id: number;
  look: number;
  /** how they've been, lately */
  track: Track;
  /** what they've got on, once they've said */
  wear: Wear | null;
  /** nobody's looking at their page: they're stood where they were */
  away: boolean;
  /** the chessboard, if they're playing on it ('': they're not) */
  board: string;
};

/** As much of a WebSocket as is used, here and in duel.ts (a test can stand in for one) */
export type Socketish = {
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
  /** you're in a match, whatever the room has to say about it: cut off from the room and back in it, you're not in line again for the next */
  busy?: () => boolean;
  /** who's here as you come in; and somebody come, or gone: their looks */
  onPeople?: (what: 'here' | 'came' | 'went', looks: number[]) => void;
  /** somebody's said something (you, too, as it went out); or you've said too much at once */
  onSaid?: (id: number, text: string) => void;
  onHush?: () => void;
};

const OPEN = 1;

/** The address of room `n` at `base` (http(s) becomes ws(s)), and which version of it all this page speaks */
export function roomAddress(base: string, n: number): string {
  const u = base.replace(/\/+$/, '').replace(/^http(s?):\/\//, 'ws$1://');
  return `${u}/room/${n}?v=${VERSION}`;
}

export class CampusOnline {
  /** everyone else in the room */
  readonly peers = new Map<number, Peer>();
  /** 'off' until started; 'trying' while connecting; 'on' in a room; 'full' if every room was; 'old' if the site's changed since this page was opened, and it needs reloading */
  status: 'off' | 'trying' | 'on' | 'full' | 'old' = 'off';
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
  /** how we were when we last said (packed and read again: what they've got), and what we've got on */
  private readonly sent: Pose = newPose();
  /** and how we were last frame */
  private readonly before: Pose = newPose();
  private worn: Wear | null = null;
  private boarded = '';
  /** when we've said it, this last second */
  private readonly lately: number[] = [];
  /** let go for going quiet: back in when there's something to send */
  private idle = false;
  /** nobody's looking at this page, since when; how you were left; and what's said now and then meanwhile */
  private leftAt: number | null = null;
  private stood = '';
  private cancelBeat: (() => void) | null = null;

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
      busy: () => false,
      onPeople: () => {},
      onSaid: () => {},
      onHush: () => {},
      ...options,
    };
    this.room = ((this.opts.firstRoom % ROOMS) + ROOMS) % ROOMS;
  }

  /** Join (and keep rejoining if dropped) until stopped */
  start() {
    if (this.wanted || this.status === 'old') return;
    this.wanted = true;
    this.roomsTried = 0;
    this.connect();
  }

  /** Leave, and stop trying */
  stop() {
    this.wanted = false;
    this.idle = false;
    this.leftAt = null;
    this.cancelBeat?.();
    this.cancelBeat = null;
    this.cancelWait?.();
    this.cancelWait = null;
    this.drop();
    if (this.status !== 'old') this.status = 'off';
  }

  /** Nobody's looking at the page now, so it isn't drawn, and there'll be
      nothing new to say (`p`: how to leave you); or they are again. You're
      still here meanwhile, for everyone else: only not in line for a game,
      which would be waiting on somebody who can't see it. */
  away(p: Pose | null) {
    if (!this.wanted || !!p === (this.leftAt !== null)) return;
    if (p) {
      this.leftAt = this.opts.now();
      this.stood = packPose(p);
      this.sayAway();
      if (this.waiting) this.tell({ n: -1 });
      return;
    }
    this.leftAt = null;
    this.cancelBeat?.();
    this.cancelBeat = null;
    this.lastSent = -Infinity;
    this.tell({ a: 0 });
    this.lineUp();
  }
  private sayAway() {
    this.tell({ p: this.stood });
    const beat = () => {
      if (this.leftAt === null) return;
      if (this.opts.now() - this.leftAt > GONE_HOME) {
        // (the next offer, when they're back, has you back too)
        this.drop();
        this.idle = true;
        this.status = 'trying';
        return;
      }
      this.tell({ a: 1 });
      this.cancelBeat = this.opts.later(beat, BEAT);
    };
    this.cancelBeat?.();
    beat();
  }
  /** In line where you were: unless you're playing */
  private lineUp() {
    if (this.waiting) this.tell({ n: this.court });
  }
  /** you're in a match, as the room has it; or in line for one */
  private get playing() {
    return this.lines.some((l) => l[2].includes(this.me?.id ?? -1));
  }
  private get waiting() {
    return this.court >= 0 && !this.playing && !this.opts.busy();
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
  /** (and on again: another, between the same of you) */
  matchOn() {
    this.tell({ e: -1 });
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

  /** (their clock and ours are told apart by this one: seconds, steadily increasing) */
  get now() {
    return this.opts.now();
  }

  /** The chessboard, as you're playing on it with somebody: for everyone else ('': you're not) */
  board(b: string) {
    if (this.boarded === b) return;
    this.boarded = b;
    this.tell({ b });
  }

  /** What we've got on: told to everyone here, and to anyone who comes */
  wear(w: Wear) {
    if (this.worn?.join() === w.join()) return;
    this.worn = w;
    this.tell({ w });
  }

  /** How we are, offered every frame: sent (true) when it's time to, or something's happened */
  offer(p: Pose): boolean {
    if (this.leftAt !== null) return false;
    if (this.idle && this.wanted && !this.ws) {
      this.idle = false;
      this.connect();
      return false;
    }
    if (this.ws?.readyState !== OPEN || !this.me) return false;
    const now = this.opts.now();
    const since = now - this.lastSent;
    while (this.lately.length && now - this.lately[0] >= 1) this.lately.shift();
    const gap = !this.peers.size ? ALONE : Math.max(this.lately.length < BURST ? GAP.strike : GAP.quick, gapFor(this.sent, p));
    // (a hair early rather than a whole frame late)
    if (since < gap - 0.004) {
      copyPose(p, this.before);
      return false;
    }
    // (something starting, after a quiet moment: and as we were the moment
    // before, or it'd be eased into all the way from the last they heard)
    if (this.peers.size && since > 0.06 && this.before.at > this.sent.at + 0.02 && p.at - this.before.at < 0.1 && startling(this.sent, this.before, p)) {
      this.lately.push(now);
      this.tell({ p: packPose(this.before) });
    }
    this.lastSent = now;
    this.lately.push(now);
    copyPose(p, this.sent);
    copyPose(p, this.before);
    return this.tell({ p: packPose(p) });
  }

  /** Visitor `id` as they're to be shown now (a little behind), written into
      `out`; false if they're not to be */
  play(id: number, out: Pose): boolean {
    const p = this.peers.get(id);
    return p?.track.play(this.opts.now(), out, p.away) ?? false;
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
        if (this.worn) this.tell({ w: this.worn });
        if (this.boarded) this.tell({ b: this.boarded });
        if (this.leftAt !== null) this.sayAway();
        else this.lineUp();
        for (const [id, look, p, wear, away, board] of m.peers) {
          if (id === m.id) continue;
          const track = new Track();
          if (p) track.hear(p, now);
          this.peers.set(id, { id, look, track, wear, away, board });
        }
        this.opts.onPeople('here', [...this.peers.values()].map((p) => p.look));
        break;
      case 'join':
        if (this.me && m.id !== this.me.id && this.roomFor(m.id)) {
          if (!this.peers.has(m.id)) this.opts.onPeople('came', [m.look]);
          this.peers.set(m.id, { id: m.id, look: m.look, track: new Track(), wear: null, away: false, board: '' });
          // (so they've somewhere to see us, as we are)
          this.lastSent = -Infinity;
        }
        break;
      case 'p':
        this.known(m.id)?.track.hear(m.p, now);
        break;
      case 'w': {
        const p = this.known(m.id);
        if (p) p.wear = m.w;
        break;
      }
      case 'a': {
        const p = this.known(m.id);
        if (p) p.away = m.a;
        break;
      }
      case 'b': {
        const p = this.known(m.id);
        if (p) p.board = m.b;
        break;
      }
      case 'bye': {
        const p = this.peers.get(m.id);
        this.peers.delete(m.id);
        if (p) this.opts.onPeople('went', [p.look]);
        break;
      }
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
      case 'old':
        // (nothing for it but to load the page again: till then, no more knocking)
        this.status = 'old';
        this.stop();
        break;
    }
  }

  private noLines() {
    if (!this.lines.length) return;
    this.lines = [];
    this.opts.onLines();
  }

  /** Visitor `id` (heard from before their join: taken in, with a plain look); null for us, or if there's no place for them */
  private known(id: number): Peer | null {
    if (id === this.me?.id || !this.roomFor(id)) return null;
    let p = this.peers.get(id);
    if (!p) this.peers.set(id, (p = { id, look: id % 8, track: new Track(), wear: null, away: false, board: '' }));
    return p;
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
