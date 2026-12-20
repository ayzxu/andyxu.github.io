import { describe, expect, it } from 'vitest';
import '../venues';
import { initialPlayer } from '../runner';
import { people, stepCrowd } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { balls, stepBalls } from '../ballPhysics';
import { courtNear, endMatch, inBounds, match, startMatch, stepMatch, TARGET, type YouInput } from '../hoopsGame';
import { HOOPS } from '../venues';
import { floorAt } from '../world';
import { arena, flightAt } from '../arena';

const DT = 1 / 60;

/** play a game with you stood at the top of the key, passing it straight on
    and never shooting: the four of them have to finish it */
function play(seconds: number) {
  const h = HOOPS.find((o) => o.side === 1)!;
  const s = initialPlayer();
  const x = h.x + h.nx * 7.5;
  const z = h.z + h.nz * 7.5;
  Object.assign(s, { x, z, y: floorAt(x, z).y });
  people.length = 0;
  joinGames();
  startMatch(h);
  const log: string[] = [];
  let last = '';
  let passes = 0;
  for (let t = 0; t < seconds && match.on && match.phase !== 'over'; t += DT) {
    const mine = match.holder === 'you';
    const you: YouInput = { x: s.x, y: s.y, z: s.z, vx: 0, vz: 0, facing: 0, up: 0, vy: 0, shoot: false, press: false, pass: mine, turbo: false };
    if (mine) passes++;
    stepGames(DT, { x: s.x, z: s.z, holding: null });
    stepMatch(DT, you);
    stepBalls(DT, s.x, s.z);
    stepCrowd(DT, s, () => true);
    for (const v of [match.ball!.x, match.ball!.y, match.ball!.z]) expect(Number.isFinite(v)).toBe(true);
    const b = match.banner?.text ?? '';
    if (b !== last) log.push(`${t.toFixed(1)} ${b} ${match.score.us}-${match.score.them}`);
    last = b;
  }
  return { log, passes, h };
}

describe('2-on-2', () => {
  it('finds the court you are by', () => {
    const h = HOOPS.find((o) => o.side === 1)!;
    expect(courtNear(h.x + h.nx * 4, h.z + h.nz * 4)?.court).toBe(h.court);
    expect(courtNear(h.x + 500, h.z + 500)).toBeNull();
  });

  it('plays a game through to the end', () => {
    const { log, passes, h } = play(900);
    expect(log.length).toBeGreaterThan(4);
    expect(match.phase).toBe('over');
    expect(Math.max(match.score.us, match.score.them)).toBeGreaterThanOrEqual(TARGET);
    expect(passes).toBeGreaterThan(0);
    expect(inBounds(h.x + h.nx * 3, h.z + h.nz * 3)).toBe(true);
    const n = people.length;
    const ballsBefore = balls.length;
    endMatch();
    expect(people.length).toBe(n - 3);
    expect(balls.length).toBe(ballsBefore - 1);
  });

  it('F alone is a jumper; turbo and F near the rim is a dunk, and an open one goes down', () => {
    for (let k = 0; k < 5; k++) {
      const h = HOOPS.find((o) => o.side === 1)!;
      people.length = 0;
      joinGames();
      startMatch(h);
      const s = initialPlayer();
      // skip to you with the ball, 4.5 m out: you go and get it when it's loose
      for (let t = 0; t < 120 && !(match.holder === 'you' && match.phase === 'live'); t += DT) {
        const b = match.ball!;
        const loose = !b.held && match.phase === 'live';
        const x = loose ? b.x : h.x + h.nx * 4.5;
        const z = loose ? b.z : h.z + h.nz * 4.5;
        Object.assign(s, { x, z, y: floorAt(x, z).y });
        stepMatch(DT, { x, y: s.y, z, vx: 0, vy: 0, vz: 0, facing: 0, up: 0, shoot: false, press: false, pass: false, turbo: false });
        stepBalls(DT, x, z);
        stepCrowd(DT, s, () => true);
      }
      // and back out to 4.5 m with it
      Object.assign(s, { x: h.x + h.nx * 4.5, z: h.z + h.nz * 4.5 });
      s.y = floorAt(s.x, s.z).y;
      match.clear = false;
      expect(match.holder).toBe('you');
      // (had it a moment: past the beat just after getting it when it won't go)
      match.held = 1;
      match.sinceDef = Infinity;
      // keep them away from the rim (no swats in this one)
      for (const w of match.opp) {
        w.home[0] += 30;
        w.x += 30;
      }
      const base = { x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, facing: 0, up: 0, shoot: true, press: true, pass: false, turbo: true };
      stepMatch(DT, { ...base, turbo: false });
      expect(arena.flight).toBeNull();
      expect(match.jumper).not.toBeNull();
      match.jumper = null;
      // Shift and F is a jumper too now: the dunk has its own key
      stepMatch(DT, base);
      expect(arena.flight).toBeNull();
      expect(match.jumper).not.toBeNull();
      match.jumper = null;
      stepMatch(DT, { ...base, shoot: false, press: false, dunk: true, dunkPress: true });
      expect(arena.flight).not.toBeNull();
      const before = match.score.us;
      for (let t = 0; t < 3 && match.phase === 'live'; t += DT) {
        const f = arena.flight;
        let at = { x: s.x, y: s.y, z: s.z };
        if (f) {
          f.t += DT;
          const [x, y, z] = flightAt(f, f.t);
          at = { x, y, z };
          if (f.t >= f.T) arena.flight = null;
        }
        stepMatch(DT, { ...base, ...at, press: false, up: at.y - floorAt(at.x, at.z).y });
        stepBalls(DT, at.x, at.z);
      }
      expect(match.score.us).toBe(before + 2);
      endMatch();
    }
  });

  it('standing off the court doesn\'t send the ball out and back for ever', () => {
    const h = HOOPS.find((o) => o.side === 1)!;
    people.length = 0;
    joinGames();
    startMatch(h);
    const s = initialPlayer();
    // well off the side of the court, doing nothing at all
    const x = h.x + h.nx * 6 - h.nz * 14;
    const z = h.z + h.nz * 6 + h.nx * 14;
    Object.assign(s, { x, z, y: floorAt(x, z).y });
    let outs = 0;
    let last = '';
    for (let t = 0; t < 60; t += DT) {
      stepMatch(DT, { x, y: s.y, z, vx: 0, vy: 0, vz: 0, facing: 0, up: 0, shoot: false, press: false, pass: false, turbo: false });
      stepBalls(DT, x, z);
      stepCrowd(DT, s, () => true);
      const text = match.banner?.text ?? '';
      if (text !== last && text.startsWith('Out')) outs++;
      last = text;
    }
    expect(outs).toBeLessThan(3);
    // and handed the ball out there, it's yours till you bring it in
    endMatch();
  });
});

