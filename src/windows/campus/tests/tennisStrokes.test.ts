import { describe, expect, it } from 'vitest';
import type { Person } from '../crowdSim';
import { SWING_LEAD, SWING_OVER, player, sportPose, startSwing, type Stroke } from '../fieldPlay';

type PoseLike = Parameters<typeof sportPose>[1];

type Limb = { rx: number; rz: number; bend: number; end: number };
const limb = (): Limb => ({ rx: 0, rz: 0, bend: 0, end: 0 });
const blank = (): PoseLike => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });
const DT = 1 / 60;

/** Crowd.tsx's pose, cut down: stood still, then the move */
function pose(w: Person): PoseLike {
  const o = blank();
  Object.assign(o.legL, { rx: 0, rz: 0.03, bend: 0.06 });
  Object.assign(o.legR, { rx: 0, rz: -0.03, bend: 0.06 });
  Object.assign(o.armL, { rx: 0.04, rz: 0.08, bend: -0.15 });
  Object.assign(o.armR, { rx: 0.04, rz: -0.08, bend: -0.15 });
  sportPose(w, o);
  return o;
}

function npc(): Person {
  // (facing +z: their right, the racket's side, is −x)
  const w = player(0, 0, 0);
  w.y = 0;
  w.yaw = 0;
  return w;
}

/** A whole swing, frame by frame: the pose at each time from the strike */
function swing(stroke: Stroke): { at: (t: number) => PoseLike; jump: number; w: Person } {
  const w = npc();
  if (stroke === 'over') startSwing(w, -0.5, 1, SWING_LEAD, true);
  else startSwing(w, stroke === 'fore' ? -0.6 : 0.6, 1, SWING_LEAD);
  const frames: [number, PoseLike][] = [];
  let jump = 0;
  let was: number[] | null = null;
  const flat = (o: PoseLike) => [o.armL, o.armR, o.legL, o.legR].flatMap((l) => [l.rx, l.rz, l.bend]).concat([o.nod, o.turn, o.lean, o.lift]);
  while (w.play!.t < SWING_OVER) {
    const o = pose(w);
    frames.push([w.play!.t, o]);
    const now = flat(o);
    if (was) for (let i = 0; i < now.length; i++) jump = Math.max(jump, Math.abs(now[i] - was[i]));
    was = now;
    w.play!.t += DT;
  }
  const at = (t: number) => frames.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a))[1];
  return { at, jump, w };
}

describe('a tennis player swinging at the ball', () => {
  it('plays it on the side it comes to, or overhead, the clock set so the strike is at nought', () => {
    const w = npc();
    startSwing(w, -0.6, 1, 0.3);
    expect(w.play!.stroke).toBe('fore');
    expect(w.play!.move).toBe('swing');
    expect(w.play!.t).toBeCloseTo(-0.3, 9);
    startSwing(w, 0.6, 1, 0.3);
    expect(w.play!.stroke).toBe('back');
    // (straight at them: a forehand)
    startSwing(w, 0, 1, 0.3);
    expect(w.play!.stroke).toBe('fore');
    startSwing(w, 0.6, 1, 9, true);
    expect(w.play!.stroke).toBe('over');
    // (never wound up for longer than the swing takes)
    expect(w.play!.t).toBeCloseTo(-SWING_LEAD, 9);
  });

  it('a forehand: taken back behind them, round to the ball, and on up over the far shoulder', () => {
    const s = swing('fore');
    const back = s.at(-0.2);
    expect(back.armR.rx).toBeGreaterThan(0.55);
    expect(back.armR.rz).toBeLessThan(-0.75);
    // (the other hand out in front at the ball; the head turned to it)
    expect(back.armL.rx).toBeLessThan(-0.9);
    expect(back.turn).toBeGreaterThan(0.35);
    const strike = s.at(0);
    expect(strike.armR.rx).toBeGreaterThan(-1.0);
    expect(strike.armR.rx).toBeLessThan(-0.7);
    const finish = s.at(0.27);
    expect(finish.armR.rx).toBeLessThan(-1.9);
    expect(finish.armR.rz).toBeGreaterThan(0.4);
    expect(finish.armR.bend).toBeLessThan(-1.2);
  });

  it('a backhand: across the body, out to the ball, and away to the racket side', () => {
    const s = swing('back');
    const back = s.at(-0.2);
    expect(back.armR.rz).toBeGreaterThan(0.75);
    expect(back.armR.bend).toBeLessThan(-1.0);
    expect(back.turn).toBeLessThan(-0.35);
    const finish = s.at(0.27);
    expect(finish.armR.rz).toBeLessThan(-0.9);
    expect(finish.armR.rx).toBeLessThan(-1.5);
    // (the other arm thrown back the other way, for balance)
    expect(finish.armL.rx).toBeGreaterThan(0.4);
  });

  it('overhead: cocked behind the head looking up, up to it off the ground, down across', () => {
    const s = swing('over');
    const back = s.at(-0.2);
    expect(back.armR.rx).toBeLessThan(-2.3);
    expect(back.armR.bend).toBeLessThan(-1.6);
    expect(back.nod).toBeLessThan(-0.35);
    const strike = s.at(0);
    expect(strike.armR.rx).toBeLessThan(-2.8);
    expect(strike.armR.bend).toBeGreaterThan(-0.3);
    expect(strike.lift).toBeGreaterThan(s.at(-0.3).lift + 0.08);
    expect(s.at(0.27).armR.rx).toBeGreaterThan(-0.8);
  });

  it('with their weight in it: loaded into the knees as the racket goes back, up and into a step through the strike; nothing snaps', () => {
    for (const stroke of ['fore', 'back', 'over'] as const) {
      const s = swing(stroke);
      const load = s.at(-0.2);
      const strike = s.at(0.02);
      expect(load.legL.bend, stroke).toBeGreaterThan(strike.legL.bend + 0.15);
      // the step in: the right foot ahead of the left
      expect(strike.legR.rx, stroke).toBeLessThan(strike.legL.rx - 0.3);
      // feet flat on the ground through it
      expect(Math.abs(strike.legR.rx + strike.legR.bend + strike.legR.end + strike.lean), stroke).toBeLessThan(1e-6);
      // no channel moves more than a frame's worth of a fast swing
      expect(s.jump, stroke).toBeLessThan(0.45);
    }
  });
});
