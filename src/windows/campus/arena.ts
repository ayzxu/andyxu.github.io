/* arena — what a game on a court (hoopsGame.ts, tennisGame.ts) asks of you
   and the camera while it's on: a broadcast camera instead of the chase one,
   the keys steering relative to it, arcade speeds and jumps, a scripted
   flight (a dunk) that carries you through the air, and a pose for your
   arms. The Walker and the Runner (CampusScene.tsx) read it each frame.
   No THREE here beyond plain numbers, so the games stay testable. */

import { dunkAt, LIFT, type DunkId, type DunkWay } from './dunks';
import type { Party } from './celebrate';
import type { Dive, Stance } from './keeping';

export type ArenaPose =
  | 'none'
  | 'ballUp'
  | 'dunk'
  | 'cheer'
  | 'forehand'
  | 'backhand'
  | 'serve'
  | 'toss'
  | 'charge'
  // the 2-on-2: the ball bounced along, held in both hands, a chest pass or
  // a lob, a catch, a swipe at theirs, a two-handed shove, knocked back by
  // one, a jumper's follow-through, and hanging off the rim after a dunk
  | 'dribble'
  | 'hold'
  | 'pass'
  | 'lob'
  | 'catch'
  | 'swipe'
  | 'shove'
  | 'stagger'
  | 'release'
  | 'hang'
  /** down off it again: into the knees, the arms out for balance */
  | 'landed'
  /** volleyball and spikeball (lawn games): a forearm pass, an overhead
      set, a spike (the hitting arm cocked, then whipped through), a
      one-handed slap down onto a spikeball net, and a dive (a dig at full
      stretch, then back up onto the feet); and the low ready stance
      between touches (lawnMoves.ts has how each goes) */
  | 'ready'
  | 'bump'
  | 'set'
  | 'block'
  | 'spike'
  | 'slap'
  | 'dive'
  /** knocked onto your back by one that's been hammered down at you (sprawl.ts) */
  | 'floored'
  /** and after a point: a fist pumped, a few claps, bent over with the hands on the knees */
  | 'pump'
  | 'clap'
  | 'slump'
  /** a penalty shootout (penalty.ts): in goal, set and thrown across it
      (keeping.ts); off round the pitch after a goal, arms out like wings;
      and hands on the head, after one that didn't go in */
  | 'save'
  | 'soar'
  | 'rue'
  /** bent double, the hands on the knees and the head well down: somebody's coming over (the dunk contest) */
  | 'duck'
  /** and the rest of how a footballer carries on (celebrate.ts) */
  | Party;

/** Hanging off the rim: how far the hands are over the feet; and by the elbows, how far the rim is */
export const HANG_REACH = 2.12;
export const HOOK_REACH = 1.42;

/** How long into a pass, and a lob, the ball leaves your hands (seconds):
    the arms are out at full reach by then (runner.ts poseArena) */
export const PASS_RELEASE = 0.12;
export const LOB_RELEASE = 0.16;

/** Poses that play once and are over after this long (seconds) */
export const POSE_FOR: Partial<Record<ArenaPose, number>> = { pass: 0.5, lob: 0.58, catch: 0.3, swipe: 0.42, shove: 0.5, stagger: 0.75, release: 0.6 };

export type ArenaFlight = {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** how far over the straight line between them it arcs, metres */
  peak: number;
  t: number;
  /** seconds it takes */
  T: number;
  /** turns about the vertical, and head over heels, on the way */
  spin: number;
  flip: number;
  /** which way to face on the way */
  face: number;
  /** turns already made (a hang after a reverse: still back to the rim) */
  turned?: number;
  /** hanging off the rim, by the hands: the body swings under them */
  hang?: boolean;
  /** a dunk's: its own way up to the rim (dunks.ts); hanging after it, still the rim it's on */
  dunk?: DunkWay;
  /** which flight it is, if it's made anew each frame (the contest's, worked out from the clock) */
  of?: object;
};

export const arena = {
  on: false,
  /** the way "forward" on the keys goes (the camera's heading), view convention */
  yaw: 0,
  /** where the camera wants to be, and to look; and its field of view (0: as set) */
  cam: { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0 },
  /** the screen's width over its height (the scene keeps it up to date) */
  aspect: 0,
  /** how much of its height is behind the window's title bar, at the top (0 … 1: a phone's is see-through, over the picture) */
  covered: 0,
  /** cut straight to the camera asked for, this once, instead of easing there */
  cut: false,
  /** the camera's kept right where it's asked for (a game that moves it smoothly itself), not on its spring */
  tight: false,
  /** a jolt to the camera, decaying (a dunk, a smash) */
  shake: 0,
  /** pushed in toward what it's looking at, this instant (m) */
  punch: 0,
  /** top speed running, and with Shift held; jump speed (m/s up) */
  run: 6.4,
  sprint: 9,
  jump: 6.3,
  /** carried through the air on a script: you can't steer it */
  flight: null as ArenaFlight | null,
  /** your arms: a pose and seconds into it; which hand a swing's on */
  pose: 'none' as ArenaPose,
  poseT: 0,
  /** a way to face regardless of running (lined up on a shot), or null */
  face: null as number | null,
  /** a racket in your hand */
  racket: false,
  /** how big your figure is (1: 1.76 m tall), as the scene has it: how far up it reaches */
  size: 1,
  /** the dunk going down (how the arms go) */
  dunk: 'power' as DunkId,
  /** the hand the ball's bounced with (1 right, −1 left); the ball's height
      in the bounce, 0 on the floor … 1 in the hand; and a crossover under
      way, 0 … 1 (−1 none), from the other hand to this one */
  hand: 1 as 1 | -1,
  bounce: 1,
  cross: -1,
  /** in a dunk: the ball's gone out of your hands; and how much each is on it yet (left, right), if it's to be met in the air (null: they've had it all along) */
  lost: false,
  reach: null as [number, number] | null,
  /** a game indoors (the dunk contest): nothing of the campus is drawn, or in the camera's way */
  indoors: false,
  /** where your hands are (left, right), as the scene last drew them, and
      when (the game's clock): the ball held goes where they are */
  hands: [
    [0, 0, 0],
    [0, 0, 0],
  ] as [number, number, number][],
  handsAt: -1,
  /** the way each forearm points (elbow to palm), a unit vector: a ball in
      a hand sits out along it, against the palm, not through the fingers */
  arms: [
    [0, -1, 0],
    [0, -1, 0],
  ] as [number, number, number][],
  /** a game running you somewhere (to the ball that's yours): your legs go at
      this velocity whatever keys are down (they aim instead), while `on` */
  steer: { on: false, vx: 0, vz: 0 },
  /** a game showing something again (a replay): you're put where it says,
      each frame, whatever the keys and the ground say; `done`: this once
      more, then you're your own again */
  /** in goal: the dive you're in (keeping.ts), and how far it has you tipped
      over (radians, + to your left) */
  save: null as Dive | null,
  /** and before one: along the line, and how low you're set for it */
  stance: null as Stance | null,
  roll: 0,
  puppet: null as {
    x: number;
    y: number;
    z: number;
    facing: number;
    speed: number;
    airborne: boolean;
    done: boolean;
    /** where the legs are in their stride, if they're kept in step with something (radians) */
    stride?: number | null;
    /** the left foot, stuck to the floor there (its ankle), this much */
    plant?: { at: [number, number, number]; w: number } | null;
  } | null,
  /** how many times you've been put somewhere else altogether (another shot, another go): you're not eased there from where you were */
  leapt: 0,
  /** what your hand's on, a game says (contact.ts): a racket's face on the
      ball (`racket`), or a palm (`hand` 1 left, −1 right, 0 both, side by
      side), at (x, y, z), `w` of the way from the pose; asked for each
      frame (game clock `at`) */
  touch: { racket: false, hand: -1 as 1 | -1 | 0, x: 0, y: 0, z: 0, w: 0, at: -1, apart: 0.09, quick: false, /** `w`'s the game's to say, frame by frame (yourHands.ts), and it's a ball (radius r) that it's got under or behind this way */ exact: false, how: null as 'forearms' | 'fingers' | null, r: 0 },
  /** a ball your other hand's to keep out of the way of, going up to hit it with the right one (`r` 0: there isn't one) */
  clear: { x: 0, y: 0, z: 0, r: 0 },
  /** how high your arms go: from the waist to the shoulders and on to the palm, straight up (m; the figure drawn, whichever it is) */
  tall: 0.945,
  /** the game's had its frame already when you're posed (the lawn games): what it
      asks of your hands is for this frame, not left from the last */
  early: false,
  /** a game where you shuffle, back-pedal and lunge (volleyball): your feet
      are put down and left there, whichever way you face (lawnBody.ts), your
      eyes on `eyes`, and you're drawn `nudge` (m) from where you stand,
      reaching for something a step away */
  steps: false,
  eyes: null as [number, number, number] | null,
  nudge: { x: 0, z: 0 },
  /** and this much (m) lower than you'd be, into the knees, for a low one */
  stoop: 0,
  /** and your shoulders this much of the way round to the ball, to pass it (0 … 1) */
  square: 0,
};

/** Your hand (or racket) on a thing at (x, y, z) this frame, `w` of the way
    (both hands: each `apart` metres off it, either side) */
export function touchYou(x: number, y: number, z: number, w: number, racket: boolean, hand: 1 | -1 | 0 = -1, apart = 0.09, quick = false) {
  const t = arena.touch;
  t.x = x;
  t.y = y;
  t.z = z;
  t.w = w;
  t.racket = racket;
  t.hand = hand;
  t.apart = apart;
  t.quick = quick;
  t.exact = false;
  t.how = null;
  t.at = performance.now();
}

/** Hand you back to the ordinary camera and legs */
export function leaveArena() {
  arena.on = false;
  arena.lost = false;
  arena.reach = null;
  arena.indoors = false;
  arena.flight = null;
  arena.pose = 'none';
  arena.shake = 0;
  arena.punch = 0;
  arena.cam.fov = 0;
  arena.face = null;
  arena.racket = false;
  arena.cut = false;
  arena.tight = false;
  arena.cross = -1;
  arena.hand = 1;
  arena.handsAt = -1;
  arena.steer.on = false;
  arena.puppet = null;
  arena.save = null;
  arena.stance = null;
  arena.roll = 0;
  arena.touch.w = 0;
  arena.clear.r = 0;
  arena.early = false;
  arena.steps = false;
  arena.eyes = null;
  arena.nudge.x = arena.nudge.z = 0;
  arena.stoop = arena.square = 0;
}

/** A pose that plays once, over: back to none (the scene's clock keeps poseT) */
export function settlePose() {
  const d = POSE_FOR[arena.pose];
  if (d !== undefined && arena.poseT > d) setPose('none');
}

/** A pose for your arms (the scene fades into it from the last). A new one
    starts from the top; the same one again carries on, unless `lead` is
    given: then it starts again `lead` seconds before its moment (a lawn
    game's touch, see lawnMoves.ts LAWN_LEAD), so its wind-up plays first */
export function setPose(p: ArenaPose, lead?: number) {
  if (arena.pose !== p || lead !== undefined) {
    arena.pose = p;
    arena.poseT = -(lead ?? 0);
  }
}

/** Still on the floor (a dunk's last stride) */
export const flightDown = (f: ArenaFlight) => !!f.dunk && !f.hang && f.t < f.T * LIFT;
/** How fast up you're going as one ends (− down), and which way it leaves you facing (a reverse, the way it turned you) */
export const flightOut = (f: ArenaFlight): [number, number] => [f.dunk && !f.hang ? dunkAt(f, f.dunk, f.T)[3] : -0.5, f.face + ((f.turned ?? 0) + f.spin) * Math.PI * 2];

/** Where a scripted flight has you at time t (and how far through, 0…1) */
export function flightAt(f: ArenaFlight, t: number): [number, number, number, number] {
  const k = Math.min(1, Math.max(0, t / f.T));
  if (f.dunk && !f.hang) {
    const [x, y, z] = dunkAt(f, f.dunk, k * f.T);
    return [x, y, z, k];
  }
  // eased along, so the take-off's quick and the hang at the top lingers
  const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
  const u = 0.35 * k + 0.65 * e;
  const x = f.x0 + (f.x1 - f.x0) * u;
  const z = f.z0 + (f.z1 - f.z0) * u;
  const y = f.y0 + (f.y1 - f.y0) * u + f.peak * 4 * u * (1 - u);
  return [x, y, z, k];
}
