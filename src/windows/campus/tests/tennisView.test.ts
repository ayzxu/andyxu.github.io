import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../venues';
import { initialPlayer } from '../runner';
import { people, stepCrowd } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { PITCHES } from '../world';
import { pitchLocal, pitchWorld } from '../pitches';
import { courtBox, endTennis, startTennis, stepTennis, tennis, tennisToWorld, type TennisYou } from '../tennisGame';
import { arena } from '../arena';
import { restoreRandom, seedRandom, seedsFor } from './seeded';

const DT = 1 / 60;
/* A bot plays points on three courts, running up and back and across, while
   the test looks through the game's camera on a wide screen and a phone
   held upright: your feet, the ball as it reaches you and them must be in
   the frame; and clear of a phone's title bar, across the top of it. */
describe('the tennis camera', () => {
  afterEach(() => {
    restoreRandom();
    arena.covered = 0;
  });
  // (the bot's presses, and the game's own play, run on Math.random: seeded, so a run is the same
  // every time; TENNIS_VIEW=n [TENNIS_VIEW_BASE=first] tries n seeds)
  for (const seed of seedsFor('TENNIS_VIEW', [1])) {
    it(`keeps you, the ball by you and them in the frame, wide or tall (seed ${seed})`, () => {
      seedRandom(seed);
      for (const [aspect, covered] of [[1.6, 0], [0.46, 0], [1.9, 0.12]]) {
        const stats = {
          mark: 0,
          marks: 0,
          sides: 0,
          frames: 0,
          feet: 0,
          head: 0,
          nearBall: 0,
          nearBallIn: 0,
          opp: 0,
        };
        for (const ci of [0, 1, 4]) {
          const c = PITCHES.filter((p) => p.kind === 'tennis')[ci];
          const s = initialPlayer();
          const [x0, z0] = pitchWorld(c, -c.len / 2 - 1, 0);
          Object.assign(s, { x: x0, z: z0, y: 45.55 });
          people.length = 0;
          joinGames();
          (arena as unknown as { aspect: number }).aspect = aspect;
          arena.covered = covered;
          startTennis(c, x0, z0);
          let you = { x: x0, z: z0 };
          const cam = new THREE.PerspectiveCamera(50, aspect, 0.1, 1000);
          const v = new THREE.Vector3();
          const inView = (x: number, y: number, z: number) => {
            v.set(x, y, z).project(cam);
            return Math.abs(v.x) <= 1 && v.y >= -1 && v.y <= 1 - 2 * covered && v.z < 1 && v.z > -1;
          };
          let wander = 0;
          let first = true;
          let shot: typeof tennis.flight = null;
          let shown = 0;
          const look = new THREE.Vector3();
          for (let t = 0; t < 240 && tennis.on && tennis.phase !== 'over'; t += DT) {
            if (tennis.placeYou) {
              if (Math.hypot(tennis.placeYou.x - you.x, tennis.placeYou.z - you.z) > 1.5) arena.cut = true;
              you = { ...tennis.placeYou };
              tennis.placeYou = null;
            }
            const b = tennis.ball!;
            const end = pitchLocal(c, x0, z0)[0] < 0 ? 1 : -1;
            const [yu0, yv0] = pitchLocal(c, you.x, you.z);
            const yu = yu0 * end,
              yv = yv0 * end;
            const [bu0, bv0] = pitchLocal(c, b.x, b.z);
            const bu = bu0 * end,
              bv = bv0 * end;
            const f = tennis.flight;
            let press = false;
            let wu = yu,
              wv = yv;
            wander += DT;
            if (tennis.phase === 'rally' && f && f.by === 'them' && tennis.landing) {
              wu = Math.min(-2, tennis.landing.u - 2.5 - Math.sin(wander) * 2);
              wv = bv - 0.5;
              if (Math.abs(bu - yu) < 6 && !tennis.pending && Math.random() < 0.2) press = true;
            } else if (tennis.phase === 'rally') {
              wu = -11.9 - 1 + Math.sin(wander * 0.7) * 3;
              wv = Math.sin(wander * 1.3) * 4;
            }
            const du = Math.max(-7 * DT, Math.min(7 * DT, wu - yu));
            const dvv = Math.max(-7 * DT, Math.min(7 * DT, wv - yv));
            const [nx, nz] = pitchWorld(c, (yu + du) * end, (yv + dvv) * end);
            you = { x: nx, z: nz };
            if (tennis.phase === 'serve' && tennis.server === 'you' && Math.random() < 0.05) press = true;
            const me: TennisYou = {
              x: you.x,
              y: 45.68,
              z: you.z,
              vx: 0,
              vz: 0,
              f: press,
              q: false,
              aimX: Math.random() * 2 - 1,
              aimY: 0,
            };
            Object.assign(s, { x: you.x, z: you.z });
            stepGames(DT, { x: you.x, z: you.z, holding: null });
            stepTennis(DT, me);
            stepCrowd(DT, s, () => true);
            // eased there as CampusScene.tsx eases it (arenaCamera, and the fov)
            const a = arena.cam;
            if (first || arena.cut) {
              arena.cut = false;
              cam.position.set(a.x, a.y, a.z);
              look.set(a.lx, a.ly, a.lz);
              cam.fov = a.fov;
              first = false;
            }
            cam.position.lerp(new THREE.Vector3(a.x, a.y, a.z), Math.min(1, DT * 4.5));
            look.lerp(new THREE.Vector3(a.lx, a.ly, a.lz), Math.min(1, DT * 6));
            cam.fov += (a.fov - cam.fov) * Math.min(1, DT * (a.fov > cam.fov ? 12 : 4));
            cam.aspect = aspect;
            cam.updateProjectionMatrix();
            cam.lookAt(look);
            cam.updateMatrixWorld();
            stats.frames++;
            if (inView(you.x, 45.68, you.z)) stats.feet++;
            // where their shot will land: on screen a good while (0.3 s) before it does
            if (f && f.by === 'them' && f.bounces === 0 && tennis.landing && tennis.phase === 'rally' && !f.serve) {
              if (f !== shot) {
                shot = f;
                shown = 0;
                stats.marks++;
              }
              const [lx, lz] = tennisToWorld(tennis.landing.u, tennis.landing.v);
              if (inView(lx, 45.68, lz) && ++shown === 18) stats.mark++;
            }
            // the doubles sidelines where they meet the net, both sides
            if ([-1, 1].every((k) => inView(...(([x, z]) => [x, 45.68, z] as const)(pitchWorld(c, 0, k * 5.485 * end))))) stats.sides++;
            if (inView(you.x, 45.68 + 1.8, you.z)) stats.head++;
            const w = tennis.opp!;
            if (inView(w.x, w.y, w.z) && inView(w.x, w.y + 1.8, w.z)) stats.opp++;
            if (f && f.by === 'them' && tennis.phase === 'rally' && Math.hypot(b.x - you.x, b.z - you.z) < 4) {
              stats.nearBall++;
              if (inView(b.x, b.y, b.z) && inView(b.x, 45.68, b.z)) stats.nearBallIn++;
            }
          }
          endTennis();
        }
        if (process.env.TENNIS_PROBE)
          console.log(
            `PROBE aspect ${aspect}: feet ${(stats.feet / stats.frames).toFixed(3)} head ${(stats.head / stats.frames).toFixed(3)} opp ${(stats.opp / stats.frames).toFixed(3)} near ${(stats.nearBallIn / stats.nearBall).toFixed(3)} mark ${(stats.mark / stats.marks).toFixed(3)} sides ${(stats.sides / stats.frames).toFixed(3)}`,
          );
        // (the old camera: your feet in 33% of frames, the ball by you in 84%.
        // Upright, you and the ball by you come first: them, the landing spot
        // and the far sideline can slip out at the edges when you're far out wide)
        const tall = aspect < 1;
        expect(stats.feet / stats.frames).toBeGreaterThan(0.95);
        expect(stats.head / stats.frames).toBeGreaterThan(0.95);
        expect(stats.nearBall).toBeGreaterThan(300);
        expect(stats.nearBallIn / stats.nearBall).toBeGreaterThan(tall ? 0.9 : 0.93);
        expect(stats.opp / stats.frames).toBeGreaterThan(tall ? 0.85 : 0.97);
        expect(stats.mark / Math.max(1, stats.marks)).toBeGreaterThan(tall ? 0.75 : 0.95);
        if (!tall) expect(stats.sides / stats.frames).toBeGreaterThan(0.97);
      }
      // a few seconds of simulation: slower machines need room
    }, 60_000);
  }

  it('still shows you backed up against the fence, in either corner', () => {
    const c = PITCHES.filter((p) => p.kind === 'tennis')[1];
    people.length = 0;
    joinGames();
    for (const aspect of [1.6, 0.46]) {
      (arena as unknown as { aspect: number }).aspect = aspect;
      const [x0, z0] = pitchWorld(c, -c.len / 2 - 1, 0);
      startTennis(c, x0, z0);
      const { box } = courtBox(c, 1);
      for (const v of [box.v0 + 0.3, 0, box.v1 - 0.3]) {
        const [x, z] = pitchWorld(c, box.u0 + 0.3, v);
        for (let k = 0; k < 30; k++) stepTennis(DT, { x, y: 45.68, z, vx: 0, vz: 0, f: false, q: false, aimX: 0, aimY: 0 });
        const a = arena.cam;
        const cam = new THREE.PerspectiveCamera(a.fov, aspect, 0.1, 1000);
        cam.position.set(a.x, a.y, a.z);
        cam.lookAt(a.lx, a.ly, a.lz);
        cam.updateMatrixWorld();
        const p = new THREE.Vector3(x, 45.68, z).project(cam);
        expect(Math.abs(p.x)).toBeLessThan(1);
        expect(Math.abs(p.y)).toBeLessThan(1);
        expect(p.z).toBeLessThan(1);
        // over the fence's top, and no more than a metre and a half past it
        expect(a.y - 45.68).toBeGreaterThan(box.high + 1);
        const [cu] = pitchLocal(c, a.x, a.z);
        expect(cu).toBeGreaterThan(box.u0 - 1.6);
      }
      endTennis();
    }
  });
});
