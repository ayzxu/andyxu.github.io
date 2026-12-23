/* Inside the campus's Canvas: tells the loading screen (boot.ts) each time
   a frame is drawn, so it lifts only once the world is really on screen. */
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { GROUND_WAIT, type Boot } from './boot';

export default function BootWatch({ boot, ground }: { boot: Boot; /** whether there's ground drawn where you are */ ground: () => boolean }) {
  const since = useRef(0);
  useFrame(() => {
    since.current ||= performance.now();
    if (ground() || performance.now() - since.current > GROUND_WAIT) boot.frame();
  });
  return null;
}
