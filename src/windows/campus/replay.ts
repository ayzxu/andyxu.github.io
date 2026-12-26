/* replay — a game's last few seconds, kept as they're played and shown again.

   A game that wants replays (the volleyball, the 2-on-2) makes one of these
   and calls `record` every frame it's live: the ball, you, and the players
   in the crowd it names (a handful of numbers each: where they are, how
   they're turned, how far into which move). When something's worth seeing
   again the game calls `start`, and from then on `step` instead of its own
   frame: everyone and the ball are put back as they were, eased between the
   frames kept, at whatever pace the game sets the world's clock to (so the
   slow motion is the game's to shape), from wherever the game puts the
   camera. Nothing's live while it runs. It ends on the last frame kept, the
   one it cut in at, so the game goes on from exactly where it stopped.

   You're drawn where the tape has you through `arena.puppet` (the scene
   puts you there, whatever the keys and the ground say), your arms and any
   scripted flight (a dunk) through the arena's own pose fields. */

import { arena, type ArenaFlight, type ArenaPose } from './arena';
import type { Ball } from './ballPhysics';
import type { Person } from './crowdSim';
import { setMove, type Move } from './fieldPlay';
import { heldBy } from './npcMotion';
import { sim } from './sim';

/** how many frames are kept, and the least of the game's clock between two
    (s): six seconds at least, however fast the screen and however slowed
    the world (a dunk's slow motion is a lot of frames of very little) */
const TAPE = 600;
const GAP = 0.01;

/** what's kept of a player in the crowd (all numbers), then their home (3) and their play */
const KEPT = ['x', 'z', 'y', 'hop', 'yaw', 'spin', 'spinRate', 'vy', 'fall', 'fallBack', 'gaze', 'react', 'reactT', 'phase', 'stride', 'pace', 'gait', 'rx', 'rz', 'ox', 'oz', 'vx', 'vz', 'pause'] as const;
/** (the first few are eased between frames; yaw the short way round; the rest are as they were) */
const EASED = 4;
const YAW = 4;
const HOME = KEPT.length;
const PLAY = HOME + 3;
/** their play: pace, t, tx, tz, speed, face, hand, bounce, cross */
const PLAY_T = PLAY + 1;
const PLAY_FACE = PLAY + 5;
const PLAY_HAND = PLAY + 6;
const EACH = PLAY + 9;

/** the ball: where, how it's moving and spinning */
const BALL = 12;
/** you: x, y, z, facing, speed, seconds into your pose, the dribbling hand, the bounce, a crossover */
const YOU = 9;

type Frame = {
  t: number;
  ball: Float64Array;
  held: Ball['held'];
  /** which of the cast has both hands on it (−1: nobody) */
  holder: number;
  /** whose it is (the 2-on-2's ball): one of the cast, or you (−2), or nobody's (−1) */
  has: number;
  you: Float64Array;
  air: boolean;
  pose: ArenaPose;
  face: number | null;
  dunk: typeof arena.dunk;
  flight: ArenaFlight | null;
  who: Float64Array;
  moves: (Move | null)[];
  styles: (typeof arena.dunk | undefined)[];
  extra: Float64Array;
};

export type ReplayOpts = {
  /** how many of the crowd it keeps, and who they are now (null: nobody there) */
  cast: number;
  who: (j: number) => Person | null;
  ball: () => Ball | null;
  /** the game's own numbers, each frame: how many, kept, and put back (`k` of the way from a to b) */
  extra?: number;
  keep?: (x: Float64Array) => void;
  put?: (a: Float64Array, b: Float64Array, k: number) => void;
};

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** Whether plays are shown again at all: a setting (Highlight replays), and
    only that. (It used to be the system's reduced motion too, so on a
    machine set to that there never was one, and nothing to say why. With it
    on, the camera's still spared the jolts: CampusScene.tsx arenaCamera.) */
export const replays = { on: true };
export const noReplays = () => !replays.on;

export function makeReplay(o: ReplayOpts) {
  const tape: Frame[] = [];
  const st = {
    on: false,
    /** where it's up to on the game's clock, from where, to where */
    t: 0,
    t0: 0,
    end: 0,
    /** the frame it's at */
    i: 0,
    /** real seconds it's been running */
    real: 0,
    /** whose the ball is, as shown now: one of the cast, or you (−2), or nobody's (−1) */
    has: -1,
  };
  /** your flight as it was when it cut in (the game's own: put back, not a copy) */
  let liveFlight: ArenaFlight | null = null;
  /** the flight you're shown on now */
  let shown: ArenaFlight | null = null;

  const blank = (): Frame => ({
    t: 0,
    ball: new Float64Array(BALL),
    held: null,
    holder: -1,
    has: -1,
    you: new Float64Array(YOU),
    air: false,
    pose: 'none',
    face: null,
    dunk: arena.dunk,
    flight: null,
    who: new Float64Array(o.cast * EACH),
    moves: Array.from({ length: o.cast }, () => null),
    styles: Array.from({ length: o.cast }, () => undefined),
    extra: new Float64Array(o.extra ?? 0),
  });

  /** the frame just played: kept or not, it's the one a replay cuts in at and ends on */
  const now = { clock: -1, x: 0, y: 0, z: 0, facing: 0, speed: 0, air: false };

  /** This frame, kept (unless the last one kept was only a moment ago): the
      game's clock, and you (where, which way, how fast over the ground, off it) */
  function record(clock: number, x: number, y: number, z: number, facing: number, speed: number, air: boolean) {
    if (st.on) return;
    Object.assign(now, { clock, x, y, z, facing, speed, air });
    const n = tape.length;
    if (n && clock - tape[n - 1].t < GAP) return;
    keep(clock, x, y, z, facing, speed, air);
  }

  function keep(clock: number, x: number, y: number, z: number, facing: number, speed: number, air: boolean) {
    const b = o.ball();
    if (!b) return;
    const s = tape.length >= TAPE ? tape.shift()! : blank();
    s.t = clock;
    // (where it's drawn, on its way from one pair of hands to the next)
    s.ball[0] = b.x + (b.shift?.[0] ?? 0);
    s.ball[1] = b.y + (b.shift?.[1] ?? 0);
    s.ball[2] = b.z + (b.shift?.[2] ?? 0);
    s.ball[3] = b.vx;
    s.ball[4] = b.vy;
    s.ball[5] = b.vz;
    s.ball[6] = b.wx;
    s.ball[7] = b.wy;
    s.ball[8] = b.wz;
    // (and where it was, for the game to go on from)
    s.ball[9] = b.x;
    s.ball[10] = b.y;
    s.ball[11] = b.z;
    s.held = b.held;
    s.holder = -1;
    s.has = b.held === 'you' ? -2 : -1;
    s.you[0] = x;
    s.you[1] = y;
    s.you[2] = z;
    s.you[3] = facing;
    s.you[4] = speed;
    s.you[5] = arena.poseT;
    s.you[6] = arena.hand;
    s.you[7] = arena.bounce;
    s.you[8] = arena.cross;
    s.air = air;
    s.pose = arena.pose;
    s.face = arena.face;
    s.dunk = arena.dunk;
    // (a copy of its own: a frame used before may have held another flight's `hang`)
    s.flight = arena.flight ? { ...arena.flight } : null;
    for (let j = 0; j < o.cast; j++) {
      const w = o.who(j);
      const p = w?.play;
      s.moves[j] = p ? p.move : null;
      if (!w || !p) continue;
      if (heldBy.get(w) === b) s.holder = j;
      if (b.held === w) s.has = j;
      const at = j * EACH;
      const n = w as unknown as Record<string, number>;
      for (let k = 0; k < KEPT.length; k++) s.who[at + k] = n[KEPT[k]];
      s.who[at + HOME] = w.home[0];
      s.who[at + HOME + 1] = w.home[1];
      s.who[at + HOME + 2] = w.home[2];
      s.who[at + PLAY] = p.pace;
      s.who[at + PLAY_T] = p.t;
      s.who[at + PLAY + 2] = p.tx;
      s.who[at + PLAY + 3] = p.tz;
      s.who[at + PLAY + 4] = p.speed;
      s.who[at + PLAY_FACE] = p.face;
      s.who[at + PLAY_HAND] = p.hand ?? NaN;
      s.who[at + PLAY_HAND + 1] = p.bounce ?? NaN;
      s.who[at + PLAY_HAND + 2] = p.cross ?? NaN;
      s.styles[j] = p.style;
    }
    o.keep?.(s.extra);
    tape.push(s);
  }

  /** Everyone and the ball put as they were, `k` of the way from one frame to the next */
  function show(a: Frame, b: Frame, k: number, last = false) {
    const ball = o.ball();
    if (ball) {
      ball.x = mix(a.ball[0], b.ball[0], k);
      ball.y = mix(a.ball[1], b.ball[1], k);
      ball.z = mix(a.ball[2], b.ball[2], k);
      ball.wx = a.ball[6];
      ball.wy = a.ball[7];
      ball.wz = a.ball[8];
      if (ball.shift) ball.shift = undefined;
      st.has = last ? -1 : a.has;
      if (last) {
        // (its own again: in whoever's hands, or on its way)
        ball.held = a.held;
        ball.x = a.ball[9];
        ball.y = a.ball[10];
        ball.z = a.ball[11];
        ball.vx = a.ball[3];
        ball.vy = a.ball[4];
        ball.vz = a.ball[5];
      } else {
        ball.held = 'script';
        ball.vx = ball.vy = ball.vz = 0;
      }
    }
    arena.puppet = {
      x: mix(a.you[0], b.you[0], k),
      y: mix(a.you[1], b.you[1], k),
      z: mix(a.you[2], b.you[2], k),
      facing: turn(a.you[3], b.you[3], k),
      speed: mix(a.you[4], b.you[4], k),
      airborne: a.air,
      done: last,
    };
    const samePose = b.pose === a.pose && b.you[5] >= a.you[5];
    arena.pose = a.pose;
    arena.poseT = samePose ? mix(a.you[5], b.you[5], k) : a.you[5];
    arena.hand = a.you[6] < 0 ? -1 : 1;
    arena.bounce = samePose ? mix(a.you[7], b.you[7], k) : a.you[7];
    arena.cross = a.you[8];
    arena.face = a.face;
    arena.dunk = a.dunk;
    if (last) arena.flight = liveFlight;
    else if (!a.flight) arena.flight = null;
    else {
      // (through the air on a script, a dunk: as far through it as it was.
      // One flight is one object for as long as it lasts, as it was when it
      // was played: the scene eases your body over whenever it's a new one,
      // and a new one every frame would leave you where you stood)
      const af = a.flight;
      const same = (g: ArenaFlight | null) => !!g && g.T === af.T && g.x0 === af.x0 && g.z0 === af.z0 && !!g.hang === !!af.hang;
      const f = same(shown) ? Object.assign(shown!, af) : { ...af };
      shown = f;
      if (same(b.flight) && b.flight!.t >= af.t) f.t = mix(af.t, b.flight!.t, k);
      arena.flight = f;
    }
    for (let j = 0; j < o.cast; j++) {
      const w = o.who(j);
      if (!w) continue;
      if (ball) {
        if (a.holder === j) heldBy.set(w, ball);
        else if (heldBy.get(w) === ball) heldBy.delete(w);
      }
      const p = w.play;
      const move = a.moves[j];
      if (!p || !move) continue;
      const at = j * EACH;
      const same = b.moves[j] === move;
      const n = w as unknown as Record<string, number>;
      for (let i = 0; i < KEPT.length; i++) {
        const va = a.who[at + i];
        n[KEPT[i]] = !same || i > YAW ? va : i === YAW ? turn(va, b.who[at + i], k) : i < EASED ? mix(va, b.who[at + i], k) : va;
      }
      for (let i = 0; i < 3; i++) w.home[i] = same ? mix(a.who[at + HOME + i], b.who[at + HOME + i], k) : a.who[at + HOME + i];
      // (a new move fades in from the last, as it did)
      if (p.move !== move) setMove(w, move);
      const ta = a.who[at + PLAY_T];
      const tb = b.who[at + PLAY_T];
      p.pace = a.who[at + PLAY];
      p.t = same && tb >= ta ? mix(ta, tb, k) : ta;
      p.tx = a.who[at + PLAY + 2];
      p.tz = a.who[at + PLAY + 3];
      p.speed = a.who[at + PLAY + 4];
      p.face = same ? turn(a.who[at + PLAY_FACE], b.who[at + PLAY_FACE], k) : a.who[at + PLAY_FACE];
      const hand = a.who[at + PLAY_HAND];
      if (Number.isFinite(hand)) p.hand = hand < 0 ? -1 : 1;
      const bounce = a.who[at + PLAY_HAND + 1];
      const bounceB = b.who[at + PLAY_HAND + 1];
      if (Number.isFinite(bounce)) p.bounce = same && Number.isFinite(bounceB) ? mix(bounce, bounceB, k) : bounce;
      const cross = a.who[at + PLAY_HAND + 2];
      if (Number.isFinite(cross)) p.cross = cross;
      if (a.styles[j] !== undefined) p.style = a.styles[j];
    }
    o.put?.(a.extra, b.extra, last ? 0 : k);
  }

  /** From `from` on the game's clock (or as far back as there is) to now. False: not enough kept to be worth showing */
  function start(from: number, least = 0.8): boolean {
    if (st.on) return false;
    // (the frame just played is the one it ends on, exactly: kept now if it wasn't)
    if (tape.length && now.clock > tape[tape.length - 1].t) keep(now.clock, now.x, now.y, now.z, now.facing, now.speed, now.air);
    const n = tape.length;
    if (n < 2) return false;
    const end = tape[n - 1].t;
    const t0 = Math.max(tape[0].t, from);
    if (end - t0 < least) return false;
    st.on = true;
    st.t = st.t0 = t0;
    st.end = end;
    st.i = 0;
    st.real = 0;
    liveFlight = arena.flight;
    while (st.i + 2 < n && tape[st.i + 1].t <= t0) st.i++;
    show(tape[st.i], tape[st.i + 1], 0);
    return true;
  }

  /** Your arms in the frames kept from `from` to `to` put into `pose`,
      `at(t)` seconds in (or as far in as they were, if that's further).
      Played, a press can come so late your arms are only on their way as
      the ball's struck, and nobody sees it; slowed right down, everybody does */
  function repose(from: number, to: number, pose: Frame['pose'], at: (t: number) => number) {
    for (const f of tape) {
      if (f.t < from || f.t > to) continue;
      f.you[5] = f.pose === pose ? Math.max(f.you[5], at(f.t)) : at(f.t);
      f.pose = pose;
    }
  }

  /** Its end: everything as it was when it cut in (the last frame kept), and the world's clock its own */
  function stop() {
    if (!st.on) return;
    const last = tape[tape.length - 1];
    show(last, last, 0, true);
    st.on = false;
    liveFlight = null;
    shown = null;
    tape.length = 0;
    sim.rate = 1;
  }

  /** On by dt of the game's clock (`skip`: that's enough of that). False once it's over, everything put back */
  function step(dt: number, skip: boolean): boolean {
    if (!st.on) return false;
    st.real += dt / Math.max(sim.rate, 0.05);
    if (skip && st.real > 0.5) st.t = st.end;
    else st.t += dt;
    const n = tape.length;
    if (st.t >= st.end || n < 2) {
      stop();
      return false;
    }
    while (st.i + 2 < n && tape[st.i + 1].t <= st.t) st.i++;
    const a = tape[st.i];
    const b = tape[st.i + 1];
    show(a, b, Math.max(0, Math.min(1, (st.t - a.t) / Math.max(1e-6, b.t - a.t))));
    return true;
  }

  /** Forget it all, putting nothing back (the players are new, or gone) */
  function drop() {
    if (st.on) {
      sim.rate = 1;
      arena.puppet = null;
    }
    st.on = false;
    liveFlight = null;
    shown = null;
    tape.length = 0;
    now.clock = -1;
  }

  return { st, record, start, step, stop, repose, drop, frames: () => tape.length };
}
