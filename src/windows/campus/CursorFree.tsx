/* A menu to click has come up over a view that's holding the mouse (a game
   just ended): give the cursor back, so it can be clicked. */
import { useEffect } from 'react';

export function CursorFree({ free }: { free?: () => void }) {
  useEffect(() => free?.(), [free]);
  return null;
}
