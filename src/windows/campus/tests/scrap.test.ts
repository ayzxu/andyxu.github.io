/* People hitting back (scrap.ts): some do, it's a fight you can lose and can win, and it's over when it's over. */
import { afterEach, describe, expect, it } from 'vitest';
import { BLOWS, askBlow, brawl } from '../brawl';
import { Act, people, type Person } from '../crowdSim';
import { GUARD } from '../brawlPose';
import { J } from '../fightBody';
import { limb, type Pose } from '../crowdPose';
import { MOST, covers, scrapPose, setOnIt } from '../scrap';
import { fighting, scraps } from '../scrapList';
import { DT, bout, clearRing, frame, ring } from './fightRing';

afterEach(clearRing);

/** One of them, riled, whatever the dice say */
function riled(seed = 3) {
  for (let k = seed; ; k++) {
    const { s, them } = ring(k);
    askBlow();
    for (let i = 0; i < 40; i++) frame(s);
    if (them[0].scrap?.angry) return { s, w: them[0] };
    clearRing();
  }
}
const pose = (): Pose => ({ legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 });
const legs = { hx: 0.09, hy: 0.935, hz: 0, thigh: 0.44, shin: 0.43 };

describe('hitting back', () => {
  it('some do and some don’t', () => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { s, them } = ring(seed);
      askBlow();
      for (let i = 0; i < 45; i++) frame(s);
      expect(them[0].scrap).toBeTruthy();
      if (them[0].scrap!.angry) {
        n++;
        expect(them[0].react).toBe(Act.Fight);
      }
      clearRing();
    }
    expect(n).toBeGreaterThan(14);
    expect(n).toBeLessThan(34);
  });

  it('stood there, you’re hit, and before long you’re on your back; hitting back, you’re hit a good deal less, and it ends', () => {
    const all = (how: 'stands' | 'fights') => {
      const sum = { n: 0, hits: 0, downs: 0, over: 0, atOnce: 0 };
      for (let seed = 1; seed <= 24; seed++) {
        const b = bout(seed, how);
        if (!b.fought) continue;
        expect(b.fought).toBeLessThanOrEqual(3);
        sum.n++;
        sum.hits += b.hits;
        sum.downs += b.downs;
        sum.over += +b.over;
        sum.atOnce = Math.max(sum.atOnce, b.atOnce);
      }
      return { ...sum, hits: sum.hits / sum.n, downs: sum.downs / sum.n, over: sum.over / sum.n };
    };
    const [stood, fought] = [all('stands'), all('fights')];
    console.log(`a fight: stood there, hit ${stood.hits.toFixed(1)} times and down ${stood.downs.toFixed(1)}; fighting back, ${fought.hits.toFixed(1)} and ${fought.downs.toFixed(1)}`);
    expect(stood.downs).toBeGreaterThan(0.8);
    expect(stood.hits).toBeGreaterThan(4);
    expect(fought.hits).toBeGreaterThan(0.6);
    expect(fought.hits).toBeLessThan(stood.hits * 0.5);
    expect(fought.downs).toBeLessThan(1);
    expect(fought.over).toBeGreaterThan(0.9);
    // (they take it in turns)
    expect(stood.atOnce).toBe(1);
  }, 30000);

  it('they show you it’s coming, and it only lands if you’re still there', () => {
    for (const leave of [false, true]) {
      const { s, w } = riled();
      let warned = 0;
      let hit = false;
      for (let i = 0; i < 60 * 8 && !hit; i++) {
        const sc = w.scrap;
        if (!sc?.angry) break;
        if (sc.mode === 'throw' && sc.wind > 0) warned += DT;
        // (a good pace back out of it, the moment it's on its way)
        if (leave && sc.mode === 'throw') {
          s.x -= ((w.x - s.x) / w.far) * 5 * DT;
          s.z -= ((w.z - s.z) / w.far) * 5 * DT;
        }
        frame(s);
        hit = brawl.hurt.t < 0.1;
      }
      expect(warned).toBeGreaterThan(0.25);
      expect(hit).toBe(!leave);
      clearRing();
    }
  });

  it('a punch won’t stop one that’s already on its way: you both land one. A kick will', () => {
    for (const kick of [false, true]) {
      const { s, w } = riled();
      const sc = w.scrap!;
      // (right in front of you, with one coming)
      const near = () => {
        w.ox += s.x - Math.sin(s.yaw) * 1 - w.x;
        w.oz += s.z - Math.cos(s.yaw) * 1 - w.z;
        w.x = w.rx + w.ox;
        w.z = w.rz + w.oz;
      };
      for (let i = 0; i < 60; i++) {
        sc.wait = 5;
        frame(s);
      }
      near();
      Object.assign(sc, { mode: 'throw', combo: ['cross'], i: 0, bt: 0, wind: 0.19, landed: false, cover: 0 });
      expect(setOnIt(w)).toBe(true);
      brawl.hits.length = 0;
      brawl.hurt.t = 9;
      brawl.step = kick ? 2 : 0;
      brawl.since = 0;
      askBlow();
      let hurt = false;
      for (let i = 0; i < 36; i++) {
        frame(s);
        hurt ||= brawl.hurt.t < 0.1;
      }
      expect(brawl.blow).toBe(kick ? 'kick' : 'jab');
      expect(brawl.hits.some((h) => !h.dull)).toBe(true);
      expect(hurt).toBe(!kick);
      expect(w.react === Act.Knocked).toBe(kick);
      clearRing();
    }
  });

  it('take some on their arms, and never one from somebody who isn’t up for it', () => {
    const { w } = riled();
    let n = 0;
    for (let k = 0; k < 400; k++) {
      Object.assign(w.scrap!, { cover: 0, mode: 'square' });
      brawl.blow = 'jab';
      if (covers(w)) n++;
    }
    expect(n / 400).toBeGreaterThan(0.25);
    expect(n / 400).toBeLessThan(0.5);
    w.scrap!.angry = false;
    expect(covers(w)).toBe(false);
  });

  it('let it go if you’re off, or get onto something', () => {
    for (const how of ['far', 'busy'] as const) {
      const { s, w } = riled();
      if (how === 'far') s.x += 40;
      let t = 0;
      for (; t < 12 && fighting(); t += DT) frame(s, how === 'far');
      expect(fighting()).toBe(0);
      expect(t).toBeLessThan(how === 'far' ? 0.5 : 4);
      // (and nothing's left of it, nor of where it took them: they walk back)
      const [hx, hz] = w.home;
      for (t = 0; t < 14; t += DT) frame(s, false);
      expect(scraps.length).toBe(0);
      expect(w.scrap).toBe(null);
      expect(Math.hypot(w.x - hx, w.z - hz)).toBeLessThan(1);
      clearRing();
    }
  });

  it('never more of them at it than there’s room for, and never anybody sat down or in a game', () => {
    const { s, them } = ring(2, 4);
    const sat: Person = Object.assign(people[people.length - 1], { kind: 'sit' });
    for (let i = 0; i < 60 * 15; i++) {
      if (i % 13 === 0 && !s.thrown) askBlow();
      frame(s);
      expect(fighting()).toBeLessThanOrEqual(MOST);
    }
    expect(them).toContain(sat);
    expect(sat.scrap ?? null).toBe(null);
    for (const w of people) for (const v of [w.x, w.y, w.z, w.ox, w.oz, w.yaw]) expect(Number.isFinite(v)).toBe(true);
  });

  it('move like a body does: no joint of theirs jumps, whatever they’re in the middle of', () => {
    const { s, w } = riled();
    const last: Float64Array[] = [];
    let worst = 0;
    const o = pose();
    let blows = 0;
    for (let i = 0; i < 60 * 9 && w.scrap?.angry; i++) {
      frame(s);
      Object.assign(o, pose());
      if (!w.scrap) break;
      scrapPose(w, o, DT, 1, legs);
      if (w.scrap.left < 1) {
        last.length = 0;
        continue;
      }
      if (w.scrap.mode === 'throw' && w.scrap.wind <= 0) blows++;
      const at = Float64Array.from([o.legL.rx, o.legL.bend, o.legR.rx, o.legR.bend, o.armL.rx, o.armL.bend, o.armR.rx, o.armR.bend, o.nod, o.turn, o.twist!, o.bend!, o.lift]);
      last.push(at);
      if (last.length > 3) last.shift();
      if (last.length === 3) at.forEach((v, k) => (worst = Math.max(worst, Math.abs(v - 2 * last[1][k] + last[0][k]))));
    }
    expect(blows).toBeGreaterThan(20);
    expect(worst).toBeLessThan(0.4);
    expect(GUARD.j[J.Low]).toBeGreaterThan(0);
    expect(BLOWS.jab.hit[0]).toBeLessThan(0.1);
  });
});
