/* A click's a punch, three quick ones a kick (brawl.ts): the timing of it, who it gets, and what becomes of them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BLOWS, LINK, askBlow, brawl, brawlPush, endBrawl, stepBrawl } from '../brawl';
import { blowAt, poseBlow, yourBlow } from '../brawlPose';
import { Act, people, populate, stepCrowd, type Person } from '../crowdSim';
import { clearFalls, stepFalls } from '../falls';
import { SNOW } from '../materials';
import { animateRunner, buildRunner, initialPlayer, type PlayerState, type RunnerAnim } from '../runner';
import { sfxQueue } from '../sfx';
import { shake } from '../blasts';
import { snowOut } from '../snowy';
import { didIt, stepAt, STEPS, watchFrom } from '../guide';
import { groundAt } from '../world';
import { mulberry } from './seeded';

const DT = 1 / 60;
let s: PlayerState;
let w: Person;
/** Open lawn, nobody else about */
const [X, Z] = [-140, 128];

const lookOf = () => ({ sk: null, size: 1 });
let clock = 0;
/** On by `t` seconds, as the scene does it: you, the crowd, the ragdolls; `each` frame first */
function on(t: number, each?: (f: number) => void) {
  for (let f = 0; f < Math.round(t / DT); f++) {
    each?.(f);
    clock += DT;
    stepBrawl(s, DT, true);
    const into = brawlPush(s);
    if (into) {
      s.x += into.vx * DT;
      s.z += into.vz * DT;
    }
    stepCrowd(DT, s, () => false);
    stepFalls(DT, clock, s, lookOf);
  }
}
/** Someone stood `d` m off, `side` m to your right, facing you */
function stood(d: number, side = 0): Person {
  for (const q of people) Object.assign(q, { home: [X + 90, Z, 0], rx: X + 90, x: X + 90, ox: 0, oz: 0, far: 90 });
  const p = people.find((q) => q !== w)!;
  const x = s.x - Math.sin(s.yaw) * d + Math.cos(s.yaw) * side;
  const z = s.z - Math.cos(s.yaw) * d - Math.sin(s.yaw) * side;
  Object.assign(p, { home: [x, z, 0], rx: x, rz: z, ox: 0, oz: 0, x, z, y: groundAt(x, z), hop: 0, vx: 0, vz: 0, vy: 0, react: Act.None, reactT: 0, fall: 0, limp: null, struck: null, rocked: null, far: d, yaw: Math.atan2(s.x - x, s.z - z) });
  return p;
}

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(mulberry(5));
  populate(30, X, Z);
  s = initialPlayer();
  Object.assign(s, { x: X, z: Z, y: groundAt(X, Z), yaw: 0.3, facing: 0.3 });
  stepCrowd(DT, s, () => true);
  // (a few to stand where they're put, and nobody else to walk into it)
  const some = people.filter((p) => p.kind === 'stand' && !p.play && !p.busk && !p.aloft).slice(0, 4);
  people.splice(0, people.length, ...some);
  for (const p of people) Object.assign(p, { home: [X + 90, Z, 0], rx: X + 90, x: X + 90, far: 90 });
  endBrawl();
  brawl.hits.length = brawl.flying.length = 0;
  sfxQueue.length = 0;
  w = stood(1.3);
});
afterEach(() => {
  endBrawl();
  clearFalls();
  SNOW.amount.value = 0;
  shake.k = 0;
  vi.restoreAllMocks();
});

describe('a punch', () => {
  it('is thrown on the click, lands, and rocks them back: still on their feet', () => {
    askBlow();
    on(DT);
    expect(brawl.on && brawl.blow).toBe('jab');
    const d0 = Math.hypot(w.x - s.x, w.z - s.z);
    on(0.2);
    expect(brawl.hits.length).toBe(1);
    expect(w.react).toBe(Act.Stagger);
    expect(w.rocked).toBeTruthy();
    expect(sfxQueue.some((e) => e.kind === 'punch')).toBe(true);
    on(0.3);
    expect(brawl.on).toBe(false);
    expect(w.fall).toBe(0);
    // (you've stepped in to them, and they've gone back a little)
    expect(Math.hypot(w.x - s.x, w.z - s.z)).toBeLessThan(d0 + 0.3);
  });

  it('three clicks run on into a jab, a cross and a kick, however early they’re pressed; and the kick sends them flying', () => {
    for (const gap of [5, 9, 16]) {
      endBrawl();
      w = stood(1.3);
      const thrown: string[] = [];
      const n0 = brawl.n;
      let top = 0;
      let n = n0;
      on(3, (f) => {
        if (f === 0 || f === gap || f === gap * 2) askBlow();
        if (brawl.n !== n) thrown.push(brawl.blow);
        n = brawl.n;
        top = Math.max(top, w.hop);
      });
      // (two in a moment are one kept for later, not two)
      expect(thrown.slice(0, 2)).toEqual(['jab', 'cross']);
      if (gap > 8) {
        expect(thrown).toEqual(['jab', 'cross', 'kick']);
        expect(top).toBeGreaterThan(1.2);
        expect(Math.hypot(w.x - s.x, w.z - s.z)).toBeGreaterThan(5);
        expect(w.react === Act.Knocked || w.react === Act.Down || w.react === Act.GetUp).toBe(true);
      }
    }
  });

  it('is only ever a jab if you leave it too long', () => {
    const thrown: string[] = [];
    let n = brawl.n;
    on(4, (f) => {
      if (f % 60 === 0) askBlow();
      if (brawl.n !== n) thrown.push(brawl.blow);
      n = brawl.n;
    });
    expect(1).toBeGreaterThan(BLOWS.jab.len + LINK);
    expect(new Set(thrown)).toEqual(new Set(['jab']));
  });

  it('everything about it stops as it lands, longest for the kick, and then goes on', () => {
    const stopped: Record<string, number> = {};
    on(1.8, (f) => {
      if (f === 0 || f === 10 || f === 22) askBlow();
      if (brawl.stop > 0) stopped[brawl.blow] = (stopped[brawl.blow] ?? 0) + DT;
    });
    expect(stopped.jab).toBeGreaterThan(0.03);
    expect(stopped.cross).toBeGreaterThan(stopped.jab);
    expect(stopped.kick).toBeGreaterThan(0.12);
    expect(stopped.kick).toBeLessThan(0.2);
    expect(brawl.on).toBe(false);
  });

  it('steps in to somebody a stride away, turns to somebody off to the side, and leaves alone who’s behind you', () => {
    w = stood(2.2);
    askBlow();
    on(0.4, (f) => f === 10 && askBlow());
    expect(brawl.hits.length).toBeGreaterThan(0);
    endBrawl();
    brawl.hits.length = 0;
    w = stood(1, 0.8);
    askBlow();
    on(0.3);
    expect(brawl.hits.length).toBe(1);
    endBrawl();
    brawl.hits.length = 0;
    w = stood(-1);
    askBlow();
    on(0.3);
    expect(brawl.hits.length).toBe(0);
    expect(w.react).toBe(Act.None);
  });

  it('gets nobody who isn’t there, nor anyone twice', () => {
    w = stood(6);
    on(1.8, (f) => (f === 0 || f === 10 || f === 22) && askBlow());
    expect(brawl.hits.length).toBe(0);
    endBrawl();
    w = stood(1.2);
    on(1.8, (f) => (f === 0 || f === 10 || f === 22) && askBlow());
    expect(brawl.hits.length).toBe(3);
  });

  it('in the air it’s a flying kick, over as you land', () => {
    Object.assign(s, { airborne: true, vy: 4 });
    askBlow();
    on(0.2);
    expect(brawl.blow).toBe('air');
    expect(brawl.hits.length).toBe(1);
    on(0.3);
    expect(w.hop).toBeGreaterThan(0.5);
    endBrawl();
    askBlow();
    on(0.1);
    s.airborne = false;
    on(0.05);
    expect(brawl.on).toBe(false);
  });

  it('stops the moment you’re doing something else, and nobody’s left hanging', () => {
    on(0.6, (f) => (f === 0 || f === 10 || f === 22) && askBlow());
    stepBrawl(s, DT, false);
    expect(brawl.on).toBe(false);
    expect(brawl.stop).toBe(0);
    for (const v of [w.x, w.y, w.z, w.ox, w.oz]) expect(Number.isFinite(v)).toBe(true);
  });

  it('nobody has a snowball to throw back without snow; with it, some do', () => {
    const back = (snow: number) => {
      SNOW.amount.value = snow;
      expect(snowOut()).toBe(snow > 0.5);
      let n = 0;
      for (let k = 0; k < 30; k++) {
        const p = stood(4);
        Object.assign(p, { react: Act.Stagger, reactT: 0.59, thrown: false });
        stepCrowd(DT, s, () => false);
        stepCrowd(DT, s, () => false);
        if (p.react === Act.Throw) n++;
      }
      return n;
    };
    expect(back(0)).toBe(0);
    expect(back(1)).toBeGreaterThan(3);
  });
});

describe('how it looks', () => {
  const reach = (blow: 'jab' | 'cross' | 'kick' | 'air') => {
    const rig = buildRunner();
    const at = poseBlow(rig, blow, (BLOWS[blow].hit[0] + 0.02), 0, blow === 'air');
    rig.root.rotation.set(at.tip, at.turn, at.roll, 'YXZ');
    rig.root.updateMatrixWorld(true);
    const p = (blow === 'jab' ? rig.hands[0] : blow === 'cross' ? rig.hands[1] : rig.soles[3]).getWorldPosition(new THREE.Vector3());
    // (ahead of the hips: tipped back, they aren't over the feet)
    p.sub(rig.pelvis.getWorldPosition(new THREE.Vector3()).setY(0));
    const chin = rig.hands[blow === 'jab' ? 1 : 0].getWorldPosition(new THREE.Vector3());
    rig.dispose();
    return { p, chin };
  };
  it('goes straight out in front of you, at a face or a chest; and the other hand stays at your chin', () => {
    for (const blow of ['jab', 'cross', 'kick', 'air'] as const) {
      const { p, chin } = reach(blow);
      expect(p.z, blow).toBeGreaterThan(blow === 'jab' || blow === 'cross' ? 0.55 : 0.7);
      expect(Math.abs(p.x), blow).toBeLessThan(0.3);
      expect(p.y, blow).toBeGreaterThan(blow === 'jab' || blow === 'cross' ? 1.3 : 0.85);
      expect(p.y, blow).toBeLessThan(1.7);
      if (blow === 'jab' || blow === 'cross') expect(chin.y, blow).toBeGreaterThan(1.2);
    }
  });
  it('never jumps from one moment to the next faster than a limb goes, and ends as it began: hands up', () => {
    for (const blow of ['jab', 'cross', 'kick', 'air'] as const) {
      let last = Float64Array.from(blowAt(blow, 0));
      for (let t = 1 / 240; t < BLOWS[blow].len; t += 1 / 240) {
        const now = blowAt(blow, t);
        for (let j = 0; j < now.length; j++) expect(Math.abs(now[j] - last[j]), `${blow} ${t.toFixed(3)} ${j}`).toBeLessThan(0.45);
        last = Float64Array.from(now);
      }
    }
    // (all the way round, and so back where it started)
    expect(blowAt('kick', BLOWS.kick.len)[19]).toBeCloseTo(Math.PI * 2, 6);
    brawl.n = 3;
    Object.assign(brawl, { on: false, since: 0.1, blow: 'cross' });
    expect(yourBlow(0)).toEqual({ blow: 'cross', t: BLOWS.cross.len });
    expect(yourBlow(5)).toBe(null);
  });
  it('leaves nothing behind in the run once it’s over', () => {
    const joints = (r: ReturnType<typeof buildRunner>) => [r.pelvis, r.spine, r.neck, ...r.hip, ...r.knee, ...r.ankle, ...r.shoulder, ...r.elbow].map((o) => [o.rotation.x, o.rotation.y, o.rotation.z]);
    const [a, b] = [buildRunner(), buildRunner()];
    const [p, q]: RunnerAnim[] = [0, 1].map(() => ({ phase: 0, time: 0, air: 0, bank: 0 }));
    poseBlow(a, 'kick', 0.2, 0, false);
    for (let k = 0; k < 3; k++) {
      animateRunner(a, p, 3, false, 0, DT, () => 0);
      animateRunner(b, q, 3, false, 0, DT, () => 0);
    }
    joints(a).forEach((j, i) => j.forEach((v, k) => expect(v, `joint ${i} ${'xyz'[k]}`).toBeCloseTo(joints(b)[i][k], 6)));
    a.dispose();
    b.dispose();
  });
});

describe('the guide', () => {
  it('teaches what a click does just now: a punch, or with snow about, a snowball', () => {
    const i = STEPS.findIndex((q) => q.id === 'throw');
    expect(stepAt(i).say).toMatch(/punch/i);
    expect(stepAt(i).touch).toEqual(['Punch']);
    const watch = watchFrom(s);
    expect(didIt('throw', s, 0, watch)).toBe(false);
    askBlow();
    on(DT);
    expect(didIt('throw', s, 0, watch)).toBe(true);
    SNOW.amount.value = 1;
    expect(stepAt(i).say).toMatch(/snowball/i);
  });
});
