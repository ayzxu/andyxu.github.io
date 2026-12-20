/* skate — the skateboard's tricks. The drift button pops an ollie (even
   stood still); in the air, a tap of go is a kickflip, a tap of brake a
   pop shove-it, the drift button again a heelflip, and steering (with the
   drift button let go) spins you and the board round together. Come down with the board the right way up
   and pointing along the way you're going (or backwards: then you ride on
   switch) and the tricks are called, scored, and paid out as a little
   boost; come down mid-flip or sideways and you bail, and lose your speed.

   None of it turns the ride itself (drive.ts still travels along its
   heading): the spin, the flip and the shove are only how it's drawn. */

import { sfx } from './sfx';
import type { RideInput, RideState } from './drive';

export type TrickKind = 'kickflip' | 'heelflip' | 'shuvit';

/** What each is called, how long it takes, and what it's worth */
export const TRICKS: Record<TrickKind, { name: string; T: number; points: number }> = {
  kickflip: { name: 'Kickflip', T: 0.32, points: 300 },
  heelflip: { name: 'Heelflip', T: 0.32, points: 350 },
  shuvit: { name: 'Pop shove-it', T: 0.3, points: 250 },
};

/** Up off the ground on an ollie, m/s (drive.ts's gravity brings it down
    in half a second: room for one flip, or half a turn) */
export const OLLIE = 5.6;
/** How fast you spin in the air, rad/s; how long a spin waits at each half
    turn before going on round (so steering held all through an ollie comes
    down on the half turn, not past it); and what half a turn is worth */
const SPIN_RATE = 9.5;
const SPIN_CATCH = 0.16;
const SPIN_POINTS = 200;
/** How fast the board squares up, let go of the steering in the air, rad/s */
const SQUARE_RATE = 5;
/** How far off straight (or backwards) a landing may be, radians */
const SPIN_SLACK = 0.85;
/** How far through a flip must be to come down on it */
const FLIP_ENOUGH = 0.7;
/** Seconds a landing stays called */
const CALL_TIME = 2.2;

export type SkateCall = { text: string; points: number; bail: boolean; t: number };

export type SkateState = {
  /** you and the board, turned in the air from the way you're going */
  spin: number;
  /** the board under your feet: rolled about its length, and turned */
  flip: number;
  shuv: number;
  /** seconds a spin still waits at the half turn it's reached */
  caught: number;
  /** the flip or shove going on, and how long it's been */
  trick: { kind: TrickKind; t: number } | null;
  /** what's been done since leaving the ground */
  combo: TrickKind[];
  /** the last landing, for the HUD */
  call: SkateCall | null;
  /** which foot's forward: 1 regular, −1 switch */
  stance: 1 | -1;
  /** pushing with the back foot; how far through the stroke, 0…1 (planted
      at 0, off the toe at PUSH_OFF, then carried forward again); and how
      far into the pushing stance you are, 0 rolling side-on … 1 */
  pushing: boolean;
  push: number;
  kick: number;
  /** pushing backwards: turned to face the tail, the other foot down */
  rev: boolean;
  /** how far your head's turned to look back the way it's rolling, 0…1 */
  back: number;
  /** seconds off the ground, and whether it was an ollie that left it
      (the tail's snapped down and the nose comes up: popPitch) */
  airT: number;
  popped: boolean;
  /** seconds since coming down, and how hard, 0…1: the knees take it */
  landT: number;
  landK: number;
  /** seconds of stumbling left, after a bail */
  stumble: number;
  /** how far the knees are up, in the air: 0…1 */
  tuck: number;
  /** go and brake as they were last frame (a tap in the air is a trick) */
  up: boolean;
  down: boolean;
  /** everything landed since getting on */
  total: number;
};

export const initialSkate = (): SkateState => ({ spin: 0, caught: 0, flip: 0, shuv: 0, trick: null, combo: [], call: null, stance: 1, pushing: false, push: 0, kick: 0, rev: false, back: 0, airT: 0, popped: false, landT: 9, landK: 0, stumble: 0, tuck: 0, up: false, down: false, total: 0 });

/** How far through a push the foot leaves the ground, and where in it a
    first push starts (the foot in the air, on its way to be planted) */
export const PUSH_OFF = 0.5;
const PUSH_START = 0.74;

/** How hard a push drives the board right now (× its acceleration): only
    while the foot's on the ground, hardest mid-stroke, and 1 on average */
export const pushPower = (sk: SkateState) => (sk.pushing && sk.push < PUSH_OFF ? Math.PI * Math.sin((sk.push / PUSH_OFF) * Math.PI) : 0);

/** How far round from the way the board points you stand: square across
    it rolling (so half a turn onto switch is the same way round), nearly
    along it pushing */
export const skateYaw = (sk: SkateState) => sk.stance * (Math.PI / 2) * (1 - (sk.rev ? -0.78 : 0.78) * ease(sk.kick));

/** How long a bail's stumble lasts, seconds */
export const STUMBLE = 0.9;

/** How far the nose is up, radians, as an ollie pops: the tail's kicked
    down, then the board's levelled out under the feet */
export const popPitch = (sk: SkateState) => (sk.popped && sk.airT < POP_TIME ? 0.5 * Math.sin((sk.airT / POP_TIME) * Math.PI) : 0);
const POP_TIME = 0.24;

/** How deep the knees are bent, taking a landing, 0…1: down at once, then
    slowly back up */
export const landCrouch = (sk: SkateState) => sk.landK * (1 - Math.exp(-28 * sk.landT)) * Math.exp(-5.5 * sk.landT);

/** How wildly you're flailing to stay on, after a bail: 1 fading to 0;
    and the seconds of it so far */
export const stumbling = (sk: SkateState) => sk.stumble / STUMBLE;

/** How far your feet come up as you tuck in the air, metres: the board
    comes up with them (Ride.tsx) */
export const SKATE_TUCK = 0.17;

const ease = (k: number) => k * k * (3 - 2 * k);

function begin(r: RideState, kind: TrickKind) {
  const sk = r.skate;
  if (sk.trick) return;
  sk.trick = { kind, t: 0 };
  sfx('hop', r.x, r.y, r.z, 0.6);
}

/**
 * One frame of the board's tricks, before the ride moves. `input` is null
 * with nobody on it; `pressed` is the drift button newly down while
 * already in the air (on the ground it's the ollie, which drive.ts pops).
 */
export function stepSkate(r: RideState, input: RideInput | null, pressed: boolean, topSpeed: number, reverse: number, dt: number) {
  const sk = r.skate;
  sk.airT = r.airborne ? sk.airT + dt : 0;
  sk.landT = Math.min(9, sk.landT + dt);
  sk.stumble = Math.max(0, sk.stumble - dt);
  if (sk.call && (sk.call.t -= dt) <= 0) sk.call = null;
  const up = !!input && input.throttle > 0.5;
  const down = !!input && input.brake > 0.5;
  if (!input) {
    // riderless, it's just a board
    Object.assign(sk, { spin: 0, flip: 0, shuv: 0, trick: null, combo: [], pushing: false });
  } else if (r.airborne) {
    sk.pushing = false;
    if (up && !sk.up) begin(r, 'kickflip');
    else if (down && !sk.down) begin(r, 'shuvit');
    else if (pressed) begin(r, 'heelflip');
    if (!input.drift && Math.abs(input.steer) > 0.1) {
      if (sk.caught > 0) sk.caught -= dt;
      else {
        const way = Math.sign(input.steer);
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
      // not spinning (or the button's held, for a slide on landing): it
      // squares up to the nearest way round
      const to = Math.round(sk.spin / Math.PI) * Math.PI;
      sk.spin += Math.sign(to - sk.spin) * Math.min(Math.abs(to - sk.spin), SQUARE_RATE * dt);
    }
    const tr = sk.trick;
    if (tr) {
      tr.t += dt;
      const k = Math.min(1, tr.t / TRICKS[tr.kind].T);
      if (tr.kind === 'shuvit') sk.shuv = Math.PI * ease(k) * sk.stance;
      else sk.flip = (tr.kind === 'kickflip' ? 1 : -1) * 2 * Math.PI * (0.25 * k + 0.75 * ease(k)) * sk.stance;
      if (k >= 1) {
        // round, and the same way up as it started
        sk.combo.push(tr.kind);
        sk.trick = null;
        sk.flip = 0;
        sk.shuv = 0;
      }
    }
  } else {
    // a few pushes up to speed, then both feet on and rolling till it's
    // dropped off a bit
    const ahead = input.throttle > 0 && !r.drift && r.speed > -0.3 && r.speed < topSpeed * (sk.pushing && !sk.rev ? 0.97 : 0.86);
    // and backwards the same, from a standstill: turned round to face the
    // tail, pushing with the other foot
    const behind = !ahead && input.brake > 0 && r.speed <= 0.3 && r.speed > -reverse * (sk.pushing && sk.rev ? 0.97 : 0.86);
    const want = (ahead || behind) && sk.stumble <= 0;
    // (turning round to push the other way waits for both feet on)
    if (want && !sk.pushing && (sk.kick < 0.15 || sk.rev === behind)) {
      // the back foot comes off the deck and forward, to be planted
      sk.pushing = true;
      sk.rev = behind;
      sk.push = PUSH_START;
    }
    if (sk.pushing) {
      sk.push = (sk.push + dt / (0.82 - 0.24 * Math.min(1, Math.abs(r.speed) / 8))) % 1;
      // (a stroke begun is finished: the foot's put back on from the air)
      if ((!want || sk.rev !== behind) && sk.push >= PUSH_OFF) sk.pushing = false;
    }
  }
  sk.kick += ((sk.pushing ? 1 : 0) - sk.kick) * Math.min(1, dt * 9);
  sk.back += ((input && (sk.kick > 0.15 ? sk.rev : r.speed < -0.4) ? 1 : 0) - sk.back) * Math.min(1, dt * 6);
  sk.tuck += ((input && r.airborne ? 1 : 0) - sk.tuck) * Math.min(1, dt * 14);
  sk.up = up;
  sk.down = down;
}

/** What a spin of so many half turns is called */
const spinName = (halves: number) => `${Math.abs(halves) * 180}`;

/** Coming down. Clean, what's been done is called and scored, and it pays
    a boost; mid-flip or sideways, it's a bail. */
export function landSkate(r: RideState, ridden: boolean, impact = 5) {
  const sk = r.skate;
  sk.landT = 0;
  sk.landK = Math.min(1, Math.max(0.35, impact / 6.5));
  sk.popped = false;
  const tr = sk.trick;
  const halves = Math.round(sk.spin / Math.PI);
  const off = Math.abs(sk.spin - halves * Math.PI);
  const did = sk.combo.length > 0 || !!tr || halves !== 0 || off > SPIN_SLACK;
  const bail = (!!tr && tr.t / TRICKS[tr.kind].T < FLIP_ENOUGH) || off > SPIN_SLACK;
  if (ridden && did) {
    if (bail) {
      sk.call = { text: 'Bail', points: 0, bail: true, t: CALL_TIME };
      sk.stumble = STUMBLE;
      sk.landK = 1;
      r.speed *= 0.3;
      r.bump = 1;
      r.drift = 0;
      r.tier = 0;
      r.driftTime = 0;
      r.boost = 0;
      sfx('crash', r.x, r.y + 0.4, r.z, 0.5);
    } else {
      // (near enough round counts: the feet catch it)
      if (tr) sk.combo.push(tr.kind);
      const names = sk.combo.map((k) => TRICKS[k].name);
      let points = sk.combo.reduce((sum, k) => sum + TRICKS[k].points, 0);
      if (halves) {
        names.push(spinName(halves));
        points += SPIN_POINTS * Math.abs(halves);
        if (halves % 2) sk.stance = sk.stance === 1 ? -1 : 1;
      }
      // every trick in the line multiplies it
      points *= names.length;
      sk.total += points;
      sk.call = { text: names.join(' + '), points, bail: false, t: CALL_TIME };
      const tier = Math.min(3, names.length);
      r.boost = Math.max(r.boost, 0.2 + 0.25 * tier);
      r.boostTier = tier;
      sfx('turbo', r.x, r.y, r.z, tier);
    }
  }
  Object.assign(sk, { spin: 0, caught: 0, flip: 0, shuv: 0, trick: null, combo: [] });
}

/** On any other ride: nothing of the board's left over (a trick still
    called, say, when the garage swaps it for a kart) */
export function idleSkate(r: RideState) {
  const sk = r.skate;
  if (sk.call || sk.spin || sk.flip || sk.shuv || sk.trick || sk.tuck) r.skate = initialSkate();
}

/** What the HUD says: the line being put together in the air, then how
    it came down */
export function skateLine(sk: SkateState): { text: string; state: 'air' | 'landed' | 'bail' } | null {
  const names = sk.combo.map((k) => TRICKS[k].name);
  if (sk.trick) names.push(TRICKS[sk.trick.kind].name);
  const halves = Math.round(sk.spin / Math.PI);
  if (halves) names.push(spinName(halves));
  if (names.length) return { text: names.join(' + '), state: 'air' };
  if (!sk.call) return null;
  return sk.call.bail ? { text: 'Bail', state: 'bail' } : { text: `${sk.call.text} · ${sk.call.points}`, state: 'landed' };
}
