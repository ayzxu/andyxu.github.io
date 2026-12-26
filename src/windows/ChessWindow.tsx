/* ChessWindow — "Andy Chess Bot". Play a full game against a client-side engine
   that plays like Andy at ~1900 Chess.com rapid: his real repertoire, and a
   humanizer fitted to the moves he actually plays, mistakes included. Styled to match the 1-bit
   System 1 desktop: dithered dark squares, pixel/VT323 type, mac-button chrome.

   The engine runs in a Web Worker (see useAndyBot); this component owns the game
   state, the board interaction (drag + click-to-move), the move list and result. */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Chess, type Move, type Square } from 'chess.js';
import { playChessSound, type ChessSound } from '../lib/sounds';
import { Chessboard } from 'react-chessboard';
import type { ChessboardOptions } from 'react-chessboard';
import { useAndyBot } from '../chess/useAndyBot';
import type { EngineResult, GameReview, MoveReview } from '../chess/engine/types';
import {
  FROZEN_LINE,
  reactToAndyMove,
  reactToUserMove,
  say,
  type AndyMood,
  type Reaction,
} from '../chess/andyMood';
import AndySprite from '../components/AndySprite';
import { useSettings } from '../lib/settings';
import {
  buildResultCard,
  downloadCard,
  shareOrDownloadCard,
} from '../lib/chessCard';
import { chessLive, publishChess } from '../lib/chessLive';
import { HardToggle, HardWon } from './campus/HardToggle';
import { beatHard, hardVersion, isHard, subscribeHard } from './campus/hardMode';
import { isEditable, keyAction, plyLabel, shownPly, stepView, type ReplayAction } from '../chess/replay';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/* 25%-black dither for dark squares — the classic Macintosh "light gray"
   pattern: mostly white with a sparse grid of black pixels, a subtle 1-bit
   texture that still distinguishes the dark squares from the white ones. */
const DITHER = {
  backgroundColor: '#ffffff',
  backgroundImage: 'repeating-conic-gradient(#000000 0% 25%, #ffffff 0% 100%)',
  backgroundSize: '4px 4px',
} as const;

/* The board's paint for each look (Settings → Appearance). Classic is 1-bit:
   the dither on dark squares, black marks layered over it. Modern is a calm
   blue-gray two-tone with soft, translucent marks in the accent. */
type BoardPaint = {
  light: React.CSSProperties;
  dark: React.CSSProperties;
  /** Merged onto the selected piece's square */
  selected: React.CSSProperties;
  /** Dot on each legal destination (a background layer) */
  moveDot: string;
  /** Mark on a queued premove's two squares (a background layer) */
  premoveMark: string;
  /** Coordinates; classic keeps the library's defaults */
  lightNotation?: React.CSSProperties;
  darkNotation?: React.CSSProperties;
  dropSquare?: React.CSSProperties;
  /** The move that led to a position you've stepped back to */
  lastMove: React.CSSProperties;
};

const CLASSIC_PAINT: BoardPaint = {
  light: { backgroundColor: '#ffffff' },
  dark: DITHER,
  selected: { boxShadow: 'inset 0 0 0 3px #000000' },
  moveDot: 'radial-gradient(circle, #000000 22%, rgba(0,0,0,0) 24%)',
  premoveMark: 'repeating-linear-gradient(45deg, rgba(0,0,0,0.55) 0 2px, rgba(0,0,0,0) 2px 6px)',
  lastMove: { boxShadow: 'inset 0 0 0 2px #000000' },
};

const MODERN_LIGHT = '#dee3e6';
const MODERN_DARK = '#8ca2ad';

const MODERN_PAINT: BoardPaint = {
  light: { backgroundColor: MODERN_LIGHT },
  dark: { backgroundColor: MODERN_DARK },
  // A tint that fills the square without hiding a premove mark under it
  selected: { boxShadow: 'inset 0 0 0 999px rgba(0, 122, 255, 0.34)' },
  moveDot: 'radial-gradient(circle, rgba(29,29,31,0.24) 18%, rgba(29,29,31,0) 20%)',
  premoveMark: 'linear-gradient(rgba(0, 98, 204, 0.3), rgba(0, 98, 204, 0.3))',
  lightNotation: { color: '#5c717c', fontWeight: 600 },
  darkNotation: { color: '#f4f6f7', fontWeight: 600 },
  dropSquare: { boxShadow: 'inset 0 0 0 3px rgba(0, 122, 255, 0.7)' },
  lastMove: { boxShadow: 'inset 0 0 0 999px rgba(255, 204, 0, 0.42)' },
};

/** True for the board's dark squares (a1 is dark). */
function isDarkSquare(sq: Square): boolean {
  return (sq.charCodeAt(0) - 97 + (Number(sq[1]) - 1)) % 2 === 0;
}

/** A mark layered over a square's own paint (over the dither on classic's
    dark squares, so the texture shows underneath). */
function markSquare(sq: Square, layer: string, paint: BoardPaint): React.CSSProperties {
  const base = isDarkSquare(sq) ? paint.dark : paint.light;
  return base.backgroundImage
    ? { backgroundImage: `${layer}, ${base.backgroundImage}`, backgroundSize: `auto, ${base.backgroundSize}` }
    : { backgroundImage: layer };
}

/* --- Premoves ---------------------------------------------------------------
   Like chess.com: while Andy is thinking you can drag (or click) one of your
   pieces to a square it could plausibly reach. It's played the moment Andy
   moves, if it's legal then, and quietly dropped if not. Legality can't be
   judged yet (Andy's move may open a line, or take on the target square, which
   is how premove recaptures work), so only the piece's movement pattern is
   checked here. */

type Premove = { from: Square; to: Square };

const fileIdx = (sq: Square) => sq.charCodeAt(0) - 97;
const rankIdx = (sq: Square) => Number(sq[1]) - 1;

/** Could this piece ever move from -> to, ignoring what's in the way? */
function premovePlausible(g: Chess, from: Square, to: Square, color: 'w' | 'b'): boolean {
  if (from === to) return false;
  const piece = g.get(from);
  if (!piece || piece.color !== color) return false;
  const df = fileIdx(to) - fileIdx(from);
  const dr = rankIdx(to) - rankIdx(from);
  const adf = Math.abs(df);
  const adr = Math.abs(dr);
  switch (piece.type) {
    case 'n':
      return (adf === 1 && adr === 2) || (adf === 2 && adr === 1);
    case 'b':
      return adf === adr;
    case 'r':
      return df === 0 || dr === 0;
    case 'q':
      return adf === adr || df === 0 || dr === 0;
    case 'k': {
      if (adf <= 1 && adr <= 1) return true;
      // Castling, from the king's home square
      const home = color === 'w' ? 'e1' : 'e8';
      return from === home && dr === 0 && adf === 2;
    }
    case 'p': {
      const dir = color === 'w' ? 1 : -1;
      const startRank = color === 'w' ? 1 : 6;
      if (df === 0) return dr === dir || (dr === 2 * dir && rankIdx(from) === startRank);
      return adf === 1 && dr === dir; // a capture, if something's there by then
    }
  }
  return false;
}

/** The position to draw: the real game with the premove shown as played. */
function premoveFen(fen: string, pm: Premove | null): string {
  if (!pm) return fen;
  const g = new Chess(fen);
  const piece = g.get(pm.from);
  if (!piece) return fen;
  g.remove(pm.from);
  const lastRank = piece.color === 'w' ? '8' : '1';
  const promoted = piece.type === 'p' && pm.to[1] === lastRank;
  g.put({ type: promoted ? 'q' : piece.type, color: piece.color }, pm.to);
  // Castling premoves bring the rook along too.
  if (piece.type === 'k' && Math.abs(fileIdx(pm.to) - fileIdx(pm.from)) === 2) {
    const rank = pm.from[1];
    const kingside = fileIdx(pm.to) > fileIdx(pm.from);
    const rookFrom = ((kingside ? 'h' : 'a') + rank) as Square;
    const rookTo = ((kingside ? 'f' : 'd') + rank) as Square;
    const rook = g.get(rookFrom);
    if (rook) {
      g.remove(rookFrom);
      g.put(rook, rookTo);
    }
  }
  return g.fen();
}

/** Premove marking: classic's diagonal hatch (kept over the dither on dark
    squares), or modern's accent tint */
function premoveSquareStyle(sq: Square, paint: BoardPaint): React.CSSProperties {
  return markSquare(sq, paint.premoveMark, paint);
}

type UserColor = 'white' | 'black';
type Outcome = 'andy' | 'user' | 'draw';
type Status =
  | { kind: 'playing' }
  | { kind: 'over'; text: string; outcome: Outcome };

/** Who won a finished game. */
function outcomeOf(game: Chess, userColor: UserColor): Outcome {
  if (!game.isCheckmate()) return 'draw';
  const loser = game.turn() === 'w' ? 'white' : 'black';
  return loser === userColor ? 'andy' : 'user';
}

const END_MOOD: Record<Outcome, AndyMood> = { andy: 'win', user: 'loss', draw: 'draw' };
const END_LINE = { andy: 'win', user: 'loss', draw: 'draw' } as const;

function resultText(game: Chess, userColor: UserColor): string {
  if (game.isCheckmate()) {
    const loser = game.turn() === 'w' ? 'white' : 'black';
    return loser === userColor ? 'Checkmate — Andy wins' : 'Checkmate — you win!';
  }
  if (game.isStalemate()) return 'Stalemate — draw';
  if (game.isInsufficientMaterial()) return 'Draw — insufficient material';
  if (game.isThreefoldRepetition()) return 'Draw — repetition';
  if (game.isDraw()) return 'Draw';
  return 'Game over';
}

/** Pick the clip for a just-played move — one sound per move, Chess.com
    priority order: game end > check > promotion > castle > capture > plain
    move (whose clip differs for the user vs. Andy). `g` must already reflect
    the move. */
function soundForMove(move: Move, g: Chess, byUser: boolean): ChessSound {
  if (g.isGameOver()) return 'game-end';
  if (g.inCheck()) return 'move-check';
  if (move.promotion) return 'promote';
  if (move.flags.includes('k') || move.flags.includes('q')) return 'castle';
  if (move.flags.includes('c') || move.flags.includes('e')) return 'capture';
  return byUser ? 'move-self' : 'move-opponent';
}

/** Pair SAN history into numbered (white, black) rows for the move list. */
function toRows(history: string[]): { n: number; w: string; b?: string }[] {
  const rows: { n: number; w: string; b?: string }[] = [];
  for (let i = 0; i < history.length; i += 2) {
    rows.push({ n: i / 2 + 1, w: history[i], b: history[i + 1] });
  }
  return rows;
}

/** Classic annotation suffix for a move's quality (blank for solid moves). */
function qualityMark(q: MoveReview['quality']): string {
  if (q === 'blunder') return '??';
  if (q === 'mistake') return '?';
  if (q === 'inaccuracy') return '?!';
  return '';
}

/** "12." for a white move, "12…" for a black move. */
function moveLabel(m: MoveReview): string {
  return m.color === 'w' ? `${m.moveNumber}.` : `${m.moveNumber}…`;
}

/** A short, shareable headline from the result text and length. */
function shareHeadline(statusText: string, fullMoves: number): string {
  const moves = `${fullMoves} move${fullMoves === 1 ? '' : 's'}`;
  if (/you win/i.test(statusText)) return `I beat Andy's bot in ${moves}`;
  if (/andy wins/i.test(statusText)) return `Andy's bot got me in ${moves}`;
  if (/draw|stalemate|repetition|insufficient/i.test(statusText)) {
    return `I drew Andy's bot in ${moves}`;
  }
  return `I played Andy's chess bot`;
}

/** Whether a key press is the chess app's to take: its desktop window is the
    front one (or it sits in a panel, as at the campus table), and nothing
    else has the focus: not another window, a menu, or a field being typed in. */
function keysAreOurs(root: HTMLElement): boolean {
  const win = root.closest('.mac-window');
  if (win && !win.querySelector(':scope > .title-bar.active')) return false;
  const focus = document.activeElement;
  if (isEditable(focus)) return false;
  if (!focus || focus === document.body || focus === document.documentElement) return true;
  return (win ?? root).contains(focus);
}

/** The step buttons' glyphs, drawn so they look the same in every font. */
function StepIcon({ action }: { action: ReplayAction }) {
  const flip = action === 'start' || action === 'back';
  const bar = action === 'start' || action === 'live';
  return (
    <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden focusable="false">
      <g transform={flip ? 'matrix(-1 0 0 1 14 0)' : undefined} fill="currentColor">
        <path d={bar ? 'M2 2 9 7 2 12Z' : 'M4 2 11 7 4 12Z'} />
        {bar && <rect x="10" y="2" width="2.4" height="10" />}
      </g>
    </svg>
  );
}

type PromoPiece = 'q' | 'r' | 'b' | 'n';
const PROMO_CHOICES: { type: PromoPiece; name: string; white: string; black: string }[] = [
  { type: 'q', name: 'Queen', white: '\u2655', black: '\u265B' },
  { type: 'r', name: 'Rook', white: '\u2656', black: '\u265C' },
  { type: 'b', name: 'Bishop', white: '\u2657', black: '\u265D' },
  { type: 'n', name: 'Knight', white: '\u2658', black: '\u265E' },
];

/** A pawn move onto the last rank that the rules allow (so it needs a piece). */
function isPromotion(g: Chess, from: Square, to: Square): boolean {
  const piece = g.get(from);
  if (!piece || piece.type !== 'p' || (to[1] !== '8' && to[1] !== '1')) return false;
  return g.moves({ square: from, verbose: true }).some((m) => m.to === to && !!m.promotion);
}

const STEP_BUTTONS: { action: ReplayAction; label: string; key: string }[] = [
  { action: 'start', label: 'Go to the start', key: '↑' },
  { action: 'back', label: 'Back one move', key: '←' },
  { action: 'forward', label: 'Forward one move', key: '→' },
  { action: 'live', label: 'Back to the game', key: '↓' },
];

export default function ChessWindow() {
  const gameRef = useRef(new Chess());
  const gameIdRef = useRef(0); // bumped on New Game to void in-flight bot moves
  const { requestMove, requestAnalysis, thinking, analyzing } = useAndyBot();
  const paint = useSettings().theme === 'modern' ? MODERN_PAINT : CLASSIC_PAINT;

  /* Hard mode, on or off from move to move; it's beaten if it was on for every one of his */
  useSyncExternalStore(subscribeHard, hardVersion);
  const hard = isHard('chess');
  const hardAllRef = useRef(true);
  const [beat, setBeat] = useState<'first' | 'again' | null>(null);

  const [userColor, setUserColor] = useState<UserColor>('white');
  const [fen, setFen] = useState(START_FEN);
  // the campus's chess table shows this game (unless you're sat at it, playing another)
  useEffect(() => {
    if (!chessLive.sat) publishChess(fen, userColor);
  }, [fen, userColor]);
  const [history, setHistory] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>({ kind: 'playing' });
  const [selected, setSelected] = useState<Square | null>(null);
  /* A move queued while Andy thinks, played as soon as he's moved */
  const [premove, setPremove] = useState<Premove | null>(null);
  /* A pawn reached the last rank: waiting for the player to pick its piece */
  const [promoting, setPromoting] = useState<Premove | null>(null);
  /* True when the engine failed to produce a move (worker error or no result)
     — surfaces a Retry button instead of soft-locking on "Andy's move". */
  const [engineError, setEngineError] = useState(false);
  /* Post-game review, computed once per finished game by the engine worker. */
  const [review, setReview] = useState<GameReview | null>(null);
  const reviewedGameId = useRef(-1);
  /* Share-card generation in flight (disables the buttons + shows feedback). */
  const [cardBusy, setCardBusy] = useState(false);
  /* How the Andy sprite is reacting to the last move, and what his speech
     bubble says. Only ever set from move handlers, never derived on a timer. */
  const [reaction, setReaction] = useState<Reaction | null>(null);
  /* What the engine said about Andy's earlier moves this game, so his next
     reaction can tell an eval swing or the moment he leaves his opening book. */
  const prevEvalRef = useRef<number | null>(null);
  const bookRef = useRef<'none' | 'in' | 'left'>('none');
  /* True if he already said something about the player's last move. */
  const spokeRef = useRef(false);
  /* Stepping back through the moves (arrow keys, or the buttons under the
     board): the ply on the board, or null for the live game. Only the board
     looks back; moves are always played from the live position. */
  const [viewPly, setViewPly] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const moveListRef = useRef<HTMLDivElement>(null);

  const isUserTurn = useCallback(() => {
    const turn = gameRef.current.turn() === 'w' ? 'white' : 'black';
    return turn === userColor;
  }, [userColor]);

  const syncFromGame = useCallback(() => {
    const g = gameRef.current;
    setFen(g.fen());
    setHistory(g.history());
    setViewPly(null); // a new move brings the board back to the game
    if (g.isGameOver()) {
      const outcome = outcomeOf(g, userColor);
      setStatus({ kind: 'over', text: resultText(g, userColor), outcome });
      if (outcome === 'user' && hardAllRef.current) setBeat(beatHard('chess') ? 'first' : 'again');
      setReaction({ mood: 'idle', line: say(END_LINE[outcome]) });
    }
  }, [userColor]);

  /* Work out Andy's reaction to the move he just played. A move he has nothing
     to say about leaves his last line up, so something said during a short
     think stays readable until the player moves again. */
  const noteAndyMove = useCallback((mv: Move, res: EngineResult) => {
    const g = gameRef.current;
    if (g.isGameOver()) return; // the result pose takes over
    const searched = res.source !== 'book';
    const next = reactToAndyMove(mv, g, {
      source: res.source,
      evalCp: res.evalCp,
      prevEvalCp: prevEvalRef.current,
      wasInBook: bookRef.current === 'in',
      alreadyReacted: spokeRef.current,
      firstMove: g.history().length === 1,
    });
    if (searched) {
      prevEvalRef.current = res.evalCp;
      bookRef.current = 'left';
    } else if (bookRef.current === 'none') {
      bookRef.current = 'in';
    }
    setReaction((prev) =>
      next.line === null ? { mood: next.mood, line: prev?.line ?? null } : next,
    );
  }, []);

  /* Ask the engine for Andy's reply, then apply it (guarding against a New Game
     started while the worker was thinking). */
  const askAndy = useCallback(async () => {
    const myGameId = gameIdRef.current;
    const g = gameRef.current;
    if (g.isGameOver()) return;
    // Tell the engine what the user just played so it can recognize recaptures
    // (Andy snaps those back instantly) when sampling its think time.
    const verbose = g.history({ verbose: true });
    const last = verbose[verbose.length - 1];
    const lastMove = last
      ? { to: last.to, capture: last.flags.includes('c') || last.flags.includes('e') }
      : undefined;
    const hardNow = isHard('chess');
    hardAllRef.current &&= hardNow;
    try {
      // The whole game, so Andy can see (and steer for or around) repetitions.
      const uci = verbose.map((m) => m.from + m.to + (m.promotion ?? ''));
      const res = await requestMove(g.fen(), lastMove, uci, hardNow);
      if (myGameId !== gameIdRef.current) return; // game was reset mid-think
      if (!res) {
        setEngineError(true);
        return;
      }
      const mv = g.move({ from: res.from, to: res.to, promotion: res.promotion });
      playChessSound(soundForMove(mv, g, false));
      setSelected(null);
      setEngineError(false);
      noteAndyMove(mv, res);
      syncFromGame();
    } catch {
      // Worker error — show a Retry control rather than hanging on "Andy's move"
      if (myGameId === gameIdRef.current) setEngineError(true);
    }
  }, [requestMove, syncFromGame, noteAndyMove]);

  const newGame = useCallback(
    (color: UserColor) => {
      gameIdRef.current += 1;
      gameRef.current = new Chess();
      setUserColor(color);
      setSelected(null);
      setPremove(null);
      setPromoting(null);
      setEngineError(false);
      setStatus({ kind: 'playing' });
      setFen(gameRef.current.fen());
      setHistory([]);
      setViewPly(null);
      prevEvalRef.current = null;
      bookRef.current = 'none';
      spokeRef.current = false;
      hardAllRef.current = isHard('chess') || color === 'white';
      setBeat(null);
      // As Black the greeting comes with Andy's opening move instead.
      setReaction(color === 'white' ? { mood: 'idle', line: say('greeting') } : null);
      playChessSound('game-start');
      // If the user takes Black, Andy (White) opens.
      if (color === 'black') {
        const myGameId = gameIdRef.current;
        requestMove(gameRef.current.fen(), undefined, undefined, isHard('chess'))
          .then((res) => {
            if (myGameId !== gameIdRef.current) return;
            if (!res) {
              setEngineError(true);
              return;
            }
            const mv = gameRef.current.move({
              from: res.from,
              to: res.to,
              promotion: res.promotion,
            });
            playChessSound(soundForMove(mv, gameRef.current, false));
            noteAndyMove(mv, res);
            setFen(gameRef.current.fen());
            setHistory(gameRef.current.history());
            setViewPly(null);
          })
          .catch(() => {
            if (myGameId === gameIdRef.current) setEngineError(true);
          });
      }
    },
    [requestMove, noteAndyMove],
  );

  /* Attempt a user move from -> to. A pawn reaching the last rank asks which
     piece it becomes (a premove still makes a queen). Returns success. */
  const tryUserMove = useCallback(
    (from: Square, to: Square, opts: { premove?: boolean; promotion?: PromoPiece } = {}): boolean => {
      // Gated on whose turn it is, not on the worker being busy: a request
      // left over from the previous game must not lock the new one.
      if (status.kind === 'over' || !isUserTurn()) return false;
      const g = gameRef.current;
      let promo = opts.promotion;
      if (!promo && isPromotion(g, from, to)) {
        if (!opts.premove) {
          setSelected(null);
          setPromoting({ from, to });
          return true;
        }
        promo = 'q';
      }
      let mv: Move;
      try {
        mv = g.move({ from, to, promotion: promo });
      } catch {
        // A premove that Andy's reply made illegal just lapses, silently.
        if (!opts.premove) playChessSound('illegal');
        return false;
      }
      playChessSound(soundForMove(mv, g, true));
      setSelected(null);
      setPromoting(null);
      if (!g.isGameOver()) {
        const next = reactToUserMove(mv, g);
        spokeRef.current = next.line !== null;
        setReaction(next);
      }
      syncFromGame();
      if (!g.isGameOver()) void askAndy();
      return true;
    },
    [status.kind, isUserTurn, syncFromGame, askAndy],
  );

  const myColor = userColor === 'white' ? 'w' : 'b';
  /* Andy's turn: moves become premoves */
  const premoving = status.kind === 'playing' && !isUserTurn();
  /* Andy is thinking about *this* game (not a request left over from the last) */
  const andyThinking = thinking && premoving;

  /* --- Looking back through the moves ------------------------------------ */
  // Each move with the positions before and after it. `history` is what keeps
  // this current (gameRef.current isn't reactive), so it stays a dependency.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const moves = useMemo(() => gameRef.current.history({ verbose: true }), [history]);
  const total = history.length;
  const shown = shownPly(viewPly, total);
  const reviewing = shown < total;
  const shownMove = reviewing && shown > 0 ? moves[shown - 1] : undefined;
  const shownFen = shown === 0 ? START_FEN : (moves[shown - 1]?.after ?? fen);

  const replay = useCallback(
    (action: ReplayAction) => {
      const next = stepView(viewPly, total, action);
      if (next === viewPly) return;
      // Stepping forward plays the move's sound, as if it were played again
      if (action === 'forward') {
        const mv = moves[shownPly(next, total) - 1];
        if (mv) playChessSound(soundForMove(mv, new Chess(mv.after), mv.color === myColor));
      }
      setSelected(null);
      setPromoting(null);
      setViewPly(next);
    },
    [viewPly, total, moves, myColor],
  );

  /** Show the position after this ply (from the move list). */
  const jumpTo = useCallback(
    (ply: number) => {
      setSelected(null);
      setViewPly(ply >= total ? null : ply);
    },
    [total],
  );

  // The arrow keys, window-wide while this window is the front one (the
  // board itself never has the focus), unless something else wants them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = keyAction(e.key);
      if (!action || e.defaultPrevented || e.isComposing) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const root = rootRef.current;
      if (!root || !keysAreOurs(root)) return;
      e.preventDefault();
      replay(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replay]);

  // Choosing a promotion: Q, R, B or N picks it, Escape takes the pawn back
  useEffect(() => {
    if (!promoting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const root = rootRef.current;
      if (!root || !keysAreOurs(root)) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') setPromoting(null);
      else if (k === 'q' || k === 'r' || k === 'b' || k === 'n') {
        tryUserMove(promoting.from, promoting.to, { promotion: k });
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [promoting, tryUserMove]);

  // Keep the move on the board in sight in the move list
  useEffect(() => {
    const list = moveListRef.current;
    const cur = list?.querySelector<HTMLElement>('.chess-move-san.current');
    if (!list || !cur) return;
    const top = cur.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top - 4;
    else if (top + cur.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + cur.offsetHeight - list.clientHeight + 4;
    }
  }, [shown, reviewing]);

  const setPremoveIfPlausible = useCallback(
    (from: Square, to: Square): boolean => {
      if (premovePlausible(gameRef.current, from, to, myColor)) {
        setPremove({ from, to });
        setSelected(null);
        return true;
      }
      setPremove(null);
      return false;
    },
    [myColor],
  );

  const onPieceDrop = useCallback(
    ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) => {
      if (!targetSquare) return false;
      if (premoving) return setPremoveIfPlausible(sourceSquare as Square, targetSquare as Square);
      return tryUserMove(sourceSquare as Square, targetSquare as Square);
    },
    [premoving, setPremoveIfPlausible, tryUserMove],
  );

  /* Only your own pieces can be picked up, on either player's turn */
  const canDragPiece = useCallback(
    ({ piece }: { piece: { pieceType: string } }) => piece.pieceType[0] === myColor,
    [myColor],
  );

  /* Right-click anywhere on the board cancels a premove, as on chess.com */
  const onSquareRightClick = useCallback(() => {
    setPremove(null);
    setSelected(null);
  }, []);

  const onSquareClick = useCallback(
    ({ square }: { square: string }) => {
      // Looking back: a click on the board returns to the game
      if (reviewing) {
        setViewPly(null);
        return;
      }
      // Choosing a promotion: a click elsewhere on the board takes the pawn back
      if (promoting) {
        setPromoting(null);
        return;
      }
      if (status.kind === 'over') return;
      const sq = square as Square;
      const g = gameRef.current;

      if (premoving) {
        // Click a piece, then a square: queue it. Anything else cancels.
        if (selected && selected !== sq && setPremoveIfPlausible(selected, sq)) return;
        const own = g.get(sq);
        const pickUp = !!own && own.color === myColor && sq !== selected;
        setPremove(null);
        setSelected(pickUp ? sq : null);
        return;
      }

      const piece = g.get(sq);
      const mine = piece && (piece.color === 'w') === (userColor === 'white');

      if (selected) {
        if (sq === selected) {
          setSelected(null);
          return;
        }
        // Clicking another of your own pieces just switches the selection —
        // don't run it through tryUserMove, which would treat the (always
        // illegal) self-capture as a bad move and play the error sound.
        if (!mine && tryUserMove(selected, sq)) return; // moved
      }
      // (Re)select if the square holds one of the user's pieces.
      setSelected(mine ? sq : null);
    },
    [reviewing, promoting, selected, status.kind, premoving, myColor, setPremoveIfPlausible, userColor, tryUserMove],
  );

  /* Highlight the selected square and its legal destinations in the look's
     paint. On classic's dark squares the dot is layered over the dither so
     the texture is preserved underneath. */
  const squareStyles = useMemo<Record<string, React.CSSProperties>>(() => {
    const styles: Record<string, React.CSSProperties> = {};
    // Looking back: mark the move that led here, and nothing else
    if (reviewing) {
      if (shownMove) {
        styles[shownMove.from] = paint.lastMove;
        styles[shownMove.to] = paint.lastMove;
      }
      return styles;
    }
    if (premove) {
      styles[premove.from] = premoveSquareStyle(premove.from, paint);
      styles[premove.to] = premoveSquareStyle(premove.to, paint);
    }
    if (!selected) return styles;
    styles[selected] = { ...styles[selected], ...paint.selected };
    const moves = gameRef.current.moves({ square: selected, verbose: true });
    for (const m of moves) {
      styles[m.to] = markSquare(m.to, paint.moveDot, paint);
    }
    return styles;
    // `fen` isn't read directly but must stay: it forces the legal-move dots to
    // recompute whenever the position changes (gameRef.current isn't reactive).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, fen, premove, paint, reviewing, shownMove]);

  const options: ChessboardOptions = useMemo(
    () => ({
      // While a premove waits, it's drawn as if already played.
      position: reviewing ? shownFen : premoveFen(fen, promoting ?? premove),
      boardOrientation: userColor,
      allowDragging: status.kind === 'playing' && !reviewing && !promoting,
      canDragPiece,
      onSquareRightClick,
      allowDrawingArrows: false,
      showNotation: true,
      animationDurationInMs: 150,
      darkSquareStyle: paint.dark,
      lightSquareStyle: paint.light,
      darkSquareNotationStyle: paint.darkNotation,
      lightSquareNotationStyle: paint.lightNotation,
      dropSquareStyle: paint.dropSquare,
      squareStyles,
      onPieceDrop,
      onSquareClick,
    }),
    [fen, premove, promoting, reviewing, shownFen, userColor, status.kind, squareStyles, onPieceDrop, onSquareClick, canDragPiece, onSquareRightClick, paint],
  );

  /* Andy has moved: play the queued premove straight away, if it's legal now. */
  useEffect(() => {
    if (!premove || status.kind !== 'playing' || !isUserTurn()) return;
    const pm = premove;
    setPremove(null);
    tryUserMove(pm.from, pm.to, { premove: true });
  }, [premove, status.kind, isUserTurn, tryUserMove, fen]);

  // A finished game leaves nothing queued.
  useEffect(() => {
    if (status.kind === 'over') setPremove(null);
  }, [status.kind]);

  // Start a fresh game on first mount — coin-flip for color, like a real pairing.
  useEffect(() => {
    newGame(Math.random() < 0.5 ? 'white' : 'black');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Re-ask the engine after a worker failure. */
  const retryAndy = useCallback(() => {
    setEngineError(false);
    void askAndy();
  }, [askAndy]);

  /* When a game ends, ask the worker to review it — once per game. Resetting
     to a new game (status back to 'playing') clears the previous review. */
  useEffect(() => {
    if (status.kind !== 'over') {
      setReview(null);
      return;
    }
    const gid = gameIdRef.current;
    if (reviewedGameId.current === gid) return;
    reviewedGameId.current = gid;
    const hist = gameRef.current.history();
    if (hist.length === 0) return;
    requestAnalysis(hist, userColor)
      .then((r) => {
        if (gid === gameIdRef.current) setReview(r);
      })
      .catch(() => {
        /* leave review null — the panel falls back to the plain result */
      });
  }, [status.kind, userColor, requestAnalysis]);

  /* Build and share/download the result card. */
  const handleShare = useCallback(
    async (mode: 'share' | 'download') => {
      if (status.kind !== 'over') return;
      setCardBusy(true);
      try {
        const fullMoves = Math.ceil(gameRef.current.history().length / 2);
        const headline = shareHeadline(status.text, fullMoves);
        const sublines = review
          ? [
              `Your accuracy ${review.userAccuracy}%   ·   Andy ${review.andyAccuracy}%`,
              `${review.counts.blunders} blunders · ${review.counts.mistakes} mistakes · ${review.counts.inaccuracies} inaccuracies`,
            ]
          : [status.text];
        const blob = await buildResultCard({
          fen: gameRef.current.fen(),
          orientation: userColor,
          headline,
          sublines,
          footer: 'andyxu.dev · the bot trained on my real games',
        });
        if (mode === 'download') downloadCard(blob);
        else await shareOrDownloadCard(blob, headline);
      } catch {
        /* swallow — nothing to share if the canvas failed */
      } finally {
        setCardBusy(false);
      }
    },
    [status, review, userColor],
  );

  /* The player's biggest errors, worst first, for the review panel. */
  const biggestMistakes = useMemo<MoveReview[]>(() => {
    if (!review) return [];
    return review.moves
      .filter((m) => m.byUser && (m.quality === 'blunder' || m.quality === 'mistake'))
      .sort((a, b) => b.cpLoss - a.cpLoss)
      .slice(0, 3);
  }, [review]);

  /* Opening positions where the player chose something other than Andy's
     most-played move — the "this is what Andy plays here" overlay. */
  const bookDivergences = useMemo<MoveReview[]>(() => {
    if (!review) return [];
    return review.moves
      .filter((m) => m.byUser && m.andyBook && !m.andyBook.matchedTop)
      .slice(0, 3);
  }, [review]);

  const rows = toRows(history);
  const turnLabel = reviewing
    ? shown === 0
      ? 'Viewing the start'
      : `Viewing ${plyLabel(shown)} ${history[shown - 1]}`
    : status.kind === 'over'
      ? status.text
      : engineError
        ? 'Andy froze up — '
        : andyThinking
          ? premove
            ? 'Andy is thinking… (premove set)'
            : 'Andy is thinking…'
          : isUserTurn()
            ? 'Your move'
            : "Andy's move";

  /* The sprite's pose comes straight from game state: the result once the game
     is over, the thinking pose for exactly as long as the worker is busy, and
     otherwise his reaction to the last move. */
  const andyMood: AndyMood =
    status.kind === 'over'
      ? END_MOOD[status.outcome]
      : engineError
        ? 'frozen'
        : andyThinking
          ? reaction?.mood === 'sweating'
            ? 'sweating'
            : 'thinking'
          : (reaction?.mood ?? 'idle');
  const andyLine =
    status.kind === 'playing' && engineError ? FROZEN_LINE : (reaction?.line ?? null);

  return (
    <div className="chess-app" ref={rootRef}>
      <div className="chess-app-head">
        <div className="win-sub">Andy Chess Bot</div>
        <div className="win-meta">{hard ? 'Hard mode · Andy on his best day' : 'Plays like Andy · ~1900 chess.com rapid'}</div>
      </div>

      <div className="chess-app-body">
        <div className="chess-board-area">
          {/* Fixed-size bar: the bubble hides rather than unmounts, so the
              board below never moves when he starts or stops talking. */}
          <div className="chess-andy">
            <AndySprite mood={andyMood} className="chess-andy-sprite" />
            <div
              className={`chess-andy-bubble${andyLine ? '' : ' empty'}`}
              aria-live="polite"
            >
              <span>{andyLine}</span>
            </div>
          </div>
          <div className="chess-game-board">
            <Chessboard options={options} />
            {promoting && (
              <div className="chess-promo" role="dialog" aria-label="Promote the pawn">
                <div className="chess-promo-title">Promote to</div>
                <div className="chess-promo-row">
                  {PROMO_CHOICES.map((c) => (
                    <button
                      key={c.type}
                      type="button"
                      className="mac-button chess-promo-btn"
                      aria-label={c.name}
                      title={`${c.name} (${c.type.toUpperCase()})`}
                      onClick={() => tryUserMove(promoting.from, promoting.to, { promotion: c.type })}
                    >
                      <span className="chess-promo-glyph" aria-hidden>
                        {userColor === 'white' ? c.white : c.black}
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="mac-button chess-promo-cancel"
                  onClick={() => setPromoting(null)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
          <div className="chess-nav" role="group" aria-label="Step through the moves">
            {STEP_BUTTONS.map(({ action, label, key }) => (
              <button
                key={action}
                type="button"
                className="mac-button chess-nav-btn"
                aria-label={label}
                title={`${label} (${key})`}
                disabled={action === 'start' || action === 'back' ? shown === 0 : !reviewing}
                onClick={() => replay(action)}
              >
                <StepIcon action={action} />
              </button>
            ))}
            <span className="chess-nav-hint" aria-hidden>
              ← → to replay
            </span>
          </div>
          <div className={`chess-status${status.kind === 'over' && !reviewing ? ' over' : ''}`}>
            {turnLabel}
            {reviewing && (
              <button type="button" className="mac-button" onClick={() => setViewPly(null)}>
                Back to game
              </button>
            )}
            {!reviewing && status.kind === 'playing' && engineError && (
              <button type="button" className="mac-button" onClick={retryAndy}>
                Retry
              </button>
            )}
          </div>
        </div>

        <div className="chess-side">
          <div className="chess-controls">
            <button
              type="button"
              className={`mac-button${userColor === 'white' ? ' default' : ''}`}
              onClick={() => newGame('white')}
            >
              Play White
            </button>
            <button
              type="button"
              className={`mac-button${userColor === 'black' ? ' default' : ''}`}
              onClick={() => newGame('black')}
            >
              Play Black
            </button>
            <button
              type="button"
              className="mac-button"
              onClick={() => newGame(Math.random() < 0.5 ? 'white' : 'black')}
            >
              New Game
            </button>
            <HardToggle game="chess" />
          </div>
          <HardWon beat={beat} />

          {status.kind === 'over' && (
            <div className="chess-review">
              {analyzing && !review && (
                <div className="chess-review-pending win-meta">
                  Reviewing the game…
                </div>
              )}
              {review && (
                <>
                  <div className="win-sub chess-review-title">Game Review</div>
                  <div className="chess-review-acc">
                    <span>
                      You <b>{review.userAccuracy}%</b>
                    </span>
                    <span>
                      Andy <b>{review.andyAccuracy}%</b>
                    </span>
                  </div>
                  <div className="chess-review-line">
                    {review.counts.blunders} blunders · {review.counts.mistakes}{' '}
                    mistakes · {review.counts.inaccuracies} inaccuracies
                  </div>
                  {review.bookTotal > 0 && (
                    <div className="chess-review-line">
                      You followed my book on {review.bookMatches}/
                      {review.bookTotal} opening moves
                    </div>
                  )}

                  {bookDivergences.length > 0 && (
                    <div className="chess-review-block">
                      <div className="win-meta chess-review-subhead">
                        Where Andy differs
                      </div>
                      {bookDivergences.map((m) => {
                        const ab = m.andyBook;
                        if (!ab) return null;
                        return (
                          <div key={m.ply} className="chess-review-note">
                            {moveLabel(m)} you played {m.san} — Andy plays{' '}
                            {ab.san} ({ab.sharePct}%)
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {biggestMistakes.length > 0 && (
                    <div className="chess-review-block">
                      <div className="win-meta chess-review-subhead">
                        Biggest slips
                      </div>
                      {biggestMistakes.map((m) => (
                        <div key={m.ply} className="chess-review-note">
                          {moveLabel(m)} {m.san}
                          {qualityMark(m.quality)}
                          {m.bestSan ? ` — engine liked ${m.bestSan}` : ''}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="chess-review-actions">
                    <button
                      type="button"
                      className="mac-button default"
                      disabled={cardBusy}
                      onClick={() => void handleShare('share')}
                    >
                      {cardBusy ? 'Rendering…' : 'Share result'}
                    </button>
                    <button
                      type="button"
                      className="mac-button"
                      disabled={cardBusy}
                      onClick={() => void handleShare('download')}
                    >
                      Save PNG
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="win-meta chess-movelist-title">Moves</div>
          <div className="chess-movelist mac-scroll" ref={moveListRef}>
            {rows.length === 0 ? (
              <div className="chess-move-empty">No moves yet.</div>
            ) : (
              rows.map((r) => (
                <div key={r.n} className="chess-move-row">
                  <span className="chess-move-num">{r.n}.</span>
                  {[r.w, r.b].map((san, i) => {
                    const ply = 2 * r.n - 1 + i;
                    if (san === undefined) return <span key={ply} />;
                    return (
                      <button
                        key={ply}
                        type="button"
                        className={`chess-move-san${reviewing && ply === shown ? ' current' : ''}`}
                        aria-label={`Show the position after ${plyLabel(ply)} ${san}`}
                        onClick={() => jumpTo(ply)}
                      >
                        {san}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <hr className="mac-rule" />

      <div className="chess-howto">
        <div className="win-sub">How it works</div>
        <p>
          This isn&apos;t Stockfish with the difficulty turned down. It&apos;s a
          hand-written engine plus a model of how I actually choose moves, built
          from my real Chess.com games. In the opening it plays my repertoire: every
          position I&apos;ve reached, weighted toward my recent rapid games and the
          lines that worked.
        </p>
        <p>
          Out of book, the engine looks at every legal move three ways: what it
          looks like at a glance, what it looks like after checking the reply, and
          what it really is after a deep search. Like me, the bot doesn&apos;t
          calculate everything equally. Sometimes it glances, sometimes it checks
          the reply, sometimes it really calculates, depending on the position, and
          it leans toward the kinds of moves I like. Its mistakes come from that gap:
          moves that look fine at a glance but lose to a quiet reply.
        </p>
        <p>
          Hard mode is me on the best day I&apos;ve ever had: three moves in five,
          the bot skips all that, looks twice as deep and plays exactly what it
          finds. The other two it plays as usual. That&apos;s your chance.
        </p>
        <p>
          Every one of those weights is fitted to my real games. Stockfish graded
          11,432 of my moves, and the model learned how often I glance versus
          calculate, and what I tend to play, until it predicted my actual moves
          better than the engine&apos;s own top choice does.
        </p>
        <p>
          Even the pauses are modeled on me. The pipeline reads the clock tags
          Chess.com stamps on every move and learns how long I actually spend in
          different positions. The bot snaps off recaptures and book moves, tanks
          in sharp middlegames, and speeds up as the clock runs low, just like I do.
        </p>
        <p className="win-meta">
          Everything runs in your browser in a Web Worker with no server. The book
          and profile rebuild from my latest games, so as I improve, so does the bot.
        </p>
      </div>
    </div>
  );
}
