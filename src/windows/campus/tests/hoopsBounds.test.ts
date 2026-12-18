import { afterAll, describe, expect, it } from 'vitest';
import { balls, launch, type Ball } from '../ballPhysics';
import { APRON, endMatch, hoopsKeep, inApron, inBounds, match, OUT_SCENE, toWorld } from '../hoopsGame';
import { arena } from '../arena';
import { pitchLocal } from '../pitches';
import { DT, mulberry, restoreRandom, startBotGame, stepBot, type Bot } from './hoopsBot';

afterAll(restoreRandom);

/** a game under way, at the moment it first goes live */
function live(court: number, seed: number): Bot {
  const bot = startBotGame(court, seed);
  for (let t = 0; t < 10 && match.phase !== 'live'; t += DT) stepBot(bot);
  expect(match.phase).toBe('live');
  return bot;
}

/** the ball loose, sent off from (a, b) in the court's frame, by `by` */
function hurl(at: [number, number, number], v: [number, number, number], by: Ball['by']) {
  const b = match.ball!;
  match.holder = null;
  match.flight = { kind: 'loose', t: 0 };
  match.windup = match.slam = match.jumper = match.dunking = null;
  match.shot = null;
  arena.flight = null;
  const [x, z] = toWorld(at[0], at[1]);
  b.x = x;
  b.z = z;
  b.y = match.hoop!.y - 3.05 + at[2];
  b.held = null;
  launch(b, ...v, by);
}

/** how far outside the lines (0 inside them) */
function outside(x: number, z: number) {
  const c = match.court!;
  const [u, v] = pitchLocal(c, x, z);
  const end = Math.sign(pitchLocal(c, match.hoop!.x, match.hoop!.z)[0]);
  const along = u * end;
  return Math.max(0, Math.abs(v) - c.wid / 2, along - c.len / 2, -along);
}

/** is a point in a camera's view (looking from cam at look, fov degrees up and down) */
function seen(cam: number[], look: number[], fov: number, aspect: number, p: number[]) {
  const f = [look[0] - cam[0], look[1] - cam[1], look[2] - cam[2]];
  const fl = Math.hypot(f[0], f[1], f[2]);
  for (let i = 0; i < 3; i++) f[i] /= fl;
  const rl = Math.hypot(f[2], f[0]);
  const r = [-f[2] / rl, 0, f[0] / rl];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const d = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
  const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
  if (z <= 0.1) return false;
  const t = Math.tan((fov * Math.PI) / 360);
  return Math.abs((d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / z) < t && Math.abs((d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / z) < t * aspect;
}

/** The scene's camera, eased after the game's as CampusScene does */
function follower(aspect: number) {
  let cam: number[] = [];
  let look: number[] = [];
  let fov = 0;
  return (b: number[]) => {
    const c = arena.cam;
    arena.aspect = aspect;
    const k = Math.min(1, DT * 4.5);
    const k2 = Math.min(1, DT * 6);
    if (!cam.length || arena.cut) {
      arena.cut = false;
      cam = [c.x, c.y, c.z];
      look = [c.lx, c.ly, c.lz];
      fov = c.fov;
    }
    cam = cam.map((v, i) => v + ([c.x, c.y, c.z][i] - v) * k);
    look = look.map((v, i) => v + ([c.lx, c.ly, c.lz][i] - v) * k2);
    fov += (c.fov - fov) * Math.min(1, DT * (c.fov > fov ? 12 : 4));
    return seen(cam, look, fov, aspect, b);
  };
}

describe('2-on-2: out of bounds and the court’s edges', () => {
  it('a ball sent off anywhere, at any speed, goes out at once and comes back', () => {
    const rand = mulberry(7);
    let worstLive = 0;
    let worstScene = 0;
    let outs = 0;
    let seenOut = 0;
    let sceneFrames = 0;
    for (let k = 0; k < 120; k++) {
      const court = k % 3;
      const bot = live(court, 100 + k);
      const see = follower(k % 2 ? 16 / 9 : 9 / 19.5);
      const c = match.court!;
      const a = 0.5 + rand() * (c.len / 2 - 2);
      const v = (rand() - 0.5) * (c.wid - 1);
      const speed = 6 + rand() * 34;
      const ang = rand() * Math.PI * 2;
      const up = (rand() - 0.2) * 1.2;
      const by = [null, 'you', match.mate!, match.opp[0], match.opp[1]][k % 5] as Ball['by'];
      hurl([a, v, 0.5 + rand() * 3], [Math.cos(ang) * speed * Math.cos(up), Math.sin(up) * speed, Math.sin(ang) * speed * Math.cos(up)], by);
      let sceneT = -1;
      for (let t = 0; t < 12; t += DT) {
        stepBot(bot);
        const b = match.ball!;
        for (const n of [b.x, b.y, b.z]) expect(Number.isFinite(n)).toBe(true);
        if (match.phase === 'live') {
          worstLive = Math.max(worstLive, outside(b.x, b.z));
          see([b.x, b.y, b.z]);
        } else if (match.phase === 'out') {
          if (sceneT < 0) {
            sceneT = 0;
            outs++;
            // the other side's ball
            const glanced = !!match.ball!.touch && match.ball!.touchT > match.ball!.byT;
            const who = match.ball!.by;
            expect(who, `k ${k}`).toBe(by);
            if (!glanced && (by === 'you' || by === match.mate)) expect(match.poss, `k ${k}`).toBe('them');
            else if (!glanced && by) expect(match.poss, `k ${k}`).toBe('us');
          }
          sceneT += DT;
          sceneFrames++;
          if (see([b.x, b.y, b.z])) seenOut++;
        } else if (sceneT >= 0) break;
        // caught in play, or a basket: fine, that's the game going on
        if (match.holder && match.phase === 'live') break;
      }
      worstScene = Math.max(worstScene, sceneT);
      if (sceneT >= 0) {
        // back at the top for a check, the ball in hand
        expect(['check', 'live']).toContain(match.phase);
        expect(match.ball!.held).not.toBeNull();
      }
      endMatch();
    }
    // nothing live ever got further out than the apron (and a reach past it)
    // (a ball at 40 m/s goes 0.7 m a frame)
    expect(worstLive).toBeLessThan(APRON + 1.8);
    expect(outs).toBeGreaterThan(60);
    expect(worstScene).toBeLessThanOrEqual(OUT_SCENE + DT * 2);
    // and the camera had the ball in view for nearly all of its way out
    expect(seenOut / sceneFrames).toBeGreaterThan(0.85);
  }, 300000);

  it('a ball rolled slowly over the line is called as it crosses', () => {
    for (let court = 0; court < 3; court++) {
      const bot = live(court, 300 + court);
      // keep the four of them off it
      for (const w of [match.mate!, ...match.opp]) {
        w.home[0] = w.x = toWorld(1, 0)[0];
        w.home[1] = w.z = toWorld(1, 0)[1];
      }
      const c = match.court!;
      hurl([4, c.wid / 2 - 0.6, 0.12], [0, 0, 0], match.opp[0]);
      const b = match.ball!;
      // rolling straight across the sideline
      const [x1, z1] = toWorld(4, c.wid / 2 + 5);
      const l = Math.hypot(x1 - b.x, z1 - b.z);
      launch(b, ((x1 - b.x) / l) * 2, 0, ((z1 - b.z) / l) * 2, match.opp[0]);
      bot.s.x = toWorld(8, -3)[0];
      bot.s.z = toWorld(8, -3)[1];
      let crossedAt = -1;
      let calledAt = -1;
      for (let t = 0; t < 4 && calledAt < 0; t += DT) {
        stepBot(bot, { x: bot.s.x, z: bot.s.z, vx: 0, vz: 0 });
        if (crossedAt < 0 && !inBounds(b.x, b.z, 0.05)) crossedAt = t;
        if (match.phase === 'out') calledAt = t;
      }
      expect(crossedAt).toBeGreaterThanOrEqual(0);
      expect(calledAt - crossedAt).toBeLessThan(0.1);
      expect(match.poss).toBe('us');
      endMatch();
    }
  });

  it('a ball off one of theirs last goes out as your ball', () => {
    const bot = live(0, 401);
    const o = match.opp[0];
    hurl([3, 0, 1.2], [0, 0, 0], 'you');
    const b = match.ball!;
    // you sent it; it glanced off them on the way out
    b.touch = o;
    b.touchT = b.byT + 0.1;
    b.x = toWorld(3, match.court!.wid / 2 + 0.5)[0];
    b.z = toWorld(3, match.court!.wid / 2 + 0.5)[1];
    b.y = match.hoop!.y - 3.05 + b.r;
    b.vy = 0;
    for (let t = 0; t < 0.2 && match.phase === 'live'; t += DT) stepBot(bot);
    expect(match.phase).toBe('out');
    expect(match.poss).toBe('us');
    endMatch();
  });

  it('the scene can be skipped (not by the press that was already down)', () => {
    const bot = live(1, 501);
    hurl([3, 0, 1.5], [0, 3, 25], match.opp[1]);
    for (let t = 0; t < 1 && match.phase !== 'out'; t += DT) stepBot(bot);
    expect(match.phase).toBe('out');
    stepBot(bot, { press: true });
    expect(match.phase).toBe('out');
    for (let t = 0; t < 0.35; t += DT) stepBot(bot);
    expect(match.phase).toBe('out');
    stepBot(bot, { skip: true });
    expect(match.phase).toBe('check');
    endMatch();
  });

  it('you can’t run off the court while it’s on, but can once it’s over', () => {
    const bot = live(2, 601);
    const h = match.hoop!;
    const far = hoopsKeep(h.x + 200, h.z + 200);
    expect(far).not.toBeNull();
    expect(inApron(far![0], far![1], 0.01)).toBe(true);
    // a run at the far side for a while: you stop at the edge
    for (let t = 0; t < 6; t += DT) {
      const [tx, tz] = toWorld(4, 60);
      const d = Math.hypot(tx - bot.s.x, tz - bot.s.z);
      bot.s.vx = ((tx - bot.s.x) / d) * 9;
      bot.s.vz = ((tz - bot.s.z) / d) * 9;
      bot.s.x += bot.s.vx * DT;
      bot.s.z += bot.s.vz * DT;
      stepBot(bot, { x: bot.s.x, z: bot.s.z });
      expect(match.on).toBe(true);
      expect(outside(bot.s.x, bot.s.z)).toBeLessThan(APRON + 0.01);
      for (const w of [match.mate!, ...match.opp]) expect(inApron(w.home[0], w.home[1], 0.01)).toBe(true);
    }
    match.phase = 'over';
    expect(hoopsKeep(h.x + 200, h.z + 200)).toBeNull();
    endMatch();
  });

  it('stood out of bounds you don\u2019t take it; it goes out off them', () => {
    const bot = live(0, 701);
    const c = match.court!;
    const [x, z] = toWorld(4, c.wid / 2 + 1.5);
    bot.s.x = x;
    bot.s.z = z;
    // (your teammate over the far side, clear of it: it's about you)
    const m = match.mate!;
    const [mx, mz] = toWorld(4, -c.wid / 2 + 1);
    m.home[0] = m.rx = m.x = mx;
    m.home[1] = m.rz = m.z = mz;
    m.ox = m.oz = 0;
    hurl([4, c.wid / 2 + 1.5, 1.4], [0, 0, 0], match.opp[0]);
    // it's right at your hands, out there: it drops past you and is out
    for (let t = 0; t < 1.5 && match.phase === 'live'; t += DT) {
      stepBot(bot, { x, z, vx: 0, vz: 0, up: 0 });
      expect(match.holder).not.toBe('you');
    }
    expect(match.phase).toBe('out');
    expect(match.poss).toBe('us');
    endMatch();
  });

  it('a ball nobody can get to is brought back, and a broken one too', () => {
    const bot = live(0, 801);
    // sat on top of the rim, still
    const h = match.hoop!;
    hurl([0, 0, 0], [0, 0, 0], match.opp[0]);
    const b = match.ball!;
    let held = false;
    for (let t = 0; t < 14; t += DT) {
      if (match.phase === 'live' && !match.holder) {
        b.x = h.x + 0.23;
        b.z = h.z;
        b.y = h.y + b.r + 0.01;
        b.vx = b.vy = b.vz = 0;
      }
      stepBot(bot, { x: bot.s.x, z: bot.s.z });
      if (match.banner?.text.startsWith('Held ball')) held = true;
      if (held) break;
    }
    expect(held).toBe(true);
    endMatch();
    const bot2 = live(1, 802);
    hurl([3, 0, 1], [0, 0, 0], 'you');
    match.ball!.vx = NaN;
    stepBot(bot2);
    for (const n of [match.ball!.x, match.ball!.y, match.ball!.z]) expect(Number.isFinite(n)).toBe(true);
    expect(match.phase).toBe('check');
    endMatch();
  });

  it('games still play through, the ball never far off', () => {
    for (let g = 0; g < 6; g++) {
      const bot = startBotGame(g % 3, 900 + g);
      let t = 0;
      let worst = 0;
      for (; t < 900 && match.on && match.phase !== 'over'; t += DT) {
        stepBot(bot);
        const b = match.ball!;
        if (match.phase === 'live') worst = Math.max(worst, outside(b.x, b.z));
      }
      expect(match.phase).toBe('over');
      expect(worst).toBeLessThan(APRON + 1.6);
      expect(balls.filter((b) => b === match.ball).length).toBe(1);
      endMatch();
    }
  }, 300000);
});
