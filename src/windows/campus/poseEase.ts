/* poseEase — everyone else, from one thing they're doing into the next.

   crowdPose.ts works out how someone stands or walks or waves this frame,
   and nothing of how they were the frame before: stopping, setting off,
   raising a hand to talk, looking down at a phone or shaking a fist, they
   changed all at once. Here what was shown is kept, and when what they're
   doing changes (or, whatever the reason, a joint would jump further than
   a joint goes in a frame), the difference is carried over and let go of in
   a quarter of a second.

   Basketball players have their own, with the ball in it (npcMotion.ts).
   Anyone who wasn't drawn last frame just is how they are. */

import { Act, type Person } from './crowdSim';
import { motionClock, type PoseLike } from './npcMotion';

type State = {
  frame: number;
  /** what they were doing */
  gait: number;
  react: Act;
  move: string;
  phone: boolean;
  /** as worked out last frame, as shown, and what's being let go of */
  was: Float64Array;
  off: Float64Array;
  k: number;
  T: number;
};

const N = 20;
const states = new WeakMap<Person, State>();
const now = new Float64Array(N);

function each(o: PoseLike, f: (v: number, i: number) => number) {
  let i = 0;
  for (const l of [o.legL, o.legR, o.armL, o.armR]) {
    l.rx = f(l.rx, i++);
    l.rz = f(l.rz, i++);
    l.bend = f(l.bend, i++);
    l.end = f(l.end, i++);
  }
  o.nod = f(o.nod, i++);
  o.turn = f(o.turn, i++);
  o.lean = f(o.lean, i++);
  o.lift = f(o.lift, i++);
}

/** How long the going over takes (s) */
const timeFor = (was: State, react: Act, move: string, rocked: boolean) => {
  // (a punch: there and then)
  if (rocked) return 0.045;
  // (caught off guard, or going over: quick; a hit at a ball, quicker)
  if (react === Act.Knocked || react === Act.Down) return 0.1;
  if (react === Act.Dodge || react === Act.Stagger) return 0.14;
  if (move !== was.move) return 0.12;
  return 0.26;
};

/** The furthest a joint goes in a frame of its own accord: this, and so much a second */
const FLICK = 0.12;
const QUICKEST = 17;
/** (and hitting a ball) */
const QUICKEST_PLAY = 34;

/**
 * Someone's pose this frame, eased from what was shown. `down`: how far
 * over they are (0 upright … 1 on the ground): the ground's where it is
 * for them, so how high the body is isn't eased.
 */
export function easePose(w: Person, o: PoseLike, dt: number, down = 0) {
  const gait = w.gait > 0.15 && !w.fall ? 1 : 0;
  const phone = w.kind === 'walk' && w.pause > 0;
  const move = w.play?.move ?? '';
  each(o, (v, i) => (now[i] = v));
  let st = states.get(w);
  if (!st) states.set(w, (st = { frame: -10, gait, react: w.react, move, phone, was: new Float64Array(N), off: new Float64Array(N), k: 1, T: 0.26 }));
  if (st.frame < motionClock.frame - 1) {
    st.off.fill(0);
    st.k = 1;
  } else {
    let jump = gait !== st.gait || w.react !== st.react || move !== st.move || phone !== st.phone;
    const most = FLICK + (w.play ? QUICKEST_PLAY : QUICKEST) * dt;
    for (let i = 0; !jump && i < N; i++) jump = Math.abs(now[i] - st.was[i]) > most;
    if (jump) {
      // (what was shown: as it was worked out, and what was still being let go of)
      const left = 1 - st.k * st.k * (3 - 2 * st.k);
      for (let i = 0; i < N; i++) st.off[i] = st.was[i] + st.off[i] * left - now[i];
      st.k = 0;
      st.T = timeFor(st, w.react, move, w.react === Act.Stagger && !!w.rocked);
    }
  }
  st.frame = motionClock.frame;
  st.gait = gait;
  st.react = w.react;
  st.move = move;
  st.phone = phone;
  st.was.set(now);
  if (st.k >= 1) return;
  st.k = Math.min(1, st.k + dt / st.T);
  const left = 1 - st.k * st.k * (3 - 2 * st.k);
  const off = st.off;
  // (the last two are the body's tip and height)
  each(o, (v, i) => v + off[i] * left * (i >= N - 2 ? 1 - Math.min(1, down * 4) : 1));
}
