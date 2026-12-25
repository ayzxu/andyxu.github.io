/* FrameCap — the scene's frames, held to the FPS cap (frameCap.ts). With one
   set the canvas stops drawing of its own accord and is told when to. Under
   the screensaver it isn't told at all, as nobody would see them. */

import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { pacer, type FpsCap } from './frameCap';
import { useScreensaverUp } from '../../lib/screensaverState';

export function FrameCap({ cap }: { cap: FpsCap }) {
  const get = useThree((s) => s.get);
  /** the scene's clock, which starts again from 0 whenever who drives it
      changes: put back to where it was, as things are timed by it */
  const clock = useRef(0);
  useFrame((s) => {
    clock.current = s.clock.elapsedTime;
  }, -1000);
  /** under the screensaver: no frames at all till it goes */
  const away = useScreensaverUp();

  // The canvas drawing when it likes, or only when it's told. Taken from it,
  // it's let go of any frame it had already been asked for, too: that one
  // would still come, with the time as the browser gives it, in ms where the
  // clock counts seconds. (And so one effect for this and another for the
  // telling, so that going from one cap to another, or under the screensaver
  // and back with a cap on, never hands the canvas back to itself between.)
  const held = cap > 0 || away;
  useLayoutEffect(() => {
    if (!held) return;
    const s = get();
    s.setFrameloop('never');
    s.clock.elapsedTime = clock.current;
    s.internal.frames = 0;
    return () => {
      s.setFrameloop('always');
      s.clock.elapsedTime = clock.current;
      s.invalidate();
    };
  }, [held, get]);

  useLayoutEffect(() => {
    if (!cap || away) return;
    const draw = pacer(cap);
    let from = NaN;
    let id = 0;
    const offered = (now: number) => {
      id = requestAnimationFrame(offered);
      if (!draw(now)) return;
      if (Number.isNaN(from)) from = now / 1000 - clock.current - 1 / cap;
      get().advance(now / 1000 - from);
    };
    id = requestAnimationFrame(offered);
    return () => cancelAnimationFrame(id);
  }, [cap, away, get]);
  return null;
}
