/* The contest's dunks (dunkMoves.ts) on the figure itself: that the hand is
   really on the ball all the way round, that the ball goes round the body
   and not through it, and that each is what it's called: an eastbay goes
   under the leg, an underboth under both, a scorpion up from behind. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { animateRunner, buildRunner, poseArena, sizeOf, type Rig } from '../runner';
import { CONTACT, DUNKS, LIFT, YOURS_ONLY, dunkAt, dunkFlight, turnedAt, type DunkId } from '../dunks';
import { gripsAt, holdAt, moveOf, MOVES, type MoveId } from '../dunkMoves';
import { armTo, dunkBall, handDunk, inAir, seatDunk, type InAir } from '../dunkRig';

const IDS = Object.keys(MOVES) as MoveId[];
const RIM: [number, number, number] = [0, 3.05, 0];
const WAY = { rim: RIM, ax: 1, az: 0 };

/** a dunk of theirs from 4.4 m out, coming in along +x (facing −x) */
function flight(id: DunkId, size: number, from = 4.4) {
  const d = DUNKS[id];
  const f = { ...dunkFlight(d, from, 0, 0, RIM, 1, 0, 6, true, size), spin: d.spin, face: Math.PI / 2 };
  const at = (k: number): InAir => {
    const [x, y, z] = dunkAt(f, f.dunk!, k * f.T);
    return inAir(f, k * f.T, x, y, z, f.face, size);
  };
  return { f, at };
}
const rig = buildRunner();
const size = sizeOf(rig);
/** the figure as it's drawn, `k` through */
function pose(rig: Rig, id: DunkId, k: number, at: (k: number) => InAir) {
  const a = at(k);
  rig.root.position.set(a.x, a.y, a.z);
  rig.root.rotation.set(0, Math.PI * 1.5, 0);
  animateRunner(rig, { phase: 0, time: 0, air: k > LIFT ? 1 : 0, bank: 0 }, 0, k > LIFT, 0, 0, () => 0);
  rig.elbow[0].rotation.set(rig.elbow[0].rotation.x, 0, 0);
  rig.elbow[1].rotation.set(rig.elbow[1].rotation.x, 0, 0);
  poseArena(rig, 'dunk', 1, { dunk: id, k, air: 1, up: 0 });
  seatDunk(rig, id, a);
  handDunk(rig, id, a, WAY, at);
  rig.root.updateMatrixWorld(true);
}
const ballAt = (id: DunkId, k: number, at: (k: number) => InAir, second = false) => {
  const p = { x: 0, y: 0, z: 0 };
  expect(dunkBall(id, at(k), WAY, at, p, second)).toBe(true);
  return new THREE.Vector3(p.x, p.y, p.z);
};
const seg = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
const where = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
/** a point as the hips have it: to their left, up, ahead */
const body = (p: THREE.Vector3) => rig.root.worldToLocal(p.clone());

describe('fifty dunks', () => {
  it('each has its own name, what it is, and how hard', () => {
    const all = Object.values(DUNKS);
    expect(all.length).toBeGreaterThanOrEqual(50);
    expect(new Set(all.map((d) => d.name)).size).toBe(all.length);
    for (const d of all) {
      expect(d.calls.length).toBeGreaterThan(0);
      expect(d.about.length).toBeGreaterThan(10);
      expect(d.hard).toBeGreaterThanOrEqual(1);
      expect(d.hard).toBeLessThanOrEqual(10);
      expect(DUNKS[d.id]).toBe(d);
    }
    for (const id of IDS) expect(DUNKS[id], id).toBeDefined();
  });

  it('the arm goes where it’s put, wherever that is', () => {
    const rnd = new THREE.Vector3();
    const one = buildRunner();
    for (let n = 0; n < 600; n++) {
      const i = (n % 2) as 0 | 1;
      one.shoulder[i].rotation.set(0, 0, 0);
      one.elbow[i].rotation.set(0, 0, 0);
      one.root.updateMatrixWorld(true);
      const u = ((n * 0.618) % 1) * 2 - 1;
      const t = n * 2.399;
      rnd.set(Math.sqrt(1 - u * u) * Math.cos(t), u, Math.sqrt(1 - u * u) * Math.sin(t)).multiplyScalar(0.13 + (n % 37) / 37 * 0.4);
      const to = where(one.shoulder[i]).add(rnd);
      armTo(one, i, to, 1);
      one.root.updateMatrixWorld(true);
      // (the palm's a little proud of the end of the arm)
      expect(where(one.hands[i]).distanceTo(to)).toBeLessThan(0.035);
    }
    one.dispose();
  });

  it('whoever’s hand has it, has it: all the way from the floor to the rim', () => {
    for (const id of IDS) {
      const { at } = flight(id, size);
      const m = moveOf(id)!;
      for (let k = 0.04; k < CONTACT; k += 0.02) {
        pose(rig, id, k, at);
        const h = holdAt(m.ball, k);
        if (h === 'air' || h === 'glass' || (m.finish === 'throw' && k > 0.7)) continue;
        const b = ballAt(id, k, at);
        for (const [i, side] of [[0, 'left'], [1, 'right']] as const) {
          if (h !== 'both' && h !== side) continue;
          expect(where(rig.hands[i]).distanceTo(b), `${id} ${side} at ${k.toFixed(2)}`).toBeLessThan(0.12 + 0.11);
        }
        if (m.second) expect(where(rig.hands[0]).distanceTo(ballAt(id, k, at, true)), `${id} the second at ${k.toFixed(2)}`).toBeLessThan(0.23);
      }
    }
  });

  it('it goes round them, not through them', () => {
    for (const id of IDS) {
      const { at } = flight(id, size);
      for (let k = 0.08; k < CONTACT - 0.02; k += 0.01) {
        pose(rig, id, k, at);
        const b = ballAt(id, k, at);
        const hips = [where(rig.hip[0]), where(rig.hip[1])];
        const knees = [where(rig.knee[0]), where(rig.knee[1])];
        const waist = hips[0].clone().add(hips[1]).multiplyScalar(0.5);
        const chest = where(rig.shoulder[0]).add(where(rig.shoulder[1])).multiplyScalar(0.5);
        const said = `${id} at ${k.toFixed(2)}`;
        // (a basketball's 12 cm; thighs and shins are round, the body a flat-ish thing about 10 deep)
        expect(seg(b, waist, chest), `${said}: the body`).toBeGreaterThan(0.17);
        expect(b.distanceTo(where(rig.neck).lerp(where(rig.head), 1)), `${said}: the head`).toBeGreaterThan(0.12);
        for (const i of [0, 1]) {
          expect(seg(b, hips[i], knees[i]), `${said}: a thigh`).toBeGreaterThan(0.13);
          expect(seg(b, knees[i], where(rig.ankle[i])), `${said}: a shin`).toBeGreaterThan(0.12);
        }
      }
    }
  });

  it('it never jumps, and it’s over the hole as it goes down', () => {
    for (const id of IDS) {
      const { f, at } = flight(id, size);
      let last = ballAt(id, 0, at);
      for (let k = 0.005; k <= CONTACT; k += 0.005) {
        const b = ballAt(id, k, at);
        expect(b.distanceTo(last) / (0.005 * f.T), `${id} at ${k.toFixed(3)}`).toBeLessThan(24);
        last = b;
      }
      expect(Math.hypot(last.x, last.z), id).toBeLessThan(0.1);
      expect(last.y - RIM[1], id).toBeGreaterThan(0);
      expect(last.y - RIM[1], id).toBeLessThan(0.3);
    }
  });

  it('nobody’s head is in the board, nor their feet on the floor', () => {
    for (const id of IDS) {
      const { at } = flight(id, size);
      for (let k = 0.3; k <= CONTACT + 0.02; k += 0.02) {
        pose(rig, id, k, at);
        const head = where(rig.neck).add(new THREE.Vector3(0, 0.12, 0).applyQuaternion(rig.neck.getWorldQuaternion(new THREE.Quaternion())));
        if (head.y > 2.85 && head.y < 4) expect(head.x, `${id} at ${k.toFixed(2)}`).toBeGreaterThan(-0.375 + 0.1);
        for (const a of rig.ankle) expect(where(a).y, `${id} at ${k.toFixed(2)}`).toBeGreaterThan(0.12);
      }
    }
  });
});

describe('each is what it’s called', () => {
  /** where the ball crosses from one of their sides to the other, and what's over it */
  const crossings = (id: MoveId) => {
    const { at } = flight(id, size);
    const out: { k: number; z: number; under: [boolean, boolean]; behind: boolean; from: number }[] = [];
    let was: THREE.Vector3 | null = null;
    /** where a thigh is over the ball, looking down on them */
    let passed: [boolean, boolean] = [false, false];
    for (let k = 0.16; k < 0.62; k += 0.004) {
      pose(rig, id, k, at);
      const b = body(ballAt(id, k, at));
      const low = (i: number) => {
        const h = body(where(rig.hip[i]));
        const n = body(where(rig.knee[i]));
        // (under it: between the hip and the knee, in line with the leg, and lower)
        const u = (b.z - h.z) / (n.z - h.z || 1e-6);
        return u > 0.1 && u < 0.95 && Math.abs(b.x - (h.x + (n.x - h.x) * u)) < 0.09 && b.y < h.y + (n.y - h.y) * u - 0.1;
      };
      passed = [passed[0] || low(0), passed[1] || low(1)];
      if (was && Math.sign(was.x) !== Math.sign(b.x) && b.x !== 0) out.push({ k, z: b.z, under: passed, behind: b.z < -0.15, from: Math.sign(was.x) });
      was = b;
    }
    return { out, passed };
  };
  it('between the legs: under the one leg', () => {
    for (const id of ['betweenLegs', 'inverted', 'eastbayReverse', 'eastbay360', 'inverted360', 'eastbayHoney', 'backLegs'] as const) expect(crossings(id).passed, id).toEqual([false, true]);
  });
  it('under both, and twice through', () => {
    for (const id of ['underboth', 'underboth360', 'underbothReverse', 'doubleEastbay'] as const) expect(crossings(id).passed, id).toEqual([true, true]);
  });
  it('behind the back', () => {
    for (const id of ['behindBack', 'behindBack360', 'backLegs'] as const) expect(crossings(id).out.some((c) => c.behind && c.from < 0), id).toBe(true);
  });
  it('let go of behind them, and caught in front, most of a turn later', () => {
    const { at } = flight('lostFound', size);
    const m = MOVES.lostFound;
    const [lost, found] = [m.ball.findIndex((b) => b[4] === 'air'), m.ball.findIndex((b) => b[4] === 'air') + 1].map((i) => m.ball[i][0]);
    pose(rig, 'lostFound', lost, at);
    expect(body(ballAt('lostFound', lost, at)).z).toBeLessThan(-0.2);
    pose(rig, 'lostFound', found, at);
    expect(body(ballAt('lostFound', found, at)).z).toBeGreaterThan(0.2);
    expect(turnedAt('lostFound', 1, found).yaw - turnedAt('lostFound', 1, lost).yaw).toBeGreaterThan(1.6);
    expect(gripsAt(m.ball, (lost + found) / 2)[1]).toBeLessThan(0.3);
  });
  it('a scorpion comes up from behind, their face to the floor', () => {
    for (const id of ['scorpion', 'scorpion360'] as const) {
      const { at } = flight(id, size);
      pose(rig, id, 0.72, at);
      expect(body(ballAt(id, 0.72, at)).z).toBeLessThan(-0.4);
      const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.neck.getWorldQuaternion(new THREE.Quaternion()));
      expect(ahead.y).toBeLessThan(-0.8);
    }
  });
  it('an elbow finish is in to the elbow, and only those', () => {
    for (const id of IDS) {
      const { at } = flight(id, size);
      pose(rig, id, 0.9, at);
      const m = moveOf(id)!;
      const deep = [0, 1].filter((i) => where(rig.hands[i]).y < RIM[1] - 0.2 && Math.hypot(where(rig.hands[i]).x, where(rig.hands[i]).z) < 0.2).length;
      expect(deep, id).toBe(m.finish === 'elbow' ? 1 : m.finish === 'elbows' ? 2 : 0);
    }
  });
  it('they go round as many times as they say, and the reverses end with their back to it', () => {
    for (const d of Object.values(DUNKS)) {
      for (const way of [1, -1]) {
        const t = turnedAt(d.id, d.spin * way || way, CONTACT);
        if (d.spin) expect(t.yaw / (Math.PI * 2), d.id).toBeCloseTo(d.spin * way, 1);
        const whole = moveOf(d.id) || d.flip ? t.over / (Math.PI * 2) - d.flip : 0;
        // (all the way over by then: whatever's left is a lean)
        expect(Math.abs(whole), d.id).toBeLessThan(0.23);
      }
    }
    expect(DUNKS.spin540.spin).toBe(1.5);
    expect(DUNKS.spin720.spin).toBe(2);
  });
  it('the crowd are only asked for what they can do', () => {
    for (const id of ['flip', 'doubleFlip', 'corkscrew', 'sideFlip', 'scorpion', 'lostFound', 'offGlass', 'twoBalls', 'superman'] as DunkId[]) expect(YOURS_ONLY.has(id), id).toBe(true);
    for (const id of ['betweenLegs', 'underboth360', 'spin720', 'behindBack', 'honeydip'] as DunkId[]) expect(YOURS_ONLY.has(id), id).toBe(false);
  });
  it('there’s time to do each part of it, in order', () => {
    for (const id of IDS) {
      const b = MOVES[id].beats;
      for (let i = 0; i < b.length; i++) {
        expect(b[i][0], id).toBeGreaterThan(i ? b[i - 1][0] + 0.085 : 0.2);
        expect(b[i][0], id).toBeLessThan(0.64);
      }
    }
  });
});
