/* The other players in basketball move smoothly (npcMotion.ts): a change of
   move crossfades instead of snapping, then lands exactly on the new pose;
   a stance flickered between doesn't twitch; turns are quick but not
   instant; a nudge glides; a landing is taken in the knees; and the hand
   that's dribbling is on the ball at the top of every bounce, through a
   real game (where, posed as it was, the hand was 40 cm off it). */
import { afterAll, describe, expect, it } from 'vitest';
import { people, type Person } from '../crowdSim';
import { DRIBBLE_TOP, player, setMove, sportPose, steer, type Move } from '../fieldPlay';
import { finishPose, heldBy, holdHeld, motionOf, palmOf, reach, tickMotion, trackMotion, TURN, type Arms, type Limb, type PoseLike } from '../npcMotion';
import { makeBall } from '../ballPhysics';
import { notePalms } from '../contact';
import { stepHoopers } from '../hoopers';
import { match, players } from '../hoopsGame';
import { sim } from '../sim';
import { DT, restoreRandom, startBotGame, stepBot } from './hoopsBot';

afterAll(() => {
  restoreRandom();
  people.length = 0;
});

const ARMS: Arms = { sx: 0.2, sy: 1.42, sz: 0, upper: 0.28, fore: 0.26 };
const limb = (): Limb => ({ rx: 0, rz: 0, bend: 0, end: 0 });
const blankPose = (): PoseLike => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });
const setL = (l: Limb, rx: number, rz: number, bend: number, end: number) => Object.assign(l, { rx, rz, bend, end });

/** Crowd.tsx's poseOf, cut down: stood still (or striding), then the move */
function rawPose(w: Person, o: PoseLike): PoseLike {
  setL(o.legL, 0, 0.03, 0.06, 0);
  setL(o.legR, 0, -0.03, 0.06, 0);
  setL(o.armL, 0.04, 0.08, -0.15, 0);
  setL(o.armR, 0.04, -0.08, -0.15, 0);
  o.nod = o.turn = o.lean = o.lift = 0;
  if (w.gait > 0.15) {
    const run = w.gait > 2.6;
    for (const [leg, arm, ph] of [
      [o.legL, o.armL, w.phase],
      [o.legR, o.armR, w.phase + Math.PI],
    ] as const) {
      const fwd = 0.6 * Math.sin(ph);
      leg.rx = -fwd;
      leg.bend = 1.2 * Math.max(0, Math.cos(ph + 0.45));
      arm.rx = fwd * 0.8;
      arm.bend = run ? -1.45 : -0.3;
    }
    o.lean = run ? 0.2 : 0.05;
  }
  sportPose(w, o);
  return o;
}

const channels = (o: PoseLike) => [o.armL, o.armR, o.legL, o.legR].flatMap((l) => [l.rx, l.rz, l.bend, l.end]).concat([o.nod, o.turn, o.lean, o.lift]);

function npc(): Person {
  const w = player(0, 0, 0);
  w.y = 0;
  return w;
}

/** a frame: the game's clock, the tracking, then the pose */
function frame(w: Person, o: PoseLike) {
  w.play!.t += DT;
  tickMotion();
  trackMotion(w, DT, null, null);
  rawPose(w, o);
  finishPose(w, o, DT, 1, ARMS);
  return o;
}

describe('the crossfade between moves', () => {
  it('never jumps a joint far in one frame as the move changes, and ends on the new pose exactly', () => {
    const w = npc();
    const o = blankPose();
    const seq: Move[] = ['dribble', 'pass', 'defend', 'swipe', 'ready', 'shove', 'block', 'none', 'dunk', 'hang', 'shoot', 'dribble', 'hold', 'swipe', 'dunk', 'shoot'];
    // how far a joint goes in a frame beyond what the move's own animation does
    let worst = 0;
    let worstRaw = 0;
    let last: number[] | null = null;
    let lastRaw: number[] | null = null;
    for (const move of seq) {
      w.play!.style = 'power';
      setMove(w, move);
      for (let i = 0; i < 30; i++) {
        frame(w, o);
        const now = channels(o);
        const raw = channels(rawPose(w, blankPose()));
        if (last && lastRaw) {
          for (let k = 0; k < now.length; k++) {
            const own = Math.abs(raw[k] - lastRaw[k]);
            if (i === 0) worstRaw = Math.max(worstRaw, own);
            else worst = Math.max(worst, Math.abs(now[k] - last[k]) - own);
            if (i === 0) worst = Math.max(worst, Math.abs(now[k] - last[k]));
          }
        }
        last = now;
        lastRaw = raw;
      }
      // (half a second on: settled on the move's own pose)
      channels(o).forEach((v, k) => expect(v).toBeCloseTo(lastRaw![k], 6));
    }
    // unblended, a change of move snaps a joint well over a radian in a frame
    expect(worstRaw).toBeGreaterThan(1.5);
    expect(worst).toBeLessThan(0.5);
  });

  it('a stance flickered between every frame stays put', () => {
    const w = npc();
    const o = blankPose();
    setMove(w, 'defend');
    for (let i = 0; i < 30; i++) frame(w, o);
    for (let i = 0; i < 30; i++) {
      setMove(w, i % 2 ? 'defend' : 'none');
      frame(w, o);
      expect(motionOf(w)!.move).toBe('defend');
    }
    // asked for and kept: it shows
    setMove(w, 'none');
    for (let i = 0; i < 12; i++) frame(w, o);
    expect(motionOf(w)!.move).toBe('none');
    // an action never waits
    setMove(w, 'swipe');
    frame(w, o);
    expect(motionOf(w)!.move).toBe('swipe');
  });

  it('starting to run blends the arms in rather than popping them', () => {
    const w = npc();
    const o = blankPose();
    setMove(w, 'none');
    for (let i = 0; i < 20; i++) frame(w, o);
    const before = channels(o);
    w.gait = 3.5;
    w.phase = Math.PI / 2;
    frame(w, o);
    const after = channels(o);
    const raw = channels(rawPose(w, blankPose()));
    const jump = Math.max(...after.map((v, k) => Math.abs(v - before[k])));
    const rawJump = Math.max(...raw.map((v, k) => Math.abs(v - before[k])));
    expect(rawJump).toBeGreaterThan(1);
    expect(jump).toBeLessThan(rawJump * 0.25);
  });
});

describe('turning, nudges and landings', () => {
  it('turns quickly, not instantly', () => {
    const w = npc();
    const o = blankPose();
    for (let i = 0; i < 5; i++) frame(w, o);
    const was = w.yaw;
    w.yaw = was + Math.PI * 0.9;
    tickMotion();
    trackMotion(w, DT, null, null);
    expect(Math.abs(w.yaw - was)).toBeLessThanOrEqual(TURN * DT + 1e-9);
  });

  it('turns to run only once really going somewhere, without flipping round and back', () => {
    const w = npc();
    const o = blankPose();
    const p = w.play!;
    p.face = 0;
    frame(w, o);
    frame(w, o);
    let flips = 0;
    let was = motionOf(w)!.runFace;
    // a run of a few metres to the side, then a step or two back, a few times over
    for (const [tx, speed] of [
      [5, 5],
      [4.4, 2],
      [0, 5],
      [0.5, 1.5],
    ] as const) {
      p.tx = tx;
      p.speed = speed;
      for (let i = 0; i < 120; i++) {
        steer(w, DT);
        // (the crowd's step: on their spot, turning toward where they face)
        w.x = w.home[0];
        w.z = w.home[1];
        w.gait = p.pace;
        w.yaw += Math.atan2(Math.sin(w.home[2] - w.yaw), Math.cos(w.home[2] - w.yaw)) * Math.min(1, DT * 7);
        frame(w, o);
        const now = motionOf(w)!.runFace;
        if (now !== was) flips++;
        was = now;
      }
    }
    // turned to run and back, on each of the two long runs: no more
    expect(flips).toBeLessThanOrEqual(4);
    expect(flips).toBeGreaterThanOrEqual(2);
  });

  it('a small nudge of their spot glides; a cut snaps', () => {
    const w = npc();
    const o = blankPose();
    for (let i = 0; i < 5; i++) frame(w, o);
    w.x += 1.2;
    let mo = (frame(w, o), motionOf(w)!);
    expect(Math.abs(w.x + mo.ox - (w.x - 1.2))).toBeLessThan(0.25);
    for (let i = 0; i < 60; i++) mo = (frame(w, o), motionOf(w)!);
    expect(Math.abs(mo.ox)).toBeLessThan(0.01);
    w.x += 20;
    mo = (frame(w, o), motionOf(w)!);
    expect(mo.ox).toBe(0);
  });

  it('a landing is taken in the knees, then they stand back up', () => {
    const w = npc();
    const o = blankPose();
    setMove(w, 'ready');
    for (let i = 0; i < 30; i++) frame(w, o);
    const stood = o.lift;
    // coming down from a jump
    w.hop = 0.6;
    for (let i = 0; i < 20 && w.hop > 0; i++) {
      w.hop = w.hop < 0.05 ? 0 : w.hop - 0.07;
      frame(w, o);
    }
    let low = Infinity;
    let bend = 0;
    for (let i = 0; i < 10; i++) {
      frame(w, o);
      low = Math.min(low, o.lift);
      bend = Math.max(bend, o.legL.bend);
    }
    expect(low).toBeLessThan(stood - 0.05);
    expect(bend).toBeGreaterThan(0.9);
    for (let i = 0; i < 40; i++) frame(w, o);
    expect(o.lift).toBeCloseTo(stood, 3);
  });
});

describe('reaching', () => {
  it('puts the palm where it was sent, when it can reach, the elbow bent the right way', () => {
    const at = [0, 0, 0];
    for (const [x, y, z] of [
      [0.25, 1.0, 0.35],
      [0.0, 1.1, 0.4],
      [0.1, 1.9, 0.25],
      [0.3, 1.2, 0.4],
      // close in at the chest, and across it
      [0.12, 1.5, 0.25],
      [-0.05, 1.3, 0.3],
    ]) {
      for (const side of [1, -1] as const) {
        const l = limb();
        const tx = side * x;
        reach(l, side, ARMS, tx, y, z);
        palmOf(l, side, ARMS, at);
        expect(Math.hypot(at[0] - tx, at[1] - y, at[2] - z)).toBeLessThan(1e-6);
        // an elbow that folds the way elbows do
        expect(l.bend).toBeLessThan(0.05);
        expect(Math.abs(l.end)).toBeLessThan(1.4);
      }
    }
  });

  it('a ball held in the lawn games has both palms on it, either side', () => {
    const w = npc();
    w.yaw = 0.7;
    // chest high, a little out in front of them (forward is +sin(yaw), +cos(yaw))
    const b = makeBall('volley', Math.sin(0.7) * 0.32, 1.05, Math.cos(0.7) * 0.32, false);
    const o = blankPose();
    expect(holdHeld(w, o, 1, ARMS)).toBe(false);
    heldBy.set(w, b);
    try {
      expect(holdHeld(w, o, 1, ARMS)).toBe(true);
      const at = [0, 0, 0];
      for (const [l, side] of [
        [o.armL, 1],
        [o.armR, -1],
      ] as const) {
        palmOf(l, side, ARMS, at);
        // on the ball's surface, on its own side of it
        const lz = 0.32;
        const d = Math.hypot(at[0], at[1] - 1.05, at[2] - lz);
        expect(Math.abs(d - b.r)).toBeLessThan(0.05);
        expect(Math.sign(at[0])).toBe(side);
      }
    } finally {
      heldBy.delete(w);
    }
  });

  it('a dribble starts with the ball up in the hand, not on the floor', () => {
    const w = npc();
    setMove(w, 'none');
    setMove(w, 'dribble');
    expect(w.play!.t).toBe(DRIBBLE_TOP);
    expect(Math.abs(Math.sin(w.play!.t * 7.5))).toBeCloseTo(1, 6);
  });
});

/** a palm on the body (palmOf) out in the world, for someone drawn as Crowd.tsx draws them */
function toWorld(w: Person, o: PoseLike, size: number, l: number[]): [number, number, number] {
  const mo = motionOf(w)!;
  const yaw = w.yaw + w.spin;
  const [x, y0, z0] = l;
  // tipped forward by the lean (about x), then turned (about y)
  const y = y0 * Math.cos(o.lean) - z0 * Math.sin(o.lean);
  const z = y0 * Math.sin(o.lean) + z0 * Math.cos(o.lean);
  const wx = x * Math.cos(yaw) + z * Math.sin(yaw);
  const wz = -x * Math.sin(yaw) + z * Math.cos(yaw);
  return [w.x + mo.ox + wx * size, w.y + w.hop + o.lift * size + y * size, w.z + mo.oz + wz * size];
}

describe('the ball in their hands, through a real game', () => {
  it('the dribbling hand is on the ball at the top of each bounce, and hand to hand on a crossover; both hands gather a shot', { timeout: 60000 }, () => {
    let tops = 0;
    let crosses = 0;
    let worst = 0;
    let worstCross = 0;
    let gathers = 0;
    let lands = 0;
    let gives = 0;
    let worstGather = 0;
    let receives = 0;
    let reachOut = Infinity;
    const o = blankPose();
    const at = [0, 0, 0];
    // (four games: the games aren't quite the same run to run, and a
    // crossover or two more or less shouldn't decide it)
    for (const seed of [3, 11, 19, 27]) {
      const bot = startBotGame(seed % 2, seed);
      for (let f = 0; f < 60 * 50 && match.phase !== 'over'; f++) {
        // (their crossovers, more often than the game would: as it does it)
        const h = match.holder;
        if (h && h !== 'you' && match.ball!.held === h && (h.play!.cross ?? -1) < 0 && h.play!.t > 0.5 && Math.random() < 0.03) h.play!.cross = 0;
        stepBot(bot);
        stepHoopers(DT * sim.rate);
        for (const w of players()) {
          const mo = motionOf(w);
          if (!mo) continue;
          rawPose(w, o);
          finishPose(w, o, DT * sim.rate, w.look.size, ARMS);
          const p = w.play!;
          const b = match.ball!;
          const palmTo = (side: 1 | -1, up = b.r) => {
            palmOf(side === 1 ? o.armL : o.armR, side, ARMS, at);
            const [x, y, z] = toWorld(w, o, w.look.size, at);
            // (the ball as it's drawn: brought round to them, not put there)
            const [ox, oy, oz] = b.shift ?? [0, 0, 0];
            return Math.hypot(x - b.x - ox, y - (b.y + oy + up), z - b.z - oz);
          };
          if (mo.land === 0) lands++;
          if (mo.give === 0) gives++;
          if (w.react !== 0 || mo.k < 1) continue;
          // gathering a shot: both hands on it (once it's back up off the floor, picked up out of the dribble)
          if (mo.move === 'shoot' && b.held === w && p.t > 0.2) {
            gathers++;
            worstGather = Math.max(worstGather, palmTo(1, 0), palmTo(-1, 0));
          }
          // a pass on its way to them, close: hands out in front for it
          const f = match.flight;
          if (f?.kind === 'pass' && f.to === w && !b.held && Math.hypot(b.x - w.x, b.z - w.z) < 2 && w.gait < 0.15) {
            palmOf(o.armL, 1, ARMS, at);
            receives++;
            reachOut = Math.min(reachOut, at[2]);
          }
          if (mo.move !== 'dribble' || b.held !== w || w.hop > 0) continue;
          const c = p.cross ?? -1;
          const hand = p.hand === -1 ? 1 : -1;
          if (c < 0 && (p.bounce ?? 0) > 0.92) {
            tops++;
            worst = Math.max(worst, palmTo(hand));
          } else if (c >= 0 && c < 0.08) {
            crosses++;
            worstCross = Math.max(worstCross, palmTo(hand));
          } else if (c > 0.94 && c < 1) {
            crosses++;
            worstCross = Math.max(worstCross, palmTo(-hand as 1 | -1));
          }
        }
      }
    }
    expect(tops).toBeGreaterThan(30);
    expect(crosses).toBeGreaterThan(4);
    expect(worst).toBeLessThan(0.1);
    expect(worstCross).toBeLessThan(0.14);
    expect(gathers).toBeGreaterThan(10);
    // jumpers, blocks and dunks come down into the knees; catches are given with
    expect(lands).toBeGreaterThan(3);
    expect(gives).toBeGreaterThan(3);
    expect(worstGather).toBeLessThan(0.2);
    if (receives) expect(reachOut).toBeGreaterThan(0.3);
  });
});

describe('the ball in their hands, not floating by them', () => {
  it('held up in the air, gathering a shot or slamming it home, a palm is on the ball', { timeout: 60000 }, () => {
    const o = blankPose();
    const at = [0, 0, 0];
    let air = 0;
    let slams = 0;
    let worstAir = 0;
    let worstSlam = 0;
    for (const seed of [3, 11]) {
      const bot = startBotGame(seed % 2, seed);
      for (let f = 0; f < 60 * 40 && match.phase !== 'over'; f++) {
        stepBot(bot);
        stepHoopers(DT * sim.rate);
        for (const w of players()) {
          const mo = motionOf(w);
          if (!mo) continue;
          rawPose(w, o);
          finishPose(w, o, DT * sim.rate, w.look.size, ARMS);
          // (as Crowd.tsx does: the ball's kept to where the arms were drawn)
          notePalms(w, o, w.look.size, ARMS);
          const b = match.ball!;
          if (b.held !== w || w.react !== 0) continue;
          const gap = Math.min(
            ...([1, -1] as const).map((side) => {
              palmOf(side === 1 ? o.armL : o.armR, side, ARMS, at);
              const [x, y, z] = toWorld(w, o, w.look.size, at);
              const [ox, oy, oz] = b.shift ?? [0, 0, 0];
              return Math.hypot(x - b.x - ox, y - b.y - oy, z - b.z - oz) - b.r;
            }),
          );
          // (once it's settled in: a slam's first beat gathers it up)
          if (mo.move === 'dunk' && match.slam?.w === w && match.slam.t > 0.1) {
            slams++;
            worstSlam = Math.max(worstSlam, gap);
          } else if (mo.move === 'dribble' && w.hop > 0.05 && mo.k >= 1) {
            air++;
            worstAir = Math.max(worstAir, gap);
          }
        }
      }
    }
    expect(slams).toBeGreaterThan(10);
    expect(worstSlam).toBeLessThan(0.05);
    if (air) expect(worstAir).toBeLessThan(0.05);
  });
});
