/* NextPanel — you're in line for a game (gotNext.ts): how many are here,
   how many it takes, and starting without the rest. Small, and out of the
   way: you can go anywhere, or play the computer, while you wait. */

import { useSyncExternalStore } from 'react';
import { COURT_LABEL, lineAt, neverMind, nextVersion, startNow, subscribeNext, yourCourt } from './gotNext';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function NextPanel() {
  useSyncExternalStore(subscribeNext, nextVersion);
  const court = yourCourt();
  if (!court) return null;
  const { waiting, places, playing, ahead, yours } = lineAt(court);
  if (yours) return null;
  const short = places - waiting;
  const what =
    ahead < 0
      ? 'Getting you in line…'
      : playing
        ? ahead
          ? `A game’s on. ${plural(ahead, 'player')} ahead of you`
          : 'A game’s on. You’re first in line for the next'
        : waiting === 1
          ? 'Everyone on campus can see. Carry on till someone joins you'
          : `${plural(short, 'more player')} for a full game`;
  return (
    <div className="campus-panel campus-next" id="campus-next" role="dialog" aria-label={`In line for ${COURT_LABEL[court]}`}>
      <p className="campus-panel-title">You’ve got next: {COURT_LABEL[court]}</p>
      <span className="campus-next-places" role="img" aria-label={`${Math.min(waiting, places)} of ${places} here`}>
        {Array.from({ length: places }, (_, i) => (
          <i key={i} data-here={i < waiting ? (i === ahead ? 'you' : 'yes') : undefined} />
        ))}
      </span>
      <p className="campus-panel-note" aria-live="polite">
        {what}
      </p>
      {ahead >= 0 && waiting >= 2 && waiting < places && !playing && (
        <button type="button" className="mac-button default" onClick={startNow}>
          Start now, with computers
        </button>
      )}
      <button type="button" className="mac-button" onClick={neverMind}>
        Leave the line
      </button>
    </div>
  );
}
