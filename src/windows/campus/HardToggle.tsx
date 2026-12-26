/* HardToggle — hard mode, on or off for one of the games (hardMode.ts): by
   the button that starts it, by the one that has you go again, and at the chess boards. A
   star once you've beaten it. And the word on the score while you're playing it. */

import { useSyncExternalStore } from 'react';
import { hardVersion, hardWins, isHard, setHard, subscribeHard, type HardGame } from './hardMode';

export function HardToggle({ game, cap = null, short = false }: { game: HardGame; /** the key that does it too */ cap?: React.ReactNode; short?: boolean }) {
  useSyncExternalStore(subscribeHard, hardVersion);
  const on = isHard(game);
  const won = hardWins(game);
  return (
    <button
      type="button"
      className="mac-button campus-hard"
      aria-pressed={on}
      aria-label={`Hard mode${won ? `, beaten ${won === 1 ? 'once' : `${won} times`}` : ''}`}
      title={won ? `You’ve beaten hard mode ${won === 1 ? 'once' : `${won} times`}` : 'Much better opponents'}
      // (the keys stay with the game)
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => setHard(game, !on)}
    >
      {short ? 'Hard' : 'Hard mode'}
      {won > 0 && <i aria-hidden>★</i>}
      <b aria-hidden>{on ? 'on' : 'off'}</b>
      {cap}
    </button>
  );
}

/** On the score, while it's a hard one */
export const HardTag = ({ on }: { on: boolean }) => (on ? <small className="campus-hard-tag">Hard</small> : null);

/** Under the result, if you've just beaten it */
export const HardWon = ({ beat }: { beat: 'first' | 'again' | null }) =>
  beat ? <span className="campus-hard-won">{beat === 'first' ? 'You beat hard mode ★' : 'Hard mode, beaten again ★'}</span> : null;
