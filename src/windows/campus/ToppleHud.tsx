/* ToppleHud — Tartan Topple's card: how far down the track the runner's
   got and the time, written straight to the page each frame; your best;
   the keys; and, once the run's over, how it went. */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { RACE, distance } from './topple';
import { metres, subscribeTopple, topple } from './toppleGame';

const seconds = (t: number) => `${t.toFixed(2)} s`;

export function ToppleHud({ touch, onAgain, onDone }: { touch: boolean; onAgain: () => void; onDone: () => void }) {
  // re-render when the run starts, ends or restarts
  useSyncExternalStore(subscribeTopple, () => topple.version);
  const dist = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const r = topple.runner;
      if (dist.current) dist.current.textContent = metres(Math.min(RACE, distance(r)));
      if (time.current) time.current.textContent = seconds(r.time);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);
  const r = topple.runner;
  const rec = topple.record;
  const res = topple.result;
  // (on a phone the pads say what they do: only how to hold them, before the gun)
  const keys = touch ? 'Hold the pads, don’t tap' : 'A S thighs · K L knees · hold, don’t tap · R restart · T leave';
  const ready = r.phase === 'ready';
  return (
    <>
      {/* (the result card says it all once the run's over) */}
      {!res && (
        <div className={`campus-race campus-topple${ready ? ' is-ready' : ''}`} aria-hidden>
          <span className="campus-race-where">Tartan Topple · 100 m</span>
          <span className="campus-race-time" ref={dist} />
          <span className="campus-race-split" ref={time} />
          <span className="campus-race-hint">
            {rec.best > 0 ? `Best ${metres(rec.best)}${rec.time !== null ? ` · 100 m in ${seconds(rec.time)}` : ''}` : 'No best yet'}
          </span>
          {(!touch || ready) && (
            <span className="campus-race-hint">{ready ? `${keys}. The gun goes on your first ${touch ? 'press' : 'key'}.` : keys}</span>
          )}
        </div>
      )}
      {res && (
        <div className="campus-panel campus-race-done" role="dialog" aria-label="Tartan Topple result">
          <p className="campus-panel-title">
            {res.kind === 'won' ? (res.best ? 'New best time!' : 'Finished!') : res.best ? 'New best!' : r.fell === 'head' ? 'Face first' : 'Down'}
          </p>
          <p className="campus-race-final">{res.kind === 'won' ? seconds(res.time) : metres(res.distance)}</p>
          <p className="campus-race-note">
            {res.kind === 'won'
              ? res.previousTime === null
                ? 'You ran the whole 100 m. The crowd can’t believe it either.'
                : res.best
                  ? `${(res.previousTime - res.time).toFixed(2)} s faster than your best.`
                  : `Your best is ${seconds(res.previousTime)}.`
              : res.best
                ? res.previous > 0
                  ? `${(res.distance - res.previous).toFixed(1)} m further than your best, and the flag moves up.`
                  : 'Your first flag is on the track. Beat it next time.'
                : res.previous > 0
                  ? `Your best is ${metres(res.previous)}. ${touch ? 'Tap Run again' : 'Space or R'} to go again.`
                  : 'Keep the head up: small swings, held, work better than mashing.'}
          </p>
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" onClick={onAgain}>
              Run again
            </button>
            <button type="button" className="mac-button" onClick={onDone}>
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
