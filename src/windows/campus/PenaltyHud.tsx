/* PenaltyHud — a penalty shootout's graphics, as a match on television has
   them: the two sides and their kicks along the top, a title over the
   opening shot and a name strip under each face before a kick, the taker's
   name with the power under it while it's on, what's just happened in big
   letters, and a wipe into a replay. And, since it's you playing, what to
   press just now, and who won.

   It reads penalty.ts, re-rendering when that bumps its version; the power
   is drawn straight to the page each frame. */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { CursorFree } from './CursorFree';
import { HardTag, HardToggle, HardWon } from './HardToggle';
import { YOU_KIT, nameOn } from './kits';
import { KICKS, PERFECT, SWEET, goalsOf, matchKick, penalty, penaltyButton, penaltyStats, penaltyVersion, roundOf, subscribePenalty, type Kick } from './penalty';
import { ReplayTag } from './ReplayTag';

type Props = {
  touch: boolean;
  /** the button's down, and up again: the power fills for as long as it's held */
  onPress: () => void;
  onLift: () => void;
  onRematch: () => void;
  /** whoever you were playing has left: play the computer instead */
  onComputer: () => void;
  /** and back in line for somebody else */
  onNext: () => void;
  onLeave: () => void;
  /** the result's up, with its buttons: the cursor's wanted */
  onOver?: () => void;
};

const YOU = nameOn(YOU_KIT);

/** Their kicks, as marks: the five, and any after them */
function Pips({ kicks, next }: { kicks: Kick[]; next: boolean }) {
  const n = Math.max(KICKS, kicks.length + (next && kicks.length >= KICKS ? 1 : 0));
  // (in sudden death only the last few: there's no room for them all)
  const from = Math.max(0, n - KICKS);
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

/** The power, filling while it's held; let go of, it stays where it was */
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
      <i className="campus-pen-fill" />
      <i className="campus-pen-sweet" style={{ left: pct(SWEET[0]), width: pct(SWEET[1] - SWEET[0]) }} />
      <i className="campus-pen-perfect" style={{ left: pct(PERFECT[0]), width: pct(PERFECT[1] - PERFECT[0]) }} />
      <i className="campus-pen-needle" />
    </span>
  );
}

/** What to do just now */
function cue(touch: boolean): string {
  const { phase, turn, power, tapped, choosing, rival, waiting, away, hurry } = penalty;
  if (away) return '';
  if (waiting && phase === 'set') return 'Waiting for them to be ready…';
  if (hurry >= 0 && phase === 'set') return `${touch ? 'Run up' : 'Space to run up'}: ${hurry} s left`;
  if (choosing) return touch ? 'Push the stick to celebrate' : 'Celebrate: ← slide · ↑ leap · → aeroplane · ↓ ear';
  if (turn === 'you') {
    if (phase === 'set') return touch ? 'The stick aims. Then Run up' : 'Arrow keys aim · Space to run up';
    if (phase !== 'run') return '';
    if (power === null) return touch ? 'Hold Shoot, and let go in the green' : 'Hold Space, and let go in the green';
    return tapped ? '' : touch ? 'Tap as the ring shuts on the ball' : 'Tap Space as the ring shuts on the ball';
  }
  if (phase !== 'set' && phase !== 'run') return '';
  if (rival) return touch ? 'As they shoot, pick a side and tap it' : 'As they shoot, pick a side: ← or → (with ↑ high, ↓ low)';
  return touch ? 'As they shoot, tap the side it’s going' : 'As they shoot, press ← or → the way it’s going';
}

export function PenaltyHud({ touch, onPress, onLift, onRematch, onComputer, onNext, onLeave, onOver }: Props) {
  useSyncExternalStore(subscribePenalty, penaltyVersion);
  if (!penalty.on) return null;
  const { kicks, banner, timing, phase, turn, winner, taker, number, replay, view, chip, way, rival, left, asked, away } = penalty;
  const them_ = rival ? 'RIVAL' : 'PITT';
  const over = phase === 'over';
  const you = goalsOf(kicks.you);
  const them = goalsOf(kicks.them);
  const round = roundOf();
  const mine = turn === 'you';
  /** a kick's to come, or on its way */
  const live = !replay && (phase === 'set' || phase === 'run' || phase === 'flight');
  const button = penaltyButton();
  const now = replay ? '' : cue(touch);
  const decider = live ? matchKick() : null;
  const s = penaltyStats;
  // (whose face it is, under it: theirs in goal, or whoever's taking it)
  const strip = phase !== 'walk' ? null : view === 'keeper' ? { n: 1, who: rival ? 'YOUR RIVAL' : 'OTTO', side: 'them' } : view === 'you' ? { n: YOU.number, who: YOU.name, side: 'us' } : view === 'you in goal' ? { n: 1, who: YOU.name, side: 'us' } : { n: number, who: rival ? 'YOUR RIVAL' : taker, side: 'them' };
  const keeping = view === 'keeper' || view === 'you in goal';
  return (
    <>
      {phase === 'intro' ? (
        <div className="campus-pen-title">
          <span data-side="us">CMU</span>
          <b>Penalty shootout</b>
          <span data-side="them">{them_}</span>
          <small>Best of five, then sudden death</small>
        </div>
      ) : phase !== 'walk' && !over && !replay ? (
        <div
          className="campus-pen-bug"
          role="status"
          aria-label={`Penalty shootout: you ${you} from ${kicks.you.length}, ${rival ? 'your rival' : 'them'} ${them} from ${kicks.them.length}, ${round > KICKS ? 'sudden death' : `round ${round} of ${KICKS}`}`}
        >
          <div data-side="us" data-up={mine && live ? 'yes' : undefined}>
            <b>CMU</b>
            <Pips kicks={kicks.you} next={mine && live} />
          </div>
          <span className="campus-pen-score">
            {you}
            <i>–</i>
            {them}
          </span>
          <div data-side="them" data-up={!mine && live ? 'yes' : undefined}>
            <Pips kicks={kicks.them} next={!mine && live} />
            <b>{them_}</b>
          </div>
          <small>{decider === 'win' ? (mine ? 'Score to win it' : 'Save it or it’s over') : decider === 'must' ? (mine ? 'You have to score' : 'Save it to win') : round > KICKS ? 'Sudden death' : `Round ${round} of ${KICKS}`}</small>
          <HardTag on={penalty.hard} />
        </div>
      ) : null}
      {strip && (
        <div key={`${view}-${kicks.you.length}-${kicks.them.length}`} className="campus-pen-strip" data-side={strip.side}>
          <b>{strip.n}</b>
          <span>{strip.who}</span>
          <small>{strip.side === 'us' ? 'Carnegie Mellon' : rival ? 'Your opponent' : 'Pittsburgh'}{keeping ? ' · In goal' : ''}</small>
        </div>
      )}
      {banner && !over && !replay && (
        <p key={`banner-${banner.id}`} className="campus-pen-call" data-tone={banner.tone} aria-live="polite">
          <span>{banner.text}</span>
        </p>
      )}
      {timing && mine && live && phase !== 'set' && (
        <p key={`timing-${timing.id}`} className="campus-spike-timing campus-pen-timing" data-tone={timing.tone} aria-live="polite">
          {timing.text}
        </p>
      )}
      {way && phase === 'flight' && !replay && (
        <p className="campus-pen-way" data-way={way} aria-live="assertive">
          {touch ? (way === '←' ? 'Tap left' : 'Tap right') : way}
        </p>
      )}
      {replay && (
        <>
          <ReplayTag skip={touch ? 'Skip to go on' : 'Space to skip'} />
          <div key={view} className="campus-pen-wipe" aria-hidden />
        </>
      )}
      {!over && !replay && away && <p className="campus-pen-away" role="status">Their connection dropped. Waiting for them…</p>}
      {!over && (now || (mine && live)) && (
        <div className="campus-pen-foot">
          {now && <p className="campus-pen-now">{now}</p>}
          {mine && live && (
            <div className="campus-pen-row">
              <div className="campus-pen-card">
                <span className="campus-pen-who">
                  <b>{YOU.number}</b>
                  {YOU.name}
                  {chip && <em>Chip</em>}
                </span>
                <Power />
              </div>
              {!touch && (
                <button
                  type="button"
                  className="mac-button default campus-pen-button"
                  // (never `disabled`: let go of while it was, it'd be held for good)
                  aria-disabled={!button}
                  // (on the way down, and up again: the power's how long it's held)
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onPress();
                  }}
                  onPointerUp={onLift}
                  onPointerCancel={onLift}
                  onKeyDown={(e) => {
                    // (from the keyboard, with it focused: held is held)
                    if ((e.key !== ' ' && e.key !== 'Enter') || e.repeat) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onPress();
                  }}
                  onKeyUp={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') onLift();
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
          <strong data-tone={winner === 'you' ? 'good' : winner ? 'bad' : undefined}>{winner === 'you' ? 'You win the shootout' : winner ? (rival ? 'Your rival wins the shootout' : 'They win the shootout') : 'Your rival left'}</strong>
          <span className="campus-hoops-final-score">
            {you} – {them}
          </span>
          <HardWon beat={penalty.beat} />
          <span className="campus-pen-record">
            {s.scored} of {s.taken} scored · {s.saved} of {s.faced} saved · won {s.won} of {s.played}
          </span>
          {rival && winner && (
            <span className="campus-pen-again" role="status">
              {left ? 'They’ve left' : away ? 'Their connection dropped' : asked ? 'Asked for another. Waiting for them…' : rival.again ? 'They want another' : ''}
            </span>
          )}
          <div className="campus-race-buttons">
            {left ? (
              <>
                <button type="button" className="mac-button default" onClick={onNext}>
                  Got next
                </button>
                <button type="button" className="mac-button" onClick={onComputer}>
                  Play the computer
                </button>
              </>
            ) : (
              <button type="button" className="mac-button default" aria-disabled={asked || undefined} onClick={onRematch}>
                {rival ? 'Rematch' : 'Again'}
              </button>
            )}
            <button type="button" className="mac-button" onClick={onLeave}>
              Done
            </button>
          </div>
          {!rival && <HardToggle game="penalty" />}
        </div>
      )}
    </>
  );
}
