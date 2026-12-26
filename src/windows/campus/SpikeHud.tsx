/* SpikeHud — the spikeball (roundnet) game over the view: the score, you and your mate against
   the two of them, first to 11 and two clear; a dot by whichever side is serving; in the middle,
   the touches the side with the ball has used of its three (as dots, filled as they go), or who's
   serving between rallies; what just happened (a kill, a rim, a second serve); a line on what to
   press right now (from spikeballGame's prompt, which follows the ball: 'F just as it reaches you: pop
   it to your mate', '…: smash it onto the net', 'F to dive for it'), a word on how your last
   touch was timed (Perfect!, Good, Early, Late), whether it's a second serve, and at the end
   who won, with Rematch and Done. It reads spikeballGame.ts and re-renders only when that bumps
   its version, which it does a few times a rally, not every frame, so nothing here needs drawing
   outside React. It uses the hoops and
   tennis HUD's classes, so it looks like them and needs no new CSS. */

import { useSyncExternalStore } from 'react';
import { SPIKE_TO, spike, spikeVersion, subscribeSpike } from './spikeballGame';
import { TouchHint } from './TouchHint';

import { CursorFree } from './CursorFree';
import { HardTag, HardToggle, HardWon } from './HardToggle';

type Props = { touch: boolean; onRematch: () => void; /** with other people: another, when everyone's asked */ onAgain: () => void; asked: boolean; onLeave: () => void; /** the result's up, with its buttons: the cursor's wanted */ onOver?: () => void };

/** One side at game point: ahead, at 10 or more (or one off the cap), and a point from winning */
function gamePoint(a: number, b: number): boolean {
  return (a >= SPIKE_TO - 1 && a - b >= 1) || a === 14;
}

export function SpikeHud({ touch, onRematch, onAgain, asked, onLeave, onOver }: Props) {
  useSyncExternalStore(subscribeSpike, spikeVersion);
  if (!spike.on) return null;
  const { together, score, banner, phase, serving, touches, side, mate, them, winner, second, timing } = spike;
  const usServe = serving !== 'them';
  const over = phase === 'over';
  // the middle: three dots for the touches in a rally (filled as they're
  // used, the side's name under them), else who's about to serve
  let mid: string;
  let midLabel: string;
  if (over) {
    mid = `to ${SPIKE_TO}`;
    midLabel = mid;
  } else if (phase === 'rally') {
    mid = '●'.repeat(Math.min(3, touches)) + '○'.repeat(Math.max(0, 3 - touches));
    midLabel = `${side === 'us' ? 'your side' : 'their side'}, ${touches} of 3 touches`;
  } else {
    mid = serving === 'you' ? 'your serve' : serving === 'mate' ? `${mate} serves` : 'their serve';
    // (the first one missed: one more go)
    if (second) mid += ' · 2nd';
    midLabel = second ? mid.replace(' · 2nd', ', second serve') : mid;
  }
  // what to press right now (stays up while it's true), and the keys (on a
  // phone a line that fades after the first few times)
  const now = touch ? spike.touchPrompt : spike.prompt;
  const keys = touch
    ? "You're run to your ball: Hit just as it reaches you (on time hits hardest). The stick aims."
    : "You're run to your ball: F just as it reaches you (on time hits hardest) · WASD aims: A/D cut, W harder, S dink · Q smash now · Space jump · B leave";
  return (
    <>
      <div
        className="campus-hoops campus-spike"
        role="status"
        aria-label={`Spikeball to ${SPIKE_TO}: you and ${mate} ${score.us}, ${them} ${score.them}, ${midLabel}`}
      >
        <div className="campus-hoops-team" data-side="us" data-ball={usServe && !over}>
          <span className="campus-hoops-names">You & {mate}</span>
          <b data-point={!over && gamePoint(score.us, score.them)}>{score.us}</b>
        </div>
        <div className="campus-hoops-mid" data-side={phase === 'rally' ? side : undefined}>
          <small>{mid}</small>
          {phase !== 'rally' && <HardTag on={spike.hard} />}
        </div>
        <div className="campus-hoops-team" data-side="them" data-ball={!usServe && !over}>
          <b data-point={!over && gamePoint(score.them, score.us)}>{score.them}</b>
          <span className="campus-hoops-names">{them}</span>
        </div>
      </div>
      {banner && !over && (
        <p key={`banner-${banner.id}`} className="campus-hoops-banner" data-tone={banner.tone} aria-live="polite">
          {banner.text}
        </p>
      )}
      {timing && phase === 'rally' && (
        <p key={`timing-${timing.id}`} className="campus-spike-timing" data-tone={timing.tone} aria-live="polite">
          {timing.text}
        </p>
      )}
      {now && !over && <p className="campus-hoops-clear campus-lawn-clear">{now}</p>}
      {over && (
        <div className="campus-panel campus-hoops-final" role="dialog" aria-label="Game over">
          <CursorFree free={onOver} />
          <strong data-tone={winner === 'us' ? 'good' : 'bad'}>{winner === 'us' ? `You and ${mate} win` : `${them} win`}</strong>
          <span className="campus-hoops-final-score">
            {score.us} – {score.them}
          </span>
          <HardWon beat={spike.beat} />
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" aria-disabled={(together && asked) || undefined} onClick={together ? onAgain : onRematch}>
              {together && asked ? 'Waiting for the others…' : 'Rematch'}
            </button>
            <button type="button" className="mac-button" onClick={onLeave}>
              Done
            </button>
          </div>
          {!together && <HardToggle game="spike" />}
        </div>
      )}
      {!over &&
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
