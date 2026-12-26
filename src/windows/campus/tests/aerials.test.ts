/* Which one it is, by which way you're holding (brawl.ts aerial, third), and keeping somebody up there with you. */
import { afterEach, describe, expect, it } from 'vitest';
import { askBlow, brawl } from '../brawl';
import type { Blow } from '../brawlPose';
import { Act } from '../crowdSim';
import type { PlayerState } from '../runner';
import { groundAt } from '../world';
import { DT, clearRing, frame, ring, stand } from './fightRing';

afterEach(clearRing);

const on = (s: PlayerState, t: number) => {
  for (let i = 0; i < Math.round(t / DT); i++) frame(s);
};
/** Somebody `d` m in front (or behind), who won't be hitting back; you, up off the ground */
function aloft(d = 1.3, seed = 7) {
  const { s, them } = ring(seed);
  stand(s, them[0], d);
  s.jump = true;
  on(s, 0.17);
  expect(s.airborne).toBe(true);
  return { s, w: them[0] };
}
const thrown = (s: PlayerState, ...keys: string[]): Blow => {
  s.keys.clear();
  keys.forEach((k) => s.keys.add(k));
  askBlow();
  on(s, DT);
  return brawl.blow;
};

describe('in the air', () => {
  it('goes by which way you’re holding, the way it does in Smash', () => {
    for (const [keys, blow] of [
      [[], 'nair'],
      [['KeyW'], 'fair'],
      [['ArrowUp'], 'fair'],
      [['KeyS'], 'bair'],
      [['Space'], 'uair'],
      [['KeyD'], 'fair'],
    ] as const) {
      const { s } = aloft();
      expect(thrown(s, ...keys), keys.join('+') || 'nothing').toBe(blow);
      clearRing();
    }
    // (and by the stick)
    for (const [y, blow] of [[-1, 'fair'], [1, 'bair'], [0, 'nair']] as const) {
      const { s } = aloft();
      s.joy.y = y;
      expect(thrown(s)).toBe(blow);
      clearRing();
    }
  });

  it('a back air’s out behind you, and you never turn round for it; a forward one leaves them be', () => {
    const { s, w } = aloft(-1.3);
    const facing = s.facing;
    expect(thrown(s, 'KeyS')).toBe('bair');
    let most = 0;
    for (let i = 0; i < 30; i++) {
      frame(s);
      most = Math.max(most, Math.abs(Math.atan2(Math.sin(s.facing - facing), Math.cos(s.facing - facing))));
    }
    expect(most).toBeLessThan(0.3);
    expect(w.react).toBe(Act.Knocked);
    // (away from you, behind)
    on(s, 0.5);
    const back = Math.sin(facing) * (w.x - s.x) + Math.cos(facing) * (w.z - s.z);
    expect(back).toBeGreaterThan(3);
    clearRing();

    const f = aloft(-1.3);
    thrown(f.s, 'KeyW');
    on(f.s, 0.5);
    // (they may well wave, or step back out of the way)
    expect(brawl.count).toBe(0);
    expect(f.w.limp).toBeNull();
  });

  it('an up air sends them up, and a stomp down; onto somebody under you it’s a stomp without asking', () => {
    const { s, w } = aloft(1.1);
    thrown(s, 'Space');
    let top = 0;
    for (let i = 0; i < 70; i++) {
      frame(s);
      top = Math.max(top, w.hop);
    }
    expect(top).toBeGreaterThan(2);
    clearRing();

    const { s: t, them } = ring(7);
    stand(t, them[0], 0.2);
    Object.assign(t, { y: groundAt(t.x, t.z) + 2.1, airborne: true, vy: 0 });
    expect(thrown(t)).toBe('dair');
    let up = 0;
    for (let i = 0; i < 30; i++) {
      frame(t);
      up = Math.max(up, t.vy);
    }
    expect(them[0].react).not.toBe(Act.None);
    // (and up off them)
    expect(up).toBeGreaterThan(3);
  });
});

describe('the third', () => {
  it('is the kick; or round and round at them, or down round their ankles, by which way you’re holding', () => {
    for (const [key, blow, hits] of [[null, 'kick', 1], ['KeyW', 'whirl', 3], ['KeyS', 'sweep', 1]] as const) {
      const { s, them } = ring(7);
      askBlow();
      on(s, 0.2);
      askBlow();
      on(s, 0.35);
      if (key) s.keys.add(key);
      askBlow();
      let n = 0;
      let was = brawl.count;
      for (let i = 0; i < 80; i++) {
        frame(s);
        if (brawl.on && brawl.blow === blow && brawl.count > was) n++;
        was = brawl.count;
      }
      expect(brawl.blow, String(key)).toBe(blow);
      expect(n, blow).toBe(hits);
      expect([Act.Knocked, Act.Down, Act.GetUp] as number[], blow).toContain(them[0].react);
      clearRing();
    }
  });

  it('the hurricane kick leaves the ground, goes at them, and comes down', () => {
    const { s } = ring(7);
    const [x, z] = [s.x, s.z];
    brawl.step = 2;
    brawl.since = 0;
    s.keys.add('KeyW');
    askBlow();
    let top = 0;
    for (let i = 0; i < 100; i++) {
      frame(s);
      top = Math.max(top, s.y - groundAt(s.x, s.z));
    }
    expect(top).toBeGreaterThan(0.25);
    expect(top).toBeLessThan(1.4);
    expect(s.airborne).toBe(false);
    expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThan(0.8);
  });
});

describe('taking them up with you', () => {
  it('Jump, just after a punch has landed: up the both of you go. Otherwise it’s only a jump', () => {
    const { s, them } = ring(7);
    askBlow();
    on(s, 0.22);
    expect(brawl.landed).toBe(1);
    s.jump = true;
    let you = 0;
    let they = 0;
    let rose = false;
    for (let i = 0; i < 60; i++) {
      frame(s);
      rose ||= brawl.blow === 'rise';
      you = Math.max(you, s.y - groundAt(s.x, s.z));
      they = Math.max(they, them[0].hop);
    }
    expect(rose).toBe(true);
    expect(you).toBeGreaterThan(1.8);
    expect(they).toBeGreaterThan(2);
    clearRing();

    // (one that didn't land is nothing to go up with)
    const { s: t, them: far } = ring(7);
    stand(t, far[0], 8);
    askBlow();
    on(t, 0.22);
    t.jump = true;
    on(t, 0.1);
    expect(brawl.blow).toBe('jab');
    expect(t.airborne).toBe(true);
  });

  it('and then one after another up there: a good few of them, and down in the end, however much you’d like more', () => {
    for (const keys of [[], ['KeyW'], ['Space']]) {
      const { s } = ring(7);
      askBlow();
      on(s, 0.22);
      s.jump = true;
      on(s, 0.45);
      keys.forEach((k) => s.keys.add(k));
      let best = 0;
      let top = 0;
      let t = 0;
      for (; t < 12 && s.airborne; t += DT) {
        if (Math.round(t / DT) % 9 === 0) askBlow();
        frame(s);
        best = Math.max(best, brawl.count);
        top = Math.max(top, s.y - groundAt(s.x, s.z));
      }
      expect(best, keys.join() || 'nothing held').toBeGreaterThanOrEqual(keys[0] === 'KeyW' ? 3 : 5);
      console.log(`a juggle, ${keys.join() || 'nothing held'}: ${best} in ${t.toFixed(1)} s, up to ${top.toFixed(1)} m`);
      expect(best).toBeLessThan(30);
      expect(t).toBeLessThan(8);
      expect(top).toBeLessThan(14);
      expect(brawl.called).not.toBe('');
      clearRing();
    }
  });

  it('nobody stays up by swinging at nothing', () => {
    const { s, them } = ring(7);
    stand(s, them[0], 30);
    s.jump = true;
    on(s, 0.1);
    let t = 0.1;
    let top = 0;
    for (; t < 6 && s.airborne; t += DT) {
      if (Math.round(t / DT) % 5 === 0) askBlow();
      frame(s);
      top = Math.max(top, s.y - groundAt(s.x, s.z));
    }
    expect(t).toBeLessThan(1.8);
    expect(top).toBeLessThan(2);
  });

  it('counts them, and starts again once it’s all gone quiet', () => {
    const { s } = ring(7);
    askBlow();
    on(s, 0.2);
    askBlow();
    on(s, 0.4);
    expect(brawl.count).toBe(2);
    on(s, 2);
    expect(brawl.count).toBe(0);
  });
});
