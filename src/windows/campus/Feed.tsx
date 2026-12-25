/* Feed — the lines down the side (feed.ts): each there while it's news, and
   all of the latest with the box you write in open. One about somebody
   waiting for a game has the way there on it: a click, or N, which is how
   you're in line for it once you've got there. */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { chat, chatVersion, subscribeChat } from './chat';
import { feed, feedVersion, offered, subscribeFeed, wanted } from './feed';
import { nextVersion, subscribeNext } from './gotNext';
import type { FeedSetting } from './graphics';
import type { Court } from './onlineProtocol';

type Props = {
  /** what of it you want (graphics.ts), and whether that's what others say */
  shows: FeedSetting;
  others: boolean;
  /** you could go now (not in a game, or a race); the court you're by; and N's yours to press */
  free: boolean;
  near: string | null;
  keys: boolean;
  onGo: (court: Court) => void;
  onJoin: () => void;
};

export function Feed({ shows, others, free, near, keys, onGo, onJoin }: Props) {
  useSyncExternalStore(subscribeFeed, feedVersion, feedVersion);
  useSyncExternalStore(subscribeNext, nextVersion, nextVersion);
  useSyncExternalStore(subscribeChat, chatVersion, chatVersion);
  const el = useRef<HTMLDivElement>(null);
  const { open } = chat;
  const lines = feed.entries.filter((e) => (open || e.state !== 'old') && (shows === 'all' || (shows === 'chat' ? e.kind === 'said' : shows === 'games' && e.kind === 'game')) && (others || e.kind !== 'said' || e.who === 'You'));
  const last = lines[lines.length - 1]?.n;
  // (the latest at the foot, in view)
  useEffect(() => {
    const box = el.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [open, last]);
  const next = offered();
  // (the last word on each court's the one with the way there)
  const latest = new Map(lines.filter((e) => e.court).map((e) => [e.court, e.n]));
  return (
    <div ref={el} className="campus-feed" data-open={open || undefined} role="log" aria-live="polite" aria-label="Chat and announcements">
      {lines.map((e) => (
        <p key={e.n} data-kind={e.kind} data-state={open ? 'new' : e.state}>
          <b style={e.glow ? { color: e.glow } : undefined}>{e.who}</b>
          {e.kind === 'said' ? ': ' : ' '}
          {e.text}
          {e.court && free && latest.get(e.court) === e.n && wanted(e.court) && (
            <button
              type="button"
              // (the keys stay with the game)
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => (near === e.court ? onJoin() : onGo(e.court!))}
            >
              {near === e.court ? 'Join' : 'Go there'}
              {keys && (near ? near === e.court : next === e.court) && <kbd aria-hidden>N</kbd>}
            </button>
          )}
        </p>
      ))}
    </div>
  );
}
