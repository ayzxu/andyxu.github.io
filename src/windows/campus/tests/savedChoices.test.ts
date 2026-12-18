/* Saved and shared choices: a link's or localStorage's value is only taken
   if it's one of the choices itself, never a name every object has
   (constructor, __proto__, toString), which would be kept and then break
   the campus on every later open. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSharedView } from '../photo';

const PROTO = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];

/** a localStorage holding one saved value */
function storageWith(key: string, value: string) {
  const m = new Map<string, string>([[key, value]]);
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('a shared view', () => {
  it('takes a real time and look', () => {
    const v = readSharedView(new URLSearchParams('at=0,0,0,0,0&time=night&look=mono'));
    expect(v?.time).toBe('night');
    expect(v?.look).toBe('mono');
  });

  it("leaves out a time or a look that's only an object's own name", () => {
    for (const k of PROTO) {
      const v = readSharedView(new URLSearchParams(`at=0,0,0,0,0&time=${k}&look=${k}`));
      expect(v).not.toBeNull();
      expect(v?.time).toBeUndefined();
      expect(v?.look).toBeUndefined();
    }
  });
});

describe('saved graphics', () => {
  it('fall back past a saved time, quality or season that is no choice', async () => {
    for (const k of PROTO) {
      vi.resetModules();
      vi.stubGlobal('localStorage', storageWith('andyos-campus-v1', JSON.stringify({ time: k, quality: k, season: k })));
      const g = await import('../graphics');
      const saved = g.getCampusGraphics();
      expect(Object.keys(g.TIME_LABEL)).toContain(saved.time);
      expect(Object.keys(g.QUALITY)).toContain(saved.quality);
      expect(Object.keys(g.SEASON_LABEL)).toContain(saved.season);
    }
  });
});

describe('the saved garage', () => {
  it('falls back past a body, wheels or paint that is no choice', async () => {
    for (const k of PROTO) {
      vi.resetModules();
      vi.stubGlobal('localStorage', storageWith('andyos-campus-garage-v1', JSON.stringify({ body: k, wheels: k, paint: k })));
      const { loadGarage, DEFAULT_GARAGE } = await import('../vehicle');
      expect(loadGarage()).toEqual(DEFAULT_GARAGE);
    }
  });
});
