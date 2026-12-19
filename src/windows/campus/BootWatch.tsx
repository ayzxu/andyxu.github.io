/* Inside the campus's Canvas: tells the loading screen (boot.ts) each time
   a frame is drawn, so it lifts only once the world is really on screen. */
import { useFrame } from '@react-three/fiber';
import type { Boot } from './boot';

export default function BootWatch({ boot }: { boot: Boot }) {
  useFrame(() => boot.frame());
  return null;
}
