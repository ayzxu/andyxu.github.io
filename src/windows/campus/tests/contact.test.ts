/* The balls touch what touches them: as each game plays, at the moment of
   contact the racket's strings, the palm or the foot are on the ball as
   the people are drawn (tests/drawn.ts poses them as the scene does), not
   a hand's width off a keyframe that was only about right. */
import { afterAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../venues';
import { initialPlayer } from '../runner';
import { people, stepCrowd } from '../crowdSim';
import { games, joinGames, stepGames } from '../fieldPlay';
import { stepHoopers } from '../hoopers';
import { clearTouches, footTo, SIMPLE_LEGS, strikeOf, touchOf, type TouchKind } from '../contact';
import { limb } from '../crowdPose';
import { sim } from '../sim';
import { stepBalls } from '../ballPhysics';
import { PITCHES } from '../world';
import { pitchLocal, pitchWorld } from '../pitches';
import { endTennis, oppHit, startTennis, stepTennis, tennis, type TennisYou } from '../tennisGame';
import { restoreRandom, seedRandom } from './seeded';
import { drawn, faceGap, footGap, forearmGap, palmGap, type Drawn } from './drawn';
import { balls } from '../ballPhysics';
import { groundAt } from '../world';
import { joinVolley, stepVolley, volley, type LawnYou } from '../volleyGame';
import { joinSpike, spike, spikeTesting, stepSpike } from '../spikeballGame';
import { lawnCourts } from '../lawn';
import { groups, joinLife, step as stepGroup } from '../campusLife';

const DT = 1 / 60;

afterAll(() => {
  restoreRandom();
  people.length = 0;
  clearTouches();
});

const v = (b: { x: number; y: number; z: number }) => new THREE.Vector3(b.x, b.y, b.z);
const worst = (a: number[]) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

/** A frame of the pickup games, as the scene runs them (games, crowd, then the players tracked and drawn) */
function frame(you: ReturnType<typeof initialPlayer>) {
  sim.time += DT;
  stepGames(DT, { x: you.x, z: you.z, holding: null });
  stepBalls(DT, you.x, you.z);
  stepCrowd(DT, you, () => true);
  stepHoopers(DT);
}

describe('the leg reaches where it is sent', () => {
  it('puts the ankle on the point, knee forward, for points a foot can get to', () => {
    const l = limb();
    // (a body with no lean: the ankle's place from the leg's angles, as Crowd.tsx draws it)
    const ankle = (side: 1 | -1) => {
      const m = new THREE.Matrix4().makeTranslation(side * SIMPLE_LEGS.hx, SIMPLE_LEGS.hy, 0);
      m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(l.rx, 0, l.rz, 'XYZ')));
      m.multiply(new THREE.Matrix4().makeTranslation(0, -SIMPLE_LEGS.thigh, 0));
      m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(l.bend, 0, 0, 'XYZ')));
      return new THREE.Vector3(0, -SIMPLE_LEGS.shin, 0).applyMatrix4(m);
    };
    let far = 0;
    for (const side of [1, -1] as const)
      for (const [x, y, z] of [
        [0, 0.15, 0.3],
        [side * 0.1, 0.18, 0.35],
        [-side * 0.15, 0.2, 0.35],
        [side * 0.3, 0.3, 0.3],
        [0, 0.5, 0.55],
        [0, 0.12, -0.15],
      ]) {
        Object.assign(l, { rx: 0, rz: 0, bend: 0, end: 0 });
        footTo(l, side, SIMPLE_LEGS, x, y, z, 1);
        far = Math.max(far, ankle(side).distanceTo(new THREE.Vector3(x, y, z)));
        expect(l.bend, 'the knee folds the way knees do').toBeGreaterThanOrEqual(0);
      }
    expect(far).toBeLessThan(0.03);
  });
});

/** The first rally's court */
function rallies0() {
  const g = games.find((g) => g.kind === 'tennis');
  if (!g || g.kind !== 'tennis') throw new Error('no rally');
  return g.court;
}

describe('pickup tennis', () => {
  it('gives both players a racket, and its strings are on the ball every time it is hit', () => {
    seedRandom(11);
    people.length = 0;
    clearTouches();
    joinGames();
    const you = initialPlayer();
    // (near enough that the games play, off the courts)
    const c = rallies0();
    Object.assign(you, { x: c.x + 40, z: c.z + 40 });
    const gaps: number[] = [];
    const rallies = games.filter((g) => g.kind === 'tennis');
    const last = rallies.map((g) => ({ state: g.state, hitter: g.hitter }));
    for (let t = 0; t < 60; t += DT) {
      frame(you);
      rallies.forEach((g, i) => {
        if (g.kind !== 'tennis') return;
        const hitNow = g.state === 'fly' && (last[i].state === 'serve' || last[i].hitter !== g.hitter) && !g.path!.net;
        // (every player drawn every frame, as if on screen)
        const shown = g.players.map((w) => drawn(w, sim.time, DT));
        if (hitNow) {
          const k = g.hitter;
          gaps.push(faceGap(shown[k], v(g.ball), g.ball.r));
        }
        last[i] = { state: g.state, hitter: g.hitter };
      });
    }
    expect(gaps.length).toBeGreaterThan(20);
    // on the strings: within a couple of centimetres, every time
    expect(median(gaps.map(Math.abs))).toBeLessThan(0.02);
    expect(worst(gaps)).toBeLessThan(0.08);
  });
});

describe('the soccer kick-about', () => {
  it('kicks with the foot on the ball, and traps it with a foot', () => {
    seedRandom(5);
    people.length = 0;
    clearTouches();
    joinGames();
    const g = games.find((g) => g.kind === 'soccer')!;
    expect(g).toBeTruthy();
    if (g.kind !== 'soccer') return;
    const you = initialPlayer();
    Object.assign(you, { x: g.cx + 60, z: g.cz + 60 });
    const kicks: number[] = [];
    let was = g.state;
    for (let t = 0; t < 200; t += DT) {
      const before = g.state === 'trap' ? g.holder : null;
      // the frame the ball's sent: measured where it was struck
      const bx = g.ball.x;
      const by = g.ball.y;
      const bz = g.ball.z;
      frame(you);
      const shown = new Map(g.players.map((w) => [w, drawn(w, sim.time, DT)]));
      if (was === 'trap' && g.state === 'pass' && before) {
        // (the touch is on the ball as it left: where it was this frame)
        const d = shown.get(before)!;
        kicks.push(footGap(d, 1, new THREE.Vector3(bx, by, bz), g.ball.r));
        expect(touchOf(before)?.kind).toBe('foot');
      }
      was = g.state;
    }
    expect(kicks.length).toBeGreaterThan(5);
    expect(median(kicks.map(Math.abs))).toBeLessThan(0.04);
    expect(worst(kicks)).toBeLessThan(0.1);
  });
});

describe('a tennis match', () => {
  it('has the racket in their hand, its strings on every ball they hit, serves included', () => {
    seedRandom(3);
    people.length = 0;
    clearTouches();
    const c = PITCHES.find((p) => p.kind === 'tennis')!;
    const s = initialPlayer();
    const [x0, z0] = pitchWorld(c, -c.len / 2 - 1, 0);
    Object.assign(s, { x: x0, z: z0, y: 45.55 });
    joinGames();
    startTennis(c, x0, z0);
    const w = tennis.opp!;
    let you = { x: x0, z: z0 };
    const gaps: number[] = [];
    let seen = oppHit.t;
    for (let t = 0; t < 400 && tennis.on && tennis.phase !== 'over'; t += DT) {
      if (tennis.placeYou) {
        you = { ...tennis.placeYou };
        tennis.placeYou = null;
      }
      const b = tennis.ball!;
      const [yu, yv] = pitchLocal(c, you.x, you.z);
      const [bu, bv] = pitchLocal(c, b.x, b.z);
      const f = tennis.flight;
      let vx = 0;
      let vz = 0;
      let press = false;
      if (tennis.phase === 'rally' && f && f.by === 'them') {
        const want = Math.max(-4.5, Math.min(4.5, bv - 0.5)) - yv;
        const step = Math.max(-7 * DT, Math.min(7 * DT, want));
        const [nx, nz] = pitchWorld(c, yu, yv + step);
        vx = (nx - you.x) / DT;
        vz = (nz - you.z) / DT;
        you = { x: nx, z: nz };
        if (Math.abs(bu - yu) < 6 && !tennis.pending && Math.random() < 0.2) press = true;
      }
      if (tennis.phase === 'serve' && tennis.server === 'you' && Math.random() < 0.05) press = true;
      const me: TennisYou = { x: you.x, y: 45.55, z: you.z, vx, vz, f: press, q: false, aimX: Math.random() * 2 - 1, aimY: 0 };
      Object.assign(s, { x: you.x, z: you.z });
      sim.time += DT;
      stepGames(DT, { x: you.x, z: you.z, holding: null });
      stepTennis(DT, me);
      stepCrowd(DT, s, () => true);
      stepHoopers(DT);
      const d = drawn(w, sim.time, DT);
      // a ball they've just hit: the strings where it was struck
      if (oppHit.t < seen) gaps.push(faceGap(d, new THREE.Vector3(oppHit.x, oppHit.y, oppHit.z), b.r));
      seen = oppHit.t;
    }
    endTennis();
    expect(gaps.length).toBeGreaterThan(15);
    expect(median(gaps.map(Math.abs))).toBeLessThan(0.03);
    expect(worst(gaps)).toBeLessThan(0.15);
  });
});

/** How far a ball is off whatever's striking it, the way it's struck */
function strikeGap(d: Drawn, kind: TouchKind, c: THREE.Vector3, r: number): number {
  if (kind === 'forearms') return forearmGap(d, c, r);
  if (kind === 'fingers') return Math.max(palmGap(d, 0, c, r), palmGap(d, 1, c, r));
  return palmGap(d, 1, c, r);
}

const farYou = (x: number, z: number): LawnYou => ({ x, y: groundAt(x, z), z, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 });

describe('the lawn games, played among themselves', () => {
  it('volleyball: forearms under a pass, fingers over a set, the palm on a spike, every touch', () => {
    seedRandom(21);
    people.length = 0;
    balls.length = 0;
    clearTouches();
    joinVolley();
    const c = lawnCourts().volley!;
    const s = initialPlayer();
    const me = farYou(c.x + 30, c.z + 30);
    Object.assign(s, { x: me.x, z: me.z });
    const gaps: Record<string, number[]> = {};
    for (let t = 0; t < 90; t += DT) {
      sim.time += DT;
      stepVolley(DT, me);
      stepCrowd(DT, s, () => true);
      stepHoopers(DT);
      for (const w of people) {
        if (!w.play) continue;
        const d = drawn(w, sim.time, DT);
        const a = strikeOf(w);
        if (a && a.t === 0) (gaps[a.kind] ??= []).push(strikeGap(d, a.kind, new THREE.Vector3(a.x, a.y, a.z), a.r));
      }
    }
    const all = Object.values(gaps).flat();
    expect(all.length).toBeGreaterThan(20);
    expect(median(all.map(Math.abs))).toBeLessThan(0.04);
    void volley;
  }, 60000);

  it('spikeball: the same, and the ball in the hand that carries it', () => {
    seedRandom(8);
    people.length = 0;
    balls.length = 0;
    clearTouches();
    joinSpike();
    const c = lawnCourts().spike!;
    const s = initialPlayer();
    const me = farYou(c.x + 9, c.z);
    Object.assign(s, { x: me.x, z: me.z });
    const gaps: Record<string, number[]> = {};
    const held: number[] = [];
    for (let t = 0; t < 90; t += DT) {
      sim.time += DT;
      stepSpike(DT, me);
      stepCrowd(DT, s, () => true);
      stepHoopers(DT);
      const b = spike.ball!;
      for (const w of people) {
        if (!w.play) continue;
        const d = drawn(w, sim.time, DT);
        const a = strikeOf(w);
        if (a && a.t === 0) (gaps[a.kind] ??= []).push(strikeGap(d, a.kind, new THREE.Vector3(a.x, a.y, a.z), a.r));
        const tc = touchOf(w);
        // (carried: once it's up off the grass in the hand)
        const hand = (spikeTesting.state() as unknown as { hand: { stage: string; up?: number; t: number } | null }).hand;
        if (tc && tc.kind === 'hold' && tc.w >= 1 && hand && hand.stage === 'held' && hand.up !== undefined && hand.t > hand.up + 0.15) held.push(palmGap(d, 1, v(b), b.r * 1.4));
      }
    }
    const all = Object.values(gaps).flat();
    expect(all.length).toBeGreaterThan(20);
    expect(median(all.map(Math.abs))).toBeLessThan(0.04);
    expect(median(held.map(Math.abs))).toBeLessThan(0.02);
  }, 60000);
});

describe('out on the grass', () => {
  it('holds, throws and catches the frisbee and the football in the hands, and keeps the footbag up off the foot', () => {
    seedRandom(4);
    people.length = 0;
    clearTouches();
    joinLife();
    const you = initialPlayer();
    Object.assign(you, { x: 5000, z: 5000 });
    const hold: number[] = [];
    const caught: number[] = [];
    const footed: number[] = [];
    const bags: number[] = [];
    const lastState = new Map<object, string>();
    for (let t = 0; t < 120; t += DT) {
      sim.time += DT;
      for (const g of groups) stepGroup(g, DT);
      stepCrowd(DT, you, () => true);
      stepHoopers(DT);
      for (const g of groups) {
        if (g.kind === 'frisbee' || g.kind === 'football') {
          const o = g.thing;
          const was = lastState.get(g);
          if (g.holder && (g.state === 'hold' || g.state === 'throw')) {
            const d = drawn(g.holder.w, sim.time, DT);
            const gap = palmGap(d, 1, v(o), g.kind === 'frisbee' ? 0.125 : 0.08);
            if (was === 'fly') caught.push(gap);
            else if (touchOf(g.holder.w)?.w === 1) hold.push(gap);
          }
          lastState.set(g, g.state);
        }
        if (g.kind === 'cornhole' && g.bag && (g.state === 'aim' || g.state === 'toss')) {
          const i = g.end * 2 + (g.turn % 2);
          const d = drawn(g.mates[i].w, sim.time, DT);
          bags.push(palmGap(d, 1, v(g.bag.th), 0.07));
        }
      }
      // the footbag: measured at the frame each kick's made (tally)
      for (const g of groups) {
        if (g.kind !== 'footbag') continue;
        const k = (g as unknown as { _k?: number })._k ?? 0;
        if (g.tally.kicks > k) {
          const d = drawn(g.from.w, sim.time, DT);
          const side = touchOf(g.from.w)?.hand === 1 ? 0 : 1;
          footed.push(footGap(d, side, v(g.thing), 0.03));
        }
        (g as unknown as { _k?: number })._k = g.tally.kicks;
      }
    }
    expect(hold.length).toBeGreaterThan(100);
    expect(median(hold.map(Math.abs))).toBeLessThan(0.02);
    expect(caught.length).toBeGreaterThan(3);
    expect(worst(caught)).toBeLessThan(0.08);
    expect(footed.length).toBeGreaterThan(5);
    expect(median(footed.map(Math.abs))).toBeLessThan(0.04);
    expect(median(bags.map(Math.abs))).toBeLessThan(0.02);
  }, 60000);
});
