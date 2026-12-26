/* Somebody who can play spikeball, at the keys: sees the ring a moment late, presses a bit off
   the instant, and puts it where they aren't more often or less. For asking how hard it is. */
import { arena } from '../arena';
import { people, stepCrowd } from '../crowdSim';
import { lawnCourts } from '../lawn';
import { initialPlayer } from '../runner';
import { endSpike, joinSpike, REACH, spike, spikeKeep, spikePlayers, startSpike, stepSpike, type LawnYou } from '../spikeballGame';
import { groundAt } from '../world';
import { mulberry, restoreRandom, seedRandom } from './seeded';
import type { Player } from './hoopsPlayer';

const DT = 1 / 60;

/** Your game to its end: the score */
export function playSpike(seed: number, who: Player, secs = 900): { us: number; them: number; t: number } {
  const court = lawnCourts().spike!;
  seedRandom(seed);
  const r = mulberry(seed + 5);
  const off = () => (r() + r() - 1) * who.timing;
  people.length = 0;
  joinSpike();
  const s = initialPlayer();
  const b = { x: court.x - 2.5, z: court.z, vx: 0, vz: 0 };
  startSpike(b.x, b.z);
  let seen: object | null = null;
  let wait = 0;
  let press = 0;
  let cool = 0;
  let prev = 0;
  let t = 0;
  for (; t < secs && spike.phase !== 'over'; t += DT) {
    cool -= DT;
    if (spike.placeYou) {
      Object.assign(b, { x: spike.placeYou.x, z: spike.placeYou.z, vx: 0, vz: 0 });
      spike.placeYou = null;
    }
    const ball = spike.ball!;
    const h = ball.y - groundAt(b.x, b.z);
    let tx = 0;
    let tz = 0;
    let hit = false;
    let aimX = 0;
    let aimY = 0;
    if (spike.phase === 'serve' && spike.serving === 'you') {
      if (cool <= 0 && ((h < 1 && r() < 0.05) || (h > 1.05 && h < 1.35 && ball.y < prev && r() < 0.5))) {
        hit = true;
        cool = h < 1 ? 0.3 : 0.5;
        aimX = (r() < 0.5 ? -1 : 1) * who.sense;
      }
    } else if (spike.phase === 'rally') {
      const cue = spike.cue;
      if (cue !== seen) {
        seen = cue;
        wait = who.react;
        press = off();
      }
      wait -= DT;
      if (cue && cue.who === 'you' && wait <= 0) {
        const dx = cue.x - b.x;
        const dz = cue.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.2) [tx, tz] = [dx / d, dz / d];
        // (as it drops to about chest height, a bit before or after)
        if (cool <= 0 && ball.y < prev && h < 1.2 + press * 4 && Math.hypot(ball.x - b.x, ball.z - b.z) < REACH - 0.25) {
          hit = true;
          cool = 0.6;
          aimY = 0.6;
          if (r() < who.sense) {
            // the cut that sends it furthest from both of them
            let fx = court.x - b.x;
            let fz = court.z - b.z;
            const fd = Math.hypot(fx, fz) || 1;
            fx /= fd;
            fz /= fd;
            let best = -1;
            for (const cut of [-1, 0, 1]) {
              const [c, n] = [Math.cos(cut), Math.sin(cut)];
              const [x, z] = [court.x + (fx * c - fz * n) * 3, court.z + (fx * n + fz * c) * 3];
              const near = Math.min(...spikePlayers().filter((w) => w.team === 1).map((w) => Math.hypot(w.x - x, w.z - z)));
              if (near > best) {
                best = near;
                aimX = cut;
              }
            }
          } else aimX = r() * 2 - 1;
        }
      }
    }
    prev = ball.y;
    const steered = arena.steer.on;
    const k = Math.min(1, DT * (steered ? 10 : tx || tz ? 7 : 11));
    b.vx += ((steered ? arena.steer.vx : tx * 5.8) - b.vx) * k;
    b.vz += ((steered ? arena.steer.vz : tz * 5.8) - b.vz) * k;
    b.x += b.vx * DT;
    b.z += b.vz * DT;
    const y = groundAt(b.x, b.z);
    const me: LawnYou = { x: b.x, y, z: b.z, vx: b.vx, vz: b.vz, up: 0, airborne: false, facing: 0, hit, alt: false, hitHeld: hit, aimX, aimY };
    stepSpike(DT, me);
    b.vx += spike.pull.vx * Math.min(1, DT * 11);
    b.vz += spike.pull.vz * Math.min(1, DT * 11);
    const keep = spikeKeep(b.x, b.z);
    if (keep) [b.x, b.z] = keep;
    Object.assign(s, { x: b.x, z: b.z, y });
    stepCrowd(DT, s, () => true);
  }
  const out = { us: spike.score.us, them: spike.score.them, t };
  endSpike();
  restoreRandom();
  return out;
}
