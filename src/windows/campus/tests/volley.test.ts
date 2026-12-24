/* Grass doubles (volleyGame.ts): a bot plays you through whole matches (it
   walks to its ring, jumps for the set and hits it, passes and sets when
   it's its touch, aims about), the four play on their own when you're not
   there, and the rules are called right. Plain numbers, no scene. */
import { afterEach, describe, expect, it } from 'vitest';
import '../venues';
import { initialPlayer } from '../runner';
import { Act, people, stepCrowd } from '../crowdSim';
import { balls } from '../ballPhysics';
import { groundAt } from '../world';
import { lawnCourts, VOLLEY, volleyNetAt } from '../lawn';
import { arena } from '../arena';
import { heldBy } from '../npcMotion';
import { sim } from '../sim';
import { endVolley, joinVolley, subscribeVolley, rematchVolley, startVolley, stepVolley, volley, volleyInside, volleyKeep, volleyNear, volleyStats, VOLLEY_CAP, VOLLEY_TO, type LawnYou } from '../volleyGame';

import { mulberry, restoreRandom, seedRandom } from './seeded';

const DT = 1 / 60;

// (every test seeds Math.random as it starts, fresh(seed); put back after each)
afterEach(restoreRandom);

const court = () => lawnCourts().volley!;

function fresh(seed: number) {
  seedRandom(seed);
  people.length = 0;
  balls.length = 0;
  joinVolley();
}

/* --- Watching every frame ---------------------------------------------------------------------- */

/** What a frame may and mayn't do: nobody (no player, not the ball) jumps
    from one place to the next, nothing's NaN, the ball's never under the
    grass or through the net, the camera glides (unless it's been told to
    cut), every point goes to one side, and no phase goes on for ever */
type Watch = {
  last: Map<object, [number, number]>;
  ball: [number, number, number] | null;
  ballUV: [number, number, number] | null;
  cam: typeof arena.cam | null;
  phase: string;
  phaseT: number;
  score: { us: number; them: number };
  worst: { npc: number; ball: number; cam: number; look: number; fov: number; under: number; phase: Record<string, number> };
  cuts: number;
  worstBall: string;
  worstUnder: string;
  placed: number;
  points: number;
  /** a replay was running last frame */
  replayed: number;
};
function watcher(): Watch {
  return { last: new Map(), ball: null, ballUV: null, cam: null, phase: volley.phase, phaseT: 0, score: { ...volley.score }, worst: { npc: 0, ball: 0, cam: 0, look: 0, fov: 0, under: 0, phase: {} }, cuts: 0, worstBall: '', worstUnder: '', placed: 0, points: 0, replayed: 0 };
}
/** the longest each phase may run (s): a serve (yours waits 14 s for you), a rally, the beat between points */
const LONGEST: Record<string, number> = { serve: 16, rally: 90, point: 11.5 };

/** One frame's checks (after stepVolley and the crowd); `cut`: the scene was told to cut this frame */
function check(W: Watch, cut: boolean) {
  const b = volley.ball!;
  // a replay puts everyone back where they were, and back again after (a cut
  // each way): nothing's live while it runs, so there's nothing to hold it to
  const replaying = volleyInside.replay().on;
  if (replaying || W.replayed > 0) {
    // (and the frame after it's over, the camera's put straight back)
    W.replayed = replaying ? 2 : W.replayed - 1;
    expect(Number.isFinite(b.x + b.y + b.z)).toBe(true);
    const c = arena.cam;
    expect(Number.isFinite(c.x + c.y + c.z + c.lx + c.ly + c.lz + c.fov)).toBe(true);
    W.last.clear();
    W.ball = null;
    W.ballUV = null;
    W.cam = null;
    return;
  }
  const gy = volleyInside.groundY();
  // nobody jumps (a sprint's 0.09 m a frame; a dive's a little more)
  for (const w of [...volleyInside.players(), volleyInside.watcher()]) {
    if (!w) continue;
    expect(Number.isFinite(w.x + w.z + w.y)).toBe(true);
    const p = W.last.get(w);
    if (p) W.worst.npc = Math.max(W.worst.npc, Math.hypot(w.x - p[0], w.z - p[1]));
    W.last.set(w, [w.x, w.z]);
  }
  // the ball: finite, never through the grass, never a jump
  expect(Number.isFinite(b.x + b.y + b.z)).toBe(true);
  const under = b.y - groundAt(b.x, b.z) - b.r;
  if (under < W.worst.under) {
    W.worst.under = under;
    W.worstUnder = `${volley.phase} ${JSON.stringify(volleyInside.between())} live ${volleyInside.flight()!.live} kind ${volleyInside.flight()!.kind} h ${volleyInside.flight()!.h.toFixed(3)} b.y ${(b.y - volleyInside.groundY()).toFixed(3)}`;
  }
  // (a cut hides a jump: you've been put somewhere, the ball in your hands with you)
  if (W.ball && !cut) {
    const d = Math.hypot(b.x - W.ball[0], b.y - W.ball[1], b.z - W.ball[2]);
    if (d > W.worst.ball) {
      W.worst.ball = d;
      const hb = volleyInside.between().hold;
      const hw = hb >= 0 ? volleyInside.players()[hb] : null;
      W.worstBall = `${W.phase}->${volley.phase} ${JSON.stringify(volleyInside.between())} live ${volleyInside.flight()!.live} kind ${volleyInside.flight()!.kind} you ${volleyInside.you()} server ${volleyInside.server()} holder ${hw ? `${hw.x.toFixed(2)},${hw.z.toFixed(2)} hop ${hw.hop.toFixed(2)} react ${hw.react} fall ${hw.fall} move ${hw.play?.move}` : '-'} ball ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)} was ${W.ball.map((x) => x.toFixed(2))}`;
    }
  }
  W.ball = [b.x, b.y, b.z];
  // never through the net (over the tape, round the poles, or under the bottom of it)
  const [u, v] = volleyInside.local(b.x, b.z);
  const h = b.y - gy;
  if (W.ballUV && W.ballUV[0] * u < 0) {
    const a = W.ballUV[0] / (W.ballUV[0] - u);
    const vc = W.ballUV[1] + (v - W.ballUV[1]) * a;
    const hc = W.ballUV[2] + (h - W.ballUV[2]) * a;
    const top = volleyNetAt(vc);
    const through = Math.abs(vc) < VOLLEY.hv + VOLLEY.poleOut - 0.05 && hc < top - b.r - 0.02 && hc > top - VOLLEY.netDepth + b.r;
    if (through) throw new Error(`through the net at ${vc.toFixed(2)}, ${hc.toFixed(2)} (${volley.phase} ${JSON.stringify(volleyInside.between())} live ${volleyInside.flight()!.live} from ${W.ballUV.map((x) => x.toFixed(2))} to ${[u, v, h].map((x) => x.toFixed(2))})`);
  }
  W.ballUV = [u, v, h];
  // the camera: glides, unless told to cut
  if (cut) W.cuts++;
  if (volley.on) {
    const c = arena.cam;
    expect(Number.isFinite(c.x + c.y + c.z + c.lx + c.ly + c.lz + c.fov)).toBe(true);
    if (W.cam && !cut) {
      W.worst.cam = Math.max(W.worst.cam, Math.hypot(c.x - W.cam.x, c.y - W.cam.y, c.z - W.cam.z));
      W.worst.look = Math.max(W.worst.look, Math.hypot(c.lx - W.cam.lx, c.ly - W.cam.ly, c.lz - W.cam.lz));
      W.worst.fov = Math.max(W.worst.fov, Math.abs(c.fov - W.cam.fov));
    }
    W.cam = { ...c };
  } else W.cam = null;
  // the phases move on; every point is one to one side
  W.phaseT += DT;
  if (volley.phase !== W.phase) {
    const sc = volley.score;
    if (volley.phase === 'point' && W.phase === 'rally') {
      W.points++;
      expect(sc.us + sc.them).toBe(W.score.us + W.score.them + 1);
      expect(sc.us >= W.score.us && sc.them >= W.score.them).toBe(true);
    }
    W.phase = volley.phase;
    W.phaseT = 0;
    W.score = { ...sc };
  } else if (volley.phase !== 'over') {
    W.worst.phase[W.phase] = Math.max(W.worst.phase[W.phase] ?? 0, W.phaseT);
    if (W.phaseT > (LONGEST[W.phase] ?? 99)) throw new Error(`stuck in ${W.phase} for ${W.phaseT.toFixed(1)} s (${stuckAt()})`);
  }
}

/** Where everyone is, when something's stuck */
function stuckAt() {
  const b = volley.ball!;
  const at = (x: number, z: number) => volleyInside.local(x, z).map((n) => n.toFixed(1)).join(',');
  const ps = volleyInside.players().map((w, i) => (w ? `${i}:${at(w.x, w.z)} ${w.play?.move ?? '-'}` : `${i}:you`));
  return `${JSON.stringify(volleyInside.between())} server ${volleyInside.server()} you ${volleyInside.you()} ball ${at(b.x, b.z)} ${ps.join(' ')} flight ${JSON.stringify(volleyInside.flight(), (_, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))} poss ${JSON.stringify(volleyInside.poss())}`;
}

/** After a join, a leave or a rematch (the score starts again) */
function resync(W: Watch) {
  // (joining from the far end turns the frame round: the ball's u flips without it moving)
  W.ballUV = null;
  W.phase = volley.phase;
  W.phaseT = 0;
  W.score = { ...volley.score };
}

/** The limits the worst of it has to stay within */
function holds(W: Watch) {
  expect(W.worst.npc).toBeLessThan(0.2);
  // (a hammered spike's 30 m/s: half a metre a frame, and falling)
  expect(W.worst.ball, W.worstBall).toBeLessThan(0.7);
  expect(W.worst.under, W.worstUnder).toBeGreaterThan(-0.02);
  expect(W.worst.cam).toBeLessThan(0.16);
  expect(W.worst.look).toBeLessThan(0.28);
  expect(W.worst.fov).toBeLessThan(0.6);
}

/* --- You, at the keys ------------------------------------------------------------------------------ */

/** Near the top of your jump, going up to hit one (m off the grass) */
const TOP = 1.25;

/** You, at the keys: a body that runs and jumps as the scene's would, and a head that reads the ring */
type Bot = { facing: number; x: number; z: number; y: number; up: number; vy: number; air: boolean; vx: number; vz: number; tossT: number; rand: () => number; smart: boolean; seen: object | null; react: number; masher: boolean; away: number; cut: boolean };

/** `smart`: it aims its spikes away from the two across the net (otherwise anywhere); `masher`: it presses anything, anywhere */
function makeBot(x: number, z: number, seed: number, smart = false, masher = false): Bot {
  return { facing: 0, x, z, y: groundAt(x, z), up: 0, vy: 0, air: false, vx: 0, vz: 0, tossT: -1, rand: mulberry(seed * 31 + 7), smart, seen: null, react: 0, masher, away: 0, cut: false };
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
function botFrame(bot: Bot): LawnYou {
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
      const sp = Math.min(6.2, d * 8);
      bot.vx = d > 1e-6 ? (dx / d) * sp + volley.pull.vx : 0;
      bot.vz = d > 1e-6 ? (dz / d) * sp + volley.pull.vz : 0;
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
  const [aimX, aimY] = aiming ? aimFor(bot) : steer ? [0.6, 0.6] : [0, 0];
  // (the body turns toward where it runs, as the scene's does)
  const want = arena.face ?? (Math.hypot(bot.vx, bot.vz) > 0.35 ? Math.atan2(-bot.vx, -bot.vz) : bot.facing);
  bot.facing += Math.atan2(Math.sin(want - bot.facing), Math.cos(want - bot.facing)) * Math.min(1, DT * 13);
  return { x: bot.x, y: bot.y, z: bot.z, vx: bot.vx, vz: bot.vz, up: bot.up, airborne: bot.air, facing: bot.facing, hit, alt, hitHeld: false, aimX, aimY };
}

/** The scene's part after the game's frame: your legs given the lead */
function afterFrame(bot: Bot) {
  if (volley.on && (volley.lead.vx || volley.lead.vz)) {
    bot.vx = volley.lead.vx;
    bot.vz = volley.lead.vz;
  }
}

/** The world round the game: the crowd steps (the players' feet, hops) */
const s = initialPlayer();
function world() {
  stepCrowd(DT, s, () => true);
}

const timing = { total: 0, frames: 0 };

/** A frame of you playing (the bot), checked; the scene's cut flag is read and cleared, as the scene does */
function playFrame(bot: Bot, W: Watch) {
  const me = botFrame(bot);
  Object.assign(s, { x: bot.x, z: bot.z });
  const t0 = performance.now();
  stepVolley(DT, me);
  timing.total += performance.now() - t0;
  timing.frames++;
  afterFrame(bot);
  world();
  const cut = arena.cut;
  arena.cut = false;
  check(W, cut);
}

function playMatch(seed: number, smart = false) {
  fresh(seed);
  const c = court();
  const [x0, z0] = [c.x - c.ux * 6, c.z - c.uz * 6];
  Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
  startVolley(x0, z0);
  expect(volley.on).toBe(true);
  arena.cut = false;
  const bot = makeBot(x0, z0, seed, smart);
  const W = watcher();
  for (let t = 0; t < 1200 && volley.phase !== 'over'; t += DT) {
    playFrame(bot, W);
    const b = volley.ball!;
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
  holds(W);
  // (you walked back to your place every time: never put there, never a cut)
  expect(W.cuts).toBe(0);
  return { phase: volley.phase, winner: volley.winner, score: { ...volley.score }, W };
}

function stressOne(seed: number) {
  fresh(seed);
  const c = court();
  const end = seed % 2 ? 1 : -1;
  const W = watcher();
  for (let t = 0; t < 3 + (seed % 7); t += DT) {
    stepVolley(DT, makeYouFar(c.x + 30, c.z));
    world();
    check(W, false);
  }
  const [x0, z0] = [c.x + c.ux * 9 * end, c.z + c.uz * 9 * end];
  Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
  startVolley(x0, z0);
  arena.cut = false;
  resync(W);
  const bot = makeBot(x0, z0, seed, seed % 3 === 0, seed % 4 === 1);
  for (let t = 0; t < 200 && volley.on; t += DT) {
    playFrame(bot, W);
    if (volley.phase === 'over') {
      rematchVolley();
      resync(W);
    }
  }
  holds(W);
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
  }, 90000);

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
  }, 90000);

  it('keeps rallying on its own when nobody joins', () => {
    fresh(7);
    const c = court();
    const before = { ...volleyStats };
    Object.assign(s, { x: c.x + 30, z: c.z + 30 });
    const W = watcher();
    for (let t = 0; t < 240; t += DT) {
      stepVolley(DT, makeYouFar(c.x + 30, c.z + 30));
      world();
      check(W, false);
    }
    holds(W);
    const touches = volleyStats.touches - before.touches;
    const points = volleyStats.points - before.points;
    console.log(`volley pickup: ${touches} touches, ${points} points in 240 s; longest ${JSON.stringify(W.worst.phase)}`);
    expect(W.points).toBe(points);
    expect(volley.on).toBe(false);
    expect(points).toBeGreaterThan(8);
    expect(touches / points).toBeGreaterThan(2.5);
    // and it sleeps when you're far away
    Object.assign(s, { x: c.x + 400, z: c.z });
    const t0 = volleyStats.touches;
    for (let t = 0; t < 10; t += DT) stepVolley(DT, makeYouFar(c.x + 400, c.z));
    expect(volleyStats.touches).toBe(t0);
  });

  it('puts the ball in the hands of whoever holds it, and nobody holds it in play', () => {
    fresh(11);
    const c = court();
    Object.assign(s, { x: c.x + 30, z: c.z + 30 });
    let held = 0;
    let worst = 0;
    // (how long each has held it: the first moments it's still easing into their hands)
    const since = new Map<object, number>();
    for (let t = 0; t < 120; t += DT) {
      stepVolley(DT, makeYouFar(c.x + 30, c.z + 30));
      world();
      const b = volley.ball!;
      expect(heldBy.size).toBeLessThanOrEqual(1);
      for (const w of [...since.keys()]) if (!heldBy.has(w as never)) since.delete(w);
      for (const [w, hb] of heldBy) {
        expect(hb).toBe(b);
        held++;
        since.set(w, (since.get(w) ?? 0) + DT);
        // within arm's reach of the chest, once it's settled there
        if (since.get(w)! > 0.3) worst = Math.max(worst, Math.hypot(b.x - w.x, b.y - (w.y + 1.25 * w.look.size), b.z - w.z));
      }
      // a ball in flight is in nobody's hands
      if (volley.phase === 'rally' && heldBy.size) expect.fail('held in a rally');
    }
    expect(held).toBeGreaterThan(60);
    expect(worst).toBeLessThan(0.75);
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
    // (the ball to their server first, everyone to their places)
    expect(volley.phase).toBe('point');
    // you're on the −u end of the frame, whichever end you walked up to
    expect(volleyInside.local(x0, z0)[0]).toBeLessThan(0);
    // not put anywhere: the camera cuts to the court, and you're led to your place
    expect(volley.placeYou).toBeNull();
    expect(arena.cut).toBe(true);
    arena.cut = false;
    // W goes toward the net
    const [nx, nz] = volleyInside.world(0, 0);
    const fwd = [-Math.sin(arena.yaw), -Math.cos(arena.yaw)];
    expect(fwd[0] * (nx - x0) + fwd[1] * (nz - z0)).toBeGreaterThan(0);
    expect(arena.jump).toBeCloseTo(6, 5);
    // play a bit, then a rematch
    const bot = makeBot(x0, z0, 3);
    const W = watcher();
    for (let t = 0; t < 30; t += DT) playFrame(bot, W);
    rematchVolley();
    resync(W);
    expect(volley.score).toEqual({ us: 0, them: 0 });
    expect(volley.phase).toBe('point');
    expect(volley.winner).toBeNull();
    // (and it goes on, smoothly, to a serve)
    for (let t = 0; t < 12 && volley.phase === 'point'; t += DT) playFrame(bot, W);
    expect(volley.phase).not.toBe('point');
    holds(W);
    expect(W.cuts).toBe(0);
    endVolley();
    expect(volley.on).toBe(false);
    expect(arena.on).toBe(false);
    expect(volley.cue).toBeNull();
    expect(volleyInside.players().filter(Boolean).length).toBe(4);
    expect(people.length).toBe(n);
    // the four carry on
    const t0 = volleyStats.touches;
    const W2 = watcher();
    for (let t = 0; t < 30; t += DT) {
      stepVolley(DT, makeYouFar(c.x + 30, c.z));
      world();
      check(W2, false);
    }
    holds(W2);
    expect(volleyStats.touches).toBeGreaterThan(t0);
  });

  it('between points: you jog back, the ball is fetched and tossed to the server, nobody is put anywhere', () => {
    fresh(41);
    const c = court();
    const [x0, z0] = [c.x - c.ux * 9, c.z - c.uz * 9];
    Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
    startVolley(x0, z0);
    arena.cut = false;
    const bot = makeBot(x0, z0, 41);
    const W = watcher();
    let lobs = 0;
    let wasLob = false;
    let served = 0;
    let prev = volley.phase;
    let beats = 0;
    for (let t = 0; t < 400 && served < 12; t += DT) {
      playFrame(bot, W);
      const lob = volleyInside.between().lob;
      if (lob && !wasLob) lobs++;
      wasLob = lob;
      if (prev === 'point' && volley.phase === 'serve') {
        served++;
        // the server has it, and everyone's (about) in place
        const b = volley.ball!;
        const i = volleyInside.server();
        const w = volleyInside.players()[i];
        const [hx, hz] = w ? [w.x, w.z] : [bot.x, bot.z];
        expect(Math.hypot(b.x - hx, b.z - hz)).toBeLessThan(0.8);
        expect(volleyInside.between().hold).toBe(i);
      }
      if (prev !== 'point' && volley.phase === 'point') beats++;
      prev = volley.phase;
    }
    holds(W);
    console.log(`volley beats: ${beats}, serves ${served}, tosses ${lobs}; longest ${JSON.stringify(W.worst.phase)}`);
    expect(served).toBeGreaterThanOrEqual(10);
    expect(lobs).toBeGreaterThan(served / 2);
    expect(W.cuts).toBe(0);
    expect(W.worst.phase.point).toBeLessThan(9);
  }, 90000);

  it('mashing every button and wandering off: nothing jumps, nothing sticks', () => {
    for (const seed of [51, 52, 53]) {
      fresh(seed);
      const c = court();
      const [x0, z0] = [c.x + c.ux * 9, c.z + c.uz * 9];
      Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
      startVolley(x0, z0);
      arena.cut = false;
      const bot = makeBot(x0, z0, seed, false, true);
      const W = watcher();
      for (let t = 0; t < 150 && volley.on; t += DT) {
        playFrame(bot, W);
        if (volley.phase === 'over') {
          rematchVolley();
          resync(W);
        }
      }
      expect(volley.on).toBe(true);
      holds(W);
      expect(W.points).toBeGreaterThan(5);
    }
  }, 30000);

  it('joining and leaving mid-rally, from either end: no jumps', () => {
    for (const [seed, end] of [
      [61, 1],
      [62, -1],
      [63, -1],
    ]) {
      fresh(seed);
      const c = court();
      const W = watcher();
      // the four play a while
      for (let t = 0; t < 8 + seed / 10; t += DT) {
        stepVolley(DT, makeYouFar(c.x + 30, c.z));
        world();
        check(W, false);
      }
      const [x0, z0] = [c.x + c.ux * 9 * end, c.z + c.uz * 9 * end];
      Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
      startVolley(x0, z0);
      arena.cut = false;
      resync(W);
      const bot = makeBot(x0, z0, seed);
      for (let t = 0; t < 20; t += DT) playFrame(bot, W);
      // leave as soon as it's in play
      for (let t = 0; t < 20 && volley.phase !== 'rally'; t += DT) playFrame(bot, W);
      for (let t = 0; t < 0.7; t += DT) playFrame(bot, W);
      endVolley();
      resync(W);
      for (let t = 0; t < 20; t += DT) {
        stepVolley(DT, makeYouFar(bot.x, bot.z));
        world();
        check(W, false);
      }
      holds(W);
      expect(W.cuts).toBe(0);
    }
  }, 90000);

  // (a long hunt for rare trouble: VSTRESS=1 npx vitest run volley -t stress)
  // (every seed that fails, and why, not just the first)
  it.skipIf(!process.env.VSTRESS)('stress', () => {
    const base = Number(process.env.VSTRESS) > 1 ? Number(process.env.VSTRESS) : 900;
    const n = Number(process.env.VSTRESS_N) || 40;
    const failed: string[] = [];
    for (let seed = base; seed < base + n; seed++) {
      try {
        stressOne(seed);
      } catch (e) {
        failed.push(`seed ${seed}: ${(e as Error).message}`);
      }
    }
    expect(failed).toEqual([]);
  }, 3600000);

  it('wandered right off between points: put back on your mark, with a cut', () => {
    fresh(71);
    const c = court();
    const [x0, z0] = [c.x - c.ux * 9, c.z - c.uz * 9];
    Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
    startVolley(x0, z0);
    arena.cut = false;
    // stand 25 m off, keys held (not led), till the serve
    const far = volleyInside.world(-9, 26);
    const W = watcher();
    for (let t = 0; t < 14 && volley.phase === 'point'; t += DT) {
      stepVolley(DT, { ...makeYouFar(far[0], far[1]), aimX: 0.5 });
      world();
      const cut = arena.cut;
      arena.cut = false;
      check(W, cut);
    }
    expect(volley.phase).toBe('serve');
    expect(volley.placeYou).toBeTruthy();
    expect(W.cuts).toBe(1);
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

/* --- Dives, and a spike timed just right ----------------------------------------------------------- */

describe('grass doubles: dives and hammered spikes', () => {
  /** You in at (u, v), the other three reeling (so it's all yours), mid-rally */
  function alone(seed: number, u: number, v: number) {
    fresh(seed);
    const c = court();
    startVolley(c.x - c.ux * 6, c.z - c.uz * 6);
    arena.cut = false;
    for (const w of volleyInside.players()) if (w) w.react = Act.Stagger;
    const [x, z] = volleyInside.world(u, v);
    return (more: Partial<LawnYou> = {}): LawnYou => ({ ...makeYouFar(x, z), ...more });
  }
  const run = (me: LawnYou, secs: number, each?: () => void) => {
    for (let t = 0; t < secs; t += DT) {
      for (const w of volleyInside.players()) if (w) w.react = Act.Stagger;
      stepVolley(DT, me);
      each?.();
    }
  };

  it('a press as the ball comes into range is played when it gets to you: hands on it, not swung at from a stride away', () => {
    for (const [seed, speed] of [
      [61, 3.5],
      [62, 5],
    ] as const) {
      const you = alone(seed, -4, 0);
      // theirs, coming straight at you chest high from the edge of your reach
      volleyInside.place(-4, 1.5, 1.25, 0, -speed, 0.6, 2);
      const t0 = volleyStats.yourTouches;
      let far = -1;
      let frames = 0;
      // pressed at once, as it comes into range
      stepVolley(DT, you({ hit: true }));
      while (volleyStats.yourTouches === t0 && frames < 60) {
        const f = volleyInside.flight()!;
        // (where it is as this frame's played)
        far = Math.hypot(f.u + 4, f.v);
        stepVolley(DT, you());
        frames++;
      }
      // it was played, and with the ball within arm's reach (it started 1.5 m off)
      expect(volleyStats.yourTouches, `speed ${speed}`).toBe(t0 + 1);
      expect(far, `speed ${speed}`).toBeLessThan(0.85);
      expect(far, `speed ${speed}`).toBeGreaterThan(0.2);
    }
  });

  it('but a press is never lost waiting: a ball that will not come nearer in time is played where it is', () => {
    const you = alone(63, -4, 0);
    // drifting across at the edge of your reach, hardly nearer by the frame
    volleyInside.place(-4, 1.45, 1.25, 0, -0.3, 0.2, 2);
    const t0 = volleyStats.yourTouches;
    stepVolley(DT, you({ hit: true }));
    let frames = 1;
    while (volleyStats.yourTouches === t0 && frames < 60) {
      stepVolley(DT, you());
      frames++;
    }
    expect(volleyStats.yourTouches).toBe(t0 + 1);
    // (within the time a press counts for)
    expect(frames * DT).toBeLessThan(0.36);
  });

  it('a press at a ball coming down out of reach is a dive: it goes up, and you are down a moment', () => {
    const you = alone(31, -4, 0);
    const d0 = volleyStats.dives;
    // theirs, dropping 2.6 m to your right, a metre up
    volleyInside.place(-4, 2.6, 1.0, 0, 0, -4, 2);
    stepVolley(DT, you({ hit: true }));
    expect(volleyStats.dives).toBe(d0 + 1);
    expect(arena.pose).toBe('dive');
    expect(volley.down).toBe(false);
    // off your feet at once, and on the ball as your arms get there: just off the grass
    const f = volleyInside.flight()!;
    let low = f.h;
    for (let k = 0; k < 15 && volleyInside.poss().team !== 0; k++) {
      low = f.h;
      stepVolley(DT, you());
    }
    expect(low).toBeLessThan(0.55);
    expect(low).toBeGreaterThan(0.2);
    expect(f.live).toBe(true);
    expect(f.vh).toBeGreaterThan(0);
    expect(volleyInside.poss()).toMatchObject({ team: 0, touches: 1, last: volleyInside.you() });
    expect(arena.pose).toBe('dive');
    // flung at it; no legs, no jump, and presses don't count
    expect(Math.hypot(volley.pull.vx, volley.pull.vz)).toBeGreaterThan(3);
    stepVolley(DT, you({ hit: true }));
    expect(volley.down).toBe(true);
    expect(arena.run + arena.sprint + arena.jump).toBe(0);
    const t0 = volleyStats.yourTouches;
    run(you({ hit: true, alt: true }), 0.8);
    expect(volleyStats.yourTouches).toBe(t0);
    expect(volley.down).toBe(true);
    // then up again
    run(you(), 0.4);
    expect(volley.down).toBe(false);
    expect(volleyInside.dive()).toBe(0);
    expect(arena.run).toBeGreaterThan(5);
    expect(arena.jump).toBeGreaterThan(5);
    expect(volley.pull.vx).toBe(0);
  });

  it('one of you goes for it, never both: whoever is second leaves it', () => {
    let both = 0;
    let went = 0;
    for (let seed = 1; seed <= 24; seed++) {
      fresh(seed);
      const c = court();
      startVolley(c.x - c.ux * 6, c.z - c.uz * 6);
      const [x, z] = volleyInside.world(-4, -1.6);
      const you = (more: Partial<LawnYou> = {}): LawnYou => ({ ...makeYouFar(x, z), ...more });
      const mate = volleyInside.players()[volleyInside.you() === 0 ? 1 : 0]!;
      const [hx, hz] = volleyInside.world(-4.2, 3.6);
      mate.home[0] = mate.x = hx;
      mate.home[1] = mate.z = hz;
      // theirs, dropping between you
      volleyInside.place(-4, 0.9, 1.9, 0, 0, -2, 2);
      for (let k = 0; k < 40; k++) {
        stepVolley(DT, you({ hit: k === 8 || k === 14 }));
        const yours = volleyInside.dive() > 0;
        const theirs = mate.play!.move === 'dive';
        if (yours || theirs) went++;
        if (yours && theirs) both++;
      }
      endVolley();
    }
    expect(went).toBeGreaterThan(0);
    expect(both).toBe(0);
  });

  it('no dive at one too far off, too high, on its way to you, or your own', () => {
    const tries: [number, number, number, number, number, number, number][] = [
      // 4.5 m off
      [-4, 4.5, 1.0, 0, 0, -4, 2],
      // still high
      [-4, 2.6, 2.4, 0, 0, -4, 2],
      // coming right at you: the press waits for it
      [-4, 2.4, 0.9, 0, -14, -4, 2],
    ];
    for (const [k, t] of tries.entries()) {
      const you = alone(40 + k, -4, 0);
      const d0 = volleyStats.dives;
      volleyInside.place(...t);
      stepVolley(DT, you({ hit: true }));
      expect(volleyStats.dives, `case ${k}`).toBe(d0);
      expect(volley.down).toBe(false);
    }
    // your own touch coming down: no double
    const you = alone(44, -4, 0);
    const d0 = volleyStats.dives;
    volleyInside.place(-4, 2.6, 1.0, 0, 0, -4, volleyInside.you());
    stepVolley(DT, you({ hit: true }));
    expect(volleyStats.dives).toBe(d0);
    expect(volley.phase).toBe('rally');
  });

  /** A spike of yours off your partner's set, your feet `up` off the grass; how it went */
  function spikeAt(seed: number, up: number) {
    const you = alone(seed, -1.2, 0);
    const base = you();
    const me = { ...base, y: base.y + up, up, airborne: true };
    const mate = 1 - volleyInside.you();
    // the set, hanging 2.3 m over your feet, just in front of you
    volleyInside.place(-1.0, 0.1, me.y - volleyInside.groundY() + 2.3, 0, 0, -0.5, mate);
    const s0 = volleyStats.slams;
    stepVolley(DT, { ...me, hit: true });
    // (your arm gets to it a moment after the press)
    for (let k = 0; k < 3; k++) stepVolley(DT, me);
    const f = volleyInside.flight()!;
    const out = { slam: volleyStats.slams > s0, flagged: f.slam, speed: f.speed, rate: sim.rate, hot: volley.fx.hot, land: 0, top: 0, boom: false, ringOn: false, me };
    let t = 0;
    for (; t < 3 && f.live; t += DT) stepVolley(DT, makeYouFar(me.x, me.z));
    out.land = t;
    out.boom = !!volley.fx.boom;
    // (how high it comes back up off the grass; the ring still spreading 0.4 s on)
    for (let k = 0; k < 90; k++) {
      stepVolley(DT, makeYouFar(me.x, me.z));
      out.top = Math.max(out.top, f.h);
      if (k === 24) out.ringOn = !!volley.fx.boom && volley.fx.hot > 0;
    }
    return out;
  }

  it('a spike timed just right is hammered: faster, slowed for a beat, alight, and high off the grass', () => {
    const good = spikeAt(51, 0.3);
    expect(good.slam).toBe(false);
    expect(good.rate).toBe(1);
    expect(good.hot).toBe(0);
    expect(good.boom).toBe(false);
    const perfect = spikeAt(51, TOP);
    expect(perfect.slam).toBe(true);
    expect(perfect.flagged).toBe(true);
    expect(perfect.rate).toBeLessThan(0.5);
    expect(perfect.hot).toBe(1);
    expect(perfect.speed).toBeGreaterThanOrEqual(20);
    expect(perfect.land).toBeLessThan(good.land);
    expect(perfect.boom).toBe(true);
    expect(perfect.ringOn).toBe(true);
    expect(perfect.top).toBeGreaterThan(good.top + 1);
    expect(perfect.top).toBeGreaterThan(2);
    // the world's clock comes back, and the fire goes out
    console.log(`volley slam: down in ${perfect.land.toFixed(2)} s (a good one: ${good.land.toFixed(2)} s), up to ${perfect.top.toFixed(1)} m off the grass (${good.top.toFixed(1)} m), ${perfect.speed.toFixed(1)} m/s`);
    for (let k = 0; k < 120; k++) stepVolley(DT, makeYouFar(perfect.me.x, perfect.me.z));
    expect(sim.rate).toBe(1);
    expect(volley.fx.hot).toBe(0);
    expect(volley.fx.boom).toBeNull();
  });

  /** A hammered spike of yours, down in their court; the frames run on to just before its replay */
  function kill(seed: number) {
    const you = alone(seed, -1.2, 0);
    const base = you();
    const me = { ...base, y: base.y + TOP, up: TOP, airborne: true };
    // (a rally's worth of frames kept first, as there would be)
    for (let k = 0; k < 90; k++) {
      volleyInside.place(-1.0, 0.1, me.y - volleyInside.groundY() + 2.3, 0, 0, -0.5, 1 - volleyInside.you());
      stepVolley(DT, k < 89 ? me : { ...me, hit: true });
    }
    // (your arm gets to it a moment after the press)
    for (let k = 0; k < 3; k++) stepVolley(DT, me);
    expect(volleyInside.flight()!.slam).toBe(true);
    const far = makeYouFar(me.x, me.z);
    for (let k = 0; k < 400 && volleyInside.flight()!.live; k++) stepVolley(DT, far);
    expect(volley.phase).toBe('point');
    expect(volleyInside.replay().due).toBeGreaterThan(0);
    return far;
  }
  const places = () => [...volleyInside.players(), volleyInside.watcher()].map((w) => (w ? [w.x, w.z, w.y, w.yaw, w.play!.move, w.play!.t] : null));
  const ballAt = () => [volley.ball!.x, volley.ball!.y, volley.ball!.z];

  it('a hammered kill is shown again, slowed, and the game goes on from where it stopped', () => {
    const far = kill(51);
    let before: ReturnType<typeof places> | null = null;
    let ballBefore = [0, 0, 0];
    let frames = 0;
    let slowest = 1;
    let went = false;
    const score = { ...volley.score };
    for (let k = 0; k < 900; k++) {
      if (!went) {
        before = places();
        ballBefore = ballAt();
      }
      stepVolley(DT, far);
      const r = volleyInside.replay();
      if (r.on) {
        if (!went) {
          // back before the hit: the ball's up on your side again, and you're a puppet
          went = true;
          expect(volley.replay).toBe(true);
          expect(arena.puppet).not.toBeNull();
          expect(arena.cut).toBe(true);
          expect(volleyInside.local(volley.ball!.x, volley.ball!.z)[0]).toBeLessThan(0);
        }
        frames++;
        slowest = Math.min(slowest, sim.rate);
        // nothing's live: no score, no phase but the beat
        expect(volley.phase).toBe('point');
        expect(volley.score).toEqual(score);
      } else if (went) break;
    }
    expect(went).toBe(true);
    expect(frames).toBeGreaterThan(60);
    expect(slowest).toBeLessThan(0.35);
    // over: the clock's its own, and everyone's exactly where they were when it cut in
    expect(volley.replay).toBe(false);
    expect(sim.rate).toBe(1);
    expect(arena.puppet?.done ?? true).toBe(true);
    expect(places()).toEqual(before);
    expect(ballAt()).toEqual(ballBefore);
    // and the game goes on to the next serve
    arena.puppet = null;
    for (const w of volleyInside.players()) if (w) w.react = Act.None;
    const [hx, hz] = volleyInside.world(-VOLLEY.hu - 1.5, 0);
    let secs = 0;
    for (; secs < 15 && volley.phase === 'point'; secs += DT) stepVolley(DT, makeYouFar(hx, hz));
    console.log(`volley slam: ball left at ${stuckAt().match(/ball [-\d.,]+/)?.[0]}, ${secs.toFixed(1)} s to the serve`);
    expect(volley.phase, stuckAt()).toBe('serve');
  });

  /** A frame as the scene runs it: your arms' clock on with the game's */
  const frame = (me: LawnYou) => {
    stepVolley(DT, me);
    arena.poseT += DT;
  };

  it('your arms are on their way before the ball is: a pass, a set, a swing, hands up at the net', () => {
    // a pass: theirs, dropping to you; the platform's made before it's there, and waits for it
    let you = alone(120, -4, 0);
    volleyInside.place(2, 0, 2.6, -5.2, 0, 3.4, 2);
    let early = 0;
    let t0 = volleyStats.yourTouches;
    for (let k = 0; k < 200 && volleyStats.yourTouches === t0; k++) {
      frame(you());
      if (volleyStats.yourTouches === t0 && arena.pose === 'bump') {
        early++;
        expect(arena.poseT).toBeLessThan(-0.05);
      }
    }
    expect(volleyStats.yourTouches).toBe(t0 + 1);
    expect(early).toBeGreaterThan(6);
    // (the touch itself: the move taken on through it, from the moment it's struck)
    expect(arena.pose).toBe('bump');
    expect(arena.poseT).toBeGreaterThanOrEqual(0);
    expect(arena.poseT).toBeLessThan(0.05);

    // a set: your partner's pass, coming down on you; hands up before it, Q as it gets there
    you = alone(121, -3, 0);
    volleyInside.place(-3.2, 0.2, 2.2, 0.1, -0.1, 6, 1 - volleyInside.you());
    early = 0;
    t0 = volleyStats.yourTouches;
    for (let k = 0; k < 300 && volleyStats.yourTouches === t0; k++) {
      const c = volley.cue;
      frame(you({ alt: !!c && c.T - c.t < 0.05 }));
      if (volleyStats.yourTouches === t0 && arena.pose === 'set') {
        early++;
        expect(arena.poseT).toBeLessThan(-0.05);
      }
    }
    expect(volleyStats.yourTouches).toBe(t0 + 1);
    expect(early).toBeGreaterThan(6);
    expect(arena.pose).toBe('set');
    expect(arena.poseT).toBeLessThan(0.05);

    // a swing: up in the air under a ball that's yours, the arm drawn back and held till you hit it
    you = alone(122, -1.2, 0);
    const base = you();
    const up = { ...base, y: base.y + TOP, up: TOP, airborne: true };
    volleyInside.place(-1.0, 0.1, up.y - volleyInside.groundY() + 3.6, 0, 0, 0, 1 - volleyInside.you());
    early = 0;
    t0 = volleyStats.yourSpikes;
    for (let k = 0; k < 200 && volleyStats.yourSpikes === t0; k++) {
      const rel = volleyInside.flight()!.h - (up.y - volleyInside.groundY());
      frame({ ...up, hit: rel < 2.35 });
      if (volleyStats.yourSpikes === t0 && arena.pose === 'spike' && rel >= 2.35) {
        early++;
        // (held a tenth of a second short of it; this frame's step is already on the clock)
        expect(arena.poseT).toBeLessThanOrEqual(-0.1 + DT + 1e-9);
      }
    }
    expect(volleyStats.yourSpikes).toBe(t0 + 1);
    expect(early).toBeGreaterThan(6);
    expect(arena.pose).toBe('spike');
    expect(arena.poseT).toBeGreaterThanOrEqual(-0.03);
    expect(arena.poseT).toBeLessThan(0.05);

    // hands up at the net: from the press, before theirs gets there, and on over it as it does
    you = alone(123, -0.5, 0);
    const b1 = you();
    const net = { ...b1, y: b1.y + 0.8, up: 0.8, airborne: true };
    volleyInside.place(2.0, 0, 3.0, -9, 0, 0, 2);
    const b0 = volleyStats.blocks;
    early = 0;
    for (let k = 0; k < 60 && volleyStats.blocks === b0; k++) {
      frame({ ...net, alt: k % 8 === 0 });
      if (volleyStats.blocks === b0 && arena.pose === 'block') early++;
    }
    expect(volleyStats.blocks).toBe(b0 + 1);
    expect(early).toBeGreaterThan(6);
    expect(arena.pose).toBe('block');
    expect(arena.poseT).toBeGreaterThan(0.05);
  });

  it('a swing at nothing plays out, and your arms come down', () => {
    const you = alone(124, -1.2, 0);
    const base = you();
    const up = { ...base, y: base.y + TOP, up: TOP, airborne: true };
    // (yours, but you never press)
    volleyInside.place(-1.0, 0.1, up.y - volleyInside.groundY() + 3.6, 0, 0, 0, 1 - volleyInside.you());
    let swung = false;
    for (let k = 0; k < 240; k++) {
      frame(k < 70 ? up : you());
      if (arena.pose === 'spike') swung = true;
    }
    expect(swung).toBe(true);
    expect(arena.pose).not.toBe('spike');
  });

  it('names whoever blocked it, not the pair of them', () => {
    let named = '';
    for (let seed = 200; seed < 260 && !named; seed++) {
      const you = alone(seed, -1.2, 0);
      const base = you();
      const me = { ...base, y: base.y + TOP, up: TOP, airborne: true };
      // one of them up at the net in front of you, hands up
      const w = volleyInside.players()[2]!;
      const [x, z] = volleyInside.world(0.3, 0.1);
      Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, react: 0, hop: 0.5 });
      w.home[0] = x;
      w.home[1] = z;
      volleyInside.raise(2, 0.8);
      volleyInside.place(-1.0, 0.1, me.y - volleyInside.groundY() + 2.3, 0, 0, -0.5, 1 - volleyInside.you());
      stepVolley(DT, { ...me, hit: true });
      for (let k = 0; k < 20 && !named; k++) {
        w.hop = 0.5;
        stepVolley(DT, me);
        if (volley.banner?.text.startsWith('Blocked by')) named = volley.banner.text;
      }
    }
    expect(named).not.toBe('');
    expect(named).not.toContain('&');
    expect(volley.them).toContain(named.replace('Blocked by ', ''));
  });

  it('a block of yours stuffed down into their court is shown again too', () => {
    let stuffed = 0;
    let softened = 0;
    for (let seed = 70; seed < 110 && stuffed < 3; seed++) {
      const you = alone(seed, -0.5, 0);
      const base = you();
      const me = { ...base, y: base.y + 0.8, up: 0.8, airborne: true };
      // (a rally's worth of frames kept first, with you up at the net, hands up)
      for (let k = 0; k < 90; k++) {
        volleyInside.place(3, 0, 2.9, 0, 0, 0, 2);
        stepVolley(DT, me);
      }
      // theirs, hit flat at your hands
      volleyInside.place(0.5, 0, 2.75, -9, 0, 0, 2);
      const b0 = volleyStats.blocks;
      for (let k = 0; k < 6 && volleyStats.blocks === b0; k++) stepVolley(DT, { ...me, alt: true });
      expect(volleyStats.blocks, `seed ${seed}`).toBe(b0 + 1);
      const f = volleyInside.flight()!;
      const down = f.kind === 'block' && f.vu > 0 && f.vh < 0;
      // (stuffed: alight, and the world slowed for a beat)
      expect(f.slam).toBe(down);
      expect(sim.rate < 1).toBe(down);
      const far = makeYouFar(me.x, me.z);
      for (let k = 0; k < 400 && f.live; k++) stepVolley(DT, far);
      const point = volley.phase === 'point' && volley.banner?.text.startsWith('Stuff block');
      if (!down || !point) {
        // (softened, off your hands and out, or one of them got to it: no replay)
        softened++;
        expect(volleyInside.replay().due).toBe(-1);
        continue;
      }
      stuffed++;
      // hammered down: the ring where it hit, and on its way back up, high
      expect(volley.fx.boom).not.toBeNull();
      expect(volleyInside.flight()!.vh).toBeGreaterThan(7);
      expect(volleyInside.replay().due).toBeGreaterThan(0);
      let shown = false;
      for (let k = 0; k < 900; k++) {
        stepVolley(DT, far);
        if (volleyInside.replay().on) shown = true;
        else if (shown) break;
      }
      expect(shown).toBe(true);
      expect(volley.replay).toBe(false);
      expect(sim.rate).toBe(1);
      arena.puppet = null;
    }
    expect(stuffed).toBe(3);
    expect(softened).toBeGreaterThan(0);
  });

  it('every point you win outright is shown again, whatever you press after it, and nobody else’s is', () => {
    const n = { yours: 0, shown: 0, others: 0, wrong: 0 };
    const kinds: Record<string, number> = {};
    for (let seed = 1; seed <= 4; seed++) {
      fresh(60 + seed);
      const c = court();
      const [x0, z0] = [c.x - c.ux * 6, c.z - c.uz * 6];
      Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
      startVolley(x0, z0);
      arena.cut = false;
      const bot = makeBot(x0, z0, seed, true);
      let gen = -1;
      // your last hit (jumped for, a serve, or a block stuffed down), and how often they've had it since
      let mine: string | null = null;
      let theirs = 0;
      let due: { yours: boolean; how: string; t: number } | null = null;
      let phase = volley.phase as string;
      let k = 0;
      for (let t = 0; t < 400 && volley.phase !== 'over'; t += DT) {
        const me = botFrame(bot);
        // (every key, over and over, once it's down)
        if (volley.phase === 'point' && !volley.replay) {
          me.hit = k % 3 === 0;
          me.alt = k % 4 === 0;
        }
        k++;
        const f = volleyInside.flight()!;
        const you = volleyInside.you();
        stepVolley(DT * sim.rate, me);
        if (f.gen !== gen && volley.phase !== 'serve') {
          gen = f.gen;
          const team = f.by < 0 ? -1 : volleyInside.teams()[f.by];
          if (f.by === you && (f.kind === 'serve' || (f.kind === 'spike' && me.airborne) || (f.kind === 'block' && f.slam))) [mine, theirs] = [f.kind, 0];
          else if (f.kind === 'block') void 0;
          else if (team === 0 || ++theirs > 1) mine = null;
        }
        afterFrame(bot);
        world();
        arena.cut = false;
        const now = volley.phase as string;
        if (phase === 'rally' && now !== 'rally') {
          const won = volleyInside.poss() && volley.banner?.tone === 'good';
          due = { yours: !!won && !!mine, how: mine ?? '-', t: 0 };
          mine = null;
        }
        phase = now;
        if (due) {
          due.t += DT * sim.rate;
          if (volley.replay || due.t > 1.4) {
            if (due.yours) {
              n.yours++;
              kinds[due.how] = (kinds[due.how] ?? 0) + 1;
              if (volley.replay) n.shown++;
            } else {
              n.others++;
              if (volley.replay) n.wrong++;
            }
            due = null;
          }
        }
      }
      endVolley();
    }
    console.log(`volley highlights: ${n.shown} of ${n.yours} of yours shown ${JSON.stringify(kinds)}, ${n.wrong} of ${n.others} others`);
    expect(n.yours).toBeGreaterThan(12);
    expect(n.shown).toBe(n.yours);
    expect(n.wrong).toBe(0);
  });

  it('the kill that wins the match is shown again before the result', () => {
    for (const DT2 of [DT, 1 / 144, 1 / 240]) {
      const you = alone(53, -1.2, 0);
      volleyInside.score(volley.to - 1, 3);
      const base = you();
      const me = { ...base, y: base.y + TOP, up: TOP, airborne: true };
      for (let k = 0; k < 1.5 / DT2; k++) {
        volleyInside.place(-1.0, 0.1, me.y - volleyInside.groundY() + 2.3, 0, 0, -0.5, 1 - volleyInside.you());
        stepVolley(DT2, k + 1 < 1.5 / DT2 ? me : { ...me, hit: true });
      }
      // (your arm gets to it a moment after the press)
      for (let k = 0; k < Math.ceil(0.05 / DT2 - 1e-6); k++) stepVolley(DT2, me);
      expect(volleyInside.flight()!.slam).toBe(true);
      const hit = volleyInside.replay().clock;
      const far = makeYouFar(me.x, me.z);
      let shown = false;
      let from = 0;
      // (the frames come as fast as the screen's, and slower with the world: real time times the rate)
      for (let k = 0; k < 20 / DT2 && volley.phase !== 'over'; k++) {
        stepVolley(DT2 * sim.rate, far);
        const r = volleyInside.replay();
        if (r.on && !shown) {
          shown = true;
          from = r.t0;
        }
        if (r.on) expect(volley.winner).toBeNull();
      }
      expect(shown, `at ${Math.round(1 / DT2)} a second`).toBe(true);
      // (all of the run-up kept, however many frames a second)
      expect(hit - from, `at ${Math.round(1 / DT2)} a second`).toBeGreaterThan(1);
      expect(volley.phase).toBe('over');
      expect(volley.winner).toBe('us');
      expect(volleyInside.replay().on).toBe(false);
      arena.puppet = null;
      endVolley();
    }
  });

  it('a press skips the replay; leaving in the middle of one ends it', () => {
    const far = kill(51);
    for (let k = 0; k < 200 && !volleyInside.replay().on; k++) stepVolley(DT, far);
    expect(volleyInside.replay().on).toBe(true);
    // (not at once: a press meant for the rally doesn't throw it away)
    stepVolley(DT, { ...far, hit: true });
    expect(volleyInside.replay().on).toBe(true);
    for (let k = 0; k < 40; k++) stepVolley(DT, far);
    stepVolley(DT, { ...far, hit: true });
    expect(volleyInside.replay().on).toBe(false);
    expect(sim.rate).toBe(1);
    arena.puppet = null;

    const far2 = kill(52);
    for (let k = 0; k < 200 && !volleyInside.replay().on; k++) stepVolley(DT, far2);
    expect(volleyInside.replay().on).toBe(true);
    endVolley();
    expect(volleyInside.replay().on).toBe(false);
    expect(volley.replay).toBe(false);
    expect(sim.rate).toBe(1);
    arena.puppet = null;
  });

  /** Up at the net, their ball held at their hitter's hand a while, then struck at you; the press
      `lead` seconds before it's at your hands (none: −1). Each frame till it's met, or 0.4 s on */
  function spiked(seed: number, lead: number, each?: (left: number) => void) {
    const you = alone(seed, -0.55, 0);
    const base = you();
    const me = { ...base, y: base.y + 0.8, up: 0.8, airborne: true };
    const b0 = volleyStats.blocks;
    // (from its hand to yours: about a metre, at a spike's speed)
    const fly = 1.02 / 16;
    let pressed = false;
    for (let k = 0; k < 60 + 24 && volleyStats.blocks === b0; k++) {
      const left = (60 - k) * DT + fly;
      if (k <= 60) {
        volleyInside.place(1.15, 0.15, 3.0, k < 60 ? 0 : -16, 0, k < 60 ? 0 : -3, 2);
        volleyInside.flight()!.kind = 'spike';
      }
      const alt: boolean = lead >= 0 && !pressed && left <= lead;
      pressed ||= alt;
      // (you're on the grass till half a second before it's struck)
      frame(k < 30 ? base : { ...me, alt });
      each?.(left);
    }
    return { me, base, blocked: volleyStats.blocks > b0 };
  }

  it('blocking, your hands are over the net when the ball gets to them, however late you press', () => {
    for (const lead of [0.3, 0.12, 0.06, 0.03]) {
      const { blocked } = spiked(140, lead, (left) => {
        // up by your forehead as soon as you're up at the net, and no further till you press
        if (left > 0.32 && left < 0.4) {
          expect(arena.pose, `${lead}`).toBe('block');
          expect(arena.poseT).toBeLessThanOrEqual(0 + DT + 1e-9);
        }
      });
      expect(blocked, `${lead}`).toBe(true);
      expect(arena.pose, `${lead}`).toBe('block');
      // (all the way up: lawnMoves.ts, the block's third key)
      expect(arena.poseT, `${lead}`).toBeGreaterThanOrEqual(0.16);
      // met at your hands, not half a metre in front of them, and on their side of the net
      const [u] = volleyInside.local(arena.touch.x, arena.touch.z);
      expect(u, `${lead}`).toBeGreaterThan(-0.11);
      expect(u, `${lead}`).toBeLessThan(0.05);
      expect(arena.touch.hand).toBe(0);
      expect(arena.touch.w).toBeGreaterThan(0.9);
    }
  });

  it('up at the net but never pressing: no block, and your hands come down without going up over it', () => {
    let most = -1;
    const { base, blocked } = spiked(141, -1, () => {
      if (arena.pose === 'block') most = Math.max(most, arena.poseT);
    });
    expect(blocked).toBe(false);
    for (let k = 0; k < 40; k++) {
      frame(base);
      if (arena.pose === 'block') most = Math.max(most, arena.poseT);
    }
    expect(most).toBeGreaterThanOrEqual(0);
    expect(most).toBeLessThan(0.05);
    expect(arena.pose).not.toBe('block');
  });

  it('a block shown again has your hands up before the ball is there, and has them on it', () => {
    let shown = 0;
    for (let seed = 142; seed < 190 && !shown; seed++) {
      // (the latest of presses: live, they get there with the ball)
      const { me, blocked } = spiked(seed, 0.03);
      expect(blocked).toBe(true);
      const hit = volleyInside.replay().clock;
      const far = makeYouFar(me.x, me.z);
      run(far, 1.6);
      if (volleyInside.replay().due < 0 && !volleyInside.replay().on) continue;
      let last = -9;
      let on = 0;
      for (let k = 0; k < 900; k++) {
        stepVolley(DT * sim.rate, far);
        const r = volleyInside.replay();
        if (!r.on) {
          if (shown) break;
          continue;
        }
        shown++;
        const t = r.t - hit;
        if (t > -0.24 && t < 0.1) {
          expect(arena.pose, `at ${t.toFixed(3)}`).toBe('block');
          // (up they go, never back down and up again)
          expect(arena.poseT, `at ${t.toFixed(3)}`).toBeGreaterThanOrEqual(last - 1e-9);
          last = arena.poseT;
        }
        if (t > -0.06 && t < 0.1) expect(arena.poseT, `at ${t.toFixed(3)}`).toBeGreaterThanOrEqual(0.155);
        if (Math.abs(t) < 0.02 && arena.touch.w > 0.9 && arena.touch.hand === 0) on++;
      }
      expect(on).toBeGreaterThan(0);
      arena.puppet = null;
    }
    expect(shown).toBeGreaterThan(30);
  });

  it('leaving mid-slam puts the clock back', () => {
    const you = alone(61, -1.2, 0);
    const base = you();
    const me = { ...base, y: base.y + TOP, up: TOP, airborne: true };
    volleyInside.place(-1.0, 0.1, me.y - volleyInside.groundY() + 2.3, 0, 0, -0.5, 1 - volleyInside.you());
    stepVolley(DT, { ...me, hit: true });
    // (slowed already, to see the swing; and leaving then puts it back too)
    expect(sim.rate).toBeLessThan(1);
    for (let k = 0; k < 3; k++) stepVolley(DT, me);
    expect(volleyInside.flight()!.slam).toBe(true);
    expect(sim.rate).toBeLessThan(1);
    endVolley();
    expect(sim.rate).toBe(1);
    expect(volley.fx.hot).toBe(0);
  });
});

describe("the volleyball's spin", () => {
  /** What it turned by this frame (rad/s, about each axis), from how it's drawn */
  function turner() {
    const b = volley.ball!;
    const was = b.q.clone();
    return (): [number, number, number] => {
      const d = b.q.clone().multiply(was.invert());
      was.copy(b.q);
      if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
      const s = Math.hypot(d.x, d.y, d.z);
      const a = s > 1e-9 ? (2 * Math.atan2(s, d.w)) / s / DT : 0;
      return [d.x * a, d.y * a, d.z * a];
    };
  }

  /** the four at it, nobody near */
  const play = () => {
    const c = court();
    Object.assign(s, { x: c.x + 30, z: c.z });
    stepVolley(DT, makeYouFar(c.x + 30, c.z));
    world();
  };

  it('each touch sends it off turning its own way, and it is still in the hand', () => {
    fresh(7);
    const seen: Record<string, number[]> = {};
    const turned = turner();
    let kind = '';
    let since = 0;
    let rolled = 0;
    let rolling = 0;
    let slip = 0;
    for (let t = 0; t < 240; t += DT) {
      play();
      const f = volleyInside.flight()!;
      const w = turned();
      const spin = Math.hypot(...w);
      expect(spin).toBeLessThan(30.5);
      const at = volleyInside.between();
      const k = volley.phase === 'rally' && f.live ? `${f.kind} ${f.gen}` : at.hold >= 0 && !at.lob && volley.phase === 'point' ? 'held' : 'other';
      since = k === kind ? since + 1 : 0;
      kind = k;
      const [x0, z0] = volleyInside.world(0, 0);
      const [x1, z1] = volleyInside.world(f.vu, f.vv);
      const [vx, vz] = [x1 - x0, z1 - z0];
      const v = Math.hypot(vx, vz);
      // how fast its top goes the way it's going (+: topspin), over its size
      const over = v > 0.03 ? (w[2] * -vx + w[0] * vz) / v : 0;
      if (k === 'held' && since > 20) (seen.held ??= []).push(spin);
      else if (k !== 'other' && k !== 'held' && since > 2 && !f.netted) (seen[f.kind] ??= []).push(over);
      // on the grass: it rolls, not slid along
      if (volley.phase === 'point' && at.hold < 0 && !at.lob && f.vh === 0 && v > 0.03) {
        // (it takes a moment to grip, coming down spinning)
        if (++rolled > 12) {
          rolling++;
          slip = Math.max(slip, Math.abs(over * volley.ball!.r - v));
        }
      } else rolled = 0;
    }
    const mid = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1];
    expect(mid(seen.spike)).toBeGreaterThan(15);
    expect(Math.min(...seen.spike)).toBeGreaterThan(8);
    expect(mid(seen.pass)).toBeGreaterThan(3);
    expect(mid(seen.set)).toBeLessThan(-3);
    expect(Math.max(...seen.set)).toBeLessThan(-1);
    expect(Math.abs(mid(seen.serve))).toBeLessThan(5);
    expect(Math.abs(mid(seen.serve))).toBeGreaterThan(1);
    expect(Math.max(...seen.held)).toBeLessThan(0.1);
    expect(rolling).toBeGreaterThan(100);
    // (m/s, between the grass and the bottom of the ball)
    expect(slip).toBeLessThan(0.35);
  });

  it('is only how it looks: the same rally, seeded the same, is played the same', () => {
    // (it takes no numbers from the game's dice)
    fresh(11);
    const real = Math.random;
    let asked = 0;
    Math.random = () => (asked++, real());
    for (let t = 0; t < 20; t += DT) play();
    const n = asked;
    const at = [volley.ball!.x, volley.ball!.y, volley.ball!.z];
    fresh(11);
    volley.ball!.wx = volley.ball!.wy = volley.ball!.wz = 25;
    for (let t = 0; t < 20; t += DT) play();
    expect(n).toBeGreaterThan(0);
    expect([volley.ball!.x, volley.ball!.y, volley.ball!.z]).toEqual(at);
  });
});

function makeYouFar(x: number, z: number): LawnYou {
  return { x, y: groundAt(x, z), z, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };
}
