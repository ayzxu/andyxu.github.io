/* gotNext — in line for a game with whoever else is on campus.

   Everyone here is in the same room already (online.ts), and sees everyone
   else walking about. At a court you can say you've got next: everybody's
   told, and when there are enough for a game (or two or more of you would
   sooner start, the computer making up the numbers) the room sends you all
   off to a match of your own. Winner stays on, if anyone's waiting. You
   needn't stand there: go where you like, or play the computer, till it's
   your turn.

   Which court it is and who's in its line is the room's word; how a game's
   played once you're sent to it is that game's (`playedBy`). */

import { CampusOnline, ONLINE_URL } from './online';
import { COURTS, PLACES, type Court } from './onlineProtocol';
import { ghostOf } from './ghosts';

const listeners = new Set<() => void>();
let version = 0;
export const nextVersion = () => version;
export function subscribeNext(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
/** (something about a match worth drawing again for) */
export const nextChanged = () => changed();
function changed() {
  version++;
  listeners.forEach((f) => f());
}

/** Off to a match: its code, which of those in it you are (0: first in line), how many of you there are, and what each is called */
type Play = { go: (code: string, seat: number, people: number, names: string[]) => void; off: () => void; /** it goes on without you watching (chess: it's only your own clock) */ patient?: boolean };
const games: Partial<Record<Court, Play>> = {};
/** How a court's game is played between people: gone to (`go`), and come off when the winner stays on without you (`off`) */
export function playedBy(court: Court, play: Play) {
  games[court] = play;
}
/** Whether there's a line for this one: somewhere to play, and a game to play there */
export const hasLine = (court: Court) => !!campusRoom && !!games[court];

/** what they're called, in a sentence */
export const COURT_LABEL: Record<Court, string> = { penalty: 'penalties', volley: 'volleyball', hoops: 'basketball', tennis: 'tennis', spike: 'spikeball', chess: 'chess' };

/** What's said in the room is the chat's (chat.ts): who said what; and that you've said too much at once */
let said: (id: number, text: string) => void = () => {};
let hushed: () => void = () => {};
export function onChat(f: typeof said, tooMuch: typeof hushed) {
  said = f;
  hushed = tooMuch;
}

/** Who's here, come and gone (feed.ts), by their looks */
let people: (what: 'here' | 'came' | 'went', looks: number[]) => void = () => {};
export function onPeople(f: typeof people) {
  people = f;
}

/** The room everyone on campus is in (none: this copy of the site hasn't one) */
export const campusRoom: CampusOnline | null = ONLINE_URL
  ? new CampusOnline({
      url: ONLINE_URL,
      onLines: () => lined(),
      busy: () => sent,
      onPeople: (what, looks) => people(what, looks),
      onSaid: (id, text) => said(id, text),
      onHush: () => hushed(),
      onGo: (c, code, ids) => {
        const court = COURTS[c];
        const me = campusRoom?.me?.id ?? -1;
        if (!games[court] || !ids.includes(me)) return;
        sent = true;
        withYou.clear();
        for (const id of ids) if (id !== me) withYou.add(id);
        games[court].go(code, ids.indexOf(me), ids.length, ids.map((id) => ghostOf((id === me ? campusRoom?.me?.look : campusRoom?.peers.get(id)?.look) ?? 0).name));
        changed();
      },
    })
  : null;

/** you've been sent to a match, and haven't come off */
let sent = false;
/** and who's in it with you, by their ids in the room */
const withYou = new Set<number>();
/** Whether this one's in the game you're in: they're on the court as its player, so not as they are on campus as well */
export const playingWith = (id: number) => sent && withYou.has(id);

export type Waiting = {
  court: Court;
  /** how many are in line, how many it takes, and how many are playing now */
  waiting: number;
  places: number;
  playing: number;
  /** you: how many are in front of you in line (−1: you're not in it), and whether you're playing */
  ahead: number;
  yours: boolean;
};
/** How a court's line stands */
export function lineAt(court: Court): Waiting {
  const c = COURTS.indexOf(court);
  const me = campusRoom?.me?.id ?? -1;
  const [, waiting, playing] = campusRoom?.lines.find((l) => l[0] === c) ?? [c, [], []];
  return { court, waiting: waiting.length, places: PLACES[court], playing: playing.length, ahead: waiting.indexOf(me), yours: playing.includes(me) };
}
/** Everywhere there's anyone waiting or playing */
export const lines = (): Waiting[] => COURTS.filter(hasLine).map(lineAt).filter((l) => l.waiting || l.playing);
/** The court you're in line for or playing at, if any */
export const yourCourt = (): Court | null => (campusRoom && campusRoom.court >= 0 ? COURTS[campusRoom.court] : null);

export function callNext(court: Court) {
  if (!hasLine(court)) return;
  sent = false;
  campusRoom!.callNext(COURTS.indexOf(court));
  changed();
}
/** Out of the line, or the match */
export function neverMind() {
  if (!campusRoom || campusRoom.court < 0) return;
  sent = false;
  campusRoom.callNext(-1);
  changed();
}
export const startNow = () => campusRoom?.startNow();
export const matchOver = (won: boolean) => campusRoom?.matchOver(won);
/** (and on again: nobody's to be brought on in the middle of it) */
export const matchOn = () => campusRoom?.matchOn();

/** Gone to another tab: a page nobody's looking at stops, and everyone you're
    playing with it. So after this long (s) your place is given up */
const LOOKED_AWAY = 8;
let away = 0;
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    window.clearTimeout(away);
    if (!document.hidden || !sent) return;
    away = window.setTimeout(() => {
      const court = yourCourt();
      if (!sent || !court || games[court]?.patient) return;
      games[court]?.off();
      neverMind();
    }, LOOKED_AWAY * 1000);
  });

/** The lines have changed: if you're waiting again, somebody's on in your place */
function lined() {
  const court = yourCourt();
  if (court && sent && lineAt(court).ahead >= 0) {
    sent = false;
    games[court]?.off();
  }
  changed();
}
