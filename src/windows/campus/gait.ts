/* gait — a stride, from a stroll to a flat-out sprint: where each leg's
   joints are at any moment of it, and how high the hips ride.

   A foot on the ground stays where it was put down: while it's planted it
   goes back under you at exactly the speed you're going over the ground,
   and the leg is solved to reach it, heel first, then flat, then up onto
   the toe. How long it's down for follows from that: over half the stride
   walking (both feet down at once, in between), a fifth of it sprinting
   (both off the ground, in between). Once it's off, the leg swings through
   on curves that leave and meet the planted ones at the same speed, so no
   joint ever jumps: not at the toe leaving the ground, nor at the heel
   coming down.

   The hips go over the planted leg like a pendulum, walking; running, they
   sink onto it as onto a spring and fly between one foot and the next, as
   high as the time in the air makes it.

   Pure numbers: runner.ts puts them on the body. Angles are the rig's own:
   + swings the thigh back, + folds the knee, + points the toe down. */

/** The leg being walked on (m): thigh, shin, the ankle over the sole, and
    how far the toe is ahead of the ankle and the heel behind it */
export type LegSize = { thigh: number; shin: number; foot: number; toe: number; heel: number };

export type Leg = { hip: number; knee: number; ankle: number };

/** One stride, at one speed */
export type Stride = {
  leg: LegSize;
  /** strides a second */
  cadence: number;
  /** the share of a stride each foot is down for */
  duty: number;
  /** how far (m) ahead of the hips a foot comes down, and behind them it leaves the ground */
  ahead: number;
  behind: number;
  /** the foot's tip as the heel comes down (toe up), and as the toe leaves (toe down), rad */
  strike: number;
  push: number;
  /** the hip joints' height at the change from foot to foot, and how far they rise over (or sink onto) the planted leg, and fly */
  height: number;
  vault: number;
  sink: number;
  flight: number;
  /** the swing: the knee at its most folded, and how far through that is;
      the thigh as it passes, and at its highest in front; the foot's angle
      to the shin on the way */
  fold: number;
  foldAt: number;
  pass: number;
  high: number;
  cocked: number;
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Strides a second at a speed (m/s) */
export const cadenceAt = (speed: number) => (speed < 0.05 ? 0 : Math.min(2.15, 0.85 + 0.12 * speed));

/** The straightest a leg gets, as a share of its length (dead straight, the
    knee snaps): walking, and landing on it at a run */
const STRAIGHT = 0.992;
const LANDING = 0.98;
const G = 9.8;

/** How far over the ground the ankle is, and how far it's gone forward,
    with the foot tipped by `f` about its toe (+) or its heel (−) */
function rolled(leg: LegSize, f: number): { up: number; on: number } {
  const c = Math.cos(f);
  const s = Math.sin(f);
  return f >= 0 ? { up: leg.toe * s + leg.foot * c, on: leg.toe * (1 - c) + leg.foot * s } : { up: -leg.heel * s + leg.foot * c, on: -leg.heel * (1 - c) + leg.foot * s };
}

/** The stride for a speed (m/s), at so many strides a second */
export function strideAt(speed: number, leg: LegSize, steps = cadenceAt(speed)): Stride {
  const v = Math.max(0.05, speed);
  const run = smooth(2, 5.2, v);
  const sprint = smooth(7.5, 11.5, v);
  const cadence = Math.max(0.0001, steps || cadenceAt(v));
  const over = v / cadence;
  // on the ground for as long as the foot can stay under you
  const size = (leg.thigh + leg.shin) / 0.86;
  const span = mix(0.82, 0.84, run) * size + 0.08 * sprint;
  const duty = Math.max(0.12, Math.min(0.62, span / over));
  const travel = duty * over;
  const lead = mix(0.4, 0.33, run);
  const ahead = travel * lead;
  const behind = travel - ahead;
  // (little steps hardly tip the foot)
  const step = smooth(0.1, 0.7, travel);
  const strike = -mix(0.26, 0.06, run) * step;
  const push = mix(0.72, 0.95, run) * step;
  const reach = mix(STRAIGHT, LANDING, run) * (leg.thigh + leg.shin);
  const down = rolled(leg, strike);
  const off = rolled(leg, push);
  const over1 = down.up + Math.sqrt(Math.max(0, reach * reach - (ahead + down.on) ** 2));
  const over2 = off.up + Math.sqrt(Math.max(0, reach * reach - (behind - off.on) ** 2));
  const T = 1 / cadence;
  // in the air between feet, and so how fast they leave the ground and how
  // far they sink onto the next leg to be thrown up again
  const air = Math.max(0, 0.5 - duty) * T;
  const flight = (G * air * air) / 8;
  const sink = Math.min(0.032, ((G * air) / 2) * ((duty * T) / Math.PI));
  const vault = 0.045 * smooth(0.5, 0.6, duty) * step;
  // (never up on a leg that's dead straight as they go over it)
  const tall = leg.foot + reach - vault - 0.03 * run;
  // (a jog has the feet clear the ground as a run does)
  const jog = smooth(0.56, 0.36, duty);
  return {
    leg,
    cadence,
    duty,
    ahead,
    behind,
    strike,
    push,
    height: Math.min(over1, over2, tall),
    vault,
    sink,
    flight,
    fold: (mix(1.1, 1.65, jog) + 0.12 * run + 0.3 * sprint) * mix(0.6, 1, step),
    foldAt: mix(0.36, 0.42, run),
    pass: mix(-0.24, -0.2, run) * mix(0.6, 1, step),
    high: (mix(-0.58, -0.74, jog) - 0.3 * sprint) * mix(0.5, 1, step),
    cocked: mix(-0.14, 0.04, run),
  };
}

/** How high the hip joints are over the ground, `c` (0 … 1) of the way
    through the stride of either leg (it's the same for both) */
export function hipHeight(s: Stride, c: number): number {
  const half = ((c % 0.5) + 0.5) % 0.5;
  if (s.duty >= 0.5) return s.height + (s.vault / 2) * (1 + Math.cos(4 * Math.PI * (half - s.duty / 2)));
  if (half < s.duty) return s.height - s.sink * Math.sin((Math.PI * half) / s.duty);
  const u = (half - s.duty) / (0.5 - s.duty);
  return s.height + s.flight * 4 * u * (1 - u);
}

/** The leg that puts the ankle `back` behind the hip joint and `down` below it, into `out` */
function solve(leg: LegSize, back: number, down: number, out: Leg, most = STRAIGHT + 0.002) {
  const { thigh: T, shin: S } = leg;
  const L = Math.min(most * (T + S), Math.max(Math.abs(T - S) + 0.02, Math.hypot(back, down)));
  const bend = Math.PI - Math.acos(Math.max(-1, Math.min(1, (T * T + S * S - L * L) / (2 * T * S))));
  const atHip = Math.acos(Math.max(-1, Math.min(1, (T * T + L * L - S * S) / (2 * T * L))));
  out.hip = Math.atan2(back, down) - atHip;
  out.knee = bend;
}

/** The planted leg, `k` (0 the heel coming down … 1 the toe leaving) of the
    way through its time on the ground, which is `ground` higher there than
    under the body, with the hip joints `lift` off where the stride has them */
function planted(s: Stride, k: number, ground: number, lift: number, out: Leg) {
  // (heel first, flat by a sixth of the way, the heel up over the second half)
  const f = s.strike * (1 - smooth(0, 0.17, k)) + s.push * smooth(0.5, 1.02, k);
  const r = rolled(s.leg, f);
  const back = mix(-s.ahead, s.behind, k) - r.on;
  solve(s.leg, back, hipHeight(s, k * s.duty) + lift - ground - r.up, out);
  out.ankle = f - (out.hip + out.knee);
}

/** From a to b as t goes 0 … 1, leaving at slope ma and arriving at mb */
function hermite(a: number, b: number, ma: number, mb: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * b + (t3 - t2) * mb;
}

/** From a to d by way of b (at `p`) and c (at `q`, where it turns round),
    leaving at slope ma and arriving at md */
function through(a: number, b: number, c: number, d: number, ma: number, md: number, p: number, q: number, t: number) {
  const mb = (c - a) / q;
  if (t < p) return hermite(a, b, ma * p, mb * p, t / p);
  if (t < q) return hermite(b, c, mb * (q - p), 0, (t - p) / (q - p));
  return hermite(c, d, 0, md * (1 - q), (t - q) / (1 - q));
}
/** how far through the swing the thigh passes under the body, and is at its highest */
const PASS = 0.45;
const HIGH = 0.8;

const E = 0.01;
const off0: Leg = { hip: 0, knee: 0, ankle: 0 };
const off1: Leg = { hip: 0, knee: 0, ankle: 0 };
const on0: Leg = { hip: 0, knee: 0, ankle: 0 };
const on1: Leg = { hip: 0, knee: 0, ankle: 0 };

/**
 * A leg `c` (0 … 1) of the way through its stride: the heel comes down at
 * 0, the toe leaves at s.duty. `ground`: how much higher the ground is
 * under that foot than under the body, and `lift`: how much higher the hip
 * joints are than the stride has them, both for a planted foot to find the
 * floor on a slope or a kerb.
 */
export function legAt(s: Stride, c: number, out: Leg, ground = 0, lift = 0): Leg {
  const at = ((c % 1) + 1) % 1;
  if (at < s.duty) {
    planted(s, at / s.duty, ground, lift, out);
    return out;
  }
  // through the air: from how it left the ground to how it'll come down,
  // the knee folding up behind and reaching out again, the foot let go of
  const u = (at - s.duty) / (1 - s.duty);
  planted(s, 1, ground, lift, off1);
  planted(s, 1 - E, ground, lift, off0);
  planted(s, 0, ground, lift, on0);
  planted(s, E, ground, lift, on1);
  // (slopes, over the swing, from slopes over the time on the ground)
  const rate = (1 - s.duty) / s.duty / E;
  const slope = (b: number, a: number, most: number) => Math.max(-most, Math.min(most, (b - a) * rate));
  // (the thigh's already on its way back as the heel comes down, at the ground's own pace)
  out.hip = through(off1.hip, s.pass, s.high, on0.hip, slope(off1.hip, off0.hip, 0.9), slope(on1.hip, on0.hip, 3.2), PASS, HIGH, u);
  const m = s.foldAt;
  const two = (from: number, to: number, mid: number, ma: number, mb: number) => (u < m ? hermite(from, mid, ma * m, 0, u / m) : hermite(mid, to, 0, mb * (1 - m), (u - m) / (1 - m)));
  out.knee = Math.max(0.02, two(off1.knee, on0.knee, s.fold, slope(off1.knee, off0.knee, 2.4), slope(on1.knee, on0.knee, 0.9)));
  out.ankle = two(off1.ankle, on0.ankle, s.cocked, slope(off1.ankle, off0.ankle, 0.8), slope(on1.ankle, on0.ankle, 0.8));
  // the shoe clear of the ground all the way through: lifted straight up, if it'd catch
  const leg = s.leg;
  const f = out.hip + out.knee + out.ankle;
  const down = leg.thigh * Math.cos(out.hip) + leg.shin * Math.cos(out.hip + out.knee);
  const sole = hipHeight(s, at) + lift - ground - down - leg.foot * Math.cos(f) + Math.min(-leg.toe * Math.sin(f), leg.heel * Math.sin(f));
  const short = CLEAR * Math.min(1, u * 7, (1 - u) * 4) - sole;
  if (short > 0) {
    solve(leg, leg.thigh * Math.sin(out.hip) + leg.shin * Math.sin(out.hip + out.knee), down - short, out);
    out.ankle = f - (out.hip + out.knee);
  }
  return out;
}
/** how far off the ground a swinging shoe is kept (m) */
const CLEAR = 0.015;

/** How high the hip joints are over the floor, stood still, knees soft */
export const standingHeight = (leg: LegSize) => leg.foot + SOFT * (leg.thigh + leg.shin);
const SOFT = 0.9992;

/** The leg of someone standing: the ankle under the hip joint, `down` below
    it, the foot flat, into `out` */
export function standing(leg: LegSize, down: number, out: Leg): Leg {
  solve(leg, 0, down, out, SOFT);
  out.ankle = -(out.hip + out.knee);
  return out;
}
