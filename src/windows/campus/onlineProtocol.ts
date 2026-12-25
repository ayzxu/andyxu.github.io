/* onlineProtocol — what the campus and its online room say to each other.

   Shared by the browser (online.ts) and the room server
   (server/campus-online). How somebody's drawn travels as a pose (pose.ts,
   a line of letters the room passes on without opening), and what they've
   got on as a few numbers; the only words are what's said in the chat,
   which the room passes on, tidied, and doesn't keep. Each side checks what
   it's sent.

   Visitor → room:  {"p": Pose}                   how I am now
                    {"w": Wear}                   what I'm wearing, and what's on my ride
                    {"a": 0|1}                    nobody's looking at my page (said again
                                                  every so often till they are), or they are
                    {"b": Board}                   the chessboard, as we're playing on it
   Room → visitor:  {"t":"hi","id","look","peers":[[id, look, Pose|null, Wear|null, 0|1: away, Board]…]}
                    {"t":"join","id","look"}
                    {"t":"p","id","p": Pose}
                    {"t":"w","id","w": Wear}
                    {"t":"a","id","a": 0|1}
                    {"t":"b","id","b": Board}
                    {"t":"bye","id"}
                    {"t":"full"}                   no room here, try another
                    {"t":"old"}                    this page is from before the last change to all this: reload

   A page says which version of this it speaks as it knocks (/room/0?v=2). It
   may have been open since before the site last changed, and would be let go
   for making no sense, and be straight back, over and over: there one moment
   and gone the next, for everyone else. So it's told, and stays away. And
   nobody's told of anyone till they've said something that makes sense.

   And who's got next. Anyone can get in line for a game at one of the
   courts, wherever they are on campus, and everyone's told who's waiting and
   who's playing. When there are enough (or two or more would sooner start,
   with the computer making up the numbers) the room gives them a match of
   their own to go to (duelProtocol.ts). Winner stays on, if anyone's waiting.

   Visitor → room:  {"n": court}                  I've got next there (−1: never mind)
                    {"g": 1}                      start with whoever's here
                    {"e": 0|1|-1}                 our match is over: I lost, or won; or we're having another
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
import { looksLikePose } from './pose';

/** The courts there's a line for, by number (they travel as numbers: only ever add to the end) */
export const COURTS = ['penalty', 'volley', 'hoops', 'tennis', 'spike', 'chess'] as const;
export type Court = (typeof COURTS)[number];
/** How many a full game is, at each */
export const PLACES: Record<Court, number> = { penalty: 2, volley: 4, hoops: 4, tennis: 2, spike: 4, chess: 2 };

/** Which version of this a page speaks, and the room: add one whenever what either says changes so that the other's older self couldn't follow */
export const VERSION = 2;

/** how many share one room; past this, a visitor tries the next room */
export const ROOM_SIZE = 24;
/** rooms a visitor tries before giving up */
export const ROOMS = 4;
/** looks the room hands out, one per visitor (colours of clothes) */
export const LOOKS = 8;
/** the most messages a visitor may send a second (the page: a dozen on the go, up to twenty-odd in the thick of it, one stood still) */
export const MAX_RATE = 32;
/** the longest message the room accepts, in characters */
export const MAX_MESSAGE = 400;
/** a visitor not heard from in this many seconds is let go, with this close
    code (the page sends at least once a second while it's in view) */
export const IDLE_SECONDS = 30;
/** and while nobody's looking at their page, in this many: it says so every BEAT, or once a minute if the browser's saving power */
export const AWAY_SECONDS = 150;
export const BEAT = 20;
export const IDLE_CLOSE = 4003;

/** What somebody's wearing, and what's on their ride (yourself.ts): which
    outfit, the colours of their skin, hair, top and bottom, which wheels and
    which paint */
export type Wear = number[];
const WEAR_MOST = [31, 0xffffff, 0xffffff, 0xffffff, 0xffffff, 15, 31];
export function cleanWear(raw: unknown): Wear | null {
  if (!Array.isArray(raw) || raw.length !== WEAR_MOST.length) return null;
  return raw.every((v, i) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= WEAR_MOST[i]) ? raw : null;
}

/** The chess table, while two of you are playing at it, for everyone else to
    see: where the pieces are and whose move it is, as FEN has them, and
    whether White's in the first seat (1) or the other. '' when you're done.
    (A page that draws it reads it for itself: chessPlay.ts, boardOf) */
export const isBoard = (v: unknown): v is string => v === '' || (typeof v === 'string' && v.length < 80 && /^([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8} [wb] [01]$/.test(v));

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
  | { t: 'hi'; id: number; look: number; peers: [id: number, look: number, pose: string | null, wear: Wear | null, away: boolean, board: string][] }
  | { t: 'join'; id: number; look: number }
  | { t: 'p'; id: number; p: string }
  | { t: 'w'; id: number; w: Wear }
  | { t: 'a'; id: number; a: boolean }
  | { t: 'b'; id: number; b: string }
  | { t: 'bye'; id: number }
  | { t: 'full' }
  | { t: 'old' }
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
      const peers: Extract<FromRoom, { t: 'hi' }>['peers'] = [];
      for (const p of o.peers.slice(0, ROOM_SIZE)) {
        if (!Array.isArray(p) || !isId(p[0]) || !isLook(p[1])) continue;
        peers.push([p[0], p[1], looksLikePose(p[2]) ? p[2] : null, cleanWear(p[3]), p[4] === 1, isBoard(p[5]) ? p[5] : '']);
      }
      return { t: 'hi', id: o.id, look: o.look, peers };
    }
    case 'join':
      return isId(o.id) && isLook(o.look) ? { t: 'join', id: o.id, look: o.look } : null;
    case 'p':
      return isId(o.id) && looksLikePose(o.p) ? { t: 'p', id: o.id, p: o.p } : null;
    case 'w': {
      const w = cleanWear(o.w);
      return isId(o.id) && w ? { t: 'w', id: o.id, w } : null;
    }
    case 'a':
      return isId(o.id) && (o.a === 0 || o.a === 1) ? { t: 'a', id: o.id, a: o.a === 1 } : null;
    case 'b':
      return isId(o.id) && isBoard(o.b) ? { t: 'b', id: o.id, b: o.b } : null;
    case 'bye':
      return isId(o.id) ? { t: 'bye', id: o.id } : null;
    case 'full':
      return { t: 'full' };
    case 'old':
      return { t: 'old' };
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

/** What a visitor says: how they are now, what they've got on, whether they're looking, about the line for a game, or in the chat */
export type FromVisitor = { p: string } | { w: Wear } | { a: 0 | 1 } | { n: number } | { g: 1 } | { e: 0 | 1 | -1 } | { b: string } | { m: string };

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
  if ('a' in o) return o.a === 0 || o.a === 1 ? { a: o.a } : null;
  if ('e' in o) return o.e === 0 || o.e === 1 || o.e === -1 ? { e: o.e } : null;
  if ('b' in o) return isBoard(o.b) ? { b: o.b } : null;
  if ('m' in o) {
    const m = cleanChat(o.m);
    return m ? { m } : null;
  }
  if ('w' in o) {
    const w = cleanWear(o.w);
    return w && { w };
  }
  return looksLikePose(o.p) ? { p: o.p } : null;
}
