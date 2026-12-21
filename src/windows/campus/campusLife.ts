/* campusLife — people out on the lawns on a nice day: a frisbee going
   round, a football thrown back and forth, a picnic on a blanket (one of
   them reading), a yoga class on their mats, a footbag circle, a game of
   cornhole, and a couple of students on the grass with their laptops. Each
   is on a level patch of open lawn near a landmark (lawn.ts findLawn, after
   the lawn games on the Cut have taken theirs), clear of the paths, the
   fields, the carnival, the buskers and each other.

   This file is the part that knows no meshes: where the groups are, who's
   in them (they're people in the crowd, crowdSim.ts, made the way the
   pickup games make theirs, fieldPlay.ts), what each is doing from one
   frame to the next, and where the things they throw are. Bump into one or
   hit them with a snowball and they react like anyone else; the game
   waits, whatever was in the air comes down on the grass, and once they're
   back on their feet (and back on their spot) someone picks it up and it
   carries on. The frisbee, the football, the footbag and the bags fly
   along scripted arcs, not the ball physics. CampusLifeScene.tsx draws the
   things and the props (boards, blankets, mats). */

import { LANDMARKS, addPost, groundAt } from './world';
import { SPIKE, findLawn, lawnCourts, type Patch } from './lawn';
import { pitchLocal, pitchWorld } from './pitches';
import { Act, blank, people, type Person } from './crowdSim';
import { LIFE_T, PAGE_EVERY, YOGA_HOLD, free, player, poseBack, setMove, yawTo, type Move } from './fieldPlay';
import { sfx } from './sfx';
import { strikeWeight, touch } from './contact';
import { buskSpots, caseAt } from './busking';

export type LifeKind = 'frisbee' | 'football' | 'picnic' | 'yoga' | 'footbag' | 'cornhole' | 'laptops';

/** A group's patch of lawn (a frame like a pitch: u along it, v across),
    what they're doing there, how many of them, and the landmark it's by */
export type LifeSpot = Patch & { kind: LifeKind; near: string; n: number };

/** Room in the crowd for everyone out on the grass */
export const LIFE_ROOM = 32;

/** Groups further than this from you hold still (nobody's there to see) */
export const LIFE_SLEEP = 250;

/** How much lawn each needs (half its length and width, and clear round it) */
const ROOM: Record<LifeKind, [number, number, number]> = {
  // three spread over ~16 m, running a little to catch
  frisbee: [8.5, 5, 2.5],
  // two 15 m apart
  football: [8.5, 2.5, 2.5],
  picnic: [1.7, 1.6, 1.4],
  // four mats side by side
  yoga: [2.7, 1.2, 1.5],
  footbag: [1.8, 1.8, 1.5],
  // two boards 27 ft (8.2 m) apart at their fronts, the players beside them
  cornhole: [5.6, 1.7, 1.5],
  laptops: [1.3, 1.1, 1.3],
};

/** Who's where: each near a landmark, looked for between `from` and `to`
    metres off (where there's lawn to be had: worked out once, so the search
    is kept short; `wide` if it ever comes up empty) */
const WANT: { kind: LifeKind; near: string; from: number; to: number; n: number }[] = [
  { kind: 'frisbee', near: 'The Cut', from: 20, to: 32, n: 3 },
  { kind: 'picnic', near: 'Hunt Library', from: 22, to: 34, n: 3 },
  { kind: 'yoga', near: 'Hamerschlag Hall', from: 16, to: 60, n: 4 },
  { kind: 'footbag', near: 'Scotty', from: 58, to: 74, n: 4 },
  { kind: 'football', near: 'College of Fine Arts', from: 27, to: 39, n: 2 },
  { kind: 'cornhole', near: 'Tepper Quad', from: 54, to: 66, n: 4 },
  { kind: 'laptops', near: 'The Fence', from: 6, to: 16, n: 2 },
  { kind: 'frisbee', near: 'Hunt Library', from: 32, to: 44, n: 2 },
  { kind: 'picnic', near: 'Walking to the Sky', from: 6, to: 16, n: 2 },
];
const WIDE = 110;

let spots: LifeSpot[] | null = null;

/** The groups' patches, worked out once (after the lawn games' courts, so
    those are kept clear; the cornhole boards are solid) */
export function lifeSpots(): LifeSpot[] {
  if (spots) return spots;
  lawnCourts();
  const out: LifeSpot[] = [];
  for (const w of WANT) {
    const l = LANDMARKS.find((m) => m.n === w.near);
    if (!l) continue;
    const [hu, hv0, pad] = ROOM[w.kind];
    // a frisbee between two needs less room across
    const hv = w.kind === 'frisbee' && w.n < 3 ? 3 : hv0;
    // (a small patch fits about as well turned a little less finely)
    const opts = { turns: hu < 3 ? 6 : 8 };
    const p = findLawn(l.x, l.z, hu, hv, pad, w.from, w.to, opts) ?? findLawn(l.x, l.z, hu, hv, pad, Math.min(w.from, 8), WIDE, opts);
    if (p) out.push({ ...p, kind: w.kind, near: w.near, n: w.n });
  }
  spots = out;
  for (const s of out) {
    if (s.kind !== 'cornhole') continue;
    for (const b of [0, 1] as const) {
      const f = boardFrame(s, b);
      for (const a of [-0.32, 0.32]) addPost(f.x + f.dx * a, f.z + f.dz * a, 0.3, 0.3, 'pier');
    }
  }
  return out;
}

/* --- Things in the air (and on the grass) ------------------------------------------------- */

export type ThingKind = 'disc' | 'football' | 'footbag' | 'bag' | 'book' | 'laptop';

/** Something a group plays with or uses: where it is and which way it's
    turned (crowd yaw, then a pitch and a roll, as Euler 'YXZ'), its colour */
export type Thing = { kind: ThingKind; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; colour: string; shown: boolean };

/** At most this many of each (CampusLifeScene.tsx makes room for them) */
export const THING_MAX: Record<ThingKind, number> = { disc: 4, football: 3, footbag: 3, bag: 16, book: 4, laptop: 4 };

/** Everything the groups have out, for CampusLifeScene.tsx to draw */
export const things: Thing[] = [];

function thing(kind: ThingKind, colour: string): Thing {
  const t: Thing = { kind, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, colour, shown: true };
  things.push(t);
  return t;
}

/** Lying flat on a surface tilted toward (tx, tz) by that much (small
    angles): the pitch and roll that do it, for its yaw */
function tilt(o: Thing, tx: number, tz: number) {
  const c = Math.cos(o.yaw);
  const s = Math.sin(o.yaw);
  o.roll = -(tx * c - tz * s);
  o.pitch = tx * s + tz * c;
}

const GRAVITY = 9.81;

/** A throw: from (x0, y0, z0) to (x1, y1, z1) in T seconds, rising h over
    the straight line between (a parabola: so h = g T² / 8 falls like a
    ball), and curving `side` metres off it at the middle (a frisbee's
    hook) */
type Arc = { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; h: number; side: number; T: number; t: number };

const arc = (): Arc => ({ x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, h: 0, side: 0, T: 1, t: 0 });

function aim(a: Arc, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, h: number, T: number, side = 0) {
  a.x0 = x0;
  a.y0 = y0;
  a.z0 = z0;
  a.x1 = x1;
  a.y1 = y1;
  a.z1 = z1;
  a.h = h;
  a.T = Math.max(0.05, T);
  a.side = side;
  a.t = 0;
}

/** A throw that falls like a ball: rising `rise` metres over the line */
const lob = (a: Arc, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rise: number) => aim(a, x0, y0, z0, x1, y1, z1, rise, Math.sqrt((8 * rise) / GRAVITY));

/** Where along a throw a thing is, at `k` (0 … 1) of the way */
function along(a: Arc, k: number, o: Thing) {
  const dx = a.x1 - a.x0;
  const dz = a.z1 - a.z0;
  const d = Math.hypot(dx, dz) || 1;
  const bow = 4 * k * (1 - k);
  o.x = a.x0 + dx * k + (dz / d) * a.side * bow;
  o.z = a.z0 + dz * k - (dx / d) * a.side * bow;
  o.y = a.y0 + (a.y1 - a.y0) * k + a.h * bow;
}

/** Its velocity there, into v */
function speedAt(a: Arc, k: number, v: { x: number; y: number; z: number }) {
  const dx = a.x1 - a.x0;
  const dz = a.z1 - a.z0;
  const d = Math.hypot(dx, dz) || 1;
  const bow = (4 - 8 * k) / a.T;
  v.x = dx / a.T + (dz / d) * a.side * bow;
  v.z = dz / a.T - (dx / d) * a.side * bow;
  v.y = (a.y1 - a.y0) / a.T + a.h * bow;
}
const vel = { x: 0, y: 0, z: 0 };

/* --- The people --------------------------------------------------------------------------- */

/** Someone in a group: their own place in it (and which way they face
    there), and where they are now (their feet: steered toward their
    play.tx, tz); `seat` is how they sit, for those sat on the grass */
type Mate = { w: Person; hx: number; hz: number; face: number; sx: number; sz: number; seat: Move | null; lag: number; on: boolean };

function mate(w: Person, seat: Move | null = null, lag = 0): Mate {
  return { w, hx: w.home[0], hz: w.home[1], face: w.home[2], sx: w.home[0], sz: w.home[1], seat, lag, on: true };
}

/** Someone sat on the grass, as busking.ts sits its listeners */
function sitter(x: number, z: number, face: number, move: Move): Person {
  const w = blank('sit');
  w.look.pack = -1;
  w.home = [x, z, face];
  w.x = w.rx = x;
  w.z = w.rz = z;
  w.y = groundAt(x, z);
  w.yaw = face;
  // already sat down
  w.play = { pace: 0, move, t: 99, tx: x, tz: z, speed: 0, face };
  people.push(w);
  return w;
}

/** Head for (x, z) at `speed`, facing `face` once there */
function goTo(m: Mate, x: number, z: number, speed: number, face: number) {
  const p = m.w.play!;
  p.tx = x;
  p.tz = z;
  p.speed = speed;
  p.face = face;
}

/** Back to their own place, facing (fx, fz) */
const goHome = (m: Mate, speed: number, fx: number, fz: number) => goTo(m, m.hx, m.hz, speed, yawTo(m.hx, m.hz, fx, fz));

/** Move them toward where they're heading, and put their body where it
    goes (a bend at the hips stands it back so the feet stay put). While
    they're knocked about they're left alone; once they're free, wherever
    they ended up is where they are, and they walk on from there. */
function walk(m: Mate, dt: number) {
  const w = m.w;
  const p = w.play!;
  if (!free(w)) {
    p.pace = 0;
    return;
  }
  if (w.ox || w.oz) {
    m.sx += w.ox;
    m.sz += w.oz;
    w.ox = w.oz = 0;
  }
  const dx = p.tx - m.sx;
  const dz = p.tz - m.sz;
  const d = Math.hypot(dx, dz);
  const step = Math.min(d, p.speed * dt);
  if (step > 1e-4) {
    m.sx += (dx / d) * step;
    m.sz += (dz / d) * step;
  }
  const pace = dt > 0 ? step / dt : 0;
  p.pace += (pace - p.pace) * Math.min(1, dt * 8);
  const yaw = p.pace > 1.2 && d > 0.4 ? Math.atan2(dx, dz) : p.face;
  const back = poseBack(w) * w.look.size;
  w.home[0] = m.sx - Math.sin(yaw) * back;
  w.home[1] = m.sz - Math.cos(yaw) * back;
  w.home[2] = yaw;
}

/** For those who sit: stand up when knocked about, walk back to their place
    and sit down again. Whether they're sat there now. (A wave as you go by
    is no reason to get up: they were stood on the blanket in one frame, and
    sat again in another.) */
function seated(m: Mate, dt: number): boolean {
  const w = m.w;
  if (w.kind === 'sit' && w.react === Act.Wave) return true;
  if (!free(w)) {
    if (w.kind === 'sit') {
      w.kind = 'stand';
      setMove(w, 'none');
    }
    w.play!.pace = 0;
    return false;
  }
  if (w.kind === 'sit') return true;
  goTo(m, m.hx, m.hz, 1.3, m.face);
  walk(m, dt);
  if (Math.hypot(m.sx - m.hx, m.sz - m.hz) > 0.03) return false;
  w.kind = 'sit';
  w.play!.pace = 0;
  setMove(w, m.seat!);
  return false;
}

const near = (m: Mate, x: number, z: number, r: number) => Math.hypot(m.sx - x, m.sz - z) < r;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** A point kept inside a group's patch (and most of its margin) */
function inside(s: LifeSpot, x: number, z: number, edge = 0.8): [number, number] {
  const [u, v] = pitchLocal(s, x, z);
  const mu = s.hu + s.pad - edge;
  const mv = s.hv + s.pad - edge;
  return pitchWorld(s, Math.max(-mu, Math.min(mu, u)), Math.max(-mv, Math.min(mv, v)));
}

/* --- The groups --------------------------------------------------------------------------- */

/** What's been going on, for the tests (and anyone curious) */
export type Tally = { throws: number; catches: number; drops: number; kicks: number; poses: number; pages: number; holes: number; boards: number };
const tally = (): Tally => ({ throws: 0, catches: 0, drops: 0, kicks: 0, poses: 0, pages: 0, holes: 0, boards: 0 });

type Base = { spot: LifeSpot; mates: Mate[]; t: number; asleep: boolean; tally: Tally };

/** Frisbee, or a football: thrown to one, caught (or dropped and picked
    up), thrown on */
type Catch = Base & {
  kind: 'frisbee' | 'football';
  thing: Thing;
  arc: Arc;
  state: 'hold' | 'throw' | 'fly' | 'fall' | 'fetch';
  holder: Mate | null;
  to: Mate | null;
  wait: number;
  drop: boolean;
  /** the way it's going, for its curve */
  spin: number;
};

/** A footbag kept up between three or four */
type Footbag = Base & {
  kind: 'footbag';
  thing: Thing;
  arc: Arc;
  state: 'fly' | 'fall' | 'fetch' | 'hold';
  from: Mate;
  to: Mate;
  holder: Mate | null;
  miss: boolean;
  right: boolean;
  /** the receiver's kick started */
  cued: boolean;
  wait: number;
};

type Yoga = Base & { kind: 'yoga'; pose: number };

/** Sat on a blanket or the grass: one reading, one or two on laptops */
type Sitters = Base & { kind: 'picnic' | 'laptops'; books: { m: Mate; th: Thing; page: number }[]; laptops: { m: Mate; th: Thing }[] };

type Bag = { th: Thing; team: 0 | 1; at: 'stack' | 'hand' | 'air' | 'slide' | 'down'; owner: number; board: 0 | 1; a: number; b: number; s: number };

/** Cornhole: two boards; at each, one player of each team; one end throws
    all eight bags (turn about), then the far end picks them up and throws
    them back */
type Frame = { x: number; y: number; z: number; dx: number; dz: number };
type Cornhole = Base & {
  kind: 'cornhole';
  /** the two boards, and where the far end stand to pick the bags up */
  frames: [Frame, Frame];
  pick: [number, number][][];
  bags: Bag[];
  end: 0 | 1;
  turn: number;
  state: 'aim' | 'toss' | 'fly' | 'slide' | 'settle' | 'gather' | 'back';
  arc: Arc;
  bag: Bag | null;
  wait: number;
  /** where the bag in the air comes down: on the board, in the hole, on the grass */
  lands: 'board' | 'hole' | 'grass';
};

export type LifeGroup = Catch | Footbag | Yoga | Sitters | Cornhole;
export const groups: LifeGroup[] = [];

/** One end of the cornhole set: the board's middle, the way up its slope
    (away from the other end) and across */
export function boardFrame(s: LifeSpot, b: 0 | 1) {
  const sign = b ? 1 : -1;
  const [x, z] = pitchWorld(s, sign * CORNHOLE.at, 0);
  return { x, z, y: groundAt(x, z), dx: s.ux * sign, dz: s.uz * sign };
}

/** A regulation board: 4 ft by 2 ft, 3–4 in up at the front, 12 in at the
    back, the hole 6 in across with its middle 9 in from the top; the boards'
    middles this far either side of the patch's */
export const CORNHOLE = { len: 1.22, wid: 0.61, front: 0.1, back: 0.3, hole: 0.076, holeAt: 0.61 - 0.23, at: 4.72 };
/** The board's top, `a` metres up its slope from the middle */
const boardTop = (a: number) => CORNHOLE.front + 0.02 + ((CORNHOLE.back - CORNHOLE.front) * (a + CORNHOLE.len / 2)) / CORNHOLE.len;
const SLOPE = Math.atan2(CORNHOLE.back - CORNHOLE.front, CORNHOLE.len);

/** A point in a board's frame (up the slope, across), in the world */
function onBoard(s: LifeSpot, b: 0 | 1, a: number, c: number): [number, number] {
  const f = boardFrame(s, b);
  return [f.x + f.dx * a - f.dz * c, f.z + f.dz * a + f.dx * c];
}

const DISC = ['#f26b1d', '#f4f1e6', '#c6e03a', '#2f8fd8'];
const FOOTBAG = ['#e0463a', '#3ca35a', '#f2c230'];
const TEAM = ['#c8202e', '#2a4f9a'];
const BOOK = ['#2f5d50', '#7a2c3a', '#2a3f6b', '#b07a2c'];
/** Yoga mats' colours (CampusLifeScene.tsx) */
export const MATS = ['#7b5ea7', '#3aa3a0', '#d9667a', '#5c8ed1', '#8fb85a'];

/** Put everyone out on the grass: called after fieldPlay's joinGames (and
    crowdSim's populate, which empties `people`) */
export function joinLife() {
  groups.length = 0;
  things.length = 0;
  for (const s of lifeSpots()) {
    const at = (u: number, v: number) => pitchWorld(s, u, v);
    const mates: Mate[] = [];
    const base = { spot: s, mates, t: 0, asleep: false, tally: tally() };
    if (s.kind === 'frisbee' || s.kind === 'football') {
      const places: [number, number][] =
        s.kind === 'football' ? [[-7.5, 0], [7.5, 0]] : s.n >= 3 ? [[-7.6, -3], [7.6, -3], [0, 4.6]] : [[-8, 0.5], [8, -0.5]];
      for (const [u, v] of places) {
        const [x, z] = at(u, v);
        mates.push(mate(player(x, z, yawTo(x, z, s.x, s.z))));
      }
      const th = thing(s.kind === 'frisbee' ? 'disc' : 'football', s.kind === 'frisbee' ? DISC[groups.length % DISC.length] : '#7a4320');
      groups.push({ ...base, kind: s.kind, thing: th, arc: arc(), state: 'hold', holder: mates[0], to: null, wait: rand(0.5, 1.5), drop: false, spin: 1 });
    } else if (s.kind === 'footbag') {
      for (let k = 0; k < s.n; k++) {
        const a = (k / s.n) * Math.PI * 2 + 0.3;
        const x = s.x + Math.cos(a) * 1.15;
        const z = s.z + Math.sin(a) * 1.15;
        const w = player(x, z, yawTo(x, z, s.x, s.z));
        w.look.shorts = Math.random() < 0.6;
        mates.push(mate(w));
      }
      const th = thing('footbag', FOOTBAG[groups.length % FOOTBAG.length]);
      const g: Footbag = { ...base, kind: 'footbag', thing: th, arc: arc(), state: 'hold', from: mates[0], to: mates[1], holder: mates[0], miss: false, right: true, cued: false, wait: 1 };
      groups.push(g);
    } else if (s.kind === 'yoga') {
      // side by side along the patch, all facing the same way
      const face = Math.atan2(-s.uz, s.ux);
      for (let k = 0; k < s.n; k++) {
        const [x, z] = at((k - (s.n - 1) / 2) * 1.45, 0);
        const w = player(x, z, face);
        w.look.shorts = Math.random() < 0.5;
        w.look.sleeves = false;
        mates.push(mate(w, null, k === 0 ? 0 : rand(0.1, 0.6)));
      }
      groups.push({ ...base, kind: 'yoga', pose: -1 });
    } else if (s.kind === 'picnic' || s.kind === 'laptops') {
      const books: Sitters['books'] = [];
      const laptops: Sitters['laptops'] = [];
      if (s.kind === 'picnic') {
        // round the blanket, facing in (more or less): the first one reading
        const seats: [number, number][] = s.n >= 3 ? [[-0.85, -0.55], [0.85, -0.5], [0.1, 0.75]] : [[-0.7, -0.35], [0.75, 0.3]];
        seats.slice(0, s.n).forEach(([u, v], k) => {
          const [x, z] = at(u, v);
          const face = yawTo(x, z, s.x, s.z) + rand(-0.35, 0.35);
          const w = sitter(x, z, face, k === 0 ? 'read' : 'sit');
          const m = mate(w, w.play!.move);
          mates.push(m);
          if (k === 0) books.push({ m, th: thing('book', BOOK[groups.length % BOOK.length]), page: 0 });
        });
      } else {
        // side by side, facing the same way, a laptop each
        const face = Math.atan2(s.uz, -s.ux) + rand(-0.2, 0.2);
        for (let k = 0; k < s.n; k++) {
          const [x, z] = at((k - (s.n - 1) / 2) * 0.95, 0);
          const w = sitter(x, z, face + rand(-0.15, 0.15), 'type');
          const m = mate(w, 'type');
          mates.push(m);
          laptops.push({ m, th: thing('laptop', '#b9bcc2') });
        }
      }
      groups.push({ ...base, kind: s.kind, books, laptops });
    } else if (s.kind === 'cornhole') {
      // at each board, one of each team, either side of it
      for (const b of [0, 1] as const) {
        const f = boardFrame(s, b);
        for (const team of [0, 1] as const) {
          const c = (team ? 1 : -1) * 0.95;
          const [x, z] = onBoard(s, b, -0.3, c);
          // facing down the lawn, at the other board
          const w = player(x, z, Math.atan2(-f.dx, -f.dz));
          w.look.shirt = team ? 4 : 0;
          mates.push(mate(w));
        }
      }
      const bags: Bag[] = [];
      for (let k = 0; k < 8; k++) {
        const team = (k % 2) as 0 | 1;
        bags.push({ th: thing('bag', TEAM[team]), team, at: 'stack', owner: team, board: 0, a: 0, b: 0, s: 0 });
      }
      const frames: [Frame, Frame] = [boardFrame(s, 0), boardFrame(s, 1)];
      const pick = ([0, 1] as const).map((b) => [onBoard(s, b, -0.95, -0.45), onBoard(s, b, -0.95, 0.45)]);
      groups.push({ ...base, kind: 'cornhole', frames, pick, bags, end: 0, turn: 0, state: 'aim', arc: arc(), bag: null, wait: 1.5, lands: 'grass' });
    }
  }
  // everything where it starts, near or far
  for (const g of groups) step(g, 1e-3);
}

/* --- One frame ----------------------------------------------------------------------------- */

/** Everyone out on the grass, one frame on (groups far from you sleep) */
export function stepLife(dt: number, you: { x: number; z: number }) {
  if (dt <= 0) return;
  for (const g of groups) {
    g.asleep = Math.hypot(g.spot.x - you.x, g.spot.z - you.z) > LIFE_SLEEP;
    if (!g.asleep) step(g, dt);
  }
}

/** One group, a frame on (stepLife steps those near you; the tests, all) */
export function step(g: LifeGroup, dt: number) {
  g.t += dt;
  for (const m of g.mates) m.w.play!.t += dt;
  switch (g.kind) {
    case 'frisbee':
    case 'football':
      stepCatch(g, dt);
      break;
    case 'footbag':
      stepFootbag(g, dt);
      break;
    case 'yoga':
      stepYoga(g, dt);
      break;
    case 'picnic':
    case 'laptops':
      stepSitters(g, dt);
      break;
    case 'cornhole':
      stepCornhole(g, dt);
      break;
  }
}

/** A thing in someone's hand: forward, up and to the right of them (as
    fieldPlay's hands(), without making an array every frame) */
function inHand(o: Thing, w: Person, forward: number, up: number, right: number) {
  const k = w.look.size;
  const fx = Math.sin(w.yaw + w.spin);
  const fz = Math.cos(w.yaw + w.spin);
  o.x = w.x + fx * forward * k - fz * right * k;
  o.y = w.y + up * k;
  o.z = w.z + fz * forward * k + fx * right * k;
}

/** How big each thing is to a hand (m): a frisbee's held by its rim */
const GRIP_R: Record<ThingKind, number> = { disc: 0.125, football: 0.08, footbag: 0.03, bag: 0.07, book: 0.1, laptop: 0.15 };

/** Caught or picked up just now: from where it was taken, brought to where
    it's carried over a moment (not leapt there) */
const brought = new WeakMap<Thing, { x: number; y: number; z: number; t: number }>();
const BRING = 0.45;
function takenAt(o: Thing) {
  brought.set(o, { x: o.x, y: o.y, z: o.z, t: 0 });
}
/** The thing where it's carried (set already), eased from where it was taken; then the hand on it */
function carried(o: Thing, w: Person, dt: number, hand: 1 | -1 = -1) {
  const b = brought.get(o);
  if (b) {
    b.t += dt;
    const k = ease(b.t / BRING);
    o.x = b.x + (o.x - b.x) * k;
    o.y = b.y + (o.y - b.y) * k;
    o.z = b.z + (o.z - b.z) * k;
    if (b.t >= BRING) brought.delete(o);
  }
  touch(w, 'hold', o.x, o.y, o.z, GRIP_R[o.kind], hand);
}
/** Reaching down for a thing on the grass, as a bend gets there (LIFE_T.grab) */
function reachDown(o: Thing, w: Person) {
  const p = w.play!;
  if (p.move === 'pickup' && p.t < LIFE_T.grab + 0.05) touch(w, 'hold', o.x, o.y, o.z, GRIP_R[o.kind], -1, strikeWeight(p.t - LIFE_T.grab, 0.3));
}

/** How long each move that's over in a moment takes: after that, back to
    standing about */
const LASTS: Partial<Record<Move, number>> = { throwDisc: 1.05, spiral: 1.1, pickup: LIFE_T.picked, footbagL: 0.6, footbagR: 0.6, bagToss: 1.3, cheer: 1.2 };
function settle(w: Person) {
  const p = w.play!;
  const end = LASTS[p.move];
  if (end !== undefined && p.t > end) setMove(w, 'none');
}
/** Start a move over, even if it's the one they're doing */
function restart(w: Person, move: Move) {
  w.play!.move = move;
  w.play!.t = 0;
}
const ease = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};

/** The nearest of a group who's free, or null */
function nearest(g: Base, x: number, z: number, prefer: Mate | null): Mate | null {
  if (prefer && free(prefer.w)) return prefer;
  let best: Mate | null = null;
  let bd = Infinity;
  for (const m of g.mates) {
    const d = Math.hypot(m.sx - x, m.sz - z);
    if (free(m.w) && d < bd) {
      bd = d;
      best = m;
    }
  }
  return best;
}

/** Someone else in the group (free), at random; or null */
function other(g: Base, not: Mate): Mate | null {
  const n = g.mates.length;
  const k0 = Math.floor(Math.random() * n);
  for (let i = 0; i < n; i++) {
    const m = g.mates[(k0 + i) % n];
    if (m !== not && free(m.w)) return m;
  }
  return null;
}

/** Let it fall from where it is to the grass ahead, a metre or two on */
function fallFrom(a: Arc, o: Thing, r: number, k: number, on: number) {
  speedAt(a, Math.min(1, k), vel);
  const h = Math.hypot(vel.x, vel.z) || 1;
  const x1 = o.x + (vel.x / h) * on;
  const z1 = o.z + (vel.z / h) * on;
  const y1 = groundAt(x1, z1) + r;
  const T = Math.max(0.2, Math.sqrt((2 * Math.max(0.05, o.y - y1)) / GRAVITY));
  aim(a, o.x, o.y, o.z, x1, y1, z1, 0.15, T);
}

/* frisbee and football */

function stepCatch(g: Catch, dt: number) {
  const o = g.thing;
  const disc = g.kind === 'frisbee';
  const r = disc ? 0.015 : 0.085;
  const throwMove: Move = disc ? 'throwDisc' : 'spiral';
  const release = disc ? LIFE_T.disc : LIFE_T.spiral;

  // the one with it knocked about: it's dropped at their feet
  if (g.holder && !free(g.holder.w) && (g.state === 'hold' || g.state === 'throw' || g.state === 'fetch')) {
    if (g.state !== 'fetch') {
      aim(g.arc, o.x, o.y, o.z, o.x + rand(-0.4, 0.4), groundAt(o.x, o.z) + r, o.z + rand(-0.4, 0.4), 0.1, 0.35);
      g.state = 'fall';
    }
    g.holder = null;
  }

  for (const m of g.mates) {
    if (m === g.holder || (m === g.to && g.state === 'fly')) continue;
    // the rest drift back to their places, watching it
    goHome(m, 1.6, o.x, o.z);
    settle(m.w);
    if (m.w.play!.move === 'catch') setMove(m.w, 'none');
  }

  switch (g.state) {
    case 'hold': {
      const m = g.holder!;
      const w = m.w;
      g.wait -= dt;
      if (!near(m, m.hx, m.hz, 1.8)) {
        // walk back to their place before throwing on
        goHome(m, 2.2, g.spot.x, g.spot.z);
        g.wait = Math.max(g.wait, 0.4);
      } else goTo(m, m.sx, m.sz, 0, w.home[2]);
      settle(w);
      if (w.play!.move === 'catch' && w.play!.t > 0.5) setMove(w, 'none');
      g.to ??= other(g, m);
      if (g.to) m.w.play!.face = yawTo(m.sx, m.sz, g.to.sx, g.to.sz);
      // in the throwing hand, at their side
      inHand(o, w, 0.06, 0.8, 0.27);
      carried(o, w, dt);
      o.pitch = 0;
      o.roll = 0;
      if (g.wait <= 0 && g.to && free(w) && w.play!.pace < 0.3) {
        setMove(w, throwMove);
        g.state = 'throw';
      }
      break;
    }
    case 'throw': {
      const m = g.holder!;
      const w = m.w;
      const p = w.play!;
      goTo(m, m.sx, m.sz, 0, g.to ? yawTo(m.sx, m.sz, g.to.sx, g.to.sz) : p.face);
      // drawn back (across to the left hip, or up by the ear), then away:
      // carried through in the hand to where it's let go
      const drawT = disc ? 0.28 : 0.36;
      const k = ease(p.t / drawT);
      const out = ease((p.t - drawT) / (release - drawT));
      if (disc) inHand(o, w, 0.06 + 0.18 * k + (0.37 - 0.24) * out, 0.8 + 0.2 * k + (1.15 - 1.0) * out, 0.27 - 0.44 * k + (0.55 + 0.17) * out);
      else inHand(o, w, 0.06 - 0.21 * k + (0.42 + 0.15) * out, 0.8 + 0.88 * k + (1.8 - 1.68) * out, 0.27 + 0.03 * k + (0.25 - 0.3) * out);
      touch(w, 'hold', o.x, o.y, o.z, GRIP_R[o.kind], -1);
      const to = g.to;
      if (!to || !free(to.w)) {
        // nobody to throw to after all
        g.to = null;
        g.state = 'hold';
        g.wait = 1;
        break;
      }
      if (p.t >= release) {
        // to where they'll catch it: about where they are, give or take a
        // run of a couple of metres
        const [cx, cz] = inside(g.spot, to.hx + rand(-2.2, 2.2), to.hz + rand(-2.2, 2.2), 1.2);
        const d0 = Math.hypot(cx - m.sx, cz - m.sz) || 1;
        const fx = (m.sx - cx) / d0;
        const fz = (m.sz - cz) / d0;
        const hy = to.w.y + 1.1 * to.w.look.size;
        inHand(o, w, disc ? 0.37 : 0.42, disc ? 1.15 : 1.8, disc ? 0.55 : 0.25);
        const tx = cx + fx * 0.42;
        const tz = cz + fz * 0.42;
        const d = Math.hypot(tx - o.x, tz - o.z);
        if (disc) {
          // a gentle floating throw, hooking off to one side
          g.spin = Math.random() < 0.5 ? 1 : -1;
          aim(g.arc, o.x, o.y, o.z, tx, hy, tz, rand(0.5, 1.3), d / rand(9, 11.5) + 0.25, g.spin * rand(0.5, 1.6));
        } else {
          // a spiral, falling like a ball
          const T = d / rand(10, 12.5) + 0.1;
          aim(g.arc, o.x, o.y, o.z, tx, hy, tz, (GRAVITY * T * T) / 8, T);
        }
        g.drop = Math.random() < (disc ? 0.12 : 0.15);
        g.state = 'fly';
        g.tally.throws++;
        g.holder = null;
        goTo(to, cx, cz, 0, yawTo(cx, cz, m.sx, m.sz));
        to.w.play!.speed = Math.max(1.6, Math.min(5.5, Math.hypot(cx - to.sx, cz - to.sz) / Math.max(0.3, g.arc.T - 0.35)));
        sfx('throw', o.x, o.y, o.z, 0.25);
      }
      break;
    }
    case 'fly': {
      const a = g.arc;
      a.t += dt;
      const k = Math.min(1, a.t / a.T);
      along(a, k, o);
      speedAt(a, k, vel);
      const to = g.to!;
      if (disc) {
        o.yaw += dt * 22;
        // banked into its hook
        const h = Math.hypot(vel.x, vel.z) || 1;
        const bank = 0.28 * g.spin * (1 - 1.6 * k);
        tilt(o, (vel.z / h) * bank, (-vel.x / h) * bank);
      } else {
        o.yaw = Math.atan2(vel.x, vel.z);
        o.pitch = -Math.atan2(vel.y, Math.hypot(vel.x, vel.z));
        o.roll += dt * 28;
      }
      // the catcher keeps their eyes on it, hands out as it comes, closing on it
      to.w.play!.face = yawTo(to.sx, to.sz, o.x, o.z);
      if (a.T - a.t < 0.45 && free(to.w)) setMove(to.w, 'catch');
      else if (to.w.play!.move !== 'catch') setMove(to.w, 'none');
      if (a.T - a.t < 0.6 && !g.drop) touch(to.w, 'catch', o.x, o.y, o.z, GRIP_R[o.kind], 0, strikeWeight(-(a.T - a.t), 0.5));
      if (k >= 1) {
        // (caught only by someone who's got there: in arm's reach of it)
        const there = free(to.w) && Math.hypot(o.x - to.sx, o.z - to.sz) < 0.85 * to.w.look.size;
        if (g.drop || !there) {
          // off the fingers: it drops a step or two on
          g.tally.drops++;
          fallFrom(a, o, r, 1, rand(0.8, 2.2));
          g.state = 'fall';
          sfx('catch', o.x, o.y, o.z, 0.35);
        } else {
          g.tally.catches++;
          sfx('catch', o.x, o.y, o.z, disc ? 0.8 : 1);
          takenAt(o);
          g.holder = to;
          g.to = null;
          g.state = 'hold';
          g.wait = rand(0.6, 1.6);
        }
      }
      break;
    }
    case 'fall': {
      const a = g.arc;
      a.t += dt;
      const k = Math.min(1, a.t / a.T);
      along(a, k, o);
      if (!disc) o.roll += dt * 9;
      if (k >= 1) {
        sfx('turf', o.x, o.y, o.z, disc ? 0.2 : 0.4);
        o.pitch = 0;
        o.roll = disc ? 0 : Math.PI / 2;
        g.state = 'fetch';
        g.holder = null;
      }
      break;
    }
    case 'fetch': {
      // whoever was to catch it (or whoever's nearest) jogs over and picks it up
      if (!g.holder || !free(g.holder.w)) g.holder = nearest(g, o.x, o.z, g.to);
      g.to = null;
      const m = g.holder;
      if (!m) break;
      const w = m.w;
      const p = w.play!;
      const d = Math.hypot(o.x - m.sx, o.z - m.sz) || 1;
      const sx = o.x - ((o.x - m.sx) / d) * 0.42;
      const sz = o.z - ((o.z - m.sz) / d) * 0.42;
      goTo(m, sx, sz, 2.8, yawTo(m.sx, m.sz, o.x, o.z));
      if (p.move !== 'pickup' && near(m, sx, sz, 0.12) && p.pace < 0.5) setMove(w, 'pickup');
      reachDown(o, w);
      if (p.move === 'pickup' && p.t >= LIFE_T.grab) {
        g.state = 'hold';
        g.wait = rand(0.5, 1.2);
        takenAt(o);
      }
      break;
    }
  }
  for (const m of g.mates) walk(m, dt);
}

/* footbag */


/** Up off one foot to (or toward) where `to` will meet it */
function kickTo(g: Footbag, to: Mate, self: boolean) {
  const o = g.thing;
  const s = g.spot;
  // where they'll take it: in front of them, toward the middle, give or take
  const fx = s.x - to.hx;
  const fz = s.z - to.hz;
  const f = Math.hypot(fx, fz) || 1;
  const x1 = to.hx + (fx / f) * 0.3 + rand(-0.3, 0.3);
  const z1 = to.hz + (fz / f) * 0.3 + rand(-0.3, 0.3);
  const y1 = groundAt(x1, z1) + 0.35 * to.w.look.size;
  lob(g.arc, o.x, o.y, o.z, x1, y1, z1, self ? rand(0.7, 1.1) : rand(1.2, 1.9));
  g.to = to;
  g.cued = false;
  g.miss = Math.random() < 0.12;
  g.right = Math.random() < 0.6;
  g.state = 'fly';
  // they step in under it
  goTo(to, x1 - (fx / f) * 0.15, z1 - (fz / f) * 0.15, 1.8, yawTo(to.hx, to.hz, s.x, s.z));
}

function stepFootbag(g: Footbag, dt: number) {
  const o = g.thing;
  const s = g.spot;
  for (const m of g.mates) {
    const p = m.w.play!;
    settle(m.w);
    if (m !== g.to && m !== g.holder) goTo(m, m.hx, m.hz, 1.4, yawTo(m.hx, m.hz, s.x, s.z));
    void p;
  }
  if (g.holder && !free(g.holder.w) && g.state === 'hold') {
    fallFrom(g.arc, o, 0.03, 1, 0.2);
    g.state = 'fall';
    g.holder = null;
  }
  switch (g.state) {
    case 'fly': {
      const a = g.arc;
      a.t += dt;
      const k = Math.min(1, a.t / a.T);
      along(a, k, o);
      o.yaw += dt * 5;
      o.roll += dt * 7;
      const to = g.to;
      const p = to.w.play!;
      p.face = yawTo(to.sx, to.sz, s.x, s.z);
      const move: Move = g.right ? 'footbagR' : 'footbagL';
      if (a.T - a.t <= LIFE_T.footbag && free(to.w) && !g.cued) {
        restart(to.w, move);
        g.cued = true;
      }
      // the foot up under it as it comes down onto it
      if (g.cued && !g.miss) touch(to.w, 'foot', o.x, o.y, o.z, GRIP_R.footbag, g.right ? -1 : 1, strikeWeight(-(a.T - a.t), LIFE_T.footbag + 0.05));
      if (k >= 1) {
        if (g.miss || !free(to.w)) {
          g.tally.drops++;
          fallFrom(a, o, 0.03, 1, rand(0.2, 0.7));
          g.state = 'fall';
          break;
        }
        // kicked up again: to themselves now and then, or on round the circle
        g.tally.kicks++;
        // (off the foot, where it's met it: contact.ts puts the foot there)
        sfx('kick', o.x, o.y, o.z, 0.15);
        const self = Math.random() < 0.35;
        const next = self ? to : other(g, to);
        g.from = to;
        kickTo(g, next ?? to, self || !next);
      }
      break;
    }
    case 'fall': {
      const a = g.arc;
      a.t += dt;
      along(a, Math.min(1, a.t / a.T), o);
      if (a.t >= a.T) {
        sfx('turf', o.x, o.y, o.z, 0.1);
        g.state = 'fetch';
        g.holder = null;
      }
      break;
    }
    case 'fetch': {
      if (!g.holder || !free(g.holder.w)) g.holder = nearest(g, o.x, o.z, null);
      const m = g.holder;
      if (!m) break;
      const p = m.w.play!;
      const d = Math.hypot(o.x - m.sx, o.z - m.sz) || 1;
      const sx = o.x - ((o.x - m.sx) / d) * 0.4;
      const sz = o.z - ((o.z - m.sz) / d) * 0.4;
      goTo(m, sx, sz, 1.8, yawTo(m.sx, m.sz, o.x, o.z));
      if (p.move !== 'pickup' && near(m, sx, sz, 0.12) && p.pace < 0.5) setMove(m.w, 'pickup');
      reachDown(o, m.w);
      if (p.move === 'pickup' && p.t >= LIFE_T.grab) {
        g.state = 'hold';
        g.wait = rand(0.8, 1.4);
        takenAt(o);
      }
      break;
    }
    case 'hold': {
      // back to their place, and a little toss up to someone to start again
      const m = g.holder!;
      goTo(m, m.hx, m.hz, 1.4, yawTo(m.hx, m.hz, s.x, s.z));
      inHand(o, m.w, 0.3, 0.95, 0.15);
      carried(o, m.w, dt);
      g.wait -= dt;
      if (g.wait <= 0 && near(m, m.hx, m.hz, 0.3) && free(m.w)) {
        const to = other(g, m);
        if (to) {
          g.from = m;
          g.holder = null;
          kickTo(g, to, false);
          sfx('throw', o.x, o.y, o.z, 0.1);
        }
      }
      break;
    }
  }
  for (const m of g.mates) walk(m, dt);
}

/* yoga */

/** The class works through these together, each held YOGA_HOLD seconds */
const POSES: Move[] = ['yogaUp', 'yogaFold', 'yogaWarrior', 'yogaTree', 'yogaSeat'];

function stepYoga(g: Yoga, dt: number) {
  const pose = Math.floor(g.t / YOGA_HOLD);
  if (pose !== g.pose) {
    if (g.pose >= 0) g.tally.poses++;
    g.pose = pose;
  }
  for (const m of g.mates) {
    const w = m.w;
    const p = w.play!;
    const c = Math.max(0, g.t - m.lag);
    const i = Math.floor(c / YOGA_HOLD);
    const t = c - i * YOGA_HOLD;
    const move = POSES[i % POSES.length];
    if (!free(w)) {
      // knocked about: out of the pose, back on the mat at the next one
      m.on = false;
      if (w.kind === 'sit') w.kind = 'stand';
      setMove(w, 'none');
      p.pace = 0;
      continue;
    }
    goTo(m, m.hx, m.hz, 1.3, m.face);
    if (!m.on) {
      if (near(m, m.hx, m.hz, 0.05) && t < 0.4) m.on = true;
      else {
        setMove(w, 'none');
        walk(m, dt);
        continue;
      }
    }
    setMove(w, move);
    p.t = t;
    w.kind = move === 'yogaSeat' ? 'sit' : 'stand';
    walk(m, dt);
  }
}

/* sat on the grass */

function stepSitters(g: Sitters, dt: number) {
  for (const m of g.mates) seated(m, dt);
  for (const b of g.books) {
    const w = b.m.w;
    const o = b.th;
    const up = w.kind === 'sit' && free(w) && w.play!.move === 'read' && w.play!.t > LIFE_T.sitDown;
    if (up) {
      // open on their knees
      inHand(o, w, 0.52, 0.57, 0);
      o.yaw = w.yaw + w.spin;
      o.pitch = -0.95;
      o.roll = 0;
      const page = Math.floor(w.play!.t / PAGE_EVERY);
      if (page !== b.page) {
        b.page = page;
        g.tally.pages++;
      }
    } else if (o.pitch !== 0) {
      // put down on the blanket beside them
      o.x = b.m.hx + Math.cos(b.m.face) * 0.45;
      o.z = b.m.hz - Math.sin(b.m.face) * 0.45;
      o.y = groundAt(o.x, o.z) + 0.03;
      o.pitch = 0;
    }
  }
  for (const l of g.laptops) {
    const w = l.m.w;
    const o = l.th;
    const k = w.kind === 'sit' && free(w) ? Math.min(1, w.play!.t / LIFE_T.sitDown) : 0;
    const f = l.m.face;
    // on their lap once they're sat, else on the grass where it was
    const fwd = 0.55 * w.look.size;
    o.x = l.m.hx + Math.sin(f) * fwd;
    o.z = l.m.hz + Math.cos(f) * fwd;
    o.y = groundAt(o.x, o.z) + 0.22 * w.look.size * k * k;
    o.yaw = f;
    o.pitch = 0;
    o.roll = 0;
  }
}

/* cornhole */

/** The bags not yet thrown, in a pile at their thrower's feet (beside them,
    away from the board) */
const piles = [0, 0, 0, 0];
function stackBags(g: Cornhole) {
  piles.fill(0);
  for (const bag of g.bags) {
    if (bag.at !== 'stack') continue;
    const f = g.frames[bag.owner >> 1];
    const c = (bag.owner & 1 ? 1 : -1) * 1.35;
    const o = bag.th;
    o.x = f.x - f.dx * 0.3 - f.dz * c;
    o.z = f.z - f.dz * 0.3 + f.dx * c;
    o.y = f.y + 0.02 + 0.036 * piles[bag.owner]++;
    o.yaw = Math.atan2(f.dx, f.dz) + 0.3 * Math.sin(piles[bag.owner] * 2.1 + bag.owner);
    o.pitch = o.roll = 0;
  }
}

/** A cornhole bag in the throwing hand, `t` seconds into the toss: the arm
    hangs, swings back, then through (the angle as fieldPlay's bagToss) */
function swingHand(o: Thing, w: Person, t: number) {
  const a = 0.04 + 0.86 * ease(t / 0.35) - 2.1 * ease((t - 0.35) / 0.2);
  inHand(o, w, -0.6 * Math.sin(a), 1.42 - 0.6 * Math.cos(a), 0.2);
}

/** The thrower for this turn: their end's two take it in turns, team 0 first */
const thrower = (g: Cornhole) => g.end * 2 + (g.turn % 2);

function stepCornhole(g: Cornhole, dt: number) {
  const s = g.spot;
  const far = (1 - g.end) as 0 | 1;
  const target = g.frames[far];
  for (const m of g.mates) settle(m.w);
  if (g.state !== 'gather' && g.state !== 'back') for (const m of g.mates) goTo(m, m.hx, m.hz, 1.6, m.face);
  const i = thrower(g);
  const m = g.mates[i];
  const w = m.w;
  switch (g.state) {
    case 'aim': {
      // the next bag from their pile, into the throwing hand; a look, and toss
      g.wait -= dt;
      if (!free(w)) {
        if (g.bag) g.bag.at = 'stack';
        g.bag = null;
        stackBags(g);
        g.wait = Math.max(g.wait, 1);
        break;
      }
      if (!g.bag) {
        for (const b of g.bags) if (!g.bag && b.at === 'stack' && b.owner === i) g.bag = b;
        if (!g.bag) {
          g.turn++;
          if (g.turn >= 8) g.state = 'settle';
          break;
        }
        g.bag.at = 'hand';
        stackBags(g);
      }
      swingHand(g.bag.th, w, 0);
      touch(w, 'hold', g.bag.th.x, g.bag.th.y, g.bag.th.z, GRIP_R.bag, -1);
      if (g.wait <= 0 && near(m, m.hx, m.hz, 0.2)) {
        setMove(w, 'bagToss');
        g.state = 'toss';
      }
      break;
    }
    case 'toss': {
      const bag = g.bag!;
      const p = w.play!;
      // the pendulum: back, then through and up (as fieldPlay poses it)
      swingHand(bag.th, w, Math.min(p.t, LIFE_T.toss));
      touch(w, 'hold', bag.th.x, bag.th.y, bag.th.z, GRIP_R.bag, -1);
      if (!free(w)) {
        bag.at = 'stack';
        g.bag = null;
        stackBags(g);
        g.state = 'aim';
        g.wait = 1.5;
        break;
      }
      if (p.t >= LIFE_T.toss) {
        // where it'll come down
        const r = Math.random();
        let a: number;
        let c: number;
        if (r < 0.06) {
          g.lands = 'hole';
          a = CORNHOLE.holeAt;
          c = 0;
        } else if (r < 0.6) {
          g.lands = 'board';
          a = rand(-0.5, 0.32);
          c = rand(-0.22, 0.22);
        } else {
          g.lands = 'grass';
          const q = Math.random();
          if (q < 0.6) {
            a = rand(-2.3, -0.8);
            c = rand(-0.8, 0.8);
          } else if (q < 0.8) {
            a = rand(0.75, 1.6);
            c = rand(-0.6, 0.6);
          } else {
            a = rand(-0.6, 0.6);
            c = (Math.random() < 0.5 ? -1 : 1) * rand(0.45, 1.0);
          }
        }
        const [x1, z1] = onBoard(s, far, a, c);
        const y1 = target.y + (g.lands === 'grass' ? 0.02 : boardTop(a));
        lob(g.arc, bag.th.x, bag.th.y, bag.th.z, x1, y1, z1, rand(1.6, 2.2));
        bag.at = 'air';
        bag.board = far;
        bag.a = a;
        bag.b = c;
        g.state = 'fly';
        g.tally.throws++;
      }
      break;
    }
    case 'fly': {
      const bag = g.bag!;
      const a = g.arc;
      a.t += dt;
      const k = Math.min(1, a.t / a.T);
      along(a, k, bag.th);
      bag.th.yaw += dt * 4;
      bag.th.roll = 0.35 * Math.sin(a.t * 6);
      bag.th.pitch = 0.2 * Math.cos(a.t * 5);
      if (k >= 1) {
        const o = bag.th;
        if (g.lands === 'grass') {
          sfx('turf', o.x, o.y, o.z, 0.3);
          bag.at = 'down';
          o.pitch = o.roll = 0;
          next(g);
        } else if (g.lands === 'hole') {
          sink(g, bag);
        } else {
          sfx('bounce', o.x, o.y, o.z, 0.45);
          g.tally.boards++;
          bag.at = 'slide';
          bag.s = rand(0, 0.48);
          g.arc.t = 0;
          g.state = 'slide';
        }
      }
      break;
    }
    case 'slide': {
      // up the board a little, and maybe over the hole and in
      const bag = g.bag!;
      g.arc.t += dt;
      const k = Math.min(1, g.arc.t / 0.45);
      const a = bag.a + bag.s * (1 - (1 - k) * (1 - k));
      if (a >= CORNHOLE.holeAt && Math.abs(bag.b) < CORNHOLE.hole + 0.04) {
        sink(g, bag);
        break;
      }
      placeOnBoard(g, bag, a);
      if (k >= 1) {
        bag.a = a;
        bag.at = 'down';
        next(g);
      }
      break;
    }
    case 'settle':
      g.wait -= dt;
      if (g.wait <= 0) {
        g.state = 'gather';
        g.t = 0;
      }
      break;
    case 'gather': {
      // the far end walk up to their board and pick everything up
      let there = 0;
      for (let team = 0; team < 2; team++) {
        const mm = g.mates[far * 2 + team];
        const [x, z] = g.pick[far][team];
        goTo(mm, x, z, 1.6, yawTo(x, z, target.x, target.z));
        const p = mm.w.play!;
        if (near(mm, x, z, 0.1) && p.pace < 0.4 && free(mm.w)) {
          if (p.move !== 'pickup') setMove(mm.w, 'pickup');
          if (p.t >= LIFE_T.grab) there++;
        }
      }
      if (there === 2 || (g.t > 12 && there > 0)) {
        for (const bag of g.bags) {
          bag.at = 'stack';
          bag.owner = far * 2 + bag.team;
        }
        stackBags(g);
        g.state = 'back';
        g.t = 0;
      }
      break;
    }
    case 'back': {
      // back beside their board, and the far end throw back the other way
      let home = 0;
      for (const mm of g.mates) {
        goTo(mm, mm.hx, mm.hz, 1.6, mm.face);
        if (near(mm, mm.hx, mm.hz, 0.1)) home++;
      }
      if (home === 4 || g.t > 10) {
        g.end = far;
        g.turn = 0;
        g.state = 'aim';
        g.wait = 1.2;
      }
      break;
    }
  }
  for (const mm of g.mates) walk(mm, dt);
}

/** A bag lying on the board, `a` metres up its slope */
function placeOnBoard(g: Cornhole, bag: Bag, a: number) {
  const f = g.frames[bag.board];
  const o = bag.th;
  o.x = f.x + f.dx * a - f.dz * bag.b;
  o.z = f.z + f.dz * a + f.dx * bag.b;
  o.y = f.y + boardTop(a);
  const s = Math.tan(SLOPE);
  tilt(o, -f.dx * s, -f.dz * s);
}

/** In the hole: down through the board onto the grass under it */
function sink(g: Cornhole, bag: Bag) {
  const o = bag.th;
  const [x, z] = onBoard(g.spot, bag.board, CORNHOLE.holeAt, 0);
  o.x = x;
  o.z = z;
  o.y = groundAt(x, z) + 0.02;
  o.pitch = o.roll = 0;
  bag.at = 'down';
  g.tally.holes++;
  sfx('turf', x, o.y + 0.25, z, 0.2);
  sfx('cheer', x, o.y + 1, z, 0.3);
  const w = g.mates[thrower(g)].w;
  if (free(w)) setMove(w, 'cheer');
  next(g);
}

/** On to the next throw (or, all eight thrown, to fetching them) */
function next(g: Cornhole) {
  g.bag = null;
  g.turn++;
  g.state = g.turn >= 8 ? 'settle' : 'aim';
  g.wait = g.turn >= 8 ? 1.5 : rand(0.8, 1.6);
}

/* --- The props that stay put (CampusLifeScene.tsx) --------------------------------------------- */

export type FixtureKind = 'board' | 'blanket' | 'mat' | 'basket' | 'can';
/** Something set down on the grass: where, which way (crowd yaw), its colour */
export type Fixture = { kind: FixtureKind; x: number; y: number; z: number; yaw: number; colour: string };

let fixtures: Fixture[] | null = null;
const CANS = ['#d6342b', '#e8e4d8', '#2d6fb3', '#3e9a4f', '#f0b429'];

/** The boards, the blankets (and what's on them) and the mats, worked out once */
export function lifeFixtures(): Fixture[] {
  if (fixtures) return fixtures;
  const out: Fixture[] = [];
  const yawU = (s: LifeSpot) => Math.atan2(s.ux, s.uz);
  lifeSpots().forEach((s, i) => {
    const at = (u: number, v: number, kind: FixtureKind, yaw: number, colour: string) => {
      const [x, z] = pitchWorld(s, u, v);
      out.push({ kind, x, y: groundAt(x, z), z, yaw, colour });
    };
    if (s.kind === 'cornhole') {
      for (const b of [0, 1] as const) {
        const f = boardFrame(s, b);
        out.push({ kind: 'board', x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.dx, f.dz), colour: '#ffffff' });
      }
    } else if (s.kind === 'picnic') {
      at(0, 0, 'blanket', yawU(s), ['#c4343c', '#3f6fb0', '#3f8f5a'][i % 3]);
      at(s.n >= 3 ? 0.75 : -0.15, s.n >= 3 ? 0.45 : -0.55, 'basket', yawU(s) + 0.3, '#ffffff');
      for (const [u, v] of [
        [0.2, -0.15],
        [0.35, 0.05],
        [-0.25, 0.25],
      ])
        at(u, v, 'can', 0, CANS[Math.floor(Math.random() * CANS.length)]);
    } else if (s.kind === 'yoga') {
      for (let k = 0; k < s.n; k++) at((k - (s.n - 1) / 2) * 1.45, 0, 'mat', yawU(s) + Math.PI / 2, MATS[(k + i) % MATS.length]);
    }
  });
  fixtures = out;
  return out;
}

/** Something lying on the grass, or low over it: its middle, which way its
    length goes (crowd yaw), and half its width and length */
export type Flat = { x: number; z: number; yaw: number; wide: number; long: number };

const FLAT: Partial<Record<FixtureKind, [number, number]>> = {
  board: [CORNHOLE.wid / 2, CORNHOLE.len / 2],
  blanket: [0.9, 1.1],
  mat: [0.305, 0.9],
  basket: [0.22, 0.15],
};

/** What holds the grass down (materials.ts createGrass): the blades came up
    through the blankets and the mats, and through the spikeball net */
export function grassHeldDown(): Flat[] {
  const out: Flat[] = [];
  for (const f of lifeFixtures()) {
    const half = FLAT[f.kind];
    if (half) out.push({ x: f.x, z: f.z, yaw: f.yaw, wide: half[0], long: half[1] });
  }
  // (a guitarist's case, its lid up behind it)
  for (const b of buskSpots()) {
    if (b.kind !== 'guitar') continue;
    const [x, z] = caseAt(b);
    out.push({ x, z, yaw: b.yaw, wide: 0.53, long: 0.3 });
  }
  const net = lawnCourts().spike;
  if (net) out.push({ x: net.x, z: net.z, yaw: 0, wide: SPIKE.rim * 0.85, long: SPIKE.rim * 0.85 });
  return out;
}
