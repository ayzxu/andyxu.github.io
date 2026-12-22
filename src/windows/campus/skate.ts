/* skate — the skateboard's tricks. The drift button (Shift or Space) winds
   up and pops an ollie, even stood still. In the air, a tap of go is a
   kickflip, a tap of brake a pop shove-it, the drift button again a
   heelflip (each has a key of its own too, which pops first if you're on
   the ground); two at once make one trick of both (a varial flip, a 360
   flip); and steering spins you and the board round together. Come down
   with the board pointing along the way you're going (or backwards: then
   you ride on switch) and what you did is called and scored, and pays a
   little speed. Do something else within a moment of landing and it's all
   one line, every trick in it multiplying the rest; hold the brake as you
   touch down and you roll it out in a manual, which keeps the line going.
   Come down sideways and you bail, and lose the line and your speed. Run
   into a wall, or the lip of a deck, and the board turns along it.

   With more air under you there's more to do with it: grabs, Christ airs
   and the rest, and going right over (skateAir.ts).

   The skate park's ramps, coping, ledges and rails are parkBoard.ts's; it
   hands what's done on them to the same line (`bonus`, `bank`).

   None of it turns the ride itself (drive.ts still travels along its
   heading): the spin, the flip and the shove are only how it's drawn. */

import { sfx } from './sfx';
import { BAIL_THROW } from './thrown';
import type { RideInput, RideState } from './drive';
import type { ParkBoard } from './parkBoard';
import { HIGH_POP, airDown, askedLow, chestOn, holdNow, newAir, overDone, settleAir, stepAir, type Air } from './skateAir';

/** What each is called, how long it takes, and what it's worth */
export const TRICKS = {
  kickflip: { name: 'Kickflip', T: 0.36, points: 300 },
  heelflip: { name: 'Heelflip', T: 0.36, points: 350 },
  shuvit: { name: 'Pop shove-it', T: 0.34, points: 250 },
  bigspin: { name: '360 shove-it', T: 0.44, points: 500 },
  varialKick: { name: 'Varial kickflip', T: 0.42, points: 600 },
  varialHeel: { name: 'Varial heelflip', T: 0.42, points: 650 },
  treflip: { name: '360 flip', T: 0.46, points: 900 },
  laser: { name: 'Laser flip', T: 0.46, points: 950 },
} as const;
export type TrickKind = keyof typeof TRICKS;
/** The three there's a key for; the rest are two (or three) of them at once */
export type TrickAsk = 'kickflip' | 'heelflip' | 'shuvit';

/** Which way each rolls (1 a kickflip's way, −1 a heelflip's), and how many
    half turns it's shoved round */
const ROLLS: Record<TrickKind, number> = { kickflip: 1, heelflip: -1, shuvit: 0, bigspin: 0, varialKick: 1, varialHeel: -1, treflip: 1, laser: -1 };
const SHOVES: Record<TrickKind, number> = { kickflip: 0, heelflip: 0, shuvit: 1, bigspin: 2, varialKick: 1, varialHeel: 1, treflip: 2, laser: 2 };
const TRICK_OF = (roll: number, shoves: number): TrickKind =>
  (Object.keys(TRICKS) as TrickKind[]).find((k) => ROLLS[k] === roll && SHOVES[k] === shoves)!;
/** A second trick pressed this early in the first (a share of it) is part of it */
const TOGETHER = 0.5;

/** Up off the ground on an ollie, m/s, and what brings a skateboard down
    again, m/s²: two thirds of a second and 0.8 m up, room for a flip and a
    half, or half a turn. (Lighter than drive.ts's own gravity, which is a
    kart's hop: at that, the board was down before a flip could be seen.) */
export const OLLIE = 4.9;
export const SKATE_GRAVITY = 15;
/** …and higher, for something that needs the time (skateAir.ts) */
export const popSpeed = (sk: SkateState) => OLLIE * (sk.air.high ? HIGH_POP : 1);
/** Seconds of crouching between the button and the pop: too short to wait
    for, long enough to see */
export const WIND_UP = 0.07;
/** Rolled off an edge this lately, you can still pop off it */
const LATE_POP = 0.12;
/** Pressed this soon before coming down, it's the next ollie, not a heelflip */
const EARLY_POP = 0.13;
/** How fast you spin in the air, rad/s; how long a spin waits at each half
    turn before going on round (so steering held all through an ollie comes
    down on the half turn, not past it); and what half a turn is worth */
export const SPIN_RATE = 9.5;
const SPIN_CATCH = 0.16;
const SPIN_POINTS = 200;
/** How fast the board squares up, let go of the steering in the air, rad/s */
const SQUARE_RATE = 7;
/** How far off straight (or backwards) a landing may be, radians */
export const SPIN_SLACK = 1.2;
/** How far through a flip must be to come down on it: any less and it
    never happened (the board's back under your feet, no harm done) */
const FLIP_ENOUGH = 0.3;
/** Seconds a landing stays called, and seconds after it the line stays open */
const CALL_TIME = 2.2;
export const CHAIN_TIME = 1.4;
/** How long a manual can be held, seconds; the least speed for one, m/s;
    and what it's worth: to begin, and a metre */
const MANUAL_TIME = 4;
const MANUAL_LEAST = 2;
const MANUAL_POINTS = 100;
const MANUAL_METRE = 25;

export type SkateCall = { text: string; points: number; bail: boolean; t: number };
/** Something done, and what it's worth on its own */
export type Done = { name: string; points: number };

export type SkateState = {
  /** you and the board, turned in the air from the way you're going */
  spin: number;
  /** the board under your feet: rolled about its length, and turned */
  flip: number;
  shuv: number;
  /** seconds a spin still waits at the half turn it's reached */
  caught: number;
  /** the flip or shove going on, how long it's been, how far through it
      was when it began to roll and to turn; and the one to do after it
      (how long ago it was asked for) */
  trick: { kind: TrickKind; t: number; rolled: number; shoved: number } | null;
  next: TrickAsk | null;
  nextT: number;
  /** what's been done since leaving the ground: flips, and the rest (a
      grind, an air off a ramp) */
  combo: TrickKind[];
  bonus: Done[];
  /** the line so far: everything landed without a pause, and the seconds
      left to add to it */
  line: { done: Done[]; points: number; t: number } | null;
  /** the last landing, for the HUD */
  call: SkateCall | null;
  /** which foot's forward: 1 regular, −1 switch */
  stance: 1 | -1;
  /** seconds till the pop, crouched for it (0: not going to) */
  wind: number;
  /** pushing with the back foot; how far through the stroke, 0…1 (planted
      at 0, off the toe at PUSH_OFF, back on the deck from PUSH_ON, and
      off it again for the next at PUSH_STEP); and how
      far into the pushing stance you are, 0 rolling side-on … 1 */
  pushing: boolean;
  push: number;
  kick: number;
  /** pushing backwards: turned to face the tail, the other foot down */
  rev: boolean;
  /** how far your head's turned to look back the way it's rolling, 0…1 */
  back: number;
  /** braked to a stop with the button still down: let it go to push off backwards */
  stopped: boolean;
  /** slowing with the back foot dragging, 0…1; and thrown side-on in a
      powerslide, −1 (to the right) … 1 */
  drag: number;
  slide: number;
  /** seconds off the ground, seconds till it's down again (as near as can
      be told), and whether it was an ollie that left it (the tail's snapped
      down and the nose comes up: popPitch) */
  airT: number;
  landIn: number;
  popped: boolean;
  /** seconds since coming down, and how hard, 0…1: the knees take it */
  landT: number;
  landK: number;
  /** seconds of stumbling left, after a bail */
  stumble: number;
  /** rolling along a wall or the lip of a deck: which side it's on (1
      the left) and how far so far, metres; and how far into the pose, 0…1 */
  grind: { side: 1 | -1; d: number } | null;
  grindK: number;
  /** rolling on the back wheels: how far, for how long; and how far into it, 0…1 */
  manual: { d: number; t: number } | null;
  manualK: number;
  /** a hand on the board: 0…1, and seconds of it; and which, and
      everything else done with some air (skateAir.ts) */
  grab: number;
  grabT: number;
  air: Air;
  /** how far the knees are up, in the air: 0…1 */
  tuck: number;
  /** go, brake and the trick keys as they were last frame (a tap is a trick) */
  up: boolean;
  down: boolean;
  asked: TrickAsk | null;
  /** the button, pressed a moment before the ground: the next ollie, waiting for it (seconds left) */
  early: number;
  /** everything landed since getting on */
  total: number;
  /** riding the skate park's concrete (parkBoard.ts) */
  board: ParkBoard | null;
};

export const initialSkate = (): SkateState => ({
  spin: 0,
  caught: 0,
  flip: 0,
  shuv: 0,
  trick: null,
  next: null,
  nextT: 0,
  combo: [],
  bonus: [],
  line: null,
  call: null,
  stance: 1,
  wind: 0,
  pushing: false,
  push: 0,
  kick: 0,
  rev: false,
  back: 0,
  stopped: false,
  drag: 0,
  slide: 0,
  airT: 0,
  landIn: 0,
  popped: false,
  landT: 9,
  landK: 0,
  stumble: 0,
  grind: null,
  grindK: 0,
  manual: null,
  manualK: 0,
  grab: 0,
  grabT: 0,
  air: newAir(),
  tuck: 0,
  up: false,
  down: false,
  asked: null,
  early: 0,
  total: 0,
  board: null,
});

/** How far through a push the foot leaves the ground, and where in it a
    first push starts (the foot in the air, on its way to be planted) */
export const PUSH_OFF = 0.4;
/** …when it's back on the deck, both feet on and rolling; and when it
    steps off again for the next one */
export const PUSH_ON = 0.66;
export const PUSH_STEP = 0.88;
const PUSH_START = PUSH_STEP;
/** How much of the ride's acceleration a push is worth: a stroke or two to
    get going and half a dozen to flat out, not one shove to 25 km/h */
const PUSH_GAIN = 0.55;

/** How hard a push drives the board right now (× its acceleration): only
    while the foot's on the ground, hardest mid-stroke, and PUSH_GAIN on
    average */
export const pushPower = (sk: SkateState) => (sk.pushing && sk.push < PUSH_OFF ? PUSH_GAIN * (Math.PI / (2 * PUSH_OFF)) * Math.sin((sk.push / PUSH_OFF) * Math.PI) : 0);

/** Slowing: the back foot dragged along the ground, m/s², and the board
    thrown side-on in a powerslide (brake and steer together, going fast
    enough), which stops you harder and turns you tighter */
export const DRAG = 7;
export const SLIDE_DRAG = 10.5;
export const SLIDE_LEAST = 4;
/** How far round the board's thrown in a powerslide, radians */
export const SLIDE_ROUND = 1.2;
/** What landing a line pays: m/s² for as long as the boost lasts, and how
    far over flat out it can take you */
export const PAYS = 4;
export const PAYS_OVER = 2.5;

/** How far round from the way the board points you stand: square across
    it rolling (so half a turn onto switch is the same way round), nearly
    along it pushing; and chest on to it all, arms out, in a Christ air */
export const skateYaw = (sk: SkateState) => sk.stance * (Math.PI / 2) * (1 - (sk.rev ? -0.78 : 0.78) * ease(sk.kick)) * (1 - 0.96 * chestOn(sk.air));

/** How long a bail's stumble lasts, seconds */
export const STUMBLE = 0.9;

/** How far the nose is up, radians, as an ollie pops: the tail's kicked
    down and the nose comes up; the front foot levels it, pushes it a touch
    past level at the top, and it comes down flat. In a manual, up and held
    there, wavering. */
export function popPitch(sk: SkateState): number {
  const t = sk.airT;
  let p = 0;
  if (sk.popped) {
    if (t < NOSE_UP) p = NOSE_HIGH * Math.sin(((t / NOSE_UP) * Math.PI) / 2);
    else if (t < NOSE_LEVEL) p = -0.1 + (NOSE_HIGH + 0.1) * (1 - ease((t - NOSE_UP) / (NOSE_LEVEL - NOSE_UP)));
    else p = -0.1 * Math.min(1, Math.max(0, sk.landIn / 0.22));
    // (rolling over, it's under nobody's feet: level)
    if (sk.trick) p *= 1 - 0.8 * Math.min(1, sk.trick.t / 0.1);
  }
  if (sk.manualK > 0.001) p += sk.manualK * (0.3 + 0.045 * Math.sin((sk.manual?.t ?? 0) * 7.3) + 0.03 * Math.sin((sk.manual?.t ?? 0) * 11.9));
  // (and up on the heel of the back foot, to stop)
  return p + 0.13 * sk.drag * (1 - sk.kick);
}
const NOSE_UP = 0.075;
const NOSE_LEVEL = 0.3;
const NOSE_HIGH = 0.6;

/** How deep the knees are bent, taking a landing, 0…1: down at once, then
    slowly back up */
export const landCrouch = (sk: SkateState) => sk.landK * (1 - Math.exp(-28 * sk.landT)) * Math.exp(-5.5 * sk.landT);

/** How wildly you're flailing to stay on, after a bail: 1 fading to 0;
    and the seconds of it so far */
export const stumbling = (sk: SkateState) => sk.stumble / STUMBLE;

/** How far your feet come up as you tuck in the air, metres: the board
    comes up with them (Ride.tsx) */
export const SKATE_TUCK = 0.05;

const ease = (k: number) => k * k * (3 - 2 * k);
const clamp01 = (k: number) => Math.min(1, Math.max(0, k));

/** Start a trick, add it to the one just begun (a kickflip and a shove-it
    are a varial flip), or line it up for when that's round */
function begin(r: RideState, ask: TrickAsk) {
  const sk = r.skate;
  const tr = sk.trick;
  if (!tr) {
    sk.trick = { kind: ask, t: 0, rolled: 0, shoved: 0 };
    sk.next = null;
    sfx('flick', r.x, r.y, r.z, ask === 'shuvit' ? 0.7 : 1);
    return;
  }
  const k = tr.t / TRICKS[tr.kind].T;
  const roll = ROLLS[tr.kind] || ROLLS[ask];
  const shoves = SHOVES[tr.kind] + SHOVES[ask];
  // (a second kickflip isn't the same one twice as fast; nor is there a third shove)
  if (k < TOGETHER && (ROLLS[tr.kind] === 0 || ROLLS[ask] === 0) && shoves <= 2) {
    const kind = TRICK_OF(roll, shoves);
    // (as far round as it is, in a trick that takes a little longer)
    sk.trick = { kind, t: k * TRICKS[kind].T, rolled: ROLLS[tr.kind] ? tr.rolled : k, shoved: SHOVES[tr.kind] ? tr.shoved : k };
    sfx('flick', r.x, r.y, r.z, 0.8);
  } else {
    sk.next = ask;
    sk.nextT = 0;
  }
}

/**
 * The pop: the drift button (or a trick's own key) on the ground winds up,
 * and a moment later this says to leave it. drive.ts and parkBoard.ts ask,
 * first thing every frame.
 */
export function popNow(r: RideState, input: RideInput | null, pressed: boolean, dt: number): boolean {
  const sk = r.skate;
  const ask = input?.trick ?? null;
  const fresh = ask && ask !== sk.asked ? ask : null;
  if (!input || sk.stumble > STUMBLE * 0.5) {
    sk.wind = 0;
    return false;
  }
  const grounded = !r.airborne;
  // (just off the edge of something still counts as on it)
  const near = r.airborne && !sk.popped && sk.airT < LATE_POP;
  sk.early = Math.max(0, sk.early - dt);
  // (going over, or off the board, pops you too, and higher; but on a ramp it waits for the lip)
  const big = grounded && askedLow(sk, input) && !sk.board?.steep && !sk.board?.rail;
  if ((grounded || near) && sk.wind <= 0 && (pressed || fresh || big || (grounded && sk.early > 0)) && r.speed > -0.5) {
    sk.wind = WIND_UP;
    sk.air.high = big;
    sk.early = 0;
    sk.pushing = false;
    if (fresh) {
      sk.next = fresh;
      sk.nextT = 0;
    }
    return false;
  }
  if (sk.wind <= 0) return false;
  sk.wind -= dt;
  if (sk.wind > 0) return false;
  sk.wind = 0;
  sk.popped = true;
  sk.airT = 0;
  sk.manual = null;
  sfx('pop', r.x, r.y, r.z);
  return true;
}

/**
 * One frame of the board's tricks, before the ride moves. `input` is null
 * with nobody on it; `pressed` is the drift button newly down while
 * already in the air (on the ground it's the ollie: popNow).
 */
export function stepSkate(r: RideState, input: RideInput | null, pressed: boolean, topSpeed: number, reverse: number, dt: number) {
  const sk = r.skate;
  sk.airT = r.airborne ? sk.airT + dt : 0;
  sk.landT = Math.min(9, sk.landT + dt);
  sk.stumble = Math.max(0, sk.stumble - dt);
  if (sk.call && (sk.call.t -= dt) <= 0) sk.call = null;
  const up = !!input && input.throttle > 0.5;
  const down = !!input && input.brake > 0.5;
  const ask = input?.trick ?? null;
  const board = sk.board;
  const railed = !!board?.rail;
  if (!input) {
    // riderless, it's just a board
    Object.assign(sk, { spin: 0, flip: 0, shuv: 0, trick: null, next: null, combo: [], bonus: [], line: null, pushing: false, grind: null, manual: null, slide: 0, drag: 0, grab: 0, grabT: 0, air: newAir(), wind: 0 });
  } else if (r.airborne) {
    sk.pushing = false;
    // (hands full, or your feet off it: a flip of the board waits for that)
    const busy = stepAir(r, input, dt);
    if (ask && ask !== sk.asked && sk.wind <= 0) {
      if (busy) {
        sk.next = ask;
        sk.nextT = 0;
      } else begin(r, ask);
    } else if (up && !sk.up && !busy) begin(r, 'kickflip');
    else if (down && !sk.down && !busy) begin(r, 'shuvit');
    else if (pressed && sk.wind <= 0 && !busy) {
      // (a moment before the ground, it's the next ollie: held over till you're on it)
      if (sk.landIn < (sk.trick ? 2 : 1) * EARLY_POP) sk.early = 0.3;
      else begin(r, 'heelflip');
    }
    if (sk.next && (sk.nextT += dt) > 0.5) sk.next = null;
    if (sk.next && !sk.trick && sk.wind <= 0 && !busy) begin(r, sk.next);
    // (over a ramp, parkBoard.ts brings you round to face back down it)
    if (!board?.lip) spinInAir(sk, input, dt);
    const tr = sk.trick;
    if (tr) {
      tr.t += dt;
      const { T } = TRICKS[tr.kind];
      const k = Math.min(1, tr.t / T);
      const part = (from: number) => {
        const p = clamp01((k - from) / (1 - from));
        return 0.35 * p + 0.65 * ease(p);
      };
      sk.shuv = Math.PI * SHOVES[tr.kind] * part(tr.shoved) * sk.stance;
      sk.flip = ROLLS[tr.kind] * 2 * Math.PI * part(tr.rolled) * sk.stance;
      if (k >= 1) {
        // round, and the same way up as it started
        sk.combo.push(tr.kind);
        sk.trick = null;
        sk.flip = 0;
        sk.shuv = 0;
      }
    }
  } else {
    sk.landIn = 0;
    settleAir(sk, input, dt);
    if (sk.manual) stepManual(r, input, dt);
    // the line's open a moment longer (and as long as a manual or a grind holds it)
    if (sk.line && !sk.manual && !railed && !sk.grind && sk.wind <= 0 && (sk.line.t -= dt) <= 0) sk.line = null;
    // a few pushes up to speed, then both feet on and rolling till it's
    // dropped off a bit
    const ahead = input.throttle > 0 && !r.drift && r.speed > -0.3 && r.speed < topSpeed * (sk.pushing && !sk.rev ? 0.97 : 0.7);
    // and backwards the same, from a standstill: turned round to face the
    // tail, pushing with the other foot (the brake pressed afresh for it,
    // so that stopping isn't setting off backwards)
    if (!(input.brake > 0)) sk.stopped = false;
    const behind = !ahead && input.brake > 0 && !sk.stopped && r.speed <= 0.3 && r.speed > -reverse * (sk.pushing && sk.rev ? 0.97 : 0.7);
    // (up on a ramp there's nowhere to put a foot)
    const want = (ahead || behind) && sk.stumble <= 0 && sk.wind <= 0 && !sk.grind && !sk.manual && !railed && !board?.steep;
    // (turning round to push the other way waits for both feet on)
    if (want && !sk.pushing && (sk.kick < 0.15 || sk.rev === behind)) {
      // the back foot comes off the deck and forward, to be planted
      sk.pushing = true;
      sk.rev = behind;
      sk.push = PUSH_START;
    }
    if (sk.pushing) {
      // one long push a second or so, and a roll on it between
      sk.push = (sk.push + dt / (1.15 - 0.2 * Math.min(1, Math.abs(r.speed) / 10))) % 1;
      // (a stroke begun is finished: it ends with the foot back on the deck)
      if ((!want || sk.rev !== behind) && sk.push >= PUSH_ON && sk.push < PUSH_STEP) sk.pushing = false;
      if (board?.steep) sk.pushing = false;
    }
  }
  if (sk.grind || railed) sk.pushing = false;
  const slow = !!input && !r.airborne && !sk.manual && !railed && input.brake > 0 && r.speed > 0.3;
  const side = slow && r.speed > SLIDE_LEAST * (sk.slide ? 0.5 : 1) && Math.abs(input.steer) > 0.3 && !board?.steep ? Math.sign(input.steer) : 0;
  sk.slide += (side - sk.slide) * Math.min(1, dt * (side ? 9 : 7));
  if (!side && Math.abs(sk.slide) < 0.002) sk.slide = 0;
  sk.drag += ((slow && !side ? 1 : 0) - sk.drag) * Math.min(1, dt * 10);
  sk.grindK += ((sk.grind ? 1 : 0) - sk.grindK) * Math.min(1, dt * 12);
  sk.manualK += ((sk.manual ? 1 : 0) - sk.manualK) * Math.min(1, dt * 13);
  sk.kick += ((sk.pushing ? 1 : 0) - sk.kick) * Math.min(1, dt * 9);
  sk.back += ((input && (sk.kick > 0.15 ? sk.rev : r.speed < -0.4) ? 1 : 0) - sk.back) * Math.min(1, dt * 6);
  // the knees: up behind the pop, and down again in time to meet the ground
  sk.tuck = input && r.airborne ? Math.max(sk.tuck - dt * 9, ease(clamp01((sk.airT - 0.02) / 0.2)) * ease(clamp01((sk.landIn - 0.02) / 0.24))) : Math.max(0, sk.tuck - dt * 9);
  sk.up = up;
  sk.down = down;
  sk.asked = ask;
}

/** You and the board, round with the steering; let go, it squares up */
function spinInAir(sk: SkateState, input: RideInput, dt: number) {
  if (!input.drift && Math.abs(input.steer) > 0.1) {
    const way = Math.sign(input.steer);
    if (sk.caught > 0) sk.caught -= dt;
    // (reached a half turn, and there isn't the time for another: it's held)
    else if (Math.abs(sk.spin) > 1 && Math.abs(sk.spin / Math.PI - Math.round(sk.spin / Math.PI)) < 1e-6 && sk.landIn < Math.PI / SPIN_RATE) return;
    else {
      // the next half turn that way
      const edge = (way > 0 ? Math.floor(sk.spin / Math.PI + 1e-6) + 1 : Math.ceil(sk.spin / Math.PI - 1e-6) - 1) * Math.PI;
      sk.spin += input.steer * SPIN_RATE * dt;
      if ((sk.spin - edge) * way >= 0) {
        sk.spin = edge;
        sk.caught = SPIN_CATCH;
      }
    }
  } else {
    sk.caught = 0;
    // not spinning (or the button's held): it squares up to the nearest way round
    const to = Math.round(sk.spin / Math.PI) * Math.PI;
    sk.spin += Math.sign(to - sk.spin) * Math.min(Math.abs(to - sk.spin), SQUARE_RATE * dt);
  }
}

/** Rolling on the back wheels: as long as the brake's held, there's speed
    in it and you can balance it */
function stepManual(r: RideState, input: RideInput, dt: number) {
  const sk = r.skate;
  const m = sk.manual!;
  m.t += dt;
  m.d += Math.abs(r.speed) * dt;
  if (input.brake > 0.3 && m.t < MANUAL_TIME && Math.abs(r.speed) > MANUAL_LEAST * 0.6) return;
  sk.manual = null;
  // (the button that held it up isn't a push off backwards)
  sk.stopped = true;
  if (m.d >= 1.5) bank(r, [{ name: 'Manual', points: MANUAL_POINTS + MANUAL_METRE * Math.round(m.d) }]);
  else if (sk.line) sk.line.t = CHAIN_TIME;
}

/** What a spin of so many half turns is called */
const spinName = (halves: number) => `${Math.abs(halves) * 180}`;

/** Add what's been done to the line (or begin one), call it, and pay for
    it: every trick in the line multiplies the lot */
export function bank(r: RideState, done: Done[]) {
  const sk = r.skate;
  const line = (sk.line ??= { done: [], points: 0, t: 0 });
  line.done.push(...done);
  line.t = CHAIN_TIME;
  const points = worth(line.done);
  sk.total += points - line.points;
  line.points = points;
  sk.call = { text: lineText(line.done), points, bail: false, t: CALL_TIME };
  const tier = Math.min(3, done.length);
  r.boost = Math.max(r.boost, 0.2 + 0.25 * tier);
  r.boostTier = tier;
  sfx('score', r.x, r.y, r.z, Math.min(8, line.done.length));
}

/** (a grind's the same grind however long it was) */
const plain = (d: Done) => d.name.replace(/ \d+ m$/, '');
/** How many different tricks are in a line: what it's multiplied by */
export const variety = (done: Done[]) => new Set(done.map(plain)).size;
/** What a line comes to: the same trick again is worth half as much each
    time, and doesn't multiply it any further */
function worth(done: Done[]): number {
  const seen = new Map<string, number>();
  let sum = 0;
  for (const d of done) {
    const n = seen.get(plain(d)) ?? 0;
    seen.set(plain(d), n + 1);
    sum += d.points / 2 ** Math.min(n, 4);
  }
  return Math.round((sum * seen.size) / 10) * 10;
}

/** A line in words: the last few tricks of it, if it's a long one */
const LINE_SHOWN = 4;
function lineText(done: Done[]): string {
  const names = done.map((d) => d.name);
  return names.length > LINE_SHOWN ? `… + ${names.slice(-LINE_SHOWN + 1).join(' + ')}` : names.join(' + ');
}

/** What's been done since leaving the ground, for the line. `halves`: the
    half turns round (less the one a ramp turns you by itself); `turns`:
    times right over */
function doneInAir(sk: SkateState, halves: number, turns: number): Done[] {
  const done: Done[] = [...sk.bonus, ...sk.combo.map((k) => ({ name: TRICKS[k].name, points: TRICKS[k].points }))];
  done.push(...overDone(turns, halves, (n) => ({ name: spinName(n), points: SPIN_POINTS * Math.abs(n) })));
  return done;
}

/** Off it: the line's lost, and most of your speed with it */
export function bail(r: RideState) {
  const sk = r.skate;
  sk.call = { text: 'Bail', points: 0, bail: true, t: CALL_TIME };
  sk.line = null;
  sk.stumble = STUMBLE;
  sk.landK = 1;
  // at speed the board stops and you don't: off it, head first (thrown.ts)
  if (Math.abs(r.speed) > BAIL_THROW) {
    // (kept negative: a bail, not a wall)
    r.thrown = -Math.abs(r.speed);
    r.thrownX = -Math.sin(r.heading) * Math.sign(r.speed);
    r.thrownZ = -Math.cos(r.heading) * Math.sign(r.speed);
  }
  r.speed *= 0.3;
  r.bump = 1;
  r.drift = 0;
  r.tier = 0;
  r.driftTime = 0;
  r.boost = 0;
  sfx('crash', r.x, r.y + 0.4, r.z, 0.5);
}

/** Coming down. Clean, what's been done is called and scored, and it pays
    a boost; sideways, it's a bail. Returns whether it was clean. */
export function landSkate(r: RideState, ridden: boolean, impact = 5): boolean {
  const sk = r.skate;
  sk.landT = 0;
  sk.landK = Math.min(1, Math.max(0.35, impact / 6.5));
  sk.popped = false;
  const tr = sk.trick;
  // (off a ramp you come down the way you went up: half a turn is straight)
  const lip = sk.board?.lip ?? null;
  const turned = Math.round(sk.spin / Math.PI);
  const off = Math.abs(sk.spin - turned * Math.PI);
  // (only coming down sideways is a bail: a flip caught late still counts)
  const caught = !!tr && tr.t / TRICKS[tr.kind].T >= FLIP_ENOUGH;
  // (or halfway over)
  const over = airDown(sk);
  const clean = !ridden || (off <= SPIN_SLACK && over !== null);
  if (!clean) bail(r);
  else if (ridden) {
    // (near enough round counts: the feet catch it)
    if (tr && caught) sk.combo.push(tr.kind);
    if (lip ? turned % 2 === 0 : turned % 2) sk.stance = sk.stance === 1 ? -1 : 1;
    const done = doneInAir(sk, lip ? (Math.abs(turned) > 1 ? turned : 0) : turned, over ?? 0);
    if (done.length) bank(r, done);
    // the brake held (since before now) as it touches down: up on the back wheels
    if (sk.down && r.speed > MANUAL_LEAST && !sk.board?.steep) sk.manual = { d: 0, t: 0 };
    sfx('clack', r.x, r.y, r.z, Math.min(1.4, 0.4 + impact / 8));
  }
  Object.assign(sk, { spin: 0, caught: 0, flip: 0, shuv: 0, trick: null, next: null, combo: [], bonus: [], grabT: 0 });
  return clean;
}

/** On any other ride: nothing of the board's left over (a trick still
    called, say, when the garage swaps it for a kart) */
export function idleSkate(r: RideState) {
  const sk = r.skate;
  if (sk.call || sk.spin || sk.flip || sk.shuv || sk.trick || sk.tuck || sk.board) r.skate = initialSkate();
}

/** Least speed a grind's kept up at, m/s; how fast it
    scrubs speed off, m/s²; and what it's worth: to begin, and a metre */
const GRIND_OVER = 1.8;
export const GRIND_DRAG = 0.7;
const GRIND_POINTS = 100;
const GRIND_METRE = 30;

/** Onto an edge (drive.ts has turned the board along it): `side` is which
    side of the board it's on */
export function startGrind(r: RideState, side: 1 | -1) {
  const sk = r.skate;
  if (sk.grind) sk.grind.side = side;
  else {
    sk.grind = { side, d: 0 };
    sfx('crash', r.x, r.y + 0.2, r.z, 0.25);
  }
  sk.pushing = false;
}

/** Whether a grind's over: off the end of the edge, too slow, in the air
    or steered away from */
export const grindOver = (r: RideState, input: RideInput | null, edge: boolean) =>
  !input || !edge || r.airborne || Math.abs(r.speed) < GRIND_OVER || input.steer * r.skate.grind!.side < -0.5;

/** Off the edge: a grind of any length is called and scored, and pays a boost */
export function endGrind(r: RideState, ridden: boolean) {
  const sk = r.skate;
  const g = sk.grind;
  sk.grind = null;
  if (!g || !ridden || g.d < 1.5) return;
  bank(r, [{ name: `Grind ${Math.round(g.d)} m`, points: GRIND_POINTS + GRIND_METRE * Math.round(g.d) }]);
}

/** What a grind on one of the park's edges comes to */
export const railWorth = (g: { d: number; style: string }) => 150 + 50 * Math.round(g.d) + (g.style === 'grind' ? 0 : 100);

/** What's being done just now, that isn't in the line yet */
function underWay(sk: SkateState): Done[] {
  const rail = sk.board?.rail;
  const now: Done[] = [];
  if (sk.grind) now.push({ name: `Grind ${Math.round(sk.grind.d)} m`, points: GRIND_POINTS + GRIND_METRE * Math.round(sk.grind.d) });
  else {
    const turned = Math.round(sk.spin / Math.PI);
    now.push(...doneInAir(sk, sk.board?.lip && Math.abs(turned) < 2 ? 0 : turned, Math.round(sk.air.goal / (2 * Math.PI))), ...holdNow(sk));
    if (sk.trick) now.push({ name: TRICKS[sk.trick.kind].name, points: TRICKS[sk.trick.kind].points });
    if (rail) now.push({ name: `${rail.name} ${Math.round(rail.d)} m`, points: railWorth(rail) });
    if (sk.manual && sk.manual.t > 0.25) now.push({ name: `Manual ${Math.round(sk.manual.d)} m`, points: MANUAL_POINTS + MANUAL_METRE * Math.round(sk.manual.d) });
  }
  return now;
}

/** What the HUD says: the line being put together in the air (or the grind
    going on), and what it comes to as it stands; then how it came down */
export function skateLine(sk: SkateState): { text: string; sum: string; state: 'air' | 'landed' | 'bail' } | null {
  const now = underWay(sk);
  const n = (v: number) => v.toLocaleString('en-US');
  if (now.length) {
    const done = [...(sk.line?.done ?? []), ...now];
    const mult = variety(done);
    return { text: lineText(done), sum: `${n(Math.round(worth(done) / mult))}${mult > 1 ? ` × ${mult}` : ''}`, state: 'air' };
  }
  if (!sk.call) return null;
  return sk.call.bail ? { text: 'Bail', sum: '', state: 'bail' } : { text: sk.call.text, sum: n(sk.call.points), state: 'landed' };
}
