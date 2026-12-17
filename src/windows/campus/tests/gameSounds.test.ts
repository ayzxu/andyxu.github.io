import { afterEach, describe, expect, it, vi } from 'vitest';
import '../venues';
import { HOOPS } from '../venues';
import { initialPlayer } from '../runner';
import { people, stepCrowd } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { balls, launch, makeBall, stepBalls } from '../ballPhysics';
import { endMatch, match, startMatch, stepMatch, type YouInput } from '../hoopsGame';
import { endTennis, startTennis, stepTennis, tennis, tennisKeep, type TennisYou } from '../tennisGame';
import { floorAt, PITCHES } from '../world';
import { pitchWorld } from '../pitches';
import { sfxQueue, squeakFor, type SfxKind } from '../sfx';
import { holdPlayback, playbackHolders } from '../audioSession';

/* The games' sounds: what each game makes a noise about, sneakers that
   squeak only on a real cut, and an iPhone told to play through its silent
   switch only while something wants it to. */

const DT = 1 / 60;

/** Everything heard while `run` goes, by kind */
function heard(run: (take: () => void) => void) {
  const got = new Map<SfxKind, number>();
  const take = () => {
    for (const e of sfxQueue) got.set(e.kind, (got.get(e.kind) ?? 0) + 1);
    sfxQueue.length = 0;
  };
  sfxQueue.length = 0;
  run(take);
  take();
  return got;
}

describe('basketball sounds', () => {
  it('a 2-on-2 dribbles, catches and scores out loud, and never with the plain ball bounce', () => {
    const h = HOOPS.find((o) => o.side === 1)!;
    const s = initialPlayer();
    const x = h.x + h.nx * 7.5;
    const z = h.z + h.nz * 7.5;
    Object.assign(s, { x, z, y: floorAt(x, z).y });
    people.length = 0;
    joinGames();
    startMatch(h);
    const got = heard((take) => {
      for (let t = 0; t < 240 && match.on && match.phase !== 'over'; t += DT) {
        const mine = match.holder === 'you';
        const you: YouInput = { x: s.x, y: s.y, z: s.z, vx: 0, vz: 0, facing: 0, up: 0, vy: 0, shoot: false, press: false, pass: mine, turbo: false };
        stepGames(DT, { x: s.x, z: s.z, holding: null });
        stepMatch(DT, you);
        stepBalls(DT, s.x, s.z);
        stepCrowd(DT, s, () => true);
        take();
      }
    });
    endMatch();
    expect(got.get('hoopsBounce') ?? 0).toBeGreaterThan(20);
    expect(got.get('catch') ?? 0).toBeGreaterThan(0);
    expect((got.get('swish') ?? 0) + (got.get('rim') ?? 0) + (got.get('board') ?? 0)).toBeGreaterThan(0);
    expect(got.get('cheer') ?? 0).toBeGreaterThan(0);
  });

  it('a ball off the backboard thwacks it, and one dropped on the court bounces like a basketball', () => {
    const h = HOOPS[0];
    const sx = -h.nz;
    const sz = h.nx;
    const b = makeBall('basket', h.bx + h.nx * 0.8 + sx * 0.6, h.y + 0.45, h.bz + h.nz * 0.8 + sz * 0.6, true);
    balls.push(b);
    launch(b, -h.nx * 8, 0, -h.nz * 8, null);
    const got = heard((take) => {
      for (let i = 0; i < 30; i++) {
        stepBalls(DT, b.x, b.z);
        take();
      }
    });
    expect(got.get('board') ?? 0).toBe(1);
    const d = heard((take) => {
      for (let i = 0; i < 120; i++) {
        stepBalls(DT, b.x, b.z);
        take();
      }
    });
    expect(d.get('hoopsBounce') ?? 0).toBeGreaterThan(0);
    expect(d.get('bounce') ?? 0).toBe(0);
    balls.splice(balls.indexOf(b), 1);
  });
});

describe('tennis sounds', () => {
  it('a rally pops off the rackets, pocks on the court and calls each point', () => {
    const c = PITCHES.filter((p) => p.kind === 'tennis')[1];
    people.length = 0;
    joinGames();
    const [x, z] = pitchWorld(c, -(c.len / 2 + 1), 0);
    startTennis(c, x, z);
    const me: TennisYou = { x, y: floorAt(x, z).y, z, vx: 0, vz: 0, f: false, q: false, lob: false, aimX: 0, aimY: 0 };
    const s = initialPlayer();
    const got = heard((take) => {
      for (let t = 0; t < 120 && tennis.on; t += DT) {
        if (tennis.placeYou) {
          me.x = tennis.placeYou.x;
          me.z = tennis.placeYou.z;
          tennis.placeYou = null;
        }
        // serve when it's yours: toss, then hit near the top; otherwise let
        // the soft return play
        me.f = tennis.phase === 'serve' && (!tennis.toss || tennis.toss.vh < 0.5);
        stepTennis(DT, me);
        Object.assign(s, { x: me.x, y: me.y, z: me.z });
        stepCrowd(DT, s, () => true);
        const keep = tennisKeep(me.x, me.z);
        if (keep) [me.x, me.z] = keep;
        take();
      }
    });
    endTennis();
    expect(got.get('racket') ?? 0).toBeGreaterThan(3);
    expect(got.get('tennisBounce') ?? 0).toBeGreaterThan(3);
    expect(got.get('point') ?? 0).toBeGreaterThan(0);
    // the tennis ball never makes the basketball's (or the generic) bounce
    expect(got.get('hoopsBounce') ?? 0).toBe(0);
    expect(got.get('bounce') ?? 0).toBe(0);
  });
});

describe('sneakers', () => {
  it('squeak on a hard cut or a stop from a run, not on a gentle turn or a jog', () => {
    expect(squeakFor(6, 0, -2, 4)).toBeGreaterThan(0); // cut back across
    expect(squeakFor(6, 0, 0, 0)).toBeGreaterThan(0); // stopped dead
    expect(squeakFor(6, 0, 5, 2)).toBe(0); // a gentle turn
    expect(squeakFor(6, 0, 4, 0)).toBe(0); // easing off
    expect(squeakFor(2, 0, -2, 0)).toBe(0); // only jogging
  });
});

describe('the silent switch', () => {
  afterEach(() => {
    for (const w of playbackHolders()) holdPlayback(w, false);
    vi.unstubAllGlobals();
  });

  it('plays through it while a game or a busker wants it, and lets go when neither does', () => {
    const session = { type: 'auto' };
    vi.stubGlobal('navigator', { audioSession: session });
    holdPlayback('games', true);
    expect(session.type).toBe('playback');
    holdPlayback('buskers', true);
    holdPlayback('games', false);
    expect(session.type).toBe('playback');
    holdPlayback('buskers', false);
    expect(session.type).toBe('auto');
  });

  it("leaves a type the page set itself alone, and doesn't mind a browser without it", () => {
    const session = { type: 'ambient' };
    vi.stubGlobal('navigator', { audioSession: session });
    holdPlayback('games', false);
    expect(session.type).toBe('ambient');
    vi.stubGlobal('navigator', {});
    expect(() => holdPlayback('games', true)).not.toThrow();
  });
});
