/* onlineProtocol — what the campus and its online room say to each other.

   Shared by the browser (online.ts) and the room server
   (server/campus-online). Where you are and how you're moving travels as
   numbers; the only words are what you say in the chat, which the room
   passes on, tidied, and doesn't keep. Each side checks what it's sent and
   clamps it to sense.

   Visitor → room:  {"s": State}                  how I am now
   Room → visitor:  {"t":"hi","id","look","peers":[[id, look, State|null]…]}
                    {"t":"join","id","look"}
                    {"t":"s","id","s": State}
                    {"t":"bye","id"}
                    {"t":"full"}                   no room here, try another

   And who's got next. Anyone can get in line for a game at one of the
   courts, wherever they are on campus, and everyone's told who's waiting and
   who's playing. When there are enough (or two or more would sooner start,
   with the computer making up the numbers) the room gives them a match of
   their own to go to (duelProtocol.ts). Winner stays on, if anyone's waiting.

   Visitor → room:  {"n": court}                  I've got next there (−1: never mind)
                    {"g": 1}                      start with whoever's here
                    {"e": 0|1}                    our match is over: I lost, or won
   Room → visitor:  {"t":"next","c":[[court,[waiting ids],[playing ids]]…]}
                    {"t":"go","c":court,"code","ids":[…]}   off you go

   And the chat: something said, for everyone in the room to see over your
   head. It comes back to you too, as everyone else has it (the room puts
   stars over the worst words), so what you see is what they do.

   Visitor → room:  {"m": "text"}
   Room → visitor:  {"t":"m","id","m":"text"}
                    {"t":"hush"}                   too much at once: that one wasn't passed on
*/

import { isCode } from './duelProtocol';

/** The courts there's a line for, by number (they travel as numbers: only ever add to the end) */
export const COURTS = ['penalty', 'volley', 'hoops', 'tennis', 'spike', 'chess'] as const;
export type Court = (typeof COURTS)[number];
/** How many a full game is, at each */
export const PLACES: Record<Court, number> = { penalty: 2, volley: 4, hoops: 4, tennis: 2, spike: 4, chess: 2 };

/** Where a visitor is and how they move, as numbers in this order */
export const S = {
  x: 0,
  y: 1,
  z: 2,
  /** the way they face (0 north, positive west) */
  facing: 3,
  /** speed over the ground, m/s */
  speed: 4,
  /** how fast the facing is turning, rad/s */
  turnRate: 5,
  /** bits: FLAG.* */
  flags: 6,
  /** the wings: how open (0…1), the jetpack's push along the flight (0…1),
      the climb angle and turn rate of the flight, and air speed */
  open: 7,
  boost: 8,
  climb: 9,
  turn: 10,
  airSpeed: 11,
  /** how hard the jetpack fires, 0…1 */
  thrust: 12,
} as const;
export const STATE_LENGTH = 13;
export type State = number[];

export const FLAG = {
  /** off the ground */
  airborne: 1,
  /** wearing the jetpack */
  jet: 2,
  /** the wings are out */
  gliding: 4,
  /** out on the campus where others can see them, not in a menu */
  shown: 8,
  /** on a ride, or in a car */
  riding: 16,
  /** writing something to say */
  typing: 32,
} as const;
const EVERY_FLAG = 63;

/** how many share one room; past this, a visitor tries the next room */
export const ROOM_SIZE = 24;
/** rooms a visitor tries before giving up */
export const ROOMS = 4;
/** looks the room hands out, one per visitor (colours of clothes) */
export const LOOKS = 8;
/** the most messages a visitor may send a second */
export const MAX_RATE = 20;
/** the longest message the room accepts, in characters */
export const MAX_MESSAGE = 400;
/** a visitor not heard from in this many seconds is let go, with this close
    code (the page sends at least once a second while it's in view) */
export const IDLE_SECONDS = 30;
export const IDLE_CLOSE = 4003;

/** how far from the middle of campus anyone can be, metres: far enough for
    the cities set down round it (outskirts.ts) */
export const BOUND = 60000;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** two decimals is a centimetre: plenty, and short on the wire */
const round = (v: number) => Math.round(v * 100) / 100;

/** A state made safe: the right length, finite, within reason; or null */
export function cleanState(raw: unknown): State | null {
  if (!Array.isArray(raw) || raw.length !== STATE_LENGTH) return null;
  for (const v of raw) if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const s = raw as number[];
  const out: State = new Array(STATE_LENGTH);
  out[S.x] = round(clamp(s[S.x], -BOUND, BOUND));
  out[S.y] = round(clamp(s[S.y], -500, 3000));
  out[S.z] = round(clamp(s[S.z], -BOUND, BOUND));
  out[S.facing] = round(wrap(s[S.facing]));
  out[S.speed] = round(clamp(s[S.speed], 0, 120));
  out[S.turnRate] = round(clamp(s[S.turnRate], -12, 12));
  out[S.flags] = clamp(Math.round(s[S.flags]), 0, EVERY_FLAG);
  out[S.open] = round(clamp(s[S.open], 0, 1));
  out[S.boost] = round(clamp(s[S.boost], 0, 1));
  out[S.climb] = round(clamp(s[S.climb], -1.6, 1.6));
  out[S.turn] = round(clamp(s[S.turn], -6, 6));
  out[S.airSpeed] = round(clamp(s[S.airSpeed], 0, 120));
  out[S.thrust] = round(clamp(s[S.thrust], 0, 1));
  return out;
}

/** The most that can be said at once, in characters (an emoji's one) */
export const CHAT_MOST = 90;
/** How much can be said: this many straight off, then one every so often (s) */
export const CHAT_BURST = 4;
export const CHAT_EVERY = 2;

/** Something said, made safe to show: one line, no longer than CHAT_MOST,
    nothing in it that can't be seen or that turns the text about, and no
    towers of accents. Null if there's nothing left to see. */
export function cleanChat(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw
    .slice(0, MAX_MESSAGE)
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    // (all but the joiner that makes one emoji of several)
    .replace(/(?!\u200d)[\p{C}\u115f\u1160\u2800\u3164\uffa0]/gu, '')
    .replace(/(\p{M}{3})\p{M}+/gu, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
  const short = [...text].slice(0, CHAT_MOST).join('').trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(short) ? short : null;
}

export type FromRoom =
  | { t: 'hi'; id: number; look: number; peers: [number, number, State | null][] }
  | { t: 'join'; id: number; look: number }
  | { t: 's'; id: number; s: State }
  | { t: 'bye'; id: number }
  | { t: 'full' }
  | { t: 'next'; c: Line[] }
  | { t: 'go'; c: number; code: string; ids: number[] }
  | { t: 'm'; id: number; m: string }
  | { t: 'hush' };

/** A court's line: which court, who's waiting (first in line first), and who's playing */
export type Line = [court: number, waiting: number[], playing: number[]];

const isCourt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < COURTS.length;
const idsOf = (v: unknown): number[] => (Array.isArray(v) ? v.slice(0, ROOM_SIZE).filter(isId) : []);
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e9;
const isLook = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < LOOKS;

/** What the room said, checked; or null if it doesn't make sense */
export function readFromRoom(text: string): FromRoom | null {
  if (text.length > 64_000) return null;
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'hi': {
      if (!isId(o.id) || !isLook(o.look) || !Array.isArray(o.peers)) return null;
      const peers: [number, number, State | null][] = [];
      for (const p of o.peers.slice(0, ROOM_SIZE)) {
        if (!Array.isArray(p) || !isId(p[0]) || !isLook(p[1])) continue;
        peers.push([p[0], p[1], p[2] == null ? null : cleanState(p[2])]);
      }
      return { t: 'hi', id: o.id, look: o.look, peers };
    }
    case 'join':
      return isId(o.id) && isLook(o.look) ? { t: 'join', id: o.id, look: o.look } : null;
    case 's': {
      if (!isId(o.id)) return null;
      const s = cleanState(o.s);
      return s ? { t: 's', id: o.id, s } : null;
    }
    case 'bye':
      return isId(o.id) ? { t: 'bye', id: o.id } : null;
    case 'full':
      return { t: 'full' };
    case 'next': {
      if (!Array.isArray(o.c)) return null;
      const c: Line[] = [];
      for (const l of o.c.slice(0, COURTS.length)) if (Array.isArray(l) && isCourt(l[0])) c.push([l[0], idsOf(l[1]), idsOf(l[2])]);
      return { t: 'next', c };
    }
    case 'go':
      return isCourt(o.c) && isCode(o.code) ? { t: 'go', c: o.c, code: o.code, ids: idsOf(o.ids) } : null;
    case 'm': {
      const m = cleanChat(o.m);
      return isId(o.id) && m ? { t: 'm', id: o.id, m } : null;
    }
    case 'hush':
      return { t: 'hush' };
    default:
      return null;
  }
}

/** What a visitor says: how they are now, about the line for a game, or in the chat */
export type FromVisitor = { s: State } | { n: number } | { g: 1 } | { e: 0 | 1 } | { m: string };

/** What a visitor said, checked; or null if it makes no sense */
export function readFromVisitor(text: string): FromVisitor | null {
  if (text.length > MAX_MESSAGE) return null;
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  if ('n' in o) return o.n === -1 || isCourt(o.n) ? { n: o.n as number } : null;
  if ('g' in o) return o.g === 1 ? { g: 1 } : null;
  if ('e' in o) return o.e === 0 || o.e === 1 ? { e: o.e } : null;
  if ('m' in o) {
    const m = cleanChat(o.m);
    return m ? { m } : null;
  }
  const s = cleanState(o.s);
  return s && { s };
}
