/* Your body in a game, flowing from pose to pose: the arms ease from one
   into the next (no joint jumps far in a frame), get there in the end and
   stay exactly there, a windmill's arm comes back the short way round,
   landings go into the knees and come back up, nothing's left bent, and
   the whole body slides rather than jumps when a flight changes. */
import { beforeEach, describe, expect, it } from 'vitest';
import { animateRunner, buildRunner, poseArena, type ArenaPoseOpts, type RunnerAnim } from '../runner';
import { flowing, flowPose, flowRoot, makeFlow, type PoseFlow } from '../poseFlow';
import { POSE_FOR } from '../arena';

const DT = 1 / 60;
const rig = buildRunner();
let anim: RunnerAnim;
let flow: PoseFlow;

beforeEach(() => {
  anim = { phase: 0, time: 0, air: 0, bank: 0 };
  flow = makeFlow();
});

type Frame = { pose: string; t: number; o?: ArenaPoseOpts; speed?: number; airborne?: boolean; y?: number; dt?: number; flowOn?: boolean };

/** one frame as the scene does it: the run, the game's pose, then the flow */
function frame({ pose, t, o = {}, speed = 0, airborne = false, y = 0, dt = DT, flowOn = true }: Frame) {
  rig.root.position.set(0, y, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.body.position.z = 0;
  animateRunner(rig, anim, speed, airborne, 0, dt, () => 0);
  poseArena(rig, pose, t, { ...o, speed, air: anim.air });
  if (flowOn) flowPose(rig, flow, { pose, poseT: t, hand: o.hand ?? 1, cross: o.cross ?? -1, bounce: o.bounce ?? 1, airborne, y, dt });
}

/** the arms and upper body, as drawn */
function arms(): number[] {
  const v: number[] = [];
  for (let i = 0; i < 2; i++) v.push(rig.shoulder[i].rotation.x, rig.shoulder[i].rotation.z, rig.elbow[i].rotation.x);
  v.push(rig.spine.rotation.x, rig.spine.rotation.y, rig.neck.rotation.x);
  return v;
}

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const biggestStep = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(wrap(x - b[i]))));

/** a run of poses, each held for a while, at a jog; the biggest change in
    any arm joint from one frame to the next */
function playSequence(flowOn: boolean): number {
  const seq: [string, number][] = [
    ['dribble', 1.2],
    ['pass', POSE_FOR.pass!],
    ['none', 0.5],
    ['catch', POSE_FOR.catch!],
    ['hold', 0.4],
    ['ballUp', 0.35],
    ['release', POSE_FOR.release!],
    ['none', 0.3],
    ['swipe', POSE_FOR.swipe!],
    ['shove', 0.2],
    ['stagger', POSE_FOR.stagger!],
    ['dribble', 0.6],
    ['hold', 0.2],
    ['lob', POSE_FOR.lob!],
    ['cheer', 0.5],
    ['none', 0.4],
  ];
  let worst = 0;
  let last: number[] | null = null;
  let phase = 0;
  for (const [pose, T] of seq) {
    for (let t = 0; t < T; t += DT) {
      phase += DT * 7;
      frame({ pose, t, speed: 4.5, o: { bounce: Math.abs(Math.sin(phase)) }, flowOn });
      const now = arms();
      if (last) worst = Math.max(worst, biggestStep(now, last));
      last = now;
    }
  }
  return worst;
}

describe('pose blending', () => {
  it('snapped, a change of pose jumps the arms; eased, no joint jumps far in a frame', () => {
    const snapped = playSequence(false);
    anim = { phase: 0, time: 0, air: 0, bank: 0 };
    flow = makeFlow();
    const eased = playSequence(true);
    expect(snapped).toBeGreaterThan(1);
    // (a quick swipe or shove still moves fast, just not all in one frame)
    expect(eased).toBeLessThan(0.55);
  });

  it('gets to the pose and then stays exactly on it', () => {
    for (let t = 0; t < 0.5; t += DT) frame({ pose: 'dribble', t, o: { bounce: 1 } });
    for (let t = 0; t < 0.4; t += DT) frame({ pose: 'hold', t });
    expect(flowing(flow)).toBe(false);
    // (the arms: the spine has the stance's crouch on top)
    const eased = arms().slice(0, 6);
    frame({ pose: 'hold', t: 0.4, flowOn: false });
    const raw = arms().slice(0, 6);
    for (let i = 0; i < raw.length; i++) expect(eased[i]).toBeCloseTo(raw[i], 4);
  });

  it('moves straight off toward the new pose, eased in, and continuously', () => {
    for (let t = 0; t < 0.5; t += DT) frame({ pose: 'none', t });
    const start = rig.shoulder[1].rotation.x;
    const xs: number[] = [];
    for (let t = 0; t < 0.3; t += DT) {
      frame({ pose: 'ballUp', t });
      xs.push(rig.shoulder[1].rotation.x);
    }
    // the first frame's where it was; then on its way up, never back
    expect(Math.abs(xs[0] - start)).toBeLessThan(0.05);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeLessThanOrEqual(xs[i - 1] + 1e-4);
    // (to the set point: the upper arm out in front and up, the forearm upright under the ball)
    expect(xs[xs.length - 1]).toBeLessThan(-1.9);
  });

  it("a windmill's arm, a whole turn round, comes back the short way", () => {
    // in the air, the arm right round over the top (rx ≈ 2π − 1.15)
    for (let k = 0; k <= 1; k += 0.02) frame({ pose: 'dunk', t: k, o: { dunk: 'windmill', k }, airborne: true, y: 2 });
    let last = arms();
    let worst = 0;
    const step = () => {
      const now = arms();
      worst = Math.max(worst, biggestStep(now, last));
      last = now;
    };
    // down off the rim, then on your feet
    for (let t = 0; t < 0.3; t += DT) {
      const up = Math.max(0, 1.2 - 3 * t - 10 * t * t);
      frame({ pose: 'dunk', t: 1 + t, o: { dunk: 'windmill', k: 1, up }, airborne: up > 0, y: up });
      step();
    }
    for (let t = 0; t < 0.4; t += DT) {
      frame({ pose: 'none', t });
      step();
    }
    expect(worst).toBeLessThan(0.3);
    expect(Math.abs(rig.shoulder[1].rotation.x)).toBeLessThan(1.2);
  });

  it('a crossover eases from hand to hand', () => {
    let last: number[] | null = null;
    let worst = 0;
    const step = (o: ArenaPoseOpts, t: number) => {
      frame({ pose: 'dribble', t, o });
      const now = arms();
      if (last) worst = Math.max(worst, biggestStep(now, last));
      last = now;
    };
    for (let t = 0; t < 0.4; t += DT) step({ hand: 1, bounce: 0.9 }, t);
    for (let c = 0; c <= 1; c += DT / 0.3) step({ hand: -1, cross: c, bounce: Math.abs(Math.cos(Math.PI * c)) }, 0.5);
    for (let t = 0; t < 0.4; t += DT) step({ hand: -1, bounce: 0.9 }, t);
    expect(worst).toBeLessThan(0.3);
    expect(flowing(flow)).toBe(false);
  });

  it('works the same at a low frame rate, and with time stopped', () => {
    for (let t = 0; t < 0.5; t += 0.05) frame({ pose: 'dribble', t, dt: 0.05 });
    frame({ pose: 'swipe', t: 0, dt: 0 });
    frame({ pose: 'swipe', t: 0, dt: 0 });
    for (const v of arms()) expect(Number.isFinite(v)).toBe(true);
    for (let t = 0; t < 0.4; t += 0.05) frame({ pose: 'swipe', t, dt: 0.05 });
    expect(flowing(flow)).toBe(false);
  });
});

describe('the legs', () => {
  /** standing still with nothing on, long enough to settle */
  function stand(T = 0.8) {
    for (let t = 0; t < T; t += DT) frame({ pose: 'none', t });
  }

  it('a landing goes down into the knees and comes back up, nothing left bent', () => {
    stand();
    const knee = rig.knee[0].rotation.x;
    const hips = rig.body.position.y;
    // up, then coming down hard
    let y = 0;
    let vy = 8;
    for (let t = 0; t < 1.6 && (t < 0.1 || y > 0); t += DT) {
      vy -= 20 * DT;
      y = Math.max(0, y + vy * DT);
      frame({ pose: 'none', t, airborne: y > 0 || t < 0.1, y });
    }
    let deepest = 0;
    let lowest = Infinity;
    for (let t = 0; t < 0.3; t += DT) {
      frame({ pose: 'none', t });
      deepest = Math.max(deepest, rig.knee[0].rotation.x - knee);
      lowest = Math.min(lowest, rig.body.position.y);
    }
    expect(deepest).toBeGreaterThan(0.45);
    expect(hips - lowest).toBeGreaterThan(0.06);
    stand(0.8);
    expect(flowing(flow)).toBe(false);
    expect(rig.knee[0].rotation.x).toBeCloseTo(knee, 2);
    expect(rig.body.position.y).toBeCloseTo(hips, 2);
  });

  it("a dunk's tuck lets go once you're down; the dribble's crouch lets go after it", () => {
    stand();
    const knee = rig.knee[1].rotation.x;
    for (let t = 0; t < 0.6; t += DT) frame({ pose: 'dunk', t, o: { dunk: 'flip', k: 1 } });
    expect(rig.knee[1].rotation.x).toBeCloseTo(knee, 1);
    for (let t = 0; t < 0.6; t += DT) frame({ pose: 'dribble', t, o: { bounce: 0.5 } });
    expect(rig.knee[1].rotation.x).toBeGreaterThan(knee + 0.15);
    stand(0.8);
    expect(rig.knee[1].rotation.x).toBeCloseTo(knee, 2);
  });
});

describe('the whole body between flights', () => {
  it('slides from where it was when the flight changes, then is where the flight says', () => {
    const a = {};
    const b = {};
    const put = (y: number, tilt: number, f: object | null) => {
      rig.root.position.set(0, y, 0);
      rig.root.rotation.set(tilt, 0, 0, 'YXZ');
      flowRoot(rig, flow, f, DT);
    };
    put(2, 0, a);
    put(2.05, 0, a);
    // onto the rim: 0.4 m lower in one go, and swinging
    put(1.65, 0, b);
    expect(rig.root.position.y).toBeCloseTo(2.05, 5);
    put(1.65, 0.1, b);
    // dropped off it: the swing comes off over a moment
    put(1.6, 0, null);
    expect(rig.root.rotation.x).toBeCloseTo(0.1, 5);
    for (let i = 0; i < 12; i++) put(1.6 - i * 0.01, 0, null);
    expect(rig.root.rotation.x).toBeCloseTo(0, 5);
    expect(rig.root.position.y).toBeCloseTo(1.6 - 11 * 0.01, 5);
  });

  it('cuts straight to a spot across the court', () => {
    rig.root.position.set(0, 0, 0);
    flowRoot(rig, flow, {}, DT);
    rig.root.position.set(8, 0, 3);
    flowRoot(rig, flow, null, DT);
    expect(rig.root.position.x).toBe(8);
  });
});
