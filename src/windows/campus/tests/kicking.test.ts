import { describe, expect, it } from 'vitest';
import {
  CARRY,
  MAX_YARDS,
  RUNUP,
  fieldAt,
  headingToPosts,
  isGood,
  judge,
  kick,
  kickAside,
  kickerAt,
  leaveKick,
  pressKick,
  setKick,
  simulate,
  spotFor,
  startKick,
  stepKick,
  yardOf,
} from '../kicking';
import { pitchLocal } from '../pitches';
import { PITCHES } from '../world';
import { animateRunner, buildRunner, kickBody } from '../runner';

const gesling = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - 213.8, p.z - 1.4) < 2)!;
const calm = { x: 0, z: 0 };

/** A kick from `yards` out (middle of the field, at the +u end), straight, at `power` */
const kickFrom = (yards: number, power: number, wind = calm, hash: 'left' | 'middle' | 'right' = 'middle') => {
  const s = spotFor(gesling, 1, yards, hash);
  return simulate(gesling, 1, s, headingToPosts(gesling, 1, s.x, s.z), power, wind);
};

describe('the judges', () => {
  it('call the kick by where it crosses the goalposts', () => {
    expect(judge(0, 6).verdict).toBe('good');
    expect(judge(2.4, 20).verdict).toBe('good');
    expect(judge(0, 2).verdict).toBe('short');
    expect(judge(4, 6).verdict).toBe('wide-left');
    expect(judge(-4, 6).verdict).toBe('wide-right');
  });

  it('hear a doink off an upright or the bar', () => {
    expect(judge(2.7, 6)).toEqual({ verdict: 'doink-in', clip: 'upright' });
    expect(judge(-2.95, 6)).toEqual({ verdict: 'doink-out', clip: 'upright' });
    expect(judge(0, 3.12)).toEqual({ verdict: 'doink-in', clip: 'bar' });
    expect(judge(0, 2.95)).toEqual({ verdict: 'doink-out', clip: 'bar' });
  });
});

describe('the field', () => {
  it('knows when you are on a gridiron', () => {
    expect(fieldAt(gesling.x, gesling.z)).toBe(gesling);
    expect(fieldAt(0, 0)).toBeNull();
  });

  it('spots the ball the right distance from the posts, on its hash', () => {
    for (const yards of [20, 33, 50]) {
      const s = spotFor(gesling, 1, yards, 'middle');
      const [u, v] = pitchLocal(gesling, s.x, s.z);
      expect((gesling.len / 2 - u) / yardOf(gesling)).toBeCloseTo(yards, 6);
      expect(v).toBeCloseTo(0, 6);
    }
    // the kicker's left, facing either way
    const a = spotFor(gesling, 1, 30, 'left');
    const b = spotFor(gesling, -1, 30, 'left');
    const [, left] = pitchLocal(gesling, a.x, a.z);
    const [, leftBack] = pitchLocal(gesling, b.x, b.z);
    expect(left).toBeGreaterThan(5);
    expect(leftBack).toBeLessThan(-5);
  });
});

describe('the flight', () => {
  it('needs more boot the further out you are', () => {
    const need = (y: number) => {
      for (let p = 0; p <= 1.0001; p += 0.01) if (isGood(kickFrom(y, p).verdict)) return p;
      return Infinity;
    };
    expect(need(20)).toBeLessThan(need(35));
    expect(need(35)).toBeLessThan(need(50));
    expect(need(50)).toBeLessThan(1);
  });

  it('carries a full kick about 60 yards on a calm day, not the full 65', () => {
    expect(isGood(kickFrom(58, 1).verdict)).toBe(true);
    expect(isGood(kickFrom(MAX_YARDS, 1).verdict)).toBe(false);
    expect(kickFrom(MAX_YARDS, 1).verdict).toBe('short');
  });

  it('is pushed by a crosswind, which aiming has to allow for', () => {
    // a stiff wind across Gesling toward the kicker's right (−v at the +u end)
    const right = { x: gesling.uz * 7, z: -gesling.ux * 7 };
    const r = kickFrom(45, 0.9, right);
    expect(r.v).toBeLessThan(-1);
    expect(kickFrom(45, 0.9).verdict).toBe('good');
  });

  it('goes further with the wind behind it', () => {
    const behind = { x: gesling.ux * 6, z: gesling.uz * 6 };
    expect(isGood(kickFrom(MAX_YARDS, 1, behind).verdict)).toBe(true);
  });
});

describe('a kick, played', () => {
  it('lines up, runs the meter, kicks and keeps score', () => {
    const before = kick.stats.tried;
    // stood on Gesling facing the +u end
    const facing = Math.atan2(-gesling.ux, -gesling.uz);
    expect(startKick(gesling.x, gesling.z, facing)).toBe(true);
    expect(kick.end).toBe(1);
    setKick({ yards: 25, hash: 'middle' });
    kick.wind = { x: 0, z: 0 };
    expect(kick.phase).toBe('aim');
    pressKick();
    expect(kick.phase).toBe('meter');
    // let the meter run up to about 80%
    for (let i = 0; i < 53; i++) stepKick(1 / 60);
    expect(kick.meter).toBeGreaterThan(0.7);
    pressKick();
    expect(kick.phase).toBe('runup');
    for (let t = 0; t < 8 && kick.phase !== 'result'; t += 1 / 60) stepKick(1 / 60);
    expect(kick.phase).toBe('result');
    expect(kick.verdict).toBe('good');
    expect(kick.stats.tried).toBe(before + 1);
    expect(kick.stats.longest).toBeGreaterThanOrEqual(25);
    // the distance can't change mid-kick, and only within the limits
    setKick({ yards: 99 });
    expect(kick.yards).toBe(MAX_YARDS);
    leaveKick();
    expect(kick.phase).toBe('off');
  });
});

describe('the kicker', () => {
  const DT = 1 / 60;
  const lineUp = () => {
    expect(startKick(gesling.x, gesling.z, Math.atan2(-gesling.ux, -gesling.uz))).toBe(true);
    setKick({ yards: 25, hash: 'middle' });
    kick.wind = { x: 0, z: 0 };
  };

  it('runs up to plant beside the ball on the frame it goes, skips on through, and walks back to the mark: never put anywhere', () => {
    lineUp();
    // on the mark: two steps back and off to the left
    expect(kickerAt().back).toBeCloseTo(2.16, 9);
    expect(kickerAt().side).toBeCloseTo(1.4, 9);
    pressKick();
    for (let i = 0; i < 53; i++) stepKick(DT);
    pressKick();
    let was = kickerAt();
    let fastest = 0;
    const moved = () => {
      const at = kickerAt();
      fastest = Math.max(fastest, Math.hypot(at.back - was.back, at.side - was.side) / DT);
      was = at;
    };
    let struck: { back: number; side: number } | null = null;
    const phase = (): string => kick.phase;
    while (phase() === 'runup') {
      stepKick(DT);
      moved();
      if (phase() === 'flight') struck = kickerAt();
    }
    // the plant: where the kicking foot reaches the ball
    expect(struck!.back).toBeCloseTo(0.26, 6);
    expect(struck!.side).toBeCloseTo(0.3, 6);
    // (a run-up's a sprint, not a jump: 2.2 m in RUNUP seconds)
    expect(fastest).toBeLessThan((Math.hypot(1.9, 1.1) / RUNUP) * 1.05);
    for (let i = 0; i < 30; i++) {
      stepKick(DT);
      moved();
    }
    // carried on past the plant
    expect(kickerAt().back).toBeCloseTo(0.26 - CARRY, 3);
    for (let t = 0; t < 8 && kick.phase !== 'result'; t += DT) {
      stepKick(DT);
      moved();
    }
    expect(kickerAt().back).toBeCloseTo(0.26 - CARRY, 6);
    // the next kick: walked back
    pressKick();
    expect(kick.phase).toBe('aim');
    fastest = 0;
    let frames = 0;
    while (kickerAt().back < 2.16 - 1e-9 && frames < 600) {
      stepKick(DT);
      moved();
      frames++;
    }
    expect(kickerAt().back).toBeCloseTo(2.16, 9);
    expect(kickerAt().side).toBeCloseTo(1.4, 9);
    expect(frames * DT).toBeGreaterThan(0.6);
    expect(frames * DT).toBeLessThan(1.2);
    expect(fastest).toBeLessThan(3.2);
    leaveKick();
  });

  it('kicks with all of them: arms out as the leg draws back, head down on the ball at the strike, round and up after it', () => {
    const rig = buildRunner();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const pose = (t: number) => {
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, 0, 0);
      animateRunner(rig, anim, 0, false, 0, 0, () => 0);
      const rest = { neck: rig.neck.rotation.x, hips: rig.body.position.y, l: rig.shoulder[0].rotation.z };
      kickBody(rig, t);
      return rest;
    };
    // drawn back: the hips open to the right, the shoulders against them, the left arm out wide
    let rest = pose(-0.06);
    expect(rig.pelvis.rotation.y).toBeLessThan(-0.25);
    expect(rig.spine.rotation.y).toBeGreaterThan(0.3);
    expect(rig.shoulder[0].rotation.z).toBeGreaterThan(rest.l + 0.6);
    expect(rig.shoulder[1].rotation.x).toBeGreaterThan(0.5);
    // the strike: eyes down on the ball
    rest = pose(0);
    expect(rig.neck.rotation.x).toBeGreaterThan(rest.neck + 0.35);
    // through it: the hips round past square, the shoulders the other way, up off the planted foot
    rest = pose(0.19);
    expect(rig.pelvis.rotation.y).toBeGreaterThan(0.3);
    expect(rig.spine.rotation.y).toBeLessThan(-0.35);
    expect(rig.body.position.y).toBeGreaterThan(rest.hips + 0.06);
    expect(rig.shoulder[0].rotation.x).toBeLessThan(-0.8);
    // then the head up after the ball
    rest = pose(0.36);
    expect(rig.neck.rotation.x).toBeLessThan(rest.neck - 0.2);
    // and it's over: nothing of it left
    rest = pose(0.7);
    expect(rig.neck.rotation.x).toBe(rest.neck);
    expect(rig.body.position.y).toBe(rest.hips);
    rig.dispose();
  });
});

describe('the field goal camera', () => {
  it('keeps the kicker on their mark and the ball both in a phone held upright, and sits on the aim line in a wide view', () => {
    expect(kickAside(16 / 9)).toBe(0);
    expect(kickAside(1)).toBe(0);
    // 7 m behind the ball, looking down the aim line, 60° tall
    const inView = (aspect: number) => {
      const half = Math.tan((30 * Math.PI) / 180) * aspect;
      const aside = kickAside(aspect);
      // the kicker: 2.16 m behind the ball and 1.4 m left of it; the ball on the line
      const kicker = Math.abs(1.4 - aside) / (7 - 2.16);
      const ball = aside / 7;
      return { kicker: kicker / half, ball: ball / half };
    };
    for (const aspect of [0.46, 0.5, 0.56, 0.75]) {
      const v = inView(aspect);
      // (each within the middle 85% of the view's width)
      expect(v.kicker, `aspect ${aspect}`).toBeLessThan(0.85);
      expect(v.ball, `aspect ${aspect}`).toBeLessThan(0.85);
    }
  });
});
