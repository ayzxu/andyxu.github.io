import { describe, expect, it } from 'vitest';
import { Ripples } from '../ripples';
import { WAVE, beachLine, offBeach, surfAt, surferAt } from '../surf';

const all = () => true;
const settle = (r: Ripples, s: number) => {
  for (let t = 0; t < s; t += 1 / 60) r.step(1 / 60);
};

describe('ripples', () => {
  it('go out from a splash in a ring, at the speed they travel, and die away', () => {
    const r = new Ripples(160, 0.4);
    r.follow(0, 0, all);
    r.poke(0, 0, 0.8, 0.5);
    expect(r.at(0, 0)).toBeLessThan(-0.3);
    settle(r, 4);
    // (the first of the ring's as far out as it's had time for, the shorter ones behind it, and the same all round)
    const reach = (ux: number, uz: number) => {
      let far = 0;
      for (let d = 0; d < 28; d += 0.2) if (Math.abs(r.at(ux * d, uz * d)) > 0.002) far = d;
      return far;
    };
    const highest = (ux: number, uz: number) => {
      let best = 0;
      for (let d = 0; d < 28; d += 0.2) best = Math.max(best, Math.abs(r.at(ux * d, uz * d)));
      return best;
    };
    expect(reach(1, 0)).toBeGreaterThan(8);
    expect(reach(1, 0)).toBeLessThan(13);
    expect(Math.abs(reach(0.7071, 0.7071) - reach(1, 0))).toBeLessThan(1.5);
    expect(highest(1, 0)).toBeGreaterThan(0.004);
    settle(r, 25);
    expect(highest(1, 0)).toBeLessThan(0.004);
  });

  it('come back off a bank, and never onto the land', () => {
    const r = new Ripples(120, 0.4);
    r.follow(0, 0, (x) => x < 6);
    r.poke(0, 0, 0.8, 0.5);
    settle(r, 1.5);
    const before = Math.abs(r.at(3, 0));
    let back = 0;
    for (let t = 0; t < 2.4; t += 1 / 60) {
      r.step(1 / 60);
      back = Math.max(back, Math.abs(r.at(3, 0)));
      expect(r.at(7.4, 0)).toBe(0);
    }
    expect(back).toBeGreaterThan(before * 0.5);
  });

  it('makes no water and loses none as a hull goes through it', () => {
    const r = new Ripples(160, 0.4);
    r.follow(0, 0, all);
    let least = 0;
    let most = 0;
    for (let i = 0; i < 90; i++) {
      r.float({ x: -8 + i * 0.12, z: 0, ux: 1, uz: 0, long: 1.6, wide: 0.5, deep: 0.25 });
      r.step(1 / 60);
      least = Math.min(least, r.at(-8 + i * 0.12 - 2.4, 0));
      most = Math.max(most, r.at(-8 + i * 0.12 + 2, 0));
    }
    // (it's pushed up before the bow and drawn down behind the stern, and as much of it as there was)
    expect(most).toBeGreaterThan(0.01);
    expect(least).toBeLessThan(-0.01);
    expect(Math.abs(r.volume())).toBeLessThan(1);
    // out of the water, it's all back where it was
    r.step(1 / 60);
    r.step(1 / 60);
    expect(Math.abs(r.volume())).toBeLessThan(0.3);
  });

  it('stays where it is in the world as the grid follows you', () => {
    const r = new Ripples(100, 0.5);
    r.follow(1000, -2000, all);
    r.poke(1004, -2003, 1, 0.4, 0.8);
    settle(r, 0.3);
    const was = [r.at(1004, -2003), r.at(1005, -2002)];
    r.follow(1007.3, -1998.2, all);
    expect(r.at(1004, -2003)).toBeCloseTo(was[0], 5);
    expect(r.at(1005, -2002)).toBeCloseTo(was[1], 5);
    // and gone a long way off, it starts clean
    r.follow(5000, 0, all);
    expect(r.volume()).toBe(0);
  });

  it('never blows up, however hard it is hit', () => {
    const r = new Ripples(96, 0.4);
    r.follow(0, 0, all);
    for (let i = 0; i < 400; i++) {
      r.poke(Math.sin(i) * 6, Math.cos(i * 1.7) * 6, 1.2, i % 2 ? 0.9 : -0.9, 1);
      r.float({ x: Math.sin(i * 0.3) * 8, z: 0, ux: 0, uz: 1, long: 3, wide: 1, deep: 0.8 });
      r.step(1 / 30);
    }
    for (const v of r.data) expect(Number.isFinite(v)).toBe(true);
    let top = 0;
    for (let i = 0; i < r.data.length; i += 4) top = Math.max(top, Math.abs(r.data[i]));
    expect(top).toBeLessThanOrEqual(1.1);
  });
});

describe('the surf at Ocean Beach', () => {
  const at = (off: number, z: number, t: number) => surfAt(beachLine(z) - off / 0.9948, z, t);

  it('comes in off the ocean, rears up and breaks, and is gone by the sand', () => {
    expect(offBeach(beachLine(2000) - 50, 2000)).toBeCloseTo(49.7, 0);
    const highest = (off: number) => {
      let h = 0;
      for (let t = 0; t < 120; t += 0.25) h = Math.max(h, at(off, 2000, t).y);
      return h;
    };
    expect(highest(400)).toBe(0);
    expect(highest(260)).toBeLessThan(1.3);
    expect(highest(120)).toBeGreaterThan(1.3);
    expect(highest(120)).toBeLessThan(3.1);
    expect(highest(12)).toBeLessThan(0.8);
    // nowhere else along the coast
    for (const z of [-1500, 6000]) for (let t = 0; t < 40; t++) expect(at(100, z, t).y).toBe(0);
  });

  it('moves shoreward at the speed it should', () => {
    const crest = (t: number, near: number) => {
      let [best, where] = [-1, 0];
      for (let off = near - 25; off < near + 25; off += 0.25) if (at(off, 1500, t).y > best) [best, where] = [at(off, 1500, t).y, off];
      return where;
    };
    const start = crest(10, 150);
    const later = crest(13, start - 3 * WAVE.speed);
    expect((start - later) / 3).toBeCloseTo(WAVE.speed, 0);
  });

  it('leaves an open face beside the white water, all the way along to ride', () => {
    // somewhere along each wave it's broken and somewhere near it isn't, at the same moment
    let both = 0;
    for (let t = 0; t < 60; t += 3) {
      let [broken, clean] = [false, false];
      for (let z = 1500; z < 1800; z += 5)
        for (let off = 40; off < 160; off += 4) {
          const s = at(off, z, t);
          if (s.height > 0.9 && Math.abs(s.ahead) < 3) {
            if (s.broken > 0.8) broken = true;
            if (s.broken < 0.1) clean = true;
          }
        }
      if (broken && clean) both++;
    }
    expect(both).toBeGreaterThan(10);
  });

  it('has no crease where one wave gives way to the next', () => {
    for (let z = 900; z < 1200; z += 11)
      for (let off = 40; off < 300; off += 0.25) {
        const [a, b] = [at(off, z, 21), at(off + 0.25, z, 21)];
        if (Math.abs(a.ahead) > 31) expect(Math.abs(a.y - b.y)).toBeLessThan(0.004);
      }
  });

  it('is ridden: whoever is out there goes along the open face, and is never put anywhere at once', () => {
    let [rode, clean, total] = [0, 0, 0];
    for (const i of [0, 1, 2, 3]) {
      let was = surferAt(i, 1500 + i * 60, 20);
      for (let t = 20; t < 140; t += 0.05) {
        const s = surferAt(i, 1500 + i * 60, t);
        expect(Math.hypot(s.x - was.x, s.z - was.z), `${i} at ${t.toFixed(2)}`).toBeLessThan(1.5);
        was = s;
        total++;
        if (s.doing !== 'ride') continue;
        rode++;
        const w = surfAt(s.x, s.z, t);
        // on the front of it, and it's not broken where they are
        if (w.ahead > 0.5 && w.ahead < 3.5 && w.broken < 0.5) clean++;
      }
    }
    expect(rode / total).toBeGreaterThan(0.12);
    expect(clean / rode).toBeGreaterThan(0.85);
  });

  it('is smooth: no steps in it anywhere to fall off', () => {
    for (let z = 900; z < 1100; z += 7)
      for (let off = 2; off < 300; off += 0.5) expect(Math.abs(at(off + 0.1, z, 7.3).y - at(off, z, 7.3).y)).toBeLessThan(0.17);
  });
});
