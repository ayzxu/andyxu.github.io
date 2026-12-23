import { describe, expect, it, vi } from 'vitest';
import { initialRide, stepRide, type RideInput, type RideState } from '../drive';
import * as THREE from 'three';
import { OLLIE, PUSH_OFF, TRICKS, initialSkate, landCrouch, popPitch, pushPower, skateLine, skateYaw, stumbling, type SkateState } from '../skate';
import { LEVEL, poseSkater } from '../skatePose';
import { buildRunner, poseRider } from '../runner';
import { SKATE_HIPS, loadGarage, specFor, type Garage } from '../vehicle';
import { PARAPET, PITCHES, floorAt, lipStops, overLip } from '../world';

const SKATE: Garage = { body: 'skate', wheels: 'standard', paint: 'cmu' };
const SPORT: Garage = { body: 'sport', wheels: 'standard', paint: 'cmu' };
const spec = specFor(SKATE);
const DT = 1 / 120;
const idle: RideInput = { throttle: 0, brake: 0, steer: 0, drift: false };

/** A board in the middle of Gesling's gridiron: level, nothing in the way */
function onTheField(speed = 6): RideState {
  const g = PITCHES.find((p) => p.kind === 'football' && Math.hypot(p.x - 213.8, p.z - 1.4) < 2)!;
  const r = initialRide(g.x, g.z, 0.7);
  r.speed = speed;
  return r;
}

/** Step until it's back on the ground (after `pre` frames to get off it);
    `input` may change by the frame */
function fly(r: RideState, input: (frame: number) => RideInput, s = spec) {
  let n = 0;
  do stepRide(r, s, input(n++), DT);
  while (r.airborne && n < 600);
  return n;
}

/** Tap the button and hold it till it's popped: the knees bend for it first,
    a moment (WIND_UP) */
function ollie(r: RideState, input: RideInput = idle) {
  for (let i = 0; i < 20 && !r.airborne; i++) stepRide(r, spec, { ...input, drift: true }, DT);
}

describe('the skateboard', () => {
  it('is a ride of its own: slower than a scooter, stood on, and saved with the garage', () => {
    expect(spec.body).toBe('skate');
    expect(spec.skate).toBe(true);
    expect(spec.maxSpeed).toBeLessThan(specFor({ ...SKATE, body: 'scooter' }).maxSpeed);
    expect(spec.seat[1]).toBeGreaterThan(0.8);
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(SKATE) });
    expect(loadGarage().body).toBe('skate');
    vi.unstubAllGlobals();
  });

  it('pops an ollie on the drift button, even stood still', () => {
    const r = onTheField(0);
    stepRide(r, spec, { ...idle, drift: true }, DT);
    expect(r.airborne).toBe(false);
    ollie(r);
    expect(r.airborne).toBe(true);
    expect(r.vy).toBeGreaterThan(OLLIE - 1);
    fly(r, () => ({ ...idle, drift: true }));
    expect(r.airborne).toBe(false);
    // nothing done in the air: nothing called
    expect(r.skate.call).toBeNull();
  });

  it('lands a kickflip from a tap of go in the air, scores it and boosts', () => {
    const r = onTheField();
    ollie(r);
    fly(r, (n) => ({ ...idle, drift: true, throttle: n < 3 ? 1 : 0 }));
    expect(r.skate.call).toMatchObject({ text: 'Kickflip', points: TRICKS.kickflip.points, bail: false });
    expect(r.skate.total).toBe(TRICKS.kickflip.points);
    expect(r.boost).toBeGreaterThan(0);
    expect(r.skate.flip).toBe(0);
    expect(skateLine(r.skate)).toEqual({ text: 'Kickflip', sum: '300', state: 'landed' });
  });

  it('does not flip when go was already held at the pop', () => {
    const r = onTheField();
    stepRide(r, spec, { ...idle, throttle: 1 }, DT);
    ollie(r, { ...idle, throttle: 1 });
    expect(r.airborne).toBe(true);
    fly(r, () => ({ ...idle, throttle: 1, drift: true }));
    expect(r.skate.call).toBeNull();
  });

  it('shoves it on brake, heelflips on the drift button again', () => {
    const a = onTheField();
    ollie(a);
    fly(a, (n) => ({ ...idle, drift: true, brake: n < 3 ? 1 : 0 }));
    expect(a.skate.call?.text).toBe('Pop shove-it');
    const b = onTheField();
    ollie(b);
    stepRide(b, spec, idle, DT);
    fly(b, () => ({ ...idle, drift: true }));
    expect(b.skate.call?.text).toBe('Heelflip');
  });

  it('does not bail coming down mid-flip: one barely begun never happened, one mostly round counts', () => {
    const r = onTheField();
    ollie(r);
    // most of the way down before the flip's begun
    let n = 0;
    while (r.vy > -4.6 && n++ < 600) stepRide(r, spec, { ...idle, drift: true }, DT);
    fly(r, () => ({ ...idle, drift: true, throttle: 1 }));
    expect(r.skate.call).toBeNull();
    expect(r.speed).toBeGreaterThan(5);
    expect(r.skate).toMatchObject({ trick: null, flip: 0, stumble: 0 });

    const late = onTheField();
    ollie(late);
    n = 0;
    while (late.vy > -2 && n++ < 600) stepRide(late, spec, { ...idle, drift: true }, DT);
    fly(late, () => ({ ...idle, drift: true, throttle: 1 }));
    expect(late.skate.call).toMatchObject({ text: 'Kickflip', bail: false });
  });

  it('only bails coming down sideways, and loses its speed', () => {
    const r = onTheField();
    r.speed = 3;
    ollie(r);
    fly(r, () => ({ ...idle, steer: 0.25 }));
    expect(r.skate.call).toMatchObject({ bail: true });
    expect(r.speed).toBeLessThan(1.5);
    expect(skateLine(r.skate)).toEqual({ text: 'Bail', sum: '', state: 'bail' });
    // (rolling gently, you only stumble; at speed the board stops and you don't: marked
    // for the scene to throw you, kept negative for a bail, the way you were going)
    expect(r.thrown).toBe(0);
    const fast = onTheField();
    fast.speed = 11;
    ollie(fast);
    fly(fast, () => ({ ...idle, steer: 0.25 }));
    expect(fast.skate.call).toMatchObject({ bail: true });
    expect(fast.thrown).toBeLessThan(-7);
    expect(fast.thrownX * -Math.sin(fast.heading) + fast.thrownZ * -Math.cos(fast.heading)).toBeGreaterThan(0.9);
    // a quarter of the way round is near enough straight
    const off = onTheField();
    ollie(off);
    fly(off, () => ({ ...idle, steer: 0.12 }));
    expect(off.skate.call).toBeNull();
    expect(off.skate.stumble).toBe(0);
  });

  it('on a bridge, grinds along the parapet from the deck side of it: never in it, never over the lip', () => {
    // the long deck west of the Cut, ridden across toward its edge
    const at = { x: -335, z: -150 };
    const f = floorAt(at.x, at.z);
    expect(f.deck).toBe(true);
    for (const h of [2.6, 3.6, -0.5]) {
      const r = initialRide(at.x, at.z, h);
      Object.assign(r, { y: f.y, onDeck: true, speed: 7 });
      let nearest = 9;
      for (let i = 0; i < 120 * 12 && !r.skate.grind; i++) stepRide(r, spec, { ...idle, throttle: 1 }, DT);
      expect(r.skate.grind, `heading ${h}`).not.toBeNull();
      for (let i = 0; i < 120; i++) {
        stepRide(r, spec, idle, DT);
        // how near the lip the board's middle gets: a ring of that reach finds the drop
        for (let m = 0.1; m < nearest; m += 0.02) {
          if (overLip(r.x, r.z, r.y, m)) {
            nearest = m;
            break;
          }
        }
      }
      expect(r.onDeck, `heading ${h}`).toBe(true);
      expect(r.skate.grind!.d, `heading ${h}`).toBeGreaterThan(2);
      // the parapet stands on the lip's last 24 cm: the board's clear of its inner face
      expect(nearest, `heading ${h}`).toBeGreaterThan(PARAPET + 0.1);
      // and near enough to be grinding it
      expect(nearest, `heading ${h}`).toBeLessThan(PARAPET + 0.75);
    }
  });

  it('a parapet stops what comes at it, and lets go of what was put down against it', () => {
    const f = floorAt(-335, -150);
    // find the lip, walking out from the middle of the deck
    let z = -150;
    while (!overLip(-335, z, f.y, 0) && z < -120) z += 0.01;
    const lip = z;
    expect(lip).toBeLessThan(-130);
    const room = 0.2;
    // from the deck: stopped at the parapet's inner face, less your own room
    expect(lipStops(-335, lip - 2, -335, lip - PARAPET - room - 0.06, f.y, room)).toBe(false);
    expect(lipStops(-335, lip - 2, -335, lip - PARAPET - room + 0.06, f.y, room)).toBe(true);
    // put down against it: free to move along it or away, not over
    expect(lipStops(-335, lip - 0.1, -334.5, lip - 0.1, f.y, room)).toBe(false);
    expect(lipStops(-335, lip - 0.1, -335, lip - 1, f.y, room)).toBe(false);
    expect(lipStops(-335, lip - 0.1, -335, lip + 0.05, f.y, room)).toBe(true);
  });

  it('turns along a wall it runs into and grinds it, keeping its speed, then is scored off the end', () => {
    // straight at Gesling's stands, whichever way they are, till it meets something
    let found: RideState | null = null;
    for (let h = 0; h < 6.28 && !found; h += 0.4) {
      const r = onTheField(9);
      r.heading = h;
      for (let i = 0; i < 120 * 25 && !r.skate.grind; i++) stepRide(r, spec, { ...idle, throttle: 1 }, DT);
      if (r.skate.grind) found = r;
    }
    expect(found).not.toBeNull();
    const r = found!;
    expect(Math.abs(r.speed)).toBeGreaterThan(5);
    for (let i = 0; i < 30; i++) stepRide(r, spec, idle, DT);
    expect(r.skate.grind!.d).toBeGreaterThan(1);
    expect(skateLine(r.skate)!.text).toMatch(/^Grind \d+ m$/);
    expect(r.skate.pushing).toBe(false);
    // steered away from it: off, called and paid
    const side = r.skate.grind!.side;
    for (let i = 0; i < 60 && r.skate.grind; i++) stepRide(r, spec, { ...idle, steer: -side }, DT);
    expect(r.skate.grind).toBeNull();
    expect(r.skate.call!.text).toMatch(/^Grind \d+ m$/);
    expect(r.skate.call!.points).toBeGreaterThan(100);
    expect(r.boost).toBeGreaterThan(0);
  });

  it('spins half a turn on the steering and comes down on switch, without turning the way it goes', () => {
    const r = onTheField();
    const heading = r.heading;
    ollie(r);
    fly(r, () => ({ ...idle, steer: r.skate.spin < Math.PI ? 1 : 0 }));
    expect(r.skate.call).toMatchObject({ text: '180', bail: false });
    expect(r.skate.stance).toBe(-1);
    expect(r.skate.spin).toBe(0);
    expect(Math.abs(r.heading - heading)).toBeLessThan(0.2);
  });

  it('comes round half a turn with the steering held all through an ollie', () => {
    const r = onTheField();
    ollie(r);
    fly(r, () => ({ ...idle, steer: -1 }));
    expect(r.skate.call).toMatchObject({ text: '180', bail: false });
  });

  it('bails landing sideways', () => {
    const r = onTheField();
    ollie(r);
    fly(r, () => ({ ...idle, steer: 0.25 }));
    expect(r.skate.call).toMatchObject({ bail: true });
  });

  it('squares up when the steering is let go, and does not spin with the drift button held', () => {
    const r = onTheField();
    ollie(r);
    fly(r, (n) => ({ ...idle, steer: n < 12 ? 1 : 0 }));
    expect(r.skate.call).toBeNull();
    const held = onTheField();
    ollie(held);
    fly(held, () => ({ ...idle, drift: true, steer: 1 }));
    expect(held.skate.call).toBeNull();
    expect(held.skate.stance).toBe(1);
  });

  it('has room for a hand to do it: the button held a while after the pop, the flip tapped late', () => {
    // a 130 ms press of the drift button, steering held throughout
    const spun = onTheField();
    ollie(spun);
    fly(spun, (n) => ({ ...idle, drift: n < 16, steer: 1 }));
    expect(spun.skate.call).toMatchObject({ text: '180', bail: false });
    // go tapped a quarter of a second after the pop
    const flipped = onTheField();
    ollie(flipped);
    fly(flipped, (n) => ({ ...idle, drift: n < 16, throttle: n >= 30 && n < 40 ? 1 : 0 }));
    expect(flipped.skate.call).toMatchObject({ text: 'Kickflip', bail: false });
  });

  it('leaves nothing of a trick behind when the ride is swapped for another', () => {
    const r = onTheField();
    ollie(r);
    fly(r, (n) => ({ ...idle, throttle: n < 3 ? 1 : 0 }));
    expect(r.skate.call).not.toBeNull();
    stepRide(r, specFor(SPORT), idle, DT);
    expect(r.skate.call).toBeNull();
  });

  it('multiplies a line of tricks', () => {
    const r = onTheField();
    ollie(r);
    fly(r, (n) => ({ ...idle, throttle: n < 3 ? 1 : 0, steer: r.skate.spin < Math.PI ? 1 : 0 }));
    expect(r.skate.call).toMatchObject({ text: 'Kickflip + 180', points: (TRICKS.kickflip.points + 200) * 2 });
  });

  it('is pushed along, a stroke at a time, up to its top speed; then rolls till it has slowed', () => {
    const r = onTheField(0);
    let most = 0;
    let rolled = false;
    for (let i = 0; i < 120 * 10 && !rolled; i++) {
      stepRide(r, spec, { ...idle, throttle: 1 }, DT);
      most = Math.max(most, r.speed);
      if (most > spec.maxSpeed * 0.95 && !r.skate.pushing) rolled = true;
    }
    expect(most).toBeGreaterThan(spec.maxSpeed * 0.95);
    expect(most).toBeLessThanOrEqual(spec.maxSpeed + 0.01);
    expect(rolled).toBe(true);
  });

  it('only speeds up while the foot is on the ground, and finishes a stroke once begun', () => {
    const r = onTheField(3);
    stepRide(r, spec, { ...idle, throttle: 1 }, DT);
    expect(r.skate.pushing).toBe(true);
    // the foot's in the air first, on its way to be planted
    expect(r.skate.push).toBeGreaterThan(PUSH_OFF);
    expect(pushPower(r.skate)).toBe(0);
    expect(r.speed).toBeLessThanOrEqual(3);
    let n = 0;
    while (r.skate.push > PUSH_OFF && n++ < 200) stepRide(r, spec, { ...idle, throttle: 1 }, DT);
    const planted = r.speed;
    for (let i = 0; i < 20; i++) stepRide(r, spec, { ...idle, throttle: 1 }, DT);
    expect(r.speed).toBeGreaterThan(planted);
    // let go mid-stroke: it's seen through to the toe, then the foot's back on
    stepRide(r, spec, idle, DT);
    expect(r.skate.pushing).toBe(true);
    for (let i = 0; i < 120; i++) stepRide(r, spec, idle, DT);
    expect(r.skate.pushing).toBe(false);
    expect(r.skate.kick).toBeLessThan(0.05);
  });

  it('keeps the feet where they belong: on the deck rolling, the back one on the ground pushing', () => {
    const rig = buildRunner();
    const seatY = spec.seat[1];
    const at = new THREE.Vector3();
    const pose = (sk: SkateState) => {
      rig.root.position.set(0, seatY, 0);
      rig.root.rotation.set(0, skateYaw(sk), 0);
      poseRider(rig, { phase: 0, time: 0, air: 0, bank: 0 }, 'skate', 0, 0, 0, 0);
      poseSkater(rig, sk, LEVEL, seatY, 0);
      rig.root.updateMatrixWorld(true);
      return [0, 1].map((i) => rig.ankle[i].getWorldPosition(at).toArray());
    };
    const deck = seatY - SKATE_HIPS;
    for (const stance of [1, -1] as const) {
      const back = stance > 0 ? 0 : 1;
      const rolling = pose({ ...initialSkate(), stance });
      // (stood across it, the shoes in the middle of the deck: their ankles a little behind that)
      for (const foot of rolling) {
        expect(foot[0]).toBeCloseTo(-0.045 * stance, 2);
        expect(foot[1]).toBeCloseTo(deck + 0.09, 2);
      }
      expect(rolling[back][2]).toBeCloseTo(-0.21, 2);
      expect(rolling[1 - back][2]).toBeCloseTo(0.2, 2);
      // mid-stroke: the back foot flat on the ground beside the board
      const pushing = pose({ ...initialSkate(), stance, pushing: true, kick: 1, push: PUSH_OFF * 0.4 });
      expect(pushing[back][1]).toBeCloseTo(0.09, 2);
      expect(pushing[back][0]).toBeCloseTo(0.2 * stance, 2);
      expect(pushing[1 - back][1]).toBeCloseTo(deck + 0.09, 2);
      // and never through it, anywhere in the stroke
      for (let p = 0; p < 1; p += 0.05) expect(pose({ ...initialSkate(), stance, pushing: true, kick: 1, push: p })[back][1]).toBeGreaterThan(0.085);
    }
  });

  it('pushes backwards too, from a standstill, turned to face the tail', () => {
    const r = onTheField(0);
    stepRide(r, spec, { ...idle, brake: 1 }, DT);
    expect(r.skate).toMatchObject({ pushing: true, rev: true });
    for (let i = 0; i < 120 * 2; i++) stepRide(r, spec, { ...idle, brake: 1 }, DT);
    expect(r.speed).toBeLessThan(-2);
    expect(r.skate.back).toBeGreaterThan(0.9);
    expect(Math.abs(skateYaw(r.skate))).toBeGreaterThan(Math.PI / 2);
    // stood on the back foot, the front one on the ground beside the board
    const rig = buildRunner();
    const seatY = spec.seat[1];
    const sk = { ...initialSkate(), pushing: true, rev: true, kick: 1, push: PUSH_OFF * 0.4 };
    rig.root.position.set(0, seatY, 0);
    rig.root.rotation.set(0, skateYaw(sk), 0);
    poseRider(rig, { phase: 0, time: 0, air: 0, bank: 0 }, 'skate', 0, 0, 0, 0);
    poseSkater(rig, sk, LEVEL, seatY, 0);
    rig.root.updateMatrixWorld(true);
    const at = new THREE.Vector3();
    expect(rig.ankle[1].getWorldPosition(at).y).toBeCloseTo(0.09, 2);
    expect(rig.ankle[0].getWorldPosition(at).y).toBeCloseTo(seatY - SKATE_HIPS + 0.09, 2);
    expect(at.z).toBeLessThan(0);
  });

  it('takes a landing in the knees, and stumbles on a bail', () => {
    const r = onTheField();
    ollie(r);
    expect(r.skate.popped).toBe(true);
    stepRide(r, spec, { ...idle, drift: true }, DT);
    expect(popPitch(r.skate)).toBeGreaterThan(0);
    fly(r, () => ({ ...idle, drift: true }));
    expect(r.skate.popped).toBe(false);
    expect(r.skate.landK).toBeGreaterThan(0.3);
    for (let i = 0; i < 8; i++) stepRide(r, spec, idle, DT);
    expect(landCrouch(r.skate)).toBeGreaterThan(0.2);
    for (let i = 0; i < 240; i++) stepRide(r, spec, idle, DT);
    expect(landCrouch(r.skate)).toBeLessThan(0.01);
    expect(stumbling(r.skate)).toBe(0);

    const b = onTheField();
    ollie(b);
    fly(b, () => ({ ...idle, steer: 0.25 }));
    expect(stumbling(b.skate)).toBeGreaterThan(0.9);
    // no pushing till you've got your feet back
    stepRide(b, spec, { ...idle, throttle: 1 }, DT);
    expect(b.skate.pushing).toBe(false);
    for (let i = 0; i < 130; i++) stepRide(b, spec, { ...idle, throttle: 1 }, DT);
    expect(b.skate.pushing).toBe(true);
  });

  it('leaves the other rides as they were: a short hop, only at speed, and no tricks', () => {
    const sport = specFor(SPORT);
    const still = onTheField(0);
    stepRide(still, sport, { ...idle, drift: true }, DT);
    expect(still.airborne).toBe(false);
    const r = onTheField(8);
    stepRide(r, sport, { ...idle, drift: true }, DT);
    expect(r.vy).toBeLessThan(OLLIE - 1);
    fly(r, (n) => ({ ...idle, drift: true, throttle: n < 3 ? 1 : 0, steer: 1 }), sport);
    expect(r.skate).toMatchObject({ spin: 0, flip: 0, trick: null, call: null, total: 0 });
  });
});
