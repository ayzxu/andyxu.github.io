/* Somebody who can play tennis, at the keys: sees where it's going a moment late, runs there,
   winds one up if there's time, and puts it where they aren't more often or less. For asking how
   hard it is. */
import { people, stepCrowd } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { initialPlayer } from '../runner';
import { pitchLocal, pitchWorld } from '../pitches';
import { arena } from '../arena';
import { endTennis, startTennis, stepTennis, tennis, tossQuality, type TennisYou } from '../tennisGame';
import { floorAt, PITCHES } from '../world';
import { mulberry, restoreRandom, seedRandom } from './seeded';
import type { Player } from './hoopsPlayer';

const DT = 1 / 60;

/** Your match to its end: the games, and the points */
/** how each point ended, over all of them */
export const ends: Record<string, number> = {};
export function playTennis(seed: number, who: Player, secs = 1500): { us: number; them: number; pts: [number, number]; t: number } {
  const c = PITCHES.find((p) => p.kind === 'tennis')!;
  seedRandom(seed);
  const r = mulberry(seed + 5);
  const off = () => (r() + r() - 1) * who.timing;
  const s = initialPlayer();
  const [x0, z0] = pitchWorld(c, -c.len / 2 - 1, 0);
  people.length = 0;
  joinGames();
  startTennis(c, x0, z0);
  const y = floorAt(x0, z0).y;
  const you = { x: x0, z: z0, vx: 0, vz: 0 };
  // (your end's the −u one, so the pitch's own frame does)
  const L = 23.77 / 2;
  let seen: string | null = null;
  let shotT = 0;
  let wait = 0;
  let go: [number, number] | null = null;
  let aim: [number, number] = [0, 0];
  let late = 0;
  let asked = false;
  let last = '';
  let told = false;
  const pts: [number, number] = [0, 0];
  let t = 0;
  let tossWait = 0.6;
  for (; t < secs && tennis.on && tennis.phase !== 'over'; t += DT) {
    if (tennis.placeYou) {
      Object.assign(you, { ...tennis.placeYou, vx: 0, vz: 0 });
      tennis.placeYou = null;
    }
    const [yu, yv] = pitchLocal(c, you.x, you.z);
    const f = tennis.flight;
    let hit = false;
    let slice = false;
    let lob = false;
    let want: [number, number] = [yu, yv];
    let aimX = 0;
    let aimY = 0;
    const [ou, ov] = pitchLocal(c, tennis.opp!.x, tennis.opp!.z);
    if (tennis.phase === 'serve') {
      if (tennis.server === 'you') {
        if (!tennis.toss) {
          if ((tossWait -= DT) < 0) {
            hit = true;
            tossWait = 0.6;
            late = off();
            asked = false;
            aim = [(r() < 0.5 ? -1 : 1) * who.sense, 0.3];
          }
        } else if (!asked && tennis.toss.t > 0 && tennis.toss.vh < 1.2 + late * 9 && tossQuality(tennis.toss) > 0.3) {
          hit = true;
          asked = true;
        }
        [aimX, aimY] = aim;
      }
    } else if (tennis.phase === 'rally' && f) {
      if (f.by === 'them') {
        if (seen !== tennis.lastShot || tennis.t < shotT || f !== last_) {
          seen = tennis.lastShot;
          last_ = f;
          wait = who.react;
          go = null;
          asked = false;
          late = off();
        }
        shotT = tennis.t;
        wait -= DT;
        if (wait <= 0) {
          // where it'll be at about waist height, after its bounce
          const g = { ...f };
          let when = 0;
          go = null;
          for (let k = 0; k < 200; k++) {
            g.vh += (g.bounces ? -9.81 - g.spin * 2.2 : -9.81 - g.spin * 5.5) * DT;
            g.u += g.vu * DT;
            g.v += g.vv * DT;
            g.h += g.vh * DT;
            when += DT;
            if (g.h <= 0.05 && g.vh < 0) {
              g.h = 0.05;
              g.vh *= -0.7;
              g.vu *= 0.85;
              g.vv *= 0.85;
              if (++g.bounces > 1) break;
            }
            // (the first place it can be met with a little time in hand, no further back than the fence lets you)
            if (g.bounces === 1 && g.h > 0.4 && g.h < 1.7 && g.u < -1 && g.u > -L - 4.4) {
              const at: [number, number] = [g.u - 0.35, g.v - 0.55];
              go = at;
              if (Math.hypot(at[0] - yu, at[1] - yv) / 7 < when - 0.12 && (g.h < 1.25 || g.vh < 1)) break;
            }
          }
          if (go) {
            want = go;
            const far = Math.hypot(go[0] - yu, go[1] - yv);
            if (!asked && far < 0.9 && when < 0.9 + late * 3) {
              asked = true;
              const right = r() < who.sense;
              aim = right ? [-Math.sign(ov || 1) * 0.85, r() < 0.7 ? 0.6 : -0.2] : [r() * 2 - 1, r() * 1.6 - 0.8];
              if (right && ou > L + 2 && r() < 0.35) [slice, aim[1]] = [true, -1];
              else if (right && ou < 6) lob = true;
              else if (r() < 0.15) slice = true;
              else {
                hit = true;
                // (wound right up, with the meter full: the big one)
                if (tennis.power.you >= 1 && right) slice = true;
              }
            } else if (!asked && when < 0.12) {
              asked = hit = true;
              aim = [r() * 1.2 - 0.6, 0.2];
            }
          }
        }
        [aimX, aimY] = aim;
      } else want = [-L - 0.4, 0];
    }
    const du = want[0] - yu;
    const dv = want[1] - yv;
    const d = Math.hypot(du, dv);
    const top = d > 2.5 ? arena.sprint : arena.run;
    const v = d > 0.12 ? Math.min(top, d * 6) : 0;
    const [wx, wz] = d > 1e-6 ? pitchWorld(c, yu + (du / d) * v, yv + (dv / d) * v) : [you.x, you.z];
    const k = Math.min(1, DT * 10);
    you.vx += (wx - you.x - you.vx) * k;
    you.vz += (wz - you.z - you.vz) * k;
    you.x += you.vx * DT;
    you.z += you.vz * DT;
    const me: TennisYou = { x: you.x, y, z: you.z, vx: you.vx, vz: you.vz, f: hit, q: slice, lob, aimX, aimY };
    Object.assign(s, { x: you.x, z: you.z });
    stepGames(DT, { x: you.x, z: you.z, holding: null });
    stepTennis(DT, me);
    stepCrowd(DT, s, () => true);
    const now = `${tennis.games.you * 10 + tennis.points.you},${tennis.games.them * 10 + tennis.points.them}`;
    if (now !== last && tennis.phase === 'point' && last) {
      const [a, b] = last.split(',').map(Number);
      const [p, q] = now.split(',').map(Number);
      if (p > a && q <= b + 0) pts[0]++;
      else if (q > b && p <= a) pts[1]++;
    }
    if (tennis.phase === 'point' && !told) {
      const k = `${tennis.banner?.tone === 'bad' ? 'LOST' : 'WON'} ${(tennis.banner?.text ?? '').split(' · ')[0]} off their ${f?.by === 'them' ? '' : 'or your '}${tennis.lastShot}`;
      ends[k] = (ends[k] ?? 0) + 1;
    }
    told = tennis.phase === 'point';
    last = now;
  }
  const out = { us: tennis.games.you, them: tennis.games.them, pts, t };
  endTennis();
  restoreRandom();
  return out;
}
let last_: object | null = null;
