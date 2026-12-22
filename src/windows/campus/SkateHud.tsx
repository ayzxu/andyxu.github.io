/* SkateHud — on a skateboard: the line you're putting together, big, low in
   the middle of the view, and the score run in the skate park (skateRun.ts)
   along the top. Written straight to the page each frame, like the race's. */

import { useEffect, useRef } from 'react';
import type { PlayerState } from './runner';
import { skateLine } from './skate';
import { skateRun } from './skateRun';

const points = (n: number) => Math.round(n).toLocaleString('en-US');

export function SkateHud({ player, touch }: { player: React.RefObject<PlayerState>; touch: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const sum = useRef<HTMLElement>(null);
  const run = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const score = useRef<HTMLSpanElement>(null);
  const best = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let last = '';
    let shown = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const s = player.current;
      if (!s || !box.current) return;
      const line = s.mode === 'ride' ? skateLine(s.ride.skate) : null;
      const key = line ? `${line.state}${line.text}${line.sum}` : '';
      if (key !== last) {
        // (landed: it jumps up at you. The class is taken off and put back
        // so that it does so every time)
        const el = box.current;
        const fresh = line?.state === 'landed' && !last.startsWith(`landed${line.text}`);
        last = key;
        el.dataset.state = line?.state ?? '';
        if (line) {
          words.current!.textContent = line.text;
          sum.current!.textContent = line.sum;
        }
        if (fresh) {
          el.classList.remove('is-landed');
          void el.offsetWidth;
          el.classList.add('is-landed');
        }
      }
      const r = skateRun;
      run.current!.hidden = r.phase === 'off';
      if (r.phase === 'off') return;
      run.current!.dataset.phase = r.phase;
      run.current!.classList.toggle('is-ready', r.phase === 'ready');
      const left = Math.max(0, r.t);
      clock.current!.textContent = r.phase === 'ready' ? String(Math.ceil(left)) : r.phase === 'done' ? (r.record ? 'New best!' : 'Time') : `${Math.floor(Math.ceil(left) / 60)}:${String(Math.ceil(left) % 60).padStart(2, '0')}`;
      clock.current!.dataset.low = r.phase === 'on' && left < 10 ? 'yes' : '';
      // (counted up, not switched)
      shown = r.phase === 'ready' ? 0 : shown + (r.score - shown) * 0.2;
      if (Math.abs(r.score - shown) < 1) shown = r.score;
      score.current!.textContent = r.phase === 'ready' ? 'Score run' : points(shown);
      best.current!.textContent = r.best ? `Best ${points(r.best)}` : 'Your first';
      note.current!.textContent =
        r.phase === 'ready'
          ? 'Land as much as you can before the time’s up'
          : r.phase === 'done'
            ? `${r.line ? `Best line ${points(r.line)}: ${r.words}. ` : ''}${touch ? 'Run' : 'B'} to go again`
            : r.t <= 0
              ? 'Time! Land this one and it counts'
              : '';
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [player, touch]);
  return (
    <>
      <div className="campus-race campus-skate-run" aria-hidden ref={run} hidden>
        <span className="campus-race-where" ref={score} />
        <span className="campus-race-time" ref={clock} />
        <span className="campus-race-split" ref={best} />
        <span className="campus-race-hint" ref={note} />
      </div>
      <div className="campus-combo" aria-hidden ref={box}>
        <span ref={words} />
        <b ref={sum} />
      </div>
    </>
  );
}
