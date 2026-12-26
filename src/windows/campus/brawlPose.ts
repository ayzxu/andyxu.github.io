/* brawlPose — how a punch and a kick look (brawl.ts has when, and at whom).

   Each is a few whole-body drawings and the time each is got to: hands up;
   wound back; thrown, all the way out, sooner than you can follow; held
   there; and back to hands up. What makes one look like it means it is the
   rest of you. The shoulder goes in behind the fist, and the other hand
   stays at the chin; for the cross the hips come round and the back heel
   lifts (and the arm comes back in across the chest by as much as the
   shoulders have turned, or it'd be thrown out to the side); for the kick you coil, turn side on, lean right back from it,
   and carry on all the way round.

   It's laid over the run: thrown on the move, the legs go on running and
   it's all from the waist up. bodyFlow.ts eases you into each from however
   you were. */

import { BLOWS, LINK, brawl, type Blow } from './brawl';
import type { Rig } from './runner';

/** The joints of a drawing: each leg (hip forward/back, out to the side, knee, ankle), the waist
    (forward, round, over), each arm (forward/back, out to the side, elbow), the head (down, round),
    and all of you: turned, tipped back, tipped to the side */
const enum J {
  HipL, OutL, KneeL, AnkL,
  HipR, OutR, KneeR, AnkR,
  Bend, Twist, Side,
  ArmL, ArmOutL, ElbL,
  ArmR, ArmOutR, ElbR,
  Nod, Look,
  Turn, Tip, Roll,
}
const N = 22;
type Drawing = readonly number[];

//                    hipL   out   knee  ank    hipR  out    knee  ank   bend  twist  side   armL  out   elb    armR  out    elb    nod   look   turn  tip   roll
const GUARD: Drawing = [-0.42, 0.1, 0.5, -0.05, 0.3, -0.14, 0.52, -0.3, 0.14, -0.34, 0, -0.85, 0.1, -1.95, -0.7, -0.2, -2.2, 0.06, 0.32, 0, 0, 0];
const JAB: Drawing = [-0.62, 0.08, 0.5, 0.1, 0.44, -0.14, 0.4, -0.5, 0.2, -0.86, 0.02, -1.66, 0.66, -0.04, -0.62, -0.22, -2.35, 0.1, 0.78, 0, 0, 0];
const LOAD: Drawing = [-0.36, 0.1, 0.52, -0.1, 0.3, -0.16, 0.66, -0.3, 0.12, -0.72, -0.04, -0.95, 0.06, -1.8, -0.35, -0.5, -2.3, 0.05, 0.66, 0, 0, 0];
const CROSS: Drawing = [-0.72, 0.1, 0.72, 0.02, 0.56, -0.05, 0.42, -0.72, 0.24, 0.92, -0.05, -0.6, 0.28, -2.3, -1.72, -0.74, -0.03, 0.02, -0.8, 0, 0, 0];
const COIL: Drawing = [-0.34, 0.1, 0.72, -0.35, -0.1, -0.25, 1.0, 0.2, 0.3, -0.62, 0.02, -0.95, 0.35, -1.7, -0.15, -0.75, -1.5, 0.1, 0.5, -0.45, 0, 0];
const CHAMBER: Drawing = [-0.12, 0.12, 0.3, -0.2, -1.0, -0.9, 2.05, 0.3, 0.12, 0.2, -0.2, -0.8, 0.5, -1.7, 0.1, -0.7, -1.0, 0, -0.55, 0.85, 0, -0.22];
const KICK: Drawing = [0.05, 0.36, 0.08, 0.05, -0.12, -1.5, 0.02, 0.55, 0.05, -0.3, -0.42, -0.95, 0.55, -1.6, 0.55, -0.75, -0.35, 0.05, -1.15, 1.5, 0, -0.36];
const ROUND: Drawing = [-0.1, 0.16, 0.4, -0.2, -0.35, -0.85, 0.85, 0.2, 0.12, 0.35, -0.12, -0.6, 0.7, -1.1, -0.5, -0.8, -0.9, 0.08, 0.1, 4.3, 0, -0.12];
const DOWN: Drawing = [-0.5, 0.14, 0.72, -0.2, 0.34, -0.2, 0.72, -0.3, 0.26, -0.2, 0, -0.75, 0.3, -1.7, -0.5, -0.45, -1.7, 0.08, 0.2, 2 * Math.PI, 0, 0];
const FLY_IN: Drawing = [-0.7, 0.1, 1.7, 0.4, -1.15, -0.1, 1.9, 0.2, 0.2, 0.2, 0, -0.7, 0.4, -1.5, 0.2, -0.6, -1.1, 0, 0, 0, 0, 0];
const FLYING: Drawing = [-0.75, 0.16, 2.1, 0.6, -1.62, -0.03, 0.03, 0.3, 0.12, 0.5, 0, -0.9, 0.55, -1.2, 0.75, -0.55, -0.5, 0.18, -0.2, 0, -0.42, 0];

/** How it goes between two: slow then quick (a wind-up let go), or quick then slow (a fist getting there) */
type Ease = 'in' | 'out' | 'both';
type Key = [at: number, as: Drawing, how?: Ease];
const KEYS: Record<Blow, readonly Key[]> = {
  jab: [[0, GUARD], [0.05, JAB, 'out'], [0.11, JAB], [0.27, GUARD, 'both']],
  cross: [[0, LOAD], [0.03, LOAD], [0.09, CROSS, 'out'], [0.16, CROSS], [0.38, GUARD, 'both']],
  kick: [[0, COIL], [0.08, COIL], [0.14, CHAMBER, 'in'], [0.195, KICK, 'out'], [0.29, KICK], [0.45, ROUND, 'in'], [0.6, DOWN, 'out'], [0.74, DOWN]],
  air: [[0, FLY_IN], [0.03, FLY_IN], [0.09, FLYING, 'out'], [0.36, FLYING], [0.46, FLY_IN, 'both']],
};
const eased = (k: number, how: Ease = 'both') => (how === 'in' ? k * k : how === 'out' ? 1 - (1 - k) ** 3 : k * k * (3 - 2 * k));

const now = new Float64Array(N);
/** How a blow has you, `t` into it */
export function blowAt(blow: Blow, t: number): Float64Array {
  const keys = KEYS[blow];
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
  const [t0, a] = keys[i];
  const [t1, b, how] = keys[Math.min(i + 1, keys.length - 1)];
  const k = t1 > t0 ? eased(Math.max(0, Math.min(1, (t - t0) / (t1 - t0))), how) : 0;
  for (let j = 0; j < N; j++) now[j] = a[j] + (b[j] - a[j]) * k;
  return now;
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** What of a blow isn't in the joints: how far round you've turned, how far you're tipped back, and over to your right (rad) */
export type BlowTurn = { turn: number; tip: number; roll: number };
const out: BlowTurn = { turn: 0, tip: 0, roll: 0 };

/**
 * A blow over the top of the run: `t` into it, `speed` how fast you're
 * going (at a run your legs are the run's), `up` in the air, `look` how
 * far up (+) the view's looking, and `own` that it's from your own eyes
 * (your fists are held up where you can see them). What's left for the
 * root to do is returned.
 */
export function poseBlow(rig: Rig, blow: Blow, t: number, speed: number, up: boolean, look = 0, own = false): BlowTurn {
  const v = blowAt(blow, t);
  const legs = blow === 'kick' || blow === 'air' ? 1 : up ? 0 : 1 - Math.max(0, Math.min(1, (speed - 2.4) / 2));
  const [hl, hr] = rig.hip;
  if (legs > 0) {
    hl.rotation.x = mix(hl.rotation.x, v[J.HipL], legs);
    hl.rotation.z = mix(hl.rotation.z, v[J.OutL], legs);
    rig.knee[0].rotation.x = mix(rig.knee[0].rotation.x, v[J.KneeL], legs);
    rig.ankle[0].rotation.x = mix(rig.ankle[0].rotation.x, v[J.AnkL], legs);
    hr.rotation.x = mix(hr.rotation.x, v[J.HipR], legs);
    hr.rotation.z = mix(hr.rotation.z, v[J.OutR], legs);
    rig.knee[1].rotation.x = mix(rig.knee[1].rotation.x, v[J.KneeR], legs);
    rig.ankle[1].rotation.x = mix(rig.ankle[1].rotation.x, v[J.AnkR], legs);
  }
  rig.pelvis.rotation.y = mix(rig.pelvis.rotation.y, v[J.Twist] * 0.35, legs);
  rig.spine.rotation.set(v[J.Bend] - look * 0.35, v[J.Twist], v[J.Side]);
  rig.neck.rotation.x = v[J.Nod];
  rig.neck.rotation.y = v[J.Look];
  const lift = look * 0.5 + (own && blow !== 'kick' ? 0.24 : 0);
  rig.fist[0] = rig.fist[1] = 1;
  rig.shoulder[0].rotation.set(v[J.ArmL] - lift, 0, v[J.ArmOutL]);
  rig.elbow[0].rotation.set(v[J.ElbL], 0, 0);
  rig.shoulder[1].rotation.set(v[J.ArmR] - lift, 0, v[J.ArmOutR]);
  rig.elbow[1].rotation.set(v[J.ElbR], 0, 0);
  out.turn = v[J.Turn];
  out.tip = v[J.Tip];
  out.roll = v[J.Roll];
  return out;
}

/** How far into which blow you're to be drawn, or null when you're not at it: the last
    one's hands still up for a moment after it, in case there's another */
export function yourBlow(speed: number): { blow: Blow; t: number } | null {
  if (brawl.on) return { blow: brawl.blow, t: brawl.t };
  if (brawl.since < LINK && speed < 2.4 && brawl.blow !== 'air' && brawl.n > 0) return { blow: brawl.blow, t: BLOWS[brawl.blow].len };
  return null;
}
