/* chessNet — chess at the stone table with whoever else is on campus.

   gotNext.ts sends the two of you to a match and together.ts gets you both
   into it, as for any of the games. Here's the game: whose move it is, both
   clocks, a draw offered, giving up, and being cut off. Each of you moves
   your own pieces; the other's page only takes what the rules allow, and
   only on their turn. The table draws it (ChessTable.tsx), TableMatch.tsx
   is what you see over it.

   There's one thing to say, whatever's happened: how the game stands, as
   I have it. How many moves have been played and the last couple of them,
   the time I've got left, and whatever I've got to say about it. It's said
   again every few seconds, so anything lost on the way is made up by the
   next, and somebody who's been cut off is put right as soon as they're
   back. (You take turns, so neither of you can be more than a move behind.)

   Each clock's kept by whoever's it is, and stops as they move, so the time
   a move takes to get to you comes off nobody's. */

import { Chess, type Square } from 'chess.js';
import { squareIndex, squareName } from './chessPlay';
import { within } from './duelProtocol';
import { playTogether, type Net, type TeamGame } from './together';

export type Colour = 'white' | 'black';
/** How it ended */
export type Why = 'mate' | 'stalemate' | 'material' | 'repetition' | 'fifty' | 'agreed' | 'resigned' | 'time' | 'timeDraw' | 'gone' | 'absent';
export type Promotion = 'q' | 'r' | 'b' | 'n';

/** What each of you has for the whole game (s), and on top of it before the clock starts on each one's first move (you've only just sat down) */
export const EACH = 10 * 60;
const SETTLE = 8;
/** Cut off, or never got here: this long to be back before the game's yours (s) */
export const BACK_IN = 60;
/** Their clock's run out, as we have it, and they've not said so: asked about it after this long, and taken as read after this (s) */
const ASK = 3;
const TAKEN = 10;
/** How often how it stands is said anyway (s), and with how many moves */
const BEAT = 4;
const TAIL = 2;

/** What there is to say about it, besides the moves */
const SAY = { nothing: 0, resign: 1, outOfTime: 2, agree: 3, yourTime: 4, tooLong: 5 } as const;

/** the clock, and what looks at it (a test has its own) */
export const chessWires = {
  now: () => performance.now() / 1000,
  every: (f: () => void, s: number): (() => void) => {
    const h = setInterval(f, s * 1000);
    return () => clearInterval(h);
  },
};

const PIECES: (Promotion | undefined)[] = [undefined, 'n', 'b', 'r', 'q'];
export const packMove = (from: string, to: string, promotion?: string) => squareIndex(from) + squareIndex(to) * 64 + Math.max(0, PIECES.indexOf(promotion as Promotion)) * 4096;
export function unpackMove(c: number): { from: Square; to: Square; promotion?: Promotion } | null {
  if (!Number.isInteger(c) || c < 0 || c >= 5 * 4096) return null;
  return { from: squareName(c % 64) as Square, to: squareName(Math.floor(c / 64) % 64) as Square, promotion: PIECES[Math.floor(c / 4096)] };
}

export const chessDuel = {
  on: false,
  /** who you're playing, which of the two seats is yours (world.ts, CHESS_SEAT), and your colour */
  name: '',
  side: 1 as 1 | -1,
  colour: 'white' as Colour,
  /** which match this is (it counts up: another between you, or against somebody else) */
  match: 0,
  game: new Chess(),
  /** every move so far, packed */
  codes: [] as number[],
  over: null as { won: boolean | null; why: Why } | null,
  /** a draw's been offered, and by whom */
  offer: null as 'you' | 'them' | null,
  /** they're cut off, since when (null: they're here) */
  gone: null as number | null,
  /** the game went because your own connection did */
  dropped: false,
  version: 0,
};

const listeners = new Set<() => void>();
export const chessDuelVersion = () => chessDuel.version;
export function subscribeChessDuel(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
function changed() {
  chessDuel.version++;
  listeners.forEach((f) => f());
}

let net: Net | null = null;
/** which game between the two of you (the room's count) */
let round = 0;
/** what each of us had left as of when: yours, theirs */
let left: [number, number] = [EACH, EACH];
let since = 0;
/** what you've to say about it, and when anything was last said, and heard */
let word: number = SAY.nothing;
let saidAt = 0;
let heardAt = 0;
/** how many moves had been played when a draw was last offered (−1: it hasn't been), by you and by them; and when it was last turned down */
let offered: [number, number] = [-1, -1];
let refused: [number, number] = [-1, -1];
let stop: (() => void) | null = null;

const now = () => chessWires.now();
/** Whose move it is, now or after so many */
const colourAt = (n: number): Colour => (n % 2 ? 'black' : 'white');
export const yourMove = () => chessDuel.on && !chessDuel.over && colourAt(chessDuel.codes.length) === chessDuel.colour;
/** and has been long enough that you're thinking about it */
export const pondering = () => yourMove() && now() - since > 6;
/** What's left on a clock (s): 0 yours, 1 theirs */
export function clockOf(who: 0 | 1): number {
  const running = !chessDuel.over && (yourMove() ? 0 : 1) === who;
  return left[who] - (running ? Math.max(0, now() - since) : 0);
}
/** and as it's shown */
export function clockText(s: number): string {
  if (s < 10) return `0:0${Math.max(0, Math.floor(s * 10) / 10).toFixed(1)}`;
  const t = Math.ceil(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** Whether a side could still mate, somehow: not with a king alone, nor with one knight or bishop */
function couldMate(c: 'w' | 'b'): boolean {
  let minor = 0;
  for (const row of chessDuel.game.board())
    for (const p of row) {
      if (!p || p.color !== c || p.type === 'k') continue;
      if (p.type !== 'n' && p.type !== 'b') return true;
      minor++;
    }
  return minor > 1;
}
const letter = (you: boolean) => ((chessDuel.colour === 'white') === you ? 'w' : 'b');

/** How it stands, said */
function say() {
  if (!net) return;
  saidAt = now();
  net.say([round, chessDuel.codes.length, clockOf(0), word, offered[0], refused[0], ...chessDuel.codes.slice(-TAIL)]);
}

function finish(won: boolean | null, why: Why) {
  if (chessDuel.over) return;
  // (stopped where they stand)
  left = [Math.max(0, clockOf(0)), Math.max(0, clockOf(1))];
  since = now();
  chessDuel.over = { won, why };
  chessDuel.offer = null;
}
/** If the last move's ended it */
function settle() {
  const g = chessDuel.game;
  if (!g.isGameOver()) return;
  if (g.isCheckmate()) return finish(g.turn() !== letter(true), 'mate');
  finish(null, g.isStalemate() ? 'stalemate' : g.isInsufficientMaterial() ? 'material' : g.isThreefoldRepetition() ? 'repetition' : 'fifty');
}
/** A clock's run out: lost, unless there's nothing left on the other side to mate with */
function outOfTime(you: boolean) {
  if (couldMate(letter(!you))) finish(!you, 'time');
  else finish(null, 'timeDraw');
}

/** A move onto the board, whoever's; false if it's not one the rules allow */
function make(code: number): boolean {
  const m = unpackMove(code);
  if (!m) return false;
  try {
    chessDuel.game.move(m);
  } catch {
    return false;
  }
  chessDuel.codes.push(code);
  return true;
}
/** The clock's the other's from now (on your first move and theirs, once you've had a moment) */
const passOn = () => void (since = now() + (chessDuel.codes.length < 2 ? SETTLE : 0));

/** Your move. False if it isn't one */
export function playMove(from: string, to: string, promotion?: Promotion): boolean {
  if (!yourMove()) return false;
  const mine = clockOf(0);
  if (mine <= 0 || !make(packMove(from, to, promotion))) return false;
  left[0] = mine;
  passOn();
  // (you've played on: so that's a no to a draw)
  if (chessDuel.offer === 'them') turnDown();
  settle();
  say();
  changed();
  return true;
}
function turnDown() {
  refused[0] = Math.max(refused[0], offered[1]);
  if (chessDuel.offer === 'them') chessDuel.offer = null;
}
/** Whether you can offer one: once a move, and not before it's begun */
export const canOffer = () => chessDuel.on && !chessDuel.over && !chessDuel.offer && chessDuel.codes.length > 1 && offered[0] < chessDuel.codes.length;
export function offerDraw() {
  if (!canOffer()) return;
  offered[0] = chessDuel.codes.length;
  chessDuel.offer = 'you';
  say();
  changed();
}
/** What you make of theirs */
export function answerDraw(yes: boolean) {
  if (chessDuel.offer !== 'them' || chessDuel.over) return;
  if (yes) {
    word = SAY.agree;
    finish(null, 'agreed');
  } else turnDown();
  say();
  changed();
}
export function resignChess() {
  if (!chessDuel.on || chessDuel.over) return;
  word = SAY.resign;
  finish(false, 'resigned');
  say();
  changed();
}

/* --- What the other page says ------------------------------------------------------------------- */

function hear(d: number[], ago: number) {
  if (!chessDuel.on || d.length < 6 || d[0] !== round) return;
  const quiet = now() - heardAt;
  heardAt = now();
  const [, n, clock, their, offer, no, ...codes] = d;
  const had = chessDuel.codes.length;
  const live = !chessDuel.over;
  // the move I haven't got: theirs, on their turn, and one there is
  const moved = n === had + 1 && codes.length > 0 && colourAt(had) !== chessDuel.colour && make(codes[codes.length - 1]);
  if (live && (moved || n === had)) {
    // their clock's as they say (never more than they had)
    const theirs = colourAt(had) !== chessDuel.colour;
    left[1] = Math.min(left[1], Math.max(0, within(clock, EACH)));
    if (moved) {
      // (and mine starts as this gets here)
      passOn();
      settle();
    } else if (theirs && left[1] < EACH) since = now() - ago;
  }
  if (!chessDuel.over) {
    // a draw: offered, or turned down
    if (Number.isInteger(offer) && offer <= chessDuel.codes.length && offer > offered[1]) {
      offered[1] = offer;
      if (offer >= 0 && offer > refused[0]) chessDuel.offer = 'them';
    }
    if (chessDuel.offer === 'you' && Number.isInteger(no) && no >= offered[0]) {
      refused[1] = no;
      chessDuel.offer = null;
    }
    // and what else they've got to say. (It's their page talking: they can give up what's theirs, and no more)
    if (their === SAY.resign) finish(true, 'resigned');
    else if (their === SAY.outOfTime) outOfTime(false);
    else if (their === SAY.agree && offered[0] >= 0 && refused[1] < offered[0]) finish(null, 'agreed');
    else if (their === SAY.yourTime) {
      if (yourMove() && clockOf(0) < 2) flag();
      else say();
    } else if (their === SAY.tooLong && quiet > BACK_IN / 2) finish(false, 'gone');
  }
  // (they've lost track of what I've played: here it is)
  if (n < had && now() - saidAt > 1) say();
  changed();
}
/** Your time's up */
function flag() {
  word = SAY.outOfTime;
  outOfTime(true);
}

/** Every so often: the clocks, whoever's missing, and how it stands */
export function chessTick() {
  if (!chessDuel.on || !net) return;
  const t = now();
  if (!chessDuel.over) {
    const theirs = clockOf(1);
    if (yourMove() && clockOf(0) <= 0) {
      flag();
      say();
      changed();
    } else if (chessDuel.gone !== null && t - chessDuel.gone > BACK_IN) {
      word = SAY.tooLong;
      finish(true, chessDuel.codes.length < 2 ? 'absent' : 'gone');
      changed();
    } else if (!yourMove() && theirs < -ASK) {
      // (they may have moved, and it's on its way: they're asked first)
      if (theirs < -TAKEN) {
        outOfTime(false);
        changed();
      } else if (word !== SAY.yourTime || t - saidAt > 1) {
        word = SAY.yourTime;
        say();
      }
    } else if (word === SAY.yourTime) word = SAY.nothing;
  }
  if (t - saidAt > BEAT) say();
}

/* --- With the rest of it (together.ts) --------------------------------------------------------- */

const theirPlace = (n: Net) => (n.me === 0 ? 2 : 0);
function begin(n: Net, game: number) {
  round = game;
  const c = chessDuel;
  // (turn about, and whoever's white first is the match's to say)
  c.colour = ((n.seed + game) % 2 === 0) === (n.me === 0) ? 'white' : 'black';
  c.game = new Chess();
  c.codes = [];
  c.over = c.offer = null;
  c.match++;
  left = [EACH, EACH];
  since = now() + SETTLE;
  word = SAY.nothing;
  offered = [-1, -1];
  refused = [-1, -1];
  saidAt = heardAt = now();
}
function whoIsHere(n: Net) {
  const c = chessDuel;
  const here = n.who[theirPlace(n)] === 'them';
  if (here) c.name = n.names[theirPlace(n)] || c.name || 'Somebody';
  c.gone = here ? null : (c.gone ?? now());
}
function end() {
  if (!chessDuel.on) return;
  resignChess();
  stop?.();
  stop = null;
  net = null;
  chessDuel.on = false;
  changed();
}
export const chessTogether: TeamGame = {
  start: (n, game) => {
    net = n;
    chessDuel.on = true;
    chessDuel.dropped = false;
    chessDuel.name = 'Somebody';
    chessDuel.gone = null;
    // (first in line has the seat that's yours when you play the Regular)
    chessDuel.side = n.me === 0 ? 1 : -1;
    begin(n, game);
    whoIsHere(n);
    stop?.();
    stop = chessWires.every(chessTick, 0.25);
    changed();
  },
  changed: (n) => {
    whoIsHere(n);
    // (back: this is where we are)
    say();
    changed();
  },
  again: (game) => {
    if (net) begin(net, game);
    changed();
  },
  hear: (d, _by, ago) => hear(d, ago),
  on: () => chessDuel.on,
  end: () => {
    // (not by you: the connection's gone, or it's somebody else's turn)
    chessDuel.dropped = !chessDuel.over;
    end();
  },
  won: () => (chessDuel.over ? chessDuel.over.won === true : null),
  subscribe: subscribeChessDuel,
};
const together = playTogether('chess', chessTogether, true);
export const chessAgain = together.again;
export const chessAsked = together.asked;
/** They'd like another */
export const chessWanted = () => together.link.wanted;
/** Your own connection's gone, and is being picked up again */
export const chessCutOff = () => chessDuel.on && together.link.status !== 'on';
/** Up from the table, and out of the match: given up, if it's still going */
export const leaveChess = end;
