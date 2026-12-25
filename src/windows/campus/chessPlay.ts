/* chessPlay — the game on the stone chess table, as things that move. A
   new position is worked back to the move that made it (a piece from here
   to there; what it took; a rook going round its king; a pawn turned into
   a queen), and the move to a timeline: the piece up off its square, over
   the others and down onto its new one, whatever it took knocked off the
   board to lie beside it. Pure (no three.js): the table draws what this says. */

import { chessLive, START_POSITION } from '../../lib/chessLive';

/** The board's squares (m), the table top's height, and how much bigger the
    pieces are than the 55 mm set their shapes were drawn for */
export const SQUARE = 0.068;
export const TOP = 0.76;
export const PIECE_SCALE = SQUARE / 0.055;
/** How tall each piece stands (m, before PIECE_SCALE), and how wide its foot is */
export const PIECE_TOP: Record<string, number> = { p: 0.042, r: 0.045, n: 0.054, b: 0.063, q: 0.071, k: 0.079 };
const FOOT = 0.02 * PIECE_SCALE;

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

/** Seconds: before the piece lifts (it answers the click at once); between
    the king and the rook, castling; settling after it's down; and what's
    taken, through the air to the tray */
export const REACH = 0.04;
const BETWEEN = 0.1;
export const BACK = 0.14;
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
  /** how what's taken is taken (CAPTURES) */
  style: CaptureStyle;
};

/** The ways a piece is taken: each capture takes the next, round and round */
export const CAPTURES = ['knock', 'slide', 'stomp', 'shatter', 'topple', 'launch', 'spin', 'sink', 'crumble', 'pogo'] as const;
export type CaptureStyle = (typeof CAPTURES)[number];

export function timelineOf(move: TableMove, userWhite: boolean, style: CaptureStyle = 'knock'): Timeline {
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
  // (en passant: the pawn taken isn't where the taker lands, so it's only ever knocked away)
  if (!move.captured || style === 'knock' || move.captured.at !== move.hops[0].to) {
    return { move, userWhite, grips, contact: grips[0].land, end: Math.max(last + BACK, move.captured ? grips[0].land + KNOCK : 0), style: 'knock' };
  }
  // each way of taking has its own run-in and its own length
  const h = move.hops[0];
  const d = Math.hypot(squareAt(h.to, userWhite, b).x - squareAt(h.from, userWhite, a).x, b.z - a.z);
  const [contact, after] = (
    {
      slide: [0.3 + 0.22 * d, 0.6],
      stomp: [0.48 + 0.2 * d, 0.75],
      shatter: [0.34 + 0.3 * d, 0.8],
      topple: [grips[0].land, 0.8],
      launch: [grips[0].land, 0.85],
      spin: [0.44 + 0.3 * d, 0.7],
      sink: [grips[0].land, 0.7],
      crumble: [grips[0].land, 0.85],
      pogo: [0.3 + 0.3 * d, 1.2],
    } as Record<Exclude<CaptureStyle, 'knock'>, [number, number]>
  )[style];
  return { move, userWhite, grips: [{ grasp: REACH, land: contact }], contact, end: contact + after, style };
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

/* --- Ten ways to take a piece ---------------------------------------------- */

/** Where a piece is and how it's held: turned about its own axis (`yaw`),
    tipped by `tilt` toward (dx, dz), and squashed or stretched; `show`: drawn at all */
export type Xf = { x: number; y: number; z: number; yaw: number; tilt: number; dx: number; dz: number; sx: number; sy: number; sz: number; show: boolean };
export const xf = (): Xf => ({ x: 0, y: TOP, z: 0, yaw: 0, tilt: 0, dx: 1, dz: 0, sx: 1, sy: 1, sz: 1, show: true });
const stood = (o: Xf, at: Spot): Xf => {
  o.x = at.x;
  o.y = at.y;
  o.z = at.z;
  o.yaw = o.tilt = 0;
  o.dx = 1;
  o.dz = 0;
  o.sx = o.sy = o.sz = 1;
  o.show = true;
  return o;
};
const TWO_PI = Math.PI * 2;
const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const easeOut = (k: number) => 1 - Math.pow(1 - clamp01(k), 3);
/** a number 0 … 1 that's always the same for the same (i, k): each fragment has its own way to go */
const rnd = (i: number, k: number) => {
  const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const A = { x: 0, y: 0, z: 0 };
const B = { x: 0, y: 0, z: 0 };
const C = { x: 0, y: 0, z: 0 };

/** How flat the piece being taken is (1 stood … near 0 squashed), `v` seconds after it's landed on */
function squash(style: CaptureStyle, v: number): number {
  // (it gives a moment before the weight's on it)
  if (style === 'stomp') return 1 - 0.94 * clamp01((v + 0.04) / 0.06);
  if (style === 'pogo') {
    const hit = (at: number) => clamp01((v - at + 0.04) / 0.06);
    return 1 - 0.4 * hit(0) - 0.3 * hit(0.3) - 0.24 * hit(0.6);
  }
  return 1;
}

/** How long the flattened piece lies under whoever took it before it's flicked away (s after the landing) */
const FLAT: Partial<Record<CaptureStyle, number>> = { stomp: 0.32, pogo: 0.7 };

/**
 * The piece doing the taking, `t` seconds in: how it comes at the other
 * (hopped over, slid along the board, leapt from on high, spinning,
 * bouncing on it) and how it settles after.
 */
export function attackerAt(tl: Timeline, t: number, out: Xf = xf()): Xf {
  const h = tl.move.hops[0];
  const style = tl.style;
  if (style === 'knock' || style === 'topple' || style === 'launch' || style === 'sink' || style === 'crumble') return stood(out, hopAt(tl, 0, t, A));
  const from = squareAt(h.from, tl.userWhite, A);
  const to = squareAt(h.to, tl.userWhite, B);
  const d = Math.hypot(to.x - from.x, to.z - from.z) || 1;
  const ux = (to.x - from.x) / d;
  const uz = (to.z - from.z) / d;
  const hit = tl.contact;
  const v = t - hit;
  const victim = tl.move.captured ? PIECE_TOP[tl.move.captured.piece.toLowerCase()] * PIECE_SCALE : 0;
  /** what it's stood on, once it's landed: the piece under it, as flat as that is by now */
  const under = (FLAT[style] !== undefined && v < FLAT[style]! ? victim * squash(style, Math.max(0, v)) : 0);
  stood(out, v >= 0 ? to : from);
  out.dx = ux;
  out.dz = uz;
  const along = (k: number, backBy = 0) => {
    out.x = from.x + (to.x - from.x) * k - ux * backBy;
    out.z = from.z + (to.z - from.z) * k - uz * backBy;
  };
  if (style === 'slide') {
    // drawn back a touch, leant away; then along the stone into it, leant in; and rocking to a stop
    const WIND = 0.14;
    if (t < WIND) {
      const k = ease(t / WIND);
      along(0, 0.022 * k);
      out.tilt = -0.2 * k;
    } else if (v < 0) {
      const u = (t - WIND) / (hit - WIND);
      along(u * u, 0.022 * (1 - u));
      out.tilt = -0.2 + 0.5 * Math.min(1, u * 2.5);
      // (a knight goes over what's between, low)
      if (h.piece.toLowerCase() === 'n') out.y = TOP + 0.06 * Math.sin(Math.PI * u);
    } else out.tilt = 0.3 * Math.exp(-9 * v) * Math.cos(22 * v);
    return out;
  }
  if (style === 'stomp') {
    // down into a crouch, up high, and down on top of it: flattened a moment by the landing
    const CROUCH = 0.12;
    if (t < CROUCH) {
      const k = ease(t / CROUCH);
      out.sy = 1 - 0.25 * k;
      out.sx = out.sz = 1 + 0.12 * k;
    } else if (v < 0) {
      const u = (t - CROUCH) / (hit - CROUCH);
      along(ease(u));
      out.y = TOP + 0.24 * 4 * u * (1 - u) + victim * squash(style, 0) * u * u * u;
      out.sy = 0.75 + 0.42 * Math.sin(Math.PI * Math.min(1, u * 1.6) * 0.5) - 0.17 * u;
      out.sx = out.sz = 1.12 - 0.17 * Math.min(1, u * 2);
    } else {
      out.y = TOP + under;
      const k = Math.exp(-10 * v) * Math.cos(21 * v);
      out.sy = 1 - 0.3 * k;
      out.sx = out.sz = 1 + 0.16 * k;
    }
    return out;
  }
  if (style === 'shatter') {
    // up, hung a moment at the top, and slammed down
    if (v < 0) {
      const u = clamp01((t - REACH) / (hit - REACH));
      along(ease(u));
      out.y = TOP + 0.17 * Math.sin(Math.PI * Math.pow(u, 1.7));
    } else {
      const k = Math.exp(-11 * v) * Math.cos(24 * v);
      out.sy = 1 - 0.22 * k;
      out.sx = out.sz = 1 + 0.12 * k;
    }
    return out;
  }
  if (style === 'spin') {
    // spun up as it goes over, drilling down onto the square, and spun out to a stop the way it faced
    if (v < 0) {
      const u = clamp01((t - REACH) / (hit - REACH));
      along(ease(u));
      out.y = TOP + CARRY * Math.sin(Math.PI * u);
      out.yaw = TWO_PI * 4 * u * u;
    } else out.yaw = TWO_PI * 4 + TWO_PI * easeOut(v / 0.6);
    return out;
  }
  // pogo: onto it, and twice more, each landing flattening it further
  if (v < 0) {
    const u = clamp01((t - REACH) / (hit - REACH));
    along(ease(u));
    out.y = TOP + 0.11 * 4 * u * (1 - u) + victim * squash(style, 0) * u * u * u;
  } else {
    const bounce = v < 0.6 ? 0.075 * Math.abs(Math.sin((Math.PI * v) / 0.3)) : 0;
    out.y = TOP + under + bounce;
    // (stretched going up, squashed as it lands)
    const k = v < 0.6 ? Math.cos((TWO_PI * v) / 0.3) : Math.exp(-10 * (v - 0.6)) * Math.cos(20 * (v - 0.6));
    out.sy = 1 - 0.14 * k;
    out.sx = out.sz = 1 + 0.08 * k;
  }
  return out;
}

/**
 * The piece being taken, `t` seconds in: stood on its square till it's
 * hit, then off the board whichever way this one goes, to end stood in
 * its place beside the board (`slot`: how many of its kind are there already).
 */
export function victimAt(tl: Timeline, t: number, slot: number, out: Xf = xf()): Xf {
  const c = tl.move.captured!;
  const at = squareAt(c.at, tl.userWhite, A);
  stood(out, at);
  const v = t - tl.contact;
  const style = tl.style;
  if (style === 'knock') {
    const k = knockedAt(tl, t, slot, KN);
    if (!k) return out;
    stood(out, k);
    // (end over end, about the line across the board)
    out.tilt = k.roll;
    out.dx = 0;
    out.dz = 1;
    return out;
  }
  // (flattening starts a moment before the landing)
  if (style === 'stomp' || style === 'pogo') {
    const sy = squash(style, v);
    out.sy = sy;
    out.sx = out.sz = 1 + (1 - sy) * 0.6;
  }
  if (v < 0) return out;
  const tray = trayAt(c.piece, slot, B);
  const h = tl.move.hops[0];
  const from = squareAt(h.from, tl.userWhite, C);
  const d = Math.hypot(at.x - from.x, at.z - from.z) || 1;
  // the way it was hit
  const ux = (at.x - from.x) / d;
  const uz = (at.z - from.z) / d;
  const toTray = (k: number) => {
    out.x = at.x + (tray.x - at.x) * k;
    out.z = at.z + (tray.z - at.z) * k;
  };
  /** flat as a coin, flicked off the square: over and over to its place, filling out again as it lands */
  const flick = (u: number) => {
    const k = clamp01(u);
    toTray(ease(k));
    out.y = TOP + 0.1 * Math.sin(Math.PI * k);
    out.sy = 0.06 + 0.94 * ease(k);
    out.sx = out.sz = 1.56 - 0.56 * ease(k);
    out.tilt = TWO_PI * k;
    out.dx = 0;
    out.dz = 1;
  };
  switch (style) {
    case 'slide': {
      // shunted off across the stone, spinning, rocked by the hit
      const u = clamp01(v / 0.5);
      toTray(easeOut(u));
      out.yaw = TWO_PI * 3 * easeOut(u);
      out.tilt = 0.3 * Math.sin(Math.PI * u);
      out.dx = ux;
      out.dz = uz;
      break;
    }
    case 'stomp':
      if (v >= FLAT.stomp!) flick((v - FLAT.stomp!) / 0.4);
      break;
    case 'pogo':
      if (v >= FLAT.pogo!) flick((v - FLAT.pogo!) / 0.4);
      break;
    case 'shatter':
    case 'crumble': {
      // in pieces (shardAt); then whole again beside the board, growing out of the stone
      const back = style === 'shatter' ? 0.45 : 0.5;
      out.show = v >= back;
      stood(out, tray).show = v >= back;
      const k = ease((v - back) / 0.3);
      out.sy = k;
      out.sx = out.sz = 0.4 + 0.6 * k;
      break;
    }
    case 'topple': {
      // felled: over, away from what hit it; then rolled off on its side, and stood up where it stops
      const FALL = 0.28;
      out.dx = ux;
      out.dz = uz;
      if (v < FALL) out.tilt = (Math.PI / 2) * Math.pow(v / FALL, 2);
      else {
        const u = clamp01((v - FALL) / 0.5);
        toTray(easeOut(u));
        out.yaw = TWO_PI * 2 * easeOut(u);
        out.tilt = (Math.PI / 2) * (1 - ease((u - 0.72) / 0.28));
        out.y = TOP + 0.012 * Math.exp(-14 * (v - FALL)) * Math.abs(Math.sin(30 * (v - FALL)));
      }
      break;
    }
    case 'launch': {
      // sent up at your face, end over end, and down beside the board with a bounce
      const UP = 0.75;
      const u = clamp01(v / UP);
      toTray(u);
      // (a third of a metre: any higher and, from the far ranks, it is out of the top of the view)
      out.y = TOP + 0.32 * 4 * u * (1 - u);
      out.tilt = TWO_PI * 3 * u;
      out.dx = ux;
      out.dz = uz;
      if (v > UP) out.y = TOP + 0.02 * Math.abs(Math.sin(31 * (v - UP))) * (1 - clamp01((v - UP) / 0.1));
      break;
    }
    case 'spin': {
      // whirled away, wide and round, to stop the way it faced
      const u = clamp01(v / 0.6);
      toTray(ease(u));
      const wide = 0.08 * Math.sin(Math.PI * 3 * u) * (1 - u);
      out.x += -uz * wide;
      out.z += ux * wide;
      out.yaw = TWO_PI * 5 * easeOut(u);
      out.y = TOP + 0.022 * Math.sin(Math.PI * u);
      break;
    }
    case 'sink': {
      // swallowed by the board, shaking; and up out of the stone beside it
      const DOWN = 0.32;
      const DEEP = 0.14;
      if (v < DOWN) {
        out.y = TOP - DEEP * ease(v / DOWN);
        out.tilt = 0.16 * Math.sin(34 * v) * (1 - v / DOWN);
      } else {
        stood(out, tray);
        out.show = v >= 0.4;
        out.y = TOP - DEEP * (1 - ease((v - 0.4) / 0.3));
      }
      break;
    }
  }
  return out;
}
const KN = { x: 0, y: 0, z: 0, roll: 0 };

/** How many fragments a way of taking leaves */
export const shardCount = (style: CaptureStyle) => (style === 'shatter' ? 16 : style === 'crumble' ? 12 : 0);

/**
 * Fragment `i` of the piece taken, `t` seconds in (a box, sx by sy by sz
 * metres): burst outward and up off the square to bounce on the board
 * (shatter), or given way from the bottom and dropped in a heap that
 * spreads (crumble); either way gone to nothing before the move's over.
 */
export function shardAt(tl: Timeline, t: number, i: number, out: Xf = xf()): Xf {
  const c = tl.move.captured!;
  const at = squareAt(c.at, tl.userWhite, A);
  stood(out, at);
  const v = t - tl.contact;
  const n = shardCount(tl.style);
  if (v < 0 || i >= n) {
    out.show = false;
    return out;
  }
  const tall = PIECE_TOP[c.piece.toLowerCase()] * PIECE_SCALE;
  const a = rnd(i, 1) * TWO_PI;
  if (tl.style === 'shatter') {
    const out0 = 0.3 + 0.7 * rnd(i, 2);
    const up = 0.9 + 1.2 * rnd(i, 3);
    const h0 = 0.01 + rnd(i, 4) * tall;
    const G = 7;
    // up and out; down onto the board; one low bounce, and it lies there
    const down = (up + Math.sqrt(up * up + 2 * G * h0)) / G;
    const w = v - down;
    out.y = w < 0 ? TOP + h0 + up * v - 0.5 * G * v * v : TOP + Math.max(0, 0.32 * up * w - 0.5 * G * w * w);
    const far = out0 * (w < 0 ? v : down + 0.45 * (1 - Math.exp(-4 * w)) * 0.5);
    out.x = at.x + Math.cos(a) * far;
    out.z = at.z + Math.sin(a) * far;
    out.dx = Math.cos(a);
    out.dz = Math.sin(a);
    out.tilt = (8 + 12 * rnd(i, 5)) * Math.min(v, down + 0.15);
    out.yaw = 5 * v;
    const size = (0.011 + 0.013 * rnd(i, 6)) * (1 - ease((v - 0.42) / 0.33));
    out.sx = size * (0.7 + 0.6 * rnd(i, 7));
    out.sy = size;
    out.sz = size * (0.7 + 0.6 * rnd(i, 8));
    return out;
  }
  // crumble: a slice of it, bottom ones first
  const slice = tall / n;
  const v2 = v - i * 0.016;
  const h0 = i * slice;
  const fall = Math.max(0, v2);
  const y = h0 - 4.9 * fall * fall;
  // (they land in a heap: lower ones under, each a little off the middle)
  const rest = Math.min(i, 3) * slice * 0.5;
  const landed = y <= rest;
  const since = landed ? fall - Math.sqrt(Math.max(0, h0 - rest) / 4.9) : 0;
  out.y = TOP + Math.max(rest, y);
  const far = landed ? (0.012 + 0.05 * rnd(i, 2)) * (1 - Math.exp(-7 * since)) : 0;
  out.x = at.x + Math.cos(a) * far;
  out.z = at.z + Math.sin(a) * far;
  out.yaw = a + 3 * since;
  out.dx = Math.cos(a);
  out.dz = Math.sin(a);
  out.tilt = landed ? 0.5 * rnd(i, 3) * (1 - Math.exp(-9 * since)) : 0;
  const gone = 1 - ease((v - 0.5) / 0.3);
  // (wide at the foot, narrow at the top, as the piece was)
  const wide = (0.03 - 0.016 * (i / n)) * PIECE_SCALE * gone;
  out.sx = out.sz = wide;
  out.sy = slice * 0.9 * gone;
  return out;
}

/** How hard the board's jolted as each way of taking lands (0 … 1) */
const JOLT: Record<CaptureStyle, number> = { knock: 0.15, slide: 0.35, stomp: 0.8, shatter: 1, topple: 0.3, launch: 0.6, spin: 0.25, sink: 0.2, crumble: 0.45, pogo: 0.55 };

/* --- The view of it ---------------------------------------------------------- */

/** The lens you look down on the board through, sat at it (degrees, top to bottom of the view) */
export const SEAT_FOV = 30;
/** How much of the table has to be in the view (m): the board and its border top to bottom, and the taken pieces either side of it */
const SEE_DEEP = 0.8;
/** and with the two of you as well, from their head to your shoulders, looking this much their side of the middle of the board */
const SEE_BOTH = 1.5;
const TOWARD = 0.1;
/** How far from straight down the view's tipped, from your side (rad) */
export const SEAT_TIP = 0.4;
const SEE_WIDE = 0.98;

/**
 * Where the view is from, sat at the table, for a view this shape (width
 * over height): `up` metres over the table top and `back` toward your seat
 * (it's tipped a little from your side) from what it's looking at, which is
 * `ahead` of the middle of the board, toward them. The board's in the
 * middle of the picture with the two of you either end of it, whatever the
 * shape: a phone held upright sees that much anyway, and more. `covered`:
 * how much of the top of the picture there's something over (the title bar).
 *
 * `close`: there isn't the height for that (a phone on its side), so it's
 * the board alone, moved `aside` to your left to be clear of the card.
 * `punch`: 0 … 1, in on the board.
 */
export function seatView(aspect: number, punch = 0, covered = 0, close = false): { up: number; back: number; aside: number; ahead: number } {
  const t = Math.tan((SEAT_FOV * Math.PI) / 360);
  const wide = SEE_WIDE / Math.max(0.3, aspect);
  const deep = close ? SEE_DEEP : SEE_BOTH / (1 - covered);
  const tall = Math.max(deep, wide) * (1 - 0.14 * punch);
  const far = tall / (2 * t);
  // (tipped 23° from straight down: enough to tell a bishop from a pawn by its side, not so much your own head's in the way)
  const tip = SEAT_TIP;
  // what's spare either side of the table in a wide view, half of it given to the card's side
  const spare = tall * aspect - SEE_WIDE;
  return {
    up: far * Math.cos(tip),
    back: far * Math.sin(tip),
    aside: close ? Math.max(0, Math.min(0.34, spare * 0.42)) : 0,
    ahead: close || wide > deep ? 0 : TOWARD + (tall * covered) / 2,
  };
}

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
  /** it's been won, or lost */
  over: false,
  /** 0 … 1: the view pushed in on the board (something taken, or it's over) */
  punch: 0,
  /** 0 … 1: the view shaken by a piece landing hard (dies away at once) */
  jolt: 0,
  /** how many pieces have been taken at this table this visit: which way the next one goes (it starts anywhere in the ten) */
  captures: Math.floor(Math.random() * CAPTURES.length),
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
      T.anim = { ...timelineOf(move, userWhite, move.captured ? CAPTURES[T.captures++ % CAPTURES.length] : 'knock'), t: 0, sounded: false };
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
      if (a.move.captured) T.jolt = JOLT[a.style];
      if (chessLive.state.sound) sound?.(chessLive.state.sound);
    }
    if (a.t >= a.end) finish(sound);
    T.dirty++;
  }
  T.since += dt;
  T.jolt *= Math.exp(-dt * 9);
  // (given up, or out of time: the king goes over now, not when the last move landed)
  const ended = chessLive.state.over !== null;
  if (ended && !T.over && !T.anim && T.since > TOPPLE_AFTER) T.since = 0;
  T.over = ended;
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
