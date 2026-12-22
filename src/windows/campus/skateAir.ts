/* skateAir — the big things a skater does with a bit of air under them.

   A hand to the board (hold F, or the ollie button over a ramp): an indy, or
   with a direction pressed, a nosegrab, a tailgrab, a method or a stalefish.
   Off the board altogether (hold T): a Christ air, stood on nothing with
   your arms out and the board in one hand; or with a direction, a superman,
   a rocket air or an airwalk. And over, board and all (Z back, X forward):
   a flip, or two or three of them if there's the height, each with whatever
   else you can fit in.

   The holds let go by themselves in time to put the board back under your
   feet; a flip there isn't the time for isn't begun; but one you've
   begun, and don't get round, is a bail.

   skate.ts keeps all this in its state and steps it, and scores it with
   the rest of the line; skatePose.ts draws it. */

import type { RideInput, RideState } from './drive';
import type { Done, SkateState } from './skate';

/** The grabs, and which hand's on the board: the lead one or the back one */
export const GRABS = {
  indy: { name: 'Indy', lead: false },
  nose: { name: 'Nosegrab', lead: true },
  tail: { name: 'Tailgrab', lead: false },
  method: { name: 'Method', lead: true },
  stale: { name: 'Stalefish', lead: false },
} as const;
export type GrabKind = keyof typeof GRABS;

/** The ones that take you off the board: what each is worth, and a second
    more of it; how far the whole of you comes upright for it, whatever the
    board was up against (0…1); and whether your chest comes round to face
    the way you're going */
export const BIGS = {
  christ: { name: 'Christ air', points: 900, more: 1500, upright: 0.9, chest: 1 },
  superman: { name: 'Superman', points: 1000, more: 1500, upright: 0.9, chest: 1 },
  airwalk: { name: 'Airwalk', points: 800, more: 1200, upright: 0.8, chest: 0 },
  rocket: { name: 'Rocket air', points: 700, more: 1200, upright: 0.35, chest: 0 },
} as const;
export type BigKind = keyof typeof BIGS;

export const FLIP_POINTS = { back: 1200, front: 1400 };
/** Turned over once backwards and one and a half times round: it has a name */
const MCTWIST: Done = { name: 'McTwist', points: 3000 };

/** How much higher you pop for one of these than for an ollie (× the
    speed off the ground): off the flat, there'd not be the time otherwise */
export const HIGH_POP = 1.36;
/** Seconds from the board to off it, and back; and the time left before the
    ground at which it lets go whatever you're holding */
const BIG_IN = 0.21;
const BIG_BACK = 0.19;
const BIG_LEFT = 0.23;
/** …and how fast that turns round, changed your mind halfway: per second, per second */
const BIG_TURN = 130;
/** The least time in the air worth starting one for */
const BIG_LEAST = 0.42;
/** A hand's on the board from this long after take-off, till this long before landing */
const GRAB_AFTER = 0.1;
const GRAB_LEFT = 0.2;
/** …and seconds getting there, and back */
const HAND_IN = 0.17;
const HAND_BACK = 0.19;
/** Held this long it's called */
const GRAB_CALLED = 0.18;
const BIG_CALLED = 0.12;
/** A direction pressed this soon after the button still says which one it is… */
const PICK = 0.05;
/** …and this soon, that you'd meant another: back the way you came, and out
    again into that one (it'd be a jump to go straight across) */
const BIG_CHANGE = 0.25;
const GRAB_CHANGE = GRAB_CALLED;
/** How long a flip takes given all the time in the world, seconds; the
    fastest you go round, rad/s; and how long before the ground it's done */
const FLIP_TIME = 0.74;
const FLIP_RATE = 17;
const FLIP_CLEAR = 0.09;
/** How far short of round a flip can be and still be stood up, radians */
export const FLIP_SLACK = 1;
/** One asked for on the way up a ramp waits this long for the lip */
const ASK_KEPT = 1.2;

export type Air = {
  /** which grab; `sk.grab` is how far the hand's got, and `sk.grabT` for how long */
  grab: GrabKind;
  holding: boolean;
  /** letting go of the one to take another instead */
  other: boolean;
  /** how far the hand's got, evenly (`sk.grab` is that, eased) */
  hand: number;
  /** which of the big ones, whether it's being held, for how long, and how
      far into it you are, 0…1 (the pose eases that), and how fast that's going */
  big: BigKind;
  bigOn: boolean;
  bigT: number;
  bigK: number;
  bigV: number;
  /** turned over: how far, how far it's going (both + backwards), how fast,
      and the seconds it's giving itself */
  over: number;
  goal: number;
  v: number;
  giving: number;
  /** one asked for but not begun, and how much longer that stands */
  ask: 0 | 1 | -1;
  askT: number;
  /** the keys as they were last frame */
  wasFlip: 0 | 1 | -1;
  wasBig: boolean;
  /** go and brake, held since before you crouched for it: they're not a direction */
  goHeld: boolean;
  brakeHeld: boolean;
  /** popped for one of these: higher */
  high: boolean;
};
export const newAir = (): Air => ({
  grab: 'indy', holding: false, other: false, hand: 0, big: 'christ', bigOn: false, bigT: 0, bigK: 0, bigV: 0, over: 0, goal: 0, v: 0, giving: 0,
  ask: 0, askT: 0, wasFlip: 0, wasBig: false, goHeld: false, brakeHeld: false, high: false,
});

const TURN = 2 * Math.PI;
const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** How far off the board you are, eased, 0…1 */
export const offIt = (a: Air) => a.bigK * a.bigK * (3 - 2 * a.bigK);
/** …and how far your chest's come round to face the way you're going */
export const chestOn = (a: Air) => offIt(a) * BIGS[a.big].chest;

/** How tightly you're curled up, going over: in as it starts, out again as
    it comes round, 0…1 */
export function curled(a: Air): number {
  if (a.goal === a.over || !a.goal) return 0;
  const gone = Math.abs(a.over) / TURN;
  const left = Math.abs(a.goal - a.over) / TURN;
  return smooth(0.02, 0.22, gone) * smooth(0.02, 0.3, left);
}

/** A direction pressed since you asked for it (or left the ground), if any */
const way = (a: Air, input: RideInput) => (input.throttle > 0.5 && !a.goHeld ? 'up' : input.brake > 0.5 && !a.brakeHeld ? 'down' : input.steer > 0.4 ? 'left' : input.steer < -0.4 ? 'right' : '');
const GRAB_BY: Record<string, GrabKind> = { '': 'indy', up: 'nose', down: 'tail', left: 'method', right: 'stale' };
const BIG_BY: Record<string, BigKind> = { '': 'christ', up: 'superman', down: 'rocket', left: 'airwalk', right: 'airwalk' };

/** One of these asked for on the ground: newly (it pops you), or not */
export function askedLow(sk: SkateState, input: RideInput): boolean {
  const a = sk.air;
  const flip = input.flip ?? 0;
  if (flip && flip !== a.wasFlip) {
    a.ask = flip;
    a.askT = ASK_KEPT;
  }
  const fresh = (!!flip && flip !== a.wasFlip) || (!!input.big && !a.wasBig);
  a.wasFlip = flip;
  a.wasBig = !!input.big;
  return fresh;
}

/** Round once more, if there's the time for it */
function over(a: Air, dir: 1 | -1, left: number): boolean {
  const still = a.goal - a.over;
  // (already going over the other way)
  if (still * dir < 0 || a.goal * dir < 0) return false;
  const far = Math.abs(still) + TURN;
  if (far / Math.max(0.01, left - FLIP_CLEAR) > FLIP_RATE * 0.93) return false;
  a.goal += dir * TURN;
  a.giving = (far / TURN) * FLIP_TIME;
  return true;
}

export const grabWorth = (t: number) => Math.round((150 + 400 * t) / 10) * 10;
export const bigWorth = (kind: BigKind, t: number) => Math.round((BIGS[kind].points + BIGS[kind].more * t) / 10) * 10;

function letGo(sk: SkateState) {
  const a = sk.air;
  if (a.holding && sk.grabT > GRAB_CALLED) sk.bonus.push({ name: GRABS[a.grab].name, points: grabWorth(sk.grabT) });
  a.holding = false;
  sk.grabT = 0;
}
function putBack(sk: SkateState) {
  const a = sk.air;
  if (a.bigOn && a.bigT > BIG_CALLED) sk.bonus.push({ name: BIGS[a.big].name, points: bigWorth(a.big, a.bigT) });
  a.bigOn = false;
}

/** A frame of it in the air. Whether a hold has your hands (or feet) full:
    no flips of the board, and go and brake are directions, not tricks. */
export function stepAir(r: RideState, input: RideInput, dt: number): boolean {
  const sk = r.skate;
  const a = sk.air;
  const left = sk.landIn;
  if (!(input.throttle > 0.5)) a.goHeld = false;
  if (!(input.brake > 0.5)) a.brakeHeld = false;

  /* over */
  const flip = input.flip ?? 0;
  if (flip && flip !== a.wasFlip) {
    a.ask = flip;
    a.askT = 0.12;
  }
  a.wasFlip = flip;
  a.wasBig = !!input.big;
  if (a.ask && (over(a, a.ask, left) || (a.askT -= dt) <= 0)) a.ask = 0;
  if (a.goal !== a.over) {
    a.giving -= dt;
    const still = a.goal - a.over;
    const want = still / Math.max(0.04, Math.min(a.giving, left - FLIP_CLEAR));
    a.v += (Math.max(-FLIP_RATE, Math.min(FLIP_RATE, want)) - a.v) * Math.min(1, dt * 18);
    if (Math.abs(a.v * dt) >= Math.abs(still) || Math.abs(still) < 0.02) {
      a.over = a.goal;
      a.v = 0;
    } else a.over += a.v * dt;
  }

  /* off the board */
  const free = !sk.trick && sk.wind <= 0;
  if (input.big && !a.bigOn && a.bigK < 0.02 && free && sk.grab < 0.4 && sk.airT > 0.04 && left > BIG_LEAST) {
    a.bigOn = true;
    a.bigT = 0;
    a.big = BIG_BY[way(a, input)];
  }
  if (a.bigOn) {
    a.bigT += dt;
    const to = way(a, input);
    if (to && BIG_BY[to] !== a.big) {
      if (a.bigT < PICK) a.big = BIG_BY[to];
      // (nothing's counted for the one you didn't mean)
      else if (a.bigT < BIG_CHANGE && left > BIG_LEAST + BIG_BACK) a.bigOn = false;
    }
    if (a.bigOn && (!input.big || left < BIG_LEFT)) putBack(sk);
  }
  const pace = a.bigOn ? 1 / BIG_IN : -1 / BIG_BACK;
  a.bigV += Math.max(-BIG_TURN * dt, Math.min(BIG_TURN * dt, pace - a.bigV));
  a.bigK = clamp01(a.bigK + a.bigV * dt);
  if (a.bigK === (a.bigOn ? 1 : 0)) a.bigV = 0;

  /* a hand to it: its own key, or the ollie button once you're over a ramp */
  const hand = !!input.grab || (input.drift && !!sk.board?.lip);
  const can = free && a.bigK < 0.02 && !input.big && sk.airT > GRAB_AFTER && left > GRAB_LEFT;
  if (hand && can && !a.holding && sk.grabT === 0 && !(a.other && a.hand > 0.1)) {
    a.holding = true;
    a.other = false;
    // (the last one's still being let go of: it stays that one)
    if (sk.grab < 0.3) a.grab = GRAB_BY[way(a, input)];
  }
  if (a.holding) {
    sk.grabT += dt;
    const to = way(a, input);
    if (to && GRAB_BY[to] !== a.grab) {
      if (sk.grabT < PICK && sk.grab < 0.3) a.grab = GRAB_BY[to];
      else if (sk.grabT < GRAB_CHANGE && left > GRAB_LEFT + HAND_BACK + 0.1) {
        a.other = true;
        a.holding = false;
        sk.grabT = 0;
      }
    }
    if (a.holding && (!hand || !can)) letGo(sk);
  }
  a.hand = clamp01(a.hand + (a.holding ? dt / HAND_IN : -dt / HAND_BACK));
  sk.grab = smooth(0, 1, a.hand);
  return a.holding || a.bigK > 0.02 || !!input.grab || !!input.big;
}

/** On the ground (or a rail): whatever's left of it runs out */
export function settleAir(sk: SkateState, input: RideInput | null, dt: number) {
  const a = sk.air;
  // (crouched to go up, they're pressed for the trick, as often as not with its own key)
  const go = !!input && input.throttle > 0.5;
  const brake = !!input && input.brake > 0.5;
  a.goHeld = go && (sk.wind <= 0 || a.goHeld);
  a.brakeHeld = brake && (sk.wind <= 0 || a.brakeHeld);
  a.bigK = Math.max(0, a.bigK - dt / BIG_BACK);
  a.bigV = 0;
  a.hand = Math.max(0, a.hand - dt / HAND_BACK);
  sk.grab = smooth(0, 1, a.hand);
  a.over = Math.abs(a.over) < 0.004 ? 0 : a.over * Math.max(0, 1 - dt * 16);
  if (a.ask && (a.askT -= dt) <= 0) a.ask = 0;
}

/** Whether your feet are where they'd need to be to come down on an edge */
export const footloose = (sk: SkateState) => sk.air.bigK > 0.25 || Math.abs(sk.air.goal - sk.air.over) > FLIP_SLACK;

/** Coming down: what was being held is let go and counted. Returns the way
    you've been over (turns, + backwards), or null: not far enough round. */
export function airDown(sk: SkateState): number | null {
  const a = sk.air;
  letGo(sk);
  putBack(sk);
  const short = a.goal - a.over;
  const turns = Math.round(a.goal / TURN);
  a.goal = 0;
  a.v = 0;
  a.high = false;
  a.over = -short;
  return Math.abs(short) > FLIP_SLACK ? null : turns;
}

const TIMES = ['', '', 'Double ', 'Triple ', 'Quadruple '];
/** Going over that many times and round so many half turns, by name */
export function overDone(turns: number, halves: number, spin: (halves: number) => Done): Done[] {
  const n = Math.abs(turns);
  if (turns === 1 && Math.abs(halves) === 3) return [MCTWIST];
  const done: Done[] = [];
  if (n) {
    const name = turns > 0 ? 'Backflip' : 'Frontflip';
    const each = turns > 0 ? FLIP_POINTS.back : FLIP_POINTS.front;
    done.push({ name: `${TIMES[Math.min(n, 4)]}${n > 1 ? name.toLowerCase() : name}`, points: Math.round(each * (n + 0.5 * n * (n - 1))) });
  }
  if (halves) done.push(spin(halves));
  return done;
}

/** What's being held just now */
export function holdNow(sk: SkateState): Done[] {
  const a = sk.air;
  if (a.bigOn && a.bigT > BIG_CALLED) return [{ name: BIGS[a.big].name, points: bigWorth(a.big, a.bigT) }];
  if (a.holding && sk.grabT > GRAB_CALLED) return [{ name: GRABS[a.grab].name, points: grabWorth(sk.grabT) }];
  return [];
}
