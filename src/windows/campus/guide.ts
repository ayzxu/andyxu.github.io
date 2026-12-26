/* The guide: on a first visit Kit, a student in a gold top, walks you
   through the controls in about half a minute. For each one a ghost of you
   does the move once, quick, with the key it takes lit up; you copy it, and
   Kit moves on the moment you do. Skippable at any point (the button, or
   X), never shown again once finished or skipped, and back any time from
   the controls page.

   This file is the part with no drawing in it: the steps and what Kit says,
   each ghost's move as a function of time, what counts as having done it,
   and where Kit and the ghost stand. GuideScene.tsx draws them; GuideCard.tsx
   is what Kit says. */

import type { PlayerState } from './runner';
import { floorAt, groundAt, isFree } from './world';
import { sfx } from './sfx';

import { BLOWS, brawl, type Blow } from './brawl';
import { snowOut } from './snowy';

export type GuideStepId = 'hello' | 'move' | 'jump' | 'throw' | 'jet' | 'glide' | 'ride' | 'bye';

export type GuideStep = {
  id: GuideStepId;
  /** what Kit says, at a keyboard and on a phone */
  say: string;
  sayTouch: string;
  /** the keys shown with it, in the order the ghost presses them; on a
      phone, the buttons (by their labels) */
  keys: string[];
  touch: string[];
};

export const STEPS: GuideStep[] = [
  {
    id: 'hello',
    say: 'Hey, I’m Kit! Thirty seconds and you’ll know your way around. Copy my ghost.',
    sayTouch: 'Hey, I’m Kit! Thirty seconds and you’ll know your way around. Copy my ghost.',
    keys: [],
    touch: [],
  },
  {
    id: 'move',
    say: 'Run around. The mouse looks.',
    sayTouch: 'Push the stick to run. Drag the view to look.',
    keys: ['W', 'A', 'S', 'D'],
    touch: ['Stick'],
  },
  {
    id: 'jump',
    say: 'Sprint and jump!',
    sayTouch: 'Now jump!',
    keys: ['Shift', 'Space'],
    touch: ['Jump'],
  },
  {
    id: 'throw',
    say: 'Snowball. Pick a target.',
    sayTouch: 'Snowball. Pick a target.',
    keys: ['F'],
    touch: ['Throw'],
  },
  {
    id: 'jet',
    say: 'Jetpack: J straps it on, hold Space to fly.',
    sayTouch: 'Jetpack: tap Jet to put it on, then hold Jump.',
    keys: ['J', 'Space'],
    touch: ['Jet', 'Jump'],
  },
  {
    id: 'glide',
    say: 'Up high, tap Shift for wings. Look down to dive.',
    sayTouch: 'Up high, tap Glide for wings. Drag down to dive.',
    keys: ['Shift'],
    touch: ['Glide'],
  },
  {
    id: 'ride',
    say: 'Last one: E hops on your ride, W to go.',
    sayTouch: 'Last one: tap Ride.',
    keys: ['E', 'W'],
    touch: ['Ride'],
  },
  {
    id: 'bye',
    say: 'The campus is yours. Try spikeball and volleyball on the Cut. H shows every key.',
    sayTouch: 'The campus is yours. Try spikeball and volleyball on the Cut. ? has every control.',
    keys: ['H'],
    touch: ['?'],
  },
];

/** What Kit says when you've done it, one after another */
export const PRAISE = ['Nice!', 'Clean.', 'Bullseye!', 'Look at you!', 'Smooth.', 'Vroom!'];

/** Seconds Kit says hello for, before the first move */
export const HELLO = 2.6;
/** Seconds of praise between one move and the next */
export const CHEER = 0.95;
/** Seconds on a move before Kit offers to go on without it */
export const STUCK = 8;
/** Seconds the goodbye stays up if nobody closes it */
export const BYE = 9;

/* --- The ghost's moves -------------------------------------------------------------------- */

/** The ghost in its own frame: u metres along the way it starts out
    facing, v to its right, h up; turn is how far it has turned right since
    (radians). The ride, when it's out, the same way. */
export type GhostPose = {
  u: number;
  v: number;
  h: number;
  turn: number;
  /** m/s over the ground, for the stride */
  speed: number;
  airborne: boolean;
  jet: boolean;
  /** the jetpack's flames, 0…1 */
  thrust: number;
  /** the wings, 0…1 */
  open: number;
  /** seconds since the snowball left the hand (large: none) */
  throwT: number;
  /** or, with no snow, a punch or a kick, and how far into it (s) */
  blow: { blow: Blow; t: number } | null;
  /** a snowball in the air, where it is */
  ball: { u: number; v: number; h: number } | null;
  /** the ride: where, and whether the ghost is on it */
  ride: { u: number; v: number; turn: number; speed: number; on: boolean; rolled: number } | null;
  /** the keys down at this moment (the step's own labels) */
  pressed: string[];
  /** how much of the ghost shows, 0…1 */
  fade: number;
};

/** Each move's length, seconds; it plays again after a short rest */
export const DEMO_LENGTH: Record<GuideStepId, number> = {
  hello: 0,
  move: 2.7,
  jump: 2.3,
  throw: 1.7,
  jet: 2.8,
  glide: 2.9,
  ride: 2.6,
  bye: 0,
};
/** the rest between one play and the next */
export const DEMO_REST = 0.45;

/** With no snow about, a click's a punch: what Kit says about that */
const PUNCH: GuideStep = {
  id: 'throw',
  say: 'Click to punch. Three quick clicks end in a kick.',
  sayTouch: 'Tap Punch. Three quick taps end in a kick.',
  keys: ['F'],
  touch: ['Punch'],
};
/** The step at `i`, as it goes just now */
export const stepAt = (i: number): GuideStep => (STEPS[i].id === 'throw' && !snowOut() ? PUNCH : STEPS[i]);

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** in over the first moment, out over the last */
const envelope = (t: number, len: number) => clamp01(t / 0.18) * clamp01((len - t) / 0.3);

const still = (): GhostPose => ({
  u: 0,
  v: 0,
  h: 0,
  turn: 0,
  speed: 0,
  airborne: false,
  jet: false,
  thrust: 0,
  open: 0,
  throwT: 9,
  blow: null,
  ball: null,
  ride: null,
  pressed: [],
  fade: 0,
});

/** Run along a path that turns at `rate` (rad/s) from `from` seconds on,
    at `speed`: where it gets to by `t`, and its turn (small steps; cheap) */
function runPath(t: number, speed: (t: number) => number, rate: (t: number) => number) {
  let u = 0;
  let v = 0;
  let turn = 0;
  const n = Math.max(1, Math.ceil(t / 0.02));
  const dt = t / n;
  for (let i = 0; i < n; i++) {
    const at = i * dt;
    turn += rate(at) * dt;
    const sp = speed(at);
    u += Math.cos(turn) * sp * dt;
    v += Math.sin(turn) * sp * dt;
  }
  return { u, v, turn };
}

/** The ghost's move for a step, `t` seconds into its play */
export function demoAt(id: GuideStepId, t: number): GhostPose {
  const p = still();
  const len = DEMO_LENGTH[id];
  if (len <= 0 || t < 0 || t > len) return p;
  p.fade = envelope(t, len);
  switch (id) {
    case 'move': {
      // off it goes, then a curve to the right
      const speed = (x: number) => 6.4 * smooth(0, 0.25, x) * (1 - smooth(2.2, 2.6, x));
      const rate = (x: number) => (x > 1.1 && x < 2.0 ? 1.2 : 0);
      Object.assign(p, runPath(t, speed, rate));
      p.speed = speed(t);
      p.pressed = t < 2.25 ? (t > 1.1 && t < 2.0 ? ['W', 'D'] : ['W']) : [];
      break;
    }
    case 'jump': {
      // a sprint, a jump at full tilt, and on
      const speed = (x: number) => 9.5 * smooth(0, 0.3, x) * (1 - smooth(1.9, 2.25, x));
      Object.assign(p, runPath(t, speed, () => 0));
      p.speed = speed(t);
      const up = 0.75;
      const air = t - up;
      const hang = (2 * 6.3) / 24;
      if (air > 0 && air < hang) {
        p.h = 6.3 * air - 12 * air * air;
        p.airborne = true;
      }
      p.pressed = t < 1.9 ? (air > -0.05 && air < 0.35 ? ['Shift', 'Space'] : ['Shift']) : [];
      break;
    }
    case 'throw': {
      // stood still: the wind-up, the throw, the ball away
      const at = 0.45;
      if (!snowOut()) {
        // (no snow: left, right, and the kick)
        let from = at - 0.12;
        for (const blow of ['jab', 'cross', 'kick'] as const) {
          if (t >= from && t < from + BLOWS[blow].len) p.blow = { blow, t: t - from };
          if (t > from - 0.03 && t < from + 0.09) p.pressed = ['F'];
          from += BLOWS[blow].next + 0.07;
        }
        break;
      }
      p.throwT = t >= at ? t - at : 9;
      p.pressed = t > at - 0.12 && t < at + 0.25 ? ['F'] : [];
      const fly = t - at - 0.05;
      if (fly > 0 && fly < 0.95) p.ball = { u: 0.4 + 15 * fly, v: 0.25, h: 2.05 + 3.2 * fly - 4.9 * fly * fly };
      break;
    }
    case 'jet': {
      // the pack goes on, then up on the flames, and a lean forward
      p.jet = t > 0.35;
      const lift = smooth(0.75, 2.3, t);
      p.h = 6 * lift;
      p.u = 2.5 * smooth(1.4, 2.6, t);
      p.thrust = t > 0.75 && t < 2.35 ? 1 : 0;
      p.airborne = t > 0.8;
      p.pressed = t > 0.15 && t < 0.5 ? ['J'] : t > 0.75 && t < 2.35 ? ['Space'] : [];
      break;
    }
    case 'glide': {
      // up in the air: the wings snap open and it swoops away
      p.jet = true;
      p.airborne = true;
      const open = smooth(0.45, 0.8, t);
      p.open = open;
      const fly = Math.max(0, t - 0.45);
      p.u = 0.6 * Math.min(t, 0.45) + fly * (4.5 + 1.2 * fly);
      p.h = 5 + 0.5 * smooth(0, 0.45, t) - fly * (0.5 + 0.5 * fly);
      p.thrust = t < 0.45 ? 0.6 : 0;
      p.pressed = t > 0.3 && t < 0.65 ? ['Shift'] : [];
      break;
    }
    case 'ride': {
      // the ride waits beside; a hop on, and away
      const on = t > 0.75;
      const go = Math.max(0, t - 0.85);
      const speed = Math.min(14, 11 * go);
      const along = 0.5 * Math.min(14 / 11, go) * Math.min(14, 11 * go) + Math.max(0, go - 14 / 11) * 14;
      p.ride = { u: along, v: 1.1, turn: 0, speed, on, rolled: along };
      if (on) {
        p.u = along;
        p.v = 1.1;
      } else {
        // a step and a hop across onto it
        const k = smooth(0.45, 0.75, t);
        p.v = 1.1 * k;
        p.h = 0.5 * Math.sin(Math.PI * k);
        p.airborne = k > 0 && k < 1;
        p.speed = k > 0 && k < 1 ? 2 : 0;
      }
      p.pressed = t > 0.3 && t < 0.65 ? ['E'] : t > 0.85 && t < 2.2 ? ['W'] : [];
      break;
    }
  }
  return p;
}

/* --- Where things stand ---------------------------------------------------------------------- */

export type Spot = { x: number; y: number; z: number; facing: number };

/** The way the camera looks (yaw: 0 north, positive west), and right of it */
const ahead = (yaw: number) => ({ fx: -Math.sin(yaw), fz: -Math.cos(yaw), rx: Math.cos(yaw), rz: -Math.sin(yaw) });

/** facing as the runner's: from a direction on the ground */
const facingOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/**
 * Where a ghost plays, in view: ahead of the camera and off to the left,
 * running across the view to the right and away (so the whole move stays
 * in frame), on the ground there. Up in the air (the glide), at your
 * height. The first spot that's free of buildings, nearer in if need be.
 */
export function ghostSpot(s: PlayerState, id: GuideStepId): Spot {
  const { fx, fz, rx, rz } = ahead(s.yaw);
  // how far ahead and to the left it starts, for the length of each move
  const [fwd, left] = id === 'jump' ? [4.8, 4.2] : id === 'glide' ? [7.5, 5.5] : id === 'ride' ? [5, 3] : id === 'throw' ? [3.8, 2.2] : [5, 3.2];
  // the way it heads: across to the right, and away
  const dirX = rx * 0.8 + fx * 0.6;
  const dirZ = rz * 0.8 + fz * 0.6;
  const facing = facingOf(dirX, dirZ);
  const air = id === 'glide' && s.airborne;
  for (const k of [1, 0.7, 0.45]) {
    const x = s.x + fx * fwd * k - rx * left * k;
    const z = s.z + fz * fwd * k - rz * left * k;
    const ground = groundAt(x, z);
    if (air) return { x, y: Math.max(ground, s.y - 4), z, facing };
    const floor = floorAt(x, z, s.y + 1.5).y;
    if (isFree(x, z, 0.5, floor)) return { x, y: floor, z, facing };
  }
  // nowhere free ahead: right where you are (a ghost walks through walls)
  return { x: s.x + fx * 3, y: s.y, z: s.z + fz * 3, facing };
}

/** Where Kit stands: a few steps ahead and to the right, facing you */
export function kitSpot(s: PlayerState): Spot {
  const { fx, fz, rx, rz } = ahead(s.yaw);
  for (const [fwd, right] of [
    [4.2, 2],
    [3.2, 1.4],
    [4.2, -2],
    [2.4, 1],
  ]) {
    const x = s.x + fx * fwd + rx * right;
    const z = s.z + fz * fwd + rz * right;
    const floor = floorAt(x, z, s.y + 1.5).y;
    if (isFree(x, z, 0.5, floor) && Math.abs(floor - s.y) < 3) return { x, y: floor, z, facing: facingOf(s.x - x, s.z - z) };
  }
  return { x: s.x + fx * 2.2, y: s.y, z: s.z + fz * 2.2, facing: facingOf(-fx, -fz) };
}

/* --- What counts as having done it ------------------------------------------------------------- */

/** What's noted as a move starts, to tell when you've done it */
export type Watch = { x: number; z: number; throwT: number; blows: number };

export const watchFrom = (s: PlayerState): Watch => ({ x: s.x, z: s.z, throwT: s.throwT, blows: brawl.n });

/**
 * Whether you've done the step's move. `above`: how high your feet are
 * over the ground under you. The watch's last throw clock is kept up to
 * date here (a throw sets the clock back to 0).
 */
export function didIt(id: GuideStepId, s: PlayerState, above: number, w: Watch): boolean {
  const threw = s.throwT < w.throwT - 1e-6;
  w.throwT = s.throwT;
  switch (id) {
    case 'move':
      return Math.hypot(s.x - w.x, s.z - w.z) > 4;
    case 'jump':
      return s.mode === 'walk' && s.airborne && s.vy > 1 && !s.jet.equipped;
    case 'throw':
      return threw || brawl.n !== w.blows;
    case 'jet':
      return s.mode === 'walk' && s.jet.equipped && s.airborne && above > 2.5;
    case 'glide':
      return s.glide.on;
    case 'ride':
      return s.mode === 'ride';
    default:
      return false;
  }
}

/** A nudge when what's needed first isn't done (or null) */
export function nudge(id: GuideStepId, s: PlayerState, above: number, touch: boolean): string | null {
  if (s.mode === 'ride' && id !== 'ride') return touch ? 'Tap Exit first.' : 'E gets you off first.';
  switch (id) {
    case 'jump':
      return s.jet.equipped ? (touch ? 'Tap Jet to take it off first.' : 'J takes the jetpack off first.') : null;
    case 'jet':
      return s.jet.equipped ? (touch ? 'Now hold Jump.' : 'Now hold Space.') : null;
    case 'glide':
      if (!s.jet.equipped) return touch ? 'Tap Jet first.' : 'J for the jetpack first.';
      return above < 2.6 ? (touch ? 'Fly up first: hold Jump.' : 'Fly up first: hold Space.') : null;
    case 'ride':
      return s.airborne && above > 0.6 ? 'Land first.' : null;
    default:
      return null;
  }
}

/* --- The guide's state ----------------------------------------------------------------------- */

export const GUIDE_SEEN = 'campus.guide';

export const guide = {
  on: false,
  /** hidden for now (a panel's open, photo mode): the clock stops too */
  paused: false,
  /** the step it's on (index into STEPS) */
  at: 0,
  /** seconds into the step */
  t: 0,
  /** seconds of praise left, after the move's done (0: none) */
  cheer: 0,
  praise: '',
  /** how many moves done, for the praise */
  done: 0,
  /** seconds into the ghost's play (looping) */
  demoT: 0,
  ghost: null as Spot | null,
  kit: null as Spot | null,
  watch: { x: 0, z: 0, throwT: 9, blows: 0 } as Watch,
  /** changes whenever something shown in words changes */
  version: 0,
};

const listeners = new Set<() => void>();
export function subscribeGuide(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
const changed = () => {
  guide.version++;
  listeners.forEach((f) => f());
};

/** Whether the guide's been seen (finished or skipped) on this browser */
export function guideSeen(): boolean {
  try {
    return localStorage.getItem(GUIDE_SEEN) === 'done';
  } catch {
    return true;
  }
}
function markSeen() {
  try {
    localStorage.setItem(GUIDE_SEEN, 'done');
  } catch {
    /* private mode: it'll show again next time */
  }
}

function enter(i: number, s: PlayerState) {
  guide.at = i;
  guide.t = 0;
  guide.cheer = 0;
  guide.demoT = -0.35;
  const id = stepAt(i).id;
  guide.watch = watchFrom(s);
  guide.ghost = DEMO_LENGTH[id] > 0 ? ghostSpot(s, id) : null;
  // Kit comes along: over to you if you've gone off, or out of sight
  if (!guide.kit || farFrom(s, guide.kit, 16) || i === 0) guide.kit = kitSpot(s);
  // reaching the goodbye is as good as finishing
  if (id === 'bye') markSeen();
  changed();
}

const farFrom = (s: PlayerState, p: Spot, d: number) => Math.hypot(s.x - p.x, s.z - p.z) > d || Math.abs(s.y - p.y) > 6;
/** Out of view behind you: you've turned round since it started */
const behind = (s: PlayerState, p: Spot) => {
  const { fx, fz } = ahead(s.yaw);
  return (p.x - s.x) * fx + (p.z - s.z) * fz < -1;
};

export function startGuide(s: PlayerState) {
  guide.on = true;
  guide.paused = false;
  guide.done = 0;
  guide.kit = null;
  enter(0, s);
}

/** Skipped, or closed at the end: not shown again */
export function endGuide() {
  if (!guide.on) return;
  guide.on = false;
  guide.ghost = null;
  guide.kit = null;
  markSeen();
  changed();
}

/** Put away without counting as seen (the campus closed part way) */
export function resetGuide() {
  guide.on = false;
  guide.paused = false;
  guide.ghost = null;
  guide.kit = null;
  changed();
}

/** On to the next move without doing this one */
export function nextStep(s: PlayerState) {
  if (!guide.on) return;
  if (guide.at + 1 < STEPS.length) enter(guide.at + 1, s);
  else endGuide();
}

export function pauseGuide(paused: boolean) {
  if (guide.paused === paused) return;
  guide.paused = paused;
  changed();
}

/**
 * A frame of the guide: the ghost's clock, whether you've done the move,
 * the praise and then the next move. `above`: how high your feet are over
 * the ground under you.
 */
export function stepGuide(s: PlayerState, above: number, dt: number) {
  if (!guide.on || guide.paused) return;
  const step = stepAt(guide.at);
  guide.t += dt;
  const len = DEMO_LENGTH[step.id];
  if (len > 0) {
    guide.demoT += dt;
    if (guide.demoT > len + DEMO_REST) {
      guide.demoT -= len + DEMO_REST;
      // gone off from where it plays: it comes to wherever you are now
      if (guide.ghost && (farFrom(s, guide.ghost, 22) || behind(s, guide.ghost))) guide.ghost = ghostSpot(s, step.id);
    }
  }
  if (guide.kit && farFrom(s, guide.kit, 30) && step.id !== 'glide' && step.id !== 'jet' && !s.airborne) {
    guide.kit = kitSpot(s);
  }

  if (guide.cheer > 0) {
    guide.cheer -= dt;
    if (guide.cheer <= 0) enter(guide.at + 1, s);
    return;
  }
  if (step.id === 'hello') {
    if (guide.t >= HELLO) enter(guide.at + 1, s);
    return;
  }
  if (step.id === 'bye') {
    if (guide.t >= BYE) endGuide();
    return;
  }
  const was = guide.t - dt < STUCK && guide.t >= STUCK;
  if (didIt(step.id, s, above, guide.watch)) {
    guide.praise = PRAISE[guide.done % PRAISE.length];
    guide.done++;
    guide.cheer = CHEER;
    sfx('chime', s.x, s.y + 1.6, s.z);
    changed();
  } else if (was) changed();
}

/** Whether to offer going on without doing the move */
export const stuck = () => guide.on && guide.cheer <= 0 && guide.t >= STUCK && stepAt(guide.at).keys.length > 0 && stepAt(guide.at).id !== 'bye';
