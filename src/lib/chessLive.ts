/* chessLive — the position on Andy Chess's board, for anything else that
   shows it: the stone chess table on the campus mirrors the game you're
   playing (and, sat at it, is the board you play on: it hands the squares
   you click back here). A plain module store (one page, one game). */

export const START_POSITION = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** How the game stands, beyond where the pieces are */
export type ChessState = {
  /** the side to move is in check */
  check: boolean;
  /** it's over: who won (null while it's being played) */
  over: 'user' | 'andy' | 'draw' | null;
  /** how whoever you're playing is taking it (andyMood.ts's moods) */
  mood: string;
  /** the clip for the move that made this position (played as the piece lands) */
  sound: string | null;
};

/** What's marked on the board while you choose a move: squares by name (e4) */
export type ChessMarks = {
  selected: string | null;
  /** where the selected piece can go, and whether it takes something there */
  targets: { square: string; capture: boolean }[];
};

const QUIET: ChessState = { check: false, over: null, mood: 'idle', sound: null };

export const chessLive = {
  /** the position, as FEN */
  fen: START_POSITION,
  /** bumped whenever it changes */
  version: 0,
  /** the side the visitor plays (Andy plays the other) */
  userColor: 'white' as 'white' | 'black',
  state: QUIET,
  marks: { selected: null, targets: [] } as ChessMarks,
  /** a square of the table's board was clicked (set by whoever's running a game there) */
  pick: null as ((square: string) => void) | null,
};

export function publishChess(fen: string, userColor: 'white' | 'black' = chessLive.userColor, state: ChessState = QUIET) {
  // (how he's taking it can change without a move: no new version for that)
  chessLive.state = state;
  if (fen === chessLive.fen && userColor === chessLive.userColor) return;
  chessLive.fen = fen;
  chessLive.userColor = userColor;
  chessLive.version++;
}

export function markChess(marks: ChessMarks) {
  chessLive.marks = marks;
}

/** Who made the move that just changed the position (null for a new game) */
export function lastMover(): 'user' | 'andy' | null {
  if (chessLive.fen === START_POSITION) return null;
  const toMove = chessLive.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  return toMove === chessLive.userColor ? 'andy' : 'user';
}
