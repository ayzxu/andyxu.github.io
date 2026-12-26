/* dunks — the ways a dunk can go down in the 2-on-2, and the packages
   they come in. A dunker carries one package (you pick yours; the others
   are dealt one each game), and each dunk is drawn from it to suit where
   it's taken from: the long ones need a run at it from out past the
   dotted line, a reverse comes naturally along the baseline, and red hot
   they go for the showy ones.

   Each style says how the body turns in the air (whole turns about the
   vertical, somersaults), how much higher than the slam it goes, how
   likely the dunker is to hang on the rim after, and how the arms go.

   Everyone's dunk runs on one clock, `k`: 0 the last stride, the ball
   gathered; LIFT off the floor; up, the ball taken round whichever way the
   style has it and cocked by COCKED; the hand over the rim with it at
   CONTACT, when it goes down; 1 the hands off the rim again. armsAt gives
   both arms' angles at any `k`, for you (runner.ts) and for them
   (fieldPlay.ts), and which hand has the ball; bodyAt the legs and the
   back; slamAt where the hand goes from the cock to the rim, which the arms
   are bent to reach. So the ball's in a hand all the way to the rim, and
   the hand's there when it goes down. dunkFlight is your own way there
   (they jump, as everyone in the crowd does). Plain numbers, no THREE.

   The first few have their arms written here, as angles. The rest, the
   contest's (contest.ts), go by the ball's way round the body instead, and
   the arms are bent to go with it: dunkMoves.ts. Everything here gives
   either sort. */

import type { ArenaFlight } from './arena';
import { holdAt, legsOf, moveOf, trackAt, turnsAt, type MoveId } from './dunkMoves';

/** (what's said between people playing is which of these by number: hoopsGame.ts, `STYLES`. New ones go on the end of DUNKS) */
export type DunkId = 'power' | 'tomahawk' | 'reverse' | 'cradle' | 'windmill' | 'spin360' | 'flip' | MoveId;
export type PackageId = 'all' | 'power' | 'flyer' | 'finesse' | 'contest';
/** What sort of thing it is, as the contest's list has them */
export type DunkGroup = 'classic' | 'spin' | 'legs' | 'back' | 'rim' | 'air' | 'show';

export type DunkStyle = {
  id: DunkId;
  name: string;
  /** what's shouted when it goes down */
  calls: string[];
  /** turns about the vertical on the way up (½: you finish with your back to the rim) */
  spin: number;
  /** head over heels */
  flip: number;
  /** only off a long take-off (from past the dunk line, on turbo) */
  far: boolean;
  /** the chance they hang on the rim after */
  hang: number;
  /** extra height, for one with more to do on the way (0 none … ¾ the most) */
  lift: number;
  /** the contest's: what sort, how hard it is (1 … 10), what it's like to
      look at (0 … 1: how much force, and how new), a line on what it is,
      and whose it was */
  group: DunkGroup;
  hard: number;
  power: number;
  fresh: number;
  about: string;
  by?: string;
  /** how much higher than a slam's the body is as it goes down, and how far out from the rim (m): an elbow's in it, or it's thrown from above */
  rise?: number;
  out?: number;
};

/** (id, name, what's shouted; spin, flip, far, hang, lift; group, how hard, power, freshness; what it is) */
const dunk = (id: DunkId, name: string, calls: string[], [spin, flip, far, hang, lift]: [number, number, boolean, number, number], group: DunkGroup, [hard, power, fresh]: [number, number, number], about: string, more: Partial<DunkStyle> = {}): DunkStyle => ({ id, name, calls, spin, flip, far, hang, lift, group, hard, power, fresh, about, ...more });

const LIST: DunkStyle[] = [
  dunk('power', 'Two-hand power slam', ['POWER SLAM!', 'THROWN DOWN!', 'HAMMERED HOME!'], [0, 0, false, 0.6, 0], 'classic', [1, 1, 0], 'Both hands, straight up, straight down.'),
  dunk('tomahawk', 'Tomahawk', ['TOMAHAWK!', 'CHOPPED DOWN!'], [0, 0, false, 0.45, 0.15], 'classic', [1.6, 0.85, 0.1], 'Cocked back behind the head in one hand.'),
  dunk('reverse', 'Reverse jam', ['REVERSE JAM!', 'BACKWARDS!'], [0.5, 0, false, 0.25, 0.1], 'classic', [2, 0.6, 0.15], 'Half a turn, and down behind your head.'),
  dunk('cradle', 'Rock the cradle', ['ROCK THE CRADLE!', 'CRADLED AND JAMMED!'], [0, 0, true, 0.5, 0.2], 'classic', [3, 0.75, 0.3], 'Swung down to the hip and right round.', { by: 'Michael Jordan' }),
  dunk('windmill', 'Windmill', ['WINDMILL!', 'AROUND THE WORLD!'], [0, 0, true, 0.35, 0.3], 'classic', [3.6, 0.85, 0.3], 'One arm all the way round.', { by: 'Dominique Wilkins' }),
  dunk('spin360', '360', ['THREE-SIXTY!', 'SPUN AND SLAMMED!'], [1, 0, true, 0.15, 0.3], 'spin', [3.8, 0.6, 0.3], 'Once round, and two hands down.'),
  dunk('betweenLegs', 'Eastbay', ['BETWEEN THE LEGS!', 'EASTBAY!', 'THROUGH THE LEGS!'], [0, 0, true, 0.1, 0.45], 'legs', [5.4, 0.65, 0.45], 'Between the legs, left hand to right.', { by: 'Isaiah Rider, 1994' }),
  dunk('flip', 'Front flip', ['FRONT FLIP JAM!', 'HEAD OVER HEELS!'], [0, 1, true, 0, 0.5], 'air', [6.8, 0.5, 0.8], 'Head over heels, then through the rim.'),

  dunk('statue', 'Statue of Liberty', ['HELD HIGH!', 'LIBERTY!'], [0, 0, false, 0.4, 0.15], 'classic', [1.8, 0.6, 0.15], 'One arm straight up, all the way there.'),
  dunk('backscratch', 'Backscratcher', ['BACKSCRATCHER!', 'DOWN THE BACK!'], [0, 0, false, 0.5, 0.25], 'classic', [2.8, 0.95, 0.25], 'Both hands down between the shoulder blades.'),
  dunk('doublePump', 'Double pump', ['DOUBLE PUMP!', 'UP, DOWN AND THROUGH!'], [0, 0, true, 0.45, 0.35], 'classic', [3.6, 0.8, 0.3], 'Up, back down to the waist, and up again.'),
  dunk('noLook', 'No-look', ['NO LOOK!', 'EYES SHUT!'], [0, 0, false, 0.15, 0.25], 'show', [3.8, 0.6, 0.6], 'An arm over your eyes the whole way.', { by: 'Dee Brown, 1991' }),
  dunk('windmill2', 'Two-hand windmill', ['TWO-HAND WINDMILL!', 'BOTH HANDS ROUND!'], [0, 0, true, 0.45, 0.35], 'classic', [4.2, 0.95, 0.35], 'Both hands round the side and over the top.'),
  dunk('eyeLevel', 'Eyes at the rim', ['EYES AT THE RIM!', 'LOOKED INSIDE IT!'], [0, 0, true, 0.6, 0.6], 'classic', [3.4, 1, 0.35], 'So high you look down into it.', { rise: 0.24 }),

  dunk('clutchReverse', 'Double-clutch reverse', ['DOUBLE CLUTCH!', 'CLUTCHED IT BACKWARDS!'], [0.5, 0, true, 0.35, 0.4], 'spin', [4.8, 0.8, 0.4], 'Turn, pump it to the waist, down behind you.'),
  dunk('reverseWindmill', 'Reverse windmill', ['REVERSE WINDMILL!', 'WINDMILLED IT BACKWARDS!'], [0.5, 0, true, 0.3, 0.35], 'spin', [4.6, 0.85, 0.4], 'A windmill with your back to the rim.', { by: 'Dominique Wilkins' }),
  dunk('windmill360', '360 windmill', ['THREE-SIXTY WINDMILL!', 'SPIN CYCLE!'], [1, 0, true, 0.25, 0.45], 'spin', [5.8, 0.9, 0.5], 'Round once while the arm goes round once.', { by: 'Vince Carter, 2000' }),
  dunk('cradle360', '360 cradle', ['CRADLED THROUGH A 360!', 'ROCKED IT ALL THE WAY ROUND!'], [1, 0, true, 0.25, 0.45], 'spin', [5.4, 0.75, 0.45], 'Rock the cradle, all the way round.'),
  dunk('scratch360', '360 pump backscratcher', ['THREE-SIXTY BACKSCRATCHER!', 'PUMPED, SPUN AND SCRATCHED!'], [1, 0, true, 0.45, 0.55], 'spin', [6.6, 1, 0.6], 'Spin, both hands right down your back.', { by: 'A 9.55 at Dunkman 2026' }),
  dunk('spin540', '540', ['FIVE-FORTY!', 'ONE AND A HALF ROUND!'], [1.5, 0, true, 0.2, 0.6], 'spin', [7.6, 0.6, 0.75], 'One and a half times round, down behind you.', { by: 'Won Dunkman 2025' }),
  dunk('windmill540', '540 windmill', ['FIVE-FORTY WINDMILL!', 'STILL SPINNING!'], [1.5, 0, true, 0.2, 0.7], 'spin', [8.6, 0.85, 0.9], 'A 540 with a windmill inside it.'),
  dunk('spin720', '720', ['SEVEN-TWENTY!', 'TWICE ROUND! TWICE!'], [2, 0, true, 0.1, 0.75], 'spin', [9.2, 0.55, 0.95], 'Twice round. Hardly anyone ever has.', { by: 'Taurian Fontenette, 2006' }),

  dunk('inverted', 'Inverted eastbay', ['INVERTED EASTBAY!', 'OUTSIDE IN!'], [0, 0, true, 0.1, 0.5], 'legs', [6, 0.6, 0.55], 'Through the legs the other way, left-handed.'),
  dunk('eastbayReverse', 'Reverse eastbay', ['REVERSE EASTBAY!', 'THROUGH THE LEGS AND BACKWARDS!'], [0.5, 0, true, 0.15, 0.55], 'legs', [6.6, 0.65, 0.6], 'Between the legs, then down behind you.'),
  dunk('eastbay360', '360 eastbay', ['THREE-SIXTY EASTBAY!', 'SPUN IT THROUGH THE LEGS!'], [1, 0, true, 0.15, 0.6], 'legs', [7.4, 0.7, 0.7], 'Between the legs in the middle of a 360.'),
  dunk('inverted360', '360 inverted eastbay', ['INVERTED THREE-SIXTY!', 'OUTSIDE IN, ALL THE WAY ROUND!'], [1, 0, true, 0.1, 0.65], 'legs', [8.2, 0.65, 0.8], 'A 360 with the ball going in from outside.'),
  dunk('doubleEastbay', 'Double eastbay', ['DOUBLE EASTBAY!', 'THROUGH THE LEGS TWICE!'], [0, 0, true, 0.1, 0.75], 'legs', [9, 0.6, 0.95], 'Under one leg, over, and under the other.'),
  dunk('underboth', 'Underboth', ['UNDER BOTH LEGS!', 'UNDERBOTH!'], [0, 0, true, 0.15, 0.6], 'legs', [7, 0.65, 0.7], 'Knees up, and hand to hand under the pair.'),
  dunk('underbothReverse', 'Reverse underboth', ['REVERSE UNDERBOTH!', 'UNDER BOTH AND BACKWARDS!'], [0.5, 0, true, 0.15, 0.65], 'legs', [8, 0.65, 0.8], 'Under both legs, then down behind you.'),
  dunk('underboth360', '360 underboth', ['THREE-SIXTY UNDERBOTH!', 'UNDER BOTH, ALL THE WAY ROUND!'], [1, 0, true, 0.2, 0.7], 'legs', [8.8, 0.75, 0.9], 'Under both legs in a 360.', { by: 'Dunkman 2026’s best score: 9.91' }),

  dunk('behindBack', 'Behind the back', ['BEHIND THE BACK!', 'WRAPPED IT ROUND!'], [0, 0, true, 0.2, 0.45], 'back', [5.6, 0.6, 0.5], 'Round behind you, right hand to left.'),
  dunk('behindBack360', '360 behind the back', ['BEHIND THE BACK IN A THREE-SIXTY!', 'WRAPPED AND SPUN!'], [1, 0, true, 0.15, 0.6], 'back', [7.2, 0.6, 0.7], 'Behind the back while you spin.'),
  dunk('backLegs', 'Behind the back, through the legs', ['BACK AND THROUGH!', 'EVERYWHERE BUT THE KITCHEN SINK!'], [0, 0, true, 0.1, 0.75], 'back', [9.2, 0.6, 0.95], 'Behind the back, then between the legs.'),
  dunk('lostFound', 'Lost and found', ['LOST… AND FOUND!', 'LET GO OF IT!'], [1, 0, true, 0.15, 0.65], 'back', [8.4, 0.6, 1], 'Let go of it behind you, spin, and catch it.', { by: 'Jordan Kilganon, 2015' }),
  dunk('scorpion', 'Scorpion', ['SCORPION!', 'STUNG IT!'], [0, 0, true, 0, 0.55], 'back', [8, 0.7, 1], 'Bent double, eyes on the floor, up from behind.', { by: 'Jordan Kilganon, 2014', out: 0.64, rise: 0.21 }),
  dunk('scorpion360', '360 scorpion', ['THREE-SIXTY SCORPION!', 'SPUN AND STUNG!'], [1, 0, true, 0, 0.7], 'back', [9.4, 0.7, 1], 'A whole turn, then the scorpion.', { out: 0.64, rise: 0.21 }),

  dunk('honeydip', 'Honey dip', ['ELBOW IN THE RIM!', 'HONEY DIP!'], [0, 0, true, 1, 0.6], 'rim', [5, 0.95, 0.55], 'In past the elbow, and hang there by it.', { by: 'Vince Carter, 2000', rise: 0.19, out: 0.42 }),
  dunk('doubleElbow', 'Double elbow', ['BOTH ELBOWS IN!', 'DOUBLE HONEY DIP!'], [0, 0, true, 1, 0.65], 'rim', [6.4, 1, 0.7], 'Both arms in to the elbows.', { rise: 0.2, out: 0.42 }),
  dunk('reverseDoubleElbow', 'Reverse double elbow', ['REVERSE DOUBLE ELBOW!', 'HUNG BACKWARDS BY BOTH ELBOWS!'], [0.5, 0, true, 1, 0.7], 'rim', [8.2, 0.95, 0.9], 'The same, facing the crowd.', { rise: 0.2, out: 0.42 }),
  dunk('honey360', '360 honey dip', ['THREE-SIXTY HONEY DIP!', 'SPUN IT IN TO THE ELBOW!'], [1, 0, true, 1, 0.7], 'rim', [7, 0.95, 0.75], 'Once round, and in to the elbow.', { rise: 0.19, out: 0.42 }),
  dunk('windmillHoney', 'Windmill honey dip', ['WINDMILL HONEY DIP!', 'ROUND, AND IN TO THE ELBOW!'], [0, 0, true, 1, 0.65], 'rim', [6.6, 1, 0.7], 'A windmill that ends at the elbow.', { rise: 0.19, out: 0.42 }),
  dunk('eastbayHoney', 'Eastbay honey dip', ['EASTBAY HONEY DIP!', 'THROUGH THE LEGS TO THE ELBOW!'], [0, 0, true, 1, 0.75], 'rim', [8.6, 0.95, 0.9], 'Between the legs, then in to the elbow.', { rise: 0.19, out: 0.42 }),

  dunk('doubleFlip', 'Double front flip', ['TWO FLIPS! TWO!', 'OVER, AND OVER AGAIN!'], [0, 2, true, 0, 0.75], 'air', [9.6, 0.5, 1], 'Over twice. Don’t try it at home.'),
  dunk('backflip', 'Backflip', ['BACKFLIP JAM!', 'OVER BACKWARDS!'], [0, -1, true, 0, 0.65], 'air', [8, 0.5, 0.9], 'Over backwards, and the rim’s still there.'),
  dunk('sideFlip', 'Cartwheel', ['CARTWHEELED IT!', 'SIDEWAYS JAM!'], [0, 0, true, 0, 0.65], 'air', [7.8, 0.5, 0.9], 'A cartwheel with nothing under it.'),
  dunk('corkscrew', 'Corkscrew', ['CORKSCREW!', 'TWISTED AND FLIPPED!'], [1, 1, true, 0, 0.75], 'air', [9.4, 0.55, 1], 'A flip and a full twist at once.'),

  dunk('freeThrow', 'From the free-throw line', ['FROM THE FREE-THROW LINE!', 'TAKEN FROM THE LINE!'], [0, 0, true, 0.2, 0.6], 'show', [6.4, 0.75, 0.5], 'Off the floor at the line, and stay up.', { by: 'Julius Erving, 1976' }),
  dunk('superman', 'Superman', ['SUPERMAN!', 'THROWN IN FROM ABOVE!'], [0, 0, true, 0, 0.7], 'show', [5.6, 0.7, 0.7], 'So high you throw it down into the rim.', { by: 'Dwight Howard, 2008', rise: 0.4, out: 0.95 }),
  dunk('offGlass', 'Off the glass to yourself', ['OFF THE GLASS!', 'THROWN TO NOBODY ELSE!'], [0, 0, true, 0.5, 0.6], 'show', [6.2, 0.9, 0.65], 'Thrown at the backboard and caught in the air.'),
  dunk('twoBalls', 'Two balls', ['TWO BALLS!', 'ONE… AND TWO!'], [0, 0, true, 0.2, 0.65], 'show', [6.8, 0.7, 0.85], 'One in each hand, one after the other.', { by: 'JaVale McGee, 2011' }),
];
export const DUNKS = Object.fromEntries(LIST.map((d) => [d.id, d])) as Record<DunkId, DunkStyle>;
/** What only you can do in the 2-on-2: the crowd don't go upside down, or let go of it, or carry two */
export const YOURS_ONLY = new Set<DunkId>(LIST.filter((d) => {
  const m = moveOf(d.id);
  return !!d.flip || !!m && (!!m.roll || !!m.pitch || !!m.second || m.finish === 'throw' || m.ball.some((b) => b[4] === 'air' || b[4] === 'glass'));
}).map((d) => d.id));

export type DunkPackage = { id: PackageId; name: string; styles: DunkId[] };

export const PACKAGES: DunkPackage[] = [
  // any of them, whichever suits where you took off from: what you start with
  { id: 'all', name: 'Mixed', styles: LIST.map((d) => d.id) },
  { id: 'power', name: 'Power', styles: ['power', 'tomahawk', 'reverse', 'cradle', 'backscratch', 'doublePump', 'windmill2', 'eyeLevel', 'honeydip', 'doubleElbow'] },
  { id: 'flyer', name: 'High flyer', styles: ['windmill', 'spin360', 'betweenLegs', 'flip', 'tomahawk', 'windmill360', 'eastbay360', 'underboth', 'freeThrow', 'superman', 'offGlass'] },
  { id: 'finesse', name: 'Finesse', styles: ['reverse', 'cradle', 'spin360', 'tomahawk', 'power', 'noLook', 'clutchReverse', 'cradle360', 'behindBack', 'reverseWindmill'] },
  // nothing you'd have seen in a game: the hardest there are (and a couple for from close in)
  { id: 'contest', name: 'Contest', styles: ['backscratch', 'noLook', ...LIST.filter((d) => d.hard >= 6).map((d) => d.id)] },
];

export const packageOf = (id: PackageId): DunkPackage => PACKAGES.find((p) => p.id === id) ?? PACKAGES[0];
export const nextPackage = (id: PackageId): PackageId => PACKAGES[(PACKAGES.findIndex((p) => p.id === id) + 1) % PACKAGES.length].id;

/**
 * A dunk from a package: one that can be done from here (a long take-off
 * or not), a reverse likelier along the baseline, the showy ones likelier
 * red hot, and not the same one twice running if there's another.
 * Theirs (`npc`) are the ones that can be done the right way up.
 */
export function pickDunk(pkg: PackageId, o: { far: boolean; baseline: boolean; hot: boolean; last?: DunkId | null; npc?: boolean }, rnd: () => number = Math.random): DunkId {
  const styles = packageOf(pkg).styles.filter((s) => (o.far || !DUNKS[s].far) && !(o.npc && YOURS_ONLY.has(s)));
  if (!styles.length) return 'power';
  const weights = styles.map((s) => {
    let w = 1;
    if (s === 'reverse' && o.baseline) w *= 4;
    if (s === 'reverse' && !o.baseline) w *= 0.4;
    if (o.hot && DUNKS[s].far) w *= 2.5;
    if (o.far && DUNKS[s].far) w *= 1.6;
    if (s === o.last && styles.length > 1) w *= 0.15;
    return w;
  });
  let r = rnd() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < styles.length; i++) {
    r -= weights[i];
    if (r <= 0) return styles[i];
  }
  return styles[styles.length - 1];
}

/* --- The clock ----------------------------------------------------------------------------- */

/** Off the floor; the ball cocked, on its way to the rim from here; and down through it (`k`) */
export const LIFT = 0.13;
export const COCKED = 0.64;
export const CONTACT = 0.8;
/** One of theirs: the whole of it, and to the ball going down (s) */
export const NPC_DUNK = 0.625;
export const NPC_SLAM = NPC_DUNK * CONTACT;

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const smooth = (a: number, b: number, t: number) => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** A value eased from key to key: k, value, k, value … */
function track(k: number, ...keys: number[]): number {
  for (let i = 2; i < keys.length; i += 2) if (k < keys[i]) return mix(keys[i - 1], keys[i + 1], smooth(keys[i - 2], keys[i], k));
  return keys[keys.length - 1];
}

/* --- The way there -------------------------------------------------------------------------- */

/** the pull down on you in the air (CampusScene.tsx's: you come down off the rim as you went up) */
const GRAVITY = 20;
/** how far under the rim the feet are as the ball goes down, and how far out from its middle */
export const FEET = 1.62;
export const OUT = 0.52;
/** still going in at the rim this fast as it does (m/s), and how soon that's lost, the hands on it (s) */
const INTO = 1.1;
const STOP = 0.07;

/** A dunk's flight, over and above any other's: the top of it (seconds in, and how high), how
    fast it leaves along the floor, and the rim, with the way out from it to the dunker; `hold`:
    the hands stay on it, to hang there */
export type DunkWay = { top: number; high: number; v0: number; rim: [number, number, number]; ax: number; az: number; hold?: boolean };

/**
 * Your flight to the rim (`rim`: its middle) from (x0, y0, z0), running in
 * at `speed`, the way out from the rim to you (ax, az): the last stride on
 * the floor, then up as any jump goes, a little over the height the ball
 * goes down at, and onto the rim on the way down from it. `far`: off a long
 * take-off, a little higher. `size`: how big they are (1: 1.76 m), and so
 * how high they have to go.
 */
export function dunkFlight(d: DunkStyle, x0: number, y0: number, z0: number, rim: [number, number, number], ax: number, az: number, speed: number, far: boolean, size = 1): Omit<ArenaFlight, 'spin' | 'face'> {
  const y1 = rim[1] - FEET * size + (d.rise ?? 0);
  const over = 0.05 + d.lift * 0.35 + (far ? 0.12 : 0);
  const high = y1 + over;
  const rise = Math.max(0.3, high - y0);
  // (as long as it takes to jump that high, and drop back `over`)
  const up = Math.sqrt((2 * rise) / GRAVITY);
  const T = (up + Math.sqrt((2 * over) / GRAVITY)) / (CONTACT - LIFT);
  const x1 = rim[0] + ax * (d.out ?? OUT);
  const z1 = rim[2] + az * (d.out ?? OUT);
  // (as fast as you were going, if that doesn't overshoot it)
  const v0 = Math.min(speed, (2.4 * Math.hypot(x1 - x0, z1 - z0)) / (T * CONTACT));
  return { x0, y0, z0, x1, y1, z1, peak: 0, t: 0, T, flip: d.flip, dunk: { top: LIFT * T + up, high, v0, rim, ax, az } };
}

/** Where a dunk's flight has you `t` seconds in, and how fast up or down you're going */
export function dunkAt(f: Pick<ArenaFlight, 'x0' | 'y0' | 'z0' | 'x1' | 'z1' | 'T'>, w: DunkWay, t: number): [number, number, number, number] {
  const tc = f.T * CONTACT;
  const D = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
  let s = D;
  if (t < tc) {
    // from the pace you came in at down to a drift onto the rim
    const u = Math.max(0, t / tc);
    const u2 = u * u;
    const u3 = u2 * u;
    s = D * (3 * u2 - 2 * u3) + w.v0 * tc * (u3 - 2 * u2 + u) + Math.min(INTO, (2 * D) / tc) * tc * (u3 - u2);
  } else s = D + Math.min(INTO, (2 * D) / tc) * STOP * (1 - Math.exp(-(t - tc) / STOP));
  const k = D > 1e-6 ? s / D : 0;
  const off = t > f.T * LIFT;
  const dt = t - w.top;
  return [f.x0 + (f.x1 - f.x0) * k, off ? w.high - 0.5 * GRAVITY * dt * dt : f.y0, f.z0 + (f.z1 - f.z0) * k, off ? -GRAVITY * dt : 0];
}

/** Round (and over) by the time the ball's cocked and on its way down: how much of a dunk's turn is done */
export const turnAt = (k: number) => smooth(LIFT * 0.7, 0.7, k);

/** How they're turned `k` of the way through (radians): about the vertical, head over heels with the
    whole body's lean (+ forward), and over sideways. `spin`: how many turns it is, and which way (+ left) */
export function turnedAt(id: DunkId, spin: number, k: number): { yaw: number; over: number; side: number } {
  const m = moveOf(id);
  const lean = bodyAt(id, k).pitch;
  const all = Math.PI * 2;
  if (!m) return { yaw: spin * turnAt(k) * all, over: DUNKS[id].flip * turnAt(k) * all + lean, side: 0 };
  return { yaw: (spin < 0 ? -1 : 1) * turnsAt(m.yaw, k) * all, over: turnsAt(m.flip, k) * all + lean, side: turnsAt(m.roll, k) * all };
}

/* --- The hand to the rim --------------------------------------------------------------------- */

/** where on the rim the hands take hold of it: out from its middle, and up (the palm's, on top of
    it); and each hand this far to its side (the ball's between them on the way there) */
export const GRAB = { out: 0.2, up: 0.045, apart: 0.12 };

/**
 * The hand (or both) from where the arms have the ball cocked, over the
 * front of the rim and down through it, then onto the rim, and off it
 * again: `w` how much the arm's bent to it rather than the way armsAt has
 * it, where the ball is, and the palm, out from the rim's middle toward the
 * dunker and up from it; and `over`, how much the ball's under the palm (1),
 * rather than out on the end of the arm.
 */
export function slamAt(k: number): { w: number; ball: [number, number]; palm: [number, number]; over: number } {
  const w = smooth(COCKED - 0.02, CONTACT - 0.05, k) * (1 - smooth(0.92, 1, k));
  const over = smooth(CONTACT - 0.12, CONTACT - 0.02, k);
  // up over the front of the rim, and down through it, faster and faster
  const u = clamp01((k - (CONTACT - 0.13)) / 0.13) ** 1.5;
  const v = 1 - u;
  const out = v * v * 0.46 + 2 * u * v * 0.2 + u * u * 0.01;
  const up = v * v * 0.34 + 2 * u * v * 0.52 + u * u * 0.09;
  const on = smooth(CONTACT, CONTACT + 0.06, k);
  return { w, ball: [out, up], palm: [mix(out + 0.055, GRAB.out, on), mix(up + 0.1, GRAB.up, on)], over };
}

/** Where the ball is on its way to the rim (or the palm on it), in the world: `at` out and up from
    the rim's middle, toward whoever's come in along (ax, az) */
export const byRim = (rim: readonly [number, number, number], ax: number, az: number, at: readonly [number, number]): [number, number, number] => [rim[0] + ax * at[0], rim[1] + at[1], rim[2] + az * at[0]];

/* --- The arms ------------------------------------------------------------------------------ */

/** One arm from the shoulder: rx about the shoulder's side-to-side axis
    (0 hanging, −π/2 straight ahead, −π straight up, past that back over
    the head), rz out to the side, and the elbow's bend (negative) */
export type Arm = { rx: number; rz: number; bend: number };
/** Both arms (left then right), where the ball is, and the legs' tuck
    (0 as they are, 1 knees right up) */
export type DunkArms = { arms: [Arm, Arm]; ball: 'both' | 'left' | 'right'; tuck: number; legsApart: number };

const arm = (rx: number, rz: number, bend: number): Arm => ({ rx, rz, bend });
const between = (a: Arm, b: Arm, k: number): Arm => arm(mix(a.rx, b.rx, k), mix(a.rz, b.rz, k), mix(a.bend, b.bend, k));

/** Off the rim: the hands that were on it still up by it; the other arm out for balance */
const UP = arm(-2.8, 0.22, -0.3);
const OFF = arm(-0.9, 0.75, -0.7);

/**
 * Both arms for a dunk `k` of the way through it, and where the ball is.
 * Rz is outward-positive for both arms (the caller mirrors the right).
 */
export function armsAt(id: DunkId, k: number): DunkArms {
  // the ball gathered low in both hands on the last stride, and swung up to
  // the chest as they leave the floor
  const lift = smooth(0.03, 0.2, k);
  const g = arm(mix(-0.35, -1.05, lift), mix(-0.26, -0.3, lift), mix(-1.25, -1.45, lift));
  /** …and on from there to how it's cocked, over [a, b] */
  const to = (a: number, b: number, x: Arm) => between(g, x, smooth(a, b, k));
  /** off the rim after (or out for balance, the hand that wasn't on it) */
  const s = smooth(CONTACT + 0.02, 0.97, k);
  const on = (a: Arm) => between(a, UP, s);
  const off = (a: Arm) => between(a, OFF, s);
  /** knees up, but only till the slam */
  const legs = 1 - smooth(COCKED - 0.06, CONTACT - 0.06, k);
  const m = moveOf(id);
  if (m) {
    // (only roughly: the hands are put on the ball where dunkMoves.ts has it)
    const h = holdAt(m.ball, k);
    const ends = m.second ? 'both' : holdAt(m.ball, 1);
    const up = to(0.28, 0.62, arm(-3.05, 0.14, -0.4));
    const out = to(0.18, 0.42, arm(-0.8, 0.8, -1.0));
    // (whichever has it at the end goes up with it; the other's out for balance)
    const one = (i: 0 | 1) => (ends === 'both' || ends === (i ? 'right' : 'left') ? on(up) : off(out));
    return { arms: [one(0), one(1)], ball: h === 'left' || h === 'right' || h === 'both' ? h : 'right', tuck: 0.3 * smooth(0.2, 0.5, k) * legs, legsApart: 0.15 * legs };
  }
  switch (id) {
    case 'power': {
      // both hands up and cocked back behind the head
      const a = on(to(0.17, 0.56, arm(-3.3, 0.16, -1.35)));
      return { arms: [a, a], ball: 'both', tuck: 0.25 * smooth(0.2, 0.5, k) * legs, legsApart: 0 };
    }
    case 'tomahawk': {
      // the ball cocked far back behind the head in the right hand, the left
      // up in front for balance
      const r = on(to(0.18, 0.56, arm(-3.35, 0.14, -1.75)));
      const l = off(to(0.2, 0.5, arm(-1.9, 0.4, -0.45)));
      return { arms: [l, r], ball: k > 0.27 ? 'right' : 'both', tuck: 0.4 * smooth(0.2, 0.5, k) * legs, legsApart: 0.3 * legs };
    }
    case 'reverse': {
      // straight up over the head, to go down behind it (back to the rim)
      const a = on(to(0.17, 0.58, arm(-3.05, 0.14, -0.6)));
      return { arms: [a, a], ball: 'both', tuck: 0.25 * legs, legsApart: 0 };
    }
    case 'cradle': {
      // the ball swept down and cradled in the right forearm by the hip,
      // then swung right round in front and over the top
      const curl = smooth(0.17, 0.34, k);
      const swing = smooth(0.34, 0.64, k);
      const r = on(between(between(g, arm(0.5, 0.18, -1.9), curl), arm(-3.2, 0.12, -0.7), swing));
      const l = off(to(0.2, 0.4, arm(-1.4, 0.6, -0.5)));
      return { arms: [l, r], ball: k > 0.24 ? 'right' : 'both', tuck: 0.5 * legs, legsApart: 0.2 * legs };
    }
    case 'windmill': {
      // the right arm all the way round: down past the hip, back, up behind
      // and over the head (a whole turn on from where it'd be, straight up)
      const go = smooth(0.18, 0.67, k);
      const r = between(arm(mix(g.rx, Math.PI * 2 - 3.1, go), mix(g.rz, 0.14, smooth(0.18, 0.3, k)), mix(g.bend, -0.2, smooth(0.18, 0.34, k))), arm(Math.PI * 2 + UP.rx, UP.rz, UP.bend), s);
      const l = off(to(0.2, 0.42, arm(-2.0, 0.5, -0.4)));
      return { arms: [l, r], ball: k > 0.22 ? 'right' : 'both', tuck: 0.4 * legs, legsApart: 0.25 * legs };
    }
    case 'spin360': {
      // the ball tucked into the chest through the spin, then up
      const a = on(between(between(g, arm(-0.85, -0.42, -1.9), smooth(0.17, 0.3, k)), arm(-3.05, 0.14, -0.9), smooth(0.44, 0.66, k)));
      return { arms: [a, a], ball: 'both', tuck: 0.65 * smooth(0.18, 0.36, k) * legs, legsApart: 0 };
    }
    case 'flip': {
      // tucked through the somersault, and out of it
      const a = on(between(between(g, arm(-1.15, 0.05, -1.8), smooth(0.17, 0.3, k)), arm(-3.05, 0.16, -0.7), smooth(0.5, 0.68, k)));
      return { arms: [a, a], ball: 'both', tuck: smooth(0.18, 0.34, k) * legs, legsApart: 0 };
    }
  }
  return { arms: [g, g], ball: 'both', tuck: 0, legsApart: 0 };
}

/* --- The legs and the back ------------------------------------------------------------------ */

/** One leg: the hip (− forward), the knee's bend, the ankle (+ the toes pointed) */
export type Leg = { hip: number; knee: number; ankle: number };

/**
 * The rest of the body, `k` of the way through a dunk: off the left foot,
 * planted out ahead and pushed off long behind, the right knee driven up;
 * the heels back and the back arched as the ball's cocked; then folded
 * forward at the waist, the legs swung up under the rim, as it's thrown
 * down. `pitch`: the whole body tipped (+ forward); `nod`: the head (− up).
 */
export function bodyAt(id: DunkId, k: number): { left: Leg; right: Leg; apart: number; out?: [number, number]; back: number; nod: number; pitch: number; twist: number } {
  const a = armsAt(id, k);
  const m = moveOf(id);
  const t = a.tuck;
  // (with their back to the rim, it's thrown down behind them: arched to it, looking up at it)
  const rev = DUNKS[id].spin % 1 !== 0;
  const left = {
    hip: mix(track(k, 0, -0.55, LIFT, 0.08, 0.2, 0.34, 0.42, 0.12, COCKED, 0.3, CONTACT + 0.02, rev ? 0.2 : -0.62, 1, -0.22), -1.35, t),
    knee: mix(track(k, 0, 0.4, 0.07, 0.72, 0.19, 0.08, 0.42, 0.75, COCKED, 1.3, CONTACT + 0.02, 0.7, 1, 0.4), 2.0, t),
    ankle: track(k, 0, 0.05, 0.08, -0.4, 0.2, 0.7, 0.45, 0.45, 1, 0.35),
  };
  const right = {
    hip: mix(track(k, 0, 0.45, 0.2, -1.3, 0.4, -1.1, COCKED, -0.15, CONTACT + 0.02, rev ? 0.05 : -0.85, 1, -0.38), -1.2, t),
    knee: mix(track(k, 0, 1.0, 0.1, 1.55, 0.2, 1.75, 0.4, 1.5, COCKED, 1.45, CONTACT + 0.02, 0.85, 1, 0.5), 2.0, t),
    ankle: track(k, 0, 0.3, 0.2, 0.15, 0.6, 0.45, 1, 0.35),
  };
  // (its own way with them, eased into from any dunk's)
  const own = m && legsOf(m, k);
  if (own) {
    const [lh, lk, la, rh, rk, ra] = own.pose;
    for (const [l, h, n, f] of [[left, lh, lk, la], [right, rh, rk, ra]] as const) {
      l.hip = mix(l.hip, h, own.w);
      l.knee = mix(l.knee, n, own.w);
      l.ankle = mix(l.ankle, f, own.w);
    }
  }
  return {
    left,
    right,
    apart: a.legsApart,
    out: own ? [own.pose[6] * own.w, own.pose[7] * own.w] : undefined,
    twist: trackAt(m?.twist, k),
    back: m?.back ? mix(0.3, trackAt(m.back, k), smooth(0.05, 0.2, k)) : track(k, 0, 0.26, 0.09, 0.34, 0.22, 0.04, 0.45, -0.06, COCKED, -0.24, CONTACT, rev ? -0.2 : 0.28, 1, rev ? 0 : 0.06),
    nod: m?.nod ? trackAt(m.nod, k) : track(k, 0, -0.15, 0.2, -0.32, COCKED, -0.42, CONTACT, rev ? -0.45 : 0.02, 1, -0.12),
    pitch: m?.pitch ? trackAt(m.pitch, k) : track(k, 0, 0.04, LIFT, 0.1, 0.3, 0.02, COCKED, -0.1, CONTACT, rev ? -0.1 : 0.04, 1, rev ? 0.06 : -0.12),
  };
}

/** Arms straight up, hands on the rim */
export const HANG_ARMS: [Arm, Arm] = [arm(-3.08, 0.16, -0.05), arm(-3.08, 0.16, -0.05)];

/** The arms coming down off the rim after, `up` metres of the way down still to go: held up clear
    of the net till they're under it, then down and out for the landing */
export function offRim(a: Arm, up: number): Arm {
  // (a windmill's has been right round: down the front, not back the way it came)
  const rx = a.rx > 1 ? a.rx - Math.PI * 2 : a.rx;
  return between(arm(-0.55, 0.5, -0.75), { ...a, rx }, smooth(0, 1.2, up));
}
