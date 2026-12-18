import { describe, expect, it } from 'vitest';
import '../venues';
import { people } from '../crowdSim';
import { joinGames } from '../fieldPlay';
import { floorAt, PITCHES } from '../world';
import { pitchLocal, pitchWorld } from '../pitches';
import { courtBox, endTennis, offFence, startTennis, stepTennis, tennis, type TennisYou } from '../tennisGame';

/* The courts' chain-link: the ball comes off it (and off the next court's
   net) instead of going through, whatever it's hit at, and the opponent
   never runs through it. */

const DT = 1 / 60;
const COURTS = PITCHES.filter((p) => p.kind === 'tennis');

/** A game on court c from end `end`, you standing on your baseline */
function play(c: (typeof COURTS)[number], end: 1 | -1) {
  people.length = 0;
  joinGames();
  const [x, z] = pitchWorld(c, -end * (c.len / 2 + 1), 0);
  startTennis(c, x, z);
  const { box, nets } = courtBox(c, end);
  const local = (px: number, pz: number) => {
    const [u, v] = pitchLocal(c, px, pz);
    return [u * end, v * end] as const;
  };
  const me: TennisYou = { x, y: floorAt(x, z).y, z, vx: 0, vz: 0, f: false, q: false, aimX: 0, aimY: 0 };
  return { box, nets, local, me };
}

type Shot = { u: number; v: number; h: number; vu: number; vv: number; vh: number; spin?: number; by?: 'you' | 'them'; bounces?: number };
function launch(s: Shot) {
  tennis.phase = 'rally';
  tennis.t = 0;
  tennis.flight = { spin: 0, by: 'you', bounces: 0, shot: 'flat', charge: 0.5, serve: false, box: 0, ...s };
}

describe('tennis fences', () => {
  it('finds the fence round every court, a few metres past its lines', () => {
    for (const c of COURTS) {
      for (const end of [1, -1] as const) {
        const { box } = courtBox(c, end);
        expect(box.u0).toBeLessThan(-11.885 - 4);
        expect(box.u1).toBeGreaterThan(11.885 + 4);
        expect(box.v0).toBeLessThan(-5.5 - 1.5);
        expect(box.v1).toBeGreaterThan(5.5 + 1.5);
        expect(box.u1 - box.u0).toBeLessThan(40);
      }
    }
  });

  it('keeps every low ball inside, hit any way at up to 45 m/s', () => {
    let fenced = 0;
    for (const c of COURTS) {
      for (const end of [1, -1] as const) {
        const { box, local, me } = play(c, end);
        for (let n = 0; n < 40; n++) {
          const speed = 8 + Math.random() * 37;
          const a = Math.random() * Math.PI * 2;
          const h = 0.2 + Math.random() * 1.6;
          // never higher than the fence on the way
          const vh = Math.sqrt(Math.max(0, 2 * 9.81 * (box.high - 0.3 - h))) * Math.random();
          launch({ u: (Math.random() - 0.5) * 22, v: (Math.random() - 0.5) * 9, h, vu: Math.cos(a) * speed, vv: Math.sin(a) * speed, vh, by: Math.random() < 0.5 ? 'you' : 'them' });
          let hit = false;
          const shot = tennis.flight;
          for (let k = 0; k < 240 && tennis.flight; k++) {
            stepTennis(DT, me);
            const b = tennis.ball!;
            const [u, v] = local(b.x, b.z);
            expect(u).toBeGreaterThan(box.u0 - 0.02);
            expect(u).toBeLessThan(box.u1 + 0.02);
            expect(v).toBeGreaterThan(box.v0 - 0.02);
            expect(v).toBeLessThan(box.v1 + 0.02);
            if (Math.abs(u - box.u0) < 0.2 || Math.abs(u - box.u1) < 0.2 || Math.abs(v - box.v0) < 0.2 || Math.abs(v - box.v1) < 0.2) hit = true;
            if (tennis.phase === 'serve') break;
            // (someone's hit it back: that's another ball, maybe a lob over the top)
            if (tennis.flight !== shot) break;
          }
          if (hit) fenced++;
        }
        endTennis();
      }
    }
    expect(fenced).toBeGreaterThan(50);
  }, 60_000);

  it('takes a ball flat out into a corner and drops it there', () => {
    const c = COURTS[1];
    const { box, local, me } = play(c, 1);
    for (const [cu, cv] of [
      [box.u0, box.v0],
      [box.u0, box.v1],
      [box.u1, box.v0],
      [box.u1, box.v1],
    ]) {
      const d = Math.hypot(cu, cv);
      launch({ u: 0.5 * Math.sign(cu), v: 0, h: 1, vu: (cu / d) * 45, vv: (cv / d) * 45, vh: 1.5, by: cu > 0 ? 'you' : 'them' });
      let u = 0;
      let v = 0;
      for (let k = 0; k < 100 && tennis.phase !== 'serve'; k++) {
        stepTennis(DT, me);
        [u, v] = local(tennis.ball!.x, tennis.ball!.z);
        expect(u).toBeGreaterThan(box.u0 - 0.02);
        expect(u).toBeLessThan(box.u1 + 0.02);
        expect(v).toBeGreaterThan(box.v0 - 0.02);
        expect(v).toBeLessThan(box.v1 + 0.02);
      }
      // it ends up by the corner it was hit at, not back across the court
      expect(Math.hypot(u - cu, v - cv)).toBeLessThan(6);
      // and the point's over: no fence ball is still in play
      expect(tennis.phase).not.toBe('rally');
    }
    endTennis();
  });

  it('calls a ball that hits the fence before bouncing out, and after bouncing in a winner', () => {
    const c = COURTS[0];
    const { me } = play(c, 1);
    tennis.points = { you: 0, them: 0 };
    // yours, flat and hard over their baseline, too low to bounce first
    launch({ u: 5, v: 0, h: 1.1, vu: 45, vv: 0, vh: 0.8, by: 'you' });
    for (let k = 0; k < 60 && tennis.phase === 'rally'; k++) stepTennis(DT, me);
    expect(tennis.points.them).toBe(1);
    expect(tennis.banner?.text).toMatch(/^Out/);
    // theirs, bounced in on your side and on into the fence behind you
    for (let k = 0; k < 400 && tennis.phase !== 'serve'; k++) stepTennis(DT, me);
    // (out wide of it, so you don't play it)
    launch({ u: -10, v: 4, h: 0.3, vu: -25, vv: 0, vh: 3, by: 'them', bounces: 1 });
    for (let k = 0; k < 60 && tennis.phase === 'rally'; k++) stepTennis(DT, me);
    expect(tennis.points.them).toBe(2);
    endTennis();
  });

  it('stops a ball at the net on the next court', () => {
    const c = COURTS.find((p) => courtBox(p, 1).nets.length > 1)!;
    const { nets, local, me } = play(c, 1);
    const next = nets[1];
    launch({ u: next.u - 2, v: next.v, h: 0.4, vu: 22, vv: 0, vh: 0.5, by: 'them', bounces: 1 });
    for (let k = 0; k < 90; k++) {
      stepTennis(DT, me);
      if (!tennis.flight) break;
      expect(local(tennis.ball!.x, tennis.ball!.z)[0]).toBeLessThan(next.u + 0.1);
    }
    endTennis();
  });

  it('lets a ball over the top and down on the ground outside', () => {
    const c = COURTS[2];
    const { box, local, me } = play(c, 1);
    launch({ u: 8, v: 0, h: 1, vu: 14, vv: 0, vh: 12, by: 'you' });
    let over = false;
    for (let k = 0; k < 110 && tennis.phase !== 'serve'; k++) {
      stepTennis(DT, me);
      const b = tennis.ball!;
      if (local(b.x, b.z)[0] > box.u1) over = true;
      expect(b.y).toBeGreaterThan(floorAt(b.x, b.z, b.y + 1).y - 0.01);
    }
    expect(over).toBe(true);
    endTennis();
  });

  it('lets a dead ball over the fence come to rest near it, not 40 m down the bank', () => {
    let worst = 0;
    for (const c of COURTS)
      for (const end of [1, -1] as const)
        for (const dir of [1, -1])
          for (const ang of [-0.5, 0, 0.5])
            for (const [sp, vh] of [
              [36, 9],
              [22, 7],
              [14, 5],
            ]) {
              const { box, me } = play(c, end);
              launch({ u: dir * 8, v: 0, h: 1, vu: dir * sp * Math.cos(ang), vv: sp * Math.sin(ang), vh, bounces: 1 });
              let far = 0;
              for (let k = 0; k < 600 && tennis.phase !== 'serve'; k++) {
                stepTennis(DT, me);
                const f = tennis.flight;
                if (!f) break;
                far = Math.max(far, box.u0 - f.u, f.u - box.u1, box.v0 - f.v, f.v - box.v1);
                const b = tennis.ball!;
                expect(b.y).toBeGreaterThan(floorAt(b.x, b.z, b.y + 1).y - 0.01);
              }
              worst = Math.max(worst, far);
            }
    // (it used to go 39 m)
    expect(worst).toBeLessThan(9);
    endTennis();
  });

  it('moves no further in one long frame than in a twentieth of a second', () => {
    const c = COURTS[1];
    const a = play(c, 1);
    launch({ u: -6, v: 0, h: 1, vu: 30, vv: 2, vh: 3 });
    const t0 = tennis.t;
    stepTennis(2.5, a.me);
    const long = { ...tennis.flight!, t: tennis.t - t0 };
    const b = play(c, 1);
    launch({ u: -6, v: 0, h: 1, vu: 30, vv: 2, vh: 3 });
    stepTennis(0.05, b.me);
    expect(long.u).toBeCloseTo(tennis.flight!.u, 6);
    expect(long.v).toBeCloseTo(tennis.flight!.v, 6);
    expect(long.h).toBeCloseTo(tennis.flight!.h, 6);
    expect(long.t).toBeCloseTo(0.05, 6);
    // and a frame time that isn't a number moves nothing
    const before = { ...tennis.flight! };
    stepTennis(NaN, b.me);
    expect(tennis.flight!.u).toBe(before.u);
    endTennis();
  });

  it('bounces off the fence from either side, and not over its top', () => {
    const box = { u0: -17, u1: 17, v0: -7, v1: 7, high: 3 };
    const f = { u: 16.9, v: 0, h: 1, vu: 30, vv: 2, vh: 0 };
    f.u += f.vu / 60;
    expect(offFence(f, 16.9, 0, box)).toBe(true);
    expect(f.u).toBeLessThan(17);
    expect(f.vu).toBeLessThan(0);
    const g = { u: 17.1, v: 0, h: 1, vu: -30, vv: 0, vh: 0 };
    g.u += g.vu / 60;
    expect(offFence(g, 17.1, 0, box)).toBe(true);
    expect(g.u).toBeGreaterThan(17);
    const over = { u: 16.9, v: 0, h: 3.5, vu: 30, vv: 0, vh: 0 };
    over.u += over.vu / 60;
    expect(offFence(over, 16.9, 0, box)).toBe(false);
  });

  it('never has the opponent run through the fence, chasing anything', () => {
    for (const c of COURTS.slice(0, 3)) {
      const { box, local, me } = play(c, 1);
      for (let n = 0; n < 30; n++) {
        // all sorts of yours to them: deep, wide, high
        const a = (Math.random() - 0.5) * 1.2;
        launch({ u: -8, v: (Math.random() - 0.5) * 6, h: 1, vu: Math.cos(a) * (15 + Math.random() * 25), vv: Math.sin(a) * 20, vh: 2 + Math.random() * 8, by: 'you' });
        for (let k = 0; k < 300 && tennis.phase !== 'serve'; k++) {
          stepTennis(DT, me);
          const w = tennis.opp!;
          const [u, v] = local(w.home[0], w.home[1]);
          expect(u).toBeLessThan(box.u1 - 0.5);
          expect(v).toBeGreaterThan(box.v0 + 0.5);
          expect(v).toBeLessThan(box.v1 - 0.5);
        }
      }
      endTennis();
    }
  });
});
