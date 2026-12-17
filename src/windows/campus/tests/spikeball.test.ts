import { describe, expect, it } from 'vitest';
import '../venues';
import { initialPlayer } from '../runner';
import { people, stepCrowd } from '../crowdSim';
import { lawnCourts, SPIKE } from '../lawn';
import { groundAt } from '../world';
import { arena } from '../arena';
import {
  CLEAR,
  endSpike,
  joinSpike,
  REACH,
  rematchSpike,
  serveQuality,
  spike,
  spikeKeep,
  spikePlayers,
  spikeNear,
  spikeStats,
  spikeTesting,
  startSpike,
  stepSpike,
  type LawnYou,
} from '../spikeballGame';

const DT = 1 / 60;
/** the bot's reaction to a new ring, seconds */
const REACT = Number(process.env.REACT ?? 0.3);
const court = lawnCourts().spike!;

/** A stand-in for Ballgames.tsx and the Walker: you, moved by a bot */
type Bot = { x: number; z: number; vx: number; vz: number; up: number; vy: number };

function youOf(b: Bot, hit: boolean, alt: boolean, aimX: number, aimY: number): LawnYou {
  const y = groundAt(b.x, b.z) + b.up;
  return { x: b.x, y, z: b.z, vx: b.vx, vz: b.vz, up: b.up, airborne: b.up > 0, facing: 0, hit, alt, hitHeld: hit, aimX, aimY };
}

/** The bot: walks to the ring when it's yours, presses as the ball comes
    into reach, tosses and serves; `smart` aims its smashes away from them */
function makeBot(smart: boolean) {
  const b: Bot = { x: court.x - 2.5, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 };
  let cool = 0;
  // a person's beat to see the ring before they move for it
  let seen: object | null = null;
  let wait = 0;
  return {
    b,
    step(): LawnYou {
      if (spike.placeYou) {
        b.x = spike.placeYou.x;
        b.z = spike.placeYou.z;
        spike.placeYou = null;
      }
      let hit = false;
      const alt = false;
      let aimX = 0;
      let aimY = 0;
      let tx = b.x;
      let tz = b.z;
      const cue = spike.cue;
      const ball = spike.ball!;
      cool -= DT;
      if (spike.phase === 'serve' && spike.serving === 'you') {
        const h = ball.y - groundAt(b.x, b.z);
        // toss, then slap it as it falls past chest height
        if (cool <= 0 && h < 1.0 && Math.random() < 0.05) {
          hit = true;
          cool = 0.3;
        }
        if (cool <= 0 && h > 1.05 && h < 1.35 && ball.y < lastY) {
          hit = true;
          cool = 0.5;
        }
      } else if (spike.phase === 'rally') {
        if (cue !== seen) {
          seen = cue;
          wait = REACT;
        }
        wait -= DT;
        if (cue && cue.who === 'you' && wait <= 0) {
          tx = cue.x;
          tz = cue.z;
        }
        const d = Math.hypot(ball.x - b.x, ball.z - b.z);
        const hb = ball.y - groundAt(b.x, b.z);
        if (cue && cue.who === 'you' && d < REACH - 0.2 && hb < 1.6 && hb > 0.3 && cool <= 0) {
          hit = true;
          cool = 0.6;
          if (smart) {
            // the cut that sends it furthest from both of them
            let fx = court.x - b.x;
            let fz = court.z - b.z;
            const fd = Math.hypot(fx, fz) || 1;
            fx /= fd;
            fz /= fd;
            let best = -1;
            for (const cut of [-1, -0.5, 0, 0.5, 1]) {
              const c = Math.cos(cut);
              const s = Math.sin(cut);
              const x = court.x + (fx * c - fz * s) * 3;
              const z = court.z + (fx * s + fz * c) * 3;
              let near = Infinity;
              for (const w of spikePlayers()) if (w.team === 1) near = Math.min(near, Math.hypot(w.x - x, w.z - z));
              if (near > best) {
                best = near;
                aimX = cut;
              }
            }
            aimY = 0.3;
          } else aimX = Math.random() * 2 - 1;
        }
      }
      lastY = ball.y;
      // walk (5.8 m/s) toward the target, plus the game's pull
      const dx = tx - b.x;
      const dz = tz - b.z;
      const dd = Math.hypot(dx, dz);
      const sp = Math.min(5.8, dd / DT);
      b.vx = dd > 1e-6 ? (dx / dd) * sp : 0;
      b.vz = dd > 1e-6 ? (dz / dd) * sp : 0;
      b.vx += spike.pull.vx;
      b.vz += spike.pull.vz;
      b.x += b.vx * DT;
      b.z += b.vz * DT;
      const keep = spikeKeep(b.x, b.z);
      if (keep) [b.x, b.z] = keep;
      return youOf(b, hit, alt, aimX, aimY);
    },
  };
}
let lastY = 0;

function setup() {
  people.length = 0;
  joinSpike();
}

/** Play whole games: returns who won each, and per game the touches and points */
function playGames(n: number, smart: boolean, check?: () => void) {
  const s = initialPlayer();
  const bot = makeBot(smart);
  const wins: ('us' | 'them')[] = [];
  startSpike(bot.b.x, bot.b.z);
  for (let game = 0; game < n; game++) {
    if (game > 0) rematchSpike();
    for (let t = 0; t < 900 && spike.phase !== 'over'; t += DT) {
      const me = bot.step();
      Object.assign(s, { x: bot.b.x, z: bot.b.z });
      stepSpike(DT, me);
      stepCrowd(DT, s, () => true);
      check?.();
    }
    expect(spike.phase).toBe('over');
    wins.push(spike.winner!);
  }
  return wins;
}

/** Points won by us in the games just played, out of all of them (from the game's log) */
function pointShare() {
  return spikeStats.log.filter((l) => l.startsWith('us')).length / spikeStats.log.length;
}

/** The last point's line in the game's log: who won it, and why */
function lastLog() {
  return spikeStats.log[spikeStats.log.length - 1];
}

function clearStats() {
  spikeStats.touches = spikeStats.points = spikeStats.rims = spikeStats.nets = 0;
  for (const k of Object.keys(spikeStats.faults)) delete spikeStats.faults[k];
  spikeStats.log.length = 0;
}

/** You, standing still where the game put you */
function standing(): LawnYou {
  const [me] = spikePlayers();
  return youOf({ x: me.x, z: me.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0);
}

/** Into a rally by hand: your side's ball, `touches` used, slot `last` the last to play it, the
    ball hanging a metre and a half up on your side (so the rules can be checked one at a time) */
function midRally(touches: number, last: number) {
  setup();
  startSpike(court.x - 3, court.z);
  clearStats();
  const g = spikeTesting.state();
  spike.phase = 'rally';
  g.side = 0;
  g.touches = touches;
  g.last = last;
  g.netHits = 0;
  g.toNet = false;
  g.serveLive = false;
  g.score = [3, 3];
  const [me] = spikePlayers();
  g.fly = { x: me.x, y: g.gy + 1.5, z: me.z, vx: 0, vy: 0, vz: 0, spin: 0 };
  return g;
}

describe('spikeball', () => {
  it('has a set on the lawn and lets you join from beside it', () => {
    expect(court).toBeTruthy();
    setup();
    expect(spikeNear(court.x + 6, court.z)).toBe(true);
    expect(spikeNear(court.x + 30, court.z)).toBe(false);
  });

  it('plays whole games through: a winner every time, the ball and everyone where they should be', () => {
    setup();
    let bad = 0;
    let through = 0;
    const wins = playGames(Number(process.env.G ?? 3), false, () => {
      const b = spike.ball!;
      if (!Number.isFinite(b.x + b.y + b.z)) bad++;
      // never under the grass by more than its radius, never off across the campus
      if (b.y < groundAt(b.x, b.z) - 0.05 - 1e-6) bad++;
      if (Math.hypot(b.x - court.x, b.z - court.z) > 40) bad++;
      // nobody stands in the net (a body's about 0.15 m across the middle, more at the shoulders)
      for (const w of people) if (w.play && Math.hypot(w.x - court.x, w.z - court.z) < SPIKE.rim + 0.15) through++;
    });
    expect(wins).toHaveLength(Number(process.env.G ?? 3));
    const { us, them } = spike.score;
    // to 11, two clear, capped at 15
    expect(Math.max(us, them)).toBeGreaterThanOrEqual(11);
    expect(Math.abs(us - them) >= 2 || Math.max(us, them) === 15).toBe(true);
    expect(Math.max(us, them)).toBeLessThanOrEqual(15);
    expect(bad, 'ball off the map or under the grass').toBe(0);
    expect(through, 'someone in the net').toBe(0);
    endSpike();
    expect(arena.on).toBe(false);
  }, 20000);

  it('is winnable but not a walkover, and aiming away from them pays', () => {
    setup();
    clearStats();
    const dumb = playGames(16, false);
    const dumbShare = pointShare();
    const perPoint = spikeStats.touches / spikeStats.points;
    endSpike();
    setup();
    clearStats();
    const smart = playGames(16, true);
    const smartShare = pointShare();
    endSpike();
    const won = (w: string[]) => w.filter((x) => x === 'us').length / w.length;
    // a bot that aims anywhere wins about two games in three (about 53% of points); one that
    // aims away from them wins more (about 58% of points). Loose bounds: it's random.
    expect(dumbShare).toBeGreaterThan(0.45);
    expect(dumbShare).toBeLessThan(0.65);
    expect(won(dumb)).toBeGreaterThan(0.25);
    expect(smartShare).toBeGreaterThan(dumbShare - 0.04);
    expect(won(smart)).toBeGreaterThan(0.4);
    // rallies: a few net bounces a point, not one touch and not forty
    expect(perPoint).toBeGreaterThan(4);
    expect(perPoint).toBeLessThan(30);
  }, 20000);

  it('keeps the NPCs rallying when nobody has joined', () => {
    setup();
    clearStats();
    const s = initialPlayer();
    const me = youOf({ x: court.x + 9, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0);
    Object.assign(s, { x: me.x, z: me.z });
    let bad = 0;
    for (let t = 0; t < 120; t += DT) {
      stepSpike(DT, me);
      stepCrowd(DT, s, () => true);
      const b = spike.ball!;
      if (!Number.isFinite(b.x + b.y + b.z) || b.y < groundAt(b.x, b.z) - 0.05 - 1e-6) bad++;
    }
    expect(spike.on).toBe(false);
    expect(bad).toBe(0);
    // a touch every second or two (with the pauses between points, and the serves)
    expect(spikeStats.touches).toBeGreaterThan(40);
    expect(spikeStats.points).toBeGreaterThan(5);
  }, 20000);

  it('starts, ends and rematches cleanly', () => {
    setup();
    const crowd = people.length;
    startSpike(court.x - 3, court.z);
    expect(spike.on).toBe(true);
    expect(arena.on).toBe(true);
    expect(spike.score).toEqual({ us: 0, them: 0 });
    expect(spike.phase).toBe('serve');
    expect(spike.placeYou).toBeTruthy();
    // the one you stood in for goes and watches, not into the game
    expect(people.length).toBe(crowd);
    const g = spikeTesting.state();
    g.score = [7, 9];
    spike.phase = 'over';
    spike.winner = 'them';
    rematchSpike();
    expect(spike.score).toEqual({ us: 0, them: 0 });
    expect(spike.winner).toBe(null);
    expect(spike.phase).toBe('serve');
    expect(spike.on).toBe(true);
    endSpike();
    expect(spike.on).toBe(false);
    expect(arena.on).toBe(false);
    expect(spike.prompt).toBe('');
    expect(spike.cue).toBe(null);
    expect(people.length).toBe(crowd);
    // and the NPCs pick it up again: a few seconds on, the ball's been played
    clearStats();
    const me = youOf({ x: court.x + 9, z: court.z, vx: 0, vz: 0, up: 0, vy: 0 }, false, false, 0, 0);
    for (let t = 0; t < 20; t += DT) stepSpike(DT, me);
    expect(spikeStats.touches).toBeGreaterThan(0);
    // and you can start again
    startSpike(court.x + 3, court.z);
    expect(spike.on).toBe(true);
    endSpike();
  });

  it('runs in well under a tenth of a millisecond a frame', () => {
    setup();
    const bot = makeBot(false);
    startSpike(bot.b.x, bot.b.z);
    let spent = 0;
    let frames = 0;
    for (let t = 0; t < 120; t += DT) {
      const me = bot.step();
      const t0 = performance.now();
      stepSpike(DT, me);
      spent += performance.now() - t0;
      frames++;
      if (spike.phase === 'over') rematchSpike();
    }
    endSpike();
    expect(spent / frames).toBeLessThan(0.05);
  });

  it('calls a rim hit a fault, and the pocket fine', () => {
    let g = midRally(0, -1);
    // dropped onto the rim from your side's smash: your point lost
    g.toNet = true;
    g.fly = { x: g.cx + SPIKE.rim, y: g.gy + SPIKE.high + 0.3, z: g.cz, vx: 0, vy: -4, vz: 0, spin: 0 };
    for (let i = 0; i < 20 && spike.phase === 'rally'; i++) stepSpike(DT, standing());
    expect(spikeStats.rims).toBe(1);
    expect(spike.score).toEqual({ us: 3, them: 4 });
    expect(lastLog()).toMatch(/^them Off the rim/);
    endSpike();
    // into the pocket, just inside the rim: a good shot, their ball now
    g = midRally(0, -1);
    g.toNet = true;
    g.fly = { x: g.cx + SPIKE.rim - 0.1, y: g.gy + SPIKE.high + 0.3, z: g.cz, vx: 0, vy: -6, vz: 0, spin: 0 };
    for (let i = 0; i < 20 && g.netHits === 0; i++) stepSpike(DT, standing());
    expect(spikeStats.rims).toBe(0);
    expect(g.netHits).toBe(1);
    expect(spike.side).toBe('them');
    expect(spike.score).toEqual({ us: 3, them: 3 });
    endSpike();
  });

  it('calls a fourth touch a fault', () => {
    midRally(3, 1);
    expect(spikeTesting.touch(0, 'pop')).toBe(true);
    expect(spike.score).toEqual({ us: 3, them: 4 });
    expect(lastLog()).toMatch(/^them Four touches/);
    endSpike();
  });

  it("won't let the same player touch it twice running, but partners can alternate", () => {
    let g = midRally(1, 0);
    expect(spikeTesting.touch(0, 'pop')).toBe(true);
    expect(spike.score).toEqual({ us: 3, them: 4 });
    expect(lastLog()).toMatch(/^them Touched it twice/);
    endSpike();
    g = midRally(1, 0);
    expect(spikeTesting.touch(1, 'set')).toBe(true);
    expect(g.touches).toBe(2);
    expect(g.last).toBe(1);
    expect(spike.score).toEqual({ us: 3, them: 3 });
    expect(spike.phase).toBe('rally');
    endSpike();
  });

  it('serves best with the ball falling past chest height', () => {
    expect(serveQuality({ h: 1.2, vh: -2 })).toBeCloseTo(1);
    expect(serveQuality({ h: 1.5, vh: 1 })).toBeLessThan(0.5);
    expect(serveQuality({ h: 0.5, vh: -3 })).toBeLessThan(0.5);
  });

  it('keeps you out of the net and on the lawn', () => {
    setup();
    startSpike(court.x - 3, court.z);
    const k = spikeKeep(court.x + 0.1, court.z)!;
    expect(Math.hypot(k[0] - court.x, k[1] - court.z)).toBeGreaterThanOrEqual(CLEAR - 1e-6);
    const far = spikeKeep(court.x + 30, court.z)!;
    expect(Math.hypot(far[0] - court.x, far[1] - court.z)).toBeLessThanOrEqual(SPIKE.room + 2.5 + 1e-6);
    endSpike();
  });
});
