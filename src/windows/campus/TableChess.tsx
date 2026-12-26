/* TableChess — the game at the stone chess table, played on the table
   itself: click a piece on the board and then where it goes (the table
   hands the squares over, chessLive.pick), and whoever's sat across from
   you answers with Andy's engine (his repertoire, his mistakes, ~1900).
   This holds the game and says how it stands; the table draws it, the
   pieces carried by hand (ChessTable.tsx, chessPlay.ts). What's on screen
   here is only a small card: whose move it is, what they said, and the
   result when it's over; with a new game and the rest along the bottom. */

import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Chess, type Move, type Square } from 'chess.js';
import { useAndyBot } from '../../chess/useAndyBot';
import type { EngineResult } from '../../chess/engine/types';
import { FROZEN_LINE, reactToAndyMove, reactToUserMove, say, type Reaction } from '../../chess/andyMood';
import { chessLive, publishChess } from '../../lib/chessLive';
import type { ChessSound } from '../../lib/sounds';
import { tablePlay } from './chessPlay';
import type { Waiting } from './gotNext';
import { PROMOTE, soundFor } from './chessRules';
import { Acts, TableCard } from './TableCard';
import { useTableBoard } from './useTableBoard';
import { HardToggle, HardWon } from './HardToggle';
import { beatHard, hardVersion, isHard, subscribeHard } from './hardMode';

type UserColor = 'white' | 'black';
type Outcome = 'andy' | 'user' | 'draw';

function outcomeOf(g: Chess, userColor: UserColor): Outcome {
  if (!g.isCheckmate()) return 'draw';
  return (g.turn() === 'w' ? 'white' : 'black') === userColor ? 'andy' : 'user';
}

function resultLine(g: Chess): string {
  if (g.isCheckmate()) return 'Checkmate';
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

type Props = {
  onStand: () => void;
  /** the line for a game with somebody else on campus (null: there's nobody to be had, on this copy of the site), whether you're in it, and in or out of it */
  next: Waiting | null;
  waiting: boolean;
  onNext: () => void;
};
export default function TableChess({ onStand, next, waiting, onNext }: Props) {
  const game = useRef(new Chess());
  const gameId = useRef(0);
  const { requestMove, thinking } = useAndyBot();
  const [userColor, setUserColor] = useState<UserColor>(() => chessLive.userColor);
  const [fen, setFen] = useState(() => game.current.fen());
  const [history, setHistory] = useState<string[]>([]);
  const [over, setOver] = useState<{ outcome: Outcome; text: string } | null>(null);
  const [reaction, setReaction] = useState<Reaction | null>(null);
  const [frozen, setFrozen] = useState(false);
  /** the clip for the move that made the position (the table plays it as the piece lands) */
  const sound = useRef<ChessSound | null>(null);
  const prevEval = useRef<number | null>(null);
  const book = useRef<'none' | 'in' | 'left'>('none');
  const spoke = useRef(false);
  /** hard mode, on or off as you like from move to move; and whether it's been on for every one of theirs in this game: that's beating it */
  useSyncExternalStore(subscribeHard, hardVersion);
  const hardAll = useRef(true);
  const [beat, setBeat] = useState<'first' | 'again' | null>(null);
  /** (put down whatever was picked up: useTableBoard's, below) */
  const clearRef = useRef(() => {});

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
        setOver({ outcome, text: resultLine(g) });
        if (outcome === 'user' && hardAll.current && g.history().length > 1) setBeat(beatHard('chess') ? 'first' : 'again');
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
      const hard = isHard('chess');
      hardAll.current &&= hard;
      try {
        const res: EngineResult | null = await requestMove(g.fen(), lastMove, verbose.map((m) => m.from + m.to + (m.promotion ?? '')), hard);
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
      hardAll.current = true;
      setBeat(null);
      setUserColor(color);
      clearRef.current();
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

  const yourMove = !over && (game.current.turn() === 'w' ? 'white' : 'black') === userColor;
  const { promoting, promote, clear } = useTableBoard(game.current, fen, userColor, yourMove, play);
  clearRef.current = clear;

  const line = !over && frozen ? FROZEN_LINE : (reaction?.line ?? null);
  const moveCount = Math.ceil(history.length / 2);
  const status = over ? (over.outcome === 'user' ? 'You beat the Regular' : over.outcome === 'andy' ? 'The Regular wins' : 'A draw') : frozen ? 'They’ve lost the thread' : yourMove ? (game.current.inCheck() ? 'Check. Your move' : 'Your move') : 'Thinking…';

  const swapped = userColor === 'white' ? 'black' : 'white';
  const button = (label: string, onClick: () => void, first = false) => (
    <button type="button" className={`mac-button${first ? ' default' : ''}`} onClick={onClick}>
      {label}
    </button>
  );
  const person = next && (
    <button type="button" className={`mac-button${next.waiting > 0 && !waiting ? ' default' : ''}`} aria-pressed={waiting} onClick={onNext}>
      {waiting ? 'In line for a person' : next.waiting > 0 ? 'Play whoever’s waiting' : 'Play a person'}
    </button>
  );
  const acts = promoting ? (
    <Acts ask="Promote to">{PROMOTE.map((p) => <Fragment key={p.piece}>{button(p.label, () => promote(p.piece), p.piece === 'q')}</Fragment>)}</Acts>
  ) : (
    <Acts>
      {frozen &&
        !over &&
        button('Nudge them', () => {
          setFrozen(false);
          void askAndy(userColor);
        })}
      {button(over ? 'Rematch' : `New game as ${swapped === 'white' ? 'White' : 'Black'}`, () => newGame(swapped), !!over)}
      <HardToggle game="chess" short />
      {person}
      {button('Stand up', onStand)}
    </Acts>
  );
  return (
    <TableCard label={isHard('chess') ? 'Chess with the Regular on hard: Andy on his best day' : 'Chess with the Regular, who plays like Andy (about 1900)'} acts={acts}>
      <span className="campus-tablechess-status" aria-live="polite">
        {status}
      </span>
      {over && <span className="campus-table-note">{over.text} in {moveCount} move{moveCount === 1 ? '' : 's'}.</span>}
      <HardWon beat={beat} />
      {line && <span className="campus-tablechess-line">“{line}”</span>}
    </TableCard>
  );
}
