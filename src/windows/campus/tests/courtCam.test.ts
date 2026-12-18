import { afterAll, describe, expect, it } from 'vitest';
import { ballClear, CAM_CLEAR, type Solid } from '../camera';
import { applyBlend, CAM_FLOOR, CUT_FAR, follow, fovToHold, LOOK_MIN, makeBlend, makeFollow, safeFraming, startBlend, type Framing } from '../courtCam';
import { CELEBRATE_CUT, endMatch, match, toWorld } from '../hoopsGame';
import { arena } from '../arena';
import { launch } from '../ballPhysics';
import { HOOPS } from '../venues';
import { floorAt, solidAt } from '../world';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

/** a made-up world: flat ground at 0, and a block x ∈ [0, 4], z ∈ [0, 4], 6 m tall */
const block: Solid = (x, y, z) => y < 0 || (x >= 0 && x <= 4 && z >= 0 && z <= 4 && y <= 6);
const flat = () => 0;
const framing = (x: number, y: number, z: number, lx: number, ly: number, lz: number, fov = 50): Framing => ({ x, y, z, lx, ly, lz, fov });

describe('safeFraming', () => {
  it('refuses a framing that isn’t numbers, and leaves it alone', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const c = framing(1, 2, bad, 0, 0, 0);
      expect(safeFraming(c, block, flat)).toBe(false);
      expect(c.z).toBe(bad);
    }
  });

  it('lifts a camera out of the floor', () => {
    const c = framing(-10, -3, -10, -10, 1, -20);
    expect(safeFraming(c, block, flat)).toBe(true);
    expect(c.y).toBeGreaterThanOrEqual(CAM_FLOOR);
  });

  it('pulls a camera inside a building in along its line of sight, out of it', () => {
    // inside the block, looking out west at a point in the open
    const c = framing(2, 3, 2, -8, 1.5, 2);
    expect(safeFraming(c, block, flat)).toBe(true);
    expect(block(c.x, c.y, c.z)).toBe(false);
    expect(ballClear(c.x, c.y, c.z, CAM_CLEAR, block)).toBe(true);
    // still on the line to what it looks at, and still looking at it
    expect(c.z).toBeCloseTo(2, 6);
    expect(c.lx).toBe(-8);
    expect(c.x).toBeLessThan(0);
  });

  it('never looks at the point it’s at (a zero look vector)', () => {
    const c = framing(-10, 2, -10, -10, 2, -10);
    expect(safeFraming(c, block, flat)).toBe(true);
    expect(Math.hypot(c.lx - c.x, c.ly - c.y, c.lz - c.z)).toBeGreaterThanOrEqual(LOOK_MIN);
    for (const v of [c.x, c.y, c.z, c.lx, c.ly, c.lz]) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('follow (the scene’s camera after a game’s)', () => {
  it('cuts on the first frame, then eases on springs without a lurch or overshoot', () => {
    const f = makeFollow();
    expect(follow(f, framing(-10, 5, -10, -10, 1, -20), DT, false, block, flat)).toBe(true);
    expect(f.p).toEqual([-10, 5, -10]);
    // the shot jumps 3 m across: the first frame barely moves, then it gets going
    const to = framing(-13, 5, -10, -13, 1, -20);
    follow(f, to, DT, false, block, flat);
    const first = Math.abs(f.p[0] + 10);
    expect(first).toBeLessThan(0.05);
    let last = f.p[0];
    let maxStep = 0;
    for (let i = 0; i < 120; i++) {
      follow(f, to, DT, false, block, flat);
      expect(f.p[0]).toBeLessThanOrEqual(last + 1e-9);
      expect(f.p[0]).toBeGreaterThanOrEqual(-13 - 1e-9);
      maxStep = Math.max(maxStep, last - f.p[0]);
      last = f.p[0];
    }
    expect(f.p[0]).toBeCloseTo(-13, 2);
    // speed builds up from nothing: the first step's the smallest by far
    expect(first).toBeLessThan(maxStep * 0.5);
  });

  it('ignores a framing that isn’t numbers (holds the last good one)', () => {
    const f = makeFollow();
    follow(f, framing(-10, 5, -10, -10, 1, -20), DT, false, block, flat);
    for (let i = 0; i < 30; i++) follow(f, framing(NaN, 5, -10, -10, NaN, -20), DT, false, block, flat);
    for (const v of [...f.p, ...f.l]) expect(Number.isFinite(v)).toBe(true);
    expect(f.p).toEqual([-10, 5, -10]);
    // and a broken dt is no step at all
    follow(f, framing(-12, 5, -10, -12, 1, -20), NaN, false, block, flat);
    expect(f.p).toEqual([-10, 5, -10]);
  });

  it('cuts when asked, or when the shot is far off', () => {
    const f = makeFollow();
    follow(f, framing(-10, 5, -10, -10, 1, -20), DT, false, block, flat);
    expect(follow(f, framing(-12, 5, -10, -12, 1, -20), DT, true, block, flat)).toBe(true);
    expect(f.p).toEqual([-12, 5, -10]);
    expect(follow(f, framing(-12 - CUT_FAR - 5, 5, -10, -80, 1, -20), DT, false, block, flat)).toBe(true);
  });

  it('never passes through a building on its way, though the straight line would', () => {
    const f = makeFollow();
    // from one side of the block to the other, looking at it: the spring's
    // path runs right through it
    follow(f, framing(-3, 3, 2, 2, 3, 2), DT, false, block, flat);
    const to = framing(7, 3, 2, 2, 3, -6);
    for (let i = 0; i < 240; i++) {
      follow(f, to, DT, false, block, flat);
      expect(ballClear(f.p[0], f.p[1], f.p[2], CAM_CLEAR, block)).toBe(true);
    }
  });
});

describe('blends and holding the frame', () => {
  it('eases from a cutscene’s framing to the live one, rising on the way, and ends there', () => {
    const b = makeBlend();
    startBlend(b, framing(0, 2, 0, 0, 1, -5, 42), 0.75);
    let prev: Framing | null = null;
    for (let t = 0; t < 1; t += DT) {
      const c = framing(10, 6, 10, 10, 2, 0, 52);
      applyBlend(b, c, DT);
      if (prev) expect(Math.hypot(c.x - prev.x, c.y - prev.y, c.z - prev.z)).toBeLessThan(0.5);
      if (t > 0.3 && t < 0.4) expect(c.y).toBeGreaterThan(4);
      prev = c;
    }
    expect(b.on).toBe(false);
    expect(prev).toEqual(framing(10, 6, 10, 10, 2, 0, 52));
  });

  it('opens the field of view just enough to hold every point', () => {
    const c = framing(0, 5, 10, 0, 1, 0);
    expect(fovToHold(c, [[0, 1, 0]], 16 / 9, 50, 80)).toBe(50);
    const wide = fovToHold(c, [[0, 1, 0], [9, 1, 0]], 16 / 9, 50, 80);
    expect(wide).toBeGreaterThan(50);
    expect(wide).toBeLessThanOrEqual(80);
    expect(fovToHold(c, [[40, 1, 0]], 16 / 9, 50, 80)).toBe(80);
  });
});

/** The scene's camera, as CampusScene draws it each frame (before the game steps) */
function scene() {
  const f = makeFollow();
  const fl = (x: number, z: number) => floorAt(x, z).y;
  return (dt = DT) => {
    const cut = arena.cut;
    follow(f, arena.cam, dt, cut, solidAt, fl);
    arena.cut = false;
    return { p: f.p, l: f.l, cut };
  };
}

function expectDrawable(p: number[], l: number[], what: string) {
  for (const v of [...p, ...l]) expect(Number.isFinite(v), what).toBe(true);
  expect(solidAt(p[0], p[1], p[2]), what).toBe(false);
  expect(ballClear(p[0], p[1], p[2], CAM_CLEAR, solidAt), what).toBe(true);
  expect(p[1] - floorAt(p[0], p[2]).y, what).toBeGreaterThan(CAM_FLOOR - 0.01);
  expect(Math.hypot(l[0] - p[0], l[1] - p[1], l[2] - p[2]), what).toBeGreaterThanOrEqual(LOOK_MIN - 1e-6);
}

describe('the 2-on-2’s camera', () => {
  const courts = HOOPS.filter((h) => h.side === 1).length;

  it('has its opening shot ready the moment a game starts (no frame from the last game, or from inside the hill)', () => {
    for (let k = 0; k < courts; k++) {
      // a stale camera: the world's origin (under the hill), as at first load
      Object.assign(arena.cam, { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0 });
      arena.cut = false;
      const bot = startBotGame(k, 3 + k);
      // the scene draws before the game's first step
      const draw = scene();
      const { p, l, cut } = draw();
      expect(cut).toBe(true);
      expectDrawable(p, l, `court ${k}`);
      // over this court, high and wide, looking at it
      expect(Math.hypot(p[0] - bot.h.x, p[2] - bot.h.z)).toBeLessThan(35);
      expect(p[1] - floorAt(p[0], p[2]).y).toBeGreaterThan(6);
      expect(Math.hypot(l[0] - bot.h.x, l[2] - bot.h.z)).toBeLessThan(12);
      endMatch();
    }
  });

  it('cranes down from the opening shot to the court’s, smoothly', () => {
    const bot = startBotGame(0, 5);
    const draw = scene();
    let prev = draw().p.slice();
    const startY = prev[1];
    let maxStep = 0;
    for (let t = 0; t < 2.6 && match.phase === 'intro'; t += DT) {
      stepBot(bot);
      const { p, cut } = draw();
      if (!cut) maxStep = Math.max(maxStep, Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
      prev = p.slice();
    }
    expect(prev[1]).toBeLessThan(startY - 2.5);
    // (≤ 15 m/s at its quickest)
    expect(maxStep).toBeLessThan(0.25);
    endMatch();
  });

  it('cuts to a cutscene’s own shot, and eases back to the court after it (skipped or not)', () => {
    for (const skip of [false, true]) {
      const bot = startBotGame(1, 11);
      for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
      const draw = scene();
      draw();
      // the ball hurled out over a sideline
      const b = match.ball!;
      match.holder = null;
      match.flight = { kind: 'loose', t: 0 };
      match.windup = match.slam = match.jumper = match.dunking = null;
      match.shot = null;
      const [x, z] = toWorld(4, 0);
      Object.assign(b, { x, z, y: match.hoop!.y - 1.5, held: null });
      const [ox, oz] = toWorld(4, 30);
      const d = Math.hypot(ox - x, oz - z);
      launch(b, ((ox - x) / d) * 22, 3, ((oz - z) / d) * 22, 'you');
      let wentOut = false;
      let back = false;
      let prev: number[] | null = null;
      let maxStep = 0;
      for (let t = 0; t < 8; t += DT) {
        const was = match.phase;
        const pressed = skip && match.phase === 'out' && match.t > 0.5;
        stepBot(bot, pressed ? { skip: true } : {});
        const { p, l, cut } = draw();
        expectDrawable(p, l, `${match.phase} t ${t.toFixed(2)}`);
        if (match.phase === 'out' && was !== 'out') {
          wentOut = true;
          // the cut lands on the scene's own shot (not the court's, eased off)
          const o = match.out!;
          expect(Math.hypot(arena.cam.x - o.cx, arena.cam.z - o.cz)).toBeLessThan(0.5);
          expect(cut).toBe(true);
          expect(Math.hypot(p[0] - o.cx, p[2] - o.cz)).toBeLessThan(0.5);
        }
        if (wentOut && was === 'out' && match.phase !== 'out') back = true;
        if (back) {
          // no cut back: eased, a step at a time
          expect(cut).toBe(false);
          if (prev) maxStep = Math.max(maxStep, Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
          prev = p.slice();
          if (match.phase === 'live') break;
        }
      }
      expect(wentOut).toBe(true);
      expect(back).toBe(true);
      expect(maxStep).toBeLessThan(0.6);
      // and back at the court's shot by the time play's on
      const h = match.hoop!;
      expect(Math.hypot(arena.cam.lx - h.x, arena.cam.lz - h.z)).toBeLessThan(10);
      endMatch();
    }
  });

  it('a made basket cuts to the scorer, then eases back to the court', () => {
    const bot: Bot = startBotGame(2, 21);
    for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
    const draw = scene();
    draw();
    const h = match.hoop!;
    const b = match.ball!;
    match.holder = null;
    match.windup = match.slam = match.jumper = match.dunking = null;
    arena.flight = null;
    match.flight = { kind: 'shot', t: 0.5 };
    match.shot = { by: match.mate!, side: 'us', dist: 4, counts: true, dunk: false };
    Object.assign(b, { held: null, x: h.x, z: h.z, y: h.y + 0.25, vx: 0, vy: -2, vz: 0 });
    let cutIn = false;
    let back = false;
    let prev: number[] | null = null;
    let maxStep = 0;
    for (let t = 0; t < 6; t += DT) {
      const was = match.phase;
      stepBot(bot, match.phase === 'scored' && match.t > CELEBRATE_CUT + 0.6 ? { skip: true } : {});
      const { p, l, cut } = draw();
      expectDrawable(p, l, `${match.phase} t ${t.toFixed(2)}`);
      if (cut && was === 'scored') cutIn = true;
      if (was === 'scored' && match.phase !== 'scored') back = true;
      if (back) {
        expect(cut).toBe(false);
        if (prev) maxStep = Math.max(maxStep, Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
        prev = p.slice();
        if (match.phase === 'live') break;
      }
    }
    expect(cutIn).toBe(true);
    expect(back).toBe(true);
    expect(maxStep).toBeLessThan(0.6);
    endMatch();
  });

  it('is always drawable through whole games, on every court, wide screen and tall', () => {
    for (let k = 0; k < courts; k++)
      for (const aspect of [16 / 9, 9 / 19.5]) {
        arena.aspect = aspect;
        const bot = startBotGame(k, 40 + k);
        const draw = scene();
        for (let t = 0; t < 40 && match.phase !== 'over'; t += DT) {
          const { p, l } = draw();
          expectDrawable(p, l, `court ${k} ${match.phase}`);
          const c = arena.cam;
          for (const v of [c.x, c.y, c.z, c.lx, c.ly, c.lz, c.fov]) expect(Number.isFinite(v)).toBe(true);
          stepBot(bot);
        }
        endMatch();
      }
    arena.aspect = 0;
  });
});
