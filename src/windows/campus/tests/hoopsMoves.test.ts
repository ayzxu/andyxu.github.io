import { afterEach, describe, expect, it, vi } from 'vitest';
import '../venues';
import { initialPlayer } from '../runner';
import { Act, people, stepCrowd } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { stepBalls } from '../ballPhysics';
import { endMatch, match, startMatch, stepMatch, type YouInput } from '../hoopsGame';
import { HOOPS } from '../venues';
import { floorAt } from '../world';
import { arena, LOB_RELEASE, PASS_RELEASE } from '../arena';

const DT = 1 / 60;

/** A game on, played till the ball's yours and live, you stood at the top of the key */
function yours() {
  const h = HOOPS.find((o) => o.side === 1)!;
  const s = initialPlayer();
  const x = h.x + h.nx * 7.5;
  const z = h.z + h.nz * 7.5;
  Object.assign(s, { x, z, y: floorAt(x, z).y });
  people.length = 0;
  joinGames();
  startMatch(h);
  const base: YouInput = { x: s.x, y: s.y, z: s.z, vx: 0, vz: 0, facing: 0, up: 0, vy: 0, shoot: false, press: false, pass: false, turbo: false };
  const step = (you: Partial<YouInput> = {}) => {
    stepGames(DT, { x: s.x, z: s.z, holding: null });
    stepMatch(DT, { ...base, ...you });
    stepBalls(DT, s.x, s.z);
    stepCrowd(DT, s, () => true);
  };
  for (let i = 0; i < 60 * 240 && !(match.phase === 'live' && match.holder === 'you'); i++) step({ skip: i % 30 === 0 });
  expect(match.holder).toBe('you');
  return { step, base };
}

afterEach(() => {
  vi.restoreAllMocks();
  endMatch();
});

describe('2-on-2: your pass', () => {
  it('is wound up, carried out in your hands, and let go at the end of the push', () => {
    const { step } = yours();
    step({ pass: true });
    // not gone yet: still yours, the pose begun, turned to them
    expect(match.holder).toBe('you');
    expect(match.passing).not.toBeNull();
    expect(match.flight).toBeNull();
    expect(['pass', 'lob']).toContain(arena.pose);
    expect(arena.face).not.toBeNull();
    const oop = match.passing!.oop;
    let n = 1;
    while (match.holder === 'you' && n++ < 60) step();
    expect(match.flight?.kind).toBe('pass');
    expect(match.passing).toBeNull();
    const t = (n - 1) * DT;
    const release = oop ? LOB_RELEASE : PASS_RELEASE;
    expect(t).toBeGreaterThanOrEqual(release - DT);
    expect(t).toBeLessThan(release + 3 * DT);
    // (the pose runs on through the follow-through)
    expect(['pass', 'lob']).toContain(arena.pose);
  });

  it('is off if the ball is knocked out of your hands first', () => {
    const { step } = yours();
    step({ pass: true });
    match.ball!.held = null;
    step();
    expect(match.passing).toBeNull();
  });
});

describe('2-on-2: ankle breakers', () => {
  /** you with the ball, one of theirs right on you */
  function guarded() {
    const g = yours();
    const foe = match.opp[0];
    const other = match.opp[1];
    foe.react = Act.None;
    /** each frame: `foe` this far off you, the other one well away */
    const put = (d: number) => {
      Object.assign(foe, { x: g.base.x + d, z: g.base.z, vx: 0, vz: 0 });
      Object.assign(other, { x: g.base.x - 6, z: g.base.z, vx: 0, vz: 0 });
    };
    put(1.9);
    return { ...g, foe, other, put };
  }

  it('a spin move right on a defender puts them on the floor, and gives you turbo', () => {
    const { step, foe, put } = guarded();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    match.turbo = 0.2;
    // round once, on the move
    for (let i = 0; i < 14 && foe.react === Act.None; i++) {
      put(1.9);
      step({ facing: i * 0.5, vx: 4 });
    }
    expect(foe.react).toBe(Act.Knocked);
    expect(match.ankleCool).toBeGreaterThan(3);
    expect(match.turbo).toBeGreaterThan(0.4);
    expect(['Ankles!', 'Broke their ankles', 'Put them on skates', 'Sat them down']).toContain(match.banner?.text);
  });

  it('does nothing to a defender who is not close, nor twice in a row', () => {
    const { step, foe, other, put, base } = guarded();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    for (let i = 0; i < 14; i++) {
      put(6);
      step({ facing: i * 0.5, vx: 4 });
    }
    expect(match.ankleCool).toBeLessThanOrEqual(0);
    expect(foe.react).toBe(Act.None);
    // right on you, it gets them; and then not again straight after
    for (let i = 0; i < 14 && match.ankleCool <= 0; i++) {
      put(1.9);
      step({ facing: 7 + i * 0.5, vx: 4 });
    }
    expect(match.ankleCool).toBeGreaterThan(3);
    for (let i = 0; i < 14; i++) {
      Object.assign(other, { x: base.x - 1.9, z: base.z, vx: 0, vz: 0, react: Act.None });
      step({ facing: 14 + i * 0.5, vx: 4 });
    }
    expect(other.react).toBe(Act.None);
  });

  it('a single slow cut mostly does not', () => {
    const { step, foe, put } = guarded();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // (straight for a couple of seconds first: one cut, not the second of two)
    for (let i = 0; i < 160; i++) {
      put(1.9);
      step({ facing: i < 130 ? 0 : 1.4, vx: 4 });
    }
    expect(foe.react).toBe(Act.None);
  });
});
