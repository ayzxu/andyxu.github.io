import { SNOW } from '../materials';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BYE,
  CHEER,
  DEMO_LENGTH,
  DEMO_REST,
  GUIDE_SEEN,
  HELLO,
  STEPS,
  STUCK,
  demoAt,
  didIt,
  endGuide,
  ghostSpot,
  guide,
  guideSeen,
  kitSpot,
  nextStep,
  nudge,
  resetGuide,
  startGuide,
  stepGuide,
  stuck,
  watchFrom,
  type GuideStepId,
} from '../guide';
import { controlsPage, keyLabel, ACTION_KEYS } from '../controls';
import { initialPlayer, type PlayerState } from '../runner';
import { floorAt, isFree } from '../world';

/** a localStorage for the guide to remember it's been seen in */
function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  };
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = memoryStorage();
  resetGuide();
});
afterEach(() => resetGuide());

const MOVES = STEPS.filter((s) => DEMO_LENGTH[s.id] > 0).map((s) => s.id);
const FPS = 1 / 60;

/** Do the move a step asks for, as a player would */
function doIt(id: GuideStepId, s: PlayerState) {
  switch (id) {
    case 'move':
      s.x += 5;
      break;
    case 'jump':
      Object.assign(s, { airborne: true, vy: 5 });
      break;
    case 'throw':
      s.throwT = 0;
      break;
    case 'jet':
      s.jet.equipped = true;
      Object.assign(s, { airborne: true, vy: 4, y: s.y + 3 });
      break;
    case 'glide':
      s.glide.on = true;
      break;
    case 'ride':
      Object.assign(s, { mode: 'ride', airborne: false, vy: 0 });
      break;
  }
}

/** Run the guide for `secs`, the player standing still */
const run = (s: PlayerState, secs: number, above = 0) => {
  for (let t = 0; t < secs; t += FPS) {
    s.throwT += FPS;
    stepGuide(s, above, FPS);
  }
};

describe("Kit's guide: the steps", () => {
  it('says hello, shows six moves, and says goodbye', () => {
    expect(STEPS[0].id).toBe('hello');
    expect(STEPS[STEPS.length - 1].id).toBe('bye');
    expect(MOVES).toEqual(['move', 'jump', 'throw', 'jet', 'glide', 'ride']);
  });

  it('keeps what Kit says short', () => {
    for (const s of STEPS) {
      expect(s.say.length, s.id).toBeLessThan(90);
      expect(s.sayTouch.length, s.id).toBeLessThan(90);
    }
  });

  it('shows only real keys, the ones the controls page lists', () => {
    const page = new Set(controlsPage('walk', false, true).flatMap((sec) => sec.rows.flatMap((r) => r.keys)));
    for (const s of STEPS) for (const k of s.keys) expect(page, `${s.id}: ${k}`).toContain(k);
  });

  it('names real buttons on a phone (or the stick)', () => {
    const page = new Set(controlsPage('walk', true, true).flatMap((sec) => sec.rows.flatMap((r) => r.keys)));
    // (the buttons on screen: Glide shows once the jetpack's on, Ride with the rest)
    const onScreen = new Set([...page, 'Glide', 'Ride', '?']);
    for (const s of STEPS) for (const k of s.touch) expect(onScreen, `${s.id}: ${k}`).toContain(k);
  });

  it('can be skipped with a key the page lists', () => {
    expect(ACTION_KEYS).toContain('KeyX');
    const page = controlsPage('walk', false, true).flatMap((sec) => sec.rows);
    expect(page.some((r) => r.keys.includes(keyLabel('KeyX')) && /skip the guide/.test(r.what))).toBe(true);
  });
});

describe("Kit's guide: the ghost's moves", () => {
  it('plays each move fast, in under three seconds', () => {
    for (const id of MOVES) {
      expect(DEMO_LENGTH[id], id).toBeGreaterThan(1);
      expect(DEMO_LENGTH[id], id).toBeLessThanOrEqual(3);
    }
  });

  it('fades in and out, and presses only the keys shown, each at some point', () => {
    for (const id of MOVES) {
      const step = STEPS.find((s) => s.id === id)!;
      const len = DEMO_LENGTH[id];
      expect(demoAt(id, 0).fade, id).toBe(0);
      expect(demoAt(id, len).fade, id).toBe(0);
      expect(demoAt(id, len / 2).fade, id).toBeGreaterThan(0.9);
      const pressed = new Set<string>();
      for (let t = 0; t <= len; t += 0.01) for (const k of demoAt(id, t).pressed) pressed.add(k);
      for (const k of pressed) expect(step.keys, `${id}: ${k}`).toContain(k);
      // every key the card shows lights up (W A S D: W and D do)
      const shown = id === 'move' ? ['W', 'D'] : step.keys;
      for (const k of shown) expect(pressed, `${id}: ${k}`).toContain(k);
    }
  });

  it('stays in sight: within 20 m of where it starts, and never under the ground', () => {
    for (const id of MOVES) {
      for (let t = 0; t <= DEMO_LENGTH[id]; t += 0.02) {
        const p = demoAt(id, t);
        expect(Math.hypot(p.u, p.v), `${id} at ${t.toFixed(2)}`).toBeLessThan(20);
        expect(p.h, `${id} at ${t.toFixed(2)}`).toBeGreaterThanOrEqual(-1e-9);
        if (p.ball) expect(p.ball.h).toBeGreaterThan(-0.2);
      }
    }
  });

  it('does the move it shows: jumps, throws, flies, glides and rides', () => {
    const any = (id: GuideStepId, f: (p: ReturnType<typeof demoAt>) => boolean) => {
      for (let t = 0; t <= DEMO_LENGTH[id]; t += 0.01) if (f(demoAt(id, t))) return true;
      return false;
    };
    expect(any('move', (p) => p.speed > 5)).toBe(true);
    expect(any('jump', (p) => p.airborne && p.h > 0.6)).toBe(true);
    // (a punch and all that; or with snow lying, a snowball)
    expect(any('throw', (p) => p.blow?.blow === 'kick')).toBe(true);
    SNOW.amount.value = 1;
    expect(any('throw', (p) => !!p.ball && p.ball.u > 5)).toBe(true);
    SNOW.amount.value = 0;
    expect(any('jet', (p) => p.jet && p.thrust > 0.5 && p.h > 4)).toBe(true);
    expect(any('glide', (p) => p.open > 0.95)).toBe(true);
    expect(any('ride', (p) => !!p.ride?.on && p.ride.speed > 8)).toBe(true);
  });
});

describe("Kit's guide: knowing you've done it", () => {
  it('sees each move done, and not before', () => {
    for (const id of MOVES) {
      const s = initialPlayer();
      const w = watchFrom(s);
      expect(didIt(id, s, 0, w), `${id} before`).toBe(false);
      doIt(id, s);
      expect(didIt(id, s, id === 'jet' ? 3 : 0, w), `${id} after`).toBe(true);
    }
  });

  it("doesn't take a jetpack hop for a jump, or a little hover for flying", () => {
    const s = initialPlayer();
    s.jet.equipped = true;
    Object.assign(s, { airborne: true, vy: 3 });
    expect(didIt('jump', s, 0.5, watchFrom(s))).toBe(false);
    expect(didIt('jet', s, 1, watchFrom(s))).toBe(false);
    expect(didIt('jet', s, 3, watchFrom(s))).toBe(true);
  });

  it('nudges you when something comes first', () => {
    const s = initialPlayer();
    expect(nudge('glide', s, 0, false)).toMatch(/J for the jetpack/);
    s.jet.equipped = true;
    expect(nudge('glide', s, 0, false)).toMatch(/hold Space/);
    expect(nudge('glide', s, 0, true)).toMatch(/hold Jump/);
    expect(nudge('glide', s, 5, false)).toBeNull();
    s.mode = 'ride';
    expect(nudge('throw', s, 0, false)).toMatch(/E gets you off/);
  });
});

describe("Kit's guide: where she and the ghost stand", () => {
  it('puts both ahead of you, close, and somewhere free, where you arrive', () => {
    const s = initialPlayer();
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    const k = kitSpot(s);
    expect((k.x - s.x) * fx + (k.z - s.z) * fz).toBeGreaterThan(1.5);
    expect(Math.hypot(k.x - s.x, k.z - s.z)).toBeLessThan(6);
    expect(isFree(k.x, k.z, 0.5, k.y)).toBe(true);
    // she faces you
    const toYou = Math.atan2(-(s.x - k.x), -(s.z - k.z));
    expect(Math.abs(Math.atan2(Math.sin(k.facing - toYou), Math.cos(k.facing - toYou)))).toBeLessThan(1e-6);
    for (const id of MOVES) {
      const g = ghostSpot(s, id);
      expect((g.x - s.x) * fx + (g.z - s.z) * fz, id).toBeGreaterThan(2);
      expect(Math.hypot(g.x - s.x, g.z - s.z), id).toBeLessThan(12);
      expect(g.y, id).toBeCloseTo(floorAt(g.x, g.z, s.y + 1.5).y, 5);
    }
  });

  it("runs the ghost across the view, not straight at you or away", () => {
    const s = initialPlayer();
    const g = ghostSpot(s, 'move');
    const end = demoAt('move', 2.2);
    const gx = g.x - Math.sin(g.facing) * end.u + Math.cos(g.facing) * end.v;
    const gz = g.z - Math.cos(g.facing) * end.u - Math.sin(g.facing) * end.v;
    const rx = Math.cos(s.yaw);
    const rz = -Math.sin(s.yaw);
    // from left of the view to right of it
    expect((g.x - s.x) * rx + (g.z - s.z) * rz).toBeLessThan(0);
    expect((gx - s.x) * rx + (gz - s.z) * rz).toBeGreaterThan(0);
  });
});

describe("Kit's guide: start to finish", () => {
  it('goes through every move as you do them, in well under a minute', () => {
    const s = initialPlayer();
    startGuide(s);
    expect(guide.on).toBe(true);
    let clock = 0;
    const tick = (secs: number) => {
      run(s, secs, s.mode === 'walk' && s.jet.equipped ? 3 : 0);
      clock += secs;
    };
    tick(HELLO + 0.05);
    for (const id of MOVES) {
      expect(STEPS[guide.at].id).toBe(id);
      // you watch the ghost once, then do it
      tick(DEMO_LENGTH[id] + 0.4);
      doIt(id, s);
      tick(FPS * 2);
      expect(guide.cheer, id).toBeGreaterThan(0);
      tick(CHEER);
    }
    expect(STEPS[guide.at].id).toBe('bye');
    expect(clock).toBeLessThan(35);
    // the goodbye counts as seen; it goes by itself after a while
    expect(guideSeen()).toBe(true);
    tick(BYE + 0.1);
    expect(guide.on).toBe(false);
  });

  it('offers to go on after a while stuck, and goes on', () => {
    const s = initialPlayer();
    startGuide(s);
    run(s, HELLO + 0.05);
    expect(stuck()).toBe(false);
    run(s, STUCK + 0.1);
    expect(stuck()).toBe(true);
    nextStep(s);
    expect(STEPS[guide.at].id).toBe('jump');
    expect(stuck()).toBe(false);
  });

  it('is skipped for good, but closing the campus part way brings it back', () => {
    const s = initialPlayer();
    expect(guideSeen()).toBe(false);
    startGuide(s);
    resetGuide();
    expect(guide.on).toBe(false);
    expect(guideSeen()).toBe(false);
    startGuide(s);
    endGuide();
    expect(guideSeen()).toBe(true);
    expect(localStorage.getItem(GUIDE_SEEN)).toBe('done');
  });

  it('waits while paused', () => {
    const s = initialPlayer();
    startGuide(s);
    guide.paused = true;
    run(s, HELLO + 2);
    expect(STEPS[guide.at].id).toBe('hello');
    guide.paused = false;
    run(s, HELLO + 0.1);
    expect(STEPS[guide.at].id).toBe('move');
  });

  it('brings the ghost over when you go off from where it plays', () => {
    const s = initialPlayer();
    startGuide(s);
    run(s, HELLO + 0.05);
    doIt('move', s);
    run(s, CHEER + 0.1);
    expect(STEPS[guide.at].id).toBe('jump');
    const first = { ...guide.ghost! };
    // (Go to somewhere else, say)
    s.x += 60;
    run(s, DEMO_LENGTH.jump + DEMO_REST + 0.6);
    expect(STEPS[guide.at].id).toBe('jump');
    expect(Math.hypot(guide.ghost!.x - first.x, guide.ghost!.z - first.z)).toBeGreaterThan(40);
  });

  it('brings the ghost round in front when you turn your back on it', () => {
    const s = initialPlayer();
    startGuide(s);
    run(s, HELLO + 0.05);
    doIt('move', s);
    run(s, CHEER + 0.1);
    expect(STEPS[guide.at].id).toBe('jump');
    // (Turn round where you stand)
    s.yaw += Math.PI;
    run(s, DEMO_LENGTH.jump + DEMO_REST + 0.6);
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    expect((guide.ghost!.x - s.x) * fx + (guide.ghost!.z - s.z) * fz).toBeGreaterThan(0);
  });
});
