/* TableMatch — chess at the stone table with somebody else on campus
   (chessNet.ts has the game): played on the table itself, as against the
   Regular (TableChess.tsx). On screen: both clocks, whose move it is, the
   last few moves, a draw to offer or answer, giving up (asked about first:
   it's Esc, too), and how it ended, with another if you both want one. */

import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { publishChess } from '../../lib/chessLive';
import { playChessSound } from '../../lib/sounds';
import { ChatButton } from './ChatLayer';
import {
  answerDraw,
  BACK_IN,
  canOffer,
  chessAgain,
  chessAsked,
  chessCutOff,
  chessDuel,
  chessDuelVersion,
  chessWanted,
  chessWires,
  clockOf,
  clockText,
  EACH,
  offerDraw,
  playMove,
  resignChess,
  subscribeChessDuel,
  yourMove,
} from './chessNet';
import { lastMoves, PROMOTE, soundFor } from './chessRules';
import { nextVersion, subscribeNext } from './gotNext';
import { Acts, TableCard } from './TableCard';
import { useTableBoard } from './useTableBoard';

/** the clock's red from here (s) */
const LOW = 30;

function ending(): { title: string; text: string } {
  const { name, codes, over } = chessDuel;
  const n = Math.ceil(codes.length / 2);
  const moves = `${n} move${n === 1 ? '' : 's'}`;
  if (!over) return { title: '', text: '' };
  const { won, why } = over;
  const title = why === 'absent' ? 'No game this time' : won === null ? 'A draw' : won ? `You beat ${name}` : `${name} wins`;
  switch (why) {
    case 'mate':
      return { title, text: `Checkmate in ${moves}.` };
    case 'stalemate':
      return { title, text: `Stalemate after ${moves}.` };
    case 'material':
      return { title, text: 'Neither of you has enough left to mate.' };
    case 'repetition':
      return { title, text: 'The same position, three times.' };
    case 'fifty':
      return { title, text: 'Fifty moves each with nothing taken and no pawn moved.' };
    case 'agreed':
      return { title, text: `Agreed after ${moves}.` };
    case 'resigned':
      return { title, text: `${won ? `${name} resigned` : 'You resigned'} after ${moves}.` };
    case 'time':
      return { title, text: `${won ? `${name} ran` : 'You ran'} out of time.` };
    case 'timeDraw':
      return { title, text: 'Out of time, with nothing on the other side to mate with.' };
    case 'gone':
      return { title, text: won ? `${name} was cut off, and didn’t make it back.` : 'You were cut off for too long.' };
    case 'absent':
      return { title, text: `${name} never made it to the table.` };
  }
}

/** One of you: name, colour, and time left (kept without React) */
function Clock({ who, name, colour, on }: { who: 0 | 1; name: string; colour: string; on: boolean }) {
  const el = useRef<HTMLElement>(null);
  useEffect(() => {
    const show = () => {
      const b = el.current;
      if (!b) return;
      const s = clockOf(who);
      const text = clockText(s);
      if (b.textContent !== text) b.textContent = text;
      const low = String(s < LOW);
      if (b.dataset.low !== low) b.dataset.low = low;
    };
    show();
    const h = window.setInterval(show, 100);
    return () => window.clearInterval(h);
  }, [who]);
  return (
    <span className="campus-chessclock" data-on={on || undefined}>
      <i data-colour={colour} aria-hidden />
      <span>{name}</span>
      <b ref={el} role="timer" aria-label={`${name === 'You' ? 'Your' : `${name}’s`} time left`} />
    </span>
  );
}

/** How long till they're taken to have gone (s) */
function useBackIn(gone: number | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (gone === null) return;
    const h = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(h);
  }, [gone]);
  return gone === null ? 0 : Math.max(0, Math.ceil(BACK_IN - (chessWires.now() - gone)));
}

export default function TableMatch({ touch, onStand, onRegular }: { touch: boolean; onStand: () => void; /** they've gone: play the one who's always here instead */ onRegular: () => void }) {
  useSyncExternalStore(subscribeChessDuel, chessDuelVersion);
  useSyncExternalStore(subscribeNext, nextVersion);
  const { game, name, colour, over, offer, gone, codes } = chessDuel;
  const count = codes.length;
  const fen = game.fen();
  const yours = yourMove();
  const { promoting, promote } = useTableBoard(game, fen, colour, yours, playMove);

  // the table shows it, and it's heard as the piece lands
  const won = over ? over.won : undefined;
  useEffect(() => {
    const history = game.history({ verbose: true });
    const last = history[history.length - 1];
    publishChess(fen, colour, {
      check: game.inCheck(),
      over: won === undefined ? null : won === null ? 'draw' : won ? 'user' : 'andy',
      mood: 'idle',
      sound: last ? soundFor(last, game, (last.color === 'w') === (colour === 'white')) : null,
    });
  }, [game, fen, colour, won]);
  // (over, and not by a move: heard anyway)
  const byMove = game.isGameOver();
  useEffect(() => {
    if (won !== undefined && !byMove) playChessSound('game-end');
  }, [won, byMove]);

  // looking at another tab, when it's your move: it says so on this one
  useEffect(() => {
    if (!yours || !document.hidden) return;
    const was = document.title;
    document.title = '♟ Your move';
    if (count > 0) playChessSound('move-opponent');
    const back = () => {
      if (!document.hidden) document.title = was;
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      document.title = was;
    };
  }, [yours, count]);

  // Esc: giving up, asked about first; or up from the table, once it's over
  const [sure, setSure] = useState(false);
  const live = !over;
  const stand = useRef(onStand);
  stand.current = onStand;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return;
      e.preventDefault();
      if (live) setSure((s) => !s);
      else stand.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [live]);

  const back = useBackIn(live ? gone : null);
  const moves = useMemo(() => lastMoves(count ? game.history() : []), [game, count]);
  const cutOff = chessCutOff();
  const status = over
    ? ending().title
    : cutOff
      ? 'Cut off. Getting you back…'
      : gone !== null
        ? count
          ? `${name} is cut off`
          : `Waiting for ${name}…`
        : yours
          ? game.inCheck()
            ? 'Check. Your move'
            : 'Your move'
          : `${name} to move`;
  const asked = chessAsked();
  const end = ending();
  const button = (label: string, onClick: () => void, first = false) => (
    <button type="button" className={`mac-button${first ? ' default' : ''}`} onClick={onClick}>
      {label}
    </button>
  );
  const talk = touch && <ChatButton className="mac-button" />;
  const acts = over ? (
    <Acts>
      {gone !== null ? (
        button('Play the Regular', onRegular, true)
      ) : (
        <button type="button" className="mac-button default" aria-disabled={asked || undefined} onClick={() => !asked && chessAgain()}>
          {asked ? `Waiting for ${name}…` : 'Rematch'}
        </button>
      )}
      {button('Stand up', onStand)}
      {talk}
    </Acts>
  ) : promoting ? (
    <Acts ask="Promote to">{PROMOTE.map((p) => <Fragment key={p.piece}>{button(p.label, () => promote(p.piece), p.piece === 'q')}</Fragment>)}</Acts>
  ) : sure ? (
    <Acts ask="Give up this game?">
      {button('Resign', () => {
        setSure(false);
        resignChess();
      }, true)}
      {button('Keep playing', () => setSure(false))}
    </Acts>
  ) : (
    <>
      {offer === 'them' && (
        <Acts ask={`${name} offers a draw`}>
          {button('Accept', () => answerDraw(true), true)}
          {button('Play on', () => answerDraw(false))}
        </Acts>
      )}
      <Acts>
        {offer === 'you' ? (
          <button type="button" className="mac-button" disabled>
            Draw offered
          </button>
        ) : (
          canOffer() && button('Offer a draw', offerDraw)
        )}
        {button('Resign', () => setSure(true))}
        {talk}
      </Acts>
    </>
  );
  return (
    <TableCard touch={touch} label={`Chess with ${name}`} where={`Chess · ${EACH / 60} minutes each`} acts={acts}>
      <Clock who={1} name={name} colour={colour === 'white' ? 'black' : 'white'} on={live && !yours} />
      <Clock who={0} name="You" colour={colour} on={live && yours} />
      <span className="campus-tablechess-status" aria-live="polite">
        {status}
      </span>
      {over && (
        <span className="campus-table-note" role="status">
          {end.text}
          {gone !== null ? (over.why === 'absent' || over.why === 'gone' ? '' : ` ${name} has gone.`) : chessWanted() && !asked ? ` ${name} wants another.` : ''}
        </span>
      )}
      {live && !cutOff && gone !== null && <span className="campus-table-note">The game’s yours in {back} s.</span>}
      {moves && <span className="campus-race-hint campus-tablechess-moves">{moves}</span>}
      {count < 2 && live && <span className="campus-race-hint">Click a piece on the board, then where it goes.</span>}
    </TableCard>
  );
}
