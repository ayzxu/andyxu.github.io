/* feed — down the side of the view, the way a game's chat goes: what people
   say, who's come and gone, and who's waiting for a game, with the way there.

   Each line's there for as long as it's news and fades; with the box you
   write in open, what's been lately is all there again. Nothing's kept past
   that, here or anywhere else. What of it you want to see is a setting
   (graphics.ts, `feed`); the lines themselves are drawn by Feed.tsx. */

import { ghostOf } from './ghosts';
import { campusRoom, COURT_LABEL, hasLine, lineAt, onPeople, subscribeNext } from './gotNext';
import { COURTS, type Court } from './onlineProtocol';

export type Entry = {
  n: number;
  kind: 'said' | 'game' | 'people';
  who: string;
  /** their colour ('': more than one of them) */
  glow: string;
  text: string;
  /** somebody's waiting there */
  court: Court | null;
  /** news; fading; or past, and only there with the box open */
  state: 'new' | 'going' | 'old';
};

/** how many are kept, how long each sort's news (s), and how long it takes to fade */
const KEEP = 60;
const NEWS = { said: 12, game: 25, people: 7 };
const FADE = 1;
/** somebody still waiting: said again, this often (s) */
const STILL = 90;
/** gone for less than this, and they never went: a connection dropped and picked up (s) */
const BLIP = 4;
/** and yours: who's here isn't gone through again */
const AGAIN = 60;

const listeners = new Set<() => void>();
export const feed = { entries: [] as Entry[], version: 0 };
export function subscribeFeed(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
export const feedVersion = () => feed.version;
function changed() {
  feed.version++;
  listeners.forEach((f) => f());
}

let count = 0;
function put(kind: Entry['kind'], who: string, glow: string, text: string, court: Court | null = null) {
  const e: Entry = { n: ++count, kind, who, glow, text, court, state: 'new' };
  feed.entries = [...feed.entries.slice(1 - KEEP), e];
  setTimeout(() => fade(e), NEWS[kind] * 1000);
  changed();
}
function fade(e: Entry) {
  if (e.state !== 'new') return;
  become(e, 'going');
  setTimeout(() => become(e, 'old'), FADE * 1000);
}
function become(e: Entry, state: Entry['state']) {
  e.state = state;
  feed.entries = [...feed.entries];
  changed();
}

/** Something said (`look`: whose, or null for you) */
export function lineSaid(look: number | null, text: string) {
  if (look === null) put('said', 'You', '#ffc72c', text);
  else put('said', ghostOf(look).name, ghostOf(look).glow, text);
}

/* --- Who's waiting for a game ---------------------------------------------------------------- */

/** who was waiting at each court, when last we looked; and the next reminder of it */
const were = new Map<Court, number[]>();
const again = new Map<Court, ReturnType<typeof setTimeout>>();

function lined() {
  const me = campusRoom?.me?.id ?? -1;
  for (const [i, court] of COURTS.entries()) {
    const waiting = (campusRoom?.lines.find((l) => l[0] === i)?.[1] ?? []).filter((id) => id !== me);
    const was = were.get(court) ?? [];
    were.set(court, waiting);
    if (!waiting.length) {
      // (off they go, or they've thought better of it: nothing to go there for)
      clearTimeout(again.get(court));
      if (was.length) settle(court);
      continue;
    }
    const fresh = waiting.filter((id) => !was.includes(id));
    if (fresh.length && hasLine(court)) call(court, fresh[fresh.length - 1], false);
  }
}
function call(court: Court, id: number, still: boolean) {
  const { name, glow } = ghostOf(campusRoom?.peers.get(id)?.look ?? 0);
  const { waiting, places } = lineAt(court);
  settle(court);
  put('game', name, glow, waiting > 1 ? `is up for ${COURT_LABEL[court]}: ${waiting} of ${places}` : `is ${still ? 'still ' : ''}waiting for ${COURT_LABEL[court]}`, court);
  clearTimeout(again.get(court));
  again.set(
    court,
    setTimeout(() => {
      const [first] = were.get(court) ?? [];
      if (first !== undefined && lineAt(court).ahead < 0) call(court, first, true);
    }, STILL * 1000),
  );
}
/** What was said of a court is past: there's newer word of it, or nobody there */
function settle(court: Court) {
  for (const e of feed.entries) if (e.court === court) fade(e);
}
/** Whether there's somebody at that court to go and join: waiting, and you're not */
export const wanted = (court: Court) => {
  const l = lineAt(court);
  return l.waiting > 0 && l.ahead < 0 && !l.yours;
};
/** Where the latest of them that's still up is waiting, to go to */
export function offered(): Court | null {
  for (let i = feed.entries.length - 1; i >= 0; i--) {
    const e = feed.entries[i];
    if (e.court && e.state === 'new' && wanted(e.court)) return e.court;
  }
  return null;
}
subscribeNext(lined);

/* --- Who's come, and gone ------------------------------------------------------------------------ */

const going = new Map<number, ReturnType<typeof setTimeout>[]>();
let cameAt = -Infinity;
const and = (xs: string[]) => (xs.length < 2 ? xs.join() : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

onPeople((what, looks) => {
  if (what === 'here') {
    const now = performance.now() / 1000;
    if (looks.length && now - cameAt > AGAIN) {
      const some = looks.slice(0, 4).map((l) => ghostOf(l).name);
      if (looks.length > 4) some.push(`${looks.length - 4} more`);
      put('people', and(some), looks.length === 1 ? ghostOf(looks[0]).glow : '', looks.length === 1 ? 'is here' : 'are here');
    }
    cameAt = now;
    return;
  }
  const [look] = looks;
  const { name, glow } = ghostOf(look);
  const leaving = going.get(look) ?? [];
  if (what === 'came') {
    const back = leaving.shift();
    if (back !== undefined) clearTimeout(back);
    else put('people', name, glow, 'is here');
    return;
  }
  const t = setTimeout(() => {
    leaving.splice(leaving.indexOf(t), 1);
    put('people', name, glow, 'left');
  }, BLIP * 1000);
  leaving.push(t);
  going.set(look, leaving);
});
