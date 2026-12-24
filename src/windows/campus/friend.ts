/* friend — the one shootout against a friend this page can have on: the
   connection (duel.ts) and the game (penalty.ts) put together, for the
   window to show and start.

   The place you've got in a match is remembered for as long as this tab's
   open, so a reload in the middle of one comes back to it. */

import { DuelLink, newCode, type Rival } from './duel';
import { isCode, isToken } from './duelProtocol';
import { ONLINE_URL } from './online';
import { duelAway, duelLeft, endPenalties, penalty, startDuel, subscribePenalty } from './penalty';

/** Whether there's a room to play in at all */
export const canInvite = !!ONLINE_URL;

const listeners = new Set<() => void>();
let version = 0;
export const friendVersion = () => version;
export function subscribeFriend(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
function changed() {
  version++;
  listeners.forEach((f) => f());
}

/** Whoever's to be got ready for it: off your bike, out of any other game (the window's to do) */
let ready: ((r: Rival) => void) | null = null;
export function onFriend(f: ((r: Rival) => void) | null) {
  ready = f;
}

/* Where you were, for a reload */
const KEY = 'andyos-campus-duel-v1';
/** a place is only kept so long after you've gone (s): no use going back later */
const STILL = 45;
type Kept = { code: string; me: string; host: boolean; at: number };
function kept(): Kept | null {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    return k && isCode(k.code) && isToken(k.me) && typeof k.at === 'number' ? { code: k.code, me: k.me, host: !!k.host, at: k.at } : null;
  } catch {
    return null;
  }
}
function keep(k: Kept | null) {
  try {
    if (k) sessionStorage.setItem(KEY, JSON.stringify(k));
    else sessionStorage.removeItem(KEY);
  } catch {
    // (not allowed: a reload's a goodbye, then)
  }
}

const was = kept();
export const friend: DuelLink = new DuelLink(
  {
    begin: (r) => {
      if (penalty.rival !== r) ready?.(r);
      startDuel(r);
      playing = true;
    },
    changed: () => {
      duelAway(friend.status === 'away');
      if (friend.status === 'full' || friend.status === 'lost') keep(null);
      changed();
    },
    left: () => {
      duelLeft();
      changed();
    },
  },
  was ? { me: was.me } : {},
);
let playing = false;
// (left the game, however: a race begun, B, the window closed. So you've left the match)
subscribePenalty(() => {
  if (!playing || penalty.rival === friend.rival) return;
  playing = false;
  leaveFriend();
});
let still = 0;
export function joinFriend(code: string, host: boolean) {
  friend.join(code, host);
  keep({ code, me: friend.me, host, at: Date.now() });
  // still here: so a reload now comes back
  window.clearInterval(still);
  still = window.setInterval(() => {
    if (friend.status === 'off') window.clearInterval(still);
    else keep({ code: friend.code, me: friend.me, host: friend.host, at: Date.now() });
  }, 4000);
}
/** Ask someone: a new code, and wait for them */
export const inviteFriend = () => joinFriend(newCode(), true);
export function leaveFriend() {
  friend.leave();
  keep(null);
}
/** Out of the match and the game both */
export function quitFriend() {
  leaveFriend();
  if (penalty.rival) endPenalties();
}
/** The match a reload interrupted, if it was only just now */
export function unfinished(): { code: string; host: boolean } | null {
  return was && Date.now() - was.at < STILL * 1000 ? was : null;
}
