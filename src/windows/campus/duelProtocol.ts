/* duelProtocol — what people playing each other say: two taking penalties,
   or up to four at one of the other games.

   Shared by the browser (duel.ts, squad.ts) and the match room on Cloudflare
   (server/campus-online, Match). Two to four of them in a room, known by a
   code the campus's room gives them. As with the campus's rooms (onlineProtocol.ts) only
   numbers and a few fixed words travel, nothing typed; each side checks
   what it's sent and clamps it to sense.

   Everything about a kick says which it is (`k`: how many have been taken
   before it), so one that comes late is never taken for the next.

   Player → room, and on to the other player (Move):
     ready  I'm set for kick k; my time to the room and back (ms)
     line   in goal: where on the line, how fast along it, waving or not
     run    running up: how long till I strike it (s, below 0)
     kick   struck: the shot, and how
     dive   in goal, gone for it: the dive, and when from the strike
     by     it's got to the keeper: touched (when and where), or past them
     res    how it ended, as the keeper saw it (theirs is the last word)
     yay    celebrating, this way
     again  another one?
     bye    leaving
     g      anything else a game has to say, as a list of numbers only that
            game knows the meaning of (volleyNet.ts, say); `by` is whose it
            is, put on by the room
   Room → player:
     duel   how things stand: which of the two you are, who's here, which
            match this is and each one's kicks so far
     away   the other's connection has gone (they've a while to come back)
     left   they've left
     full   there are two in here already */

/** An invitation's code: easy to read out, nothing that looks like something else */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const isCode = (s: unknown): s is string => typeof s === 'string' && s.length === CODE_LENGTH && [...s].every((c) => CODE_LETTERS.includes(c));
/** Who you are to the room, so you get your own place back if you drop out: any few letters, new each visit */
export const isToken = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{8,40}$/.test(s);

/** Your place in it: 0 first. (Penalties have two) */
export type Seat = 0 | 1 | 2 | 3;
export const MOST_SEATS = 4;
/** The most numbers a game says at once */
export const MOST_NUMBERS = 64;
export type How = 'goal' | 'saved' | 'post' | 'over' | 'wide';
const HOWS: How[] = ['goal', 'saved', 'post', 'over', 'wide'];
/** A kick kept as a letter: in, saved, or missed */
export const letterOf = (v: How) => (v === 'goal' ? 'g' : v === 'saved' ? 's' : 'm');

/** The shot: vs, vy, vd, the curl, where it crosses (s, y) and when (T) */
export type ShotNumbers = [number, number, number, number, number, number, number];
/** The dive: from, way, hands to (s, y), how long it takes, and when they're up */
export type DiveNumbers = [number, number, number, number, number, number];

export type Move =
  | { t: 'ready'; k: number; r: number }
  | { t: 'line'; k: number; s: number; v: number; w: 0 | 1 }
  | { t: 'run'; k: number; c: number }
  | { t: 'kick'; k: number; shot: ShotNumbers; chip: 0 | 1; hot: 0 | 1 }
  | { t: 'dive'; k: number; d: DiveNumbers; at: number }
  | { t: 'by'; k: number; hit: [number, number, number, number] | null }
  | { t: 'res'; k: number; v: How }
  | { t: 'yay'; k: number; n: number }
  | { t: 'again' }
  | { t: 'bye' }
  | { t: 'g'; d: number[]; by?: Seat };

export type FromMatch = Move | { t: 'duel'; me: Seat; here: boolean[]; game: number; kicks: [string, string] } | { t: 'away' } | { t: 'left' } | { t: 'full' };

/** the longest message either way, in characters */
export const MAX_DUEL = 900;
/** the most a player may send a second */
export const DUEL_RATE = 40;
/** how long the place of someone who's dropped out is kept (s) */
export const GRACE = 25;
/** said now and then to show you're there; the room says the second back by itself */
export const PING = 'ping';
export const PONG = 'pong';
/** seconds between them, and without one before you're let go */
export const PING_EVERY = 5;
export const PING_LOST = 50;
/** no shootout's longer than this (kicks each) */
export const MOST_KICKS = 60;

/** Whose kick it is: they take turns, and turns at going first */
export const kicking = (game: number, taken: number): 0 | 1 => ((game + taken) % 2) as 0 | 1;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** a number, clamped, to a tenth of a millimetre (or a ten-thousandth of a second); NaN if it isn't one */
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, lo, hi) * 1e4) / 1e4 : NaN);
const bit = (v: unknown): 0 | 1 => (v ? 1 : 0);
export const isSeat = (v: unknown): v is Seat => v === 0 || v === 1 || v === 2 || v === 3;
/** A game's own numbers, for a game to go by what it's told: at most `most`
    either way (they come from someone else's page, which can say what it likes) */
export const within = (v: number, most: number) => clamp(v, -most, most);
/** each of a list clamped to its own limits, or null */
function nums(v: unknown, limits: [number, number][]): number[] | null {
  if (!Array.isArray(v) || v.length !== limits.length) return null;
  const out = v.map((x, i) => num(x, limits[i][0], limits[i][1]));
  return out.some(Number.isNaN) ? null : out;
}
const SHOT: [number, number][] = [[-30, 30], [-5, 25], [-40, -4], [-4, 4], [-8, 8], [0, 8], [0.2, 3]];
const DIVE: [number, number][] = [[-1.5, 1.5], [-1, 1], [-3.6, 3.6], [0, 2.8], [0.1, 1], [0, 10]];
const HIT: [number, number][] = [[0, 5], [-5, 5], [0, 4], [-1, 2]];

/** Something a player says, made safe; or null if it makes no sense */
export function cleanMove(raw: unknown): Move | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.t === 'again' || o.t === 'bye') return { t: o.t };
  if (o.t === 'g') {
    if (!Array.isArray(o.d) || !o.d.length || o.d.length > MOST_NUMBERS) return null;
    const d = o.d.map((x) => num(x, -1e6, 1e6));
    if (d.some(Number.isNaN)) return null;
    return isSeat(o.by) ? { t: 'g', d, by: o.by } : { t: 'g', d };
  }
  const k = o.k;
  if (typeof k !== 'number' || !Number.isInteger(k) || k < 0 || k > MOST_KICKS * 2) return null;
  switch (o.t) {
    case 'ready': {
      const r = num(o.r, 0, 3000);
      return Number.isNaN(r) ? null : { t: 'ready', k, r: Math.round(r) };
    }
    case 'line': {
      const s = num(o.s, -1.5, 1.5);
      const v = num(o.v, -3, 3);
      return Number.isNaN(s + v) ? null : { t: 'line', k, s, v, w: bit(o.w) };
    }
    case 'run': {
      const c = num(o.c, -4, 0);
      return Number.isNaN(c) ? null : { t: 'run', k, c };
    }
    case 'kick': {
      const shot = nums(o.shot, SHOT);
      return shot && { t: 'kick', k, shot: shot as ShotNumbers, chip: bit(o.chip), hot: bit(o.hot) };
    }
    case 'dive': {
      const d = nums(o.d, DIVE);
      const at = num(o.at, -1, 4);
      if (!d || Number.isNaN(at)) return null;
      d[1] = Math.sign(d[1]);
      return { t: 'dive', k, d: d as DiveNumbers, at };
    }
    case 'by': {
      if (o.hit === null) return { t: 'by', k, hit: null };
      const hit = nums(o.hit, HIT);
      return hit && { t: 'by', k, hit: hit as [number, number, number, number] };
    }
    case 'res': {
      const v = HOWS.find((x) => x === o.v);
      return v ? { t: 'res', k, v } : null;
    }
    case 'yay': {
      const n = num(o.n, 0, 7);
      return Number.isNaN(n) ? null : { t: 'yay', k, n: Math.round(n) };
    }
    default:
      return null;
  }
}

function parse(text: string): unknown {
  if (text.length > MAX_DUEL) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** What a player said, checked (for the room) */
export const readFromPlayer = (text: string): Move | null => cleanMove(parse(text));

const isKicks = (v: unknown): v is string => typeof v === 'string' && v.length <= MOST_KICKS && /^[gsm]*$/.test(v);

/** What the room said, checked (for the page) */
export function readFromMatch(text: string): FromMatch | null {
  const raw = parse(text);
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  switch (o.t) {
    case 'duel': {
      const { me, here, game, kicks } = o;
      if (!isSeat(me) || !Array.isArray(here) || here.length < 2 || here.length > MOST_SEATS || !Array.isArray(kicks) || !isKicks(kicks[0]) || !isKicks(kicks[1])) return null;
      if (typeof game !== 'number' || !Number.isInteger(game) || game < 0) return null;
      return { t: 'duel', me, here: here.map(Boolean), game, kicks: [kicks[0], kicks[1]] };
    }
    case 'away':
    case 'left':
    case 'full':
      return { t: o.t };
    default:
      return cleanMove(raw);
  }
}
