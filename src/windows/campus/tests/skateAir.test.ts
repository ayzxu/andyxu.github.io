import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { initialRide, stepRide, type RideInput, type RideState } from '../drive';
import { PITCHES, floorAt } from '../world';
import { PARK, parkX, parkZ } from '../skatepark';
import { OLLIE, skateLine, skateYaw } from '../skate';
import { BIGS, FLIP_POINTS, GRABS, HIGH_POP, type BigKind, type GrabKind } from '../skateAir';
import { bodyTurn, feelOf, handOn, poseSkater } from '../skatePose';
import { buildRunner } from '../runner';
import { reachRig } from '../contact';
import { specFor } from '../vehicle';

const spec = specFor({ body: 'skate', wheels: 'standard', paint: 'cmu' });
const DT = 1 / 60;
const idle: RideInput = { throttle: 0, brake: 0, steer: 0, drift: false };

/** On a board in the middle of the football field, at `speed` */
function onTheField(speed = 6): RideState {
  const g = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - 213.8, p.z - 1.4) < 2)!;
  const r = initialRide(g.x, g.z, 0.7);
  r.speed = speed;
  return r;
}
/** On a board in the park, going at the west quarter, fast enough to fly off it */
function atTheRamp(speed = 9.6): RideState {
  const [x, z] = [parkX(-9, -4.5), parkZ(-9, -4.5)];
  const r = initialRide(x, z, Math.atan2(PARK.ux, PARK.uz));
  r.y = floorAt(x, z).y;
  r.speed = speed;
  return r;
}
/** Ride till it's been up and is down again; `input` by the seconds since leaving the ground (−1: not yet) */
function jump(r: RideState, input: (t: number) => RideInput, see: () => void = () => {}): boolean {
  let up = false;
  for (let i = 0; i < 60 * 5; i++) {
    stepRide(r, spec, input(r.airborne ? r.skate.airT : -1), DT);
    see();
    up ||= r.airborne;
    if (up && !r.airborne) return true;
  }
  return false;
}
/** Pop off the flat, and hold `keys` from a moment after */
const popped = (keys: Partial<RideInput>, from = 0.05) => (t: number): RideInput => (t < 0 ? { ...idle, drift: true } : t < from ? idle : { ...idle, ...keys });

const WAYS: Record<string, Partial<RideInput>> = { none: {}, up: { throttle: 1 }, down: { brake: 1 }, left: { steer: 1 }, right: { steer: -1 } };
const GRAB_WAY: Record<GrabKind, string> = { indy: 'none', nose: 'up', tail: 'down', method: 'left', stale: 'right' };
const BIG_WAY: Record<BigKind, string> = { christ: 'none', superman: 'up', rocket: 'down', airwalk: 'left' };

describe('a hand to the board', () => {
  it('is an indy, or with a direction one of four others, off the flat or off a ramp; and a direction held for it is no flip of the board', () => {
    for (const kind of Object.keys(GRABS) as GrabKind[]) {
      const r = onTheField();
      expect(jump(r, popped({ grab: true, ...WAYS[GRAB_WAY[kind]] }))).toBe(true);
      expect(r.skate.call?.text, kind).toMatch(new RegExp(`^${GRABS[kind].name}( \\+ 180)?$`));
      expect(r.skate.call!.bail).toBe(false);
      const w = atTheRamp();
      expect(jump(w, (t) => (t > 0.1 && t < 0.6 ? { ...idle, grab: true } : idle))).toBe(true);
      expect(w.skate.call?.text).toMatch(/air \+ Indy$/);
    }
  });

  it('takes no notice of go, held since before the lip', () => {
    const w = atTheRamp();
    jump(w, (t) => ({ ...idle, throttle: 1, grab: t > 0.1 }));
    expect(w.skate.call?.text).toMatch(/Indy/);
  });
});

describe('off the board', () => {
  it('is a Christ air, or with a direction one of three others: popped higher for, and back on it by the ground however long the key is held', () => {
    for (const kind of Object.keys(BIGS) as BigKind[]) {
      const r = onTheField();
      let most = 0;
      let vy = 0;
      expect(
        jump(r, (t) => ({ ...idle, big: true, ...(t >= 0 ? WAYS[BIG_WAY[kind]] : {}) }), () => {
          most = Math.max(most, r.skate.air.bigK);
          vy = Math.max(vy, r.vy);
        }),
      ).toBe(true);
      expect(most).toBe(1);
      expect(vy).toBeGreaterThan(OLLIE * HIGH_POP - 0.6);
      expect(r.skate.air.bigK, 'its board back under it').toBeLessThan(0.05);
      expect(r.skate.call?.text, kind).toMatch(new RegExp(BIGS[kind].name));
      expect(r.skate.call!.bail).toBe(false);
      expect(r.skate.call!.points).toBeGreaterThan(BIGS[kind].points);
    }
  });

  it('waits for the lip on a ramp, and is worth more the longer it is held', () => {
    const short = atTheRamp();
    jump(short, (t) => ({ ...idle, big: t > 0.1 && t < 0.35 }));
    const long = atTheRamp();
    let lip = false;
    jump(long, () => ({ ...idle, big: long.skate.board?.steep || long.airborne }), () => (lip ||= !!long.skate.board?.lip));
    expect(lip, 'off the lip, not popped off the wall').toBe(true);
    for (const r of [short, long]) expect(r.skate.call?.text).toMatch(/Christ air/);
    expect(long.skate.call!.points).toBeGreaterThan(short.skate.call!.points);
  });

  it('is not begun without the time for it', () => {
    const r = onTheField();
    jump(r, popped({ big: true }, 0.4));
    expect(r.skate.call).toBeNull();
  });
});

describe('going right over', () => {
  it('is a backflip or a frontflip off the flat, popped for by its own key, once round and stood up', () => {
    for (const flip of [1, -1] as const) {
      const r = onTheField();
      let most = 0;
      expect(jump(r, () => ({ ...idle, flip }), () => (most = Math.max(most, r.skate.air.over * flip)))).toBe(true);
      expect(most).toBeGreaterThan(5.8);
      expect(r.skate.call).toMatchObject({ text: flip > 0 ? 'Backflip' : 'Frontflip', points: flip > 0 ? FLIP_POINTS.back : FLIP_POINTS.front, bail: false });
      for (let i = 0; i < 30; i++) stepRide(r, spec, idle, DT);
      expect(r.skate.air.over).toBe(0);
    }
  });

  it('is two of them off a ramp, and one and a half times round with one is a McTwist', () => {
    const tapped = (t: number) => (t > 0.05 && t < 0.15) || (t > 0.25 && t < 0.35);
    const r = atTheRamp(11);
    jump(r, (t) => ({ ...idle, flip: tapped(t) ? 1 : 0 }));
    expect(r.skate.call?.text).toMatch(/Double backflip/);
    const m = atTheRamp(12);
    jump(m, (t) => ({ ...idle, flip: t > 0.05 && t < 0.15 ? 1 : 0, steer: t > 0.05 ? 1 : 0 }));
    expect(m.skate.call?.text).toMatch(/McTwist|Backflip \+ 360/);
  });

  it('is not begun without the time for it; and begun, then cut short by the ground, is a bail', () => {
    const late = onTheField();
    jump(late, popped({ flip: 1 }, 0.35));
    expect(late.skate.call).toBeNull();
    const r = onTheField();
    r.speed = 3;
    let t0 = 0;
    for (let i = 0; i < 120 && !(r.airborne && (t0 = r.skate.airT) > 0.3); i++) stepRide(r, spec, { ...idle, flip: 1 }, DT);
    expect(t0).toBeGreaterThan(0.3);
    // (the ground comes up to meet them)
    r.y = floorAt(r.x, r.z).y + 0.01;
    r.vy = -3;
    for (let i = 0; i < 5 && r.airborne; i++) stepRide(r, spec, idle, DT);
    expect(r.skate.call).toMatchObject({ bail: true });
  });

  it('goes with whatever else there is time for, and it all multiplies', () => {
    const r = atTheRamp(10);
    jump(r, (t) => ({ ...idle, flip: t > 0.05 && t < 0.15 ? 1 : 0, grab: t > 0.2 && t < 0.8 }));
    expect(r.skate.call?.text).toMatch(/air/);
    expect(r.skate.call?.text).toMatch(/Indy/);
    expect(r.skate.call?.text).toMatch(/Backflip/);
    expect(r.skate.call!.points).toBeGreaterThan(5000);
  });

  it('says what it is while it is going on', () => {
    const r = onTheField();
    let said = '';
    jump(r, () => ({ ...idle, big: true }), () => (said = skateLine(r.skate)?.state === 'air' ? skateLine(r.skate)!.text : said));
    expect(said).toBe('Christ air');
  });
});

describe('a direction pressed when people press it', () => {
  /** Rolling (with `held` down), the key at 0, the direction `late` seconds after it */
  const pressed = (key: Partial<RideInput>, dir: Partial<RideInput>, late: number, held: Partial<RideInput> = {}) => {
    const r = onTheField();
    for (let i = 0; i < 20; i++) stepRide(r, spec, { ...idle, ...held }, DT);
    let t = 0;
    let said = '';
    jump(
      r,
      () => ({ ...idle, ...held, ...key, ...(t >= late ? dir : {}) }),
      () => {
        t += DT;
        if (r.airborne && r.skate.landIn > 0.35) said = r.skate.air.bigOn ? r.skate.air.big : r.skate.air.holding ? r.skate.air.grab : said;
      },
    );
    return [said, r.skate.call?.bail, r.skate.call?.text] as const;
  };

  it('with the key, as you crouch, or a beat late, is the trick you meant', () => {
    for (const late of [0, 0.05, 0.12, 0.2, 0.28])
      for (const kind of ['superman', 'rocket', 'airwalk'] as BigKind[]) {
        const [said, bail, text] = pressed({ big: true }, WAYS[BIG_WAY[kind]], late);
        expect(said, `${kind} ${late}`).toBe(kind);
        expect(bail).toBe(false);
        // (and only that one)
        expect(text, `${kind} ${late}`).toMatch(new RegExp(`^${BIGS[kind].name}( \\+ \\d+)?$`));
      }
  });

  it('for a grab too', () => {
    for (const late of [0, 0.05, 0.09])
      for (const kind of ['nose', 'tail', 'method', 'stale'] as GrabKind[]) {
        const r = onTheField();
        jump(r, (t) => (t < 0 ? { ...idle, drift: true } : { ...idle, grab: t > 0.05, ...(t > 0.05 + late ? WAYS[GRAB_WAY[kind]] : {}) }));
        expect(r.skate.call?.text, `${kind} ${late}`).toMatch(new RegExp(`^${GRABS[kind].name}( \\+ 180)?$`));
      }
  });

  it('and one held all along, to go, is only going', () => {
    expect(pressed({ big: true }, {}, 0, { throttle: 1 })[0]).toBe('christ');
  });
});

describe('the figure, doing them', () => {
  /** Drawn as Ride.tsx and CampusScene.tsx draw it */
  const rig = buildRunner();
  const seatY = spec.seat[1];
  const q = new THREE.Quaternion();
  const shift = new THREE.Vector3();
  const board = new THREE.Object3D();
  const yawed = new THREE.Quaternion();
  const palm = new THREE.Vector3();
  const to = new THREE.Vector3();
  function draw(r: RideState, dt = DT) {
    bodyTurn(r, q, shift);
    board.position.set(r.x, r.y, r.z).add(shift);
    board.quaternion.copy(q);
    board.updateMatrixWorld(true);
    rig.root.position.set(0, seatY, 0).applyMatrix4(board.matrixWorld);
    rig.root.quaternion.copy(q).multiply(yawed.setFromAxisAngle(new THREE.Vector3(0, 1, 0), skateYaw(r.skate)));
    poseSkater(rig, r.skate, feelOf(r), seatY, dt);
    const gaps: number[] = [];
    for (let i = 0; i < 2; i++) {
      const w = handOn(r.skate, seatY, i, to);
      if (w < 0.01) continue;
      board.localToWorld(to);
      rig.root.updateMatrixWorld(true);
      reachRig(rig.shoulder[i], rig.elbow[i], i === 0 ? 1 : -1, -rig.hands[i].position.y, to, w);
      rig.root.updateMatrixWorld(true);
      if (w > 0.97) gaps.push(rig.hands[i].getWorldPosition(palm).distanceTo(to));
    }
    rig.root.updateMatrixWorld(true);
    return gaps;
  }
  const JUMPS: [string, () => RideState, (t: number) => RideInput][] = [
    ...(Object.keys(GRABS) as GrabKind[]).map((k): [string, () => RideState, (t: number) => RideInput] => [k, onTheField, popped({ grab: true, ...WAYS[GRAB_WAY[k]] })]),
    ...(Object.keys(BIGS) as BigKind[]).map((k): [string, () => RideState, (t: number) => RideInput] => [k, onTheField, (t) => ({ ...idle, big: true, ...(t >= 0 ? WAYS[BIG_WAY[k]] : {}) })]),
    ...[0.12, 0.2].map((late): [string, () => RideState, (t: number) => RideInput] => [`superman ${late} late`, onTheField, (t) => ({ ...idle, big: true, throttle: t > late ? 1 : 0 })]),
    ['airwalk late', onTheField, (t) => ({ ...idle, big: true, steer: t > 0.2 ? 1 : 0 })],
    ['method late', onTheField, (t) => (t < 0 ? { ...idle, drift: true } : { ...idle, grab: t > 0.05, steer: t > 0.2 ? 1 : 0 })],
    ['a spin begun late', onTheField, (t) => (t < 0 ? { ...idle, drift: true } : { ...idle, steer: t > 0.2 ? 1 : 0 })],
    ['christ let go of early', onTheField, (t) => ({ ...idle, big: t < 0.17 })],
    ['back', onTheField, () => ({ ...idle, flip: 1 })],
    ['front', onTheField, () => ({ ...idle, flip: -1 })],
    ['christ off a ramp', atTheRamp, (t) => ({ ...idle, big: t > 0.1 })],
    ['superman off a ramp', atTheRamp, (t) => ({ ...idle, big: t > 0.1, throttle: t > 0.1 ? 1 : 0 })],
    ['back and a grab off a ramp', () => atTheRamp(10), (t) => ({ ...idle, flip: t > 0.05 && t < 0.15 ? 1 : 0, grab: t > 0.2 })],
    ['method off a ramp', atTheRamp, (t) => ({ ...idle, grab: t > 0.1, steer: t > 0.1 && t < 0.2 ? 1 : 0 })],
  ];

  it('has the hand really on the board', () => {
    const far: string[] = [];
    for (const [name, start, input] of JUMPS) {
      const r = start();
      let worst = 0;
      jump(r, input, () => (worst = Math.max(worst, ...draw(r))));
      if (worst > 0.07) far.push(`${name} ${worst.toFixed(3)}`);
    }
    expect(far).toEqual([]);
  });

  it('never jumps from one frame to the next, nor goes through the ground', () => {
    const bad: string[] = [];
    const at = new THREE.Vector3();
    const parts: [string, THREE.Object3D][] = [['head', rig.neck], ['left foot', rig.ankle[0]], ['right foot', rig.ankle[1]], ['left hand', rig.hands[0]], ['right hand', rig.hands[1]], ['left knee', rig.knee[0]], ['right knee', rig.knee[1]]];
    for (const [name, start, input] of JUMPS) {
      const r = start();
      for (let i = 0; i < 20; i++) {
        stepRide(r, spec, idle, DT);
        draw(r);
      }
      const last = new Map<string, THREE.Vector3>();
      const v = new Map<string, THREE.Vector3>();
      const look = () => {
        draw(r);
        for (const [part, o] of parts) {
          o.getWorldPosition(at);
          const p = at.clone().sub(new THREE.Vector3(r.x, r.y, r.z));
          const was = last.get(part);
          if (was) {
            const move = p.clone().sub(was);
            const before = v.get(part);
            // (a change of speed, frame to frame: what the eye sees as a snap)
            const snap = before ? move.clone().sub(before).length() : 0;
            if (snap > 0.16) bad.push(`${name}: ${part} ${snap.toFixed(2)} at ${r.skate.airT.toFixed(2)} s`);
            v.set(part, move);
          }
          last.set(part, p);
          const floor = floorAt(at.x, at.z, at.y + 1).y;
          if (at.y < floor - 0.02) bad.push(`${name}: ${part} ${(floor - at.y).toFixed(2)} under`);
        }
      };
      jump(r, input, look);
      for (let i = 0; i < 25; i++) {
        stepRide(r, spec, idle, DT);
        look();
      }
    }
    expect(bad).toEqual([]);
  });

  it('stands easy on it: knees bent a little rolling along, a lot only when something asks for it', () => {
    const r = onTheField(4);
    for (let i = 0; i < 60; i++) {
      stepRide(r, spec, idle, DT);
      draw(r);
    }
    for (const k of rig.knee) {
      expect(k.rotation.x).toBeGreaterThan(0.35);
      expect(k.rotation.x).toBeLessThan(0.9);
    }
    // the crouch for a pop, and the tuck at the top of it
    let deep = 0;
    jump(r, popped({}), () => {
      draw(r);
      deep = Math.max(deep, rig.knee[0].rotation.x);
    });
    expect(deep).toBeGreaterThan(1.6);
  });
});
