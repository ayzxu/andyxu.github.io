/* PenaltyHud — a penalty shootout over the view: each side's kicks as they
   go in or don't, the power as you run up (with the green to stop it in),
   the button that starts the run and then shoots, what to do right now,
   and who won. It reads penalty.ts, re-rendering when that bumps its
   version; the power's drawn straight to the page each frame. It uses the
   2-on-2's HUD's classes, so it looks like the other games. */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { CursorFree } from './CursorFree';
import { KICKS, PERFECT, SWEET, goalsOf, penalty, penaltyButton, penaltyStats, penaltyVersion, roundOf, subscribePenalty, type Kick } from './penalty';

type Props = { touch: boolean; onPress: () => void; onRematch: () => void; onLeave: () => void; /** the result's up, with its buttons: the cursor's wanted */ onOver?: () => void };

/** Their kicks, as marks: the five, and any after them */
function Pips({ kicks, next }: { kicks: Kick[]; next: boolean }) {
  const n = Math.max(KICKS, kicks.length + (next && kicks.length >= KICKS ? 1 : 0));
  // (in sudden death only the last few: there's no room for them all)
  const from = Math.max(0, n - 6);
  return (
    <span className="campus-pen-pips">
      {Array.from({ length: n - from }, (_, i) => {
        const k = kicks[from + i];
        return <i key={from + i} data-kick={k === 'goal' ? 'goal' : k ? 'miss' : next && from + i === kicks.length ? 'next' : 'none'} />;
      })}
    </span>
  );
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** The power, filling as you run; stopped, it stays where it was */
function Power() {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const el = bar.current;
      if (!el) return;
      const m = penalty.power ?? penalty.meter;
      el.style.setProperty('--power', pct(m));
      el.dataset.at = m >= PERFECT[0] && m <= PERFECT[1] ? 'perfect' : m >= SWEET[0] && m <= SWEET[1] ? 'good' : m > SWEET[1] ? 'over' : 'under';
      el.dataset.set = penalty.power !== null ? 'yes' : '';
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <span className="campus-pen-power" ref={bar} aria-hidden>
      <i className="campus-pen-sweet" style={{ left: pct(SWEET[0]), width: pct(SWEET[1] - SWEET[0]) }} />
      <i className="campus-pen-perfect" style={{ left: pct(PERFECT[0]), width: pct(PERFECT[1] - PERFECT[0]) }} />
      <i className="campus-pen-fill" />
      <i className="campus-pen-needle" />
    </span>
  );
}

export function PenaltyHud({ touch, onPress, onRematch, onLeave, onOver }: Props) {
  useSyncExternalStore(subscribePenalty, penaltyVersion);
  if (!penalty.on) return null;
  const { kicks, banner, timing, phase, turn, winner, taker } = penalty;
  const over = phase === 'over';
  const you = goalsOf(kicks.you);
  const them = goalsOf(kicks.them);
  const round = roundOf();
  const mine = turn === 'you';
  /** a kick's to come, or on its way */
  const live = phase === 'set' || phase === 'run' || phase === 'flight';
  const button = penaltyButton();
  const now = over
    ? ''
    : mine
      ? phase === 'set'
        ? touch
          ? 'The stick aims. Then Run up'
          : 'Arrow keys aim · Space to run up'
        : phase === 'run'
          ? `${touch ? 'Shoot' : 'Space again'} in the green`
          : ''
      : phase === 'set' || phase === 'run'
        ? touch
          ? 'Push the stick the way they shoot: up for high, down for low'
          : '← or → to dive as they shoot, with ↑ high or ↓ low'
        : '';
  const s = penaltyStats;
  return (
    <>
      <div
        className="campus-hoops campus-pen"
        role="status"
        aria-label={`Penalty shootout: you ${you} from ${kicks.you.length}, them ${them} from ${kicks.them.length}, ${round > KICKS ? 'sudden death' : `round ${round} of ${KICKS}`}`}
      >
        <div className="campus-hoops-team" data-side="us">
          <span className="campus-pen-side">
            <span className="campus-hoops-names">You</span>
            <Pips kicks={kicks.you} next={mine && live} />
          </span>
          <b>{you}</b>
        </div>
        <div className="campus-hoops-mid">
          <small>{round > KICKS ? 'sudden death' : `${round} of ${KICKS}`}</small>
        </div>
        <div className="campus-hoops-team" data-side="them">
          <b>{them}</b>
          <span className="campus-pen-side">
            <span className="campus-hoops-names">Them</span>
            <Pips kicks={kicks.them} next={!mine && live} />
          </span>
        </div>
      </div>
      {banner && !over && (
        <p key={`banner-${banner.id}`} className="campus-hoops-banner" data-tone={banner.tone} aria-live="polite">
          {banner.text}
        </p>
      )}
      {timing && mine && (phase === 'run' || phase === 'flight') && (
        <p key={`timing-${timing.id}`} className="campus-spike-timing" data-tone={timing.tone} aria-live="polite">
          {timing.text}
        </p>
      )}
      {!over && (
        <div className="campus-pen-foot">
          {now && (
            <p className="campus-pen-now">
              {!mine && phase === 'set' && taker ? `${taker}’s kick. ` : ''}
              {now}
            </p>
          )}
          {mine && live && (
            <div className="campus-pen-row">
              <Power />
              {!touch && (
                <button
                  type="button"
                  className="mac-button default campus-pen-button"
                  disabled={!button}
                  // (on the way down: a click's a moment late for a thing that's timed)
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.button === 0) onPress();
                  }}
                  onClick={(e) => {
                    // (from the keyboard, or a screen reader)
                    if (e.detail === 0) onPress();
                  }}
                >
                  {button || 'Shoot'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {over && (
        <div className="campus-panel campus-hoops-final campus-pen-final" role="dialog" aria-label="Shootout over">
          <CursorFree free={onOver} />
          <strong data-tone={winner === 'you' ? 'good' : 'bad'}>{winner === 'you' ? 'You win the shootout' : 'They win the shootout'}</strong>
          <span className="campus-hoops-final-score">
            {you} – {them}
          </span>
          <span className="campus-pen-record">
            {s.scored} of {s.taken} scored · {s.saved} of {s.faced} saved · won {s.won} of {s.played}
          </span>
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" onClick={onRematch}>
              Again
            </button>
            <button type="button" className="mac-button" onClick={onLeave}>
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
