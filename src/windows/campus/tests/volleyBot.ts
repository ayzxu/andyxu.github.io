/* Someone at the keys of the volleyball (volleyGame.ts), for the tests: a
   body that runs and jumps as the scene's would, and a head that reads the
   ring, passes, sets, jumps for the set and hits it. Plain numbers, no scene. */
import { arena } from '../arena';
import { volley, volleyInside, volleyKeep, type LawnYou } from '../volleyGame';
import { groundAt } from '../world';
import { mulberry } from './seeded';

/** Near the top of your jump, going up to hit one (m off the grass) */
export const TOP = 1.25;

/** You, at the keys: a body that runs and jumps as the scene's would, and a head that reads the ring */
export type Bot = { facing: number; x: number; z: number; y: number; up: number; vy: number; air: boolean; vx: number; vz: number; tossT: number; rand: () => number; smart: boolean; seen: object | null; react: number; masher: boolean; away: number; cut: boolean; /** it makes its mind up as it goes up for one (as people do), not anew every frame; and what it's settled on */ commits: boolean; aim: [number, number] | null };

/** `smart`: it aims its spikes away from the two across the net (otherwise anywhere); `masher`: it presses anything, anywhere */
export function makeBot(x: number, z: number, seed: number, smart = false, masher = false): Bot {
  return { facing: 0, x, z, y: groundAt(x, z), up: 0, vy: 0, air: false, vx: 0, vz: 0, tossT: -1, rand: mulberry(seed * 31 + 7), smart, seen: null, react: 0, masher, away: 0, cut: false, commits: false, aim: null };
}

/** Where the bot aims: anywhere, or (smart) the emptiest of a few spots on their half */
function aimFor(bot: Bot): [number, number] {
  const r = bot.rand;
  if (!bot.smart) return [r() * 2 - 1, r() * 1.6 - 0.6];
  const them = volleyInside.players().slice(2).map((w) => volleyInside.local(w!.x, w!.z));
  const f = volleyInside.flight()!;
  let best: [number, number] = [0, 0];
  let bd = -Infinity;
  for (const ax of [-0.9, -0.45, 0, 0.45, 0.9])
    for (const ay of [-0.6, -0.25, 0.15, 0.55, 0.9]) {
      const u = 4.5 + ay * 2.8;
      const v = ax * 3.3;
      // away from the one digging, and round the one up at the net (where the line from the ball crosses it)
      const atNet = f.v + ((v - f.v) * -f.u) / (u - f.u);
      const d = Math.min(...them.map(([a, b]) => (a < 1.5 ? (Math.abs(atNet - b) < 0.9 ? -5 : 9) : Math.hypot(a - u, b - v))));
      if (d > bd) {
        bd = d;
        best = [ax, ay];
      }
    }
  return best;
}

/** One frame of the bot, before the game's: what it pressed (Ballgames' part: put where it's put, a cut if that's far) */
export function botFrame(bot: Bot, DT = 1 / 60): LawnYou {
  const r = bot.rand;
  bot.cut = false;
  if (volley.placeYou) {
    const d = Math.hypot(volley.placeYou.x - bot.x, volley.placeYou.z - bot.z);
    if (d > 1.5) arena.cut = true;
    bot.x = volley.placeYou.x;
    bot.z = volley.placeYou.z;
    volley.placeYou = null;
    bot.tossT = -1;
    bot.vx = bot.vz = 0;
  }
  const f = volleyInside.flight()!;
  const b = volley.ball!;
  const c = volley.cue;
  const mine = volley.phase === 'rally' && !!c && c.who === 'you';
  // a person takes a beat to see where a new ball's going
  if (c !== bot.seen) {
    bot.seen = c;
    bot.react = 0.22 + r() * 0.1;
  }
  bot.react -= DT;
  let hit = false;
  let alt = false;
  let jump = false;
  // where to go: the ring when it's yours; else back to defend, or up to hit if your partner has it; between points nowhere (it's led)
  let target: [number, number] | null = null;
  const yv = volleyInside.local(bot.x, bot.z)[1];
  const lane = yv >= 0 ? 1 : -1;
  if (mine && bot.react <= 0) target = [c!.x, c!.z];
  else if (volley.phase === 'rally') {
    const nx = volleyInside.next();
    const spot: [number, number] = nx.team === 0 ? [-3.5, lane * 2] : [-5, lane * 2];
    target = volleyInside.world(...spot);
  }
  if (bot.masher) {
    // anywhere, now and then (and off for a wander once)
    if (r() < 0.02) bot.away = r() < 0.03 ? 4 : 0;
    if (bot.away > 0) {
      bot.away -= DT;
      target = volleyInside.world(-12, 14);
    } else if (r() < 0.3) target = [bot.x + (r() - 0.5) * 6, bot.z + (r() - 0.5) * 6];
  }
  let steer = !!target;
  if (!bot.air) {
    if (target) {
      const dx = target[0] - bot.x;
      const dz = target[1] - bot.z;
      const d = Math.hypot(dx, dz);
      const sp = Math.min(6.2, arena.run, d * 8);
      // (off the mark, and to a stop, as quickly as the scene has your legs do it)
      const ax = (d > 1e-6 ? (dx / d) * sp : 0) - bot.vx;
      const az = (d > 1e-6 ? (dz / d) * sp : 0) - bot.vz;
      const a = Math.hypot(ax, az);
      const k = a > 1e-6 ? Math.min(Math.min(1, DT * 9), (20 * DT) / a) : 0;
      bot.vx += ax * k;
      bot.vz += az * k;
      steer = d > 0.05;
    } else {
      // keys left alone: the legs slow (the scene's grip), the lead (last frame's) carries you
      bot.vx += -bot.vx * Math.min(1, DT * 11);
      bot.vz += -bot.vz * Math.min(1, DT * 11);
    }
  }
  bot.x += bot.vx * DT;
  bot.z += bot.vz * DT;
  const keep = volleyKeep(bot.x, bot.z);
  if (keep) [bot.x, bot.z] = keep;
  // presses
  const rel = b.y - bot.y;
  const dist = Math.hypot(b.x - bot.x, b.z - bot.z);
  if (bot.masher) {
    hit = r() < 0.08;
    alt = r() < 0.05;
    jump = r() < 0.03;
  } else if (volley.phase === 'serve' && volley.serving === 'you') {
    if (bot.tossT < 0 && r() < 0.05) {
      hit = true;
      bot.tossT = 0;
    } else if (bot.tossT >= 0) {
      bot.tossT += DT;
      if (bot.tossT > 0.4 + r() * 0.15 && r() < 0.3) hit = true;
    }
  } else if (mine && f.live) {
    const spike = volley.prompt.includes('spike');
    const left = c!.T - c!.t;
    if (spike) {
      if (!bot.air && left < 0.32 && left > 0.15 && Math.hypot(c!.x - bot.x, c!.z - bot.z) < 1.4) jump = true;
      if (bot.air && dist < 1.5 && rel > 1.6 && rel < 2.7 && r() < 0.35) hit = true;
    } else if (dist < 1.5 && rel > 0.3 && rel < 2.3 && b.y < bot.y + 2.3 && r() < 0.3) {
      if (volley.touches === 1 && r() < 0.8) alt = true;
      else hit = true;
    }
  }
  if (jump && !bot.air) {
    bot.vy = arena.jump;
    bot.air = true;
  }
  if (bot.air) {
    bot.vy -= 20 * DT;
    bot.up += bot.vy * DT;
    if (bot.up <= 0) {
      bot.up = 0;
      bot.vy = 0;
      bot.air = false;
    }
  }
  bot.y = groundAt(bot.x, bot.z) + bot.up;
  // the keys held: aiming (in a rally, or the serve once it's up) or walking somewhere
  const aiming = volley.phase === 'rally' || (volley.phase === 'serve' && bot.tossT >= 0);
  if (!bot.air || !bot.commits) bot.aim = null;
  else if (aiming) bot.aim ??= aimFor(bot);
  const [aimX, aimY] = bot.aim ?? (aiming ? aimFor(bot) : steer ? [0.6, 0.6] : [0, 0]);
  // (the body turns toward where it runs, as the scene's does)
  const want = arena.face ?? (Math.hypot(bot.vx, bot.vz) > 0.35 ? Math.atan2(-bot.vx, -bot.vz) : bot.facing);
  bot.facing += Math.atan2(Math.sin(want - bot.facing), Math.cos(want - bot.facing)) * Math.min(1, DT * 13);
  return { x: bot.x, y: bot.y, z: bot.z, vx: bot.vx, vz: bot.vz, up: bot.up, airborne: bot.air, facing: bot.facing, hit, alt, hitHeld: false, aimX, aimY };
}

/** The scene's part after the game's frame: you drawn toward the ball that's yours, your legs given the lead */
export function afterFrame(bot: Bot, DT = 1 / 60) {
  bot.x += volley.pull.vx * DT;
  bot.z += volley.pull.vz * DT;
  if (volley.on && (volley.lead.vx || volley.lead.vz)) {
    bot.vx = volley.lead.vx;
    bot.vz = volley.lead.vz;
  }
}
