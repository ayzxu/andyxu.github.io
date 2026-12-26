/* Inside the campus's Canvas: tells the loading screen (boot.ts) each time
   a frame is drawn, so it lifts only once the world is really on screen.

   And while that screen's up, everything's drawn, not just what the camera
   faces. The graphics card builds a thing's shader the first time it's
   drawn, which holds the page for a tenth of a second or more; left to the
   first time you turn round, that came as a run of hitches in the first few
   seconds of looking about. Behind the loading screen nobody sees them. */
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { GROUND_WAIT, type Boot } from './boot';

export default function BootWatch({ boot, ground }: { boot: Boot; /** whether there's ground drawn where you are */ ground: () => boolean }) {
  const since = useRef(0);
  const scene = useThree((s) => s.scene);
  /** what's been told not to mind where the camera looks, to be told to again */
  const drawn = useRef<THREE.Object3D[]>([]);
  useEffect(
    () => () => {
      for (const o of drawn.current) o.frustumCulled = true;
      drawn.current = [];
    },
    [],
  );
  useFrame(() => {
    since.current ||= performance.now();
    if (boot.get().stage !== 'ready') {
      scene.traverse((o) => {
        if (!o.frustumCulled) return;
        o.frustumCulled = false;
        drawn.current.push(o);
      });
    } else if (drawn.current.length) {
      for (const o of drawn.current) o.frustumCulled = true;
      drawn.current = [];
    }
    if (ground() || performance.now() - since.current > GROUND_WAIT) boot.frame();
  });
  return null;
}
