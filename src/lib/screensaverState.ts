/* screensaverState — whether the screensaver is covering the screen. While it
   is, nothing under it can be seen, so what draws itself every frame (the 3D
   windows, see campus/FrameCap.tsx) can stop until it goes. */

import { useSyncExternalStore } from 'react';

let up = false;
const listeners = new Set<() => void>();

export function isScreensaverUp(): boolean {
  return up;
}

export function setScreensaverUp(value: boolean): void {
  if (value === up) return;
  up = value;
  listeners.forEach((fn) => fn());
}

export function subscribeScreensaver(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Whether the screensaver is covering the screen, as a component sees it */
export function useScreensaverUp(): boolean {
  return useSyncExternalStore(subscribeScreensaver, isScreensaverUp, () => false);
}
