/* onlineProtocol — what the campus and its online room say to each other.

   Shared by the browser (online.ts) and the room server
   (server/campus-online). Only numbers travel: where you are and how
   you're moving, nothing you typed, so there's nothing to moderate. Each
   side checks what it's sent and clamps it to sense.

   Visitor → room:  {"s": State}                  how I am now
   Room → visitor:  {"t":"hi","id","look","peers":[[id, look, State|null]…]}
                    {"t":"join","id","look"}
                    {"t":"s","id","s": State}
                    {"t":"bye","id"}
                    {"t":"full"}                   no room here, try another
*/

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
  /** on foot (or in the air) where others can see them, not riding or in a menu */
  shown: 8,
} as const;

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
  out[S.flags] = clamp(Math.round(s[S.flags]), 0, 15);
  out[S.open] = round(clamp(s[S.open], 0, 1));
  out[S.boost] = round(clamp(s[S.boost], 0, 1));
  out[S.climb] = round(clamp(s[S.climb], -1.6, 1.6));
  out[S.turn] = round(clamp(s[S.turn], -6, 6));
  out[S.airSpeed] = round(clamp(s[S.airSpeed], 0, 120));
  out[S.thrust] = round(clamp(s[S.thrust], 0, 1));
  return out;
}

export type FromRoom =
  | { t: 'hi'; id: number; look: number; peers: [number, number, State | null][] }
  | { t: 'join'; id: number; look: number }
  | { t: 's'; id: number; s: State }
  | { t: 'bye'; id: number }
  | { t: 'full' };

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
    default:
      return null;
  }
}

/** What a visitor said, checked: their state, or null to ignore it */
export function readFromVisitor(text: string): State | null {
  if (text.length > MAX_MESSAGE) return null;
  try {
    const m = JSON.parse(text) as { s?: unknown } | null;
    return m && typeof m === 'object' ? cleanState(m.s) : null;
  } catch {
    return null;
  }
}
