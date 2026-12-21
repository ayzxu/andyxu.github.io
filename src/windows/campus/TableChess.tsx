/* TableChess — the game at the stone chess table, played on the table
   itself: click a piece on the board and then where it goes (the table
   hands the squares over, chessLive.pick), and whoever's sat across from
   you answers with Andy's engine (his repertoire, his mistakes, ~1900).
   This holds the game and says how it stands; the table draws it, the
   pieces carried by hand (ChessTable.tsx, chessPlay.ts). What's on screen
   here is only a small card: who you're playing and what they said, whose
   move it is, the last few moves, and the result when it's over. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess, type Move, type Square } from 'chess.js';
import { useAndyBot } from '../../chess/useAndyBot';
import type { EngineResult } from '../../chess/engine/types';
import { FROZEN_LINE, reactToAndyMove, reactToUserMove, say, type Reaction } from '../../chess/andyMood';
import { chessLive, markChess, publishChess } from '../../lib/chessLive';
import type { ChessSound } from '../../lib/sounds';
import { tablePlay } from './chessPlay';

type UserColor = 'white' | 'black';
type Outcome = 'andy' | 'user' | 'draw';

/** The clip for a move just played (as Andy Chess picks it): `g` already has the move */
function soundFor(move: Move, g: Chess, byUser: boolean): ChessSound {
  if (g.isGameOver()) return 'game-end';
  if (g.inCheck()) return 'move-check';
  if (move.promotion) return 'promote';
  if (move.flags.includes('k') || move.flags.includes('q')) return 'castle';
  if (move.flags.includes('c') || move.flags.includes('e')) return 'capture';
  return byUser ? 'move-self' : 'move-opponent';
}

function outcomeOf(g: Chess, userColor: UserColor): Outcome {
  if (!g.isCheckmate()) return 'draw';
  return (g.turn() === 'w' ? 'white' : 'black') === userColor ? 'andy' : 'user';
}

function resultLine(g: Chess, outcome: Outcome): string {
  if (g.isCheckmate()) return outcome === 'user' ? 'Checkmate. You win' : 'Checkmate';
  if (g.isStalemate()) return 'Stalemate';
  if (g.isInsufficientMaterial()) return 'Draw: not enough left to mate';
  if (g.isThreefoldRepetition()) return 'Draw by repetition';
  return 'Draw';
}

/** Once whatever's in the air on the table is down */
const settled = () =>
  new Promise<void>((done) => {
    const look = () => (tablePlay.anim ? requestAnimationFrame(look) : done());
    look();
  });

const PROMOTE: { piece: 'q' | 'r' | 'b' | 'n'; label: string }[] = [
  { piece: 'q', label: 'Queen' },
  { piece: 'r', label: 'Rook' },
  { piece: 'b', label: 'Bishop' },
  { piece: 'n', label: 'Knight' },
];

export default function TableChess({ touch, onStand }: { touch: boolean; onStand: () => void }) {
  const game = useRef(new Chess());
  const gameId = useRef(0);
  const { requestMove, thinking } = useAndyBot();
  const [userColor, setUserColor] = useState<UserColor>(() => chessLive.userColor);
  const [fen, setFen] = useState(() => game.current.fen());
  const [history, setHistory] = useState<string[]>([]);
  const [over, setOver] = useState<{ outcome: Outcome; text: string } | null>(null);
  const [selected, setSelected] = useState<Square | null>(null);
  const [promoting, setPromoting] = useState<{ from: Square; to: Square } | null>(null);
  const [reaction, setReaction] = useState<Reaction | null>(null);
  const [frozen, setFrozen] = useState(false);
  /** the clip for the move that made the position (the table plays it as the piece lands) */
  const sound = useRef<ChessSound | null>(null);
  const prevEval = useRef<number | null>(null);
  const book = useRef<'none' | 'in' | 'left'>('none');
  const spoke = useRef(false);

  const mood = over ? (over.outcome === 'andy' ? 'win' : over.outcome === 'user' ? 'loss' : 'draw') : frozen ? 'frozen' : thinking ? (reaction?.mood === 'sweating' ? 'sweating' : 'thinking') : (reaction?.mood ?? 'idle');
  // the table shows this game
  useEffect(() => {
    publishChess(fen, userColor, { check: game.current.inCheck(), over: over?.outcome ?? null, mood, sound: sound.current });
  }, [fen, userColor, over, mood]);

  const sync = useCallback(
    (color: UserColor) => {
      const g = game.current;
      setFen(g.fen());
      setHistory(g.history());
      if (g.isGameOver()) {
        const outcome = outcomeOf(g, color);
        setOver({ outcome, text: resultLine(g, outcome) });
        setReaction({ mood: 'idle', line: say(outcome === 'andy' ? 'win' : outcome === 'user' ? 'loss' : 'draw') });
      }
    },
    [],
  );

  const askAndy = useCallback(
    async (color: UserColor) => {
      const mine = gameId.current;
      const g = game.current;
      if (g.isGameOver()) return;
      const verbose = g.history({ verbose: true });
      const last = verbose[verbose.length - 1];
      const lastMove = last ? { to: last.to, capture: last.flags.includes('c') || last.flags.includes('e') } : undefined;
      try {
        const res: EngineResult | null = await requestMove(g.fen(), lastMove, verbose.map((m) => m.from + m.to + (m.promotion ?? '')));
        // (not till your piece is on its square: two hands aren't over the board at once)
        await settled();
        if (mine !== gameId.current) return;
        if (!res) {
          setFrozen(true);
          return;
        }
        const mv = g.move({ from: res.from, to: res.to, promotion: res.promotion });
        sound.current = soundFor(mv, g, false);
        setFrozen(false);
        if (!g.isGameOver()) {
          const searched = res.source !== 'book';
          const next = reactToAndyMove(mv, g, {
            source: res.source,
            evalCp: res.evalCp,
            prevEvalCp: prevEval.current,
            wasInBook: book.current === 'in',
            alreadyReacted: spoke.current,
            firstMove: g.history().length === 1,
          });
          if (searched) {
            prevEval.current = res.evalCp;
            book.current = 'left';
          } else if (book.current === 'none') book.current = 'in';
          setReaction((prev) => (next.line === null ? { mood: next.mood, line: prev?.line ?? null } : next));
        }
        sync(color);
      } catch {
        if (mine === gameId.current) setFrozen(true);
      }
    },
    [requestMove, sync],
  );

  const newGame = useCallback(
    (color: UserColor) => {
      gameId.current += 1;
      game.current = new Chess();
      sound.current = null;
      prevEval.current = null;
      book.current = 'none';
      spoke.current = false;
      setUserColor(color);
      setSelected(null);
      setPromoting(null);
      setFrozen(false);
      setOver(null);
      setFen(game.current.fen());
      setHistory([]);
      setReaction(color === 'white' ? { mood: 'idle', line: say('greeting') } : null);
      if (color === 'black') void askAndy(color);
    },
    [askAndy],
  );
  // sat down: a new game, in the colour the challenge showed you
  useEffect(() => {
    newGame(chessLive.userColor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const play = useCallback(
    (from: Square, to: Square, promotion?: 'q' | 'r' | 'b' | 'n') => {
      const g = game.current;
      let mv: Move;
      try {
        mv = g.move({ from, to, promotion });
      } catch {
        return;
      }
      sound.current = soundFor(mv, g, true);
      setSelected(null);
      setPromoting(null);
      if (!g.isGameOver()) {
        const next = reactToUserMove(mv, g);
        spoke.current = next.line !== null;
        setReaction(next);
      }
      sync(userColor);
      if (!g.isGameOver()) void askAndy(userColor);
    },
    [askAndy, sync, userColor],
  );

  // a square of the table's board, clicked: pick a piece up, or put it down
  const pick = useCallback(
    (name: string) => {
      const g = game.current;
      const sq = name as Square;
      if (over || promoting || (g.turn() === 'w' ? 'white' : 'black') !== userColor) return;
      const here = g.get(sq);
      const own = !!here && (here.color === 'w' ? 'white' : 'black') === userColor;
      if (selected) {
        const moves = g.moves({ square: selected, verbose: true }).filter((m) => m.to === sq);
        if (moves.length) {
          if (moves.some((m) => m.promotion)) setPromoting({ from: selected, to: sq });
          else play(selected, sq);
          return;
        }
      }
      setSelected(own && sq !== selected ? sq : null);
    },
    [over, promoting, selected, userColor, play],
  );
  useEffect(() => {
    chessLive.pick = pick;
    return () => {
      chessLive.pick = null;
    };
  }, [pick]);
  // what's marked on the board: the piece in hand, and where it can go
  useEffect(() => {
    const g = game.current;
    markChess({
      selected,
      targets: selected ? g.moves({ square: selected, verbose: true }).map((m) => ({ square: m.to, capture: m.flags.includes('c') || m.flags.includes('e') })) : [],
    });
    return () => markChess({ selected: null, targets: [] });
  }, [selected, fen]);

  const yourMove = !over && (game.current.turn() === 'w' ? 'white' : 'black') === userColor;
  const line = !over && frozen ? FROZEN_LINE : (reaction?.line ?? null);
  const status = over ? over.text : frozen ? 'They’ve lost the thread' : yourMove ? (game.current.inCheck() ? 'Check. Your move' : 'Your move') : 'Thinking…';
  // the last three moves each
  const rows: string[] = [];
  for (let i = Math.max(0, Math.floor((history.length - 1) / 2) - 2) * 2; i < history.length; i += 2) rows.push(`${i / 2 + 1}. ${history[i]}${history[i + 1] ? ` ${history[i + 1]}` : ''}`);

  return (
    <>
      <div className="campus-race campus-tablechess" role="group" aria-label="Chess at the table">
        <span className="campus-race-where">The Regular · plays like Andy, ~1900</span>
        <span className="campus-tablechess-status" aria-live="polite">
          {status}
        </span>
        {line && <span className="campus-tablechess-line">“{line}”</span>}
        {rows.length > 0 && <span className="campus-race-hint campus-tablechess-moves">{rows.join('  ')}</span>}
        {history.length === 0 && !over && (
          <span className="campus-race-hint">{touch ? 'Tap a piece on the board, then where it goes.' : 'Click a piece on the board, then where it goes. Esc stands you up.'}</span>
        )}
        {promoting && (
          <span className="campus-tablechess-promote" role="group" aria-label="Promote to">
            {PROMOTE.map((p) => (
              <button key={p.piece} type="button" className="mac-button" onClick={() => play(promoting.from, promoting.to, p.piece)}>
                {p.label}
              </button>
            ))}
          </span>
        )}
        <span className="campus-tablechess-buttons">
          {frozen && !over && (
            <button
              type="button"
              className="mac-button"
              onClick={() => {
                setFrozen(false);
                void askAndy(userColor);
              }}
            >
              Nudge them
            </button>
          )}
          <button type="button" className="mac-button" onClick={() => newGame(userColor === 'white' ? 'black' : 'white')}>
            New game as {userColor === 'white' ? 'Black' : 'White'}
          </button>
          <button type="button" className="mac-button" onClick={onStand}>
            Stand up
          </button>
        </span>
      </div>
      {over && (
        <div className="campus-panel campus-race-done campus-tablechess-done" role="dialog" aria-label="Chess result">
          <p className="campus-panel-title">{over.outcome === 'user' ? 'You beat the Regular' : over.outcome === 'andy' ? 'The Regular wins' : 'A draw'}</p>
          <p className="campus-race-note">
            {over.text} in {Math.ceil(history.length / 2)} moves.
          </p>
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" onClick={() => newGame(userColor === 'white' ? 'black' : 'white')}>
              Rematch
            </button>
            <button type="button" className="mac-button" onClick={onStand}>
              Stand up
            </button>
          </div>
        </div>
      )}
    </>
  );
}
