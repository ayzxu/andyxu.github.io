/* chessPlay — the game on the stone chess table, as things that move. A
   new position is worked back to the move that made it (a piece from here
   to there; what it took; a rook going round its king; a pawn turned into
   a queen), and the move to a timeline: a hand out to the piece, the piece
   lifted and carried over and set down, whatever it took knocked off the
   board to lie beside it, the hand back. Pure (no three.js): the table
   draws what this says, and whoever's moving reaches where it says. */

import { chessLive, START_POSITION } from '../../lib/chessLive';

/** The board's squares (m), the table top's height, and how much bigger the
    pieces are than the 55 mm set their shapes were drawn for */
export const SQUARE = 0.068;
export const TOP = 0.76;
export const PIECE_SCALE = SQUARE / 0.055;
/** How tall each piece stands (m, before PIECE_SCALE), and how wide its foot is */
export const PIECE_TOP: Record<string, number> = { p: 0.042, r: 0.045, n: 0.054, b: 0.063, q: 0.071, k: 0.079 };
const FOOT = 0.02 * PIECE_SCALE;
/** How far over a piece's head the palm of the hand holding it is (m) */
export const PALM_OVER = 0.035;

/* --- From one position to the next ---------------------------------------- */

/** The 64 squares of a position, a8 first (as FEN has them): the piece's
    letter (upper case white), or null. Null for anything that isn't a board. */
export function boardOf(fen: string): (string | null)[] | null {
  const rows = fen.split(' ')[0].split('/');
  if (rows.length !== 8) return null;
  const out: (string | null)[] = [];
  for (const row of rows) {
    let n = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') {
        for (let k = 0; k < Number(ch); k++) out.push(null);
        n += Number(ch);
      } else if ('prnbqkPRNBQK'.includes(ch)) {
        out.push(ch);
        n++;
      } else return null;
    }
    if (n !== 8) return null;
  }
  return out;
}

const isWhite = (p: string) => p !== p.toLowerCase();
export const squareName = (i: number) => 'abcdefgh'[i % 8] + String(8 - Math.floor(i / 8));
export const squareIndex = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

/** A piece picked up at one square and put down at another */
export type Hop = { piece: string; from: number; to: number };
export type TableMove = {
  white: boolean;
  /** the piece moved (and, castling, the rook after it) */
  hops: Hop[];
  /** what was taken, and where it stood (not where the taker lands, en passant) */
  captured: { piece: string; at: number } | null;
  /** what the pawn became */
  promote: string | null;
};

/**
 * The move that takes one position to the next, or null if no single move
 * does (a new game, a jump through the moves, anything unexpected): then
 * the pieces are just set out as they stand.
 */
export function tableMove(prev: string, next: string): TableMove | null {
  const a = boardOf(prev);
  const b = boardOf(next);
  if (!a || !b) return null;
  const turn = prev.split(' ')[1];
  if ((turn !== 'w' && turn !== 'b') || next.split(' ')[1] === turn) return null;
  const white = turn === 'w';
  const mine = (p: string | null) => p !== null && isWhite(p) === white;
  const left: number[] = [];
  const came: number[] = [];
  const gone: number[] = [];
  for (let i = 0; i < 64; i++) {
    if (a[i] === b[i]) continue;
    if (mine(a[i]) && !mine(b[i])) left.push(i);
    else if (mine(b[i])) came.push(i);
    else if (a[i] !== null && b[i] === null) gone.push(i);
    else return null;
  }
  if (left.length === 1 && came.length === 1) {
    const [from] = left;
    const [to] = came;
    const piece = a[from]!;
    const landed = b[to]!;
    const pawn = piece.toLowerCase() === 'p';
    if (landed !== piece && !(pawn && (to < 8 || to >= 56))) return null;
    let captured: TableMove['captured'] = null;
    if (a[to] !== null) {
      if (mine(a[to]) || gone.length) return null;
      captured = { piece: a[to]!, at: to };
    } else if (gone.length === 1) {
      // en passant: the pawn beside where it came from, under where it went
      const at = gone[0];
      if (!pawn || a[at]!.toLowerCase() !== 'p' || at % 8 !== to % 8 || Math.floor(at / 8) !== Math.floor(from / 8)) return null;
      captured = { piece: a[at]!, at };
    } else if (gone.length) return null;
    return { white, hops: [{ piece, from, to }], captured, promote: landed !== piece ? landed : null };
  }
  if (left.length === 2 && came.length === 2 && !gone.length) {
    // castling: the king two squares along its rank, the rook over it
    const k = left.find((i) => a[i]!.toLowerCase() === 'k');
    const r = left.find((i) => a[i]!.toLowerCase() === 'r');
    const kTo = came.find((i) => b[i]!.toLowerCase() === 'k');
    const rTo = came.find((i) => b[i]!.toLowerCase() === 'r');
    if (k === undefined || r === undefined || kTo === undefined || rTo === undefined) return null;
    if (a[kTo] !== null && kTo !== r) return null;
    if (Math.floor(k / 8) !== Math.floor(kTo / 8) || Math.abs(k - kTo) !== 2) return null;
    return { white, hops: [{ piece: a[k]!, from: k, to: kTo }, { piece: a[r]!, from: r, to: rTo }], captured: null, promote: null };
  }
  return null;
}

/* --- Where things are on the table ----------------------------------------- */

export type Spot = { x: number; y: number; z: number };

/** The middle of a square on the table top, in the table's own space: you
    sit at +z, with your colour on your side */
export function squareAt(i: number, userWhite: boolean, out: Spot = { x: 0, y: 0, z: 0 }): Spot {
  const flip = userWhite ? 1 : -1;
  out.x = ((i % 8) - 3.5) * SQUARE * flip;
  out.y = TOP;
  out.z = (Math.floor(i / 8) - 3.5) * SQUARE * flip;
  return out;
}

/** The square under a point of the table top (its own space), or −1 off the board */
export function squareUnder(x: number, z: number, userWhite: boolean): number {
  const flip = userWhite ? 1 : -1;
  const f = Math.floor((x * flip) / SQUARE + 4);
  const r = Math.floor((z * flip) / SQUARE + 4);
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f;
}

const START_COUNT: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const TRAY_ORDER = ['n', 'n', 'b', 'b', 'r', 'r', 'q'];

/** How many of each piece a side has lost (never less than none: a
    promoted queen doesn't un-take a pawn, but near enough) */
export function takenOf(board: (string | null)[]): Record<string, number> {
  const have: Record<string, number> = {};
  for (const p of board) if (p) have[p] = (have[p] ?? 0) + 1;
  const out: Record<string, number> = {};
  for (const kind of Object.keys(START_COUNT)) {
    for (const p of [kind, kind.toUpperCase()]) out[p] = Math.max(0, START_COUNT[kind] - (have[p] ?? 0));
  }
  return out;
}

/** Where the n-th taken piece of a kind lies beside the board: white's
    losses down one side of it, black's down the other, each kind with its
    own places (so nothing shuffles along when another joins it) */
export function trayAt(piece: string, n: number, out: Spot = { x: 0, y: 0, z: 0 }): Spot {
  const side = isWhite(piece) ? 1 : -1;
  const kind = piece.toLowerCase();
  out.y = TOP;
  if (kind === 'p') {
    out.x = side * 0.365;
    out.z = (Math.min(n, 7) - 3.5) * 0.05;
  } else {
    let slot = TRAY_ORDER.indexOf(kind);
    if (slot < 0) slot = 6;
    slot = Math.min(slot + n, TRAY_ORDER.lastIndexOf(kind) < 0 ? 6 : TRAY_ORDER.lastIndexOf(kind));
    out.x = side * 0.425;
    out.z = (slot - 3) * 0.055;
  }
  return out;
}

/* --- The move, in time ----------------------------------------------------- */

/** Seconds: the hand out to the first piece; from one piece to the next,
    castling; the hand back; and what's taken, through the air to the tray */
export const REACH = 0.3;
const BETWEEN = 0.24;
export const BACK = 0.36;
export const KNOCK = 0.46;
/** How high a carried piece clears the board (m): over a pawn's head */
const CARRY = 0.07;

export type Timeline = {
  move: TableMove;
  userWhite: boolean;
  /** when each hop's piece is taken hold of, and set down */
  grips: { grasp: number; land: number }[];
  /** the moment the move is made: the (first) piece on its square */
  contact: number;
  end: number;
};

export function timelineOf(move: TableMove, userWhite: boolean): Timeline {
  const grips: Timeline['grips'] = [];
  let t = REACH;
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 0, y: 0, z: 0 };
  for (const h of move.hops) {
    squareAt(h.from, userWhite, a);
    squareAt(h.to, userWhite, b);
    // (a long move takes a little longer than a short one, not much)
    const land = t + 0.24 + 0.42 * Math.hypot(b.x - a.x, b.z - a.z);
    grips.push({ grasp: t, land });
    t = land + BETWEEN;
  }
  const last = grips[grips.length - 1].land;
  return { move, userWhite, grips, contact: grips[0].land, end: Math.max(last + BACK, move.captured ? grips[0].land + KNOCK : 0) };
}

const ease = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};

/** Where hop `k`'s piece is, `t` seconds in: on its square, in the air, on its new one */
export function hopAt(tl: Timeline, k: number, t: number, out: Spot = { x: 0, y: 0, z: 0 }): Spot {
  const h = tl.move.hops[k];
  const g = tl.grips[k];
  if (t <= g.grasp) return squareAt(h.from, tl.userWhite, out);
  if (t >= g.land) return squareAt(h.to, tl.userWhite, out);
  const u = (t - g.grasp) / (g.land - g.grasp);
  const e = ease(u);
  const from = squareAt(h.from, tl.userWhite, { x: 0, y: 0, z: 0 });
  squareAt(h.to, tl.userWhite, out);
  out.x = from.x + (out.x - from.x) * e;
  out.z = from.z + (out.z - from.z) * e;
  // up quickly, across, and down onto the square (not a floaty arc: set down)
  out.y = TOP + CARRY * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08)), 0.7);
  return out;
}

/**
 * Where the mover's hand is, and how much of it is the move's (0: wherever
 * it rests): out to the piece, on it as it's carried, across to the rook
 * when castling, and away once the last piece is down. The point is the
 * top of the piece, where the fingers have it.
 */
export function handAt(tl: Timeline, t: number, out: Spot & { w: number } = { x: 0, y: 0, z: 0, w: 0 }): Spot & { w: number } {
  const { hops } = tl.move;
  // (the palm over the piece's head, the fingers down round it: not through it)
  const top = (k: number) => PIECE_TOP[hops[k].piece.toLowerCase()] * PIECE_SCALE + PALM_OVER;
  let k = 0;
  while (k + 1 < hops.length && t > tl.grips[k].land + BETWEEN * 0.35) k++;
  const g = tl.grips[k];
  hopAt(tl, k, t, out);
  out.y += top(k);
  if (k > 0 && t < g.grasp) {
    // from the king, set down, across to the rook
    const u = ease((t - (tl.grips[k - 1].land + BETWEEN * 0.35)) / (BETWEEN * 0.65));
    const was = hopAt(tl, k - 1, t, { x: 0, y: 0, z: 0 });
    was.y += top(k - 1);
    out.x = was.x + (out.x - was.x) * u;
    out.z = was.z + (out.z - was.z) * u;
    out.y = was.y + (out.y - was.y) * u + 0.03 * Math.sin(Math.PI * u);
    out.w = 1;
    return out;
  }
  if (k === 0 && t < g.grasp) {
    // coming in from above the piece, not through its neighbours
    const u = ease(t / g.grasp);
    out.y += 0.05 * (1 - u);
    out.w = u;
    return out;
  }
  const last = tl.grips[hops.length - 1].land;
  if (t > last) {
    const u = ease((t - last) / BACK);
    out.y += 0.05 * u;
    out.w = 1 - u;
    return out;
  }
  out.w = 1;
  return out;
}

/** What was taken, knocked off its square as the taker lands: through the
    air to its place beside the board, turning over as it goes (`roll`,
    radians), with a little bounce as it lands. Null until it's hit. */
export function knockedAt(tl: Timeline, t: number, slot: number, out: Spot & { roll: number } = { x: 0, y: 0, z: 0, roll: 0 }): (Spot & { roll: number }) | null {
  const c = tl.move.captured;
  if (!c || t < tl.contact) return null;
  const u = Math.min(1, (t - tl.contact) / KNOCK);
  const from = squareAt(c.at, tl.userWhite, { x: 0, y: 0, z: 0 });
  trayAt(c.piece, slot, out);
  out.x = from.x + (out.x - from.x) * u;
  out.z = from.z + (out.z - from.z) * u;
  // (one arc to 82% of the way, then a hop a fifth as high)
  const arc = u < 0.82 ? Math.sin((Math.PI * u) / 0.82) * 0.11 : Math.sin((Math.PI * (u - 0.82)) / 0.18) * 0.012;
  out.y = TOP + arc;
  out.roll = u < 0.82 ? (u / 0.82) * Math.PI * 2 : 0;
  return out;
}

/** A king in check rocks on its square (radians, `t` seconds since the
    move landed); a king that's lost goes over and lies there (to a quarter turn) */
export function kingTilt(t: number, lost: boolean): number {
  if (t < 0) return 0;
  if (!lost) return 0.2 * Math.exp(-4.5 * t) * Math.sin(24 * t);
  const fall = 0.42;
  if (t < fall) return (Math.PI / 2) * Math.pow(t / fall, 2.2);
  // (a bounce off the stone as it lands)
  return Math.PI / 2 - 0.16 * Math.exp(-9 * (t - fall)) * Math.abs(Math.sin(26 * (t - fall)));
}
/** How far a tipped piece's foot lifts its middle off the stone (m) */
export const tiltLift = (tilt: number) => FOOT * Math.abs(Math.sin(tilt));

/* --- The table's state ------------------------------------------------------ */

/** Seconds a king takes to go over, after the move that ended it lands */
const TOPPLE_AFTER = 0.5;

export const tablePlay = {
  /** the position the pieces are set out from (the one before, during a move) */
  base: START_POSITION,
  userWhite: true,
  /** the move being made, and how far through */
  anim: null as (Timeline & { t: number; sounded: boolean }) | null,
  /** who's making it */
  mover: null as 'user' | 'andy' | null,
  /** seconds since the last move landed (for the king's rocking, or its fall) */
  since: 99,
  /** the position's version last taken in, and the frame last stepped */
  seen: -1,
  frame: -1,
  /** 0 … 1: the view pushed in on the board (something taken, or it's over) */
  punch: 0,
  /** 0 … 1: how far you're leant in over the board, reaching (the view goes in with you) */
  lean: 0,
  /** the last move's squares, to mark on the board (−1: none) */
  last: [-1, -1] as [number, number],
  /** bumped whenever what's drawn must be set out again */
  dirty: 0,
};

export function resetTable() {
  Object.assign(tablePlay, { base: chessLive.fen, userWhite: chessLive.userColor === 'white', anim: null, mover: null, since: 99, seen: chessLive.version, punch: 0, last: [-1, -1] });
  tablePlay.dirty++;
}

/**
 * The table's frame: takes in a new position (as a move to play out, or
 * set straight out), and runs the move. Whoever draws or reaches calls
 * this first; it steps once a frame however many do (`frame`: any number
 * that's the same for all of a frame's callers). `still`: no motion, the
 * pieces are just put where they go. `sound`: called as the piece lands.
 */
export function stepTable(frame: number, dt: number, still: boolean, sound?: (name: string) => void) {
  const T = tablePlay;
  if (frame === T.frame) return;
  T.frame = frame;
  if (T.seen !== chessLive.version) {
    T.seen = chessLive.version;
    // (whatever was in the air is down)
    if (T.anim) finish(sound);
    const userWhite = chessLive.userColor === 'white';
    const move = userWhite === T.userWhite ? tableMove(T.base, chessLive.fen) : null;
    T.userWhite = userWhite;
    if (move && !still) {
      T.anim = { ...timelineOf(move, userWhite), t: 0, sounded: false };
      T.mover = move.white === userWhite ? 'user' : 'andy';
      T.last = [move.hops[0].from, move.hops[0].to];
    } else {
      T.base = chessLive.fen;
      T.anim = null;
      T.mover = null;
      T.last = move ? [move.hops[0].from, move.hops[0].to] : [-1, -1];
      T.since = move ? 0 : 99;
      if (move && chessLive.state.sound) sound?.(chessLive.state.sound);
    }
    T.dirty++;
  }
  const a = T.anim;
  if (a) {
    a.t += dt;
    if (!a.sounded && a.t >= a.contact) {
      a.sounded = true;
      T.since = a.t - a.contact;
      if (chessLive.state.sound) sound?.(chessLive.state.sound);
    }
    if (a.t >= a.end) finish(sound);
    T.dirty++;
  }
  T.since += dt;
  // the view comes in on a capture as it lands, and stays in when it's over
  const over = chessLive.state.over !== null && T.since > 0.2 && T.since < 6;
  const taking = !!a && !!a.move.captured && a.t > a.contact - 0.15 && a.t < a.contact + 0.5;
  T.punch += ((over ? 1 : taking ? 0.55 : 0) - T.punch) * Math.min(1, dt * (over || taking ? 7 : 2.2));
  if (T.since < TOPPLE_AFTER + 1.4) T.dirty++;
}

function finish(sound?: (name: string) => void) {
  const T = tablePlay;
  const a = T.anim;
  if (!a) return;
  if (!a.sounded) {
    T.since = 0;
    if (chessLive.state.sound) sound?.(chessLive.state.sound);
  }
  // (set out as that move left it: the newest position may be a move on from there)
  T.base = after(T.base, a.move) ?? chessLive.fen;
  T.anim = null;
  T.mover = null;
  T.dirty++;
}

/** The board after a move, as a position's first field (the rest of the
    FEN from the live game when it's the same board, or a stand-in) */
function after(prev: string, m: TableMove): string | null {
  const b = boardOf(prev);
  if (!b) return null;
  if (m.captured) b[m.captured.at] = null;
  for (const h of m.hops) b[h.from] = null;
  m.hops.forEach((h, k) => (b[h.to] = k === 0 && m.promote ? m.promote : h.piece));
  let out = '';
  for (let r = 0; r < 8; r++) {
    let gap = 0;
    for (let f = 0; f < 8; f++) {
      const p = b[r * 8 + f];
      if (!p) gap++;
      else {
        if (gap) out += gap;
        gap = 0;
        out += p;
      }
    }
    if (gap) out += gap;
    if (r < 7) out += '/';
  }
  const live = chessLive.fen;
  return live.split(' ')[0] === out ? live : `${out} ${m.white ? 'b' : 'w'} - - 0 1`;
}

/** Which king is rocking or going over now, as a square of the base
    position, with its tilt; null if neither */
export function tippedKing(): { at: number; tilt: number } | null {
  const T = tablePlay;
  // (not while the move that did it is still in the air)
  if (T.anim && !T.anim.sounded) return null;
  const s = chessLive.state;
  // (the king in question isn't the one that just moved: it's where it was)
  const board = boardOf(T.base);
  if (!board) return null;
  const king = (white: boolean) => board.indexOf(white ? 'K' : 'k');
  if (s.over === 'user' || s.over === 'andy') {
    const loserWhite = (s.over === 'andy') === T.userWhite;
    return { at: king(loserWhite), tilt: kingTilt(T.since - TOPPLE_AFTER, true) };
  }
  if (s.check && T.since < 1.2) return { at: king(chessLive.fen.split(' ')[1] === 'w'), tilt: kingTilt(T.since, false) };
  return null;
}
