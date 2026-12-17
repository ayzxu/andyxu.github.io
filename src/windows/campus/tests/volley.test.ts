/* Grass doubles (volleyGame.ts): a bot plays you through whole matches (it
   walks to its ring, jumps for the set and hits it, passes and sets when
   it's its touch, aims about), the four play on their own when you're not
   there, and the rules are called right. Plain numbers, no scene. */
import { afterAll, describe, expect, it } from 'vitest';
import '../venues';
import { initialPlayer } from '../runner';
import { Act, people, stepCrowd } from '../crowdSim';
import { balls } from '../ballPhysics';
import { groundAt } from '../world';
import { lawnCourts, VOLLEY } from '../lawn';
import { arena } from '../arena';
import { endVolley, joinVolley, subscribeVolley, rematchVolley, startVolley, stepVolley, volley, volleyInside, volleyKeep, volleyNear, volleyStats, VOLLEY_CAP, VOLLEY_TO, type LawnYou } from '../volleyGame';

const DT = 1 / 60;

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const realRandom = Math.random;
afterAll(() => {
  Math.random = realRandom;
});

const court = () => lawnCourts().volley!;

function fresh(seed: number) {
  Math.random = mulberry(seed);
  people.length = 0;
  balls.length = 0;
  joinVolley();
}

/** You, at the keys: a body that runs and jumps as the scene's would, and a head that reads the ring */
type Bot = { x: number; z: number; y: number; up: number; vy: number; air: boolean; vx: number; vz: number; tossT: number; rand: () => number; smart: boolean; seen: object | null; react: number };

/** `smart`: it aims its spikes away from the two across the net (otherwise anywhere) */
function makeBot(x: number, z: number, seed: number, smart = false): Bot {
  return { x, z, y: groundAt(x, z), up: 0, vy: 0, air: false, vx: 0, vz: 0, tossT: -1, rand: mulberry(seed * 31 + 7), smart, seen: null, react: 0 };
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

/** One frame of the bot; what it pressed */
function botFrame(bot: Bot): LawnYou {
  const r = bot.rand;
  if (volley.placeYou) {
    bot.x = volley.placeYou.x;
    bot.z = volley.placeYou.z;
    volley.placeYou = null;
    bot.tossT = -1;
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
  // where to go: the ring when it's yours; else back to defend, or up to hit if your partner has it
  let tx = bot.x;
  let tz = bot.z;
  const yv = volleyInside.local(bot.x, bot.z)[1];
  const lane = yv >= 0 ? 1 : -1;
  if (mine && bot.react <= 0) [tx, tz] = [c!.x, c!.z];
  else if (volley.phase === 'rally') {
    const nx = volleyInside.next();
    const spot: [number, number] = nx.team === 0 ? [-3.5, lane * 2] : [-5, lane * 2];
    [tx, tz] = volleyInside.world(...spot);
  }
  if (!bot.air) {
    const dx = tx - bot.x;
    const dz = tz - bot.z;
    const d = Math.hypot(dx, dz);
    const sp = Math.min(6.2, d * 8);
    bot.vx = d > 1e-6 ? (dx / d) * sp + volley.pull.vx : 0;
    bot.vz = d > 1e-6 ? (dz / d) * sp + volley.pull.vz : 0;
  }
  bot.x += bot.vx * DT;
  bot.z += bot.vz * DT;
  const keep = volleyKeep(bot.x, bot.z);
  if (keep) [bot.x, bot.z] = keep;
  // presses
  const rel = b.y - bot.y;
  const dist = Math.hypot(b.x - bot.x, b.z - bot.z);
  if (volley.phase === 'serve' && volley.serving === 'you') {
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
    bot.vy = 6;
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
  const [aimX, aimY] = aimFor(bot);
  return { x: bot.x, y: bot.y, z: bot.z, vx: bot.vx, vz: bot.vz, up: bot.up, airborne: bot.air, facing: 0, hit, alt, hitHeld: false, aimX, aimY };
}

/** The world round the game: the crowd steps (the players' feet, hops) */
const s = initialPlayer();
function world() {
  stepCrowd(DT, s, () => true);
}

const timing = { total: 0, frames: 0 };

function playMatch(seed: number, smart = false) {
  fresh(seed);
  const c = court();
  const [x0, z0] = [c.x - c.ux * 6, c.z - c.uz * 6];
  Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
  startVolley(x0, z0);
  expect(volley.on).toBe(true);
  const bot = makeBot(x0, z0, seed, smart);
  let worst = 0;
  for (let t = 0; t < 1200 && volley.phase !== 'over'; t += DT) {
    const me = botFrame(bot);
    Object.assign(s, { x: bot.x, z: bot.z });
    const t0 = performance.now();
    stepVolley(DT, me);
    timing.total += performance.now() - t0;
    timing.frames++;
    world();
    const b = volley.ball!;
    expect(Number.isFinite(b.x + b.y + b.z)).toBe(true);
    // never under the grass, never far off
    worst = Math.min(worst, b.y - groundAt(b.x, b.z));
    expect(Math.hypot(b.x - c.x, b.z - c.z)).toBeLessThan(40);
    // nobody over (or through) the net
    const teams = volleyInside.teams();
    volleyInside.players().forEach((w, i) => {
      if (!w) return;
      const [u] = volleyInside.local(w.x, w.z);
      expect(u * (teams[i] === 0 ? -1 : 1)).toBeGreaterThan(-0.05);
    });
    expect(volleyInside.local(bot.x, bot.z)[0]).toBeLessThan(0);
  }
  expect(worst).toBeGreaterThan(-0.106);
  return { phase: volley.phase, winner: volley.winner, score: { ...volley.score } };
}

describe('grass doubles', () => {
  it('has a court on the Cut, and you can join near it', () => {
    fresh(1);
    const c = court();
    expect(c).toBeTruthy();
    expect(volleyNear(c.x, c.z)).toBe(true);
    expect(volleyNear(c.x + 200, c.z)).toBe(false);
    expect(volley.ball).toBeTruthy();
    expect(volleyInside.players().filter(Boolean).length).toBe(4);
  });

  // (a longer look at the balance: VTUNE=1 npx vitest run volley -t tune)
  it.skipIf(!process.env.VTUNE)('tune', () => {
    for (const smart of [false, true]) {
      let wins = 0;
      let us = 0;
      let them = 0;
      const N = 24;
      const why: Record<string, number> = {};
      let lastId = -1;
      const off = subscribeVolley(() => {
        const b = volley.banner;
        if (b && b.id !== lastId && b.text.includes('·')) {
          lastId = b.id;
          const k = `${b.tone} ${b.text.split(' · ')[0]}`;
          why[k] = (why[k] ?? 0) + 1;
        }
      });
      for (let k = 0; k < N; k++) {
        const r = playMatch(1000 + k, smart);
        if (r.winner === 'us') wins++;
        us += r.score.us;
        them += r.score.them;
      }
      off();
      console.log(JSON.stringify(Object.entries(why).sort((a, b) => b[1] - a[1])));
      console.log(`TUNE ${smart ? 'aiming' : 'anywhere'}: won ${wins}/${N}, points ${us}-${them} (${(us / (us + them)).toFixed(3)})`);
    }
  }, 240000);

  it('plays whole matches with a bot at the keys, and the bot wins most', () => {
    const before = { ...volleyStats };
    const results = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => playMatch(100 + k));
    let wins = 0;
    for (const r of results) {
      expect(r.phase).toBe('over');
      expect(r.winner).not.toBeNull();
      const { us, them } = r.score;
      const hi = Math.max(us, them);
      expect(hi === VOLLEY_CAP || (hi >= VOLLEY_TO && Math.abs(us - them) >= 2)).toBe(true);
      expect(r.winner).toBe(us > them ? 'us' : 'them');
      if (r.winner === 'us') wins++;
    }
    const rallies = volleyStats.rallies - before.rallies;
    const touches = volleyStats.touches - before.touches;
    console.log(
      `volley bot: won ${wins}/${results.length} (${results.map((r) => `${r.score.us}-${r.score.them}`).join(', ')}); ${(touches / rallies).toFixed(1)} touches a rally; your touches ${volleyStats.yourTouches - before.yourTouches}, spikes ${volleyStats.yourSpikes - before.yourSpikes}, autos ${volleyStats.autos - before.autos}, kills ${volleyStats.kills - before.kills}, blocks ${volleyStats.blocks - before.blocks}, aces ${volleyStats.aces - before.aces}, faults ${volleyStats.faults - before.faults}; ${((timing.total / timing.frames) * 1000).toFixed(1)} µs a frame`,
    );
    expect(wins).toBeGreaterThanOrEqual(3);
    expect(wins).toBeLessThanOrEqual(8);
    expect(volleyStats.yourSpikes - before.yourSpikes).toBeGreaterThan(20);
    expect(timing.total / timing.frames).toBeLessThan(0.1);
  }, 20000);

  it('wins more when it aims away from the defenders', () => {
    let points = 0;
    let of = 0;
    for (const k of [1, 2, 3, 4]) {
      const r = playMatch(300 + k, true);
      points += r.score.us;
      of += r.score.us + r.score.them;
    }
    console.log(`volley aiming bot: ${points}/${of} points`);
    expect(points / of).toBeGreaterThan(0.6);
  }, 20000);

  it('keeps rallying on its own when nobody joins', () => {
    fresh(7);
    const c = court();
    const before = { ...volleyStats };
    Object.assign(s, { x: c.x + 30, z: c.z + 30 });
    for (let t = 0; t < 120; t += DT) {
      stepVolley(DT, makeYouFar(c.x + 30, c.z + 30));
      world();
    }
    const touches = volleyStats.touches - before.touches;
    const points = volleyStats.points - before.points;
    console.log(`volley pickup: ${touches} touches, ${points} points in 120 s`);
    expect(volley.on).toBe(false);
    expect(points).toBeGreaterThan(4);
    expect(touches / points).toBeGreaterThan(2.5);
    // and it sleeps when you're far away
    Object.assign(s, { x: c.x + 400, z: c.z });
    const t0 = volleyStats.touches;
    for (let t = 0; t < 10; t += DT) stepVolley(DT, makeYouFar(c.x + 400, c.z));
    expect(volleyStats.touches).toBe(t0);
  });

  it('starts, ends and rematches cleanly', () => {
    fresh(3);
    const c = court();
    const n = people.length;
    const [x0, z0] = [c.x + c.ux * 7, c.z + c.uz * 7];
    startVolley(x0, z0);
    expect(arena.on).toBe(true);
    expect(volley.on).toBe(true);
    expect(volleyInside.you()).toBeGreaterThanOrEqual(0);
    expect(volleyInside.watcher()).toBeTruthy();
    expect(volleyInside.players().filter(Boolean).length).toBe(3);
    expect(volley.score).toEqual({ us: 0, them: 0 });
    expect(volley.phase).toBe('serve');
    // you're on the −u end of the frame, whichever end you walked up to
    expect(volleyInside.local(x0, z0)[0]).toBeLessThan(0);
    expect(volley.placeYou).toBeTruthy();
    // W goes toward the net
    const [nx, nz] = volleyInside.world(0, 0);
    const fwd = [-Math.sin(arena.yaw), -Math.cos(arena.yaw)];
    expect(fwd[0] * (nx - x0) + fwd[1] * (nz - z0)).toBeGreaterThan(0);
    expect(arena.jump).toBeCloseTo(6, 5);
    // play a bit, then a rematch
    const bot = makeBot(x0, z0, 3);
    for (let t = 0; t < 30; t += DT) {
      stepVolley(DT, botFrame(bot));
      world();
    }
    rematchVolley();
    expect(volley.score).toEqual({ us: 0, them: 0 });
    expect(volley.phase).toBe('serve');
    expect(volley.winner).toBeNull();
    endVolley();
    expect(volley.on).toBe(false);
    expect(arena.on).toBe(false);
    expect(volley.cue).toBeNull();
    expect(volleyInside.players().filter(Boolean).length).toBe(4);
    expect(people.length).toBe(n);
    // the four carry on
    const t0 = volleyStats.touches;
    for (let t = 0; t < 30; t += DT) {
      stepVolley(DT, makeYouFar(c.x + 30, c.z));
      world();
    }
    expect(volleyStats.touches).toBeGreaterThan(t0);
  });

  describe('the rules', () => {
    /** Nobody can play it (they're all reeling): just the ball and the calls */
    function frozen(seed: number) {
      fresh(seed);
      for (const w of volleyInside.players()) if (w) w.react = Act.Stagger;
      return court();
    }
    function runTillCalled() {
      for (let t = 0; t < 6 && volley.phase === 'rally'; t += DT) stepVolley(DT, makeYouFar(court().x + 30, court().z));
    }
    const pts = () => ({ ...volley.score });

    it('four touches is a fault', () => {
      frozen(11);
      volleyInside.place(-3, 0, 2, 0, 0, 1, 0);
      const p0 = pts();
      expect(volleyInside.touch(1, 'set')).toBe(true);
      expect(volleyInside.touch(0, 'pass')).toBe(true);
      expect(volleyInside.touch(1, 'pass')).toBe(false);
      expect(volley.score.them).toBe(p0.them + 1);
      expect(volley.phase).toBe('point');
    });

    it('the same player twice running is a fault, but not after a block', () => {
      frozen(12);
      volleyInside.place(-3, 0, 2, 0, 0, 1, 0);
      const p0 = pts();
      expect(volleyInside.touch(0, 'pass')).toBe(false);
      expect(volley.score.them).toBe(p0.them + 1);
      frozen(13);
      volleyInside.place(-0.3, 0, 2.8, 0, 0, 1, 2);
      expect(volleyInside.touch(0, 'block')).toBe(true);
      expect(volleyInside.touch(0, 'pass')).toBe(true);
      expect(volleyInside.poss()).toEqual({ team: 0, touches: 1, last: 0 });
    });

    it('in is in (the lines too), out is against the hitter', () => {
      // their half, sent by your side: yours
      frozen(14);
      let p0 = pts();
      volleyInside.place(4, 1, 0.5, 0, 0, -2, 0);
      runTillCalled();
      expect(volley.score.us).toBe(p0.us + 1);
      // on the end line: still in
      frozen(15);
      p0 = pts();
      volleyInside.place(VOLLEY.hu + 0.05, 0, 0.5, 0, 0, -2, 0);
      runTillCalled();
      expect(volley.score.us).toBe(p0.us + 1);
      // past it: out, theirs
      frozen(16);
      p0 = pts();
      volleyInside.place(VOLLEY.hu + 0.6, 0, 0.5, 0, 0, -2, 0);
      runTillCalled();
      expect(volley.score.them).toBe(p0.them + 1);
      // wide on their side, sent by them (a shank): yours
      frozen(17);
      p0 = pts();
      volleyInside.place(3, VOLLEY.hv + 1, 0.5, 0, 0, -2, 2);
      runTillCalled();
      expect(volley.score.us).toBe(p0.us + 1);
    });

    it('the net stops it, outside the poles is out, and under is out', () => {
      // into the net: it drops back on the hitter's side, theirs
      frozen(18);
      let p0 = pts();
      volleyInside.place(-1, 0.5, 1.9, 9, 0, 0, 0);
      runTillCalled();
      expect(volleyInside.flight()!.netted).toBe(true);
      expect(volleyInside.flight()!.u).toBeLessThan(0);
      expect(volley.score.them).toBe(p0.them + 1);
      // over the net outside a pole: out
      frozen(19);
      p0 = pts();
      volleyInside.place(-1, VOLLEY.hv + VOLLEY.poleOut + 0.6, 3.2, 8, 0, 0, 0);
      runTillCalled();
      expect(volley.score.them).toBe(p0.them + 1);
      // under the net: out
      frozen(20);
      p0 = pts();
      volleyInside.place(-0.8, 0, 0.75, 9, 0, 0, 0);
      runTillCalled();
      expect(volley.score.them).toBe(p0.them + 1);
      // over it clean, into their court: yours
      frozen(21);
      p0 = pts();
      volleyInside.place(-1, 0, 3, 7, 0, 0, 0);
      runTillCalled();
      expect(volleyInside.flight()!.netted).toBe(false);
      expect(volley.score.us).toBe(p0.us + 1);
    });
  });
});

function makeYouFar(x: number, z: number): LawnYou {
  return { x, y: groundAt(x, z), z, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };
}
