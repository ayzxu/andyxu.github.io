/* VolleyHud — grass doubles over the view: the score (you and your partner
   against the two across the net, first to 11), who's serving, how many of
   your side's three touches are used (dots), what just happened, the one
   thing to press right now (`prompt`, or the phone's `touchPrompt`), a line
   on the buttons, and at the end who won with a rematch. Reads
   volleyGame.ts; built like TennisHud.tsx, with the same classes. */

import { useSyncExternalStore } from 'react';
import { subscribeVolley, volley, volleyVersion } from './volleyGame';
import { TouchHint } from './TouchHint';

import { CursorFree } from './CursorFree';
import { HardTag, HardToggle, HardWon } from './HardToggle';
import { ReplayTag } from './ReplayTag';

type Props = { touch: boolean; onRematch: () => void; /** with other people: another, when everyone's asked */ onAgain: () => void; asked: boolean; onLeave: () => void; /** the result's up, with its buttons: the cursor's wanted */ onOver?: () => void };

export function VolleyHud({ touch, onRematch, onAgain, asked, onLeave, onOver }: Props) {
  useSyncExternalStore(subscribeVolley, volleyVersion);
  if (!volley.on) return null;
  const { together, score, banner, phase, serving, touches, to, mate, them, winner, grade, rally, stats } = volley;
  const point = (n: number, m: number) => n >= to - 1 && n > m;
  // (what you did, the things there were any of)
  const line = (
    [
      [stats.kills, 'kill', 'kills'],
      [stats.aces, 'ace', 'aces'],
      [stats.blocks, 'block', 'blocks'],
      [stats.digs, 'dig', 'digs'],
      [stats.perfect, 'perfect touch', 'perfect touches'],
      [stats.rally, 'over the net in the longest rally', 'over the net in the longest rally'],
    ] as const
  ).filter(([n]) => n > 0);
  const now = volley.replay ? '' : touch ? volley.touchPrompt : volley.prompt;
  const keys = touch
    ? 'Hit passes, or spikes in the air. Set sets, or blocks at the net.'
    : 'F pass (in the air: spike) · Q set (in the air: block; serving: a jump serve) · Space jump · WASD aims';
  const serveLine = serving === 'you' ? 'your serve' : serving === 'mate' ? `${mate} serves` : 'their serve';
  return (
    <>
      <div className="campus-hoops campus-volley" role="status" aria-label={`Grass doubles: you and ${mate} ${score.us}, ${them} ${score.them}, first to ${to}, ${serveLine}`}>
        <div className="campus-hoops-team" data-side="us" data-ball={serving !== 'them' && phase !== 'over'}>
          <span className="campus-hoops-names">You &amp; {mate}</span>
          <b data-point={point(score.us, score.them)}>{score.us}</b>
        </div>
        <div className="campus-hoops-mid">
          <small>{phase === 'over' ? `to ${to}` : serveLine}</small>
          {phase !== 'rally' && <HardTag on={volley.hard} />}
          {phase === 'rally' && (
            <small aria-label={`${touches} of 3 touches used`} style={{ letterSpacing: '0.2em' }}>
              {[0, 1, 2].map((i) => (i < touches ? '●' : '○')).join('')}
            </small>
          )}
          {phase === 'rally' && rally >= 4 && (
            <small key={rally} className="campus-volley-rally">
              Rally {rally}
            </small>
          )}
          {phase !== 'rally' && phase !== 'over' && (point(score.us, score.them) || point(score.them, score.us)) && <small className="campus-volley-point">Match point</small>}
        </div>
        <div className="campus-hoops-team" data-side="them" data-ball={serving === 'them' && phase !== 'over'}>
          <b data-point={point(score.them, score.us)}>{score.them}</b>
          <span className="campus-hoops-names">{them}</span>
        </div>
      </div>
      {volley.replay && <ReplayTag skip={touch ? 'Hit to skip' : 'F to skip'} />}
      {banner && phase !== 'over' && (
        <p key={banner.id} className="campus-hoops-banner" data-tone={banner.tone} aria-live="polite">
          {banner.text}
        </p>
      )}
      {grade && phase !== 'over' && !volley.replay && (
        <p key={`grade-${grade.id}`} className="campus-spike-timing campus-volley-grade" data-tone={grade.tone} aria-hidden>
          {grade.text}
        </p>
      )}
      {now && phase !== 'over' && <p className="campus-hoops-clear campus-lawn-clear">{now}</p>}
      {phase === 'over' && (
        <div className="campus-panel campus-hoops-final" role="dialog" aria-label="Match over">
          <CursorFree free={onOver} />
          <strong data-tone={winner === 'us' ? 'good' : 'bad'}>{winner === 'us' ? `You and ${mate} win` : `${them} win`}</strong>
          <span className="campus-hoops-final-score">
            {score.us} – {score.them}
          </span>
          {line.length > 0 && (
            <ul className="campus-volley-stats" aria-label="Your match">
              {line.map(([n, one, many]) => (
                <li key={one}>
                  <b>{n}</b> {n === 1 ? one : many}
                </li>
              ))}
            </ul>
          )}
          <HardWon beat={volley.beat} />
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" aria-disabled={(together && asked) || undefined} onClick={together ? onAgain : onRematch}>
              {together && asked ? 'Waiting for the others…' : 'Rematch'}
            </button>
            <button type="button" className="mac-button" onClick={onLeave}>
              Done
            </button>
          </div>
          {!together && <HardToggle game="volley" />}
        </div>
      )}
      {phase !== 'over' &&
        !volley.replay &&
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
