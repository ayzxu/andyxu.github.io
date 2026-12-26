/* A play-tester for the 2-on-2: whole games with the bot (hoopsBot.ts),
   checked every frame for what shouldn't happen (the ball in two states or
   none, someone stuck in a move, a phase that never ends, a score that
   moves without a basket, people through the floor or off the court,
   teleports) and counting what's merely odd (loose balls, steals, held
   balls, possession flipping back and forth). The scene's camera is
   followed as CampusScene does it, before the game's step each frame, so
   a cut that lands on a stale camera, or a camera under the ground, shows
   up too. Plain numbers, no scene. */
import { Act } from '../crowdSim';
import { arena } from '../arena';
import { CELEBRATE, inApron, match, OUT_SCENE, players, TARGET, type Phase } from '../hoopsGame';
import { floorAt, solidAt } from '../world';
import { BOARD } from '../venues';
import { sim } from '../sim';
import { DT, mulberry, startBotGame, stepBot, type Bot } from './hoopsBot';

export type Audit = {
  seed: number;
  court: number;
  /** what broke, with when */
  problems: string[];
  /** counts of things worth a look */
  n: Record<string, number>;
  seconds: number;
  score: { us: number; them: number };
  over: boolean;
};

/** where phases may go from each */
const NEXT: Record<Phase, Phase[]> = {
  intro: ['live'],
  check: ['live'],
  live: ['out', 'scored', 'check'],
  out: ['check'],
  scored: ['check', 'over'],
  over: [],
};
/** how long each phase may last, game seconds */
const LONGEST: Record<Phase, number> = { intro: 6, check: 6, live: 90, out: OUT_SCENE + 0.05, scored: CELEBRATE + 0.05, over: Infinity };

/** the scene's camera, as CampusScene's arenaCamera eases it (run before
    the game's step each frame, as the Walker's useFrame is) */
export function sceneCamera() {
  const pos = [0, 0, 0];
  const look = [0, 0, 0];
  let first = true;
  return (dt: number) => {
    const c = arena.cam;
    const k = Math.min(1, dt * 4.5);
    const k2 = Math.min(1, dt * 6);
    for (let i = 0; i < 3; i++) {
      pos[i] += ([c.x, c.y, c.z][i] - pos[i]) * k;
      look[i] += ([c.lx, c.ly, c.lz][i] - look[i]) * k2;
    }
    const d2 = (look[0] - pos[0]) ** 2 + (look[1] - pos[1]) ** 2 + (look[2] - pos[2]) ** 2;
    if (first || arena.cut || d2 < 1 || Math.hypot(c.x - pos[0], c.z - pos[2]) > 60) {
      first = false;
      arena.cut = false;
      [pos[0], pos[1], pos[2]] = [c.x, c.y, c.z];
      [look[0], look[1], look[2]] = [c.lx, c.ly, c.lz];
    }
    return { pos, look };
  };
}

export function auditGame(court: number, seed: number, seconds = 900, opts: { fresh?: boolean } = {}): Audit {
  // (a page just loaded: the camera the game asks for not set yet)
  if (opts.fresh) Object.assign(arena.cam, { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0 });
  // the scene's camera starts where the walking camera was: by you
  const cam = sceneCamera();
  // (the dice seeded before the game's dealt, too, so a game can be replayed alone)
  Math.random = mulberry(seed * 104729 + court);
  const bot: Bot = startBotGame(court, seed);
  const a: Audit = { seed, court, problems: [], n: {}, seconds: 0, score: { us: 0, them: 0 }, over: false };
  const bump = (k: string, by = 1) => (a.n[k] = (a.n[k] ?? 0) + by);
  const flag = (t: number, what: string) => {
    if (a.problems.length < 40) a.problems.push(`${t.toFixed(2)} ${match.phase} ${what}`);
    bump('problems');
  };
  const h = match.hoop!;
  let phase: Phase = match.phase;
  let phaseT = 0;
  let longFlagged = false;
  let score = { ...match.score };
  let holder = match.holder;
  let poss = match.poss;
  let banner = match.banner?.id ?? -1;
  const flips: number[] = [];
  const last = new Map<object, { x: number; z: number; move: string; moveT: number; knockT: number; changes: number[]; react: Act }>();
  let rimT = 0;
  const sinking = new Map<object, number>();
  let looseT = 0;
  let lostBy: unknown = null;
  let lostAt = -1;
  let lostHow = '';
  let youFlightT = 0;
  let youPoseT = 0;
  let youPose = arena.pose;
  let lastBall = { x: match.ball!.x, y: match.ball!.y, z: match.ball!.z };
  // (and where it was drawn)
  let lastSeen = { ...lastBall };
  let lastFacing = 0;
  let replaying = false;
  let t = 0;
  for (; t < seconds && match.on && match.phase !== 'over'; t += DT) {
    // the scene's frame: the camera first, then the game (Ballgames)
    const { pos } = cam(DT);
    if (![...pos].every(Number.isFinite)) flag(t, 'scene camera NaN');
    else {
      const g = floorAt(pos[0], pos[2], pos[1] + 0.5).y;
      if (pos[1] < g + 0.3) flag(t, `scene camera under the ground (${pos.map((v) => v.toFixed(1)).join(',')}, ground ${g.toFixed(1)})`);
      if (Math.hypot(pos[0] - h.x, pos[2] - h.z) > 80) flag(t, 'scene camera far from the court');
      // inside something solid (the hoop's dark post, a wall, the hill),
      // or in the backboard: a frame of black, or of white
      if (solidAt(pos[0], pos[1], pos[2])) flag(t, 'scene camera inside something solid');
      const along = (pos[0] - h.bx) * h.nx + (pos[2] - h.bz) * h.nz;
      const across = (pos[0] - h.bx) * -h.nz + (pos[2] - h.bz) * h.nx;
      const up = pos[1] - (h.y - 3.05);
      if (Math.abs(along) < 0.15 && Math.abs(across) < BOARD.half + 0.1 && up > BOARD.bottom - 0.1 && up < BOARD.top + 0.1) flag(t, 'scene camera in the backboard');
    }
    const replayed = replaying;
    const you = stepBot(bot);
    replaying = match.replay;
    if (replaying && !replayed) bump('replays');
    // (nothing's live while a play's shown again, and everyone's put back
    // where they were after: nothing to hold those frames to but the camera)
    if (replaying || replayed) {
      const c = arena.cam;
      if (![c.x, c.y, c.z, c.lx, c.ly, c.lz, c.fov].every(Number.isFinite)) flag(t, 'replay camera NaN');
      else if (c.y < floorAt(c.x, c.z, c.y + 0.5).y + 0.5) flag(t, 'replay camera at the floor');
      continue;
    }
    // (how long things last is in game time: a dunk's slow motion stretches them)
    const gdt = DT * sim.rate;
    const b = match.ball!;
    // the game's camera
    const c = arena.cam;
    if (![c.x, c.y, c.z, c.lx, c.ly, c.lz, c.fov].every(Number.isFinite)) flag(t, 'camera NaN');
    else {
      if (Math.hypot(c.lx - c.x, c.ly - c.y, c.lz - c.z) < 0.5) flag(t, 'camera looking at itself');
      if (c.y < floorAt(c.x, c.z, c.y + 0.5).y + 0.5) flag(t, 'camera at the floor');
      if (c.fov && (c.fov < 15 || c.fov > 90)) flag(t, `camera fov ${c.fov}`);
    }

    // phases go where they may, and end
    // (game time: a dunk's slow motion stretches a scene in real time)
    phaseT = match.t;
    if (match.phase !== phase) {
      if (!NEXT[phase].includes(match.phase)) flag(t, `phase ${phase} -> ${match.phase}`);
      bump(`to ${match.phase}`);
      phase = match.phase;
      longFlagged = false;
    } else if (phaseT > LONGEST[phase] && !longFlagged) {
      flag(t, `phase ${phase} for ${phaseT.toFixed(1)}s`);
      longFlagged = true;
    }

    // the score: only on a basket, by 2 or 3, and the ball back to the other side
    for (const side of ['us', 'them'] as const) {
      const d = match.score[side] - score[side];
      if (d !== 0) {
        bump('baskets');
        if (d !== 2 && d !== 3) flag(t, `score ${side} by ${d}`);
        if (match.phase !== 'scored') flag(t, `score moved in ${match.phase}`);
        if (match.poss === side) flag(t, `${side} scored and kept the ball`);
      }
    }
    score = { ...match.score };

    // the ball: one state at a time
    for (const v of [b.x, b.y, b.z, b.vx, b.vy, b.vz]) if (!Number.isFinite(v)) flag(t, 'ball NaN');
    if (match.phase === 'live') {
      if (match.holder) {
        if (match.flight) flag(t, 'held and in flight');
        if (b.held !== match.holder) flag(t, `holder ${String(match.holder === 'you' ? 'you' : 'npc')} but ball held by ${b.held === null ? 'nobody' : b.held === 'you' ? 'you' : b.held === 'script' ? 'script' : 'npc'}`);
      } else {
        if (!match.flight) flag(t, 'nobody has it and it is not in flight');
        // (but for a shot being blocked, a moment on its way to the hand that hits it)
        const blocked = b.held === 'script' && !!match.swat && !match.swat.hit && match.swat.t < 0.2;
        if (b.held && !blocked) flag(t, 'no holder but ball held');
      }
      if (!inApron(b.x, b.z, 1.2)) flag(t, 'ball out of reach still live');
      // stuck up on the rim or the board
      const onRim = !match.holder && Math.hypot(b.x - h.x, b.z - h.z) < 1.2 && b.y > h.y - 0.5 && Math.hypot(b.vx, b.vy, b.vz) < 1.5;
      rimT = onRim ? rimT + DT : 0;
      if (rimT > 2.5) {
        flag(t, 'ball sat on the rim');
        rimT = -1e9;
      }
      // a ball in a hand that jumps a long way in a frame (as it's drawn)
      if (match.holder && holder === match.holder) {
        const jump = Math.hypot(b.x + (b.shift?.[0] ?? 0) - lastSeen.x, b.y + (b.shift?.[1] ?? 0) - lastSeen.y, b.z + (b.shift?.[2] ?? 0) - lastSeen.z);
        if (jump > 0.6) {
          bump('held ball jumps');
          bump(`held ball jumps: ${match.holder === 'you' ? 'you' : 'npc'} t${match.t < 0.1 ? '<0.1' : '>0.1'} held ${match.held.toFixed(1)}`);
        }
      }
      // the longest anyone's been without it, and a possession that drags on
      looseT = match.holder ? 0 : looseT + DT;
      a.n['longest loose (s)'] = Math.max(a.n['longest loose (s)'] ?? 0, Math.round(looseT * 10) / 10);
      a.n['longest live (s)'] = Math.max(a.n['longest live (s)'] ?? 0, Math.round(match.t));
      if (match.holder && match.holder !== 'you') a.n['longest npc hold (s)'] = Math.max(a.n['longest npc hold (s)'] ?? 0, Math.round(match.held * 10) / 10);
    } else rimT = 0;
    // at the check: the ball comes back and is passed in, never jumps; and
    // once it's back, it's in the hands of whoever's giving it
    if (match.phase === 'check' || match.phase === 'intro') {
      const jump = Math.hypot(b.x - lastBall.x, b.y - lastBall.y, b.z - lastBall.z);
      // (in your hands, held out in front, it goes round with you: the bot
      // turns about in a frame, where the scene eases you round)
      const turned = match.check?.got ? 2 * 0.38 * Math.abs(Math.sin((bot.s.facing - lastFacing) / 2)) : 0;
      if (jump - turned > 0.6) flag(t, `ball jumped ${jump.toFixed(2)}m in a frame at the check`);
      if (match.check?.got && !match.toss) {
        const g = match.poss === 'us' ? match.opp[0] : you;
        const off = Math.hypot(b.x - g.x, b.z - g.z);
        if (off > 0.9) flag(t, `ball ${off.toFixed(2)}m from the hands giving it`);
      }
    }
    lastFacing = bot.s.facing;
    lastBall = { x: b.x, y: b.y, z: b.z };
    lastSeen = { x: b.x + (b.shift?.[0] ?? 0), y: b.y + (b.shift?.[1] ?? 0), z: b.z + (b.shift?.[2] ?? 0) };

    // who has it: steals, boards, ping-pong
    if (match.holder !== holder) {
      if (holder) {
        lostBy = holder;
        lostAt = t;
        lostHow = `${match.flight?.kind ?? match.phase} ${match.banner?.text ?? ''}`.replace(/[0-9]/g, '');
      }
      // the one it was just knocked off has it straight back
      if (match.holder && match.holder === lostBy && t - lostAt < 0.3 && lostAt > 0 && match.phase === 'live') {
        bump('re-caught at once');
        bump(`re-caught: ${lostBy === 'you' ? 'you' : 'npc'} ${lostHow}`);
      }
      if (match.holder && match.holder !== 'you') {
        const w = match.holder;
        if (w.react !== Act.None || w.fall > 0) flag(t, 'caught it while knocked down');
      }
      holder = match.holder;
    }
    if (match.poss !== poss) {
      if (match.phase === 'live') {
        flips.push(t);
        bump('live possession flips');
        if (flips.length >= 3 && t - flips[flips.length - 3] < 2.5) bump('ping-pong');
      }
      poss = match.poss;
    }
    if (match.banner && match.banner.id !== banner) {
      banner = match.banner.id;
      const text = match.banner.text;
      for (const k of ['Loose ball', 'Held ball', 'Out of bounds', 'REJECTED', 'SWAT', 'Get that', 'Not in here', 'stripped', 'Stripped', 'Picked', 'Intercepted', 'with the steal', 'Shoved', 'Kept it', 'Rode it', 'Too strong', "Didn't clear", "didn't clear", 'board', 'Board', 'OOP', 'RED HOT', 'Reach'])
        if (text.includes(k)) bump(`banner: ${k}`);
    }

    // them: on the floor, on the court, not stuck, no teleports
    for (const w of players()) {
      if (![w.x, w.y, w.z, w.hop].every(Number.isFinite)) flag(t, 'player NaN');
      const g = floorAt(w.x, w.z, w.y + 0.5).y;
      // (a few centimetres down a frame or two, stepping up a kerb or a
      // bench as the crowd eases them, is how they walk: not through the floor)
      const under = w.y + w.hop < g - 0.05;
      const sunk = (sinking.get(w) ?? 0) + 1;
      sinking.set(w, under ? sunk : 0);
      if (under && sunk === 15) flag(t, `player under the floor by ${(g - w.y - w.hop).toFixed(2)} (${w.play!.move} react ${w.react} hop ${w.hop.toFixed(2)} vy ${w.vy.toFixed(1)} y ${w.y.toFixed(2)} at ${Math.hypot(w.x - h.x, w.z - h.z).toFixed(1)} from the rim)`);
      if (w.hop > 4.5) flag(t, `player ${w.hop.toFixed(1)} up`);
      if (!inApron(w.x, w.z, 1.5)) {
        bump('player off the apron (frames)');
        if (!inApron(w.x, w.z, 4)) flag(t, 'player far off the court');
      }
      const p = w.play!;
      const l = last.get(w);
      if (l) {
        const jump = Math.hypot(w.x - l.x, w.z - l.z);
        if (jump > 0.45) {
          bump('player teleports');
          if (a.n['player teleports'] <= 3) flag(t, `player jumped ${jump.toFixed(2)}m in a frame (${p.move})`);
        }
        if (p.move !== l.move) {
          // three changes of move in a few frames: flickering between two
          l.changes.push(t);
          if (l.changes.length > 3) l.changes.shift();
          if (l.changes.length === 3 && t - l.changes[0] < 8 * DT + 1e-6) {
            bump('move flicker');
            bump(`move flicker: ${l.move}/${p.move}`);
          }
          l.moveT = 0;
        } else l.moveT += DT;
        if (w.react !== l.react) {
          if (w.react !== Act.None) bump(`react ${Object.keys(Act).find((k) => Act[k as keyof typeof Act] === w.react)}`);
          l.react = w.react;
        }
        const knocked = w.react !== Act.None || w.fall > 0;
        l.knockT = knocked ? l.knockT + gdt : 0;
        // (a shove: in the air, down a moment, up again: a few seconds)
        if (l.knockT > 4) {
          flag(t, 'player knocked down for 4s');
          l.knockT = -1e9;
        }
        const limit: Record<string, number> = { hang: 2.5, block: 2, shoot: 2.5, dunk: 2, swipe: 30, shove: 30, pass: 30, cheer: 4 };
        if (limit[p.move] && p.t > limit[p.move] && l.moveT >= 0) {
          flag(t, `player stuck in ${p.move} (react ${w.react} hop ${w.hop.toFixed(2)} fall ${w.fall.toFixed(2)} holder ${match.holder === w} windup ${match.windup?.w === w} slam ${match.slam?.w === w} hang ${match.hang?.w === w} flight ${match.flight?.kind})`);
          l.moveT = -1e9;
        }
        l.x = w.x;
        l.z = w.z;
        l.move = p.move;
      } else last.set(w, { x: w.x, z: w.z, move: p.move, moveT: 0, knockT: 0, changes: [], react: w.react });
    }

    // you: not stuck in a flight or a pose, not through the floor
    if (![you.x, you.y, you.z].every(Number.isFinite)) flag(t, 'you NaN');
    if (you.y < floorAt(you.x, you.z, you.y + 0.5).y - 0.05) flag(t, 'you under the floor');
    youFlightT = arena.flight ? youFlightT + gdt : 0;
    if (youFlightT > 3) {
      flag(t, 'you stuck in a flight');
      youFlightT = -1e9;
    }
    if (arena.pose !== youPose) {
      youPose = arena.pose;
      youPoseT = 0;
    } else youPoseT += gdt;
    if ((arena.pose === 'dunk' || arena.pose === 'hang' || arena.pose === 'cheer' || arena.pose === 'ballUp') && youPoseT > 3 && match.phase !== ('over' as Phase)) {
      flag(t, `you stuck in pose ${arena.pose}`);
      youPoseT = -1e9;
    }
    if (match.dunking && match.holder !== 'you') flag(t, 'dunking without the ball');
    if (match.slam && match.holder !== match.slam.w) flag(t, 'npc slam without the ball');
    if (match.windup && match.holder !== match.windup.w) flag(t, 'npc windup without the ball');
  }
  a.seconds = t;
  a.score = { ...match.score };
  a.over = match.phase === 'over';
  if (a.over) {
    const top = Math.max(a.score.us, a.score.them);
    if (top < TARGET) a.problems.push(`over at ${a.score.us}-${a.score.them}`);
    if ((match.winner === 'us') !== a.score.us > a.score.them) a.problems.push('wrong winner');
  }
  return a;
}
