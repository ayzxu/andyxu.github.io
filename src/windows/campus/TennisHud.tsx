/* TennisHud — the tennis match over the view: games and the point score,
   who's serving, your shot charging (and your serve's toss: hit when it's
   full) and your power meter (full: Hit and Slice together for a comet),
   what just happened, a line on the buttons, and at the end who won with a
   rematch. Reads tennisGame.ts; the meters are drawn without React. */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { GAMES, pointsText, subscribeTennis, tennis, tennisVersion } from './tennisGame';
import { TouchHint } from './TouchHint';

import { CursorFree } from './CursorFree';
import { HardTag, HardToggle, HardWon } from './HardToggle';

type Props = { touch: boolean; onRematch: () => void; /** with somebody else: another, when you've both asked */ onAgain: () => void; asked: boolean; onLeave: () => void; /** the result's up, with its buttons: the cursor's wanted */ onOver?: () => void };

export function TennisHud({ touch, onRematch, onAgain, asked, onLeave, onOver }: Props) {
  useSyncExternalStore(subscribeTennis, tennisVersion);
  const charge = useRef<HTMLDivElement>(null);
  const power = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = '';
    let full = false;
    let shown = false;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const c = charge.current;
      if (c) {
        const on = !!tennis.pending || (!!tennis.toss && tennis.server === 'you' && tennis.phase === 'serve');
        if (on !== shown) c.hidden = !(shown = on);
        if (on) c.style.setProperty('--charge', tennis.charge.toFixed(3));
      }
      const p = power.current;
      if (p) {
        const f = tennis.power.you.toFixed(2);
        if (f !== last) p.style.setProperty('--fuel', (last = f));
        const isFull = tennis.power.you >= 1;
        if (isFull !== full) p.dataset.full = String((full = isFull));
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!tennis.on) return null;
  const { together, games, banner, phase, name, server } = tennis;
  const serving = phase === 'serve' && server === 'you';
  const keys = touch
    ? serving
      ? 'Tap Hit to toss, then again when the meter fills'
      : 'Slice with the stick back: drop shot · Hit+Slice: flat'
    : serving
      ? 'Space to toss, Space again when the meter fills · A/D move along the line, then aim'
      : 'Space hit · Q slice (with S: drop shot) · E lob · Space+Q flat · hold a direction to aim · charging slows you, Shift to cancel';
  return (
    <>
      <div className="campus-hoops campus-tennis" role="status" aria-label={`Tennis: you ${games.you} games, ${name} ${games.them}, ${pointsText()}`}>
        <div className="campus-hoops-team" data-side="us" data-ball={server === 'you' && phase !== 'over'}>
          <span className="campus-hoops-names">You</span>
          <b>{games.you}</b>
        </div>
        <div className="campus-hoops-mid">
          <small>{phase === 'over' ? `to ${GAMES}` : pointsText()}</small>
          <HardTag on={tennis.hard} />
        </div>
        <div className="campus-hoops-team" data-side="them" data-ball={server === 'them' && phase !== 'over'}>
          <b>{games.them}</b>
          <span className="campus-hoops-names">{name}</span>
        </div>
      </div>
      <div ref={power} className="campus-hoops-turbo campus-tennis-power" aria-hidden>
        <span>Power</span>
        <i />
      </div>
      {banner && phase !== 'over' && (
        <p key={banner.id} className="campus-hoops-banner" data-tone={banner.tone} aria-live="polite">
          {banner.text}
        </p>
      )}
      <div ref={charge} className="campus-hoops-meter campus-tennis-charge" hidden aria-hidden>
        <i />
      </div>
      {phase === 'over' && (
        <div className="campus-panel campus-hoops-final" role="dialog" aria-label="Match over">
          <CursorFree free={onOver} />
          <strong data-tone={tennis.winner === 'you' ? 'good' : 'bad'}>{tennis.winner === 'you' ? 'You win' : `${name} wins`}</strong>
          <span className="campus-hoops-final-score">
            {games.you} – {games.them}
          </span>
          <HardWon beat={tennis.beat} />
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" aria-disabled={(together && asked) || undefined} onClick={together ? onAgain : onRematch}>
              {together && asked ? `Waiting for ${name}…` : 'Rematch'}
            </button>
            <button type="button" className="mac-button" onClick={onLeave}>
              Done
            </button>
          </div>
          {!together && <HardToggle game="tennis" />}
        </div>
      )}
      {phase !== 'over' &&
        (touch ? (
          // on a phone, a short line that fades, and only the first few times
          <TouchHint key={keys} text={keys} />
        ) : (
          <p className="campus-hoops-keys" aria-hidden>
            {keys}
          </p>
        ))}
    </>
  );
}
