/* HoopsHud — a 2-on-2's scoreboard over the view: the score to 21, whose
   ball it is, who's red hot, whether it has to go back out past the arc,
   your turbo, the jump-shot meter while you're up with it (let go at the
   top), what just happened, the bars and a skip hint while a ball that's
   gone out is followed or a made basket's scene plays, your dunk package
   (tap to change it) before each check, and at the end who won with a rematch.
   With other people in it (hoopsNet.ts), the last of the shot clock too. Reads
   hoopsGame.ts's match; the meters are drawn every frame without React. */

import { ReplayTag } from './ReplayTag';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { CLOCK_SHOWN, cyclePackage, match, matchVersion, nameOf, subscribeMatch, SWEET, TARGET } from './hoopsGame';
import { packageOf } from './dunks';

import { CursorFree } from './CursorFree';
import { HardTag, HardToggle, HardWon } from './HardToggle';

type Props = { touch: boolean; onRematch: () => void; /** with other people: another, when everyone's asked */ onAgain: () => void; asked: boolean; onLeave: () => void; /** the result's up, with its buttons: the cursor's wanted */ onOver?: () => void };

export function HoopsHud({ touch, onRematch, onAgain, asked, onLeave, onOver }: Props) {
  useSyncExternalStore(subscribeMatch, matchVersion);
  const meter = useRef<HTMLDivElement>(null);
  const turbo = useRef<HTMLDivElement>(null);
  const dunk = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let raf = 0;
    let shown = false;
    let fuel = '';
    let reach = -1;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = meter.current;
      if (el) {
        const on = !!match.jumper && match.holder === 'you';
        if (on !== shown) el.hidden = !(shown = on);
        if (on) {
          const c = match.charge;
          el.style.setProperty('--charge', c.toFixed(3));
          el.dataset.zone = c > SWEET ? 'green' : '';
        }
      }
      // in reach of a dunk with the ball: say so, by the rim and on the
      // phone's Dunk button
      const r = match.on && match.phase === 'live' && match.holder === 'you' ? match.canDunk : 0;
      if (r !== reach) {
        reach = r;
        const p = dunk.current;
        if (p) {
          p.hidden = !r;
          p.dataset.turbo = String(r === 2);
          p.textContent = r === 2 ? (touch ? 'Hold Turbo, tap Dunk' : 'Shift + E to dunk') : touch ? 'Dunk!' : 'E to dunk';
        }
      }
      // (looked up each frame: the phone's buttons come and go with the game)
      const ready = String(r === 1);
      for (const b of document.querySelectorAll<HTMLElement>('.campus-pad-dunk')) if (b.dataset.ready !== ready) b.dataset.ready = ready;
      const t = turbo.current;
      if (t) {
        const f = match.turbo.toFixed(2);
        if (f !== fuel) {
          t.style.setProperty('--fuel', (fuel = f));
          t.dataset.low = String(match.turbo < 0.15);
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [touch]);

  if (!match.on) return null;
  const { together, score, names, poss, phase, banner } = match;
  const yours = match.holder === 'you';
  const clear = match.clear && phase === 'live' && match.poss === 'us' && (yours || match.holder === match.mate);
  const point = (n: number) => n >= TARGET - 3 && n < TARGET;
  const hot = match.hot ? nameOf(match.hot) : '';
  const cold = [...match.cold];
  // (nobody can stand there with it, with other people waiting to play)
  const left = Math.ceil(match.shotClock);
  const clock = together && phase === 'live' && left <= CLOCK_SHOWN;
  // a scene: a ball gone out followed, or a made basket's scorer up close
  const out = phase === 'out' || (phase === 'scored' && !!match.celebrate?.cut);
  return (
    <>
      {out && <div className="campus-hoops-cinema" aria-hidden />}
      <div className="campus-hoops" role="status" aria-label={`2-on-2: you and ${names.mate} ${score.us}, ${names.opp[0]} and ${names.opp[1]} ${score.them}, first to ${TARGET}`}>
        <div className="campus-hoops-team" data-side="us" data-ball={poss === 'us' && phase !== 'over'}>
          <span className="campus-hoops-names">You &amp; {names.mate}</span>
          <b data-point={point(score.us)}>{score.us}</b>
        </div>
        <div className="campus-hoops-mid">
          <small>to {TARGET}</small>
          <HardTag on={match.hard} />
          {clock && (
            <small key={left} className="campus-hoops-clock" aria-label={`${left} seconds to shoot`}>
              :{String(left).padStart(2, '0')}
            </small>
          )}
        </div>
        <div className="campus-hoops-team" data-side="them" data-ball={poss === 'them' && phase !== 'over'}>
          <b data-point={point(score.them)}>{score.them}</b>
          <span className="campus-hoops-names">
            {names.opp[0]} &amp; {names.opp[1]}
          </span>
        </div>
      </div>
      <div ref={turbo} className="campus-hoops-turbo" aria-hidden>
        <span>Turbo</span>
        <i />
      </div>
      {/* who's red hot, and who's ice cold */}
      {(hot || cold.length > 0) && (
        <div className="campus-hoops-streaks">
          {hot && (
            <p className="campus-hoops-hot" data-side={match.hot === 'you' || match.hot === match.mate ? 'us' : 'them'}>
              {hot === 'You' ? 'You’re' : `${hot} is`} red hot
            </p>
          )}
          {cold.map((w) => (
            <p key={nameOf(w)} className="campus-hoops-hot" data-cold data-side={w === 'you' || w === match.mate ? 'us' : 'them'}>
              {w === 'you' ? 'You’re' : `${nameOf(w)} is`} ice cold
            </p>
          ))}
        </div>
      )}
      {clear && <p className="campus-hoops-clear">Take it back past the arc</p>}
      {/* (between points, and on the final screen, where the pointer's free to click it) */}
      {(phase === 'intro' || phase === 'check' || phase === 'over') && (
        <button
          type="button"
          className="campus-hoops-pkg"
          aria-label={`Dunk package: ${packageOf(match.pkg).name}. Change it`}
          // (never takes the focus: the keys stay with the game, and Space,
          // to jump, doesn't press it again)
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => cyclePackage()}
        >
          Dunks: <b>{packageOf(match.pkg).name}</b>
        </button>
      )}
      {match.replay && <ReplayTag skip={touch ? 'Tap a button to skip' : 'F to skip'} />}
      {banner && phase !== 'over' && !match.replay && (
        <p key={banner.id} className="campus-hoops-banner" data-tone={banner.tone} aria-live="polite">
          {banner.text}
        </p>
      )}
      <p ref={dunk} className="campus-hoops-dunk" hidden aria-hidden />
      <div ref={meter} className="campus-hoops-meter" hidden aria-hidden>
        <i />
        <span style={{ bottom: `${SWEET * 100}%` }} />
      </div>
      {phase === 'over' && (
        <div className="campus-panel campus-hoops-final" role="dialog" aria-label="Game over">
          <CursorFree free={onOver} />
          <strong data-tone={match.winner === 'us' ? 'good' : 'bad'}>{match.winner === 'us' ? 'You win' : `${names.opp[0]} & ${names.opp[1]} win`}</strong>
          <span className="campus-hoops-final-score">
            {score.us} – {score.them}
          </span>
          <HardWon beat={match.beat} />
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" aria-disabled={(together && asked) || undefined} onClick={together ? onAgain : onRematch}>
              {together && asked ? 'Waiting for the others…' : 'Run it back'}
            </button>
            <button type="button" className="mac-button" onClick={onLeave}>
              Done
            </button>
          </div>
          {!together && <HardToggle game="hoops" />}
        </div>
      )}
      {/* (with other people nobody skips: it's their game too) */}
      {out && !together && <p className="campus-hoops-skip" data-touch={touch}>{touch ? 'Tap Shoot, Pass or Dunk to skip' : 'F, Q, E or Space to skip'}</p>}
      {!touch && phase !== 'over' && !out && !match.replay && (
        <p className="campus-hoops-keys" aria-hidden>
          {yours
            ? 'Hold F for a jumper, let go at the top of the jump · E near the rim to dunk (hold it to hang on the rim) · Q pass (a lob if they’re at the rim)'
            : poss === 'us'
              ? 'Q calls for it (at the rim: throw it up) · Shift turbo'
              : 'F swipe · Shift+F shove · Space jump to block'}
        </p>
      )}
    </>
  );
}
