/* BrawlHud — how many you've landed in a row, and what the last of them was
   called (brawl.ts): a line that jumps a little with each one, and fades once it's over. */

import { useSyncExternalStore } from 'react';
import { brawl, subscribeBrawl } from './brawl';

export function BrawlHud() {
  const version = useSyncExternalStore(subscribeBrawl, () => brawl.version);
  const { count, called } = brawl;
  // (one punch isn't anything to shout about)
  if (!version || (count < 2 && !called)) return null;
  return (
    <p key={version} className="campus-brawl" data-big={count >= 5 || undefined} role="status">
      {called && <span>{called}</span>}
      {count > 1 && (
        <b>
          {count} <small>hits</small>
        </b>
      )}
    </p>
  );
}
