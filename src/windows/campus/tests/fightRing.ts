/* A fight on open grass, the way the scene runs one: you (standing there, or hitting back) and up to three people. */
import { askBlow, brawl, brawlPush, endBrawl, pull, stepBrawl } from '../brawl';
import { Act, people, populate, stepCrowd, type Person } from '../crowdSim';
import { clearFalls, lookAround, stepFalls } from '../falls';
import { initialPlayer, type PlayerState } from '../runner';
import { endScraps } from '../scrap';
import { scraps } from '../scrapList';
import { stepThrown } from '../thrown';
import { groundAt, isFree } from '../world';
import { mulberry, restoreRandom, seedRandom } from './seeded';

export const DT = 1 / 60;
const [X, Z] = [-140, 128];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** You on open lawn, with `n` people stood in front of you and nobody else about */
export function ring(seed: number, n = 1): { s: PlayerState; them: Person[] } {
  seedRandom(seed);
  populate(30, X, Z);
  const s = initialPlayer();
  Object.assign(s, { x: X, z: Z, y: groundAt(X, Z), yaw: 0.3, facing: 0.3 });
  const them = people.filter((p) => p.kind === 'stand' && !p.play && !p.busk && !p.aloft).slice(0, n);
  people.splice(0, people.length, ...them);
  them.forEach((p, i) => stand(s, p, i ? 2.6 : 1.2, i === 1 ? 1.2 : i === 2 ? -1.2 : 0));
  endBrawl();
  endScraps();
  brawl.hits.length = brawl.flying.length = 0;
  return { s, them };
}

/** Somebody stood `d` m in front of you, `side` m to your right, looking at you */
export function stand(s: PlayerState, p: Person, d: number, side = 0) {
  const x = s.x - Math.sin(s.yaw) * d + Math.cos(s.yaw) * side;
  const z = s.z - Math.cos(s.yaw) * d - Math.sin(s.yaw) * side;
  Object.assign(p, { home: [x, z, 0], rx: x, rz: z, ox: 0, oz: 0, x, z, y: groundAt(x, z), hop: 0, vx: 0, vz: 0, vy: 0, react: Act.None, reactT: 0, fall: 0, limp: null, struck: null, rocked: null, scrap: null, far: d, yaw: Math.atan2(s.x - x, s.z - z) });
}

export function clearRing() {
  endBrawl();
  endScraps();
  clearFalls();
  restoreRandom();
}

let clock = 0;
/** A frame of it */
export function frame(s: PlayerState, able = true) {
  clock += DT;
  if (!brawl.on && !s.airborne) s.facing = s.yaw;
  else if (brawl.on) s.facing += wrap(brawl.face - s.facing) * 0.25;
  stepBrawl(s, DT, able && !s.thrown);
  if (s.thrown) stepThrown(s, DT, (x, z, q) => lookAround(x, z, q, null), (x, z, y) => isFree(x, z, 0.38, y), true);
  else if (s.airborne) {
    s.vy -= 20 * pull() * DT;
    s.y += s.vy * DT * (brawl.on ? brawl.rate : 1);
    s.x += s.vx * DT;
    s.z += s.vz * DT;
    const floor = groundAt(s.x, s.z);
    if (s.y <= floor) Object.assign(s, { y: floor, vy: 0, vx: 0, vz: 0, airborne: false });
  } else {
    const p = brawlPush();
    if (p) {
      s.x += p.vx * DT;
      s.z += p.vz * DT;
    }
    // (nothing else has wanted it: a jump's a jump)
    if (s.jump) Object.assign(s, { airborne: true, vy: 6.3 });
    s.jump = false;
  }
  stepCrowd(DT, s, () => false);
  stepFalls(DT, clock, s, () => ({ sk: null, size: 1 }));
}

export type Bout = { /** how many ever put their hands up */ fought: number; hits: number; downs: number; secs: number; /** the most of them ever swinging at once */ atOnce: number; over: boolean };

/** All of it, from your first punch. `how`: stood there taking it, or hitting back, now and then stepping out of the way */
export function bout(seed: number, how: 'stands' | 'fights', n = 3, most = 40): Bout {
  const { s } = ring(seed, n);
  const r = mulberry(seed + 99);
  const out: Bout = { fought: 0, hits: 0, downs: 0, secs: 0, atOnce: 0, over: false };
  const seen = new Set<Person>();
  let hurt = 9;
  let down = false;
  let click = 0.3;
  askBlow();
  for (; out.secs < most; out.secs += DT) {
    const angry = scraps.filter((p) => p.scrap!.angry);
    angry.forEach((p) => seen.add(p));
    if (out.secs > 1.2 && !angry.length) {
      out.over = true;
      break;
    }
    const wind = angry.some((p) => p.scrap!.mode === 'throw' && p.scrap!.wind > 0 && p.scrap!.wind < 0.25);
    out.atOnce = Math.max(out.atOnce, angry.filter((p) => p.scrap!.mode === 'throw').length);
    if (how === 'fights' && !s.thrown && angry.length && (click -= DT) <= 0 && !wind) {
      askBlow();
      click = 0.2 + r() * 0.14 + (r() < 0.12 ? 0.6 : 0);
    }
    if (angry[0]) s.yaw += wrap(Math.atan2(-(angry[0].x - s.x), -(angry[0].z - s.z)) - s.yaw) * 0.1;
    if (how === 'fights' && wind && !brawl.on && !s.thrown) {
      s.x += Math.sin(s.yaw) * 3 * DT;
      s.z += Math.cos(s.yaw) * 3 * DT;
    }
    frame(s);
    brawl.hits.length = 0;
    if (brawl.hurt.t < hurt) out.hits++;
    hurt = brawl.hurt.t;
    if (s.thrown && !down) out.downs++;
    down = !!s.thrown;
  }
  out.fought = seen.size;
  clearRing();
  return out;
}
