/* A pose (pose.ts): packed and read again it's the same, nonsense isn't one,
   and a string of them plays back as it was, whatever the wire does to it. */

import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE } from '../onlineProtocol';
import { apart, CAR, copyPose, DELAY, GAP, gapFor, HAS, JOINT_COUNT, looksLikePose, newPose, packPose, POSE_MOST, readPose, RIDE, startling, Track, type Pose } from '../pose';
import { mulberry } from './seeded';

const anyTurn = (r: () => number, q: Float32Array, i: number) => {
  let l = 0;
  for (let k = 0; k < 4; k++) l += (q[i + k] = r() * 2 - 1) ** 2;
  for (let k = 0; k < 4; k++) q[i + k] /= Math.sqrt(l);
};
/** Somebody doing everything at once */
function anyPose(seed: number): Pose {
  const r = mulberry(seed);
  const some = (n: number) => (r() * 2 - 1) * n;
  const p = newPose();
  Object.assign(p, { at: r() * 60, flags: 127, x: some(400), y: 40 + some(30), z: some(400), open: r(), boost: r(), thrust: r() });
  anyTurn(r, p.q, 0);
  p.body = [some(0.4), 0.9 + some(0.4), some(0.4)];
  for (let j = 0; j < JOINT_COUNT; j++) anyTurn(r, p.joints, j * 4);
  p.wrists = [some(1), some(1)];
  Object.assign(p.ride, { kind: Math.floor(r() * 9), x: p.x + some(2), y: p.y + some(1), z: p.z + some(2), steer: some(0.7), speed: some(80), flags: RIDE.car | RIDE.deck | RIDE.boost, drift: Math.floor(r() * 3) - 1, tier: 2, boostTier: 3, squat: some(0.1), roll: some(0.1), doors: [r(), r()], deck: [some(1), some(1), some(1)] });
  anyTurn(r, p.ride.q, 0);
  anyTurn(r, p.ride.deckQ, 0);
  Object.assign(p.ball, { kind: 3, x: p.x + some(40), y: p.y + some(10), z: p.z + some(40) });
  Object.assign(p.thrown, { n: Math.floor(r() * 256), x: p.x + some(1), y: p.y + 1.5, z: p.z + some(1), vx: some(30), vy: some(20), vz: some(30) });
  return p;
}
const again = (p: Pose) => {
  const out = newPose();
  expect(readPose(packPose(p), out)).toBe(true);
  return out;
};

describe('a pose, packed', () => {
  it('comes out as it went in, near enough that nobody could tell', () => {
    for (let seed = 1; seed < 200; seed++) {
      const p = anyPose(seed);
      const q = again(p);
      expect(q.flags).toBe(p.flags);
      expect(q.at).toBeCloseTo(p.at, 2);
      // where they are to a tenth of a millimetre; each joint to a fifth of a degree or so
      expect(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)).toBeLessThan(1e-4);
      for (let k = 0; k < 3; k++) expect(q.body[k]).toBeCloseTo(p.body[k], 3);
      expect(apart(p.q, q.q, 0)).toBeLessThan(2e-3);
      for (let j = 0; j < JOINT_COUNT; j++) expect(apart(p.joints, q.joints, j * 4), `${seed}, joint ${j}`).toBeLessThan(5e-3);
      const [a, b] = [p.ride, q.ride];
      for (const k of ['kind', 'flags', 'drift', 'tier', 'boostTier'] as const) expect(b[k], k).toBe(a[k]);
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(2e-3);
      expect(apart(a.q, b.q, 0)).toBeLessThan(2e-3);
      expect(apart(a.deckQ, b.deckQ, 0)).toBeLessThan(5e-3);
      expect(b.speed).toBeCloseTo(a.speed, 1);
      expect(b.steer).toBeCloseTo(a.steer, 1);
      expect(Math.hypot(p.ball.x - q.ball.x, p.ball.y - q.ball.y, p.ball.z - q.ball.z)).toBeLessThan(5e-3);
      expect(q.thrown.n).toBe(p.thrown.n);
      expect(q.thrown.vx).toBeCloseTo(p.thrown.vx, 1);
    }
  });

  it('is only as long as what they’re doing, and always fits', () => {
    const stood = packPose(newPose());
    const all = packPose(anyPose(3));
    expect(stood.length).toBeLessThan(120);
    expect(all.length).toBeLessThanOrEqual(POSE_MOST);
    expect(JSON.stringify({ p: all }).length).toBeLessThan(MAX_MESSAGE);
    expect(looksLikePose(stood) && looksLikePose(all)).toBe(true);
  });

  it('isn’t anything else: cut short, run on, made up, or off the edge of the world', () => {
    const good = packPose(anyPose(4));
    const out = newPose();
    for (const bad of ['', 'hello', good.slice(0, -4), good.slice(0, 90), good + 'AAAA', 'A'.repeat(90), '/'.repeat(120), good.replace(/^./, '!')]) expect(readPose(bad, out), bad.slice(0, 20)).toBe(false);
    const far = newPose();
    far.x = 1e6;
    expect(readPose(packPose(far), out)).toBe(false);
    // (whatever's read of any old letters, it's numbers)
    const r = mulberry(9);
    for (let i = 0; i < 400; i++) {
      const text = Array.from({ length: 100 + Math.floor(r() * 100) }, () => 'ABCxyz019+/'[Math.floor(r() * 11)]).join('');
      if (readPose(text, out)) for (const v of [out.x, out.y, out.z, ...out.q, ...out.joints, out.ride.x, out.ball.x]) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('goes again when there’s something to say', () => {
    const a = newPose();
    const b = newPose();
    b.at = 0.05;
    const turned = (by: number) => {
      const p = newPose();
      p.at = 0.05;
      p.joints[0] = Math.sin(by / 2);
      p.joints[3] = Math.cos(by / 2);
      return p;
    };
    expect(gapFor(a, b)).toBe(GAP.still);
    expect(gapFor(a, turned(0.1))).toBe(GAP.going);
    expect(gapFor(a, turned(0.45))).toBe(GAP.quick);
    expect(gapFor(a, turned(0.8))).toBe(GAP.strike);
    // at once: on a ride, off it, put somewhere else, a snowball gone
    for (const f of [HAS.ride, HAS.jump, HAS.thrown, HAS.ball, HAS.jet]) {
      b.flags = f;
      expect(gapFor(a, b)).toBe(0);
    }
    expect(startling(newPose(), Object.assign(newPose(), { at: 0.5 }), Object.assign(turned(0.6), { at: 0.516 }))).toBe(true);
  });
});

/* --- Played back -------------------------------------------------------------------------------- */

/** Somebody swinging an arm as they run in a circle */
function dancer(t: number): Pose {
  const p = newPose();
  p.at = t;
  p.x = Math.cos(t) * 6;
  p.z = Math.sin(t) * 6;
  p.y = 1 + Math.abs(Math.sin(t * 5)) * 0.2;
  const turn = (q: Float32Array, i: number, by: number) => {
    q[i] = 0;
    q[i + 1] = Math.sin(by / 2);
    q[i + 3] = Math.cos(by / 2);
  };
  turn(p.q, 0, -t);
  turn(p.joints, 44, Math.sin(t * 9) * 1.3);
  return p;
}
/** Sent a dozen times a second from `t0` by their clock, over a wire that takes as long as it likes */
function play(t0: number, secs: number, lag: () => number, more: (p: Pose, k: number) => void = () => {}) {
  const track = new Track();
  const out = newPose();
  const wire: { at: number; text: string }[] = [];
  const seen: { t: number; p: Pose }[] = [];
  let last = 0;
  for (let i = 0; i < secs * 120; i++) {
    const now = i / 120;
    if (i % 10 === 0) {
      const p = dancer(t0 + now);
      more(p, i / 10);
      // (one after another, however long each is held up)
      last = Math.max(last, now + lag());
      wire.push({ at: last, text: packPose(p) });
    }
    while (wire.length && wire[0].at <= now) track.hear(wire.shift()!.text, now + 1000);
    if (track.play(now + 1000, out)) {
      const p = newPose();
      copyPose(out, p);
      seen.push({ t: now, p });
    }
  }
  return { seen, track };
}

describe('poses, played back', () => {
  it('are them as they were, a steady moment ago, however the wire holds them up', () => {
    const r = mulberry(2);
    const { seen } = play(12, 8, () => 0.03 + r() * 0.07);
    let worst = 0;
    let turned = 0;
    let jolt = 0;
    for (let i = 60; i < seen.length; i++) {
      const { t, p } = seen[i];
      // (when it was, by their clock: as they'd have been then)
      const real = dancer(p.at);
      worst = Math.max(worst, Math.hypot(p.x - real.x, p.y - real.y, p.z - real.z));
      turned = Math.max(turned, apart(p.joints, real.joints, 44), apart(p.q, real.q, 0));
      // and time goes by at the rate it does
      jolt = Math.max(jolt, Math.abs(p.at - seen[i - 1].p.at - (t - seen[i - 1].t)));
      expect(t + 12 - p.at).toBeGreaterThan(DELAY);
      expect(t + 12 - p.at).toBeLessThan(DELAY + 0.08);
    }
    expect(worst).toBeLessThan(0.05);
    expect(turned).toBeLessThan(0.12);
    expect(jolt).toBeLessThan(0.02);
  });

  it('go on when their clock goes round', () => {
    const { seen } = play(63, 6, () => 0.05);
    expect(seen.length).toBeGreaterThan(600);
    for (let i = 60; i < seen.length; i++) {
      const [a, b] = [seen[i - 1].p, seen[i].p];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.2);
      expect(b.at).toBeGreaterThan(a.at);
    }
  });

  it('have them somewhere else at once, not sliding there', () => {
    const { seen } = play(5, 3, () => 0.05, (p, k) => {
      if (k >= 18) p.x += 9;
      if (k === 18) p.flags |= HAS.jump;
    });
    // never in between
    for (const { p } of seen) {
      const off = p.x - dancer(p.at).x;
      expect(Math.min(Math.abs(off), Math.abs(off - 9))).toBeLessThan(0.7);
    }
  });

  it('hold still till just before they move, if they’d been stood a while', () => {
    const track = new Track();
    const out = newPose();
    track.hear(packPose(Object.assign(newPose(), { at: 1 })), 1);
    track.hear(packPose(Object.assign(newPose(), { at: 2, x: 1 })), 2);
    track.play(1 + DELAY + 0.7, out);
    expect(out.x).toBe(0);
    track.play(2 + DELAY - 0.03, out);
    expect(out.x).toBeGreaterThan(0.5);
  });

  it('give each snowball once', () => {
    const { track, seen } = play(5, 2, () => 0.05, (p, k) => {
      if (k < 6 || k > 11) return;
      p.flags |= HAS.thrown;
      Object.assign(p.thrown, { n: 7, x: p.x, y: p.y + 1.5, z: p.z, vx: 20, vy: 2, vz: 0 });
    });
    const fresh = new Track();
    expect(seen.filter((x) => fresh.threw(x.p))).toHaveLength(1);
    expect(seen.filter((x) => x.p.flags & HAS.thrown).every((x) => x.p.thrown.vx === 20)).toBe(true);
    expect(track.latest).not.toBeNull();
  });

  it('change rides without turning one into the other', () => {
    const { seen } = play(5, 2, () => 0.05, (p, k) => {
      if (k < 8) return;
      p.flags |= HAS.ride;
      Object.assign(p.ride, { kind: k < 14 ? 0 : CAR + 4, x: p.x + (k < 14 ? 0 : 3), y: p.y, z: p.z, speed: 9 });
    });
    for (const { p } of seen) {
      if (!(p.flags & HAS.ride)) continue;
      const real = dancer(p.at);
      expect(Math.abs(p.ride.x - real.x - (p.ride.kind ? 3 : 0))).toBeLessThan(0.7);
    }
  });
});
