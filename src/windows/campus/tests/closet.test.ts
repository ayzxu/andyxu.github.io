/* The closet: a saved look is only taken part by part, each one a real
   choice; and someone else's hair goes on without disturbing the body. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_CLOSET, FITS, HAIRS, cleanCloset, fitsFor } from '../closet';
import { withHair, type HumanModel } from '../humans';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('a saved closet', () => {
  it('keeps real choices', () => {
    const c = cleanCloset({ fit: 'sweater', hair: 'afro', skin: '#8D5A3B', hairColour: '#c41230', top: '#123456', bottom: '#abcdef', pack: false });
    expect(c).toEqual({ fit: 'sweater', hair: 'afro', skin: '#8d5a3b', hairColour: '#c41230', top: '#123456', bottom: '#abcdef', pack: false });
  });

  it('falls back, part by part, past what is no choice', () => {
    for (const k of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'shorts', 7, null]) {
      expect(cleanCloset({ fit: k, hair: k, skin: k, top: 'red', bottom: '#12345', hairColour: 'url(x)', pack: k })).toEqual(DEFAULT_CLOSET);
    }
    expect(cleanCloset('nonsense')).toEqual(DEFAULT_CLOSET);
    expect(cleanCloset({ fit: 'nope', top: '#00ff00' })).toEqual({ ...DEFAULT_CLOSET, top: '#00ff00' });
  });

  it('is read from storage, and survives storage that is broken', async () => {
    vi.stubGlobal('localStorage', { getItem: () => '{"fit":"polo","hair":"__proto__"}', setItem: () => {} });
    expect((await import('../closet')).loadCloset()).toEqual({ ...DEFAULT_CLOSET, fit: 'polo' });
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => '{not json', setItem: () => {} });
    expect((await import('../closet')).loadCloset()).toEqual(DEFAULT_CLOSET);
  });

  it('offers every build a fit, and the default is one of them', () => {
    expect(Object.keys(fitsFor('m')).length).toBeGreaterThan(0);
    expect(Object.keys(fitsFor('f')).length).toBeGreaterThan(0);
    expect(FITS[DEFAULT_CLOSET.fit]).toBeDefined();
    // as you arrive, your hair is your own outfit's (nothing to splice)
    expect(HAIRS[DEFAULT_CLOSET.hair].model).toBe(FITS[DEFAULT_CLOSET.fit].model);
  });
});

/** A figure of a few triangles: one of skin (its top at `top`, half-width
    `wide`), `hair` of hair, one of cloth */
function figure(top: number, wide: number, hair: number): HumanModel {
  const pos: number[] = [-wide, top, -0.1, wide, top, 0.1, 0, top - 0.05, 0];
  const part: number[] = [0, 0, 0];
  for (let i = 0; i < hair; i++) {
    pos.push(-wide, top + 0.01 * i, 0, wide, top + 0.01 * i, 0, 0, top + 0.02, 0.05);
    part.push(1, 1, 1);
  }
  pos.push(0, 1, 0, 0.1, 1, 0, 0, 1.1, 0);
  part.push(2, 2, 2);
  const n = part.length;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('partId', new THREE.BufferAttribute(new Uint8Array(part), 1));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(n * 2).fill(hair), 2, true));
  g.setIndex(new THREE.BufferAttribute(Uint16Array.from({ length: n }, (_, i) => i), 1));
  g.addGroup(0, 3, 0);
  g.addGroup(3, n - 3, 1);
  return { name: 'x', sex: 'male', skeleton: {} as HumanModel['skeleton'], lods: [g] };
}

describe("someone else's hair", () => {
  it('replaces the hair, between the skin and the clothes, and sits on this head', () => {
    const body = figure(1.75, 0.07, 1);
    const donor = figure(1.6, 0.14, 3);
    const g = withHair(body, donor);
    const index = Array.from(g.index!.array);
    const part = g.getAttribute('partId').array;
    expect(index.length).toBe(3 + 9 + 3);
    expect(index.map((i) => part[i])).toEqual([0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2]);
    expect(g.groups.map((x) => [x.start, x.count, x.materialIndex])).toEqual([
      [0, 3, 0],
      [3, 12, 1],
    ]);
    // the skin and clothes are the body's own; the hair is the donor's (uv says whose)
    const uv = g.getAttribute('uv');
    expect(uv.normalized).toBe(true);
    expect(index.map((i) => uv.array[2 * i])).toEqual([1, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 3, 1, 1, 1]);
    // raised to this crown, and narrowed to this head
    const pos = g.getAttribute('position').array;
    const first = index[3];
    expect(pos[3 * first]).toBeCloseTo(-0.07, 5);
    expect(pos[3 * first + 1]).toBeCloseTo(1.75, 5);
    // the body it came from is as it was
    expect(body.lods[0].index!.count).toBe(9);
  });
});
