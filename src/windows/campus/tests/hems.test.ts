import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { beneath, hangOver, tuckIn } from '../humans';

const R = 0.085;
const HIGH = 0.4;

/** A bare length of limb, open at both ends (skin, part 0), and a scrap of
    something else after it (hair: the second group) */
function limb() {
  const tube = new THREE.CylinderGeometry(R, R, HIGH, 12, 4, true).translate(0, HIGH / 2, 0);
  const n = tube.getAttribute('position').count;
  const pos = [...tube.getAttribute('position').array, 0, 1, 0, 0.1, 1, 0, 0, 1.1, 0];
  const nrm = [...tube.getAttribute('normal').array, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('partId', new THREE.BufferAttribute(new Uint8Array(n + 3).fill(1, n), 1));
  const skin = [...tube.index!.array];
  g.setIndex([...skin, n, n + 1, n + 2]);
  g.addGroup(0, skin.length, 0);
  g.addGroup(skin.length, 3, 1);
  return { g, n: n + 3, skin: skin.length };
}

const heights = (g: THREE.BufferGeometry, from: number) => {
  const p = g.getAttribute('position');
  return Array.from({ length: p.count - from }, (_, i) => p.getY(from + i));
};

describe('skin under a hem', () => {
  it('goes on past each end of a limb, narrowing as it goes', () => {
    const { g, n } = limb();
    const out = tuckIn(g, 1);
    const p = out.getAttribute('position');
    expect(p.count).toBeGreaterThan(n);
    const ys = heights(out, n);
    expect(Math.min(...ys)).toBeLessThan(-0.08);
    expect(Math.max(...ys)).toBeGreaterThan(HIGH + 0.08);
    for (let i = n; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getZ(i));
      expect(r).toBeLessThan(R);
      expect(r).toBeGreaterThan(0.01);
    }
  });

  it('leaves whatever is over the line alone (a mouth, a neck)', () => {
    const { g, n } = limb();
    const ys = heights(tuckIn(g, HIGH / 2), n);
    expect(ys.length).toBeGreaterThan(0);
    expect(Math.max(...ys)).toBeLessThan(0);
  });

  it('faces outwards, and leaves the two groups whole', () => {
    const { g, n, skin } = limb();
    const out = tuckIn(g, 1);
    const p = out.getAttribute('position');
    const index = out.index!.array;
    expect(out.groups.length).toBe(2);
    expect(out.groups[0].start).toBe(0);
    expect(out.groups[0].count).toBeGreaterThan(skin);
    expect(out.groups[1].start).toBe(out.groups[0].count);
    expect(out.groups[1].count).toBe(3);
    expect(out.groups[1].start + out.groups[1].count).toBe(index.length);
    for (const name of Object.keys(out.attributes)) expect(out.getAttribute(name).count, name).toBe(p.count);
    // the scrap at the end is still the one it was
    expect([...index.slice(-3)].map((i) => p.getY(i)).every((y) => y >= 1)).toBe(true);
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    for (let t = 0; t < out.groups[0].count; t += 3) {
      v.forEach((q, k) => q.fromBufferAttribute(p, index[t + k]));
      if (index[t] < n && index[t + 1] < n && index[t + 2] < n) continue;
      const face = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));
      const mid = v[0].clone().add(v[1]).add(v[2]).setY(0);
      expect(face.dot(mid)).toBeGreaterThan(0);
    }
  });
});

/** Tubes one inside another (or not quite), each a part: [part, radius, from, to] */
function dressed(tubes: [part: number, r: number, from: number, to: number][]) {
  const pos: number[] = [];
  const nrm: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  const g = new THREE.BufferGeometry();
  const groups: [number, number][] = [];
  for (const [id, r, from, to] of tubes) {
    const tube = new THREE.CylinderGeometry(r, r, to - from, 24, Math.round((to - from) / 0.02), true).translate(0, (from + to) / 2, 0);
    const base = part.length;
    pos.push(...tube.getAttribute('position').array);
    nrm.push(...tube.getAttribute('normal').array);
    for (let i = 0; i < tube.getAttribute('position').count; i++) part.push(id);
    groups.push([index.length, tube.index!.count]);
    index.push(...Array.from(tube.index!.array, (i) => i + base));
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('partId', new THREE.BufferAttribute(new Uint8Array(part), 1));
  g.setIndex(index);
  // the skin first, then the clothes, as humans.ts has them
  const skin = tubes.filter(([id]) => id === 0).length ? groups[0][1] : 0;
  if (skin) g.addGroup(0, skin, 0);
  g.addGroup(skin, index.length - skin, 1);
  return g;
}

/** How far out from the middle the corners of a part are, at least and at most, over a height */
function reach(g: THREE.BufferGeometry, part: number, over = -1, under = 9) {
  const p = g.getAttribute('position');
  const id = g.getAttribute('partId');
  const r: number[] = [];
  for (let i = 0; i < p.count; i++) if (id.getX(i) === part && p.getY(i) > over && p.getY(i) < under) r.push(Math.hypot(p.getX(i), p.getZ(i)));
  return [Math.min(...r), Math.max(...r)];
}

describe('a top over trousers', () => {
  it('is let out to hang outside them where they come through it, and only there', () => {
    // the trousers, to 1 m, a centimetre bigger than the top down to 0.9 m
    const g = hangOver(dressed([[3, 0.16, 0.5, 1], [2, 0.15, 0.9, 1.4]]));
    expect(reach(g, 2, 0, 0.99)[0]).toBeGreaterThan(0.164);
    expect(reach(g, 2, 1.03)).toEqual([expect.closeTo(0.15, 5), expect.closeTo(0.15, 5)]);
  });

  it('leaves out what of the trousers is well up inside it, and draws the rest', () => {
    const g = hangOver(dressed([[3, 0.14, 0.5, 1.1], [2, 0.15, 0.9, 1.4]]));
    const p = g.getAttribute('position');
    const id = g.getAttribute('partId');
    const ys = Array.from(g.index!.array).filter((i) => id.getX(i) === 3).map((i) => p.getY(i));
    expect(Math.max(...ys)).toBeGreaterThan(0.93);
    expect(Math.max(...ys)).toBeLessThan(1);
    expect(Math.min(...ys)).toBeCloseTo(0.5, 5);
    expect(g.groups.reduce((n, q) => n + q.count, 0)).toBe(g.index!.count);
  });
});

describe('skin under a top', () => {
  it('is kept inside it, and left alone out in the open', () => {
    const g = beneath(dressed([[0, 0.155, 0.9, 1.4], [2, 0.15, 1.1, 1.38]]), 1.45);
    expect(reach(g, 0, 1.12, 1.37)[1]).toBeLessThan(0.145);
    expect(reach(g, 0, 0, 1.09)[0]).toBeCloseTo(0.155, 5);
  });
});
