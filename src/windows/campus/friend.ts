/* friend — the one shootout against somebody else this page can have on: the
   connection (duel.ts) and the game (penalty.ts) put together, and the
   line for it (gotNext.ts), which is how you come to be in one.

   The place you've got in a match is remembered for as long as this tab's
   open, so a reload in the middle of one comes back to it. */

import { DuelLink, type Rival } from './duel';
import { isCode, isToken } from './duelProtocol';
import { matchOn, matchOver, neverMind, playedBy } from './gotNext';
import { duelAway, duelLeft, endPenalties, penalty, startDuel, subscribePenalty } from './penalty';

/** Whoever's to be got ready for it: off your bike, out of any other game (the window's to do) */
let ready: (() => void) | null = null;
export function onSent(f: (() => void) | null) {
  ready = f;
}
/** You're wanted for a match: on foot, and out of whatever you were at */
export const getReady = () => ready?.();

/* Where you were, for a reload */
const KEY = 'andyos-campus-duel-v1';
/** a place is only kept so long after you've gone (s): no use going back later */
const STILL = 45;
type Kept = { code: string; me: string; at: number };
function kept(): Kept | null {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    return k && isCode(k.code) && isToken(k.me) && typeof k.at === 'number' ? { code: k.code, me: k.me, at: k.at } : null;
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
/** how long you've both got to take in how it ended, before whoever's waiting is brought on (s) */
const TAKE_IT_IN = 7;
let ending = 0;
/** the campus's room has been told it's over */
let told = false;
let playing = false;

export const friend: DuelLink = new DuelLink(
  {
    begin: (r: Rival) => {
      if (penalty.rival !== r) ready?.();
      startDuel(r);
      playing = true;
    },
    changed: () => {
      duelAway(friend.status === 'away');
      if (friend.status === 'full' || friend.status === 'lost') keep(null);
    },
    left: () => duelLeft(),
  },
  was ? { me: was.me } : {},
);

subscribePenalty(() => {
  if (!playing) return;
  // (left the game, however: a race begun, B, the window closed. So you've left the match, and the line)
  if (penalty.rival !== friend.rival) {
    playing = false;
    leaveMatch();
    neverMind();
    return;
  }
  // it's over: winner stays on, if anyone's waiting
  if (penalty.phase !== 'over' || !penalty.winner) {
    window.clearTimeout(ending);
    ending = 0;
    if (told) matchOn();
    told = false;
  } else if (!ending) {
    const won = penalty.winner === 'you';
    ending = window.setTimeout(() => {
      told = true;
      matchOver(won);
    }, TAKE_IT_IN * 1000);
  }
});

let still = 0;
function join(code: string, first: boolean) {
  friend.join(code, first);
  keep({ code, me: friend.me, at: Date.now() });
  // still here: so a reload now comes back
  window.clearInterval(still);
  still = window.setInterval(() => {
    if (friend.status === 'off') window.clearInterval(still);
    else keep({ code: friend.code, me: friend.me, at: Date.now() });
  }, 4000);
}
function leaveMatch() {
  window.clearTimeout(ending);
  ending = 0;
  told = false;
  friend.leave();
  keep(null);
}
/** Out of the match and off the pitch, but still in line */
function comeOff() {
  playing = false;
  leaveMatch();
  if (penalty.rival) endPenalties();
}
playedBy('penalty', {
  go: (code, seat) => {
    // (winner stays on: from the last one straight to this)
    comeOff();
    join(code, seat === 0);
  },
  off: comeOff,
});

/** Out of it altogether: the match, the pitch and the line */
export function quitMatch() {
  comeOff();
  neverMind();
}
/** The match a reload interrupted, if it was only just now: back to it */
export function pickUp() {
  if (was && friend.status === 'off' && Date.now() - was.at < STILL * 1000) join(was.code, false);
}
