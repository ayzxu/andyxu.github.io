/* chessComData — checks what the public Chess.com API sends back before the
   Fun window uses it (useChessGame). The API is outside this site's control,
   so every field is treated as untrusted: links must point at chess.com,
   names are plain short text, ratings are sane numbers, and a position must
   be a valid FEN. Anything that fails falls back to the defaults. */

import { validateFen } from 'chess.js';

const CHESS_COM_HOSTS = new Set(['chess.com', 'www.chess.com']);
const API_HOST = 'api.chess.com';

/** An https address on one of these hosts, or null. */
function httpsOn(value: unknown, hosts: Set<string>): URL | null {
  if (typeof value !== 'string' || value.length > 500) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !hosts.has(url.hostname)) return null;
    if (url.username || url.password || url.port) return null;
    return url;
  } catch {
    return null;
  }
}

/** A link to a game page on chess.com, safe to put in an href. */
export function gameUrl(value: unknown): string | null {
  return httpsOn(value, CHESS_COM_HOSTS)?.toString() ?? null;
}

/** An address on the API host (the archives list, a PGN), safe to fetch. */
export function apiUrl(value: unknown): string | null {
  return httpsOn(value, new Set([API_HOST]))?.toString() ?? null;
}

/** A Chess.com user name: letters, digits, _ and -, up to 32 characters. */
export function username(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return /^[A-Za-z0-9_-]{1,32}$/.test(name) ? name : null;
}

/** A rating as a whole number in a believable range, or the fallback. */
export function rating(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 4000
    ? value
    : fallback;
}

/** A FEN that chess.js accepts, or null. */
export function fen(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 100) return null;
  return validateFen(value).ok ? value : null;
}

/** A PGN small enough to parse, or null. */
export function pgn(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 200_000 ? value : null;
}

/** The result word the API uses for one side ('win', 'resigned', ...). */
export function resultCode(value: unknown): string | null {
  return typeof value === 'string' && /^[a-z_]{1,32}$/.test(value) ? value : null;
}

export type CheckedGame = {
  url: string;
  white: { username: string; result: string };
  black: { username: string; result: string };
  pgn?: string;
  fen?: string;
};

/** A game object with everything the Fun window reads checked, or null. */
export function checkedGame(raw: unknown): CheckedGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Record<string, unknown>;
  const side = (v: unknown) => {
    if (!v || typeof v !== 'object') return null;
    const s = v as Record<string, unknown>;
    const name = username(s.username);
    const result = resultCode(s.result);
    return name && result ? { username: name, result } : null;
  };
  const url = gameUrl(g.url);
  const white = side(g.white);
  const black = side(g.black);
  if (!url || !white || !black) return null;
  return {
    url,
    white,
    black,
    pgn: pgn(g.pgn) ?? undefined,
    fen: fen(g.fen) ?? undefined,
  };
}

/** The last game in an archive response, checked, or null. */
export function lastGame(raw: unknown): CheckedGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const games = (raw as Record<string, unknown>).games;
  if (!Array.isArray(games) || games.length === 0) return null;
  return checkedGame(games[games.length - 1]);
}

/** The newest monthly archive address in an archives response, or null. */
export function latestArchive(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const list = (raw as Record<string, unknown>).archives;
  if (!Array.isArray(list) || list.length === 0) return null;
  return apiUrl(list[list.length - 1]);
}
