import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stepRide, type RideInput } from '../drive';
import { AHEAD, RUN_MAX, barAt, buggyPoint, pushers, pushing, slotAt, stepPushers, type PusherState } from '../pushers';
import { reachRig } from '../contact';
import { buildRunner, initialPlayer, posePusher, type PlayerState } from '../runner';
import { FINISH, SECTIONS, leaveTrial, pointAt, sectionAt, startTrial, stepTrial, trial, trialInput } from '../trialState';
import { BUGGY, buildVehicle, pushBarOf, specFor } from '../vehicle';

const DT = 1 / 60;
const spec = specFor(BUGGY);

/** A frame of the race as the scene runs it: the keys, the buggy, the race (and its pushers) */
function frame(s: PlayerState, inp: RideInput) {
  stepRide(s.ride, spec, trialInput(inp, s.ride), DT);
  stepTrial(s, DT);
}

/** Drive the course's line, the throttle held, braking into the Chute */
function drive(s: PlayerState, throttle = 1, line = 0, brakes = true): RideInput {
  const r = s.ride;
  const look = pointAt(trial.progress + 6 + r.speed * 0.9);
  // (`line` metres right of the middle of the road)
  const lx = look.x + Math.cos(look.heading) * line;
  const lz = look.z - Math.sin(look.heading) * line;
  let want = Math.atan2(-(lx - r.x), -(lz - r.z)) - r.heading;
  want -= Math.round(want / (Math.PI * 2)) * Math.PI * 2;
  return { throttle, brake: brakes && sectionAt(trial.progress).name === 'The Chute' && r.speed > 13 ? 1 : 0, steer: Math.max(-1, Math.min(1, want * 4)), drift: false };
}

type Seen = {
  time: number;
  /** each pusher's states, in order */
  states: PusherState[][];
  /** where along the course each took the bar, and let go of it */
  took: number[];
  left: number[];
  /** the furthest anyone moved in a frame, m/s, and the furthest anyone on the bar was from their place */
  fastest: number;
  slip: number;
  /** the most at once on the bar; the closest two pushers' feet came */
  crowd: number;
  close: number;
  /** throttle the race let through with nobody on the bar, above a crawl */
  free: number;
};

function race(throttle = 1, max = 200, line = 0, brakes = true): { s: PlayerState; seen: Seen } {
  const s = initialPlayer();
  startTrial(s);
  const all = pushers();
  const seen: Seen = { time: 0, states: all.map((p) => [p.state]), took: all.map(() => -1), left: all.map(() => -1), fastest: 0, slip: 0, crowd: 0, close: 9, free: 0 };
  const was = all.map((p) => ({ x: p.x, z: p.z }));
  for (let k = 0; k < max / DT && trial.phase !== 'done'; k++) {
    const inp = drive(s, throttle, line, brakes);
    const let_ = trialInput(inp, s.ride);
    if (trial.phase === 'racing' && let_.throttle > 0 && !pushing() && s.ride.speed > 1.5) seen.free++;
    frame(s, inp);
    const slot = slotAt(s.ride);
    let on = 0;
    all.forEach((p, i) => {
      const st = seen.states[i];
      if (st[st.length - 1] !== p.state) {
        if (p.state === 'push' && seen.took[i] < 0) seen.took[i] = trial.progress;
        if (st[st.length - 1] === 'push' && p.state === 'spent') seen.left[i] = trial.progress;
        st.push(p.state);
      }
      // (taking the bar is the one step that isn't a run: under a stride)
      const moved = Math.hypot(p.x - was[i].x, p.z - was[i].z) / DT;
      if (!(p.state === 'push' && p.t < DT * 1.5)) seen.fastest = Math.max(seen.fastest, moved);
      was[i].x = p.x;
      was[i].z = p.z;
      if (p.state === 'push' || p.state === 'set') {
        on++;
        seen.slip = Math.max(seen.slip, Math.hypot(p.x - slot.x, p.z - slot.z));
      }
      for (let j = 0; j < i; j++) {
        const o = all[j];
        if (p.state !== 'wait' && o.state !== 'wait') seen.close = Math.min(seen.close, Math.hypot(p.x - o.x, p.z - o.z));
      }
    });
    seen.crowd = Math.max(seen.crowd, on);
  }
  seen.time = trial.clock;
  return { s, seen };
}

describe('the buggy pushers', () => {
  let run: ReturnType<typeof race>;
  beforeAll(() => {
    run = race();
  });

  it('one for each hill, each on their own stretch of the course', () => {
    const all = pushers();
    const hills = SECTIONS.filter((x) => x.push);
    expect(all.map((p) => p.from)).toEqual(hills.map((h) => h.from));
    expect(all[all.length - 1].to).toBe(FINISH);
    for (const p of all) expect(p.to).toBeGreaterThan(p.from);
  });

  it('a whole race: the first off the line with you, each of the rest takes the bar on their hill and lets go at its top', () => {
    const { seen } = run;
    expect(trial.phase).toBe('done');
    expect(seen.states[0]).toEqual(['set', 'push', 'spent']);
    for (let i = 1; i < 5; i++) expect(seen.states[i], `hill ${i + 1}`).toEqual(['wait', 'chase', 'push', 'spent']);
    const all = pushers();
    all.forEach((p, i) => {
      // on the bar within a few strides of the foot of their hill
      if (i > 0) {
        expect(seen.took[i], `hill ${i + 1} took`).toBeGreaterThan(p.from - 4.01);
        // (Hill 3's once the buggy's slowed from the freeroll to a pace someone can run)
        expect(seen.took[i], `hill ${i + 1} took`).toBeLessThan(p.from + (i === 2 ? 70 : 14));
      }
      // and off it at the top, to the frame
      expect(seen.left[i], `hill ${i + 1} left`).toBeGreaterThanOrEqual(p.to);
      expect(seen.left[i], `hill ${i + 1} left`).toBeLessThan(p.to + 2.01);
    });
  });

  it('nobody teleports, nobody outruns a sprinter, two never have the bar, and they keep out of each other', () => {
    const { seen } = run;
    // (on the bar they go as the bar goes, swung a little wide in a turn)
    expect(seen.fastest).toBeLessThan(RUN_MAX + 3);
    expect(seen.crowd).toBe(1);
    expect(seen.slip).toBeLessThan(1e-6);
    expect(seen.close).toBeGreaterThan(0.45);
  });

  it('no pusher, no push: the throttle only does anything with someone on the bar', () => {
    expect(run.seen.free).toBe(0);
    // and the race is about as long as it was
    expect(run.seen.time).toBeGreaterThan(110);
    expect(run.seen.time).toBeLessThan(140);
  });

  it('whatever line you take by them, every hill gets its pusher: wide left, wide right, and flat out through the Chute', () => {
    for (const [line, brakes] of [[-4, true], [4, true], [0, false], [-3.5, false]] as const) {
      const { seen } = race(1, 240, line, brakes);
      const what = `line ${line}${brakes ? '' : ', no brakes'}`;
      expect(trial.phase, what).toBe('done');
      for (let i = 1; i < 5; i++) expect(seen.states[i], `${what}: hill ${i + 1}`).toContain('push');
      expect(seen.crowd, what).toBe(1);
      expect(seen.free, what).toBe(0);
      expect(seen.time, what).toBeLessThan(165);
    }
  });

  it('held on a hill by its pusher, the brake still backs it up: they get out of the way, and take the bar again after', () => {
    const s = initialPlayer();
    startTrial(s);
    for (let k = 0; k < 6 / DT; k++) frame(s, drive(s));
    expect(pushers()[0].state).toBe('push');
    // stop, then hold the brake
    let back = 0;
    for (let k = 0; k < 5 / DT; k++) {
      frame(s, { throttle: 0, brake: 1, steer: 0, drift: false });
      back = Math.min(back, s.ride.speed);
    }
    expect(back).toBeLessThan(-1);
    expect(pushers()[0].state).toBe('chase');
    expect(pushing()).toBe(false);
    // and off again
    for (let k = 0; k < 8 / DT; k++) frame(s, drive(s));
    expect(pushers()[0].state).toBe('push');
    expect(s.ride.speed).toBeGreaterThan(5);
  });

  it('over the line it brakes to a stop and stays there, the last pusher with their arms up', () => {
    // (a race of its own: the pushers are the one crew, whoever's racing)
    const { s } = race();
    for (let k = 0; k < 6 / DT; k++) frame(s, { throttle: 0, brake: 0, steer: 0, drift: false });
    expect(s.ride.speed).toBe(0);
    const last = pushers()[4];
    expect(last.state).toBe('spent');
    expect(last.speed).toBe(0);
    expect(last.cheer).toBeGreaterThan(0.95);
    // the others bent over, done
    expect(pushers()[0].spent).toBeGreaterThan(0.95);
  });

  it('let go of the throttle on a hill and the pusher holds it there: no rolling back', () => {
    const s = initialPlayer();
    startTrial(s);
    let low = 9;
    for (let k = 0; k < 14 / DT; k++) {
      frame(s, drive(s, k * DT < 8 ? 1 : 0));
      low = Math.min(low, s.ride.speed);
    }
    expect(low).toBeGreaterThanOrEqual(0);
    expect(pushers()[0].state).toBe('push');
  });

  it('a new race puts them all back; leaving leaves nobody pushing', () => {
    const s = initialPlayer();
    startTrial(s);
    const all = pushers();
    expect(all.map((p) => p.state)).toEqual(['set', 'wait', 'wait', 'wait', 'wait']);
    const slot = slotAt(s.ride);
    stepTrial(s, DT);
    expect(Math.hypot(all[0].x - slot.x, all[0].z - slot.z)).toBeLessThan(1e-6);
    // (the rest by the road at the foot of their hills, out of the buggy's way)
    for (const p of all.slice(1)) {
      const c = pointAt(p.from - AHEAD);
      expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeGreaterThan(2.4);
      expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeLessThan(2.8);
    }
    for (let k = 0; k < 5 / DT; k++) frame(s, drive(s));
    expect(pushing()).toBe(true);
    leaveTrial();
    expect(pushing()).toBe(false);
    const at = { x: all[0].x, z: all[0].z };
    stepPushers(s.ride, DT);
    expect(all[0].x).toBe(at.x);
    startTrial(s);
    expect(pushing()).toBe(false);
    expect(all[0].state).toBe('set');
  });
});

describe('the push bar', () => {
  it('is where the buggy carries it, pitched, banked and turned', () => {
    const rig = buildVehicle(BUGGY);
    const bar = pushBarOf(BUGGY);
    const s = initialPlayer();
    const r = s.ride;
    Object.assign(r, { x: 12, y: 3, z: -7, heading: 0.8, pitch: 0.17, lean: -0.06, slide: 0.05 });
    // as Ride.tsx places it
    rig.root.position.set(r.x, r.y, r.z);
    rig.root.rotation.set(-r.pitch, r.heading + r.slide + Math.PI + r.skate.spin, -r.lean, 'YXZ');
    rig.root.updateMatrixWorld(true);
    for (const side of [1, -1] as const) {
      const want = new THREE.Vector3(side * bar.half * 0.75, bar.y, bar.z).applyMatrix4(rig.root.matrixWorld);
      const got = barAt(r, side, { x: 0, y: 0, z: 0 });
      expect(Math.hypot(got.x - want.x, got.y - want.y, got.z - want.z)).toBeLessThan(1e-9);
    }
    // behind it, and about waist high
    Object.assign(r, { x: 0, y: 0, z: 0, heading: 0, pitch: 0, lean: 0, slide: 0 });
    const mid = buggyPoint(r, 0, bar.y, bar.z, { x: 0, y: 0, z: 0 });
    expect(mid.z).toBeCloseTo(1.18, 6);
    expect(mid.y).toBeGreaterThan(0.95);
    expect(mid.y).toBeLessThan(1.15);
    // the left hand's on its left (heading north, that's west)
    expect(barAt(r, 1, { x: 0, y: 0, z: 0 }).x).toBeLessThan(0);
    rig.dispose();
  });
});

describe('a pusher on the bar', () => {
  it('has both palms on it, feet on the road, leant in behind it: set on the line, and running, pitched and turning', () => {
    const s = initialPlayer();
    const r = s.ride;
    const rig = buildRunner();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const v = new THREE.Vector3();
    const floor = () => 0;
    const cases = [
      { name: 'set', speed: 0, set: 1, drive: 1, pitch: 0, heading: 0.4, turn: 0 },
      { name: 'running', speed: 9, set: 0, drive: 0.8, pitch: 0.09, heading: -1.1, turn: 0.5 },
    ];
    for (const c of cases) {
      Object.assign(r, { x: 5, y: 0, z: -3, heading: c.heading, pitch: c.pitch, lean: 0, slide: 0, speed: c.speed });
      const at = slotAt(r, { x: 0, y: 0, z: 0 });
      let worst = 0;
      let lowest = 9;
      let highest = -9;
      let down = 0;
      let lean = 9;
      // a couple of strides, the hands put on the bar each frame as the scene does
      for (let k = 0; k < 60; k++) {
        rig.root.position.set(at.x, 0, at.z);
        rig.root.rotation.set(0, r.heading + Math.PI, 0);
        posePusher(rig, anim, { speed: c.speed, turn: c.turn, dt: DT, floor, drive: c.drive, set: c.set, spent: 0, cheer: 0, look: 0 });
        for (let i = 0; i < 2; i++) {
          rig.root.updateMatrixWorld(true);
          const side = i === 0 ? 1 : -1;
          const bar = barAt(r, side, { x: 0, y: 0, z: 0 });
          reachRig(rig.shoulder[i], rig.elbow[i], side, -rig.hands[i].position.y, v.set(bar.x, bar.y, bar.z), 1);
        }
        rig.root.updateMatrixWorld(true);
        if (k < 20) continue;
        for (let i = 0; i < 2; i++) {
          const bar = barAt(r, i === 0 ? 1 : -1, { x: 0, y: 0, z: 0 });
          rig.hands[i].getWorldPosition(v);
          worst = Math.max(worst, Math.hypot(v.x - bar.x, v.y - bar.y, v.z - bar.z));
        }
        let low = 9;
        for (const m of rig.soles) low = Math.min(low, m.getWorldPosition(v).y);
        lowest = Math.min(lowest, low);
        highest = Math.max(highest, low);
        if (low < 0.005) down++;
        // the head's ahead of the hips, the way they're pushing
        rig.neck.getWorldPosition(v);
        const hx = v.x;
        const hz = v.z;
        rig.pelvis.getWorldPosition(v);
        lean = Math.min(lean, (hx - v.x) * -Math.sin(r.heading) + (hz - v.z) * -Math.cos(r.heading));
      }
      // (the middle of each hand, a palm's 3 cm of flesh off the bar's middle)
      expect(worst, `${c.name}: palms off the bar`).toBeLessThan(0.035);
      // (never a foot in the road; set on the line, one's on it every frame,
      // and at a run, both are off it only between one foot and the next)
      expect(lowest, `${c.name}: a foot in the road`).toBeGreaterThan(-0.005);
      if (c.speed) {
        expect(down / 40, `${c.name}: a foot on the road`).toBeGreaterThan(0.3);
        expect(highest, `${c.name}: both feet far off the road`).toBeLessThan(0.14);
      } else expect(highest, `${c.name}: both feet off the road`).toBeLessThan(0.005);
      expect(lean, `${c.name}: leant in`).toBeGreaterThan(0.2);
    }
    rig.dispose();
  });
});
