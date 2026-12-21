/* Nobody but the players on the ground a game you're playing has taken
   (keepOff.ts): people stood on a court when the game starts walk off it,
   at a walk, the pickup players and the one who stepped aside wait past its
   edge, walkers don't come onto it, and once the game's over everyone's
   free to go back where they were. */

import { afterEach, describe, expect, it } from 'vitest';
import '../venues';
import { initialPlayer, type PlayerState } from '../runner';
import { blank, people, populate, stepCrowd, type Person } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { joinBuskers } from '../busking';
import { joinLife, stepLife } from '../campusLife';
import { stepBalls } from '../ballPhysics';
import { endMatch, match, startMatch, stepMatch, type YouInput } from '../hoopsGame';
import { endTennis, startTennis, stepTennis, type TennisYou } from '../tennisGame';
import { endVolley, joinVolley, startVolley, stepVolley, type LawnYou } from '../volleyGame';
import { endSpike, joinSpike, startSpike, stepSpike } from '../spikeballGame';
import { leaveKick, startKick } from '../kicking';
import { HOOPS } from '../venues';
import { PITCHES, floorAt, groundAt } from '../world';
import { lawnCourts } from '../lawn';
import { pitchLocal, pitchWorld } from '../pitches';
import { claimArea, inArea, offArea, offTaken, playAreas, playersOnAreas, releaseArea, rideShown, type PlayArea } from '../keepOff';
import { restoreRandom, seedRandom } from './seeded';

const DT = 1 / 60;
afterEach(() => {
  restoreRandom();
  for (const g of GAMES) g.end();
});

describe('the ground', () => {
  const box: PlayArea = { x: 10, z: -4, ux: Math.cos(0.4), uz: Math.sin(0.4), hu: 6, hv: 3 };
  const at: [number, number] = [0, 0];

  it('a box: off it across the nearer edge, a pad past it', () => {
    const [x, z] = pitchWorld(box, 1, 2);
    expect(inArea(box, x, z)).toBe(true);
    expect(offArea(box, x, z, 0.5, at)).toBe(true);
    // out across the long side (1 m away), not the end (5 m)
    const [ex, ez] = pitchWorld(box, 1, 3.5);
    expect(at[0]).toBeCloseTo(ex, 6);
    expect(at[1]).toBeCloseTo(ez, 6);
    expect(inArea(box, at[0], at[1], 0.5)).toBe(false);
    const [fx, fz] = pitchWorld(box, 7, 0);
    expect(offArea(box, fx, fz, 0.5, at)).toBe(false);
  });

  it('a circle: straight out from the middle', () => {
    const c: PlayArea = { x: 0, z: 0, ux: 1, uz: 0, hu: 5, hv: 5, round: true };
    expect(offArea(c, 3, 0, 1, at)).toBe(true);
    expect(at).toEqual([6, 0]);
    expect(offArea(c, 0, 0, 1, at)).toBe(true);
    expect(Math.hypot(at[0], at[1])).toBeCloseTo(6, 6);
    expect(offArea(c, 0, 7, 1, at)).toBe(false);
  });

  it('two side by side: off both, and given back', () => {
    claimArea('a', { x: 0, z: 0, ux: 1, uz: 0, hu: 4, hv: 4 }, () => []);
    claimArea('b', { x: 9.5, z: 0, ux: 1, uz: 0, hu: 4, hv: 4 }, () => []);
    // (off one onto the other: on off that too, the other way)
    expect(offTaken(5.4, 0.5, 0.3, at)).toBe(true);
    for (const a of playAreas()) expect(inArea(a, at[0], at[1], 0.29)).toBe(false);
    releaseArea('a');
    releaseArea('b');
    expect(playAreas()).toEqual([]);
    expect(offTaken(5.4, 0.5, 0.3, at)).toBe(false);
  });
});

/* --- The games -------------------------------------------------------------------------------- */

type Game = {
  name: string;
  /** where you start from, and the start; then each frame, and the end */
  from: () => [number, number];
  start: (s: PlayerState) => void;
  step: (s: PlayerState) => void;
  end: () => void;
};

const lawnYou = (s: PlayerState): LawnYou => ({ x: s.x, y: groundAt(s.x, s.z), z: s.z, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 });

const hoop = HOOPS[0];
const tennisCourt = PITCHES.find((p) => p.kind === 'tennis')!;
const field = PITCHES.find((p) => p.kind === 'football')!;
const GAMES: Game[] = [
  {
    name: 'basketball',
    from: () => [hoop.x + hoop.nx * 7.5, hoop.z + hoop.nz * 7.5],
    start: () => startMatch(hoop),
    step: (s) => {
      const you: YouInput = { x: s.x, y: s.y, z: s.z, vx: 0, vz: 0, facing: 0, up: 0, vy: 0, shoot: false, press: false, pass: match.holder === 'you', turbo: false };
      stepMatch(DT, you);
    },
    end: endMatch,
  },
  {
    name: 'tennis',
    from: () => pitchWorld(tennisCourt, -tennisCourt.len / 2 - 1, 0),
    start: (s) => startTennis(tennisCourt, s.x, s.z),
    step: (s) => {
      const me: TennisYou = { x: s.x, y: s.y, z: s.z, vx: 0, vz: 0, f: false, q: false, aimX: 0, aimY: 0 };
      stepTennis(DT, me);
    },
    end: endTennis,
  },
  {
    name: 'volleyball',
    from: () => {
      const c = lawnCourts().volley!;
      return pitchWorld(c, -c.hu - 1, 0);
    },
    start: (s) => startVolley(s.x, s.z),
    step: (s) => stepVolley(DT, lawnYou(s)),
    end: endVolley,
  },
  {
    name: 'spikeball',
    from: () => {
      const c = lawnCourts().spike!;
      return [c.x + 3, c.z];
    },
    start: (s) => startSpike(s.x, s.z),
    step: (s) => stepSpike(DT, lawnYou(s)),
    end: endSpike,
  },
  {
    name: 'field goals',
    from: () => pitchWorld(field, field.len / 2 - 20, 0),
    start: (s) => {
      startKick(s.x, s.z, Math.atan2(-field.ux, -field.uz));
    },
    step: () => {},
    end: leaveKick,
  },
];

/** Plant people standing about on the ground the game will take: in the
    middle of it, near each corner, and halfway along a side */
function plant(a: PlayArea): Person[] {
  const spots: [number, number][] = a.round
    ? [
        [0.5, 0.2],
        [a.hu * 0.6, 0],
        [-a.hu * 0.5, a.hu * 0.4],
      ]
    : [
        [0.3, 0.2],
        [a.hu * 0.8, a.hv * 0.7],
        [-a.hu * 0.8, -a.hv * 0.7],
        [a.hu * 0.1, a.hv * 0.85],
      ];
  return spots.map(([u, v]) => {
    const [x, z] = pitchWorld(a, u, v);
    const w = blank('stand');
    w.home = [x, z, 0];
    w.x = w.rx = x;
    w.z = w.rz = z;
    w.y = floorAt(x, z).y;
    people.push(w);
    return w;
  });
}

describe('nobody but the players on the ground a game has taken', () => {
  for (const game of GAMES) {
    it(`${game.name}: anyone on it walks off, nobody else comes on, and they go back after`, () => {
      seedRandom(11);
      const s = initialPlayer();
      const [x0, z0] = game.from();
      Object.assign(s, { x: x0, z: z0, y: floorAt(x0, z0).y });
      populate(160, x0, z0);
      joinGames();
      joinBuskers();
      joinVolley();
      joinSpike();
      joinLife();
      game.start(s);
      const areas = playAreas();
      expect(areas.length, 'the game takes its ground').toBe(1);
      const a = areas[0];
      const planted = plant(a);
      const homes = planted.map((w) => [w.home[0], w.home[1]]);
      // (as far as the furthest in has to walk, at a walk, and a beat)
      const grace = (a.round ? a.hu : Math.min(a.hu, a.hv)) / 2.4 + 1.5;
      const playing = new Set<Person>();
      const last = new Map<Person, [number, number]>();
      let worstStep = 0;
      let on: string[] = [];
      for (let t = 0; t < grace + 25; t += DT) {
        stepGames(DT, { x: s.x, z: s.z, holding: null });
        game.step(s);
        stepLife(DT, s);
        stepBalls(DT, s.x, s.z);
        stepCrowd(DT, s, () => true);
        playersOnAreas(playing);
        for (const w of planted) {
          const p = last.get(w);
          if (p) worstStep = Math.max(worstStep, Math.hypot(w.x - p[0], w.z - p[1]));
          last.set(w, [w.x, w.z]);
        }
        if (t < grace) continue;
        for (const w of people) {
          if (playing.has(w)) continue;
          // (a hair: two people shoved apart at the edge)
          if (inArea(a, w.x, w.z, 0.2)) {
            const [u, v] = pitchLocal(a, w.x, w.z);
            on.push(`${w.kind}${w.play ? ' (a player)' : ''}${planted.includes(w) ? ' (planted)' : ''} at ${t.toFixed(1)} s, ${u.toFixed(1)}, ${v.toFixed(1)} of ${a.hu.toFixed(1)}, ${a.hv.toFixed(1)}`);
          }
        }
        on = on.slice(0, 5);
      }
      expect(on, 'nobody else on the ground').toEqual([]);
      // walked off, not shoved or snapped there
      expect(worstStep, 'a walk').toBeLessThan(2.6 * DT * 1.5);
      game.end();
      expect(playAreas()).toEqual([]);
      for (let t = 0; t < 40; t += DT) {
        stepGames(DT, { x: s.x, z: s.z, holding: null });
        stepLife(DT, s);
        stepCrowd(DT, s, () => true);
      }
      // and back to where they were stood once it's over (in each other's way: close)
      planted.forEach((w, i) => expect(Math.hypot(w.x - homes[i][0], w.z - homes[i][1]), `${game.name}: back home`).toBeLessThan(1));
    }, 60000);
  }
});

describe('your ride, left where a game is played', () => {
  it('is not stood in the middle of it: put away while the game has the ground, back when it ends', () => {
    const area: PlayArea = { x: 100, z: 50, ux: 1, uz: 0, hu: 14, hv: 8 };
    // nothing playing: drawn wherever it is
    expect(rideShown(false, true, 100, 50)).toBe(true);
    claimArea('test', area, () => []);
    // parked on the court (or within a wheel of its edge): put away
    expect(rideShown(false, true, 100, 50)).toBe(false);
    expect(rideShown(false, true, 114.5, 50)).toBe(false);
    // parked clear of it: left alone
    expect(rideShown(false, true, 116, 50)).toBe(true);
    expect(rideShown(false, true, 100, 60)).toBe(true);
    // ridden, it's always drawn
    expect(rideShown(false, false, 100, 50)).toBe(true);
    releaseArea('test');
    expect(rideShown(false, true, 100, 50)).toBe(true);
    // and never in the way of a sprint
    expect(rideShown(true, false, 0, 0)).toBe(false);
  });
});
