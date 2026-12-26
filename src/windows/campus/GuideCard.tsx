/* What Kit says: a speech card at the bottom of the view, with the keys
   for the move (lit as the ghost presses them), a row of dots for how far
   along you are, and Skip. At the end, the way on: Andy's tour, or off you
   go. On a phone, the buttons' names stand in for the keys. */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { demoAt, endGuide, guide, nextStep, nudge, STEPS, stuck, stepAt, subscribeGuide } from './guide';
import { groundAt } from './world';
import type { PlayerState } from './runner';

type Props = {
  player: React.RefObject<PlayerState>;
  touch: boolean;
  /** Andy's tour, offered at the end (if there is one) */
  onTour?: () => void;
  /** back to the view, after a button here */
  onDone: () => void;
};

/** The moves (not hello and goodbye), for the dots */
const MOVES = STEPS.filter((s) => s.keys.length && s.id !== 'bye');

export function GuideCard({ player, touch, onTour, onDone }: Props) {
  useSyncExternalStore(subscribeGuide, () => guide.version);
  const caps = useRef<HTMLParagraphElement>(null);
  const tip = useRef<HTMLSpanElement>(null);

  // the keys light up with the ghost, and a nudge when something comes first
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const step = stepAt(guide.at);
      const down = new Set(demoAt(step.id, guide.demoT).pressed);
      const list = touch ? step.touch : step.keys;
      caps.current?.querySelectorAll('kbd').forEach((k, i) => {
        // (on a phone, a button lights with the key it stands for)
        const lit = touch ? (step.id === 'jet' ? (i === 0 ? down.has('J') : down.has('Space')) : down.size > 0) : down.has(list[i]);
        k.dataset.down = lit && guide.cheer <= 0 ? 'yes' : '';
      });
      const s = player.current;
      if (tip.current && s) {
        const n = guide.cheer > 0 || guide.t < 1.2 ? null : nudge(step.id, s, s.y - groundAt(s.x, s.z), touch);
        if (tip.current.textContent !== (n ?? '')) tip.current.textContent = n ?? '';
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [player, touch]);

  if (!guide.on || guide.paused) return null;
  const step = stepAt(guide.at);
  const cheering = guide.cheer > 0;
  const keys = touch ? step.touch : step.keys;
  const move = MOVES.findIndex((m) => m.id === step.id);
  const bye = step.id === 'bye';
  const close = () => {
    endGuide();
    onDone();
  };

  return (
    <div className={`campus-guide${cheering ? ' is-cheering' : ''}${bye ? ' is-bye' : ''}`} role="dialog" aria-label="Kit, your guide">
      <div className="campus-guide-head">
        <span className="campus-guide-face" aria-hidden>
          K
        </span>
        <span className="campus-guide-name">Kit</span>
        {move >= 0 || bye ? (
          <span className="campus-guide-dots" aria-label={bye ? 'All done' : `Move ${move + 1} of ${MOVES.length}`}>
            {MOVES.map((m, i) => (
              <i key={m.id} data-state={bye || i < move || (i === move && cheering) ? 'done' : i === move ? 'now' : ''} />
            ))}
          </span>
        ) : null}
        {!bye && (
          <button type="button" className="campus-guide-skip" onClick={close} title={touch ? 'Skip the guide' : 'Skip the guide (X)'}>
            Skip{touch ? '' : <kbd>X</kbd>}
          </button>
        )}
      </div>
      <p className="campus-guide-say" aria-live="polite">
        {cheering ? <strong className="campus-guide-praise">{guide.praise}</strong> : touch ? step.sayTouch : step.say}
      </p>
      {!cheering && keys.length > 0 && !bye && (
        <p className="campus-guide-keys" ref={caps}>
          {keys.map((k, i) => (
            <kbd key={i}>{k}</kbd>
          ))}
          <span className="campus-guide-tip" ref={tip} />
          {stuck() && (
            <button
              type="button"
              className="campus-guide-next"
              onClick={() => {
                if (player.current) nextStep(player.current);
                onDone();
              }}
            >
              Next
            </button>
          )}
        </p>
      )}
      {bye && (
        <div className="campus-guide-buttons">
          {onTour && (
            <button
              type="button"
              className="mac-button"
              onClick={() => {
                endGuide();
                onTour();
              }}
            >
              Andy's tour
            </button>
          )}
          <button type="button" className="mac-button default" onClick={close}>
            Explore
          </button>
        </div>
      )}
    </div>
  );
}
