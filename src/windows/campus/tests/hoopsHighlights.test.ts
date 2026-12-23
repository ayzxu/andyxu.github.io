/* What's shown again in the 2-on-2, and that it always is: any dunk,
   whoever's, a three of your side's, a perfect one of yours, the winner and
   a block of yours spiked into the floor, with somebody hitting every key
   there is. And the ball's never won by running into whoever has it. */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { Act, bumpPeople, stopBy, type Person } from '../crowdSim';
import { endMatch, inBounds, match, sideOf, standsFirm, TARGET, toWorld } from '../hoopsGame';
import { arena, setPose } from '../arena';
import { sim } from '../sim';
import { floorAt } from '../world';
import { DT, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);
afterEach(() => {
  endMatch();
  sim.rate = 1;
});

function live(court: number, seed: number): Bot {
  const bot = startBotGame(court, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  return bot;
}

/** a player put somewhere, standing */
function put(w: Person, x: number, z: number) {
  Object.assign(w, { x, z, rx: x, rz: z, ox: 0, oz: 0, vx: 0, vz: 0 });
  w.home[0] = x;
  w.home[1] = z;
  w.play!.tx = x;
  w.play!.tz = z;
}

describe('2-on-2: what is shown again', () => {
  it('every one worth it, whoever’s and whatever keys are being hit, and nothing that is not', () => {
    const seen: Record<string, [shown: number, of: number]> = {};
    for (let seed = 1; seed <= 9; seed++) {
      const bot = live(seed % 3, 40 + seed);
      let shot = match.shot;
      let phase = match.phase;
      let due: { kind: string; t: number } | null = null;
      let k = 0;
      const settle = (shown: boolean) => {
        const n = (seen[due!.kind] ??= [0, 0]);
        n[1]++;
        if (shown) n[0]++;
        due = null;
      };
      for (let real = 0; real < 100 && match.phase !== 'over'; real += DT) {
        // (every key, over and over, from the moment it's in)
        const mash = match.phase === 'scored' ? { press: k % 3 === 0, pass: k % 5 === 0, skip: k % 4 === 0, dunkPress: k % 7 === 0 } : {};
        k++;
        if (match.shot) shot = match.shot;
        const before = match.score.us + match.score.them;
        stepBot(bot, mash);
        if (match.phase === 'scored' && phase !== 'scored') {
          const pts = match.score.us + match.score.them - before;
          const by = shot!.by;
          const mine = by === 'you';
          const won = Math.max(match.score.us, match.score.them) >= TARGET;
          const kind = pts === 0 ? 'no basket' : shot!.dunk ? (mine ? 'your dunk' : sideOf(by) === 'us' ? 'their dunk (yours)' : 'their dunk') : won ? 'winner' : pts === 3 && sideOf(by) === 'us' ? 'three' : mine && shot!.perfect ? 'perfect' : 'ordinary';
          if (due) settle(false);
          due = { kind, t: 0 };
        }
        phase = match.phase;
        if (due) {
          due.t += DT * sim.rate;
          if (match.replay) settle(true);
          else if (due.t > 1.2) settle(false);
        }
      }
      endMatch();
    }
    console.log('highlights:', JSON.stringify(seen));
    let of = 0;
    for (const [kind, [shown, n]] of Object.entries(seen)) {
      if (kind === 'ordinary' || kind === 'no basket') expect(shown, kind).toBe(0);
      else {
        expect(shown, kind).toBe(n);
        of += n;
      }
    }
    expect(of).toBeGreaterThan(20);
    expect(seen['your dunk'][1]).toBeGreaterThan(2);
    expect(seen['their dunk'][1]).toBeGreaterThan(2);
  });

  it('a block of yours spiked into the floor, there and then; and the game goes on from where it was', () => {
    let shown = 0;
    let spiked = 0;
    for (let seed = 1; seed <= 14; seed++) {
      const bot = live(seed % 3, seed);
      const floor = match.hoop!.y - 3.05;
      setPose('none');
      const w = match.opp[0];
      put(w, ...toWorld(5, 0));
      Object.assign(w, { hop: 0.01, vy: 3.4 });
      match.holder = w;
      match.poss = 'them';
      match.clear = false;
      match.flight = null;
      match.ball!.held = w;
      match.windup = { w, t: 0, layup: false };
      Object.assign(w.play!, { move: 'shoot', t: 0, speed: 0 });
      const [x, z] = toWorld(4.35, 0);
      let hit = false;
      let was: [number, number, number, number] | null = null;
      let on = false;
      for (let t = 0; t < 9 && !(on && !match.replay); t += DT) {
        const up = Math.max(0, 8.4 * t - 10 * t * t);
        if (!match.replay) {
          const b = match.ball!;
          was = [b.x, b.y, b.z, b.vy];
        }
        stepBot(bot, { x, y: floor + up, z, up, vy: up > 0 ? 8.4 - 20 * t : 0, press: false, shoot: false, pass: false, turbo: false });
        hit ||= !!match.swat?.spike || !!match.spike;
        on ||= match.replay;
        if (hit && !on && match.holder) break;
      }
      if (!hit) continue;
      spiked++;
      if (on) {
        shown++;
        // (put back as it was when it cut in: the same ball, going the same way)
        const b = match.ball!;
        expect(match.phase).toBe('live');
        expect(Math.hypot(b.x - was![0], b.y - was![1], b.z - was![2])).toBeLessThan(0.6);
        expect(sim.rate).toBe(1);
      }
      endMatch();
    }
    console.log(`spiked ${spiked}, shown ${shown}`);
    expect(spiked).toBeGreaterThan(2);
    expect(shown).toBe(spiked);
  });
});

describe('2-on-2: getting the ball off someone', () => {
  /** You, sprinting into whoever has it, over and over, from all round them; as the scene has you run into people */
  function charge(seed: number, firm: typeof standsFirm | undefined): boolean {
    const bot = live(seed % 3, seed);
    const w = match.opp[0];
    const s = bot.s;
    put(w, ...toWorld(6.5, 0));
    match.holder = w;
    match.ball!.held = w;
    match.poss = 'them';
    match.clear = false;
    match.windup = match.slam = match.jumper = match.dunking = null;
    match.flight = null;
    let lost = false;
    for (let go = 0; go < 6 && !lost; go++) {
      const a = go * 1.1 + seed;
      let [x, z] = [w.x + Math.sin(a) * 2.2, w.z + Math.cos(a) * 2.2];
      for (let t = 0; t < 0.6 && !lost; t += DT) {
        // (nothing else on their mind, and nobody else after it)
        match.think = 5;
        match.held = 0.2;
        const l = Math.hypot(w.x - x, w.z - z) || 1;
        let [vx, vz] = [((w.x - x) / l) * 9.6, ((w.z - z) / l) * 9.6];
        x += vx * DT;
        z += vz * DT;
        bumpPeople(x, z, 0.29, w.y, vx, vz, true, 'you', firm);
        if (firm) [vx, vz] = stopBy(x, z, 0.29, w.y, vx, vz, firm) ?? [vx, vz];
        Object.assign(s, { x, z, y: floorAt(x, z).y, vx, vz, vy: 0 });
        stepBot(bot, { x, z, vx, vz, up: 0, press: false, shoot: false, pass: false, turbo: true, dunkPress: false });
        lost = match.holder !== w || w.react !== Act.None;
      }
    }
    endMatch();
    return lost;
  }

  it('running into them never does it, however hard', () => {
    let lost = 0;
    let fell = 0;
    for (let seed = 1; seed <= 8; seed++) {
      if (charge(seed, standsFirm)) lost++;
      if (charge(seed, undefined)) fell++;
    }
    expect(lost).toBe(0);
    // (as anyone on the paths would have)
    expect(fell).toBe(8);
  });

  it('nor are they walked off the court with it', () => {
    const bot = live(1, 5);
    const w = match.opp[0];
    // (a step in from the side line)
    const [ux, uz] = toWorld(6, 1).map((v, i) => v - toWorld(6, 0)[i]);
    let side = 0;
    while (inBounds(...toWorld(6, side + 0.05), 0.4)) side += 0.05;
    const [x0, z0] = toWorld(6, side - 0.5);
    put(w, x0, z0);
    match.holder = w;
    match.ball!.held = w;
    match.poss = 'them';
    match.windup = match.slam = null;
    match.flight = null;
    for (let t = 0; t < 3; t += DT) {
      match.think = 5;
      match.held = 0.2;
      match.spots.set(w, [w.home[0], w.home[1]]);
      // (stood in them, on the side away from the line, pushing)
      const [x, z] = [w.x - ux * 0.3, w.z - uz * 0.3];
      Object.assign(bot.s, { x, z, y: floorAt(x, z).y, vx: 0, vz: 0, vy: 0 });
      stepBot(bot, { x, z, vx: 0, vz: 0, up: 0, press: false, shoot: false, pass: false, turbo: false });
      expect(match.phase).toBe('live');
      expect(match.holder).toBe(w);
    }
  });

  it('with the ball, you can still go through a defender; your teammate stands his ground', () => {
    live(0, 3);
    match.holder = 'you';
    expect(standsFirm(match.opp[0])).toBe(false);
    expect(standsFirm(match.mate!)).toBe(true);
    match.holder = match.mate;
    expect(standsFirm(match.opp[0])).toBe(true);
  });

  /** Reaching from right beside them, `gap` seconds between goes: how many of `n` tries (each `goes` reaches) got it */
  function reach(n: number, goes: number, gap: number, ballSide: boolean): number {
    let got = 0;
    for (let seed = 1; seed <= n; seed++) {
      const bot = live(seed % 3, 700 + seed);
      const w = match.opp[0];
      put(w, ...toWorld(7, 0));
      match.holder = w;
      match.ball!.held = w;
      match.poss = 'them';
      match.clear = false;
      match.windup = match.slam = match.jumper = match.dunking = null;
      match.flight = null;
      match.stealT = match.reached = 0;
      match.sinceDef = 9;
      let wait = 0;
      let left = goes;
      for (let t = 0; t < goes * gap + 0.1 && match.holder === w; t += DT) {
        match.think = 5;
        match.held = 0.2;
        match.spots.set(w, [w.home[0], w.home[1]]);
        const yaw = w.yaw + w.spin;
        const s = (w.play!.hand ?? 1) * (ballSide ? 1 : -1);
        const [x, z] = [w.x - Math.cos(yaw) * 0.65 * s, w.z + Math.sin(yaw) * 0.65 * s];
        Object.assign(bot.s, { x, z, y: floorAt(x, z).y, vx: 0, vz: 0, vy: 0 });
        wait -= DT;
        const press = wait <= 0 && left > 0 && (w.play!.cross ?? -1) < 0;
        if (press) {
          wait = gap;
          left--;
        }
        stepBot(bot, { x, z, vx: 0, vz: 0, up: 0, press, shoot: press, pass: false, turbo: false });
      }
      if (match.holder !== w) got++;
      endMatch();
    }
    return got;
  }

  it('a hand in from the side the ball’s on, now and then; hammering at it gets you less each time', () => {
    const once = reach(120, 1, 1, true);
    const wrong = reach(120, 1, 1, false);
    const mashed = reach(60, 4, 0.82, true);
    const picked = reach(60, 4, 2.6, true);
    console.log(`a reach: ${once}/120 from the ball's side, ${wrong}/120 from the other; four in a row ${mashed}/60 mashed, ${picked}/60 one at a time`);
    expect(once).toBeGreaterThan(18);
    expect(once).toBeLessThan(54);
    expect(wrong).toBeLessThan(once * 0.6);
    expect(mashed).toBeLessThan(picked);
    expect(arena.on).toBe(false);
  });
});
