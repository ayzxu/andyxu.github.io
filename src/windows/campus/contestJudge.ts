/* contestJudge — who's in the dunk contest and how it's scored: what there
   is to jump over, how the ball gets to the dunker, the five judges and what
   each of them likes, and the other dunkers and how they choose.

   It's scored as the NBA's is. Five judges give a dunk 40 to 50 each and it
   gets the average; two dunks a round are added up; the best two after the
   first go on to a final of two more; a tie there is one dunk each, then
   whichever the judges say. Three goes at a dunk inside ninety seconds, and
   a dunk that's never made is a 40. What they go by is what Dunkman's
   judges do: execution, difficulty, originality, power and height.
   Plain numbers, no THREE. */

import { DUNKS, type DunkId } from './dunks';
import { moveOf } from './dunkMoves';

/* --- What's jumped over --------------------------------------------------------------------- */

export type PropId = 'none' | 'friend' | 'three' | 'fence' | 'bike' | 'piano' | 'six' | 'bar' | 'car' | 'suv' | 'sunroof';
export type Prop = {
  id: PropId;
  name: string;
  /** …as in: a windmill over what */
  over: string;
  /** what's said as it's brought on */
  about: string;
  /** how high the feet have to be over it, and how far it reaches either side of its middle, the way you come (m) */
  high: number;
  half: number;
  /** and to the sides, across it (m) */
  broad: number;
  /** how much harder it makes a dunk, and how new it is to see (0 … 1) */
  hard: number;
  fresh: number;
  /** someone in it's holding the ball up for you */
  gives?: boolean;
  /** how many people it takes */
  people?: number;
};
export const PROPS: Prop[] = [
  { id: 'none', name: 'Nothing', over: '', about: 'Just you and the rim.', high: 0, half: 0, broad: 0, hard: 0, fresh: 0 },
  { id: 'friend', name: 'A friend', over: 'a friend', about: 'Somebody brave, standing in the lane.', high: 1.5, half: 0.22, broad: 0.4, hard: 0.9, fresh: 0.2, people: 1 },
  { id: 'fence', name: 'The Fence', over: 'the Fence', about: 'Carnegie Mellon’s own, freshly painted.', high: 1.15, half: 0.12, broad: 1.7, hard: 0.8, fresh: 0.35 },
  { id: 'bike', name: 'A motorcycle', over: 'a motorcycle', about: 'Parked across the lane.', high: 1.15, half: 0.36, broad: 1.0, hard: 1.3, fresh: 0.35 },
  { id: 'three', name: 'Three friends', over: 'three friends', about: 'One behind another.', high: 1.5, half: 0.78, broad: 0.4, hard: 1.9, fresh: 0.35, people: 3 },
  { id: 'piano', name: 'A grand piano', over: 'a grand piano', about: 'Borrowed from the School of Music.', high: 1.05, half: 0.78, broad: 1.3, hard: 1.7, fresh: 0.6 },
  { id: 'six', name: 'Six people', over: 'six people', about: 'Bent over in a row. Don’t come up short.', high: 1.0, half: 1.55, broad: 0.6, hard: 2.6, fresh: 0.55, people: 6 },
  { id: 'bar', name: 'A high-jump bar', over: 'a two-metre bar', about: 'Set at two metres. Knees up.', high: 2.0, half: 0.06, broad: 1.7, hard: 2.4, fresh: 0.6 },
  { id: 'car', name: 'A sports car', over: 'a sports car', about: 'Side on, right under the rim.', high: 1.22, half: 0.98, broad: 2.3, hard: 2.5, fresh: 0.5 },
  { id: 'suv', name: 'An SUV', over: 'an SUV', about: 'All of it. Over the roof.', high: 1.72, half: 1.0, broad: 2.4, hard: 3.3, fresh: 0.6 },
  { id: 'sunroof', name: 'A car, a friend and the ball', over: 'a car, off a friend’s hands', about: 'Out of the sunroof, holding it up for you.', high: 1.5, half: 0.95, broad: 2.3, hard: 3.6, fresh: 0.8, gives: true, people: 1 },
];
export const propOf = (id: PropId): Prop => PROPS.find((p) => p.id === id) ?? PROPS[0];

/* --- How the ball gets there ------------------------------------------------------------------ */

export type FeedId = 'dribble' | 'bounce' | 'glass' | 'drone';
export type Feed = { id: FeedId; name: string; about: string; hard: number; fresh: number };
export const FEEDS: Feed[] = [
  { id: 'dribble', name: 'Dribble it in', about: 'Yours all the way.', hard: 0, fresh: 0 },
  { id: 'bounce', name: 'Bounce it up', about: 'Thrown down hard, met in the air.', hard: 0.6, fresh: 0.15 },
  { id: 'glass', name: 'Off the glass', about: 'Thrown at the board, met coming back.', hard: 0.9, fresh: 0.25 },
  { id: 'drone', name: 'From a drone', about: 'Dropped from up in the lights.', hard: 1.2, fresh: 0.5 },
];
export const feedOf = (id: FeedId): Feed => FEEDS.find((f) => f.id === id) ?? FEEDS[0];

/** What someone's going to do */
export type Plan = { dunk: DunkId; prop: PropId; feed: FeedId };
/** Which feeds go with a dunk (one that's got a throw of its own, or two balls, is brought in by hand) and a prop (somebody in it's got the ball) */
export function feedsFor(dunk: DunkId, prop: PropId): FeedId[] {
  const m = moveOf(dunk);
  if (propOf(prop).gives || dunk === 'offGlass' || m.second) return ['dribble'];
  return FEEDS.map((f) => f.id);
}
/** What can be jumped with a dunk: nothing's in the lane for one from the line; and nobody's holding a ball up for whoever's got two */
export function propsFor(dunk: DunkId): PropId[] {
  if (dunk === 'freeThrow') return ['none'];
  if (dunk === 'offGlass' || moveOf(dunk).second) return PROPS.filter((p) => !p.gives).map((p) => p.id);
  return PROPS.map((p) => p.id);
}
/** One that can be done: whatever doesn't go with the dunk put back to nothing */
export function possible(p: Plan): Plan {
  const prop = propsFor(p.dunk).includes(p.prop) ? p.prop : 'none';
  const feed = feedsFor(p.dunk, prop).includes(p.feed) ? p.feed : 'dribble';
  return { dunk: p.dunk, prop, feed };
}
/** How hard it all is together (1 … about 14) */
export const hardness = (p: Plan) => DUNKS[p.dunk].hard + propOf(p.prop).hard + feedOf(p.feed).hard;
/** …as stars, half a star at a time (½ … 5) */
export const starsOf = (p: Plan) => Math.max(0.5, Math.min(5, Math.round(hardness(p)) / 2));

/* --- The judges ------------------------------------------------------------------------------- */

export type Taste = 'execution' | 'difficulty' | 'originality' | 'power' | 'height';
export type Judge = { name: string; says: string; likes: Taste };
export const JUDGES: Judge[] = [
  { name: 'MARGE', says: 'Clean it up', likes: 'execution' },
  { name: 'DEACON', says: 'Hurt the rim', likes: 'power' },
  { name: 'PROF. LIU', says: 'Show your working', likes: 'difficulty' },
  { name: 'FITZ', says: 'Surprise me', likes: 'originality' },
  { name: 'BIRDIE', says: 'Higher', likes: 'height' },
];
/** The most and least a judge can give */
export const BEST = 50;
export const LEAST = 40;

/** How a dunk went */
export type Performed = Plan & {
  /** how well it was timed, 0 … 1: the take-off, each part of it, and the slam */
  clean: number;
  /** how hard it was thrown down (0 … 1), how high they got (m, the feet at the top of it) */
  slam: number;
  high: number;
  /** which go at it this was (1 …), and which dunks and props have been seen tonight already */
  go: number;
  seen: { dunks: readonly DunkId[]; props: readonly PropId[] };
};

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** What there is to like about it, each 0 … 1 */
export function merits(p: Performed): Record<Taste, number> {
  const d = DUNKS[p.dunk];
  const prop = propOf(p.prop);
  const fresh = 1 - (1 - d.fresh) * (1 - prop.fresh * 0.75) * (1 - feedOf(p.feed).fresh * 0.6);
  return {
    execution: clamp(p.clean - 0.06 * (p.go - 1), 0, 1),
    difficulty: 1 - Math.exp(-hardness(p) / 5.4),
    // (they've seen that one)
    originality: clamp(fresh * (p.seen.dunks.includes(p.dunk) ? 0.15 : 1) - (p.prop !== 'none' && p.seen.props.includes(p.prop) ? 0.2 : 0), 0, 1),
    power: clamp(d.power * 0.65 + p.slam * 0.35, 0, 1),
    height: clamp((p.high - 1.35) / 0.95, 0, 1),
  };
}
const WEIGHTS: Record<Taste, number> = { execution: 0.27, difficulty: 0.42, originality: 0.13, power: 0.1, height: 0.08 };
/** how much more a judge minds the thing they like */
const FAVOUR = 0.14;

/** What each of them gives it, 40 … 50 (`luck` 0 … 1 each: how they felt about it) */
export function judged(p: Performed, luck: () => number = Math.random): number[] {
  const m = merits(p);
  return JUDGES.map((j) => {
    let sum = 0;
    let all = 0;
    for (const k of Object.keys(WEIGHTS) as Taste[]) {
      const w = WEIGHTS[k] + (k === j.likes ? FAVOUR : 0);
      sum += w * m[k];
      all += w;
    }
    // (a plain slam done well's a 42, a good eastbay a 47: the last few points are for something nobody's seen)
    const q = clamp((sum / all - 0.39) / 0.55, 0, 1);
    return clamp(Math.round(LEAST + (BEST - LEAST) * q + (luck() - 0.5) * 0.9), LEAST, BEST);
  });
}
/** A dunk's score: the average of the five, to a tenth */
export const averaged = (scores: readonly number[]) => Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
/** …and never made: everyone's least */
export const MISSED = JUDGES.map(() => LEAST);
/** A round's, added up without the tenths drifting */
export const totalOf = (scores: readonly number[]) => Math.round(scores.reduce((a, b) => a + b, 0) * 10) / 10;

/* --- The other dunkers -------------------------------------------------------------------------- */

export type Rival = {
  name: string;
  /** what's under it when they come on */
  about: string;
  number: number;
  /** what they're like: how often it comes off, how well they time it, and how hard they'll try (0 … 1) */
  nerve: number;
  touch: number;
  dares: number;
  /** what they like to do, and jump */
  dunks: DunkId[];
  props: PropId[];
  feeds: FeedId[];
  look: { build: 'm' | 'f'; skin: string; hair: string; style: 'crop' | 'short' | 'afro' | 'ponytail' | 'braid'; top: string; shorts: string; trim: string };
};
export const RIVALS: Rival[] = [
  {
    name: 'ZEKE HALLORAN', about: 'Power. Six foot nine of it.', number: 50, nerve: 0.86, touch: 0.8, dares: 0.35,
    dunks: ['backscratch', 'windmill2', 'doublePump', 'eyeLevel', 'honeydip', 'doubleElbow', 'windmillHoney', 'reverseDoubleElbow', 'scratch360'],
    props: ['none', 'friend', 'bike', 'suv'], feeds: ['dribble', 'glass', 'bounce'],
    look: { build: 'm', skin: '#6b4329', hair: '#17120f', style: 'crop', top: '#e6a417', shorts: '#e6a417', trim: '#1b1c22' },
  },
  {
    name: 'JUNO PARK', about: 'Spins. All of them.', number: 7, nerve: 0.8, touch: 0.9, dares: 0.6,
    dunks: ['cradle360', 'windmill360', 'reverseWindmill', 'spin540', 'eastbay360', 'honey360', 'behindBack360', 'windmill540', 'spin720'],
    props: ['none', 'friend', 'fence', 'three'], feeds: ['dribble', 'bounce', 'bounce'],
    look: { build: 'f', skin: '#e8bd9d', hair: '#17120f', style: 'ponytail', top: '#5b2bd9', shorts: '#5b2bd9', trim: '#ffffff' },
  },
  {
    name: 'MILO VANCE', about: 'Brought a car. And a piano.', number: 0, nerve: 0.74, touch: 0.78, dares: 0.7,
    dunks: ['noLook', 'superman', 'twoBalls', 'offGlass', 'betweenLegs', 'windmill', 'cradle', 'inverted', 'flip'],
    props: ['car', 'piano', 'sunroof', 'six', 'bar'], feeds: ['dribble', 'drone', 'glass'],
    look: { build: 'm', skin: '#d9a684', hair: '#c9a765', style: 'short', top: '#ff7a1a', shorts: '#ff7a1a', trim: '#14161c' },
  },
  {
    name: 'DRE OKONKWO', about: 'Between the legs is where he starts.', number: 23, nerve: 0.78, touch: 0.86, dares: 0.75,
    dunks: ['betweenLegs', 'inverted', 'eastbayReverse', 'underboth', 'eastbay360', 'eastbayHoney', 'underbothReverse', 'inverted360', 'doubleEastbay', 'underboth360'],
    props: ['none', 'none', 'friend', 'car'], feeds: ['dribble', 'bounce', 'dribble'],
    look: { build: 'm', skin: '#4a2d1c', hair: '#17120f', style: 'afro', top: '#0f7f6b', shorts: '#0f7f6b', trim: '#ffffff' },
  },
  {
    name: 'LENA BRANDT', about: 'Never the same dunk twice.', number: 11, nerve: 0.76, touch: 0.84, dares: 0.8,
    dunks: ['behindBack', 'scorpion', 'lostFound', 'noLook', 'clutchReverse', 'backLegs', 'behindBack360', 'scorpion360', 'spin540'],
    props: ['none', 'fence', 'friend', 'bar'], feeds: ['dribble', 'bounce', 'drone'],
    look: { build: 'f', skin: '#f4d3bb', hair: '#a5642e', style: 'braid', top: '#d8dce3', shorts: '#d8dce3', trim: '#c41230' },
  },
  {
    name: 'THEO CRUZ', about: 'Gymnast first. It shows.', number: 88, nerve: 0.72, touch: 0.82, dares: 0.85,
    dunks: ['flip', 'spin360', 'sideFlip', 'backflip', 'corkscrew', 'spin540', 'windmill360', 'doubleFlip'],
    props: ['none', 'bar', 'three', 'bike'], feeds: ['dribble', 'dribble', 'glass'],
    look: { build: 'm', skin: '#b07a55', hair: '#3a2416', style: 'short', top: '#e3322b', shorts: '#e3322b', trim: '#ffe14a' },
  },
];

/** …and with hard mode on (hardMode.ts): it nearly always comes off, on time, and they go for more */
export const hardened = (r: Rival): Rival => ({ ...r, nerve: Math.min(0.97, r.nerve + 0.13), touch: Math.min(0.98, r.touch + 0.1), dares: Math.min(1, r.dares + 0.25) });

/** What one of them does next: harder if they need it (`need`: the score that'd do, if they know), or have dares left in them */
export function chooses(r: Rival, seen: Performed['seen'], o: { final: boolean; need?: number; go: number; last?: Plan }, rnd: () => number = Math.random): Plan {
  // (missed twice: something they can do in their sleep)
  if (o.last && o.go === 2) return o.last;
  const unseen = r.dunks.filter((d) => !seen.dunks.includes(d));
  const list = unseen.length ? unseen : r.dunks;
  const want = clamp(4.5 + 3.9 * r.dares + (o.final ? 1.4 : 0) + (o.need !== undefined ? (o.need - 46.5) * 1.1 : 0) - (o.go >= 3 ? 3 : 0), 3, 13.5);
  let best: Plan | null = null;
  let far = Infinity;
  for (let i = 0; i < 14; i++) {
    const at = <T,>(a: readonly T[]) => a[Math.min(a.length - 1, Math.floor(rnd() * a.length))];
    const p = possible({ dunk: at(list), prop: at(r.props), feed: at(r.feeds) });
    const off = Math.abs(hardness(p) - want) + rnd() * 1.2 + (p.prop !== 'none' && seen.props.includes(p.prop) ? 0.8 : 0);
    if (off < far) {
      far = off;
      best = p;
    }
  }
  return best!;
}

/** How far off each thing they do is (s; + late): the take-off, the parts, the slam. `miss`: which one's gone wrong, if any */
export function attempts(r: Rival, p: Plan, n: number, go: number, rnd: () => number = Math.random): { off: number[]; miss: number } {
  const made = clamp(r.nerve + 0.13 * (go - 1) - 0.026 * Math.max(0, hardness(p) - 6), 0.3, 0.97);
  const bell = () => rnd() + rnd() + rnd() - 1.5;
  const off = Array.from({ length: n }, () => bell() * 0.11 * (1.3 - r.touch));
  // (it's the hard part that goes: any of the tricks, or the slam)
  return { off, miss: rnd() < made ? -1 : 1 + Math.floor(rnd() * (n - 1)) };
}
