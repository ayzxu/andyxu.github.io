/* Curtain — fade.ts, over the view and everything on it. */

import { useSyncExternalStore } from 'react';
import { CLOSES, curtainDrawn, OPENS, subscribeCurtain } from './fade';

export function Curtain() {
  const drawn = useSyncExternalStore(subscribeCurtain, curtainDrawn);
  return <div className="campus-curtain" data-drawn={drawn} aria-hidden style={{ transitionDuration: `${drawn === 'opening' || drawn === 'open' ? OPENS : CLOSES}ms` }} />;
}
