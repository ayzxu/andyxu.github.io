/* The legs on the volleyball court, yours and everyone's: a person's, running
   and shuffling and turning back the other way. They once went about in a
   squat, the thighs flat, the knees up round the ribs and the feet going
   like a spider's. And your best spike: down short, and up and away the way it was going. */

import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../venues';
import { arena } from '../arena';
import { balls } from '../ballPhysics';
import { Act, people, stepCrowd } from '../crowdSim';
import { buildRunner, animateRunner, initialPlayer, poseArena } from '../runner';
import { flowPose, makeFlow } from '../poseFlow';
import { VOLLEY, lawnCourts } from '../lawn';
import { makeFeet, stepFeet, type Stand } from '../footwork';
import { makeYourBody, yourLegsTo } from '../lawnBody';
import { endVolley, joinVolley, startVolley, stepVolley, volley, volleyInside, type LawnYou } from '../volleyGame';
import { openTo } from '../volleyBits';
import { groundAt } from '../world';
import { HIP } from '../crowdPose';
import { tickMotion } from '../npcMotion';
import { drawn } from './drawn';
import { mulberry, restoreRandom, seedRandom } from './seeded';

const DT = 1 / 60;
const DEG = 180 / Math.PI;
const NOBODY: LawnYou = { x: 0, y: 0, z: 0, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };
const middle = (a: number[], at = 0.5) => [...a].sort((p, q) => p - q)[Math.min(a.length - 1, Math.floor(a.length * at))];

afterEach(() => {
  if (volley.on) endVolley();
  restoreRandom();
});

function fresh(seed: number) {
  seedRandom(seed);
  people.length = 0;
  balls.length = 0;
  joinVolley();
}

/** What a pair of legs has done, over a run of frames */
function watching() {
  let was: number[] | null = null;
  let rate: number[] | null = null;
  const s = { knee: 0, thigh: 0, out: 0, low: 9, high: 0, flick: 0, hips: [] as number[], flicks: [] as number[] };
  return {
    s,
    /** each leg's thigh, turn-out and knee, and how high the hips are over the ground */
    see(j: number[], hips: number) {
      s.knee = Math.max(s.knee, j[2], j[5]);
      s.thigh = Math.min(s.thigh, j[0], j[3]);
      s.out = Math.max(s.out, Math.abs(j[1]), Math.abs(j[4]));
      s.low = Math.min(s.low, hips);
      s.high = Math.max(s.high, hips);
      s.hips.push(hips);
      if (was) {
        const now = j.map((a, i) => a - was![i]);
        if (rate) {
          const most = Math.max(...now.map((a, i) => Math.abs(a - rate![i])));
          s.flick = Math.max(s.flick, most);
          s.flicks.push(most);
        }
        rate = now;
      }
      was = [...j];
    },
  };
}

describe('your legs', () => {
  /** You, run about at (vx, vz) for so long each, facing the way you're going or always the net (+z), drawn as the scene draws you */
  function runAbout(legs: [number, number, number][], square: boolean) {
    const rig = buildRunner();
    const flow = makeFlow();
    const y = makeYourBody();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const w = watching();
    let x = 0;
    let z = 0;
    let vx = 0;
    let vz = 0;
    let yaw = 0;
    let t = 0;
    const falls: number[] = [];
    let quickest = 0;
    for (const [wx, wz, secs] of legs)
      for (let k = 0; k < secs * 60; k++) {
        const ax = Math.max(-28 * DT, Math.min(28 * DT, (wx - vx) * 0.12));
        const az = Math.max(-28 * DT, Math.min(28 * DT, (wz - vz) * 0.12));
        vx += ax;
        vz += az;
        x += vx * DT;
        z += vz * DT;
        const sp = Math.hypot(vx, vz);
        if (!square && sp > 0.6) yaw += Math.atan2(Math.sin(Math.atan2(vx, vz) - yaw), Math.cos(Math.atan2(vx, vz) - yaw)) * 0.2;
        t += DT;
        rig.root.position.set(x, 0, z);
        rig.root.rotation.set(0, yaw, 0);
        rig.body.position.z = 0;
        animateRunner(rig, anim, sp, false, 0, DT, () => 0);
        poseArena(rig, 'ready', t, { speed: sp, air: 0, run: y.feet.run ?? 0 });
        flowPose(rig, flow, { pose: 'ready', poseT: t, hand: 1, cross: -1, bounce: 1, airborne: false, y: 0, dt: DT });
        yourLegsTo(rig, y, x, z, yaw - Math.PI, false, flow.crouch, null, null, null, DT, () => 0);
        anim.phase = (Math.PI * 2 * (y.feet.phase + 0.25)) % (Math.PI * 2);
        // (every footfall, over the last second)
        falls.push(y.feet.landed.filter(Boolean).length);
        if (t >= 0.4) {
          if (t > 1.4) quickest = Math.max(quickest, falls.slice(-60).reduce((p, q) => p + q, 0));
          w.see([0, 1].flatMap((i) => [rig.hip[i].rotation.x, rig.hip[i].rotation.z, rig.knee[i].rotation.x]), rig.body.position.y + rig.hip[0].position.y);
        }
      }
    rig.dispose();
    return { ...w.s, quickest };
  }

  it('run upright, the way anyone runs: the hips high and steady, the knees and thighs no further than a run has them', () => {
    const r = runAbout([[0, 6.2, 2.5]], false);
    console.log(`your run: hips ${r.low.toFixed(2)}–${r.high.toFixed(2)} m, knee ${(r.knee * DEG).toFixed(0)}°, thigh ${(r.thigh * DEG).toFixed(0)}°, ${r.quickest} steps/s`);
    expect(r.low).toBeGreaterThan(0.75);
    expect(r.high - r.low).toBeLessThan(0.17);
    expect(r.knee * DEG).toBeLessThan(115);
    expect(r.thigh * DEG).toBeGreaterThan(-60);
    expect(r.out * DEG).toBeLessThan(25);
    expect(r.quickest).toBeLessThan(5);
  });

  it('this way and that, square to the net or turning to it, they never fold up under you or fly out to the sides', () => {
    const about: [number, number, number][] = [
      [6.2, 0, 0.6],
      [-6.2, 0, 0.7],
      [0, -6.2, 0.6],
      [6.2, 0, 0.35],
      [-6.2, 0, 0.35],
      [0, 6.2, 0.6],
      [0, 0, 0.5],
      [3, 0, 0.8],
      [-3, 0, 0.8],
      [0, -3, 0.8],
      [0, 0, 0.6],
    ];
    for (const square of [true, false]) {
      const r = runAbout(about, square);
      console.log(`your legs, ${square ? 'square to it' : 'turning'}: hips ${r.low.toFixed(2)}–${r.high.toFixed(2)} m, knee ${(r.knee * DEG).toFixed(0)}°, thigh ${(r.thigh * DEG).toFixed(0)}°, out ${(r.out * DEG).toFixed(0)}°, flick ${r.flick.toFixed(2)}, ${r.quickest} steps/s`);
      expect(r.low).toBeGreaterThan(0.6);
      expect(r.knee * DEG).toBeLessThan(125);
      expect(r.thigh * DEG).toBeGreaterThan(-100);
      expect(r.out * DEG).toBeLessThan(55);
      // (no joint changes its mind in a frame)
      expect(r.flick).toBeLessThan(0.45);
      expect(middle(r.flicks, 0.95)).toBeLessThan(0.24);
      expect(r.quickest).toBeLessThan(8);
    }
  });

  it('the hips never bob down after a foot: from one frame to the next they go a few centimetres at most', () => {
    const r = runAbout(
      [
        [6.2, 0, 0.5],
        [-6.2, 0, 0.5],
        [0, -6.2, 0.5],
        [0, 6.2, 0.6],
        [0, 0, 0.5],
      ],
      true,
    );
    let most = 0;
    for (let k = 1; k < r.hips.length; k++) most = Math.max(most, Math.abs(r.hips[k] - r.hips[k - 1]));
    expect(most).toBeLessThan(0.04);
  });
});

/* Every way there is of getting about a court, at whatever rate the frames
   come. The legs used to be thrown off by an ordinary run (a swing taken for a
   jolt, and carried off somewhere else), a foot half a metre from where it
   was meant to be, over the grass or under it. */
type Go = [vx: number, vz: number, secs: number, face: number | 'go'];
const WAYS: Record<string, Go[]> = {
  'a run': [[0, 5.8, 2.5, 'go']],
  'a jog': [[0, 3.2, 2.5, 'go']],
  'off, and pulled up': [[0, 0, 0.5, 0], [0, 5.8, 0.5, 0], [0, 0, 0.6, 0]],
  'turned and run to one side': [[0, 0, 0.5, 0], [5.8, 0, 0.6, 'go'], [0, 0, 0.6, 0]],
  'across, square to the net': [[0, 0, 0.5, 0], [5.8, 0, 0.35, 0], [0, 0, 0.6, 0]],
  'turned and run back': [[0, 0, 0.5, 0], [0, -5.8, 0.7, 'go'], [0, 0, 0.6, 0]],
  'back-pedalled': [[0, 0, 0.5, 0], [0, -4, 0.5, 0], [0, 0, 0.6, 0]],
  'off to a corner': [[0, 0, 0.5, 0], [4.1, 4.1, 0.5, 0], [0, 0, 0.6, 0]],
  'one way and back the other': [[5.8, 0, 0.5, 'go'], [-5.8, 0, 0.5, 'go'], [5.8, 0, 0.5, 'go']],
  'a shuffle': [[2.2, 0, 1, 0], [-2.2, 0, 1, 0], [0, 0, 0.5, 0]],
  'turned on the spot': [[0, 0, 0.4, 0], [0, 0, 0.8, 1.6], [0, 0, 0.8, -1.2]],
  'run in, and square to the net': [[5.8, 0, 0.5, 'go'], [5.8, 0, 0.25, 0], [0, 0, 0.6, 0]],
};

describe('your legs, every way you can go', () => {
  /** One of them, `frames` long each (s): the worst of it */
  function goes(way: Go[], frames: () => number) {
    const rig = buildRunner();
    const flow = makeFlow();
    const y = makeYourBody();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const at = new THREE.Vector3();
    const worst = { off: 0, under: 0, over: 0, out: 0, jolt: 0, knee: 0, reach: 0, flick: 0 };
    const tips = [[NaN, NaN, NaN], [NaN, NaN, NaN]];
    let [x, z, vx, vz, yaw, turning, t] = [0, 0, 0, 0, 0, 0, 0];
    let was: number[] | null = null;
    let rate: number[] | null = null;
    for (const [wx, wz, secs, face] of way)
      for (let left = secs; left > 0; ) {
        const dt = frames();
        left -= dt;
        t += dt;
        // (as the scene moves you, and turns you)
        let ax = (wx - vx) * Math.min(1, dt * (wx || wz ? 7 : 11));
        let az = (wz - vz) * Math.min(1, dt * (wx || wz ? 7 : 11));
        const a = Math.hypot(ax, az);
        if (a > 20 * dt) [ax, az] = [(ax * 20 * dt) / a, (az * 20 * dt) / a];
        vx += ax;
        vz += az;
        x += vx * dt;
        z += vz * dt;
        const sp = Math.hypot(vx, vz);
        const to = face === 'go' ? (sp > 0.6 ? Math.atan2(vx, vz) : yaw) : face;
        const w = Math.max(-10, Math.min(10, Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)) * 12));
        turning = Math.abs(w) < Math.abs(turning) && w * turning > 0 ? w : turning + Math.max(-150 * dt, Math.min(150 * dt, w - turning));
        yaw += turning * dt;
        rig.root.position.set(x, 0, z);
        rig.root.rotation.set(0, yaw, 0);
        rig.body.position.z = 0;
        animateRunner(rig, anim, sp, false, 0, dt, () => 0);
        poseArena(rig, 'ready', t, { speed: sp, air: 0, run: y.feet.run });
        flowPose(rig, flow, { pose: 'ready', poseT: t, hand: 1, cross: -1, bounce: 1, airborne: false, y: 0, dt });
        yourLegsTo(rig, y, x, z, yaw - Math.PI, false, flow.crouch, null, null, null, dt, () => 0);
        anim.phase = (Math.PI * 2 * (y.feet.phase + 0.25)) % (Math.PI * 2);
        rig.root.updateMatrixWorld(true);
        const f = y.feet;
        const j = [0, 1].flatMap((i) => [rig.hip[i].rotation.x, rig.hip[i].rotation.z, rig.knee[i].rotation.x]);
        // (nor does a foot flick up and back in a frame or two)
        for (const i of [0, 1]) {
          const [p, q, r] = tips[i];
          const now = f.tip[i];
          if (!Number.isNaN(p)) worst.flick = Math.max(worst.flick, Math.min(Math.abs(q - p), Math.abs(r - now)) * ((q - p) * (now - r) < 0 ? 1 : 0));
          tips[i] = [q, r, now];
        }
        const up = [0, 1].map((i) => {
          rig.ankle[i].getWorldPosition(at);
          if (f.down[i]) worst.off = Math.max(worst.off, Math.hypot(at.x - f.ankle[i * 3], at.y - f.ankle[i * 3 + 1], at.z - f.ankle[i * 3 + 2]));
          worst.reach = Math.max(worst.reach, Math.hypot(at.x - x, at.z - z));
          return at.y;
        });
        if (t > 0.3) {
          worst.under = Math.max(worst.under, 0.065 - Math.min(...up));
          worst.over = Math.max(worst.over, Math.min(...up) - 0.065);
          worst.out = Math.max(worst.out, Math.abs(j[1]), Math.abs(j[4]));
          worst.knee = Math.max(worst.knee, j[2], j[5]);
        }
        const now = was && j.map((q, i) => (q - was![i]) / dt);
        if (now && rate) worst.jolt = Math.max(worst.jolt, ...now.map((q, i) => Math.abs(q - rate![i])));
        rate = now;
        was = j;
      }
    rig.dispose();
    return worst;
  }

  const r = mulberry(5);
  const RATES: Record<string, () => number> = { '60 a second': () => 1 / 60, '144 a second': () => 1 / 144, '35 a second': () => 1 / 35, 'all over the place': () => (r() < 0.12 ? 2 : r() < 0.3 ? 1.4 : 0.8) / 60 };
  for (const [name, frames] of Object.entries(RATES))
    it(`the feet are where they're put, on the grass and not in it, and nothing's flung about: ${name}`, () => {
      const all = Object.entries(WAYS).map(([way, go]) => [way, goes(go, frames)] as const);
      const most = (k: 'off' | 'under' | 'over' | 'out' | 'jolt' | 'knee' | 'reach' | 'flick') => Math.max(...all.map(([, w]) => w[k]));
      console.log(`legs at ${name}: ${(most('off') * 100).toFixed(0)} cm off the foot, ${(most('under') * 100).toFixed(1)} under, ${(most('over') * 100).toFixed(0)} over; out ${(most('out') * DEG).toFixed(0)}°, knee ${(most('knee') * DEG).toFixed(0)}°, jolt ${most('jolt').toFixed(0)} rad/s, reach ${most('reach').toFixed(2)} m, flick ${(most('flick') * DEG).toFixed(0)}°`);
      for (const [way, w] of all) {
        // (it was 49 cm, 33 over the grass, 6 under it, and 59° out)
        expect(w.off, way).toBeLessThan(0.15);
        expect(w.under, way).toBeLessThan(0.02);
        expect(w.over, way).toBeLessThan(0.15);
        expect(w.out * DEG, way).toBeLessThan(42);
        expect(w.knee * DEG, way).toBeLessThan(125);
        expect(w.reach, way).toBeLessThan(0.85);
        expect(w.jolt, way).toBeLessThan(27);
        expect(w.flick * DEG, way).toBeLessThan(12);
      }
    });
});

describe('one leg, then the other', () => {
  const ease = (x: number) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  };
  /** From stood square to the net (+z), off flat out towards (gx, gz) for a second, turning to it as volleyGame.ts
      has you do; each thigh, frame by frame, from the first of it */
  function off(gx: number, gz: number): [number, number][] {
    const rig = buildRunner();
    const flow = makeFlow();
    const y = makeYourBody();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const thighs: [number, number][] = [];
    let [x, z, vx, vz, yaw, turning, t, ran] = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k < 78; k++) {
      const go = k >= 18 ? 6.2 : 0;
      let ax = (gx * go - vx) * DT * 7;
      let az = (gz * go - vz) * DT * 7;
      const a = Math.hypot(ax, az);
      if (a > 20 * DT) [ax, az] = [(ax * 20 * DT) / a, (az * 20 * DT) / a];
      vx += ax;
      vz += az;
      x += vx * DT;
      z += vz * DT;
      t += DT;
      const sp = Math.hypot(vx, vz);
      ran = sp > 3 ? ran + DT : 0;
      const to = openTo(0, Math.atan2(vx, vz), yaw, ease((ran - 0.08) / 0.12) * ease((sp - 2.6) / 1.8));
      const w = Math.max(-10, Math.min(10, Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)) * 12));
      turning = Math.abs(w) < Math.abs(turning) && w * turning > 0 ? w : turning + Math.max(-150 * DT, Math.min(150 * DT, w - turning));
      yaw += turning * DT;
      rig.root.position.set(x, 0, z);
      rig.root.rotation.set(0, yaw, 0);
      rig.body.position.z = 0;
      animateRunner(rig, anim, sp, false, 0, DT, () => 0);
      poseArena(rig, 'ready', t, { speed: sp, air: 0, run: y.feet.run });
      flowPose(rig, flow, { pose: 'ready', poseT: t, hand: 1, cross: -1, bounce: 1, airborne: false, y: 0, dt: DT });
      yourLegsTo(rig, y, x, z, yaw - Math.PI, false, flow.crouch, null, null, null, DT, () => 0);
      if (k >= 24) thighs.push([rig.hip[0].rotation.x, rig.hip[1].rotation.x]);
    }
    rig.dispose();
    return thighs;
  }
  /** −1: one goes forward just as the other goes back; 0: nothing to do with each other; 1: together */
  function together(w: [number, number][]) {
    const mean = (i: 0 | 1) => w.reduce((p, q) => p + q[i], 0) / w.length;
    const [a, b] = [mean(0), mean(1)];
    let [c, d, e] = [0, 0, 0];
    for (const [p, q] of w) {
      c += (p - a) * (q - b);
      d += (p - a) ** 2;
      e += (q - b) ** 2;
    }
    return c / Math.sqrt(d * e);
  }

  it('from the first steps, whichever way you go: crossed over, thrown wide and brought together again is no way to run', () => {
    const ways: Record<string, [number, number]> = { right: [-1, 0], left: [1, 0], 'up to the net': [0, 1], 'up and to one side': [0.7, 0.7], 'up and to the other': [-0.7, 0.7] };
    const said: string[] = [];
    for (const [way, [gx, gz]] of Object.entries(ways)) {
      const k = together(off(gx, gz).slice(0, 27));
      said.push(`${way} ${k.toFixed(2)}`);
      // (going across, it was +0.08)
      expect(k, way).toBeLessThan(-0.6);
    }
    // (back, once you've turned to run: a third of a second)
    for (const [way, [gx, gz]] of Object.entries({ back: [0, -1], 'back and to one side': [-0.7, -0.7], 'back and to the other': [0.7, -0.7] })) {
      const k = together(off(gx, gz).slice(20));
      said.push(`${way} ${k.toFixed(2)}`);
      expect(k, way).toBeLessThan(-0.6);
    }
    console.log(`one leg against the other: ${said.join(', ')}`);
  });
});

describe('feet', () => {
  it('turned back the other way flat out, neither is left out of reach of the hips, on the ground or in the air', () => {
    const f = makeFeet();
    const b: Stand = { x: 0, z: 0, yaw: 0, size: 1, half: 0.16, air: false };
    let v = 0;
    let most = 0;
    for (let k = 0; k < 600; k++) {
      const want = Math.floor(k / 28) % 2 ? 6.2 : -6.2;
      v += Math.max(-28 * DT, Math.min(28 * DT, want - v));
      b.x += v * DT;
      stepFeet(f, b, DT);
      for (let i = 0; i < 2; i++) most = Math.max(most, Math.hypot(f.px[i] - b.x, f.pz[i] - b.z));
    }
    console.log(`feet: ${most.toFixed(2)} m at the furthest`);
    // (a leg's 0.86 m, and the hips are most of that over the grass)
    expect(most).toBeLessThan(0.8);
  });
});

describe('everyone else', () => {
  it('through a rally: upright on the run, no knee up by the ear, no leg out sideways', () => {
    fresh(7);
    const s = initialPlayer();
    const c = lawnCourts().volley!;
    s.x = c.x + 14;
    s.z = c.z + 14;
    const w = [0, 1, 2, 3].map(watching);
    const running: number[] = [];
    for (let k = 0; k < 60 * 40; k++) {
      stepVolley(DT, NOBODY);
      stepCrowd(DT, s, () => false);
      tickMotion();
      for (const [i, p] of volleyInside.players().entries()) {
        if (!p) continue;
        const d = drawn(p, k * DT, DT);
        const m = p.play!.move;
        if (p.fall > 0 || p.react !== Act.None || p.hop > 0 || m === 'dive' || m === 'spike' || m === 'block' || m === 'cheer' || m === 'pickup') continue;
        const { legL, legR, lean, lift } = d.pose;
          const hips = HIP[1] * Math.cos(lean) + lift;
        w[i].see([legL.rx + lean, legL.rz, legL.bend, legR.rx + lean, legR.rz, legR.bend], hips);
        if (p.play!.pace > 4 && m === 'ready') running.push(hips);
      }
    }
    const knee = Math.max(...w.map((x) => x.s.knee)) * DEG;
    const thigh = Math.min(...w.map((x) => x.s.thigh)) * DEG;
    const out = Math.max(...w.map((x) => x.s.out)) * DEG;
    const flicks = w.flatMap((x) => x.s.flicks);
    console.log(`theirs: knee ${knee.toFixed(0)}°, thigh ${thigh.toFixed(0)}°, out ${out.toFixed(0)}°, running with the hips at ${middle(running).toFixed(2)} m (${running.length} frames), flick ${middle(flicks, 0.99).toFixed(2)}`);
    expect(running.length).toBeGreaterThan(60);
    expect(middle(running, 0.05)).toBeGreaterThan(0.72);
    expect(knee).toBeLessThan(120);
    expect(thigh).toBeGreaterThan(-85);
    expect(out).toBeLessThan(55);
    expect(middle(flicks, 0.99)).toBeLessThan(0.3);
  });
});

describe('which way you face', () => {
  it('running nearly straight back, the turn is the way you are already going, never flung to the other side', () => {
    // (a little either side of dead behind, turned some way round to the left already)
    expect(openTo(0, 3.0, 0.8, 1)).toBeCloseTo(3.0);
    expect(openTo(0, -3.0, 0.8, 1)).toBeCloseTo(2 * Math.PI - 3.0);
    expect(openTo(0, -3.0, -0.8, 1)).toBeCloseTo(-3.0);
    // (and off to one side it's the short way, whichever they're turned)
    expect(openTo(0, -1.4, 0.8, 0.5)).toBeCloseTo(-0.7);
  });

  it('a run across the court is run: turned to it, and square to the ball again once you stop', () => {
    fresh(3);
    const c = lawnCourts().volley!;
    startVolley(c.x - c.ux * 5, c.z - c.uz * 5);
    const [x0, z0] = volleyInside.world(-5, -3);
    const [x1, z1] = volleyInside.world(-5, 3);
    const d = Math.hypot(x1 - x0, z1 - z0);
    const [dx, dz] = [(x1 - x0) / d, (z1 - z0) / d];
    let me = { ...NOBODY, x: x0, z: z0, y: groundAt(x0, z0), facing: arena.yaw };
    const go = (v: number, secs: number) => {
      for (let t = 0; t < secs; t += DT) {
        me = { ...me, x: me.x + dx * v * DT, z: me.z + dz * v * DT, vx: dx * v, vz: dz * v };
        stepVolley(DT, me);
        // (null: the way you're going, the scene's own way)
        me.facing = arena.face ?? (v > 0.35 ? Math.atan2(-dx, -dz) : me.facing);
      }
    };
    const off = () => Math.abs(Math.atan2(Math.sin(me.facing - Math.atan2(-dx, -dz)), Math.cos(me.facing - Math.atan2(-dx, -dz))));
    // (in play, and a while yet from coming down on the far side)
    volleyInside.place(4, 0, 2.5, 0, 0, 9, 1 - volleyInside.you());
    // (a step of it's still a shuffle)
    go(5.5, 0.08);
    expect(off()).toBeGreaterThan(1);
    go(5.5, 0.5);
    expect(off()).toBeLessThan(0.2);
    go(0, 0.4);
    expect(off()).toBeGreaterThan(0.8);
  });
});

describe('a spike timed just right', () => {
  /** near the top of your jump (m off the grass) */
  const TOP = 1.25;
  /** how far the ball drops while your arm gets to it (m) */
  const DROP = 0.03;
  /** A spike of yours, met `off` (m) from where it's best met, from `back` m off the net, holding (aimX, aimY) */
  function spike(seed: number, off: number, back = 1, aimX = 0, aimY = 0) {
    fresh(seed);
    const c = lawnCourts().volley!;
    startVolley(c.x - c.ux * 6, c.z - c.uz * 6);
    arena.cut = false;
    const still = () => {
      for (const w of volleyInside.players()) if (w) w.react = Act.Stagger;
    };
    still();
    const [x, z] = volleyInside.world(-back - 0.2, 0);
    const y = groundAt(x, z);
    const me: LawnYou = { ...NOBODY, x, z, y: y + TOP, up: TOP, airborne: true, aimX, aimY };
    volleyInside.place(-back, 0.1, me.y - volleyInside.groundY() + 2.3 + off + DROP, 0, 0, -0.5, 1 - volleyInside.you());
    stepVolley(DT, { ...me, hit: true });
    for (let k = 0; k < 3; k++) stepVolley(DT, me);
    const f = volleyInside.flight()!;
    const slam = f.slam;
    const down: LawnYou = { ...NOBODY, x, z, y };
    // (which way it leaves your hand, and which way it's going as it gets to the grass: degrees below level)
    const steep = () => (Math.atan2(-f.vh, Math.hypot(f.vu, f.vv)) * 180) / Math.PI;
    const off0 = steep();
    let off1 = off0;
    let t = 0;
    for (; t < 3 && f.live; t += DT) {
      off1 = steep();
      still();
      stepVolley(DT, down);
    }
    const [u, v] = [f.u, f.v];
    const way = [f.vu, f.vv];
    let up = 0;
    let on = 0;
    let top = 0;
    let drift = 0;
    for (let k = 0; k < 75; k++) {
      still();
      stepVolley(DT, down);
      if (!up && f.vh > 0) {
        up = -steep();
        on = (f.vu * way[0] + f.vv * way[1]) / (Math.hypot(f.vu, f.vv) * Math.hypot(way[0], way[1]));
      }
      top = Math.max(top, f.h);
      drift = Math.max(drift, Math.hypot(f.u - u, f.v - v));
    }
    endVolley();
    restoreRandom();
    return { slam, u, v, t, top, drift, off0, off1, up, on };
  }

  it('comes down short, just the other side of the net, and comes up off the grass the way it was going', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const r = spike(seed, 0, 0.8 + 0.05 * (seed % 5), [0, -1, 1, 0.5][seed % 4], [1, 0, -1][seed % 3]);
      if (seed === 1) console.log(`a perfect one: ${r.u.toFixed(1)} m past the net in ${r.t.toFixed(2)} s, ${r.top.toFixed(1)} m up, ${r.drift.toFixed(1)} m from where it hit`);
      expect(r.slam).toBe(true);
      // (over it, and in: the shallow third of their half, whatever keys you're holding)
      expect(r.u).toBeGreaterThan(0.8);
      expect(r.u).toBeLessThan(VOLLEY.hu * 0.4);
      expect(Math.abs(r.v)).toBeLessThan(VOLLEY.hv);
      expect(r.t).toBeLessThan(0.35);
      // (a straight line down from your hand: not flat out of it and then a hook)
      expect(r.off0).toBeGreaterThan(35);
      expect(Math.abs(r.off1 - r.off0)).toBeLessThan(5);
      expect(r.top).toBeGreaterThan(2.5);
      expect(r.top).toBeLessThan(6);
      // (off it at about the slant it came down on, not straight up; and on in the same line)
      expect(Math.abs(r.up - r.off1), `up at ${r.up.toFixed(0)}°, down at ${r.off1.toFixed(0)}°`).toBeLessThan(18);
      expect(r.on).toBeGreaterThan(0.99);
      expect(r.drift).toBeGreaterThan(4);
    }
  });

  it('is met higher than you can jump from standing: the leap is for hitting, and only for that', () => {
    fresh(5);
    const c = lawnCourts().volley!;
    startVolley(c.x - c.ux * 6, c.z - c.uz * 6);
    arena.cut = false;
    const [x, z] = volleyInside.world(-2, 0);
    const me: LawnYou = { ...NOBODY, x, z, y: groundAt(x, z) };
    // (yours to hit, off your partner's set; then theirs, coming over)
    volleyInside.place(-1, 0, 2.2, 0, 0, 7, 1 - volleyInside.you());
    stepVolley(DT, me);
    stepVolley(DT, me);
    const up = arena.jump ** 2 / 40;
    expect(up).toBeGreaterThan(1.2);
    expect(up).toBeLessThan(1.5);
    // (square to the net going up for it, even with the ball a step behind you)
    volleyInside.place(-2.8, 0, 3.6, 0, 0, 0, 1 - volleyInside.you());
    stepVolley(DT, { ...me, y: me.y + 0.6, up: 0.6, airborne: true });
    stepVolley(DT, { ...me, y: me.y + 0.7, up: 0.7, airborne: true });
    expect(arena.face).toBeCloseTo(arena.yaw, 5);
    volleyInside.place(3, 0, 2.9, 0, 0, 0, 2);
    stepVolley(DT, me);
    stepVolley(DT, me);
    expect(arena.jump).toBeCloseTo(6, 5);
    endVolley();
    restoreRandom();
  });

  it('and has a little room for it: a hand or so either side of dead right, but not half an arm', () => {
    for (const off of [-0.14, 0, 0.14]) expect(spike(4, off).slam, `${off} m off`).toBe(true);
    for (const off of [-0.4, 0.4]) expect(spike(4, off).slam, `${off} m off`).toBe(false);
  });
});
