/* FriendPanel — a shootout against a friend, before it's on: the link to
   send them, and how it's going. It starts by itself when they've come. */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { inviteLink } from './duel';
import { friend, friendVersion, inviteFriend, joinFriend, leaveFriend, subscribeFriend } from './friend';

export function FriendPanel({ touch }: { touch: boolean }) {
  useSyncExternalStore(subscribeFriend, friendVersion);
  const [note, setNote] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const { status, code, host } = friend;
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 2600);
    return () => window.clearTimeout(t);
  }, [note]);
  if (status === 'off') return null;
  const link = inviteLink(code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setNote('Copied. Send it to them');
    } catch {
      box.current?.select();
      setNote('Copy it from the box');
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: 'Penalty shootout', text: 'Penalties. You and me.', url: link });
    } catch {
      // (thought better of it)
    }
  };
  const canShare = touch && typeof navigator.share === 'function';
  const over = status === 'full' || status === 'lost' || status === 'left';
  const title =
    status === 'full'
      ? 'That one’s taken'
      : status === 'lost'
        ? 'Can’t reach the match'
        : status === 'left'
          ? 'Your friend left'
          : host
            ? 'Play a friend'
            : 'Joining your friend';
  const what =
    status === 'full'
      ? 'There are two people playing on that link already.'
      : status === 'lost'
        ? 'Check your connection, then try again.'
        : status === 'left'
          ? 'Send them the link again, or start a new one.'
          : status === 'calling'
            ? 'Connecting…'
            : host
              ? 'Send them this link. It starts as soon as they open it, so carry on till then.'
              : 'They’re not here just now. It starts as soon as they are.';
  return (
    <div className="campus-panel campus-friend" id="campus-friend" role="dialog" aria-label="Play a friend">
      <p className="campus-panel-title">{title}</p>
      <p className="campus-panel-note" aria-live="polite">
        {what}
      </p>
      {host && (status === 'waiting' || status === 'left') && (
        <>
          <input ref={box} className="campus-friend-link" readOnly value={link} aria-label="The link to send" onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="mac-button default" onClick={() => void (canShare ? share() : copy())}>
            {canShare ? 'Send link' : 'Copy link'}
          </button>
          {canShare && (
            <button type="button" className="mac-button" onClick={() => void copy()}>
              Copy link
            </button>
          )}
        </>
      )}
      {status === 'waiting' && (
        <p className="campus-friend-wait" role="status">
          <i aria-hidden />
          Waiting for your friend
        </p>
      )}
      {over && (
        <button type="button" className="mac-button default" onClick={() => (status === 'lost' ? joinFriend(code, host) : inviteFriend())}>
          {status === 'lost' ? 'Try again' : 'Start a new one'}
        </button>
      )}
      <button type="button" className="mac-button" onClick={leaveFriend}>
        {over ? 'Close' : 'Cancel'}
      </button>
      {note && (
        <p className="campus-panel-note" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
