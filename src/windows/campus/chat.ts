/* chat — something said, for everyone on the campus to see over your head.

   What you say goes to the room (online.ts), which passes it on to everyone
   in it, you as well: it's up over your head once it's gone out, as they
   all have it. It's there for as long as it takes to read, and then
   only down the side (feed.ts), where the last few lines are till you've gone.

   Where everyone's heads are is the scene's to say (Visitors.tsx, for them;
   ChatPlaces.tsx, for you, and for where on the screen that is); the words
   themselves are ChatLayer.tsx's. */

import { lineSaid } from './feed';
import { campusRoom, onChat } from './gotNext';
import { cleanChat } from './onlineProtocol';

/** You, among everyone else's ids (theirs are never 0) */
export const YOU = 0;
/** how many can be up over one head */
const STACK = 3;
/** how long one's up: this, and this much a character, but no longer than this (s) */
const SHOWN = [3.5, 0.07, 9] as const;
/** not come back by then, it never went (s) */
const LOST = 3;

export type Said = { n: number; id: number; look: number; text: string };

const listeners = new Set<() => void>();
export const chat = {
  said: [] as Said[],
  /** you're writing something: the box is up; and what's in it, if you left off half way */
  open: false,
  draft: '',
  /** what went wrong with the last one, under the box */
  note: '',
  /** there's somebody else here */
  company: false,
  /** who else is writing something */
  writing: new Set<number>(),
  version: 0,
};
export function subscribeChat(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
export const chatVersion = () => chat.version;
function changed() {
  chat.version++;
  listeners.forEach((f) => f());
}

/** Where everyone's heads are, by id (the scene's, every frame) */
export const heads = new Map<number, { x: number; y: number; z: number }>();
/** The words over each of them, for the scene to put in their place */
export const overHeads = new Map<number, HTMLElement>();

export const readFor = (text: string) => Math.min(SHOWN[2], SHOWN[0] + SHOWN[1] * [...text].length);

let count = 0;
function put(id: number, look: number, text: string) {
  const one: Said = { n: ++count, id, look, text };
  const mine = chat.said.filter((s) => s.id === id);
  lineSaid(id === YOU ? null : look, text);
  chat.said = [...chat.said.filter((s) => s.id !== id || mine.indexOf(s) > mine.length - STACK), one];
  chat.writing.delete(id);
  setTimeout(() => {
    chat.said = chat.said.filter((s) => s !== one);
    changed();
  }, readFor(text) * 1000);
  changed();
}

let waiting: ReturnType<typeof setTimeout> | undefined;
/** Say it. False if there was nothing in it to say */
export function say(raw: string): boolean {
  const text = cleanChat(raw);
  if (!text) return false;
  if (campusRoom?.say(text)) {
    clearTimeout(waiting);
    waiting = setTimeout(() => tell('That didn’t get through. Try again'), LOST * 1000);
  } else {
    put(YOU, 0, text);
    if (campusRoom) tell('You’re not connected yet, so nobody else saw that');
  }
  return true;
}

/** Somebody's said something (you, once it's gone out) */
export function heard(id: number, text: string) {
  if (id === campusRoom?.me?.id) {
    clearTimeout(waiting);
    put(YOU, 0, text);
  } else put(id, campusRoom?.peers.get(id)?.look ?? 0, text);
}
onChat(heard, () => {
  clearTimeout(waiting);
  tell('One at a time! That one didn’t go out');
});

let noted: ReturnType<typeof setTimeout> | undefined;
function tell(note: string) {
  chat.note = note;
  clearTimeout(noted);
  noted = setTimeout(() => {
    chat.note = '';
    changed();
  }, 3500);
  changed();
}

/** The box, up over your head to write in; and away again, with what you'd written kept for next time */
export function openChat() {
  if (chat.open) return;
  chat.open = true;
  changed();
}
export function closeChat(draft = '') {
  // (put away already: its going isn't something being written)
  if (!chat.open) return;
  chat.open = false;
  chat.draft = draft;
  changed();
}
/** You're writing (so everyone can see you're about to say something) */
export const youWriting = () => chat.open && chat.draft.trim() !== '';

/** Whether somebody else is writing something now */
export function writing(id: number, on: boolean) {
  if (chat.writing.has(id) === on) return;
  if (on) chat.writing.add(id);
  else chat.writing.delete(id);
  changed();
}

/** Somebody else is here: there's someone to talk to; and the first time since you came, the window says so */
let met: (() => void) | null = null;
let greeted = false;
export function onMet(f: (() => void) | null) {
  met = f;
}
export function someoneHere(on: boolean) {
  if (chat.company !== on) {
    chat.company = on;
    changed();
  }
  if (!on || greeted || !met) return;
  greeted = true;
  met();
}
