import { beforeEach, describe, expect, it } from 'vitest';
import { Act, blank, bumpPeople, knockPerson, people, resetCollisionSounds, tickCollisionSounds, voiceOf, yellFor, YELL_AGAIN, YELL_GAP, type Person } from '../crowdSim';
import { sfxQueue, YELLS, type SfxEvent } from '../sfx';

/* Running into people out loud: a squish and a yell, as hard as you hit
   them, never a pile-up of either however many you plough through, and
   nobody yelling twice in a row. */

function standing(x: number, z: number): Person {
  const w = blank('stand');
  Object.assign(w, { x, z, y: 0, far: 0 });
  people.push(w);
  return w;
}

const heard = (kind: SfxEvent['kind']) => sfxQueue.filter((e) => e.kind === kind);

/** Upright and unhurt again, as if they'd got over it */
const recover = (w: Person) => {
  Object.assign(w, { react: Act.None, reactT: 0, fall: 0, vx: 0, vz: 0, vy: 0, hop: 0 });
};

beforeEach(() => {
  people.length = 0;
  sfxQueue.length = 0;
  resetCollisionSounds();
});

describe('running into people', () => {
  it('jogging into someone squishes and they yell, with their own voice, instead of the old thump', () => {
    const w = standing(0.3, 0);
    expect(bumpPeople(0, 0, 0.3, 0, 5, 0, false)).toBe(1);
    expect(heard('squish')).toHaveLength(1);
    const [y] = heard('yell');
    expect(y).toBeDefined();
    expect(['hey', 'whoa', 'ow']).toContain(y.word);
    expect(y.voice).toBeCloseTo(voiceOf(w));
    expect(heard('bump')).toHaveLength(0);
    expect(heard('knock')).toHaveLength(0);
  });

  it('the faster you hit them the louder the squish, and someone sent flying screams', () => {
    standing(0.3, 0);
    bumpPeople(0, 0, 0.3, 0, 4, 0, false);
    const soft = heard('squish')[0].power;
    people.length = 0;
    sfxQueue.length = 0;
    tickCollisionSounds(5);
    standing(0.3, 0);
    bumpPeople(0, 0, 0.3, 0, 14, 0, true);
    const hard = heard('squish')[0].power;
    expect(hard).toBeGreaterThan(soft * 2);
    expect(['aah', 'whoa']).toContain(heard('yell')[0].word);
  });

  it('ploughing through a crowd in one go makes one squish and one yell, not a pile of them', () => {
    for (let i = 0; i < 8; i++) standing(Math.cos(i) * 0.4, Math.sin(i) * 0.4);
    expect(bumpPeople(0, 0, 0.6, 0, 12, 0, true)).toBe(8);
    expect(heard('squish')).toHaveLength(1);
    expect(heard('yell')).toHaveLength(1);
  });

  it('a run through a crowd over a second gives a few yells, spaced out', () => {
    for (let i = 0; i < 20; i++) standing(i * 0.5, 0);
    const at: number[] = [];
    let t = 0;
    for (let f = 0; f < 60; f++, t += 1 / 60) {
      tickCollisionSounds(1 / 60);
      const before = heard('yell').length;
      bumpPeople(f * (10 / 60), 0, 0.35, 0, 10, 0, true);
      if (heard('yell').length > before) at.push(t);
    }
    expect(at.length).toBeGreaterThan(1);
    expect(at.length).toBeLessThanOrEqual(Math.ceil(1 / YELL_GAP) + 1);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(YELL_GAP - 1e-9);
    // but every hit is still felt: a squish for each moment you hit someone
    expect(heard('squish').length).toBeGreaterThan(at.length);
  });

  it('nobody yells twice in a row: bump the same person again straight away and they only squish', () => {
    const w = standing(0.3, 0);
    bumpPeople(0, 0, 0.3, 0, 5, 0, false);
    recover(w);
    tickCollisionSounds(YELL_GAP + 0.05);
    bumpPeople(0, 0, 0.3, 0, 5, 0, false);
    expect(heard('squish')).toHaveLength(2);
    expect(heard('yell')).toHaveLength(1);
    recover(w);
    tickCollisionSounds(YELL_AGAIN);
    bumpPeople(0, 0, 0.3, 0, 5, 0, false);
    expect(heard('yell')).toHaveLength(2);
  });

  it('everyone has a voice of their own, and the yells vary', () => {
    const a = standing(0, 0);
    const b = standing(5, 0);
    a.seed = 0.1;
    b.seed = 0.9;
    expect(voiceOf(a)).toBe(voiceOf(a));
    expect(Math.abs(voiceOf(a) - voiceOf(b))).toBeGreaterThan(60);
    for (const p of [a, b]) {
      expect(voiceOf(p)).toBeGreaterThan(100);
      expect(voiceOf(p)).toBeLessThan(320);
    }
    const words = new Set<string>();
    for (let r = 0; r < 1; r += 0.05) {
      words.add(yellFor(false, r));
      words.add(yellFor(true, r));
    }
    expect([...words].sort()).toEqual([...YELLS].sort());
  });

  it('other knocks (a car into a walker, a shove in a game) keep their own sounds', () => {
    const w = standing(0, 0);
    knockPerson(w, 8, 0, true);
    expect(heard('knock')).toHaveLength(1);
    expect(heard('squish')).toHaveLength(0);
    expect(heard('yell')).toHaveLength(0);
  });
});
