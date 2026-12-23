/* bayCourts — a game going on by itself: pickleball doubles or a tennis
   singles, played by the computer's own people (bayCrew.ts) on the city's
   real courts. Pure numbers in the court's own frame, so a test can play a
   thousand points: `u` along it from the net, `v` across, `h` up.

   Each shot is picked with where it'll come down and how long it takes; the
   ball flies there and bounces as it would; and whoever on the other side
   is best placed goes to where they'll meet it. Now and then a shot's a bad
   one, or nobody gets there, and that's the point. */

export type Sport = 'pickleball' | 'tennis';

type Court = {
  /** half its length and its width (singles', for tennis), the net's height, and how far off the net you may not volley */
  long: number; wide: number; net: number; kitchen: number;
  players: 1 | 2;
  /** how much of its speed a bounce keeps: up, and along */
  up: number; along: number;
  /** where they stand to wait, and how fast they run */
  back: number; run: number;
  drag: number;
  to: number;
};
export const COURTS: Record<Sport, Court> = {
  pickleball: { long: 6.71, wide: 3.05, net: 0.86, kitchen: 2.13, players: 2, up: 0.62, along: 0.7, back: 7.1, run: 4.4, drag: 0, to: 11 },
  tennis: { long: 11.89, wide: 4.11, net: 0.91, kitchen: 0, players: 1, up: 0.73, along: 0.66, back: 12.7, run: 5.6, drag: 0, to: 4 },
};
const G = 9.81;
/** A swing's length either side of the ball being hit (s) */
export const SWING = 0.34;

export type Player = {
  side: 1 | -1;
  /** where they are, where they're going, how fast they're moving */
  u: number; v: number; tu: number; tv: number; vu: number; vv: number;
  /** a swing: seconds until it meets the ball (negative: since), and where that is */
  swing: number; hitU: number; hitV: number; hitH: number;
  /** pleased with how that went, 0…1 */
  glad: number;
};
export type Ball = { u: number; v: number; h: number; vu: number; vv: number; vh: number };
export type Rally = {
  sport: Sport;
  court: Court;
  players: Player[];
  ball: Ball;
  state: 'wait' | 'serve' | 'fly' | 'over';
  /** time left in this state (or since the point ended) */
  t: number;
  /** the shot in the air: whose it is, seconds till it's met, who by (−1: nobody will), and what's wrong with it */
  by: number; meet: number; who: number; bad: '' | 'net' | 'out' | 'missed';
  shots: number;
  score: [number, number];
  server: number;
  /** bounces since it was hit, and what's to be heard: a hit or a bounce this step */
  bounces: number;
  heard: { kind: 'hit' | 'bounce' | 'net'; u: number; v: number; h: number; hard: number }[];
  random: () => number;
};

export function newRally(sport: Sport, seed: number): Rally {
  let s = (seed >>> 0) || 1;
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const court = COURTS[sport];
  const players: Player[] = [];
  for (const side of [1, -1] as const)
    for (let i = 0; i < court.players; i++) {
      const v = court.players === 2 ? (i ? -1 : 1) * court.wide * 0.5 : 0.4;
      players.push({ side, u: side * court.back, v, tu: side * court.back, tv: v, vu: 0, vv: 0, swing: -9, hitU: 0, hitV: 0, hitH: 1, glad: 0 });
    }
  return { sport, court, players, ball: { u: court.back, v: 0, h: 1, vu: 0, vv: 0, vh: 0 }, state: 'wait', t: 1 + random() * 3, by: 1, meet: 0, who: -1, bad: '', shots: 0, score: [0, 0], server: 0, bounces: 0, heard: [], random };
}

/** Where a ball will be `t` after now, bouncing as it does; and how many bounces that is */
export function ahead(g: Rally, t: number): Ball & { bounces: number } {
  const b = { ...g.ball, bounces: 0 };
  let left = t;
  for (let i = 0; i < 6 && left > 0; i++) {
    const land = (b.vh + Math.sqrt(Math.max(0, b.vh * b.vh + 2 * G * Math.max(0, b.h - R)))) / G;
    const d = Math.min(left, land);
    b.u += b.vu * d;
    b.v += b.vv * d;
    b.h += b.vh * d - (G * d * d) / 2;
    b.vh -= G * d;
    left -= d;
    if (d >= land - 1e-9) {
      b.h = R;
      b.vh = Math.abs(b.vh) * g.court.up;
      b.vu *= g.court.along;
      b.vv *= g.court.along;
      b.bounces++;
      if (b.vh < 0.3) {
        b.vh = 0;
        break;
      }
    }
  }
  return b;
}
/** the ball's radius */
const R = 0.037;

/** How fast it must leave (u, v, h) to come down at (tu, tv) in `T` */
function launch(b: Ball, tu: number, tv: number, T: number) {
  b.vu = (tu - b.u) / T;
  b.vv = (tv - b.v) / T;
  b.vh = (R - b.h + (G * T * T) / 2) / T;
}
/** How high it goes over the net */
function overNet(b: Ball): number {
  if (b.vu === 0) return -1;
  const t = -b.u / b.vu;
  return t < 0 ? Infinity : b.h + b.vh * t - (G * t * t) / 2;
}

function hit(g: Rally, by: number, serve = false) {
  const { ball: b, court, random } = g;
  const p = g.players[by];
  const to = -p.side;
  g.by = p.side;
  g.bounces = 0;
  g.shots++;
  g.state = 'fly';
  const side = (random() * 2 - 1) * court.wide;
  let [tu, tv, T] = [0, 0, 1];
  if (serve) {
    // over to the box across from theirs
    tu = to * (g.sport === 'tennis' ? 4.2 + random() * 1.9 : 4 + random() * 2.2);
    tv = -Math.sign(p.v || 1) * court.wide * (0.25 + random() * 0.6);
    T = g.sport === 'tennis' ? 0.62 + random() * 0.18 : 1.02 + random() * 0.16;
  } else if (g.sport === 'pickleball') {
    const near = Math.abs(b.u) < 3.4;
    const roll = random();
    if (near && roll < 0.66) [tu, tv, T] = [to * (0.8 + random() * 1.25), side * 0.86, 0.72 + random() * 0.2]; // a dink
    else if (roll < 0.78 && !near) [tu, tv, T] = [to * (1 + random()), side * 0.8, 1.12 + random() * 0.15]; // a drop into the kitchen
    else if (roll < 0.94 || b.h > 1.1) [tu, tv, T] = [to * (4.2 + random() * 2.1), side * 0.8, near ? 0.5 + random() * 0.12 : 0.74 + random() * 0.14]; // a drive
    else [tu, tv, T] = [to * (5.2 + random() * 1.1), side * 0.6, 1.5 + random() * 0.3]; // a lob
  } else {
    const roll = random();
    if (roll < 0.86) [tu, tv, T] = [to * (7.4 + random() * 3.4), side * 0.82, 1.02 + random() * 0.28];
    else if (roll < 0.94) [tu, tv, T] = [to * (2.6 + random() * 1.6), side * 0.7, 1.15];
    else [tu, tv, T] = [to * (9 + random() * 2), side * 0.6, 2 + random() * 0.3];
  }
  g.bad = '';
  const slip = serve ? 0.05 : 0.055 + Math.min(0.12, g.shots * 0.006);
  const wrong = random();
  if (wrong < slip * 0.5) {
    tu = to * (court.long + 0.35 + random() * 1.4);
    g.bad = 'out';
  } else if (wrong < slip * 0.75) {
    tv = Math.sign(tv || 1) * (court.wide + 0.25 + random() * 0.7);
    g.bad = 'out';
  }
  launch(b, tu, tv, T);
  // as flat as it's wanted, but over the net (or, now and then, into it)
  const clear = court.net + 0.12 + random() * 0.18;
  for (let i = 0; i < 40 && overNet(b) < clear; i++) launch(b, tu, tv, (T += 0.035));
  if (!g.bad && wrong > 1 - slip * 0.6) {
    for (let i = 0; i < 40 && T > 0.4 && overNet(b) > court.net * 0.75; i++) launch(b, tu, tv, (T -= 0.035));
    if (overNet(b) <= court.net) g.bad = 'net';
  }
  g.heard.push({ kind: 'hit', u: b.u, v: b.v, h: b.h, hard: Math.min(1, Math.hypot(b.vu, b.vv) / 16) });
  receive(g);
}

/** Who'll take it, where and when: before it bounces, if it's there to be volleyed and the rules let them; else off the bounce */
function receive(g: Rally) {
  const { court } = g;
  g.who = -1;
  g.meet = Infinity;
  if (g.bad) return;
  let best = Infinity;
  const settled = g.sport === 'tennis' ? g.shots > 1 : g.shots > 2;
  for (let t = 0.24; t < 3; t += 0.04) {
    const b = ahead(g, t);
    if (b.bounces > 1) break;
    if (b.bounces === 0 && (!settled || Math.abs(b.u) < Math.max(court.kitchen + 0.15, 1) || Math.sign(b.u) === g.by || g.sport === 'tennis')) continue;
    if (Math.sign(b.u) === g.by || b.h < 0.28 || b.h > 1.65) continue;
    g.players.forEach((p, i) => {
      if (p.side === g.by) return;
      const [u, v] = stand(p, b.u, b.v);
      const need = Math.max(0, Math.hypot(u - p.u, v - p.v) - 0.25) / court.run;
      if (need > t - 0.08) return;
      // (at a good height, soon, and not a long way off)
      const cost = Math.abs(b.h - 0.85) * 0.9 + need * 1.4 + t * 0.35;
      if (cost < best) [best, g.who, g.meet] = [cost, i, t];
    });
  }
  if (g.who < 0) {
    g.bad = 'missed';
    // (someone still goes for it)
    const b = ahead(g, 0.9);
    let near = Infinity;
    g.players.forEach((p) => {
      const d = Math.hypot(p.u - b.u, p.v - b.v);
      if (p.side !== g.by && d < near) {
        near = d;
        [p.tu, p.tv] = stand(p, b.u, b.v);
      }
    });
    return;
  }
  const p = g.players[g.who];
  const b = ahead(g, g.meet);
  [p.tu, p.tv] = stand(p, b.u, b.v);
  [p.swing, p.hitU, p.hitV, p.hitH] = [g.meet, b.u, b.v, b.h];
  // the rest of them: up to the kitchen line once they may, covering their half
  g.players.forEach((q, i) => {
    if (i === g.who) return;
    if (g.sport === 'tennis') {
      q.tu = q.side * court.back;
      q.tv = -b.v * 0.25;
      return;
    }
    const up = g.shots > 2 || (g.shots === 2 && q.side === g.by);
    const mate = g.players.find((o, k) => k !== i && o.side === q.side)!;
    const half = Math.sign((q === mate ? q.v : q.v - (g.who === g.players.indexOf(mate) ? mate.tv : mate.v)) || 1);
    q.tu = q.side * (up ? 2.75 : court.back);
    q.tv = half * court.wide * 0.48 + b.v * 0.18;
  });
}
/** Where to stand to hit a ball that'll be at (u, v): beside it, and a little behind. They're all right-handed */
export function stand(p: Player, u: number, v: number): [number, number] {
  // facing the net, their right is −side across
  const right = p.side;
  const fore = (v - p.v) * right > -0.35;
  return [u + p.side * 0.42, v - right * (fore ? 0.62 : -0.5)];
}

function over(g: Rally, winner: 1 | -1) {
  g.state = 'over';
  g.t = 0;
  g.score[winner > 0 ? 0 : 1]++;
  for (const p of g.players) p.glad = p.side === winner ? 0.5 + 0.5 * Math.min(1, g.shots / 9) : 0;
  if (Math.max(...g.score) >= g.court.to && Math.abs(g.score[0] - g.score[1]) >= 2) g.score = [0, 0];
  // the serve goes to whoever won it
  if (g.players[g.server].side !== winner) g.server = g.players.findIndex((p) => p.side === winner);
  else if (g.court.players === 2) {
    // (partners change sides)
    const mate = g.players.findIndex((p, i) => i !== g.server && p.side === winner);
    [g.players[g.server].tv, g.players[mate].tv] = [g.players[mate].tv, g.players[g.server].tv];
  }
}

/** On by `dt`. What was heard in it is in `heard` */
export function stepRally(g: Rally, dt: number) {
  const { court, ball: b } = g;
  g.heard.length = 0;
  const server = g.players[g.server];
  if (g.state === 'wait' || g.state === 'over') {
    g.t += g.state === 'over' ? dt : -dt;
    for (const p of g.players) p.glad = Math.max(0, p.glad - dt * 0.35);
    if (g.state === 'over') {
      roll(g, dt);
      if (g.t > 2.6) {
        g.state = 'wait';
        g.t = 1.4 + g.random() * 2;
        // back to their places, the server behind the line
        for (const p of g.players) {
          const half = court.players === 2 ? Math.sign(p.v || 1) : 1;
          p.tu = p.side * (p.side === server.side || g.sport === 'tennis' ? court.back : court.back - 0.2);
          p.tv = court.players === 2 ? half * court.wide * 0.5 : (p === server ? 1 : -1) * 1.1 * p.side;
        }
        const mates = g.players.filter((p) => p.side === server.side);
        if (mates.length === 2 && mates[0].tv * mates[1].tv > 0) mates[1].tv = -mates[0].tv;
        const others = g.players.filter((p) => p.side !== server.side);
        if (others.length === 2 && others[0].tv * others[1].tv > 0) others[1].tv = -others[0].tv;
      }
    } else {
      // the ball's in the server's hand
      Object.assign(b, { u: server.u - server.side * 0.3, v: server.v, h: 0.95, vu: 0, vv: 0, vh: 0 });
      if (g.t <= 0) {
        g.state = 'serve';
        g.t = 0.75;
        [server.swing, server.hitU, server.hitV, server.hitH] = [0.75, server.u - server.side * 0.45, server.v + server.side * 0.5, g.sport === 'tennis' ? 2.25 : 0.72];
      }
    }
  } else if (g.state === 'serve') {
    g.t -= dt;
    // tossed up (tennis), or dropped onto the paddle
    const k = 1 - Math.max(0, g.t) / 0.75;
    b.u = server.u - server.side * (0.3 + 0.15 * k);
    b.v = server.v + server.side * 0.5 * k;
    b.h = g.sport === 'tennis' ? 1.1 + (2.25 - 1.1) * (1 - (1 - k) ** 2) + 0.35 * Math.sin(Math.PI * k) : 0.95 - 0.23 * k;
    if (g.t <= 0) {
      g.shots = 0;
      hit(g, g.server, true);
    }
  } else {
    g.meet -= dt;
    if (g.who >= 0 && g.meet <= 0) {
      const p = g.players[g.who];
      Object.assign(b, { u: p.hitU, v: p.hitV, h: p.hitH });
      hit(g, g.who);
    } else {
      const was = g.bounces;
      const before = b.u;
      roll(g, dt);
      if (g.bad === 'net' && Math.sign(before) !== Math.sign(b.u)) {
        // into the net, and down it
        b.u = Math.sign(before || 1) * 0.06;
        b.vu = -b.vu * 0.06;
        b.vv *= 0.2;
        b.vh = Math.min(0, b.vh * 0.2);
        g.heard.push({ kind: 'net', u: b.u, v: b.v, h: b.h, hard: 0.5 });
        over(g, -g.by as 1 | -1);
      } else if (g.bounces > was) {
        if (g.bad === 'out') over(g, -g.by as 1 | -1);
        else if (g.bounces > 1) over(g, g.by as 1 | -1);
      }
    }
  }
  // everyone to where they're going
  for (const p of g.players) {
    p.swing -= dt;
    const [du, dv] = [p.tu - p.u, p.tv - p.v];
    const d = Math.hypot(du, dv);
    const most = g.state === 'fly' ? court.run : 1.5;
    const speed = Math.min(most, d * 5);
    const k = 1 - Math.exp(-dt * 11);
    p.vu += ((d > 0.02 ? (du / d) * speed : 0) - p.vu) * k;
    p.vv += ((d > 0.02 ? (dv / d) * speed : 0) - p.vv) * k;
    p.u += p.vu * dt;
    p.v += p.vv * dt;
    // (their own side of the net)
    if (p.u * p.side < 0.5) p.u = p.side * 0.5;
  }
}

/** The ball on by dt, bouncing */
function roll(g: Rally, dt: number) {
  const b = g.ball;
  b.u += b.vu * dt;
  b.v += b.vv * dt;
  b.h += b.vh * dt - (G * dt * dt) / 2;
  b.vh -= G * dt;
  if (b.h < R) {
    b.h = R;
    if (b.vh < -0.5) {
      g.bounces++;
      g.heard.push({ kind: 'bounce', u: b.u, v: b.v, h: 0, hard: Math.min(1, -b.vh / 7) });
      b.vh = -b.vh * g.court.up;
      b.vu *= g.court.along;
      b.vv *= g.court.along;
    } else {
      b.vh = 0;
      const k = Math.exp(-dt * 1.4);
      b.vu *= k;
      b.vv *= k;
    }
  }
}
