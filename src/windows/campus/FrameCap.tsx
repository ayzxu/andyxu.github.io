/* FrameCap — the scene's frames, held to the FPS cap (frameCap.ts). With one
   set the canvas stops drawing of its own accord and is told when to. */

import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { pacer, type FpsCap } from './frameCap';

export function FrameCap({ cap }: { cap: FpsCap }) {
  const get = useThree((s) => s.get);
  /** the scene's clock, which starts again from 0 whenever who drives it
      changes: put back to where it was, as things are timed by it */
  const clock = useRef(0);
  useFrame((s) => {
    clock.current = s.clock.elapsedTime;
  }, -1000);

  useLayoutEffect(() => {
    if (!cap) return;
    const s = get();
    s.setFrameloop('never');
    s.clock.elapsedTime = clock.current;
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
    return () => {
      cancelAnimationFrame(id);
      s.setFrameloop('always');
      s.clock.elapsedTime = clock.current;
      s.invalidate();
    };
  }, [cap, get]);
  return null;
}
